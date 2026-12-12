"""Track vehicles, detect traffic violations, and save images and video."""

import argparse
import json
import logging
import math
import re
import unicodedata
from collections import deque
from pathlib import Path
from statistics import median
from uuid import uuid4

import cv2
import numpy as np
from ultralytics import YOLO

try:
    from ai_worker.rules import (
        RED_LIGHT,
        SPEEDING,
        VEHICLE_LABELS,
        VEHICLE_TYPES,
        VIOLATION_LABELS,
        WRONG_LANE,
        WRONG_WAY,
        RedLightRule,
        SpeedingRule,
        WrongLaneRule,
        WrongWayRule,
        normalize_vehicle_type,
    )
except ImportError:
    from rules import (
        RED_LIGHT,
        SPEEDING,
        VEHICLE_LABELS,
        VEHICLE_TYPES,
        VIOLATION_LABELS,
        WRONG_LANE,
        WRONG_WAY,
        RedLightRule,
        SpeedingRule,
        WrongLaneRule,
        WrongWayRule,
        normalize_vehicle_type,
    )

NON_MOTORIZED_LABELS = {
    "person": "Nguoi di bo",
    "pedestrian": "Nguoi di bo",
    "nguoi di bo": "Nguoi di bo",
    "bicycle": "Xe dap",
    "bike": "Xe dap",
    "xe dap": "Xe dap",
}

# Mau xanh duong nhat theo he BGR cua OpenCV.
LIGHT_BLUE_COLOR = (255, 206, 135)

AI_DIR = Path(__file__).resolve().parent
MODEL_PATH = AI_DIR / "weights" / "best.pt"
PLATE_MODEL_PATH = AI_DIR / "weights" / "plate_best.pt"
LIGHT_MODEL_PATH = AI_DIR / "weights" / "light_best.pt"
TEST_VIDEO = AI_DIR.parent / "uploads" / "videos" / "video_test.mp4"
RUNS_DIR = AI_DIR.parent / "runs"
EVIDENCE_DIR = AI_DIR.parent / "uploads" / "evidence"
LOGGER = logging.getLogger(__name__)

UNKNOWN_PLATE = "UNKNOWN"
PLATE_OCR_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-"
PLATE_OCR_MIN_CONFIDENCE = 0.45
PLATE_WITH_SEPARATOR = re.compile(
    r"(?P<prefix>[0-9]{2}[ -]*[A-Z]{1,2}[0-9]?)[ -]+"
    r"(?P<serial>[0-9]{3}\.?[0-9]{2}|[0-9]{4})"
)
PLATE_WITHOUT_SEPARATOR = re.compile(
    r"(?P<prefix>[0-9]{2}[A-Z]{1,2}[0-9]??)(?P<serial>[0-9]{4,5})"
)

# Approximate heights in meters. For two-wheelers the box includes the rider.
VEHICLE_HEIGHTS = {
    "Xe may": 1.5,
    "O to": 1.55,
    "Xe tai": 3.0,
    "Xe buyt": 3.2,
    "Xe dap": 1.6,
}


def video_fps(fps):
    return fps if fps and math.isfinite(fps) and fps > 0 else 30.0


# Speed estimation

def _enabled_speed_config(config):
    settings = config.get("speedConfig")
    return settings if isinstance(settings, dict) and settings.get("enabled") else None


class SpeedEstimator:
    """Estimate speed by projecting tracked positions onto the road plane."""

    def __init__(self, calibration):
        image_points = np.asarray(calibration["imagePoints"], dtype=np.float32)
        width = float(calibration["widthMeters"])
        length = float(calibration["lengthMeters"])
        if image_points.shape != (4, 2) or not np.isfinite(image_points).all():
            raise ValueError("Hieu chinh toc do can dung 4 diem anh hop le.")
        if not cv2.isContourConvex(image_points):
            raise ValueError("Bon diem do toc do phai tao thanh tu giac loi.")
        if not all(math.isfinite(value) and value > 0 for value in (width, length)):
            raise ValueError("Chieu rong va chieu dai do toc do phai lon hon 0.")

        road_points = np.array([(0, 0), (width, 0), (width, length), (0, length)], dtype=np.float32)
        transform = cv2.getPerspectiveTransform(image_points, road_points)
        center = image_points.mean(axis=0, dtype=np.float64)
        center_scale = float(transform[2] @ (*center, 1.0))
        if (not np.isfinite(transform).all() or np.linalg.det(transform) == 0
                or not math.isfinite(center_scale) or abs(center_scale) < 1e-12):
            raise ValueError("Khong the quy doi toa do tu bon diem hieu chinh.")
        self.image_to_road = transform / center_scale
        self.history = {}

    def prune_missing_tracks(self, visible_ids):
        for track_id in self.history.keys() - visible_ids:
            self.history.pop(track_id, None)

    def observe(self, track_id, bbox, frame_idx, fps, frame_height):
        x1, _, x2, y2 = bbox
        road_x, road_y, scale = self.image_to_road @ ((x1 + x2) * 0.5, y2, 1.0)
        if y2 >= frame_height - 1 or scale <= 1e-6:
            self.history.pop(track_id, None)
            return None

        point = (road_x / scale, road_y / scale)
        history = self.history.setdefault(track_id, deque())
        if history and history[-1][0] != frame_idx - 1:
            history.clear()
        history.append((frame_idx, point))

        window = max(1, round(0.5 * fps))
        while frame_idx - history[0][0] > window:
            history.popleft()
        first_frame, first_point = history[0]
        elapsed_frames = frame_idx - first_frame
        if elapsed_frames < max(1, math.ceil(0.2 * fps)):
            return None
        return math.dist(first_point, point) * fps / elapsed_frames * 3.6


class AutoSpeedEstimator:
    """Estimate speed using vehicle height and recent image motion."""

    def __init__(self, fps):
        self.fps = fps
        self.minimum_frames = max(1, math.ceil(0.2 * fps))
        self.window_frames = max(self.minimum_frames, round(0.5 * fps))
        self.histories = {}

    def observe(self, track_id, name, bbox, frame_idx, frame_height):
        x1, y1, x2, y2 = bbox
        pixel_height = y2 - y1
        if pixel_height <= 0 or y1 <= 0 or y2 >= frame_height - 1:
            self.histories.pop(track_id, None)
            return None

        history = self.histories.get(track_id)
        if not history or history[-1][0] != frame_idx - 1:
            history = deque(maxlen=self.window_frames + 1)
            self.histories[track_id] = history
        meters_per_pixel = VEHICLE_HEIGHTS[name] / pixel_height
        history.append((frame_idx, (x1 + x2) * 0.5, y2, meters_per_pixel))

        first_frame = history[0][0]
        if frame_idx - first_frame < self.minimum_frames:
            return None

        middle_frame = (first_frame + frame_idx) * 0.5
        time_variance = x_motion = y_motion = 0.0
        for sample_frame, x, y, _ in history:
            time_offset = sample_frame - middle_frame
            time_variance += time_offset * time_offset
            x_motion += time_offset * x
            y_motion += time_offset * y
        pixels_per_second = math.hypot(x_motion, y_motion) * self.fps / time_variance
        local_scale = median(sample[3] for sample in history)
        return pixels_per_second * local_scale * 3.6

    def prune(self, visible_ids):
        for track_id in self.histories.keys() - visible_ids:
            self.histories.pop(track_id, None)


# License plate evidence

def normalize_plate_number(text):
    """Chuan hoa chuoi bien so Viet Nam (VD: '29E38797' -> '29E-387.97')."""
    if not text:
        return UNKNOWN_PLATE
    # FastPlateOCR thuong dem ky tu '_' vao cac o trong, can loai bo truoc
    cleaned = str(text).replace("_", "").strip()
    normalized = unicodedata.normalize("NFKC", cleaned).upper()
    normalized = " ".join(normalized.replace("–", "-").replace("—", "-").split())

    match = PLATE_WITH_SEPARATOR.fullmatch(normalized)
    if match is None:
        compact = re.sub(r"[ .-]", "", normalized)
        match = PLATE_WITHOUT_SEPARATOR.fullmatch(compact)
    if match is None:
        return UNKNOWN_PLATE

    prefix = re.sub(r"[ -]", "", match["prefix"])
    serial = match["serial"].replace(".", "")
    if len(serial) == 5:
        serial = f"{serial[:3]}.{serial[3:]}"
    return f"{prefix}-{serial}"


class PlateRecognizer:
    def __init__(self, model_path, device, ocr_model_name="cct-xs-v1-global-model"):
        self.model_path = Path(model_path)
        self.device = device
        self.ocr_model_name = ocr_model_name
        self.model = None
        self.reader = None
        self.model_unavailable = False
        self.reader_unavailable = False

    def crop(self, vehicle_crop, vehicle_box):
        plate_crop, _ = self.crop_with_conf(vehicle_crop, vehicle_box)
        return plate_crop

    def crop_with_conf(self, vehicle_crop, vehicle_box):
        """Chay plate_best.pt va tra ve (anh_bien_so, det_conf)."""
        if self.model_unavailable:
            return None, 0.0
        try:
            if self.model is None:
                if not self.model_path.is_file():
                    raise FileNotFoundError(self.model_path)
                self.model = YOLO(str(self.model_path))
            boxes = self.model.predict(
                vehicle_crop, device=self.device, conf=0.20, verbose=False
            )[0].boxes
        except (ImportError, OSError, RuntimeError, ValueError, cv2.error) as error:
            self.model_unavailable = self.model is None
            LOGGER.warning("Khong the cat bien so bang plate_best.pt: %s", error)
            return None, 0.0
        if boxes is None:
            return None, 0.0

        vehicle_x1, vehicle_y1, vehicle_x2, vehicle_y2 = vehicle_box
        height, width = vehicle_crop.shape[:2]
        detections = zip(boxes.conf.cpu().tolist(), boxes.xyxy.cpu().tolist())
        for det_conf, (x1, y1, x2, y2) in sorted(detections, key=lambda item: item[0], reverse=True):
            center_x, center_y = (x1 + x2) * 0.5, (y1 + y2) * 0.5
            if not (vehicle_x1 <= center_x <= vehicle_x2 and vehicle_y1 <= center_y <= vehicle_y2):
                continue
            # Noi rong 4% vien crop de tranh cat mat ky tu sat mep
            pad_x = (x2 - x1) * 0.04
            pad_y = (y2 - y1) * 0.04
            left = max(0, math.floor(x1 - pad_x))
            top = max(0, math.floor(y1 - pad_y))
            right = min(width, math.ceil(x2 + pad_x))
            bottom = min(height, math.ceil(y2 + pad_y))
            if left < right and top < bottom:
                return vehicle_crop[top:bottom, left:right].copy(), float(det_conf)
        return None, 0.0

    @staticmethod
    def _upscale_plate(plate_crop, target_width=180):
        """Phong to bien so nho bang Lanczos4 de giu net cong cua ky tu."""
        height, width = plate_crop.shape[:2]
        if width <= 0 or height <= 0 or width >= target_width:
            return plate_crop
        scale = target_width / width
        new_height = max(32, round(height * scale))
        return cv2.resize(plate_crop, (target_width, new_height), interpolation=cv2.INTER_LANCZOS4)

    @staticmethod
    def _unsharp_mask(image, sigma=1.2, amount=1.65):
        """Lam sac net vien ky tu bang Unsharp Masking."""
        blurred = cv2.GaussianBlur(image, (0, 0), sigmaX=sigma, sigmaY=sigma)
        return cv2.addWeighted(image, amount, blurred, -(amount - 1.0), 0)

    @classmethod
    def restore_plate_image(cls, plate_crop, strong_deglare=True):
        """Khoi phuc bien so bi mo, nho va chay sang trang loa."""
        upscaled = cls._upscale_plate(plate_crop)
        lab = cv2.cvtColor(upscaled, cv2.COLOR_BGR2LAB)
        l_chan, a_chan, b_chan = cv2.split(lab)

        # Keo dai tuong phan theo phan vi de lam dam net chu nhat.
        p_low, p_high = np.percentile(l_chan, (2, 98))
        contrast = p_high - p_low
        l_norm = l_chan
        if contrast > 12:
            stretched = (l_chan.astype(np.float32) - p_low) * (255.0 / contrast)
            l_norm = np.clip(stretched, 0, 255).astype(np.uint8)

        mean_l = float(l_norm.mean())
        if strong_deglare or mean_l > 155.0:
            gamma = 1.95 if mean_l > 165.0 else 1.55
            table = np.array(
                [((i / 255.0) ** gamma) * 255 for i in range(256)], dtype=np.uint8
            )
            l_norm = cv2.LUT(l_norm, table)

        clahe = cv2.createCLAHE(clipLimit=3.2, tileGridSize=(4, 4))
        l_clahe = clahe.apply(l_norm)
        merged = cv2.cvtColor(cv2.merge((l_clahe, a_chan, b_chan)), cv2.COLOR_LAB2BGR)
        denoised = cv2.bilateralFilter(merged, d=5, sigmaColor=35, sigmaSpace=35)
        return cls._unsharp_mask(denoised, sigma=1.1, amount=1.7)

    @classmethod
    def _build_plate_variants(cls, plate_crop):
        """Tao 4 bien the anh bien so de FastPlateOCR chon ket qua tot nhat."""
        upscaled = cls._upscale_plate(plate_crop)
        restored_strong = cls.restore_plate_image(upscaled, strong_deglare=True)
        restored_soft = cls.restore_plate_image(upscaled, strong_deglare=False)
        gray = cv2.cvtColor(restored_strong, cv2.COLOR_BGR2GRAY)
        gray_bgr = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)
        return [restored_strong, restored_soft, gray_bgr, upscaled]

    @staticmethod
    def _extract_plate_and_conf(prediction):
        """Lay chuoi bien so va do tin cay trung binh cua cac ky tu."""
        plate = getattr(prediction, "plate", prediction)
        char_probs = getattr(prediction, "char_probs", None)
        if isinstance(prediction, (tuple, list)) and prediction:
            plate = prediction[0]
            if len(prediction) > 1:
                char_probs = prediction[1]

        if char_probs is not None:
            try:
                probs = np.asarray(char_probs, dtype=float)
                if probs.size > 0 and np.isfinite(probs).all():
                    return str(plate), float(np.mean(probs))
            except (TypeError, ValueError, OverflowError):
                pass
        return str(plate), 0.85

    def _read_best_prediction(self, source, det_conf):
        predictions = self.reader.run(source, return_confidence=True)
        if (
            isinstance(predictions, tuple)
            and len(predictions) == 2
            and isinstance(predictions[1], np.ndarray)
        ):
            # FastPlateOCR 1.0 tra ve (danh_sach_bien_so, ma_tran_conf).
            plates, char_probs = predictions
            predictions = zip(plates, char_probs)

        best_plate, best_conf = UNKNOWN_PLATE, 0.0
        for prediction in predictions:
            raw_text, ocr_conf = self._extract_plate_and_conf(prediction)
            plate_number = normalize_plate_number(raw_text)
            total_conf = round(det_conf * ocr_conf, 4)
            if plate_number != UNKNOWN_PLATE and total_conf > best_conf:
                best_plate, best_conf = plate_number, total_conf
        return best_plate, best_conf

    def read(self, plate_crop, det_conf=1.0):
        plate_number, _, _ = self.read_with_conf(plate_crop, det_conf=det_conf)
        return plate_number

    def read_with_conf(self, plate_crop, det_conf=1.0):
        """Tra ve (bien_so_chuan_hoa, det_conf * ocr_conf, anh_bien_so_BGR)."""
        if self.reader_unavailable or plate_crop is None or plate_crop.size == 0:
            return UNKNOWN_PLATE, 0.0, None
        try:
            if self.reader is None:
                from fast_plate_ocr import LicensePlateRecognizer
                self.reader = LicensePlateRecognizer(self.ocr_model_name)

            det_conf = float(det_conf)
            # FastPlateOCR yeu cau mang anh dung che do mau cua model.
            use_rgb = self.reader.config.image_color_mode == "rgb"
            color_code = cv2.COLOR_BGR2RGB if use_rgb else cv2.COLOR_BGR2GRAY
            variants = self._build_plate_variants(plate_crop)

            best_plate, best_conf, best_visual = UNKNOWN_PLATE, 0.0, None
            for variant in variants:
                ocr_image = cv2.cvtColor(variant, color_code)
                plate_number, conf = self._read_best_prediction(ocr_image, det_conf)
                if conf > best_conf:
                    best_plate, best_conf, best_visual = plate_number, conf, variant
                if best_conf >= 0.93:
                    break

            # Thu anh goc neu anh nho da phong to van khong cho bien hop le.
            if best_visual is None and variants[-1] is not plate_crop:
                original = cv2.cvtColor(plate_crop, color_code)
                best_plate, best_conf = self._read_best_prediction(original, det_conf)
                if best_plate != UNKNOWN_PLATE:
                    best_visual = plate_crop

            return best_plate, best_conf, best_visual
        except (ImportError, OSError, RuntimeError, ValueError, cv2.error) as error:
            self.reader_unavailable = self.reader is None
            LOGGER.warning("Khong the doc bien so bang FastPlateOCR: %s", error)
            return UNKNOWN_PLATE, 0.0, None


# Frame drawing and tracking

def draw_id(frame, label, x1, y1):
    height, width = frame.shape[:2]
    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = 0.55
    (text_width, text_height), baseline = cv2.getTextSize(label, font, font_scale, 1)
    x = max(0, min(x1 + 3, width - text_width - 3))
    y = min(max(y1 + text_height + 4, text_height + 2), height - baseline - 2)
    cv2.putText(frame, label, (x, y), font, font_scale, (0, 0, 0), 3, cv2.LINE_AA)
    cv2.putText(frame, label, (x, y), font, font_scale, (255, 255, 255), 1, cv2.LINE_AA)


def draw_sample_text(frame, text, position, scale, color):
    font = cv2.FONT_HERSHEY_SIMPLEX
    cv2.putText(frame, text, position, font, scale, (15, 15, 15), 4)
    cv2.putText(frame, text, position, font, scale, color, 2)


def prepare_lane_overlays(lanes):
    """Precompute int32 contours and colors once instead of every frame."""
    overlays = []
    for name, polygon, allowed in lanes:
        color = (0, 215, 255)
        if allowed == {"car", "truck"}:
            color = (255, 180, 35)
        elif allowed == {"motorbike", "bus"}:
            color = (80, 230, 70)
        contour = np.rint(polygon).astype(np.int32)
        center = tuple(np.rint(contour.mean(axis=0)).astype(int))
        overlays.append((name, contour, color, center))
    return overlays


def draw_lanes(frame, lane_overlays, label_positions=None):
    canvas = frame.copy()
    if not lane_overlays:
        return canvas

    scale = max(0.42, min(1.1, frame.shape[1] / 1450))
    for name, contour, color, center in lane_overlays:
        cv2.polylines(canvas, [contour], True, color, 2, cv2.LINE_AA)
        if label_positions is None:
            draw_id(canvas, name, int(center[0]), int(center[1]))
        else:
            x, y = label_positions[name]
            draw_sample_text(canvas, name, (round(x), round(y)), scale, color)
    return canvas


def vehicle_label(track_id, vehicle_type, lane_name):
    name = VEHICLE_LABELS.get(vehicle_type, "Khong ro loai")
    return f"{name} | ID {track_id} | {lane_name or 'Lan -'}"


def draw_vehicle_tag(frame, label, bbox, occupied, text_color=(255, 255, 255), *,
                     background=False, font_scale=None):
    x1, y1, _, y2 = bbox
    height, width = frame.shape[:2]
    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = font_scale if font_scale is not None else max(0.50, min(0.95, width / 1680))
    thickness = max(2, round(scale * 2))
    padding_x, padding_y = 6, 4
    (text_width, text_height), baseline = cv2.getTextSize(label, font, scale, thickness)
    available_width = max(1, width - 2 * padding_x)
    if text_width > available_width:
        scale *= max(1, available_width - 2) / text_width
        thickness = max(2, round(scale * 2))
        (text_width, text_height), baseline = cv2.getTextSize(label, font, scale, thickness)
    tag_width = text_width + 2 * padding_x
    tag_height = text_height + baseline + 2 * padding_y
    x = max(0, min(x1, width - tag_width))
    tops = (y1 - tag_height - 3, y1 + 3, y2 + 3, y2 - tag_height - 3)
    candidates = [max(0, min(top, height - tag_height)) for top in tops]

    def overlap(top):
        return sum(
            max(0, min(x + tag_width, right) - max(x, left))
            * max(0, min(top + tag_height, bottom) - max(top, other_top))
            for left, other_top, right, bottom in occupied
        )

    top = min(candidates, key=overlap)
    right, bottom = x + tag_width, top + tag_height
    occupied.append((x, top, right, bottom))
    origin = (x + padding_x, top + padding_y + text_height)
    if background:
        fill = (15, 15, 15) if background is True else background
        cv2.rectangle(frame, (x, top), (right - 1, bottom - 1), fill, cv2.FILLED)
    cv2.putText(frame, label, origin, font, scale, text_color, thickness, cv2.LINE_AA)


def draw_non_motorized_box(canvas, bbox, track_id, label_text):
    """Ve khung bao mau xanh duong nhat cho Nguoi di bo / Xe dap."""
    x1, y1, x2, y2 = (round(v) for v in bbox)
    cv2.rectangle(canvas, (x1, y1), (x2, y2), LIGHT_BLUE_COLOR, 2, cv2.LINE_AA)

    tag = f"{label_text} | ID {track_id}" if track_id is not None else label_text
    scale = max(0.45, min(0.75, canvas.shape[1] / 1800))
    (text_w, text_h), baseline = cv2.getTextSize(
        tag, cv2.FONT_HERSHEY_SIMPLEX, scale, 1
    )
    top = max(text_h + baseline + 6, y1)
    cv2.rectangle(
        canvas,
        (x1, top - text_h - baseline - 6),
        (x1 + text_w + 8, top),
        LIGHT_BLUE_COLOR,
        -1,
    )
    cv2.putText(
        canvas,
        tag,
        (x1 + 4, top - baseline - 3),
        cv2.FONT_HERSHEY_SIMPLEX,
        scale,
        (20, 20, 20),
        1,
        cv2.LINE_AA,
    )


def has_red_light_config(config):
    return "redLight" in config or (
        bool(config.get("stopLine")) and any(key in config for key in ("redLightIntervals", "intervals", "mode"))
    )


class TrafficDetector:
    def __init__(self, session_id, roi_config, device="cpu", model_path=MODEL_PATH,
                 *, auto_speed=None, speed_limit_kmh=None, frame_shape=None,
                 enable_wrong_lane=True, enable_wrong_way=True):
        if not isinstance(session_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", session_id):
            raise ValueError("session_id chi gom chu, so, dau gach ngang hoac gach duoi.")
        self.session_id = session_id
        self.device = device
        self.plates = PlateRecognizer(PLATE_MODEL_PATH, device)
        lane_config = roi_config if enable_wrong_lane else {}
        self.rule = WrongLaneRule(lane_config)
        self.lane_overlays = prepare_lane_overlays(self.rule.lanes)

        self.wrong_way_rule = None
        wrong_way_config = roi_config.get("wrongWay") or {}
        if enable_wrong_way and wrong_way_config.get("enabled", True):
            rule = WrongWayRule.from_config(roi_config, frame_shape)
            if rule.lanes:
                self.wrong_way_rule = rule

        self.red_light = None
        if has_red_light_config(roi_config):
            self.red_light = RedLightRule.from_config(roi_config, frame_shape)
        self.light_model = None

        speed_config = _enabled_speed_config(roi_config)
        self._auto_speed_from_config = speed_config is not None
        if speed_config is not None:
            fallback_limit = 40.0 if speed_limit_kmh is None else speed_limit_kmh
            speed_limit_kmh = float(speed_config.get("limit", speed_config.get("speedLimit", fallback_limit)))

        calibration = roi_config.get("speedCalibration")
        self.speed = None
        if auto_speed is None and speed_config is None and calibration is not None:
            self.speed = SpeedEstimator(calibration)
        self.auto_speed = auto_speed
        self.speeding = None
        if speed_limit_kmh is not None:
            if self.auto_speed is None and self.speed is None and not self._auto_speed_from_config:
                raise ValueError("Can bo uoc tinh toc do de kiem tra vuot toc do.")
            self.speeding = SpeedingRule(speed_limit_kmh)

        self.violated_ids = {
            WRONG_LANE: set(),
            RED_LIGHT: self.red_light.violated_ids if self.red_light is not None else set(),
            SPEEDING: self.speeding.violated_ids if self.speeding is not None else set(),
            WRONG_WAY: self.wrong_way_rule.violated_ids if self.wrong_way_rule is not None else set(),
        }
        self.label_positions = None
        if self.rule.sample_style is not None:
            self.label_positions = {
                name: lane.get("labelPosition", polygon.mean(axis=0))
                for (name, polygon, _), lane in zip(self.rule.lanes, lane_config.get("lanes") or [])
            }
        self.model = YOLO(str(model_path))
        # Cache bien so tot nhat theo track_id: {track_id: {"plateNumber": str, "conf": float, "plateImageUrl": str | None}}
        self.track_plates = {}
        self.track_events = {}  # {track_id: [event_dict, ...]}

    def _detect_traffic_lights(self, frame):
        """Chay light_best.pt khi RedLightRule o che do AI."""
        if self.red_light is None or self.red_light.mode != "ai":
            return []
        if self.light_model is None:
            if not LIGHT_MODEL_PATH.exists():
                LOGGER.warning("Khong tim thay model den giao thong: %s", LIGHT_MODEL_PATH)
                return []
            self.light_model = YOLO(str(LIGHT_MODEL_PATH))

        results = self.light_model.predict(frame, device=self.device, conf=0.35, verbose=False)
        if not results or results[0].boxes is None:
            return []

        boxes = results[0].boxes
        names = results[0].names or {}
        coordinates = boxes.xyxy.cpu().tolist()
        class_ids = boxes.cls.int().cpu().tolist()
        confidences = boxes.conf.cpu().tolist()
        return [
            (bbox, names.get(class_id, ""), float(confidence))
            for bbox, class_id, confidence in zip(coordinates, class_ids, confidences)
        ]

    def _draw_red_light_overlay(self, canvas, occupied, frame_width):
        red_light = self.red_light
        state_colors = {
            "red": (0, 0, 255),
            "yellow": (0, 215, 255),
            "green": (65, 200, 85),
            "unknown": (170, 170, 170),
        }
        color = state_colors[red_light.state]
        points = np.rint(red_light.points).astype(np.int32)
        thickness = max(3, round(frame_width / 340))
        if len(points):
            cv2.polylines(canvas, [points], False, (20, 20, 20), thickness + 4, cv2.LINE_AA)
            cv2.polylines(canvas, [points], False, (0, 0, 255), thickness, cv2.LINE_AA)
        for (start_x, start_y), (end_x, end_y) in zip(points, points[1:]):
            occupied.append((
                min(start_x, end_x), min(start_y, end_y) - thickness,
                max(start_x, end_x) + 1, max(start_y, end_y) + thickness + 1,
            ))
        simulated = red_light.cycle is not None and red_light._legacy_signal
        for name, (x1, y1, x2, y2) in red_light.lamps.items():
            border = color if not simulated and name == red_light.state else (120, 120, 120)
            cv2.rectangle(canvas, (x1, y1), (x2 - 1, y2 - 1), border, 1)

        if red_light.light_box is not None:
            x1, y1, x2, y2 = (round(value) for value in red_light.light_box)
            cv2.rectangle(canvas, (x1, y1), (x2, y2), (255, 255, 0), 1, cv2.LINE_AA)

        if red_light.selected_light is not None:
            bbox, light_label, _ = red_light.selected_light
            x1, y1, x2, y2 = (round(value) for value in bbox)
            light_color = (0, 0, 255) if light_label == "light_red" else (0, 220, 0)
            cv2.rectangle(canvas, (x1, y1), (x2, y2), light_color, 2, cv2.LINE_AA)
            label = f"{light_label} ({red_light.consecutive_red_frames}/{red_light.debounce_frames})"
            cv2.putText(
                canvas, label, (x1, max(18, y1 - 6)),
                cv2.FONT_HERSHEY_SIMPLEX, 0.55, light_color, 2, cv2.LINE_AA,
            )

        status = {"red": "DO", "yellow": "VANG", "green": "XANH", "unknown": "CHUA RO"}
        label = f"DEN: {status[red_light.state]}"
        if simulated:
            label += " | MO PHONG"
        draw_vehicle_tag(canvas, label, (8, 2, 8, 2), occupied, color, background=True)

    def _prune_tracks(self, visible_ids):
        self.rule.prune_missing_tracks(visible_ids)
        if self.red_light is not None:
            self.red_light.prune_missing_tracks(visible_ids)
        if self.wrong_way_rule is not None:
            self.wrong_way_rule.prune_tracks(visible_ids)
        if self.speed is not None:
            self.speed.prune_missing_tracks(visible_ids)
        if self.auto_speed is not None:
            self.auto_speed.prune(visible_ids)
        if self.speeding is not None:
            self.speeding.prune_missing_tracks(visible_ids)
        for track_id in self.track_plates.keys() - visible_ids:
            self.track_plates.pop(track_id, None)
        for track_id in self.track_events.keys() - visible_ids:
            self.track_events.pop(track_id, None)

    def process_frame(self, frame, frame_idx, fps):
        fps = video_fps(fps)
        if self._auto_speed_from_config and self.auto_speed is None:
            self.auto_speed = AutoSpeedEstimator(fps)
        result = self.model.track(
            frame, persist=True, tracker="bytetrack.yaml", device=self.device,
            save=False, show=False, verbose=False,
        )[0]

        canvas = draw_lanes(frame, self.lane_overlays, self.label_positions)
        occupied = []
        if self.red_light is not None:
            light_detections = self._detect_traffic_lights(frame)
            self.red_light.update_signal(frame, frame_idx, fps, light_detections=light_detections)
            self._draw_red_light_overlay(canvas, occupied, frame.shape[1])

        annotated = canvas.copy()
        violations = []
        boxes = result.boxes
        if boxes is not None and boxes.id is not None:
            track_ids = boxes.id.int().cpu().tolist()
            coordinates = boxes.xyxy.cpu().tolist()
            class_ids = boxes.cls.int().cpu().tolist()
        else:
            track_ids, coordinates, class_ids = [], [], []

        self._prune_tracks(set(track_ids))
        tags = []

        for track_id, bbox, class_id in zip(track_ids, coordinates, class_ids):
            raw_name = str(result.names.get(class_id, "")).strip().lower()
            non_motorized_label = NON_MOTORIZED_LABELS.get(raw_name)
            if non_motorized_label is not None:
                draw_non_motorized_box(annotated, bbox, track_id, non_motorized_label)
                continue

            vehicle_type = normalize_vehicle_type(raw_name)
            if vehicle_type is None:
                continue

            pixel_bbox = tuple(round(value) for value in bbox)
            cached_plate = self.track_plates.get(track_id)
            has_violation = track_id in self.track_events

            # Quet moi 2 frame cho xe da vi pham neu bien so chua du tin cay.
            urgent_ocr = (
                has_violation
                and frame_idx % 2 == 0
                and (cached_plate is None or cached_plate["conf"] < 0.88)
            )
            # Quet moi 10 frame cho xe chua vi pham de luu bien so vao cache.
            background_ocr = (
                not has_violation
                and frame_idx % 10 == 0
                and (cached_plate is None or cached_plate["conf"] < 0.85)
            )
            if urgent_ocr or background_ocr:
                self._observe_and_cache_plate(frame, pixel_bbox, track_id)

            lane_name, wrong, active = self.rule.observe_frame(
                track_id, bbox, vehicle_type, frame_idx, fps, frame.shape
            )
            if active and track_id not in self.violated_ids[WRONG_LANE]:
                violation = self._save_evidence(
                    frame, canvas, pixel_bbox, track_id, vehicle_type, frame_idx / fps,
                )
                if violation is not None:
                    self.rule.mark_violation(track_id)
                    self.violated_ids[WRONG_LANE].add(track_id)
                    violations.append(violation)

            if self.red_light is not None and track_id not in self.violated_ids[RED_LIGHT]:
                crossing = self.red_light.observe(track_id, bbox, frame_idx, fps)
                if crossing is not None:
                    violation = self._save_evidence(
                        frame, canvas, pixel_bbox, track_id, vehicle_type, crossing, RED_LIGHT,
                    )
                    if violation is not None:
                        self.red_light.mark_violation(track_id)
                        violations.append(violation)

            if self.wrong_way_rule is not None and track_id not in self.violated_ids[WRONG_WAY]:
                left, top, right, bottom = bbox
                center = ((left + right) * 0.5, (top + bottom) * 0.5)
                is_wrong_way, _ = self.wrong_way_rule.check(track_id, center, mark_violation=False)
                if is_wrong_way:
                    violation = self._save_evidence(
                        frame, canvas, pixel_bbox, track_id, vehicle_type, frame_idx / fps, WRONG_WAY,
                    )
                    if violation is not None:
                        self.violated_ids[WRONG_WAY].add(track_id)
                        violations.append(violation)

            x1, y1, x2, y2 = pixel_bbox
            label = vehicle_label(track_id, vehicle_type, lane_name)
            if self.label_positions is not None:
                is_violating = active
                color = (190, 190, 190) if lane_name is None or wrong else (65, 200, 85)
            else:
                is_violating = track_id in self.violated_ids[WRONG_LANE]
                color = (0, 255, 0)
                if not self.rule.lanes and (self.red_light is not None or self.auto_speed is not None):
                    v_name = VEHICLE_LABELS.get(vehicle_type, "Khong ro loai")
                    label = f"{v_name} | ID {track_id}"

            kmh = None
            if self.auto_speed is not None or self.speed is not None:
                if self.auto_speed is not None:
                    kmh = self.auto_speed.observe(
                        track_id, VEHICLE_LABELS[vehicle_type], bbox, frame_idx, frame.shape[0],
                    )
                    prefix = "~"
                else:
                    kmh = self.speed.observe(track_id, bbox, frame_idx, fps, frame.shape[0])
                    prefix = ""
                speed_text = "--"
                if kmh is not None and math.isfinite(kmh):
                    decimals = 1 if self.speeding is not None else 0
                    speed_text = f"{prefix}{kmh:.{decimals}f}"
                label += f" | {speed_text} km/h"

            if is_violating:
                label += f" | {VIOLATION_LABELS[WRONG_LANE]}"
            if track_id in self.violated_ids[RED_LIGHT]:
                is_violating = True
                label += f" | {VIOLATION_LABELS[RED_LIGHT]}"
            if track_id in self.violated_ids[WRONG_WAY]:
                is_violating = True
                label += f" | {VIOLATION_LABELS[WRONG_WAY]}"
            if self.speeding is not None and self.speeding.observe(track_id, kmh, frame_idx, fps):
                is_violating = True
                label += f" | {VIOLATION_LABELS[SPEEDING]}"
                if track_id not in self.violated_ids[SPEEDING]:
                    details = {
                        "speedKmh": kmh,
                        "speedLimitKmh": self.speeding.limit_kmh,
                        "speedSource": "automatic" if self.auto_speed is not None else "calibrated",
                    }
                    violation = self._save_evidence(
                        frame, canvas, pixel_bbox, track_id, vehicle_type, frame_idx / fps,
                        SPEEDING, speed_details=details,
                    )
                    if violation is not None:
                        self.speeding.mark_violation(track_id)
                        violations.append(violation)

            if is_violating:
                color = (0, 0, 255)
            cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 3 if is_violating else 2)
            tags.append((is_violating, pixel_bbox, label, color))

        for _, bbox, label, text_color in sorted(tags, key=lambda tag: not tag[0]):
            draw_vehicle_tag(annotated, label, bbox, occupied, text_color)
        return annotated, violations

    def _save_plate_image(self, track_id, plate_crop):
        """Khoi phuc do net anh bien so roi luu vao uploads/evidence/."""
        EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
        plate_name = f"{self.session_id}_{track_id}_plate.jpg"
        restored_plate = PlateRecognizer.restore_plate_image(plate_crop, strong_deglare=True)
        success, jpeg = cv2.imencode(".jpg", restored_plate, [cv2.IMWRITE_JPEG_QUALITY, 95])
        if not success:
            raise OSError(f"Khong ma hoa duoc anh bien so: {plate_name}")
        (EVIDENCE_DIR / plate_name).write_bytes(jpeg.tobytes())
        return f"/uploads/evidence/{plate_name}"

    def _observe_and_cache_plate(self, original_frame, pixel_bbox, track_id):
        """Cap nhat bien so co conf cao hon va dong bo cac su kien cua xe."""
        x1, y1, x2, y2 = pixel_bbox
        height, width = original_frame.shape[:2]
        x1, y1 = max(0, x1), max(0, y1)
        x2, y2 = min(width - 1, x2), min(height - 1, y2)
        if x1 >= x2 or y1 >= y2:
            return None

        left, top = max(0, x1 - 20), max(0, y1 - 20)
        right, bottom = min(width, x2 + 21), min(height, y2 + 21)
        vehicle_crop = original_frame[top:bottom, left:right]
        plate_crop, det_conf = self.plates.crop_with_conf(
            vehicle_crop, (x1 - left, y1 - top, x2 - left, y2 - top)
        )
        if plate_crop is None:
            return None

        plate_number, total_conf, _ = self.plates.read_with_conf(plate_crop, det_conf=det_conf)
        cached = self.track_plates.get(track_id)

        if plate_number != UNKNOWN_PLATE and (cached is None or total_conf > cached["conf"]):
            plate_url = self._save_plate_image(track_id, plate_crop)
            cached = {
                "plateNumber": plate_number,
                "conf": total_conf,
                "plateImageUrl": plate_url,
            }
            self.track_plates[track_id] = cached

            for event in self.track_events.get(track_id, []):
                plate_changed = (
                    event.get("plateNumber") != plate_number or event.get("plateImageUrl") != plate_url
                )
                event["plateNumber"] = plate_number
                event["plateImageUrl"] = plate_url
                if plate_changed:
                    LOGGER.info(
                        "Da dong bo bien so %s (conf=%.2f) cho track_id=%s (%s)",
                        plate_number, total_conf, track_id, event["violationType"],
                    )
        elif cached is None:
            # Luu tam anh crop bien so du OCR chua doc duoc ky tu.
            plate_url = self._save_plate_image(track_id, plate_crop)
            cached = {
                "plateNumber": UNKNOWN_PLATE,
                "conf": 0.0,
                "plateImageUrl": plate_url,
            }
            self.track_plates[track_id] = cached

        return cached

    def _save_evidence(self, original, canvas, bbox, track_id, vehicle_type, t_sec,
                       violation_type=WRONG_LANE, *, speed_details=None):
        x1, y1, x2, y2 = bbox
        height, width = original.shape[:2]
        x1, y1 = max(0, x1), max(0, y1)
        x2, y2 = min(width - 1, x2), min(height - 1, y2)
        if x1 >= x2 or y1 >= y2:
            return None

        visible_box = (x1, y1, x2, y2)
        red = (0, 0, 255)
        text_red = (0, 0, 185)
        label_background = (248, 248, 248)
        vehicle_name = VEHICLE_LABELS.get(vehicle_type, "Khong ro loai")
        violation_name = VIOLATION_LABELS.get(violation_type, violation_type)
        label = f"{vehicle_name} | ID {track_id} | {violation_name}"

        full = canvas.copy()
        cv2.rectangle(full, (x1, y1), (x2, y2), red, 3)
        draw_vehicle_tag(
            full, label, visible_box, [visible_box], text_red,
            background=label_background, font_scale=max(0.85, width / 850),
        )

        left, top = max(0, x1 - 20), max(0, y1 - 20)
        right, bottom = min(width, x2 + 21), min(height, y2 + 21)
        crop = original[top:bottom, left:right]

        font = cv2.FONT_HERSHEY_SIMPLEX
        scale = max(0.9, max(crop.shape[:2]) / 320)
        thickness = max(2, round(scale * 2))
        padding = max(8, round(scale * 6))
        (text_width, text_height), baseline = cv2.getTextSize(label, font, scale, thickness)
        header_height = text_height + baseline + 2 * padding
        extra_width = max(4, text_width + 2 * padding - crop.shape[1])
        left_pad = extra_width // 2
        crop = cv2.copyMakeBorder(
            crop, header_height, 2, left_pad, extra_width - left_pad,
            cv2.BORDER_CONSTANT, value=label_background,
        )
        crop_x, crop_y = left_pad - left, header_height - top
        cv2.rectangle(crop, (x1 + crop_x, y1 + crop_y), (x2 + crop_x, y2 + crop_y), red, 3)
        text_x = (crop.shape[1] - text_width) // 2
        cv2.putText(
            crop, label, (text_x, text_height + padding), font, scale, text_red, thickness, cv2.LINE_AA,
        )

        cached = self._observe_and_cache_plate(original, visible_box, track_id)
        if cached is None:
            cached = self.track_plates.get(track_id)
        plate_number = cached["plateNumber"] if cached is not None else UNKNOWN_PLATE
        plate_image_url = cached["plateImageUrl"] if cached is not None else None

        prefix = f"{self.session_id}_{track_id}_{violation_type}"
        full_name = f"{prefix}_full.jpg"
        crop_name = f"{prefix}_crop.jpg"

        EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
        for name, image in ((full_name, full), (crop_name, crop)):
            success, jpeg = cv2.imencode(".jpg", image)
            if not success:
                raise OSError(f"Khong ma hoa duoc anh: {name}")
            (EVIDENCE_DIR / name).write_bytes(jpeg.tobytes())

        event = {
            "sessionId": self.session_id,
            "trackId": track_id,
            "vehicleType": vehicle_type,
            "violationType": violation_type,
            "timestampInVideo": round(t_sec, 2),
            "fullImageUrl": f"/uploads/evidence/{full_name}",
            "cropImageUrl": f"/uploads/evidence/{crop_name}",
            "plateNumber": plate_number,
            "plateImageUrl": plate_image_url,
        }
        if speed_details is not None:
            event.update(speed_details)
        self.track_events.setdefault(track_id, []).append(event)
        return event


# Video processing and command-line options

def open_video_capture(video_path):
    capture = cv2.VideoCapture(str(video_path), cv2.CAP_MSMF)
    if not capture.isOpened():
        capture.release()
        capture = cv2.VideoCapture(str(video_path))
    return capture


def track_video(video_path, device="cpu", save=False, *, capture=None):
    model = YOLO(str(MODEL_PATH))
    if capture is not None:
        ok, frame = capture.read()
        while ok:
            yield model.track(
                frame, persist=True, tracker="bytetrack.yaml", device=device,
                save=False, verbose=False,
            )[0]
            ok, frame = capture.read()
        return

    yield from model.track(
        source=str(video_path),
        tracker="bytetrack.yaml",
        stream=True,
        device=device,
        save=save,
        project=str(RUNS_DIR),
        name="ai2_tracking",
        verbose=False,
    )


def draw_track_ids(result):
    frame = result.plot(labels=False, line_width=2)
    boxes = result.boxes
    if boxes is None or boxes.id is None:
        return frame, []

    track_ids = boxes.id.int().cpu().tolist()
    coordinates = boxes.xyxy.int().cpu().tolist()
    class_ids = boxes.cls.int().cpu().tolist()
    for track_id, bbox, class_id in zip(track_ids, coordinates, class_ids):
        raw_name = str(result.names.get(class_id, "")).strip().lower()
        non_motorized_label = NON_MOTORIZED_LABELS.get(raw_name)
        if non_motorized_label is not None:
            draw_non_motorized_box(frame, bbox, track_id, non_motorized_label)
            continue

        x1, y1, _, _ = bbox
        draw_id(frame, f"ID {track_id}", x1, y1)
    return frame, track_ids


def create_writer(output, fps, frame):
    height, width = frame.shape[:2]
    output.parent.mkdir(parents=True, exist_ok=True)
    # Dung truc tiep mp4v tren Windows de tranh loi thieu DLL openh264
    writer = cv2.VideoWriter(
        str(output), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height)
    )
    if not writer.isOpened():
        writer.release()
        raise OSError(f"Khong ghi duoc video: {output}")
    return writer


def run_tracking_demo(video_path, device):
    if not video_path.is_file():
        raise FileNotFoundError(f"Khong tim thay video: {video_path}")

    capture = open_video_capture(video_path)
    output = RUNS_DIR / "ai2_tracking_id" / f"{video_path.stem}_id.mp4"
    writer = None
    seen_ids = set()
    try:
        if not capture.isOpened():
            raise OSError(f"Khong mo duoc video: {video_path}")
        fps = video_fps(capture.get(cv2.CAP_PROP_FPS))
        print("Dang xu ly video...", flush=True)
        for result in track_video(video_path, device=device, capture=capture):
            frame, track_ids = draw_track_ids(result)
            if writer is None:
                writer = create_writer(output, fps, frame)
            writer.write(frame)
            new_ids = set(track_ids) - seen_ids
            if new_ids:
                print("ID xe moi:", sorted(new_ids))
                seen_ids.update(new_ids)
    finally:
        capture.release()
        if writer is not None:
            writer.release()

    if writer is None:
        raise OSError(f"Video khong co khung hinh doc duoc: {video_path}")
    print(f"Da luu video: {output}")
    print(f"Tong so ID: {len(seen_ids)}")


def pick_lane(frame, title="Bam 4 goc lan xe | Enter: Xac nhan | R: Chon lai | Esc: Thoat"):
    height, width = frame.shape[:2]
    scale = min(1.0, 1150 / width, 650 / height)
    preview = cv2.resize(frame, (round(width * scale), round(height * scale)))
    preview_height, preview_width = preview.shape[:2]
    points = []

    def add_point(event, x, y, flags, param):
        if event == cv2.EVENT_LBUTTONDOWN and len(points) < 4:
            points.append((x, y))

    cv2.imshow(title, preview)
    cv2.setMouseCallback(title, add_point)
    try:
        while True:
            view = preview.copy()
            for index, point in enumerate(points, start=1):
                cv2.circle(view, point, 5, (0, 215, 255), -1)
                draw_id(view, str(index), *point)
            if len(points) >= 2:
                cv2.polylines(view, [np.asarray(points, dtype=np.int32)], len(points) == 4,
                              (0, 215, 255), 2)
            cv2.imshow(title, view)
            key = cv2.waitKey(25) & 0xFF
            if key == 27:
                return None
            try:
                visible = cv2.getWindowProperty(title, cv2.WND_PROP_VISIBLE)
            except cv2.error:
                return None
            if visible < 1:
                return None
            if key in (ord("r"), ord("R")):
                points.clear()
            if key in (10, 13) and len(points) == 4:
                if cv2.isContourConvex(np.asarray(points, dtype=np.int32)):
                    return [[round(x * width / preview_width), round(y * height / preview_height)]
                            for x, y in points]
                print("Hay bam 4 goc theo thu tu quanh vien vung. Nhan R de chon lai.")
    finally:
        try:
            cv2.destroyWindow(title)
        except cv2.error:
            pass


def load_roi_config(path, frame_shape):
    config = json.loads(path.read_text(encoding="utf-8-sig"))
    reference = config.pop("referenceSize", None)
    if reference is None:
        return config

    ref_width, ref_height = reference["width"], reference["height"]
    if not all(math.isfinite(value) and value > 0 for value in (ref_width, ref_height)):
        raise ValueError("referenceSize phai co width va height lon hon 0.")
    height, width = frame_shape[:2]
    scale_x, scale_y = width / ref_width, height / ref_height
    for lane in config.get("lanes") or []:
        lane["polygon"] = [[x * scale_x, y * scale_y] for x, y in lane["polygon"]]
        if "labelPosition" in lane:
            x, y = lane["labelPosition"]
            lane["labelPosition"] = [x * scale_x, y * scale_y]
    if "sampleOverlay" in config:
        config["sampleOverlay"]["sideMargin"] *= scale_x
    if "speedCalibration" in config:
        calibration = config["speedCalibration"]
        calibration["imagePoints"] = [
            [x * scale_x, y * scale_y] for x, y in calibration["imagePoints"]
        ]
    if has_red_light_config(config):
        settings = config.get("redLight") or config
        line_config = settings if settings.get("stopLine") else config
        stop_line = line_config.get("stopLine")
        if stop_line and not all(0 <= value <= 1 for point in stop_line for value in point):
            line_config["stopLine"] = [[x * scale_x, y * scale_y] for x, y in stop_line]

        light_box = settings.get("lightBox")
        if light_box and not all(0 <= value <= 1 for value in light_box):
            x1, y1, x2, y2 = light_box
            settings["lightBox"] = [x1 * scale_x, y1 * scale_y, x2 * scale_x, y2 * scale_y]

        if settings.get("lamps"):
            settings["lamps"] = {
                name: [x1 * scale_x, y1 * scale_y, x2 * scale_x, y2 * scale_y]
                for name, (x1, y1, x2, y2) in settings["lamps"].items()
            }
        settings["lineMargin"] = settings.get("lineMargin", 3) * scale_y
    return config


def calibrate_speed(args):
    capture = open_video_capture(args.video)
    try:
        ok, frame = capture.read()
    finally:
        capture.release()
    if not ok:
        raise OSError(f"Khong doc duoc video: {args.video}")

    print("Bam theo thu tu: xa trai, xa phai, gan phai, gan trai.", flush=True)
    points = pick_lane(frame, "Hieu chinh toc do | Enter: Luu | R: Chon lai | Esc: Thoat")
    if points is None:
        return
    height, width = frame.shape[:2]
    config = {
        "referenceSize": {"width": width, "height": height},
        "speedCalibration": {
            "imagePoints": points,
            "widthMeters": args.road_width,
            "lengthMeters": args.road_length,
        },
    }
    SpeedEstimator(config["speedCalibration"])
    with args.calibrate_speed.open("x", encoding="utf-8") as output:
        json.dump(config, output, indent=2)
        output.write("\n")
    print(f"Da luu hieu chinh toc do: {args.calibrate_speed.resolve()}")


def run_wrong_lane_demo(args):
    capture = open_video_capture(args.video)
    writer = None
    recorded_violations = []
    try:
        ok, frame = capture.read()
        if not ok:
            raise OSError(f"Khong doc duoc video: {args.video}")
        fps = video_fps(capture.get(cv2.CAP_PROP_FPS))
        if args.pick_lane:
            polygon = pick_lane(frame)
            if polygon is None:
                return
            config = {"lanes": [{"laneName": "Lan demo", "polygon": polygon,
                                 "allowedVehicles": args.allowed}]}
        elif args.roi:
            config = load_roi_config(args.roi, frame.shape)
        else:
            config = {}

        selected_rules = {rule.replace("_", "-") for rule in getattr(args, "rules", ["lane"])}
        lane_selected = "all" in selected_rules or "lane" in selected_rules
        wrong_way_selected = "all" in selected_rules or "wrong-way" in selected_rules
        speed_selected = "all" in selected_rules or "speed" in selected_rules
        speed_path = getattr(args, "speed_calibration", None)
        if speed_selected and speed_path is not None:
            speed_config = load_roi_config(speed_path, frame.shape).get("speedCalibration")
            if speed_config is None:
                raise ValueError(f"Khong tim thay speedCalibration trong {speed_path}.")
            config["speedCalibration"] = speed_config

        if "all" not in selected_rules:
            if not lane_selected and not wrong_way_selected:
                config.pop("lanes", None)
            if "red-light" not in selected_rules:
                config.pop("redLight", None)
                config.pop("stopLine", None)
        if not speed_selected:
            config.pop("speedCalibration", None)
            config.pop("speedConfig", None)

        speed_limit_kmh = getattr(args, "speed_limit", None) if speed_selected else None
        auto_speed = None
        if speed_selected and (
            getattr(args, "auto_speed", False) or (speed_limit_kmh is not None and "speedCalibration" not in config)
        ):
            auto_speed = AutoSpeedEstimator(fps)

        lane_enabled = lane_selected and bool(config.get("lanes"))
        red_light_enabled = has_red_light_config(config)
        speed_enabled = (
            auto_speed is not None or "speedCalibration" in config or _enabled_speed_config(config) is not None
        )
        detector = TrafficDetector(
            f"demo_{uuid4().hex[:12]}", config, device=args.device,
            auto_speed=auto_speed, speed_limit_kmh=speed_limit_kmh, frame_shape=frame.shape,
            enable_wrong_lane=lane_selected, enable_wrong_way=wrong_way_selected,
        )
        wrong_way_enabled = detector.wrong_way_rule is not None
        if not (lane_enabled or red_light_enabled or wrong_way_enabled or speed_enabled):
            raise ValueError("Cau hinh can co lan duong, den giao thong, huong di hoac vung do toc do.")

        speeding_enabled = detector.speeding is not None
        modes = []
        if red_light_enabled:
            modes.append("red_light")
        elif lane_enabled:
            modes.append("wrong_lane")
        if wrong_way_enabled:
            modes.append("wrong_way")
        if speeding_enabled:
            modes.append("speeding")
        elif speed_enabled:
            modes.append("speed_auto" if auto_speed is not None else "speed")
        mode = "_".join(modes)

        output = RUNS_DIR / f"ai2_{mode}" / f"{args.video.stem}_{mode}.mp4"
        writer = create_writer(output, fps, frame)
        frame_idx = 0
        while ok and (args.seconds is None or frame_idx / fps < args.seconds):
            annotated, violations = detector.process_frame(frame, frame_idx, fps)
            writer.write(annotated)
            recorded_violations.extend(violations)
            for violation in violations:
                message = (
                    f"{violation['violationType']} | ID {violation['trackId']} | "
                    f"{violation['vehicleType']} | {violation['timestampInVideo']:.2f}s"
                )
                if violation["violationType"] == SPEEDING:
                    prefix = "~" if violation["speedSource"] == "automatic" else ""
                    message += (
                        f" | {prefix}{violation['speedKmh']:.1f} km/h"
                        f" | Gioi han {violation['speedLimitKmh']:g} km/h"
                    )
                message += f" | Bien so {violation['plateNumber']}"
                print(message, flush=True)
            frame_idx += 1
            if frame_idx % 100 == 0:
                print(f"Da xu ly {frame_idx} khung hinh.", flush=True)
            ok, frame = capture.read()
    except KeyboardInterrupt:
        if writer is None:
            raise
        print("\nDa dung xu ly video.", flush=True)
    finally:
        capture.release()
        if writer is not None:
            writer.release()

    report_path = output.with_name(f"{output.stem}_violations.json")
    temp_path = report_path.with_name(f".violations-{uuid4().hex}.tmp")
    try:
        text = json.dumps(recorded_violations, ensure_ascii=False, indent=2, allow_nan=False)
        temp_path.write_text(text + "\n", encoding="utf-8")
        temp_path.replace(report_path)
    finally:
        temp_path.unlink(missing_ok=True)

    if red_light_enabled or lane_enabled or wrong_way_enabled:
        summary = "Tong so loi" if red_light_enabled or wrong_way_enabled or speeding_enabled else "Tong so loi sai lan"
        print(f"{summary}: {len(recorded_violations)}")
    if speeding_enabled:
        total_speeding = sum(event["violationType"] == SPEEDING for event in recorded_violations)
        print(f"Tong so loi vuot toc do: {total_speeding}")
    print(f"Da luu video: {output}")
    print(f"Da luu JSON: {report_path}")


def main():
    parser = argparse.ArgumentParser(description="Theo doi xe va thu quy tac giao thong.")
    parser.add_argument("--video", type=Path, default=TEST_VIDEO)
    parser.add_argument("--device", default="cpu")
    lane_source = parser.add_mutually_exclusive_group()
    lane_source.add_argument("--pick-lane", action="store_true", help="Bam 4 goc lan tren anh.")
    lane_source.add_argument("--roi", type=Path, help="Duong dan file JSON theo cau truc roiConfig.")
    lane_source.add_argument("--calibrate-speed", type=Path,
                             help="Chon vung do toc do va luu vao file JSON moi.")
    speed_source = parser.add_mutually_exclusive_group()
    speed_source.add_argument("--speed-calibration", type=Path,
                              help="File JSON hieu chinh toc do cho ca khung hinh.")
    speed_source.add_argument("--auto-speed", action="store_true",
                              help="Uoc tinh toc do tu kich thuoc tham chieu cua xe.")
    parser.add_argument("--speed-limit", type=float, nargs="?", const=30.0,
                        help="Bat bao loi vuot toc do theo gioi han km/h (mac dinh 30).")
    parser.add_argument("--road-width", type=float, help="Chieu rong thuc cua vung do (met).")
    parser.add_argument("--road-length", type=float, help="Chieu dai thuc cua vung do (met).")
    parser.add_argument("--allowed", choices=VEHICLE_TYPES, nargs="+",
                        help="Loai xe duoc di trong lan chon bang --pick-lane.")
    parser.add_argument("--seconds", type=float, help="Gioi han so giay video de chay thu.")
    parser.add_argument(
        "--rules",
        choices=("all", "lane", "red-light", "red_light", "wrong-way", "wrong_way", "speed"),
        nargs="+",
        default=["lane"],
        help="Chon luat tu file --roi (mac dinh: lane, VD: --rules wrong_way, --rules lane speed).",
    )
    args = parser.parse_args()

    if args.seconds is not None and (not math.isfinite(args.seconds) or args.seconds <= 0):
        parser.error("--seconds phai lon hon 0.")
    if args.speed_limit is not None and (not math.isfinite(args.speed_limit) or args.speed_limit <= 0):
        parser.error("--speed-limit phai lon hon 0.")
    if args.pick_lane and args.allowed is None:
        parser.error("--pick-lane can them --allowed de khai bao loai xe duoc phep.")
    if args.calibrate_speed:
        dimensions = (args.road_width, args.road_length)
        if not all(value is not None and math.isfinite(value) and value > 0 for value in dimensions):
            parser.error("--calibrate-speed can --road-width va --road-length lon hon 0.")
        if args.calibrate_speed.exists():
            parser.error(f"{args.calibrate_speed} da ton tai. Hay chon ten file moi.")
        calibrate_speed(args)
    elif args.pick_lane or args.roi or args.speed_calibration or args.auto_speed or args.speed_limit is not None:
        run_wrong_lane_demo(args)
    else:
        run_tracking_demo(args.video, args.device)


if __name__ == "__main__":
    main()

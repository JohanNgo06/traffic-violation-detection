from contextlib import asynccontextmanager
import gc
import logging
import math
import threading
from pathlib import Path
from typing import Any

import anyio
import cv2
import requests
import torch
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict
from ultralytics import YOLO

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger('ai_worker')

ROOT = Path(__file__).resolve().parent.parent
WEIGHTS_DIR = ROOT / 'ai_worker' / 'weights'
VIDEO_DIR = (ROOT / 'uploads' / 'videos').resolve()
WEBHOOK_URL = 'http://localhost:5000/api/violations'
SYNC_PLATE_URL = 'http://localhost:5000/api/violations/sync-plate'
UNKNOWN_PLATE = 'UNKNOWN'

# Neu AI 2 chua cung cap lop TrafficDetector, dung YOLO de test API.
try:
    from ai_worker.detector import TrafficDetector
except ImportError as exc:
    logger.warning('Dung Fallback vi khong import duoc TrafficDetector: %s', exc)

    class TrafficDetector:
        """Nhan dien xe co ban, khong sinh vi pham gia."""

        def __init__(self, session_id, roi_config, device='cpu', **_kwargs):
            self.session_id = session_id
            self.roi_config = roi_config
            self.device = device
            self.model = None

        def process_frame(self, frame, frame_idx, fps):
            """Ve ket qua YOLO len frame BGR va tra danh sach loi rong."""
            model = self.model or YOLO(str(WEIGHTS_DIR / 'best.pt'))
            result = model.predict(frame, device=self.device, verbose=False)[0]
            return result.plot(), []


# Singleton giu duy nhat 1 ban sao cac model suot vong doi server.
SHARED_MODELS: dict[str, Any] = {
    'device': 'cpu',
    'vehicle_model': None,
    'plate_model': None,
    'light_model': None,
    'ocr_reader': None,
}


def load_singleton_models():
    """Nap san 3 model YOLO + FastPlateOCR (CPU) 1 lan duy nhat luc khoi dong."""
    device = 'cuda:0' if torch.cuda.is_available() else 'cpu'
    SHARED_MODELS['device'] = device
    logger.info('Khoi tao Singleton Models: YOLO=%s | FastPlateOCR=cpu', device)

    model_files = {
        'vehicle_model': WEIGHTS_DIR / 'best.pt',
        'plate_model': WEIGHTS_DIR / 'plate_best.pt',
        'light_model': WEIGHTS_DIR / 'light_best.pt',
    }
    for key, path in model_files.items():
        if path.is_file():
            SHARED_MODELS[key] = YOLO(str(path))
            logger.info('Da nap %s (%s)', key, path.name)
        else:
            logger.warning('Khong tim thay file trong so: %s', path)

    try:
        from fast_plate_ocr import LicensePlateRecognizer
        SHARED_MODELS['ocr_reader'] = LicensePlateRecognizer(
            'cct-xs-v1-global-model',
            device='cpu',
        )
        logger.info('Da nap FastPlateOCR tren ONNX Runtime CPU')
    except Exception as exc:
        logger.warning('Khong the nap FastPlateOCR luc khoi dong: %s', exc)


def release_memory():
    """Thu gom doi tuong Python va giai phong cache CUDA khong con dung."""
    gc.collect()
    if torch.cuda.is_available():
        try:
            torch.cuda.empty_cache()
        except Exception:
            logger.exception('Khong the don CUDA cache')


def attach_singleton_models(detector: Any):
    """Truyen tham chieu Singleton model vao TrafficDetector, tranh nap trung lap."""
    if SHARED_MODELS['vehicle_model'] is not None:
        detector.model = SHARED_MODELS['vehicle_model']

    plates = getattr(detector, 'plates', None)
    if plates is not None:
        if SHARED_MODELS['plate_model'] is not None:
            plates.model = SHARED_MODELS['plate_model']
        if SHARED_MODELS['ocr_reader'] is not None:
            plates.reader = SHARED_MODELS['ocr_reader']

    if SHARED_MODELS['light_model'] is not None:
        detector.light_model = SHARED_MODELS['light_model']

    # Giai phong ngay doi tuong YOLO tam duoc tao trong __init__ cua TrafficDetector.
    gc.collect()


def reset_detector_tracking(detector: Any):
    """Don sach bo nho tracking cua phien ma van giu nguyen cac Singleton model."""
    if detector is None:
        return

    for attr in ('track_plates', 'track_events'):
        mapping = getattr(detector, attr, None)
        if isinstance(mapping, dict):
            mapping.clear()

    violated_ids = getattr(detector, 'violated_ids', None)
    if isinstance(violated_ids, dict):
        for id_set in violated_ids.values():
            if isinstance(id_set, set):
                id_set.clear()

    rule = getattr(detector, 'rule', None)
    if rule is not None:
        for attr in ('track_history', 'last_seen', 'wrong_streak', 'violated_records'):
            collection = getattr(rule, attr, None)
            if hasattr(collection, 'clear'):
                collection.clear()

    red_light = getattr(detector, 'red_light', None)
    if red_light is not None:
        for attr in ('previous_side', 'pending_crossings', 'last_seen', 'violated_ids'):
            collection = getattr(red_light, attr, None)
            if hasattr(collection, 'clear'):
                collection.clear()
        red_light.consecutive_red_frames = 0
        red_light.ai_is_red = False
        red_light.selected_light = None
        red_light.signal_frame = None
        red_light.red_start = None

    wrong_way = getattr(detector, 'wrong_way_rule', None)
    if wrong_way is not None:
        for attr in ('prev_centers', 'wrong_way_streaks', 'violated_ids'):
            collection = getattr(wrong_way, attr, None)
            if hasattr(collection, 'clear'):
                collection.clear()

    speed = getattr(detector, 'speed', None)
    if speed is not None and hasattr(speed, 'history'):
        speed.history.clear()

    auto_speed = getattr(detector, 'auto_speed', None)
    if auto_speed is not None and hasattr(auto_speed, 'histories'):
        auto_speed.histories.clear()

    speeding = getattr(detector, 'speeding', None)
    if speeding is not None:
        for attr in ('above_limit', 'violated_ids'):
            collection = getattr(speeding, attr, None)
            if hasattr(collection, 'clear'):
                collection.clear()

    # Reset ByteTrack tracker ben trong Ultralytics predictor.
    model = getattr(detector, 'model', None)
    predictor = getattr(model, 'predictor', None)
    if predictor is not None and hasattr(predictor, 'trackers'):
        for tracker in predictor.trackers:
            if hasattr(tracker, 'reset'):
                tracker.reset()


@asynccontextmanager
async def lifespan(app: FastAPI):
    load_singleton_models()
    yield
    with sessions_lock:
        for sid, state in list(active_sessions.items()):
            cleanup_session(sid, state)
    SHARED_MODELS.clear()
    release_memory()


app = FastAPI(
    title='Traffic Violation AI Server',
    version='1.0.0',
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=['http://localhost:5000', 'http://localhost:5173'],
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)

# Khoa bao ve dictionary khi start/stop/stream chay dong thoi.
active_sessions: dict[str, dict[str, Any]] = {}
sessions_lock = threading.RLock()
start_lock = threading.Lock()


class StartRequest(BaseModel):
    model_config = ConfigDict(extra='allow')

    userId: str | None = None
    videoPath: str
    roiConfig: dict[str, Any]


class StartBodyRequest(BaseModel):
    model_config = ConfigDict(extra='allow')

    userId: str | None = None
    sessionId: str
    videoPath: str
    roiConfig: dict[str, Any]


# Giu alias StartSessionRequest phong truong hop module khac import theo ten nay.
StartSessionRequest = StartBodyRequest


class StopBodyRequest(BaseModel):
    model_config = ConfigDict(extra='allow')

    sessionId: str


def resolve_video_path(video_path: str) -> Path:
    raw = Path(video_path)
    try:
        if raw.is_absolute():
            path = raw.resolve()
        else:
            relative = video_path.replace('\\', '/').lstrip('/')
            path = (ROOT / relative).resolve()
    except (OSError, ValueError, RuntimeError) as exc:
        raise HTTPException(400, 'Invalid video path') from exc
    if not path.is_relative_to(VIDEO_DIR):
        raise HTTPException(400, 'Video must be inside uploads/videos')
    if not path.is_file():
        raise HTTPException(404, 'Video not found')
    if path.suffix.lower() != '.mp4':
        raise HTTPException(400, 'Only MP4 videos are supported')
    return path


def cleanup_session(session_id: str, state: dict):
    """Don phien dung mot lan va xoa bo nho tracking; giu nguyen Singleton models."""
    with sessions_lock:
        if state.get('cleaned'):
            return
        state['cleaned'] = True
        state['is_running'] = False
        detector = state.get('detector')
        try:
            reset_detector_tracking(detector)
        except Exception:
            logger.exception('Loi khi don bo nho tracking phien %s', session_id)
        state['detector'] = None
        state.get('sent_plates', {}).clear()
        if active_sessions.get(session_id) is state:
            active_sessions.pop(session_id, None)
    release_memory()
    logger.info('Da don phien %s', session_id)


def stop_session(session_id: str):
    """Bao dung; don tracking ngay lap tuc va giai phong phien an toan."""
    with sessions_lock:
        state = active_sessions.get(session_id)
        if state is None:
            return
        state['is_running'] = False
        streaming = state['streaming']
        detector = state.get('detector')
        try:
            reset_detector_tracking(detector)
        except Exception:
            logger.exception('Loi reset tracking khi goi /stop cho phien %s', session_id)
    if not streaming:
        cleanup_session(session_id, state)


def is_running(session_id: str, state: dict) -> bool:
    """Kiem tra phien con chay va chua bi thay bang phien moi."""
    with sessions_lock:
        return active_sessions.get(session_id) is state and state['is_running']


def get_video_frame_shape(video_path: Path) -> tuple[int, int] | None:
    """Lay (height, width) cua video de quy doi toa do chuan hoa [0, 1] tu RoiCanvas.jsx."""
    cap = cv2.VideoCapture(str(video_path))
    try:
        if not cap.isOpened():
            return None
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        if width > 0 and height > 0:
            return (height, width)
        ok, frame = cap.read()
        return frame.shape[:2] if ok and frame is not None else None
    finally:
        cap.release()


def _init_session(
    session_id: str,
    video_path_str: str,
    roi_config: dict[str, Any],
    user_id: str | None = None,
):
    """Kiem tra video, dung phien cu va tao detector dung chung Singleton models."""
    video_path = resolve_video_path(video_path_str)
    resolved_user_id = user_id or roi_config.get('userId')
    frame_shape = get_video_frame_shape(video_path)

    with start_lock:
        stop_session(session_id)
        try:
            detector = TrafficDetector(
                session_id=session_id,
                roi_config=roi_config,
                device=SHARED_MODELS['device'],
                frame_shape=frame_shape,
            )
            attach_singleton_models(detector)
            reset_detector_tracking(detector)
        except Exception as exc:
            logger.exception('Khoi tao detector that bai: %s', session_id)
            release_memory()
            raise HTTPException(500, 'Cannot initialize TrafficDetector') from exc
        with sessions_lock:
            active_sessions[session_id] = {
                'user_id': resolved_user_id,
                'video_path': str(video_path),
                'roi_config': roi_config,
                'detector': detector,
                'sent_plates': {},  # {track_id: last_sent_license_plate}
                'is_running': True,
                'streaming': False,
                'cleaned': False,
            }
    return {
        'message': 'Started',
        'sessionId': session_id,
        'streamUrl': f'http://localhost:8000/stream/{session_id}',
    }


@app.get('/health')
def health():
    """Tra danh sach ID cua cac phien dang hoat dong."""
    with sessions_lock:
        ids = [sid for sid, state in active_sessions.items() if state['is_running']]
    return {'status': 'ok', 'active_sessions': ids}


@app.post('/sessions/{session_id}/start')
def start_session(session_id: str, body: StartRequest):
    return _init_session(session_id, body.videoPath, body.roiConfig, body.userId)


@app.post('/start')
def start_session_from_backend(body: StartBodyRequest):
    return _init_session(body.sessionId, body.videoPath, body.roiConfig, body.userId)


def _build_speed_details(violation: dict[str, Any]) -> dict[str, Any] | None:
    if isinstance(violation.get('speedDetails'), dict):
        return violation['speedDetails']
    if any(key in violation for key in ('speedKmh', 'speedLimitKmh', 'speedSource')):
        return {
            'speedKmh': violation.get('speedKmh'),
            'speedLimitKmh': violation.get('speedLimitKmh'),
            'speedSource': violation.get('speedSource'),
        }
    return None


def send_violation(session_id: str, state: dict[str, Any], violation: dict[str, Any]):
    """Gui day du goi JSON vi pham v2 sang Backend; loi Node.js khong lam ngat video."""
    try:
        track_id = int(violation['trackId'])
        license_plate = (
            violation.get('licensePlate')
            or violation.get('plateNumber')
            or UNKNOWN_PLATE
        )

        payload: dict[str, Any] = {
            'userId': violation.get('userId') or state.get('user_id'),
            'sessionId': session_id,
            'trackId': track_id,
            'vehicleType': violation['vehicleType'],
            'violationType': violation['violationType'],
            'licensePlate': license_plate,
            'plateImageUrl': violation.get('plateImageUrl'),
            'fullImageUrl': violation['fullImageUrl'],
            'cropImageUrl': violation['cropImageUrl'],
            'timestampInVideo': float(violation['timestampInVideo']),
            'speedDetails': _build_speed_details(violation),
        }

        # Giu nguyen cac truong mo rong detector tra ve.
        mapped_keys = {
            'plateNumber', 'speedKmh', 'speedLimitKmh', 'speedSource', *payload.keys()
        }
        for key, value in violation.items():
            if key not in mapped_keys:
                payload[key] = value

        # Giu gia tri cu neu Backend khong xac nhan webhook moi.
        sent_plates = state.setdefault('sent_plates', {})
        sent_plates.setdefault(track_id, license_plate)
        response = requests.post(WEBHOOK_URL, json=payload, timeout=2)
        response.raise_for_status()
        sent_plates[track_id] = license_plate
    except Exception as exc:
        logger.warning('Gui webhook that bai (phien %s): %s', session_id, exc)


def sync_updated_plates(session_id: str, state: dict[str, Any]):
    """Dong bo bien so moi doc duoc cho cac track da gui vi pham."""
    detector = state.get('detector')
    if detector is None:
        return

    track_plates = getattr(detector, 'track_plates', None) or {}
    sent_plates = state.get('sent_plates', {})
    for track_id, sent_plate in list(sent_plates.items()):
        cached = track_plates.get(track_id)
        if not cached:
            continue

        latest_plate = cached.get('plateNumber') or UNKNOWN_PLATE
        if latest_plate == UNKNOWN_PLATE or latest_plate == sent_plate:
            continue

        patch_payload = {
            'userId': state.get('user_id'),
            'sessionId': session_id,
            'trackId': int(track_id),
            'licensePlate': latest_plate,
            'plateImageUrl': cached.get('plateImageUrl'),
        }
        try:
            response = requests.patch(SYNC_PLATE_URL, json=patch_payload, timeout=2)
            response.raise_for_status()
            sent_plates[track_id] = latest_plate
            logger.info(
                'Da dong bo muon bien so %s cho trackId=%s (phien %s)',
                latest_plate,
                track_id,
                session_id,
            )
        except Exception as exc:
            logger.warning(
                'Sync plate that bai (phien %s, trackId=%s): %s',
                session_id,
                track_id,
                exc,
            )


def process_next_frame(cap, state: dict, frame_idx: int, fps: float, session_id: str):
    """Doc frame, chay AI, gui loi moi, dong bo bien so muon roi nen JPEG trong worker thread."""
    ok, frame = cap.read()
    if not ok:
        return False, None
    annotated_frame, new_violations = state['detector'].process_frame(frame, frame_idx, fps)
    for violation in new_violations:
        if not is_running(session_id, state):
            break
        send_violation(session_id, state, violation)

    if is_running(session_id, state):
        sync_updated_plates(session_id, state)

    if not is_running(session_id, state):
        return False, None
    ok, encoded = cv2.imencode('.jpg', annotated_frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
    if not ok:
        logger.warning('Khong nen duoc frame %s', frame_idx)
        return True, None
    return True, encoded.tobytes()


def finish_stream(session_id: str, state: dict, cap):
    """Dong VideoCapture truoc khi giai phong detector va bo nho."""
    with sessions_lock:
        if state.get("capture_closed"):
            return
        state["capture_closed"] = True
    try:
        cap.release()
    finally:
        cleanup_session(session_id, state)


async def generate_frames(session_id: str, state: dict, cap, fps: float):
    """Phat MJPEG; luon don tai nguyen khi het video, stop hoac mat client."""
    frame_idx = 0
    try:
        while is_running(session_id, state):
            with anyio.CancelScope(shield=True):
                has_frame, jpeg = await anyio.to_thread.run_sync(
                    process_next_frame, cap, state, frame_idx, fps, session_id
                )
            if not has_frame or not is_running(session_id, state):
                break
            frame_idx += 1
            if jpeg is not None:
                yield (b'--frame\r\nContent-Type: image/jpeg\r\n\r\n' + jpeg + b'\r\n')
            await anyio.sleep(0)
    except Exception:
        logger.exception('Loi xu ly stream %s', session_id)
    finally:
        with anyio.CancelScope(shield=True):
            await anyio.to_thread.run_sync(finish_stream, session_id, state, cap)


class ManagedStreamingResponse(StreamingResponse):
    """Dong generator ca khi client ngat dung luc ASGI dang gui JPEG."""

    def __init__(self, session_id, state, cap, fps):
        self.session_id = session_id
        self.state = state
        self.cap = cap
        self.frames = generate_frames(session_id, state, cap, fps)
        super().__init__(self.frames,
                         media_type='multipart/x-mixed-replace; boundary=frame',
                         headers={'Cache-Control': 'no-store'})

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            with anyio.CancelScope(shield=True):
                try:
                    await self.frames.aclose()
                finally:
                    await anyio.to_thread.run_sync(
                        finish_stream, self.session_id, self.state, self.cap
                    )


@app.get('/stream/{session_id}')
def stream_video(session_id: str):
    """Mo video va tra stream MJPEG; moi phien chi co mot luong doc."""
    with sessions_lock:
        state = active_sessions.get(session_id)
        if state is None or not state['is_running']:
            raise HTTPException(404, 'Session not found or stopped')
        if state['streaming']:
            raise HTTPException(409, 'Session already has an active stream')
        state['streaming'] = True
    cap = None
    try:
        cap = cv2.VideoCapture(state['video_path'])
        if not cap.isOpened():
            raise HTTPException(422, 'Cannot open video')
        fps = float(cap.get(cv2.CAP_PROP_FPS))
        if not math.isfinite(fps) or fps <= 0:
            fps = 30.0
        return ManagedStreamingResponse(session_id, state, cap, fps)
    except Exception as exc:
        if cap is not None:
            finish_stream(session_id, state, cap)
        else:
            cleanup_session(session_id, state)
        if isinstance(exc, HTTPException):
            raise
        logger.exception('Khong the mo stream %s', session_id)
        raise HTTPException(500, 'Cannot start video stream') from exc


@app.post('/sessions/{session_id}/stop')
def stop(session_id: str):
    """Dung phien; goi lai nhieu lan van tra HTTP 200."""
    with start_lock:
        stop_session(session_id)
    return {'message': 'Stopped', 'sessionId': session_id}


@app.post('/stop')
def stop_from_backend(body: StopBodyRequest):
    """Dung phien khi Backend goi POST /stop kem sessionId trong body."""
    with start_lock:
        stop_session(body.sessionId)
    return {'message': 'Stopped', 'sessionId': body.sessionId}

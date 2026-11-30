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
from pydantic import BaseModel

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger('ai_worker')
ROOT = Path(__file__).resolve().parent.parent
VIDEO_DIR = (ROOT / 'uploads' / 'videos').resolve()
WEBHOOK_URL = 'http://localhost:5000/api/violations'

# Neu AI 2 chua cung cap lop TrafficDetector, dung YOLO de test API.
try:
    from ai_worker.detector import TrafficDetector
except ImportError as exc:
    logger.warning('Dung Fallback vi khong import duoc TrafficDetector: %s', exc)
    from ultralytics import YOLO

    class TrafficDetector:
        """Nhan dien xe co ban, khong sinh vi pham gia."""

        def __init__(self, session_id, roi_config):
            self.session_id = session_id
            self.roi_config = roi_config
            self.model = YOLO(str(ROOT / 'ai_worker' / 'weights' / 'best.pt'))

        def process_frame(self, frame, frame_idx, fps):
            """Ve ket qua YOLO len frame BGR va tra danh sach loi rong."""
            result = self.model.predict(frame, verbose=False)[0]
            return result.plot(), []


app = FastAPI(title='Traffic Violation AI Server', version='1.0.0')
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
    videoPath: str
    roiConfig: dict[str, Any]


class StartBodyRequest(BaseModel):
    sessionId: str
    videoPath: str
    roiConfig: dict[str, Any]


class StopBodyRequest(BaseModel):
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


def release_memory():
    """Thu gom doi tuong Python va giai phong cache CUDA khong con dung."""
    gc.collect()
    if torch.cuda.is_available():
        try:
            torch.cuda.empty_cache()
        except Exception:
            logger.exception('Khong the don CUDA cache')


def cleanup_session(session_id: str, state: dict):
    """Don phien dung mot lan; khong xoa nham phien moi trung ID."""
    with sessions_lock:
        if state.get('cleaned'):
            return
        state['cleaned'] = True
        state['is_running'] = False
        state['detector'] = None
        if active_sessions.get(session_id) is state:
            active_sessions.pop(session_id, None)
    release_memory()
    logger.info('Da don phien %s', session_id)


def stop_session(session_id: str):
    """Bao dung; neu stream dang chay, de stream tu giai phong model an toan."""
    with sessions_lock:
        state = active_sessions.get(session_id)
        if state is None:
            return
        state['is_running'] = False
        streaming = state['streaming']
    if not streaming:
        cleanup_session(session_id, state)


def is_running(session_id: str, state: dict) -> bool:
    """Kiem tra phien con chay va chua bi thay bang phien moi."""
    with sessions_lock:
        return active_sessions.get(session_id) is state and state['is_running']


def _init_session(session_id: str, video_path_str: str, roi_config: dict[str, Any]):
    """Kiem tra video, dung phien cu va tao detector rieng cho phien moi."""
    video_path = resolve_video_path(video_path_str)
    with start_lock:
        stop_session(session_id)
        try:
            detector = TrafficDetector(session_id=session_id, roi_config=roi_config)
        except Exception as exc:
            logger.exception('Khoi tao detector that bai: %s', session_id)
            release_memory()
            raise HTTPException(500, 'Cannot initialize TrafficDetector') from exc
        with sessions_lock:
            active_sessions[session_id] = {
                'video_path': str(video_path),
                'roi_config': roi_config,
                'detector': detector,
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
    return _init_session(session_id, body.videoPath, body.roiConfig)


@app.post('/start')
def start_session_from_backend(body: StartBodyRequest):
    return _init_session(body.sessionId, body.videoPath, body.roiConfig)


def send_violation(session_id: str, violation: dict):
    """Gui dung 7 truong webhook; loi Node.js khong lam ngat video."""
    try:
        payload = {
            'sessionId': session_id,
            'trackId': int(violation['trackId']),
            'vehicleType': violation['vehicleType'],
            'violationType': violation['violationType'],
            'timestampInVideo': float(violation['timestampInVideo']),
            'fullImageUrl': violation['fullImageUrl'],
            'cropImageUrl': violation['cropImageUrl'],
        }
        response = requests.post(WEBHOOK_URL, json=payload, timeout=2)
        response.raise_for_status()
    except Exception as exc:
        logger.warning('Gui webhook that bai (phien %s): %s', session_id, exc)


def process_next_frame(cap, state: dict, frame_idx: int, fps: float, session_id: str):
    """Doc frame, chay AI, gui loi moi roi nen JPEG trong worker thread."""
    ok, frame = cap.read()
    if not ok:
        return False, None
    annotated_frame, new_violations = state['detector'].process_frame(frame, frame_idx, fps)
    for violation in new_violations:
        if not is_running(session_id, state):
            break
        send_violation(session_id, violation)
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
            # Khong huy ngang thread dang dung model hoac VideoCapture.
            with anyio.CancelScope(shield=True):
                has_frame, jpeg = await anyio.to_thread.run_sync(
                    process_next_frame, cap, state, frame_idx, fps, session_id
                )
            if not has_frame or not is_running(session_id, state):
                break
            frame_idx += 1
            if jpeg is not None:
                yield (b'--frame\r\nContent-Type: image/jpeg\r\n\r\n' + jpeg + b'\r\n')
            # Cho phep ASGI xu ly tin hieu ngat ket noi giua cac frame.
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
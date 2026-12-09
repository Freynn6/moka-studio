"""MOKA 抠图侧车：给证件照用。
POST /remove-bg  请求体 = 图片字节，返回与原图同尺寸、带透明通道的 PNG
POST /face       请求体 = 图片字节，返回 {"faces":[{"top","chin","cx"}]}（原图像素；top 是含头发的头顶）
GET  /health
启动：.venv/bin/python server.py   （默认 127.0.0.1:7001，只监听本机）
"""
import hashlib, io, json, os, threading, urllib.request
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from PIL import Image
from rembg import new_session, remove
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.environ.get('MATTING_MODEL', 'birefnet-portrait')
PORT = int(os.environ.get('MATTING_PORT', '7001'))
MAX_BYTES = 25 * 1024 * 1024
FACE_TASK = os.path.join(HERE, 'models', 'face_landmarker.task')
FACE_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

if not os.path.exists(FACE_TASK):
    os.makedirs(os.path.dirname(FACE_TASK), exist_ok=True)
    urllib.request.urlretrieve(FACE_URL, FACE_TASK)

session = new_session(MODEL)
landmarker = vision.FaceLandmarker.create_from_options(
    vision.FaceLandmarkerOptions(base_options=mp_python.BaseOptions(model_asset_path=FACE_TASK), num_faces=3))
lock = threading.Lock()          # 模型一次只跑一张，避免内存翻倍
masks: 'OrderedDict[str, np.ndarray]' = OrderedDict()  # 最近几张的透明通道，/face 用它找头顶


def alpha_of(data: bytes) -> np.ndarray:
    key = hashlib.sha1(data).hexdigest()
    if key in masks:
        return masks[key]
    im = Image.open(io.BytesIO(data)).convert('RGB')
    a = np.asarray(remove(im, session=session, only_mask=True).convert('L'))
    masks[key] = a
    while len(masks) > 8:
        masks.popitem(last=False)
    return a


def remove_bg(data: bytes) -> bytes:
    im = Image.open(io.BytesIO(data)).convert('RGB')
    out = im.copy(); out.putalpha(Image.fromarray(alpha_of(data)))
    buf = io.BytesIO(); out.save(buf, 'PNG'); return buf.getvalue()


def faces(data: bytes):
    im = Image.open(io.BytesIO(data)).convert('RGB')
    w, h = im.size
    res = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(im)))
    out = []
    for lm in res.face_landmarks:
        chin = lm[152].y * h                       # 下巴尖
        brow = lm[10].y * h                        # 发际线附近
        cx = (lm[234].x + lm[454].x) / 2 * w       # 两侧脸颊中点
        half = abs(lm[454].x - lm[234].x) * w / 2
        top = brow - 0.28 * (chin - brow)          # 没有抠图结果时的估计
        a = alpha_of(data)
        x0, x1 = max(0, int(cx - half)), min(w, int(cx + half) + 1)
        rows = np.where((a[: max(1, int(brow)), x0:x1] > 128).any(axis=1))[0]
        if len(rows) and int(brow) >= 1:
            # 从发际线往上找连续的人像区域，遇到断开就停（避免把头顶上方的杂物算进去）
            present = np.zeros(int(brow), bool); present[rows] = True
            y = int(brow) - 1
            if present[y]:
                while y > 0 and present[y - 1]:
                    y -= 1
                top = float(y)
        out.append({'top': max(0.0, top), 'chin': float(chin), 'cx': float(cx)})
    return out


class H(BaseHTTPRequestHandler):
    def _send(self, code, body: bytes, ctype):
        self.send_response(code); self.send_header('content-type', ctype)
        self.send_header('content-length', str(len(body))); self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.path == '/health':
            return self._send(200, json.dumps({'ok': True, 'model': MODEL}).encode(), 'application/json')
        self._send(404, b'not found', 'text/plain')

    def do_POST(self):
        n = int(self.headers.get('content-length') or 0)
        if n <= 0 or n > MAX_BYTES:
            return self._send(413, b'bad size', 'text/plain')
        data = self.rfile.read(n)
        try:
            with lock:
                if self.path == '/remove-bg':
                    return self._send(200, remove_bg(data), 'image/png')
                if self.path == '/face':
                    return self._send(200, json.dumps({'faces': faces(data)}).encode(), 'application/json')
            self._send(404, b'not found', 'text/plain')
        except Exception as e:  # noqa
            self._send(500, str(e)[:200].encode(), 'text/plain')

    def log_message(self, fmt, *args):
        print('[matting]', self.address_string(), fmt % args, flush=True)


if __name__ == '__main__':
    print(f'[matting] {MODEL} ready on 127.0.0.1:{PORT}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()

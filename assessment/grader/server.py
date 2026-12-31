import base64
import binascii
import json
import logging
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import language_model
from generation import generate
from language_model import ModelUnavailable
from scoring import score_response
from speech import FORMATS, MAX_AUDIO_BYTES, SpeechRecognizer, UnusableAudio

RECOGNIZER = SpeechRecognizer(os.getenv("ASSESSMENT_WHISPER_MODEL"))
MAX_BASE64 = ((MAX_AUDIO_BYTES + 2) // 3) * 4
MAX_BODY = MAX_BASE64 + 24_000
# One model job at a time: the local model shares a single CPU or GPU.
MODEL_SLOT = threading.BoundedSemaphore(1)
LOGGER = logging.getLogger(__name__)


def bounded_text(value, limit, required=True):
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise ValueError("Invalid text")
    return value.strip()


def decode_recording(payload):
    mime_type = bounded_text(payload["mimeType"], 120).split(";")[0].strip().lower()
    if mime_type not in FORMATS:
        raise ValueError("Unsupported recording format")
    try:
        data = base64.b64decode(bounded_text(payload["audioBase64"], MAX_BASE64), validate=True)
    except binascii.Error as error:
        raise ValueError("Invalid audio encoding") from error
    if not 0 < len(data) <= MAX_AUDIO_BYTES:
        raise ValueError("Recording exceeds size limit")
    return data, mime_type


def grade(payload):
    item = {"prompt": bounded_text(payload["prompt"], 1200),
            "context": bounded_text(payload.get("context") or "", 1400, required=False)}
    empty = {"criteria": {}, "level": None, "feedback": "", "corrections": [], "flags": [], "words": 0}
    speech = None
    if payload["skill"] == "speaking":
        data, mime_type = decode_recording(payload)
        try:
            speech = RECOGNIZER.transcribe(data, mime_type)
        except UnusableAudio:
            return {**empty, "reason": "insufficient"}
        except (ImportError, OSError, RuntimeError) as error:
            LOGGER.warning("Speech recognition unavailable (%s)", type(error).__name__)
            return {**empty, "reason": "unavailable"}
        item["sample"] = speech["transcript"]
    elif payload["skill"] == "writing":
        item["sample"] = bounded_text(payload["sample"], 3000, required=False)
    else:
        raise ValueError("Unsupported skill")
    transcript = {"transcript": speech["transcript"]} if speech else {}
    try:
        return {**score_response(item, speech), **transcript}
    except ModelUnavailable as error:
        LOGGER.warning("Language model unavailable (%s)", error)
        return {**empty, **transcript, "reason": "unavailable"}


def draft(payload):
    seed = payload.get("seed", 0)
    if type(seed) is not int or not 0 <= seed < 2**31:
        raise ValueError("Invalid seed")
    return generate(payload["skill"], payload["level"], bounded_text(payload["topic"], 80), seed)


class Handler(BaseHTTPRequestHandler):
    routes = {"/grade": grade, "/generate": draft}

    def setup(self):
        self.request.settimeout(12)
        super().setup()

    def log_message(self, *_):
        """Request lines are not logged: the service handles student work."""

    def reply(self, status, data):
        encoded = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self):
        if self.path == "/health":
            self.reply(200, {"status": "ok", "modelEnabled": bool(language_model.MODEL), "speechEnabled": RECOGNIZER.configured})
        else:
            self.reply(404, {"error": "Not found"})

    def do_POST(self):
        action = self.routes.get(self.path)
        if not action:
            self.reply(404, {"error": "Not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_BODY:
                self.reply(413, {"error": "Payload too large"})
                return
            # Read the body before any reply, or the client sees a broken connection instead of "busy".
            body = self.rfile.read(length)
        except ValueError:
            self.reply(400, {"error": "Invalid payload"})
            return
        except TimeoutError:
            self.reply(408, {"error": "Upload timed out"})
            return
        if not MODEL_SLOT.acquire(blocking=False):
            self.reply(503, {"error": "Busy"})
            return
        try:
            result = action(json.loads(body))
        except (ValueError, KeyError, TypeError, AttributeError):
            self.reply(400, {"error": "Invalid payload"})
            return
        except ModelUnavailable:
            self.reply(503, {"error": "Model unavailable"})
            return
        finally:
            MODEL_SLOT.release()
        self.reply(200, result)


if __name__ == "__main__":
    address = os.getenv("ASSESSMENT_BIND", "127.0.0.1")
    port = int(os.getenv("ASSESSMENT_GRADER_PORT", "3102"))
    ThreadingHTTPServer((address, port), Handler).serve_forever()

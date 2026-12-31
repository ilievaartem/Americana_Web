import io
import re
import threading
from pathlib import Path

MAX_AUDIO_BYTES = 1024 * 1024
MAX_AUDIO_SECONDS = 75
SAMPLE_RATE = 16_000
FORMATS = {
    "audio/webm": "webm",
    "audio/mp4": "mov",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
}
WORDS = re.compile(r"[A-Za-z]+(?:['’-][A-Za-z]+)*")


class UnusableAudio(ValueError):
    """The recording cannot provide enough speech evidence for a grade."""


def decode_audio(data, mime_type):
    # Decode a bounded in-memory recording. The explicit demuxer prevents format
    # auto-discovery from treating a submitted recording as a network playlist.
    import av
    import numpy as np

    resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
    chunks = []
    length = 0

    def collect(frames):
        nonlocal length
        for frame in frames:
            length += frame.samples
            if length > SAMPLE_RATE * MAX_AUDIO_SECONDS:
                raise UnusableAudio("Audio exceeds maximum duration")
            chunks.append(frame.to_ndarray().reshape(-1))

    try:
        with av.open(io.BytesIO(data), format=FORMATS[mime_type], options={"protocol_whitelist": ""}) as source:
            if not source.streams.audio:
                raise UnusableAudio("No audio stream")
            for frame in source.decode(audio=0):
                collect(resampler.resample(frame))
            collect(resampler.resample(None))
    except (av.error.FFmpegError, OSError) as exc:
        raise UnusableAudio("Invalid audio data") from exc

    if length < SAMPLE_RATE * 2:
        raise UnusableAudio("Recording is too short")
    return np.concatenate(chunks).astype(np.float32) / 32768


class SpeechRecognizer:
    def __init__(self, path):
        self.path = Path(path) if path else None
        self.model = None
        self.lock = threading.Lock()

    @property
    def configured(self):
        return bool(self.path and (self.path / "model.bin").is_file())

    def transcribe(self, data, mime_type):
        if not self.configured:
            raise RuntimeError("Whisper model is not configured")
        audio = decode_audio(data, mime_type)
        with self.lock:
            if self.model is None:
                from faster_whisper import WhisperModel

                self.model = WhisperModel(str(self.path), device="cpu", compute_type="int8",
                                          cpu_threads=4, local_files_only=True)
            segments, info = self.model.transcribe(
                audio, language="en", beam_size=2, vad_filter=True,
                condition_on_previous_text=False, word_timestamps=True,
                hallucination_silence_threshold=2,
            )
            parts = list(segments)

        transcript = " ".join(segment.text.strip() for segment in parts).strip()[:2500]
        if len(WORDS.findall(transcript)) < 4:
            raise UnusableAudio("Insufficient confirmed speech")
        recognized = [word for part in parts for word in (part.words or []) if word.probability >= 0.35]
        if len(recognized) < 4:
            raise UnusableAudio("Speech recognition confidence is too low")
        # Timing describes this recording, not the speaker's pronunciation or accent.
        gaps = sum(1 for first, second in zip(recognized, recognized[1:]) if second.start - first.end >= 1.5)
        return {
            "transcript": transcript,
            "recording_seconds": round(len(audio) / SAMPLE_RATE, 1),
            "voice_seconds": round(info.duration_after_vad, 1),
            "long_gaps": gaps,
            "words": len(WORDS.findall(transcript)),
            "confidence": round(sum(word.probability for word in recognized) / len(recognized), 2),
        }

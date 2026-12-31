"""Word error rate of the local speech recogniser on recordings with a known text.

Usage: node evals/export-dictation.mjs > clips.json, then python evals/speech.py clips.json [grader directory] [media directory]
"""
import json
import os
import sys
import time
from pathlib import Path

root = Path(__file__).resolve().parent.parent
sys.path.insert(0, sys.argv[2] if len(sys.argv) > 2 else str(root / "grader"))
from scoring import WORDS  # noqa: E402
import speech  # noqa: E402

# Students cannot upload MP3, but the test clips are MP3.
speech.FORMATS = {**speech.FORMATS, "audio/mpeg": "mp3"}

media = Path(sys.argv[3]) if len(sys.argv) > 3 else root / "public" / "media"


def words(value):
    return [word.lower().replace("’", "").replace("'", "") for word in WORDS.findall(value)]


def distance(first, second):
    row = list(range(len(second) + 1))
    for i, a in enumerate(first, 1):
        previous, row[0] = row[0], i
        for j, b in enumerate(second, 1):
            previous, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, previous + (a != b))
    return row[-1]


recognizer = speech.SpeechRecognizer(os.environ["ASSESSMENT_WHISPER_MODEL"])
totals = {}
for clip in json.loads(Path(sys.argv[1]).read_text("utf-8")):
    group = "human (LibriSpeech)" if clip["file"].endswith(".wav") else "synthetic (Piper)"
    started = time.time()
    try:
        heard = recognizer.transcribe((media / clip["file"]).read_bytes(), "audio/wav" if clip["file"].endswith(".wav") else "audio/mpeg")["transcript"]
    except speech.UnusableAudio as error:
        print(f'{clip["file"]}: skipped, {error}')
        continue
    expected = words(clip["text"])
    errors = distance(expected, words(heard))
    total = totals.setdefault(group, {"clips": 0, "words": 0, "errors": 0, "seconds": 0.0})
    for name, value in (("clips", 1), ("words", len(expected)), ("errors", errors), ("seconds", time.time() - started)):
        total[name] += value
    if errors:
        print(f'{clip["file"]}: expected "{clip["text"]}", heard "{heard}"')
for group, total in totals.items():
    print(json.dumps({"group": group, "clips": total["clips"], "words": total["words"], "word_error_rate": round(total["errors"] / total["words"], 3), "seconds_per_clip": round(total["seconds"] / total["clips"], 2)}))

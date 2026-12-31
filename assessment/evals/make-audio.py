"""Synthesise the conversation and dictation audio with public-domain Piper voices.

Run inside a throwaway container; see docs/ASSESSMENT.md. Arguments: lines.json, voice directory,
output directory.
"""
import json
import sys
from pathlib import Path

import av
import numpy as np
from piper import PiperVoice
from piper.config import SynthesisConfig

lines, voices, output = json.loads(Path(sys.argv[1]).read_text("utf-8")), Path(sys.argv[2]), Path(sys.argv[3])
SPEAKERS = [PiperVoice.load(str(path)) for path in sorted(voices.glob("*.onnx"))]
for index, (name, text) in enumerate(sorted(lines.items())):
    # Turns of one conversation share a speaker.
    voice = SPEAKERS[sum(map(ord, name.rsplit("-", 1)[0] if name.startswith("talk") else name)) % len(SPEAKERS)]
    slow = 1.2 if "-a1-" in name or "-a2-" in name or name == "scene-cafe" else 1.05
    config = SynthesisConfig(length_scale=slow)
    audio = np.concatenate([chunk.audio_int16_array for chunk in voice.synthesize(text, syn_config=config)])
    silence = np.zeros(voice.config.sample_rate // 4, dtype=np.int16)
    audio = np.concatenate([silence, audio, silence])
    with av.open(str(output / f"{name}.mp3"), "w") as target:
        stream = target.add_stream("libmp3lame", rate=voice.config.sample_rate, layout="mono")
        stream.bit_rate = 48_000
        frame = av.AudioFrame.from_ndarray(audio.reshape(1, -1), format="s16", layout="mono")
        frame.sample_rate = voice.config.sample_rate
        for packet in stream.encode(frame):
            target.mux(packet)
        for packet in stream.encode(None):
            target.mux(packet)
    print(name, round(len(audio) / voice.config.sample_rate, 1), "s")

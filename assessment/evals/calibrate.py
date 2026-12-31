"""Fit the scale of the response scorer on grading-samples.json and print the CALIBRATION table for grader/scoring.py.

This is statistical calibration of an existing model, not model training: six mean values from 30 synthetic texts.
Rerun it after changing the model or the prompt, then check the result with: python evals/grading.py --set holdout
"""
import json
import sys
from pathlib import Path
from statistics import mean

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "grader"))
from scoring import LEVELS, score_response  # noqa: E402

data = json.loads((Path(__file__).parent / "grading-samples.json").read_text("utf-8"))
raw = {level: [] for level in LEVELS}
for sample in data["samples"]:
    raw[sample["level"]].append(score_response({"prompt": data["tasks"][sample["task"]], "sample": sample["text"]})["raw"])
points = []
for index, level in enumerate(LEVELS):
    print(level, raw[level], file=sys.stderr)
    # If the model does not separate two neighbouring levels, a minimum gap keeps noise from choosing the higher one.
    points.append((round(max(mean(raw[level]), points[-1][0] + 0.3 if points else -1), 2), float(index)))
print("CALIBRATION =", tuple(points))

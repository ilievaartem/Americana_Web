"""Does the scorer correct real mistakes and leave good English alone?

"clean" texts are the C1 and C2 samples, written without mistakes. "learner" texts are the A1 and A2 samples with planted mistakes.
A correction of a clean text is false. The scorer skips the check at C1 and above, so nothing is proposed there. Corrections of learner texts are printed for a person to read.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "grader"))
import scoring  # noqa: E402

proposed = [[]]
original = scoring.checked_mistakes
scoring.checked_mistakes = lambda items, sample: proposed.append(original(items, sample)) or proposed[-1]
totals = {"clean": [0, 0, 0], "learner": [0, 0, 0]}
for name in ("samples", "holdout"):
    data = json.loads((Path(__file__).parent / f"grading-{name}.json").read_text("utf-8"))
    for sample in data["samples"]:
        group = "clean" if sample["level"] in ("C1", "C2") else "learner" if sample["level"] in ("A1", "A2") else None
        if not group:
            continue
        proposed[:] = [[]]
        grade = scoring.score_response({"prompt": data["tasks"][sample["task"]], "sample": sample["text"]})
        kept = grade["corrections"]
        for index, value in enumerate((1, len(proposed[-1]), len(kept))):
            totals[group][index] += value
        for entry in proposed[-1]:
            print(sample["level"], "KEPT   " if entry in kept else "dropped", entry["quote"], "->", entry["correction"])
for group, (texts, before, after) in totals.items():
    print(json.dumps({"group": group, "texts": texts, "proposed": before, "kept": after}))

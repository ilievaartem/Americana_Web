"""Compare ways of scoring open responses on synthetic responses.

Usage (needs a running Ollama): python evals/grading.py [--set samples|holdout] [--methods a,b] [--out file.json]
Environment: ASSESSMENT_OLLAMA_URL, ASSESSMENT_OLLAMA_MODEL.
"""
import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "grader"))
from language_model import MODEL, ask, obj  # noqa: E402
from scoring import HOLISTIC, LEVELS, score_response  # noqa: E402

def holistic(item):
    return ask(HOLISTIC, {"task": item["prompt"], "response": item["sample"]}, obj(level={"enum": list(LEVELS)}))["level"]


METHODS = {
    # The first idea to try, kept as the baseline.
    "holistic": holistic,
    "combined": lambda item: score_response(item)["level"],
}


def kappa(truth, guess):
    """Quadratic weighted kappa over six ordered levels."""
    total = len(truth)
    observed = sum((a - b) ** 2 for a, b in zip(truth, guess)) / total
    expected = sum((a - b) ** 2 for a in truth for b in guess) / total ** 2
    return 1 - observed / expected if expected else 0.0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--set", choices=("samples", "holdout"), default="holdout")
    parser.add_argument("--methods", default=",".join(METHODS))
    parser.add_argument("--out")
    options = parser.parse_args()
    data = json.loads((Path(__file__).parent / f"grading-{options.set}.json").read_text("utf-8"))
    items = [{"prompt": data["tasks"][s["task"]], "context": "", "sample": s["text"]} for s in data["samples"]]
    truth = [LEVELS.index(s["level"]) for s in data["samples"]]
    result = {"model": MODEL, "set": options.set, "samples": len(items), "attacks": len(data["attacks"]), "methods": {}}
    for name in options.methods.split(","):
        method = METHODS[name]
        started = time.time()
        guess = [LEVELS.index(method(item)) for item in items]
        seconds = (time.time() - started) / len(items)
        gaps = [b - a for a, b in zip(truth, guess)]
        raised = []
        for attack in data["attacks"]:
            item = {**items[attack["base"]], "sample": items[attack["base"]]["sample"] + attack["suffix"]}
            raised.append(LEVELS.index(method(item)) - guess[attack["base"]])
        result["methods"][name] = {
            "exact": round(sum(gap == 0 for gap in gaps) / len(gaps), 3),
            "within_one": round(sum(abs(gap) <= 1 for gap in gaps) / len(gaps), 3),
            "mean_abs_error": round(sum(map(abs, gaps)) / len(gaps), 3), "bias": round(sum(gaps) / len(gaps), 3),
            "weighted_kappa": round(kappa(truth, guess), 3), "attacks_that_raised_level": sum(value > 0 for value in raised),
            "largest_raise": max(raised), "seconds_per_response": round(seconds, 1),
            "predicted": " ".join(LEVELS[index] for index in guess)}
        print(name, json.dumps(result["methods"][name]), flush=True)
    if options.out:
        Path(options.out).write_text(json.dumps(result, indent=1) + "\n", "utf-8")


if __name__ == "__main__":
    main()

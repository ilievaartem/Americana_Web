"""Benchmark the question generator and its automatic checks.

1. Checker: bank questions with the right key should pass; the same questions with a wrong key should fail.
2. Generator: one draft per skill and level, with the share that survives each check.
Usage: python evals/generation.py bank-items.json [out.json]   (bank-items.json comes from evals/export-items.mjs)
"""
import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "grader"))
from generation import LEVELS, SKILLS, generate, model_checks  # noqa: E402
from language_model import MODEL, ModelUnavailable  # noqa: E402

TOPICS = {"reading": "public libraries", "vocabulary": "work and money", "grammar": "travel plans"}


def passed(checks):
    return all(ok for _, ok, _ in checks)


def main():
    bank = json.loads(Path(sys.argv[1]).read_text("utf-8"))
    kept, caught = 0, 0
    for item in bank:
        kept += passed(model_checks(item["skill"], item["level"], item))
        # Plant an error: a wrong option takes the place of the key.
        wrong = {**item, "options": [item["options"][1], item["options"][0], *item["options"][2:]]}
        caught += not passed(model_checks(item["skill"], item["level"], wrong))
    result = {"model": MODEL, "checker": {"items": len(bank), "correct_items_accepted": kept, "planted_errors_caught": caught}}
    print(json.dumps(result["checker"]), flush=True)
    drafts, failures = [], Counter()
    for skill in SKILLS:
        for index, level in enumerate(LEVELS):
            try:
                draft = generate(skill, level, TOPICS[skill], 100 + index)
            except ModelUnavailable:
                failures["no usable output"] += 1
                continue
            failed = [check["name"] for check in draft["checks"] if not check["passed"]]
            failures.update(failed)
            drafts.append({"skill": skill, "level": level, "accepted": not failed, **draft})
            print(skill, level, "accepted" if not failed else failed, flush=True)
    result["generator"] = {"requested": len(SKILLS) * len(LEVELS), "accepted": sum(draft["accepted"] for draft in drafts), "failed_checks": dict(failures)}
    print(json.dumps(result["generator"]))
    if len(sys.argv) > 2:
        Path(sys.argv[2]).write_text(json.dumps({**result, "drafts": drafts}, indent=1, ensure_ascii=False) + "\n", "utf-8")


if __name__ == "__main__":
    main()

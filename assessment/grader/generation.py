"""Draft new multiple-choice questions and check them automatically.

Every draft still needs a teacher's approval: the checks catch broken items, not subtle ones.
"""
import random
import re
import time

from language_model import ask, obj, text

ATTEMPTS = 3
# Without a GPU one attempt can take over a minute, and the API waits four.
SECONDS = 100
LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
SKILLS = ("reading", "vocabulary", "grammar")
# Passage length and average sentence length expected per level: (min words, max words, max average sentence).
PASSAGE = {"A1": (15, 60, 10), "A2": (25, 80, 14), "B1": (35, 110, 19), "B2": (45, 140, 25), "C1": (50, 160, 32), "C2": (50, 170, 40)}
UNSAFE = re.compile(r"\b(?:suicid|murder|rape|terror|genocid|porn|cocaine|heroin|slur|nazi)\w*", re.I)
WORDS = re.compile(r"[A-Za-z]+(?:['’-][A-Za-z]+)*")

WRITER = """You write original questions for a CEFR English test for adult learners in Europe. Never copy an existing test.
Write ONE question for the level, skill and topic in the JSON message.
reading: "passage" is a new text; "prompt" asks for one thing that can be concluded only from the passage.
vocabulary or grammar: "passage" is ONE natural sentence with exactly one blank written ___ ; "prompt" is
"Choose the best way to complete the sentence."; the sentence must give enough context to rule out every distractor.
"answer" is the only correct option. Give three "distractors" that are the same part of speech or structure and similar
in length, that a learner just below this level could choose, and that are clearly wrong for a proficient speaker.
Test every distractor before you answer: put it into the sentence. If the result is also correct, replace it.
Good: "She was so tired that she ___ asleep on the bus." answer fell; distractors went, got, came (only fall goes with asleep).
Bad: "I have ___ today." answer some money; distractor no money (both are correct).
If the message has "rejected" and "problems", write a different question that does not have those problems.
"explanation" says in one short Ukrainian sentence why the answer is correct.
Level guide: A1 very short everyday sentences; A2 simple past and routine topics; B1 connected everyday text;
B2 abstract ideas, reasons and contrast; C1 implied meaning, precise or idiomatic language; C2 irony, nuance, rare usage.
Avoid violence, politics, religion, real people and stereotypes."""
DRAFT = obj(passage=text(1200), prompt=text(240), answer=text(160), distractors={"type": "array", "items": text(160), "minItems": 3, "maxItems": 3}, explanation=text(300))
SOLVER = """You check multiple-choice English questions. The JSON message has the question and options A to D.
"review": put each option into the text in turn and say in a few words whether it is correct and natural there.
"best": the letter of the best option. "defensible": the letters of all options that are correct and natural in this
context, not options that are only grammatical or remotely possible. "level": the CEFR level of the question."""
LETTERS = "ABCD"
# The review comes first: without it the model tends to pick the first letter.
SOLUTION = obj(review=text(500), best={"enum": list(LETTERS)}, defensible={"type": "array", "maxItems": 4, "items": {"enum": list(LETTERS)}}, level={"enum": list(LEVELS)})


def static_checks(skill, level, item):
    options, passage = item["options"], item["passage"]
    words = len(WORDS.findall(passage))
    sentences = max(1, len(re.findall(r"[.!?](?:\s|$)", passage)))
    lengths = [len(option) for option in options]
    checks = [
        ("four different options", len({option.strip().lower() for option in options}) == 4 and all(options), ""),
        ("no option stands out by length", max(lengths) <= 2.2 * max(8, sorted(lengths)[1]), "/".join(map(str, lengths))),
        ("suitable content", not UNSAFE.search(" ".join([passage, item["prompt"], *options])), ""),
    ]
    if skill == "reading":
        low, high, longest = PASSAGE[level]
        checks.append(("text length suits the level", low <= words <= high and words / sentences <= longest, f"{words} words, {words / sentences:.0f} per sentence"))
        checks.append(("text has no blank", "___" not in passage, ""))
    else:
        checks.append(("exactly one blank", len(re.findall(r"_{3,}", passage)) == 1, ""))
        checks.append(("sentence length suits the level", 3 <= words <= 40, f"{words} words"))
    return checks


def solve(item, seed, *, passage=True):
    order = list(range(4))
    random.Random(seed).shuffle(order)
    question = {"question": item["prompt"], "options": {LETTERS[place]: item["options"][index] for place, index in enumerate(order)}}
    if passage:
        question["text"] = item["passage"]
    answer = ask(SOLVER, question, SOLUTION, temperature=0.2, seed=seed, tokens=400)
    chosen = lambda letter: order[LETTERS.index(letter)]
    return chosen(answer["best"]), {chosen(letter) for letter in answer["defensible"]}, answer["level"]


def model_checks(skill, level, item):
    """Three shuffled readings decide by majority. evals/generation.py measures how often that is right."""
    attempts = [solve(item, seed) for seed in (11, 23, 37)]
    agreed = sum(best == 0 for best, _, _ in attempts)
    rivals = [index for index in (1, 2, 3) if sum(index in defended for _, defended, _ in attempts) >= 2]
    judged = sorted(LEVELS.index(judgement) for _, _, judgement in attempts)[1]
    checks = [
        ("independent solver finds the key", agreed >= 2, f"{agreed} of 3"),
        ("no second defensible answer", not rivals, ", ".join(item["options"][index] for index in rivals)),
        ("estimated level is close", abs(judged - LEVELS.index(level)) <= 2, LEVELS[judged]),
    ]
    if skill == "reading":
        blind = sum(solve(item, seed, passage=False)[0] == 0 for seed in (11, 23, 37))
        checks.append(("needs the text to answer", blind < 3, f"{blind} of 3 without the text"))
    return checks


def generate(skill, level, topic, seed):
    if skill not in SKILLS or level not in LEVELS:
        raise ValueError("Unsupported question type")
    best, started = None, time.monotonic()
    for attempt in range(ATTEMPTS):
        if best and time.monotonic() - started > SECONDS:
            break
        item = write(skill, level, topic, seed + 1000 * attempt, best)
        failed = [check["name"] for check in item["checks"] if not check["passed"]]
        if not failed:
            return item
        if best is None or len(item["checks"]) - len(failed) > sum(check["passed"] for check in best["checks"]):
            best = item
    return best


def write(skill, level, topic, seed, rejected):
    request = {"skill": skill, "level": level, "topic": topic}
    if skill == "reading":
        low, high, longest = PASSAGE[level]
        request["length"] = f"{(low + high) // 2} words, several sentences of at most {longest} words"
    if rejected:
        request["rejected"] = {key: rejected[key] for key in ("passage", "options")}
        request["problems"] = [f'{check["name"]}: {check["detail"]}' for check in rejected["checks"] if not check["passed"]]
    draft = ask(WRITER, request, DRAFT, temperature=0.8, seed=seed)
    tidy = lambda value, limit: " ".join(str(value).split())[:limit]
    item = {"passage": tidy(draft["passage"], 1500), "prompt": tidy(draft["prompt"], 300),
            "options": [tidy(option, 200) for option in [draft["answer"], *draft["distractors"]]],
            "explanation": tidy(draft["explanation"], 400)}
    checks = static_checks(skill, level, item)
    if all(passed for _, passed, _ in checks):
        checks += model_checks(skill, level, item)
    return {**item, "checks": [{"name": name, "passed": bool(passed), "detail": detail} for name, passed, detail in checks]}

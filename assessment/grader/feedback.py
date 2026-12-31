"""Ukrainian feedback written by people. The model only names levels and types of mistakes.

A small local model writes unreliable Ukrainian: it repeated words, stopped mid-sentence and misused grammar terms.
"""
MISTAKES = {
    "tense": "Перевірте час дієслова: коли відбувається дія і чи пов’язана вона з теперішнім.",
    "verb form": "Тут потрібна інша форма дієслова.",
    "agreement": "Дієслово має узгоджуватися з підметом: he goes, they go.",
    "article": "Перевірте артикль: a або an для чогось одного й нового, the для вже відомого.",
    "preposition": "З цим словом уживають інший прийменник.",
    "plural": "Перевірте однину й множину іменника.",
    "word choice": "У цьому контексті природніше інше слово.",
    "word form": "Тут потрібна інша частина мови або форма слова.",
    "word order": "Перевірте порядок слів у реченні.",
    "missing word": "У реченні бракує слова.",
    "extra word": "Тут є зайве слово.",
    "spelling": "Перевірте написання слова.",
    "punctuation": "Перевірте розділові знаки та велику літеру.",
    "other": "Порівняйте свій варіант із виправленим.",
}
STRENGTH = {
    "task": "Ви добре впоралися із завданням.",
    "coherence": "Думки викладено послідовно.",
    "vocabulary": "Словниковий запас тут сильніший за інші сторони відповіді.",
    "grammar": "Граматика тут сильніша за інші сторони відповіді.",
}
# Advice for levels A1-A2, B1-B2 and C1-C2.
ADVICE = {
    "task": ("Дайте відповідь на кожну частину завдання хоча б одним реченням.", "Додайте до кожної частини завдання деталь або приклад.", "Розвиньте головну думку, а не лише назвіть її."),
    "coherence": ("З’єднуйте речення словами and, but, because, then.", "Показуйте зв’язок між думками: although, so, for example.", "Спробуйте вибудувати один аргумент від початку до кінця."),
    "vocabulary": ("Вивчіть слова за темою завдання й складіть із ними короткі речення.", "Замініть загальні слова good, nice, thing точнішими.", "Зверніть увагу на сталі вирази й відтінки значень."),
    "grammar": ("Стежте за простими часами й підметом у кожному реченні.", "Чергуйте прості речення зі складними: if, which, although.", "Спробуйте гнучкіші конструкції: інверсію, дієприкметникові звороти."),
}
OFF_TOPIC = "Схоже, відповідь не стосується завдання. Прочитайте його ще раз і почніть із прямої відповіді."


def comment(criteria, corrections, flags):
    """criteria: name -> level index. Two short sentences: what went well and what to do next."""
    if "off-topic" in flags:
        return OFF_TOPIC
    known = {name: criteria[name] for name in ADVICE if name in criteria}
    low, high = min(known.values()), max(known.values())
    # With equal ratings grammar comes first if there are mistakes to fix, otherwise the task itself.
    order = ("grammar", "coherence", "vocabulary", "task") if corrections else ("coherence", "vocabulary", "task", "grammar")
    weakest = next(name for name in order if known[name] == low)
    lines = [STRENGTH[next(name for name in known if known[name] == high)]] if high > low else []
    return " ".join([*lines, ADVICE[weakest][low // 2]])

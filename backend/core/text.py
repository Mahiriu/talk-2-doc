import re

ROMAN_SUFFIXES = {"ii", "iii", "iv", "vi"}
_LETTERS = re.compile(r"[^\W\d_]+")


def _title_case_word(word):
    # Written with a capital and then lowercase letters somewhere ("McDonald",
    # "DeGuzman"): the person spelled it that way on purpose.
    if word[:1].isupper() and any(ch.islower() for ch in word) and word != word.capitalize():
        return word
    lowered = word.lower()
    if lowered.rstrip(".,") in ROMAN_SUFFIXES:
        return word.upper()
    # Each run of letters, so "o'brien" and "anne-marie" come out right.
    return _LETTERS.sub(lambda match: match.group().capitalize(), lowered)


def mask_phone(phone):
    """Keeps the first two and last four digits of a phone number and hides
    the rest: "09876543210" -> "09•••••3210". Short or empty values are
    hidden completely."""
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())
    if not digits:
        return ""
    if len(digits) < 7:
        return "•" * len(digits)
    return f"{digits[:2]}{'•' * (len(digits) - 6)}{digits[-4:]}"


def title_case_name(value):
    """A person's name in title case: "mike c." and "MIKE C." become "Mike C."."""
    if not value:
        return ""
    return " ".join(_title_case_word(word) for word in value.split())

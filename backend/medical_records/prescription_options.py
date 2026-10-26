"""The fixed choices and validation rules for prescription templates.

Dose units, frequencies and duration units are picked from these lists (never
typed), so a template can't hold "500 mgg" or "twise a day". Keep the codes
in step with frontend/src/constants/prescriptionOptions.js.
"""
import re
from decimal import Decimal, InvalidOperation

# code -> (singular, plural) as written on the prescription.
DOSE_UNITS = {
    "mg": ("mg", "mg"),
    "mcg": ("mcg", "mcg"),
    "g": ("g", "g"),
    "ml": ("mL", "mL"),
    "iu": ("IU", "IU"),
    "unit": ("unit", "units"),
    "tablet": ("tablet", "tablets"),
    "capsule": ("capsule", "capsules"),
    "drop": ("drop", "drops"),
    "puff": ("puff", "puffs"),
    "sachet": ("sachet", "sachets"),
    "patch": ("patch", "patches"),
    "suppository": ("suppository", "suppositories"),
    "application": ("application", "applications"),
}

FREQUENCIES = {
    "once_daily": "Once a day",
    "twice_daily": "Twice a day",
    "three_times_daily": "Three times a day",
    "four_times_daily": "Four times a day",
    "every_4_hours": "Every 4 hours",
    "every_6_hours": "Every 6 hours",
    "every_8_hours": "Every 8 hours",
    "every_12_hours": "Every 12 hours",
    "at_bedtime": "At bedtime",
    "before_meals": "Before meals",
    "after_meals": "After meals",
    "once_weekly": "Once a week",
    "as_needed": "As needed",
}

DURATION_UNITS = {
    "day": ("day", "days"),
    "week": ("week", "weeks"),
    "month": ("month", "months"),
}

MAX_ITEMS = 15
MAX_DURATION = {"day": 365, "week": 52, "month": 12}

_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 .,'()&/+-]*$")
_MEDICINE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 .,'()+/%-]*$")


class TemplateError(ValueError):
    """A sentence to show the doctor as-is."""


def clean_text(value):
    """Trimmed, with runs of spaces collapsed ("  Amoxicillin   500" -> "Amoxicillin 500")."""
    return re.sub(r"\s+", " ", (value or "").strip())


def _check_name(value, label, low, high, pattern=_NAME_RE):
    value = clean_text(value)
    if not value:
        raise TemplateError(f"{label} is required.")
    if len(value) < low:
        raise TemplateError(f"{label} must be at least {low} characters.")
    if len(value) > high:
        raise TemplateError(f"{label} must be {high} characters or fewer.")
    if not re.search(r"[A-Za-z]", value):
        raise TemplateError(f"{label} must contain letters.")
    if not pattern.match(value):
        raise TemplateError(f"{label} has characters that aren't allowed.")
    return value


def clean_item(item, number):
    """Validates one medicine line (a dict) and returns its cleaned values.
    `number` is its 1-based position, used in messages ("Medicine 2: …")."""
    prefix = f"Medicine {number}: "
    try:
        medication = _check_name(item.get("medication_name"), "Medicine name", 2, 120, _MEDICINE_RE)

        try:
            amount = Decimal(str(item.get("dose_amount"))).normalize()
        except (InvalidOperation, ValueError, TypeError):
            raise TemplateError("Dose must be a number.")
        if not amount.is_finite() or amount <= 0:
            raise TemplateError("Dose must be greater than 0.")
        if amount > 10000:
            raise TemplateError("Dose looks too large. Check the amount and unit.")
        if -amount.as_tuple().exponent > 3:
            raise TemplateError("Dose can have at most 3 decimal places.")

        unit = item.get("dose_unit")
        if unit not in DOSE_UNITS:
            raise TemplateError("Choose a dose unit from the list.")

        frequency = item.get("frequency")
        if frequency not in FREQUENCIES:
            raise TemplateError("Choose how often from the list.")

        duration_unit = item.get("duration_unit")
        if duration_unit not in DURATION_UNITS:
            raise TemplateError("Choose days, weeks or months for the duration.")
        try:
            duration = int(str(item.get("duration_value")))
        except (ValueError, TypeError):
            raise TemplateError("Duration must be a whole number.")
        if duration < 1 or duration > MAX_DURATION[duration_unit]:
            raise TemplateError(
                f"Duration must be between 1 and {MAX_DURATION[duration_unit]} {DURATION_UNITS[duration_unit][1]}."
            )

        instructions = clean_text(item.get("instructions"))
        if len(instructions) > 300:
            raise TemplateError("Instructions must be 300 characters or fewer.")
    except TemplateError as err:
        raise TemplateError(prefix + str(err))

    return {
        "medication_name": medication,
        "dose_amount": amount,
        "dose_unit": unit,
        "frequency": frequency,
        "duration_value": duration,
        "duration_unit": duration_unit,
        "instructions": instructions,
    }


def clean_items(items):
    if not items:
        raise TemplateError("Add at least one medicine.")
    if len(items) > MAX_ITEMS:
        raise TemplateError(f"A template can have at most {MAX_ITEMS} medicines.")
    cleaned, seen = [], {}
    for number, item in enumerate(items, start=1):
        line = clean_item(item, number)
        key = line["medication_name"].lower()
        if key in seen:
            first_number, first_name = seen[key]
            raise TemplateError(f"Medicine {number}: {first_name} is already medicine {first_number}.")
        seen[key] = (number, line["medication_name"])
        cleaned.append(line)
    return cleaned


def clean_template(name, condition, notes):
    name = _check_name(name, "Template name", 3, 80)
    condition = _check_name(condition, "Condition", 2, 80)
    notes = clean_text(notes)
    if len(notes) > 500:
        raise TemplateError("Notes must be 500 characters or fewer.")
    return name, condition, notes


# --- how a line reads on the prescription ------------------------------------

def _number(amount):
    text = format(Decimal(amount).normalize(), "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def dose_text(amount, unit):
    singular, plural = DOSE_UNITS[unit]
    return f"{_number(amount)} {singular if Decimal(amount) == 1 else plural}"


def duration_text(value, unit):
    singular, plural = DURATION_UNITS[unit]
    return f"{value} {singular if int(value) == 1 else plural}"


def as_prescription(line):
    """A cleaned line -> the Prescription fields ("500 mg", "Twice a day", "7 days")."""
    return {
        "medication_name": line["medication_name"],
        "dosage": dose_text(line["dose_amount"], line["dose_unit"]),
        "frequency": FREQUENCIES[line["frequency"]],
        "duration": duration_text(line["duration_value"], line["duration_unit"]),
        "instructions": line["instructions"],
    }

# Canonical catalog of "what staff can request" when sending a doctor's
# verification back for more info. Single source of truth for both the
# staff-facing request dropdown and the doctor-facing "what you can do" card
# (served to the frontend via GET /doctors/verification-requirements so
# neither side hardcodes its own copy of the labels).
REQUIREMENT_CHOICES = [
    ("license_certificate_clarity", "Clearer copy of medical licensure certificate"),
    ("license_number_format", "Proper licensure number format"),
    ("registration_number_format", "Proper registration number format"),
    ("issuing_authority", "Correct issuing authority"),
    ("license_validity_dates", "Correct registration/expiry dates"),
    ("valid_id_clarity", "Clearer copy of valid government ID"),
    ("other", "Other"),
]

REQUIREMENT_LABELS = dict(REQUIREMENT_CHOICES)
VALID_REQUIREMENT_CODES = set(REQUIREMENT_LABELS)

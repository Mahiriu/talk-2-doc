"""Payment/refund policy values, read from settings at call time so tests
(and a test deployment) can change them without touching code. See the
"FEES AND TAX" and "PAYMENT/REFUND TIMING" blocks in config/settings.py."""
from datetime import timedelta
from django.conf import settings

MODE_TEST = "test"
MODE_SIMULATION = "simulation"
MODE_LIVE = "live"


def payments_mode():
    mode = getattr(settings, "PAYMENTS_MODE", MODE_SIMULATION)
    return mode if mode in (MODE_TEST, MODE_SIMULATION, MODE_LIVE) else MODE_SIMULATION


def is_simulation():
    return payments_mode() == MODE_SIMULATION


def setting(name, default=None):
    return getattr(settings, name, default)


def doctor_no_show_grace():
    return timedelta(minutes=setting("DOCTOR_NO_SHOW_GRACE_MINUTES", 15))


def doctor_late_limit():
    """The longest a booked patient waits past their time for a doctor held up
    by another consultation. After this it's a doctor no-show regardless."""
    return timedelta(minutes=setting("DOCTOR_LATE_LIMIT_MINUTES", 45))


def patient_no_show_grace():
    return timedelta(minutes=setting("PATIENT_NO_SHOW_GRACE_MINUTES", 15))


def earning_release_delay():
    return timedelta(hours=setting("EARNING_RELEASE_DELAY_HOURS", 48))


def auto_complete_buffer():
    return timedelta(minutes=setting("AUTO_COMPLETE_BUFFER_MINUTES", 30))


def auto_complete_hard_limit():
    return timedelta(minutes=setting("AUTO_COMPLETE_HARD_LIMIT_MINUTES", 180))


def payment_due_window():
    """How long a patient has to pay once the doctor accepts their request."""
    return timedelta(hours=setting("PAYMENT_DUE_HOURS", 6))


def payment_due_before_start():
    """The payment deadline never falls later than this before the start..."""
    return timedelta(minutes=setting("PAYMENT_DUE_BEFORE_START_MINUTES", 60))


def payment_due_last_call():
    """...unless the doctor accepted after that point: then this before it."""
    return timedelta(minutes=setting("PAYMENT_DUE_LAST_CALL_MINUTES", 15))


def payment_reminder_lead():
    return timedelta(minutes=setting("PAYMENT_REMINDER_MINUTES", 60))


def max_unpaid_bookings():
    return setting("MAX_UNPAID_BOOKINGS", 3)


def refund_claim_link_lifetime():
    return timedelta(days=setting("REFUND_CLAIM_LINK_DAYS", 3))


def refund_window():
    return timedelta(days=setting("REFUND_WINDOW_DAYS", 30))

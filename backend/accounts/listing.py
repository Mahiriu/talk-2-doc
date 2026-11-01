"""Whether patients can find a doctor in the public list, and why not.

One place for the rules, used by the public list itself (accounts.api
_bookable_doctors), by the doctor's own "visible to patients" checklist and by
the admin portal. Items the doctor can fix carry a `link` to the page where
they fix it; the rest (suspension, a pending deletion, an admin hiding the
listing) are shown so nobody is left guessing.
"""
from .models import AccountDeletionRequest

BLOCKING_DELETION_STATUSES = (
    AccountDeletionRequest.Status.PENDING,
    AccountDeletionRequest.Status.APPROVED,
)


def listing_status(doctor):
    user = doctor.user
    has_fee = doctor.consultation_rates.filter(rate_amount__isnull=False).exists()
    has_schedule = doctor.availability_slots.filter(is_active=True).exists()
    has_payout = doctor.payout_details.filter(is_enabled=True).exists()
    deletion_pending = user.deletion_requests.filter(status__in=BLOCKING_DELETION_STATUSES).exists()

    # What the doctor can do something about, in the order they'd do it.
    steps = [
        {
            "key": "verified",
            "label": "Account verified by Talk2Doc",
            "done": bool(doctor.verification_status),
            "hint": "Submit your license and ID for review. We'll notify you once it's approved.",
            "link": "/doctor-profile",
        },
        {
            "key": "payout",
            "label": "Payout method turned on",
            "done": has_payout,
            "hint": "Add a GCash, Maya or bank account and switch it on, so patients' payments can reach you.",
            "link": "/settings?section=payment",
        },
        {
            "key": "fee",
            "label": "Consultation fee set",
            "done": has_fee,
            "hint": "Add at least one consultation fee.",
            "link": "/doctor-schedule",
        },
        {
            "key": "schedule",
            "label": "Weekly schedule with at least one open day",
            "done": has_schedule,
            "hint": "Turn on the days and hours you take consultations.",
            "link": "/doctor-schedule",
        },
    ]
    # Set by Talk2Doc, not the doctor.
    blockers = []
    if user.is_suspended:
        blockers.append({"key": "suspended", "label": "Your account is suspended."})
    if deletion_pending:
        blockers.append({"key": "deletion", "label": "Your account is scheduled for deletion."})
    if not doctor.is_listed:
        blockers.append({"key": "hidden", "label": "Talk2Doc has hidden your listing. Contact support for details."})

    listed = all(s["done"] for s in steps) and not blockers
    return {
        "listed": listed,
        "steps": steps,
        "blockers": blockers,
        "missing": [s["label"] for s in steps if not s["done"]] + [b["label"] for b in blockers],
    }

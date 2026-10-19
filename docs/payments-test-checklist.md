# Payments and refunds: manual test checklist

Run these in **test mode** (PayMongo `sk_test_` key) or **simulation mode** (no key). A "TEST MODE" or "Simulation mode" banner shows on every page while payments aren't live.

## Setup

1. In `backend/.env` (and in Render): `PAYMONGO_SECRET_KEY=sk_test_...` and the test webhook's `PAYMONGO_WEBHOOK_SECRET=whsk_...`. Leave `PAYMENTS_MODE` blank.
2. Run `python manage.py migrate`.
3. To avoid waiting in real time, shorten the timers in `.env` for the test run, for example `DOCTOR_NO_SHOW_GRACE_MINUTES=2`, `PATIENT_NO_SHOW_GRACE_MINUTES=2`, `EARNING_RELEASE_DELAY_HOURS=0`, `AUTO_COMPLETE_BUFFER_MINUTES=2`.
4. Apply the time-based rules on demand with `python manage.py run_payment_sweeps`, or as staff `POST /api/appointments/sweeps/run`. Opening the Appointments page also runs them.
5. First test payment: note the checkout and payment IDs PayMongo returns. Then refund it (scenario 3) and confirm a refund appears in the PayMongo dashboard with a claim link.

For each scenario, check: the appointment status, the refund badge, the patient's and doctor's notifications, the receipt, and the doctor's earnings (On Hold / Available for Payout).

## Scenarios

| # | Do this | Expect |
|---|---|---|
| 1 | Start booking, leave checkout for 3+ minutes | Booking cancelled, nothing charged |
| 2 | Pay after the booking expired (pay on an old checkout link) | Refunded automatically ("Payment arrived after the booking had expired") |
| 3 | Doctor declines a paid booking | Cancelled; refund automatic; QR Ph: "Ready to Claim" with a claim link, then "Refunded" after claiming |
| 4 | Doctor doesn't respond for 24h, or until the start time | Cancelled by system, refunded automatically |
| 5 | Patient cancels before the doctor confirms | Refunded automatically |
| 6 | Patient cancels a confirmed booking within 24h of booking | Cancelled at once, refunded automatically, no doctor approval |
| 7 | Patient tries a normal cancel after 24h | Refused; only "Emergency Cancel" is offered |
| 8 | Patient uses Emergency Cancel | Cancelled; refund "In Review"; admin approves (refunded) or rejects (payment stands) |
| 9 | Doctor cancels a confirmed booking | Refunded automatically |
| 10 | Doctor doesn't start the session by start + grace | "Doctor No-Show", refunded automatically, earning void |
| 11 | Doctor starts, patient never joins, doctor ends after grace | "Patient No-Show", no refund, earning on hold, then available after the review window |
| 12 | Neither side joins | Recorded as doctor no-show, refunded |
| 13 | Patient joins late, inside the grace period | Session completes normally |
| 14 | Patient asks for a review on a no-show | Refund "In Review"; payout stays on hold; admin decides |
| 15 | Patient requests a reschedule, doctor accepts | Moved, payment carries over, earning stays on hold |
| 16 | Patient requests a reschedule, doctor declines | Original time stands |
| 17 | Patient requests a reschedule, doctor never answers | At the original time it reverts to the original slot |
| 18 | Doctor proposes a new time, patient accepts | Moved, payment carries over |
| 19 | Doctor proposes a new time, patient declines or ignores | Cancelled by doctor, refunded automatically |
| 20 | Session starts, then fails; patient asks for a review | Admin decides; payout on hold until then |
| 21 | Session completes (patient joined) | "Completed"; earning available after the review window |
| 22 | Doctor never ends the meet | Auto-completed after the scheduled end + buffer |
| 23 | Patient asks for a review after completion | Admin decides; only possible inside the review window |
| 24–25 | Doctor runs past the booked time | Timer shows "Over by X min"; with another booking right after, a wrap-up warning shows |
| 28 | Doctor ends early | Completed, no partial refund |

## Admin checks

- **Refunds page:** filter "Needs Action" shows pending reviews and failed transfers.
- **Failed refund:** "Retry through PayMongo", or send it yourself and use "Mark as Sent" with the reference number. The patient is notified and the status becomes "Refunded".
- **Payouts:** only "Available for Payout" earnings appear. The payout amount is the net (after any fee the doctor bears).
- **Ledger:** Django admin → Payment transactions shows one charge per payment and a separate refund row linked to it. Rows can't be edited.

## Fees and receipts

1. With no rates set, checkout and the receipt show the Platform Fee, Transfer Fee and Tax lines at ₱0.00, marked "rate not set".
2. Set sample rates (e.g. `PLATFORM_FEE_RATE=10`, `PLATFORM_FEE_PAID_BY=patient`, `TAX_RATE=12`, `TAX_BASE=platform_fee`), restart, and book. The checkout total and the PayMongo charge should be ₱1,112 for a ₱1,000 consultation. The receipt should show the same lines.
3. Change the rates again: the earlier receipt must not change.
4. Clear the sample rates before the BIR values are set.

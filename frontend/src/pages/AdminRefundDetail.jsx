import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Check, X, User, Stethoscope, Calendar, Banknote, Ban, Landmark, CreditCard, MessageSquareText, Send, RefreshCw, ExternalLink } from "lucide-react";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { getRefundRequestDetail, reviewRefundRequest, retryRefund, syncRefund, markRefundSent, markRefundRead } from "../api/paymentHandler";
import AdminHeader from "../components/AdminHeader";
import StatusModal from "../components/StatusModal";
import RefundStatusBadge from "../components/RefundStatusBadge";

const Colors = {
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  green: "#16a34a",
  danger: "#dc2626",
};

function formatDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const datePart = d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const timePart = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
  return `${datePart} ${timePart}`;
}

function formatDate(value) {
  if (!value) return "—";
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function formatFee(amount, currency) {
  if (amount == null) return "—";
  const n = Number(amount).toLocaleString();
  return currency === "PHP" ? `₱${n}` : `${currency} ${n}`;
}

const CANCELLED_BY_LABELS = { patient: "Patient", doctor: "Doctor", system: "System", admin: "Admin" };

// Label for the note the patient/doctor wrote, by what happened. System
// cancellations have no entry: nobody wrote anything, the stored text is
// just the system reason again.
const WRITTEN_REASON_LABELS = {
  patient_cancelled: "Patient's cancellation reason",
  patient_cancellation_approved: "Patient's cancellation reason",
  doctor_cancelled: "Doctor's cancellation reason",
  doctor_declined: "Doctor's reason for declining",
  patient_emergency: "Patient's emergency",
  doctor_reschedule_declined: "Patient's reason for declining the new time",
  no_show_appeal: "Patient's explanation",
  session_issue: "Patient's description of the problem",
};

// The rows of the "Reasons Given" card for this refund.
function reasonRows(r) {
  const rows = [];
  if (r.reason_label) rows.push({ label: "What happened", value: r.reason_label });

  const cancellation = (r.cancellation_reason || "").trim();
  const refund = (r.reason || "").trim();

  // Older requests the system couldn't classify: show both as before.
  if (!r.reason_code) {
    rows.push({ label: "Cancellation reason", value: cancellation });
    rows.push({ label: "Refund request reason", value: refund });
    return rows;
  }

  const writtenLabel = WRITTEN_REASON_LABELS[r.reason_code];
  if (!writtenLabel) return rows;

  rows.push({ label: writtenLabel, value: cancellation || refund });
  // Only a patient cancelling directly can write a separate refund reason.
  if (r.reason_code === "patient_cancelled" && refund && refund !== cancellation) {
    rows.push({ label: "Patient's refund request reason", value: refund });
  }
  return rows;
}

function InfoRow({ Icon, label, value }) {
  return (
    <div className="flex items-start gap-2.5 py-1.5 text-sm">
      <Icon size={15} className="mt-0.5" style={{ color: Colors.textMute }} />
      <span className="w-28 shrink-0" style={{ color: Colors.textMute }}>{label}</span>
      <span className="font-medium" style={{ color: Colors.textDark }}>{value || "—"}</span>
    </div>
  );
}

export default function AdminRefundDetail() {
  useRoleGuard(["staff"], "/admin-login");
  const { id } = useParams();
  const navigate = useNavigate();

  const [refund, setRefund] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [activeAction, setActiveAction] = useState(null); // null | "rejected"
  const [staffNotes, setStaffNotes] = useState("");
  // Recording a refund sent outside PayMongo (GCash/bank transfer).
  const [manualReference, setManualReference] = useState("");
  const [manualNotes, setManualNotes] = useState("");
  const [modal, setModal] = useState({ open: false });
  const [markingRead, setMarkingRead] = useState(false);

  const handleMarkRead = async () => {
    setMarkingRead(true);
    try {
      setRefund(await markRefundRead(id));
    } catch (err) {
      setModal({ open: true, status: "error", title: "Could not mark as read", message: err.message });
    } finally {
      setMarkingRead(false);
    }
  };

  const load = () => {
    setLoading(true);
    setError("");
    getRefundRequestDetail(id)
      .then(setRefund)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, [id]);

  const submitReview = async (decision, notes) => {
    setModal({
      open: true,
      status: "loading",
      title: decision === "approved" ? "Processing refund request…" : "Submitting review…",
      message: "Please wait a moment while the request is being processed.",
    });
    try {
      await reviewRefundRequest(id, { decision, staff_notes: notes });
      setActiveAction(null);
      setStaffNotes("");
      setModal({
        open: true,
        status: "success",
        title: decision === "approved" ? "Refund approved!" : "Refund declined",
        message: decision === "approved"
          ? "The refund has been approved and sent. Check the Money Transfer card: if it couldn't go out automatically, send it manually and record the reference."
          : "The refund request was declined. Both patient and doctor have been notified.",
      });
      load();
    } catch (err) {
      setModal({ open: true, status: "error", title: "Could not process refund", message: err.message });
    }
  };

  // Retry / check status / mark sent: each returns the updated refund.
  const runTransferAction = async (title, action) => {
    setModal({ open: true, status: "loading", title, message: "Please wait a moment." });
    try {
      const updated = await action();
      setRefund(updated);
      setManualReference("");
      setManualNotes("");
      setModal({
        open: true,
        status: updated.disbursement_status === "failed" ? "error" : "success",
        title: updated.disbursement_label,
        message: updated.disbursement_status === "failed"
          ? updated.failure_reason || "The refund still couldn't be sent."
          : updated.disbursement_status === "refunded"
          ? "The refund is complete and the patient has been notified."
          : "The refund is on its way.",
      });
    } catch (err) {
      setModal({ open: true, status: "error", title: "Could not update refund", message: err.message });
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen w-full" style={{ background: Colors.page }}>
        <AdminHeader active="refunds" />
        <p className="p-8 text-center text-sm" style={{ color: Colors.textMute }}>Loading…</p>
      </div>
    );
  }

  if (error || !refund) {
    return (
      <div className="min-h-screen w-full" style={{ background: Colors.page }}>
        <AdminHeader active="refunds" />
        <p className="p-8 text-center text-sm" style={{ color: Colors.danger }}>{error || "Refund request not found."}</p>
      </div>
    );
  }

  const r = refund;

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <AdminHeader active="refunds" />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <button type="button" onClick={() => navigate("/admin-refunds")} className="mb-4 text-sm text-slate-500 transition hover:text-slate-700">
          ← Back to list
        </button>

        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h1 className="mb-1 text-xl font-bold sm:text-2xl">Refund Request</h1>
            <p className="text-sm" style={{ color: Colors.textMute }}>
              Review the reason before approving or declining this refund.
            </p>
          </div>
          {r.is_unread && (
            <button
              type="button"
              onClick={handleMarkRead}
              disabled={markingRead}
              className="shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:bg-slate-50 disabled:opacity-60"
              style={{ borderColor: Colors.cardBorder, color: Colors.blue }}
            >
              {markingRead ? "Marking…" : "Mark as read"}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Appointment</h3>
              <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
                <InfoRow Icon={User} label="Patient" value={r.patient_name} />
                <InfoRow Icon={Stethoscope} label="Doctor" value={`Dr. ${r.doctor_name}`} />
                <InfoRow Icon={Calendar} label="Scheduled for" value={formatDate(r.schedule_date)} />
                <InfoRow Icon={Banknote} label="Refund amount" value={formatFee(r.amount, r.currency)} />
                <InfoRow Icon={Banknote} label="Amount paid" value={formatFee(r.amount_paid, r.currency)} />
                <InfoRow Icon={Ban} label="Cancelled by" value={CANCELLED_BY_LABELS[r.cancelled_by]} />
                {/* platform_fee isn't reported by the API yet (no rate set), so it shows a dash. */}
                <InfoRow Icon={Landmark} label="Platform fee" value={formatFee(r.platform_fee, r.currency)} />
                <InfoRow Icon={CreditCard} label="Transfer fee" value={formatFee(r.transfer_fee, r.currency)} />
              </div>
            </div>

            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Reasons Given</h3>
              <div className="space-y-3">
                {reasonRows(r).map((row) => (
                  <div key={row.label}>
                    <p className="text-xs" style={{ color: Colors.textMute }}>{row.label}</p>
                    <p className="text-sm" style={{ color: Colors.textDark }}>{row.value || "—"}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Money Transfer</h3>
              <div className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {[
                  ["Where the money is", r.disbursement_label],
                  ["Approved", r.status === "pending" ? "Waiting for review" : r.is_automatic ? "Automatically (policy)" : r.reviewed_by_name ? `By ${r.reviewed_by_name}` : "By admin"],
                  ["Sent via", r.method_label || "—"],
                  ["Payment mode", r.payment_mode],
                  ["Receipt No.", r.payment_receipt_number || "—"],
                  ["Refund No.", r.refund_number || "—"],
                  ["PayMongo refund ID", r.gateway_refund_id || "—"],
                  ["Manual reference", r.manual_reference || "—"],
                  ["Attempts", String(r.attempts ?? 0)],
                  ["Completed on", formatDateTime(r.processed_at)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <p className="text-xs" style={{ color: Colors.textMute }}>{label}</p>
                    <p className="font-medium break-all" style={{ color: Colors.textDark }}>{value || "—"}</p>
                  </div>
                ))}
              </div>
              {r.claim_link && r.disbursement_status === "awaiting_claim" && (
                <p className="mt-3 text-xs" style={{ color: Colors.textMute }}>
                  Waiting for the patient to claim it{r.claim_expires_at ? ` before ${formatDateTime(r.claim_expires_at)}` : ""}.{" "}
                  <a href={r.claim_link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline">
                    Claim link <ExternalLink size={12} />
                  </a>
                </p>
              )}
              {r.failure_reason && r.disbursement_status !== "refunded" && (
                <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{r.failure_reason}</p>
              )}
            </div>
          </div>

          <div className="space-y-5">
            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Summary</h3>
              <div className="space-y-3">
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>Status</p>
                  <div className="mt-1"><RefundStatusBadge status={r.status} disbursement={r.disbursement_status} staff /></div>
                </div>
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>Requested On</p>
                  <p className="text-sm font-medium" style={{ color: Colors.textDark }}>{formatDateTime(r.requested_at)}</p>
                </div>
                {r.reviewed_at && (
                  <div>
                    <p className="text-xs" style={{ color: Colors.textMute }}>Reviewed On</p>
                    <p className="text-sm font-medium" style={{ color: Colors.textDark }}>{formatDateTime(r.reviewed_at)}</p>
                  </div>
                )}
                {r.staff_notes && (
                  <div>
                    <p className="text-xs" style={{ color: Colors.textMute }}>Admin Notes</p>
                    <p className="text-sm" style={{ color: Colors.textDark }}>{r.staff_notes}</p>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Review</h3>

              {r.status !== "pending" ? (
                <div
                  className="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white opacity-80"
                  style={{ background: r.status === "approved" ? Colors.green : Colors.danger }}
                >
                  {r.status === "approved" ? (<><Check size={16} /> Approved</>) : (<><X size={16} /> Declined</>)}
                </div>
              ) : activeAction === "rejected" ? (
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold" style={{ color: Colors.textMute }}>
                    <MessageSquareText size={13} /> Reason for declining
                  </label>
                  <textarea
                    value={staffNotes}
                    onChange={(e) => setStaffNotes(e.target.value)}
                    rows={3}
                    className="w-full rounded-lg border bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                    style={{ borderColor: Colors.cardBorder }}
                    placeholder="Explain why, so the patient knows what happened…"
                  />
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => { setActiveAction(null); setStaffNotes(""); }}
                      className="flex-1 rounded-full border px-4 py-2 text-sm font-semibold transition hover:bg-slate-50"
                      style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!staffNotes.trim()}
                      onClick={() => submitReview("rejected", staffNotes.trim())}
                      className="flex-1 rounded-full px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-50"
                      style={{ background: Colors.danger }}
                    >
                      Submit
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => submitReview("approved", "")}
                    className="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
                    style={{ background: Colors.green }}
                  >
                    <Check size={16} /> Approve Refund
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveAction("rejected")}
                    className="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
                    style={{ background: Colors.danger }}
                  >
                    <X size={16} /> Decline
                  </button>
                </div>
              )}
            </div>

            {r.status === "approved" && ["failed", "processing", "awaiting_claim"].includes(r.disbursement_status) && (
              <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
                <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Send the Refund</h3>
                <div className="space-y-2.5">
                  {r.disbursement_status === "failed" ? (
                    <button
                      type="button"
                      onClick={() => runTransferAction("Retrying through PayMongo…", () => retryRefund(id))}
                      className="flex w-full items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-sm font-semibold transition hover:bg-slate-50"
                      style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                    >
                      <RefreshCw size={15} /> Retry through PayMongo
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => runTransferAction("Checking with PayMongo…", () => syncRefund(id))}
                      className="flex w-full items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-sm font-semibold transition hover:bg-slate-50"
                      style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                    >
                      <RefreshCw size={15} /> Check status now
                    </button>
                  )}
                  <div className="border-t pt-3" style={{ borderColor: Colors.cardBorder }}>
                    <p className="mb-1.5 text-xs" style={{ color: Colors.textMute }}>
                      Sent it yourself (GCash or bank)? Record the transfer reference to complete the refund.
                    </p>
                    <input
                      value={manualReference}
                      onChange={(e) => setManualReference(e.target.value)}
                      placeholder="Reference number"
                      className="w-full rounded-lg border bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                      style={{ borderColor: Colors.cardBorder }}
                    />
                    <input
                      value={manualNotes}
                      onChange={(e) => setManualNotes(e.target.value)}
                      placeholder="Notes (optional)"
                      className="mt-2 w-full rounded-lg border bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                      style={{ borderColor: Colors.cardBorder }}
                    />
                    <button
                      type="button"
                      disabled={!manualReference.trim()}
                      onClick={() =>
                        runTransferAction("Recording manual refund…", () =>
                          markRefundSent(id, { reference: manualReference.trim(), notes: manualNotes.trim() })
                        )
                      }
                      className="mt-2 flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                      style={{ background: Colors.green }}
                    >
                      <Send size={15} /> Mark as Sent
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      <StatusModal
        open={modal.open}
        status={modal.status}
        title={modal.title}
        message={modal.message}
        accent={Colors.blue}
        onClose={() => setModal({ open: false })}
      />
    </div>
  );
}

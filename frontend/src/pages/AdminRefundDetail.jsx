import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Check, X, User, Stethoscope, Calendar, Banknote, Ban, Landmark, CreditCard, MessageSquareText } from "lucide-react";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { getRefundRequestDetail, reviewRefundRequest } from "../api/paymentHandler";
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

const CANCELLED_BY_LABELS = { patient: "Patient", doctor: "Doctor", system: "System" };

// Label for the note the patient/doctor wrote, by what happened. System
// cancellations have no entry: nobody wrote anything, the stored text is
// just the system reason again.
const WRITTEN_REASON_LABELS = {
  patient_cancelled: "Patient's cancellation reason",
  patient_cancellation_approved: "Patient's cancellation reason",
  doctor_cancelled: "Doctor's cancellation reason",
  doctor_declined: "Doctor's reason for declining",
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
  const [modal, setModal] = useState({ open: false });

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
          ? "The refund has been approved. The amount has been deducted from the doctor's earnings, and both patient and doctor have been notified."
          : "The refund request was declined. Both patient and doctor have been notified.",
      });
      load();
    } catch (err) {
      setModal({ open: true, status: "error", title: "Could not process refund", message: err.message });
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

        <h1 className="mb-1 text-xl font-bold sm:text-2xl">Refund Request</h1>
        <p className="mb-5 text-sm" style={{ color: Colors.textMute }}>
          Review the reason before approving or declining this refund.
        </p>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Appointment</h3>
              <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
                <InfoRow Icon={User} label="Patient" value={r.patient_name} />
                <InfoRow Icon={Stethoscope} label="Doctor" value={`Dr. ${r.doctor_name}`} />
                <InfoRow Icon={Calendar} label="Scheduled for" value={formatDate(r.schedule_date)} />
                <InfoRow Icon={Banknote} label="Refund amount" value={formatFee(r.amount, r.currency)} />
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
          </div>

          <div className="space-y-5">
            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Summary</h3>
              <div className="space-y-3">
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>Status</p>
                  <div className="mt-1"><RefundStatusBadge status={r.status} /></div>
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

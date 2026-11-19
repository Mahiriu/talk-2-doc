import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CreditCard, FileText, Loader2, MessageCircle, Video } from "lucide-react";
import { getAppointmentDetail } from "../api/doctorAppointmentHandler";
import { getCurrentUser } from "../api/authService";
import { stableMediaUrl } from "../api/axios";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { formatPayBy, isAwaitingPayment } from "../utils/paymentDue";
import BetaTesterBadge from "../components/BetaTesterBadge";
import PaymentModal from "../components/PaymentModal";

const STATUS = {
  pending_payment: { label: "Awaiting payment", tone: "bg-amber-50 text-amber-700" },
  pending_confirmation: { label: "Awaiting confirmation", tone: "bg-amber-50 text-amber-700" },
  awaiting_payment: { label: "Awaiting payment", tone: "bg-sky-50 text-sky-700" },
  queued: { label: "In queue", tone: "bg-teal-50 text-teal-700" },
  confirmed: { label: "Confirmed", tone: "bg-teal-50 text-teal-700" },
  in_progress: { label: "In progress", tone: "bg-teal-50 text-teal-700" },
  completed: { label: "Completed", tone: "bg-green-50 text-green-700" },
  cancellation_requested: { label: "Cancellation requested", tone: "bg-amber-50 text-amber-700" },
  cancelled: { label: "Cancelled", tone: "bg-red-50 text-red-700" },
  canceled_refunded: { label: "Cancelled and refunded", tone: "bg-red-50 text-red-700" },
  doctor_no_show: { label: "Doctor didn't attend", tone: "bg-red-50 text-red-700" },
  patient_no_show: { label: "Patient didn't attend", tone: "bg-red-50 text-red-700" },
};

const REFUND_STATUS = {
  awaiting_claim: "Ready to claim",
  processing: "Processing",
  refunded: "Refunded",
  failed: "Failed",
};

const CANCELLED_BY = { patient: "the patient", doctor: "the doctor", system: "Talk2Doc" };

function formatDate(value) {
  if (!value) return "";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

function formatTime(value) {
  if (!value) return "";
  const [hour, minute] = value.split(":").map(Number);
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function formatMoney(amount, currency) {
  if (amount == null) return "";
  const value = Number(amount).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return currency === "PHP" || !currency ? `₱${value}` : `${currency} ${value}`;
}

function humanize(text) {
  const words = String(text || "").replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function Row({ label, children }) {
  if (children === "" || children == null) return null;
  return (
    <div className="grid grid-cols-1 gap-0.5 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
      <dt className="text-xs font-medium text-slate-500 sm:text-sm">{label}</dt>
      <dd className="text-sm text-slate-800 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function yesNo(value) {
  if (value == null) return "";
  return value ? "Yes" : "No";
}

// The health history a patient sent with a booking request, for the doctor
// to read before accepting. It's saved to the patient's records once paid.
function RequestHealthHistory({ history }) {
  const social = history.social_history || {};
  const tobacco = [
    social.tobacco_packs_per_day && `${social.tobacco_packs_per_day} packs a day`,
    social.tobacco_years && `for ${social.tobacco_years} years`,
  ].filter(Boolean).join(" ");
  const alcohol = social.alcohol_drinks_per
    ? `${social.alcohol_drinks_per} drinks a ${social.alcohol_period || "day"}`
    : "";
  return (
    <div className="mt-5 border-t border-slate-100 pt-5">
      <h2 className="text-sm font-semibold text-slate-900">Health history sent with this request</h2>
      <dl className="mt-1 divide-y divide-slate-100">
        <Row label="Allergies">{history.nkda ? "No known drug allergies" : history.allergies}</Row>
        <Row label="Past medical & surgical">{history.past_medical_surgical}</Row>
        <Row label="Pregnant">{yesNo(history.is_pregnant)}</Row>
        <Row label="Breast-feeding">{yesNo(history.is_breastfeeding)}</Row>
        <Row label="Last menstrual period">{history.lmp ? formatDate(history.lmp) : ""}</Row>
        <Row label="Tobacco">{tobacco}</Row>
        <Row label="Alcohol">{alcohol}</Row>
        <Row label="Other substances">{social.drugs}</Row>
        <Row label="Preferred pharmacy">{history.pharmacy}</Row>
      </dl>
    </div>
  );
}

function Person({ name, photo, detail, isBetaTester = false }) {
  const [failed, setFailed] = useState(false);
  const initials = name.split(" ").filter((w) => /^[a-z]/i.test(w) && w !== "Dr.").slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <div className="flex min-w-0 items-center gap-3">
      {photo && !failed ? (
        <img src={photo} alt="" onError={() => setFailed(true)} className="h-12 w-12 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-teal-50 text-sm font-semibold text-teal-700">{initials}</span>
      )}
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <p className="truncate font-semibold text-slate-900">{name}</p>
          {isBetaTester && <BetaTesterBadge />}
        </div>
        {detail &&<p className="truncate text-xs text-slate-500">{detail}</p>}
      </div>
    </div>
  );
}

// One appointment on its own, whichever day it's on: where a notification about
// another day leads, since the Appointments page opens on today's list.
export default function AppointmentDetail() {
  useRoleGuard(["patient", "doctor"]);
  const { appointmentId } = useParams();
  const navigate = useNavigate();
  const isDoctor = getCurrentUser()?.role === "doctor";
  const [appointment, setAppointment] = useState(null);
  const [error, setError] = useState("");
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    let active = true;
    getAppointmentDetail(appointmentId)
      .then((data) => active && setAppointment(data))
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [appointmentId]);

  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate("/appointments"));

  const body = () => {
    if (error) {
      return (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-800">This appointment couldn&apos;t be opened.</p>
          <p className="mt-1 text-sm text-slate-500">{error}</p>
          <Link to="/appointments" className="mt-4 inline-block text-sm font-semibold text-teal-700">View all appointments</Link>
        </div>
      );
    }
    if (!appointment) {
      return (
        <p className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
          <Loader2 size={16} className="animate-spin" /> Loading appointment…
        </p>
      );
    }

    const a = appointment;
    const status = STATUS[a.status] || { label: humanize(a.status), tone: "bg-slate-100 text-slate-700" };
    const name = isDoctor
      ? `${a.patient_first_name} ${a.patient_last_name}`.trim()
      : `Dr. ${a.doctor_name || ""}`.trim();
    const detail = isDoctor
      ? [a.patient_age != null ? `${a.patient_age} years old` : "", a.patient_gender].filter(Boolean).join(" · ")
      : "";
    const photo = stableMediaUrl(isDoctor ? a.patient_profile_picture : a.doctor_profile_picture);
    const refund = a.refund_disbursement_status || a.refund_status;
    const cancelled = ["cancelled", "canceled_refunded", "cancellation_requested"].includes(a.status);

    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Person name={name} photo={photo} detail={detail} isBetaTester={!isDoctor && a.doctor_is_beta_tester} />
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${status.tone}`}>{status.label}</span>
        </div>

        <dl className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
          <Row label="Date">{formatDate(a.schedule_date)}</Row>
          <Row label="Time">
            {a.schedule_time ? `${formatTime(a.schedule_time)} · ${a.duration_minutes} minutes` : ""}
          </Row>
          {a.is_reschedule && a.reschedule_date && (
            <Row label="Requested new time">
              {`${formatDate(a.reschedule_date)}, ${formatTime(a.reschedule_time)}`}
            </Row>
          )}
          <Row label="Type">{a.kind === "on_demand" ? "As soon as possible (queue)" : "Scheduled"}</Row>
          <Row label="Reason for visit">{a.consultation_type}</Row>
          <Row label="Fee">
            {a.consultation_fee != null ? `${formatMoney(a.consultation_fee, a.currency)} · ${a.is_paid ? "Paid" : "Not paid"}` : ""}
          </Row>
          {isAwaitingPayment(a) && <Row label="Pay by">{formatPayBy(a.payment_due_at)}</Row>}
          {cancelled && (
            <Row label="Cancellation">
              {[CANCELLED_BY[a.cancelled_by] && `By ${CANCELLED_BY[a.cancelled_by]}`, a.cancellation_reason].filter(Boolean).join(": ")}
            </Row>
          )}
          {refund && (
            <Row label="Refund">
              {[formatMoney(a.refund_amount, a.currency), REFUND_STATUS[refund] || humanize(refund), a.refund_number].filter(Boolean).join(" · ")}
            </Row>
          )}
        </dl>

        {isDoctor && a.request_health_history && <RequestHealthHistory history={a.request_health_history} />}

        {(a.room_available || (isDoctor && a.has_emr) || (!isDoctor && isAwaitingPayment(a))) && (
          <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-5">
            {!isDoctor && isAwaitingPayment(a) && (
              <button
                type="button"
                onClick={() => setPaying(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700"
              >
                <CreditCard size={15} />
                Pay Now
              </button>
            )}
            {a.room_available && (
              <Link
                to={`/room/${a.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700"
              >
                {a.status === "completed" ? <MessageCircle size={15} /> : <Video size={15} />}
                {a.status === "completed" ? "Open Conversation" : "Go to Room"}
              </Link>
            )}
            {isDoctor && a.has_emr && (
              <Link
                to={`/emr/${a.id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <FileText size={15} />
                View Medical Record
              </Link>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen w-full" style={{ background: "#f7f9fb", color: "#1f2731" }}>
      <main className="mx-auto max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
        <button type="button" onClick={goBack} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-teal-700">
          <ArrowLeft size={16} />
          Back
        </button>
        <h1 className="mb-5 text-xl font-bold sm:text-2xl">Appointment Details</h1>
        {body()}
      </main>
      {paying && appointment && (
        <PaymentModal
          appointment={appointment}
          doctorName={appointment.doctor_name ? `Dr. ${appointment.doctor_name}` : ""}
          onClose={() => setPaying(false)}
        />
      )}
    </div>
  );
}

import { useState, useEffect, useCallback } from "react";
import { useParams, useLocation, useNavigate, Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, CreditCard, Loader2, Lock } from "lucide-react";
import Logo from "../assets/logo.png";
import { getAppointmentDetail, startMeet, endMeet, markPatientNoShow, setScribeConsent, setCallPresence } from "../api/doctorAppointmentHandler";
import { openThread, listMessages, sendMessage, sendAttachment, markThreadRead } from "../api/chatHandler";
import { getCurrentUser } from "../api/authService";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { stableMediaUrl } from "../api/axios";
import { bookingStep, isAwaitingPayment, isUnpaidRequest, payByParts, timeLeftLabel } from "../utils/paymentDue";
import BookingProgress, { Eyebrow } from "../components/BookingProgress";
import WaitingRoom from "../components/WaitingRoom";
import PaymentModal from "../components/PaymentModal";
import Navbar from "../components/Navbar";

const Colors = {
  headerBg: "#d9ebef",
  green: "#16a34a",
  page: "#f7f9fb",
  textDark: "#1f2731",
  textMute: "#5c6166",
  danger: "#dc2626",
};

// Short enough to feel like real-time chat/status updates without a
// websocket, long enough not to hammer the API.
const POLL_MS = 2000;

// Same messages, same read state: nothing for the chat to re-render.
function sameMessages(a, b) {
  return a.length === b.length && a.every((m, i) => m.id === b[i].id && m.is_read === b[i].is_read);
}

function formatLongDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

function formatSlot(dateStr, timeStr) {
  if (!dateStr) return "";
  const at = new Date(`${dateStr}T${timeStr || "00:00"}`);
  if (Number.isNaN(at.getTime())) return dateStr;
  return `${formatLongDate(dateStr)} · ${at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}

// A request expires 24 hours after it's made, or at the appointment time if
// that comes first (expire_stale_pending_confirmation in the backend).
const REQUEST_TTL_HOURS = 24;

function answerDeadline(appointment) {
  const made = new Date(appointment.created_at).getTime() + REQUEST_TTL_HOURS * 3600000;
  const start = new Date(`${appointment.schedule_date}T${appointment.schedule_time}`).getTime();
  return new Date(Math.min(made, start)).toISOString();
}

// The room of a booking the patient hasn't paid for yet: while the doctor
// decides, and then the payment that confirms it. Chat and the call stay
// closed until it's paid (the server refuses both before then too).
function PaymentGate({ appointment, doctorName, doctorPhoto, onPay }) {
  const accepted = isAwaitingPayment(appointment);
  // The countdown moves on while the room stays open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const deadline = accepted ? appointment.payment_due_at : answerDeadline(appointment);
  const due = deadline ? payByParts(deadline) : null;
  const initials = doctorName
    .split(" ")
    .filter((w) => /^[a-z]/i.test(w) && w !== "Dr.")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  return (
    <section className="t2d-rise mx-auto w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="p-6 sm:p-8">
        <Eyebrow>Consultation room</Eyebrow>
        <h1 className="mt-3 text-2xl font-bold leading-tight tracking-tight text-slate-900 sm:text-[1.75rem]">
          {accepted ? "Accepted. Pay to confirm." : "Sent. Waiting to be accepted."}
        </h1>

        <div className="mt-4 flex items-center gap-3">
          {doctorPhoto ? (
            <img src={doctorPhoto} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
          ) : (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-50 text-xs font-semibold text-teal-700">
              {initials}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{doctorName}</p>
            <p className="truncate text-xs tabular-nums text-slate-500">
              {formatSlot(appointment.schedule_date, appointment.schedule_time)}
            </p>
          </div>
        </div>

        <BookingProgress current={bookingStep(appointment)} className="mt-6" />

        {due && (
          <div className="mt-6 flex items-end justify-between gap-4 border-l-2 border-teal-500 pl-3">
            <div>
              <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-slate-500">
                {accepted ? "Pay before" : "Doctor answers by"}
              </p>
              <p className="text-2xl font-bold leading-none tabular-nums text-slate-900">
                {due.time} <span className="text-sm font-medium text-slate-500">{due.day}</span>
              </p>
            </div>
            <p className="flex items-center gap-1.5 pb-0.5 text-xs font-semibold tabular-nums text-teal-700">
              <span className="t2d-live-dot h-1.5 w-1.5 rounded-full bg-teal-500" aria-hidden="true" />
              {timeLeftLabel(deadline, now)}
            </p>
          </div>
        )}

        <p className="mt-5 text-sm leading-relaxed text-slate-600">
          {accepted
            ? "Your doctor accepted the appointment. Pay before the deadline to confirm it; if it isn't paid by then, it's cancelled and the time is released."
            : "You haven't been charged. Once your doctor accepts, you'll pay here to confirm it. If they don't answer in time, the request expires."}
        </p>

        {accepted && (
          <button
            type="button"
            onClick={onPay}
            className="group mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-teal-700 active:scale-[0.98] sm:w-auto"
          >
            <CreditCard size={16} />
            Pay Now
            <ArrowRight size={16} className="transition group-hover:translate-x-0.5" />
          </button>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
          <li className="flex items-center gap-1.5">
            <Lock size={12} className="shrink-0" /> Chat opens once paid
          </li>
          <li className="flex items-center gap-1.5">
            <Lock size={12} className="shrink-0" /> Video call opens once paid
          </li>
        </ul>
        <Link to="/appointments" className="text-sm font-semibold text-teal-700 hover:text-teal-800">
          Back to Appointments
        </Link>
      </div>
    </section>
  );
}

// Container for /room/:appointmentId — owns data-fetching/polling for the
// appointments+chat APIs and hands plain props to the reusable <WaitingRoom>.
// If we arrived via a "Go to Room" link, the caller already had the full
// appointment object, so we render immediately from that and revalidate in
// the background instead of showing a spinner for data we already have.
export default function Room() {
  useRoleGuard(["patient", "doctor"]);
  const { appointmentId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const user = getCurrentUser();

  // Used once: taken off the history entry, so coming back to this page later
  // (browser Back, a reload) doesn't put anyone into the call unasked.
  const [autoJoin] = useState(() => Boolean(location.state?.autoJoin));
  useEffect(() => {
    if (location.state?.autoJoin) navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);

  const prefetched = location.state?.appointment ?? null;
  const [appointment, setAppointment] = useState(prefetched);
  const [loading, setLoading] = useState(!prefetched);
  const [error, setError] = useState("");

  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [sending, setSending] = useState(false);
  // The payment modal opens by itself once the doctor has accepted (and the
  // moment they do, while the patient waits here); "Not Now" keeps it closed
  // until the patient presses Pay Now.
  const [payDismissed, setPayDismissed] = useState(false);

  const loadAppointment = useCallback(async () => {
    try {
      const data = await getAppointmentDetail(appointmentId);
      // Polled every few seconds: keep the same object when nothing changed,
      // so the room doesn't re-render for nothing.
      setAppointment((prev) => (prev && JSON.stringify(prev) === JSON.stringify(data) ? prev : data));
      return data;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setLoading(false);
    }
  }, [appointmentId]);

  // Open (or fetch) the chat thread as soon as we know who the other party
  // is. If we already have prefetched appointment data, this starts right
  // away in parallel with the background revalidation fetch below, instead
  // of waiting on it.
  useEffect(() => {
    let active = true;

    (async () => {
      const data = prefetched ?? (await loadAppointment());
      if (prefetched) loadAppointment(); // revalidate in the background
      if (!active || !data || !data.room_available) return;

      const amDoctor = user?.role === "doctor" || (user?.id != null && Number(user.id) === Number(data.doctor_user_id));
      const otherUserId = amDoctor ? data.patient_user_id : data.doctor_user_id;
      try {
        const t = await openThread(otherUserId);
        if (!active) return;
        setThread(t);
        const msgs = await listMessages(t.id);
        if (active) setMessages(msgs);
        markThreadRead(t.id).catch(() => {}); // best-effort, doesn't block the chat
      } catch (err) {
        // An archived (completed) appointment that never had a conversation
        // opened during the live consultation has nothing to read — that's
        // expected, not an error, so leave messages empty instead of
        // surfacing a scary red banner.
        if (active && data.status !== "completed") setError(err.message);
      }
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointmentId]);

  // Poll for appointment status changes (meet presence) and new messages.
  // Each round starts only once the previous one has finished: a fixed
  // interval kept starting new requests while slow ones were still pending,
  // so on a slow connection they piled up without end (the page's memory and
  // the server's load growing the whole time the room was open).
  const myId = user?.id;
  useEffect(() => {
    let stopped = false;
    let timer = null;
    const tick = async () => {
      try {
        await loadAppointment();
        if (thread && !stopped) {
          try {
            const msgs = await listMessages(thread.id);
            if (stopped) return;
            setMessages((prev) => (sameMessages(prev, msgs) ? prev : msgs));
            // Only when the other side sent something still unread: marking
            // read makes the navbar badge and notification toasts refetch.
            if (msgs.some((m) => !m.is_read && Number(m.sender_id) !== Number(myId))) {
              await markThreadRead(thread.id).catch(() => {}); // best-effort, doesn't block the chat
            }
          } catch {
            // transient poll failure — next round will retry
          }
        }
      } finally {
        if (!stopped) timer = setTimeout(tick, POLL_MS);
      }
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [loadAppointment, thread, myId]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-sm" style={{ color: Colors.textMute }}>
        <Loader2 size={18} className="animate-spin" />
        Loading room…
      </div>
    );
  }

  if (error && !appointment) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <p className="text-sm" style={{ color: Colors.danger }}>{error}</p>
        <Link to="/appointments" className="text-sm font-semibold" style={{ color: Colors.green }}>
          Back to Appointments
        </Link>
      </div>
    );
  }

  const amDoctor = user?.role === "doctor" || (user?.id != null && Number(user.id) === Number(appointment.doctor_user_id));
  const otherName = thread?.other_participant
    ? `${thread.other_participant.first_name || ""} ${thread.other_participant.last_name || ""}`.trim()
    : amDoctor
    ? `${appointment.patient_first_name || ""} ${appointment.patient_last_name || ""}`.trim()
    : appointment.doctor_name || (appointment.doctor_first_name ? `${appointment.doctor_first_name} ${appointment.doctor_last_name || ""}`.trim() : "Doctor");
  const myName = user ? `${user.first_name || ""} ${user.last_name || ""}`.trim() : "You";
  
  // The appointment's link comes first: it's fresh from the server, while the
  // copy in the saved user was signed at login and expires.
  const myPhotoRaw = (amDoctor ? appointment.doctor_profile_picture : appointment.patient_profile_picture) || user?.profile_picture;
  const myPhoto = stableMediaUrl(myPhotoRaw);

  const otherPhotoRaw = amDoctor
    ? (appointment.patient_profile_picture || thread?.other_participant?.profile_picture)
    : (appointment.doctor_profile_picture || thread?.other_participant?.profile_picture);
  const otherPhoto = stableMediaUrl(otherPhotoRaw);
  // Activity status of the person on the other side of this room. Rides along
  // on the appointment poll above, so it stays current with no extra request.
  const otherOnline = Boolean(amDoctor ? appointment.patient_is_online : appointment.doctor_is_online);

  let roomUnavailableReason = `Room access closes 3 days after the appointment (${formatLongDate(appointment.room_expires_at)}).`;
  if (appointment.status === "queued") {
    roomUnavailableReason = "You're in the doctor's queue. The room opens when they call you in — see your place in line from My Appointments.";
  } else if (appointment.status === "pending_confirmation") {
    roomUnavailableReason = "This appointment is awaiting doctor confirmation. Room access is not available until your doctor accepts the request.";
  } else if (appointment.status === "awaiting_payment") {
    roomUnavailableReason = "You accepted this appointment. The room opens once the patient pays for it.";
  } else if (appointment.status === "cancellation_requested") {
    roomUnavailableReason = "Cancellation has been requested for this appointment. Room access is unavailable.";
  } else if (appointment.status === "cancelled" || appointment.status === "canceled_refunded") {
    roomUnavailableReason = "This appointment was cancelled.";
  } else if (appointment.status === "doctor_no_show") {
    roomUnavailableReason = "The doctor didn't start this consultation in time, so it was cancelled and refunded.";
  } else if (appointment.status === "patient_no_show") {
    roomUnavailableReason = "This consultation was recorded as a patient no-show.";
  } else if (!appointment.is_paid) {
    roomUnavailableReason = "This appointment has not been paid for.";
  }

  const patientPhotoRaw = appointment.patient_profile_picture || (!amDoctor ? user?.profile_picture : thread?.other_participant?.profile_picture);
  const patientDetails = {
    name: `${appointment.patient_first_name || ""} ${appointment.patient_last_name || ""}`.trim(),
    age: appointment.patient_age,
    gender: appointment.patient_gender,
    reason: appointment.consultation_type,
    phone: appointment.patient_phone,
    email: appointment.patient_email,
    photoUrl: stableMediaUrl(patientPhotoRaw),
    // Only present once the full detail fetch lands (list-view prefetch doesn't include it).
    lastConsultation: appointment.last_consultation,
  };

  // Another account was signed into this browser since the page loaded, so
  // the server refused the message: reload to show the account really in use.
  const reloadIfSessionChanged = (err) => {
    if (err?.cause?.response?.status === 409) window.location.reload();
  };

  const handleSendMessage = async (text) => {
    if (!thread) return;
    setSending(true);
    try {
      const msg = await sendMessage(thread.id, text, user?.id);
      setMessages((list) => [...list, msg]);
    } catch (err) {
      reloadIfSessionChanged(err);
      throw err;
    } finally {
      setSending(false);
    }
  };

  // A photo, video, audio clip or document, with an optional caption. Errors
  // (a refused file, a failed upload) are thrown back to the chat box, which
  // shows them.
  const handleSendAttachment = async (file, text) => {
    if (!thread) return;
    setSending(true);
    try {
      const msg = await sendAttachment(thread.id, file, text, user?.id);
      setMessages((list) => [...list, msg]);
    } catch (err) {
      reloadIfSessionChanged(err);
      throw err;
    } finally {
      setSending(false);
    }
  };

  const handleStartMeet = async () => {
    setAppointment(await startMeet(appointmentId));
  };

  const handleEndMeet = async () => {
    setAppointment(await endMeet(appointmentId));
  };

  const handleMarkNoShow = async () => {
    setAppointment(await markPatientNoShow(appointmentId));
  };

  const handleScribeConsent = async (consent) => {
    setAppointment(await setScribeConsent(appointmentId, consent));
  };

  const handleCallPresence = async (inCall) => {
    setAppointment(await setCallPresence(appointmentId, inCall));
  };

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      {/* Tablets and desktops: the app's sidebar; phones keep this slim bar
          with its way back to Appointments. */}
      <Navbar active="appointments" sidebarOnly />
      <header className="w-full md:hidden" style={{ background: Colors.headerBg }}>
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:px-6">
          <Link to="/appointments" className="flex items-center gap-1 text-sm font-medium" style={{ color: Colors.textDark }}>
            <ArrowLeft size={18} />
            Back
          </Link>
          <div className="ml-2 flex items-center gap-2">
            <img src={Logo} alt="Talk2Doc logo" className="h-6 w-6" />
            <span className="text-lg font-semibold text-slate-600/90">Talk2Doc</span>
          </div>
        </div>
      </header>

      {/* Desktops: the room fills the screen beside the sidebar — its full
          height and width — and only the chat and details scroll inside. */}
      <main className="mx-auto w-full min-w-0 max-w-5xl px-4 py-6 sm:px-6 lg:flex lg:h-dvh lg:max-w-none lg:flex-col lg:py-5">
        {!amDoctor && isUnpaidRequest(appointment) ? (
          <>
            <PaymentGate
              appointment={appointment}
              doctorName={otherName.startsWith("Dr.") ? otherName : `Dr. ${otherName}`}
              doctorPhoto={otherPhoto}
              onPay={() => setPayDismissed(false)}
            />
            {isAwaitingPayment(appointment) && !payDismissed && (
              <PaymentModal
                appointment={appointment}
                doctorName={otherName.startsWith("Dr.") ? otherName : `Dr. ${otherName}`}
                onClose={() => setPayDismissed(true)}
              />
            )}
          </>
        ) : (
        <WaitingRoom
          key={appointmentId}
          backTo={amDoctor ? "/appointments?tab=today" : "/appointments"}
          roomAvailable={appointment.room_available}
          roomUnavailableReason={roomUnavailableReason}
          otherName={otherName}
          otherIsBetaTester={!amDoctor && appointment.doctor_is_beta_tester}
          myName={myName}
          myPhoto={myPhoto}
          otherPhoto={otherPhoto}
          otherOnline={otherOnline}
          currentUserId={user?.id}
          scheduleDate={appointment.schedule_date}
          scheduleTime={appointment.schedule_time}
          durationMinutes={appointment.duration_minutes}
          status={appointment.status}
          meetingStartedAt={appointment.meeting_started_at}
          isDoctor={amDoctor}
          onStartMeet={handleStartMeet}
          onEndMeet={handleEndMeet}
          onMarkNoShow={handleMarkNoShow}
          patientJoined={Boolean(appointment.patient_joined_at || appointment.patient_in_call)}
          noShowAvailableAt={appointment.patient_no_show_available_at}
          nextAppointmentStart={appointment.next_appointment_start}
          overrunWarningMinutes={appointment.overrun_warning_minutes}
          messages={messages}
          onSendMessage={handleSendMessage}
          onSendAttachment={handleSendAttachment}
          threadId={thread?.id ?? null}
          sending={sending}
          patientDetails={patientDetails}
          consultationFee={appointment.consultation_fee}
          currency={appointment.currency}
          isPaid={appointment.is_paid}
          appointmentId={appointmentId}
          scribeConsent={appointment.ai_scribe_consent}
          onScribeConsent={handleScribeConsent}
          doctorInCall={appointment.doctor_in_call}
          patientInCall={appointment.patient_in_call}
          onCallPresence={handleCallPresence}
          hasEmr={appointment.has_emr}
          emrId={appointment.emr_id}
          autoJoin={autoJoin}
        />
        )}
      </main>
    </div>
  );
}

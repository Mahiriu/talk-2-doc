import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { getAppointmentDetail } from "../api/doctorAppointmentHandler";
import { listMessages } from "../api/chatHandler";
import { stableMediaUrl } from "../api/axios";
import { useAuthSession } from "../hooks/useAuthSession";
import {
  closeCall,
  expandCall,
  getActiveCall,
  minimizeCall,
  updateCallProps,
  useActiveCall,
} from "../hooks/useActiveCall";
import CallStub from "./CallStub";
import ErrorBoundary from "./ErrorBoundary";

const AWAY_POLL_MS = 3000;
const ENDED_STATUSES = ["completed", "cancelled", "canceled_refunded", "patient_no_show", "doctor_no_show"];

// What the room page would pass the call, taken from a fresh appointment.
function liveProps(appointment, isDoctor) {
  const mine = isDoctor ? appointment.doctor_profile_picture : appointment.patient_profile_picture;
  const theirs = isDoctor ? appointment.patient_profile_picture : appointment.doctor_profile_picture;
  return {
    otherInCall: isDoctor ? appointment.patient_in_call : appointment.doctor_in_call,
    otherOnline: Boolean(isDoctor ? appointment.patient_is_online : appointment.doctor_is_online),
    otherIsBetaTester: !isDoctor && Boolean(appointment.doctor_is_beta_tester),
    patientJoined: Boolean(appointment.patient_joined_at || appointment.patient_in_call),
    scribeConsent: appointment.ai_scribe_consent,
    nextAppointmentStart: appointment.next_appointment_start,
    ...(mine ? { myPhoto: stableMediaUrl(mine) } : {}),
    ...(theirs ? { otherPhoto: stableMediaUrl(theirs) } : {}),
  };
}

// Renders the current call above the routes, so it keeps running on any page.
// Full screen is only ever shown on the call's own room page, where ending the
// meeting and writing up its notes live: anywhere else it's the floating panel.
export default function ActiveCallHost() {
  const { appointmentId, ownerId, minimized, attached, props } = useActiveCall();
  const { user } = useAuthSession();
  const navigate = useNavigate();
  const hasProps = Boolean(props);

  // Never keep a call running after signing out or changing account.
  useEffect(() => {
    if (appointmentId && String(user?.id) !== String(ownerId)) closeCall(appointmentId);
  }, [appointmentId, ownerId, user?.id]);

  // The room page isn't open to keep the call's data current, or to notice the
  // meeting ending.
  useEffect(() => {
    if (!appointmentId || attached || !hasProps) return undefined;
    let stopped = false;
    let timer = null;
    const tick = async () => {
      try {
        const appointment = await getAppointmentDetail(appointmentId);
        if (stopped) return;
        if (ENDED_STATUSES.includes(appointment.status)) {
          closeCall(appointmentId);
          return;
        }
        const { isDoctor, threadId } = getActiveCall().props;
        updateCallProps(appointmentId, liveProps(appointment, isDoctor));
        if (threadId) {
          const messages = await listMessages(threadId);
          if (!stopped) updateCallProps(appointmentId, { messages });
        }
      } catch {
        // transient poll failure — next round will retry
      }
      if (!stopped) timer = setTimeout(tick, AWAY_POLL_MS);
    };
    timer = setTimeout(tick, AWAY_POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [appointmentId, attached, hasProps]);

  if (!appointmentId || !props) return null;

  const handleExpand = () => {
    expandCall();
    if (!attached) navigate(`/room/${appointmentId}`);
  };

  return (
    <ErrorBoundary>
      <CallStub
        key={appointmentId}
        {...props}
        appointmentId={appointmentId}
        mini={minimized || !attached}
        onBack={minimizeCall}
        onExpand={handleExpand}
      />
    </ErrorBoundary>
  );
}

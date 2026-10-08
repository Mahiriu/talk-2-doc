import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { getCurrentUser, isAuthenticated } from "../api/authService";
import { sendHeartbeat, getOnlineDoctorIds, getAppointmentPresence } from "../api/presenceHandler";

// Must stay comfortably under the backend's 2-minute ONLINE_WINDOW so one
// late or dropped ping doesn't flip the user to offline.
const HEARTBEAT_MS = 45000;
// Navigating also pings (so a fresh login shows as online straight away);
// this keeps quick page-to-page clicks from becoming one request each.
const HEARTBEAT_MIN_GAP_MS = 15000;
// How often a page showing other people's status re-checks it.
const PRESENCE_POLL_MS = 30000;

// Module-level so StrictMode's double mount and route remounts share it.
let lastHeartbeatAt = 0;

function heartbeat({ force = false } = {}) {
  const role = isAuthenticated() ? getCurrentUser()?.role : null;
  if (role !== "patient" && role !== "doctor") {
    // Logged out: forget the last ping so the next login pings immediately.
    lastHeartbeatAt = 0;
    return;
  }
  const now = Date.now();
  if (!force && now - lastHeartbeatAt < HEARTBEAT_MIN_GAP_MS) return;
  lastHeartbeatAt = now;
  sendHeartbeat().catch(() => {});
}

// Reports the logged-in patient/doctor as online for as long as the app is
// open in a tab. "Online" deliberately means "has Talk2Doc open", not "is
// looking at it this second" — closing the tab or losing connection lets the
// status lapse on its own, and logging out clears it immediately.
export function usePresenceHeartbeat() {
  const { pathname } = useLocation();

  useEffect(() => {
    heartbeat();
  }, [pathname]);

  useEffect(() => {
    const id = setInterval(() => heartbeat({ force: true }), HEARTBEAT_MS);
    const handleVisible = () => {
      if (document.visibilityState === "visible") heartbeat();
    };
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, []);
}

// Shared poll loop: re-runs `load` every PRESENCE_POLL_MS and whenever the tab
// becomes visible again, but skips ticks while the tab is hidden. `idsKey` is
// a stable string so a re-render with the same ids doesn't restart the timer.
function usePresencePoll(idsKey, load) {
  // Tagged with the ids it was fetched for, so a result for a previous list
  // (e.g. the last page of appointments) is never applied to the current one.
  const [result, setResult] = useState({ idsKey: "", data: null });

  useEffect(() => {
    if (!idsKey) return;
    let active = true;
    const ids = idsKey.split(",").map(Number);
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      load(ids)
        .then((data) => active && setResult({ idsKey, data }))
        .catch(() => {});
    };
    const id = setInterval(refresh, PRESENCE_POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  return result.idsKey === idsKey ? result.data : null;
}

const toIdsKey = (ids) => [...new Set(ids.filter((id) => id != null))].sort((a, b) => a - b).join(",");

// Keeps the online dots of an already-loaded doctor list fresh. Returns a Set
// of online doctor ids, or null until the first refresh lands — callers fall
// back to the `is_online` flag that came with the doctor's own payload.
export function useOnlineDoctors(doctorIds) {
  return usePresencePoll(toIdsKey(doctorIds), getOnlineDoctorIds);
}

// Same idea for a list of appointments. Returns
// { [appointmentId]: { doctor_is_online, patient_is_online } }, or null until
// the first refresh lands.
export function useAppointmentPresence(appointmentIds) {
  return usePresencePoll(toIdsKey(appointmentIds), getAppointmentPresence);
}

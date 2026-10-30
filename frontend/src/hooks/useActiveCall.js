import { useSyncExternalStore } from "react";

// The call this tab is in, kept outside the page tree so it carries on while
// the user moves between pages (the floating panel). ActiveCallHost renders it;
// the room page opens and closes it, and passes it the data it shows.
//
// `attached` is true while the room page for this call is open and keeping
// `props` current. Without it, the host keeps them current itself.

const NO_CALL = { appointmentId: null, ownerId: null, minimized: false, attached: false, props: null };

let state = NO_CALL;
const listeners = new Set();

function setState(next) {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const isThisCall = (appointmentId) => state.appointmentId != null && state.appointmentId === String(appointmentId);

export function getActiveCall() {
  return state;
}

// Joining the call this tab is already in only brings it back to full screen.
export function openCall(appointmentId, ownerId) {
  if (isThisCall(appointmentId)) {
    setState({ ...state, minimized: false });
    return;
  }
  setState({ ...NO_CALL, appointmentId: String(appointmentId), ownerId });
}

export function closeCall(appointmentId) {
  if (isThisCall(appointmentId)) setState(NO_CALL);
}

export function minimizeCall() {
  if (state.appointmentId != null) setState({ ...state, minimized: true });
}

export function expandCall() {
  if (state.appointmentId != null) setState({ ...state, minimized: false });
}

export function setCallAttached(appointmentId, attached) {
  if (isThisCall(appointmentId)) setState({ ...state, attached });
}

export function updateCallProps(appointmentId, props) {
  if (isThisCall(appointmentId)) setState({ ...state, props: { ...state.props, ...props } });
}

export function useActiveCall() {
  return useSyncExternalStore(subscribe, getActiveCall);
}

// Just "none", "full" or "minimized" for one appointment, so the room page
// re-renders when that changes and not each time the call's data does.
export function useCallView(appointmentId) {
  return useSyncExternalStore(subscribe, () => {
    if (!isThisCall(appointmentId)) return "none";
    return state.minimized ? "minimized" : "full";
  });
}

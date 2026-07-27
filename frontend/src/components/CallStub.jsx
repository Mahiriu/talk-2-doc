import { useState, useEffect, useRef, useCallback } from "react";
import DailyIframe from "@daily-co/daily-js";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  MessageSquare,
  X,
  Send,
  ArrowLeft,
  Captions,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { getCallToken } from "../api/telehealthHandler";

// Same palette as WaitingRoom's chat panel, so the in-call chat reads as the
// same product even though it's floating over the dark call surface.
const Colors = {
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  teal: "#14b8a6",
  indigo: "#6366f1",
  danger: "#dc2626",
};

function pad(n) {
  return String(n).padStart(2, "0");
}

function formatElapsed(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function nicknNames(name) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function formatMessageTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// In-call chat panel content, styled after Google Meet's "In-call messages"
// side panel. Purely presentational — message fetching/polling and
// send/receive state all live in the Room page, so new messages show up
// here on the same cadence as the waiting-room chat (see Room.jsx's
// POLL_MS interval). Sizing/position/animation is owned by the dock
// wrapper in CallStub so this panel can share the dock with AI Scribe.
function ChatPanel({ otherName, messages, currentUserId, onSendMessage, sending, onClose }) {
  const [input, setInput] = useState("");
  const scrollRef = useRef(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  const handleSend = async (e) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput("");
    await onSendMessage(text);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: Colors.cardBorder }}>
        <div>
          <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>In-call messages</p>
          <p className="text-xs" style={{ color: Colors.textMute }}>Chatting with {otherName}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-gray-100"
          style={{ color: Colors.textMute }}
        >
          <X size={16} />
        </button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {messages.length === 0 ? (
          <p className="py-8 text-center text-xs" style={{ color: Colors.textMute }}>No messages yet — say hello.</p>
        ) : (
          messages.map((m) => {
            const mine = m.sender_id === currentUserId;
            return (
              <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div
                  className="max-w-[80%] rounded-2xl px-3 py-2 text-sm"
                  style={{ background: mine ? Colors.teal : "#f3f4f6", color: mine ? "#fff" : Colors.textDark }}
                >
                  <p>{m.message_text}</p>
                  <p className="mt-0.5 text-[10px] opacity-70">{formatMessageTime(m.sent_at)}</p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={handleSend} className="flex items-center gap-2 border-t px-3 py-2.5" style={{ borderColor: Colors.cardBorder }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Send a message…"
          className="flex-1 rounded-full border border-gray-200 px-4 py-2 text-sm focus:border-teal-400 focus:outline-none"
          style={{ color: Colors.textDark }}
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          aria-label="Send message"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-50"
          style={{ background: Colors.teal }}
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}

// Daily.co only allows one DailyIframe/call-object instance to exist on the
// page at a time — creating a second one before the first has finished its
// async destroy() throws "Duplicate DailyIframe instances are not allowed".
// React StrictMode's dev-mode double-invoke (mount -> cleanup -> mount) does
// exactly that: the remount's createCallObject() call races the first
// mount's teardown. Module-level (not per-instance) so every CallStub mount,
// StrictMode-driven or not, waits its turn behind whatever the previous one
// is still tearing down.
let dailyTeardown = Promise.resolve();

// Owns the real Daily.co call: fetches a room token from the backend
// (telehealth.getCallToken), joins the room as a "call object" (no prebuilt
// Daily UI — we render our own tiles/controls from the raw tracks), and
// exposes local/remote tracks plus mic/camera setters. One call object per
// CallStub mount; torn down on unmount.
function useDailyCall(appointmentId) {
  const callRef = useRef(null);
  const [status, setStatus] = useState("connecting"); // connecting | joined | error
  const [error, setError] = useState("");
  const [localTracks, setLocalTracks] = useState({ video: null, audio: null });
  const [remote, setRemote] = useState({ sessionId: null, name: "", video: null, audio: null });

  useEffect(() => {
    let cancelled = false;
    let call = null;

    const upsertTrack = ({ participant, track, type }) => {
      if (type !== "video" && type !== "audio") return;
      if (participant?.local) {
        setLocalTracks((prev) => ({ ...prev, [type]: track }));
      } else {
        setRemote((prev) => ({
          ...prev,
          sessionId: participant?.session_id ?? prev.sessionId,
          name: participant?.user_name || prev.name,
          [type]: track,
        }));
      }
    };

    const dropTrack = ({ participant, type }) => {
      if (type !== "video" && type !== "audio") return;
      if (participant?.local) {
        setLocalTracks((prev) => ({ ...prev, [type]: null }));
      } else {
        setRemote((prev) => (prev.sessionId === participant?.session_id ? { ...prev, [type]: null } : prev));
      }
    };

    const handleLeft = ({ participant }) => {
      setRemote((prev) =>
        prev.sessionId === participant?.session_id ? { sessionId: null, name: "", video: null, audio: null } : prev
      );
    };

    const handleError = (ev) => {
      if (cancelled) return;
      setError(ev?.errorMsg || "The video call connection failed.");
      setStatus("error");
    };

    (async () => {
      // Wait for any in-flight teardown from a previous instance (e.g. the
      // StrictMode double-mount's first pass) before creating a new one.
      await dailyTeardown;
      if (cancelled) return;

      call = DailyIframe.createCallObject();
      callRef.current = call;

      call.on("track-started", upsertTrack);
      call.on("track-stopped", dropTrack);
      call.on("participant-left", handleLeft);
      call.on("error", handleError);
      call.on("camera-error", handleError);

      try {
        const { room_url, token } = await getCallToken(appointmentId);
        if (cancelled) return;
        await call.join({ url: room_url, token });
        if (cancelled) return;
        setStatus("joined");
      } catch (err) {
        if (cancelled) return;
        setError(err.message || "Could not join the call.");
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      if (!call) return;
      const toTearDown = call;
      toTearDown.off("track-started", upsertTrack);
      toTearDown.off("track-stopped", dropTrack);
      toTearDown.off("participant-left", handleLeft);
      toTearDown.off("error", handleError);
      toTearDown.off("camera-error", handleError);
      dailyTeardown = toTearDown
        .leave()
        .catch(() => {})
        .finally(() => toTearDown.destroy().catch(() => {}));
      callRef.current = null;
    };
  }, [appointmentId]);

  const setLocalAudio = useCallback((on) => callRef.current?.setLocalAudio(on), []);
  const setLocalVideo = useCallback((on) => callRef.current?.setLocalVideo(on), []);

  return { status, error, localTracks, remote, setLocalAudio, setLocalVideo };
}

// Records the real call audio for AI Scribe: the doctor's own mic always,
// plus the patient's remote mic mixed in (via Web Audio API) only when
// scribeConsent is "accepted" — mirrors the consent copy shown in the panel
// ("transcribing with {otherName}" vs "your notes only"). Starts once when
// `active` first turns true and stays running (pause/resume only stop/start
// the MediaRecorder) until `stop()` is called when the meeting ends, which
// resolves the final audio Blob handed to the backend transcription endpoint.
function useScribeRecording({ active, scribeConsent, localAudioTrack, remoteAudioTrack }) {
  const supported = typeof window !== "undefined" && !!window.MediaRecorder;
  const [recording, setRecording] = useState(false);
  const audioCtxRef = useRef(null);
  const destRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const remoteConnectedRef = useRef(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!supported || !active || startedRef.current || !localAudioTrack) return;
    startedRef.current = true;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const audioCtx = new AudioCtx();
    const dest = audioCtx.createMediaStreamDestination();
    audioCtx.createMediaStreamSource(new MediaStream([localAudioTrack])).connect(dest);
    if (scribeConsent === "accepted" && remoteAudioTrack) {
      audioCtx.createMediaStreamSource(new MediaStream([remoteAudioTrack])).connect(dest);
      remoteConnectedRef.current = true;
    }
    audioCtxRef.current = audioCtx;
    destRef.current = dest;

    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find(
      (t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)
    );
    const recorder = new MediaRecorder(dest.stream, mimeType ? { mimeType } : undefined);
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorderRef.current = recorder;
    recorder.start(1000);
    setRecording(true);
  }, [supported, active, localAudioTrack, remoteAudioTrack, scribeConsent]);

  // If AI Scribe was opened before the patient's remote audio track arrived,
  // splice it into the mix as soon as it shows up (consent permitting).
  useEffect(() => {
    if (!startedRef.current || remoteConnectedRef.current) return;
    if (scribeConsent === "accepted" && remoteAudioTrack && audioCtxRef.current && destRef.current) {
      audioCtxRef.current.createMediaStreamSource(new MediaStream([remoteAudioTrack])).connect(destRef.current);
      remoteConnectedRef.current = true;
    }
  }, [remoteAudioTrack, scribeConsent]);

  const togglePause = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.state === "recording") {
      recorder.pause();
      setRecording(false);
    } else if (recorder.state === "paused") {
      recorder.resume();
      setRecording(true);
    }
  };

  // Stops the recorder (if any) and resolves the final Blob, tearing down the
  // AudioContext. Resolves null when AI Scribe was never started or nothing
  // was captured, so the caller knows not to bother uploading anything.
  const stop = () =>
    new Promise((resolve) => {
      const recorder = recorderRef.current;
      const finish = () => {
        audioCtxRef.current?.close().catch(() => {});
        resolve(chunksRef.current.length ? new Blob(chunksRef.current, { type: recorder?.mimeType || "audio/webm" }) : null);
      };
      if (!recorder || recorder.state === "inactive") {
        finish();
        return;
      }
      recorder.onstop = finish;
      recorder.stop();
    });

  return { supported, recording, togglePause, stop };
}

// AI Scribe panel content, doctor-only. Shares the same dock as ChatPanel
// (see CallStub) so the two can sit side by side when both are open. The
// actual conversation audio is recorded in the background (see
// useScribeRecording) and only transcribed by the backend after the meeting
// ends — this panel just reflects recording status, it has no live
// transcript of its own anymore.
function ScribePanel({ otherName, onClose, scribeConsent, recording, supported, onTogglePause }) {
  const patientCaptured = scribeConsent === "accepted";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: Colors.cardBorder }}>
        <div>
          <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>AI Scribe</p>
          <p className="text-xs" style={{ color: Colors.textMute }}>
            {patientCaptured ? `Recording your conversation with ${otherName}` : `Recording your remarks only — ${otherName} hasn't consented`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {recording && (
            <span className="flex items-center gap-1 rounded-full bg-red-50 px-2 py-1 text-[10px] font-semibold text-red-600">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
              REC
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI scribe"
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-gray-100"
            style={{ color: Colors.textMute }}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-4 py-6 text-center">
        {!supported ? (
          <p className="text-xs font-medium" style={{ color: Colors.danger }}>
            AI Scribe isn't supported in this browser.
          </p>
        ) : (
          <>
            <Captions size={28} style={{ color: Colors.indigo }} />
            <p className="text-xs" style={{ color: Colors.textMute }}>
              {recording
                ? patientCaptured
                  ? "Listening to the conversation…"
                  : "Listening for your remarks only…"
                : "Recording paused."}
            </p>
            <p className="mt-1 max-w-[220px] text-[11px]" style={{ color: Colors.textMute }}>
              Notes are transcribed and drafted automatically once you end the meeting.
            </p>
          </>
        )}
      </div>

      <div className="border-t px-4 py-2.5 text-center" style={{ borderColor: Colors.cardBorder }}>
        {!patientCaptured && (
          <p className="mb-1.5 text-[11px]" style={{ color: Colors.textMute }}>
            {otherName}'s side isn't being recorded — only your own remarks are.
          </p>
        )}
        {supported && (
          <button
            type="button"
            onClick={onTogglePause}
            className="text-xs font-semibold"
            style={{ color: recording ? Colors.danger : Colors.indigo }}
          >
            {recording ? "Pause recording" : "Resume recording"}
          </button>
        )}
      </div>
    </div>
  );
}

// Renders a participant's real video track when present (and their camera is
// on), falling back to the initials avatar otherwise — same look as before,
// now backed by an actual <video> element bound to the Daily track.
function ParticipantTile({ name, videoTrack, muted = false }) {
  const videoRef = useRef(null);
  const showVideo = !!videoTrack;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = showVideo ? new MediaStream([videoTrack]) : null;
  }, [videoTrack, showVideo]);

  return (
    <div className="relative flex flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl bg-white/5 p-6">
      {showVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={muted}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <span
          className="flex h-20 w-20 items-center justify-center rounded-full text-2xl font-semibold sm:h-28 sm:w-28"
          style={{ background: avatarColor(name || "?"), color: "#374151" }}
        >
          {nicknNames(name || "?")}
        </span>
      )}
      <p
        className="relative text-sm font-medium text-white"
        style={showVideo ? { background: "rgba(0,0,0,0.45)", padding: "2px 10px", borderRadius: 9999 } : undefined}
      >
        {name}
      </p>
    </div>
  );
}

// Plays back the remote participant's real audio track (call-object mode
// gives raw tracks and doesn't auto-play anything, unlike Daily's prebuilt
// UI). Hidden — the local participant's own mic is never played back to
// avoid feeding it into their own speakers.
function RemoteAudio({ track }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = new MediaStream([track]);
  }, [track]);
  return <audio ref={ref} autoPlay playsInline className="hidden" />;
}

// Wraps the other participant's tile so it fades/scales out the moment they
// step out of the call (Leave/back arrow on their side) and fades back in
// when they rejoin — without ending the meeting itself, which stays
// in_progress the whole time. Mirrors the chat/scribe dock's mount-then-
// flip-visible pattern below so the transition actually animates instead of
// the tile just popping in/out. `present` is driven by the other side's own
// call-presence heartbeat (see onPresenceChange), arriving via the same
// appointment poll as everything else in Room.jsx — so it can lag by up to
// one poll tick, same as the scribe-consent toast.
function PresenceTile({ name, present, videoTrack }) {
  const [mounted, setMounted] = useState(present);
  const [visible, setVisible] = useState(false);
  const hideTimeoutRef = useRef(null);

  useEffect(() => {
    if (present) {
      clearTimeout(hideTimeoutRef.current);
      setMounted(true);
      requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
    } else {
      setVisible(false);
      hideTimeoutRef.current = setTimeout(() => setMounted(false), 300);
    }
    return () => clearTimeout(hideTimeoutRef.current);
  }, [present]);

  return (
    <div className="relative flex flex-1">
      <div
        className={`absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-2xl bg-white/5 p-6 text-center transition-opacity duration-300 ease-out ${
          visible ? "opacity-0" : "opacity-100"
        }`}
      >
        <p className="text-sm text-white/60">Waiting for {name}…</p>
      </div>
      {mounted && (
        <div
          className={`flex flex-1 transition-all duration-300 ease-out ${
            visible ? "scale-100 opacity-100" : "scale-95 opacity-0"
          }`}
        >
          <ParticipantTile name={name} videoTrack={videoTrack} />
        </div>
      )}
    </div>
  );
}

// Real video call, backed by Daily.co: joins the appointment's Daily room as
// a call object (see useDailyCall) and renders our own tiles/controls from
// the raw local/remote tracks instead of Daily's prebuilt UI, so the call
// keeps the same look as the rest of the app.
export default function CallStub({
  myName,
  otherName,
  startedAt,
  isDoctor,
  onEnd,
  onLeave,
  onBack,
  messages = [],
  onSendMessage,
  sending,
  currentUserId,
  appointmentId,
  scribeConsent = "not_requested",
  otherInCall = false,
  onPresenceChange,
}) {
  const dailyCall = useDailyCall(appointmentId);
  const [now, setNow] = useState(() => Date.now());
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  // *Open is the logical state (drives the toggle button/badge and the
  // in-dock flex share); *Mounted keeps the panel in the DOM slightly
  // longer so its close transition can play before it's removed. Chat and
  // Scribe share one dock: when both are open they split it evenly, and
  // closing either lets the other's flex-1 grow to fill the freed space.
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMounted, setChatMounted] = useState(false);
  const [scribeOpen, setScribeOpen] = useState(false);
  const [scribeMounted, setScribeMounted] = useState(false);
  // Once true, stays true for the rest of the call — it gates the
  // background recording (see useScribeRecording), so closing/reopening the
  // AI Scribe dock (which only toggles scribeOpen/scribeMounted for the UI
  // panel) never restarts or interrupts an in-progress recording.
  const [scribeStarted, setScribeStarted] = useState(false);
  const [ending, setEnding] = useState(false);
  const scribeRecording = useScribeRecording({
    active: isDoctor && scribeStarted,
    scribeConsent,
    localAudioTrack: dailyCall.localTracks.audio,
    remoteAudioTrack: dailyCall.remote.audio,
  });
  const [seenCount, setSeenCount] = useState(messages.length);
  const chatCloseTimeoutRef = useRef(null);
  const scribeCloseTimeoutRef = useRef(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Reports my own presence the moment this call view mounts, and clears it
  // on unmount — covers Leave/back/End Meeting alike since all three close
  // this component. Deliberately mount/unmount-only ([] deps): onPresenceChange
  // is a fresh function each time the parent re-renders (every ~2s poll
  // tick), and re-firing on that would spam the backend with redundant
  // "still in call" writes instead of reporting a real join/leave.
  useEffect(() => {
    onPresenceChange?.(true);
    return () => onPresenceChange?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    clearTimeout(chatCloseTimeoutRef.current);
    clearTimeout(scribeCloseTimeoutRef.current);
  }, []);

  // Track unread messages while the panel is closed, same idea as an unread
  // badge in Meet's chat toggle — clears as soon as the panel is opened.
  const openChat = () => {
    clearTimeout(chatCloseTimeoutRef.current);
    setSeenCount(messages.length);
    setChatMounted(true);
    // Mount off-screen first, then flip to open on the next frame so the
    // transition actually animates instead of snapping straight in.
    requestAnimationFrame(() => requestAnimationFrame(() => setChatOpen(true)));
  };

  const closeChat = () => {
    setChatOpen(false);
    chatCloseTimeoutRef.current = setTimeout(() => setChatMounted(false), 300);
  };

  const openScribe = () => {
    clearTimeout(scribeCloseTimeoutRef.current);
    setScribeStarted(true);
    setScribeMounted(true);
    requestAnimationFrame(() => requestAnimationFrame(() => setScribeOpen(true)));
  };

  const closeScribe = () => {
    setScribeOpen(false);
    scribeCloseTimeoutRef.current = setTimeout(() => setScribeMounted(false), 300);
  };

  const toggleMic = () => {
    setMicOn((v) => {
      const next = !v;
      dailyCall.setLocalAudio(next);
      return next;
    });
  };

  const toggleCamera = () => {
    setCameraOn((v) => {
      const next = !v;
      dailyCall.setLocalVideo(next);
      return next;
    });
  };

  // Doctor's "End Meeting": stops the AI Scribe recording (if any) first so
  // we can hand the finished audio Blob up to WaitingRoom, which uploads it
  // for transcription once onEndMeet has flipped the appointment to
  // completed. Daily itself is torn down by useDailyCall's unmount cleanup
  // once callJoined flips false in the parent.
  const handleEnd = async () => {
    setEnding(true);
    try {
      const audioBlob = isDoctor && scribeStarted ? await scribeRecording.stop() : null;
      onEnd(audioBlob);
    } finally {
      setEnding(false);
    }
  };

  const unreadCount = chatOpen ? 0 : Math.max(0, messages.length - seenCount);
  const elapsed = startedAt ? now - new Date(startedAt).getTime() : 0;
  const dockMounted = chatMounted || scribeMounted;
  const dockVisible = chatOpen || scribeOpen;
  const stacked = chatMounted && scribeMounted;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900 text-white">
      <div className="flex items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to waiting room"
            className="flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white/20"
            style={{ background: "rgba(255,255,255,0.12)" }}
          >
            <ArrowLeft size={18} />
          </button>
          {dailyCall.status === "joined" ? (
            <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Connected
            </span>
          ) : dailyCall.status === "error" ? (
            <span className="flex items-center gap-1.5 rounded-full bg-red-500/20 px-3 py-1 text-xs font-medium text-red-200">
              <AlertTriangle size={12} />
              Connection failed
            </span>
          ) : (
            <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium">
              <Loader2 size={12} className="animate-spin" />
              Connecting…
            </span>
          )}
        </div>
        <span className="font-mono text-sm">{formatElapsed(elapsed)}</span>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex flex-1 flex-col gap-3 p-4 sm:flex-row sm:p-6">
          {dailyCall.status === "error" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl bg-white/5 p-6 text-center">
              <AlertTriangle size={28} className="text-red-400" />
              <p className="max-w-sm text-sm text-white/80">{dailyCall.error}</p>
              <button
                type="button"
                onClick={onBack}
                className="rounded-lg px-4 py-2 text-sm font-semibold"
                style={{ background: Colors.teal }}
              >
                Back to waiting room
              </button>
            </div>
          ) : (
            <>
              <PresenceTile name={otherName} present={otherInCall} videoTrack={dailyCall.remote.video} />
              <ParticipantTile name={`${myName} (You)`} videoTrack={cameraOn ? dailyCall.localTracks.video : null} muted />
            </>
          )}
        </div>

        {dockMounted && (
          <div
            className={`fixed inset-0 z-10 flex flex-col overflow-hidden bg-white transition-all duration-300 ease-out sm:static sm:w-80 sm:shrink-0 sm:rounded-l-2xl sm:border-l ${
              dockVisible ? "translate-x-0 opacity-100" : "translate-x-full opacity-0"
            }`}
            style={{ borderColor: Colors.cardBorder }}
          >
            {chatMounted && (
              <div
                className="flex min-h-0 flex-col overflow-hidden transition-all duration-300 ease-out"
                style={{
                  flex: chatOpen ? 1 : 0,
                  opacity: chatOpen ? 1 : 0,
                  borderBottom: stacked ? `1px solid ${Colors.cardBorder}` : "none",
                }}
              >
                <ChatPanel
                  otherName={otherName}
                  messages={messages}
                  currentUserId={currentUserId}
                  onSendMessage={onSendMessage}
                  sending={sending}
                  onClose={closeChat}
                />
              </div>
            )}
            {scribeMounted && (
              <div
                className="flex min-h-0 flex-col overflow-hidden transition-all duration-300 ease-out"
                style={{ flex: scribeOpen ? 1 : 0, opacity: scribeOpen ? 1 : 0 }}
              >
                <ScribePanel
                  otherName={otherName}
                  onClose={closeScribe}
                  scribeConsent={scribeConsent}
                  recording={scribeRecording.recording}
                  supported={scribeRecording.supported}
                  onTogglePause={scribeRecording.togglePause}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {dailyCall.remote.audio && <RemoteAudio track={dailyCall.remote.audio} />}

      <div className="flex items-center justify-center gap-3 px-4 pb-8 pt-2 sm:px-6">
        <button
          type="button"
          onClick={() => (chatOpen ? closeChat() : openChat())}
          aria-label={chatOpen ? "Close chat" : "Open chat"}
          className="relative flex h-12 w-12 items-center justify-center rounded-full transition"
          style={{ background: chatOpen ? Colors.teal : "rgba(255,255,255,0.12)" }}
        >
          <MessageSquare size={20} />
          {unreadCount > 0 && (
            <span
              className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-semibold"
              style={{ background: Colors.danger }}
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={toggleMic}
          aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
          className="flex h-12 w-12 items-center justify-center rounded-full transition"
          style={{ background: micOn ? "rgba(255,255,255,0.12)" : Colors.danger }}
        >
          {micOn ? <Mic size={20} /> : <MicOff size={20} />}
        </button>

        <button
          type="button"
          onClick={toggleCamera}
          aria-label={cameraOn ? "Turn camera off" : "Turn camera on"}
          className="flex h-12 w-12 items-center justify-center rounded-full transition"
          style={{ background: cameraOn ? "rgba(255,255,255,0.12)" : Colors.danger }}
        >
          {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
        </button>

        {isDoctor && (() => {
          // AI Scribe is a doctor-side note-taking aid — it stays available
          // to the doctor regardless of what the patient answered in the
          // consent modal (declined/pending/accepted). The consent answer is
          // only surfaced here as a title/tooltip so the doctor knows where
          // things stand; it no longer disables the button.
          // Recording keeps running in the background once started, even
          // with the dock closed (see useScribeRecording/scribeStarted) —
          // this dot is the only cue that it's still going when the panel
          // itself isn't visible to show the REC badge.
          const stillRecording = scribeStarted && !scribeOpen && scribeRecording.recording;
          const title =
            scribeConsent === "declined"
              ? `${otherName || "The patient"} declined AI Scribe — ${scribeOpen ? "close" : "open"} it for your own notes`
              : scribeOpen
              ? "Close AI scribe"
              : stillRecording
              ? "AI scribe is still recording — open to view or pause"
              : "Open AI scribe";
          return (
            <button
              type="button"
              onClick={() => (scribeOpen ? closeScribe() : openScribe())}
              aria-label={title}
              title={title}
              className="relative flex h-12 w-12 items-center justify-center rounded-full transition"
              style={{
                background: scribeOpen ? Colors.indigo : "rgba(255,255,255,0.12)",
                color: "#fff",
              }}
            >
              <Captions size={20} />
              {stillRecording && (
                <span
                  className="absolute -right-0.5 -top-0.5 h-3 w-3 animate-pulse rounded-full border-2 border-slate-900"
                  style={{ background: Colors.danger }}
                />
              )}
            </button>
          );
        })()}

        <button
          type="button"
          onClick={isDoctor ? handleEnd : onLeave}
          disabled={ending}
          className="flex h-12 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-60"
          style={{ background: Colors.danger }}
        >
          {ending ? <Loader2 size={18} className="animate-spin" /> : <PhoneOff size={18} />}
          {isDoctor ? (ending ? "Ending…" : "End Meeting") : "Leave Call"}
        </button>
      </div>
    </div>
  );
}

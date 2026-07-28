import { useState, useEffect, useRef, useCallback } from "react";
import ZoomVideo, { VideoQuality } from "@zoom/videosdk";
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

// Zoom Video SDK keeps a single client instance per page (createClient()
// itself returns the same instance on repeat calls, and init() should only
// run once) — created lazily here and reused across every CallStub mount
// instead of per-instance, mirroring how the SDK's own examples set it up.
let zoomClientPromise = null;
function getZoomClient() {
  if (!zoomClientPromise) {
    const client = ZoomVideo.createClient();
    zoomClientPromise = client
      .init("en-US", "Global", {
        patchJsMedia: true,
        stayAwake: true,
        // Renders video via <video-player> elements instead of the
        // SharedArrayBuffer/canvas pipeline, so this works on a plain dev
        // server without COOP/COEP headers (which would otherwise also
        // break the unrelated Google Sign-In iframe used elsewhere in the app).
        enforceMultipleVideos: true,
      })
      .then(() => client);
  }
  return zoomClientPromise;
}

// A session can only be joined once per client at a time — joining again
// before a previous leave() has resolved throws "duplicated operation".
// React StrictMode's dev-mode double-invoke (mount -> cleanup -> mount) does
// exactly that, so every useZoomCall mount waits its turn behind whatever
// the previous one is still leaving (same pattern the old Daily.co
// integration used with its own teardown gate).
let zoomLeaveGate = Promise.resolve();

// Owns the real Zoom Video SDK session: fetches a session token from the
// backend (telehealth.getCallToken), joins as a plain client (no prebuilt
// Zoom UI — video is rendered into our own tiles via attachVideo), and
// exposes mic/camera state plus the other participant's presence. One join
// per CallStub mount; left on unmount.
function useZoomCall(appointmentId) {
  const [status, setStatus] = useState("connecting"); // connecting | joined | error
  const [error, setError] = useState("");
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [localUserId, setLocalUserId] = useState(null);
  const [remote, setRemote] = useState({ userId: null, videoOn: false });
  // Exposed to callers via state (not just the ref) because render needs its
  // current value for the returned object below — reading ref.current
  // directly during render doesn't reliably reflect updates.
  const [stream, setStream] = useState(null);
  const streamRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let client = null;
    let joined = false;

    const updateRemote = () => {
      if (!client) return;
      const me = client.getCurrentUserInfo();
      const other = client.getAllUser().find((u) => u.userId !== me.userId);
      setRemote(other ? { userId: other.userId, videoOn: !!other.bVideoOn } : { userId: null, videoOn: false });
    };
    const onRosterChange = () => updateRemote();
    const onPeerVideoStateChange = () => updateRemote();
    const onConnectionChange = (payload) => {
      if (cancelled) return;
      if (payload.state === "Fail") {
        setError("The video call connection failed.");
        setStatus("error");
      } else if (payload.state === "Closed" && payload.reason && payload.reason !== "ended by host") {
        setError("You were removed from the call.");
        setStatus("error");
      }
    };
    const onAudioBlocked = () => {
      if (!cancelled) setAudioBlocked(true);
    };

    (async () => {
      await zoomLeaveGate;
      if (cancelled) return;

      try {
        client = await getZoomClient();
        if (cancelled) return;

        const { session_name, token, user_identity } = await getCallToken(appointmentId);
        if (cancelled) return;

        client.on("user-added", onRosterChange);
        client.on("user-updated", onRosterChange);
        client.on("user-removed", onRosterChange);
        client.on("peer-video-state-change", onPeerVideoStateChange);
        client.on("connection-change", onConnectionChange);
        client.on("auto-play-audio-failed", onAudioBlocked);

        await client.join(session_name, token, user_identity);
        joined = true;
        if (cancelled) return;

        const stream = client.getMediaStream();
        streamRef.current = stream;
        setStream(stream);
        setLocalUserId(client.getCurrentUserInfo().userId);
        updateRemote();

        try {
          await stream.startAudio();
        } catch {
          setMicOn(false);
        }
        try {
          await stream.startVideo();
        } catch {
          setCameraOn(false);
        }

        if (cancelled) return;
        setStatus("joined");
      } catch (err) {
        if (cancelled) return;
        setError(err?.reason || err?.message || "Could not join the call.");
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      const c = client;
      zoomLeaveGate = (async () => {
        if (!c) return;
        c.off("user-added", onRosterChange);
        c.off("user-updated", onRosterChange);
        c.off("user-removed", onRosterChange);
        c.off("peer-video-state-change", onPeerVideoStateChange);
        c.off("connection-change", onConnectionChange);
        c.off("auto-play-audio-failed", onAudioBlocked);
        if (!joined) return;
        try {
          await c.leave();
        } catch {
          // already ended/kicked — nothing left to tear down
        }
      })();
      streamRef.current = null;
      setStream(null);
    };
  }, [appointmentId]);

  const toggleMic = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    setMicOn((prev) => {
      const next = !prev;
      (next ? stream.unmuteAudio() : stream.muteAudio()).catch(() => {});
      return next;
    });
  }, []);

  const toggleCamera = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    setCameraOn((prev) => {
      const next = !prev;
      (next ? stream.startVideo() : stream.stopVideo()).catch(() => {});
      return next;
    });
  }, []);

  const retryAudio = useCallback(() => {
    streamRef.current
      ?.startAudio()
      .then(() => setAudioBlocked(false))
      .catch(() => {});
  }, []);

  return {
    status,
    error,
    micOn,
    cameraOn,
    toggleMic,
    toggleCamera,
    audioBlocked,
    retryAudio,
    stream,
    localUserId,
    remoteUserId: remote.userId,
    remoteVideoOn: remote.videoOn,
  };
}

// Records the doctor's own microphone for AI Scribe. Captured independently
// of the Zoom session (a separate getUserMedia call, not routed through
// Zoom's media pipeline) because the Video SDK's web client doesn't expose a
// raw MediaStreamTrack for either side — only whichever audio the browser
// itself can capture locally. That means the transcript only ever covers the
// doctor's own remarks, never the patient's side, regardless of the AI
// Scribe consent the patient gave (see ScribePanel below). Starts once when
// `active` first turns true and stays running (pause/resume only stop/start
// the MediaRecorder) until `stop()` is called when the meeting ends, which
// resolves the final audio Blob handed to the backend transcription endpoint.
function useScribeRecording({ active }) {
  const supported =
    typeof window !== "undefined" && !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia;
  const [recording, setRecording] = useState(false);
  const micStreamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!supported || !active || startedRef.current) return;
    startedRef.current = true;

    (async () => {
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStreamRef.current = micStream;

        const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find(
          (t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)
        );
        const recorder = new MediaRecorder(micStream, mimeType ? { mimeType } : undefined);
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
        };
        recorderRef.current = recorder;
        recorder.start(1000);
        setRecording(true);
      } catch {
        // mic permission denied/unavailable — leave `recording` false so the
        // panel shows nothing is being captured instead of a silent no-op.
      }
    })();
  }, [supported, active]);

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

  // Stops the recorder (if any) and resolves the final Blob, releasing the
  // mic. Resolves null when AI Scribe was never started or nothing was
  // captured, so the caller knows not to bother uploading anything.
  const stop = () =>
    new Promise((resolve) => {
      const recorder = recorderRef.current;
      const finish = () => {
        micStreamRef.current?.getTracks().forEach((t) => t.stop());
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
function ScribePanel({ onClose, recording, supported, onTogglePause }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: Colors.cardBorder }}>
        <div>
          <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>AI Scribe</p>
          <p className="text-xs" style={{ color: Colors.textMute }}>Recording your remarks only</p>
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
              {recording ? "Listening for your remarks…" : "Recording paused."}
            </p>
            <p className="mt-1 max-w-[220px] text-[11px]" style={{ color: Colors.textMute }}>
              Notes are transcribed and drafted automatically once you end the meeting.
            </p>
          </>
        )}
      </div>

      <div className="border-t px-4 py-2.5 text-center" style={{ borderColor: Colors.cardBorder }}>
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

// Renders a participant's Zoom video into its own tile via attachVideo, or
// falls back to the initials avatar when their camera is off. attachVideo
// hands back a <video-player> element that must live inside a
// <video-player-container> (both custom elements the SDK registers itself),
// so this wraps a plain sized <div> around a ref'd container and lets the
// effect imperatively attach/detach on it rather than binding a MediaStream
// the way a raw <video> tag would.
function ZoomVideoTile({ name, stream, userId, videoOn }) {
  const containerRef = useRef(null);

  useEffect(() => {
    if (!stream || userId == null || !videoOn) return;
    let cancelled = false;
    let attachedEl = null;

    (async () => {
      try {
        const el = await stream.attachVideo(userId, VideoQuality.Video_360P);
        if (cancelled) {
          stream.detachVideo(userId, el).catch(() => {});
          return;
        }
        attachedEl = el;
        containerRef.current?.appendChild(el);
      } catch {
        // camera likely toggled off again before this resolved — nothing to attach
      }
    })();

    return () => {
      cancelled = true;
      if (attachedEl) stream.detachVideo(userId, attachedEl).catch(() => {});
    };
  }, [stream, userId, videoOn]);

  return (
    <div className="relative flex flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl bg-white/5 p-6">
      {videoOn ? (
        <div className="absolute inset-0 h-full w-full [&_video-player]:h-full [&_video-player]:w-full [&_video-player]:object-cover">
          <video-player-container ref={containerRef} style={{ width: "100%", height: "100%" }} />
        </div>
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
        style={videoOn ? { background: "rgba(0,0,0,0.45)", padding: "2px 10px", borderRadius: 9999 } : undefined}
      >
        {name}
      </p>
    </div>
  );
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
function PresenceTile({ name, present, stream, userId, videoOn }) {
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
          <ZoomVideoTile name={name} stream={stream} userId={userId} videoOn={videoOn} />
        </div>
      )}
    </div>
  );
}

// Real video call, backed by the Zoom Video SDK: joins the appointment's
// Zoom session as a plain client (see useZoomCall) and renders our own
// tiles/controls via attachVideo instead of Zoom's prebuilt UI, so the call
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
  otherInCall = false,
  onPresenceChange,
}) {
  const zoomCall = useZoomCall(appointmentId);
  const [now, setNow] = useState(() => Date.now());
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
  const scribeRecording = useScribeRecording({ active: isDoctor && scribeStarted });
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

  // Doctor's "End Meeting": stops the AI Scribe recording (if any) first so
  // we can hand the finished audio Blob up to WaitingRoom, which uploads it
  // for transcription once onEndMeet has flipped the appointment to
  // completed. The Zoom session itself is torn down by useZoomCall's
  // unmount cleanup once callJoined flips false in the parent.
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
          {zoomCall.status === "joined" ? (
            <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Connected
            </span>
          ) : zoomCall.status === "error" ? (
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
          {zoomCall.audioBlocked && (
            <button
              type="button"
              onClick={zoomCall.retryAudio}
              className="flex items-center gap-1.5 rounded-full bg-amber-500/90 px-3 py-1 text-xs font-semibold"
            >
              <AlertTriangle size={12} />
              Click to enable audio
            </button>
          )}
        </div>
        <span className="font-mono text-sm">{formatElapsed(elapsed)}</span>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex flex-1 flex-col gap-3 p-4 sm:flex-row sm:p-6">
          {zoomCall.status === "error" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl bg-white/5 p-6 text-center">
              <AlertTriangle size={28} className="text-red-400" />
              <p className="max-w-sm text-sm text-white/80">{zoomCall.error}</p>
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
              <PresenceTile
                name={otherName}
                present={otherInCall}
                stream={zoomCall.stream}
                userId={zoomCall.remoteUserId}
                videoOn={zoomCall.remoteVideoOn}
              />
              <ZoomVideoTile
                name={`${myName} (You)`}
                stream={zoomCall.stream}
                userId={zoomCall.localUserId}
                videoOn={zoomCall.cameraOn}
              />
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
                  onClose={closeScribe}
                  recording={scribeRecording.recording}
                  supported={scribeRecording.supported}
                  onTogglePause={scribeRecording.togglePause}
                />
              </div>
            )}
          </div>
        )}
      </div>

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
          onClick={zoomCall.toggleMic}
          aria-label={zoomCall.micOn ? "Mute microphone" : "Unmute microphone"}
          className="flex h-12 w-12 items-center justify-center rounded-full transition"
          style={{ background: zoomCall.micOn ? "rgba(255,255,255,0.12)" : Colors.danger }}
        >
          {zoomCall.micOn ? <Mic size={20} /> : <MicOff size={20} />}
        </button>

        <button
          type="button"
          onClick={zoomCall.toggleCamera}
          aria-label={zoomCall.cameraOn ? "Turn camera off" : "Turn camera on"}
          className="flex h-12 w-12 items-center justify-center rounded-full transition"
          style={{ background: zoomCall.cameraOn ? "rgba(255,255,255,0.12)" : Colors.danger }}
        >
          {zoomCall.cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
        </button>

        {isDoctor && (() => {
          // AI Scribe is a doctor-side note-taking aid — it stays available
          // to the doctor throughout the call. Recording keeps running in
          // the background once started, even with the dock closed (see
          // useScribeRecording/scribeStarted) — this dot is the only cue
          // that it's still going when the panel itself isn't visible to
          // show the REC badge.
          const stillRecording = scribeStarted && !scribeOpen && scribeRecording.recording;
          const title = scribeOpen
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

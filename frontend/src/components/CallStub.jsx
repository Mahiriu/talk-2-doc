import { useState, useEffect, useRef } from "react";
import { Mic, MicOff, Video, VideoOff, PhoneOff, MessageSquare, X, Send, ArrowLeft, Captions } from "lucide-react";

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

// Scripted lines the mock transcript plays back on a timer once recording
// starts. Stands in for a real speech-to-text feed — no backend exists yet,
// this is frontend-only per the AI Scribe requirements.
const SCRIBE_SCRIPT = [
  { speaker: "doctor", text: "Good morning, how are you feeling today?" },
  { speaker: "patient", text: "Much better than last week. The medication has really helped." },
  { speaker: "doctor", text: "That's great to hear. Have you been monitoring your blood pressure at home?" },
  { speaker: "patient", text: "Yes, it's been averaging around 128 over 82." },
  { speaker: "doctor", text: "That's a solid improvement — let's keep the current dosage and check again in a month." },
  { speaker: "patient", text: "Sounds good, thank you doctor." },
];

// Key the mock transcript is persisted under, per appointment, so the doctor
// can pull it back up later from the EMR form (see EmrForm's "Fetch AI
// Scribe Notes" button) even though the call itself has long since ended.
export function scribeStorageKey(appointmentId) {
  return `t2d:scribe:${appointmentId}`;
}

// Owns the actual transcription timer/state, independent of whether the
// ScribePanel UI is currently mounted. Lives in CallStub (not ScribePanel)
// so that toggling the AI Scribe dock open/closed never touches it — only
// the in-panel Pause button (via setRecording) or the script running out
// can stop it. `active` gates the whole thing on "has the doctor ever
// clicked AI Scribe this call", so nothing records before that first click.
function useScribeTranscription({ active, scribeConsent, appointmentId }) {
  const [entries, setEntries] = useState([]);
  const [recording, setRecording] = useState(true);
  // Distinct from "paused": pausing is reversible (Resume continues from
  // indexRef, mid-script) and always leaves the REC/Pause UI in play,
  // whereas finished means the script has run to the end — nothing left to
  // resume, so the control below should say so instead of offering a
  // "Resume" that would silently do nothing.
  const [finished, setFinished] = useState(false);
  const indexRef = useRef(0);
  // Read via a ref inside the interval so a mid-call consent change (patient
  // answers the prompt while recording is already underway) takes effect on
  // the very next scripted line, instead of being stuck with whatever
  // scribeConsent was when the interval was first created.
  const consentRef = useRef(scribeConsent);
  consentRef.current = scribeConsent;

  // Pausing only stops the interval — indexRef and entries are untouched, so
  // Resume picks the script back up at the exact line it left off on rather
  // than restarting. Only reaching the end of the script (not pausing, and
  // not closing/reopening the panel) ever sets `finished`.
  useEffect(() => {
    if (!active || !recording || finished) return;
    const id = setInterval(() => {
      if (indexRef.current >= SCRIBE_SCRIPT.length) {
        clearInterval(id);
        setRecording(false);
        setFinished(true);
        return;
      }
      const line = SCRIBE_SCRIPT[indexRef.current];
      indexRef.current += 1;
      if (line.speaker === "patient" && consentRef.current !== "accepted") return;
      setEntries((prev) => [...prev, { id: prev.length, speaker: line.speaker, text: line.text, at: new Date() }]);
    }, 3000);
    return () => clearInterval(id);
  }, [active, recording, finished]);

  // Persisted incrementally (not just on close) so a hard refresh or a crash
  // mid-call doesn't lose whatever's been captured so far — the EMR form
  // reads this same key later to build its "rough bullet-point notes".
  useEffect(() => {
    if (!appointmentId || entries.length === 0) return;
    localStorage.setItem(
      scribeStorageKey(appointmentId),
      JSON.stringify(entries.map((e) => ({ speaker: e.speaker, text: e.text, at: e.at.toISOString() })))
    );
  }, [entries, appointmentId]);

  return { entries, recording, setRecording, finished };
}

// AI Scribe panel content, doctor-only. Shares the same dock as ChatPanel
// (see CallStub) so the two can sit side by side when both are open. Purely
// presentational — the transcription timer/state lives in CallStub (see
// useScribeTranscription) so that closing this panel never interrupts it.
// Without the patient's consent, only the doctor's own lines are ever
// captured — the patient's side of the conversation is skipped at the
// source, so it never reaches the transcript, the localStorage snapshot, or
// the EMR notes drafted from it later.
function ScribePanel({ myName, otherName, onClose, scribeConsent, entries, recording, finished, onTogglePause }) {
  const scrollRef = useRef(null);
  const patientCaptured = scribeConsent === "accepted";

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [entries]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: Colors.cardBorder }}>
        <div>
          <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>AI Scribe</p>
          <p className="text-xs" style={{ color: Colors.textMute }}>
            {patientCaptured ? `Transcribing with ${otherName}` : `Transcribing your notes only — ${otherName} hasn't consented`}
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

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {entries.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <Captions size={28} style={{ color: Colors.indigo }} />
            <p className="text-xs" style={{ color: Colors.textMute }}>
              {patientCaptured ? "Listening for the conversation…" : "Listening for your remarks only…"}
            </p>
          </div>
        ) : (
          entries.map((e) => (
            <div key={e.id}>
              <p className="text-xs font-semibold" style={{ color: e.speaker === "doctor" ? Colors.indigo : Colors.textMute }}>
                {e.speaker === "doctor" ? myName : otherName}
                <span className="ml-1.5 font-normal opacity-70">{formatMessageTime(e.at.toISOString())}</span>
              </p>
              <p className="text-sm" style={{ color: Colors.textDark }}>{e.text}</p>
            </div>
          ))
        )}
      </div>

      <div className="border-t px-4 py-2.5 text-center" style={{ borderColor: Colors.cardBorder }}>
        {!patientCaptured && !finished && (
          <p className="mb-1.5 text-[11px]" style={{ color: Colors.textMute }}>
            {otherName}'s side isn't being transcribed — only your own remarks are.
          </p>
        )}
        {finished ? (
          <p className="text-xs font-semibold" style={{ color: Colors.textMute }}>Transcription complete</p>
        ) : (
          <button
            type="button"
            onClick={onTogglePause}
            className="text-xs font-semibold"
            style={{ color: recording ? Colors.danger : Colors.indigo }}
          >
            {recording ? "Pause transcription" : "Resume transcription"}
          </button>
        )}
      </div>
    </div>
  );
}

function ParticipantTile({ name }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl bg-white/5 p-6">
      <span
        className="flex h-20 w-20 items-center justify-center rounded-full text-2xl font-semibold sm:h-28 sm:w-28"
        style={{ background: avatarColor(name || "?"), color: "#374151" }}
      >
        {nicknNames(name || "?")}
      </span>
      <p className="text-sm font-medium text-white">{name}</p>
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
function PresenceTile({ name, present }) {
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
          <ParticipantTile name={name} />
        </div>
      )}
    </div>
  );
}

// A UI-only placeholder for the video call — there is no real WebRTC/video
// engine wired up yet. It exists so the gated join/start flow and the
// on-call controls have somewhere real to land, matching the "Join Call"
// buttons already left decorative elsewhere in the app.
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
  // background transcription timer, so closing/reopening the AI Scribe dock
  // (which only toggles scribeOpen/scribeMounted for the UI panel) never
  // restarts or interrupts an in-progress recording.
  const [scribeStarted, setScribeStarted] = useState(false);
  const scribeTranscription = useScribeTranscription({
    active: isDoctor && scribeStarted,
    scribeConsent,
    appointmentId,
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
          <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium">Video call preview</span>
        </div>
        <span className="font-mono text-sm">{formatElapsed(elapsed)}</span>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex flex-1 flex-col gap-3 p-4 sm:flex-row sm:p-6">
          <PresenceTile name={otherName} present={otherInCall} />
          <ParticipantTile name={`${myName} (You)`} />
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
                  myName={myName}
                  otherName={otherName}
                  onClose={closeScribe}
                  scribeConsent={scribeConsent}
                  entries={scribeTranscription.entries}
                  recording={scribeTranscription.recording}
                  finished={scribeTranscription.finished}
                  onTogglePause={() => scribeTranscription.setRecording((v) => !v)}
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
          onClick={() => setMicOn((v) => !v)}
          aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
          className="flex h-12 w-12 items-center justify-center rounded-full transition"
          style={{ background: micOn ? "rgba(255,255,255,0.12)" : Colors.danger }}
        >
          {micOn ? <Mic size={20} /> : <MicOff size={20} />}
        </button>

        <button
          type="button"
          onClick={() => setCameraOn((v) => !v)}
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
          // with the dock closed (see useScribeTranscription/scribeStarted)
          // — this dot is the only cue that it's still going when the panel
          // itself isn't visible to show the REC badge.
          const stillRecording =
            scribeStarted && !scribeOpen && scribeTranscription.recording && !scribeTranscription.finished;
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
          onClick={isDoctor ? onEnd : onLeave}
          className="flex h-12 items-center gap-2 rounded-full px-5 text-sm font-semibold"
          style={{ background: Colors.danger }}
        >
          <PhoneOff size={18} />
          {isDoctor ? "End Meeting" : "Leave Call"}
        </button>
      </div>
    </div>
  );
}

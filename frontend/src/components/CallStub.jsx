import { useState, useEffect, useRef } from "react";
import { Mic, MicOff, Video, VideoOff, PhoneOff, MessageSquare, X, Send, ArrowLeft } from "lucide-react";

// Same palette as WaitingRoom's chat panel, so the in-call chat reads as the
// same product even though it's floating over the dark call surface.
const Colors = {
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  teal: "#14b8a6",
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

// In-call chat panel, styled after Google Meet's "In-call messages" side
// panel. Purely presentational — message fetching/polling and send/receive
// state all live in the Room page, so new messages show up here on the same
// cadence as the waiting-room chat (see Room.jsx's POLL_MS interval).
function ChatPanel({ otherName, messages, currentUserId, onSendMessage, sending, onClose, visible }) {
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
    <div
      className={`fixed inset-0 z-10 flex flex-col overflow-hidden bg-white transition-all duration-300 ease-out sm:static sm:w-80 sm:shrink-0 sm:rounded-l-2xl sm:border-l ${
        visible ? "translate-x-0 opacity-100" : "translate-x-full opacity-0"
      }`}
      style={{ borderColor: Colors.cardBorder }}
    >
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

      <div ref={scrollRef} className="flex-1 space-y-2 overflow-y-auto px-4 py-3">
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
}) {
  const [now, setNow] = useState(() => Date.now());
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);
  // chatOpen is the logical state (drives the toggle button/badge); chatMounted
  // keeps the panel in the DOM slightly longer so the close transition can
  // play before it's removed and the video area reclaims its width.
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMounted, setChatMounted] = useState(false);
  const [seenCount, setSeenCount] = useState(messages.length);
  const closeTimeoutRef = useRef(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => () => clearTimeout(closeTimeoutRef.current), []);

  // Track unread messages while the panel is closed, same idea as an unread
  // badge in Meet's chat toggle — clears as soon as the panel is opened.
  const openChat = () => {
    clearTimeout(closeTimeoutRef.current);
    setSeenCount(messages.length);
    setChatMounted(true);
    // Mount off-screen first, then flip to visible on the next frame so the
    // transition actually animates instead of snapping straight in.
    requestAnimationFrame(() => requestAnimationFrame(() => setChatOpen(true)));
  };

  const closeChat = () => {
    setChatOpen(false);
    closeTimeoutRef.current = setTimeout(() => setChatMounted(false), 300);
  };

  const unreadCount = chatOpen ? 0 : Math.max(0, messages.length - seenCount);
  const elapsed = startedAt ? now - new Date(startedAt).getTime() : 0;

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
          <ParticipantTile name={otherName} />
          <ParticipantTile name={`${myName} (You)`} />
        </div>

        {chatMounted && (
          <ChatPanel
            otherName={otherName}
            messages={messages}
            currentUserId={currentUserId}
            onSendMessage={onSendMessage}
            sending={sending}
            onClose={closeChat}
            visible={chatOpen}
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-3 px-4 pb-8 pt-2 sm:px-6">
        <div className="flex items-center gap-3">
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
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setCameraOn((v) => !v)}
            aria-label={cameraOn ? "Turn camera off" : "Turn camera on"}
            className="flex h-12 w-12 items-center justify-center rounded-full transition"
            style={{ background: cameraOn ? "rgba(255,255,255,0.12)" : Colors.danger }}
          >
            {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
          </button>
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
    </div>
  );
}

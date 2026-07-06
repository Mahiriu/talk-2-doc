import { useState, useEffect } from "react";
import { Mic, MicOff, Video, VideoOff, PhoneOff } from "lucide-react";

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
export default function CallStub({ myName, otherName, startedAt, isDoctor, onEnd, onLeave }) {
  const [now, setNow] = useState(() => Date.now());
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(true);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const elapsed = startedAt ? now - new Date(startedAt).getTime() : 0;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900 text-white">
      <div className="flex items-center justify-between px-4 py-3 sm:px-6">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium">Video call preview</span>
        <span className="font-mono text-sm">{formatElapsed(elapsed)}</span>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4 sm:flex-row sm:p-6">
        <ParticipantTile name={otherName} />
        <ParticipantTile name={`${myName} (You)`} />
      </div>

      <div className="flex items-center justify-center gap-3 pb-8 pt-2">
        <button
          type="button"
          onClick={() => setMicOn((v) => !v)}
          aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
          className="flex h-12 w-12 items-center justify-center rounded-full transition"
          style={{ background: micOn ? "rgba(255,255,255,0.12)" : "#dc2626" }}
        >
          {micOn ? <Mic size={20} /> : <MicOff size={20} />}
        </button>
        <button
          type="button"
          onClick={() => setCameraOn((v) => !v)}
          aria-label={cameraOn ? "Turn camera off" : "Turn camera on"}
          className="flex h-12 w-12 items-center justify-center rounded-full transition"
          style={{ background: cameraOn ? "rgba(255,255,255,0.12)" : "#dc2626" }}
        >
          {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
        </button>
        <button
          type="button"
          onClick={isDoctor ? onEnd : onLeave}
          className="flex h-12 items-center gap-2 rounded-full px-5 text-sm font-semibold"
          style={{ background: "#dc2626" }}
        >
          <PhoneOff size={18} />
          {isDoctor ? "End Meeting" : "Leave Call"}
        </button>
      </div>
    </div>
  );
}

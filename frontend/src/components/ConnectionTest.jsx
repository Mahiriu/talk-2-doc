import { useEffect, useRef, useState } from "react";
import { Room, RoomEvent, ConnectionQuality } from "livekit-client";
import { Activity, Video, Mic, Wifi, CheckCircle2, AlertTriangle, XCircle, Loader2 } from "lucide-react";
import { getConnectionTestToken } from "../api/telehealthHandler";

const Colors = {
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  teal: "#14b8a6",
  green: "#16a34a",
  amber: "#b45309",
  danger: "#dc2626",
};

// How long the camera and microphone stay published to the test room so
// LiveKit has real traffic to grade the connection on.
const SAMPLE_MS = 6000;

const QUALITY_RANK = {
  [ConnectionQuality.Excellent]: 0,
  [ConnectionQuality.Good]: 1,
  [ConnectionQuality.Poor]: 2,
  [ConnectionQuality.Lost]: 3,
};

const PENDING = { state: "pending", detail: "" };

function describeDeviceError(err, device) {
  if (err?.name === "NotAllowedError" || err?.name === "SecurityError") {
    return `Blocked — allow ${device} access in your browser's site settings.`;
  }
  if (err?.name === "NotFoundError" || err?.name === "OverconstrainedError") {
    return `No ${device} found on this device.`;
  }
  if (err?.name === "NotReadableError") {
    return `Your ${device} is in use by another app — close it and test again.`;
  }
  return `Couldn't start your ${device}.`;
}

function describeConnection(quality) {
  if (quality === ConnectionQuality.Lost) {
    return { state: "fail", detail: "The connection dropped during the test. Check your internet before the call." };
  }
  if (quality === ConnectionQuality.Poor) {
    return {
      state: "warn",
      detail: "Your connection is weak — move closer to your Wi-Fi or switch networks before the call.",
    };
  }
  if (quality === ConnectionQuality.Excellent || quality === ConnectionQuality.Good) {
    return { state: "ok", detail: "Good" };
  }
  // Reached the video service but it sent no quality reading in time.
  return { state: "ok", detail: "Connected" };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function ResultRow({ icon: Icon, label, result }) {
  const { state, detail } = result;
  const tone =
    state === "ok" ? Colors.green : state === "warn" ? Colors.amber : state === "fail" ? Colors.danger : Colors.textMute;
  const StateIcon = state === "ok" ? CheckCircle2 : state === "warn" ? AlertTriangle : state === "fail" ? XCircle : Loader2;
  return (
    <li className="flex items-start gap-2 text-xs">
      <Icon size={14} className="mt-0.5 shrink-0" style={{ color: Colors.textMute }} />
      <span className="w-20 shrink-0 font-medium" style={{ color: Colors.textDark }}>{label}</span>
      <span className="flex min-w-0 flex-1 items-start gap-1" style={{ color: tone }}>
        <StateIcon size={14} className={`mt-0.5 shrink-0 ${state === "pending" ? "animate-spin" : ""}`} />
        <span>{state === "pending" ? "Checking…" : detail}</span>
      </span>
    </li>
  );
}

// Pre-call check for the waiting room: joins a private LiveKit test room,
// publishes the camera and microphone for a few seconds, and reports whether
// each works and how LiveKit grades the connection — so a blocked camera or a
// weak signal is found while there's still time to fix it, not mid-consult.
export default function ConnectionTest() {
  const [phase, setPhase] = useState("idle"); // idle | running | done
  const [camera, setCamera] = useState(PENDING);
  const [microphone, setMicrophone] = useState(PENDING);
  const [connection, setConnection] = useState(PENDING);
  const roomRef = useRef(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      roomRef.current?.disconnect().catch(() => {});
    };
  }, []);

  const run = async () => {
    setPhase("running");
    setCamera(PENDING);
    setMicrophone(PENDING);
    setConnection(PENDING);

    // No dynacast: with nobody else in the test room it would pause the
    // video, leaving LiveKit nothing to measure.
    const room = new Room({ adaptiveStream: false, dynacast: false });
    roomRef.current = room;
    let worst = null;
    const onQuality = (quality, participant) => {
      if (!participant.isLocal || !(quality in QUALITY_RANK)) return;
      if (worst === null || QUALITY_RANK[quality] > QUALITY_RANK[worst]) worst = quality;
    };
    room.on(RoomEvent.ConnectionQualityChanged, onQuality);

    try {
      let connected = false;
      try {
        const { livekit_url, token } = await getConnectionTestToken();
        await room.connect(livekit_url, token);
        connected = true;
      } catch {
        if (!aliveRef.current) return;
        const skipped = { state: "fail", detail: "Not tested — no connection." };
        setConnection({
          state: "fail",
          detail: "Couldn't reach the video service. Check your internet connection and try again.",
        });
        setCamera(skipped);
        setMicrophone(skipped);
      }

      if (connected) {
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
          if (aliveRef.current) setMicrophone({ state: "ok", detail: "Working" });
        } catch (err) {
          if (aliveRef.current) setMicrophone({ state: "fail", detail: describeDeviceError(err, "microphone") });
        }
        try {
          await room.localParticipant.setCameraEnabled(true);
          if (aliveRef.current) setCamera({ state: "ok", detail: "Working" });
        } catch (err) {
          if (aliveRef.current) setCamera({ state: "fail", detail: describeDeviceError(err, "camera") });
        }

        // Readings before this point predate any media being sent.
        worst = null;
        await wait(SAMPLE_MS);
        if (!aliveRef.current) return;
        setConnection(describeConnection(worst ?? room.localParticipant.connectionQuality));
      }
    } finally {
      room.off(RoomEvent.ConnectionQualityChanged, onQuality);
      room.disconnect().catch(() => {});
      if (roomRef.current === room) roomRef.current = null;
      if (aliveRef.current) setPhase("done");
    }
  };

  return (
    <div className="mb-2.5">
      {phase !== "idle" && (
        <ul
          className="mb-2 space-y-1.5 rounded-lg px-3 py-2.5"
          style={{ border: `1px solid ${Colors.cardBorder}`, background: "#f9fafb" }}
          aria-live="polite"
        >
          <ResultRow icon={Video} label="Camera" result={camera} />
          <ResultRow icon={Mic} label="Microphone" result={microphone} />
          <ResultRow icon={Wifi} label="Connection" result={connection} />
        </ul>
      )}
      <button
        type="button"
        onClick={run}
        disabled={phase === "running"}
        className="flex w-full items-center justify-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold disabled:opacity-60"
        style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
      >
        {phase === "running" ? <Loader2 size={14} className="animate-spin" /> : <Activity size={14} style={{ color: Colors.teal }} />}
        {phase === "running" ? "Testing…" : phase === "done" ? "Test again" : "Test camera, mic & connection"}
      </button>
    </div>
  );
}

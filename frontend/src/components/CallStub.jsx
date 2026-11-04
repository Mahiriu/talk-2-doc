import { useState, useEffect, useRef, useCallback } from "react";
import { Room, RoomEvent, Track, ConnectionQuality, AudioPresets, VideoPresets, DisconnectReason } from "livekit-client";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  Maximize2,
  Minimize2,
  MessageSquare,
  X,
  Captions,
  Loader2,
  AlertTriangle,
  SignalHigh,
  SignalLow,
  WifiOff,
  Clock,
} from "lucide-react";
import { getCallToken } from "../api/telehealthHandler";
import { clearScribeUploads, queueScribePart } from "../utils/scribeUploads";
import { PresenceLabel } from "./PresenceBadge";
import BetaTesterBadge from "./BetaTesterBadge";
import { ChatComposer, ChatMessageContent, SharedItemsButton, SharedItemsPanel } from "./ChatAttachments";
import { isBareMedia } from "../utils/chatFiles";
import { getMeetingWindow } from "../utils/meetingWindow";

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

// How long to hold a "left the call" presence report before actually sending
// it, so an immediate remount (see the presence effect below) can cancel it.
const PRESENCE_LEAVE_DEBOUNCE_MS = 300;

// Collapses LiveKit's connection quality into the three levels shown on a
// participant's tile. Null (unknown — e.g. not measured yet) shows nothing.
function signalLevel(quality) {
  if (quality === ConnectionQuality.Excellent || quality === ConnectionQuality.Good) return "good";
  if (quality === ConnectionQuality.Poor) return "weak";
  if (quality === ConnectionQuality.Lost) return "lost";
  return null;
}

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
function ChatPanel({ otherName, otherIsBetaTester = false, otherOnline, messages, currentUserId, onSendMessage, onSendAttachment, threadId, sending, onClose }) {
  const [sharedOpen, setSharedOpen] = useState(false);
  const scrollRef = useRef(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: Colors.cardBorder }}>
        <div className="min-w-0">
          <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>In-call messages</p>
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-xs" style={{ color: Colors.textMute }}>Chatting with {otherName}</p>
            {otherIsBetaTester && <BetaTesterBadge />}
            <PresenceLabel online={otherOnline} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
        <SharedItemsButton onClick={() => setSharedOpen(true)} disabled={!threadId} />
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
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {messages.length === 0 ? (
          <p className="py-8 text-center text-xs" style={{ color: Colors.textMute }}>No messages yet — say hello.</p>
        ) : (
          messages.map((m) => {
            const mine = m.is_mine ?? Number(m.sender_id) === Number(currentUserId);
            return (
              <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[80%] rounded-2xl text-sm ${isBareMedia(m) ? "" : "px-3 py-2"}`}
                  style={isBareMedia(m) ? { color: Colors.textMute } : { background: mine ? Colors.teal : "#f3f4f6", color: mine ? "#fff" : Colors.textDark }}
                >
                  <ChatMessageContent m={m} mine={mine} />
                  <p className={`mt-0.5 text-[0.625rem] opacity-70 ${isBareMedia(m) ? (mine ? "px-1 text-right" : "px-1") : ""}`}>{formatMessageTime(m.sent_at)}</p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <ChatComposer onSendText={onSendMessage} onSendFile={onSendAttachment} sending={sending} placeholder="Send a message…" />

      <SharedItemsPanel
        open={sharedOpen}
        threadId={threadId}
        currentUserId={currentUserId}
        otherName={otherName}
        onClose={() => setSharedOpen(false)}
      />
    </div>
  );
}

// Owns the real LiveKit room connection: fetches an access token from the
// backend (telehealth.getCallToken), connects as a plain client (no prebuilt
// LiveKit UI — video is rendered into our own tiles via Track.attach()), and
// exposes mic/camera state plus the remote participant's tracks. Unlike
// Zoom's or Daily's client, a LiveKit Room is a lightweight per-connection
// object (not a page-wide singleton), so it's created fresh in the effect
// and disconnected on cleanup — no cross-mount teardown gate needed.
function useLiveKitCall(appointmentId) {
  const [status, setStatus] = useState("connecting"); // connecting | joined | error
  const [error, setError] = useState("");
  // True while LiveKit is retrying a dropped connection on its own. The call
  // stays "joined" through this — only a retry that gives up ends in "error".
  const [reconnecting, setReconnecting] = useState(false);
  const [localQuality, setLocalQuality] = useState(null);
  const [remoteQuality, setRemoteQuality] = useState(null);
  // Who LiveKit currently hears talking — drives the ring on each tile.
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [remoteSpeaking, setRemoteSpeaking] = useState(false);
  // Bumped by retry() to tear the room down and connect from scratch.
  const [attempt, setAttempt] = useState(0);
  const [micOn, setMicOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [localVideoTrack, setLocalVideoTrack] = useState(null);
  const [remote, setRemote] = useState({ videoTrack: null, audioTrack: null });
  // Whether the *other* participant's mic/camera are currently muted, kept
  // separate from track presence above: LiveKit mutes the microphone in
  // place (the publication stays subscribed, only its `.isMuted` flag
  // flips) rather than unpublishing it, so `remote.audioTrack` alone never
  // changes when the other side toggles their mic — only TrackMuted/
  // TrackUnmuted fire for that. Camera does fully unpublish on toggle, so
  // `!remote.videoTrack` already reflects it, but these are OR'd in below
  // too in case that ever changes.
  const [remoteMicMuted, setRemoteMicMuted] = useState(false);
  const [remoteCameraMuted, setRemoteCameraMuted] = useState(false);
  const [remoteScribeNotice, setRemoteScribeNotice] = useState(false);
  const scribeNoticeShownRef = useRef(false);
  const roomRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let selfInitiated = false;
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      disconnectOnPageLeave: false,
      // Voice first: when bandwidth drops, the picture should give way before
      // the sound does. LiveKit already sends audio at high priority with
      // redundancy (red) — on top of that, use the lighter speech-tuned audio
      // bitrate, mark video as low priority so the browser starves it first,
      // and let video lose resolution *or* frame rate ("balanced") rather
      // than holding its frame rate at audio's expense.
      publishDefaults: {
        audioPreset: AudioPresets.speech,
        videoEncoding: { ...VideoPresets.h720.encoding, priority: "low" },
        degradationPreference: "balanced",
      },
    });
    roomRef.current = room;

    const onTrackSubscribed = (track, publication) => {
      if (track.source === Track.Source.Camera) {
        setRemote((prev) => ({ ...prev, videoTrack: track }));
        setRemoteCameraMuted(publication.isMuted);
      } else if (track.source === Track.Source.Microphone) {
        setRemote((prev) => ({ ...prev, audioTrack: track }));
        setRemoteMicMuted(publication.isMuted);
      }
    };
    const onTrackUnsubscribed = (track) => {
      if (track.source === Track.Source.Camera) {
        setRemote((prev) => (prev.videoTrack === track ? { ...prev, videoTrack: null } : prev));
      } else if (track.source === Track.Source.Microphone) {
        setRemote((prev) => (prev.audioTrack === track ? { ...prev, audioTrack: null } : prev));
      }
    };
    const onTrackMuted = (publication, participant) => {
      if (participant.isLocal) {
        if (publication.source === Track.Source.Camera) {
          setCameraOn(false);
          setLocalVideoTrack(null);
        } else if (publication.source === Track.Source.Microphone) {
          setMicOn(false);
        }
        return;
      }
      if (publication.source === Track.Source.Camera) setRemoteCameraMuted(true);
      else if (publication.source === Track.Source.Microphone) setRemoteMicMuted(true);
    };
    const onTrackUnmuted = (publication, participant) => {
      if (participant.isLocal) {
        if (publication.source === Track.Source.Camera) {
          setCameraOn(true);
          if (publication.track) setLocalVideoTrack(publication.track);
        } else if (publication.source === Track.Source.Microphone) {
          setMicOn(true);
        }
        return;
      }
      if (publication.source === Track.Source.Camera) setRemoteCameraMuted(false);
      else if (publication.source === Track.Source.Microphone) setRemoteMicMuted(false);
    };
    const onLocalTrackPublished = (publication) => {
      if (publication.source === Track.Source.Camera) {
        const enabled = !publication.isMuted;
        setCameraOn(enabled);
        if (enabled && publication.track) setLocalVideoTrack(publication.track);
      } else if (publication.source === Track.Source.Microphone) {
        setMicOn(!publication.isMuted);
      }
    };
    const onLocalTrackUnpublished = (publication) => {
      if (publication.source === Track.Source.Camera) {
        setCameraOn(false);
        setLocalVideoTrack(null);
      } else if (publication.source === Track.Source.Microphone) {
        setMicOn(false);
      }
    };
    const onReconnecting = () => setReconnecting(true);
    const onReconnected = () => setReconnecting(false);
    // Only fires once LiveKit's own retries have given up.
    const onDisconnected = (reason) => {
      setReconnecting(false);
      if (cancelled || selfInitiated) return;
      setError(
        reason === DisconnectReason.DUPLICATE_IDENTITY
          ? "You joined this call from another tab or device, so it closed here."
          : "The connection was lost and couldn't be restored. Check your internet, then try again."
      );
      setStatus("error");
    };
    const onConnectionQualityChanged = (quality, participant) => {
      if (participant.isLocal) setLocalQuality(quality);
      else setRemoteQuality(quality);
    };
    const onParticipantDisconnected = () => {
      setRemoteQuality(null);
      setRemoteSpeaking(false);
    };
    // Fires with the full list of current speakers each time it changes, so
    // an empty list is what clears the ring when everyone goes quiet.
    const onActiveSpeakersChanged = (speakers) => {
      setLocalSpeaking(speakers.some((p) => p.isLocal));
      setRemoteSpeaking(speakers.some((p) => !p.isLocal));
    };
    const onAudioPlaybackChanged = () => setAudioBlocked(!room.canPlaybackAudio);
    const onDataReceived = (payload) => {
      try {
        const text = new TextDecoder().decode(payload);
        const data = JSON.parse(text);
        if (data.type === "AI_SCRIBE_OPENED") {
          // Occur only once per session, does not appear multiple times
          if (!scribeNoticeShownRef.current) {
            scribeNoticeShownRef.current = true;
            setRemoteScribeNotice(true);
          }
        }
      } catch {
        // ignore malformed data
      }
    };

    room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
    room.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
    room.on(RoomEvent.TrackMuted, onTrackMuted);
    room.on(RoomEvent.TrackUnmuted, onTrackUnmuted);
    room.on(RoomEvent.LocalTrackPublished, onLocalTrackPublished);
    room.on(RoomEvent.LocalTrackUnpublished, onLocalTrackUnpublished);
    room.on(RoomEvent.Disconnected, onDisconnected);
    room.on(RoomEvent.Reconnecting, onReconnecting);
    room.on(RoomEvent.SignalReconnecting, onReconnecting);
    room.on(RoomEvent.Reconnected, onReconnected);
    room.on(RoomEvent.ConnectionQualityChanged, onConnectionQualityChanged);
    room.on(RoomEvent.ParticipantDisconnected, onParticipantDisconnected);
    room.on(RoomEvent.ActiveSpeakersChanged, onActiveSpeakersChanged);
    room.on(RoomEvent.AudioPlaybackStatusChanged, onAudioPlaybackChanged);
    room.on(RoomEvent.DataReceived, onDataReceived);

    (async () => {
      try {
        const { livekit_url, token } = await getCallToken(appointmentId);
        if (cancelled) return;

        await room.connect(livekit_url, token);
        if (cancelled) {
          selfInitiated = true;
          await room.disconnect();
          return;
        }

        if (cancelled) return;
        setStatus("joined");
        setMicOn(room.localParticipant.isMicrophoneEnabled);
        setCameraOn(room.localParticipant.isCameraEnabled);
        const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
        if (camPub?.track && !camPub.isMuted) {
          setLocalVideoTrack(camPub.track);
        }
      } catch (err) {
        if (cancelled) return;
        setError(err?.message || "Could not join the call.");
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      selfInitiated = true;
      room.off(RoomEvent.TrackSubscribed, onTrackSubscribed);
      room.off(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
      room.off(RoomEvent.TrackMuted, onTrackMuted);
      room.off(RoomEvent.TrackUnmuted, onTrackUnmuted);
      room.off(RoomEvent.LocalTrackPublished, onLocalTrackPublished);
      room.off(RoomEvent.LocalTrackUnpublished, onLocalTrackUnpublished);
      room.off(RoomEvent.Disconnected, onDisconnected);
      room.off(RoomEvent.Reconnecting, onReconnecting);
      room.off(RoomEvent.SignalReconnecting, onReconnecting);
      room.off(RoomEvent.Reconnected, onReconnected);
      room.off(RoomEvent.ConnectionQualityChanged, onConnectionQualityChanged);
      room.off(RoomEvent.ParticipantDisconnected, onParticipantDisconnected);
      room.off(RoomEvent.ActiveSpeakersChanged, onActiveSpeakersChanged);
      room.off(RoomEvent.AudioPlaybackStatusChanged, onAudioPlaybackChanged);
      room.off(RoomEvent.DataReceived, onDataReceived);
      room.disconnect().catch(() => {});
      roomRef.current = null;
    };
  }, [appointmentId, attempt]);

  // Starts over after a connection that couldn't be restored: clears what the
  // dead room left behind, then the effect above connects a fresh one.
  const retry = useCallback(() => {
    setError("");
    setStatus("connecting");
    setReconnecting(false);
    setLocalQuality(null);
    setRemoteQuality(null);
    setLocalSpeaking(false);
    setRemoteSpeaking(false);
    setMicOn(false);
    setCameraOn(false);
    setLocalVideoTrack(null);
    setRemote({ videoTrack: null, audioTrack: null });
    setAttempt((n) => n + 1);
  }, []);

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !room.localParticipant) return;
    try {
      setMicBusy(true);
      const next = !room.localParticipant.isMicrophoneEnabled;
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicOn(room.localParticipant.isMicrophoneEnabled);
    } catch (err) {
      console.error("Failed to toggle microphone:", err);
      setMicOn(room.localParticipant ? room.localParticipant.isMicrophoneEnabled : false);
    } finally {
      setMicBusy(false);
    }
  }, []);

  const toggleCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !room.localParticipant) return;
    try {
      setCameraBusy(true);
      const next = !room.localParticipant.isCameraEnabled;
      const pub = await room.localParticipant.setCameraEnabled(next);
      const isEnabled = room.localParticipant.isCameraEnabled;
      setCameraOn(isEnabled);
      if (isEnabled && pub?.track) {
        setLocalVideoTrack(pub.track);
      } else {
        setLocalVideoTrack(null);
      }
    } catch (err) {
      console.error("Failed to toggle camera:", err);
      const isEnabled = room.localParticipant ? room.localParticipant.isCameraEnabled : false;
      setCameraOn(isEnabled);
      if (!isEnabled) {
        setLocalVideoTrack(null);
      }
    } finally {
      setCameraBusy(false);
    }
  }, []);

  const retryAudio = useCallback(() => {
    roomRef.current
      ?.startAudio()
      .then(() => setAudioBlocked(false))
      .catch(() => {});
  }, []);

  const broadcastData = useCallback((data) => {
    const room = roomRef.current;
    if (!room || !room.localParticipant) return;
    try {
      const payload = new TextEncoder().encode(JSON.stringify(data));
      room.localParticipant.publishData(payload, { reliable: true });
    } catch (err) {
      console.error("Failed to broadcast data over LiveKit:", err);
    }
  }, []);

  return {
    status,
    error,
    retry,
    reconnecting,
    // While reconnecting nothing is getting through, whatever was last measured.
    localSignal: reconnecting ? "lost" : signalLevel(localQuality),
    remoteSignal: signalLevel(remoteQuality),
    localSpeaking: micOn && localSpeaking,
    remoteSpeaking,
    micOn,
    cameraOn,
    micBusy,
    cameraBusy,
    toggleMic,
    toggleCamera,
    audioBlocked,
    retryAudio,
    broadcastData,
    remoteScribeNotice,
    dismissRemoteScribeNotice: () => {
      scribeNoticeShownRef.current = true;
      setRemoteScribeNotice(false);
    },
    localVideoTrack,
    remoteVideoTrack: remote.videoTrack,
    remoteAudioTrack: remote.audioTrack,
    remoteCameraOff: !remote.videoTrack || remoteCameraMuted,
    remoteMicOff: !remote.audioTrack || remoteMicMuted,
  };
}

// Records both sides of the conversation for AI Scribe: the doctor's own
// microphone (a separate getUserMedia call, not routed through LiveKit's
// publish pipeline) mixed live with the remote (patient) participant's
// subscribed LiveKit audio track. Mixing happens via the Web Audio API — a
// MediaStreamAudioDestinationNode fed by two source nodes (local mic +
// remote track) — rather than concatenating two separate recordings, so the
// resulting stream always reflects whoever is speaking at that instant with
// no post-processing delay. The remote source is attached/detached live as
// `remoteAudioTrack` subscribes, unsubscribes, or changes (e.g. patient
// leaves/rejoins), so the mix stays correct through the whole call without
// restarting the recorder. If the patient never publishes audio (e.g. denied
// mic permission), the mix simply falls back to doctor-only audio. Starts
// once when `active` first turns true and stays running until `stop()` is
// called when the meeting ends.
//
// The mix is recorded in SEGMENT_MS segments, each a complete audio file
// (the MediaRecorder is restarted on the same mixed stream), and each one is
// uploaded in the background as soon as it finishes (utils/scribeUploads).
// So a long consultation is never one huge upload at the end, nothing
// recorded is lost if the call drops, and the backend transcribes it in
// pieces: running past the booked time is fine. `session` identifies this
// recording run; a rejoin starts a new one and the backend joins them in
// order.
const SEGMENT_MS = 10 * 60 * 1000;
// ~3.6 MB per 10-minute segment, far under OpenAI's 25 MB file limit.
const SCRIBE_BITRATE = 48000;
// Matches the backend's cap (24 segments per appointment = 4 hours): the
// last segment simply keeps recording instead of starting another.
const SCRIBE_MAX_SEGMENTS = 24;

const newScribeSession = () =>
  window.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

function useScribeRecording({ active, remoteAudioTrack, appointmentId }) {
  const supported =
    typeof window !== "undefined" &&
    !!window.MediaRecorder &&
    !!navigator.mediaDevices?.getUserMedia &&
    !!(window.AudioContext || window.webkitAudioContext);
  const [recording, setRecording] = useState(false);
  const micStreamRef = useRef(null);
  const recorderRef = useRef(null);
  const startedRef = useRef(false);
  const audioCtxRef = useRef(null);
  const destRef = useRef(null);
  const localSourceRef = useRef(null);
  const remoteSourceRef = useRef(null);
  const sessionRef = useRef(null);
  const segmentIndexRef = useRef(0);
  const rotateTimerRef = useRef(null);
  const remoteAudioTrackRef = useRef(remoteAudioTrack);
  remoteAudioTrackRef.current = remoteAudioTrack;

  const mergerRef = useRef(null);

  // (Re)connects the remote participant's current audio track into the mix.
  const attachRemoteTrack = (track) => {
    const ctx = audioCtxRef.current;
    const merger = mergerRef.current;
    if (!ctx || !merger) return;
    remoteSourceRef.current?.disconnect();
    remoteSourceRef.current = null;
    if (track?.mediaStreamTrack) {
      const stream = new MediaStream([track.mediaStreamTrack]);
      const source = ctx.createMediaStreamSource(stream);
      source.connect(merger, 0, 1); // Patient on Right Channel (1)
      remoteSourceRef.current = source;
    }
  };

  // Records one segment on the mixed stream. When its recorder stops
  // (rotation, end of meeting, leaving the call) the audio is queued for
  // upload, unless the recorder was flagged `discard` (consent withdrawn).
  const startSegment = () => {
    const dest = destRef.current;
    if (!dest) return;
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find(
      (t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)
    );
    const recorder = new MediaRecorder(dest.stream, {
      ...(mimeType ? { mimeType } : {}),
      audioBitsPerSecond: SCRIBE_BITRATE,
    });
    const chunks = [];
    const index = segmentIndexRef.current;
    const session = sessionRef.current;
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      if (!recorder.discard && chunks.length) {
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        queueScribePart(appointmentId, { session, index, blob });
      }
      recorder.onDone?.();
    };
    recorderRef.current = recorder;
    segmentIndexRef.current = index + 1;
    recorder.start(1000);
    scheduleRotation();
  };

  // Every SEGMENT_MS: finish the current segment and start the next. While
  // paused, waits for the doctor to resume instead (a paused segment isn't
  // growing).
  const scheduleRotation = () => {
    clearTimeout(rotateTimerRef.current);
    if (segmentIndexRef.current >= SCRIBE_MAX_SEGMENTS) return;
    rotateTimerRef.current = setTimeout(() => {
      const recorder = recorderRef.current;
      if (!recorder || recorder.state === "inactive") return;
      if (recorder.state === "paused") {
        scheduleRotation();
        return;
      }
      recorder.stop();
      startSegment();
    }, SEGMENT_MS);
  };

  const teardown = () => {
    clearTimeout(rotateTimerRef.current);
    rotateTimerRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    localSourceRef.current?.disconnect();
    remoteSourceRef.current?.disconnect();
    audioCtxRef.current?.close().catch(() => {});
    startedRef.current = false;
    recorderRef.current = null;
    micStreamRef.current = null;
    localSourceRef.current = null;
    remoteSourceRef.current = null;
    audioCtxRef.current = null;
    destRef.current = null;
    mergerRef.current = null;
    setRecording(false);
  };

  useEffect(() => {
    if (!supported || !active || startedRef.current) return;
    startedRef.current = true;

    (async () => {
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStreamRef.current = micStream;

        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioContextClass();
        audioCtxRef.current = ctx;
        const dest = ctx.createMediaStreamDestination();
        dest.channelCount = 2; // Force stereo output
        destRef.current = dest;

        const merger = ctx.createChannelMerger(2);
        merger.connect(dest);
        mergerRef.current = merger;

        const localSource = ctx.createMediaStreamSource(micStream);
        localSource.connect(merger, 0, 0); // Doctor on Left Channel (0)
        localSourceRef.current = localSource;

        attachRemoteTrack(remoteAudioTrackRef.current);

        sessionRef.current = newScribeSession();
        segmentIndexRef.current = 0;
        startSegment();
        setRecording(true);
      } catch {
        // mic permission denied/unavailable — leave `recording` false so the
        // panel shows nothing is being captured instead of a silent no-op.
      }
    })();

    return () => {
      // Leaving the call view (or a rejoin): the segment so far is still
      // uploaded — its onstop queues it — so it stays in the transcript.
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {}
      }
      teardown();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported, active]);

  // Keeps the remote source wired to whichever audio track is currently
  // subscribed, live, for the whole call — not just at recording start.
  useEffect(() => {
    attachRemoteTrack(remoteAudioTrack);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteAudioTrack]);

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

  // Ends recording: the last segment is queued for upload, then the mic is
  // released and the mixing graph torn down. Resolves true when anything was
  // recorded (so the caller knows to have it transcribed). With
  // { discard: true } the last segment is thrown away instead (consent
  // withdrawn) and it resolves false.
  const stop = ({ discard = false } = {}) =>
    new Promise((resolve) => {
      const recorder = recorderRef.current;
      const recorded = !!sessionRef.current && !discard;
      const finish = () => {
        teardown();
        resolve(recorded);
      };
      if (!recorder || recorder.state === "inactive") {
        finish();
        return;
      }
      recorder.discard = discard;
      recorder.onDone = finish;
      recorder.stop();
    });

  return { supported, recording, togglePause, stop };
}

// AI Scribe panel content, doctor-only. Shares the same dock as ChatPanel
// (see CallStub) so the two can sit side by side when both are open. The
// actual conversation audio (doctor mic + patient's LiveKit audio track,
// mixed live) is recorded in the background (see useScribeRecording) and
// only transcribed by the backend after the meeting ends — this panel just
// reflects recording status, it has no live transcript of its own anymore.
function ScribePanel({ onClose, recording, supported, onTogglePause }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: Colors.cardBorder }}>
        <div>
          <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>AI Scribe</p>
          <p className="text-xs" style={{ color: Colors.textMute }}>Recording both sides of the call</p>
        </div>
        <div className="flex items-center gap-2">
          {recording && (
            <span className="flex items-center gap-1 rounded-full bg-red-50 px-2 py-1 text-[0.625rem] font-semibold text-red-600">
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
              {recording ? "Listening to the conversation…" : "Recording paused."}
            </p>
            <p className="mt-1 max-w-[220px] text-[0.6875rem]" style={{ color: Colors.textMute }}>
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

// Small red-and-white pill used for both the camera-off and mic-off
// indicators — mirrors the familiar Zoom/Meet convention of a colored icon
// badge over a participant's tile. Purely a function of already-live state
// (track presence / call.micOn), so it updates the instant LiveKit fires the
// underlying track(un)subscribed event — no polling involved.
function StatusBadge({ icon: Icon }) {
  return (
    <span
      className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white shadow-sm sm:h-8 sm:w-8"
      style={{ background: Colors.danger, color: "#fff" }}
    >
      <Icon size={14} />
    </span>
  );
}

const SIGNAL_STYLES = {
  good: { icon: SignalHigh, label: "Good", color: "#6ee7b7" },
  weak: { icon: SignalLow, label: "Weak", color: "#fcd34d" },
  lost: { icon: WifiOff, label: "Lost", color: "#fca5a5" },
};

// Connection strength of the participant whose tile this sits on, so a
// frozen or blurry picture can be traced to the side that's struggling.
function SignalBadge({ level }) {
  const style = SIGNAL_STYLES[level];
  if (!style) return null;
  const Icon = style.icon;
  return (
    <span
      className="absolute bottom-3 left-3 flex items-center gap-1 rounded-full px-2 py-1 text-[0.6875rem] font-medium"
      style={{ background: "rgba(0,0,0,0.45)", color: style.color }}
      title={`Connection: ${style.label.toLowerCase()}`}
    >
      <Icon size={13} />
      {style.label}
    </span>
  );
}

// Renders a participant's LiveKit video into its own tile: Track.attach()
// hands back a plain <video> element wired straight to the track's
// MediaStream, which this just sizes and appends into a ref'd container —
// much simpler than a canvas/web-component pipeline since LiveKit's client
// SDK gives real, directly attachable media elements. Falls back to the
// initials avatar when the camera track is absent (camera off, or not yet
// subscribed). `micOff` is passed in separately (rather than derived here)
// since it comes from the audio track, not the video track this tile renders.
function LiveKitVideoTile({ name, track, micOff = false, photoUrl, signal = null, speaking = false, compact = false }) {
  const containerRef = useRef(null);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [photoUrl]);

  useEffect(() => {
    if (!track) return;
    const el = track.attach();
    el.style.width = "100%";
    el.style.height = "100%";
    el.style.objectFit = "cover";
    containerRef.current?.appendChild(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  const showVideo = !!track;
  const cameraOff = !showVideo;
  // Speaking indicator: a green ring around the avatar when the camera is
  // off, or around the whole tile when it's showing video (where there's no
  // avatar to put it on).
  const avatarRing = `transition-shadow duration-150 ${
    speaking ? "ring-4 ring-emerald-400 ring-offset-4 ring-offset-slate-800" : "ring-0 ring-transparent"
  }`;

  return (
    <div
      className={`relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-white/5 transition-shadow duration-150 ${compact ? "p-2 pb-10" : "rounded-2xl p-6"} ${
        speaking && showVideo ? "ring-4 ring-emerald-400" : "ring-0 ring-transparent"
      }`}
    >
      {showVideo ? (
        <div ref={containerRef} className="absolute inset-0 h-full w-full" />
      ) : photoUrl && !imgError ? (
        <img
          src={photoUrl}
          alt={name}
          onError={() => setImgError(true)}
          className={`rounded-full object-cover ${compact ? "h-12 w-12" : "h-20 w-20 sm:h-28 sm:w-28"} ${avatarRing}`}
        />
      ) : (
        <span
          className={`flex items-center justify-center rounded-full font-semibold ${compact ? "h-12 w-12 text-base" : "h-20 w-20 text-2xl sm:h-28 sm:w-28"} ${avatarRing}`}
          style={{ background: avatarColor(name || "?"), color: "#374151" }}
        >
          {nicknNames(name || "?")}
        </span>
      )}

      {/* Name tag, upper-left corner — same spot Zoom/Meet use. */}
      <p
        className="absolute left-3 top-3 max-w-[calc(100%-1.5rem)] truncate rounded-full px-2.5 py-1 text-xs font-medium text-white sm:text-sm"
        style={{ background: "rgba(0,0,0,0.45)" }}
      >
        {name}
      </p>

      {/* Mic/camera status badges, upper-right corner so they never collide
          with the name tag. */}
      {((cameraOff && !compact) || micOff) && (
        <div className="absolute right-3 top-3 flex gap-1.5">
          {micOff && <StatusBadge icon={MicOff} />}
          {cameraOff && !compact && <StatusBadge icon={VideoOff} />}
        </div>
      )}

      <SignalBadge level={signal} />
    </div>
  );
}

// Plays back the remote participant's audio. LiveKit doesn't auto-play
// subscribed audio tracks on its own — Track.attach() is what actually
// creates the (hidden, audible) <audio> element and starts playback, same
// as it does for video. Rendered once per CallStub mount, independent of
// whichever tile is currently showing the remote video.
function RemoteAudioTrack({ track }) {
  const containerRef = useRef(null);

  useEffect(() => {
    if (!track) return;
    const el = track.attach();
    containerRef.current?.appendChild(el);
    return () => {
      track.detach(el);
    };
  }, [track]);

  return <div ref={containerRef} className="hidden" />;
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
function PresenceTile({ name, present, online, track, micOff, photoUrl, signal, speaking, compact = false }) {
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
        className={`absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/5 text-center transition-opacity duration-300 ease-out ${compact ? "p-2 pb-10" : "rounded-2xl p-6"} ${
          visible ? "opacity-0" : "opacity-100"
        }`}
      >
        <p className="text-sm text-white/60">Waiting for {name}…</p>
        {/* Their activity status, so whoever is waiting can tell "online but
            not in the call yet" apart from "not on Talk2Doc at all". */}
        <p className="flex items-center gap-1.5 text-xs text-white/60">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${online ? "bg-emerald-400" : "bg-white/30"}`}
          />
          {online ? "Online — hasn't joined the call yet" : "Currently offline"}
        </p>
      </div>
      {mounted && (
        <div
          className={`flex flex-1 transition-all duration-300 ease-out ${
            visible ? "scale-100 opacity-100" : "scale-95 opacity-0"
          }`}
        >
          <LiveKitVideoTile
            name={name}
            track={track}
            micOff={micOff}
            photoUrl={photoUrl}
            signal={signal}
            speaking={speaking}
            compact={compact}
          />
        </div>
      )}
    </div>
  );
}

// Keeps the floating panel on screen, a small gap from every edge.
const MINI_EDGE_GAP = 8;
function clampMiniPosition(pos, el) {
  if (!el) return pos;
  const { width, height } = el.getBoundingClientRect();
  const right = Math.max(MINI_EDGE_GAP, Math.min(pos.right, window.innerWidth - width - MINI_EDGE_GAP));
  const bottom = Math.max(MINI_EDGE_GAP, Math.min(pos.bottom, window.innerHeight - height - MINI_EDGE_GAP));
  return right === pos.right && bottom === pos.bottom ? pos : { right, bottom };
}

// Real video call, backed by LiveKit Cloud: connects to the appointment's
// LiveKit room as a plain client (see useLiveKitCall) and renders our own
// tiles/controls via Track.attach() instead of LiveKit's prebuilt UI, so the
// call keeps the same look as the rest of the app.
// Heads-up shown to both sides once 2/3 of the booked time has passed (e.g.
// at minute 20 of a 30-minute session): fades and slides in, stays a few
// seconds, then fades out. Under the top bar on tablets and desktops; on
// phones just above the call buttons, clear of the notification pop-ups
// (ToastNotifications) that take the top there. It floats over the call
// (fixed, pointer-events off), so nothing on the screen moves.
const ENDING_SOON_SHOW_MS = 7000;
const ENDING_SOON_FADE_MS = 600;

function EndingSoonToast({ toast }) {
  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-28 z-[210] flex justify-center px-4 sm:bottom-auto sm:top-16">
      <div
        role="status"
        aria-live="polite"
        className={`flex max-w-md items-center gap-3 rounded-2xl bg-white px-4 py-3 text-slate-800 shadow-xl ring-1 ring-teal-200 transition-all ease-out motion-reduce:transition-none ${
          toast.visible ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0 sm:-translate-y-3"
        }`}
        style={{ transitionDuration: `${ENDING_SOON_FADE_MS}ms` }}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-50 text-teal-600">
          <Clock size={18} />
        </span>
        <div className="min-w-0 text-sm">
          <p className="font-semibold">Session ends in about {toast.minutes} {toast.minutes === 1 ? "minute" : "minutes"}</p>
          <p className="text-xs text-slate-500">{toast.minutes <= 1 ? "Time to wrap up." : "A good time to start wrapping up."}</p>
        </div>
      </div>
    </div>
  );
}

export default function CallStub({
  myName,
  otherName,
  otherIsBetaTester = false,
  myPhoto,
  otherPhoto,
  otherOnline = false,
  startedAt,
  isDoctor,
  onEnd,
  onMarkNoShow,
  endError = "",
  patientJoined = false,
  noShowAvailableAt = null,
  scheduleDate,
  scheduleTime,
  durationMinutes,
  nextAppointmentStart = null,
  overrunWarningMinutes = 5,
  onBack,
  messages = [],
  onSendMessage,
  onSendAttachment,
  threadId,
  sending,
  currentUserId,
  appointmentId,
  otherInCall = false,
  onPresenceChange,
  scribeConsent,
  mini = false,
  onExpand,
}) {
  const call = useLiveKitCall(appointmentId);
  const [now, setNow] = useState(() => Date.now());
  const [endingSoon, setEndingSoon] = useState(null); // { minutes, visible }
  const endingSoonShown = useRef(false);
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
  // "End Meeting" asks first — ending is final for both sides.
  const [confirmEnd, setConfirmEnd] = useState(false);
  const scribeRecording = useScribeRecording({
    active: isDoctor && scribeStarted,
    remoteAudioTrack: call.remoteAudioTrack,
    appointmentId,
  });
  const [seenCount, setSeenCount] = useState(messages.length);
  const chatCloseTimeoutRef = useRef(null);
  const scribeCloseTimeoutRef = useRef(null);
  const presenceLeaveTimerRef = useRef(null);
  // The floating panel: where it sits, measured from the bottom-right corner
  // so it stays put there when the window is resized.
  const rootRef = useRef(null);
  const miniDragRef = useRef(null);
  const [miniPos, setMiniPos] = useState({ right: 16, bottom: 16 });

  useEffect(() => {
    if (!mini) return undefined;
    const keepOnScreen = () => setMiniPos((pos) => clampMiniPosition(pos, rootRef.current));
    keepOnScreen();
    window.addEventListener("resize", keepOnScreen);
    return () => window.removeEventListener("resize", keepOnScreen);
  }, [mini]);

  const startMiniDrag = (e) => {
    if (e.target.closest("button")) return;
    miniDragRef.current = { x: e.clientX, y: e.clientY, ...miniPos };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveMiniDrag = (e) => {
    const drag = miniDragRef.current;
    if (!drag) return;
    setMiniPos(clampMiniPosition({ right: drag.right - (e.clientX - drag.x), bottom: drag.bottom - (e.clientY - drag.y) }, rootRef.current));
  };
  const endMiniDrag = () => {
    miniDragRef.current = null;
  };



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
  //
  // The "left" report is delayed and cancellable rather than fired straight
  // from the cleanup, because React 18 StrictMode's dev-only mount -> cleanup
  // -> mount cycle would otherwise send true, then false, then true again as
  // three independent fire-and-forget PATCHes racing each other — whichever
  // the server happens to process last wins, so the false write frequently
  // landed last and stuck the flag at "not in call" even though this side
  // never actually left. Cancelling the pending false report when the very
  // next mount fires (i.e. within presenceLeaveMs) makes the pair a no-op, so
  // only a genuine unmount (Leave/back/End Meeting, which has nothing left to
  // remount and cancel it) actually reports "left".
  useEffect(() => {
    clearTimeout(presenceLeaveTimerRef.current);
    onPresenceChange?.(true);
    return () => {
      presenceLeaveTimerRef.current = setTimeout(() => onPresenceChange?.(false), PRESENCE_LEAVE_DEBOUNCE_MS);
    };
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
    call.broadcastData({ type: "AI_SCRIBE_OPENED" });
  };

  const closeScribe = () => {
    setScribeOpen(false);
    scribeCloseTimeoutRef.current = setTimeout(() => setScribeMounted(false), 300);
  };

  useEffect(() => {
    if (scribeConsent !== "accepted") {
      if (scribeStarted) {
        setScribeStarted(false);
        // Consent withdrawn: nothing more is uploaded (and the backend
        // deletes what already was).
        scribeRecording.stop({ discard: true }).catch(() => {});
        clearScribeUploads(appointmentId);
      }
      if (scribeOpen) {
        closeScribe();
      }
    }
  }, [scribeConsent, scribeStarted, scribeOpen, scribeRecording, appointmentId]);


  // Doctor's "End Meeting": stops the AI Scribe recording (if any) first,
  // which queues its last segment for upload, then tells WaitingRoom whether
  // anything was recorded; it waits for the uploads and starts transcription
  // once onEndMeet has flipped the appointment to completed. The LiveKit
  // room itself is torn down by useLiveKitCall's unmount cleanup once
  // callJoined flips false in the parent.
  const handleEnd = async () => {
    setEnding(true);
    try {
      const scribeRecorded = isDoctor && scribeStarted ? await scribeRecording.stop() : false;
      onEnd({ scribeRecorded });
    } finally {
      setEnding(false);
    }
  };

  const unreadCount = chatOpen ? 0 : Math.max(0, messages.length - seenCount);
  const elapsed = startedAt ? now - new Date(startedAt).getTime() : 0;

  // Time left in the booked slot, then how far over it the session is running.
  // Running over is allowed (at the doctor's discretion, no extra charge); the
  // doctor is only warned when another patient is booked right after.
  const bookedEnd =
    scheduleDate && scheduleTime ? getMeetingWindow(scheduleDate, scheduleTime, durationMinutes || 30).end.getTime() : null;
  const msLeft = bookedEnd != null ? bookedEnd - now : null;
  const nextStart = nextAppointmentStart ? new Date(nextAppointmentStart).getTime() : null;

  // The 2/3 mark of the booked time (both sides compute it from the same
  // schedule, so they see the toast together). Shown once per appointment —
  // remembered for this browser tab, so a reload doesn't repeat it.
  const twoThirdsAt = bookedEnd != null ? bookedEnd - ((durationMinutes || 30) * 60_000) / 3 : null;
  const pastTwoThirds = twoThirdsAt != null && now >= twoThirdsAt;
  const showOverrunWarning =
    isDoctor && nextStart != null && msLeft != null && msLeft <= overrunWarningMinutes * 60_000;
  const noShowReady =
    isDoctor && !patientJoined && !otherInCall && noShowAvailableAt && now >= new Date(noShowAvailableAt).getTime();

  const confirmAndEnd = async () => {
    setConfirmEnd(false);
    if (noShowReady && onMarkNoShow) {
      onMarkNoShow();
      return;
    }
    await handleEnd();
  };
  useEffect(() => {
    if (!pastTwoThirds || endingSoonShown.current || bookedEnd == null) return undefined;
    endingSoonShown.current = true;
    const key = `t2d-ending-soon-${appointmentId}`;
    try {
      if (sessionStorage.getItem(key)) return undefined;
      sessionStorage.setItem(key, "1");
    } catch {
      // storage blocked: show it anyway
    }
    const left = bookedEnd - Date.now();
    if (left <= 0) return undefined; // joined after the booked time: nothing to warn about
    const minutes = Math.max(1, Math.ceil(left / 60_000));
    // mount hidden, then fade in on the next frame; fade out; unmount
    let finished = false;
    const timers = [
      setTimeout(() => setEndingSoon({ minutes, visible: false }), 0),
      setTimeout(() => setEndingSoon({ minutes, visible: true }), 40),
      setTimeout(() => setEndingSoon((t) => t && { ...t, visible: false }), 40 + ENDING_SOON_SHOW_MS),
      setTimeout(() => {
        setEndingSoon(null);
        finished = true;
      }, 40 + ENDING_SOON_SHOW_MS + ENDING_SOON_FADE_MS),
    ];
    return () => {
      timers.forEach(clearTimeout);
      // Cut short (the call screen closed, or React re-ran the effect):
      // it wasn't really seen, so let it show next time.
      if (!finished) {
        endingSoonShown.current = false;
        try {
          sessionStorage.removeItem(key);
        } catch {
          // storage blocked
        }
      }
    };
  }, [pastTwoThirds, bookedEnd, appointmentId]);

  const dockMounted = chatMounted || scribeMounted;
  const dockVisible = chatOpen || scribeOpen;
  const stacked = chatMounted && scribeMounted;

  return (
    // One element at both sizes, so the video and audio carry on untouched when
    // the call shrinks to the floating panel or grows back.
    <div
      ref={rootRef}
      {...(mini
        ? {
            role: "region",
            "aria-label": `Call with ${otherName}`,
            style: { right: miniPos.right, bottom: miniPos.bottom },
            onPointerDown: startMiniDrag,
            onPointerMove: moveMiniDrag,
            onPointerUp: endMiniDrag,
            onPointerCancel: endMiniDrag,
          }
        : {})}
      className={
        mini
          ? "fixed z-40 flex h-40 w-64 cursor-move touch-none select-none flex-col overflow-hidden rounded-2xl bg-slate-900 text-white shadow-2xl sm:h-48 sm:w-80"
          : "fixed inset-0 z-50 flex flex-col bg-slate-900 text-white"
      }
    >
      <EndingSoonToast toast={endingSoon} />
      <div className={mini ? "hidden" : "flex items-center justify-between px-4 py-3 sm:px-6"}>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Minimize call"
            title="Minimize call"
            className="flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white/20"
            style={{ background: "rgba(255,255,255,0.12)" }}
          >
            <Minimize2 size={18} />
          </button>
          {call.status === "joined" && call.reconnecting ? (
            <span className="flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-xs font-medium text-amber-200">
              <Loader2 size={12} className="animate-spin" />
              Reconnecting…
            </span>
          ) : call.status === "joined" ? (
            <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Connected
            </span>
          ) : call.status === "error" ? (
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
          {call.audioBlocked && (
            <button
              type="button"
              onClick={call.retryAudio}
              className="flex items-center gap-1.5 rounded-full bg-amber-500/90 px-3 py-1 text-xs font-semibold"
            >
              <AlertTriangle size={12} />
              Click to enable audio
            </button>
          )}
        </div>
        <span className="text-right font-mono text-sm">
          {formatElapsed(elapsed)}
          {msLeft != null && (
            <span className={`block text-[0.6875rem] ${msLeft < 0 ? "text-red-300" : "text-white/60"}`}>
              {msLeft >= 0
                ? `${Math.ceil(msLeft / 60_000)} min left`
                : `Over by ${Math.floor(-msLeft / 60_000)} min`}
            </span>
          )}
        </span>
      </div>

      {!mini && showOverrunWarning && (
        <div
          role="status"
          className="mx-4 rounded-xl bg-amber-500/90 px-4 py-2 text-center text-xs font-semibold sm:mx-6 sm:text-sm"
        >
          Your next consultation starts at{" "}
          {new Date(nextStart).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Please wrap up; if more
          time is needed, suggest a follow-up booking.
        </div>
      )}

      {!mini && isDoctor && endError && (
        <div role="alert" className="mx-4 mt-2 rounded-xl bg-red-500/90 px-4 py-2 text-center text-xs font-semibold sm:mx-6 sm:text-sm">
          {endError}
        </div>
      )}

      {!mini && call.status === "joined" && call.reconnecting && (
        <div
          role="status"
          className="mx-4 flex items-center justify-center gap-2 rounded-xl bg-amber-500/90 px-4 py-2 text-center text-xs font-semibold sm:mx-6 sm:text-sm"
        >
          <Loader2 size={14} className="shrink-0 animate-spin" />
          Your connection dropped — reconnecting. The call will resume on its own.
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div className={mini ? "flex min-w-0 flex-1" : "flex flex-1 flex-col gap-3 p-4 sm:flex-row sm:p-6"}>
          {call.status === "error" ? (
            <div className={`flex flex-1 flex-col items-center justify-center bg-white/5 text-center ${mini ? "gap-1.5 p-2 pb-10" : "gap-3 rounded-2xl p-6"}`}>
              <AlertTriangle size={mini ? 18 : 28} className="text-red-400" />
              <p className={mini ? "line-clamp-2 text-xs text-white/80" : "max-w-sm text-sm text-white/80"}>{call.error}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={call.retry}
                  className={`rounded-lg font-semibold ${mini ? "px-3 py-1 text-xs" : "px-4 py-2 text-sm"}`}
                  style={{ background: Colors.teal }}
                >
                  Try again
                </button>
                {!mini && (
                  <button
                    type="button"
                    onClick={onBack}
                    className="rounded-lg px-4 py-2 text-sm font-semibold"
                    style={{ background: "rgba(255,255,255,0.12)" }}
                  >
                    Minimize
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <PresenceTile
                name={otherName}
                present={otherInCall}
                online={otherOnline}
                track={call.remoteCameraOff ? null : call.remoteVideoTrack}
                micOff={call.remoteMicOff}
                photoUrl={otherPhoto}
                signal={call.remoteSignal}
                speaking={call.remoteSpeaking && !call.remoteMicOff}
                compact={mini}
              />
              <div className={mini ? "hidden" : "contents"}>
                <LiveKitVideoTile
                  name={`${myName} (You)`}
                  track={call.cameraOn ? call.localVideoTrack : null}
                  micOff={!call.micOn}
                  photoUrl={myPhoto}
                  signal={call.status === "joined" ? call.localSignal : null}
                  speaking={call.localSpeaking}
                />
              </div>
            </>
          )}
        </div>

        {dockMounted && (
          <div
            className={`fixed inset-0 z-10 flex-col overflow-hidden bg-white transition-all duration-300 ease-out sm:static sm:w-80 sm:shrink-0 sm:rounded-l-2xl sm:border-l ${mini ? "hidden" : "flex"} ${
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
                  otherIsBetaTester={otherIsBetaTester}
                  otherOnline={otherOnline}
                  messages={messages}
                  currentUserId={currentUserId}
                  onSendMessage={onSendMessage}
                  onSendAttachment={onSendAttachment}
                  threadId={threadId}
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

      {call.remoteAudioTrack && <RemoteAudioTrack track={call.remoteAudioTrack} />}

      {mini && (
        <div
          className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-2.5 pb-2 pt-5"
          style={{ background: "linear-gradient(to top, rgba(0,0,0,0.75), transparent)" }}
        >
          <span className="flex min-w-0 items-center gap-1.5 text-xs">
            {call.status === "joined" && call.reconnecting ? (
              <>
                <Loader2 size={12} className="shrink-0 animate-spin text-amber-300" />
                <span className="truncate text-amber-200">Reconnecting…</span>
              </>
            ) : (
              <span className={`font-mono ${showOverrunWarning || (msLeft != null && msLeft < 0) ? "text-amber-300" : ""}`}>
                {formatElapsed(elapsed)}
              </span>
            )}
            {isDoctor && scribeStarted && scribeRecording.recording && (
              <span
                aria-label="AI Scribe is recording"
                title="AI Scribe is recording"
                className="h-2 w-2 shrink-0 animate-pulse rounded-full"
                style={{ background: Colors.danger }}
              />
            )}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={call.toggleMic}
              disabled={call.micBusy}
              aria-label={call.micOn ? "Mute microphone" : "Unmute microphone"}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition ${call.micBusy ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
              style={{ background: call.micOn ? "rgba(255,255,255,0.18)" : Colors.danger }}
            >
              {call.micOn ? <Mic size={15} /> : <MicOff size={15} />}
            </button>
            <button
              type="button"
              onClick={call.toggleCamera}
              disabled={call.cameraBusy}
              aria-label={call.cameraOn ? "Turn camera off" : "Turn camera on"}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition ${call.cameraBusy ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
              style={{ background: call.cameraOn ? "rgba(255,255,255,0.18)" : Colors.danger }}
            >
              {call.cameraOn ? <Video size={15} /> : <VideoOff size={15} />}
            </button>
            <button
              type="button"
              onClick={onExpand}
              aria-label="Expand call"
              title="Expand call"
              className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition"
              style={{ background: Colors.teal }}
            >
              <Maximize2 size={15} />
              {unreadCount > 0 && (
                <span
                  aria-label={`${unreadCount} unread messages`}
                  className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full"
                  style={{ background: Colors.danger }}
                />
              )}
            </button>
          </div>
        </div>
      )}

      {mini && call.audioBlocked && (
        <button
          type="button"
          onClick={call.retryAudio}
          className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-amber-500/90 px-2.5 py-1 text-[0.6875rem] font-semibold"
        >
          <AlertTriangle size={11} />
          Enable audio
        </button>
      )}

      <div className={mini ? "hidden" : "flex items-center justify-center gap-3 px-4 pb-8 pt-2 sm:px-6"}>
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
              className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold"
              style={{ background: Colors.danger }}
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={call.toggleMic}
          disabled={call.micBusy}
          aria-label={call.micOn ? "Mute microphone" : "Unmute microphone"}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition cursor-pointer ${
            call.micBusy ? "opacity-60 cursor-not-allowed" : ""
          }`}
          style={{ background: call.micOn ? "rgba(255,255,255,0.12)" : Colors.danger }}
        >
          {call.micOn ? <Mic size={20} /> : <MicOff size={20} />}
        </button>

        <button
          type="button"
          onClick={call.toggleCamera}
          disabled={call.cameraBusy}
          aria-label={call.cameraOn ? "Turn camera off" : "Turn camera on"}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition cursor-pointer ${
            call.cameraBusy ? "opacity-60 cursor-not-allowed" : ""
          }`}
          style={{ background: call.cameraOn ? "rgba(255,255,255,0.12)" : Colors.danger }}
        >
          {call.cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
        </button>

        {isDoctor && (() => {
          // AI Scribe is a doctor-side note-taking aid — it stays available
          // to the doctor throughout the call. Recording keeps running in
          // the background once started, even with the dock closed (see
          // useScribeRecording/scribeStarted) — this dot is the only cue
          // that it's still going when the panel itself isn't visible to
          // show the REC badge.
          const stillRecording = scribeStarted && !scribeOpen && scribeRecording.recording;
          const aiDisabled = scribeConsent !== "accepted";
          const title = (scribeConsent === "declined")
            ? "Patient declined AI Scribe"
            : (scribeConsent === "not_requested")
            ? "Waiting for patient consent"
            : scribeOpen
            ? "Close AI scribe"
            : stillRecording
            ? "AI scribe is still recording — open to view or pause"
            : "Open AI scribe";
          return (
            <button
              type="button"
              disabled={aiDisabled}
              onClick={() => (scribeOpen ? closeScribe() : openScribe())}
              aria-label={title}
              title={title}
              className={`relative flex h-12 w-12 items-center justify-center rounded-full transition ${aiDisabled ? "cursor-not-allowed opacity-40" : ""}`}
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

        {/* Only the doctor can end the meeting. The patient has no leave
            button: they stay in the call until the doctor ends it (minimizing
            above still takes them to the chat without hanging up). */}
        {isDoctor && (
          <button
            type="button"
            onClick={() => setConfirmEnd(true)}
            disabled={ending}
            className="flex h-12 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-60"
            style={{ background: Colors.danger }}
          >
            {ending ? <Loader2 size={18} className="animate-spin" /> : <PhoneOff size={18} />}
            {ending ? "Ending…" : "End Meeting"}
          </button>
        )}
      </div>

      {confirmEnd && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-6 text-slate-800 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900">
              {noShowReady ? "Record a patient no-show?" : "End the consultation?"}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {noShowReady
                ? `${otherName} never joined. Ending now records a no-show: the fee isn't refunded unless an admin approves the patient's appeal.`
                : !patientJoined && !otherInCall
                ? `${otherName} hasn't joined yet. You can only end the call once they join, or record a no-show after the grace period.`
                : "This ends the call for both of you and marks the consultation completed."}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmEnd(false)}
                className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Keep Going
              </button>
              <button
                type="button"
                onClick={confirmAndEnd}
                className="rounded-full px-4 py-2 text-sm font-semibold text-white"
                style={{ background: Colors.danger }}
              >
                {noShowReady ? "Record No-Show" : "End Meeting"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real-time notice modal when doctor opens AI Scribe */}
      {!isDoctor && call.remoteScribeNotice && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 text-slate-800 shadow-2xl animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600">
                <Captions size={22} />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900">AI Scribe Activated</h3>
                <p className="text-xs text-slate-500">Live Consultation Note-Taking</p>
              </div>
            </div>
            <p className="mt-3.5 text-xs sm:text-sm leading-relaxed text-slate-600">
              <strong>{otherName}</strong> has opened AI Scribe to assist in capturing and drafting clinical notes for this consultation. All notes will be reviewed, edited, and verified by your physician.
            </p>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={call.dismissRemoteScribeNotice}
                className="rounded-full bg-teal-600 px-5 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 cursor-pointer"
              >
                Understood
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

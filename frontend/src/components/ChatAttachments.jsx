import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, FileText, FolderOpen, Image as ImageIcon, Link2, Paperclip, Send, X } from "lucide-react";
import { resolveMediaUrl } from "../api/axios";
import { useQuery } from "@tanstack/react-query";
import { getSharedItems } from "../api/chatHandler";
import { CHAT_ATTACH_EXTENSIONS, chatFileError, formatBytes } from "../utils/chatFiles";

// Attachments in the room chat (waiting room and in-call): what a message
// shows, the composer with its paperclip, and the Media / Files / Links panel.
// The server checks every upload again (chats/api.py).

const TEAL = "#14b8a6";
const MUTED = "#5c6166";
const DARK = "#1f2731";
const BORDER = "#eef0f2";
const URL_RE = /(https?:\/\/[^\s<>"']+)/g;

// Text with its web addresses turned into links (opened in a new tab).
function Linkified({ text, linkClass }) {
  const parts = String(text).split(URL_RE);
  return parts.map((part, i) => {
    if (i % 2 === 0) return part;
    const url = part.replace(/[.,!?;:)\]}'"]+$/, "");
    const tail = part.slice(url.length);
    return (
      <span key={i}>
        <a href={url} target="_blank" rel="noopener noreferrer" className={`break-all underline ${linkClass}`}>
          {url}
        </a>
        {tail}
      </span>
    );
  });
}

function mediaTop(m) {
  return (m.attachment_type || "").split("/")[0];
}

// One message's content: its attachment (if any) and its text.
export function ChatMessageContent({ m, mine }) {
  const url = resolveMediaUrl(m.attachment_url);
  const top = mediaTop(m);
  const linkClass = mine ? "text-white" : "text-teal-700";
  return (
    <div className="min-w-0">
      {url && top === "image" && (
        <a href={url} target="_blank" rel="noopener noreferrer" className="mb-1 block overflow-hidden rounded-xl" aria-label={`Open ${m.attachment_name}`}>
          <img src={url} alt={m.attachment_name || "Shared photo"} loading="lazy" className="max-h-60 w-full max-w-[16rem] object-cover" />
        </a>
      )}
      {url && top === "video" && (
        <video src={url} controls preload="metadata" className="mb-1 max-h-60 w-full max-w-[16rem] rounded-xl bg-black" />
      )}
      {url && top === "audio" && <audio src={url} controls preload="metadata" className="mb-1 w-56 max-w-full" />}
      {url && !["image", "video", "audio"].includes(top) && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          download={m.attachment_name || true}
          className={`mb-1 flex max-w-[16rem] items-center gap-2 rounded-xl px-2.5 py-2 ${mine ? "bg-white/20" : "bg-white"}`}
        >
          <FileText size={18} className="shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold">{m.attachment_name || "File"}</span>
            <span className="block text-[0.625rem] opacity-80">{formatBytes(m.attachment_size)}</span>
          </span>
          <Download size={14} className="shrink-0" />
        </a>
      )}
      {m.message_text ? (
        <p className="whitespace-pre-wrap break-words">
          <Linkified text={m.message_text} linkClass={linkClass} />
        </p>
      ) : null}
    </div>
  );
}

// The message box: a paperclip to pick a file, the picked file shown as a
// chip above the box, and send. Sends text, or the file with the text as its
// caption. Errors (a refused file, a failed upload) show above the box.
export function ChatComposer({ onSendText, onSendFile, sending, placeholder = "Type a message…" }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  const pick = (picked) => {
    if (!picked) return;
    const problem = chatFileError(picked);
    setError(problem);
    setFile(problem ? null : picked);
  };

  const submit = async (e) => {
    e.preventDefault();
    const value = text.trim();
    if (!file && !value) return;
    setError("");
    setBusy(true);
    try {
      if (file) await onSendFile(file, value);
      else await onSendText(value);
      setText("");
      setFile(null);
    } catch (err) {
      setError(err?.message || "Couldn't send. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const disabled = sending || busy;
  return (
    <form onSubmit={submit} className="border-t px-3 py-2.5" style={{ borderColor: BORDER }}>
      {error && <p className="mb-2 text-xs text-red-500" role="alert">{error}</p>}
      {file && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs" style={{ borderColor: BORDER, color: DARK }}>
          <Paperclip size={14} className="shrink-0" style={{ color: TEAL }} />
          <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
          <span className="shrink-0" style={{ color: MUTED }}>{formatBytes(file.size)}</span>
          <button type="button" onClick={() => setFile(null)} aria-label="Remove attachment" className="flex shrink-0 items-center justify-center rounded-full p-0.5" style={{ color: MUTED }}>
            <X size={14} />
          </button>
        </div>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
          aria-label="Attach a file"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gray-200 disabled:opacity-50"
          style={{ color: TEAL }}
        >
          <Paperclip size={16} />
        </button>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept={CHAT_ATTACH_EXTENSIONS.join(",")}
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={file ? "Add a caption (optional)…" : placeholder}
          className="min-w-0 flex-1 rounded-full border border-gray-200 px-4 py-2 text-sm focus:border-teal-400 focus:outline-none"
          style={{ color: DARK }}
        />
        <button
          type="submit"
          disabled={disabled || (!file && !text.trim())}
          aria-label={file ? "Send attachment" : "Send message"}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-50"
          style={{ background: TEAL }}
        >
          <Send size={16} />
        </button>
      </div>
    </form>
  );
}

// The header button that opens everything shared in the conversation.
export function SharedItemsButton({ onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label="Shared media, files and links"
      title="Shared media, files and links"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-gray-100 disabled:opacity-40"
      style={{ color: MUTED }}
    >
      <FolderOpen size={16} />
    </button>
  );
}

const TABS = [
  { key: "media", label: "Media", Icon: ImageIcon },
  { key: "files", label: "Files", Icon: FileText },
  { key: "links", label: "Links", Icon: Link2 },
];

function formatDay(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// Everything shared in the conversation, newest first, in three tabs. Loads
// when opened; works for archived (read-only) conversations too.
export function SharedItemsPanel({ open, threadId, currentUserId, otherName, onClose }) {
  const [tab, setTab] = useState("media");
  // Fetched fresh every time the panel opens, so anything sent since shows.
  const query = useQuery({
    queryKey: ["chat-shared", threadId],
    queryFn: () => getSharedItems(threadId),
    enabled: Boolean(open && threadId),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });
  const state = { loading: query.isPending, error: query.error?.message || "", data: query.data };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const items = state.data?.[tab] ?? [];
  const who = (senderId) => (senderId === currentUserId ? "You" : otherName || "Them");

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/40 px-4 py-6"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-shared-title"
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl animate-modal-in"
      >
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: BORDER }}>
          <h2 id="t2d-shared-title" className="text-base font-bold" style={{ color: DARK }}>Shared in this chat</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-gray-100" style={{ color: MUTED }}>
            <X size={18} />
          </button>
        </div>
        <div role="tablist" className="flex gap-1 border-b px-3 pt-2" style={{ borderColor: BORDER }}>
          {TABS.map(({ key, label, Icon }) => {
            const active = tab === key;
            const count = state.data?.[key]?.length;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(key)}
                className="relative mb-2 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
                style={{ color: active ? "#0f766e" : MUTED }}
              >
                <Icon size={15} />
                {label}
                {count != null && <span className="text-xs opacity-70">({count})</span>}
                <span aria-hidden="true" className="absolute inset-x-3 -bottom-[9px] h-0.5 rounded-full" style={{ background: active ? TEAL : "transparent" }} />
              </button>
            );
          })}
        </div>
        <div className="min-h-[14rem] flex-1 overflow-y-auto p-4">
          {state.loading ? (
            <p className="py-10 text-center text-sm" style={{ color: MUTED }}>Loading…</p>
          ) : state.error ? (
            <p className="py-10 text-center text-sm text-red-500">{state.error}</p>
          ) : items.length === 0 ? (
            <p className="py-10 text-center text-sm" style={{ color: MUTED }}>
              {tab === "media" ? "No photos, videos or audio shared yet." : tab === "files" ? "No files shared yet." : "No links shared yet."}
            </p>
          ) : tab === "media" ? (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {items.map((m) => {
                const url = resolveMediaUrl(m.attachment_url);
                const top = mediaTop(m);
                return (
                  <li key={m.id}>
                    <a href={url} target="_blank" rel="noopener noreferrer" title={`${m.attachment_name} · ${who(m.sender_id)} · ${formatDay(m.sent_at)}`} className="block aspect-square overflow-hidden rounded-lg bg-gray-100">
                      {top === "image" ? (
                        <img src={url} alt={m.attachment_name || "Shared photo"} loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full w-full flex-col items-center justify-center gap-1 px-1 text-center text-[0.625rem]" style={{ color: MUTED }}>
                          <ImageIcon size={18} />
                          <span className="line-clamp-2 break-all">{m.attachment_name}</span>
                        </span>
                      )}
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : tab === "files" ? (
            <ul className="space-y-2">
              {items.map((m) => (
                <li key={m.id}>
                  <a href={resolveMediaUrl(m.attachment_url)} target="_blank" rel="noopener noreferrer" download={m.attachment_name || true} className="flex items-center gap-3 rounded-xl border px-3 py-2.5" style={{ borderColor: BORDER, color: DARK }}>
                    <FileText size={18} className="shrink-0" style={{ color: TEAL }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{m.attachment_name}</span>
                      <span className="block text-xs" style={{ color: MUTED }}>{formatBytes(m.attachment_size)} · {who(m.sender_id)} · {formatDay(m.sent_at)}</span>
                    </span>
                    <Download size={16} className="shrink-0" style={{ color: MUTED }} />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="space-y-2">
              {items.map((l, i) => (
                <li key={`${l.message_id}-${i}`}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border px-3 py-2.5" style={{ borderColor: BORDER, color: DARK }}>
                    <Link2 size={18} className="shrink-0" style={{ color: TEAL }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-teal-700">{l.url}</span>
                      <span className="block text-xs" style={{ color: MUTED }}>{who(l.sender_id)} · {formatDay(l.sent_at)}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

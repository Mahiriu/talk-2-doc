import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Download, FileText, FolderOpen, Image as ImageIcon, Link2, Music, Paperclip, Send, Video, X } from "lucide-react";
import { resolveMediaUrl } from "../api/axios";
import { useQuery } from "@tanstack/react-query";
import { getSharedItems } from "../api/chatHandler";
import { CHAT_ATTACH_EXTENSIONS, MAX_PENDING_FILES, chatFileError, formatBytes } from "../utils/chatFiles";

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
  const gap = m.message_text ? "mb-1" : "";
  return (
    <div className="min-w-0">
      {url && top === "image" && (
        <a href={url} target="_blank" rel="noopener noreferrer" className={`${gap} block overflow-hidden rounded-2xl`} aria-label={`Open ${m.attachment_name}`}>
          <img src={url} alt={m.attachment_name || "Shared photo"} loading="lazy" className="block max-h-60 w-full max-w-[16rem] object-cover" />
        </a>
      )}
      {url && top === "video" && (
        <video src={url} controls preload="metadata" className={`${gap} block max-h-60 w-full max-w-[16rem] rounded-2xl bg-black`} />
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

let pendingSeq = 0;

// One file waiting to be sent: a small preview (the picture or video itself,
// or an icon for other files). Clicking it selects or unselects it; the x
// removes it.
function PendingTile({ item, onToggle, onRemove, disabled }) {
  const { file } = item;
  const top = (file.type || "").split("/")[0];
  const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".") + 1).toUpperCase() : "FILE";
  const Icon = top === "video" ? Video : top === "audio" ? Music : FileText;
  return (
    <li className="relative w-[4.75rem] shrink-0">
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        aria-pressed={item.selected}
        aria-label={`${item.selected ? "Unselect" : "Select"} ${file.name}`}
        title={`${file.name} · ${formatBytes(file.size)}`}
        className={`relative block h-[4.75rem] w-[4.75rem] overflow-hidden rounded-xl border-2 transition ${
          item.selected ? "border-teal-500" : "border-transparent opacity-50 grayscale"
        }`}
        style={{ background: "#f3f4f6" }}
      >
        {top === "image" ? (
          <img src={item.preview} alt="" className="h-full w-full object-cover" />
        ) : top === "video" ? (
          <video src={item.preview} muted preload="metadata" className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-1" style={{ color: TEAL }}>
            <Icon size={22} />
            <span className="text-[0.625rem] font-semibold" style={{ color: MUTED }}>{ext}</span>
          </span>
        )}
        <span
          aria-hidden="true"
          className={`absolute left-1 top-1 flex h-4 w-4 items-center justify-center rounded-full border ${
            item.selected ? "border-teal-500 bg-teal-500 text-white" : "border-gray-400 bg-white"
          }`}
        >
          {item.selected && <Check size={11} strokeWidth={3} />}
        </span>
      </button>
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label={`Remove ${file.name}`}
        className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white shadow"
        style={{ color: MUTED }}
      >
        <X size={12} />
      </button>
      <span className="mt-0.5 block truncate text-center text-[0.625rem]" style={{ color: MUTED }}>{file.name}</span>
    </li>
  );
}

// The message box: a paperclip to pick one or more files, which wait above
// the box as small previews. Each can be selected or unselected; send posts
// the text, or every selected file (the text goes with the first as its
// caption). Unselected files stay for later. Errors show above the box.
export function ChatComposer({ onSendText, onSendFile, sending, placeholder = "Type a message…" }) {
  const [text, setText] = useState("");
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  // Preview links still open, freed when the chat box goes away.
  const previewsRef = useRef(new Set());

  useEffect(() => {
    const previews = previewsRef.current;
    return () => previews.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const drop = (ids) =>
    setItems((list) =>
      list.filter((it) => {
        if (!ids.includes(it.id)) return true;
        URL.revokeObjectURL(it.preview);
        previewsRef.current.delete(it.preview);
        return false;
      })
    );

  const pick = (fileList) => {
    const picked = Array.from(fileList || []);
    if (!picked.length) return;
    const problems = [];
    const fresh = [];
    for (const f of picked) {
      const problem = chatFileError(f);
      if (problem) problems.push(`${f.name}: ${problem}`);
      else if (items.length + fresh.length >= MAX_PENDING_FILES) problems.push(`${f.name}: up to ${MAX_PENDING_FILES} files at a time.`);
      else {
        const preview = URL.createObjectURL(f);
        previewsRef.current.add(preview);
        fresh.push({ id: ++pendingSeq, file: f, selected: true, preview });
      }
    }
    setError(problems.join(" "));
    if (fresh.length) setItems((list) => [...list, ...fresh]);
  };

  const selected = items.filter((it) => it.selected);
  const anySelected = selected.length > 0;
  const setAll = (value) => setItems((list) => list.map((it) => ({ ...it, selected: value })));
  const toggle = (id) => setItems((list) => list.map((it) => (it.id === id ? { ...it, selected: !it.selected } : it)));

  const submit = async (e) => {
    e.preventDefault();
    const value = text.trim();
    if (!anySelected && !value) return;
    setError("");
    setBusy(true);
    try {
      if (anySelected) {
        // One at a time, in the order picked; each leaves the tray once sent.
        let caption = value;
        for (const it of selected) {
          await onSendFile(it.file, caption);
          if (caption) setText("");
          caption = "";
          drop([it.id]);
        }
      } else {
        await onSendText(value);
        setText("");
      }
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
      {items.length > 0 && (
        <div className="mb-2">
          <div className="mb-1 flex items-center justify-between gap-2 text-xs" style={{ color: MUTED }}>
            <span>
              {selected.length} of {items.length} selected
            </span>
            <button type="button" onClick={() => setAll(!anySelected)} disabled={disabled} className="font-semibold text-teal-700 hover:underline">
              {anySelected ? "Unselect all" : "Select all"}
            </button>
          </div>
          <ul className="t2d-scroll flex gap-2.5 overflow-x-auto pb-1.5 pr-2 pt-2">
            {items.map((it) => (
              <PendingTile key={it.id} item={it} disabled={disabled} onToggle={() => toggle(it.id)} onRemove={() => drop([it.id])} />
            ))}
          </ul>
        </div>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || items.length >= MAX_PENDING_FILES}
          aria-label="Attach files"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gray-200 disabled:opacity-50"
          style={{ color: TEAL }}
        >
          <Paperclip size={16} />
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          accept={CHAT_ATTACH_EXTENSIONS.join(",")}
          onChange={(e) => {
            pick(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={anySelected ? "Add a caption (optional)…" : placeholder}
          className="min-w-0 flex-1 rounded-full border border-gray-200 px-4 py-2 text-sm focus:border-teal-400 focus:outline-none"
          style={{ color: DARK }}
        />
        <button
          type="submit"
          disabled={disabled || (!anySelected && !text.trim())}
          aria-label={anySelected ? `Send ${selected.length} ${selected.length === 1 ? "attachment" : "attachments"}` : "Send message"}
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
  const who = (item) => ((item.is_mine ?? Number(item.sender_id) === Number(currentUserId)) ? "You" : otherName || "Them");

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/40 sm:px-4 sm:py-6"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-shared-title"
        // One fixed size whatever the tab holds: the whole screen on phones,
        // a 36rem-tall window otherwise. Only the list inside scrolls.
        className="flex h-dvh w-full flex-col overflow-hidden bg-white shadow-xl animate-modal-in sm:h-[min(36rem,calc(100dvh-3rem))] sm:max-w-lg sm:rounded-2xl"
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
        <div className="t2d-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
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
                    <a href={url} target="_blank" rel="noopener noreferrer" title={`${m.attachment_name} · ${who(m)} · ${formatDay(m.sent_at)}`} className="block aspect-square overflow-hidden rounded-lg bg-gray-100">
                      {top === "image" ? (
                        <img src={url} alt={m.attachment_name || "Shared photo"} loading="lazy" className="h-full w-full object-cover" />
                      ) : top === "video" ? (
                        <span className="relative block h-full w-full">
                          <video src={url} muted preload="metadata" className="h-full w-full object-cover" />
                          <span className="absolute inset-0 flex items-center justify-center">
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white">
                              <Video size={16} />
                            </span>
                          </span>
                        </span>
                      ) : (
                        <span className="flex h-full w-full flex-col items-center justify-center gap-1 px-1 text-center text-[0.625rem]" style={{ color: MUTED }}>
                          <Music size={18} />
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
                      <span className="block text-xs" style={{ color: MUTED }}>{formatBytes(m.attachment_size)} · {who(m)} · {formatDay(m.sent_at)}</span>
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
                      <span className="block text-xs" style={{ color: MUTED }}>{who(l)} · {formatDay(l.sent_at)}</span>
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

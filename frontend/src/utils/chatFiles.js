// What can be sent in the room chat, checked in the browser before uploading
// (the server checks again — chats/api.py ATTACHMENT_EXTENSIONS / 15 MB).

export const CHAT_ATTACH_EXTENSIONS = [
  ".jpg", ".jpeg", ".png", ".gif", ".webp",
  ".mp4", ".webm", ".mov",
  ".mp3", ".m4a", ".wav", ".ogg",
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
  ".txt", ".csv", ".rtf", ".odt",
];
const MAX_BYTES = 15 * 1024 * 1024;

export function chatFileError(file) {
  const name = (file?.name || "").toLowerCase();
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")) : "";
  if (!CHAT_ATTACH_EXTENSIONS.includes(ext)) return "This file type can't be sent. Send a photo, video, audio clip, PDF, or an Office or text document.";
  if (file.size > MAX_BYTES) return "Files can be up to 15 MB.";
  if (file.size === 0) return "This file is empty.";
  return "";
}

// Up to this many files wait in the chat box at once.
export const MAX_PENDING_FILES = 10;

// A photo or video with no caption is shown on its own, without the
// colored message bubble around it.
export function isBareMedia(m) {
  const top = (m?.attachment_type || "").split("/")[0];
  return Boolean(m?.attachment_url) && (top === "image" || top === "video") && !m?.message_text;
}

export function formatBytes(n) {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

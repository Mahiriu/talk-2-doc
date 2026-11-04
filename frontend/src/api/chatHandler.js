import api from "./axios";
import { extractError } from "./extractError";
import { announceNotificationsChanged } from "./notificationHandler";

// POST get-or-create a conversation thread with another user (must share an
// appointment). Returns { id, other_participant, created_at }.
export const openThread = async (recipientId) => {
  try {
    const { data } = await api.post("/chats/threads", { recipient_id: recipientId });
    return data;
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// GET messages in a thread (paginated, newest first) — unwrapped + reversed
// so callers get plain chronological (oldest-first) array.
export const listMessages = async (threadId) => {
  try {
    const { data } = await api.get(`/chats/threads/${threadId}/messages`);
    return (data.items ?? []).slice().reverse();
  } catch (error) {
    throw new Error(extractError(error));
  }
};

// POST send a message in a thread. `senderId` is who this page thinks is
// signed in: the server refuses the message (409) if the session is actually
// another account's, instead of saving it under that person's name.
export const sendMessage = async (threadId, messageText, senderId) => {
  try {
    const { data } = await api.post(`/chats/threads/${threadId}/messages`, { message_text: messageText, sender_id: senderId ?? null });
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST send a file (photo, video, audio clip or document) in a thread, with an
// optional caption. Multipart; the server checks type and size again.
export const sendAttachment = async (threadId, file, messageText = "", senderId = null) => {
  try {
    const body = new FormData();
    body.append("file", file);
    body.append("message_text", messageText);
    if (senderId != null) body.append("sender_id", String(senderId));
    const { data } = await api.post(`/chats/threads/${threadId}/attachments`, body, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// GET everything shared in a thread, newest first: { media, files, links }.
export const getSharedItems = async (threadId) => {
  try {
    const { data } = await api.get(`/chats/threads/${threadId}/shared`);
    return data;
  } catch (error) {
    throw new Error(extractError(error), { cause: error });
  }
};

// POST mark a thread's new-message notifications as read (for the logged-in
// user) — call this once the thread's messages have actually been viewed.
export const markThreadRead = async (threadId) => {
  try {
    await api.post(`/chats/threads/${threadId}/read`);
    announceNotificationsChanged();
  } catch (error) {
    throw new Error(extractError(error));
  }
};

import { uploadScribePart } from "../api/telehealthHandler";

// AI Scribe call-audio segments waiting for, or in, upload — kept at module
// scope (not in CallStub) so an upload started during the call still finishes,
// and is still known about, after the call view unmounts (going back to the
// waiting room, a rejoin). Keyed by appointment id.
const inFlight = new Map(); // id -> Set<Promise>
const failed = new Map(); // id -> Map<"session:index", part>
// Bumped by clearScribeUploads, so uploads queued before it give up.
const generation = new Map(); // id -> number

const RETRY_DELAYS_MS = [2000, 5000, 15000];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const key = (part) => `${part.session}:${part.index}`;

async function uploadWithRetries(appointmentId, part, gen) {
  for (let attempt = 0; ; attempt += 1) {
    if ((generation.get(appointmentId) || 0) !== gen) return false;
    try {
      await uploadScribePart(appointmentId, part);
      failed.get(appointmentId)?.delete(key(part));
      return true;
    } catch {
      if (attempt >= RETRY_DELAYS_MS.length) {
        if ((generation.get(appointmentId) || 0) !== gen) return false;
        if (!failed.has(appointmentId)) failed.set(appointmentId, new Map());
        failed.get(appointmentId).set(key(part), part);
        return false;
      }
      await wait(RETRY_DELAYS_MS[attempt]);
    }
  }
}

// Uploads one finished segment ({ session, index, blob }) in the background.
export function queueScribePart(appointmentId, part) {
  if (!appointmentId || !part?.blob?.size) return;
  if (!inFlight.has(appointmentId)) inFlight.set(appointmentId, new Set());
  const set = inFlight.get(appointmentId);
  const gen = generation.get(appointmentId) || 0;
  const promise = uploadWithRetries(appointmentId, part, gen).finally(() => set.delete(promise));
  set.add(promise);
}

// Waits for every queued upload, then tries the ones that failed once more.
// Resolves the number of segments that still couldn't be uploaded.
export async function settleScribeUploads(appointmentId) {
  const set = inFlight.get(appointmentId);
  while (set && set.size) {
    await Promise.allSettled([...set]);
  }
  const stillFailed = [...(failed.get(appointmentId)?.values() || [])];
  for (const part of stillFailed) {
    try {
      await uploadScribePart(appointmentId, part);
      failed.get(appointmentId)?.delete(key(part));
    } catch {
      // left in `failed` for the next Try again
    }
  }
  return failed.get(appointmentId)?.size || 0;
}

// Forgets everything for this appointment (consent withdrawn, a new meeting,
// or the notes are drafted and the audio is no longer needed).
export function clearScribeUploads(appointmentId) {
  generation.set(appointmentId, (generation.get(appointmentId) || 0) + 1);
  inFlight.delete(appointmentId);
  failed.delete(appointmentId);
}

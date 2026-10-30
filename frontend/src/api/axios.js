// src/api/axios.js
// ---------------------------------------------------------------------------
// One configured Axios instance for the whole app.
// Import this everywhere instead of calling axios.get("http://...") directly,
// so the base URL and the auth token are handled in ONE place.
//
//   import api from "../api/axios";
//   const res = await api.post("/accounts/login", { email, password });
// ---------------------------------------------------------------------------

import axios from "axios";
import { setLogoutReason, loginPathFor } from "../utils/logoutReason";

// Your Django backend's address. The "/api" is included here so every call
// you write is just the part after it, e.g. api.post("/accounts/login").
// Set VITE_API_URL in .env (or the Render dashboard) to point at a deployed
// backend; falls back to the local dev server when it's unset.
const BACKEND_ORIGIN = import.meta.env.VITE_API_URL || "http://localhost:8000";

const api = axios.create({
  baseURL: `${BACKEND_ORIGIN}/api`,
});

// Media (uploaded images) is served from the Django host root, e.g.
// /media/profile_pictures/xyz.jpg — NOT under /api like every other call
// in this file, so it needs its own resolver instead of the `api` baseURL.
export function resolveMediaUrl(path) {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  const origin = (BACKEND_ORIGIN || "").replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${origin}${cleanPath}`;
}

// When a signed storage link stops working (ms since epoch), or null for a
// link that isn't signed, such as a local /media/ path.
export function signedUrlExpiry(url) {
  try {
    const params = new URL(url).searchParams;
    const signedAt = params.get("X-Amz-Date")?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
    const lifetime = Number(params.get("X-Amz-Expires"));
    if (signedAt && lifetime) {
      const [, y, mo, d, h, mi, s] = signedAt.map(Number);
      return Date.UTC(y, mo - 1, d, h, mi, s) + lifetime * 1000;
    }
    const expires = Number(params.get("Expires"));
    return expires ? expires * 1000 : null;
  } catch {
    return null;
  }
}

// Private storage signs a new link for the same file on every API response. A
// page that polls would reload the image each time, so this keeps using the
// first link for a file until it's about to expire.
const keptMediaUrls = new Map();
const MEDIA_URL_RENEW_MS = 5 * 60_000;

export function stableMediaUrl(path) {
  const url = resolveMediaUrl(path);
  if (!url || signedUrlExpiry(url) == null) return url;
  const file = url.split("?")[0];
  const kept = keptMediaUrls.get(file);
  if (kept && signedUrlExpiry(kept) - Date.now() > MEDIA_URL_RENEW_MS) return kept;
  keptMediaUrls.set(file, url);
  return url;
}

// ---------------------------------------------------------------------------
// REQUEST interceptor: runs right BEFORE every request leaves the browser.
// It grabs the saved access token and attaches it as an Authorization header,
// which is what your protected endpoints require. Without this you get 401s.
// ---------------------------------------------------------------------------
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("access");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// One refresh at a time. Several requests usually fail together when the
// access token runs out (the room, notifications and presence all poll), and
// each used to start its own refresh; now they all wait for the same one.
let refreshInFlight = null;
function refreshAccessToken(refresh) {
  if (!refreshInFlight) {
    // NOTE: we use plain `axios` here, not `api`, on purpose.
    // Using `api` would re-attach the EXPIRED token and could loop.
    refreshInFlight = axios
      .post(`${BACKEND_ORIGIN}/api/token/refresh`, { refresh })
      .then((res) => {
        // The refresh token is rotated too (ROTATE_REFRESH_TOKENS), so an
        // active session keeps extending instead of ending a fixed time
        // after log in.
        localStorage.setItem("access", res.data.access);
        if (res.data.refresh) localStorage.setItem("refresh", res.data.refresh);
        return res.data.access;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

// Only the server actually turning the refresh token down ends the session.
// A dropped connection, a timeout or a server error (e.g. the backend waking
// up or restarting during a deploy) says nothing about the session — that
// used to log people out at random with "session expired".
function refreshWasRejected(refreshError) {
  const status = refreshError.response?.status;
  return status === 400 || status === 401 || status === 403;
}

// ---------------------------------------------------------------------------
// RESPONSE interceptor: runs AFTER every response comes back.
// If a request fails with 401 (token expired), it tries ONCE to get a fresh
// access token from /token/refresh, then replays the original request.
// If the refresh itself fails, it clears the tokens and gives up.
// ---------------------------------------------------------------------------
api.interceptors.response.use(
  (response) => response, // success: pass straight through
  async (error) => {
    const original = error.config;
    // Read before any branch below clears it: staff go back to their own portal.
    let storedUser = null;
    try {
      storedUser = JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      // Unreadable — fall back to the patient/doctor log in.
    }
    const loginPath = loginPathFor(storedUser);

    // Check if the backend reports that the user no longer exists in the database
    // (e.g. account was deleted in Supabase/Postgres while keeping an active local session).
    const errorDetail = String(error.response?.data?.detail || "").toLowerCase();
    const isUserDeleted = errorDetail.includes("user not found");
    const isSuspended = errorDetail.includes("suspended");

    if (isUserDeleted) {
      localStorage.removeItem("access");
      localStorage.removeItem("refresh");
      localStorage.removeItem("user");
      sessionStorage.setItem("account_deleted", "true");
      window.location.href = loginPath;
      return Promise.reject(error);
    }

    if (isSuspended) {
      const rawDetail = error.response?.data?.detail || "Your account has been suspended by an administrator.";
      localStorage.removeItem("access");
      localStorage.removeItem("refresh");
      localStorage.removeItem("user");
      sessionStorage.setItem("account_suspended_reason", rawDetail);
      window.location.href = loginPath;
      return Promise.reject(error);
    }

    // Only try to refresh on a 401, and only once per request
    // (the `_retry` flag prevents an infinite loop).
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true;
      const refresh = localStorage.getItem("refresh");

      // No refresh token means this was never a logged-in session to begin
      // with — a guest hitting a protected endpoint from a page that's also
      // reachable while logged out (e.g. a background cancellation-status
      // or notification-count check firing on a booking/search page). There
      // is nothing to refresh and nothing to log out of, so just let the
      // caller's own .catch() handle it instead of falling through below.
      if (!refresh) {
        return Promise.reject(error);
      }

      // Another request (or another tab) already got a fresh token while
      // this one was in flight: just send it again with that.
      const sentWith = String(original.headers?.Authorization || "").replace(/^Bearer /, "");
      const current = localStorage.getItem("access");
      if (current && current !== sentWith) {
        original.headers.Authorization = `Bearer ${current}`;
        return api(original);
      }

      try {
        const access = await refreshAccessToken(refresh);
        original.headers.Authorization = `Bearer ${access}`;
        return api(original);
      } catch (refreshError) {
        // Couldn't reach the server (or it errored): keep the session and
        // let this request fail on its own; the next one refreshes again.
        if (!refreshWasRejected(refreshError)) {
          return Promise.reject(error);
        }
        // Refresh token is also dead — the session is genuinely over.
        const refreshDetail = String(refreshError.response?.data?.detail || "").toLowerCase();
        const refreshUserDeleted = refreshDetail.includes("user not found");
        const refreshSuspended = refreshDetail.includes("suspended");
        // "Log out of other devices" was used on another device (core/auth.py).
        const refreshSessionEnded = refreshDetail.includes("logged out of this device");

        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        localStorage.removeItem("user");

        if (refreshUserDeleted) {
          sessionStorage.setItem("account_deleted", "true");
        } else if (refreshSuspended) {
          sessionStorage.setItem(
            "account_suspended_reason",
            refreshError.response?.data?.detail || "Your account has been suspended by an administrator."
          );
        } else if (refreshSessionEnded) {
          sessionStorage.setItem("session_ended", "true");
        } else {
          // Expired (or otherwise invalid) refresh token. This used to clear
          // the session silently and leave the page showing the server's raw
          // "Token is invalid or expired".
          setLogoutReason("expired");
        }
        // A full page load follows, so no live "session changed" signal here:
        // a page guard reacting first would open the log in page in-app,
        // which reads (and uses up) the reason above before this reload.
        window.location.href = loginPath;
        return Promise.reject(refreshError);
      }
    }

    // Any other error: hand it back to the .catch() in your component.
    return Promise.reject(error);
  }
);

export default api;
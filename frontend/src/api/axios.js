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
  return path.startsWith("http") ? path : `${BACKEND_ORIGIN}${path}`;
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

    // Only try to refresh on a 401, and only once per request
    // (the `_retry` flag prevents an infinite loop).
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true;

      try {
        const refresh = localStorage.getItem("refresh");

        // NOTE: we use plain `axios` here, not `api`, on purpose.
        // Using `api` would re-attach the EXPIRED token and could loop.
        const res = await axios.post(
          `${BACKEND_ORIGIN}/api/token/refresh`,
          { refresh }
        );

        // Save the new token and retry the request that just failed.
        localStorage.setItem("access", res.data.access);
        original.headers.Authorization = `Bearer ${res.data.access}`;
        return api(original);
      } catch (refreshError) {
        // Refresh token is also dead -> log the user out cleanly and send
        // them back to login instead of leaving them stuck on a page where
        // every request will now fail with a generic error.
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        if (window.location.pathname !== "/login") {
          window.location.href = "/login";
        }
        return Promise.reject(refreshError);
      }
    }

    // Any other error: hand it back to the .catch() in your component.
    return Promise.reject(error);
  }
);

export default api;
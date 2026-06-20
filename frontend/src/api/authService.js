// src/api/authService.js
// ---------------------------------------------------------------------------
// THE SERVICE LAYER for everything auth-related.
//
// Components never call api.post(...) directly anymore. They call these
// functions instead, e.g.  await login(email, password).
//
// Why bother:
//   - All endpoint URLs live here (one place to change them).
//   - The field-name mapping (fName -> first_name) lives here, not scattered
//     across components.
//   - Token storage lives here, so components don't touch localStorage.
//
// Each function THROWS on failure so the component's try/catch can show an
// error. Use extractError(err) inside catch to turn it into a clean string.
// ---------------------------------------------------------------------------

import api from "./axios";

// --- Token helpers ---------------------------------------------------------
// Small wrappers so no component has to remember the localStorage key names.

export function saveTokens({ access, refresh }) {
  if (access) localStorage.setItem("access", access);
  if (refresh) localStorage.setItem("refresh", refresh);
}

export function clearTokens() {
  localStorage.removeItem("access");
  localStorage.removeItem("refresh");
}

export function isAuthenticated() {
  return Boolean(localStorage.getItem("access"));
}

// --- Error helper ----------------------------------------------------------
// Django REST returns errors in a few shapes. This turns any of them into one
// readable sentence so the component can just do: setError(extractError(err)).

export function extractError(err) {
  const data = err.response?.data;
  if (!data) {
    // No response at all usually means the request never reached the server
    // (often a CORS problem or the backend being offline).
    return "Could not reach the server. Please try again.";
  }
  if (typeof data === "string") return data;
  if (data.detail) return data.detail; // common for auth failures
  // Field errors like { email: ["already exists"], password: ["too short"] }
  return Object.values(data).flat().join(" ");
}

// --- Auth actions ----------------------------------------------------------

// Log in, store the returned tokens, and hand the data back to the caller.
export async function login(email, password) {
  const res = await api.post("/accounts/login", { email, password });
  saveTokens(res.data); // assumes the API returns { access, refresh }
  return res.data;
}

// Log out: there's no server call needed for JWT, just drop the tokens.
export function logout() {
  clearTokens();
}

// Register a doctor. Takes the component's form object and maps its field
// names onto what the API expects. The component stays unaware of API naming.
export async function registerDoctor(form) {
  const res = await api.post("/accounts/register/doctor", {
    email: form.email,
    password: form.pass,
    first_name: form.fName,
    last_name: form.lName,
    date_of_birth: form.dob, // <input type="date"> already gives YYYY-MM-DD
    phone: form.phone,
  });
  return res.data;
}

// Register a patient. Note the patient form uses DoB (capital) for the date.
export async function registerPatient(form) {
  const res = await api.post("/accounts/register/patient", {
    email: form.email,
    password: form.pass,        // see note in PatientRegister about this
    first_name: form.fName,
    last_name: form.lName,
    date_of_birth: form.DoB,
    phone: form.phone,
  });
  return res.data;
}
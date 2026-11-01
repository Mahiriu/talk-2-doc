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

import axios from "axios";
import api from "./axios";
import { queryClient } from "./queryClient";
import { notifyAuthChanged } from "./authEvents";
import { clearLogoutReason } from "../utils/logoutReason";

// --- Token helpers ---------------------------------------------------------
// Small wrappers so no component has to remember the localStorage key names.

// Set while the stored session is the one a sign-up started, only so it can
// wait for the email to be verified. All tabs share one session, so without
// this the registration tab, on seeing the account verified, would also log
// out a real log in made since in another tab. saveTokens() clears it.
const REGISTRATION_SESSION_KEY = "t2d_registration_session";

// Both of these start a new session (every caller is a log in or sign up),
// so the data cache from any earlier session is emptied first — one account
// never sees another's cached data, even in a shared browser.
export function saveTokens({ access, refresh }) {
  localStorage.removeItem(REGISTRATION_SESSION_KEY);
  queryClient.clear();
  clearLogoutReason(); // a new session: any "why you were logged out" is old news
  if (access) localStorage.setItem("access", access);
  if (refresh) localStorage.setItem("refresh", refresh);
  notifyAuthChanged();
}

// Swaps in fresh tokensfor the SAME user (after "Log out of other devices"
// revoked the old ones), so unlike saveTokens() the data cache is kept.
export function replaceTokens({ access, refresh }) {
  if (access) localStorage.setItem("access", access);
  if (refresh) localStorage.setItem("refresh", refresh);
  notifyAuthChanged();
}

export function clearTokens() {
  localStorage.removeItem(REGISTRATION_SESSION_KEY);
  queryClient.clear();
  localStorage.removeItem("access");
  localStorage.removeItem("refresh");
  localStorage.removeItem("user");
  notifyAuthChanged();
}

export function isAuthenticated() {
  return Boolean(localStorage.getItem("access"));
}

// Stash the logged-in user (first_name, last_name, role, ...) so components
// can show "Welcome back, <name>" without re-fetching it on every page.
export function saveUser(user) {
  if (user) localStorage.setItem("user", JSON.stringify(user));
  notifyAuthChanged();
}

export function getCurrentUser() {
  const raw = localStorage.getItem("user");
  return raw ? JSON.parse(raw) : null;
}

// --- Error helper ----------------------------------------------------------
// Django REST returns errors in a few shapes. This turns any of them into one
// readable sentence so the component can just do: setError(extractError(err)).

// The implementation is shared by every API handler — see ./extractError.js.
export { extractError } from "./extractError";

// --- Auth actions ----------------------------------------------------------

export async function getMe() {
  const res = await api.get("/accounts/me");
  saveUser(res.data);
  return res.data;
}

// Signing in shows a window that can't be closed while it waits, so a request
// that never gets an answer must end on its own, with an error to try again.
const SIGN_IN_TIMEOUT_MS = 30 * 1000;

// Browsers this person chose to trust skip the login code for 30 days. Kept per
// email since browsers get shared, and left alone by clearTokens() since it has
// to outlast logging out. On its own a token can't log anyone in.
const TRUSTED_DEVICES_KEY = "t2d_trusted_devices";

function readTrustedDevices() {
  try {
    return JSON.parse(localStorage.getItem(TRUSTED_DEVICES_KEY)) || {};
  } catch {
    return {};
  }
}

function saveTrustedDevice(email, token) {
  localStorage.setItem(TRUSTED_DEVICES_KEY, JSON.stringify({ ...readTrustedDevices(), [email.trim().toLowerCase()]: token }));
}

// Log in. Usually this only gets as far as `otp_required`: nothing is stored
// yet and the caller asks for the emailed code, then calls verifyLoginCode().
// Otherwise (a trusted device) the returned tokens are stored as usual.
// Emails are trimmed before sending: phone keyboards often add a space after
// an autocompleted address, which the server would treat as another email.
export async function login(email, password) {
  const trustedDeviceToken = readTrustedDevices()[email.trim().toLowerCase()];
  const res = await api.post(
    "/accounts/login",
    { email: email.trim(), password, trusted_device_token: trustedDeviceToken },
    { timeout: SIGN_IN_TIMEOUT_MS },
  );
  if (res.data.otp_required) return res.data;
  saveTokens(res.data); // assumes the API returns { access, refresh }
  saveUser(res.data.user); // so components can show the patient/doctor's name
  return res.data;
}

// Second step of login() and loginAdmin(). `trustDevice` asks to skip the code
// on this browser for 30 days; the backend never grants that to staff.
export async function verifyLoginCode(email, challenge, otp, trustDevice = false) {
  const res = await api.post(
    "/accounts/login/verify",
    { challenge, otp, trust_device: trustDevice },
    { timeout: SIGN_IN_TIMEOUT_MS },
  );
  if (res.data.trusted_device_token) saveTrustedDevice(email, res.data.trusted_device_token);
  saveTokens(res.data);
  saveUser(res.data.user);
  return res.data;
}

// Response may include `debug_otp` in dev, same as requestPasswordReset().
export async function resendLoginCode(challenge) {
  const res = await api.post("/accounts/login/resend", { challenge }, { timeout: SIGN_IN_TIMEOUT_MS });
  return res.data;
}

// Sign in/up with Google. `role` is "patient" or "doctor" for the Register
// pages (creates the account if the Google email is new); omit it on the
// Login page, which only signs in to an account that already exists.
// Response also carries `needs_license` — true for a brand-new doctor
// account, so the caller can route them to submit their license next.
export async function googleAuth(credential, role) {
  const res = await api.post("/accounts/google-auth", { credential, role }, { timeout: SIGN_IN_TIMEOUT_MS });
  saveTokens(res.data);
  saveUser(res.data.user);
  return res.data;
}

// Log out: JWT itself needs no server call, just drop the tokens. The one
// request sent is best-effort — it flips the user's activity status to
// offline right away instead of leaving it to lapse on its own. The token is
// passed explicitly because the request interceptor reads localStorage only
// after clearTokens() below has already emptied it.
//
// byUser: the person pressed Log Out (rather than the session timing out, say),
// which goes in their Audit Log.
export function logout({ byUser = false } = {}) {
  const token = localStorage.getItem("access");
  if (token) {
    if (byUser) {
      reportLogout(token, localStorage.getItem("refresh")).catch(() => {});
    } else {
      api
        .post("/accounts/me/offline", null, { headers: { Authorization: `Bearer ${token}` } })
        .catch(() => {});
    }
  }
  clearTokens();
}

// Called once registering has finished and is waiting for the email link.
export function markRegistrationSession() {
  localStorage.setItem(REGISTRATION_SESSION_KEY, "1");
}

// The account was verified: the session sign-up started has done its job.
// One from a log in in another tab isn't ours to end.
export function endRegistrationSession() {
  if (localStorage.getItem(REGISTRATION_SESSION_KEY)) logout();
}

// Plain axios: the tokens are about to be cleared, so the shared instance's
// refresh-and-retry can't run. An expired access token would otherwise lose the
// log entry, so this renews it with the refresh token and tries once more.
async function reportLogout(access, refresh) {
  const { baseURL } = api.defaults;
  const send = (token) => axios.post(`${baseURL}/accounts/me/logout`, null, { headers: { Authorization: `Bearer ${token}` } });
  try {
    await send(access);
  } catch (err) {
    if (err.response?.status !== 401 || !refresh) throw err;
    const { data } = await axios.post(`${baseURL}/token/refresh`, { refresh });
    await send(data.access);
  }
}

// Record that the logged-in user has been through (or dismissed) the User
// Guide, so it stops opening by itself for them — on every device, since the
// flag lives on the account. Returns the updated user.
export async function completeUserGuide() {
  const res = await api.post("/accounts/me/guide-complete");
  return res.data;
}

// Link Google sign-in to the currently logged-in patient/doctor account (the
// "Quick Log In" button in Settings). Unlike googleAuth() above, this never
// touches tokens — the caller is already authenticated — it just returns the
// updated user so the component can refresh its cached auth_provider.
export async function linkGoogleAccount(credential) {
  const res = await api.post("/accounts/me/link-google", { credential });
  return res.data;
}

// Register a doctor. Takes the component's form object and maps its field
// names onto what the API expects. The component stays unaware of API naming.
// Sent as multipart (flat fields, not a JSON blob) since django-ninja's
// Form(...) parses a Schema straight off request.POST, plus the license
// front/back photos ride along as files in the same request.
export async function registerDoctor(form, frontFile, backFile) {
  const body = new FormData();
  body.append("email", form.email.trim());
  body.append("password", form.pass);
  body.append("first_name", form.fName);
  body.append("last_name", form.lName);
  body.append("date_of_birth", form.dob); // DatePicker already gives YYYY-MM-DD
  body.append("phone", form.phone);
  body.append("practice_location", form.location);
  body.append("license_number", form.regNumber);
  body.append("registration_number", form.regNumber);
  body.append("registration_date", form.regDate);
  body.append("expiry_date", form.expiryDate);
  body.append("license_front", frontFile);
  body.append("license_back", backFile);

  const res = await api.post("/accounts/register/doctor", body, {
    headers: { "Content-Type": "multipart/form-data" },
  });

  // Registration also returns fresh tokens + the new user, so the doctor
  // lands on their dashboard already logged in (no separate login step).
  saveTokens(res.data);
  saveUser(res.data.user);
  return res.data;
}

// Reads the PRC ID photos before the account exists so Step 2 can auto-fill
// the license fields. Nothing is saved — the same photos go up again with
// registerDoctor().
export async function scanDoctorLicense(frontFile, backFile) {
  const body = new FormData();
  body.append("license_front", frontFile);
  body.append("license_back", backFile);
  const res = await api.post("/accounts/register/doctor/scan-license", body, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return res.data;
}

// Change the logged-in user's password. Backend re-checks the current
// password and the 8-15 character rule itself, so a failure here (wrong
// current password, rule violation) throws and the component surfaces it.
// With logoutOtherDevices, every other session is ended and this device gets
// fresh tokens back, which are stored here.
export async function changePassword(currentPassword, newPassword, logoutOtherDevices = false) {
  const res = await api.post("/accounts/me/change-password", {
    current_password: currentPassword,
    new_password: newPassword,
    logout_other_devices: logoutOtherDevices,
  });
  replaceTokens(res.data);
  return res.data;
}

// Set a first password for an account that doesn't have one yet (a Google
// sign-up/link with no password set). No current password to send — the
// backend rejects this if the account already has a usable password.
export async function setPassword(newPassword) {
  const res = await api.post("/accounts/me/set-password", {
    new_password: newPassword,
  });
  return res.data;
}

// --- Change email (authenticated) -------------------------------------------
// Two steps: request a code to the NEW address (re-checks the current
// password), then confirm it. The account email only changes on confirm.

// Response may include `debug_otp` in dev, same as requestPasswordReset().
export async function requestEmailChange(newEmail, currentPassword) {
  const res = await api.post("/accounts/me/change-email/request", {
    new_email: newEmail,
    current_password: currentPassword,
  });
  return res.data;
}

// Returns the updated user (new email, email_change_available_at, and
// auth_provider back to "email" if Google sign-in was unlinked) — like
// linkGoogleAccount(), the caller merges it into its cached user.
export async function confirmEmailChange(otp) {
  const res = await api.post("/accounts/me/change-email/confirm", { otp });
  return res.data;
}

// Log in a staff/admin account. Separate endpoint from login() — the backend
// rejects patient/doctor credentials here, and rejects staff credentials
// on the regular login() endpoint, so the two portals never cross over.
// Always answers `otp_required`: staff enter the emailed code at every log in,
// and verifyLoginCode() is what stores the session.
export async function loginAdmin(email, password) {
  const res = await api.post("/accounts/staff/login", { email: email.trim(), password }, { timeout: SIGN_IN_TIMEOUT_MS });
  return res.data;
}
export const loginStaff = loginAdmin;

// --- Forgot password (unauthenticated) --------------------------------------
// Three-step flow: request a code -> verify it -> confirm with a new
// password. Each step is a real round trip so a wrong/expired code is
// actually rejected, and the final step really does save the new password
// (via the backend's user.set_password(), same as changePassword() above).

// Response may include `debug_otp` in dev, since no email provider is
// configured yet (falls back to Django's console email backend).
export async function requestPasswordReset(email, credentialEmail = null) {
  const payload = { email };
  if (credentialEmail) payload.credential_email = credentialEmail;
  const res = await api.post("/accounts/forgot-password/request", payload);
  return res.data;
}

export async function verifyPasswordResetOtp(email, otp, token = null) {
  const payload = { email, otp };
  if (token) payload.token = token;
  const res = await api.post("/accounts/forgot-password/verify-otp", payload);
  return res.data;
}

export async function confirmPasswordReset(email, otp, newPassword, token = null, logoutOtherDevices = false) {
  const payload = {
    email,
    otp,
    new_password: newPassword,
    logout_other_devices: logoutOtherDevices,
  };
  if (token) payload.token = token;
  const res = await api.post("/accounts/forgot-password/confirm", payload);
  return res.data;
}

// --- Forgot password from Settings (authenticated) ---------------------------
// Same three steps as above, but the code always goes to the logged-in user's
// own email, so no email is sent with the request.

export async function requestMyPasswordReset() {
  const res = await api.post("/accounts/me/password-reset/request");
  return res.data;
}

export async function verifyMyPasswordReset(otp) {
  const res = await api.post("/accounts/me/password-reset/verify", { otp });
  return res.data;
}

export async function confirmMyPasswordReset(otp, newPassword, logoutOtherDevices = false) {
  const res = await api.post("/accounts/me/password-reset/confirm", {
    otp,
    new_password: newPassword,
    logout_other_devices: logoutOtherDevices,
  });
  replaceTokens(res.data);
  return res.data;
}

export async function resendVerification(email) {
  const res = await api.post("/accounts/resend-verification", { email });
  return res.data;
}

// Backs out of a registration that isn't verified yet (e.g. a mistyped email):
// the account is deleted on the server, so its session ends here too.
export async function cancelRegistration() {
  const res = await api.post("/accounts/register/cancel");
  clearTokens();
  return res.data;
}

// Register a patient. Note the patient form uses DoB (capital) for the date.
export async function registerPatient(form, frontFile, backFile) {
  const body = new FormData();
  body.append("email", form.email.trim());
  body.append("password", form.pass);
  body.append("first_name", form.fName);
  body.append("last_name", form.lName);
  body.append("date_of_birth", form.DoB);
  body.append("phone", form.phone);
  body.append("id_type", form.idType);
  if (frontFile) body.append("id_front", frontFile);
  if (backFile) body.append("id_back", backFile);

  const res = await api.post("/accounts/register/patient", body, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  // Registration also returns fresh tokens + the new user, so the patient
  // lands on their dashboard already logged in (no separate login step).
  saveTokens(res.data);
  saveUser(res.data.user);
  return res.data;
}

export async function requestAccountDeletion(payload) {
  const res = await api.post("/accounts/me/deletion-request", payload);
  return res.data;
}

export async function getMyDeletionRequest() {
  try {
    const res = await api.get("/accounts/me/deletion-request");
    return res.data;
  } catch (err) {
    if (err.response?.status === 404) return null;
    throw err;
  }
}

export async function cancelAccountDeletion(payload) {
  const res = await api.post("/accounts/me/cancel-deletion", payload);
  return res.data;
}
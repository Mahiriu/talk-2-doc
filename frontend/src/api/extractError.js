// One place that turns a failed request into a sentence a person can read.
// Every api/*.js handler and every page uses this, so an error can never
// reach the screen as "[object Object]".
//
// What the server may send back:
//   { detail: "Email already in use" }                    a plain message
//   { detail: [{ loc: ["body", "data", "phone"], msg: "String should match pattern…", type }, …] }
//                                                         a rejected field (Django Ninja validation)
//   { message: "…" } / { email: ["already exists"] }      older shapes
// and sometimes nothing at all, when the request never reached the server.

// Plain wording for fields whose raw validation message means nothing to a
// user ("String should match pattern '^09\d{9}$'"). Keyed by field name.
const FIELD_MESSAGES = {
  phone: "Enter a valid mobile number: 11 digits starting with 09.",
  contact_number: "Enter a valid mobile number: 11 digits starting with 09.",
  email: "Enter a valid email address.",
  license_number: "PRC License number must be numbers with a maximum of 7 digits.",
};

const GENERIC = "Something went wrong. Please try again.";
const OFFLINE = "Could not reach the server. Please try again.";
const SESSION_ENDED = "Your session ended. Please log in again.";

const labelOf = (field) => {
  const text = String(field).replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// One entry of a validation error list -> one sentence.
function describeValidationItem(item) {
  if (typeof item === "string") return item;
  if (!item || typeof item !== "object") return "";
  // `loc` ends with the field name; anything before it ("body", "data") is plumbing.
  const field = Array.isArray(item.loc) ? [...item.loc].reverse().find((part) => typeof part === "string") : null;
  if (field && FIELD_MESSAGES[field]) return FIELD_MESSAGES[field];
  const message = item.msg || item.message || item.detail;
  if (typeof message !== "string") return "";
  return field && !["body", "data", "query"].includes(field) ? `${labelOf(field)}: ${message}` : message;
}

// Anything -> a string, never "[object Object]".
function toText(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return [...new Set(value.map(describeValidationItem).filter(Boolean))].join(" ");
  if (typeof value === "object") {
    const direct = value.msg || value.message || value.detail;
    if (direct) return toText(direct);
    return Object.values(value).map(toText).filter(Boolean).join(" ");
  }
  return "";
}

export function extractError(err) {
  const data = err?.response?.data;
  if (data != null) {
    if (typeof data === "string") {
      // An HTML error page is not a message.
      return data.trim().startsWith("<") ? GENERIC : data;
    }
    // The server's reply to a request with no login at all.
    if (err.response.status === 401 && data.detail === "Unauthorized") return SESSION_ENDED;
    return toText(data.detail) || toText(data.message) || toText(data) || GENERIC;
  }
  // No response. An error already turned into a sentence by a handler
  // (`throw new Error(extractError(error))`) carries it as its message;
  // anything from axios itself means the server was never reached.
  if (err && !err.isAxiosError && typeof err.message === "string" && err.message && err.message !== "[object Object]") {
    return err.message;
  }
  return OFFLINE;
}

export default extractError;

// Shared format checks used by the registration (and login) forms.
// Centralized here so PatientRegister/DoctorRegister/LogIn don't each
// redefine slightly different regexes for the same field.

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Requires at least one letter so whitespace-only input doesn't pass.
const NAME_REGEX = /^(?=.*[A-Za-zÀ-ÖØ-öø-ÿ])[A-Za-zÀ-ÖØ-öø-ÿ'’\- ]+$/;
const SUFFIX_REGEX = /^[A-Za-z.\s]*$/; // optional, e.g. "Jr.", "III"
const PH_PHONE_REGEX = /^09\d{9}$/; // e.g. 09123456789
const LICENSE_REGEX = /^\d{1,7}$/;

export const isValidEmail = (value) => EMAIL_REGEX.test((value || "").trim());

export const isValidName = (value) => NAME_REGEX.test((value || "").trim());

export const isValidSuffix = (value) => SUFFIX_REGEX.test((value || "").trim());

// Strips spaces/dashes before checking so "0912 345 6789" still validates.
export const isValidPhone = (value) => PH_PHONE_REGEX.test((value || "").replace(/\D/g, ""));

export const isValidLicenseNumber = (value) => LICENSE_REGEX.test((value || "").trim());
export const isValidPrcNumber = isValidLicenseNumber;

export const isPastOrPresentDate = (value) => {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  return date <= endOfToday;
};

export const isValidDate = (value) => {
  if (!value) return false;
  return !Number.isNaN(new Date(value).getTime());
};

export const isDateAfter = (laterValue, earlierValue) => {
  const later = new Date(laterValue);
  const earlier = new Date(earlierValue);
  if (Number.isNaN(later.getTime()) || Number.isNaN(earlier.getTime())) return false;
  return later > earlier;
};

// A license counts as "Expiring" once it's within the last 10% of its
// registration-to-expiry window (rather than a flat day count), so a
// 10-year license and a 1-year license each get a proportional warning period.
const EXPIRING_WINDOW_RATIO = 0.1;

// Whole years elapsed since dobValue, or null if dobValue isn't a valid date.
export const calculateAge = (dobValue) => {
  if (!isValidDate(dobValue)) return null;
  const dob = new Date(dobValue);
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
  return age;
};

export const getLicenseStatus = (regDateValue, expiryDateValue) => {
  if (!isValidDate(regDateValue) || !isValidDate(expiryDateValue)) return null;

  const regDate = new Date(regDateValue);
  const expiryDate = new Date(expiryDateValue);
  const today = new Date();

  if (today > expiryDate) return "Expired";

  const totalSpan = expiryDate - regDate;
  const remaining = expiryDate - today;
  if (totalSpan > 0 && remaining <= totalSpan * EXPIRING_WINDOW_RATIO) return "Expiring";
  return "Active";
};

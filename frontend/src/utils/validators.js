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

// Medical license validity computation:
// - Maximum validity is 3 years from registration date before requiring renewal.
// - Anything beyond 3 years from registration (or past the expiry date) is marked "Expired".
// - When the license is within its last 3 months before expiration (within the 3rd year), it is marked "Expiring".
// - Otherwise, it is marked "Active".
export const getLicenseStatus = (regDateValue, expiryDateValue) => {
  if (!isValidDate(regDateValue) || !isValidDate(expiryDateValue)) return null;

  const parseDate = (val) => {
    if (val instanceof Date) return new Date(val.getFullYear(), val.getMonth(), val.getDate());
    if (typeof val === "string" && val.includes("-")) {
      const parts = val.slice(0, 10).split("-").map(Number);
      if (parts.length === 3 && !parts.some(Number.isNaN)) {
        return new Date(parts[0], parts[1] - 1, parts[2]);
      }
    }
    const d = new Date(val);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  };

  const regDate = parseDate(regDateValue);
  const expiryDate = parseDate(expiryDateValue);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const addYears = (d, years) => {
    const year = d.getFullYear() + years;
    const month = d.getMonth();
    const day = d.getDate();
    const res = new Date(year, month, day);
    if (res.getMonth() !== month) {
      return new Date(year, month + 1, 0);
    }
    return res;
  };

  const subtractMonths = (d, months) => {
    const targetMonth = d.getMonth() - months;
    const targetYear = d.getFullYear() + Math.floor(targetMonth / 12);
    const normalizedMonth = ((targetMonth % 12) + 12) % 12;
    const day = d.getDate();
    const res = new Date(targetYear, normalizedMonth, day);
    if (res.getMonth() !== normalizedMonth) {
      return new Date(targetYear, normalizedMonth + 1, 0);
    }
    return res;
  };

  const threeYearsFromReg = addYears(regDate, 3);
  const threeYearsMinus3Months = subtractMonths(threeYearsFromReg, 3);

  // Expired:
  // - Current date has reached or passed expiration date: today >= expiryDate
  // - Expiration date is beyond 3 years from registration date: expiryDate > threeYearsFromReg
  // - More than 3 years have passed since registration date: today > threeYearsFromReg
  // - Non-positive validity duration: expiryDate <= regDate
  if (
    today >= expiryDate ||
    expiryDate > threeYearsFromReg ||
    today > threeYearsFromReg ||
    expiryDate <= regDate
  ) {
    return "Expired";
  }

  // Expiring:
  // - Reached final 3 months before expiration relative to today
  // - OR the license validity is on its last 3 months within the 3rd year (between 2y 9m and 3y from regDate)
  const expiringThreshold = subtractMonths(expiryDate, 3);
  if (
    today >= expiringThreshold ||
    (expiryDate >= threeYearsMinus3Months && expiryDate <= threeYearsFromReg)
  ) {
    return "Expiring";
  }

  return "Active";
};

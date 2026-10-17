// Languages a doctor can list as ones they consult in: English plus the major
// languages of the Philippines. A doctor ticks any number of these in Edit
// Profile, and patients see them on the doctor list, the doctor's
// information page and while booking.
//
// Mirrors LANGUAGE_CHOICES in backend/accounts/models.py, which rejects
// anything not on its list — keep the two the same.
export const LANGUAGES = [
  "English",
  "Filipino (Tagalog)",
  "Cebuano (Bisaya)",
  "Ilocano",
  "Hiligaynon (Ilonggo)",
  "Bikol",
  "Waray",
  "Kapampangan",
  "Pangasinan",
  "Kinaray-a",
  "Chavacano",
  "Maranao",
  "Maguindanaon",
  "Tausug",
];

// The API stores them as one comma-separated string ("English, Ilocano").
export const parseLanguages = (value) =>
  (value || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

export const joinLanguages = (list) => LANGUAGES.filter((lang) => list.includes(lang)).join(", ");

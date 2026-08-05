// The Philippines' 17 official administrative regions. Practice location used
// to be free text (e.g. "Angeles City, Pampanga" or just "Pampanga"), so each
// region also carries the provinces/major cities that belong to it — not
// just its own name — since doctors far more often typed a province than the
// region it's part of. Matched word-bounded so "Region I" doesn't also match
// "Region II"/"Region IX"/etc., and short/ambiguous province names (e.g.
// "Leyte" vs "Southern Leyte") don't collide across regions.
//
// DoctorRegister now has doctors pick one of these labels directly (instead
// of typing free text), and the label itself is stored as practice_location
// — it always contains one of its own keywords, so it still matches here
// without any special-casing.
export const PH_REGIONS = [
  {
    label: "National Capital Region (NCR)",
    keywords: [
      "ncr", "metro manila", "national capital region",
      "manila", "quezon city", "makati", "pasig", "taguig", "mandaluyong",
      "marikina", "pasay", "parañaque", "paranaque", "las piñas", "las pinas", "muntinlupa",
      "caloocan", "malabon", "navotas", "valenzuela", "pateros",
    ],
  },
  {
    label: "Cordillera Administrative Region (CAR)",
    keywords: ["car", "cordillera", "abra", "apayao", "benguet", "ifugao", "kalinga", "mountain province", "baguio"],
  },
  {
    label: "Region I – Ilocos Region",
    keywords: ["region i", "ilocos", "ilocos norte", "ilocos sur", "la union", "pangasinan"],
  },
  {
    label: "Region II – Cagayan Valley",
    keywords: ["region ii", "cagayan valley", "batanes", "isabela", "nueva vizcaya", "quirino"],
  },
  {
    label: "Region III – Central Luzon",
    keywords: [
      "region iii", "central luzon", "aurora", "bataan", "bulacan",
      "nueva ecija", "pampanga", "tarlac", "zambales", "angeles city",
    ],
  },
  {
    label: "Region IV-A – CALABARZON",
    keywords: ["region iv-a", "calabarzon", "batangas", "cavite", "laguna", "quezon province", "rizal"],
  },
  {
    label: "MIMAROPA Region",
    keywords: ["mimaropa", "region iv-b", "marinduque", "occidental mindoro", "oriental mindoro", "mindoro", "palawan", "romblon"],
  },
  {
    label: "Region V – Bicol Region",
    keywords: ["region v", "bicol", "albay", "camarines norte", "camarines sur", "catanduanes", "masbate", "sorsogon"],
  },
  {
    label: "Region VI – Western Visayas",
    keywords: ["region vi", "western visayas", "aklan", "antique", "capiz", "guimaras", "iloilo", "negros occidental"],
  },
  {
    label: "Region VII – Central Visayas",
    keywords: ["region vii", "central visayas", "bohol", "cebu", "negros oriental", "siquijor"],
  },
  {
    label: "Region VIII – Eastern Visayas",
    keywords: ["region viii", "eastern visayas", "biliran", "eastern samar", "leyte", "southern leyte", "northern samar", "samar"],
  },
  {
    label: "Region IX – Zamboanga Peninsula",
    keywords: ["region ix", "zamboanga peninsula", "zamboanga del norte", "zamboanga del sur", "zamboanga sibugay"],
  },
  {
    label: "Region X – Northern Mindanao",
    keywords: ["region x", "northern mindanao", "bukidnon", "camiguin", "lanao del norte", "misamis occidental", "misamis oriental", "cagayan de oro"],
  },
  {
    label: "Region XI – Davao Region",
    keywords: ["region xi", "davao", "compostela valley"],
  },
  {
    label: "Region XII – SOCCSKSARGEN",
    keywords: ["region xii", "soccsksargen", "cotabato", "sarangani", "south cotabato", "sultan kudarat"],
  },
  {
    label: "Region XIII – Caraga",
    keywords: ["region xiii", "caraga", "agusan del norte", "agusan del sur", "dinagat islands", "surigao del norte", "surigao del sur"],
  },
  {
    label: "Bangsamoro Autonomous Region (BARMM)",
    keywords: ["barmm", "bangsamoro", "basilan", "lanao del sur", "maguindanao", "sulu", "tawi-tawi"],
  },
];

export function escapeRegExp(s) {
  return s.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
}

// Region keywords are complete words/phrases (province and city names), so
// both ends are word-bounded — otherwise a short one like "car" would also
// match inside "Carmen" or "Cardiology".
export function locationMatchesRegion(location, region) {
  if (!location) return false;
  const text = location.toLowerCase();
  return region.keywords.some((kw) => new RegExp(`\\b${escapeRegExp(kw)}\\b`, "i").test(text));
}

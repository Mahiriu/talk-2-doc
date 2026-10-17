// A doctor's hospital affiliations, in one shape for every screen that shows
// them. `doctor` is a doctor as the API returns it (public or own profile).
//
// Returns [{ id, name, location, role, isPrimary }], primary first — the
// order the API already sends. A doctor record without the list (an older
// cached one) still yields its single legacy hospital, so nothing shows up
// blank in the meantime.
export function getAffiliations(doctor) {
  const list = doctor?.affiliations ?? [];
  if (list.length) {
    return list.map((a) => ({
      id: a.id,
      name: a.hospital_name,
      location: a.location || "",
      role: a.role || "",
      isPrimary: Boolean(a.is_primary),
    }));
  }
  if (doctor?.hospital_name) {
    return [
      { id: "legacy", name: doctor.hospital_name, location: doctor.practice_location || "", role: "", isPrimary: true },
    ];
  }
  return [];
}

// Every region the doctor practices in (their own region plus each
// hospital's), for the region filter: a doctor matches if ANY of them does.
export function getPracticeLocations(doctor) {
  const all = [doctor?.practice_location, ...getAffiliations(doctor).map((a) => a.location)];
  return [...new Set(all.map((l) => (l || "").trim()).filter(Boolean))];
}

// How many hospitals a doctor may list. Mirrors DoctorAffiliation.MAX_PER_DOCTOR.
export const MAX_AFFILIATIONS = 5;

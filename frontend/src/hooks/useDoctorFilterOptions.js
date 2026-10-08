import { useEffect, useState } from "react";
import { getDoctorFilterOptions } from "../api/doctorAppointmentHandler";
import { PH_REGIONS, locationMatchesRegion } from "../utils/phRegions";
import { SPECIALIZATIONS, specialtyMatchesSpecialization } from "../utils/specializations";

// Which specialization / region options the doctor-search dropdowns should
// offer: only the ones at least one bookable doctor falls under, so a
// patient can't pick a filter that is guaranteed to come back empty.
//
// The backend returns the raw free-text values doctors have on their
// profiles; they're mapped onto the canonical labels with the same keyword
// matchers PatientOverview filters the doctor list with, so an option shown
// here always has a result there.
//
// If the request fails, every option is offered instead (the pre-existing
// behavior) — a broken lookup shouldn't leave the search unusable.
export function useDoctorFilterOptions() {
  const [options, setOptions] = useState({ specializations: [], regions: [], loading: true });

  useEffect(() => {
    let cancelled = false;
    getDoctorFilterOptions()
      .then((data) => {
        if (cancelled) return;
        const specialties = data.specializations ?? [];
        const locations = data.locations ?? [];
        setOptions({
          specializations: SPECIALIZATIONS.filter((spec) =>
            specialties.some((s) => specialtyMatchesSpecialization(s, spec))
          ).map((spec) => spec.label),
          regions: PH_REGIONS.filter((region) =>
            locations.some((loc) => locationMatchesRegion(loc, region))
          ).map((region) => region.label),
          loading: false,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setOptions({
          specializations: SPECIALIZATIONS.map((spec) => spec.label),
          regions: PH_REGIONS.map((region) => region.label),
          loading: false,
        });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return options;
}

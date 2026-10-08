import { useCallback, useEffect, useState } from "react";
import { getDoctorFilterOptions } from "../api/doctorAppointmentHandler";
import { PH_REGIONS, locationMatchesRegion } from "../utils/phRegions";
import { SPECIALIZATIONS, specialtyMatchesSpecialization } from "../utils/specializations";

const ALL_SPECIALIZATIONS = SPECIALIZATIONS.map((spec) => spec.label);
const ALL_REGIONS = PH_REGIONS.map((region) => region.label);

// Which specialization / region options the doctor-search dropdowns should
// offer: only the ones at least one bookable doctor falls under, so a
// patient can't pick a filter that is guaranteed to come back empty.
//
// The backend returns the raw free-text (specialization, location) pairs
// doctors have on their profiles; they're mapped onto the canonical labels
// with the same keyword matchers PatientOverview filters the doctor list
// with, so an option shown here always has a result there.
//
// The two filters also narrow each other — see `narrow` below.
//
// If the request fails, every option is offered instead (the pre-existing
// behavior) — a broken lookup shouldn't leave the search unusable.
export function useDoctorFilterOptions() {
  // `combos` holds one entry per distinct doctor profile combination:
  // { specializations: [labels], regions: [labels] }. null = lookup failed.
  const [state, setState] = useState({ combos: [], loading: true });

  useEffect(() => {
    let cancelled = false;
    getDoctorFilterOptions()
      .then((data) => {
        if (cancelled) return;
        const combos = (data.combinations ?? []).map((combo) => ({
          specializations: SPECIALIZATIONS.filter((spec) =>
            specialtyMatchesSpecialization(combo.specialization, spec)
          ).map((spec) => spec.label),
          regions: PH_REGIONS.filter((region) => locationMatchesRegion(combo.location, region)).map(
            (region) => region.label
          ),
        }));
        setState({ combos, loading: false });
      })
      .catch(() => {
        if (!cancelled) setState({ combos: null, loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const { combos, loading } = state;

  // The options to offer given what's currently selected in the *other*
  // dropdown: with specializations picked, only regions where a doctor of
  // one of those specializations practices (and vice versa). An empty
  // selection doesn't narrow anything.
  const narrow = useCallback(
    (selectedSpecializations, selectedRegions) => {
      if (combos === null) return { specializations: ALL_SPECIALIZATIONS, regions: ALL_REGIONS };
      const specs = new Set();
      const regions = new Set();
      for (const combo of combos) {
        if (!selectedRegions.length || combo.regions.some((r) => selectedRegions.includes(r))) {
          combo.specializations.forEach((s) => specs.add(s));
        }
        if (!selectedSpecializations.length || combo.specializations.some((s) => selectedSpecializations.includes(s))) {
          combo.regions.forEach((r) => regions.add(r));
        }
      }
      return {
        specializations: ALL_SPECIALIZATIONS.filter((s) => specs.has(s)),
        regions: ALL_REGIONS.filter((r) => regions.has(r)),
      };
    },
    [combos]
  );

  return { loading, narrow };
}

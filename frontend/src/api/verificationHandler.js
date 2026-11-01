import api from "./axios";

// Staff-facing doctor-verification review calls. Written in the plain
// "let the axios error propagate" style (no wrap-and-rethrow), matching
// authService.js's functions — that's what makes extractError(err) work
// correctly in the caller's catch block.

// GET a paginated, searchable list of doctor identity verifications for
// staff review. Expected shape: { items: [...], count }.
export async function getVerifications({ page = 1, search, status } = {}) {
  const res = await api.get("/doctors/verifications", {
    params: {
      page,
      search: search || undefined,
      status: status || undefined,
    },
  });
  return res.data;
}

// GET the full detail (doctor profile, license, documents, checklist) for
// one verification request.
export async function getVerificationDetail(id) {
  const res = await api.get(`/doctors/verifications/${id}`);
  return res.data;
}

// PATCH the review outcome: status is "approved" | "rejected" | "needs_more_info".
// requested_requirements is only meaningful for "needs_more_info" — a list of
// requirement codes from getVerificationRequirements() below.
export async function reviewVerification(id, { status, review_notes, requested_requirements }) {
  const res = await api.patch(`/doctors/verifications/${id}/review`, {
    status,
    review_notes,
    requested_requirements: requested_requirements || [],
  });
  return res.data;
}

// GET the shared catalog of requirement codes/labels staff can pick from
// when requesting more info — also used by the doctor-facing "what you can
// do" card so both sides render the same wording.
export async function getVerificationRequirements() {
  const res = await api.get("/doctors/verification-requirements");
  return res.data;
}

// PATCH show (listed: true) or hide (false) a doctor in the public doctor
// list, without suspending them. Returns the updated verification detail.
export async function setDoctorListing(id, listed) {
  const res = await api.patch(`/doctors/verifications/${id}/listing`, { listed });
  return res.data;
}

// PATCH add (betaTester: true) or remove (false) the "Beta tester" badge
// patients see on a doctor. Returns the updated verification detail.
export async function setDoctorBetaTester(id, betaTester) {
  const res = await api.patch(`/doctors/verifications/${id}/beta-tester`, { beta_tester: betaTester });
  return res.data;
}

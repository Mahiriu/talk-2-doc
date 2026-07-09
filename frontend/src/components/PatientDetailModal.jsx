import { useState, useEffect, useCallback } from "react";
import { X, Phone, MapPin, Plus, Loader2, Save } from "lucide-react";
import {
  getPatientDetail,
  getEmr,
  updateEmr,
  createEmr,
  listPrescriptions,
  addPrescription,
  listPatientAppointments,
} from "../api/emrHandler";
import { resolveMediaUrl } from "../api/axios";

const Colors = {
  green: "#16a34a",
  greenTint: "#dcfce7",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  danger: "#dc2626",
};

function nicknNames(name) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function formatDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function SectionLabel({ children }) {
  return (
    <span
      className="inline-block rounded-full px-3 py-1 text-xs font-semibold"
      style={{ background: Colors.greenTint, color: Colors.green }}
    >
      {children}
    </span>
  );
}

export default function PatientDetailModal({ patientId, onClose }) {
  const [patient, setPatient] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selectedEmr, setSelectedEmr] = useState(null); // currently displayed encounter
  const [prescriptions, setPrescriptions] = useState([]);
  const [switchingEncounter, setSwitchingEncounter] = useState(false);

  const [notesDraft, setNotesDraft] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);

  const [addingEncounter, setAddingEncounter] = useState(false);
  const [eligibleAppointments, setEligibleAppointments] = useState([]);
  const [loadingAppointments, setLoadingAppointments] = useState(false);
  const [newEncounter, setNewEncounter] = useState({ appointment_id: "", diagnosis: "", treatment_plan: "", notes: "" });
  const [savingEncounter, setSavingEncounter] = useState(false);
  const [encounterError, setEncounterError] = useState("");

  const [addingPrescription, setAddingPrescription] = useState(false);
  const [newPrescription, setNewPrescription] = useState({ medication_name: "", dosage: "", frequency: "", duration: "", instructions: "" });
  const [savingPrescription, setSavingPrescription] = useState(false);
  const [prescriptionError, setPrescriptionError] = useState("");

  const loadPatient = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getPatientDetail(patientId);
      setPatient(data);
      setSelectedEmr(data.latest_emr);
      setPrescriptions(data.prescriptions ?? []);
      setNotesDraft(data.latest_emr?.notes ?? "");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    loadPatient();
  }, [loadPatient]);

  const selectEncounter = async (emrId) => {
    if (selectedEmr?.id === emrId) return;
    setSwitchingEncounter(true);
    try {
      const [emr, meds] = await Promise.all([getEmr(emrId), listPrescriptions(emrId)]);
      setSelectedEmr(emr);
      setPrescriptions(meds);
      setNotesDraft(emr.notes ?? "");
      setNotesSaved(false);
      setAddingPrescription(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSwitchingEncounter(false);
    }
  };

  const saveNotes = async () => {
    if (!selectedEmr) return;
    setSavingNotes(true);
    setNotesSaved(false);
    try {
      const updated = await updateEmr(selectedEmr.id, { notes: notesDraft });
      setSelectedEmr(updated);
      setNotesSaved(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingNotes(false);
    }
  };

  const openAddEncounter = async () => {
    setAddingEncounter(true);
    setEncounterError("");
    setLoadingAppointments(true);
    try {
      const data = await listPatientAppointments(patientId);
      const eligible = (data.items ?? []).filter((a) => !a.has_emr);
      setEligibleAppointments(eligible);
      setNewEncounter({ appointment_id: eligible[0]?.id ?? "", diagnosis: "", treatment_plan: "", notes: "" });
    } catch (err) {
      setEncounterError(err.message);
    } finally {
      setLoadingAppointments(false);
    }
  };

  const submitEncounter = async (e) => {
    e.preventDefault();
    if (!newEncounter.appointment_id) return;
    setSavingEncounter(true);
    setEncounterError("");
    try {
      await createEmr({
        appointment_id: Number(newEncounter.appointment_id),
        diagnosis: newEncounter.diagnosis,
        treatment_plan: newEncounter.treatment_plan,
        notes: newEncounter.notes,
      });
      setAddingEncounter(false);
      await loadPatient();
    } catch (err) {
      setEncounterError(err.message);
    } finally {
      setSavingEncounter(false);
    }
  };

  const openAddPrescription = () => {
    setPrescriptionError("");
    setNewPrescription({ medication_name: "", dosage: "", frequency: "", duration: "", instructions: "" });
    setAddingPrescription(true);
  };

  const submitPrescription = async (e) => {
    e.preventDefault();
    if (!selectedEmr) return;
    setSavingPrescription(true);
    setPrescriptionError("");
    try {
      const created = await addPrescription(selectedEmr.id, newPrescription);
      setPrescriptions((list) => [created, ...list]);
      setAddingPrescription(false);
    } catch (err) {
      setPrescriptionError(err.message);
    } finally {
      setSavingPrescription(false);
    }
  };

  const fullName = patient ? `${patient.first_name} ${patient.last_name}`.trim() : "";
  const diagnoses = (selectedEmr?.diagnosis || "")
    .split(",")
    .map((d) => d.trim())
    .filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b px-5 py-4" style={{ borderColor: Colors.cardBorder }}>
          <div>
            <h2 className="text-lg font-bold" style={{ color: Colors.textDark }}>Patient Information</h2>
            <p className="text-xs" style={{ color: Colors.textMute }}>Your safety is Our care</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-700">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm" style={{ color: Colors.textMute }}>
              <Loader2 size={18} className="animate-spin" />
              Loading patient…
            </div>
          ) : error && !patient ? (
            <p className="py-16 text-center text-sm" style={{ color: Colors.danger }}>{error}</p>
          ) : patient ? (
            <>
              {error && (
                <div
                  className="mb-4 rounded-xl px-3 py-2 text-xs"
                  style={{ background: "#fef2f2", border: "1px solid #fecaca", color: Colors.danger }}
                >
                  {error}
                </div>
              )}

              {/* Header */}
              <div
                className="flex flex-col gap-3 rounded-2xl p-3 sm:flex-row sm:items-center sm:justify-between"
                style={{ border: `1px solid ${Colors.cardBorder}` }}
              >
                <div className="flex items-center gap-3">
                  {patient.profile_picture ? (
                    <img src={resolveMediaUrl(patient.profile_picture)} alt={fullName} className="h-14 w-14 rounded-full object-cover" />
                  ) : (
                    <span
                      className="flex h-14 w-14 items-center justify-center rounded-full text-base font-semibold"
                      style={{ background: avatarColor(fullName), color: "#374151" }}
                    >
                      {nicknNames(fullName)}
                    </span>
                  )}
                  <div>
                    <p className="font-semibold" style={{ color: Colors.textDark }}>
                      {fullName}
                      {patient.age != null ? ` · Age: ${patient.age}` : ""}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs" style={{ color: Colors.textMute }}>
                      <MapPin size={12} />
                      {patient.address || "No address on file"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col items-start gap-1.5 sm:items-end">
                  <span
                    className="rounded-full px-2.5 py-1 text-xs font-medium"
                    style={{
                      background: patient.status === "New Patient" ? Colors.greenTint : Colors.amberBg,
                      color: patient.status === "New Patient" ? Colors.green : Colors.amberText,
                    }}
                  >
                    {patient.status}
                  </span>
                  <span className="flex items-center gap-1 text-xs" style={{ color: Colors.textMute }}>
                    <Phone size={12} />
                    {patient.phone || "—"}
                  </span>
                </div>
              </div>

              {/* Last consultation + add encounter */}
              <div className="mt-4 flex items-center justify-between">
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>Last Consultation</p>
                  <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>
                    {formatDate(patient.last_consultation)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddEncounter}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white"
                  style={{ background: Colors.green }}
                >
                  <Plus size={14} />
                  Add Encounter
                </button>
              </div>

              {addingEncounter && (
                <form
                  onSubmit={submitEncounter}
                  className="mt-3 rounded-2xl p-3 text-sm"
                  style={{ border: `1px solid ${Colors.cardBorder}`, background: "#fafafa" }}
                >
                  {loadingAppointments ? (
                    <p className="text-xs" style={{ color: Colors.textMute }}>Loading eligible appointments…</p>
                  ) : eligibleAppointments.length === 0 ? (
                    <p className="text-xs" style={{ color: Colors.textMute }}>
                      No upcoming appointment to attach a new encounter to.
                    </p>
                  ) : (
                    <>
                      <label className="block text-xs font-medium" style={{ color: Colors.textMute }}>Appointment</label>
                      <select
                        value={newEncounter.appointment_id}
                        onChange={(e) => setNewEncounter((s) => ({ ...s, appointment_id: e.target.value }))}
                        className="mt-1 w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm"
                      >
                        {eligibleAppointments.map((a) => (
                          <option key={a.id} value={a.id}>
                            {formatDate(a.schedule_date)} — {a.consultation_type}
                          </option>
                        ))}
                      </select>

                      <label className="mt-2 block text-xs font-medium" style={{ color: Colors.textMute }}>Diagnosis</label>
                      <input
                        value={newEncounter.diagnosis}
                        onChange={(e) => setNewEncounter((s) => ({ ...s, diagnosis: e.target.value }))}
                        className="mt-1 w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm"
                        placeholder="e.g. Bronchitis"
                      />

                      <label className="mt-2 block text-xs font-medium" style={{ color: Colors.textMute }}>Treatment Plan</label>
                      <input
                        value={newEncounter.treatment_plan}
                        onChange={(e) => setNewEncounter((s) => ({ ...s, treatment_plan: e.target.value }))}
                        className="mt-1 w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm"
                      />

                      <label className="mt-2 block text-xs font-medium" style={{ color: Colors.textMute }}>Notes</label>
                      <textarea
                        value={newEncounter.notes}
                        onChange={(e) => setNewEncounter((s) => ({ ...s, notes: e.target.value }))}
                        rows={2}
                        className="mt-1 w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm"
                      />

                      {encounterError && <p className="mt-2 text-xs" style={{ color: Colors.danger }}>{encounterError}</p>}

                      <div className="mt-3 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setAddingEncounter(false)}
                          className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-600"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingEncounter}
                          className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                          style={{ background: Colors.green }}
                        >
                          {savingEncounter ? "Creating…" : "Create Encounter"}
                        </button>
                      </div>
                    </>
                  )}
                  {eligibleAppointments.length === 0 && !loadingAppointments && (
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setAddingEncounter(false)}
                        className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-600"
                      >
                        Close
                      </button>
                    </div>
                  )}
                </form>
              )}

              {/* Clinical Notes */}
              <div className="mt-5">
                <SectionLabel>Clinical Notes</SectionLabel>
                <textarea
                  value={notesDraft}
                  onChange={(e) => {
                    setNotesDraft(e.target.value);
                    setNotesSaved(false);
                  }}
                  disabled={!selectedEmr || switchingEncounter}
                  rows={4}
                  placeholder={selectedEmr ? "Add clinical notes for this encounter…" : "No encounter selected."}
                  className="mt-2 w-full rounded-xl border border-gray-200 p-3 text-sm disabled:bg-gray-50"
                />
                <div className="mt-1.5 flex items-center justify-end gap-2">
                  {notesSaved && <span className="text-xs" style={{ color: Colors.green }}>Saved</span>}
                  <button
                    type="button"
                    onClick={saveNotes}
                    disabled={!selectedEmr || savingNotes || switchingEncounter}
                    className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                    style={{ background: Colors.green }}
                  >
                    <Save size={13} />
                    {savingNotes ? "Saving…" : "Save"}
                  </button>
                </div>
              </div>

              {/* Diagnoses / Allergies / Other History */}
              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <SectionLabel>Diagnoses</SectionLabel>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {diagnoses.length ? (
                      diagnoses.map((d, i) => (
                        <span key={i} className="rounded-full bg-gray-100 px-2.5 py-1 text-xs" style={{ color: Colors.textDark }}>
                          {d}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs" style={{ color: Colors.textMute }}>Not recorded</span>
                    )}
                  </div>
                </div>
                <div>
                  <SectionLabel>Allergies</SectionLabel>
                  <p className="mt-2 text-xs" style={{ color: Colors.textMute }}>Not recorded</p>
                </div>
                <div>
                  <SectionLabel>Other History</SectionLabel>
                  <p className="mt-2 text-xs" style={{ color: Colors.textMute }}>Not recorded</p>
                </div>
              </div>

              {/* Medication / Recent Vitals */}
              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <SectionLabel>Medication</SectionLabel>
                    <button
                      type="button"
                      onClick={openAddPrescription}
                      disabled={!selectedEmr}
                      className="flex items-center gap-1 text-xs font-semibold disabled:opacity-40"
                      style={{ color: Colors.green }}
                    >
                      <Plus size={13} />
                      Add
                    </button>
                  </div>
                  {prescriptions.length ? (
                    <ul className="mt-2 space-y-2">
                      {prescriptions.map((rx) => (
                        <li key={rx.id} className="text-xs" style={{ color: Colors.textDark }}>
                          <p className="font-semibold" style={{ color: "#2563eb" }}>{rx.medication_name}</p>
                          <p style={{ color: Colors.textMute }}>{rx.dosage}</p>
                          <p style={{ color: Colors.textMute }}>
                            {rx.frequency}{rx.duration ? ` · ${rx.duration}` : ""}
                          </p>
                          {rx.instructions && <p style={{ color: Colors.textMute }}>{rx.instructions}</p>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs" style={{ color: Colors.textMute }}>No medication recorded</p>
                  )}

                  {addingPrescription && (
                    <form
                      onSubmit={submitPrescription}
                      className="mt-2 rounded-xl p-2.5 text-xs"
                      style={{ border: `1px solid ${Colors.cardBorder}`, background: "#fafafa" }}
                    >
                      <input
                        value={newPrescription.medication_name}
                        onChange={(e) => setNewPrescription((s) => ({ ...s, medication_name: e.target.value }))}
                        required
                        placeholder="Medication name"
                        className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs"
                      />
                      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                        <input
                          value={newPrescription.dosage}
                          onChange={(e) => setNewPrescription((s) => ({ ...s, dosage: e.target.value }))}
                          required
                          placeholder="Dosage"
                          className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs"
                        />
                        <input
                          value={newPrescription.frequency}
                          onChange={(e) => setNewPrescription((s) => ({ ...s, frequency: e.target.value }))}
                          required
                          placeholder="Frequency"
                          className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs"
                        />
                      </div>
                      <input
                        value={newPrescription.duration}
                        onChange={(e) => setNewPrescription((s) => ({ ...s, duration: e.target.value }))}
                        required
                        placeholder="Duration (e.g. 7 days)"
                        className="mt-1.5 w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs"
                      />
                      <textarea
                        value={newPrescription.instructions}
                        onChange={(e) => setNewPrescription((s) => ({ ...s, instructions: e.target.value }))}
                        rows={2}
                        placeholder="Instructions (optional)"
                        className="mt-1.5 w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs"
                      />

                      {prescriptionError && <p className="mt-1.5" style={{ color: Colors.danger }}>{prescriptionError}</p>}

                      <div className="mt-2 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setAddingPrescription(false)}
                          className="rounded-lg border border-gray-300 px-2.5 py-1 font-medium text-gray-600"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingPrescription}
                          className="rounded-lg px-2.5 py-1 font-semibold text-white disabled:opacity-60"
                          style={{ background: Colors.green }}
                        >
                          {savingPrescription ? "Saving…" : "Add Prescription"}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
                <div>
                  <SectionLabel>Recent Vitals</SectionLabel>
                  <div className="mt-2 space-y-0.5 text-xs" style={{ color: Colors.textMute }}>
                    <p>height:</p>
                    <p>weight:</p>
                    <p>temperature:</p>
                    <p>Bp:</p>
                    <p>Pulse:</p>
                  </div>
                </div>
              </div>

              {/* Encounters */}
              <div className="mt-5">
                <SectionLabel>Encounters</SectionLabel>
                <div className="mt-2 space-y-1.5">
                  {patient.encounters.length ? (
                    patient.encounters.map((enc) => (
                      <button
                        key={enc.id}
                        type="button"
                        onClick={() => selectEncounter(enc.id)}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition"
                        style={{
                          background: selectedEmr?.id === enc.id ? Colors.greenTint : "#f7f9fb",
                          color: selectedEmr?.id === enc.id ? Colors.green : Colors.textDark,
                        }}
                      >
                        <span>{enc.consultation_type || "Encounter"}</span>
                        <span style={{ color: Colors.textMute }}>{formatDate(enc.schedule_date)}</span>
                      </button>
                    ))
                  ) : (
                    <p className="text-xs" style={{ color: Colors.textMute }}>No encounters recorded yet.</p>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

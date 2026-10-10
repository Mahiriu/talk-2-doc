import { useState, useEffect, useCallback } from "react";
import { useNavigate, Link } from "react-router-dom";
import { X, Phone, MapPin, Plus, Loader2, FileText, FilePlus2 } from "lucide-react";
import {
  getPatientDetail,
  addPrescription,
  createEmr,
} from "../api/emrHandler";
import { resolveMediaUrl } from "../api/axios";
import EmrNameDateModal from "./EmrNameDateModal";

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
  const navigate = useNavigate();
  const [patient, setPatient] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selectedEmr, setSelectedEmr] = useState(null); // latest encounter — the prescription target
  const [prescriptions, setPrescriptions] = useState([]);

  const [namingEmr, setNamingEmr] = useState(false);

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
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    loadPatient();
  }, [loadPatient]);

  // A standalone EMR — not tied to any specific booked appointment, so this
  // works for a patient with no upcoming/past meeting at all. The naming
  // modal collects a name + date, creates the record, then hands off to the
  // same EMR page (every SOAP-form field plus the digital signature) used
  // by the appointment-linked flow.
  const handleCreateEmr = async ({ name, date }) => {
    try {
      const created = await createEmr({ patient_id: patientId, name, visit_date: date });
      navigate(`/emr/record/${created.id}`);
    } catch (err) {
      setError(err.message);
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

  return (
    <>
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg sm:max-w-xl md:max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b px-5 py-4" style={{ borderColor: Colors.cardBorder }}>
          <div className="min-w-0 pr-2">
            <h2 className="text-lg font-bold truncate" style={{ color: Colors.textDark }}>Patient Information</h2>
            <p className="text-xs" style={{ color: Colors.textMute }}>Your safety is Our care</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="shrink-0 rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6">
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
                className="flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
                style={{ border: `1px solid ${Colors.cardBorder}` }}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {patient.profile_picture ? (
                    <img src={resolveMediaUrl(patient.profile_picture)} alt={fullName} className="h-14 w-14 shrink-0 rounded-full object-cover" />
                  ) : (
                    <span
                      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-base font-semibold"
                      style={{ background: avatarColor(fullName), color: "#374151" }}
                    >
                      {nicknNames(fullName)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-sm sm:text-base" style={{ color: Colors.textDark }} title={fullName}>
                      {fullName}
                      {patient.age != null ? ` · Age: ${patient.age}` : ""}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs truncate" style={{ color: Colors.textMute }} title={patient.address || ""}>
                      <MapPin size={12} className="shrink-0" />
                      <span className="truncate">{patient.address || "No address on file"}</span>
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
                  <span className="flex items-center gap-1 text-xs" style={{ color: Colors.textMute }}>
                    <Phone size={12} className="shrink-0" />
                    <span className="break-all">{patient.phone || "—"}</span>
                  </span>
                </div>
              </div>

              {/* Last consultation + add encounter */}
              <div className="mt-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs" style={{ color: Colors.textMute }}>Last Consultation</p>
                  <p className="text-sm font-semibold truncate" style={{ color: Colors.textDark }}>
                    {formatDate(patient.last_consultation)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setNamingEmr(true)}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition hover:opacity-90"
                  style={{ background: Colors.green }}
                >
                  <Plus size={14} />
                  Add EMR
                </button>
              </div>

              {/* Medication */}
              <div className="mt-5 grid grid-cols-1 gap-4">
                <div className="min-w-0">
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
                        <li key={rx.id} className="min-w-0 rounded-lg p-2.5 text-xs" style={{ background: "#f8fafc", border: `1px solid ${Colors.cardBorder}`, color: Colors.textDark }}>
                          <p className="break-words [overflow-wrap:anywhere] font-semibold" style={{ color: "#2563eb" }}>{rx.medication_name}</p>
                          <p className="break-words [overflow-wrap:anywhere] mt-0.5" style={{ color: Colors.textMute }}>{rx.dosage}</p>
                          <p className="break-words [overflow-wrap:anywhere] mt-0.5" style={{ color: Colors.textMute }}>
                            {rx.frequency}{rx.duration ? ` · ${rx.duration}` : ""}
                          </p>
                          {rx.instructions && <p className="break-words [overflow-wrap:anywhere] mt-1 italic" style={{ color: Colors.textMute }}>{rx.instructions}</p>}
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
              </div>

              {/* Encounters — each opens the full EMR page (view/edit + signature) */}
              <div className="mt-5">
                <SectionLabel>Encounters</SectionLabel>
                <div className="mt-2 space-y-2">
                  {patient.encounters.length ? (
                    patient.encounters.map((enc) => (
                      <Link
                        key={enc.id}
                        to={enc.appointment_id ? `/emr/${enc.appointment_id}` : `/emr/record/${enc.id}`}
                        className="group flex w-full min-w-0 items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-xs transition hover:bg-slate-100"
                        style={{ background: "#f7f9fb", color: Colors.textDark }}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="shrink-0">
                            {enc.signed_at ? <FileText size={14} style={{ color: Colors.green }} /> : <FilePlus2 size={14} style={{ color: Colors.textMute }} />}
                          </span>
                          <span
                            className="min-w-0 flex-1 truncate [overflow-wrap:anywhere] font-medium text-slate-800"
                            title={enc.consultation_type || "Encounter"}
                          >
                            {enc.consultation_type || "Encounter"}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className="shrink-0 rounded-full px-2 py-0.5 text-[0.625rem] font-semibold"
                            style={
                              enc.signed_at
                                ? { background: Colors.greenTint, color: Colors.green }
                                : { background: Colors.amberBg, color: Colors.amberText }
                            }
                          >
                            {enc.signed_at ? "Signed" : "Draft"}
                          </span>
                          <span className="shrink-0 whitespace-nowrap text-slate-500">{formatDate(enc.schedule_date)}</span>
                        </div>
                      </Link>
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

    <EmrNameDateModal
      open={namingEmr}
      onClose={() => setNamingEmr(false)}
      onConfirm={handleCreateEmr}
      title="Name this EMR"
      subtitle={`Create a new record for ${fullName || "this patient"}.`}
      confirmLabel="Create Record"
    />
    </>
  );
}

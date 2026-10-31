import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import SignatureCanvas from "react-signature-canvas";
import {
  ArrowLeft, Loader2, Save, PenLine, Upload, X, RotateCcw, Plus, Trash2, FlaskConical, Send, History, Lock, Ban, FilePen, ClipboardList, BookmarkPlus, Download,
} from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import { getAppointmentDetail } from "../api/doctorAppointmentHandler";
import { getMyDoctorProfile } from "../api/doctorProfileHandler";
import {
  getEmr,
  getEmrExport,
  createEmr,
  updateEmr,
  amendEmr,
  signEmr,
  voidRecordItem,
  listHealthHistoryChanges,
  listPrescriptions,
  listPrescriptionFiles,
  uploadPrescriptionFile,
  deletePrescriptionFile,
  addPrescription,
  deletePrescription,
  getPatientHealthHistory,
  listLabRequests,
  addLabRequest,
  deleteLabRequest,
  listReferrals,
  addReferral,
  deleteReferral,
} from "../api/emrHandler";
import { resolveMediaUrl } from "../api/axios";
import DatePicker from "../components/DatePicker";
import PrescriptionFileRow from "../components/PrescriptionFileRow";
import LabRequestModal from "../components/LabRequestModal";
import ReferralModal from "../components/ReferralModal";
import { hasAiScribeContent } from "../utils/aiScribe";
import { downloadMedicalRecordPdf } from "../utils/medicalRecordPdf";
import { LAB_TESTS } from "../constants/labTests";
import { EMPTY_ROS, toRos } from "../constants/reviewOfSystems";
import ReviewOfSystemsChecklist from "../components/ReviewOfSystemsChecklist";
import EmrRevisionHistory from "../components/EmrRevisionHistory";
import UseTemplateModal from "../components/UseTemplateModal";
import PrescriptionTemplateEditor from "../components/PrescriptionTemplateEditor";
import { parsePrescription, cleanText } from "../constants/prescriptionOptions";

const Colors = {
  headerBg: "#d9ebef",
  green: "#16a34a",
  greenTint: "#dcfce7",
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  danger: "#dc2626",
};

// The disabled: styles are the read-only look of a signed (locked) record,
// whose fields sit inside a disabled <fieldset>.
const softInput =
  "w-full rounded-lg border bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100 disabled:cursor-default disabled:border-transparent disabled:bg-slate-100/70 disabled:text-slate-700";
const softTextarea = `${softInput} resize-y`;

const EMPTY_SOCIAL = { tobacco_packs_per_day: "", tobacco_years: "", alcohol_drinks_per: "", alcohol_period: "", drugs: "" };
const EMPTY_PRESCRIPTION = { medication_name: "", dosage: "", frequency: "", duration: "", instructions: "" };

const EMPTY_FORM = {
  name: "",
  visit_date: "",
  patient_type: "",
  facility: "",
  room: "",
  pharmacy: "",
  is_pregnant: null,
  is_breastfeeding: null,
  lmp: "",
  chief_complaint: "",
  hpi_onset: "",
  hpi_description: "",
  hpi_severity: "",
  hpi_worse_when: "",
  hpi_better_when: "",
  allergies: "",
  nkda: false,
  past_medical_surgical: "",
  review_of_systems: "",
  ros_checklist: EMPTY_ROS,
  social_history: { ...EMPTY_SOCIAL },
  diagnosis: "",
  notes: "",
};

function formatDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

// Shared by both entry points (an appointment-linked EMR that already
// exists, and a standalone one loaded directly by id) — builds the editable
// form state from whatever the backend returned for this record.
function formToEmr(data) {
  return {
    name: data.name || "",
    visit_date: data.visit_date || "",
    patient_type: data.patient_type || "",
    facility: data.facility || "",
    room: data.room || "",
    pharmacy: data.pharmacy || "",
    is_pregnant: data.is_pregnant,
    is_breastfeeding: data.is_breastfeeding,
    lmp: data.lmp || "",
    chief_complaint: data.chief_complaint || "",
    hpi_onset: data.hpi_onset || "",
    hpi_description: data.hpi_description || "",
    hpi_severity: data.hpi_severity ?? "",
    hpi_worse_when: data.hpi_worse_when || "",
    hpi_better_when: data.hpi_better_when || "",
    allergies: data.allergies || "",
    nkda: !!data.nkda,
    past_medical_surgical: data.past_medical_surgical || "",
    review_of_systems: data.review_of_systems || "",
    ros_checklist: toRos(data.ros_checklist),
    social_history: { ...EMPTY_SOCIAL, ...(data.social_history || {}) },
    diagnosis: data.diagnosis || "",
    notes: data.notes || "",
  };
}

// react-signature-canvas's own getTrimmedCanvas() depends on the
// "trim-canvas" package, whose CJS/ESM interop breaks under Vite's dev
// bundler (throws "is not a function") — crashing the click handler before
// it ever reaches onSign. Trim the drawn strokes ourselves instead so
// signing doesn't depend on that broken import.
function trimTransparentCanvas(canvas) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const { data } = ctx.getImageData(0, 0, width, height);

  let top = null, bottom = null, left = null, right = null;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] !== 0) {
        if (top === null) top = y;
        bottom = y;
        if (left === null || x < left) left = x;
        if (right === null || x > right) right = x;
      }
    }
  }
  if (top === null) return canvas;

  const trimmedWidth = right - left + 1;
  const trimmedHeight = bottom - top + 1;
  const trimmed = document.createElement("canvas");
  trimmed.width = trimmedWidth;
  trimmed.height = trimmedHeight;
  trimmed.getContext("2d").drawImage(canvas, left, top, trimmedWidth, trimmedHeight, 0, 0, trimmedWidth, trimmedHeight);
  return trimmed;
}

function Card({ title, required, children }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm sm:p-6" style={{ border: `1px solid ${Colors.cardBorder}` }}>
      {title && (
        <h2 className="mb-4 text-sm font-bold uppercase tracking-wide" style={{ color: Colors.textDark }}>
          {title}
          {required && (
            <span className="ml-1 normal-case" style={{ color: Colors.danger }}>
              *
            </span>
          )}
        </h2>
      )}
      {children}
    </div>
  );
}

function Field({ label, children, className = "" }) {
  return (
    <div className={className}>
      <label className="mb-1.5 block text-xs font-semibold" style={{ color: Colors.textMute }}>
        {label}
      </label>
      {children}
    </div>
  );
}

function YesNoPills({ value, onChange }) {
  return (
    <div className="flex gap-2">
      {[
        { v: true, label: "Yes" },
        { v: false, label: "No" },
      ].map((opt) => (
        <button
          key={String(opt.v)}
          type="button"
          onClick={() => onChange(value === opt.v ? null : opt.v)}
          className="rounded-full border px-4 py-1.5 text-xs font-semibold transition"
          style={
            value === opt.v
              ? { background: Colors.greenTint, borderColor: Colors.green, color: Colors.green }
              : { borderColor: Colors.cardBorder, color: Colors.textMute }
          }
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

// Signature capture — draw on a pad or upload an existing image; either path
// hands back a single File that gets POSTed to /emr/{id}/sign. The doctor
// signs once and that same image renders under both signature lines on the
// finished record (this app has no separate clinical-staff role).
function SignatureModal({ onClose, onSign, signing, signError, aiContent = false }) {
  // Records with AI Scribe notes need one more confirmation before signing.
  const [aiReviewed, setAiReviewed] = useState(false);
  const [tab, setTab] = useState("draw");
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadPreview, setUploadPreview] = useState(null);
  const [drawFile, setDrawFile] = useState(null);
  const [drawPreview, setDrawPreview] = useState(null);
  // isEmpty() is imperative and doesn't trigger re-renders on its own, so the
  // pad's onEnd callback (fires once per completed stroke) is what actually
  // detects a signature and flips this — without it the button never
  // re-evaluates and stays stuck disabled even after the doctor signs.
  const [hasSignature, setHasSignature] = useState(false);
  const padRef = useRef(null);

  const switchTab = (key) => {
    setTab(key);
    // The pad unmounts (and loses its strokes) whenever the draw tab isn't
    // shown, so any "has signed" state tied to it goes stale too.
    if (key !== "draw") {
      setHasSignature(false);
      setDrawFile(null);
      setDrawPreview(null);
    }
  };

  const handleUploadChange = (e) => {
    const file = e.target.files?.[0] || null;
    setUploadFile(file);
    setUploadPreview(file ? URL.createObjectURL(file) : null);
  };

  const captureDrawnFile = (cb) => {
    if (!padRef.current || padRef.current.isEmpty()) return;
    const canvas = trimTransparentCanvas(padRef.current.getCanvas());
    canvas.toBlob((blob) => {
      if (blob) cb(blob);
    }, "image/png");
  };

  // Optional — lets the doctor see exactly what will be saved before
  // finalizing. Not required to enable the Sign & Finalize button below.
  const capturePreview = () => {
    captureDrawnFile((blob) => {
      setDrawFile(new File([blob], "signature.png", { type: "image/png" }));
      setDrawPreview(URL.createObjectURL(blob));
    });
  };

  const redraw = () => {
    setDrawFile(null);
    setDrawPreview(null);
    setHasSignature(false);
    padRef.current?.clear();
  };

  const clearPad = () => {
    padRef.current?.clear();
    setHasSignature(false);
  };

  const handleSubmit = () => {
    if (tab === "draw") {
      if (drawFile) {
        onSign(drawFile);
      } else {
        captureDrawnFile((blob) => onSign(new File([blob], "signature.png", { type: "image/png" })));
      }
    } else if (uploadFile) {
      onSign(uploadFile);
    }
  };

  const canSubmit = (tab === "draw" ? hasSignature || !!drawFile : !!uploadFile) && (!aiContent || aiReviewed);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold" style={{ color: Colors.textDark }}>
            Sign &amp; Finalize
          </h3>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={18} style={{ color: Colors.textMute }} />
          </button>
        </div>

        {aiContent && (
          <label className="mb-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <input
              type="checkbox"
              checked={aiReviewed}
              onChange={(e) => setAiReviewed(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-teal-600"
            />
            <span>
              <span className="font-semibold">This record includes notes drafted by AI Scribe.</span> I&apos;ve reviewed
              them and they&apos;re accurate. Signing makes them final.
            </span>
          </label>
        )}

        <div className="mb-3 inline-flex w-full rounded-full p-1" style={{ background: "#eef2f4" }}>
          {[
            { key: "draw", label: "Draw", Icon: PenLine },
            { key: "upload", label: "Upload", Icon: Upload },
          ].map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => switchTab(key)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition"
              style={tab === key ? { background: "#fff", color: Colors.textDark } : { color: Colors.textMute }}
            >
              <Icon size={13} />
              {label}
            </button>
          ))}
        </div>

        {tab === "draw" ? (
          <div>
            {drawPreview ? (
              <>
                <div className="overflow-hidden rounded-xl border p-2" style={{ borderColor: Colors.cardBorder }}>
                  <img src={drawPreview} alt="Signature preview" className="h-40 w-full object-contain" />
                </div>
                <button
                  type="button"
                  onClick={redraw}
                  className="mt-2 flex items-center gap-1 text-xs font-medium"
                  style={{ color: Colors.textMute }}
                >
                  <RotateCcw size={12} />
                  Redraw
                </button>
              </>
            ) : (
              <>
                <div className="overflow-hidden rounded-xl border" style={{ borderColor: Colors.cardBorder }}>
                  <SignatureCanvas
                    ref={padRef}
                    penColor="#1f2731"
                    onEnd={() => setHasSignature(true)}
                    canvasProps={{ className: "w-full", style: { width: "100%", height: 160, touchAction: "none" } }}
                  />
                </div>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={clearPad}
                    className="flex items-center gap-1 text-xs font-medium"
                    style={{ color: Colors.textMute }}
                  >
                    <RotateCcw size={12} />
                    Clear
                  </button>
                  <button type="button" onClick={capturePreview} className="text-xs font-semibold" style={{ color: Colors.green }}>
                    Preview signature
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div>
            <input
              type="file"
              accept="image/*"
              onChange={handleUploadChange}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-full file:border-0 file:bg-teal-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-teal-700"
            />
            {uploadPreview && (
              <img src={uploadPreview} alt="Signature preview" className="mt-3 h-24 rounded-lg border object-contain p-2" style={{ borderColor: Colors.cardBorder }} />
            )}
          </div>
        )}

        {signError && (
          <p className="mt-3 text-xs" style={{ color: Colors.danger }}>
            {signError}
          </p>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-4 py-2 text-xs font-medium"
            style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={signing || !canSubmit}
            className="rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            style={{ background: Colors.green }}
          >
            {signing ? "Signing…" : "Sign & Finalize"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Voiding an item on a signed record: it stays on the record, crossed out,
// with the reason, and the patient stops seeing it.
function VoidItemModal({ target, onClose, onVoid }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!reason.trim()) {
      setError("Add a reason for voiding.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onVoid(reason.trim());
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold" style={{ color: Colors.textDark }}>Void {target.noun}</h3>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={18} style={{ color: Colors.textMute }} />
          </button>
        </div>
        <p className="mb-3 text-xs" style={{ color: Colors.textMute }}>
          <span className="font-semibold" style={{ color: Colors.textDark }}>{target.label}</span> stays on this signed record,
          marked voided with your reason, and is removed from the patient&apos;s list.
        </p>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          autoFocus
          className={softTextarea}
          placeholder="Reason, e.g. wrong dose entered"
        />
        {error && <p className="mt-2 text-xs" style={{ color: Colors.danger }}>{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-xs font-medium" style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}>
            Cancel
          </button>
          <button type="button" onClick={submit} disabled={busy} className="rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50" style={{ background: Colors.danger }}>
            {busy ? "Voiding…" : "Void"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Remove (draft) or void (signed) button on a prescription / lab / referral row,
// or the voided note once it's voided.
function ItemAction({ item, signed, onRemove, onVoid, label }) {
  if (item.voided_at) return null;
  return signed ? (
    <button type="button" onClick={onVoid} className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-slate-400 hover:text-red-500">
      <Ban size={13} />
      Void
    </button>
  ) : (
    <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="shrink-0 text-slate-400 hover:text-red-500">
      <Trash2 size={14} />
    </button>
  );
}

function VoidedNote({ item }) {
  if (!item.voided_at) return null;
  return (
    <p className="mt-1 text-xs font-medium text-red-600">
      Voided {new Date(item.voided_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
      {item.void_reason ? ` · ${item.void_reason}` : ""}
    </p>
  );
}

function SignatureBlock({ label, emr }) {
  return (
    <div className="rounded-xl border p-3" style={{ borderColor: Colors.cardBorder }}>
      <p className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-wide" style={{ color: Colors.textMute }}>
        {label}
      </p>
      <div className="flex h-16 items-end border-b" style={{ borderColor: Colors.cardBorder }}>
        {emr.signature_url && (
          <img src={resolveMediaUrl(emr.signature_url)} alt="Signature" className="h-16 object-contain" />
        )}
      </div>
      <p className="mt-1.5 text-xs font-semibold" style={{ color: Colors.textDark }}>
        {emr.signed_by_name}
        {emr.signed_by_license ? ` · Lic. ${emr.signed_by_license}` : ""}
      </p>
      <p className="text-[0.6875rem]" style={{ color: Colors.textMute }}>
        Signed {new Date(emr.signed_at).toLocaleString()}
      </p>
    </div>
  );
}

export default function EmrForm() {
  useRoleGuard(["doctor"]);
  // Two entry points share this page: /emr/:appointmentId for a record tied
  // to a specific booked appointment (existing flow), and
  // /emr/record/:emrId for a standalone one (doctor's "Add EMR" with no
  // meeting, or an AI Scribe insert) — see PatientDetailModal/ScribeNotesModal.
  // The standalone route always names an EMR that already exists (created by
  // the naming modal right before navigating here), so `emr` is never null
  // once loading finishes successfully.
  const { appointmentId, emrId } = useParams();
  const standalone = !!emrId;
  const navigate = useNavigate();

  const [appointment, setAppointment] = useState(null);
  const [emr, setEmr] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState(false);

  const [showSignModal, setShowSignModal] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState("");

  // Signed records are locked; "Amend record" unlocks the form until the
  // amendment (with its reason) is saved or cancelled.
  const [amending, setAmending] = useState(false);
  const [amendReason, setAmendReason] = useState("");
  const [amendError, setAmendError] = useState("");
  const [amendSaving, setAmendSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const [voidTarget, setVoidTarget] = useState(null);
  const [historyChanges, setHistoryChanges] = useState([]);

  const [prescriptions, setPrescriptions] = useState([]);
  const [prescriptionFiles, setPrescriptionFiles] = useState([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [fileError, setFileError] = useState("");
  const fileInputRef = useRef(null);
  const [addingPrescription, setAddingPrescription] = useState(false);
  // Prescription templates (the Prescriptions page): pick one to add, or save
  // this record's prescriptions as a new one.
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [templateDraft, setTemplateDraft] = useState(null);
  const [templateNote, setTemplateNote] = useState("");
  const [newPrescription, setNewPrescription] = useState(EMPTY_PRESCRIPTION);
  const [savingPrescription, setSavingPrescription] = useState(false);
  const [prescriptionError, setPrescriptionError] = useState("");

  // Lab requests on this visit (optional; not needed for signing).
  const [labRequests, setLabRequests] = useState([]);
  const [labOpen, setLabOpen] = useState(false);
  const [labError, setLabError] = useState("");

  // Referrals to another facility or specialist (optional too).
  const [referrals, setReferrals] = useState([]);
  const [referralOpen, setReferralOpen] = useState(false);
  const [referralError, setReferralError] = useState("");

  // Snapshot of `form` as it exists on the backend right now — refreshed
  // after every successful load/save/sign. Diverging from it means the
  // doctor has typed something that only lives in this tab, so closing or
  // navigating away would silently lose it (see the beforeunload guard
  // below and handleSign's save-before-sign fix).
  const savedFormRef = useRef(EMPTY_FORM);
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    setIsDirty(JSON.stringify(form) !== JSON.stringify(savedFormRef.current));
  }, [form]);

  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      if (standalone) {
        const [data, rx, files, healthHistory, labs, refs] = await Promise.all([
          getEmr(emrId),
          listPrescriptions(emrId).catch(() => []),
          listPrescriptionFiles(emrId).catch(() => []),
          getPatientHealthHistory({ patientId: emrId ? undefined : undefined }).catch(() => null),
          listLabRequests(emrId).catch(() => []),
          listReferrals(emrId).catch(() => []),
        ]);
        setEmr(data);
        setPrescriptions(rx);
        setPrescriptionFiles(files);
        setLabRequests(labs);
        setReferrals(refs);
        const loadedForm = formToEmr(data);
        setForm(loadedForm);
        savedFormRef.current = loadedForm;
        return;
      }

      const [appt, profile] = await Promise.all([
        getAppointmentDetail(appointmentId),
        getMyDoctorProfile().catch(() => null),
      ]);
      setAppointment(appt);

      const healthHistory = await getPatientHealthHistory({
        patientId: appt.patient_id,
        doctorId: appt.doctor_id,
      }).catch(() => null);

      if (appt.has_emr && appt.emr_id) {
        const [data, rx, files, labs, refs] = await Promise.all([
          getEmr(appt.emr_id),
          listPrescriptions(appt.emr_id).catch(() => []),
          listPrescriptionFiles(appt.emr_id).catch(() => []),
          listLabRequests(appt.emr_id).catch(() => []),
          listReferrals(appt.emr_id).catch(() => []),
        ]);
        setEmr(data);
        setPrescriptions(rx);
        setPrescriptionFiles(files);
        setLabRequests(labs);
        setReferrals(refs);
        const loadedForm = formToEmr(data);
        // If the EMR is a draft and patient updated their health history, sync fields if not already populated
        if (healthHistory && !data.signed_at) {
          if (!loadedForm.pharmacy && healthHistory.pharmacy) loadedForm.pharmacy = healthHistory.pharmacy;
          if (!loadedForm.room && healthHistory.room) loadedForm.room = healthHistory.room;
          if (loadedForm.is_pregnant === null && healthHistory.is_pregnant !== null) loadedForm.is_pregnant = healthHistory.is_pregnant;
          if (loadedForm.is_breastfeeding === null && healthHistory.is_breastfeeding !== null) loadedForm.is_breastfeeding = healthHistory.is_breastfeeding;
          if (!loadedForm.lmp && healthHistory.lmp) loadedForm.lmp = healthHistory.lmp;
          if (!loadedForm.allergies && healthHistory.allergies) loadedForm.allergies = healthHistory.allergies;
          if (!loadedForm.nkda && healthHistory.nkda) loadedForm.nkda = healthHistory.nkda;
          if (!loadedForm.past_medical_surgical && healthHistory.past_medical_surgical) loadedForm.past_medical_surgical = healthHistory.past_medical_surgical;
          if (!loadedForm.social_history.tobacco_packs_per_day && healthHistory.social_history?.tobacco_packs_per_day) {
            loadedForm.social_history = { ...EMPTY_SOCIAL, ...healthHistory.social_history };
          }
        }
        setForm(loadedForm);
        savedFormRef.current = loadedForm;
      } else {
        if (appt.status !== "completed") {
          setLoadError(
            appt.status === "cancelled" || appt.status === "canceled_refunded" || appt.status === "cancellation_requested"
              ? "Cannot create an EMR for a cancelled appointment. EMRs can only be produced after a successful, concluded consultation."
              : "EMRs can only be produced after a successful, concluded consultation."
          );
          return;
        }
        setForm((f) => {
          const next = {
            ...f,
            facility: profile?.practice_location || "",
            pharmacy: healthHistory?.pharmacy || "",
            room: healthHistory?.room || "",
            is_pregnant: healthHistory?.is_pregnant ?? null,
            is_breastfeeding: healthHistory?.is_breastfeeding ?? null,
            lmp: healthHistory?.lmp || "",
            allergies: healthHistory?.allergies || "",
            nkda: !!healthHistory?.nkda,
            past_medical_surgical: healthHistory?.past_medical_surgical || "",
            social_history: { ...EMPTY_SOCIAL, ...(healthHistory?.social_history || {}) },
          };
          savedFormRef.current = next;
          return next;
        });
      }
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [appointmentId, emrId, standalone]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Who changed the patient's health history (allergies etc.) and when —
  // patients can edit it themselves while booking.
  const historyPatientId = appointment?.patient_id ?? emr?.patient_id;
  useEffect(() => {
    if (!historyPatientId) return undefined;
    let active = true;
    listHealthHistoryChanges({ patientId: historyPatientId })
      .then((rows) => active && setHistoryChanges(rows))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [historyPatientId, emr?.current_version]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setSocial = (key) => (e) =>
    setForm((f) => ({ ...f, social_history: { ...f.social_history, [key]: e.target.value } }));

  const buildPayload = () => ({
    ...form,
    hpi_severity: form.hpi_severity === "" ? null : Number(form.hpi_severity),
    lmp: form.lmp || null,
    // An empty date isn't a date to the API; null leaves it unchanged.
    visit_date: form.visit_date || null,
  });

  const handleSaveDraft = async () => {
    if (!form.diagnosis.trim()) {
      setSaveError("Diagnosis is required.");
      setSaveSuccess(false);
      return;
    }
    setSaving(true);
    setSaveError("");
    setSaveSuccess(false);
    try {
      if (!standalone && !emr && appointment?.status !== "completed") {
        setSaveError("EMRs can only be produced after a successful, concluded consultation.");
        return;
      }
      if (emr) {
        const updated = await updateEmr(emr.id, buildPayload());
        setEmr(updated);
      } else {
        const created = await createEmr({ appointment_id: Number(appointmentId), ...buildPayload() });
        setEmr(created);
      }
      savedFormRef.current = form;
      setSaveSuccess(true);
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSign = async (file) => {
    if (!form.diagnosis.trim()) {
      setSignError("Add a diagnosis before signing.");
      return;
    }
    setSigning(true);
    setSignError("");
    try {
      if (!standalone && !emr && appointment?.status !== "completed") {
        setSignError("EMRs can only be produced after a successful, concluded consultation.");
        return;
      }
      // sign_emr only ever touches the signature fields (see medical_records
      // api.py) — it never writes patient_type/diagnosis/notes/etc. Signing
      // straight from here without saving first would finalize the record
      // against whatever was last explicitly saved (often still blank),
      // not what's actually on screen, silently dropping every unsaved
      // field the doctor just typed. Persist the current form first so
      // "Sign & Finalize" always finalizes exactly what's visible.
      const current = emr
        ? await updateEmr(emr.id, buildPayload())
        : await createEmr({ appointment_id: Number(appointmentId), ...buildPayload() });
      setEmr(current);
      savedFormRef.current = form;
      const updated = await signEmr(current.id, file);
      setEmr(updated);
      setShowSignModal(false);
    } catch (err) {
      setSignError(err.message);
    } finally {
      setSigning(false);
    }
  };

  const startAmend = () => {
    setAmendError("");
    setAmendReason("");
    setSaveSuccess(false);
    setAmending(true);
  };

  const cancelAmend = () => {
    setForm(savedFormRef.current);
    setAmending(false);
    setAmendError("");
  };

  const handleAmend = async () => {
    if (!amendReason.trim()) {
      setAmendError("Say why you're amending this record.");
      return;
    }
    if (!form.diagnosis.trim()) {
      setAmendError("A signed record needs a diagnosis.");
      return;
    }
    setAmendSaving(true);
    setAmendError("");
    try {
      const updated = await amendEmr(emr.id, { ...buildPayload(), reason: amendReason.trim() });
      setEmr(updated);
      const saved = formToEmr(updated);
      setForm(saved);
      savedFormRef.current = saved;
      setAmending(false);
      setAmendReason("");
      setSaveSuccess(true);
    } catch (err) {
      setAmendError(err.message);
    } finally {
      setAmendSaving(false);
    }
  };

  // Adding to or voiding on a signed record amends it — refresh the header
  // (amended by/at, version) without touching the form.
  const refreshRecordMeta = () => {
    if (emr?.signed_at) getEmr(emr.id).then(setEmr).catch(() => {});
  };

  const VOID_SETTERS = {
    prescriptions: (fn) => setPrescriptions(fn),
    "prescription-files": (fn) => setPrescriptionFiles(fn),
    "lab-requests": (fn) => setLabRequests(fn),
    referrals: (fn) => setReferrals(fn),
  };

  const voidItem = async (reason) => {
    const { kind, id } = voidTarget;
    const updated = await voidRecordItem(kind, id, reason);
    VOID_SETTERS[kind]((list) => list.map((item) => (item.id === id ? updated : item)));
    setVoidTarget(null);
    refreshRecordMeta();
  };

  const handleTemplateApplied = (created) => {
    // Newest first, like the list.
    setPrescriptions((list) => [...[...created].reverse(), ...list]);
    setTemplatePickerOpen(false);
    setTemplateNote(`Added ${created.length} ${created.length === 1 ? "prescription" : "prescriptions"} from the template.`);
    refreshRecordMeta();
  };

  const openSaveAsTemplate = () => {
    const active = prescriptions.filter((rx) => !rx.voided_at);
    setTemplateNote("");
    setTemplateDraft({
      name: "",
      condition: cleanText(form.diagnosis).slice(0, 80),
      // Oldest first, the order they were prescribed in.
      items: [...active].reverse().map(parsePrescription),
    });
  };

  const openAddPrescription = () => {
    setPrescriptionError("");
    setNewPrescription(EMPTY_PRESCRIPTION);
    setAddingPrescription(true);
  };

  const submitPrescription = async (e) => {
    e.preventDefault();
    if (!emr) return;
    setSavingPrescription(true);
    setPrescriptionError("");
    try {
      const created = await addPrescription(emr.id, newPrescription);
      setPrescriptions((list) => [created, ...list]);
      setAddingPrescription(false);
      refreshRecordMeta();
    } catch (err) {
      setPrescriptionError(err.message);
    } finally {
      setSavingPrescription(false);
    }
  };

  const submitLabRequest = async (body) => {
    const created = await addLabRequest(emr.id, body); // errors show in the window
    setLabRequests((list) => [created, ...list]);
    setLabOpen(false);
    refreshRecordMeta();
  };

  const handleDeleteLabRequest = async (id) => {
    setLabError("");
    try {
      await deleteLabRequest(id);
      setLabRequests((list) => list.filter((lr) => lr.id !== id));
    } catch (err) {
      setLabError(err.message);
    }
  };

  const submitReferral = async (body) => {
    const created = await addReferral(emr.id, body); // errors show in the window
    setReferrals((list) => [created, ...list]);
    setReferralOpen(false);
    refreshRecordMeta();
  };

  const handleDeleteReferral = async (id) => {
    setReferralError("");
    try {
      await deleteReferral(id);
      setReferrals((list) => list.filter((r) => r.id !== id));
    } catch (err) {
      setReferralError(err.message);
    }
  };

  // One at a time, so a file the server refuses says which one it was and the
  // ones before it are kept.
  const handleUploadFiles = async (e) => {
    const chosen = [...e.target.files];
    e.target.value = ""; // choosing the same file again still fires this
    if (!chosen.length || !emr) return;
    setUploadingFile(true);
    setFileError("");
    try {
      for (const file of chosen) {
        try {
          const created = await uploadPrescriptionFile(emr.id, file);
          setPrescriptionFiles((list) => [created, ...list]);
        } catch (err) {
          setFileError(`${file.name}: ${err.message}`);
          break;
        }
      }
      refreshRecordMeta();
    } finally {
      setUploadingFile(false);
    }
  };

  const handleDeletePrescriptionFile = async (id) => {
    setFileError("");
    try {
      await deletePrescriptionFile(id);
      setPrescriptionFiles((list) => list.filter((f) => f.id !== id));
    } catch (err) {
      setFileError(err.message);
    }
  };

  const handleDeletePrescription = async (id) => {
    try {
      await deletePrescription(id);
      setPrescriptions((list) => list.filter((rx) => rx.id !== id));
    } catch (err) {
      setPrescriptionError(err.message);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-sm" style={{ color: Colors.textMute }}>
        <Loader2 size={18} className="animate-spin" />
        Loading record…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <p className="max-w-md text-sm font-medium" style={{ color: Colors.danger }}>{loadError}</p>
        <Link to="/appointments" className="text-sm font-semibold" style={{ color: Colors.green }}>
          Back to Appointments
        </Link>
      </div>
    );
  }

  // Every field below has two possible sources depending on entry point:
  // an appointment (booked-visit flow) or the EMR itself (standalone flow,
  // where there's no appointment at all — see the load() split above).
  const patientName = appointment
    ? `${appointment.patient_first_name} ${appointment.patient_last_name}`.trim()
    : emr?.patient_name || "";
  const patientDob = appointment ? appointment.patient_date_of_birth : emr?.patient_birthdate;
  const patientAge = appointment ? appointment.patient_age : emr?.patient_age;
  const visitDateDisplay = appointment ? appointment.schedule_date : form.visit_date;
  const isSigned = !!emr?.signed_at;
  const locked = isSigned && !amending;

  // Fetched at the moment of the click, so the copy can't be out of date.
  const handleDownload = async () => {
    setDownloading(true);
    setDownloadError("");
    try {
      await downloadMedicalRecordPdf(await getEmrExport(emr.id));
    } catch (err) {
      setDownloadError(err.message || "Couldn't create the PDF. Please try again.");
    } finally {
      setDownloading(false);
    }
  };

  // Diagnosis and at least one prescription are the only required inputs —
  // everything else on the form may stay blank — but they're only enforced
  // at sign time, since prescriptions can't be added until the draft exists.
  const missingForSign = [];
  if (!form.diagnosis.trim()) missingForSign.push("a diagnosis");
  // Typed or uploaded: a photo of a handwritten slip is a prescription too.
  if (!prescriptions.some((rx) => !rx.voided_at) && !prescriptionFiles.some((f) => !f.voided_at)) {
    missingForSign.push("at least one prescription");
  }
  const canSign = !!emr && missingForSign.length === 0;

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-4 inline-flex items-center gap-1 text-sm font-medium"
          style={{ color: Colors.green }}
        >
          <ArrowLeft size={16} />
          Back
        </button>

        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold sm:text-xl">Medical Record</h1>
            <p className="text-sm" style={{ color: Colors.textMute }}>
              {patientName} · {formatDate(visitDateDisplay)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {emr?.amended_at && (
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">Amended</span>
            )}
            {isSigned && (
              <span className="rounded-full px-3 py-1 text-xs font-semibold" style={{ background: Colors.greenTint, color: Colors.green }}>
                Signed
              </span>
            )}
            {locked && (
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                title="Download this record and the patient's health history as a PDF"
                className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
                style={{ background: Colors.green }}
              >
                {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                {downloading ? "Preparing…" : "Download PDF"}
              </button>
            )}
          </div>
        </div>

        {downloadError && (
          <div role="alert" className="mb-4 rounded-xl px-4 py-3 text-sm" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: Colors.danger }}>
            {downloadError}
          </div>
        )}

        {isSigned && (
          <div
            className={`mb-5 flex items-start gap-3 rounded-xl px-4 py-3 text-xs ${amending ? "border border-amber-200 bg-amber-50 text-amber-900" : "border border-green-100 bg-green-50 text-green-900"}`}
          >
            {amending ? <FilePen size={16} className="mt-0.5 shrink-0" /> : <Lock size={16} className="mt-0.5 shrink-0" />}
            <p>
              {amending ? (
                <>
                  <span className="font-semibold">Amending a signed record.</span> Make your corrections, then give a reason
                  below. The signed version stays in the version history.
                </>
              ) : (
                <>
                  <span className="font-semibold">Signed and locked.</span> To correct it, use Amend record; every version is
                  kept. Prescriptions, lab requests and referrals added now are recorded as amendments.
                  {emr.amended_at && (
                    <span className="mt-1 block">
                      Last amended {new Date(emr.amended_at).toLocaleString()} by {emr.amended_by_name}
                      {emr.amended_by_license ? ` · Lic. ${emr.amended_by_license}` : ""}.
                    </span>
                  )}
                </>
              )}
            </p>
          </div>
        )}

        {loadError && (
          <div className="mb-4 rounded-xl px-4 py-3 text-sm" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: Colors.danger }}>
            {loadError}
          </div>
        )}

        <div className="flex flex-col gap-5">
          <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
          {/* Patient Demographics & Encounter Banner */}
          <Card title="Patient & Encounter Information">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 py-0.5">
                <p className="text-xs sm:text-sm">
                  <span className="font-semibold" style={{ color: Colors.textMute }}>Name: </span>
                  <span className="font-medium" style={{ color: Colors.textDark }}>{patientName || "—"}</span>
                </p>
                <p className="text-xs sm:text-sm">
                  <span className="font-semibold" style={{ color: Colors.textMute }}>Birthdate: </span>
                  <span className="font-medium" style={{ color: Colors.textDark }}>{formatDate(patientDob)}</span>
                </p>
                <p className="text-xs sm:text-sm">
                  <span className="font-semibold" style={{ color: Colors.textMute }}>Age: </span>
                  <span className="font-medium" style={{ color: Colors.textDark }}>{patientAge ?? "—"}</span>
                </p>
              </div>
              <Field label="Date of visit">
                {standalone ? (
                  <DatePicker
                    value={form.visit_date}
                    onChange={(iso) => setForm((f) => ({ ...f, visit_date: iso }))}
                    label="Date of Visit"
                    maxDate={new Date().toISOString().slice(0, 10)}
                    triggerClassName={softInput}
                  />
                ) : (
                  <p className="text-sm font-medium">{formatDate(visitDateDisplay)}</p>
                )}
              </Field>
            </div>
          </Card>

          {/* ================= SECTION 1: DOCTOR'S EMR ================= */}
          <div className="mt-1 flex items-center gap-2 border-b pb-2.5" style={{ borderColor: Colors.cardBorder }}>
            <span className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: Colors.green }}>
              1
            </span>
            <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: Colors.textDark }}>
              Doctor's EMR
            </h2>
          </div>

          {/* Record Details: Patient type, Record Name, Facility */}
          <Card title="Record Details">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Patient type">
                <div className="flex gap-2">
                  {[
                    { v: "new", label: "New" },
                    { v: "established", label: "Established" },
                  ].map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, patient_type: opt.v }))}
                      className="rounded-full border px-4 py-1.5 text-xs font-semibold transition"
                      style={
                        form.patient_type === opt.v
                          ? { background: Colors.greenTint, borderColor: Colors.green, color: Colors.green }
                          : { borderColor: Colors.cardBorder, color: Colors.textMute }
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </Field>

              <Field label="Record name">
                <input
                  value={form.name}
                  onChange={set("name")}
                  className={softInput}
                  placeholder={standalone ? "e.g. Follow-up — right knee" : "Optional label for this record"}
                />
              </Field>

              <Field label="Facility" className="sm:col-span-2">
                <input value={form.facility} onChange={set("facility")} className={softInput} placeholder="Clinic / facility name" />
              </Field>
            </div>
          </Card>

          {/* History of Illness (Chief Complaint + HPI) */}
          <Card title="History of Illness">
            <div className="mb-4">
              <Field label="Chief Complaint">
                <textarea
                  value={form.chief_complaint}
                  onChange={set("chief_complaint")}
                  rows={3}
                  className={softTextarea}
                  placeholder="Primary reason for visit / patient complaint…"
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Onset">
                <input value={form.hpi_onset} onChange={set("hpi_onset")} className={softInput} placeholder="e.g. 3 days ago" />
              </Field>
              <Field label="Severity (1–10)">
                <input type="number" min={1} max={10} value={form.hpi_severity} onChange={set("hpi_severity")} className={softInput} />
              </Field>
              <Field label="Description" className="sm:col-span-2">
                <textarea value={form.hpi_description} onChange={set("hpi_description")} rows={3} className={softTextarea} placeholder="Detailed symptoms / illness description…" />
              </Field>
              <Field label="Worse when">
                <input value={form.hpi_worse_when} onChange={set("hpi_worse_when")} className={softInput} placeholder="Aggravating factors" />
              </Field>
              <Field label="Better when">
                <input value={form.hpi_better_when} onChange={set("hpi_better_when")} className={softInput} placeholder="Relieving factors" />
              </Field>
            </div>
          </Card>

          {/* Notes */}
          <Card title="Notes">
            {hasAiScribeContent(form.notes) && (
              <p className="-mt-2 mb-3 inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-[0.6875rem] font-semibold text-indigo-700">
                AI generated · drafted with AI Scribe — review before you sign
              </p>
            )}
            <textarea value={form.notes} onChange={set("notes")} rows={8} className={softTextarea} placeholder="Clinical notes & consultation summary…" />
          </Card>
          </fieldset>

          {/* Prescriptions */}
          <Card title="Prescriptions" required>
            {!emr ? (
              <p className="text-xs" style={{ color: Colors.textMute }}>
                Save the record first, then add prescriptions.
              </p>
            ) : (
              <>
                {prescriptions.length ? (
                  <ul className="mb-3 space-y-2">
                    {prescriptions.map((rx) => (
                      <li
                        key={rx.id}
                        className={`flex items-start justify-between gap-3 rounded-xl p-3 ${rx.voided_at ? "opacity-70" : ""}`}
                        style={{ background: Colors.page, border: `1px solid ${Colors.cardBorder}` }}
                      >
                        <div>
                          <p className={`text-sm font-semibold ${rx.voided_at ? "line-through" : ""}`} style={{ color: Colors.textDark }}>{rx.medication_name}</p>
                          <p className="text-xs" style={{ color: Colors.textMute }}>
                            {[rx.dosage, rx.frequency, rx.duration].filter(Boolean).join(" • ")}
                          </p>
                          {rx.instructions && (
                            <p className="text-xs" style={{ color: Colors.textMute }}>{rx.instructions}</p>
                          )}
                          <VoidedNote item={rx} />
                        </div>
                        <ItemAction
                          item={rx}
                          signed={isSigned}
                          label="prescription"
                          onRemove={() => handleDeletePrescription(rx.id)}
                          onVoid={() => setVoidTarget({ kind: "prescriptions", id: rx.id, noun: "prescription", label: rx.medication_name })}
                        />
                      </li>
                    ))}
                  </ul>
                ) : !prescriptionFiles.length ? (
                  <p className="mb-3 text-xs" style={{ color: Colors.textMute }}>
                    No prescriptions added yet. Type one or upload a picture or file. At least one is required before signing.
                  </p>
                ) : null}

                {prescriptionFiles.length > 0 && (
                  <ul className="mb-3 space-y-2">
                    {prescriptionFiles.map((f) => (
                      <li key={f.id} className="rounded-xl p-3" style={{ background: Colors.page, border: `1px solid ${Colors.cardBorder}` }}>
                        <PrescriptionFileRow file={f}>
                          <ItemAction
                            item={f}
                            signed={isSigned}
                            label="uploaded prescription"
                            onRemove={() => handleDeletePrescriptionFile(f.id)}
                            onVoid={() => setVoidTarget({ kind: "prescription-files", id: f.id, noun: "prescription file", label: f.file_name })}
                          />
                        </PrescriptionFileRow>
                      </li>
                    ))}
                  </ul>
                )}

                {addingPrescription ? (
                  <form onSubmit={submitPrescription} className="rounded-xl p-3" style={{ background: Colors.page, border: `1px solid ${Colors.cardBorder}` }}>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Medication name" className="sm:col-span-2">
                        <input
                          value={newPrescription.medication_name}
                          onChange={(e) => setNewPrescription((s) => ({ ...s, medication_name: e.target.value }))}
                          required
                          className={softInput}
                        />
                      </Field>
                      <Field label="Dosage">
                        <input
                          value={newPrescription.dosage}
                          onChange={(e) => setNewPrescription((s) => ({ ...s, dosage: e.target.value }))}
                          required
                          className={softInput}
                        />
                      </Field>
                      <Field label="Frequency">
                        <input
                          value={newPrescription.frequency}
                          onChange={(e) => setNewPrescription((s) => ({ ...s, frequency: e.target.value }))}
                          required
                          className={softInput}
                        />
                      </Field>
                      <Field label="Duration" className="sm:col-span-2">
                        <input
                          value={newPrescription.duration}
                          onChange={(e) => setNewPrescription((s) => ({ ...s, duration: e.target.value }))}
                          required
                          placeholder="e.g. 7 days"
                          className={softInput}
                        />
                      </Field>
                      <Field label="Instructions" className="sm:col-span-2">
                        <textarea
                          value={newPrescription.instructions}
                          onChange={(e) => setNewPrescription((s) => ({ ...s, instructions: e.target.value }))}
                          rows={2}
                          className={softTextarea}
                        />
                      </Field>
                    </div>

                    {prescriptionError && (
                      <p className="mt-2 text-xs" style={{ color: Colors.danger }}>{prescriptionError}</p>
                    )}

                    <div className="mt-3 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAddingPrescription(false)}
                        className="rounded-lg border px-3 py-1.5 text-xs font-medium"
                        style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingPrescription}
                        className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                        style={{ background: Colors.green }}
                      >
                        {savingPrescription ? "Saving…" : "Add Prescription"}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <button
                      type="button"
                      onClick={openAddPrescription}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold"
                      style={{ color: Colors.green }}
                    >
                      <Plus size={14} />
                      Add Prescription
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingFile}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold disabled:opacity-60"
                      style={{ color: Colors.green }}
                    >
                      {uploadingFile ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                      {uploadingFile ? "Uploading…" : "Upload Picture or File"}
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,.pdf,.doc,.docx"
                      onChange={handleUploadFiles}
                      className="hidden"
                      aria-label="Upload a prescription picture or file"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setTemplateNote("");
                        setTemplatePickerOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold"
                      style={{ color: Colors.green }}
                    >
                      <ClipboardList size={14} />
                      Use Template
                    </button>
                    {prescriptions.some((rx) => !rx.voided_at) && (
                      <button
                        type="button"
                        onClick={openSaveAsTemplate}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-700"
                      >
                        <BookmarkPlus size={14} />
                        Save as Template
                      </button>
                    )}
                  </div>
                )}
                {fileError && (
                  <p className="mt-2 text-xs" role="alert" style={{ color: Colors.danger }}>{fileError}</p>
                )}
                {templateNote && (
                  <p className="mt-2 text-xs font-medium" role="status" style={{ color: Colors.green }}>
                    {templateNote}
                  </p>
                )}
              </>
            )}
          </Card>

          {/* Lab requests — optional; the patient is notified and can
              download each one from My Records. */}
          <Card title="Lab Requests">
            {!emr ? (
              <p className="text-xs" style={{ color: Colors.textMute }}>
                Save the record first, then request lab tests.
              </p>
            ) : (
              <>
                {labRequests.length ? (
                  <ul className="mb-3 space-y-2">
                    {labRequests.map((lr) => (
                      <li
                        key={lr.id}
                        className={`flex items-start justify-between gap-3 rounded-xl p-3 ${lr.voided_at ? "opacity-70" : ""}`}
                        style={{ background: Colors.page, border: `1px solid ${Colors.cardBorder}` }}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>
                              {lr.tests.length + (lr.other_tests ? 1 : 0)} {lr.tests.length + (lr.other_tests ? 1 : 0) === 1 ? "test" : "tests"}
                            </p>
                            {lr.priority === "urgent" && (
                              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-red-600">Urgent</span>
                            )}
                            <span className="text-xs" style={{ color: Colors.textMute }}>
                              {lr.reference} · {new Date(lr.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {lr.tests.map((code) => (
                              <span key={code} className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800">
                                {LAB_TESTS.find((t) => t.code === code)?.short || code}
                              </span>
                            ))}
                            {lr.other_tests && (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{lr.other_tests}</span>
                            )}
                          </div>
                          {lr.preparation && (
                            <p className="mt-1.5 text-xs" style={{ color: Colors.textMute }}>{lr.preparation}</p>
                          )}
                          <VoidedNote item={lr} />
                        </div>
                        <ItemAction
                          item={lr}
                          signed={isSigned}
                          label="lab request"
                          onRemove={() => handleDeleteLabRequest(lr.id)}
                          onVoid={() => setVoidTarget({ kind: "lab-requests", id: lr.id, noun: "lab request", label: lr.reference })}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mb-3 text-xs" style={{ color: Colors.textMute }}>
                    No lab tests requested for this visit.
                  </p>
                )}
                {labError && <p className="mb-2 text-xs" style={{ color: Colors.danger }}>{labError}</p>}
                <button
                  type="button"
                  onClick={() => setLabOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold"
                  style={{ color: Colors.green }}
                >
                  <FlaskConical size={14} />
                  Request Lab Tests
                </button>
                {labOpen && (
                  <LabRequestModal
                    open
                    patientName={patientName}
                    defaultImpression={form.diagnosis}
                    onClose={() => setLabOpen(false)}
                    onSubmit={submitLabRequest}
                  />
                )}
              </>
            )}
          </Card>

          {/* Referrals — optional; the patient is notified and can download
              the referral form from My Records. */}
          <Card title="Referrals">
            {!emr ? (
              <p className="text-xs" style={{ color: Colors.textMute }}>
                Save the record first, then refer the patient.
              </p>
            ) : (
              <>
                {referrals.length ? (
                  <ul className="mb-3 space-y-2">
                    {referrals.map((r) => (
                      <li
                        key={r.id}
                        className={`flex items-start justify-between gap-3 rounded-xl p-3 ${r.voided_at ? "opacity-70" : ""}`}
                        style={{ background: Colors.page, border: `1px solid ${Colors.cardBorder}` }}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>{r.receiving_facility}</p>
                            {r.category === "emergency" && (
                              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-red-600">Emergency</span>
                            )}
                          </div>
                          <p className="text-xs" style={{ color: Colors.textMute }}>
                            {[r.receiving_doctor, r.reason_labels.join(", ")].filter(Boolean).join(" · ")}
                          </p>
                          <p className="text-xs" style={{ color: Colors.textMute }}>
                            {r.reference} · {new Date(r.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                          </p>
                          <VoidedNote item={r} />
                        </div>
                        <ItemAction
                          item={r}
                          signed={isSigned}
                          label="referral"
                          onRemove={() => handleDeleteReferral(r.id)}
                          onVoid={() => setVoidTarget({ kind: "referrals", id: r.id, noun: "referral", label: `${r.reference} · ${r.receiving_facility}` })}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mb-3 text-xs" style={{ color: Colors.textMute }}>
                    The patient hasn't been referred anywhere from this visit.
                  </p>
                )}
                {referralError && <p className="mb-2 text-xs" style={{ color: Colors.danger }}>{referralError}</p>}
                <button
                  type="button"
                  onClick={() => setReferralOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold"
                  style={{ color: Colors.green }}
                >
                  <Send size={14} />
                  Refer Patient
                </button>
                {referralOpen && (
                  <ReferralModal
                    open
                    patientName={patientName}
                    defaults={{
                      working_impression: form.diagnosis,
                      chief_complaint: form.chief_complaint,
                      clinical_history: form.hpi_description,
                      treatment_given: prescriptions
                        .map((rx) => [rx.medication_name, rx.dosage, rx.frequency, rx.duration].filter(Boolean).join(", "))
                        .join("; "),
                    }}
                    onClose={() => setReferralOpen(false)}
                    onSubmit={submitReferral}
                  />
                )}
              </>
            )}
          </Card>

          <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
          {/* Diagnosis */}
          <Card title="Diagnosis" required>
            <textarea value={form.diagnosis} onChange={set("diagnosis")} rows={3} required className={softTextarea} placeholder="Clinical assessment / diagnosis…" />
          </Card>

          {/* Review of Systems */}
          <Card title="Review of Systems">
            <p className="-mt-2 mb-3 text-xs" style={{ color: Colors.textMute }}>
              Tick what the patient reports, or mark a system Normal when it was asked about and nothing was found.
            </p>
            <ReviewOfSystemsChecklist
              value={form.ros_checklist}
              onChange={(next) => setForm((f) => ({ ...f, ros_checklist: next }))}
              disabled={locked}
            />
            <Field label="Other findings" className="mt-4">
              <textarea
                value={form.review_of_systems}
                onChange={set("review_of_systems")}
                rows={2}
                className={softTextarea}
                placeholder="Anything not on the checklist, or detail on a finding…"
              />
            </Field>
          </Card>

          {/* ================= SECTION 2: PATIENT'S HEALTH HISTORY ================= */}
          <div className="mt-4 flex items-center justify-between border-b pb-2.5" style={{ borderColor: Colors.cardBorder }}>
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: Colors.blue }}>
                2
              </span>
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: Colors.textDark }}>
                  Patient's Health History
                </h2>
              </div>
            </div>
            <span className="text-xs font-medium" style={{ color: Colors.textMute }}>
              Intake details &amp; health background
            </span>
          </div>

          {historyChanges.length > 0 && (
            <details className="rounded-xl bg-white px-4 py-3 text-xs shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <summary className="cursor-pointer font-semibold" style={{ color: Colors.textDark }}>
                Health history changes ({historyChanges.length})
                <span className="ml-2 font-normal" style={{ color: Colors.textMute }}>
                  last: {historyChanges[0].field_label}, {new Date(historyChanges[0].created_at).toLocaleDateString()}
                </span>
              </summary>
              <ul className="mt-3 space-y-2">
                {historyChanges.map((c) => (
                  <li key={c.id} className="border-t pt-2" style={{ borderColor: Colors.cardBorder }}>
                    <p style={{ color: Colors.textDark }}>
                      <span className="font-semibold">{c.field_label}</span>
                      <span style={{ color: Colors.textMute }}>
                        {" · "}
                        {c.source === "patient" ? "updated by the patient" : c.source === "emr" ? "from a medical record" : "updated by the doctor"}
                        {" · "}
                        {new Date(c.created_at).toLocaleString()}
                      </span>
                    </p>
                    <p style={{ color: Colors.textMute }}>
                      <span className="line-through">{c.old_value || "empty"}</span>
                      {" → "}
                      <span style={{ color: Colors.textDark }}>{c.new_value || "empty"}</span>
                    </p>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {/* Clinic & Pharmacy: Room, Pharmacy */}
          <Card title="Pharmacy &amp; Clinic Details">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Pharmacy">
                <input value={form.pharmacy} onChange={set("pharmacy")} className={softInput} placeholder="Preferred pharmacy (e.g. Mercury Drug)" />
              </Field>
              <Field label="Room / Unit">
                <input value={form.room} onChange={set("room")} className={softInput} placeholder="Room / Clinic room" />
              </Field>
            </div>
          </Card>

          {/* Pregnancy, Breast-feeding, LMP */}
          <Card title="Reproductive &amp; Maternal Health">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Pregnant">
                <YesNoPills value={form.is_pregnant} onChange={(v) => setForm((f) => ({ ...f, is_pregnant: v }))} />
              </Field>
              <Field label="Breast-feeding">
                <YesNoPills value={form.is_breastfeeding} onChange={(v) => setForm((f) => ({ ...f, is_breastfeeding: v }))} />
              </Field>
              <Field label="LMP (last menstrual period)">
                <DatePicker
                  value={form.lmp}
                  onChange={(iso) => setForm((f) => ({ ...f, lmp: iso }))}
                  label="LMP"
                  maxDate={new Date().toISOString().slice(0, 10)}
                  triggerClassName={softInput}
                />
              </Field>
            </div>
          </Card>

          {/* Allergies */}
          <Card title="Allergies">
            <textarea
              value={form.allergies}
              onChange={set("allergies")}
              rows={3}
              disabled={form.nkda}
              className={`${softTextarea} disabled:opacity-50`}
              placeholder="Known allergies (medications, food, environmental)…"
            />
            <label className="mt-2 flex items-center gap-2 text-xs font-medium" style={{ color: Colors.textMute }}>
              <input
                type="checkbox"
                checked={form.nkda}
                onChange={(e) => setForm((f) => ({ ...f, nkda: e.target.checked, allergies: e.target.checked ? "" : f.allergies }))}
              />
              NKDA (No Known Drug Allergies)
            </label>
          </Card>

          {/* Past Medical and Surgical */}
          <Card title="Past Medical and Surgical">
            <textarea
              value={form.past_medical_surgical}
              onChange={set("past_medical_surgical")}
              rows={4}
              className={softTextarea}
              placeholder="Past illnesses, chronic conditions, surgeries, hospitalizations…"
            />
          </Card>

          {/* Social History */}
          <Card title="Social History">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Tobacco — packs per day">
                <input value={form.social_history.tobacco_packs_per_day} onChange={setSocial("tobacco_packs_per_day")} className={softInput} placeholder="e.g. 0.5" />
              </Field>
              <Field label="Tobacco — years">
                <input value={form.social_history.tobacco_years} onChange={setSocial("tobacco_years")} className={softInput} placeholder="e.g. 3" />
              </Field>
              <Field label="Alcohol — drinks per">
                <input value={form.social_history.alcohol_drinks_per} onChange={setSocial("alcohol_drinks_per")} className={softInput} placeholder="e.g. 2" />
              </Field>
              <Field label="Alcohol — period">
                <div className="flex gap-2">
                  {["day", "month"].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, social_history: { ...f.social_history, alcohol_period: p } }))}
                      className="rounded-full border px-4 py-1.5 text-xs font-semibold capitalize transition"
                      style={
                        form.social_history.alcohol_period === p
                          ? { background: Colors.greenTint, borderColor: Colors.green, color: Colors.green }
                          : { borderColor: Colors.cardBorder, color: Colors.textMute }
                      }
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Drugs" className="sm:col-span-2">
                <input value={form.social_history.drugs} onChange={setSocial("drugs")} className={softInput} placeholder="Recreational or other substances (if any)" />
              </Field>
            </div>
          </Card>
          </fieldset>
          <Card title="Signatures">
            {isSigned ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SignatureBlock label="Clinical Staff Signature" emr={emr} />
                <SignatureBlock label="Provider Signature" emr={emr} />
              </div>
            ) : (
              <div className="flex flex-col items-start gap-2">
                <p className="text-xs" style={{ color: Colors.textMute }}>
                  Save the record first, then sign to finalize it. The same signature is used for both the
                  Clinical Staff and Provider lines.
                </p>
                <button
                  type="button"
                  onClick={() => setShowSignModal(true)}
                  disabled={!canSign}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                  style={{ background: Colors.green }}
                >
                  <PenLine size={14} />
                  Sign & Finalize
                </button>
                {emr && missingForSign.length > 0 && (
                  <p className="text-xs" style={{ color: Colors.danger }}>
                    Add {missingForSign.join(" and ")} before signing.
                  </p>
                )}
              </div>
            )}
          </Card>

          {saveError && (
            <p className="text-sm" style={{ color: Colors.danger }}>{saveError}</p>
          )}
        </div>

        {/* Sticky action bar */}
        <div
          className="sticky bottom-4 mt-6 flex flex-col gap-2 rounded-2xl bg-white p-3 shadow-lg sm:flex-row sm:items-center sm:justify-end"
          style={{ border: `1px solid ${Colors.cardBorder}` }}
        >
          {amending ? (
            <>
              <div className="flex-1">
                <input
                  value={amendReason}
                  onChange={(e) => setAmendReason(e.target.value)}
                  className={softInput}
                  style={{ borderColor: Colors.cardBorder }}
                  placeholder="Reason for amendment (required), e.g. corrected diagnosis"
                  maxLength={500}
                />
                {amendError && <p className="mt-1 text-xs" style={{ color: Colors.danger }}>{amendError}</p>}
              </div>
              <button
                type="button"
                onClick={cancelAmend}
                disabled={amendSaving}
                className="rounded-lg border px-5 py-2.5 text-sm font-medium disabled:opacity-50"
                style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAmend}
                disabled={amendSaving}
                className="flex items-center justify-center gap-1.5 rounded-lg px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                style={{ background: Colors.green }}
              >
                <Save size={15} />
                {amendSaving ? "Saving…" : "Save Amendment"}
              </button>
            </>
          ) : (
            <>
              {saveSuccess && (
                <span className="text-xs font-medium sm:mr-auto" style={{ color: Colors.green }}>
                  {isSigned ? "Amendment saved." : "Saved."}
                </span>
              )}
              {emr && (
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="flex items-center justify-center gap-1.5 rounded-lg border px-4 py-2.5 text-sm font-medium"
                  style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
                >
                  <History size={15} />
                  Version history{emr.current_version > 1 ? ` (v${emr.current_version})` : ""}
                </button>
              )}
              {isSigned ? (
                <button
                  type="button"
                  onClick={startAmend}
                  className="flex items-center justify-center gap-1.5 rounded-lg border px-5 py-2.5 text-sm font-semibold"
                  style={{ borderColor: Colors.green, color: Colors.green }}
                >
                  <FilePen size={15} />
                  Amend Record
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={saving}
                  className="flex items-center justify-center gap-1.5 rounded-lg border px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
                  style={{ borderColor: Colors.green, color: Colors.green }}
                >
                  <Save size={15} />
                  {saving ? "Saving…" : "Save Draft"}
                </button>
              )}
            </>
          )}
        </div>
      </main>

      {historyOpen && emr && <EmrRevisionHistory emrId={emr.id} onClose={() => setHistoryOpen(false)} />}
      {templatePickerOpen && emr && (
        <UseTemplateModal
          emrId={emr.id}
          diagnosis={form.diagnosis}
          patient={{
            age: patientAge,
            allergies: form.allergies,
            nkda: form.nkda,
            isPregnant: form.is_pregnant === true,
            isBreastfeeding: form.is_breastfeeding === true,
          }}
          onClose={() => setTemplatePickerOpen(false)}
          onApplied={handleTemplateApplied}
        />
      )}
      {templateDraft && (
        <PrescriptionTemplateEditor
          template={templateDraft}
          onClose={() => setTemplateDraft(null)}
          onSaved={(saved) => {
            setTemplateDraft(null);
            setTemplateNote(`Saved "${saved.name}" to the Prescriptions page.`);
          }}
        />
      )}
      {voidTarget && <VoidItemModal target={voidTarget} onClose={() => setVoidTarget(null)} onVoid={voidItem} />}

      {showSignModal && (
        <SignatureModal
          aiContent={hasAiScribeContent(form.notes)}
          onClose={() => setShowSignModal(false)}
          onSign={handleSign}
          signing={signing}
          signError={signError}
        />
      )}
    </div>
  );
}

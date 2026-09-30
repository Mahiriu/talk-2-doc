import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, CalendarClock, Wand2, Banknote, AlertTriangle, X } from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import {
  getMyAvailability,
  createAvailability,
  updateAvailability,
  deleteAvailability,
  getMyRates,
  createRate,
  updateRate,
  getMyDoctorProfile,
} from "../api/doctorProfileHandler";
import Navbar from "../components/Navbar";
import StatusModal from "../components/StatusModal";

const DocDash = {
  page: "#f7f9fb",
  green: "#16a34a",
  greenTint: "#dcfce7",
  teal: "#14b8a6",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  blueHover: "#1d4ed8",
  danger: "#dc2626",
};

const WEEKDAYS = [
  { key: "monday", label: "Monday" },
  { key: "tuesday", label: "Tuesday" },
  { key: "wednesday", label: "Wednesday" },
  { key: "thursday", label: "Thursday" },
  { key: "friday", label: "Friday" },
  { key: "saturday", label: "Saturday" },
  { key: "sunday", label: "Sunday" },
];

// Evidence-based session options:
// - 15 min: Express / follow-up consults (Doctor Anywhere standard)
// - 30 min: Comprehensive standard consult (Barbadillo et al. 2024 median of 29.0 mins)
const SESSION_LENGTH_OPTIONS = [
  { value: 15, label: "15 min (Express / Follow-up)" },
  { value: 20, label: "20 min" },
  { value: 30, label: "30 min (Standard — Recommended)" },
  { value: 45, label: "45 min" },
  { value: 60, label: "60 min (Extended)" },
  { value: 90, label: "90 min" },
];

// The doctor sets one standard consultation fee here; it's stored as a
// ConsultationRate row so the rest of the app (booking, doctor profile) can
// keep reading fees the same way it already does.
const STANDARD_RATE_LABEL = "Standard Consultation";
const STANDARD_RATE_DEFAULT_DURATION = 30;
const STANDARD_RATE_CURRENCY = "PHP";

const MIN_CONSULTATION_FEE = 300;
const ADVISORY_THRESHOLD_FEE = 3000;

function validateFee(value) {
  if (value === "" || value === null) return "Consultation fee is required.";
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return "Enter a valid consultation fee.";
  if (n > 0 && n < MIN_CONSULTATION_FEE) {
    return `Minimum consultation fee is ₱${MIN_CONSULTATION_FEE} (or ₱0 for free consultations).`;
  }
  if (n > 1000000) return "That fee looks too high — double-check the amount.";
  return "";
}

function getFeeAdvisory(value) {
  const n = Number(value);
  if (Number.isFinite(n) && n > ADVISORY_THRESHOLD_FEE) {
    return `Fees above ₱${ADVISORY_THRESHOLD_FEE.toLocaleString()} exceed typical Philippine teleconsultation rates (₱300–₱3,000, MyDoktor.ph). You can still proceed, but please verify that this amount is intentional.`;
  }
  return "";
}

const formatDuration = (minutes) => {
  const m = Number(minutes);
  if (m < 60) return `${m} min`;
  const hrs = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${hrs} hr ${rest} min` : `${hrs} hr`;
};

// Backend TimeFields serialize as "HH:MM:SS"; <input type="time"> wants "HH:MM".
const toInputTime = (t) => (t ? t.slice(0, 5) : "");
const toApiTime = (t) => (t && t.length === 5 ? `${t}:00` : t);

const defaultDayState = (overrides = {}) => ({
  checked: false,
  original_ids: [],
  start_time: "08:30",
  end_time: "18:00",
  session_length_minutes: 30,
  is_specific: false,
  specific_times: [{ start_time: "08:30", end_time: "12:00" }],
  ...overrides,
});

function buildScheduleFromSlots(slots) {
  const schedule = {};
  WEEKDAYS.forEach((d) => {
    schedule[d.key] = defaultDayState();
  });
  
  const grouped = {};
  slots.forEach((s) => {
    if (!grouped[s.day_of_week]) grouped[s.day_of_week] = [];
    grouped[s.day_of_week].push(s);
  });
  
  for (const [day, daySlots] of Object.entries(grouped)) {
    if (!schedule[day]) continue;
    schedule[day].checked = true;
    schedule[day].original_ids = daySlots.map(s => s.id);
    schedule[day].session_length_minutes = daySlots[0].session_length_minutes;
    if (daySlots.length === 1) {
      schedule[day].start_time = toInputTime(daySlots[0].start_time);
      schedule[day].end_time = toInputTime(daySlots[0].end_time);
      schedule[day].is_specific = false;
      schedule[day].specific_times = [{ start_time: toInputTime(daySlots[0].start_time), end_time: "12:00" }];
    } else {
      schedule[day].is_specific = true;
      schedule[day].specific_times = daySlots.map(s => ({ start_time: toInputTime(s.start_time), end_time: toInputTime(s.end_time) }));
    }
  }
  return schedule;
}

function snapshotOriginal(schedule) {
  const snap = {};
  WEEKDAYS.forEach((d) => {
    const s = schedule[d.key];
    snap[d.key] = s.checked ? [...s.original_ids] : [];
  });
  return snap;
}

function validateDay(state) {
  const length = Number(state.session_length_minutes);
  if (!(length >= 5 && length <= 240)) return "Session length must be between 5 and 240 minutes.";
  
  const checkSpan = (st, et) => {
    if (!st || !et) return "Times cannot be empty.";
    const [sh, sm] = st.split(":").map(Number);
    const [eh, em] = et.split(":").map(Number);
    const span = eh * 60 + em - (sh * 60 + sm);
    if (span <= 0) return "End time must be after start time.";
    if (length > span) return `Session length (${length} min) exceeds time frame (${span} min).`;
    return "";
  };

  if (state.is_specific) {
    if (!state.specific_times || state.specific_times.length === 0) return "Add at least one specific time range.";
    for (const st of state.specific_times) {
      const err = checkSpan(st.start_time, st.end_time);
      if (err) return err;
    }

    // Check for overlaps between ranges on the same day
    const intervals = state.specific_times.map((st) => {
      const [sh, sm] = st.start_time.split(":").map(Number);
      const [eh, em] = st.end_time.split(":").map(Number);
      return { start: sh * 60 + sm, end: eh * 60 + em };
    }).sort((a, b) => a.start - b.start);

    for (let i = 0; i < intervals.length - 1; i++) {
      if (intervals[i].end > intervals[i + 1].start) {
        return "Specific time ranges cannot overlap with each other.";
      }
    }
  } else {
    return checkSpan(state.start_time, state.end_time);
  }
  return "";
}

const timeInputClass =
  "w-full rounded-lg border border-gray-200 bg-slate-50 px-2.5 py-2 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

function TimeAndLengthFields({ value, onChange, idPrefix }) {
  const handleSpecificChange = (index, field, val) => {
    const newTimes = [...value.specific_times];
    newTimes[index] = { ...newTimes[index], [field]: val };
    onChange({ ...value, specific_times: newTimes });
  };
  const addSpecificTime = () => {
    const last = value.specific_times[value.specific_times.length - 1];
    let nextStart = "13:00";
    let nextEnd = "17:00";
    if (last?.end_time) {
      const [eh, em] = last.end_time.split(":").map(Number);
      const startMinutes = eh * 60 + em + 60;
      if (startMinutes < 23 * 60) {
        const nsh = Math.floor(startMinutes / 60);
        const nsm = startMinutes % 60;
        nextStart = `${String(nsh).padStart(2, "0")}:${String(nsm).padStart(2, "0")}`;
        const endMinutes = Math.min(startMinutes + 180, 23 * 60 + 59);
        const neh = Math.floor(endMinutes / 60);
        const nem = endMinutes % 60;
        nextEnd = `${String(neh).padStart(2, "0")}:${String(nem).padStart(2, "0")}`;
      }
    }
    onChange({ ...value, specific_times: [...value.specific_times, { start_time: nextStart, end_time: nextEnd }] });
  };
  const removeSpecificTime = (index) => {
    onChange({ ...value, specific_times: value.specific_times.filter((_, i) => i !== index) });
  };

  return (
    <div className="space-y-4 w-full">
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer" style={{ color: DocDash.textDark }}>
          <input
            type="radio"
            checked={!value.is_specific}
            onChange={() => onChange({ ...value, is_specific: false })}
            className="h-3.5 w-3.5"
            style={{ accentColor: DocDash.teal }}
          />
          Standard format
        </label>
        <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer" style={{ color: DocDash.textDark }}>
          <input
            type="radio"
            checked={value.is_specific}
            onChange={() => onChange({ ...value, is_specific: true })}
            className="h-3.5 w-3.5"
            style={{ accentColor: DocDash.teal }}
          />
          Specific times
        </label>
      </div>

      <div className={`grid grid-cols-1 gap-2 ${value.is_specific ? 'sm:grid-cols-1' : 'sm:grid-cols-3'}`}>
        {!value.is_specific && (
          <>
            <label className="block">
              <span className="mb-1 block text-xs font-medium" style={{ color: DocDash.textMute }}>
                Start time
              </span>
              <input
                id={`${idPrefix}-start`}
                type="time"
                className={timeInputClass}
                value={value.start_time}
                onChange={(e) => onChange({ ...value, start_time: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium" style={{ color: DocDash.textMute }}>
                End time
              </span>
              <input
                id={`${idPrefix}-end`}
                type="time"
                className={timeInputClass}
                value={value.end_time}
                onChange={(e) => onChange({ ...value, end_time: e.target.value })}
              />
            </label>
          </>
        )}
        <label className="block">
          <span className="mb-1 block text-xs font-medium" style={{ color: DocDash.textMute }}>
            Session length
          </span>
          <select
            id={`${idPrefix}-length`}
            className={timeInputClass}
            value={value.session_length_minutes}
            onChange={(e) => onChange({ ...value, session_length_minutes: Number(e.target.value) })}
          >
            {SESSION_LENGTH_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {value.is_specific && (
        <div className="rounded-lg border p-3 mt-2 bg-slate-50 border-slate-200">
          <p className="text-[11px] mb-2 font-medium" style={{ color: DocDash.textMute }}>Specific time ranges</p>
          <div className="space-y-2">
            {value.specific_times.map((st, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  type="time"
                  className={timeInputClass}
                  value={st.start_time}
                  onChange={(e) => handleSpecificChange(i, "start_time", e.target.value)}
                />
                <span className="text-xs" style={{ color: DocDash.textMute }}>to</span>
                <input
                  type="time"
                  className={timeInputClass}
                  value={st.end_time}
                  onChange={(e) => handleSpecificChange(i, "end_time", e.target.value)}
                />
                {value.specific_times.length > 1 && (
                  <button type="button" onClick={() => removeSpecificTime(i)} className="text-red-500 hover:opacity-70 p-1 flex items-center justify-center rounded">
                    <X size={16} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <button type="button" onClick={addSpecificTime} className="mt-2 text-xs font-semibold text-teal-600 hover:underline">+ Add time range</button>
        </div>
      )}
    </div>
  );
}

export default function DoctorSchedule() {
  useRoleGuard(["doctor"]);
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [schedule, setSchedule] = useState(null);
  const [quickSetup, setQuickSetup] = useState(defaultDayState());
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null); // null | "success" | "error"
  const [saveMessage, setSaveMessage] = useState("");
  const [fee, setFee] = useState("");
  const [feeError, setFeeError] = useState("");
  const [verified, setVerified] = useState(true);
  const originalRef = useRef({});
  const feeRateIdRef = useRef(null);
  const originalFeeRef = useRef("");
  const originalDurationRef = useRef(STANDARD_RATE_DEFAULT_DURATION);

  const feeAdvisory = getFeeAdvisory(fee);

  const load = () => {
    setLoading(true);
    setLoadError("");
    return Promise.all([getMyAvailability(), getMyRates(), getMyDoctorProfile()])
      .then(([slots, rates, profile]) => {
        const built = buildScheduleFromSlots(slots);
        setSchedule(built);
        originalRef.current = snapshotOriginal(built);

        const rate = rates?.[0] ?? null;
        feeRateIdRef.current = rate?.id ?? null;
        const feeValue = rate ? String(rate.rate_amount) : "";
        setFee(feeValue);
        originalFeeRef.current = feeValue;
        originalDurationRef.current = rate?.duration_minutes ?? STANDARD_RATE_DEFAULT_DURATION;

        setVerified(Boolean(profile?.verification_status));
      })
      .catch((err) => setLoadError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleDay = (key) => {
    setSchedule((prev) => ({
      ...prev,
      [key]: { ...prev[key], checked: !prev[key].checked },
    }));
    setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const updateDay = (key, next) => {
    setSchedule((prev) => ({ ...prev, [key]: { ...prev[key], ...next } }));
    setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const applyQuickSetupToChecked = () => {
    setSchedule((prev) => {
      const next = { ...prev };
      WEEKDAYS.forEach((d) => {
        if (next[d.key].checked) {
          next[d.key] = {
            ...next[d.key],
            start_time: quickSetup.start_time,
            end_time: quickSetup.end_time,
            session_length_minutes: quickSetup.session_length_minutes,
            is_specific: quickSetup.is_specific,
            specific_times: quickSetup.specific_times ? JSON.parse(JSON.stringify(quickSetup.specific_times)) : [{ start_time: "08:30", end_time: "12:00" }],
          };
        }
      });
      return next;
    });
    setFieldErrors({});
  };

  const handleSave = async () => {
    if (!schedule) return;
    const errors = {};
    WEEKDAYS.forEach((d) => {
      const state = schedule[d.key];
      if (state.checked) {
        const err = validateDay(state);
        if (err) errors[d.key] = err;
      }
    });
    const feeErr = validateFee(fee);

    if (Object.keys(errors).length || feeErr) {
      setFieldErrors(errors);
      setFeeError(feeErr);
      return;
    }

    setSaving(true);
    setSaveStatus("loading");
    try {
      // Fetch all existing availability slots directly from the server to wipe clean,
      // guaranteeing no 409 overlap conflicts with stale, orphaned, or previous slots.
      const existingSlots = await getMyAvailability();
      for (const slot of existingSlots) {
        try {
          await deleteAvailability(slot.id);
        } catch (err) {
          // ignore
        }
      }

      for (const d of WEEKDAYS) {
        const state = schedule[d.key];
        if (state.checked) {
          const blocks = state.is_specific ? state.specific_times : [state];
          for (const b of blocks) {
            await createAvailability({
              day_of_week: d.key,
              start_time: toApiTime(b.start_time),
              end_time: toApiTime(b.end_time),
              session_length_minutes: Number(state.session_length_minutes),
            });
          }
        }
      }

      // Determine the session duration from the active schedule (first checked day) or quick setup
      const activeDayKey = WEEKDAYS.find((d) => schedule[d.key]?.checked)?.key;
      const chosenDuration = activeDayKey
        ? Number(schedule[activeDayKey].session_length_minutes) || STANDARD_RATE_DEFAULT_DURATION
        : Number(quickSetup.session_length_minutes) || STANDARD_RATE_DEFAULT_DURATION;

      const feeChanged = fee !== originalFeeRef.current;
      const durationChanged = chosenDuration !== originalDurationRef.current;

      if (feeChanged || durationChanged) {
        const ratePayload = {
          label: STANDARD_RATE_LABEL,
          duration_minutes: chosenDuration,
          rate_amount: Number(fee),
          currency: STANDARD_RATE_CURRENCY,
        };
        if (feeRateIdRef.current) {
          await updateRate(feeRateIdRef.current, ratePayload);
        } else {
          await createRate(ratePayload);
        }
      }

      await load();
      setSaveStatus("success");
      setSaveMessage("Your weekly schedule and consultation fee are now live for patients.");
    } catch (err) {
      setSaveStatus("error");
      setSaveMessage(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen w-full" style={{ background: DocDash.page, color: DocDash.textDark }}>
      <Navbar active="profile" />

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        <Link
          to="/doctor-profile"
          className="mb-4 inline-flex items-center gap-1 text-sm font-medium"
          style={{ color: DocDash.green }}
        >
          <ArrowLeft size={16} />
          Back to Profile
        </Link>

        <div className="mb-6 flex items-center gap-3">
          <span
            className="flex h-10 w-10 items-center justify-center rounded-xl"
            style={{ background: DocDash.greenTint, color: DocDash.green }}
          >
            <CalendarClock size={20} />
          </span>
          <div>
            <h1 className="text-lg sm:text-xl font-bold">
              Set Your <span style={{ color: DocDash.green }}>Schedule</span>
            </h1>
            <p className="text-xs sm:text-sm" style={{ color: DocDash.textMute }}>
              Choose which days you're available, your hours, how long each session runs, and your consultation fee.
            </p>
          </div>
        </div>

        {loadError && (
          <div className="mb-6 rounded-xl px-4 py-3 text-sm" style={{ background: "#fef2f2", border: "1px solid #fecaca", color: DocDash.danger }}>
            {loadError}
          </div>
        )}

        {!loading && !verified && (
          <div className="mb-6 rounded-xl px-4 py-3 text-sm" style={{ background: "#fffbeb", border: "1px solid #fde68a", color: "#b45309" }}>
            You need to be verified before setting your schedule. You can still fill this in, but saving is disabled
            until staff verifies your account.
          </div>
        )}

        {loading || !schedule ? (
          <p className="py-10 text-center text-sm" style={{ color: DocDash.textMute }}>
            Loading your schedule…
          </p>
        ) : (
          <div className="space-y-5">
            {/* Quick setup */}
            <div className="rounded-2xl bg-white p-5 shadow-sm sm:p-6" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
              <div className="mb-4 flex items-center gap-2">
                <Wand2 size={17} style={{ color: DocDash.teal }} />
                <h2 className="text-sm font-semibold">Quick setup</h2>
              </div>
              <p className="mb-4 text-xs" style={{ color: DocDash.textMute }}>
                Set one time frame and session length, then apply it to every day you've checked below.
              </p>
              <TimeAndLengthFields idPrefix="quick" value={quickSetup} onChange={setQuickSetup} />
              <button
                type="button"
                onClick={applyQuickSetupToChecked}
                className="mt-4 rounded-lg px-4 py-2 text-xs font-semibold text-white transition active:brightness-90"
                style={{ background: DocDash.teal }}
              >
                Apply to checked days
              </button>
            </div>

            {/* Consultation fee */}
            <div className="rounded-2xl bg-white p-5 shadow-sm sm:p-6" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
              <div className="mb-4 flex items-center gap-2">
                <Banknote size={17} style={{ color: DocDash.teal }} />
                <h2 className="text-sm font-semibold">Consultation fee</h2>
              </div>
              <p className="mb-4 text-xs" style={{ color: DocDash.textMute }}>
                Set the fee patients will see and pay when booking a consultation with you.
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:max-w-md">
                <label className="block sm:max-w-xs">
                   <span className="mb-1 block text-xs font-medium" style={{ color: DocDash.textMute }}>
                     Fee per consultation (PHP)
                   </span>
                   <div className="flex items-center gap-2">
                     <span
                       className="flex h-full items-center rounded-lg px-3 py-2 text-sm font-semibold"
                       style={{ background: DocDash.greenTint, color: DocDash.green }}
                     >
                       ₱
                     </span>
                     <input
                       id="consultation-fee"
                       type="number"
                       min="0"
                       step="1"
                       inputMode="decimal"
                       placeholder="e.g. 500"
                       className={timeInputClass}
                       value={fee}
                       onChange={(e) => {
                         const val = e.target.value;
                         setFee(val);
                         setFeeError(validateFee(val));
                       }}
                     />
                   </div>
                 </label>
                 {feeError && (
                   <p className="text-xs" style={{ color: DocDash.danger }}>
                     {feeError}
                   </p>
                 )}
                 {feeAdvisory && !feeError && (
                   <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2.5">
                     <AlertTriangle size={16} className="shrink-0 text-amber-600 mt-0.5" />
                     <div>
                       <p className="font-semibold text-amber-800">Benchmark Notice</p>
                       <p className="mt-0.5 text-amber-700 leading-relaxed">{feeAdvisory}</p>
                     </div>
                   </div>
                 )}
                 <p className="text-[11px] leading-relaxed" style={{ color: DocDash.textMute }}>
                   Standard Philippine teleconsultations typically range from ₱300 to ₱3,000 (MyDoktor.ph, 2026). You have full autonomy to set your rate based on your specialty and experience.
                 </p>
               </div>
            </div>

            {/* Weekly schedule */}
            <div className="rounded-2xl bg-white p-5 shadow-sm sm:p-6" style={{ border: `1px solid ${DocDash.cardBorder}` }}>
              <h2 className="mb-4 text-sm font-semibold">Weekly availability</h2>
              <div className="divide-y" style={{ borderColor: DocDash.cardBorder }}>
                {WEEKDAYS.map((d) => {
                  const state = schedule[d.key];
                  return (
                    <div key={d.key} className="py-4 first:pt-0 last:pb-0" style={{ borderColor: DocDash.cardBorder }}>
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                        <label className="flex w-36 shrink-0 items-center gap-2.5 text-sm font-medium">
                          <input
                            type="checkbox"
                            checked={state.checked}
                            onChange={() => toggleDay(d.key)}
                            style={{ accentColor: DocDash.green }}
                            className="h-4 w-4"
                          />
                          {d.label}
                        </label>

                        {state.checked ? (
                          <div className="flex-1">
                            <TimeAndLengthFields idPrefix={d.key} value={state} onChange={(next) => updateDay(d.key, next)} />
                            {fieldErrors[d.key] && (
                              <p className="mt-1.5 text-xs" style={{ color: DocDash.danger }}>
                                {fieldErrors[d.key]}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span
                            className="flex-1 rounded-lg px-3 py-2 text-xs font-medium"
                            style={{ background: "#f1f5f9", color: DocDash.textMute }}
                          >
                            Unavailable
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !verified || !fee || feeError || !WEEKDAYS.some(d => schedule[d.key]?.checked)}
                title={!verified ? "You need to be verified before saving your schedule" : undefined}
                className="rounded-lg px-6 py-2.5 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-50"
                style={{ background: DocDash.blue }}
              >
                {saving ? "Saving…" : "Save Schedule"}
              </button>
            </div>
          </div>
        )}
      </main>

      <StatusModal
        open={saveStatus === "loading" || saveStatus === "success" || saveStatus === "error"}
        status={saveStatus === "loading" ? "loading" : saveStatus === "error" ? "error" : "success"}
        title={
          saveStatus === "loading" ? "Saving your schedule…" : saveStatus === "error" ? "Couldn't save schedule" : "Schedule saved"
        }
        message={saveStatus === "loading" ? "Please wait a moment." : saveMessage}
        accent={DocDash.blue}
        onClose={saveStatus === "loading" ? undefined : () => setSaveStatus(null)}
      />
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, CalendarClock, Wand2, Banknote } from "lucide-react";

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

const SESSION_LENGTH_OPTIONS = [15, 20, 30, 45, 60, 90];

// The doctor sets one standard consultation fee here; it's stored as a
// ConsultationRate row so the rest of the app (booking, doctor profile) can
// keep reading fees the same way it already does.
const STANDARD_RATE_LABEL = "Standard Consultation";
const STANDARD_RATE_DURATION = 30;
const STANDARD_RATE_CURRENCY = "PHP";

function validateFee(value) {
  if (value === "" || value === null) return "Consultation fee is required.";
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "Enter a fee greater than 0.";
  if (n > 1000000) return "That fee looks too high — double-check the amount.";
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
  id: null,
  start_time: "08:30",
  end_time: "18:00",
  session_length_minutes: 30,
  ...overrides,
});

function buildScheduleFromSlots(slots) {
  const schedule = {};
  WEEKDAYS.forEach((d) => {
    schedule[d.key] = defaultDayState();
  });
  slots.forEach((slot) => {
    if (!schedule[slot.day_of_week]) return;
    schedule[slot.day_of_week] = {
      checked: true,
      id: slot.id,
      start_time: toInputTime(slot.start_time),
      end_time: toInputTime(slot.end_time),
      session_length_minutes: slot.session_length_minutes,
    };
  });
  return schedule;
}

function snapshotOriginal(schedule) {
  const snap = {};
  WEEKDAYS.forEach((d) => {
    const s = schedule[d.key];
    snap[d.key] = s.checked
      ? { id: s.id, start_time: s.start_time, end_time: s.end_time, session_length_minutes: s.session_length_minutes }
      : null;
  });
  return snap;
}

function validateDay(state) {
  const [sh, sm] = state.start_time.split(":").map(Number);
  const [eh, em] = state.end_time.split(":").map(Number);
  const span = eh * 60 + em - (sh * 60 + sm);
  if (span <= 0) return "End time must be after start time.";
  const length = Number(state.session_length_minutes);
  if (!(length >= 5 && length <= 240)) return "Session length must be between 5 and 240 minutes.";
  if (length > span) return "Session length is longer than the time frame.";
  return "";
}

const timeInputClass =
  "w-full rounded-lg border border-gray-200 bg-slate-50 px-2.5 py-2 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

function TimeAndLengthFields({ value, onChange, idPrefix }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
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
          {SESSION_LENGTH_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {formatDuration(m)}
            </option>
          ))}
        </select>
      </label>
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
      for (const d of WEEKDAYS) {
        const state = schedule[d.key];
        const original = originalRef.current[d.key];
        const payload = {
          day_of_week: d.key,
          start_time: toApiTime(state.start_time),
          end_time: toApiTime(state.end_time),
          session_length_minutes: Number(state.session_length_minutes),
        };

        if (state.checked && !original) {
          await createAvailability(payload);
        } else if (state.checked && original) {
          const changed =
            original.start_time !== state.start_time ||
            original.end_time !== state.end_time ||
            Number(original.session_length_minutes) !== Number(state.session_length_minutes);
          if (changed) await updateAvailability(original.id, payload);
        } else if (!state.checked && original) {
          await deleteAvailability(original.id);
        }
      }

      if (fee !== originalFeeRef.current) {
        const ratePayload = {
          label: STANDARD_RATE_LABEL,
          duration_minutes: STANDARD_RATE_DURATION,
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
              <div className="grid grid-cols-1 gap-2 sm:max-w-xs">
                <label className="block">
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
                        setFee(e.target.value);
                        setFeeError("");
                      }}
                    />
                  </div>
                </label>
                {feeError && (
                  <p className="text-xs" style={{ color: DocDash.danger }}>
                    {feeError}
                  </p>
                )}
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
                disabled={saving || !verified}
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

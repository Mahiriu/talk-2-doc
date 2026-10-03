import { useEffect, useRef, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  CalendarClock,
  Wand2,
  Banknote,
  AlertTriangle,
  X,
  Layers,
  Loader2,
  Copy,
  Clock,
  Sparkles,
} from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import {
  getMyAvailability,
  batchSaveAvailability,
  createAvailability,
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
  { key: "monday", label: "Monday", short: "Mon", abbr: "M" },
  { key: "tuesday", label: "Tuesday", short: "Tue", abbr: "T" },
  { key: "wednesday", label: "Wednesday", short: "Wed", abbr: "W" },
  { key: "thursday", label: "Thursday", short: "Thu", abbr: "T" },
  { key: "friday", label: "Friday", short: "Fri", abbr: "F" },
  { key: "saturday", label: "Saturday", short: "Sat", abbr: "S" },
  { key: "sunday", label: "Sunday", short: "Sun", abbr: "S" },
];

const SESSION_LENGTH_OPTIONS = [
  { value: 15, label: "15 min (Express)" },
  { value: 20, label: "20 min (Brief)" },
  { value: 30, label: "30 min (Standard)" },
  { value: 45, label: "45 min (Comprehensive)" },
  { value: 60, label: "60 min (Extended)" },
  { value: 90, label: "90 min (In-depth)" },
];

const SCHEDULE_PRESETS = [
  {
    id: "weekdays_standard",
    title: "Standard Weekdays",
    subtitle: "Mon–Fri, 9:00 AM – 5:00 PM (30 min sessions)",
    days: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    startTime: "09:00",
    endTime: "17:00",
    sessionLength: 30,
    isSpecific: false,
  },
  {
    id: "morning_clinic",
    title: "Morning Clinic",
    subtitle: "Mon–Sat, 8:00 AM – 12:00 PM (30 min sessions)",
    days: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
    startTime: "08:00",
    endTime: "12:00",
    sessionLength: 30,
    isSpecific: false,
  },
  {
    id: "afternoon_clinic",
    title: "Afternoon Clinic",
    subtitle: "Mon–Fri, 1:00 PM – 5:00 PM (30 min sessions)",
    days: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    startTime: "13:00",
    endTime: "17:00",
    sessionLength: 30,
    isSpecific: false,
  },
  {
    id: "split_shift",
    title: "Split Shift (Dual Clinic)",
    subtitle: "Mon–Fri, 9:00 AM – 12:00 PM & 2:00 PM – 6:00 PM",
    days: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    startTime: "09:00",
    endTime: "18:00",
    sessionLength: 30,
    isSpecific: true,
    specificTimes: [
      { start_time: "09:00", end_time: "12:00" },
      { start_time: "14:00", end_time: "18:00" },
    ],
  },
  {
    id: "evening_clinic",
    title: "Evening Clinic",
    subtitle: "Mon–Fri, 5:00 PM – 9:00 PM (20 min sessions)",
    days: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    startTime: "17:00",
    endTime: "21:00",
    sessionLength: 20,
    isSpecific: false,
  },
  {
    id: "weekend_clinic",
    title: "Weekend Clinic",
    subtitle: "Sat–Sun, 9:00 AM – 2:00 PM (30 min sessions)",
    days: ["saturday", "sunday"],
    startTime: "09:00",
    endTime: "14:00",
    sessionLength: 30,
    isSpecific: false,
  },
];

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
    return `Fees above ₱${ADVISORY_THRESHOLD_FEE.toLocaleString()} exceed typical Philippine teleconsultation rates (₱300–₱3,000). You can still proceed, but please verify that this amount is intentional.`;
  }
  return "";
}

const formatTime12h = (t) => {
  if (!t) return "";
  const parts = t.split(":");
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return t;
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 || 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
};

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
    schedule[day].original_ids = daySlots.map((s) => s.id);
    schedule[day].session_length_minutes = daySlots[0].session_length_minutes;
    if (daySlots.length === 1) {
      schedule[day].start_time = toInputTime(daySlots[0].start_time);
      schedule[day].end_time = toInputTime(daySlots[0].end_time);
      schedule[day].is_specific = false;
      schedule[day].specific_times = [{ start_time: toInputTime(daySlots[0].start_time), end_time: "12:00" }];
    } else {
      schedule[day].is_specific = true;
      schedule[day].specific_times = daySlots.map((s) => ({
        start_time: toInputTime(s.start_time),
        end_time: toInputTime(s.end_time),
      }));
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

    const intervals = state.specific_times
      .map((st) => {
        const [sh, sm] = st.start_time.split(":").map(Number);
        const [eh, em] = st.end_time.split(":").map(Number);
        return { start: sh * 60 + sm, end: eh * 60 + em };
      })
      .sort((a, b) => a.start - b.start);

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
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100";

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
      const startMinutes = eh * 60 + em;
      if (startMinutes < 23 * 60) {
        const nsh = Math.floor(startMinutes / 60);
        const nsm = startMinutes % 60;
        nextStart = `${String(nsh).padStart(2, "0")}:${String(nsm).padStart(2, "0")}`;
        const duration = Number(value.session_length_minutes) || 30;
        const endMinutes = Math.min(startMinutes + duration, 23 * 60 + 59);
        const neh = Math.floor(endMinutes / 60);
        const nem = endMinutes % 60;
        nextEnd = `${String(neh).padStart(2, "0")}:${String(nem).padStart(2, "0")}`;
      }
    }
    onChange({
      ...value,
      specific_times: [...value.specific_times, { start_time: nextStart, end_time: nextEnd }],
    });
  };

  const removeSpecificTime = (index) => {
    onChange({
      ...value,
      specific_times: value.specific_times.filter((_, i) => i !== index),
    });
  };

  return (
    <div className="space-y-3 w-full">
      {/* Segmented Control Header (Remedy / Hypergryph inspired) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200/80 text-xs">
          <button
            type="button"
            onClick={() => onChange({ ...value, is_specific: false })}
            className={`px-3 py-1 rounded-md font-medium transition cursor-pointer ${
              !value.is_specific
                ? "bg-white text-slate-800 shadow-xs font-semibold"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            Standard Window
          </button>
          <button
            type="button"
            onClick={() => onChange({ ...value, is_specific: true })}
            className={`px-3 py-1 rounded-md font-medium transition cursor-pointer ${
              value.is_specific
                ? "bg-white text-slate-800 shadow-xs font-semibold"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            Discrete Slots
          </button>
        </div>
      </div>

      {!value.is_specific ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Start Time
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
            <span className="mb-1 block text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              End Time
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
            <span className="mb-1 block text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Session Length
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
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              Active Time Ranges ({value.specific_times?.length || 0})
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500">Session:</span>
              <select
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 outline-none focus:border-teal-400"
                value={value.session_length_minutes}
                onChange={(e) => onChange({ ...value, session_length_minutes: Number(e.target.value) })}
              >
                {SESSION_LENGTH_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {value.specific_times.map((st, i) => (
              <div
                key={i}
                className="flex items-center gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200 shadow-2xs"
              >
                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                  <input
                    type="time"
                    className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs outline-none transition focus:border-teal-400 focus:bg-white"
                    value={st.start_time}
                    onChange={(e) => handleSpecificChange(i, "start_time", e.target.value)}
                  />
                  <span className="text-xs text-slate-400 font-medium">to</span>
                  <input
                    type="time"
                    className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs outline-none transition focus:border-teal-400 focus:bg-white"
                    value={st.end_time}
                    onChange={(e) => handleSpecificChange(i, "end_time", e.target.value)}
                  />
                </div>
                {value.specific_times.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeSpecificTime(i)}
                    className="p-1 text-slate-400 hover:text-red-500 rounded transition cursor-pointer"
                    title="Remove slot"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-1 text-xs">
            <button
              type="button"
              onClick={addSpecificTime}
              className="font-semibold text-teal-600 hover:text-teal-800 transition cursor-pointer"
            >
              + Add time range
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...value, is_specific: false })}
              className="text-slate-400 hover:text-slate-600 transition cursor-pointer"
            >
              Switch to continuous window
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function DoctorSchedule() {
  useRoleGuard(["doctor"]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [schedule, setSchedule] = useState(null);
  const [quickSetup, setQuickSetup] = useState(defaultDayState());
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null);
  const [saveMessage, setSaveMessage] = useState("");
  const [fee, setFee] = useState("");
  const [feeError, setFeeError] = useState("");
  const [verified, setVerified] = useState(true);
  const originalRef = useRef({});
  const feeRateIdRef = useRef(null);
  const originalFeeRef = useRef("");
  const originalDurationRef = useRef(STANDARD_RATE_DEFAULT_DURATION);

  const feeAdvisory = getFeeAdvisory(fee);

  const fetchAllData = useCallback(async () => {
    const [slots, rates, profile] = await Promise.all([
      getMyAvailability(),
      getMyRates(),
      getMyDoctorProfile(),
    ]);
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
  }, []);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchAllData()
      .catch((err) => {
        if (active) setLoadError(err.message || "Failed to load schedule");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAllData]);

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

  const applyPreset = (presetId) => {
    const preset = SCHEDULE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const newQuick = {
      ...quickSetup,
      start_time: preset.startTime,
      end_time: preset.endTime,
      session_length_minutes: preset.sessionLength,
      is_specific: preset.isSpecific,
      specific_times: preset.specificTimes
        ? JSON.parse(JSON.stringify(preset.specificTimes))
        : [{ start_time: preset.startTime, end_time: preset.endTime }],
    };
    setQuickSetup(newQuick);

    setSchedule((prev) => {
      const next = { ...prev };
      WEEKDAYS.forEach((d) => {
        const isTarget = preset.days.includes(d.key);
        next[d.key] = {
          ...next[d.key],
          checked: isTarget,
          start_time: preset.startTime,
          end_time: preset.endTime,
          session_length_minutes: preset.sessionLength,
          is_specific: preset.isSpecific,
          specific_times: preset.specificTimes
            ? JSON.parse(JSON.stringify(preset.specificTimes))
            : [{ start_time: preset.startTime, end_time: preset.endTime }],
        };
      });
      return next;
    });
    setFieldErrors({});
  };

  const selectDayGroup = (group) => {
    setSchedule((prev) => {
      const next = { ...prev };
      WEEKDAYS.forEach((d) => {
        if (group === "weekdays") {
          next[d.key] = { ...next[d.key], checked: ["monday", "tuesday", "wednesday", "thursday", "friday"].includes(d.key) };
        } else if (group === "weekends") {
          next[d.key] = { ...next[d.key], checked: ["saturday", "sunday"].includes(d.key) };
        } else if (group === "all") {
          next[d.key] = { ...next[d.key], checked: true };
        } else if (group === "none") {
          next[d.key] = { ...next[d.key], checked: false };
        }
      });
      return next;
    });
    setFieldErrors({});
  };

  const applyQuickSetupToTarget = (target = "checked") => {
    setSchedule((prev) => {
      const next = { ...prev };
      WEEKDAYS.forEach((d) => {
        let shouldApply = false;
        if (target === "checked" && next[d.key].checked) shouldApply = true;
        if (target === "weekdays" && ["monday", "tuesday", "wednesday", "thursday", "friday"].includes(d.key)) {
          shouldApply = true;
          next[d.key].checked = true;
        }
        if (target === "all") {
          shouldApply = true;
          next[d.key].checked = true;
        }

        if (shouldApply) {
          next[d.key] = {
            ...next[d.key],
            start_time: quickSetup.start_time,
            end_time: quickSetup.end_time,
            session_length_minutes: quickSetup.session_length_minutes,
            is_specific: quickSetup.is_specific,
            specific_times: quickSetup.specific_times
              ? JSON.parse(JSON.stringify(quickSetup.specific_times))
              : [{ start_time: "08:30", end_time: "12:00" }],
          };
        }
      });
      return next;
    });
    setFieldErrors({});
  };

  const copyDayHoursToAllActive = (sourceKey) => {
    const source = schedule[sourceKey];
    if (!source) return;
    setSchedule((prev) => {
      const next = { ...prev };
      WEEKDAYS.forEach((d) => {
        if (next[d.key].checked && d.key !== sourceKey) {
          next[d.key] = {
            ...next[d.key],
            start_time: source.start_time,
            end_time: source.end_time,
            session_length_minutes: source.session_length_minutes,
            is_specific: source.is_specific,
            specific_times: source.specific_times
              ? JSON.parse(JSON.stringify(source.specific_times))
              : [{ start_time: source.start_time, end_time: source.end_time }],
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
      const allSlots = [];
      for (const d of WEEKDAYS) {
        const state = schedule[d.key];
        if (state.checked) {
          const blocks = state.is_specific ? state.specific_times : [state];
          for (const b of blocks) {
            allSlots.push({
              day_of_week: d.key,
              start_time: toApiTime(b.start_time),
              end_time: toApiTime(b.end_time),
              session_length_minutes: Number(state.session_length_minutes),
            });
          }
        }
      }

      try {
        await batchSaveAvailability(allSlots);
      } catch {
        const existingSlots = await getMyAvailability();
        for (const slot of existingSlots) {
          try {
            await deleteAvailability(slot.id);
          } catch {
            // fallback ignore
          }
        }

        for (const slot of allSlots) {
          await createAvailability(slot);
        }
      }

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

      await fetchAllData();
      setSaveStatus("success");
      setSaveMessage("Your weekly schedule and consultation fee are now live for patients.");
    } catch (err) {
      setSaveStatus("error");
      setSaveMessage(err.message || "Failed to save schedule.");
    } finally {
      setSaving(false);
    }
  };

  const activeDaysCount = schedule ? WEEKDAYS.filter((d) => schedule[d.key]?.checked).length : 0;

  return (
    <div className="min-h-screen w-full pb-20" style={{ background: DocDash.page, color: DocDash.textDark }}>
      <Navbar active="profile" />

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        {/* Navigation Breadcrumb */}
        <Link
          to="/doctor-profile"
          className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-teal-600 hover:text-teal-800 transition"
        >
          <ArrowLeft size={14} />
          Back to Profile
        </Link>

        {/* Tactical Header (Hypergryph / Remedy inspired) */}
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-200/60 shadow-2xs"
              style={{ background: DocDash.greenTint, color: DocDash.green }}
            >
              <CalendarClock size={22} />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold tracking-tight">
                  Doctor <span style={{ color: DocDash.green }}>Schedule</span>
                </h1>
                <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[10px] font-bold text-slate-700 tracking-wider">
                  HOURS & RATES
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Configure your weekly clinical timetable, appointment lengths, and consultation rates.
              </p>
            </div>
          </div>

          {/* Operational Status Pill (Hypergryph style status badge) */}
          {schedule && (
            <div className="flex items-center gap-2 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-2xs self-start sm:self-auto">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                <span className="h-2 w-2 rounded-full bg-teal-500 animate-pulse" />
                <span>{activeDaysCount}/7 Days Active</span>
              </div>
              <span className="text-slate-200">|</span>
              <div className="flex items-center gap-1">
                {WEEKDAYS.map((d) => {
                  const isActive = schedule[d.key]?.checked;
                  return (
                    <span
                      key={d.key}
                      title={`${d.label}: ${isActive ? "Active" : "Unavailable"}`}
                      className={`h-5 w-5 rounded-md text-[10px] font-bold flex items-center justify-center transition ${
                        isActive
                          ? "bg-teal-600 text-white"
                          : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {d.abbr}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {loadError && (
          <div className="mb-6 rounded-xl px-4 py-3 text-sm bg-red-50 border border-red-200 text-red-700 flex items-center gap-2">
            <AlertTriangle size={16} className="shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        {!loading && !verified && (
          <div className="mb-6 rounded-xl px-4 py-3 text-xs sm:text-sm bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2.5">
            <AlertTriangle size={18} className="shrink-0 text-amber-600" />
            <span>
              You need to be verified before your schedule goes live. You can configure hours now, but saving is locked until verification is approved.
            </span>
          </div>
        )}

        {loading || !schedule ? (
          <div className="py-16 text-center space-y-3">
            <Loader2 size={32} className="mx-auto animate-spin text-teal-600" />
            <p className="text-sm font-medium text-slate-500">
              Loading your clinical schedule…
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* ========================================================
                SECTION 01: QUICK SETUP & CLINICAL PRESETS
                ======================================================== */}
            <div className="rounded-2xl bg-white p-5 sm:p-6 shadow-xs border border-slate-200">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-teal-600">01 //</span>
                  <div className="flex items-center gap-1.5">
                    <Sparkles size={16} className="text-teal-600" />
                    <h2 className="text-sm font-bold text-slate-900">Quick Setup & Clinical Presets</h2>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-slate-400">
                  Select a template to auto-populate
                </span>
              </div>

              {/* 6 Clinical Presets Cards (Clean, tactical grid) */}
              <div className="mb-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {SCHEDULE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset.id)}
                      className="group flex flex-col justify-between rounded-xl border border-slate-200/90 bg-slate-50/50 p-3 text-left transition hover:border-teal-400 hover:bg-white hover:shadow-xs cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-1 mb-1.5">
                        <span className="text-xs font-bold text-slate-800 group-hover:text-teal-700 transition">
                          {preset.title}
                        </span>
                        <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700 border border-teal-200/60 shrink-0">
                          {preset.sessionLength}m
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-auto pt-2 border-t border-slate-200/60">
                        <span className="text-[11px] text-slate-500 font-medium truncate">
                          {preset.isSpecific
                            ? "Split Shift (Dual)"
                            : `${formatTime12h(preset.startTime)} – ${formatTime12h(preset.endTime)}`}
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          {WEEKDAYS.map((d) => {
                            const isIncluded = preset.days.includes(d.key);
                            return (
                              <span
                                key={d.key}
                                className={`text-[9px] font-bold px-0.5 ${
                                  isIncluded ? "text-teal-600" : "text-slate-300"
                                }`}
                              >
                                {d.abbr}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Batch Configurator */}
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Wand2 size={14} className="text-teal-600" />
                    <span className="text-xs font-bold text-slate-800">
                      Batch Configure Custom Hours
                    </span>
                  </div>
                  {/* Day shortcut buttons */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-400 mr-1">Select:</span>
                    <button
                      type="button"
                      onClick={() => selectDayGroup("weekdays")}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-teal-300 hover:bg-teal-50/50 transition cursor-pointer"
                    >
                      Mon–Fri
                    </button>
                    <button
                      type="button"
                      onClick={() => selectDayGroup("weekends")}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-teal-300 hover:bg-teal-50/50 transition cursor-pointer"
                    >
                      Sat–Sun
                    </button>
                    <button
                      type="button"
                      onClick={() => selectDayGroup("all")}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-teal-300 hover:bg-teal-50/50 transition cursor-pointer"
                    >
                      All 7 Days
                    </button>
                    <button
                      type="button"
                      onClick={() => selectDayGroup("none")}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-red-600 hover:border-red-200 hover:bg-red-50 transition cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <TimeAndLengthFields
                  idPrefix="quick"
                  value={quickSetup}
                  onChange={setQuickSetup}
                />

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/60">
                  <button
                    type="button"
                    onClick={() => applyQuickSetupToTarget("checked")}
                    className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-2xs transition active:brightness-90 cursor-pointer"
                    style={{ background: DocDash.teal }}
                  >
                    <Layers size={13} />
                    Apply to Active Days
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickSetupToTarget("weekdays")}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300 transition cursor-pointer"
                  >
                    Apply to Mon–Fri
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickSetupToTarget("all")}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300 transition cursor-pointer"
                  >
                    Apply to All 7 Days
                  </button>
                </div>
              </div>
            </div>

            {/* ========================================================
                SECTION 02: CONSULTATION RATE
                ======================================================== */}
            <div className="rounded-2xl bg-white p-5 sm:p-6 shadow-xs border border-slate-200">
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-teal-600">02 //</span>
                  <div className="flex items-center gap-1.5">
                    <Banknote size={16} className="text-teal-600" />
                    <h2 className="text-sm font-bold text-slate-900">Consultation Rate</h2>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-slate-400">
                  Philippine Teleconsultation (PHP)
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                <div>
                  <label className="block max-w-xs">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Standard Fee (PHP) <span className="text-red-500">*</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className="flex h-10 items-center justify-center rounded-lg px-3 text-sm font-bold"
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
                    <p className="mt-2 text-xs font-medium text-red-600 flex items-center gap-1">
                      <AlertTriangle size={13} className="shrink-0" />
                      {feeError}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs text-slate-600 space-y-1.5">
                  <p className="font-semibold text-slate-800">Rate Guidance</p>
                  <p className="text-[11px] leading-relaxed">
                    Standard Philippine teleconsultations typically range from ₱300 to ₱3,000. You have full autonomy to establish your rate according to your clinical specialty and credentials.
                  </p>
                  {feeAdvisory && !feeError && (
                    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 flex items-start gap-2">
                      <AlertTriangle size={15} className="shrink-0 text-amber-600 mt-0.5" />
                      <div>
                        <p className="font-bold text-amber-900">Benchmark Notice</p>
                        <p className="text-[11px] text-amber-800 leading-snug">{feeAdvisory}</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* ========================================================
                SECTION 03: WEEKLY TIMETABLE
                ======================================================== */}
            <div className="rounded-2xl bg-white p-5 sm:p-6 shadow-xs border border-slate-200">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-teal-600">03 //</span>
                  <div className="flex items-center gap-1.5">
                    <Clock size={16} className="text-teal-600" />
                    <h2 className="text-sm font-bold text-slate-900">Weekly Availability Timetable</h2>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-slate-400">
                  {activeDaysCount} of 7 days scheduled
                </span>
              </div>

              {/* Roster of 7 Weekdays */}
              <div className="space-y-2.5">
                {WEEKDAYS.map((d) => {
                  const state = schedule[d.key];
                  const isChecked = state.checked;
                  const hasError = !!fieldErrors[d.key];

                  // INACTIVE DAY: Clean, single-row compact bar
                  if (!isChecked) {
                    return (
                      <div
                        key={d.key}
                        onClick={() => toggleDay(d.key)}
                        className="group flex items-center justify-between rounded-xl border border-dashed border-slate-200 bg-slate-50/40 px-4 py-2.5 transition hover:border-teal-400 hover:bg-teal-50/20 cursor-pointer"
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={false}
                            onChange={() => toggleDay(d.key)}
                            className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                          />
                          <span className="text-xs sm:text-sm font-medium text-slate-500 group-hover:text-slate-800 transition">
                            {d.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="hidden sm:inline text-[11px] text-slate-400 group-hover:text-teal-600 transition font-medium">
                            Click to activate
                          </span>
                          <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                            UNAVAILABLE
                          </span>
                        </div>
                      </div>
                    );
                  }

                  // ACTIVE DAY: Elevated card with teal left accent
                  return (
                    <div
                      key={d.key}
                      className={`rounded-xl border bg-white p-4 sm:p-5 shadow-2xs transition ${
                        hasError
                          ? "border-red-300 ring-1 ring-red-100"
                          : "border-slate-200 border-l-4 border-l-teal-500"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={true}
                            onChange={() => toggleDay(d.key)}
                            className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                          />
                          <span className="text-xs sm:text-sm font-bold text-slate-900">
                            {d.label}
                          </span>
                          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700 border border-teal-200/60">
                            ACTIVE
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => copyDayHoursToAllActive(d.key)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-teal-700 transition cursor-pointer"
                            title="Copy this day's hours to all other enabled days"
                          >
                            <Copy size={12} />
                            <span>Copy to all active days</span>
                          </button>
                        </div>
                      </div>

                      <div className="pt-3">
                        <TimeAndLengthFields
                          idPrefix={d.key}
                          value={state}
                          onChange={(next) => updateDay(d.key, next)}
                        />
                        {hasError && (
                          <p className="mt-2 text-xs font-medium text-red-600 flex items-center gap-1">
                            <AlertTriangle size={13} className="shrink-0" />
                            {fieldErrors[d.key]}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ========================================================
                STICKY COMMAND BAR (Remedy / Hypergryph Save Deck)
                ======================================================== */}
            <div className="sticky bottom-4 z-20 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur-md flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3 w-full sm:w-auto">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600 border border-teal-100">
                  <CalendarClock size={20} />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    {activeDaysCount} {activeDaysCount === 1 ? "day" : "days"} configured • {fee ? `₱${Number(fee).toLocaleString()}` : "₱0"} fee
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {!verified
                      ? "Account verification required before saving schedule."
                      : activeDaysCount === 0
                      ? "Select at least one day to enable your clinical schedule."
                      : "Ready to publish your weekly schedule for patient bookings."}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !verified || !fee || feeError || activeDaysCount === 0}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Saving Schedule...</span>
                  </>
                ) : (
                  <span>Save Schedule</span>
                )}
              </button>
            </div>
          </div>
        )}
      </main>

      <StatusModal
        open={saveStatus === "loading" || saveStatus === "success" || saveStatus === "error"}
        status={saveStatus === "loading" ? "loading" : saveStatus === "error" ? "error" : "success"}
        title={
          saveStatus === "loading"
            ? "Saving your schedule…"
            : saveStatus === "error"
            ? "Couldn't save schedule"
            : "Schedule saved"
        }
        message={saveStatus === "loading" ? "Please wait a moment." : saveMessage}
        accent={DocDash.blue}
        onClose={saveStatus === "loading" ? undefined : () => setSaveStatus(null)}
      />
    </div>
  );
}

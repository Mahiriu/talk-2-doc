import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Search, SlidersHorizontal, ChevronLeft, ChevronRight, MoreVertical, Eye, X, ShieldCheck, UserCheck, AlertTriangle, Ban } from "lucide-react";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { getVerifications } from "../api/verificationHandler";
import { getPatientSubmittedIds, suspendUser, unsuspendUser } from "../api/adminHandler";
import { resolveMediaUrl } from "../api/axios";
import { calculateAge } from "../utils/validators";
import AdminHeader from "../components/AdminHeader";
import ImageLightboxModal from "../components/ImageLightboxModal";
import StatusModal from "../components/StatusModal";

const Colors = {
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  teal: "#0d9488",
  tealTint: "#ccfbf1",
  blue: "#2563eb",
  blueTint: "#dbeafe",
  green: "#16a34a",
  greenTint: "#dcfce7",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  danger: "#dc2626",
  dangerBg: "#fee2e2",
};

const STATUS_OPTIONS = [
  { value: "", label: "All Status" },
  { value: "approved", label: "Verified" },
  { value: "pending", label: "Pending" },
  { value: "rejected", label: "Rejected" },
  { value: "needs_more_info", label: "Needs Info" },
];

const PATIENT_FILTER_OPTIONS = [
  { value: "all", label: "All Patients" },
  { value: "minors", label: "Minors (<18)" },
  { value: "adults", label: "Adults (18+)" },
  { value: "submitted", label: "ID Submitted" },
  { value: "not_submitted", label: "No ID Attached" },
];

function formatBirthDate(val) {
  if (!val || val === "—") return "—";
  const d = new Date(`${val}T00:00:00`);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function statusMeta(status) {
  switch (status) {
    case "approved":
      return { label: "Verified", bg: Colors.greenTint, color: Colors.green };
    case "rejected":
      return { label: "Reject", bg: Colors.dangerBg, color: Colors.danger };
    case "needs_more_info":
      return { label: "Needs Info", bg: Colors.blueTint, color: Colors.blue };
    default:
      return { label: "Pending", bg: Colors.amberBg, color: Colors.amberText };
  }
}

function StatusBadge({ status }) {
  const { label, bg, color } = statusMeta(status);
  return (
    <span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium" style={{ background: bg, color }}>
      {label}
    </span>
  );
}

function nicknNames(name) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  for (let i = 0; i < name.length; i++) a = name.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function Avatar({ name, src }) {
  const [errored, setErrored] = useState(false);
  if (!src || errored) {
    return (
      <span
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
        style={{ background: avatarColor(name || "?"), color: "#374151" }}
      >
        {nicknNames(name || "?")}
      </span>
    );
  }
  return <img src={src} alt={name} onError={() => setErrored(true)} className="h-11 w-11 shrink-0 rounded-full object-cover" />;
}

function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const datePart = d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const timePart = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
  return `${datePart} ${timePart}`;
}

function pageWindow(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, 2, total, total - 1]);
  for (let p = current - 1; p <= current + 1; p++) {
    if (p >= 1 && p <= total) pages.add(p);
  }
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, idx) => {
    if (idx > 0 && p - sorted[idx - 1] > 1) out.push("…");
    out.push(p);
  });
  return out;
}

const PAGE_SIZE = 10;

export default function AdminVerificationList() {
  useRoleGuard(["staff"], "/admin-login");

  const [searchParams, setSearchParams] = useSearchParams();
  const currentTab = searchParams.get("tab") === "patients" ? "patients" : "doctors";

  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [status, setStatus] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [patientFilter, setPatientFilter] = useState("all");
  const [patientFilterOpen, setPatientFilterOpen] = useState(false);
  const filterRef = useRef(null);
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [patientRows, setPatientRows] = useState([]);
  const [patientLoading, setPatientLoading] = useState(false);
  const [patientPage, setPatientPage] = useState(1);
  const [openActionId, setOpenActionId] = useState(null);
  const [viewingIdPatient, setViewingIdPatient] = useState(null);
  const [lightbox, setLightbox] = useState({ open: false, src: null, title: "" });
  const [selectedPatient, setSelectedPatient] = useState(null);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (!e.target.closest(".actions-dropdown-container")) {
        setOpenActionId(null);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    setPatientPage(1);
    setOpenActionId(null);
  }, [patientFilter, search, appliedSearch]);

  const [suspendModal, setSuspendModal] = useState({ open: false, user: null, reason: "" });
  const [suspendSubmitting, setSuspendSubmitting] = useState(false);
  const [suspendError, setSuspendError] = useState("");
  const [unsuspendModal, setUnsuspendModal] = useState({ open: false, user: null });
  const [unsuspendSubmitting, setUnsuspendSubmitting] = useState(false);
  const [unsuspendError, setUnsuspendError] = useState("");
  const [feedbackModal, setFeedbackModal] = useState({ open: false, title: "", message: "", status: "success" });

  const refreshData = () => {
    if (currentTab === "patients") {
      setPatientLoading(true);
      getPatientSubmittedIds()
        .then((data) => setPatientRows(data || []))
        .catch((err) => setError(err.message))
        .finally(() => setPatientLoading(false));
    } else {
      setLoading(true);
      getVerifications({ page, search: appliedSearch, status })
        .then((data) => {
          setRows(data.items ?? []);
          setCount(data.count ?? 0);
        })
        .catch((err) => setError(err.message))
        .finally(() => setLoading(false));
    }
  };

  const handleOpenSuspend = (user) => {
    setSuspendModal({ open: true, user, reason: "" });
    setSuspendError("");
  };

  const handleConfirmSuspend = async (e) => {
    e.preventDefault();
    if (!suspendModal.reason.trim()) {
      setSuspendError("Please specify a suspension reason.");
      return;
    }
    setSuspendSubmitting(true);
    setSuspendError("");
    try {
      await suspendUser(suspendModal.user.user_id, suspendModal.reason.trim());
      const name = suspendModal.user.patient_name || `Dr. ${suspendModal.user.doctor_name}`;
      setSuspendModal({ open: false, user: null, reason: "" });
      setFeedbackModal({
        open: true,
        title: "Account Suspended",
        message: `${name}'s account has been suspended and login access is blocked.`,
        status: "success",
      });
      refreshData();
    } catch (err) {
      setSuspendError(err.message);
    } finally {
      setSuspendSubmitting(false);
    }
  };

  const handleOpenUnsuspend = (user) => {
    setUnsuspendModal({ open: true, user });
    setUnsuspendError("");
  };

  const handleConfirmUnsuspend = async () => {
    if (!unsuspendModal.user) return;
    setUnsuspendSubmitting(true);
    setUnsuspendError("");
    const name = unsuspendModal.user.patient_name || `Dr. ${unsuspendModal.user.doctor_name}`;
    try {
      await unsuspendUser(unsuspendModal.user.user_id);
      setUnsuspendModal({ open: false, user: null });
      setFeedbackModal({
        open: true,
        title: "Account Reinstated",
        message: `${name}'s account has been reinstated and is now active.`,
        status: "success",
      });
      refreshData();
    } catch (err) {
      setUnsuspendError(err.message || "Failed to unsuspend account.");
    } finally {
      setUnsuspendSubmitting(false);
    }
  };

  useEffect(() => {
    function handleClickOutside(e) {
      if (filterRef.current && !filterRef.current.contains(e.target)) {
        setFiltersOpen(false);
        setPatientFilterOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    setSearch("");
    setAppliedSearch("");
    setPage(1);
    setPatientFilter("all");
  }, [currentTab]);

  useEffect(() => {
    if (currentTab === "patients") {
      let active = true;
      setPatientLoading(true);
      setError("");
      getPatientSubmittedIds()
        .then((data) => {
          if (!active) return;
          setPatientRows(data || []);
        })
        .catch((err) => {
          if (active) setError(err.message);
        })
        .finally(() => {
          if (active) setPatientLoading(false);
        });
      return () => {
        active = false;
      };
    } else {
      let active = true;
      setLoading(true);
      setError("");

      getVerifications({ page, search: appliedSearch, status })
        .then((data) => {
          if (!active) return;
          setRows(data.items ?? []);
          setCount(data.count ?? 0);
        })
        .catch((err) => {
          if (active) setError(err.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });

      return () => {
        active = false;
      };
    }
  }, [currentTab, page, appliedSearch, status]);

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const rangeStart = count ? (page - 1) * PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min(page * PAGE_SIZE, count);

  const applySearch = () => {
    setAppliedSearch(search);
    setPage(1);
  };

  const getPatientAge = (p) => {
    if (p.age != null) return p.age;
    if (p.date_of_birth && p.date_of_birth !== "—") return calculateAge(p.date_of_birth);
    return null;
  };

  const getIsMinor = (p) => {
    const age = getPatientAge(p);
    return Boolean(p.is_minor || (age !== null && age < 18));
  };

  const minorCount = patientRows.filter((p) => getIsMinor(p)).length;
  const adultCount = patientRows.filter((p) => !getIsMinor(p)).length;
  const submittedCount = patientRows.filter((p) => p.has_id).length;
  const notSubmittedCount = patientRows.filter((p) => !p.has_id).length;

  const getPatientFilterCount = (filterValue) => {
    if (filterValue === "all") return patientRows.length;
    if (filterValue === "minors") return minorCount;
    if (filterValue === "adults") return adultCount;
    if (filterValue === "submitted") return submittedCount;
    if (filterValue === "not_submitted") return notSubmittedCount;
    return 0;
  };

  const filteredPatients = patientRows.filter((p) => {
    const isMinor = getIsMinor(p);
    if (patientFilter === "minors" && !isMinor) return false;
    if (patientFilter === "adults" && isMinor) return false;
    if (patientFilter === "submitted" && !p.has_id) return false;
    if (patientFilter === "not_submitted" && p.has_id) return false;

    const q = (search || appliedSearch).trim().toLowerCase();
    if (!q) return true;
    return (
      (p.patient_name || "").toLowerCase().includes(q) ||
      (p.email || "").toLowerCase().includes(q) ||
      (p.phone || "").toLowerCase().includes(q) ||
      (p.id_type || "").toLowerCase().includes(q) ||
      (p.guardian_name || "").toLowerCase().includes(q)
    );
  });

  const PATIENT_PAGE_SIZE = 10;
  const patientTotalPages = Math.max(1, Math.ceil(filteredPatients.length / PATIENT_PAGE_SIZE));
  const patientRangeStart = filteredPatients.length === 0 ? 0 : (patientPage - 1) * PATIENT_PAGE_SIZE + 1;
  const patientRangeEnd = Math.min(patientPage * PATIENT_PAGE_SIZE, filteredPatients.length);
  const paginatedPatients = filteredPatients.slice(
    (patientPage - 1) * PATIENT_PAGE_SIZE,
    patientPage * PATIENT_PAGE_SIZE
  );

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <AdminHeader active={currentTab === "patients" ? "patient_ids" : "users"} />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">
              {currentTab === "patients" ? "Patients" : "Doctor Verification List"}
            </h1>
            <p className="text-sm" style={{ color: Colors.textMute }}>
              {currentTab === "patients"
                ? "Review patient records, identification, and minor parental consent status"
                : "Manage Doctor Verification"}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" style={{ color: Colors.textMute }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applySearch()}
              placeholder={currentTab === "patients" ? "Search patient name, email, phone, ID type..." : "Search for doctor..."}
              className="w-full rounded-full border bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              style={{ borderColor: Colors.cardBorder }}
            />
          </div>

          {currentTab === "doctors" && (
            <div className="relative" ref={filterRef}>
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                className="flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition hover:bg-blue-50"
                style={{ borderColor: Colors.blue, color: Colors.blue, background: Colors.blueTint }}
              >
                <SlidersHorizontal size={15} />
                Filter
              </button>
              {filtersOpen && (
                <div
                  className="absolute right-0 top-full z-20 mt-2 w-48 rounded-xl bg-white p-2 shadow-lg"
                  style={{ border: `1px solid ${Colors.cardBorder}` }}
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setStatus(opt.value);
                        setPage(1);
                        setFiltersOpen(false);
                      }}
                      className="block w-full rounded-lg px-3 py-2 text-left text-sm font-medium transition hover:bg-slate-50"
                      style={{ color: status === opt.value ? Colors.blue : Colors.textDark }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {currentTab === "patients" && (
            <div className="relative" ref={filterRef}>
              <button
                type="button"
                onClick={() => setPatientFilterOpen((v) => !v)}
                className="flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition hover:bg-blue-50"
                style={{ borderColor: Colors.blue, color: Colors.blue, background: Colors.blueTint }}
              >
                <SlidersHorizontal size={15} />
                {PATIENT_FILTER_OPTIONS.find((opt) => opt.value === patientFilter)?.label || "Filter"}
              </button>
              {patientFilterOpen && (
                <div
                  className="absolute right-0 top-full z-20 mt-2 w-56 rounded-xl bg-white p-2 shadow-lg"
                  style={{ border: `1px solid ${Colors.cardBorder}` }}
                >
                  {PATIENT_FILTER_OPTIONS.map((opt) => {
                    const isSelected = patientFilter === opt.value;
                    const optCount = getPatientFilterCount(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setPatientFilter(opt.value);
                          setPatientFilterOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium transition hover:bg-slate-50 ${
                          isSelected ? "font-semibold bg-blue-50/60" : ""
                        }`}
                        style={{ color: isSelected ? Colors.blue : Colors.textDark }}
                      >
                        <span>{opt.label}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs ${
                            isSelected ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {optCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {currentTab === "patients" && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {[
              { key: "all", label: "All Patients", count: patientRows.length },
              { key: "minors", label: "Minors (<18)", count: minorCount },
              { key: "adults", label: "Adults (18+)", count: adultCount },
              { key: "submitted", label: "ID Submitted", count: submittedCount },
              { key: "not_submitted", label: "No ID Attached", count: notSubmittedCount },
            ].map((tab) => {
              const active = patientFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setPatientFilter(tab.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? "bg-blue-600 text-white shadow-sm"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                      active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
            {patientFilter !== "all" && (
              <button
                type="button"
                onClick={() => setPatientFilter("all")}
                className="text-xs text-slate-500 hover:text-slate-800 underline ml-1"
              >
                Reset filter
              </button>
            )}
          </div>
        )}

        <div className="mt-5 overflow-x-auto rounded-2xl bg-white shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          {currentTab === "patients" ? (
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead>
                <tr style={{ background: Colors.page, borderBottom: `1px solid ${Colors.cardBorder}` }}>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Patient's Name</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Age</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Guardian</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Consent/ID Proof</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Registration Date</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Account Status</th>
                  <th className="px-5 py-3 font-medium text-right sm:text-left" style={{ color: Colors.textMute }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {patientLoading ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>Loading patient documents…</td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm" style={{ color: Colors.danger }}>{error}</td>
                  </tr>
                ) : paginatedPatients.length ? (
                  paginatedPatients.map((row) => {
                    const isMinor = getIsMinor(row);
                    const age = getPatientAge(row);
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/50 transition-colors" style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                        {/* 1. Patient's Name: only fetch full name, email and mobile number */}
                        <td className="px-5 py-3.5 max-w-[240px]">
                          <div className="flex items-center gap-3">
                            <Avatar name={row.patient_name} />
                            <div className="min-w-0 flex-1">
                              <span className="font-semibold truncate block" title={row.patient_name} style={{ color: Colors.textDark }}>
                                {row.patient_name}
                              </span>
                              <span className="text-xs text-slate-500 truncate block w-full" title={row.email}>
                                {row.email}
                              </span>
                              <span className="text-xs text-slate-400 truncate block w-full">
                                {row.phone && row.phone !== "—" ? row.phone : "No mobile number"}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* 2. Age: properly fetch birthdate and age */}
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <div className="font-medium" style={{ color: Colors.textDark }}>
                            {age !== null && age !== undefined ? `${age} yrs old` : "—"}
                          </div>
                          <div className="text-xs text-slate-400">
                            DOB: {formatBirthDate(row.date_of_birth)}
                          </div>
                        </td>

                        {/* 3. Guardian: medium-rounded rectangle Gray: Adult, Red: No Guardian Listed */}
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          {!isMinor ? (
                            <span className="inline-flex items-center rounded-md px-2.5 py-1 text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
                              Adult
                            </span>
                          ) : row.guardian_name ? (
                            <span className="inline-flex flex-col rounded-md px-2.5 py-1 text-xs bg-slate-50 text-slate-700 border border-slate-200" title={`Guardian: ${row.guardian_name}`}>
                              <span className="font-semibold truncate max-w-[150px]">{row.guardian_name}</span>
                              <span className="text-[10px] text-slate-500">{row.family_role || "Guardian"}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md px-2.5 py-1 text-xs font-medium bg-red-100 text-red-700 border border-red-200">
                              No Guardian Listed
                            </span>
                          )}
                        </td>

                        {/* 4. Consent/ID Proof: valid ID type on top, and green button saying View ID */}
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <div className="text-xs font-medium text-slate-700 mb-1.5 truncate max-w-[180px]">
                            {row.id_type && row.id_type !== "—" ? row.id_type : (row.has_id ? "Valid ID" : "No ID attached")}
                          </div>
                          {row.has_id ? (
                            <button
                              type="button"
                              onClick={() => setViewingIdPatient(row)}
                              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 cursor-pointer"
                              style={{ background: Colors.green }}
                            >
                              <Eye size={13} />
                              View ID
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">No ID submitted</span>
                          )}
                        </td>

                        {/* 5. Registration Date: properly fetch registration date */}
                        <td className="px-5 py-3.5 whitespace-nowrap text-xs" style={{ color: Colors.textMute }}>
                          {row.registered_on ? formatDate(row.registered_on) : "—"}
                        </td>

                        {/* 6. Account Status: medium-rounded rectangles Green: Active, Yellow: Minor, Red: Suspended */}
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          {row.is_suspended ? (
                            <span className="inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold bg-red-100 text-red-700 border border-red-200" title={row.suspension_reason || "Suspended"}>
                              Suspended
                            </span>
                          ) : isMinor ? (
                            <span className="inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold bg-yellow-100 text-yellow-800 border border-yellow-200">
                              Minor
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold bg-green-100 text-green-700 border border-green-200">
                              Active
                            </span>
                          )}
                        </td>

                        {/* 7. Actions: responsive dropdown with View Details, Suspend, and Cancel */}
                        <td className="px-5 py-3.5 whitespace-nowrap text-right sm:text-left">
                          <div className="relative inline-block text-left actions-dropdown-container">
                            <button
                              type="button"
                              onClick={() => setOpenActionId(openActionId === row.id ? null : row.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:bg-slate-50 cursor-pointer"
                              style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                            >
                              Actions
                              <ChevronDown size={14} className="text-slate-400" />
                            </button>
                            {openActionId === row.id && (
                              <div className="absolute right-0 top-full mt-1 w-36 rounded-xl border bg-white py-1 shadow-lg z-30" style={{ borderColor: Colors.cardBorder }}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedPatient(row);
                                    setOpenActionId(null);
                                  }}
                                  className="flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                                >
                                  <Eye size={13} className="text-teal-600" />
                                  View Details
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (row.is_suspended) {
                                      handleOpenUnsuspend(row);
                                    } else {
                                      handleOpenSuspend(row);
                                    }
                                    setOpenActionId(null);
                                  }}
                                  className={`flex w-full items-center gap-2 px-3 py-2 text-xs font-medium transition cursor-pointer ${
                                    row.is_suspended ? "text-green-600 hover:bg-green-50" : "text-red-600 hover:bg-red-50"
                                  }`}
                                >
                                  <Ban size={13} />
                                  {row.is_suspended ? "Unsuspend" : "Suspend"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setOpenActionId(null)}
                                  className="flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-slate-400 hover:bg-slate-50 transition cursor-pointer border-t border-slate-100"
                                >
                                  <X size={13} />
                                  Cancel
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                      {patientFilter === "minors"
                        ? "No minor patients found."
                        : patientFilter === "adults"
                        ? "No adult patients found."
                        : patientFilter === "submitted"
                        ? "No patients with submitted IDs found."
                        : patientFilter === "not_submitted"
                        ? "No patients without submitted IDs found."
                        : "No patient records found."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr style={{ background: Colors.page, borderBottom: `1px solid ${Colors.cardBorder}` }}>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Users</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>License No.</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Specialities</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Registered On</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>Loading…</td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm" style={{ color: Colors.danger }}>{error}</td>
                  </tr>
                ) : rows.length ? (
                  rows.map((row) => (
                    <tr key={row.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                      <td className="px-5 py-3.5 max-w-[220px]">
                        <div className="flex items-center gap-3">
                          <Avatar name={row.doctor_name} src={row.profile_picture} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold truncate block" title={`Dr. ${row.doctor_name}`} style={{ color: Colors.textDark }}>Dr. {row.doctor_name}</span>
                              {row.is_suspended && (
                                <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold bg-red-100 text-red-700 border border-red-200" title={`Suspended: ${row.suspension_reason || "No reason specified"}`}>
                                  Suspended
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5" style={{ color: Colors.textDark }}>{row.license_number || "—"}</td>
                      <td className="px-5 py-3.5" style={{ color: Colors.textMute }}>{row.specialization || "—"}</td>
                      <td className="px-5 py-3.5 whitespace-nowrap" style={{ color: Colors.textMute }}>{formatDate(row.applied_on)}</td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/admin-verifications/${row.id}`}
                            className="rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:bg-blue-50"
                            style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                          >
                            View
                          </Link>
                          {row.user_id && (
                            row.is_suspended ? (
                              <button
                                type="button"
                                onClick={() => handleOpenUnsuspend(row)}
                                className="rounded-lg border border-green-200 bg-green-50 px-2.5 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-100 transition cursor-pointer"
                                title="Reactivate this doctor's account"
                              >
                                Unsuspend
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenSuspend(row)}
                                className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-100 transition cursor-pointer"
                                title="Suspend this doctor's account"
                              >
                                Suspend
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                      No verification requests found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        <ImageLightboxModal
          open={lightbox.open}
          src={lightbox.src}
          title={lightbox.title}
          onClose={() => setLightbox({ open: false, src: null, title: "" })}
        />

        {/* Patient Details & Guardian Consent Modal */}
        {selectedPatient && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <div
              className="relative w-full max-w-2xl rounded-2xl bg-white p-5 sm:p-6 shadow-2xl overflow-y-auto max-h-[90vh]"
              style={{ border: `1px solid ${Colors.cardBorder}` }}
            >
              {/* Header */}
              <div className="flex items-start justify-between pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <Avatar name={selectedPatient.patient_name} />
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold" style={{ color: Colors.textDark }}>
                        {selectedPatient.patient_name}
                      </h3>
                      {getIsMinor(selectedPatient) ? (
                        <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                          Minor (&lt;18)
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium bg-slate-100 text-slate-600">
                          Adult
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">{selectedPatient.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPatient(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                >
                  <X size={20} />
                </button>
              </div>

              {/* Body */}
              <div className="mt-5 space-y-4">
                {/* 2-col Grid for Patient Demographics & Age */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50/70 border border-slate-100">
                  <div>
                    <span className="text-xs font-medium uppercase tracking-wide text-slate-400">Contact Details</span>
                    <div className="mt-2 space-y-1.5 text-sm">
                      <div><strong className="text-slate-600 font-medium">Phone:</strong> <span className="text-slate-800">{selectedPatient.phone || "—"}</span></div>
                      <div><strong className="text-slate-600 font-medium">Registered:</strong> <span className="text-slate-800">{selectedPatient.registered_on ? formatDate(selectedPatient.registered_on) : "—"}</span></div>
                    </div>
                  </div>
                  <div>
                    <span className="text-xs font-medium uppercase tracking-wide text-slate-400">Age &amp; Birth Details</span>
                    <div className="mt-2 space-y-1.5 text-sm">
                      <div><strong className="text-slate-600 font-medium">Date of Birth:</strong> <span className="text-slate-800">{formatBirthDate(selectedPatient.date_of_birth)}</span></div>
                      <div><strong className="text-slate-600 font-medium">Calculated Age:</strong> <span className="text-slate-800 font-semibold">{getPatientAge(selectedPatient) !== null ? `${getPatientAge(selectedPatient)} years old` : "—"}</span></div>
                    </div>
                  </div>
                </div>

                {/* Guardian & Consent Section (especially important for Minors) */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Parental / Guardian Consent Status
                    </span>
                    {getIsMinor(selectedPatient) ? (
                      selectedPatient.has_consent ? (
                        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold text-emerald-800 bg-emerald-100 border border-emerald-200">
                          <ShieldCheck size={14} /> Verified Consent On File
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold text-amber-800 bg-amber-100 border border-amber-200">
                          <AlertTriangle size={14} /> Consent Pending
                        </span>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium text-slate-600 bg-slate-100">
                        <UserCheck size={14} /> Legal Adult (Self-authorized)
                      </span>
                    )}
                  </div>

                  {getIsMinor(selectedPatient) ? (
                    selectedPatient.guardian_name ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm pt-2 border-t border-slate-100">
                        <div>
                          <span className="text-xs text-slate-400 block">Guardian Name</span>
                          <span className="font-semibold text-slate-800">{selectedPatient.guardian_name}</span>
                        </div>
                        <div>
                          <span className="text-xs text-slate-400 block">Relationship to Minor</span>
                          <span className="font-semibold text-slate-800">{selectedPatient.family_role || "Legal Guardian"}</span>
                        </div>
                        {selectedPatient.consent_date && (
                          <div className="sm:col-span-2">
                            <span className="text-xs text-slate-400 block">Consent Submitted On</span>
                            <span className="text-slate-700">{formatDate(selectedPatient.consent_date)}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-red-600 bg-red-50 p-2.5 rounded-lg border border-red-200">
                        No parental consent record has been submitted for this minor patient. Telehealth consultations remain restricted until guardian consent is on file.
                      </p>
                    )
                  ) : (
                    <p className="text-xs text-slate-500">
                      Patient is 18 years or older and does not require parental or legal guardian consent to schedule or join telehealth consultations.
                    </p>
                  )}
                </div>

                {/* Identification Documents & Proofs */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 block mb-3">
                    Submitted Identification Documents
                  </span>
                  <div className="text-sm mb-3">
                    <strong className="text-slate-600 font-medium">Document Type: </strong>
                    <span className="text-slate-800 font-medium">
                      {selectedPatient.id_type && selectedPatient.id_type !== "—" ? selectedPatient.id_type : (selectedPatient.has_id ? "Government ID" : "None specified")}
                    </span>
                  </div>

                  {selectedPatient.has_id ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {selectedPatient.id_front && (
                        <div className="flex flex-col items-center gap-1.5 p-2 rounded-lg border border-slate-200 bg-slate-50">
                          <span className="text-[11px] font-semibold text-slate-600">Front ID</span>
                          <img
                            src={resolveMediaUrl(selectedPatient.id_front)}
                            alt="Front ID"
                            className="h-20 w-full object-cover rounded cursor-pointer border border-slate-200 hover:opacity-90 transition"
                            onClick={() => setLightbox({ open: true, src: resolveMediaUrl(selectedPatient.id_front), title: `${selectedPatient.patient_name} - Front ID` })}
                          />
                          <button
                            type="button"
                            onClick={() => setLightbox({ open: true, src: resolveMediaUrl(selectedPatient.id_front), title: `${selectedPatient.patient_name} - Front ID` })}
                            className="text-[11px] text-blue-600 font-semibold hover:underline inline-flex items-center gap-1"
                          >
                            <Eye size={11} /> Enlarge
                          </button>
                        </div>
                      )}
                      {selectedPatient.id_back && (
                        <div className="flex flex-col items-center gap-1.5 p-2 rounded-lg border border-slate-200 bg-slate-50">
                          <span className="text-[11px] font-semibold text-slate-600">Back ID</span>
                          <img
                            src={resolveMediaUrl(selectedPatient.id_back)}
                            alt="Back ID"
                            className="h-20 w-full object-cover rounded cursor-pointer border border-slate-200 hover:opacity-90 transition"
                            onClick={() => setLightbox({ open: true, src: resolveMediaUrl(selectedPatient.id_back), title: `${selectedPatient.patient_name} - Back ID` })}
                          />
                          <button
                            type="button"
                            onClick={() => setLightbox({ open: true, src: resolveMediaUrl(selectedPatient.id_back), title: `${selectedPatient.patient_name} - Back ID` })}
                            className="text-[11px] text-blue-600 font-semibold hover:underline inline-flex items-center gap-1"
                          >
                            <Eye size={11} /> Enlarge
                          </button>
                        </div>
                      )}
                      {selectedPatient.guardian_id_front && selectedPatient.guardian_id_front !== selectedPatient.id_front && (
                        <div className="flex flex-col items-center gap-1.5 p-2 rounded-lg border border-purple-200 bg-purple-50/50">
                          <span className="text-[11px] font-semibold text-purple-700">Guardian Front</span>
                          <img
                            src={resolveMediaUrl(selectedPatient.guardian_id_front)}
                            alt="Guardian ID Front"
                            className="h-20 w-full object-cover rounded cursor-pointer border border-purple-200 hover:opacity-90 transition"
                            onClick={() => setLightbox({ open: true, src: resolveMediaUrl(selectedPatient.guardian_id_front), title: `${selectedPatient.patient_name} - Guardian ID Front` })}
                          />
                          <button
                            type="button"
                            onClick={() => setLightbox({ open: true, src: resolveMediaUrl(selectedPatient.guardian_id_front), title: `${selectedPatient.patient_name} - Guardian ID Front` })}
                            className="text-[11px] text-purple-700 font-semibold hover:underline inline-flex items-center gap-1"
                          >
                            <Eye size={11} /> Enlarge
                          </button>
                        </div>
                      )}
                      {selectedPatient.guardian_id_back && selectedPatient.guardian_id_back !== selectedPatient.id_back && (
                        <div className="flex flex-col items-center gap-1.5 p-2 rounded-lg border border-purple-200 bg-purple-50/50">
                          <span className="text-[11px] font-semibold text-purple-700">Guardian Back</span>
                          <img
                            src={resolveMediaUrl(selectedPatient.guardian_id_back)}
                            alt="Guardian ID Back"
                            className="h-20 w-full object-cover rounded cursor-pointer border border-purple-200 hover:opacity-90 transition"
                            onClick={() => setLightbox({ open: true, src: resolveMediaUrl(selectedPatient.guardian_id_back), title: `${selectedPatient.patient_name} - Guardian ID Back` })}
                          />
                          <button
                            type="button"
                            onClick={() => setLightbox({ open: true, src: resolveMediaUrl(selectedPatient.guardian_id_back), title: `${selectedPatient.patient_name} - Guardian ID Back` })}
                            className="text-[11px] text-purple-700 font-semibold hover:underline inline-flex items-center gap-1"
                          >
                            <Eye size={11} /> Enlarge
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 border border-amber-200">
                      No identification files or proof of identity have been uploaded for this patient.
                    </div>
                  )}
                </div>
              </div>

              {/* Footer */}
              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedPatient(null)}
                  className="rounded-lg border px-5 py-2 text-sm font-semibold transition hover:bg-slate-100"
                  style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Dedicated View ID Modal for displaying both Front and Back of the patient's ID with dedicated 'x' button */}
        {viewingIdPatient && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
            onClick={() => setViewingIdPatient(null)}
          >
            <div
              className="relative flex w-full max-w-3xl max-h-[90vh] flex-col rounded-2xl bg-white p-6 shadow-2xl overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header with Title and dedicated 'x' button for exiting view of IDs */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <div>
                  <h3 className="text-lg font-bold text-slate-800">
                    {viewingIdPatient.patient_name}'s Identification
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Valid ID Type: <strong className="text-slate-700">{viewingIdPatient.id_type || "Government ID"}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingIdPatient(null)}
                  aria-label="Close ID view"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 transition cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* ID Previews: Display both front and back of the ID */}
              <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <span className="text-xs font-semibold text-slate-700 mb-2">Front of ID</span>
                  {viewingIdPatient.id_front ? (
                    <img
                      src={resolveMediaUrl(viewingIdPatient.id_front)}
                      alt="Front ID"
                      className="max-h-72 w-full rounded-lg object-contain bg-white border border-slate-200 cursor-pointer"
                      onClick={() => setLightbox({ open: true, src: resolveMediaUrl(viewingIdPatient.id_front), title: `${viewingIdPatient.patient_name} - Front ID` })}
                    />
                  ) : (
                    <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-xs text-slate-400">
                      No Front ID image submitted
                    </div>
                  )}
                </div>

                <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <span className="text-xs font-semibold text-slate-700 mb-2">Back of ID</span>
                  {viewingIdPatient.id_back ? (
                    <img
                      src={resolveMediaUrl(viewingIdPatient.id_back)}
                      alt="Back ID"
                      className="max-h-72 w-full rounded-lg object-contain bg-white border border-slate-200 cursor-pointer"
                      onClick={() => setLightbox({ open: true, src: resolveMediaUrl(viewingIdPatient.id_back), title: `${viewingIdPatient.patient_name} - Back ID` })}
                    />
                  ) : (
                    <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-xs text-slate-400">
                      No Back ID image submitted
                    </div>
                  )}
                </div>
              </div>

              {/* If minor with guardian ID, show guardian IDs if present */}
              {viewingIdPatient.is_minor && (viewingIdPatient.guardian_id_front || viewingIdPatient.guardian_id_back) && (
                <div className="mt-5 pt-4 border-t border-slate-100">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                    Guardian Identification ({viewingIdPatient.guardian_name || "Guardian"})
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {viewingIdPatient.guardian_id_front && (
                      <div className="flex flex-col rounded-xl border border-purple-200 bg-purple-50/50 p-4">
                        <span className="text-xs font-semibold text-purple-800 mb-2">Guardian Front ID</span>
                        <img
                          src={resolveMediaUrl(viewingIdPatient.guardian_id_front)}
                          alt="Guardian Front ID"
                          className="max-h-72 w-full rounded-lg object-contain bg-white border border-purple-200 cursor-pointer"
                          onClick={() => setLightbox({ open: true, src: resolveMediaUrl(viewingIdPatient.guardian_id_front), title: `${viewingIdPatient.patient_name} - Guardian ID Front` })}
                        />
                      </div>
                    )}
                    {viewingIdPatient.guardian_id_back && (
                      <div className="flex flex-col rounded-xl border border-purple-200 bg-purple-50/50 p-4">
                        <span className="text-xs font-semibold text-purple-800 mb-2">Guardian Back ID</span>
                        <img
                          src={resolveMediaUrl(viewingIdPatient.guardian_id_back)}
                          alt="Guardian Back ID"
                          className="max-h-72 w-full rounded-lg object-contain bg-white border border-purple-200 cursor-pointer"
                          onClick={() => setLightbox({ open: true, src: resolveMediaUrl(viewingIdPatient.guardian_id_back), title: `${viewingIdPatient.patient_name} - Guardian ID Back` })}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={() => setViewingIdPatient(null)}
                  className="rounded-lg border px-5 py-2 text-sm font-semibold transition hover:bg-slate-100 cursor-pointer"
                  style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {currentTab === "patients" && filteredPatients.length > 0 && (
          <div className="mt-4 flex flex-col items-center justify-between gap-3 text-sm sm:flex-row" style={{ color: Colors.textMute }}>
            <span>
              Showing {patientRangeStart} to {patientRangeEnd} out of {filteredPatients.length} entries
              {patientFilter !== "all" && (
                <span className="ml-1 text-xs font-semibold text-teal-600">
                  ({PATIENT_FILTER_OPTIONS.find((opt) => opt.value === patientFilter)?.label || patientFilter})
                </span>
              )}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPatientPage((p) => Math.max(1, p - 1))}
                disabled={patientPage <= 1}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white disabled:opacity-40 hover:bg-slate-50 transition cursor-pointer"
              >
                <ChevronLeft size={16} />
              </button>
              {pageWindow(patientPage, patientTotalPages).map((p, idx) =>
                p === "…" ? (
                  <span key={`patient-ellipsis-${idx}`} className="px-1">…</span>
                ) : (
                  <button
                    key={`patient-p-${p}`}
                    type="button"
                    onClick={() => setPatientPage(p)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold cursor-pointer transition"
                    style={p === patientPage ? { background: Colors.teal, color: "white" } : { color: Colors.textDark }}
                  >
                    {p}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => setPatientPage((p) => Math.min(patientTotalPages, p + 1))}
                disabled={patientPage >= patientTotalPages}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white disabled:opacity-40 hover:bg-slate-50 transition cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}

        {currentTab === "doctors" && count > 0 && (
          <div className="mt-4 flex flex-col items-center justify-between gap-3 text-sm sm:flex-row" style={{ color: Colors.textMute }}>
            <span>
              Showing {rangeStart} to {rangeEnd} out of {count} entries
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white disabled:opacity-40"
              >
                <ChevronLeft size={16} />
              </button>
              {pageWindow(page, totalPages).map((p, idx) =>
                p === "…" ? (
                  <span key={`ellipsis-${idx}`} className="px-1">…</span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPage(p)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold"
                    style={p === page ? { background: Colors.blue, color: "white" } : { color: Colors.textDark }}
                  >
                    {p}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white disabled:opacity-40"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}

        {/* Suspend User Modal */}
        {suspendModal.open && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center gap-3 text-red-600 mb-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-600">
                  <AlertTriangle size={20} />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Suspend Account</h3>
                  <p className="text-xs text-slate-500">
                    {suspendModal.user?.patient_name ? `Patient: ${suspendModal.user.patient_name}` : `Doctor: Dr. ${suspendModal.user?.doctor_name}`}
                  </p>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed mb-3">
                Suspending this account will immediately revoke authentication. When this user attempts to log in, they will be blocked and will see the message provided below.
              </p>

              {suspendError && (
                <p className="mb-3 text-xs font-semibold text-red-600">{suspendError}</p>
              )}

              <form onSubmit={handleConfirmSuspend}>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Suspension Reason <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={3}
                  value={suspendModal.reason}
                  onChange={(e) => setSuspendModal((prev) => ({ ...prev, reason: e.target.value }))}
                  placeholder="Explain why this account is being suspended..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs outline-none focus:border-red-400 focus:bg-white focus:ring-1 focus:ring-red-200"
                  required
                />

                <div className="mt-5 flex justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSuspendModal({ open: false, user: null, reason: "" })}
                    disabled={suspendSubmitting}
                    className="rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={suspendSubmitting}
                    className="rounded-full bg-red-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                  >
                    {suspendSubmitting ? "Suspending..." : "Confirm Suspension"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Unsuspend User Confirmation Modal */}
        {unsuspendModal.open && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center gap-3 text-teal-700 mb-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
                  <CheckCircle2 size={20} />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Lift Account Suspension</h3>
                  <p className="text-xs text-slate-500">
                    {unsuspendModal.user?.patient_name ? `Patient: ${unsuspendModal.user.patient_name}` : `Doctor: Dr. ${unsuspendModal.user?.doctor_name}`}
                  </p>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed mb-4">
                Are you sure you want to lift the suspension for this user? Reinstating this account will immediately restore their access to log in, schedule appointments, or participate in consultations.
              </p>

              {unsuspendError && (
                <p className="mb-3 text-xs font-semibold text-red-600">{unsuspendError}</p>
              )}

              <div className="mt-5 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setUnsuspendModal({ open: false, user: null })}
                  disabled={unsuspendSubmitting}
                  className="rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmUnsuspend}
                  disabled={unsuspendSubmitting}
                  className="rounded-full bg-teal-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                >
                  {unsuspendSubmitting ? "Reinstating..." : "Confirm Unsuspend"}
                </button>
              </div>
            </div>
          </div>
        )}

        <StatusModal
          open={feedbackModal.open}
          status={feedbackModal.status}
          title={feedbackModal.title}
          message={feedbackModal.message}
          accent={Colors.blue}
          onClose={() => setFeedbackModal({ open: false, title: "", message: "", status: "success" })}
        />
      </main>
    </div>
  );
}

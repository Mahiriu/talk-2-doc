import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Search, SlidersHorizontal, ChevronLeft, ChevronRight, MoreVertical, Eye } from "lucide-react";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { getVerifications } from "../api/verificationHandler";
import { getPatientSubmittedIds } from "../api/staffHandler";
import { resolveMediaUrl } from "../api/axios";
import StaffHeader from "../components/StaffHeader";
import ImageLightboxModal from "../components/ImageLightboxModal";

const Colors = {
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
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
  { value: "submitted", label: "ID Submitted" },
  { value: "not_submitted", label: "No ID Attached" },
];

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

export default function StaffVerificationList() {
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
  const [lightbox, setLightbox] = useState({ open: false, src: null, title: "" });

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

  const submittedCount = patientRows.filter((p) => p.has_id).length;
  const notSubmittedCount = patientRows.filter((p) => !p.has_id).length;

  const filteredPatients = patientRows.filter((p) => {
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

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <StaffHeader active={currentTab === "patients" ? "patient_ids" : "users"} />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">
              {currentTab === "patients" ? "Patient Submitted IDs" : "Doctor Verification List"}
            </h1>
            <p className="text-sm" style={{ color: Colors.textMute }}>
              {currentTab === "patients"
                ? "Review identification documents submitted by patients"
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
                {patientFilter === "all"
                  ? "Filter"
                  : patientFilter === "submitted"
                  ? "ID Submitted"
                  : "No ID Attached"}
              </button>
              {patientFilterOpen && (
                <div
                  className="absolute right-0 top-full z-20 mt-2 w-52 rounded-xl bg-white p-2 shadow-lg"
                  style={{ border: `1px solid ${Colors.cardBorder}` }}
                >
                  {PATIENT_FILTER_OPTIONS.map((opt) => {
                    const isSelected = patientFilter === opt.value;
                    const optCount =
                      opt.value === "all"
                        ? patientRows.length
                        : opt.value === "submitted"
                        ? submittedCount
                        : notSubmittedCount;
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

        {currentTab === "patients" && patientFilter !== "all" && (
          <div className="mt-3 flex items-center gap-2">
            <span className="text-xs" style={{ color: Colors.textMute }}>Filtered by:</span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-semibold text-blue-700">
              {patientFilter === "submitted" ? "ID Submitted" : "No ID Attached"}
              <button
                type="button"
                onClick={() => setPatientFilter("all")}
                className="text-blue-500 hover:text-blue-800 font-bold ml-0.5"
                title="Clear filter"
              >
                ×
              </button>
            </span>
            <button
              type="button"
              onClick={() => setPatientFilter("all")}
              className="text-xs text-slate-500 hover:text-slate-800 underline ml-1"
            >
              Reset to all
            </button>
          </div>
        )}

        <div className="mt-5 overflow-x-auto rounded-2xl bg-white shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          {currentTab === "patients" ? (
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr style={{ background: Colors.page, borderBottom: `1px solid ${Colors.cardBorder}` }}>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Patient / Submitted By</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>ID Type</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Contact Details</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Submitted ID</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Registered On</th>
                </tr>
              </thead>
              <tbody>
                {patientLoading ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>Loading patient documents…</td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm" style={{ color: Colors.danger }}>{error}</td>
                  </tr>
                ) : filteredPatients.length ? (
                  filteredPatients.map((row) => (
                    <tr key={row.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                      <td className="px-5 py-3.5 max-w-[220px]">
                        <div className="flex items-center gap-3">
                          <Avatar name={row.patient_name} />
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold truncate block w-full" title={row.patient_name} style={{ color: Colors.textDark }}>
                              {row.patient_name}
                            </span>
                            <span className="text-xs text-slate-500 truncate block w-full" title={row.email}>{row.email}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5" style={{ color: Colors.textDark }}>
                        <span className="font-medium block">{row.id_type || "Government ID"}</span>
                        {row.guardian_name && (
                          <span className="text-xs text-slate-500 block">Guardian: {row.guardian_name} ({row.family_role || "Guardian"})</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5" style={{ color: Colors.textMute }}>
                        <div>{row.phone || "—"}</div>
                        {row.date_of_birth && row.date_of_birth !== "—" && (
                          <div className="text-xs text-slate-400">DOB: {row.date_of_birth}</div>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {row.has_id ? (
                          <div className="flex items-center gap-2">
                            {row.id_front && (
                              <button
                                type="button"
                                onClick={() => setLightbox({ open: true, src: resolveMediaUrl(row.id_front), title: `${row.patient_name} - Front ID` })}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-600 hover:bg-blue-50 transition"
                              >
                                <Eye size={13} /> Front ID
                              </button>
                            )}
                            {row.id_back && (
                              <button
                                type="button"
                                onClick={() => setLightbox({ open: true, src: resolveMediaUrl(row.id_back), title: `${row.patient_name} - Back ID` })}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-600 hover:bg-blue-50 transition"
                              >
                                <Eye size={13} /> Back ID
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium text-amber-700 bg-amber-50">
                            No ID attached
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap" style={{ color: Colors.textMute }}>
                        {row.registered_on ? formatDate(row.registered_on) : "—"}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                      {patientFilter === "submitted"
                        ? "No patients with submitted IDs found."
                        : patientFilter === "not_submitted"
                        ? "No patients without submitted IDs found."
                        : "No patient submitted IDs found."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr style={{ background: Colors.page, borderBottom: `1px solid ${Colors.cardBorder}` }}>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Users</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>License No.</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Specialities</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Status</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Registered On</th>
                  <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>Loading…</td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm" style={{ color: Colors.danger }}>{error}</td>
                  </tr>
                ) : rows.length ? (
                  rows.map((row) => (
                    <tr key={row.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                      <td className="px-5 py-3.5 max-w-[200px]">
                        <div className="flex items-center gap-3">
                          <Avatar name={row.doctor_name} src={row.profile_picture} />
                          <span className="font-semibold truncate block w-full" title={`Dr. ${row.doctor_name}`} style={{ color: Colors.textDark }}>Dr. {row.doctor_name}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5" style={{ color: Colors.textDark }}>{row.license_number || "—"}</td>
                      <td className="px-5 py-3.5" style={{ color: Colors.textMute }}>{row.specialization || "—"}</td>
                      <td className="px-5 py-3.5"><StatusBadge status={row.status} /></td>
                      <td className="px-5 py-3.5 whitespace-nowrap" style={{ color: Colors.textMute }}>{formatDate(row.applied_on)}</td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/admin-verifications/${row.id}`}
                            className="rounded-lg border px-4 py-1.5 text-xs font-semibold transition hover:bg-blue-50"
                            style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                          >
                            View
                          </Link>
                          <span
                            title="More actions (coming soon)"
                            className="flex h-7 w-7 cursor-not-allowed items-center justify-center rounded-lg text-slate-300"
                          >
                            <MoreVertical size={16} />
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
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

        {currentTab === "patients" && patientRows.length > 0 && (
          <div className="mt-4 flex flex-col items-center justify-between gap-3 text-sm sm:flex-row" style={{ color: Colors.textMute }}>
            <span>
              Showing {filteredPatients.length} of {patientRows.length} patient records
              {patientFilter !== "all" && (
                <span className="ml-1 text-xs font-semibold text-blue-600">
                  ({patientFilter === "submitted" ? "ID Submitted" : "No ID Attached"})
                </span>
              )}
            </span>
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
      </main>
    </div>
  );
}

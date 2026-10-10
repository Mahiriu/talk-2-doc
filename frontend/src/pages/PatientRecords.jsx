import { useState, useEffect, useMemo, useRef } from "react";
import { useLocation } from "react-router-dom";
import {
  Search,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Check,
} from "lucide-react";
import { listMyPatients } from "../api/emrHandler";
import { resolveMediaUrl } from "../api/axios";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { useClickOutside } from "../hooks/useClickOutside";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import PatientDetailModal from "../components/PatientDetailModal";
import Navbar from "../components/Navbar";

const Colors = {
  headerBg: "#d9ebef",
  green: "#16a34a",
  greenTint: "#dcfce7",
  teal: "#14b8a6",
  page: "#f7f9fb",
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
  return (
    <img
      src={src}
      alt={name}
      onError={() => setErrored(true)}
      className="h-11 w-11 shrink-0 rounded-full object-cover"
    />
  );
}

const STATUS_OPTIONS = [
  { value: "", label: "All Patients" },
  { value: "new", label: "New Patients" },
  { value: "returning", label: "Returning" },
];

function formatDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });
}

export default function PatientRecords() {
  // Despite the filename, this is a doctor's view of their own patients'
  // records — the backend's list_my_patients already requires role="doctor"
  // (_require_doctor); this guard just keeps the page shell from rendering
  // at all for anyone else, matching the same fix applied elsewhere.
  useRoleGuard(["doctor"]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersRef = useRef(null);
  useClickOutside(filtersRef, () => setFiltersOpen(false), filtersOpen);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  const [patients, setPatients] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // The dashboard's search bar links here with a patient already chosen
  // (route state), so their record opens straight away.
  const location = useLocation();
  const [selectedPatientId, setSelectedPatientId] = useState(location.state?.patientId ?? null);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(count / pageSize));

  // Reset to page 1 whenever the search/filter changes.
  useEffect(() => {
    setPage(1);
  }, [search, status]);

  // Picks up newly booked patients without a manual reload.
  const refreshTick = useAutoRefresh();
  const lastTickRef = useRef(refreshTick);

  useEffect(() => {
    let active = true;
    // A change in refreshTick alone is a background refresh: keep the current
    // rows on screen instead of flashing the loading state.
    const silent = lastTickRef.current !== refreshTick;
    lastTickRef.current = refreshTick;
    if (!silent) {
      setLoading(true);
      setError("");
    }

    const timer = setTimeout(async () => {
      try {
        const data = await listMyPatients({ search, status, page });
        if (!active) return;
        setPatients(data.items ?? []);
        setCount(data.count ?? 0);
        setError("");
      } catch (err) {
        if (active && !silent) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, status, page, refreshTick]);

  const statusLabel = useMemo(
    () => STATUS_OPTIONS.find((o) => o.value === status)?.label ?? "All Patients",
    [status]
  );

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <Navbar active="records" />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <h1 className="text-lg font-bold sm:text-xl">Electronic Medical Record</h1>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-teal-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search patient..."
              className="w-full rounded-full border border-gray-200 bg-white py-2.5 pl-11 pr-4 text-sm text-gray-700 placeholder-gray-400 focus:border-teal-400 focus:outline-none"
            />
          </div>

          <div ref={filtersRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className="flex w-full items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-5 py-2.5 text-sm text-gray-600 hover:bg-gray-50 sm:w-auto"
            >
              <SlidersHorizontal size={16} />
              {statusLabel}
            </button>
            {filtersOpen && (
              <div
                className="absolute right-0 top-full z-10 mt-1 w-44 rounded-xl bg-white p-1.5 shadow-lg"
                style={{ border: `1px solid ${Colors.cardBorder}` }}
              >
                {STATUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setStatus(opt.value);
                      setFiltersOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-gray-50"
                  >
                    {opt.label}
                    {status === opt.value && <Check size={14} style={{ color: Colors.green }} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {error && (
          <div
            className="mt-5 rounded-xl px-4 py-3 text-sm"
            style={{ background: "#fef2f2", border: "1px solid #fecaca", color: Colors.danger }}
          >
            {error}
          </div>
        )}

        {/* Desktop table. data-guide attributes mark what the User Guide tour
            points at (see constants/userGuide.js) — on both this table and
            the mobile cards below, since only one of the two is ever visible. */}
        <div
          data-guide="emr-list"
          className="mt-5 hidden overflow-x-auto rounded-2xl bg-white shadow-sm sm:block"
          style={{ border: `1px solid ${Colors.cardBorder}` }}
        >
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                <th className="px-5 py-3 font-medium min-w-[200px]" style={{ color: Colors.textMute }}>Ref/Name</th>
                <th className="px-5 py-3 font-medium min-w-[200px]" style={{ color: Colors.textMute }}>Description</th>
                <th className="whitespace-nowrap px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Date Appointment</th>
                <th className="whitespace-nowrap px-5 py-3 font-medium text-right pr-6" style={{ color: Colors.textMute }}>Information</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                    Loading patients…
                  </td>
                </tr>
              ) : patients.length ? (
                patients.map((p) => (
                  <tr key={p.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <Avatar name={`${p.first_name} ${p.last_name}`} src={resolveMediaUrl(p.profile_picture)} />
                        <div className="min-w-0">
                          <p className="text-xs" style={{ color: Colors.textMute }}>Ref:{p.ref}</p>
                          <p className="font-semibold text-slate-800">
                            {p.first_name} {p.last_name}
                            {p.age != null ? `, ${p.age}` : ""}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4" style={{ color: Colors.textMute }}>
                      <div className="max-w-[280px] break-words [overflow-wrap:anywhere] line-clamp-2" title={p.latest_type || ""}>
                        {p.latest_type || "—"}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4" style={{ color: Colors.textMute }}>{formatDate(p.latest_date)}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-right pr-6">
                      <button
                        type="button"
                        data-guide="emr-view-details"
                        onClick={() => setSelectedPatientId(p.id)}
                        className="rounded-lg border border-gray-300 px-4 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 transition-colors"
                      >
                        View Details
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                    No patients found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div data-guide="emr-list" className="mt-5 flex flex-col gap-3 sm:hidden">
          {loading ? (
            <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>Loading patients…</p>
          ) : patients.length ? (
            patients.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl bg-white p-4 shadow-sm"
                style={{ border: `1px solid ${Colors.cardBorder}` }}
              >
                <div className="flex items-center gap-3">
                  <Avatar name={`${p.first_name} ${p.last_name}`} src={resolveMediaUrl(p.profile_picture)} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs" style={{ color: Colors.textMute }}>Ref:{p.ref}</p>
                    <p className="truncate font-semibold">
                      {p.first_name} {p.last_name}
                      {p.age != null ? `, ${p.age}` : ""}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 text-xs" style={{ color: Colors.textMute }}>
                  <span className="min-w-0 flex-1 truncate [overflow-wrap:anywhere]" title={p.latest_type || ""}>
                    {p.latest_type || "—"}
                  </span>
                  <span className="shrink-0 whitespace-nowrap">{formatDate(p.latest_date)}</span>
                </div>
                <button
                  type="button"
                  data-guide="emr-view-details"
                  onClick={() => setSelectedPatientId(p.id)}
                  className="mt-3 w-full rounded-lg border border-gray-300 px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-100 transition-colors"
                >
                  View Details
                </button>
              </div>
            ))
          ) : (
            <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>No patients found.</p>
          )}
        </div>

        {/* Pagination */}
        {count > pageSize && (
          <div className="mt-5 flex items-center justify-between text-sm" style={{ color: Colors.textMute }}>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 disabled:opacity-40"
            >
              <ChevronLeft size={16} />
              Prev
            </button>
            <span>
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 disabled:opacity-40"
            >
              Next
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </main>

      {selectedPatientId && (
        <PatientDetailModal patientId={selectedPatientId} onClose={() => setSelectedPatientId(null)} />
      )}
    </div>
  );
}

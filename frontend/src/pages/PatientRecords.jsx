import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Search,
  SlidersHorizontal,
  Bell,
  LayoutDashboard,
  FileText,
  MessageCircleMore,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  Check,
} from "lucide-react";
import Logo from "../assets/logo.png";
import { listMyPatients } from "../api/emrHandler";
import { getCurrentUser } from "../api/authService";
import PatientDetailModal from "../components/PatientDetailModal";

function PatientHistoryIcon({ size = 24, color = "currentColor", ...props }) {
  return (
    <svg width={size} height={size} viewBox="0 0 25 25" fill="none" xmlns="http://www.w3.org/2000/svg" {...props}>
      <path d="M12.5003 9.37498C14.5139 9.37498 16.1462 7.74268 16.1462 5.72915C16.1462 3.71561 14.5139 2.08331 12.5003 2.08331C10.4868 2.08331 8.85449 3.71561 8.85449 5.72915C8.85449 7.74268 10.4868 9.37498 12.5003 9.37498Z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.0835 21.3541C2.0835 16.7515 6.28089 13.0208 11.4585 13.0208" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17.7085 22.3958C20.2973 22.3958 22.396 20.2971 22.396 17.7083C22.396 15.1195 20.2973 13.0208 17.7085 13.0208C15.1197 13.0208 13.021 15.1195 13.021 17.7083C13.021 20.2971 15.1197 22.3958 17.7085 22.3958Z" stroke={color} strokeWidth="2" />
      <path d="M17.1875 16.1458V18.2291H19.2708" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc logo" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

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

const navItems = [
  { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard, to: "/doctor-dashboard" },
  { key: "records", label: "Records", Icon: FileText, to: "/patient-records", active: true },
  { key: "history", label: "Patient History", Icon: PatientHistoryIcon },
  { key: "messages", label: "Messages", Icon: MessageCircleMore },
  { key: "alerts", label: "Notifications", Icon: Bell },
];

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
  const [menuOpen, setMenuOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const user = getCurrentUser();
  const fullName = user ? `${user.first_name} ${user.last_name}`.trim() : "Doctor";
  const initials = nicknNames(fullName);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  const [patients, setPatients] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selectedPatientId, setSelectedPatientId] = useState(null);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(count / pageSize));

  // Reset to page 1 whenever the search/filter changes.
  useEffect(() => {
    setPage(1);
  }, [search, status]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");

    const timer = setTimeout(async () => {
      try {
        const data = await listMyPatients({ search, status, page });
        if (!active) return;
        setPatients(data.items ?? []);
        setCount(data.count ?? 0);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, status, page]);

  const statusLabel = useMemo(
    () => STATUS_OPTIONS.find((o) => o.value === status)?.label ?? "All Patients",
    [status]
  );

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <header className="relative w-full" style={{ background: Colors.headerBg }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link to="/doctor-dashboard">
            <LogoDisplay />
          </Link>

          <div className="hidden items-center gap-3 sm:flex sm:gap-4">
            {navItems.map(({ key, Icon, active, to }) => {
              const icon = (
                <Icon key={key} size={18} className={`cursor-pointer ${active ? "text-slate-900" : "text-teal-500"}`} />
              );
              return to ? <Link key={key} to={to}>{icon}</Link> : icon;
            })}
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold"
              style={{ background: "#cbe7dd", color: Colors.green }}
            >
              {initials}
            </span>
          </div>

          <div className="flex items-center gap-3 sm:hidden">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold"
              style={{ background: "#cbe7dd", color: Colors.green }}
            >
              {initials}
            </span>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              className="text-slate-700"
            >
              {menuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div
            className="absolute right-4 top-full z-20 mt-1 w-56 rounded-xl bg-white p-2 shadow-lg sm:hidden"
            style={{ border: `1px solid ${Colors.cardBorder}` }}
          >
            {navItems.map(({ key, label, Icon, active, to }) => {
              const content = (
                <>
                  <Icon size={18} />
                  {label}
                </>
              );
              const className = "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition hover:bg-slate-50";
              const style = { color: active ? Colors.textDark : Colors.teal };
              return to ? (
                <Link key={key} to={to} onClick={() => setMenuOpen(false)} className={className} style={style}>
                  {content}
                </Link>
              ) : (
                <button key={key} type="button" onClick={() => setMenuOpen(false)} className={className} style={style}>
                  {content}
                </button>
              );
            })}
          </div>
        )}
      </header>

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

          <div className="relative shrink-0">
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

        {/* Desktop table */}
        <div
          className="mt-5 hidden overflow-hidden rounded-2xl bg-white shadow-sm sm:block"
          style={{ border: `1px solid ${Colors.cardBorder}` }}
        >
          <table className="w-full text-left text-sm">
            <thead>
              <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Ref/Name</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Description</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Date Appointment</th>
                <th className="px-5 py-3 font-medium" style={{ color: Colors.textMute }}>Information</th>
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
                        <Avatar name={`${p.first_name} ${p.last_name}`} src={p.profile_picture} />
                        <div>
                          <p className="text-xs" style={{ color: Colors.textMute }}>Ref:{p.ref}</p>
                          <p className="font-semibold">
                            {p.first_name} {p.last_name}
                            {p.age != null ? `, ${p.age}` : ""}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4" style={{ color: Colors.textMute }}>{p.latest_type || "—"}</td>
                    <td className="px-5 py-4" style={{ color: Colors.textMute }}>{formatDate(p.latest_date)}</td>
                    <td className="px-5 py-4">
                      <button
                        type="button"
                        onClick={() => setSelectedPatientId(p.id)}
                        className="rounded-lg border border-gray-300 px-4 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100"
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
        <div className="mt-5 flex flex-col gap-3 sm:hidden">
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
                  <Avatar name={`${p.first_name} ${p.last_name}`} src={p.profile_picture} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs" style={{ color: Colors.textMute }}>Ref:{p.ref}</p>
                    <p className="truncate font-semibold">
                      {p.first_name} {p.last_name}
                      {p.age != null ? `, ${p.age}` : ""}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs" style={{ color: Colors.textMute }}>
                  <span>{p.latest_type || "—"}</span>
                  <span>{formatDate(p.latest_date)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPatientId(p.id)}
                  className="mt-3 w-full rounded-lg border border-gray-300 px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-100"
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

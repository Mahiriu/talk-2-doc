import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Search, SlidersHorizontal, ChevronLeft, ChevronRight, MoreVertical } from "lucide-react";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { getVerifications } from "../api/verificationHandler";
import StaffHeader from "../components/StaffHeader";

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
  useRoleGuard(["staff"], "/staff-login");

  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [status, setStatus] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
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
  }, [page, appliedSearch, status]);

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const rangeStart = count ? (page - 1) * PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min(page * PAGE_SIZE, count);

  const applySearch = () => {
    setAppliedSearch(search);
    setPage(1);
  };

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <StaffHeader active="users" />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="mb-5">
          <h1 className="text-xl font-bold sm:text-2xl">Verification Account List</h1>
          <p className="text-sm" style={{ color: Colors.textMute }}>
            Manage Doctor Verification
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" style={{ color: Colors.textMute }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applySearch()}
              placeholder="Search for..."
              className="w-full rounded-full border bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              style={{ borderColor: Colors.cardBorder }}
            />
          </div>

          <div className="relative">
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
        </div>

        <div className="mt-5 overflow-x-auto rounded-2xl bg-white shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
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
                          to={`/staff-verifications/${row.id}`}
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
        </div>

        {count > 0 && (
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

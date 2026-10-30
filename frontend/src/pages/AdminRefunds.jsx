import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { SlidersHorizontal, ChevronLeft, ChevronRight } from "lucide-react";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import { useClickOutside } from "../hooks/useClickOutside";
import { getRefundRequests, getPendingRefundCount, markAllRefundsRead } from "../api/paymentHandler";
import AdminHeader from "../components/AdminHeader";
import RefundStatusBadge from "../components/RefundStatusBadge";

const Colors = {
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  blueTint: "#dbeafe",
};

const STATUS_OPTIONS = [
  { value: "", label: "All Status" },
  // Waiting for a decision, or approved but the money couldn't be sent.
  { value: "needs_action", label: "Needs Action" },
  { value: "pending", label: "Pending Review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

const CANCELLED_BY_LABELS = { patient: "Patient", doctor: "Doctor", system: "System", admin: "Admin" };

// Date with the time on a second line, to keep the column narrow.
function DateTimeCell({ iso }) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const datePart = d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const timePart = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
  return (
    <>
      <p className="whitespace-nowrap">{datePart}</p>
      <p className="mt-0.5">{timePart}</p>
    </>
  );
}

function formatFee(amount, currency) {
  if (amount == null) return "—";
  const n = Number(amount).toLocaleString();
  return currency === "PHP" ? `₱${n}` : `${currency} ${n}`;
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

export default function AdminRefunds() {
  useRoleGuard(["staff"], "/admin-login");

  const [status, setStatus] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersRef = useRef(null);
  useClickOutside(filtersRef, () => setFiltersOpen(false), filtersOpen);
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unreadCount, setUnreadCount] = useState(0);
  const [markingAllRead, setMarkingAllRead] = useState(false);

  // Picks up newly filed refund requests without a manual reload.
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

    getRefundRequests({ page, status })
      .then((data) => {
        if (!active) return;
        setRows(data.items ?? []);
        setCount(data.count ?? 0);
        setError("");
      })
      .catch((err) => {
        if (active && !silent) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    getPendingRefundCount()
      .then((n) => active && setUnreadCount(n))
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [page, status, refreshTick]);

  const handleMarkAllRead = async () => {
    setMarkingAllRead(true);
    try {
      await markAllRefundsRead();
      setUnreadCount(0);
      setRows((prev) => prev.map((row) => ({ ...row, is_unread: false })));
    } catch (err) {
      setError(err.message);
    } finally {
      setMarkingAllRead(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const rangeStart = count ? (page - 1) * PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min(page * PAGE_SIZE, count);

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <AdminHeader active="refunds" />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">Refund Requests</h1>
            <p className="mt-1 text-sm" style={{ color: Colors.textMute }}>
              Review refunds for paid appointments that were cancelled, declined, or expired.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={markingAllRead}
                className="shrink-0 rounded-lg border px-4 py-2 text-sm font-medium transition hover:bg-slate-50 disabled:opacity-60"
                style={{ borderColor: Colors.cardBorder, color: Colors.blue }}
              >
                {markingAllRead ? "Marking…" : "Mark all as read"}
              </button>
            )}
            <div ref={filtersRef} data-guide="admin-refund-filters" className="relative">
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                className="flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition hover:bg-blue-50"
                style={{ borderColor: Colors.blue, color: Colors.blue, background: Colors.blueTint }}
              >
                <SlidersHorizontal size={15} />
                {STATUS_OPTIONS.find((o) => o.value === status)?.label ?? "All Status"}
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
        </div>

        <div data-guide="admin-refund-list" className="overflow-x-auto rounded-2xl bg-white shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          <table className="w-full text-left text-sm">
            <thead>
              <tr style={{ background: Colors.page, borderBottom: `1px solid ${Colors.cardBorder}` }}>
                <th className="whitespace-nowrap px-3 py-3.5 font-semibold text-xs uppercase tracking-wider" style={{ color: Colors.textMute }}>Patient</th>
                <th className="whitespace-nowrap px-3 py-3.5 font-semibold text-xs uppercase tracking-wider" style={{ color: Colors.textMute }}>Doctor</th>
                <th className="px-3 py-3.5 font-semibold text-xs uppercase tracking-wider" style={{ color: Colors.textMute }}>Cancelled By</th>
                <th className="whitespace-nowrap px-3 py-3.5 font-semibold text-xs uppercase tracking-wider" style={{ color: Colors.textMute }}>Reason</th>
                <th className="whitespace-nowrap px-3 py-3.5 font-semibold text-xs uppercase tracking-wider" style={{ color: Colors.textMute }}>Requested On</th>
                <th className="whitespace-nowrap px-3 py-3.5 font-semibold text-xs uppercase tracking-wider" style={{ color: Colors.textMute }}>Amount</th>
                <th className="px-3 py-3.5 font-semibold text-xs uppercase tracking-wider" style={{ color: Colors.textMute }}>Platform Fee</th>
                <th className="px-3 py-3.5 font-semibold text-xs uppercase tracking-wider" style={{ color: Colors.textMute }}>Transfer Fee</th>
                <th className="whitespace-nowrap px-3 py-3.5 font-semibold text-xs uppercase tracking-wider" style={{ color: Colors.textMute }}>Status</th>
                <th className="whitespace-nowrap px-3 py-3.5 font-semibold text-xs uppercase tracking-wider" style={{ color: Colors.textMute }}>Sent Via</th>
                {/* Pinned so View stays reachable when the table has to scroll sideways. */}
                <th className="sticky right-0 whitespace-nowrap px-3 py-3.5 font-semibold text-xs uppercase tracking-wider shadow-[-1px_0_0_#eef0f2]" style={{ color: Colors.textMute, background: Colors.page }}>Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-sm" style={{ color: Colors.textMute }}>Loading…</td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-sm" style={{ color: "#dc2626" }}>{error}</td>
                </tr>
              ) : rows.length ? (
                rows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-slate-50/50">
                    <td className="px-3 py-4 font-semibold text-slate-800">
                      <span className="flex max-w-[150px] items-center gap-1.5">
                        {row.is_unread && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: Colors.blue }} title="Unread" />}
                        <span className="truncate" title={row.patient_name}>
                          {row.patient_name}
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-4 text-slate-600">
                      <span className="block max-w-[150px] truncate" title={`Dr. ${row.doctor_name}`}>
                        Dr. {row.doctor_name}
                      </span>
                    </td>
                    <td className="px-3 py-4 text-slate-600">
                      {CANCELLED_BY_LABELS[row.cancelled_by] ?? "—"}
                    </td>
                    <td className="px-3 py-4 text-xs text-slate-600 max-w-[200px]">
                      <span className="line-clamp-2" title={row.reason_label}>{row.reason_label || "—"}</span>
                      {row.is_automatic && <span className="mt-0.5 block text-[0.6875rem] text-slate-400">Automatic</span>}
                    </td>
                    <td className="px-3 py-4 text-xs text-slate-500"><DateTimeCell iso={row.requested_at} /></td>
                    <td className="px-3 py-4 font-semibold text-slate-800">{formatFee(row.amount, row.currency)}</td>
                    {/* platform_fee isn't reported by the API yet (no rate set), so it shows a dash. */}
                    <td className="px-3 py-4 text-slate-600">{formatFee(row.platform_fee, row.currency)}</td>
                    <td className="px-3 py-4 text-slate-600">{formatFee(row.transfer_fee, row.currency)}</td>
                    <td className="px-3 py-4"><RefundStatusBadge status={row.status} disbursement={row.disbursement_status} staff /></td>
                    <td className="px-3 py-4 text-xs text-slate-600">
                      <span className="block">{row.method_label || "—"}</span>
                      {(row.manual_reference || row.gateway_refund_id) && (
                        <span className="block max-w-[64px] truncate font-mono text-[0.6875rem] text-slate-400" title={row.manual_reference || row.gateway_refund_id}>
                          {row.manual_reference || row.gateway_refund_id}
                        </span>
                      )}
                    </td>
                    <td className="sticky right-0 bg-white px-3 py-4 shadow-[-1px_0_0_#eef0f2]">
                      <Link
                        to={`/admin-refunds/${row.id}`}
                        className="inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:bg-blue-50"
                        style={{ borderColor: Colors.cardBorder, color: Colors.blue }}
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-sm" style={{ color: Colors.textMute }}>
                    No refund requests found.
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

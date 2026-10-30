import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getCurrentUser } from "../api/authService";
import { userKey } from "../api/queryClient";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getMyEarningsSummary, getMyEarnings, getMyRefunds } from "../api/paymentHandler";
import RefundStatusBadge from "./RefundStatusBadge";

const Colors = {
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  green: "#16a34a",
  greenTint: "#dcfce7",
  danger: "#dc2626",
  blue: "#2563eb",
};

// An earning is on hold (the API's "held", or flagged on_hold) until its
// consultation has completed — or the patient didn't show — and the review
// window has passed, and while a refund on it is being reviewed. Only then is
// it available for payout.
const EARNING_STATUS_LABELS = { pending: "Available for Payout", paid: "Paid Out", hold: "On Hold", void: "Refunded" };
const EARNING_STATUS_STYLES = {
  pending: { background: "#fef3c7", color: "#b45309" },
  paid: { background: Colors.greenTint, color: Colors.green },
  hold: { background: "#e2e8f0", color: "#475569" },
  void: { background: "#fee2e2", color: Colors.danger },
};
const ON_HOLD_HINTS = {
  "Consultation not completed yet": "Paid by the patient. It becomes payable once the consultation is completed.",
  "In review window": "The consultation is done. It becomes payable once the patient's review window closes.",
  "Refund under review": "A refund for this appointment is under review, so it's held back from payouts until it's decided.",
};

const CANCELLED_BY_LABELS = { patient: "Patient", doctor: "Doctor", system: "System", admin: "Admin" };

const TABS = [
  { key: "earnings", label: "Earnings" },
  { key: "refunds", label: "Refunds & Cancellations" },
];

// Kept small so the tables stay a glanceable widget on the dashboard rather
// than growing into a full page — older rows are still one "Next" click away
// via the pager below the table.
const PAGE_SIZE = 4;

function formatMoney(amount, currency = "PHP") {
  const symbol = currency === "PHP" ? "₱" : `${currency} `;
  return `${symbol}${Number(amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function paginate(rows, page) {
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * PAGE_SIZE;
  return {
    rows: rows.slice(start, start + PAGE_SIZE),
    safePage,
    totalPages,
    rangeStart: rows.length ? start + 1 : 0,
    rangeEnd: Math.min(start + PAGE_SIZE, rows.length),
  };
}

function StatTile({ label, value, accent }) {
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: Colors.cardBorder }}>
      <p className="text-xs font-medium" style={{ color: Colors.textMute }}>{label}</p>
      <p className="mt-1 text-lg font-bold sm:text-xl" style={{ color: accent || Colors.textDark }}>{value}</p>
    </div>
  );
}

function Pager({ count, paged, onPageChange }) {
  if (count === 0) return null;
  const { safePage, totalPages, rangeStart, rangeEnd } = paged;
  return (
    <div className="mt-3 flex flex-col items-center justify-between gap-3 text-xs sm:flex-row" style={{ color: Colors.textMute }}>
      <span>
        Showing {rangeStart}–{rangeEnd} of {count}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          disabled={safePage <= 1}
          className="flex h-8 w-8 items-center justify-center rounded-lg border disabled:opacity-40"
          style={{ borderColor: Colors.cardBorder }}
        >
          <ChevronLeft size={16} />
        </button>
        <span className="px-1 font-medium" style={{ color: Colors.textDark }}>
          Page {safePage} of {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          disabled={safePage >= totalPages}
          className="flex h-8 w-8 items-center justify-center rounded-lg border disabled:opacity-40"
          style={{ borderColor: Colors.cardBorder }}
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------
// My Earnings (doctor dashboard) — totals from GET /payments/earnings/summary
// and two tabs, each paginated client-side 4 rows at a time:
//   Earnings                 GET /payments/earnings (voided rows left out —
//                            those were refunded and show in the other tab)
//   Refunds & Cancellations  GET /payments/earnings/refunds
// Preferred payment methods live in Settings instead — see
// PaymentMethodsPanel in Settings.jsx.
// --------------------------------------------------------------------------
// Stands in for a list that has not loaded yet (one shared empty array).
const NONE = [];

export default function DoctorEarningsPanel() {
  const [tab, setTab] = useState("earnings");
  const [earningsPage, setEarningsPage] = useState(1);
  const [refundsPage, setRefundsPage] = useState(1);

  // From the shared cache (api/queryClient.js), so returning to the
  // dashboard shows the totals at once and refreshes them quietly.
  const earningsQuery = useQuery({
    queryKey: [...userKey(getCurrentUser()), "doctor-earnings-panel"],
    queryFn: async () => {
      const [summaryData, earningsData, refundsData] = await Promise.all([
        getMyEarningsSummary(),
        getMyEarnings(),
        getMyRefunds().catch(() => []),
      ]);
      return {
        summary: summaryData,
        earnings: (earningsData || []).filter((e) => e.status !== "void"),
        refunds: refundsData || [],
      };
    },
  });
  const summary = earningsQuery.data?.summary ?? null;
  const earnings = earningsQuery.data?.earnings ?? NONE;
  const refunds = earningsQuery.data?.refunds ?? NONE;
  const loading = earningsQuery.isPending;
  const loadError = earningsQuery.data ? "" : earningsQuery.error?.message || "";

  if (loading) {
    return (
      <div className="mt-6 rounded-2xl bg-white p-4 sm:p-6 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
        <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
          Loading your earnings…
        </p>
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="mt-6 rounded-2xl bg-white p-4 sm:p-6 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
        <p className="py-10 text-center text-sm" style={{ color: Colors.danger }}>
          {loadError}
        </p>
      </div>
    );
  }

  const pagedEarnings = paginate(earnings, earningsPage);
  const pagedRefunds = paginate(refunds, refundsPage);

  return (
    <div className="mt-6 rounded-2xl bg-white p-4 sm:p-6 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
      <div className="mb-2">
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          My Earnings
        </h2>
        <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
          Payments are held until the consultation takes place, then become available for payout.
        </p>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Total Earned (net of withholding tax)" value={formatMoney(summary?.total_earned, summary?.currency)} accent={Colors.green} />
        <StatTile label="On Hold" value={formatMoney(summary?.on_hold, summary?.currency)} accent="#475569" />
        <StatTile label="Available for Payout" value={formatMoney(summary?.pending_payout, summary?.currency)} accent="#b45309" />
        <StatTile label="Paid Out" value={formatMoney(summary?.paid_out, summary?.currency)} accent={Colors.blue} />
      </div>

      <div className="mt-6 flex flex-wrap gap-1 border-b" style={{ borderColor: Colors.cardBorder }}>
        {TABS.map((t) => {
          const isActive = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className="-mb-px border-b-2 px-3 py-2 text-sm font-semibold transition"
              style={{
                borderColor: isActive ? Colors.blue : "transparent",
                color: isActive ? Colors.blue : Colors.textMute,
              }}
            >
              {t.label}
              {t.key === "refunds" && refunds.length > 0 && (
                <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-slate-600">
                  {refunds.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {tab === "earnings" ? (
        <>
          <div className="mt-3 overflow-x-auto rounded-xl border" style={{ borderColor: Colors.cardBorder }}>
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                  <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Date</th>
                  <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Gross</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Fees deducted</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Withholding tax</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Net</th>
                  <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {pagedEarnings.rows.length ? (
                  pagedEarnings.rows.map((e) => {
                    const statusKey = e.on_hold || e.status === "held" ? "hold" : e.status;
                    return (
                      <tr key={e.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                        <td className="whitespace-nowrap px-4 py-2.5" style={{ color: Colors.textDark }}>
                          {formatDate(e.created_at)}
                        </td>
                        <td className="px-4 py-2.5 font-semibold" style={{ color: Colors.textDark }}>{formatMoney(e.gross_amount ?? e.amount ?? e.net_amount, e.currency)}</td>
                        <td className="whitespace-nowrap px-4 py-2.5" style={{ color: Colors.textMute }}>{formatMoney(Number(e.platform_fee || 0) + Number(e.transfer_fee || 0), e.currency)}</td>
                        <td className="whitespace-nowrap px-4 py-2.5" style={{ color: Colors.textMute }}>{formatMoney(e.withholding_tax, e.currency)}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-semibold" style={{ color: Colors.textDark }}>{formatMoney(e.net_amount, e.currency)}</td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <span
                            className="rounded-full px-2.5 py-1 text-xs font-semibold"
                            style={EARNING_STATUS_STYLES[statusKey] || EARNING_STATUS_STYLES.pending}
                            title={statusKey === "hold" ? ON_HOLD_HINTS[e.hold_reason] || e.hold_reason : undefined}
                          >
                            {EARNING_STATUS_LABELS[statusKey] || e.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-sm" style={{ color: Colors.textMute }}>
                      No successful payments yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pager count={earnings.length} paged={pagedEarnings} onPageChange={setEarningsPage} />
        </>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto rounded-xl border" style={{ borderColor: Colors.cardBorder }}>
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                  <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Patient</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Appointment date</th>
                  <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Amount</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Cancelled by</th>
                  <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Reason</th>
                  <th className="whitespace-nowrap px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Refund status</th>
                </tr>
              </thead>
              <tbody>
                {pagedRefunds.rows.length ? (
                  pagedRefunds.rows.map((r) => (
                    <tr key={r.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                      <td className="px-4 py-2.5 font-medium" style={{ color: Colors.textDark }}>{r.patient_name}</td>
                      <td className="whitespace-nowrap px-4 py-2.5" style={{ color: Colors.textDark }}>
                        {formatDate(`${r.schedule_date}T00:00:00`)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-semibold" style={{ color: Colors.textDark }}>{formatMoney(r.amount, r.currency)}</td>
                      <td className="whitespace-nowrap px-4 py-2.5" style={{ color: Colors.textDark }}>{CANCELLED_BY_LABELS[r.cancelled_by] ?? "—"}</td>
                      <td className="px-4 py-2.5" style={{ color: Colors.textMute }}>{r.reason_label || "—"}</td>
                      <td className="whitespace-nowrap px-4 py-2.5"><RefundStatusBadge status={r.status} disbursement={r.disbursement_status} /></td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-sm" style={{ color: Colors.textMute }}>
                      No refunds or cancellations on paid appointments.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pager count={refunds.length} paged={pagedRefunds} onPageChange={setRefundsPage} />
        </>
      )}
    </div>
  );
}

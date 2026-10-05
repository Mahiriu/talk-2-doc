import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getMyEarningsSummary, getMyEarnings } from "../api/paymentHandler";

const Colors = {
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  green: "#16a34a",
  greenTint: "#dcfce7",
  danger: "#dc2626",
  blue: "#2563eb",
};

const EARNING_STATUS_LABELS = { pending: "Pending Payout", paid: "Paid Out", void: "Void" };
const EARNING_STATUS_STYLES = {
  pending: { background: "#fef3c7", color: "#b45309" },
  paid: { background: Colors.greenTint, color: Colors.green },
  void: { background: "#fee2e2", color: Colors.danger },
};

// Kept small so the "Recent Earnings" table stays a glanceable widget on the
// dashboard rather than growing into a full page — older rows are still one
// "Next" click away via the pager below the table.
const EARNINGS_PAGE_SIZE = 4;

function formatMoney(amount, currency = "PHP") {
  const symbol = currency === "PHP" ? "₱" : `${currency} `;
  return `${symbol}${Number(amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function StatTile({ label, value, accent }) {
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: Colors.cardBorder }}>
      <p className="text-xs font-medium" style={{ color: Colors.textMute }}>{label}</p>
      <p className="mt-1 text-lg font-bold sm:text-xl" style={{ color: accent || Colors.textDark }}>{value}</p>
    </div>
  );
}

// --------------------------------------------------------------------------
// My Earnings (doctor dashboard) — totals from GET /payments/earnings/summary
// and a recent earnings table from GET /payments/earnings, paginated
// client-side 4 rows at a time. Preferred payment methods live in Settings
// instead — see PaymentMethodsPanel in Settings.jsx.
// --------------------------------------------------------------------------
export default function DoctorEarningsPanel() {
  const [summary, setSummary] = useState(null);
  const [earnings, setEarnings] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    Promise.all([getMyEarningsSummary(), getMyEarnings()])
      .then(([summaryData, earningsData]) => {
        if (!active) return;
        setSummary(summaryData);
        setEarnings(earningsData);
      })
      .catch((err) => {
        if (active) setLoadError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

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

  const totalPages = Math.max(1, Math.ceil(earnings.length / EARNINGS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * EARNINGS_PAGE_SIZE;
  const pagedEarnings = earnings.slice(pageStart, pageStart + EARNINGS_PAGE_SIZE);
  const rangeStart = earnings.length ? pageStart + 1 : 0;
  const rangeEnd = Math.min(pageStart + EARNINGS_PAGE_SIZE, earnings.length);

  return (
    <div className="mt-6 rounded-2xl bg-white p-4 sm:p-6 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
      <div className="mb-2">
        <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
          My Earnings
        </h2>
        <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
          Track what you've earned from patients' successful payments.
        </p>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Total Earned" value={formatMoney(summary?.total_earned, summary?.currency)} accent={Colors.green} />
        <StatTile label="Pending Payout" value={formatMoney(summary?.pending_payout, summary?.currency)} accent="#b45309" />
        <StatTile label="Paid Out" value={formatMoney(summary?.paid_out, summary?.currency)} accent={Colors.blue} />
      </div>

      <h3 className="mt-6 text-sm font-semibold" style={{ color: Colors.textDark }}>
        Recent Earnings
      </h3>
      <div className="mt-3 overflow-x-auto rounded-xl border" style={{ borderColor: Colors.cardBorder }}>
        <table className="w-full min-w-[620px] text-left text-sm">
          <thead>
            <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
              <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Date</th>
              <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Amount</th>
              <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Platform Fee</th>
              <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Payment Transfer Fee</th>
              <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Net Amount</th>
              <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {pagedEarnings.length ? (
              pagedEarnings.map((e) => (
                <tr key={e.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                  <td className="whitespace-nowrap px-4 py-2.5" style={{ color: Colors.textDark }}>
                    {new Date(e.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                  </td>
                  <td className="px-4 py-2.5 font-semibold" style={{ color: Colors.textDark }}>
                    {formatMoney(e.gross_amount ?? e.amount, e.currency)}
                  </td>
                  <td className="px-4 py-2.5" style={{ color: Number(e.platform_fee || 0) > 0 ? Colors.danger : Colors.textMute }}>
                    {Number(e.platform_fee || 0) > 0 ? `-${formatMoney(e.platform_fee, e.currency)}` : "—"}
                  </td>
                  <td className="px-4 py-2.5" style={{ color: Number(e.transfer_fee || 0) > 0 ? Colors.danger : Colors.textMute }}>
                    {Number(e.transfer_fee || 0) > 0 ? `-${formatMoney(e.transfer_fee, e.currency)}` : "—"}
                  </td>
                  <td className="px-4 py-2.5 font-semibold" style={{ color: Colors.textDark }}>
                    {formatMoney(
                      e.net_amount ??
                        (Number(e.gross_amount || e.amount || 0) -
                          Number(e.platform_fee || 0) -
                          Number(e.transfer_fee || 0)),
                      e.currency
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className="rounded-full px-2.5 py-1 text-xs font-semibold"
                      style={EARNING_STATUS_STYLES[e.status] || EARNING_STATUS_STYLES.pending}
                    >
                      {EARNING_STATUS_LABELS[e.status] || e.status}
                    </span>
                  </td>
                </tr>
              ))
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

      {earnings.length > 0 && (
        <div className="mt-3 flex flex-col items-center justify-between gap-3 text-xs sm:flex-row" style={{ color: Colors.textMute }}>
          <span>
            Showing {rangeStart}–{rangeEnd} of {earnings.length}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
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
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="flex h-8 w-8 items-center justify-center rounded-lg border disabled:opacity-40"
              style={{ borderColor: Colors.cardBorder }}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

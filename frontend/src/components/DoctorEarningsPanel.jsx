import { useEffect, useState } from "react";
import { Wallet, CreditCard, Landmark, ChevronLeft, ChevronRight } from "lucide-react";
import {
  getMyEarningsSummary,
  getMyEarnings,
  getPayoutDetails,
  savePayoutDetails,
} from "../api/paymentHandler";
import StatusModal from "./StatusModal";

const Colors = {
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  green: "#16a34a",
  greenTint: "#dcfce7",
  danger: "#dc2626",
  blue: "#2563eb",
};

const softInput =
  "w-full rounded-lg border bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-100";

const METHOD_ICONS = { gcash: Wallet, maya: CreditCard, bank: Landmark };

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
// My Earnings (doctor dashboard) — totals from GET /payments/earnings/summary,
// the doctor's own preferred payment methods from GET/PUT
// /payments/payout-details (a fixed 3-method set: gcash/maya/bank, each
// independently enable-able with its own account details), and a recent
// earnings table from GET /payments/earnings, paginated client-side 4 rows at
// a time. Enabling a method here is what makes it selectable (instead of
// grayed out) on the patient's booking payment step — see PatientBooking.jsx.
// --------------------------------------------------------------------------
export default function DoctorEarningsPanel() {
  const [summary, setSummary] = useState(null);
  const [methods, setMethods] = useState([]);
  const [originalMethods, setOriginalMethods] = useState([]);
  const [earnings, setEarnings] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState({ open: false });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    Promise.all([getMyEarningsSummary(), getPayoutDetails(), getMyEarnings()])
      .then(([summaryData, methodsData, earningsData]) => {
        if (!active) return;
        setSummary(summaryData);
        setMethods(methodsData);
        setOriginalMethods(methodsData);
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

  const updateMethod = (method, patch) => {
    setMethods((prev) => prev.map((m) => (m.method === method ? { ...m, ...patch } : m)));
  };

  const handleCancel = () => setMethods(originalMethods);

  const handleSave = async () => {
    for (const m of methods) {
      if (!m.is_enabled) continue;
      if (!m.account_name?.trim() || !m.account_number?.trim()) {
        setModal({
          open: true,
          status: "error",
          title: "Missing account details",
          message: `Enter the account name and number for ${m.label} before enabling it.`,
        });
        return;
      }
      if (m.method === "bank" && !m.bank_name?.trim()) {
        setModal({ open: true, status: "error", title: "Missing bank name", message: "Enter the bank name before enabling Bank Transfer." });
        return;
      }
    }

    setSaving(true);
    setModal({ open: true, status: "loading", title: "Saving payment methods…" });
    try {
      const updated = await savePayoutDetails(
        methods.map((m) => ({
          method: m.method,
          is_enabled: m.is_enabled,
          account_name: m.account_name || "",
          account_number: m.account_number || "",
          bank_name: m.bank_name || "",
        }))
      );
      setMethods(updated);
      setOriginalMethods(updated);
      setModal({
        open: true,
        status: "success",
        title: "Payment methods updated",
        message: "Patients booking with you will now see these choices.",
      });
    } catch (err) {
      setModal({ open: true, status: "error", title: "Could not save", message: err.message });
    } finally {
      setSaving(false);
    }
  };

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
      <div className="mb-2 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
            My Earnings
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
            Track what you've earned from patients' successful payments and manage which payment methods patients can pay you with.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-full border px-4 py-1.5 text-xs font-semibold transition hover:bg-slate-50 sm:text-sm"
            style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-full border px-4 py-1.5 text-xs font-semibold transition hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent sm:text-sm"
            style={{ borderColor: Colors.green, color: Colors.green }}
          >
            {saving ? "Saving..." : "Save changes"}
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Total Earned" value={formatMoney(summary?.total_earned, summary?.currency)} accent={Colors.green} />
        <StatTile label="Pending Payout" value={formatMoney(summary?.pending_payout, summary?.currency)} accent="#b45309" />
        <StatTile label="Paid Out" value={formatMoney(summary?.paid_out, summary?.currency)} accent={Colors.blue} />
      </div>

      <h3 className="mt-6 text-sm font-semibold" style={{ color: Colors.textDark }}>
        Preferred Payment Methods
      </h3>
      <p className="mt-0.5 text-xs" style={{ color: Colors.textMute }}>
        Enable the methods you accept and fill in your account details. Patients booking with you will only be able to
        choose from what you enable here — the rest show as unavailable.
      </p>

      <div className="mt-3 space-y-3">
        {methods.map((m) => {
          const Icon = METHOD_ICONS[m.method] || Wallet;
          return (
            <div key={m.method} className="rounded-xl border p-4" style={{ borderColor: Colors.cardBorder }}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                    style={{ background: Colors.greenTint, color: Colors.green }}
                  >
                    <Icon size={16} />
                  </span>
                  <span className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
                    {m.label}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={m.is_enabled}
                  onClick={() => updateMethod(m.method, { is_enabled: !m.is_enabled })}
                  className="relative h-6 w-11 shrink-0 rounded-full transition"
                  style={{ background: m.is_enabled ? Colors.green : "#d1d5db" }}
                >
                  <span
                    className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform"
                    style={{ transform: m.is_enabled ? "translateX(1.375rem)" : "translateX(0)" }}
                  />
                </button>
              </div>

              {m.is_enabled && (
                <div
                  className="mt-3 grid grid-cols-1 gap-3 border-t pt-3 sm:grid-cols-2"
                  style={{ borderColor: Colors.cardBorder }}
                >
                  <div>
                    <label className="mb-1 block text-[11px] font-medium" style={{ color: Colors.textMute }}>
                      Account name
                    </label>
                    <input
                      className={softInput}
                      style={{ borderColor: Colors.cardBorder }}
                      value={m.account_name || ""}
                      onChange={(e) => updateMethod(m.method, { account_name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium" style={{ color: Colors.textMute }}>
                      Account number
                    </label>
                    <input
                      className={softInput}
                      style={{ borderColor: Colors.cardBorder }}
                      value={m.account_number || ""}
                      onChange={(e) => updateMethod(m.method, { account_number: e.target.value })}
                    />
                  </div>
                  {m.method === "bank" && (
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium" style={{ color: Colors.textMute }}>
                        Bank name
                      </label>
                      <input
                        className={softInput}
                        style={{ borderColor: Colors.cardBorder }}
                        value={m.bank_name || ""}
                        onChange={(e) => updateMethod(m.method, { bank_name: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <h3 className="mt-6 text-sm font-semibold" style={{ color: Colors.textDark }}>
        Recent Earnings
      </h3>
      <div className="mt-3 overflow-x-auto rounded-xl border" style={{ borderColor: Colors.cardBorder }}>
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead>
            <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
              <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Date</th>
              <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Gross</th>
              <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Platform fee</th>
              <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Net</th>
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
                  <td className="px-4 py-2.5" style={{ color: Colors.textMute }}>{formatMoney(e.gross_amount, e.currency)}</td>
                  <td className="px-4 py-2.5" style={{ color: Colors.textMute }}>{formatMoney(e.platform_fee, e.currency)}</td>
                  <td className="px-4 py-2.5 font-semibold" style={{ color: Colors.textDark }}>{formatMoney(e.net_amount, e.currency)}</td>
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
                <td colSpan={5} className="py-8 text-center text-sm" style={{ color: Colors.textMute }}>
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

      <StatusModal
        open={modal.open}
        status={modal.status}
        title={modal.title}
        message={modal.message}
        accent={Colors.green}
        onClose={() => setModal({ open: false })}
      />
    </div>
  );
}

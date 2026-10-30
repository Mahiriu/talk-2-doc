import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  X,
  Wallet,
  CreditCard,
  Landmark,
  Receipt,
  Banknote,
  Search,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
} from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import {
  getOverallEarnings,
  getDoctorEarningsSummary,
  getDoctorEarnings,
  getDoctorPayoutDetails,
  getTransactionFeeLogs,
  getOwedPayouts,
  createDoctorPayout,
} from "../api/paymentHandler";
import { resolveMediaUrl } from "../api/axios";
import AdminHeader from "../components/AdminHeader";

// Same palette as Settings.jsx and AdminSettings.jsx
const Colors = {
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  danger: "#dc2626",
  amber: "#b45309",
  green: "#16a34a",
};

const DOCTORS_PAGE_SIZE = 5;
const PAYOUT_PAGE_SIZE = 5;
const EARNINGS_PAGE_SIZE = 5;
const LOGS_PAGE_SIZE = 10;
const METHOD_ICONS = { gcash: Wallet, maya: CreditCard, bank: Landmark };

function nicknNames(name) {
  return (name || "?").split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function avatarColor(name) {
  const colors = ["#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fecaca"];
  let a = 0;
  const key = name || "?";
  for (let i = 0; i < key.length; i++) a = key.charCodeAt(i) + ((a << 5) - a);
  return colors[Math.abs(a) % colors.length];
}

function DoctorAvatar({ name, src }) {
  const [errored, setErrored] = useState(false);
  if (!src || errored) {
    return (
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
        style={{ background: avatarColor(name), color: "#374151" }}
      >
        {nicknNames(name)}
      </span>
    );
  }
  return (
    <img
      src={resolveMediaUrl(src)}
      alt={name}
      onError={() => setErrored(true)}
      className="h-9 w-9 shrink-0 rounded-full object-cover"
    />
  );
}

function formatMoney(amount, currency = "PHP") {
  const symbol = currency === "PHP" ? "₱" : `${currency} `;
  return `${symbol}${Number(amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Date with the time on a second, smaller line — keeps the column narrow so
// the wide fee tables fit without scrolling sideways.
function DateTimeCell({ iso }) {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return "—";
  const datePart = d.toLocaleDateString("en-US", { month: "long", day: "2-digit", year: "numeric" });
  const timePart = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
  return (
    <>
      <p className="whitespace-nowrap">{datePart}</p>
      <p className="mt-0.5 text-xs" style={{ color: Colors.textMute }}>{timePart}</p>
    </>
  );
}

const MAX_SPECIALIZATIONS_SHOWN = 2;

// "Neurology, Psychiatry +4 more" for doctors with a long comma-separated
// specialization list; the full list is in the hover tooltip.
function Specializations({ value, fallback = "" }) {
  const all = (value || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!all.length) return fallback;
  if (all.length <= MAX_SPECIALIZATIONS_SHOWN) return all.join(", ");
  const extra = all.length - MAX_SPECIALIZATIONS_SHOWN;
  return (
    <span title={all.join(", ")}>
      {all.slice(0, MAX_SPECIALIZATIONS_SHOWN).join(", ")}{" "}
      <span className="whitespace-nowrap text-xs font-medium text-slate-400">+{extra} more</span>
    </span>
  );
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

function TablePagination({ current, totalPages, count, rangeStart, rangeEnd, onPageChange }) {
  if (count === 0) return null;
  return (
    <div className="mt-4 flex flex-col items-center justify-between gap-3 text-xs sm:text-sm sm:flex-row" style={{ color: Colors.textMute }}>
      <span>
        Showing {rangeStart} to {rangeEnd} out of {count} entries
      </span>
      {totalPages > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, current - 1))}
            disabled={current <= 1}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft size={16} />
          </button>
          {pageWindow(current, totalPages).map((p, idx) =>
            p === "…" ? (
              <span key={`ellipsis-${idx}`} className="px-1 text-slate-400">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => onPageChange(p)}
                className={`flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold transition cursor-pointer ${
                  p === current ? "text-white shadow-xs" : "text-slate-700 hover:bg-slate-100"
                }`}
                style={p === current ? { background: Colors.blue } : {}}
              >
                {p}
              </button>
            )
          )}
          <button
            type="button"
            onClick={() => onPageChange(Math.min(totalPages, current + 1))}
            disabled={current >= totalPages}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

function EarningsStatTile({ label, value, accent, subtext, icon: Icon }) {
  return (
    <div className="rounded-2xl border bg-white p-4 sm:p-5 shadow-xs transition hover:shadow-sm" style={{ borderColor: Colors.cardBorder }}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold tracking-wide uppercase" style={{ color: Colors.textMute }}>
          {label}
        </p>
        {Icon && (
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-50 text-slate-500">
            <Icon size={16} />
          </div>
        )}
      </div>
      <p className="mt-2 text-xl font-extrabold sm:text-2xl" style={{ color: accent || Colors.textDark }}>
        {value}
      </p>
      {subtext && <p className="mt-1 text-[0.6875rem] text-slate-400">{subtext}</p>}
    </div>
  );
}

// "held" = paid by the patient but not payable yet (consultation not done,
// review window open, or a refund under review). Payouts only take "pending".
const EARNING_STATUS_LABELS = { held: "On Hold", pending: "Available for Payout", paid: "Paid Out", void: "Void" };
const EARNING_STATUS_STYLES = {
  held: { background: "#e2e8f0", color: "#475569" },
  pending: { background: "#fef3c7", color: "#b45309" },
  paid: { background: "#dcfce7", color: "#16a34a" },
  void: { background: "#fee2e2", color: Colors.danger },
};

function ConfirmPayoutModal({ doctor, onClose, onConfirmed }) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [doctorMethods, setDoctorMethods] = useState([]);
  const [methodsLoading, setMethodsLoading] = useState(true);
  const [selectedMethod, setSelectedMethod] = useState(null);

  useEffect(() => {
    if (!doctor?.doctor_id) return;
    let active = true;
    setMethodsLoading(true);
    getDoctorPayoutDetails(doctor.doctor_id)
      .then((methods) => {
        if (!active) return;
        const enabled = (methods || []).filter((m) => m.is_enabled);
        setDoctorMethods(enabled);
        if (enabled.length > 0) {
          setSelectedMethod(enabled[0]);
        }
      })
      .catch(() => {
        // Fallback to data already on doctor if available
      })
      .finally(() => {
        if (active) setMethodsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [doctor]);

  if (!doctor) return null;

  const handleConfirm = async () => {
    setError("");
    setSubmitting(true);
    try {
      await createDoctorPayout({
        doctor_id: doctor.doctor_id,
        method: selectedMethod?.method || undefined,
      });
      onConfirmed(doctor);
    } catch (err) {
      setError(err.message || "Failed to disburse payout. Please try again.");
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold" style={{ color: Colors.textDark }}>
            Confirm Doctor Payout
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition cursor-pointer disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-red-50 p-3 text-xs text-red-700 border border-red-200">
            {error}
          </div>
        )}

        <div className="space-y-4">
          {/* Doctor Information */}
          <div className="flex items-center gap-3 rounded-xl border p-3.5 bg-slate-50/60" style={{ borderColor: Colors.cardBorder }}>
            <DoctorAvatar name={doctor.doctor_name} src={doctor.profile_picture} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>
                Dr. {doctor.doctor_name}
              </p>
              <p className="truncate text-xs" style={{ color: Colors.textMute }}>
                <Specializations value={doctor.specialization} fallback="Specialization not set" />
              </p>
            </div>
          </div>

          {/* Amount to be given */}
          <div className="rounded-xl border p-4 text-center bg-emerald-50/40" style={{ borderColor: "#bbf7d0" }}>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
              Payout Amount
            </p>
            <p className="mt-1 text-2xl font-black text-emerald-600">
              {formatMoney(doctor.total_owed, doctor.currency)}
            </p>
            <p className="mt-0.5 text-[0.6875rem] text-emerald-700">
              For {doctor.pending_count} completed consultation{doctor.pending_count === 1 ? "" : "s"}
            </p>
          </div>

          {/* Selected Payment Method */}
          <div className="rounded-xl border p-3.5" style={{ borderColor: Colors.cardBorder }}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: Colors.textMute }}>
                Selected Payment Method
              </p>
              {doctorMethods.length > 1 && (
                <span className="text-[0.6875rem] text-slate-500">
                  {doctorMethods.length} enabled
                </span>
              )}
            </div>

            {methodsLoading ? (
              <p className="py-2 text-center text-xs text-slate-500">Loading payment method…</p>
            ) : doctorMethods.length > 0 ? (
              <div className="space-y-2">
                {doctorMethods.length > 1 && (
                  <div className="space-y-1.5">
                    {doctorMethods.map((m) => {
                      const isSelected = selectedMethod?.method === m.method;
                      return (
                        <button
                          key={m.method}
                          type="button"
                          onClick={() => setSelectedMethod(m)}
                          className={`w-full rounded-xl border p-2.5 text-left text-xs transition cursor-pointer flex items-center justify-between ${
                            isSelected ? "border-emerald-500 bg-emerald-50/30" : "border-slate-200 bg-white hover:bg-slate-50"
                          }`}
                        >
                          <div>
                            <span className="font-semibold text-slate-800">{m.label}</span>
                            {m.account_number && <span className="ml-2 font-mono text-slate-500">{m.account_number}</span>}
                          </div>
                          <span className={`h-2.5 w-2.5 rounded-full ${isSelected ? "bg-emerald-600" : "border border-slate-300"}`} />
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedMethod && (
                  <div className="rounded-lg bg-slate-50 p-2.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Method:</span>
                      <span className="font-semibold text-slate-800">{selectedMethod.label}</span>
                    </div>
                    {selectedMethod.account_name && (
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Account Name:</span>
                        <span className="font-medium text-slate-800">{selectedMethod.account_name}</span>
                      </div>
                    )}
                    {selectedMethod.account_number && (
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Account Number:</span>
                        <span className="font-mono font-medium text-slate-800">{selectedMethod.account_number}</span>
                      </div>
                    )}
                    {selectedMethod.method === "bank" && selectedMethod.bank_name && (
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Bank Name:</span>
                        <span className="font-medium text-slate-800">{selectedMethod.bank_name}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : doctor.payout_method ? (
              <div className="space-y-1 text-xs rounded-lg bg-slate-50 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Method:</span>
                  <span className="font-semibold text-slate-800">{doctor.payout_method}</span>
                </div>
                {doctor.account_name && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Account Name:</span>
                    <span className="font-medium text-slate-800">{doctor.account_name}</span>
                  </div>
                )}
                {doctor.account_number && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Account Number:</span>
                    <span className="font-mono font-medium text-slate-800">{doctor.account_number}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-amber-700 bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                Doctor has not configured payment methods in Settings. The payout record will still be created once confirmed.
              </div>
            )}
          </div>
        </div>

        {/* Buttons: Cancel & Confirm */}
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-full border px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            style={{ borderColor: Colors.cardBorder }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className="rounded-full bg-emerald-600 px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
          >
            {submitting ? "Sending Payout…" : "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

function DoctorEarningsModal({ doctorId, onClose }) {
  const [detail, setDetail] = useState(null);
  const [earnings, setEarnings] = useState([]);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [earningsPage, setEarningsPage] = useState(1);

  useEffect(() => {
    if (!doctorId) return;
    let active = true;
    Promise.all([
      getDoctorEarningsSummary(doctorId),
      getDoctorEarnings(doctorId),
      getDoctorPayoutDetails(doctorId).catch(() => []),
    ])
      .then(([summaryData, earningsData, methodsData]) => {
        if (!active) return;
        setDetail(summaryData);
        setEarnings(earningsData || []);
        setPaymentMethods(methodsData || []);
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
  }, [doctorId]);

  if (!doctorId) return null;

  const selectedMethods = (paymentMethods || []).filter((m) => m.is_enabled);

  const totalEarningsPages = Math.max(1, Math.ceil(earnings.length / EARNINGS_PAGE_SIZE));
  const safeEarningsPage = Math.min(earningsPage, totalEarningsPages);
  const earningsPageStart = (safeEarningsPage - 1) * EARNINGS_PAGE_SIZE;
  const pagedEarnings = earnings.slice(earningsPageStart, earningsPageStart + EARNINGS_PAGE_SIZE);
  const earningsRangeStart = earnings.length ? earningsPageStart + 1 : 0;
  const earningsRangeEnd = Math.min(earningsPageStart + EARNINGS_PAGE_SIZE, earnings.length);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <DoctorAvatar name={detail?.doctor_name} src={detail?.profile_picture} />
            <div>
              <p className="text-sm font-bold" style={{ color: Colors.textDark }}>
                {detail ? `Dr. ${detail.doctor_name}` : "Loading…"}
              </p>
              <p className="text-xs" style={{ color: Colors.textMute }}><Specializations value={detail?.specialization} /></p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600">
            <X size={18} />
          </button>
        </div>

        {loading ? (
          <p className="py-8 text-center text-sm" style={{ color: Colors.textMute }}>Loading earnings…</p>
        ) : error ? (
          <p className="py-8 text-center text-sm" style={{ color: Colors.danger }}>{error}</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <EarningsStatTile label="Total Earned (net)" value={formatMoney(detail.total_earned, detail.currency)} accent={Colors.blue} subtext={`${formatMoney(detail.total_gross, detail.currency)} gross less ${formatMoney(detail.withholding_tax, detail.currency)} withholding`} />
              <EarningsStatTile label="On Hold" value={formatMoney(detail.on_hold, detail.currency)} accent="#475569" />
              <EarningsStatTile label="Available for Payout" value={formatMoney(detail.pending_payout, detail.currency)} accent="#b45309" />
              <EarningsStatTile label="Paid Out" value={formatMoney(detail.paid_out, detail.currency)} accent="#16a34a" />
            </div>
            <p className="mt-3 text-center text-xs" style={{ color: Colors.textMute }}>
              From {detail.appointment_count} successful payment{detail.appointment_count === 1 ? "" : "s"}.
            </p>

            {/* Selected Payment Methods (Configured in Settings.jsx) */}
            <div className="mt-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold" style={{ color: Colors.textDark }}>
                  Selected Payment Methods
                </h3>
                <span className="text-xs font-medium" style={{ color: Colors.textMute }}>
                  {selectedMethods.length} enabled
                </span>
              </div>

              {selectedMethods.length ? (
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {selectedMethods.map((m) => {
                    const Icon = METHOD_ICONS[m.method] || Wallet;
                    return (
                      <div
                        key={m.method}
                        className="rounded-xl border p-3.5 transition"
                        style={{ borderColor: Colors.cardBorder, background: "#fafbfc" }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                              style={{ background: "#dcfce7", color: "#16a34a" }}
                            >
                              <Icon size={14} />
                            </span>
                            <span className="text-xs font-bold" style={{ color: Colors.textDark }}>
                              {m.label}
                            </span>
                          </div>
                          <span
                            className="rounded-full px-2 py-0.5 text-[0.625rem] font-semibold"
                            style={{ background: "#dcfce7", color: "#16a34a" }}
                          >
                            Selected
                          </span>
                        </div>

                        <div className="mt-2.5 space-y-1 text-xs">
                          {m.account_name && (
                            <div className="flex items-start justify-between gap-2">
                              <span className="shrink-0" style={{ color: Colors.textMute }}>Account Name:</span>
                              <span className="font-medium text-right break-words" style={{ color: Colors.textDark }}>
                                {m.account_name}
                              </span>
                            </div>
                          )}
                          {m.account_number && (
                            <div className="flex items-start justify-between gap-2">
                              <span className="shrink-0" style={{ color: Colors.textMute }}>Account Number:</span>
                              <span className="font-mono font-medium text-right break-all" style={{ color: Colors.textDark }}>
                                {m.account_number}
                              </span>
                            </div>
                          )}
                          {m.method === "bank" && m.bank_name && (
                            <div className="flex items-start justify-between gap-2">
                              <span className="shrink-0" style={{ color: Colors.textMute }}>Bank Name:</span>
                              <span className="font-medium text-right break-words" style={{ color: Colors.textDark }}>
                                {m.bank_name}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div
                  className="mt-2.5 rounded-xl border border-dashed p-4 text-center text-xs"
                  style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
                >
                  Doctor has not selected any payment methods in Settings yet.
                </div>
              )}
            </div>

            <h3 className="mt-5 text-sm font-semibold" style={{ color: Colors.textDark }}>
              Recent Earnings
            </h3>
            <div className="mt-3 overflow-x-auto rounded-2xl bg-white shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                    <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Date &amp; time</th>
                    <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Gross</th>
                    <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Fees deducted</th>
                    <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Withholding</th>
                    <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Net</th>
                    <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedEarnings.length ? (
                    pagedEarnings.map((e) => (
                      <tr key={e.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }} className="transition hover:bg-slate-50/60">
                        <td className="whitespace-nowrap px-4 py-3.5" style={{ color: Colors.textDark }}>
                          <DateTimeCell iso={e.created_at} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-semibold" style={{ color: Colors.textDark }}>
                          {formatMoney(e.gross_amount ?? e.amount ?? e.net_amount, e.currency)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">
                          {formatMoney(Number(e.platform_fee || 0) + Number(e.transfer_fee || 0), e.currency)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">
                          {formatMoney(e.withholding_tax, e.currency)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-emerald-700">
                          {formatMoney(e.net_amount, e.currency)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <span
                            className="rounded-full px-2.5 py-1 text-xs font-semibold capitalize"
                            style={EARNING_STATUS_STYLES[e.on_hold ? "held" : e.status] || EARNING_STATUS_STYLES.pending}
                            title={e.hold_reason || undefined}
                          >
                            {EARNING_STATUS_LABELS[e.on_hold ? "held" : e.status] || e.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-sm" style={{ color: Colors.textMute }}>
                        No completed consultations yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <TablePagination
              current={safeEarningsPage}
              totalPages={totalEarningsPages}
              count={earnings.length}
              rangeStart={earningsRangeStart}
              rangeEnd={earningsRangeEnd}
              onPageChange={setEarningsPage}
            />
          </>
        )}
      </div>
    </div>
  );
}

export default function AdminEarnings() {
  useRoleGuard(["staff"], "/admin-login");
  const navigate = useNavigate();

  // Overall Doctors
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedDoctorId, setSelectedDoctorId] = useState(null);
  const [doctorPage, setDoctorPage] = useState(1);

  // Doctor Owed Payouts State
  const [owedDoctors, setOwedDoctors] = useState([]);
  const [owedLoading, setOwedLoading] = useState(true);
  const [owedError, setOwedError] = useState("");
  const [payoutPage, setPayoutPage] = useState(1);
  const [payoutTargetDoctor, setPayoutTargetDoctor] = useState(null);
  const [payoutSuccessMessage, setPayoutSuccessMessage] = useState("");

  // Platform Fee Logs State
  const [feeSummary, setFeeSummary] = useState(null);
  const [logsLoading, setLogsLoading] = useState(true);
  const [logsError, setLogsError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;

    getOverallEarnings()
      .then((data) => {
        if (active) setRows(data || []);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    getOwedPayouts()
      .then((data) => {
        if (active) setOwedDoctors(data || []);
      })
      .catch((err) => {
        if (active) setOwedError(err.message);
      })
      .finally(() => {
        if (active) setOwedLoading(false);
      });

    getTransactionFeeLogs()
      .then((data) => {
        if (active) setFeeSummary(data);
      })
      .catch((err) => {
        if (active) setLogsError(err.message);
      })
      .finally(() => {
        if (active) setLogsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handlePayoutConfirmed = (doc) => {
    setPayoutTargetDoctor(null);
    setPayoutSuccessMessage(
      `Payout of ${formatMoney(doc.total_owed, doc.currency)} successfully sent to Dr. ${doc.doctor_name}!`
    );
    // Refresh both owed payouts and overall earnings:
    getOwedPayouts()
      .then((data) => setOwedDoctors(data || []))
      .catch(() => {});
    getOverallEarnings()
      .then((data) => setRows(data || []))
      .catch(() => {});
  };

  const currency = rows[0]?.currency || feeSummary?.currency || "PHP";

  // Paginated Doctors (5 items per page)
  const totalDoctorPages = Math.max(1, Math.ceil(rows.length / DOCTORS_PAGE_SIZE));
  const safeDoctorPage = Math.min(doctorPage, totalDoctorPages);
  const doctorPageStart = (safeDoctorPage - 1) * DOCTORS_PAGE_SIZE;
  const pagedDoctors = rows.slice(doctorPageStart, doctorPageStart + DOCTORS_PAGE_SIZE);
  const doctorRangeStart = rows.length ? doctorPageStart + 1 : 0;
  const doctorRangeEnd = Math.min(doctorPageStart + DOCTORS_PAGE_SIZE, rows.length);

  // Paginated Owed Payouts (5 items per page max)
  const totalPayoutPages = Math.max(1, Math.ceil(owedDoctors.length / PAYOUT_PAGE_SIZE));
  const safePayoutPage = Math.min(payoutPage, totalPayoutPages);
  const payoutPageStart = (safePayoutPage - 1) * PAYOUT_PAGE_SIZE;
  const pagedOwedDoctors = owedDoctors.slice(payoutPageStart, payoutPageStart + PAYOUT_PAGE_SIZE);
  const payoutRangeStart = owedDoctors.length ? payoutPageStart + 1 : 0;
  const payoutRangeEnd = Math.min(payoutPageStart + PAYOUT_PAGE_SIZE, owedDoctors.length);

  // Filtered Fee Logs
  const filteredLogs = useMemo(() => {
    const logs = feeSummary?.logs || [];
    return logs.filter((log) => {
      const matchSearch =
        !searchQuery.trim() ||
        log.patient_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        log.doctor_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(log.appointment_id).includes(searchQuery);

      const matchStatus = statusFilter === "all" || log.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [feeSummary?.logs, searchQuery, statusFilter]);

  // Paginated Fee Logs (10 items per page matching reference)
  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / LOGS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * LOGS_PAGE_SIZE;
  const pagedLogs = filteredLogs.slice(pageStart, pageStart + LOGS_PAGE_SIZE);
  const rangeStart = filteredLogs.length ? pageStart + 1 : 0;
  const rangeEnd = Math.min(pageStart + LOGS_PAGE_SIZE, filteredLogs.length);

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <AdminHeader active="earnings" />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <button type="button" onClick={() => navigate(-1)} className="mb-4 text-sm text-slate-500 transition hover:text-slate-700">
          ← Back
        </button>

        <h1 className="text-xl font-bold sm:text-2xl">Overall Earnings & Platform Fees</h1>
        <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
          Where every successful patient payment goes: the doctor's net earning, the VAT and withholding tax owed to the
          BIR, the payment gateway's transfer fee, and what Talk2Doc keeps. Unpaid or failed payments never count.
        </p>

        {/* Top Summary Cards */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <EarningsStatTile
            label="Total Collected from Patients"
            value={formatMoney(feeSummary?.total_gross_volume || 0, currency)}
            accent={Colors.blue}
            subtext={`${feeSummary?.transaction_count || 0} paid consultation${feeSummary?.transaction_count === 1 ? "" : "s"}, refunds excluded`}
            icon={Banknote}
          />
          <EarningsStatTile
            label="Doctors' Net Earnings"
            value={formatMoney(feeSummary?.total_doctor_net || 0, currency)}
            accent={Colors.green}
            subtext="Consultation fees less withholding tax"
            icon={Receipt}
          />
          <EarningsStatTile
            label="Platform Fees"
            value={formatMoney(feeSummary?.total_platform_fees || 0, currency)}
            accent={Colors.blue}
            subtext="Paid by patients, VAT included"
            icon={Landmark}
          />
          <EarningsStatTile
            label="Taxes to Remit to BIR"
            value={formatMoney(Number(feeSummary?.total_tax || 0) + Number(feeSummary?.total_withholding || 0), currency)}
            accent={Colors.amber}
            subtext={`VAT ${formatMoney(feeSummary?.total_tax || 0, currency)} · Withholding ${formatMoney(feeSummary?.total_withholding || 0, currency)}`}
            icon={Landmark}
          />
          <EarningsStatTile
            label="Transfer Fees Absorbed"
            value={formatMoney(feeSummary?.total_transfer_fees || 0, currency)}
            accent={Colors.amber}
            subtext="Payment gateway fees paid by Talk2Doc, refunded payments included"
            icon={CreditCard}
          />
          <EarningsStatTile
            label="Talk2Doc Net"
            value={formatMoney(feeSummary?.total_talk2doc_net || 0, currency)}
            accent={Colors.green}
            subtext="Platform fees less VAT and transfer fees"
            icon={Banknote}
          />
        </div>

        {/* Section 1: Doctor Earnings Breakdown */}
        <div data-guide="admin-earnings-breakdown" className="mt-8">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
              Doctor Earnings Breakdown
            </h2>
            <span className="text-xs text-slate-500">
              {rows.length} verified doctor{rows.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="mt-3 overflow-x-auto rounded-2xl bg-white shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Doctor</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Specialization</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Consultations</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Gross fees</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Withholding tax</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Net earned</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium text-right" style={{ color: Colors.textMute }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                      Loading doctors…
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm" style={{ color: Colors.danger }}>
                      {error}
                    </td>
                  </tr>
                ) : rows.length ? (
                  pagedDoctors.map((r) => (
                    <tr
                      key={r.doctor_id}
                      onClick={() => setSelectedDoctorId(r.doctor_id)}
                      className="cursor-pointer transition hover:bg-slate-50/60"
                      style={{ borderTop: `1px solid ${Colors.cardBorder}` }}
                    >
                      <td className="whitespace-nowrap px-4 py-4">
                        <div className="flex items-center gap-3">
                          <DoctorAvatar name={r.doctor_name} src={r.profile_picture} />
                          <span className="font-semibold" style={{ color: Colors.textDark }}>
                            Dr. {r.doctor_name}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-slate-600">
                        <Specializations value={r.specialization} fallback="Specialization not set" />
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 font-medium text-slate-700">
                        {r.appointment_count} consult{r.appointment_count === 1 ? "" : "s"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {formatMoney(r.total_gross, r.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {formatMoney(r.withholding_tax, r.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 font-semibold text-emerald-700">
                        {formatMoney(r.total_earned, r.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDoctorId(r.doctor_id);
                          }}
                          className="rounded-full border px-3 py-1 text-xs font-semibold text-blue-600 transition hover:bg-blue-50 cursor-pointer"
                          style={{ borderColor: Colors.cardBorder }}
                        >
                          View Details
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>
                      No verified doctors yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <TablePagination
            current={safeDoctorPage}
            totalPages={totalDoctorPages}
            count={rows.length}
            rangeStart={doctorRangeStart}
            rangeEnd={doctorRangeEnd}
            onPageChange={setDoctorPage}
          />
        </div>

        {/* Section 2: Payout for Doctors */}
        <div data-guide="admin-payouts" className="mt-10">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
                Payout for Doctors
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
                Review and disburse accumulated pending earnings directly to verified doctors.
              </p>
            </div>
            <span className="text-xs text-slate-500">
              {owedDoctors.length} doctor{owedDoctors.length === 1 ? "" : "s"} with balance
            </span>
          </div>

          {payoutSuccessMessage && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 border border-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                <span>{payoutSuccessMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setPayoutSuccessMessage("")}
                className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Table Card */}
          <div className="mt-3 overflow-x-auto rounded-2xl bg-white shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Doctor</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Consultations</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Gross fees</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Withholding tax</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Net payable</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Payment Method</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium text-right" style={{ color: Colors.textMute }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {owedLoading ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-sm" style={{ color: Colors.textMute }}>
                      Loading pending doctor payouts…
                    </td>
                  </tr>
                ) : owedError ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-sm" style={{ color: Colors.danger }}>
                      {owedError}
                    </td>
                  </tr>
                ) : pagedOwedDoctors.length ? (
                  pagedOwedDoctors.map((doc) => (
                    <tr
                      key={doc.doctor_id}
                      style={{ borderTop: `1px solid ${Colors.cardBorder}` }}
                      className="transition hover:bg-slate-50/60"
                    >
                      <td className="whitespace-nowrap px-4 py-4">
                        <div className="flex items-center gap-3">
                          <DoctorAvatar name={doc.doctor_name} src={doc.profile_picture} />
                          <div>
                            <p className="font-semibold" style={{ color: Colors.textDark }}>
                              Dr. {doc.doctor_name}
                            </p>
                            {doc.specialization && (
                              <p className="text-xs text-slate-500"><Specializations value={doc.specialization} /></p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 font-medium text-slate-700">
                        {doc.pending_count} consult{doc.pending_count === 1 ? "" : "s"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {formatMoney(doc.gross_amount, doc.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {formatMoney(doc.withholding_tax, doc.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 font-semibold text-emerald-700">
                        {formatMoney(doc.total_owed, doc.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4">
                        {doc.payout_method ? (
                          <span className="inline-block rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                            {doc.payout_method}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Not configured</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => setPayoutTargetDoctor(doc)}
                          className="rounded-full bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 active:scale-95 cursor-pointer"
                        >
                          Payout
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-sm" style={{ color: Colors.textMute }}>
                      No doctors to be payed out right now.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <TablePagination
            current={safePayoutPage}
            totalPages={totalPayoutPages}
            count={owedDoctors.length}
            rangeStart={payoutRangeStart}
            rangeEnd={payoutRangeEnd}
            onPageChange={setPayoutPage}
          />
        </div>

        {/* Section 3: Platform Payment Transfer Fee Logs */}
        <div data-guide="admin-fee-logs" className="mt-10">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
                Payment Transaction Logs
              </h2>
              <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
                Every patient payment split into the doctor's share, taxes, the gateway's transfer fee and what Talk2Doc keeps.
              </p>
            </div>
          </div>

          {/* Search and Filters */}
          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64 md:w-72">
              <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search details…"
                className="w-full rounded-full border bg-white py-2 pl-9 pr-4 text-xs text-slate-800 placeholder-slate-400 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                style={{ borderColor: Colors.cardBorder }}
              />
            </div>

            <div className="w-full sm:w-auto">
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full sm:w-44 rounded-full border bg-white px-4 py-2 text-xs outline-none text-slate-700 focus:border-blue-500 cursor-pointer"
                style={{ borderColor: Colors.cardBorder }}
              >
                <option value="all">All Status</option>
                <option value="paid">Paid</option>
                <option value="refunded">Refunded</option>
              </select>
            </div>
          </div>

          {/* Table Card */}
          <div className="mt-5 overflow-x-auto rounded-2xl bg-white shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
            <table className="w-full min-w-[1280px] text-left text-sm">
              <thead>
                <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Patient</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Date &amp; time</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Payment method</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Total paid</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Consultation</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Platform fee</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>VAT</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Transfer fee</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Withholding</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Doctor net</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Talk2Doc net</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Doctor</th>
                  <th className="whitespace-nowrap px-4 py-3.5 font-medium" style={{ color: Colors.textMute }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {logsLoading ? (
                  <tr>
                    <td colSpan={13} className="py-12 text-center text-sm" style={{ color: Colors.textMute }}>
                      Loading payment logs…
                    </td>
                  </tr>
                ) : logsError ? (
                  <tr>
                    <td colSpan={13} className="py-12 text-center text-sm" style={{ color: Colors.danger }}>
                      {logsError}
                    </td>
                  </tr>
                ) : filteredLogs.length ? (
                  pagedLogs.map((log) => (
                    <tr key={log.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }} className="transition hover:bg-slate-50/60">
                      <td className="whitespace-nowrap px-4 py-4">
                        <p className="font-semibold" style={{ color: Colors.textDark }}>{log.patient_name}</p>
                        <p className="mt-0.5 text-xs" style={{ color: Colors.textMute }}>Appt #{log.appointment_id}</p>
                      </td>
                      <td className="px-4 py-4" style={{ color: Colors.textDark }}>
                        <DateTimeCell iso={log.paid_at} />
                      </td>
                      <td className="px-4 py-4" style={{ color: Colors.textDark }}>
                        {log.payment_method}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 font-medium" style={{ color: Colors.textDark }}>
                        {formatMoney(log.amount, log.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {formatMoney(log.consultation_amount, log.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {formatMoney(log.platform_fee, log.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {formatMoney(log.tax_amount, log.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 font-semibold text-amber-700">
                        {formatMoney(log.transfer_fee, log.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {formatMoney(log.withholding_tax, log.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {formatMoney(log.doctor_net, log.currency)}
                      </td>
                      <td
                        className="whitespace-nowrap px-4 py-4 font-semibold"
                        style={{ color: Number(log.talk2doc_net) < 0 ? Colors.danger : "#047857" }}
                        title={Number(log.refunded_amount) ? `Refunded ${formatMoney(log.refunded_amount, log.currency)}` : undefined}
                      >
                        {formatMoney(log.talk2doc_net, log.currency)}
                      </td>
                      <td className="px-4 py-4" style={{ color: Colors.textDark }}>
                        Dr. {log.doctor_name}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4">
                        <span
                          className="rounded-full px-2.5 py-1 text-xs font-semibold capitalize"
                          style={
                            log.status === "paid"
                              ? { background: "#dcfce7", color: "#16a34a" }
                              : { background: "#f3e8ff", color: "#7e22ce" }
                          }
                        >
                          {log.status === "paid" ? "Paid" : log.status === "refunded" ? "Refunded" : log.status}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={13} className="py-12 text-center text-sm" style={{ color: Colors.textMute }}>
                      No payment logs found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <TablePagination
            current={safePage}
            totalPages={totalPages}
            count={filteredLogs.length}
            rangeStart={rangeStart}
            rangeEnd={rangeEnd}
            onPageChange={setPage}
          />
        </div>
      </main>

      {selectedDoctorId && (
        <DoctorEarningsModal
          key={selectedDoctorId}
          doctorId={selectedDoctorId}
          onClose={() => setSelectedDoctorId(null)}
        />
      )}

      {payoutTargetDoctor && (
        <ConfirmPayoutModal
          key={payoutTargetDoctor.doctor_id}
          doctor={payoutTargetDoctor}
          onClose={() => setPayoutTargetDoctor(null)}
          onConfirmed={handlePayoutConfirmed}
        />
      )}
    </div>
  );
}

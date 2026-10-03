import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  X,
  Wallet,
  CreditCard,
  Landmark,
  Receipt,
  Banknote,
  Clock,
  User,
  Search,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  RotateCcw,
} from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import {
  getOverallEarnings,
  getDoctorEarningsSummary,
  getDoctorEarnings,
  getDoctorPayoutDetails,
  getTransactionFeeLogs,
} from "../api/paymentHandler";
import { resolveMediaUrl } from "../api/axios";
import AdminHeader from "../components/AdminHeader";

// Same palette as StaffSettings.jsx, kept local since this page no longer
// lives inside the Settings tab layout.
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

const LOGS_PAGE_SIZE = 8;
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
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
        style={{ background: avatarColor(name), color: "#374151" }}
      >
        {nicknNames(name)}
      </span>
    );
  }
  return <img src={resolveMediaUrl(src)} alt={name} onError={() => setErrored(true)} className="h-11 w-11 shrink-0 rounded-full object-cover" />;
}

function formatMoney(amount, currency = "PHP") {
  const symbol = currency === "PHP" ? "₱" : `${currency} `;
  return `${symbol}${Number(amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDateTime(dt) {
  if (!dt) return "—";
  try {
    const d = new Date(dt);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "—";
  }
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
      {subtext && <p className="mt-1 text-[11px] text-slate-400">{subtext}</p>}
    </div>
  );
}

function FeeStatusBadge({ status }) {
  if (status === "paid") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200/70">
        <CheckCircle2 size={12} className="shrink-0" /> Paid
      </span>
    );
  }
  if (status === "refunded") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2.5 py-0.5 text-xs font-semibold text-purple-700 border border-purple-200/70">
        <RotateCcw size={12} className="shrink-0" /> Refunded
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
      {status}
    </span>
  );
}

const EARNING_STATUS_LABELS = { pending: "Pending Payout", paid: "Paid Out", void: "Void" };
const EARNING_STATUS_STYLES = {
  pending: { background: "#fef3c7", color: "#b45309" },
  paid: { background: "#dcfce7", color: "#16a34a" },
  void: { background: "#fee2e2", color: Colors.danger },
};

function DoctorEarningsModal({ doctorId, onClose }) {
  const [detail, setDetail] = useState(null);
  const [earnings, setEarnings] = useState([]);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
        setEarnings(earningsData);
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

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
      <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <DoctorAvatar name={detail?.doctor_name} src={detail?.profile_picture} />
            <div>
              <p className="text-sm font-bold" style={{ color: Colors.textDark }}>
                {detail ? `Dr. ${detail.doctor_name}` : "Loading…"}
              </p>
              <p className="text-xs" style={{ color: Colors.textMute }}>{detail?.specialization || ""}</p>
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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <EarningsStatTile label="Total Earned" value={formatMoney(detail.total_earned, detail.currency)} accent={Colors.blue} />
              <EarningsStatTile label="Pending Payout" value={formatMoney(detail.pending_payout, detail.currency)} accent="#b45309" />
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
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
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
            <div className="mt-3 overflow-x-auto rounded-xl border" style={{ borderColor: Colors.cardBorder }}>
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead>
                  <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                    <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Date</th>
                    <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Amount</th>
                    <th className="px-4 py-2.5 font-medium" style={{ color: Colors.textMute }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {earnings.length ? (
                    earnings.map((e) => (
                      <tr key={e.id} style={{ borderTop: `1px solid ${Colors.cardBorder}` }}>
                        <td className="whitespace-nowrap px-4 py-2.5" style={{ color: Colors.textDark }}>
                          {new Date(e.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                        </td>
                        <td className="px-4 py-2.5 font-semibold" style={{ color: Colors.textDark }}>{formatMoney(e.gross_amount ?? e.amount ?? e.net_amount, e.currency)}</td>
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
                      <td colSpan={3} className="py-8 text-center text-sm" style={{ color: Colors.textMute }}>
                        No completed consultations yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function AdminEarnings() {
  useRoleGuard(["staff"], "/admin-login");
  const navigate = useNavigate();

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedDoctorId, setSelectedDoctorId] = useState(null);

  // Platform Fee Logs State
  const [feeSummary, setFeeSummary] = useState(null);
  const [logsLoading, setLogsLoading] = useState(true);
  const [logsError, setLogsError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLogsLoading(true);
    setError("");
    setLogsError("");

    getOverallEarnings()
      .then((data) => {
        if (active) setRows(data);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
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

  const grandTotal = rows.reduce((sum, r) => sum + Number(r.total_earned || 0), 0);
  const currency = rows[0]?.currency || feeSummary?.currency || "PHP";

  // Filtered Fee Logs
  const allLogs = feeSummary?.logs || [];
  const filteredLogs = useMemo(() => {
    return allLogs.filter((log) => {
      const matchSearch =
        !searchQuery.trim() ||
        log.patient_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        log.doctor_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(log.appointment_id).includes(searchQuery);

      const matchStatus = statusFilter === "all" || log.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [allLogs, searchQuery, statusFilter]);

  // Paginated logs
  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / LOGS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * LOGS_PAGE_SIZE;
  const pagedLogs = filteredLogs.slice(pageStart, pageStart + LOGS_PAGE_SIZE);
  const rangeStart = filteredLogs.length ? pageStart + 1 : 0;
  const rangeEnd = Math.min(pageStart + LOGS_PAGE_SIZE, filteredLogs.length);

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <AdminHeader active="earnings" />

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <button type="button" onClick={() => navigate(-1)} className="mb-4 text-sm text-slate-500 transition hover:text-slate-700">
          ← Back
        </button>

        <h1 className="text-xl font-bold sm:text-2xl">Overall Earnings & Platform Fees</h1>
        <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
          Earnings gained by every verified doctor as soon as a patient's payment succeeds. Unpaid or failed payments never
          count. Review total platform earnings, doctor disbursements, and the payment rail transfer fees absorbed by Talk2Doc.
        </p>

        {/* Top Summary Cards */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <EarningsStatTile
            label="Total Platform Earnings (undeducted)"
            value={formatMoney(grandTotal, currency)}
            accent={Colors.blue}
            subtext="100% credited to doctors without deductions"
            icon={Banknote}
          />
          <EarningsStatTile
            label="Platform Payment Transfer Fees"
            value={formatMoney(feeSummary?.total_transfer_fees || 0, currency)}
            accent={Colors.amber}
            subtext="1.50% PayMongo rail fee absorbed by platform"
            icon={CreditCard}
          />
          <EarningsStatTile
            label="Total Paid Transfers"
            value={`${feeSummary?.transaction_count || 0} Transfers`}
            accent={Colors.green}
            subtext="Successful payments with absorbed fees"
            icon={Receipt}
          />
        </div>

        {/* Section 1: Doctor Earnings Breakdown */}
        <div className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
              Doctor Earnings Breakdown
            </h2>
            <span className="text-xs text-slate-500">
              {rows.length} verified doctor{rows.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="overflow-hidden rounded-2xl border bg-white shadow-xs" style={{ borderColor: Colors.cardBorder }}>
            {loading ? (
              <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>Loading doctors…</p>
            ) : error ? (
              <p className="py-10 text-center text-sm" style={{ color: Colors.danger }}>{error}</p>
            ) : rows.length ? (
              <div className="divide-y" style={{ borderColor: Colors.cardBorder }}>
                {rows.map((r) => (
                  <button
                    key={r.doctor_id}
                    type="button"
                    onClick={() => setSelectedDoctorId(r.doctor_id)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50 sm:px-5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <DoctorAvatar name={r.doctor_name} src={r.profile_picture} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold" style={{ color: Colors.textDark }}>Dr. {r.doctor_name}</p>
                        <p className="truncate text-xs" style={{ color: Colors.textMute }}>{r.specialization || "General Medicine"}</p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-bold" style={{ color: Colors.textDark }}>{formatMoney(r.total_earned, r.currency)}</p>
                      <p className="text-xs" style={{ color: Colors.textMute }}>{r.appointment_count} consult{r.appointment_count === 1 ? "" : "s"}</p>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>No verified doctors yet.</p>
            )}
          </div>
        </div>

        {/* Section 2: Platform Payment Transfer Fee Logs */}
        <div className="mt-10">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>
                  Platform Payment Transfer Fee Logs
                </h2>
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 border border-amber-200">
                  1.50% absorbed
                </span>
              </div>
              <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
                Real-time log of every patient transfer and the payment gateway fees paid by the platform.
              </p>
            </div>

            {/* Search and Filters */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search patient, doctor..."
                  className="rounded-xl border bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  style={{ borderColor: Colors.cardBorder }}
                />
              </div>

              <div className="flex rounded-xl border bg-white p-0.5 text-xs" style={{ borderColor: Colors.cardBorder }}>
                {["all", "paid", "refunded"].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setStatusFilter(s);
                      setPage(1);
                    }}
                    className={`rounded-lg px-2.5 py-1 font-medium capitalize transition ${
                      statusFilter === s
                        ? "bg-slate-900 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Table Card */}
          <div className="overflow-hidden rounded-2xl border bg-white shadow-xs" style={{ borderColor: Colors.cardBorder }}>
            {logsLoading ? (
              <p className="py-12 text-center text-sm" style={{ color: Colors.textMute }}>
                Loading transfer fee logs…
              </p>
            ) : logsError ? (
              <p className="py-12 text-center text-sm" style={{ color: Colors.danger }}>
                {logsError}
              </p>
            ) : filteredLogs.length ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left text-sm">
                    <thead>
                      <tr className="bg-slate-50/80 text-xs font-semibold uppercase tracking-wider" style={{ borderBottom: `1px solid ${Colors.cardBorder}`, color: Colors.textMute }}>
                        <th className="px-5 py-3">Patient</th>
                        <th className="px-5 py-3">Time of Transfer</th>
                        <th className="px-5 py-3">Payment Method</th>
                        <th className="px-5 py-3">Consultation Fee</th>
                        <th className="px-5 py-3">Platform Transfer Fee</th>
                        <th className="px-5 py-3">Doctor</th>
                        <th className="px-5 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: Colors.cardBorder }}>
                      {pagedLogs.map((log) => (
                        <tr key={log.id} className="transition hover:bg-slate-50/60">
                          {/* Patient */}
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                                <User size={13} />
                              </div>
                              <div>
                                <p className="font-semibold" style={{ color: Colors.textDark }}>
                                  {log.patient_name}
                                </p>
                                <p className="text-[11px] text-slate-400">
                                  Appt #{log.appointment_id}
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* Time of Transfer */}
                          <td className="whitespace-nowrap px-5 py-3.5 text-xs text-slate-600">
                            <div className="flex items-center gap-1.5">
                              <Clock size={13} className="shrink-0 text-slate-400" />
                              <span>{formatDateTime(log.paid_at)}</span>
                            </div>
                          </td>

                          {/* Payment Method */}
                          <td className="whitespace-nowrap px-5 py-3.5">
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
                              <CreditCard size={12} className="text-slate-500" />
                              {log.payment_method}
                            </span>
                          </td>

                          {/* Consultation Fee */}
                          <td className="whitespace-nowrap px-5 py-3.5 font-semibold text-slate-800">
                            {formatMoney(log.amount, log.currency)}
                          </td>

                          {/* Platform Transfer Fee */}
                          <td className="whitespace-nowrap px-5 py-3.5">
                            <div className="flex items-baseline gap-1.5">
                              <span className="font-bold text-amber-800">
                                {formatMoney(log.transfer_fee, log.currency)}
                              </span>
                              <span className="rounded bg-amber-50 px-1.5 py-0.2 text-[10px] font-semibold text-amber-700 border border-amber-200/80">
                                1.5%
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-400">absorbed by Talk2Doc</span>
                          </td>

                          {/* Doctor */}
                          <td className="whitespace-nowrap px-5 py-3.5 text-xs font-medium text-slate-700">
                            Dr. {log.doctor_name}
                          </td>

                          {/* Status */}
                          <td className="whitespace-nowrap px-5 py-3.5">
                            <FeeStatusBadge status={log.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Table Footer with Pagination */}
                <div
                  className="flex flex-col items-center justify-between gap-3 px-5 py-3 text-xs sm:flex-row"
                  style={{ borderTop: `1px solid ${Colors.cardBorder}`, color: Colors.textMute }}
                >
                  <span>
                    Showing {rangeStart}–{rangeEnd} of {filteredLogs.length} transaction log{filteredLogs.length === 1 ? "" : "s"}
                  </span>
                  {totalPages > 1 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={safePage === 1}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border bg-white transition hover:bg-slate-50 disabled:opacity-40"
                        style={{ borderColor: Colors.cardBorder }}
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <span className="px-2 font-medium">
                        Page {safePage} of {totalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        disabled={safePage === totalPages}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border bg-white transition hover:bg-slate-50 disabled:opacity-40"
                        style={{ borderColor: Colors.cardBorder }}
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="py-12 text-center">
                <Receipt size={28} className="mx-auto mb-2 text-slate-300" />
                <p className="text-sm font-semibold text-slate-700">No transfer fee logs found</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {searchQuery || statusFilter !== "all"
                    ? "Try adjusting your search query or filter."
                    : "No successful payment transactions have been recorded yet."}
                </p>
              </div>
            )}
          </div>
        </div>
      </main>

      {selectedDoctorId && <DoctorEarningsModal doctorId={selectedDoctorId} onClose={() => setSelectedDoctorId(null)} />}
    </div>
  );
}

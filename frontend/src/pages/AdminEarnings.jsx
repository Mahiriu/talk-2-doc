import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { X, Wallet, CreditCard, Landmark } from "lucide-react";

import { useRoleGuard } from "../hooks/useRoleGuard";
import {
  getOverallEarnings,
  getDoctorEarningsSummary,
  getDoctorEarnings,
  getDoctorPayoutDetails,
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
};

// --------------------------------------------------------------------------
// Overall Earnings — every verified doctor's earnings (GET
// /payments/payouts/overall), so staff can see at a glance who's earned
// what from patients' successful payments. Clicking a doctor opens a modal
// that re-fetches that one doctor's totals (GET
// /payments/doctors/{id}/earnings-summary) plus their individual earning
// rows (GET /payments/doctors/{id}/earnings) fresh, rather than reusing the
// list row, so the detail is never stale relative to what's actually in the
// database.
// --------------------------------------------------------------------------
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

function EarningsStatTile({ label, value, accent }) {
  return (
    <div className="rounded-xl border bg-white p-4" style={{ borderColor: Colors.cardBorder }}>
      <p className="text-xs font-medium" style={{ color: Colors.textMute }}>{label}</p>
      <p className="mt-1 text-lg font-bold sm:text-xl" style={{ color: accent || Colors.textDark }}>{value}</p>
    </div>
  );
}

const EARNING_STATUS_LABELS = { pending: "Pending Payout", paid: "Paid Out", void: "Void" };
const EARNING_STATUS_STYLES = {
  pending: { background: "#fef3c7", color: "#b45309" },
  paid: { background: "#dcfce7", color: "#16a34a" },
  void: { background: "#fee2e2", color: Colors.danger },
};

const METHOD_ICONS = { gcash: Wallet, maya: CreditCard, bank: Landmark };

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

  useEffect(() => {
    let active = true;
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
    return () => {
      active = false;
    };
  }, []);

  const grandTotal = rows.reduce((sum, r) => sum + Number(r.total_earned || 0), 0);
  const currency = rows[0]?.currency || "PHP";

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <AdminHeader active="earnings" />

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <button type="button" onClick={() => navigate(-1)} className="mb-4 text-sm text-slate-500 transition hover:text-slate-700">
          ← Back
        </button>

        <h1 className="text-xl font-bold sm:text-2xl">Overall Earnings</h1>
        <p className="mt-0.5 text-xs sm:text-sm" style={{ color: Colors.textMute }}>
          Earnings gained by every verified doctor as soon as a patient's payment succeeds. Unpaid or failed payments never
          count. Click a doctor to see their specific breakdown.
        </p>

        <div className="mt-4">
          <EarningsStatTile label="Total Platform Earnings" value={formatMoney(grandTotal, currency)} accent={Colors.blue} />
        </div>

        <div className="mt-5 overflow-hidden rounded-2xl border bg-white" style={{ borderColor: Colors.cardBorder }}>
          {loading ? (
            <p className="py-10 text-center text-sm" style={{ color: Colors.textMute }}>Loading…</p>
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
      </main>

      {selectedDoctorId && <DoctorEarningsModal doctorId={selectedDoctorId} onClose={() => setSelectedDoctorId(null)} />}
    </div>
  );
}

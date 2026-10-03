import { Banknote } from "lucide-react";

const Colors = {
  danger: "#dc2626",
  textMute: "#5c6166",
};

function formatFee(amount, currency) {
  if (amount == null) return "—";
  const n = Number(amount).toLocaleString();
  return currency === "PHP" ? `₱${n}` : `${currency} ${n}`;
}

// The refund-specific half of the cancel form: shown whenever the
// appointment being cancelled was already paid, so cancelling and
// requesting its refund happen in one submit. Reused wherever a patient
// cancels a paid appointment against a specific doctor.
export default function RefundRequestFields({ fee, currency, doctorName, value, onChange }) {
  return (
    <div className="mt-3 border-t border-slate-200 pt-3">
      <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 shadow-sm">
        <Banknote size={15} className="shrink-0 text-emerald-600" />
        <span>
          You'll be requesting a refund of <span className="font-semibold text-slate-900">{formatFee(fee, currency)}</span>
          {doctorName ? <> from <span className="font-semibold text-slate-900">{doctorName}</span></> : ""}.
        </span>
      </div>
      <label className="mt-2.5 block text-xs font-medium text-slate-700">
        Reason for refund request
      </label>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        rows={2}
        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
        placeholder="e.g. No longer able to attend, requesting money back"
      />
    </div>
  );
}

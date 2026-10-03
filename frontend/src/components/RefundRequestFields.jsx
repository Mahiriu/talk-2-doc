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
  const numFee = Number(fee || 0);
  const transferFee = (numFee * 0.015).toFixed(2);
  const netRefund = (numFee - Number(transferFee)).toFixed(2);

  return (
    <div className="mt-3 border-t border-slate-200 pt-3">
      <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-xs space-y-2">
        <div className="flex items-center gap-2">
          <Banknote size={15} className="shrink-0 text-emerald-600" />
          <span className="font-semibold text-slate-800">
            Refund Summary {doctorName ? `(Dr. ${doctorName})` : ""}
          </span>
        </div>

        <div className="space-y-1 pt-1 text-slate-600">
          <div className="flex justify-between">
            <span>Consultation Fee:</span>
            <span className="font-medium text-slate-800">{formatFee(fee, currency)}</span>
          </div>
          <div className="flex justify-between text-slate-500">
            <span>Estimated transfer fee (1.5%):</span>
            <span>-₱{Number(transferFee).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between border-t border-slate-100 pt-1 font-semibold text-slate-800">
            <span>Estimated Net Refund:</span>
            <span className="text-emerald-700">₱{Number(netRefund).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
        </div>

        <p className="text-[11px] text-amber-800 bg-amber-50 rounded px-2.5 py-1.5 leading-snug border border-amber-200/70">
          Note: Transfers across refund processes may include a 1.5% payment rail processing fee upon disbursement.
        </p>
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

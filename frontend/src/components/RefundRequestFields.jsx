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
    <div className="mt-3 border-t pt-3" style={{ borderColor: "#fecaca" }}>
      <div
        className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium"
        style={{ background: "#fff", color: Colors.textMute }}
      >
        <Banknote size={14} style={{ color: Colors.danger }} />
        You'll be requesting a refund of {formatFee(fee, currency)}
        {doctorName ? ` from ${doctorName}` : ""}.
      </div>
      <label className="mt-2 block text-xs font-medium" style={{ color: Colors.danger }}>
        Reason for refund request
      </label>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        rows={2}
        className="mt-1 w-full rounded-lg border border-red-200 px-2.5 py-1.5 text-sm"
        placeholder="e.g. No longer able to attend, requesting money back"
      />
    </div>
  );
}

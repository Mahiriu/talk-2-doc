const Colors = {
  greenTint: "#dcfce7",
  green: "#16a34a",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  dangerBg: "#fee2e2",
  danger: "#dc2626",
};

function refundStatusMeta(status) {
  switch (status) {
    case "approved":
    case "refunded":
      return { label: "Refunded", bg: Colors.greenTint, color: Colors.green };
    case "rejected":
      return { label: "Refund Declined", bg: Colors.dangerBg, color: Colors.danger };
    default:
      return { label: "Refund Pending", bg: Colors.amberBg, color: Colors.amberText };
  }
}

// Small status pill for a refund request, reused on the patient/doctor
// appointment card and on the staff refund list/detail pages. Renders
// nothing when there's no refund request for the appointment yet.
export default function RefundStatusBadge({ status }) {
  if (!status) return null;
  const { label, bg, color } = refundStatusMeta(status);
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
      style={{ background: bg, color }}
    >
      {label}
    </span>
  );
}

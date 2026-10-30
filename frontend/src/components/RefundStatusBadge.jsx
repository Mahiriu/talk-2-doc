const Colors = {
  greenTint: "#dcfce7",
  green: "#15803d",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  blueTint: "#dbeafe",
  blue: "#1d4ed8",
  dangerBg: "#fee2e2",
  danger: "#b91c1c",
};

// `status` is the review decision (pending/approved/rejected); `disbursement`
// is where the money is (not_started/processing/awaiting_claim/refunded/
// failed). An approved refund only reads "Refunded" once the money has
// actually gone back. `staff` shows the admin wording for a failed transfer.
function refundStatusMeta(status, disbursement, staff) {
  if (status === "rejected") return { label: "Declined", bg: Colors.dangerBg, color: Colors.danger };
  if (status === "pending" || !status) return { label: "In Review", bg: Colors.amberBg, color: Colors.amberText };
  switch (disbursement) {
    case "refunded":
      return { label: "Refunded", bg: Colors.greenTint, color: Colors.green };
    case "awaiting_claim":
      return { label: "Ready to Claim", bg: Colors.blueTint, color: Colors.blue };
    case "failed":
      return staff
        ? { label: "Needs\nManual Transfer", bg: Colors.dangerBg, color: Colors.danger }
        : { label: "Processing", bg: Colors.amberBg, color: Colors.amberText };
    case "processing":
    case "not_started":
      return { label: "Processing", bg: Colors.amberBg, color: Colors.amberText };
    default:
      // Older rows without money tracking.
      return { label: "Approved", bg: Colors.greenTint, color: Colors.green };
  }
}

// Small status pill for a refund request, reused on the patient/doctor
// appointment card and on the staff refund list/detail pages. Renders
// nothing when there's no refund request for the appointment yet.
export default function RefundStatusBadge({ status, disbursement, staff = false }) {
  if (!status) return null;
  const { label, bg, color } = refundStatusMeta(status, disbursement, staff);
  return (
    <span
      className="inline-flex items-center whitespace-pre rounded-md px-2.5 py-1 text-center text-xs font-semibold"
      style={{ background: bg, color }}
    >
      {label}
    </span>
  );
}

// The money lines shown at checkout and on receipts, built from either a
// fee quote (GET /payments/fee-quote) or invoice data (GET .../invoice).
// Mirrors invoice_fee_lines() in backend/payments/invoice_service.py: every
// fee and the tax line always appear — at ₱0.00 while their rate hasn't been
// set — so the layout is final before the BIR values are known.

const PAID_BY_NOTE = {
  doctor: "deducted from the doctor's fee",
  platform: "absorbed by Talk2Doc",
};

const TAX_BASE_LABELS = {
  none: "not applied",
  platform_fee: "platform fee",
  consultation: "consultation fee",
  subtotal: "consultation fee + fees",
};

const num = (value) => Number(value ?? 0);

export function rateLabel(rate) {
  if (rate === null || rate === undefined || rate === "") return "rate not set";
  return `${Number(rate)}%`;
}

export function buildFeeLines(data) {
  if (!data) return [];
  const consultation = num(data.consultation_fee ?? data.consultation_amount);
  const lines = [{ key: "consultation", label: "Consultation Fee", amount: consultation }];

  for (const [key, name] of [["platform_fee", "Platform Fee"], ["transfer_fee", "Transfer Fee"]]) {
    const paidBy = data[`${key}_paid_by`];
    let amount = num(data[`${key}_amount`]);
    let label = `${name} (${rateLabel(data[`${key}_rate`])})`;
    if (paidBy !== "patient") {
      // Shown for transparency, but not part of what the patient pays.
      if (amount && PAID_BY_NOTE[paidBy]) label += `, ${PAID_BY_NOTE[paidBy]}`;
      amount = 0;
    }
    lines.push({ key, label, amount });
  }

  const base = data.tax_base || "none";
  let taxLabel = `Tax (${rateLabel(data.tax_rate)} of ₱${num(data.tax_base_amount).toFixed(2)}`;
  taxLabel += base !== "none" ? `, ${TAX_BASE_LABELS[base] ?? base})` : ")";
  if (data.tax_pricing === "inclusive") taxLabel += ", included";
  lines.push({ key: "tax", label: taxLabel, amount: num(data.tax_amount) });
  return lines;
}

export function formatPesoAmount(value) {
  return `₱${num(value).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

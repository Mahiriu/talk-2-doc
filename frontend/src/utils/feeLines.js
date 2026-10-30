// The money lines shown at checkout and on receipts, built from either a
// fee quote (GET /payments/fee-quote) or invoice data (GET .../invoice).
// Mirrors invoice_fee_lines() in backend/payments/invoice_service.py: every
// fee and the tax line always appear — at ₱0.00 while their rate hasn't been
// set — so the layout is final before the BIR values are known.

const PAID_BY_NOTE = {
  doctor: "deducted from the doctor's fee",
};

const TAX_BASE_LABELS = {
  none: "not applied",
  platform_fee: "platform fee",
  consultation: "consultation fee",
  subtotal: "consultation fee + fees",
};

const num = (value) => Number(value ?? 0);

const hasRate = (rate) => rate !== null && rate !== undefined && rate !== "";

export function rateLabel(rate) {
  if (!hasRate(rate)) return "rate not set";
  return `${Number(rate)}%`;
}

export function buildFeeLines(data) {
  if (!data) return [];
  const consultation = num(data.consultation_fee ?? data.consultation_amount);
  const lines = [{ key: "consultation", label: "Consultation Fee", amount: consultation }];

  for (const [key, name] of [["transfer_fee", "Transfer Fee"], ["platform_fee", "Platform Fee"]]) {
    const paidBy = data[`${key}_paid_by`];
    let amount = num(data[`${key}_amount`]);
    // The platform covering a fee costs the patient nothing, so it's free to them.
    const isFree = paidBy === "platform" && hasRate(data[`${key}_rate`]);
    let label = isFree ? `${name} (Free)` : `${name} (${rateLabel(data[`${key}_rate`])})`;
    if (paidBy !== "patient") {
      // Shown for transparency, but not part of what the patient pays.
      if (amount && PAID_BY_NOTE[paidBy]) label += `, ${PAID_BY_NOTE[paidBy]}`;
      amount = 0;
    }
    lines.push({ key, label, amount });
  }

  const base = data.tax_base || "none";
  if (data.tax_pricing === "inclusive" && base !== "none" && hasRate(data.tax_rate)) {
    // Already inside the fee above, so it's set in under it (`sub`) rather
    // than reading as another charge.
    lines.push({ key: "tax", label: `Includes VAT (${rateLabel(data.tax_rate)})`, amount: num(data.tax_amount), sub: true });
    return lines;
  }
  let taxLabel = `Tax (${rateLabel(data.tax_rate)} of ₱${num(data.tax_base_amount).toFixed(2)}`;
  taxLabel += base !== "none" ? `, ${TAX_BASE_LABELS[base] ?? base})` : ")";
  lines.push({ key: "tax", label: taxLabel, amount: num(data.tax_amount) });
  return lines;
}

// The receipt's tax breakdown under the total; the three add up to the total
// paid. Mirrors invoice_tax_lines() in backend/payments/invoice_service.py.
export function buildTaxLines(invoice) {
  if (!invoice) return [];
  return [
    { key: "vat_exempt", label: "VAT-exempt sales", amount: num(invoice.vat_exempt_sales) },
    { key: "vatable", label: "VATable sales", amount: num(invoice.vatable_sales) },
    { key: "vat", label: `VAT (${rateLabel(invoice.tax_rate)})`, amount: num(invoice.tax_amount) },
  ];
}

export function formatPesoAmount(value) {
  return `₱${num(value).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

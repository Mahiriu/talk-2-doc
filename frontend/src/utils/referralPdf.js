// A downloadable referral form, in the same Talk2Doc style as the lab request
// and prescription PDFs: logo letterhead, green section tags, light-grey
// bordered tables. Built client-side from the referral the API returns
// (GET /me/referrals), which already carries the referring doctor, the
// patient's details and the visit record's signature.
import { jsPDF } from "jspdf";
import { resolveMediaUrl } from "../api/axios";
import Logo from "../assets/logo.png";
import { REFERRAL_CATEGORIES, REFERRAL_REASONS } from "../constants/referrals";
import { loadImageAsDataUrl, loadLogoDataUrl, savePdf } from "./emrPdf";

const C = {
  green: [22, 163, 74],
  teal: [13, 148, 136],
  text: [31, 39, 49],
  mute: [92, 97, 102],
  border: [230, 233, 236],
  line: [203, 213, 225],
  field: [247, 249, 251],
  redBg: [254, 226, 226],
  red: [220, 38, 38],
  white: [255, 255, 255],
};

// The PDF font has no subscript or degree glyphs.
const VITALS = [
  ["bp", "BP", "mmHg"],
  ["hr", "HR", "bpm"],
  ["rr", "RR", "/min"],
  ["o2", "O2 sat", "%"],
  ["temp", "Temp", "C"],
  ["weight", "Weight", "kg"],
];

function formatDate(value) {
  if (!value) return "—";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function formatDateTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export async function downloadReferralPdf(ref) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const m = 40;
  const cw = W - m * 2;
  const footerY = H - 30;
  let y = m;
  let page = 1;

  const footer = () => {
    doc.setDrawColor(...C.border).setLineWidth(0.75);
    doc.line(m, footerY - 12, W - m, footerY - 12);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...C.mute);
    doc.text(`Talk2Doc · Referral ${ref.reference} · Generated ${formatDate(new Date().toISOString())}`, m, footerY);
    doc.text(`Page ${page}`, W - m, footerY, { align: "right" });
  };
  const newPage = () => {
    footer();
    doc.addPage();
    page += 1;
    y = m;
  };
  const ensure = (needed) => {
    if (y + needed > footerY - 16) newPage();
  };
  const heading = (title, room = 0) => {
    ensure(26 + room);
    doc.setFillColor(...C.green);
    doc.roundedRect(m, y - 7, 3, 10, 1, 1, "F");
    doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(...C.text);
    doc.text(title.toUpperCase(), m + 8, y);
    y += 6;
    doc.setDrawColor(...C.green).setLineWidth(1.4);
    doc.line(m, y, m + 26, y);
    y += 10;
  };

  // A bordered table of label | value rows, two pairs per row where they fit
  // (`pairs` of [label, value]; a pair marked `wide` takes the whole row).
  const pad = 8;
  const labelW = 108;
  const table = (pairs) => {
    const rows = [];
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i];
      if (p.wide || !pairs[i + 1] || pairs[i + 1].wide) rows.push([p]);
      else rows.push([p, pairs[++i]]);
    }
    rows.forEach((cells) => {
      const cellW = cw / cells.length;
      doc.setFont("helvetica", "normal").setFontSize(9.5);
      const wrapped = cells.map((c) => doc.splitTextToSize(String(c.value || "—"), cellW - labelW - pad * 2));
      doc.setFont("helvetica", "bold").setFontSize(7.5);
      const labels = cells.map((c) => doc.splitTextToSize(c.label.toUpperCase(), labelW - pad * 2));
      const h = Math.max(20, ...wrapped.map((l) => l.length * 11.5 + 9), ...labels.map((l) => l.length * 9 + 12));
      ensure(h);
      cells.forEach((c, i) => {
        const x = m + i * cellW;
        doc.setFillColor(...C.field).setDrawColor(...C.line).setLineWidth(0.75);
        doc.rect(x, y, labelW, h, "FD");
        doc.rect(x + labelW, y, cellW - labelW, h);
        doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...C.mute);
        doc.text(labels[i], x + pad, y + 13, { lineHeightFactor: 1.2 });
        doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(...C.text);
        doc.text(wrapped[i], x + labelW + pad, y + 13.5, { lineHeightFactor: 1.21 });
      });
      y += h;
    });
    y += 14;
  };

  const tickBox = (x, top, on) => {
    doc.setLineWidth(0.9);
    if (on) {
      doc.setDrawColor(...C.teal).setFillColor(...C.teal);
      doc.roundedRect(x, top, 10, 10, 1.5, 1.5, "FD");
      doc.setDrawColor(...C.white).setLineWidth(1.5);
      doc.line(x + 2.3, top + 5.2, x + 4.3, top + 7.4);
      doc.line(x + 4.3, top + 7.4, x + 8, top + 2.6);
    } else {
      doc.setDrawColor(...C.mute);
      doc.roundedRect(x, top, 10, 10, 1.5, 1.5);
    }
  };
  // A row of options with ticked boxes, e.g. the category or the reasons.
  const checkRow = (label, options, chosen) => {
    const h = 22;
    ensure(h);
    doc.setFillColor(...C.field).setDrawColor(...C.line).setLineWidth(0.75);
    doc.rect(m, y, labelW, h, "FD");
    doc.rect(m + labelW, y, cw - labelW, h);
    doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...C.mute);
    doc.text(label.toUpperCase(), m + pad, y + 14);
    let x = m + labelW + pad;
    options.forEach((o) => {
      const on = chosen.includes(o.code);
      tickBox(x, y + 6, on);
      doc.setFont("helvetica", on ? "bold" : "normal").setFontSize(9.5).setTextColor(...(on ? C.text : C.mute));
      doc.text(o.label, x + 15, y + 14.5);
      x += 15 + doc.getTextWidth(o.label) + 16;
    });
    y += h;
  };

  // ---- Letterhead
  doc.setFillColor(...C.green);
  doc.rect(0, 0, W, 5, "F");
  y = m + 4;
  try {
    const logo = await loadLogoDataUrl(Logo);
    doc.addImage(logo.dataUrl, logo.format, m, y, 15, 15);
    doc.setFont("helvetica", "bold").setFontSize(12.5).setTextColor(51, 65, 85);
    doc.text("Talk2Doc", m + 21, y + 11);
  } catch {
    // decorative only
  }
  y += 26;
  doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(...C.text);
  doc.text("REFERRAL FORM", m, y + 16);
  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...C.text);
  doc.text(ref.reference, W - m, y + 9, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...C.mute);
  const dated = `Referred ${formatDate(ref.created_at)}`;
  doc.text(dated, W - m, y + 21, { align: "right" });
  if (ref.category === "emergency") {
    doc.setFont("helvetica", "bold").setFontSize(8.5);
    const bw = doc.getTextWidth("EMERGENCY") + 18;
    doc.setFont("helvetica", "normal");
    const refW = Math.max(doc.getTextWidth(dated), 60);
    doc.setFillColor(...C.redBg);
    doc.roundedRect(W - m - refW - bw - 10, y, bw, 17, 8.5, 8.5, "F");
    doc.setFont("helvetica", "bold").setTextColor(...C.red);
    doc.text("EMERGENCY", W - m - refW - 10 - bw / 2, y + 11.5, { align: "center" });
  }
  y += 38;

  // ---- From / to
  heading("Referring doctor", 50);
  table([
    { label: "Doctor", value: [ref.doctor_name, ref.doctor_specialization].filter(Boolean).join(", ") },
    { label: "Contact number", value: ref.doctor_contact },
    { label: "Facility", value: ref.doctor_facility },
    { label: "Location", value: ref.doctor_facility_location },
  ]);

  heading("Referred to", 50);
  table([
    { label: "Facility", value: ref.receiving_facility, wide: true },
    { label: "Doctor / department", value: ref.receiving_doctor },
    { label: "Contact number", value: ref.receiving_contact },
    { label: "Address", value: ref.receiving_address, wide: true },
  ]);

  // ---- Reason
  heading("Reason for referral", 80);
  checkRow("Category", REFERRAL_CATEGORIES, [ref.category]);
  checkRow("Referred for", REFERRAL_REASONS, ref.reasons);
  table([
    { label: "Details", value: ref.reason_details, wide: true },
    { label: "Working impression", value: ref.working_impression, wide: true },
  ]);

  // ---- Patient
  heading("Patient", 50);
  table([
    { label: "Name", value: ref.patient_name, wide: true },
    { label: "Age", value: ref.patient_age != null ? `${ref.patient_age} yrs old` : "" },
    { label: "Sex", value: ref.patient_gender },
    { label: "Birthday", value: ref.patient_birthdate ? formatDate(ref.patient_birthdate) : "" },
    { label: "Contact number", value: ref.patient_contact },
    { label: "Address", value: ref.patient_address, wide: true },
  ]);

  // ---- Clinical summary
  heading("Clinical summary", 50);
  table([
    { label: "Chief complaint", value: ref.chief_complaint, wide: true },
    { label: "Clinical history", value: ref.clinical_history, wide: true },
  ]);
  y -= 14; // vital signs continue the same table
  {
    const h = 34;
    ensure(h);
    const colW = cw / VITALS.length;
    VITALS.forEach(([key, label, unit], i) => {
      const x = m + i * colW;
      doc.setFillColor(...C.field).setDrawColor(...C.line).setLineWidth(0.75);
      doc.rect(x, y, colW, 16, "FD");
      doc.rect(x, y + 16, colW, h - 16);
      doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...C.mute);
      doc.text(label.toUpperCase(), x + colW / 2, y + 11, { align: "center" });
      const v = ref.vital_signs?.[key];
      doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(...(v ? C.text : C.mute));
      doc.text(v ? `${v} ${unit}` : "—", x + colW / 2, y + 28.5, { align: "center" });
    });
    y += h;
  }
  table([
    { label: "Findings / lab results", value: ref.findings, wide: true },
    { label: "Treatment given", value: ref.treatment_given, wide: true },
  ]);

  // ---- Doctor sign-off
  let signature = null;
  if (ref.signed_at && ref.signature_url) {
    try {
      signature = await loadImageAsDataUrl(resolveMediaUrl(ref.signature_url));
    } catch {
      // the name and license still identify the doctor
    }
  }
  ensure(84);
  const boxW = 220;
  const sx = W - m - boxW;
  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(...C.mute);
  doc.text("DATE AND TIME OF REFERRAL", m, y + 18);
  doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(...C.text);
  doc.text(formatDateTime(ref.created_at), m, y + 31);
  let lineY = y;
  if (signature) {
    const dh = 38;
    const dw = Math.min(160, (signature.width / signature.height) * dh);
    doc.addImage(signature.dataUrl, signature.format, sx + (boxW - dw) / 2, lineY, dw, dh);
    lineY += dh + 4;
  } else {
    lineY += 26; // room to sign by hand on a printout
  }
  doc.setDrawColor(...C.text).setLineWidth(0.85);
  doc.line(sx, lineY, sx + boxW, lineY);
  doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(...C.text);
  doc.text(ref.doctor_name || "Physician", sx, lineY + 13);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...C.mute);
  doc.text(`PRC Lic. No.: ${ref.doctor_license_number || "—"}`, sx, lineY + 25);
  y = lineY + 32;

  // ---- Return slip, for the receiving facility to fill in and send back:
  // one compact row (received by · date and time · action taken).
  ensure(48);
  doc.setDrawColor(...C.line).setLineWidth(0.9);
  doc.setLineDashPattern([4, 3], 0);
  doc.line(m, y, W - m, y);
  doc.setLineDashPattern([], 0);
  y += 15;
  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...C.text);
  doc.text("RETURN SLIP", m, y);
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...C.mute);
  doc.text(`For the receiving facility · ${ref.reference}`, m + 70, y);
  y += 16;
  const slipCols = [cw * 0.33, cw * 0.27, cw * 0.4];
  const colX = [m, m + slipCols[0] + 12, m + slipCols[0] + slipCols[1] + 24];
  doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...C.mute);
  doc.text("RECEIVED BY", colX[0], y);
  doc.text("DATE AND TIME", colX[1], y);
  doc.text("ACTION TAKEN", colX[2], y);
  doc.setDrawColor(...C.line).setLineWidth(0.75);
  doc.line(colX[0], y + 16, colX[0] + slipCols[0] - 12, y + 16);
  doc.line(colX[1], y + 16, colX[1] + slipCols[1] - 12, y + 16);
  let ax = colX[2];
  ["Received", "Referred elsewhere"].forEach((label) => {
    tickBox(ax, y + 6, false);
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...C.text);
    doc.text(label, ax + 14, y + 14.5);
    ax += 14 + doc.getTextWidth(label) + 16;
  });
  y += 22;

  footer();
  const safe = (ref.patient_name || "patient").replace(/[^a-z0-9]+/gi, "_");
  savePdf(doc, `REFERRAL_${safe}_${String(ref.created_at).slice(0, 10)}.pdf`);
}

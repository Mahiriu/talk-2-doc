// A downloadable PDF of a lab request, in the same Talk2Doc style as the
// prescription PDF (utils/emrPdf.js): green accents, rounded cards, the
// logo letterhead. Built client-side from the lab request the API returns
// (GET /me/lab-requests), which already carries the patient, the doctor's
// credentials and the signature of the visit's record.
import { jsPDF } from "jspdf";
import { resolveMediaUrl } from "../api/axios";
import Logo from "../assets/logo.png";
import { labTestLabel } from "../constants/labTests";
import { loadImageAsDataUrl, loadLogoDataUrl, savePdf } from "./emrPdf";

const C = {
  green: [22, 163, 74],
  greenTint: [220, 252, 231],
  teal: [13, 148, 136],
  text: [31, 39, 49],
  mute: [92, 97, 102],
  border: [230, 233, 236],
  field: [247, 249, 251],
  amberBg: [254, 249, 195],
  amberText: [161, 98, 7],
  redBg: [254, 226, 226],
  red: [220, 38, 38],
  white: [255, 255, 255],
};

function formatDate(value) {
  if (!value) return "—";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

export async function downloadLabRequestPdf(lab) {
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
    doc.text(`Talk2Doc · Laboratory Request ${lab.reference} · Generated ${formatDate(new Date().toISOString())}`, m, footerY);
    doc.text(`Page ${page}`, W - m, footerY, { align: "right" });
  };
  const ensure = (needed) => {
    if (y + needed <= footerY - 16) return;
    footer();
    doc.addPage();
    page += 1;
    y = m;
  };
  // Section heading: green tag, title, and its Filipino name in grey.
  const heading = (title, filipino) => {
    ensure(26);
    doc.setFillColor(...C.green);
    doc.roundedRect(m, y - 7, 3, 10, 1, 1, "F");
    doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(...C.text);
    doc.text(title.toUpperCase(), m + 8, y);
    if (filipino) {
      const w = doc.getTextWidth(title.toUpperCase());
      doc.setFont("helvetica", "italic").setFontSize(8.5).setTextColor(...C.mute);
      doc.text(filipino, m + 14 + w, y);
    }
    y += 6;
    doc.setDrawColor(...C.green).setLineWidth(1.4);
    doc.line(m, y, m + 26, y);
    y += 14;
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
  doc.text("LABORATORY REQUEST", m, y + 16);
  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...C.mute);
  doc.text("Kahilingan para sa Laboratoryo", m, y + 29);

  // Reference + date on the right; an Urgent badge beside them when urgent.
  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...C.text);
  doc.text(lab.reference, W - m, y + 9, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...C.mute);
  doc.text(`Requested ${formatDate(lab.created_at)}`, W - m, y + 21, { align: "right" });
  if (lab.priority === "urgent") {
    doc.setFont("helvetica", "bold").setFontSize(8.5);
    const bw = doc.getTextWidth("URGENT") + 18;
    const refW = Math.max(doc.getTextWidth(`Requested ${formatDate(lab.created_at)}`), 60);
    doc.setFillColor(...C.redBg);
    doc.roundedRect(W - m - refW - bw - 10, y, bw, 17, 8.5, 8.5, "F");
    doc.setTextColor(...C.red);
    doc.text("URGENT", W - m - refW - 10 - bw / 2, y + 11.5, { align: "center" });
  }
  y += 44;

  // ---- Patient card
  const cell = (label, filipino, value, x, top) => {
    doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...C.mute);
    doc.text(`${label.toUpperCase()}  ·  ${filipino}`, x, top);
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(...C.text);
    doc.text(String(value || "—"), x, top + 13);
  };
  const cardH = 92;
  ensure(cardH + 16);
  doc.setFillColor(...C.field).setDrawColor(...C.border).setLineWidth(1);
  doc.roundedRect(m, y, cw, cardH, 6, 6, "FD");
  const c1 = m + 14;
  const c2 = m + cw * 0.4;
  const c3 = m + cw * 0.7;
  cell("Patient", "Pasyente", lab.patient_name, c1, y + 18);
  cell("Age", "Edad", lab.patient_age != null ? `${lab.patient_age} yrs old` : "—", c2, y + 18);
  cell("Sex", "Kasarian", lab.patient_gender, c3, y + 18);
  cell("Birthday", "Kaarawan", lab.patient_birthdate ? formatDate(lab.patient_birthdate) : "—", c1, y + 55);
  cell("Consultation", "Konsulta", lab.visit_date ? formatDate(lab.visit_date) : "—", c2, y + 55);
  cell("Priority", "Prayoridad", lab.priority === "urgent" ? "Urgent" : "Routine", c3, y + 55);
  y += cardH + 22;

  // ---- Reason
  if (lab.clinical_impression) {
    heading("Reason for the tests", "Dahilan");
    const lines = doc.splitTextToSize(lab.clinical_impression, cw);
    ensure(lines.length * 12.5 + 10);
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(...C.text);
    doc.text(lines, m, y);
    y += lines.length * 12.5 + 14;
  }

  // ---- Tests, each with a ticked box
  heading("Tests requested", "Mga Pagsusuri");
  const items = [...lab.tests.map((code) => labTestLabel(code)), ...(lab.other_tests ? [`Other: ${lab.other_tests}`] : [])];
  items.forEach((label) => {
    const lines = doc.splitTextToSize(label, cw - 26);
    const h = Math.max(18, lines.length * 12.5 + 6);
    ensure(h);
    doc.setDrawColor(...C.teal).setFillColor(...C.teal).setLineWidth(1);
    doc.roundedRect(m, y - 9, 11, 11, 2, 2, "FD");
    doc.setDrawColor(...C.white).setLineWidth(1.6);
    doc.line(m + 2.5, y - 3.5, m + 4.8, y - 1);
    doc.line(m + 4.8, y - 1, m + 8.8, y - 6.5);
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(...C.text);
    doc.text(lines, m + 20, y);
    y += h;
  });
  y += 8;

  // ---- Preparation, in a soft amber note
  if (lab.preparation) {
    heading("Before your tests", "Paghahanda");
    const lines = doc.splitTextToSize(lab.preparation, cw - 24);
    const h = lines.length * 12.5 + 16;
    ensure(h + 10);
    doc.setFillColor(...C.amberBg);
    doc.roundedRect(m, y - 10, cw, h, 6, 6, "F");
    doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(...C.amberText);
    doc.text(lines, m + 12, y + 3);
    y += h + 12;
  }

  // ---- Doctor sign-off
  let signature = null;
  if (lab.signed_at && lab.signature_url) {
    try {
      signature = await loadImageAsDataUrl(resolveMediaUrl(lab.signature_url));
    } catch {
      // no signature image: the name and license still identify the doctor
    }
  }
  ensure(118);
  y += 8;
  const boxW = 220;
  const sx = W - m - boxW;

  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(...C.mute);
  doc.text("TALK2DOC LAB REQUEST", m, y + 22);
  doc.setFont("helvetica", "normal").setFontSize(7.5);
  doc.text("Present this request at a laboratory or clinic of your choice.", m, y + 34);
  doc.text(`Reference: ${lab.reference}`, m, y + 44);

  let lineY = y;
  if (signature) {
    const dh = 38;
    const dw = Math.min(160, (signature.width / signature.height) * dh);
    doc.addImage(signature.dataUrl, signature.format, sx + (boxW - dw) / 2, lineY, dw, dh);
    lineY += dh + 4;
  } else {
    lineY += 30;
  }
  doc.setDrawColor(...C.text).setLineWidth(0.85);
  doc.line(sx, lineY, sx + boxW, lineY);
  doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(...C.text);
  doc.text(lab.doctor_name || "Physician", sx, lineY + 13);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...C.mute);
  doc.text(`PRC Lic. No.: ${lab.doctor_license_number || "—"}`, sx, lineY + 25);
  // The app has no separate PTR field yet; skip it when it just repeats the license number.
  if (lab.doctor_ptr_number && lab.doctor_ptr_number !== lab.doctor_license_number) {
    doc.text(`PTR No.: ${lab.doctor_ptr_number}`, sx, lineY + 36);
  }

  footer();
  const safe = (lab.patient_name || "patient").replace(/[^a-z0-9]+/gi, "_");
  savePdf(doc, `LAB_REQUEST_${safe}_${String(lab.created_at).slice(0, 10)}.pdf`);
}

// Generates a downloadable PDF copy of a signed EMR, built to visually match
// the site's own card styling (rounded cards, muted labels, green accents)
// rather than dumping a plain text document. Runs entirely client-side —
// the patient's EMR record (from GET /me/emr) already carries every field,
// including the doctor's signature image URL, so no backend endpoint is
// needed to produce this.
import { jsPDF } from "jspdf";
import { resolveMediaUrl } from "../api/axios";
import Logo from "../assets/logo.png";

const Colors = {
  green: [22, 163, 74], // #16a34a
  greenTint: [220, 252, 231], // #dcfce7
  textDark: [31, 39, 49], // #1f2731
  textMute: [92, 97, 102], // #5c6166
  cardBorder: [230, 233, 236], // #e6e9ec
  fieldBg: [247, 249, 251], // #f7f9fb
  blue: [37, 99, 235], // #2563eb
  amberBg: [254, 249, 195],
  amberText: [161, 98, 7],
  white: [255, 255, 255],
};

function formatDateTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDate(value) {
  if (!value) return "—";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

// Helper to safely load an HTMLImageElement with timeout & immediate complete check
function loadImageElement(url, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    if (!url) return reject(new Error("No URL provided"));
    const img = new Image();
    img.crossOrigin = "anonymous";
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`Timeout loading image: ${url}`));
      }
    }, timeoutMs);

    img.onload = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(img);
      }
    };

    img.onerror = (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err || new Error(`Failed to load image: ${url}`));
      }
    };

    img.src = url;

    // Base64 data URLs or cached images often complete synchronously
    if (img.complete && img.naturalWidth > 0) {
      settled = true;
      clearTimeout(timer);
      resolve(img);
    }
  });
}

// Loads an image, renders it to an offscreen canvas to guarantee a clean PNG data URL,
// and returns dimensions and data URL for doc.addImage.
export async function loadImageAsDataUrl(url, timeoutMs = 2500) {
  const img = await loadImageElement(url, timeoutMs);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || 100;
  canvas.height = img.naturalHeight || 100;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const dataUrl = canvas.toDataURL("image/png");
  return {
    dataUrl,
    format: "PNG",
    width: img.naturalWidth || 100,
    height: img.naturalHeight || 100,
  };
}

// Sized logo down to 64px for a crisp, lightweight letterhead icon (~15pt)
export async function loadLogoDataUrl(url, timeoutMs = 2500) {
  const img = await loadImageElement(url, timeoutMs);
  const target = 64;
  const canvas = document.createElement("canvas");
  canvas.width = target;
  canvas.height = target;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, target, target);
  return {
    dataUrl: canvas.toDataURL("image/png"),
    format: "PNG",
    width: target,
    height: target,
  };
}

function createRxSymbolDataUrl(size = 160) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = "#000000";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${Math.round(size * 0.88)}px "Times New Roman", "Georgia", serif`;
  
  const testMetrics = ctx.measureText("℞");
  if (testMetrics.width > 10) {
    ctx.fillText("℞", size / 2, size / 2);
  } else {
    ctx.fillText("Rx", size / 2, size / 2);
  }

  return { dataUrl: canvas.toDataURL("image/png"), format: "PNG", width: size, height: size };
}

// The patient's prescription slip: one per consultation, every medicine of
// that visit under the doctor's single signature. Laid out like a printed
// e-prescription — a patient box, then one large Rx box listing each
// medicine (name and strength, "Sig:" how to take it, instructions) with the
// physician's signature and credentials at its foot, then a tear-off
// dispensing record for the pharmacy — in Talk2Doc's own colours.
export async function downloadEmrPdf(emr) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const m = 40;
  const cw = W - m * 2;
  const footerY = H - 30;
  const bottom = footerY - 16;
  const line = [203, 213, 225];
  const reference = emr.id ? `RX-${String(emr.id).padStart(6, "0")}` : "";
  let y = m;
  let page = 1;

  const footer = () => {
    doc.setDrawColor(...Colors.cardBorder).setLineWidth(0.75);
    doc.line(m, footerY - 12, W - m, footerY - 12);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...Colors.textMute);
    doc.text(`Talk2Doc · Prescription ${reference} · Generated ${formatDate(new Date().toISOString())}`, m, footerY);
    doc.text(`Page ${page}`, W - m, footerY, { align: "right" });
  };

  // ---- Letterhead
  doc.setFillColor(...Colors.green);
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
  doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(...Colors.textDark);
  doc.text("PRESCRIPTION", m, y + 16);

  const signed = Boolean(emr.signed_at);
  const issued = emr.signed_at || emr.visit_date || emr.created_at;
  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...Colors.textDark);
  if (reference) doc.text(reference, W - m, y + 9, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...Colors.textMute);
  const issuedText = `Issued ${formatDate(issued)}`;
  doc.text(issuedText, W - m, y + 21, { align: "right" });
  const badge = signed ? "SIGNED" : "DRAFT";
  doc.setFont("helvetica", "bold").setFontSize(8.5);
  const bw = doc.getTextWidth(badge) + 18;
  doc.setFont("helvetica", "normal");
  const refW = Math.max(doc.getTextWidth(issuedText), 60);
  doc.setFillColor(...(signed ? Colors.greenTint : Colors.amberBg));
  doc.roundedRect(W - m - refW - bw - 10, y, bw, 17, 8.5, 8.5, "F");
  doc.setFont("helvetica", "bold").setTextColor(...(signed ? Colors.green : Colors.amberText));
  doc.text(badge, W - m - refW - 10 - bw / 2, y + 11.5, { align: "center" });
  y += 38;

  // ---- Patient box: label above value in each cell
  let age = emr.patient_age;
  if ((age == null || age === "") && emr.patient_birthdate) {
    const dob = new Date(emr.patient_birthdate);
    const today = new Date();
    if (!Number.isNaN(dob.getTime())) {
      age = today.getFullYear() - dob.getFullYear() - (today < new Date(today.getFullYear(), dob.getMonth(), dob.getDate()) ? 1 : 0);
    }
  }
  const pad = 8;
  const cellRow = (cells) => {
    doc.setFont("helvetica", "normal").setFontSize(9.5);
    const wrapped = cells.map((c) => doc.splitTextToSize(String(c.value || "—"), c.w - pad * 2));
    const h = Math.max(34, ...wrapped.map((l) => 22 + l.length * 11.5));
    let x = m;
    cells.forEach((c, i) => {
      doc.setDrawColor(...line).setLineWidth(0.75);
      doc.rect(x, y, c.w, h);
      doc.setFont("helvetica", "bold").setFontSize(7).setTextColor(...Colors.textMute);
      doc.text(c.label.toUpperCase(), x + pad, y + 11);
      doc.setFont("helvetica", c.strong ? "bold" : "normal").setFontSize(9.5).setTextColor(...Colors.textDark);
      doc.text(wrapped[i], x + pad, y + 24, { lineHeightFactor: 1.21 });
      x += c.w;
    });
    y += h;
  };
  cellRow([
    { label: "Patient name", value: (emr.patient_name || "").trim(), w: cw * 0.5, strong: true },
    { label: "Age", value: age != null && age !== "" ? `${age} yrs old` : "", w: cw * 0.2 },
    { label: "Contact no.", value: emr.patient_contact, w: cw * 0.3 },
  ]);
  cellRow([
    { label: "Sex", value: emr.patient_gender, w: cw * 0.2 },
    { label: "Birthday", value: emr.patient_birthdate ? formatDate(emr.patient_birthdate) : "", w: cw * 0.3 },
    { label: "Date of consultation", value: formatDate(emr.visit_date || emr.created_at), w: cw * 0.5 },
  ]);
  cellRow([{ label: "Diagnosis", value: (emr.diagnosis || "").trim(), w: cw }]);
  y += 14;

  // ---- Rx box
  const inner = 16;
  let boxTop = y;
  const closeBox = (to) => {
    doc.setDrawColor(...line).setLineWidth(1);
    doc.roundedRect(m, boxTop, cw, to - boxTop, 6, 6);
  };
  // Runs out of room: close this page's part of the box above the footer,
  // and reopen it on the next page under a "continued" note.
  const ensure = (needed) => {
    if (y + needed <= bottom) return;
    closeBox(Math.min(y + 6, bottom));
    footer();
    doc.addPage();
    page += 1;
    y = m;
    doc.setFont("helvetica", "italic").setFontSize(8.5).setTextColor(...Colors.textMute);
    doc.text(`Prescription ${reference} · continued`, m, y);
    y += 10;
    boxTop = y;
    y += inner + 6;
  };

  y += inner;
  try {
    const rx = createRxSymbolDataUrl(160);
    doc.addImage(rx.dataUrl, rx.format, m + inner - 4, y - 6, 42, 42);
  } catch {
    doc.setFont("times", "bold").setFontSize(30).setTextColor(...Colors.textDark);
    doc.text("Rx", m + inner, y + 24);
  }
  y += 44;

  const prescriptions = emr.prescriptions || [];
  const textX = m + inner + 22;
  const textW = cw - inner * 2 - 22;
  if (!prescriptions.length) {
    doc.setFont("helvetica", "italic").setFontSize(10).setTextColor(...Colors.textMute);
    doc.text("No medicines recorded for this visit.", textX, y);
    y += 18;
  }
  prescriptions.forEach((rx, i) => {
    const title = [rx.medication_name, rx.dosage].filter(Boolean).join(" ");
    const sig = [rx.frequency, rx.duration ? `for ${rx.duration}` : ""].filter(Boolean).join(" ");
    doc.setFont("helvetica", "bold").setFontSize(11);
    const titleLines = doc.splitTextToSize(title, textW);
    doc.setFont("helvetica", "normal").setFontSize(10);
    const sigLines = sig ? doc.splitTextToSize(`Sig: ${sig}.`, textW) : [];
    doc.setFont("helvetica", "italic").setFontSize(9.5);
    const noteLines = rx.instructions ? doc.splitTextToSize(rx.instructions, textW) : [];
    const h = titleLines.length * 13.5 + sigLines.length * 12.5 + noteLines.length * 12 + 14;
    ensure(h);
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...Colors.green);
    doc.text(`${i + 1}.`, m + inner, y);
    doc.setTextColor(...Colors.textDark);
    doc.text(titleLines, textX, y, { lineHeightFactor: 1.23 });
    let ly = y + titleLines.length * 13.5;
    if (sigLines.length) {
      doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(...Colors.textDark);
      doc.text(sigLines, textX, ly, { lineHeightFactor: 1.25 });
      ly += sigLines.length * 12.5;
    }
    if (noteLines.length) {
      doc.setFont("helvetica", "italic").setFontSize(9.5).setTextColor(...Colors.textMute);
      doc.text(noteLines, textX, ly, { lineHeightFactor: 1.26 });
      ly += noteLines.length * 12;
    }
    y = ly + 14;
  });

  // Foot of the Rx box: date issued on the left, the physician on the right.
  let signature = null;
  if (signed && emr.signature_url) {
    try {
      signature = await loadImageAsDataUrl(resolveMediaUrl(emr.signature_url));
    } catch {
      // the name and license still identify the doctor
    }
  }
  const footH = 96;
  y = Math.max(y + 10, boxTop + 250); // keeps a paper-Rx-like box even for one medicine
  if (y + footH > bottom) {
    ensure(footH + 20);
  }
  const boxW = 210;
  const sx = W - m - inner - boxW;
  doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...Colors.textMute);
  doc.text("DATE ISSUED", m + inner, y + 44);
  doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(...Colors.textDark);
  doc.text(signed ? formatDateTime(emr.signed_at) : formatDate(issued), m + inner, y + 57);
  let lineY = y;
  if (signature) {
    const dh = 36;
    const dw = Math.min(150, (signature.width / signature.height) * dh);
    doc.addImage(signature.dataUrl, signature.format, sx + (boxW - dw) / 2, lineY, dw, dh);
    lineY += dh + 4;
  } else {
    lineY += 32; // room to sign by hand on a printout
  }
  doc.setDrawColor(...Colors.textDark).setLineWidth(0.85);
  doc.line(sx, lineY, sx + boxW, lineY);
  doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(...Colors.textDark);
  doc.text(emr.signed_by_name || emr.doctor_name || "Physician", sx, lineY + 13);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...Colors.textMute);
  const license = emr.signed_by_license || emr.doctor_license_number || "—";
  doc.text(`PRC Lic. No.: ${license}`, sx, lineY + 25);
  let credY = lineY + 25;
  // The app has no separate PTR field yet; skip it when it just repeats the license.
  if (emr.doctor_ptr_number && emr.doctor_ptr_number !== license) {
    credY += 11;
    doc.text(`PTR No.: ${emr.doctor_ptr_number}`, sx, credY);
  }
  if (!signed) {
    credY += 11;
    doc.setFont("helvetica", "italic").setFontSize(8.5);
    doc.text("Pending physician signature", sx, credY);
  }
  y = Math.max(credY, y + 57) + 16;
  closeBox(y);
  y += 22;

  // ---- Dispensing record, for the pharmacy (tear-off)
  if (y + 52 > bottom) {
    footer();
    doc.addPage();
    page += 1;
    y = m;
  }
  doc.setDrawColor(...line).setLineWidth(0.9);
  doc.setLineDashPattern([4, 3], 0);
  doc.line(m, y, W - m, y);
  doc.setLineDashPattern([], 0);
  y += 15;
  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...Colors.textDark);
  doc.text("DISPENSING RECORD", m, y);
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...Colors.textMute);
  doc.text(`For the pharmacy · ${reference}`, m + 104, y);
  y += 16;
  const cols = [cw * 0.33, cw * 0.27, cw * 0.4];
  const colX = [m, m + cols[0] + 12, m + cols[0] + cols[1] + 24];
  doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...Colors.textMute);
  doc.text("DISPENSED BY", colX[0], y);
  doc.text("DATE", colX[1], y);
  doc.text("MEDICINES GIVEN", colX[2], y);
  doc.setDrawColor(...line).setLineWidth(0.75);
  doc.line(colX[0], y + 16, colX[0] + cols[0] - 12, y + 16);
  doc.line(colX[1], y + 16, colX[1] + cols[1] - 12, y + 16);
  let ax = colX[2];
  ["All", "Some"].forEach((label) => {
    doc.setDrawColor(...Colors.textMute).setLineWidth(0.9);
    doc.roundedRect(ax, y + 6, 10, 10, 1.5, 1.5);
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...Colors.textDark);
    doc.text(label, ax + 14, y + 14.5);
    ax += 14 + doc.getTextWidth(label) + 18;
  });

  footer();

  const fileSafeName = (emr.patient_name || "patient").replace(/[^a-z0-9]+/gi, "_");
  const fileDate = emr.signed_at ? new Date(emr.signed_at) : new Date();
  const fileName = `PRESCRIPTION_${fileSafeName}_${fileDate.toISOString().slice(0, 10)}.pdf`;

  savePdf(doc, fileName);
}

// Cross-browser download trigger (attaches the link to the page so mobile
// browsers and pop-up blockers let it through). Shared with labRequestPdf.js.
export function savePdf(doc, fileName) {
  try {
    const pdfBlob = doc.output("blob");
    const blobUrl = URL.createObjectURL(pdfBlob);
    const downloadLink = document.createElement("a");
    downloadLink.href = blobUrl;
    downloadLink.download = fileName;
    downloadLink.style.display = "none";
    document.body.appendChild(downloadLink);
    downloadLink.click();
    setTimeout(() => {
      if (document.body.contains(downloadLink)) {
        document.body.removeChild(downloadLink);
      }
      URL.revokeObjectURL(blobUrl);
    }, 1500);
  } catch {
    doc.save(fileName);
  }
}

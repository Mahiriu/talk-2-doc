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
async function loadImageAsDataUrl(url, timeoutMs = 2500) {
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
async function loadLogoDataUrl(url, timeoutMs = 2500) {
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

function createRxWatermarkDataUrl(size = 320) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);

  // Very subtle medical watermark (soft teal / slate)
  ctx.fillStyle = "rgba(15, 118, 110, 0.08)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${Math.round(size * 0.75)}px "Times New Roman", "Georgia", serif`;
  
  const testMetrics = ctx.measureText("℞");
  if (testMetrics.width > 20) {
    ctx.fillText("℞", size / 2, size / 2);
  } else {
    ctx.fillText("Rx", size / 2, size / 2);
  }

  return { dataUrl: canvas.toDataURL("image/png"), format: "PNG", width: size, height: size };
}

function createRxSymbolDataUrl(size = 64) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = "#0f766e";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${Math.round(size * 0.85)}px "Times New Roman", "Georgia", serif`;
  
  const testMetrics = ctx.measureText("℞");
  if (testMetrics.width > 10) {
    ctx.fillText("℞", size / 2, size / 2);
  } else {
    ctx.fillText("Rx", size / 2, size / 2);
  }

  return { dataUrl: canvas.toDataURL("image/png"), format: "PNG", width: size, height: size };
}

export async function downloadEmrPdf(emr) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  const footerY = pageHeight - 30;
  let y = margin;
  let pageNum = 1;

  const drawFooter = () => {
    doc.setDrawColor(...Colors.cardBorder);
    doc.setLineWidth(0.75);
    doc.line(margin, footerY - 12, pageWidth - margin, footerY - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...Colors.textMute);
    doc.text(`Talk2Doc · Notes · Generated ${formatDate(new Date().toISOString())}`, margin, footerY);
    doc.text(`Page ${pageNum}`, pageWidth - margin, footerY, { align: "right" });
  };

  const newPage = () => {
    drawFooter();
    doc.addPage();
    pageNum += 1;
    y = margin;
  };

  const ensureSpace = (needed) => {
    if (y + needed > footerY - 16) newPage();
  };

  // Small green tag + short accent underline — a lighter, more modern take
  // on the site's <Card title> heading than a full-width grey rule.
  const sectionTitle = (title) => {
    ensureSpace(24);
    doc.setFillColor(...Colors.green);
    doc.roundedRect(margin, y - 6, 3, 9, 1, 1, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...Colors.textDark);
    doc.text(title.toUpperCase(), margin + 8, y);
    y += 5;
    doc.setDrawColor(...Colors.green);
    doc.setLineWidth(1.4);
    doc.line(margin, y, margin + 26, y);
    y += 13;
  };

  // "Label: value" on one line whenever it fits — the same inline shape as
  // the site's own <DetailLine> ("Label: value", bold muted label + normal
  // dark value in one run of text). Only falls back to a label-above-value
  // stack for fields whose value is too long to share a line, so short
  // fields (the majority — Age, Gender, Room, …) stop burning a whole extra
  // line each for no reason.
  const labelHeight = 11;
  const lineHeight = 12.5;
  const rowGap = 11;
  const fieldFontSize = 9.5;

  const measureField = (label, value, width) => {
    const prefix = `${label}: `;
    doc.setFont("helvetica", "bold").setFontSize(fieldFontSize);
    const prefixWidth = doc.getTextWidth(prefix);
    doc.setFont("helvetica", "normal").setFontSize(fieldFontSize);
    const text = String(value);
    if (prefixWidth + doc.getTextWidth(text) <= width) {
      return { inline: true, prefix, prefixWidth, text, height: lineHeight };
    }
    const lines = doc.splitTextToSize(text, width);
    return { inline: false, label, lines, height: labelHeight + lines.length * lineHeight };
  };

  const drawField = (block, x, topY) => {
    if (block.inline) {
      doc.setFont("helvetica", "bold").setFontSize(fieldFontSize);
      doc.setTextColor(...Colors.textMute);
      doc.text(block.prefix, x, topY + 8);
      doc.setFont("helvetica", "normal").setFontSize(fieldFontSize);
      doc.setTextColor(...Colors.textDark);
      doc.text(block.text, x + block.prefixWidth, topY + 8);
      return;
    }
    doc.setFont("helvetica", "bold").setFontSize(fieldFontSize);
    doc.setTextColor(...Colors.textMute);
    doc.text(`${block.label}:`, x, topY + 8);
    doc.setFont("helvetica", "normal").setFontSize(fieldFontSize);
    doc.setTextColor(...Colors.textDark);
    doc.text(block.lines, x, topY + labelHeight + 8);
  };

  const field = (label, value) => {
    if (!value) return;
    const block = measureField(label, value, contentWidth);
    ensureSpace(block.height + rowGap);
    drawField(block, margin, y);
    y += block.height + rowGap;
  };

  // Renders a {label, value} pair side by side as two equal-width columns —
  // kept strictly two-wide everywhere in this document (never three) so the
  // grid rhythm stays consistent from section to section. Skips a slot with
  // no value so a lone "Diagnosis" still gets the full row width instead of
  // leaving an empty half.
  const gutter = 24;
  const row = (...pairs) => {
    const present = pairs.filter((p) => p.value);
    if (!present.length) return;
    const n = present.length;
    const colWidth = (contentWidth - gutter * (n - 1)) / n;
    const blocks = present.map((p) => measureField(p.label, p.value, colWidth));
    const height = Math.max(...blocks.map((b) => b.height));
    ensureSpace(height + rowGap);
    present.forEach((p, i) => {
      const x = margin + i * (colWidth + gutter);
      drawField(blocks[i], x, y);
    });
    y += height + rowGap;
  };

  const gap = (amount = 13) => {
    y += amount;
  };

  // ---- Header -----------------------------------------------------------
  doc.setFillColor(...Colors.green);
  doc.rect(0, 0, pageWidth, 5, "F");
  y = margin + 4;

  // Talk2Doc wordmark — same logo + "text-xl font-semibold text-slate-700"
  // treatment used beside the logo everywhere else in the app (Navbar,
  // StaffHeader, Footer, the auth pages), just sized down for a letterhead.
  try {
    const logo = await loadLogoDataUrl(Logo);
    const logoSize = 15;
    doc.addImage(logo.dataUrl, logo.format, margin, y, logoSize, logoSize);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.setTextColor(51, 65, 85); // slate-700
    doc.text("Talk2Doc", margin + logoSize + 6, y + 11);
  } catch {
    // Logo is a bundled local asset, so this practically never fails — but
    // the letterhead is decorative, not load-bearing, so degrade quietly.
  }
  y += 26;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...Colors.textDark);
  doc.text("MEDICAL PRESCRIPTION", margin, y + 16);

  const signed = Boolean(emr.signed_at);
  const badgeLabel = signed ? "SIGNED" : "DRAFT";
  const badgeColor = signed ? Colors.green : Colors.amberText;
  const badgeBg = signed ? Colors.greenTint : Colors.amberBg;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  const badgeWidth = doc.getTextWidth(badgeLabel) + 18;
  doc.setFillColor(...badgeBg);
  doc.roundedRect(pageWidth - margin - badgeWidth, y - 2, badgeWidth, 17, 8.5, 8.5, "F");
  doc.setTextColor(...badgeColor);
  doc.text(badgeLabel, pageWidth - margin - badgeWidth / 2, y + 9, { align: "center" });

  y += 28;

  // ---- Patient & Clinical Header (Top of the Prescription) ---------------
  // Formatted as requested: Name, Age, Birthday, Current Date, then Diagnosis
  const patientName = (emr.patient_name || "Patient").trim();
  const patientDob = emr.patient_birthdate ? formatDate(emr.patient_birthdate) : "—";

  let patientAge = emr.patient_age;
  if ((patientAge == null || patientAge === "") && emr.patient_birthdate) {
    const dob = new Date(emr.patient_birthdate);
    if (!Number.isNaN(dob.getTime())) {
      const today = new Date();
      patientAge = today.getFullYear() - dob.getFullYear() - ((today.getMonth(), today.getDate()) < (dob.getMonth(), dob.getDate()) ? 1 : 0);
    }
  }
  const ageDisplay = patientAge != null && patientAge !== "" ? `${patientAge} yrs old` : "—";
  const currentDateDisplay = formatDate(new Date().toISOString());
  const diagnosisText = (emr.diagnosis || "No diagnosis recorded.").trim();

  // Patient Info Card
  const diagLines = doc.splitTextToSize(diagnosisText, contentWidth - 85);
  const diagHeight = Math.max(14, diagLines.length * 12);
  const patientCardHeight = 62 + diagHeight;
  ensureSpace(patientCardHeight + 14);

  doc.setFillColor(...Colors.fieldBg);
  doc.setDrawColor(...Colors.cardBorder);
  doc.setLineWidth(1);
  doc.roundedRect(margin, y, contentWidth, patientCardHeight, 6, 6, "FD");

  // Name row
  let innerY = y + 15;
  doc.setFont("helvetica", "bold").setFontSize(9.5);
  doc.setTextColor(...Colors.textMute);
  doc.text("Name:", margin + 14, innerY);
  doc.setFont("helvetica", "bold").setFontSize(10.5);
  doc.setTextColor(...Colors.textDark);
  doc.text(patientName, margin + 55, innerY);

  // Age / Birthday / Current Date row (3-column layout)
  innerY += 18;
  const col1X = margin + 14;
  const col2X = margin + contentWidth * 0.35;
  const col3X = margin + contentWidth * 0.70;

  // Age
  doc.setFont("helvetica", "bold").setFontSize(9.5);
  doc.setTextColor(...Colors.textMute);
  doc.text("Age:", col1X, innerY);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...Colors.textDark);
  doc.text(ageDisplay, col1X + 30, innerY);

  // Birthday
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...Colors.textMute);
  doc.text("Birthday:", col2X, innerY);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...Colors.textDark);
  doc.text(patientDob, col2X + 50, innerY);

  // Current Date
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...Colors.textMute);
  doc.text("Date:", col3X, innerY);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...Colors.textDark);
  doc.text(currentDateDisplay, col3X + 32, innerY);

  // Diagnosis row
  innerY += 18;
  doc.setFont("helvetica", "bold").setFontSize(9.5);
  doc.setTextColor(...Colors.textMute);
  doc.text("Diagnosis:", margin + 14, innerY);
  doc.setFont("helvetica", "normal").setFontSize(9.5);
  doc.setTextColor(...Colors.textDark);
  doc.text(diagLines, margin + 75, innerY);

  y += patientCardHeight + 16;

  // ---- Notes (if recorded) -----------------------------------------------
  if (emr.notes && emr.notes.trim()) {
    sectionTitle("Clinical Notes");
    doc.setFont("helvetica", "normal").setFontSize(fieldFontSize);
    doc.setTextColor(...Colors.textDark);
    const lines = doc.splitTextToSize(emr.notes.trim(), contentWidth);
    ensureSpace(lines.length * lineHeight + rowGap);
    doc.text(lines, margin, y + 8);
    y += lines.length * lineHeight + rowGap;
    gap();
  }

  // ---- Prescriptions -----------------------------------------------------
  ensureSpace(40);

  // Section Title with Rx symbol mark
  try {
    const rxIcon = createRxSymbolDataUrl(22);
    doc.addImage(rxIcon.dataUrl, rxIcon.format, margin, y - 7, 16, 16);
    doc.setFont("helvetica", "bold").setFontSize(10);
    doc.setTextColor(...Colors.textDark);
    doc.text("PRESCRIPTIONS", margin + 22, y + 5);
    y += 10;
    doc.setDrawColor(...Colors.green);
    doc.setLineWidth(1.4);
    doc.line(margin, y, margin + 34, y);
    y += 14;
  } catch {
    sectionTitle("Prescriptions");
  }

  // Subtle Rx Watermark in the background of the prescription area
  try {
    const rxWm = createRxWatermarkDataUrl(200);
    const wmSize = 135;
    const wmX = margin + (contentWidth - wmSize) / 2;
    doc.addImage(rxWm.dataUrl, rxWm.format, wmX, y + 5, wmSize, wmSize);
  } catch {
    // Graceful fallback if canvas is unavailable
  }

  const prescriptions = emr.prescriptions || [];
  if (prescriptions.length) {
    prescriptions.forEach((rx, idx) => {
      if (idx > 0) {
        ensureSpace(10);
        doc.setDrawColor(...Colors.cardBorder);
        doc.setLineWidth(0.75);
        doc.line(margin, y, pageWidth - margin, y);
        y += 10;
      }
      field("Medicine Name", rx.medication_name);
      field("Dosage", rx.dosage);
      field("Frequency", rx.frequency);
      field("Duration", rx.duration);
      field("Instructions", rx.instructions);
    });
  } else {
    doc.setFont("helvetica", "italic").setFontSize(fieldFontSize);
    doc.setTextColor(...Colors.textMute);
    doc.text("No prescriptions recorded for this visit.", margin, y + 8);
    y += lineHeight + rowGap;
  }
  gap(16);

  // ---- Doctor & Signature Section (Under the Form) -------------------------
  let signatureImage = null;
  if (signed && emr.signature_url) {
    try {
      signatureImage = await loadImageAsDataUrl(resolveMediaUrl(emr.signature_url));
    } catch {
      // Graceful fallback if image unavailable
    }
  }

  const doctorName = emr.signed_by_name || emr.doctor_name || "Physician";
  const prcLicense = emr.signed_by_license || emr.doctor_license_number || "—";
  const ptrNumber = emr.doctor_ptr_number || emr.signed_by_ptr || emr.registration_number || "—";

  const sigBlockHeight = 110;
  ensureSpace(sigBlockHeight);

  // Position signature block on the right half (mirrors handwritten prescription pad)
  const sigBoxWidth = 210;
  const sigX = pageWidth - margin - sigBoxWidth;

  // Left side: Digital prescription verification details
  doc.setFont("helvetica", "bold").setFontSize(8);
  doc.setTextColor(...Colors.textMute);
  doc.text("TALK2DOC E-PRESCRIPTION", margin, y + 25);
  doc.setFont("helvetica", "normal").setFontSize(7.5);
  doc.text("Official electronic medical prescription issued via Talk2Doc.", margin, y + 37);
  doc.text("Generated securely under Philippine telemedicine regulations.", margin, y + 47);
  if (signed && emr.signed_at) {
    doc.text(`Released: ${formatDateTime(emr.signed_at)}`, margin, y + 59);
  }

  // Right side: Doctor Signature & Credentials
  let imgY = y;
  if (signed && signatureImage) {
    const drawHeight = 38;
    const drawWidth = Math.min(160, (signatureImage.width / signatureImage.height) * drawHeight);
    doc.addImage(signatureImage.dataUrl, signatureImage.format, sigX + (sigBoxWidth - drawWidth) / 2, imgY, drawWidth, drawHeight);
    imgY += drawHeight + 4;
  } else {
    imgY += 28;
  }

  // Signature line
  doc.setDrawColor(...Colors.textDark);
  doc.setLineWidth(0.85);
  doc.line(sigX, imgY, sigX + sigBoxWidth, imgY);

  // Doctor's name
  doc.setFont("helvetica", "bold").setFontSize(10.5);
  doc.setTextColor(...Colors.textDark);
  doc.text(doctorName, sigX, imgY + 13);

  // PRC License number
  doc.setFont("helvetica", "normal").setFontSize(9);
  doc.setTextColor(...Colors.textMute);
  doc.text(`Lic. No.: ${prcLicense}`, sigX, imgY + 25);

  // PTR number
  doc.text(`PTR No.: ${ptrNumber}`, sigX, imgY + 36);

  // Signed timestamp
  if (signed && emr.signed_at) {
    doc.setFontSize(8);
    doc.setTextColor(...Colors.textMute);
    doc.text(`Signed on: ${formatDateTime(emr.signed_at)}`, sigX, imgY + 47);
  } else {
    doc.setFont("helvetica", "italic").setFontSize(8.5);
    doc.setTextColor(...Colors.textMute);
    doc.text("Pending physician signature", sigX, imgY + 47);
  }

  y = imgY + 55;

  drawFooter();

  const fileSafeName = (emr.patient_name || "patient").replace(/[^a-z0-9]+/gi, "_");
  const fileDate = emr.signed_at ? new Date(emr.signed_at) : new Date();
  const fileDateStr = fileDate.toISOString().slice(0, 10);
  const fileName = `PRESCRIPTION_${fileSafeName}_${fileDateStr}.pdf`;

  // Cross-browser download trigger (attaches anchor to DOM to prevent mobile/pop-up blocking)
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

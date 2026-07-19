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

// Fetch the signature image and hand back both a data URL (for doc.addImage,
// which needs an explicit format) and its natural pixel size (so it can be
// drawn at the right aspect ratio instead of stretched).
async function loadImageAsDataUrl(url) {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error("Could not load signature image");
  const blob = await res.blob();
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read signature image"));
    reader.readAsDataURL(blob);
  });
  const size = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("Could not decode signature image"));
    img.src = dataUrl;
  });
  const format = blob.type === "image/jpeg" ? "JPEG" : "PNG";
  return { dataUrl, format, ...size };
}

// The bundled logo asset is a 498×501 source PNG, but the letterhead only
// ever shows it at ~15pt — embedded as-is, jsPDF stores that full-resolution
// bitmap in the PDF and balloons the download to nearly 1MB. Redrawing it
// onto a small canvas first lets the browser re-encode a version sized for
// how it's actually displayed.
async function loadLogoDataUrl(url) {
  const full = await loadImageAsDataUrl(url);
  const target = 64;
  const canvas = document.createElement("canvas");
  canvas.width = target;
  canvas.height = target;
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error("Could not decode logo image"));
    img.src = full.dataUrl;
  });
  canvas.getContext("2d").drawImage(img, 0, 0, target, target);
  return { dataUrl: canvas.toDataURL("image/png"), format: "PNG", width: target, height: target };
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
    doc.text(`Talk2Doc · Electronic Medical Record · Generated ${formatDate(new Date().toISOString())}`, margin, footerY);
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
  doc.setFontSize(17);
  doc.setTextColor(...Colors.textDark);
  doc.text("Electronic Medical Record", margin, y + 16);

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
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...Colors.blue);
  doc.text(`Patient: ${emr.patient_name}`, margin, y);
  y += 13;
  doc.text(`Doctor: ${emr.doctor_name}`, margin, y);
  y += 13;
  doc.text(`Visit date: ${formatDate(emr.created_at)}`, margin, y);
  y += 8;
  doc.setDrawColor(...Colors.cardBorder);
  doc.setLineWidth(1);
  doc.line(margin, y, pageWidth - margin, y);
  y += 17;

  // ---- Diagnosis -----------------------------------------------------------
  // The patient-facing copy is deliberately narrower than the doctor's own
  // working form (no chief complaint, HPI, allergies, history, etc.) — it
  // only carries what the patient actually needs: what was diagnosed, the
  // doctor's notes, and what was prescribed.
  sectionTitle("Diagnosis");
  if (emr.diagnosis) {
    doc.setFont("helvetica", "normal").setFontSize(fieldFontSize);
    doc.setTextColor(...Colors.textDark);
    const lines = doc.splitTextToSize(emr.diagnosis, contentWidth);
    ensureSpace(lines.length * lineHeight + rowGap);
    doc.text(lines, margin, y + 8);
    y += lines.length * lineHeight + rowGap;
  } else {
    doc.setFont("helvetica", "italic").setFontSize(fieldFontSize);
    doc.setTextColor(...Colors.textMute);
    doc.text("No diagnosis recorded.", margin, y + 8);
    y += lineHeight + rowGap;
  }
  gap();

  // ---- Notes -----------------------------------------------------------------
  sectionTitle("Notes");
  if (emr.notes) {
    doc.setFont("helvetica", "normal").setFontSize(fieldFontSize);
    doc.setTextColor(...Colors.textDark);
    const lines = doc.splitTextToSize(emr.notes, contentWidth);
    ensureSpace(lines.length * lineHeight + rowGap);
    doc.text(lines, margin, y + 8);
    y += lines.length * lineHeight + rowGap;
  } else {
    doc.setFont("helvetica", "italic").setFontSize(fieldFontSize);
    doc.setTextColor(...Colors.textMute);
    doc.text("No notes recorded.", margin, y + 8);
    y += lineHeight + rowGap;
  }
  gap();

  // ---- Prescriptions -----------------------------------------------------
  sectionTitle("Prescriptions");
  const prescriptions = emr.prescriptions || [];
  if (prescriptions.length) {
    prescriptions.forEach((rx) => {
      const meta = [rx.dosage, rx.frequency, rx.duration].filter(Boolean).join(" • ");
      const instructionLines = rx.instructions ? doc.splitTextToSize(rx.instructions, contentWidth) : [];
      const blockHeight = 12 + (meta ? 11 : 0) + instructionLines.length * 11 + rowGap;
      ensureSpace(blockHeight);
      doc.setFont("helvetica", "bold").setFontSize(fieldFontSize);
      doc.setTextColor(...Colors.textDark);
      doc.text(rx.medication_name, margin, y + 8);
      y += 12;
      if (meta) {
        doc.setFont("helvetica", "normal").setFontSize(8.5);
        doc.setTextColor(...Colors.textMute);
        doc.text(meta, margin, y + 6);
        y += 11;
      }
      if (instructionLines.length) {
        doc.setFont("helvetica", "normal").setFontSize(8.5);
        doc.setTextColor(...Colors.textMute);
        doc.text(instructionLines, margin, y + 6);
        y += instructionLines.length * 11;
      }
      y += rowGap;
    });
  } else {
    doc.setFont("helvetica", "italic").setFontSize(fieldFontSize);
    doc.setTextColor(...Colors.textMute);
    doc.text("No prescriptions recorded for this visit.", margin, y + 8);
    y += lineHeight + rowGap;
  }
  gap();

  // ---- Signature -----------------------------------------------------------
  // Reserve the whole block's height up front (title + image + fields) so it
  // moves to a fresh page as one piece instead of splitting — e.g. the
  // signature image stranded at the bottom of one page with its own label
  // fields orphaned onto an otherwise-empty next page.
  let signatureImage = null;
  if (signed && emr.signature_url) {
    try {
      signatureImage = await loadImageAsDataUrl(resolveMediaUrl(emr.signature_url));
    } catch {
      // If the signature image can't be fetched (e.g. offline), fall back
      // to the text record below rather than failing the whole download.
    }
  }
  const signatureBlockHeight = signed ? (signatureImage ? 40 + 6 + 11 : 0) + 20 + 20 : 18;
  ensureSpace(20 + signatureBlockHeight);
  sectionTitle("Signature");
  if (signed) {
    let imgBottom = y;
    if (signatureImage) {
      const drawHeight = 40;
      const drawWidth = Math.min(180, (signatureImage.width / signatureImage.height) * drawHeight);
      doc.addImage(signatureImage.dataUrl, signatureImage.format, margin, y, drawWidth, drawHeight);
      imgBottom = y + drawHeight;
    }
    y = imgBottom + 6;
    doc.setDrawColor(...Colors.cardBorder);
    doc.line(margin, y, margin + 180, y);
    y += 11;

    field("Signed by", `${emr.signed_by_name}${emr.signed_by_license ? ` · Lic. ${emr.signed_by_license}` : ""}`);
    // Explicit "given to patient" timestamp: the moment the doctor signed
    // and finalized the record is also the moment it was released/notified
    // to the patient (see sign_emr's notify() call) — there is no separate
    // "shared" event, so signed_at doubles as that timestamp here.
    row({ label: "Signed on", value: formatDateTime(emr.signed_at) }, { label: "Released to patient on", value: formatDateTime(emr.signed_at) });
  } else {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9.5);
    doc.setTextColor(...Colors.textMute);
    doc.text("This record has not yet been signed by the provider.", margin, y + 9);
    y += 20;
  }

  drawFooter();

  const fileSafeName = (emr.patient_name || "patient").replace(/[^a-z0-9]+/gi, "_");
  const fileDate = emr.signed_at ? new Date(emr.signed_at) : new Date();
  const fileDateStr = fileDate.toISOString().slice(0, 10);
  doc.save(`EMR_${fileSafeName}_${fileDateStr}.pdf`);
}

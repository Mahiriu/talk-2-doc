// The doctor's PDF copy of a signed medical record and the patient's current
// health history. Built client-side like the other PDFs (utils/emrPdf.js), from
// GET /emr/{id}/export, which is read fresh when the doctor presses Download.
//
// Contact details are left out on purpose, as in the consultation room: the
// patient is identified by name, birthdate, age and sex.
import { jsPDF } from "jspdf";
import { resolveMediaUrl } from "../api/axios";
import Logo from "../assets/logo.png";
import { ROS_SYSTEMS } from "../constants/reviewOfSystems";
import { loadImageAsDataUrl, loadLogoDataUrl, savePdf } from "./emrPdf";

const C = {
  green: [22, 163, 74],
  text: [31, 39, 49],
  mute: [92, 97, 102],
  rule: [226, 232, 240],
  panel: [247, 249, 251],
  red: [185, 28, 28],
};

const MARGIN = 48;
const LABEL_SIZE = 7.5;
const LABEL_HEIGHT = 12;
const FIELD_GAP = 11;

const formatDate = (value) => {
  if (!value) return "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
};

const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
    : "";

const capitalize = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : "");
const yesNo = (value) => (value === true ? "Yes" : value === false ? "No" : "");
const joinParts = (parts, separator = " · ") => parts.filter(Boolean).join(separator);

// PDF's built-in fonts only cover Western European characters (ñ is fine).
// Anything else would print as garbage, so it's spelled out or marked instead.
const REPLACEMENTS = new Map([
  ["\u2018", "'"], ["\u2019", "'"], ["\u201C", '"'], ["\u201D", '"'],
  ["\u2013", "-"], ["\u2014", "-"], ["\u2212", "-"], ["\u2022", "-"], ["\u2026", "..."],
  ["\u2192", "->"], ["\u2265", ">="], ["\u2264", "<="], ["\u2248", "~"],
  ["\u03BC", "\u00B5"], ["\u2103", "\u00B0C"], ["\u20B1", "PHP "], ["\u00A0", " "], ["\t", "    "],
]);
function printable(value) {
  let text = String(value ?? "").replace(/\r/g, "").normalize("NFC").replace(/\*\*/g, "");
  REPLACEMENTS.forEach((to, from) => {
    text = text.split(from).join(to);
  });
  return text
    .replace(/\p{Extended_Pictographic}|\uFE0F/gu, "")
    .replace(/[^\n\x20-\x7E\u00A1-\u00FF]/gu, "?")
    .trim();
}

function allergyText(source) {
  if (source?.nkda) return "No known drug allergies";
  return (source?.allergies || "").trim();
}

function socialText(social) {
  const s = social || {};
  const tobacco = joinParts(
    [s.tobacco_packs_per_day && `${s.tobacco_packs_per_day} pack(s) per day`, s.tobacco_years && `${s.tobacco_years} year(s)`],
    " for ",
  );
  const alcohol = s.alcohol_drinks_per ? joinParts([`${s.alcohol_drinks_per} drink(s)`, s.alcohol_period && `per ${s.alcohol_period}`], " ") : "";
  return { tobacco, alcohol, drugs: (s.drugs || "").trim() };
}

// Review of Systems as the form shows it: findings per system, then the
// systems reviewed and found normal. Systems not reviewed aren't listed.
function rosLines(checklist) {
  const positive = checklist?.positive || {};
  const normal = checklist?.normal || [];
  const findings = ROS_SYSTEMS.filter((sys) => positive[sys.key]?.length).map((sys) => {
    const labels = new Map(sys.symptoms);
    return { label: sys.label, value: positive[sys.key].map((code) => labels.get(code) || code).join(", ") };
  });
  const normalLabels = ROS_SYSTEMS.filter((sys) => normal.includes(sys.key)).map((sys) => sys.label);
  return { findings, normalLabels };
}

export async function downloadMedicalRecordPdf(data) {
  const { emr, health_history: history } = data;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const contentW = W - MARGIN * 2;
  const bottom = H - 58;
  let y = MARGIN;

  const setStyle = (size, style = "normal", color = C.text) => {
    doc.setFont("helvetica", style).setFontSize(size).setTextColor(...color);
  };
  const newPage = () => {
    doc.addPage();
    y = MARGIN;
  };
  // Starts a new page unless this much room is left. Taller blocks than a page
  // are drawn from where they are and break between lines.
  const ensure = (height) => {
    if (y + height > bottom && height < bottom - MARGIN) newPage();
  };
  const wrap = (text, width, size, style = "normal") => {
    setStyle(size, style);
    // A little narrower than the column: jsPDF's wrapping can run slightly over.
    return doc.splitTextToSize(printable(text), width - 4);
  };
  const lineHeight = (size) => size * 1.45;

  // Text is positioned by its baseline; `y` stays at the top of the next line.
  const drawLines = (lines, { x = MARGIN, size = 10, style = "normal", color = C.text } = {}) => {
    const lh = lineHeight(size);
    lines.forEach((line) => {
      if (y + lh > bottom) newPage();
      setStyle(size, style, color);
      doc.text(line, x, y + size);
      y += lh;
    });
  };
  const textHeight = (text, width, size = 10, style = "normal") => wrap(text, width, size, style).length * lineHeight(size);

  const drawLabel = (label, x = MARGIN) => {
    setStyle(LABEL_SIZE, "bold", C.mute);
    doc.text(printable(label).toUpperCase(), x, y + LABEL_SIZE);
    y += LABEL_HEIGHT;
  };

  // A labelled value; skipped when empty, so a record only prints what it has.
  const field = (label, value, { width = contentW, x = MARGIN, note = "" } = {}) => {
    if (!printable(value)) return;
    ensure((label ? LABEL_HEIGHT : 0) + Math.min(textHeight(value, width), lineHeight(10) * 3));
    if (label) drawLabel(label, x);
    drawLines(wrap(value, width, 10), { x });
    if (printable(note)) {
      y += 2;
      drawLines(wrap(note, width, 8.5, "italic"), { x, size: 8.5, style: "italic", color: C.mute });
    }
    y += FIELD_GAP;
  };

  // Short values side by side. The columns stay together on one page.
  const fieldRow = (cells) => {
    const filled = cells.filter(([, value]) => printable(value));
    if (!filled.length) return;
    const gap = 16;
    const width = (contentW - gap * (cells.length - 1)) / cells.length;
    const height = Math.max(...filled.map(([, value]) => textHeight(value, width))) + LABEL_HEIGHT;
    ensure(height);
    const top = y;
    filled.forEach(([label, value], i) => {
      y = top;
      const x = MARGIN + i * (width + gap);
      drawLabel(label, x);
      drawLines(wrap(value, width, 10), { x });
    });
    y = top + height + FIELD_GAP;
  };

  // Keeps a heading with the start of what follows it.
  const section = (title) => {
    ensure(70);
    y += 8;
    setStyle(10.5, "bold", C.green);
    doc.text(printable(title), MARGIN, y + 10.5);
    y += 16;
    doc.setDrawColor(...C.rule).setLineWidth(0.75);
    doc.line(MARGIN, y, W - MARGIN, y);
    y += 10;
  };

  const part = (number, title, subtitle) => {
    ensure(120);
    doc.setFillColor(...C.green);
    doc.roundedRect(MARGIN, y, contentW, 28, 4, 4, "F");
    setStyle(11, "bold", [255, 255, 255]);
    doc.text(`${number}. ${title}`, MARGIN + 12, y + 18.5);
    y += 28;
    if (subtitle) {
      y += 7;
      drawLines(wrap(subtitle, contentW, 8.5, "italic"), { size: 8.5, style: "italic", color: C.mute });
    }
    y += 8;
  };

  const emptyNote = (text) => {
    drawLines([text], { size: 9.5, style: "italic", color: C.mute });
    y += FIELD_GAP - 2;
  };

  // One numbered entry of a list. `lines` are its detail rows.
  const entry = (index, title, lines, { voidedReason = null } = {}) => {
    const textX = MARGIN + 18;
    const textW = contentW - 18;
    const details = lines.filter((l) => printable(l.text));
    const voidLine = voidedReason === null ? "" : joinParts(["Voided", voidedReason], ": ");
    const color = voidedReason === null ? C.text : C.mute;
    const height =
      textHeight(title, textW, 10, "bold") +
      details.reduce((sum, l) => sum + textHeight(`${l.label}${l.text}`, textW, 9.5), 0) +
      (voidLine ? textHeight(voidLine, textW, 9) : 0);
    ensure(height);
    const top = y;
    setStyle(10, "bold", C.green);
    doc.text(`${index}.`, MARGIN, top + 10);
    drawLines(wrap(title, textW, 10, "bold"), { x: textX, size: 10, style: "bold", color });
    details.forEach((l) => {
      drawLines(wrap(`${l.label}${l.text}`, textW, 9.5), { x: textX, size: 9.5, color: voidedReason === null ? C.text : C.mute });
    });
    if (voidLine) drawLines(wrap(voidLine, textW, 9, "bold"), { x: textX, size: 9, style: "bold", color: C.red });
    y += 9;
  };

  // ---- Letterhead
  doc.setFillColor(...C.green);
  doc.rect(0, 0, W, 5, "F");
  y = 30;
  try {
    const logo = await loadLogoDataUrl(Logo);
    doc.addImage(logo.dataUrl, logo.format, MARGIN, y, 16, 16);
  } catch {
    // decorative only
  }
  setStyle(12.5, "bold", [51, 65, 85]);
  doc.text("Talk2Doc", MARGIN + 22, y + 12);
  setStyle(8.5, "normal", C.mute);
  doc.text("Confidential", W - MARGIN, y + 12, { align: "right" });
  y += 34;
  setStyle(19, "bold");
  doc.text("Medical Record", MARGIN, y + 16);
  y += 26;
  setStyle(9.5, "normal", C.mute);
  doc.text(
    printable(joinParts([
      `Signed ${formatDateTime(emr.signed_at)}`,
      emr.amended_at && `Amended ${formatDate(emr.amended_at)}`,
      `Version ${emr.current_version}`,
    ])),
    MARGIN,
    y + 9.5,
  );
  y += 24;

  // ---- Patient and visit, in a tinted panel
  const panelTop = y;
  const rows = [
    [["Patient", emr.patient_name], ["Birthdate", formatDate(emr.patient_birthdate)]],
    [["Age", emr.patient_age != null ? `${emr.patient_age} years old` : ""], ["Sex", capitalize(emr.patient_gender)]],
    [["Date of visit", formatDate(data.visit_date)], ["Patient type", capitalize(emr.patient_type)]],
    [["Physician", joinParts([emr.doctor_name, data.doctor_specialization], ", ")], ["Facility", data.doctor_facility]],
  ];
  const panelPad = 14;
  const cellW = (contentW - panelPad * 2 - 16) / 2;
  const rowHeights = rows.map(([a, b]) => LABEL_HEIGHT + Math.max(textHeight(a[1] || "-", cellW), textHeight(b[1] || "-", cellW)) + 9);
  doc.setFillColor(...C.panel).setDrawColor(...C.rule).setLineWidth(0.75);
  doc.roundedRect(MARGIN, panelTop, contentW, rowHeights.reduce((a, b) => a + b, 0) + panelPad * 2 - 9, 6, 6, "FD");
  y = panelTop + panelPad;
  rows.forEach((cells, r) => {
    const top = y;
    cells.forEach(([label, value], i) => {
      y = top;
      const x = MARGIN + panelPad + i * (cellW + 16);
      drawLabel(label, x);
      drawLines(wrap(value || "-", cellW, 10), { x });
    });
    y = top + rowHeights[r];
  });
  y = panelTop + rowHeights.reduce((a, b) => a + b, 0) + panelPad * 2 - 9 + 18;

  // ================ Part 1: the record ================
  part(1, "Medical Record", "The consultation as the physician signed it, including any amendments.");

  const hasIllness = emr.chief_complaint || emr.hpi_onset || emr.hpi_description || emr.hpi_severity != null || emr.hpi_worse_when || emr.hpi_better_when;
  if (hasIllness) {
    section("History of Illness");
    field("Chief complaint", emr.chief_complaint);
    fieldRow([["Onset", emr.hpi_onset], ["Severity", emr.hpi_severity != null ? `${emr.hpi_severity} out of 10` : ""]]);
    field("Description", emr.hpi_description);
    fieldRow([["Worse when", emr.hpi_worse_when], ["Better when", emr.hpi_better_when]]);
  }

  const { findings, normalLabels } = rosLines(emr.ros_checklist);
  if (findings.length || normalLabels.length || emr.review_of_systems) {
    section("Review of Systems");
    findings.forEach(({ label, value }) => field(label, value));
    field("Reviewed and normal", normalLabels.join(", "));
    field("Other findings", emr.review_of_systems);
  }

  section("Assessment and Plan");
  field("Diagnosis", emr.diagnosis);
  field("Notes", emr.notes);

  section("Prescriptions");
  if (!data.prescriptions.length && !data.prescription_files.length) emptyNote("No medicines recorded for this visit.");
  data.prescriptions.forEach((rx, i) => {
    entry(i + 1, joinParts([rx.medication_name, rx.dosage], " "), [
      { label: "Take: ", text: joinParts([rx.frequency, rx.duration && `for ${rx.duration}`], " ") },
      { label: "Instructions: ", text: rx.instructions },
    ], { voidedReason: rx.voided_at ? rx.void_reason || "" : null });
  });

  data.prescription_files.forEach((file, i) => {
    entry(data.prescriptions.length + i + 1, file.file_name, [
      { label: "", text: `Uploaded prescription (${file.is_image ? "picture" : "document"}), added ${formatDate(file.created_at)}. The original is on the record in Talk2Doc.` },
    ], { voidedReason: file.voided_at ? file.void_reason || "" : null });
  });

  if (data.lab_requests.length) {
    section("Laboratory Requests");
    data.lab_requests.forEach((lab, i) => {
      entry(i + 1, joinParts([lab.reference, capitalize(lab.priority)]), [
        { label: "Tests: ", text: joinParts([...(lab.test_labels || []), lab.other_tests], ", ") },
        { label: "Clinical impression: ", text: lab.clinical_impression },
        { label: "Preparation: ", text: lab.preparation },
      ], { voidedReason: lab.voided_at ? lab.void_reason || "" : null });
    });
  }

  if (data.referrals.length) {
    section("Referrals");
    data.referrals.forEach((ref, i) => {
      entry(i + 1, joinParts([ref.reference, capitalize(ref.category), ref.receiving_facility]), [
        { label: "Refer to: ", text: joinParts([ref.receiving_doctor, ref.receiving_address, ref.receiving_contact], ", ") },
        { label: "Reason: ", text: joinParts([...(ref.reason_labels || []), ref.reason_details], ", ") },
        { label: "Working impression: ", text: ref.working_impression },
        { label: "Clinical history: ", text: ref.clinical_history },
        { label: "Treatment given: ", text: ref.treatment_given },
      ], { voidedReason: ref.voided_at ? ref.void_reason || "" : null });
    });
  }

  // Signature: the name and license identify the doctor even if the image can't load.
  let signature = null;
  if (emr.signature_url) {
    try {
      signature = await loadImageAsDataUrl(resolveMediaUrl(emr.signature_url), 6000);
    } catch {
      signature = null;
    }
  }
  const signatureH = 44;
  section("Physician's Signature");
  ensure(signatureH + 60);
  if (signature) {
    const drawW = Math.min(170, (signature.width / signature.height) * signatureH);
    doc.addImage(signature.dataUrl, signature.format, MARGIN, y, drawW, signatureH);
    y += signatureH + 4;
  }
  doc.setDrawColor(...C.text).setLineWidth(0.75);
  doc.line(MARGIN, y, MARGIN + 220, y);
  y += 5;
  drawLines([printable(emr.signed_by_name || emr.doctor_name)], { size: 10, style: "bold" });
  const license = emr.signed_by_license || emr.doctor_license_number;
  if (license) drawLines([printable(`PRC Lic. No.: ${license}`)], { size: 9, color: C.mute });
  drawLines([printable(`Digitally signed ${formatDateTime(emr.signed_at)}`)], { size: 9, color: C.mute });
  y += FIELD_GAP;

  if (data.revisions.length) {
    section("Amendment History");
    data.revisions.forEach((rev, i) => {
      entry(i + 1, joinParts([`${rev.kind_label} (version ${rev.version})`, formatDateTime(rev.created_at)]), [
        { label: "By: ", text: rev.changed_by_name },
        { label: "Reason: ", text: rev.reason },
      ]);
    });
  }

  // ================ Part 2: the health history ================
  // Current values. Where this signed record says something else, that's shown
  // under the field: both are true, for different dates.
  const source = history || emr;
  y += 8;
  part(
    2,
    "Patient's Health History",
    history
      ? `Current as of ${formatDateTime(history.updated_at)}. Where this visit recorded something different, it's noted under the field.`
      : "As recorded at this visit. No separate health history is on file.",
  );

  const visitNote = (current, atVisit) =>
    printable(atVisit) && printable(atVisit) !== printable(current) ? `Recorded at this visit: ${atVisit}` : "";
  const historyField = (label, current, atVisit, { required = false } = {}) => {
    const note = visitNote(current, atVisit);
    if (printable(current)) {
      field(label, current, { note });
    } else if (required || note) {
      field(label, "Not recorded", { note });
    }
  };

  section("Allergies");
  historyField("", allergyText(source), allergyText(emr), { required: true });

  section("Past Medical and Surgical");
  historyField("", source.past_medical_surgical, emr.past_medical_surgical, { required: true });

  const social = socialText(source.social_history);
  const socialAtVisit = socialText(emr.social_history);
  if (Object.values(social).some(Boolean) || Object.values(socialAtVisit).some(Boolean)) {
    section("Social History");
    historyField("Tobacco", social.tobacco, socialAtVisit.tobacco);
    historyField("Alcohol", social.alcohol, socialAtVisit.alcohol);
    historyField("Drugs", social.drugs, socialAtVisit.drugs);
  }

  const reproductive = [source.is_pregnant, source.is_breastfeeding, source.lmp, emr.is_pregnant, emr.is_breastfeeding, emr.lmp];
  if (reproductive.some((v) => v !== null && v !== undefined && v !== "")) {
    section("Reproductive and Maternal Health");
    historyField("Pregnant", yesNo(source.is_pregnant), yesNo(emr.is_pregnant));
    historyField("Breast-feeding", yesNo(source.is_breastfeeding), yesNo(emr.is_breastfeeding));
    historyField("Last menstrual period", formatDate(source.lmp), formatDate(emr.lmp));
  }

  if (source.pharmacy || emr.pharmacy || emr.room) {
    section("Pharmacy and Clinic");
    historyField("Preferred pharmacy", source.pharmacy, emr.pharmacy);
    field("Room / unit at this visit", emr.room);
  }

  if (data.other_visits.length) section("Other Consultations with This Physician");
  data.other_visits.forEach((visit, i) => {
    entry(i + 1, joinParts([formatDate(visit.visit_date), visit.title]), [
      { label: "Diagnosis: ", text: visit.diagnosis },
      { label: "Medicines: ", text: visit.medicines.join(", ") },
    ]);
  });

  // ---- Every page says whose record it is, and which page of how many.
  const pages = doc.getNumberOfPages();
  for (let n = 1; n <= pages; n += 1) {
    doc.setPage(n);
    doc.setDrawColor(...C.rule).setLineWidth(0.75);
    doc.line(MARGIN, H - 42, W - MARGIN, H - 42);
    setStyle(7.5, "normal", C.mute);
    doc.text(
      printable(joinParts([
        emr.patient_name,
        emr.patient_birthdate && `Born ${formatDate(emr.patient_birthdate)}`,
        `Record #${emr.id}`,
        `Generated ${formatDateTime(data.generated_at)}`,
      ])),
      MARGIN,
      H - 30,
    );
    doc.text(`Page ${n} of ${pages}`, W - MARGIN, H - 30, { align: "right" });
  }

  const title = `Medical Record - ${printable(emr.patient_name)}`;
  doc.setProperties({ title, subject: "Medical record and health history", author: "Talk2Doc" });
  const safeName = (emr.patient_name || "patient").normalize("NFD").replace(/[\u0300-\u036F]/g, "").replace(/[^a-z0-9]+/gi, "_");
  savePdf(doc, `Medical_Record_${safeName}_${data.visit_date || String(emr.signed_at).slice(0, 10)}.pdf`);
}

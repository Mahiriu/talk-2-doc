// Marks notes that AI Scribe drafted, so the record says where they came from
// and the doctor is asked to review them again before signing (EmrForm).
export const AI_SCRIBE_MARK = "Drafted with AI Scribe and reviewed by the doctor before saving.";

export const hasAiScribeContent = (text) => String(text || "").includes("Drafted with AI Scribe");

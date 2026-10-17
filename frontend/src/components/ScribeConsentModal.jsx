import { Captions, ShieldCheck } from "lucide-react";

// Shown to the patient the first time they try to join a meet, before the
// call opens. The doctor is told which way the patient answered (see the
// toast in WaitingRoom and CallStub's scribe button tooltip), but the answer
// doesn't disable anything — AI Scribe stays available to the doctor for
// their own notes either way. The copy below is worded so it doesn't
// promise otherwise.
export default function ScribeConsentModal({ open, doctorName, onAccept, onDecline, busy }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-6">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl animate-modal-in sm:max-w-md sm:p-8">
        <span
          className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full sm:h-14 sm:w-14"
          style={{ background: "#eef2ff" }}
        >
          <Captions size={26} style={{ color: "#6366f1" }} />
        </span>

        <h2 className="text-base font-bold text-gray-900 sm:text-lg">Use AI Scribe for this visit?</h2>
        <p className="mt-2 text-sm text-gray-600">
          {doctorName || "Your doctor"} would like to use <strong>AI Scribe</strong> during this call.
        </p>

        <div className="mt-4 rounded-xl bg-slate-50 p-3.5 text-left text-sm text-gray-600 sm:p-4">
          <p>In simple terms, AI Scribe:</p>
          <ul className="mt-2 space-y-1.5">
            <li className="flex gap-2">
              <span aria-hidden="true">•</span>
              <span>Listens to the conversation and writes it down as text while you talk.</span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true">•</span>
              <span>Helps your doctor turn that into quick notes for your medical record.</span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden="true">•</span>
              <span>Only your doctor can see it — it's just here to save them time typing.</span>
            </li>
          </ul>
        </div>

        <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-gray-400">
          <ShieldCheck size={13} />
          You can say no — declining guarantees that no recording or transcription will occur during this session.
        </p>

        <div className="mt-6 flex flex-col gap-2 sm:flex-row-reverse">
          <button
            type="button"
            onClick={onAccept}
            disabled={busy}
            className="flex-1 rounded-lg px-5 py-2.5 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-60"
            style={{ backgroundColor: "#14b8a6" }}
          >
            {busy ? "Saving…" : "Allow AI Scribe"}
          </button>
          <button
            type="button"
            onClick={onDecline}
            disabled={busy}
            className="flex-1 rounded-lg border px-5 py-2.5 text-sm font-semibold text-gray-600 transition hover:bg-gray-50 disabled:opacity-60"
            style={{ borderColor: "#e5e7eb" }}
          >
            No, thanks
          </button>
        </div>
      </div>
    </div>
  );
}

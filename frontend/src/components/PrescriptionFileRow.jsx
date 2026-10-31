import { ExternalLink, FileText } from "lucide-react";
import { resolveMediaUrl } from "../api/axios";

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// A prescription uploaded as a picture or a document: on the doctor's record
// form and in the patient's My Records. `children` holds any extra actions.
export default function PrescriptionFileRow({ file, children }) {
  const url = resolveMediaUrl(file.url);
  const voided = Boolean(file.voided_at);
  return (
    <div className={`flex items-center gap-3 ${voided ? "opacity-70" : ""}`}>
      {file.is_image ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="shrink-0" aria-label={`Open ${file.file_name}`}>
          <img src={url} alt="" className="h-12 w-12 rounded-lg border border-slate-200 object-cover" />
        </a>
      ) : (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
          <FileText size={18} aria-hidden="true" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm font-semibold text-slate-800 ${voided ? "line-through" : ""}`} title={file.file_name}>
          {file.file_name}
        </p>
        <p className="text-xs text-slate-500">
          {file.is_image ? "Picture" : "Document"} · {formatSize(file.file_size)}
        </p>
        {!voided && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
          >
            <ExternalLink size={12} aria-hidden="true" />
            Open
          </a>
        )}
        {voided && (
          <p className="mt-0.5 text-xs font-medium text-red-600">Voided{file.void_reason ? ` · ${file.void_reason}` : ""}</p>
        )}
      </div>
      {children}
    </div>
  );
}

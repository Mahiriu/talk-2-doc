import { useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";

// Small self-dismissing pop-up, stacked bottom-right. Used for out-of-band
// events the user should notice but shouldn't have to acknowledge (e.g. the
// patient's AI Scribe consent decision arriving while the doctor is mid-call).
export default function Toast({ toasts, onDismiss }) {
  if (!toasts.length) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[200] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-4 sm:items-end">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={() => onDismiss(t.id)} />
      ))}
    </div>
  );
}

function ToastItem({ toast, onDismiss }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    requestAnimationFrame(() => setVisible(true));
    const hide = setTimeout(() => setVisible(false), 4200);
    const remove = setTimeout(onDismiss, 4500);
    return () => {
      clearTimeout(hide);
      clearTimeout(remove);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isSuccess = toast.variant !== "error";
  const Icon = isSuccess ? CheckCircle2 : XCircle;

  return (
    <div
      role="status"
      className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl bg-white p-3.5 shadow-lg transition-all duration-300 ease-out sm:w-96 ${
        visible ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
      }`}
      style={{ border: "1px solid #eef0f2" }}
    >
      <Icon size={20} className="mt-0.5 shrink-0" style={{ color: isSuccess ? "#16a34a" : "#dc2626" }} />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-gray-900">{toast.title}</p>
        {toast.message && <p className="mt-0.5 text-xs text-gray-500">{toast.message}</p>}
      </div>
    </div>
  );
}

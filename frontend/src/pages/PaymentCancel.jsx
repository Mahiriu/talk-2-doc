import TestModeBanner from "../components/TestModeBanner";
import { useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { XCircle, Loader2 } from "lucide-react";
import { startCheckout } from "../api/paymentHandler";
import { updateAppointmentStatus } from "../api/doctorAppointmentHandler";
import { useRoleGuard } from "../hooks/useRoleGuard";

const Colors = {
  green: "#2bb673",
  muted: "#6b7280",
  red: "#e23d3d",
};

export default function PaymentCancel() {
  useRoleGuard(["patient"]);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const appointmentId = searchParams.get("appointment");

  const [retrying, setRetrying] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");

  const retryPayment = async () => {
    if (!appointmentId || retrying) return;
    setRetrying(true);
    setError("");
    try {
      const { checkout_url } = await startCheckout(appointmentId);
      window.location.href = checkout_url;
    } catch (err) {
      setError(err.message);
      setRetrying(false);
    }
  };

  // Leaving without paying — free up the slot instead of leaving an unpaid
  // booking sitting around. Best-effort: still navigate away even if the
  // appointment was already cancelled/expired server-side.
  const goToAppointments = async () => {
    if (leaving) return;
    setLeaving(true);
    if (appointmentId) {
      try {
        await updateAppointmentStatus(appointmentId, { status: "cancelled", reason: "Payment cancelled by patient" });
      } catch {
        // Already cancelled/expired or otherwise not cancellable — fine, just move on.
      }
    }
    navigate("/appointments");
  };

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-100 text-slate-800">
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-sm p-8 text-center">
          <TestModeBanner className="mb-5" />
          <XCircle size={48} className="mx-auto mb-4" style={{ color: Colors.red }} />
          <h2 className="text-lg font-bold mb-1">Payment cancelled</h2>
          <p className="text-sm mb-6" style={{ color: Colors.muted }}>
            Your appointment slot is being held, but it isn't confirmed until payment goes through.
          </p>

          {error && (
            <p className="mb-4 text-sm" style={{ color: Colors.red }}>
              {error}
            </p>
          )}

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={!appointmentId || retrying}
              onClick={retryPayment}
              className="inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90 disabled:opacity-50"
              style={{ backgroundColor: Colors.green }}
            >
              {retrying && <Loader2 size={16} className="animate-spin" />}
              Try payment again
            </button>
            <button
              type="button"
              disabled={leaving}
              onClick={goToAppointments}
              className="inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2 text-sm font-semibold transition active:brightness-90 disabled:opacity-50"
              style={{ color: Colors.muted }}
            >
              {leaving && <Loader2 size={16} className="animate-spin" />}
              Go to my appointments
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

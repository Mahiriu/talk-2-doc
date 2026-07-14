import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { XCircle, Loader2 } from "lucide-react";
import { startCheckout } from "../api/paymentHandler";
import { useRoleGuard } from "../hooks/useRoleGuard";
import Navbar from "../components/Navbar";

const Colors = {
  green: "#2bb673",
  muted: "#6b7280",
  red: "#e23d3d",
};

export default function PaymentCancel() {
  useRoleGuard(["patient"]);
  const [searchParams] = useSearchParams();
  const appointmentId = searchParams.get("appointment");

  const [retrying, setRetrying] = useState(false);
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

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-100 text-slate-800">
      <Navbar active="dashboard" />
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-sm p-8 text-center">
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
            <Link
              to="/appointments"
              className="inline-block rounded-lg px-5 py-2 text-sm font-semibold transition active:brightness-90"
              style={{ color: Colors.muted }}
            >
              Go to my appointments
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

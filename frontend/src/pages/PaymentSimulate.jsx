import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FlaskConical, Loader2 } from "lucide-react";
import { simulatePayment } from "../api/paymentHandler";
import { useRoleGuard } from "../hooks/useRoleGuard";

// Simulation mode's stand-in for PayMongo's hosted checkout page: the tester
// picks whether the payment succeeds or fails, and is sent to the same
// success/cancel pages a real checkout returns to.
export default function PaymentSimulate() {
  useRoleGuard(["patient"]);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const appointmentId = searchParams.get("appointment");
  const paymentId = searchParams.get("payment");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const finish = async (outcome) => {
    setBusy(outcome);
    setError("");
    try {
      await simulatePayment(paymentId, outcome);
      navigate(`/payment/${outcome === "paid" ? "success" : "cancel"}?appointment=${appointmentId}`, { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy("");
    }
  };

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm">
        <FlaskConical size={36} className="mx-auto text-amber-500" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-bold text-slate-900">Simulated checkout</h1>
        <p className="mt-1 text-sm text-slate-600">
          Payments are running in simulation mode, so no money is charged. Choose how this payment should end.
        </p>
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={!!busy || !paymentId}
            onClick={() => finish("paid")}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
          >
            {busy === "paid" && <Loader2 size={16} className="animate-spin" />}
            Payment succeeds
          </button>
          <button
            type="button"
            disabled={!!busy || !paymentId}
            onClick={() => finish("failed")}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {busy === "failed" && <Loader2 size={16} className="animate-spin" />}
            Payment fails
          </button>
        </div>
      </div>
    </div>
  );
}

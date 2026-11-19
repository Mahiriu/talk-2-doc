import TestModeBanner from "../components/TestModeBanner";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2, Mail, XCircle } from "lucide-react";
import { getPaymentStatus } from "../api/paymentHandler";
import { useRoleGuard } from "../hooks/useRoleGuard";

const Colors = {
  green: "#2bb673",
  muted: "#6b7280",
  red: "#e23d3d",
};

// PayMongo settles a payment asynchronously (its webhook call to our backend
// can lag a second or two behind the browser redirect back here), so this
// page polls briefly instead of trusting the very first check.
const POLL_INTERVAL_MS = 2000;
const MAX_POLLS = 8;

export default function PaymentSuccess() {
  useRoleGuard(["patient"]);
  const [searchParams] = useSearchParams();
  const appointmentId = searchParams.get("appointment");
  const navigate = useNavigate();

  const [state, setState] = useState("checking"); // checking | paid | pending | error
  // Paying for a booking the doctor accepted confirms it; one paid before the
  // doctor's answer (the old order) still waits on them.
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const pollCount = useRef(0);

  useEffect(() => {
    if (!appointmentId) {
      setState("error");
      setError("Missing appointment reference.");
      return;
    }

    let active = true;
    let timer = null;

    const check = async () => {
      try {
        const data = await getPaymentStatus(appointmentId);
        if (!active) return;
        if (data.is_paid) {
          // A "Consult now" payment puts the patient in line: show their place.
          if (data.status === "queued" || data.kind === "on_demand") {
            navigate(`/queue/${appointmentId}`, { replace: true });
            return;
          }
          setConfirmed(data.status === "confirmed");
          setState("paid");
          return;
        }
        pollCount.current += 1;
        if (pollCount.current >= MAX_POLLS) {
          setState("pending");
          return;
        }
        timer = setTimeout(check, POLL_INTERVAL_MS);
      } catch (err) {
        if (!active) return;
        setState("error");
        setError(err.message);
      }
    };

    check();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [appointmentId, navigate]);

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-100 text-slate-800">
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-sm p-8 text-center">
          <TestModeBanner className="mb-5" />
          {state === "checking" && (
            <>
              <Loader2 size={40} className="mx-auto mb-4 animate-spin" style={{ color: Colors.green }} />
              <h2 className="text-lg font-bold mb-1">Confirming your payment…</h2>
              <p className="text-sm" style={{ color: Colors.muted }}>
                This only takes a moment.
              </p>
            </>
          )}

          {state === "paid" && (
            <>
              <CheckCircle2 size={48} className="mx-auto mb-4" style={{ color: Colors.green }} />
              <h2 className="text-lg font-bold mb-1">{confirmed ? "Appointment Confirmed" : "Payment Received"}</h2>
              <p className="text-sm mb-4" style={{ color: Colors.muted }}>
                {confirmed
                  ? "Your payment was received and your appointment is confirmed. The room opens from My Appointments when it's time."
                  : "Your payment is securely held while awaiting confirmation from your doctor. You'll receive a notification once accepted."}
              </p>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-6 text-left">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-green-100 text-green-700 mt-0.5 shrink-0">
                    <Mail size={18} />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      Proof of Payment Sent to Email
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Your proof of payment has been sent to your registered email address with a downloadable PDF attachment.
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex justify-center">
                <Link
                  to="/appointments"
                  className="inline-block rounded-lg px-6 py-2.5 text-sm font-semibold text-white transition active:brightness-90 shadow-sm"
                  style={{ backgroundColor: Colors.green }}
                >
                  View my appointments
                </Link>
              </div>
            </>
          )}

          {state === "pending" && (
            <>
              <Loader2 size={40} className="mx-auto mb-4" style={{ color: Colors.green }} />
              <h2 className="text-lg font-bold mb-1">Still processing</h2>
              <p className="text-sm mb-6" style={{ color: Colors.muted }}>
                Your payment is still being confirmed. This can take a little longer — check your
                appointments in a bit, it'll update automatically once confirmed.
              </p>
              <Link
                to="/appointments"
                className="inline-block rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90"
                style={{ backgroundColor: Colors.green }}
              >
                View my appointments
              </Link>
            </>
          )}

          {state === "error" && (
            <>
              <XCircle size={48} className="mx-auto mb-4" style={{ color: Colors.red }} />
              <h2 className="text-lg font-bold mb-1">Something went wrong</h2>
              <p className="text-sm mb-6" style={{ color: Colors.muted }}>
                {error || "We couldn't confirm your payment status."}
              </p>
              <Link
                to="/appointments"
                className="inline-block rounded-lg px-5 py-2 text-sm font-semibold text-white transition active:brightness-90"
                style={{ backgroundColor: Colors.green }}
              >
                View my appointments
              </Link>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

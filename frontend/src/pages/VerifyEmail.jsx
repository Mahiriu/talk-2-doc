import React, { useEffect, useState, useRef } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import api from "../api/axios";
import Logo from "../assets/logo.png";
import { CheckCircle, XCircle } from "lucide-react";

const PAGE_BG = "linear-gradient(135deg, #f0f7f9 0%, #e1eff2 100%)";

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const rawToken = searchParams.get("token");
  const token = rawToken ? rawToken.replace(/ /g, "+") : "";
  
  const [status, setStatus] = useState("verifying");
  const [message, setMessage] = useState("Please wait while we verify your account...");
  
  const hasFired = useRef(false);

  useEffect(() => {
    if (!token) {
      setStatus("error");
      setMessage("Invalid verification link.");
      return;
    }

    if (hasFired.current) return;
    hasFired.current = true;

    api.post("/accounts/verify-email", { token })
      .then(() => {
        setStatus("success");
        setMessage("Account verified successfully! Redirecting you to login...");
        setTimeout(() => {
          navigate("/login", { replace: true });
        }, 3000);
      })
      .catch((err) => {
        setStatus("error");
        setMessage(
          typeof err.response?.data?.detail === "string"
            ? err.response.data.detail
            : "Verification failed. The link might be expired or invalid."
        );
      });
  }, [token, navigate]);

  return (
    <div className="flex min-h-screen flex-col font-sans" style={{ background: PAGE_BG }}>
      <header className="px-5 py-4 sm:px-7">
        <Link to="/" className="flex w-fit items-center gap-2">
          <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
          <span className="text-xl font-semibold text-slate-600/90">Talk2Doc</span>
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-md rounded-2xl bg-white px-7 py-10 shadow-xl ring-1 ring-black/5 text-center">
          {status === "verifying" && (
            <div className="flex flex-col items-center">
              <div className="mb-4 h-12 w-12 animate-spin rounded-full border-4 border-slate-100 border-t-teal-500" />
              <h1 className="text-xl font-bold text-gray-900">Verifying Account</h1>
              <p className="mt-2 text-sm text-gray-500">{message}</p>
            </div>
          )}

          {status === "success" && (
            <div className="flex flex-col items-center">
              <CheckCircle className="mb-4 h-12 w-12 text-teal-500" />
              <h1 className="text-xl font-bold text-gray-900">Success!</h1>
              <p className="mt-2 text-sm text-gray-500">{message}</p>
            </div>
          )}

          {status === "error" && (
            <div className="flex flex-col items-center">
              <XCircle className="mb-4 h-12 w-12 text-red-500" />
              <h1 className="text-xl font-bold text-gray-900">Verification Failed</h1>
              <p className="mt-2 text-sm text-gray-500">{message}</p>
              <button
                onClick={() => navigate("/login")}
                className="mt-6 rounded-full bg-teal-500 px-6 py-2 text-sm font-medium text-white transition hover:bg-teal-600"
              >
                Go to Login
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

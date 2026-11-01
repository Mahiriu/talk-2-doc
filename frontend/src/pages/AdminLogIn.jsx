import React, {useState, useEffect} from 'react';
import { Eye, EyeOff } from "lucide-react";
import Logo from "../assets/logo.png";
import { Link, useNavigate } from "react-router-dom";
import { loginAdmin, extractError } from "../api/authService"; // <-- service layer
import { loadSession, saveSession, clearSession } from "../utils/sessionForm";
import StatusModal from "../components/StatusModal";
import { readLogoutReason, clearLogoutReason } from "../utils/logoutReason";
import ForgotPasswordModal from "../components/ForgotPasswordModal";
import LoginCodeModal from "../components/LoginCodeModal";

const SESSION_KEY = "t2d_staff_login";

const page_color = "linear-gradient(150deg, #d4efe8 0%, #b4e3d9 48%, #84cfc2 100%)";
const link = "#2F80ED";
const blue_button = "#5B9BD5";

function LogoDisplay() {
    return (
        <div className="flex items-center gap-2 select-none">
      <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
    );
}

const inputs = "w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-300 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isValidEmail = (value) => EMAIL_REGEX.test(value);

const defaultLoginSession = { email: "" };

export default function AdminLogIn() {
    const [saved] = useState(() => loadSession(SESSION_KEY, defaultLoginSession));
    const [email, setEmail] = useState(saved.email);
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [emailError, setEmailError] = useState("");
    const [passwordError, setPasswordError] = useState("");
    const [loading, setLoading] = useState(false);
    const [showPass, setShowPass] = useState(false);
    const [statusModal, setStatusModal] = useState(null);
    const [forgotOpen, setForgotOpen] = useState(false);
    const [pendingLogin, setPendingLogin] = useState(null); // waiting on the emailed code

    const navigate = useNavigate();

    useEffect(() => {
        // Never the password: it would sit readable in the browser. This also
        // overwrites one saved here by an earlier version of this page.
        saveSession(SESSION_KEY, { email });
    }, [email]);

    // Why the app logged this admin out (session expired, inactivity), if it did.
    useEffect(() => {
        const logoutReason = readLogoutReason();
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (logoutReason) setStatusModal({ status: "error", ...logoutReason });
    }, []);

    const handleEmailChange = (e) => {
        const value = e.target.value;
        setEmail(value);
        if (emailError) {
            setEmailError(value === "" || isValidEmail(value) ? "" : "Please enter a valid email address.");
        }
    };

    const handleEmailBlur = () => {
        setEmailError(email !== "" && !isValidEmail(email) ? "Please enter a valid email address." : "");
    };

    const handlePasswordChange = (e) => {
        const value = e.target.value;
        setPassword(value);
        if (passwordError && value !== "") {
            setPasswordError("");
        }
    };

    const handlePasswordBlur = () => {
        setPasswordError(password === "" ? "Please enter your password." : "");
    };

    // Separate endpoint from the patient/doctor login() — the backend only
    // ever returns a staff user here (or a 403), so there's no role branch
    // to figure out where to redirect.
    const helperSignIn = async () => {
        setError("");

        const emailValid = isValidEmail(email);
        const passwordValid = password !== "";

        setEmailError(emailValid ? "" : "Please enter a valid email address.");
        setPasswordError(passwordValid ? "" : "Please enter your password.");

        if (!emailValid || !passwordValid) return;

        setLoading(true);
        setStatusModal({ status: "loading", title: "Logging you in...", message: "Please wait a moment." });
        try {
            setPendingLogin(await loginAdmin(email, password));
            setStatusModal(null);
        } catch (err) {
            setStatusModal(null);
            setError(extractError(err));
        } finally {
            setLoading(false);
        }
    };

    const finishLogin = () => {
        setPendingLogin(null);
        clearSession(SESSION_KEY);
        setStatusModal({ status: "success", title: "You are successfully logged in!" });
        setTimeout(() => {
            navigate("/admin-dashboard");
        }, 900);
    };

    const handleForgotPasswordClick = () => {
        setError("");
        const trimmed = email.trim();
        if (!trimmed) {
            setEmailError("Please enter your email address first before resetting password.");
            return;
        }
        if (!isValidEmail(trimmed)) {
            setEmailError("Please enter a valid email address.");
            return;
        }
        setEmailError("");
        setForgotOpen(true);
    };

    return (
        <div data-portal="admin" className="relative flex min-h-screen w-full items-center justify-center px-4 py-16"
        style={{ background: page_color }}>

      <div className="absolute left-5 top-5 sm:left-8 sm:top-6">
        <Link to="/">
          <LogoDisplay />
        </Link>
      </div>

      {/* Same card style as the patient / doctor log-in (LogIn.jsx), but
          narrower: this form has no Google button row to fill the width. */}
      <div className="w-full max-w-lg rounded-2xl bg-white px-7 py-7 shadow-xl ring-1 ring-black/5 sm:px-9 sm:py-9">
        <div className="text-center">
             <h1 className="text-3xl font-bold text-gray-900">Admin Log In</h1>
          <p className="mt-1.5 text-sm text-gray-400">
            Sign in to the Talk2Doc admin portal
          </p>
        </div>

        <div className="mt-6">
            <label className="block text-sm font-semibold text-gray-700 mb-1.5">Email</label>
            <input
                type="email"
                value={email}
                onChange={handleEmailChange}
                onBlur={handleEmailBlur}
                className={inputs}
                placeholder="you@example.com"
            />
            {emailError && (
                <p className="mt-1.5 text-xs text-red-500">{emailError}</p>
            )}
        </div>

        <div className="mt-4">
            <label className="block text-sm font-semibold text-gray-700 mb-1.5">Password</label>
            <div className="relative">
                <input
                    type={showPass ? "text" : "password"}
                    value={password}
                    onChange={handlePasswordChange}
                    onBlur={handlePasswordBlur}
                    className={inputs + " pr-10 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"}
                    placeholder="Enter your password"
                />
                <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                >
                    {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
            </div>
            {passwordError && (
                <p className="mt-1.5 text-xs text-red-500">{passwordError}</p>
            )}
        </div>

        <div className="mt-2 text-right">
             <button type="button" onClick={handleForgotPasswordClick} className="text-xs font-semibold hover:underline" style={{ color: link }}>
            Forgot Password?
          </button>
        </div>

        {error && (
            <p className="mt-4 text-center text-sm text-red-500">{error}</p>
        )}

        <div className="mt-6 flex justify-center">
            <button
            type="button"
            onClick={helperSignIn}
            disabled={loading}
            className="rounded-lg px-16 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 active:scale-95 disabled:opacity-60"
            style={{ background: blue_button }}>
                {loading ? "Signing in..." : "Log In"}
            </button>
        </div>

      </div>

      <StatusModal
        open={Boolean(statusModal)}
        status={statusModal?.status}
        title={statusModal?.title}
        message={statusModal?.message}
        accent={blue_button}
        onClose={() => {
            clearLogoutReason();
            setStatusModal(null);
        }}
      />

      <LoginCodeModal
        open={Boolean(pendingLogin)}
        email={email.trim()}
        login={pendingLogin}
        accent={blue_button}
        onClose={() => setPendingLogin(null)}
        onVerified={finishLogin}
      />

      <ForgotPasswordModal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        loginCredentialEmail={email.trim()}
      />
        </div>
    )
}

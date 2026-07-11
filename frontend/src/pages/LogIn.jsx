import React, {useState, useEffect} from 'react';
import { Eye, EyeOff } from "lucide-react";
import Logo from "../assets/logo.png";
import { Link, useNavigate } from "react-router-dom";
import { login, extractError } from "../api/authService"; // <-- service layer
import { loadSession, saveSession, clearSession } from "../utils/sessionForm";
import StatusModal from "../components/StatusModal";
import ForgotPasswordModal from "../components/ForgotPasswordModal";

const SESSION_KEY = "t2d_login";

const page_color = "linear-gradient(150deg, #d4efe8 0%, #b4e3d9 48%, #84cfc2 100%)";
const blue_border = "#2E9FE6";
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

function GoogleIcon() {
    return (
        <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571l6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </svg>
    );
}

const inputs = "w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-300 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isValidEmail = (value) => EMAIL_REGEX.test(value);

const defaultLoginSession = { email: "", password: "" };

export default function LogIn() {
    const [saved] = useState(() => loadSession(SESSION_KEY, defaultLoginSession));
    const [email, setEmail] = useState(saved.email);
    const [password, setPassword] = useState(saved.password);
    const [error, setError] = useState("");
    const [emailError, setEmailError] = useState("");
    const [passwordError, setPasswordError] = useState("");
    const [loading, setLoading] = useState(false);
    const [showPass, setShowPass] = useState(false);
    const [statusModal, setStatusModal] = useState(null);
    const [forgotOpen, setForgotOpen] = useState(false);

    const navigate = useNavigate();

    useEffect(() => {
        saveSession(SESSION_KEY, { email, password });
    }, [email, password]);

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

    // The component only cares about UI state. The actual network call,
    // token storage, and error parsing all live in the service. Whether the
    // password actually matches the one set at registration can only be
    // verified server-side (passwords are hashed) — that comes back as a 401
    // ("Invalid Credentials") and is surfaced via `error` below.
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
            const data = await login(email, password);   // <-- one clean call
            clearSession(SESSION_KEY);
            setStatusModal({ status: "success", title: "You are successfully logged in!" });
            setTimeout(() => {
                navigate(data.user.role === "doctor" ? "/doctor-dashboard" : "/patient-dashboard");
            }, 900);
        } catch (err) {
            setStatusModal(null);
            setError(extractError(err));    // <-- readable message from service, e.g. wrong password
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="relative flex min-h-screen w-full items-center justify-center px-4 py-16"
        style={{ background: page_color }}>

      <div className="absolute left-5 top-5 sm:left-8 sm:top-6">
        <Link to="/">
          <LogoDisplay />
        </Link>
      </div>

      <div className="w-full max-w-md rounded-xl bg-white p-7 shadow-lg sm:p-9"
      style={{border: `2px solid ${blue_border}`}}>
        <div className="text-center">
             <h1 className="text-3xl font-bold text-gray-900">Log In</h1>
          <p className="mt-1.5 text-sm text-gray-400">
            Provide your credentials to log in to Talk2Doc
          </p>
        </div>

        <button
        type="button"
        className="mt-6 flex w-full items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium transition hover:bg-gray-50"
        style={{color: link}}>
            <GoogleIcon/>
            Continue with Google
        </button>
        
        <div className="my-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-gray-200" />
          <span className="text-xs text-gray-400">Or continue with email</span>
          <span className="h-px flex-1 bg-gray-200" />
        </div>

        <div>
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
             <button type="button" onClick={() => setForgotOpen(true)} className="text-xs font-semibold hover:underline" style={{ color: link }}>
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

        <p className="mt-5 text-center text-sm text-gray-500">
            Don't have an account as Patient?{" "}
            <Link to="/patient-register" className="font-semibold hover:underline" style={{ color: link }}>
            Register here
          </Link>
        </p>

        <p className="mt-5 text-center text-sm text-gray-500">
            Don't have an account as Doctor?{" "}
            <Link to="/doctor-register" className="font-semibold hover:underline" style={{ color: link }}>
            Register here
          </Link>
        </p>

      </div>

      <StatusModal
        open={Boolean(statusModal)}
        status={statusModal?.status}
        title={statusModal?.title}
        message={statusModal?.message}
        accent={blue_button}
      />

      <ForgotPasswordModal open={forgotOpen} onClose={() => setForgotOpen(false)} />
        </div>
    )
}
import React, {useState, useEffect} from 'react';
import { Eye, EyeOff } from "lucide-react";
import Logo from "../assets/logo.png";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import BackButton from "../components/BackButton";
import { login, googleAuth, extractError, resendVerification } from "../api/authService"; // <-- service layer
import { loadSession, saveSession, clearSession } from "../utils/sessionForm";
import { takePendingBooking } from "../utils/pendingBooking";
import { readLogoutReason, clearLogoutReason } from "../utils/logoutReason";
import StatusModal from "../components/StatusModal";
import ForgotPasswordModal from "../components/ForgotPasswordModal";
import LoginCodeModal from "../components/LoginCodeModal";
import GoogleAuthButton from "../components/GoogleAuthButton";

const SESSION_KEY = "t2d_login";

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

export default function LogIn() {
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
    const [resendCooldown, setResendCooldown] = useState(0);
    const [pendingLogin, setPendingLogin] = useState(null); // waiting on the emailed code

    const navigate = useNavigate();

    // A guest who clicked "Book Now" was sent here to log in first — carry
    // them on to that doctor's booking page instead of the dashboard. Only
    // patients can book, so a doctor logging in just drops the pending pick.
    // Every way on replaces this page in the history: once logged in there is
    // nothing to come back to it for, and left there it's one more log in page
    // that Back stops on after logging out.
    const goAfterLogin = (user) => {
        const pending = takePendingBooking();
        if (user.role === "doctor") {
            navigate("/doctor-dashboard", { replace: true });
        } else if (pending) {
            // `fromLogin` tells the booking page its Back button should go to
            // the dashboard — plain history-back would return to this page.
            navigate("/patient-booking", { replace: true, state: { doctor: pending.doctor, pick: pending.pick, fromLogin: true } });
        } else {
            navigate("/patient-dashboard", { replace: true });
        }
    };

    const [searchParams, setSearchParams] = useSearchParams();
    const resetFlowParam = searchParams.get("reset_flow") === "true";
    const resetEmailParam = searchParams.get("email") || "";
    const resetTokenParam = searchParams.get("token") || "";

    const [initialForgotStep, setInitialForgotStep] = useState(1);
    const [resetToken, setResetToken] = useState("");

    useEffect(() => {
        if (sessionStorage.getItem("account_deleted")) {
            sessionStorage.removeItem("account_deleted");
            setStatusModal({
                status: "error",
                title: "Account Deleted",
                message: "Your account has been deleted. You have been automatically signed out.",
            });
        }
        if (sessionStorage.getItem("session_ended")) {
            sessionStorage.removeItem("session_ended");
            setStatusModal({
                status: "error",
                title: "Logged Out",
                message: "You were logged out because your password was changed on another device. Please log in again.",
            });
        }
        const logoutReason = readLogoutReason();
        if (logoutReason) {
            setStatusModal({ status: "error", ...logoutReason });
        }
        const suspendedReason = sessionStorage.getItem("account_suspended_reason");
        if (suspendedReason) {
            sessionStorage.removeItem("account_suspended_reason");
            setStatusModal({
                status: "error",
                title: "Account Suspended",
                message: suspendedReason,
            });
        }
    }, []);

    useEffect(() => {
        if (resetFlowParam && resetEmailParam) {
            setEmail(resetEmailParam);
            setResetToken(resetTokenParam);
            setInitialForgotStep(2);
            setForgotOpen(true);
        }
    }, [resetFlowParam, resetEmailParam, resetTokenParam]);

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
        setInitialForgotStep(1);
        setForgotOpen(true);
    };

    const handleCloseForgotModal = () => {
        setForgotOpen(false);
        if (resetFlowParam) {
            setSearchParams({});
        }
    };

    useEffect(() => {
        // Never the password: it would sit readable in the browser, and an old
        // attempt could come back into the field, looking like what was typed.
        saveSession(SESSION_KEY, { email });
    }, [email]);

    useEffect(() => {
        if (resendCooldown <= 0) return;
        const timer = setTimeout(() => setResendCooldown(c => c - 1), 1000);
        return () => clearTimeout(timer);
    }, [resendCooldown]);

    const handleResend = async () => {
        if (resendCooldown > 0) return;
        try {
            await resendVerification(email);
            setResendCooldown(30);
            setError("Verification email sent! Please check your inbox.");
        } catch (err) {
            setError(extractError(err));
        }
    };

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
    // and is surfaced via `error` below.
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
            if (data.otp_required) {
                setStatusModal(null);
                setPendingLogin(data);
                return;
            }
            finishLogin(data);
        } catch (err) {
            setStatusModal(null);
            setError(extractError(err));    // <-- readable message from service, e.g. wrong password
        } finally {
            setLoading(false);
        }
    };

    const finishLogin = (data) => {
        setPendingLogin(null);
        clearSession(SESSION_KEY);
        setStatusModal({ status: "success", title: "You are successfully logged in!" });
        setTimeout(() => goAfterLogin(data.user), 900);
    };

    // Login only signs in to an account that already exists (role is omitted,
    // unlike the Register pages) — a Google email with no account gets a
    // clear "sign up first" message instead of silently creating one.
    const handleGoogleSuccess = async (credentialResponse) => {
        setError("");
        setStatusModal({ status: "loading", title: "Logging you in...", message: "Please wait a moment." });
        try {
            const data = await googleAuth(credentialResponse.credential, null);
            clearSession(SESSION_KEY);
            setStatusModal({ status: "success", title: "You are successfully logged in!" });
            setTimeout(() => goAfterLogin(data.user), 900);
        } catch (err) {
            setStatusModal(null);
            setError(extractError(err));
        }
    };

    return (
        <div className="flex min-h-screen w-full flex-col" style={{ background: page_color }}>

      {/* Same page layout and card width as PatientRegister.jsx: the Back
          button and logo in a top bar, the card centred below. The card is
          only as tall as the log-in form. */}
      {/* Logo first, the Back button under it. */}
      <header className="flex flex-col items-start gap-3 px-5 py-4 sm:px-7">
        <Link to="/">
          <LogoDisplay />
        </Link>
        <BackButton />
      </header>

      <main className="flex flex-1 items-start justify-center overflow-x-hidden px-4 pb-10 sm:items-center">
      <div className="w-full max-w-2xl rounded-2xl bg-white px-7 py-7 shadow-xl ring-1 ring-black/5 sm:px-9 sm:py-9">
        <div className="text-center">
             <h1 className="text-3xl font-bold text-gray-900">Log In</h1>
          <p className="mt-1.5 text-sm text-gray-400">
            Provide your credentials to log in to Talk2Doc
          </p>
        </div>

        <div className="mt-6">
            <GoogleAuthButton
                text="continue_with"
                onSuccess={handleGoogleSuccess}
                onError={() => setError("Google sign-in failed. Please try again.")}
            />
        </div>

        <div className="my-5 mt-4 flex items-center gap-3">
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
                    autoComplete="current-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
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
            <div className="mt-4 text-center">
                <p className={`text-sm ${error.includes("sent") ? "text-teal-600" : "text-red-500"}`}>{error}</p>
                {error.toLowerCase().includes("verify") && !error.includes("sent") && (
                    <p className="mt-2 text-xs text-gray-500">
                        Didn't get the email?{" "}
                        {resendCooldown > 0 ? (
                            <span className="font-semibold text-gray-400">Resend in {resendCooldown}s</span>
                        ) : (
                            <button type="button" onClick={handleResend} className="font-semibold text-teal-600 hover:underline">
                                Resend Verification Email
                            </button>
                        )}
                    </p>
                )}
            </div>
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
            Don't have an account? Register here as{" "}
            <Link to="/patient-register" className="font-semibold hover:underline" style={{ color: link }}>
              Patient
            </Link>{" "}
            or{" "}
            <Link to="/doctor-register" className="font-semibold hover:underline" style={{ color: link }}>
              Doctor
            </Link>
        </p>

      </div>
      </main>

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
        allowTrustDevice
        accent={blue_button}
        onClose={() => setPendingLogin(null)}
        onVerified={finishLogin}
      />

      <ForgotPasswordModal
        open={forgotOpen}
        onClose={handleCloseForgotModal}
        loginCredentialEmail={email.trim()}
        initialStep={initialForgotStep}
        initialToken={resetToken}
      />
    </div>
    )
}
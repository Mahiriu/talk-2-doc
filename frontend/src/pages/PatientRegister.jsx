import {useState, useEffect, useRef} from "react";
import {Eye, EyeOff, ChevronDown, Camera, X} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import BackButton from "../components/BackButton";
import { registerPatient, googleAuth, extractError, markRegistrationSession, endRegistrationSession } from "../api/authService"; // <-- service
import { submitParentalConsent } from "../api/patientProfileHandler";
import { FAMILY_ROLES, GUARDIAN_ID_TYPES } from "../constants/parentalConsent";
import { isValidName, isValidPhone, isValidEmail, isPastOrPresentDate, calculateAge } from "../utils/validators";
import { loadSession, saveSession, clearSession } from "../utils/sessionForm";
import Logo from "../assets/logo.png";
import StatusModal from "../components/StatusModal";
import VerifyEmailWaiting from "../components/VerifyEmailWaiting";
import {
    savePendingVerification,
    loadPendingVerification,
    clearPendingVerification,
} from "../hooks/useEmailVerificationWatcher";
import GoogleAuthButton from "../components/GoogleAuthButton";
import DatePicker from "../components/DatePicker";

const SESSION_KEY = "t2d_patient_register";

function useFilePreview(file) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview;
}

function DocumentUploadBox({ label, file, onSelect }) {
  const inputRef = useRef(null);
  const preview = useFilePreview(file);

  return (
    <div>
      <p className="mb-1.5 text-[0.8125rem] font-semibold text-gray-800">
        {label}
      </p>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="flex h-24 w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-dashed border-gray-300 bg-gray-50 px-2 text-center transition hover:bg-gray-100 hover:cursor-pointer"
      >
        {preview ? (
          <img src={preview} alt={`${label} preview`} className="h-full w-full object-cover" />
        ) : (
          <>
            <Camera className="h-5 w-5 text-gray-400" />
            <span className="font-semibold leading-none" style={{ color: "#2563eb", fontSize: "11px" }}>
              Click to Upload
            </span>
            <span className="leading-tight text-gray-400" style={{ fontSize: "9px" }}>
              or drag and drop
            </span>
            <span className="leading-tight text-gray-400" style={{ fontSize: "9px" }}>
              Max File Size: 10 MB
            </span>
          </>
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept="image/*,.pdf"
        onChange={(e) => onSelect(e.target.files?.[0] || null)}
      />
      {file && (
        <p className="mt-1 truncate text-xs text-gray-500">{file.name}</p>
      )}
    </div>
  );
}

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

function Field({ label, required = false, className = "", children }) {
    return (
        <div className={className}>
            <label className="mb-1 block text-[0.8125rem] font-semibold text-gray-800">
                {label}
                {required && <span className="text-red-500 ml-0.5">*</span>}
            </label>
            {children}
        </div>
    );
}

const inputBox = "w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-400 shadow-sm transition focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-200";

const accent = "#2563eb";

const defaultSession = {
    step: 1,
    // guardian*: the parent/guardian consent a patient under 18 must give.
    form: {fName:"", lName:"", DoB:"", phone:"", email:"", idType:"national_id", guardianName:"", guardianRole:"", guardianIdType:""},
    agree: false,
    idConsent: false,
};

function IdPrivacyModal({ open, onClose, accent }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm transition-opacity">
      <div className="relative w-full max-w-md scale-100 transform overflow-hidden rounded-2xl bg-white p-6 shadow-xl transition-all">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
        >
          <X size={20} />
        </button>

        <h3 className="mb-4 pr-6 text-lg font-bold text-gray-900">Guardian ID Collection Consent</h3>

        <div className="space-y-4 text-sm text-gray-600 leading-relaxed overflow-y-auto max-h-[60vh]">
          <p>
            Patients under 18 need the consent of a parent, legal guardian, or relative acting as their guardian before consultations can be booked. Under the{" "}
            <strong>Data Privacy Act of 2012 (DPA)</strong> and healthcare privacy standards, here is how the guardian&apos;s ID is handled.
          </p>

          <div>
            <strong className="text-gray-900 block mb-1">1. Legitimate Medical Purpose</strong>
            We collect the guardian&apos;s valid ID only to confirm who consented to the minor&apos;s care, for medical record integrity and to prevent fraud. It is never used for marketing.
          </div>

          <div>
            <strong className="text-gray-900 block mb-1">2. Explicit & Separate Consent</strong>
            The guardian gives consent through the separate checkbox. Patients 18 and older don&apos;t upload an ID.
          </div>

          <div>
            <strong className="text-gray-900 block mb-1">3. Minimum Security Safeguards</strong>
            Uploaded IDs are encrypted in transit via TLS/HTTPS, securely stored with restricted access, and automatically purged when they are no longer legally required for your medical record.
          </div>
        </div>

        <div className="mt-6">
          <button
            onClick={onClose}
            className="w-full rounded-full py-2.5 text-sm font-semibold text-white transition hover:opacity-90 shadow-sm focus:outline-none"
            style={{ backgroundColor: accent }}
          >
            I Understand
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PatientRegister() {
    const [saved] = useState(() => loadSession(SESSION_KEY, defaultSession));
    const [step, setStep] = useState(saved.step);
    const [dir, setDir] = useState("next");
    const [form, setForm] = useState(saved.form);
    // Not restored or saved with the rest of the form: a password must not sit
    // readable in the browser. It's asked for again after a reload.
    const [pass, setPass] = useState("");
    const [confirm, setConfirm] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);
    const [statusModal, setStatusModal] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [agree, setAgree] = useState(saved.agree);
    const [idConsent, setIdConsent] = useState(saved.idConsent);
    const [showIdModal, setShowIdModal] = useState(false);
    // Set once the account exists, so a failed guardian-consent upload can be
    // retried without registering (the email is taken by then) a second time.
    const [registered, setRegistered] = useState(false);
    // Registered, waiting for the email link to be opened (on any device).
    // Restored after a reload so the page returns to the waiting window.
    const [pendingVerification, setPendingVerification] = useState(loadPendingVerification);
    const [frontFile, setFrontFile] = useState(null);
    const [backFile, setBackFile] = useState(null);
    const navigate = useNavigate();

    useEffect(() => {
        saveSession(SESSION_KEY, { step, form, agree, idConsent });
    }, [step, form, agree, idConsent]);

    const go = (target, direction) => {
        setError("");
        setDir(direction);
        setStep(target);
    };

    const validatePage1 = () => {
        if (!form.fName?.trim() || !form.lName?.trim() || !form.DoB || !form.phone?.trim() || !form.email?.trim()) {
            setError("Please fill in all required fields before continuing.");
            return false;
        }
        if (!isValidName(form.fName.trim()) || !isValidName(form.lName.trim())) {
            setError("Names can only contain letters, spaces, hyphens, and apostrophes.");
            return false;
        }
        if (!isPastOrPresentDate(form.DoB)) {
            setError("Please enter a valid date of birth.");
            return false;
        }
        if (!isValidPhone(form.phone.trim())) {
            setError("Please enter a valid phone number (e.g. 09123456789).");
            return false;
        }
        if (!isValidEmail(form.email.trim())) {
            setError("Please enter a valid email address.");
            return false;
        }
        if (isMinor) {
            if (!form.guardianName?.trim() || !form.guardianRole || !form.guardianIdType) {
                setError("Patients under 18 need a parent or guardian: fill in their name, relationship and ID type.");
                return false;
            }
            if (!frontFile || !backFile) {
                setError("Please upload the front and back of your parent or guardian's valid ID.");
                return false;
            }
            if (!idConsent) {
                setError("Your parent or guardian must tick the consent box.");
                return false;
            }
        }
        setError("");
        return true;
    };

    const validatePage2 = () => {
        if (!pass) {
            setError("Password is required.");
            return false;
        }
        if (!rules.every((r)=> r.ok)) {
            setError("Your password does not meet all requirements.");
            return false;
        }
        if (!confirm) {
            setError("Please confirm your password.");
            return false;
        }
        if (confirm !== pass) {
            setError("Passwords don't match.");
            return false;
        }
        if (!agree) {
            setError("You must agree to the Terms and Conditions and Privacy Policy.");
            return false;
        }
        setError("");
        return true;
    };

    // The component validates + manages UI. registerPatient() in the service
    // does the network call and field mapping. We pass password along since
    // the service reads it from the form object.
    const handleRegister = async () => {
        if (!validatePage2()) return;
        setError("");
        setLoading(true);
        setStatusModal({ status: "loading", title: "Creating your account...", message: "Please wait while we set things up." });
        try {
            if (!registered) {
                // No patient ID upload any more: patients under 18 send their
                // guardian's ID with the consent below; adults send none.
                await registerPatient({ ...form, pass }, null, null); // merge password into payload
                setRegistered(true);
            }
        } catch (err) {
            setStatusModal(null);
            setError(extractError(err));
            setLoading(false);
            return;
        }
        if (isMinor) {
            // The new account's session is still active, which is what this
            // upload authenticates with (the same call the old pop-up made).
            setStatusModal({ status: "loading", title: "Sending guardian consent...", message: "Please wait a moment." });
            try {
                await submitParentalConsent(
                    { guardianName: form.guardianName.trim(), familyRole: form.guardianRole, idType: form.guardianIdType },
                    frontFile,
                    backFile,
                );
            } catch (err) {
                setStatusModal(null);
                setError(`Your account was created, but the guardian consent didn't upload: ${extractError(err)} Press "Send Consent" to try again.`);
                setLoading(false);
                return;
            }
        }
        setStatusModal(null);
        setLoading(false);
        markRegistrationSession();
        setPendingVerification(savePendingVerification(form.email.trim()));
    };

    // Runs once VerifyEmailWaiting sees the account verified. A minor's
    // guardian consent was already sent with the registration.
    const handleVerified = (user) => {
        clearPendingVerification();
        setPendingVerification(null);
        endRegistrationSession();
        clearSession(SESSION_KEY);
        setStatusModal({
            status: "success",
            title: "Account Verified!",
            message: `Welcome to Talk2Doc, ${user?.first_name || form.fName || "there"}! You can now log in.`,
        });
    };

    // The account is gone, so the next submit has to create it again. Back on
    // the first step, which also re-prompts for guardian ID photos lost to a reload.
    const handleRegistrationCancelled = () => {
        clearPendingVerification();
        setPendingVerification(null);
        setRegistered(false);
        go(1, "prev");
    };

    // Unlike email/password registration, a Google sign-up already comes with
    // a verified identity, so the patient lands straight on their dashboard
    // instead of being sent back to log in.
    const handleGoogleSuccess = async (credentialResponse) => {
        setError("");
        setStatusModal({ status: "loading", title: "Creating your account...", message: "Please wait while we set things up." });
        try {
            await googleAuth(credentialResponse.credential, "patient");
            clearSession(SESSION_KEY);
            navigate("/patient-dashboard");
        } catch (err) {
            setStatusModal(null);
            setError(extractError(err));
        }
    };

    const set = (k) => (e) => setForm((f)=> ({...f, [k]:e.target.value}));
    const age = form.DoB ? calculateAge(form.DoB) : null;
    // The guardian consent section only exists for patients under 18.
    const isMinor = age !== null && age < 18;

    const rules = [
    { label: "8 characters", ok: pass.length >= 8 },
    { label: "1 number", ok: /[0-9]/.test(pass) },
    { label: "1 special character", ok: /[^A-Za-z0-9]/.test(pass) },
    { label: "1 uppercase alphabet", ok: /[A-Z]/.test(pass) },
    { label: "1 lowercase alphabet", ok: /[a-z]/.test(pass) },
    ];

    const pageColor = {
       background:
      "radial-gradient(130% 120% at 12% 8%, #d8f2ec 0%, rgba(216,242,236,0) 45%)," +
      "radial-gradient(120% 120% at 100% 60%, #c4ece4 0%, rgba(196,236,228,0) 50%)," +
      "linear-gradient(135deg, #b0e2d9 0%, #84ccc1 55%, #6dbcb0 100%)", 
    };

    return (
        <div className="flex min-h-screen flex-col font-sans" style={pageColor}>
            <style>{`
        @keyframes t2dInRight { from { opacity:0; transform: translateX(24px); } to { opacity:1; transform: none; } }
        @keyframes t2dInLeft  { from { opacity:0; transform: translateX(-24px); } to { opacity:1; transform: none; } }
        .t2d-next { animation: t2dInRight .38s cubic-bezier(.22,.61,.36,1) both; }
        .t2d-prev { animation: t2dInLeft  .38s cubic-bezier(.22,.61,.36,1) both; }
        @media (prefers-reduced-motion: reduce) {
          .t2d-next, .t2d-prev { animation: none; }
        }
      `}</style>

      {/* Logo first, the Back button under it. */}
      <header className="flex flex-col items-start gap-3 px-5 py-4 sm:px-7">
        <Link to="/">
          <LogoDisplay />
        </Link>
        <BackButton />
      </header>

      <main className="flex flex-1 items-start justify-center overflow-x-hidden px-4 pb-10 sm:items-center">
        <div className="w-full max-w-2xl rounded-2xl bg-white px-7 py-8 shadow-xl ring-1 ring-black/5 sm:px-9">
        <h1 className="text-center text-2xl font-bold text-gray-900">Register</h1>
        <p className="mt-1 text-center text-[0.8125rem] text-gray-500">
        Please fill in the details below to create your account
        </p>

        <div key={step} className={dir === "next" ? "t2d-next" : "t2d-prev"}>
            {step === 1 ? (
                <div className="mt-6">
                    <GoogleAuthButton
                        text="signup_with"
                        onSuccess={handleGoogleSuccess}
                        onError={() => setError("Google sign-in failed. Please try again.")}
                    />

                <div className="my-5 mt-4 flex items-center gap-3">
                  <span className="h-px flex-1 bg-gray-200" />
                  <span className="text-[0.6875rem] text-gray-400">Or Sign Up with email</span>
                  <span className="h-px flex-1 bg-gray-200" />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="First Name" required>
                        <input required className={inputBox} placeholder="Enter your first name." value = {form.fName} onChange={set("fName")}/>
                    </Field>
                    <Field label="Last Name" required>
                        <input required className={inputBox} placeholder="Enter your last name." value = {form.lName} onChange={set("lName")}/>
                    </Field>
                    <Field label="Date of Birth" required>
                        <DatePicker
                            value={form.DoB}
                            onChange={(iso) => setForm((f) => ({ ...f, DoB: iso }))}
                            label="Date of Birth"
                            maxDate={new Date().toISOString().slice(0, 10)}
                            triggerClassName={inputBox}
                        />
                        {age !== null && (
                            <p className="mt-1 text-xs text-gray-500 font-medium">Age: {age} years old</p>
                        )}
                    </Field>
                    <Field label="Phone Number" required>
                        <input required className={inputBox} placeholder="09XXXXXXXXX" maxLength={11} value = {form.phone} onChange={set("phone")}/>
                    </Field>
                </div>

                <div className="mt-4">
                    <Field label="Email" required>
                        <input required type="email" className={inputBox} placeholder="your@gmail.com" value = {form.email} onChange={set("email")}/>
                    </Field>
                </div>
                {/* Appears once the date of birth makes the patient under 18:
                    their parent or guardian consents here, on the form, instead
                    of in a pop-up after the email is verified. Hidden for 18+. */}
                {isMinor && (
                <div className="t2d-next mt-4 rounded-xl border border-amber-200 bg-amber-50/40 p-4 shadow-sm" role="group" aria-labelledby="t2d-guardian-title">
                    <p id="t2d-guardian-title" className="text-[0.8125rem] font-semibold text-gray-800">
                        Parent or Guardian Consent <span className="text-red-500 ml-0.5">*</span>
                    </p>
                    <p className="mt-0.5 text-[0.6875rem] leading-snug text-amber-800">
                        You&apos;re under 18, so a parent or legal guardian must consent before consultations can be booked.
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Field label="Guardian's Full Name" required className="sm:col-span-2">
                            <input className={inputBox} placeholder="Enter your parent or guardian's full name" value={form.guardianName || ""} onChange={set("guardianName")}/>
                        </Field>
                        <Field label="Relationship to You" required>
                            <div className="relative">
                                <select className={inputBox + " appearance-none w-full pr-9"} value={form.guardianRole || ""} onChange={set("guardianRole")}>
                                    <option value="">Select relationship…</option>
                                    {FAMILY_ROLES.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
                                </select>
                                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                            </div>
                        </Field>
                        <Field label="Guardian's Valid ID" required>
                            <div className="relative">
                                <select className={inputBox + " appearance-none w-full pr-9"} value={form.guardianIdType || ""} onChange={set("guardianIdType")}>
                                    <option value="">Select ID type…</option>
                                    {GUARDIAN_ID_TYPES.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
                                </select>
                                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                            </div>
                        </Field>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-4">
                        <DocumentUploadBox label="Front" file={frontFile} onSelect={setFrontFile} />
                        <DocumentUploadBox label="Back" file={backFile} onSelect={setBackFile} />
                    </div>
                    <div className="mt-4 flex items-start gap-2.5">
                        <input
                            id="idConsent"
                            type="checkbox"
                            checked={idConsent}
                            onChange={(e) => setIdConsent(e.target.checked)}
                            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 focus:ring-2 focus:ring-blue-200 transition-all duration-200"
                            style={{ accentColor: accent }}
                        />
                        <label htmlFor="idConsent" className="text-[0.6875rem] leading-relaxed text-gray-500 cursor-pointer select-none">
                            I am the patient&apos;s parent or legal guardian. I consent to their registration and use of Talk2Doc, and to the use of my valid ID to confirm this consent.
                            <button type="button" onClick={(e) => { e.preventDefault(); setShowIdModal(true); }} className="ml-1 underline font-medium" style={{ color: accent }}>Learn More</button>
                        </label>
                    </div>
                </div>
                )}

                <p className="mt-5 text-center text-[0.75rem] text-gray-500">
                  Already have an account?{" "}
                  <Link to="/login" className="font-medium underline" style={{ color: accent }}>
                    Log In
                  </Link>
                </p>

                {error && (
                    <p className="mt-4 text-center text-[0.75rem] text-red-500">{error}</p>
                )}

                <div className="mt-5 flex justify-end">
                  <button
                    onClick={()=> {if (validatePage1()) go(2, "next"); }}
                    className="rounded-full border border-gray-200 px-9 py-2 text-sm font-medium shadow-sm transition hover:bg-gray-50"
                    style={{color:accent}}>
                        Next
                    </button>
                </div>
            </div>
            ) : (
                <div className="mt-6">
                    <h2 className="text-xl font-bold text-gray-900">Create Password</h2>

                    <div className="mt-5">
                        <label className="mb-1 block text-[0.8125rem] font-semibold text-gray-800">
                            Password <span className="text-red-500 ml-0.5">*</span>
                        </label>
                        <div className="relative">
                            <input
                                required
                                type={showPass ? "text" : "password"}
                                className={inputBox + " pr-10 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"}
                                placeholder="Enter your password"
                                autoComplete="new-password"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                value={pass}
                                onChange={(e)=> setPass(e.target.value)}/>
                                <button
                                    type="button"
                                    onClick={()=>setShowPass((v)=>!v)}
                                    aria-label={showPass ? "Hide password" : "Show password"}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                                    >
                                        {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                        </div>
                    </div>

                    <p className="mt-2 text-[0.75rem] font-semibold text-gray-700">Set up a strong password with at least</p>
                    <ul className="mt-1 space-y-0.5 pl-5 text-[0.75rem]">
                        {rules.map((r)=>(
                            <li key={r.label} className="list-disc transition-colors" style={{ color: r.ok ? "#059669" : "#6b7280" }}>
                                {r.label}
                            </li>
                        ))}
                    </ul>

                    <div className="mt-5">
                        <label className="mb-1 block text-[0.8125rem] font-semibold text-gray-800">
                            Confirm Password <span className="text-red-500 ml-0.5">*</span>
                        </label>
                        <div className="relative">
                            <input
                              required
                              type={showConfirm ? "text" : "password"}
                              className={inputBox + " pr-10 [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"}
                              placeholder="Confirm your password"
                              autoComplete="new-password"
                              autoCapitalize="none"
                              autoCorrect="off"
                              spellCheck={false}
                              value={confirm}
                              onChange={(e)=> setConfirm(e.target.value)}/>
                              <button
                                type="button"
                                onClick={()=> setShowConfirm((v)=>!v)}
                                aria-label={showConfirm ? "Hide password" : "Show password"}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700">
                                    {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                        </div>
                        {confirm && confirm !== pass && (
                            <p className="mt-1 text-[0.6875rem] text-red-500">Passwords don't match</p>
                        )}
                    </div>

                    <div className="mt-5 flex items-start gap-2.5">
                        <input
                            id="agreeToTerms"
                            type="checkbox"
                            required
                            checked={agree}
                            onChange={(e) => setAgree(e.target.checked)}
                            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 focus:ring-2 focus:ring-blue-200 transition-all duration-200"
                            style={{ accentColor: accent }}
                        />
                        <label
                            htmlFor="agreeToTerms"
                            className="text-[0.6875rem] leading-relaxed text-gray-500 cursor-pointer select-none"
                        >
                            By clicking Register, you confirm that you have read, understood and accepted our{" "}
                            <a href="/ToS" target="_blank" className="underline" style={{ color: accent }}>Terms and Conditions</a> and{" "}
                            <a href="/privacy-policy" target="_blank" className="underline" style={{ color: accent }}>Privacy Policy</a> <span className="text-red-500 ml-0.5">*</span>
                        </label>
                    </div>

                    {error && (
                        <p className="mt-4 text-center text-[0.75rem] text-red-500">{error}</p>
                    )}

                    <div className="mt-6 flex justify-between">
                        <button
                            onClick={()=> go(1, "prev")}
                            className="rounded-full border border-gray-200 px-8 py-2 text-sm font-medium shadow-sm transition hover:bg-gray-50"
                            style={{ color: accent }}>
                                Previous
                        </button>

                        <button
                            onClick={handleRegister}
                            disabled={loading || !agree}
                            className="rounded-full border border-gray-200 px-8 py-2 text-sm font-medium shadow-sm transition hover:bg-gray-50 disabled:opacity-60"
                            style={{color:accent}}>
                                {loading ? "Registering..." : registered ? "Send Consent" : "Register"}
                            </button>
                    </div>
                </div>
            )}
        </div>
        </div>
      </main>

      <StatusModal
        open={Boolean(statusModal)}
        status={statusModal?.status}
        title={statusModal?.title}
        message={statusModal?.message}
        accent={accent}
        onClose={statusModal?.status === "success" ? () => navigate("/login") : undefined}
      />

      {pendingVerification && (
        <VerifyEmailWaiting
          email={pendingVerification.email}
          sentAt={pendingVerification.sentAt}
          accent={accent}
          onVerified={handleVerified}
          onResent={() => setPendingVerification(savePendingVerification(pendingVerification.email))}
          onCancelled={handleRegistrationCancelled}
        />
      )}

      <IdPrivacyModal 
        open={showIdModal} 
        onClose={() => setShowIdModal(false)} 
        accent={accent} 
      />
        </div>
    )
}
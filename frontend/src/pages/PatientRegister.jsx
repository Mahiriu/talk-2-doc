import {useState, useEffect} from "react";
import {Eye, EyeOff} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { registerPatient, extractError, logout } from "../api/authService"; // <-- service
import { isValidName, isValidPhone, isValidEmail, isPastOrPresentDate } from "../utils/validators";
import { loadSession, saveSession, clearSession } from "../utils/sessionForm";
import Logo from "../assets/logo.png";

const SESSION_KEY = "t2d_patient_register";

function GoogleIcon() {
    return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#4285F4" d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z" />
      <path fill="#34A853" d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z" />
      <path fill="#FBBC05" d="M11.69 28.18c-.44-1.32-.69-2.73-.69-4.18s.25-2.86.69-4.18v-5.7H4.34A21.99 21.99 0 0 0 2 24c0 3.55.85 6.91 2.34 9.88l7.35-5.7z" />
      <path fill="#EA4335" d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z" />
    </svg>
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

function Field({label, children}) {
    return (
        <div>
            <label className="mb-1 block text-[13px] font-semibold text-gray-800">{label}</label>
            {children}
        </div>
    );
}

const inputBox = "w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-400 shadow-sm transition focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-200";

const accent = "#2563eb";

const defaultSession = {
    step: 1,
    form: {fName:"", lName:"", DoB:"", phone:"", email:""},
    pass: "",
    confirm: "",
    agree: false,
};

export default function PatientRegister() {
    const [saved] = useState(() => loadSession(SESSION_KEY, defaultSession));
    const [step, setStep] = useState(saved.step);
    const [dir, setDir] = useState("next");
    const [form, setForm] = useState(saved.form);
    const [pass, setPass] = useState(saved.pass);
    const [confirm, setConfirm] = useState(saved.confirm);
    const [showPass, setShowPass] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);
    const [done, setDone] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [agree, setAgree] = useState(saved.agree);
    const navigate = useNavigate();

    useEffect(() => {
        saveSession(SESSION_KEY, { step, form, pass, confirm, agree });
    }, [step, form, pass, confirm, agree]);

    const go = (target, direction) => {
        setError("");
        setDir(direction);
        setStep(target);
    };

    const validatePage1 = () => {
        if (!form.fName || !form.lName || !form.DoB || !form.phone || !form.email) {
            setError("Please fill in all fields before continuing.");
            return false;
        }
        if (!isValidName(form.fName) || !isValidName(form.lName)) {
            setError("Names can only contain letters, spaces, hyphens, and apostrophes.");
            return false;
        }
        if (!isPastOrPresentDate(form.DoB)) {
            setError("Please enter a valid date of birth.");
            return false;
        }
        if (!isValidPhone(form.phone)) {
            setError("Please enter a valid phone number (e.g. 09123456789).");
            return false;
        }
        if (!isValidEmail(form.email)) {
            setError("Please enter a valid email address.");
            return false;
        }
        setError("");
        return true;
    };

    const validatePage2 = () => {
        if (!rules.every((r)=> r.ok)) {
            setError("Your password does not meet all requirements.");
            return false;
        }
        if (confirm !== pass) {
            setError("Passwords don't match");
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
        try {
            await registerPatient({ ...form, pass }); // merge password into payload
            logout();         // registration auto-issues tokens; drop them so the patient has to log in
            clearSession(SESSION_KEY);
            setDir("next");
            setDone(true);   // show your existing success screen
        } catch (err) {
            setError(extractError(err));
        } finally {
            setLoading(false);
        }
    };

    const set = (k) => (e) => setForm((f)=> ({...f, [k]:e.target.value}));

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

      <header className="px-5 py-4 sm:px-7">
        <Link to="/">
          <LogoDisplay />
        </Link>
      </header>

      <main className="flex flex-1 items-start justify-center overflow-x-hidden px-4 pb-10 sm:items-center">
        <div className="w-full max-w-md rounded-2xl bg-white px-7 py-8 shadow-xl ring-1 ring-black/5 sm:px-9">
        <h1 className="text-center text-2xl font-bold text-gray-900">Register</h1>
        <p className="mt-1 text-center text-[13px] text-gray-500">
        Please fill in the details below to create your account
        </p>

        <div key={step} className={dir === "next" ? "t2d-next" : "t2d-prev"}>
            {done ? (
                <div className="mt-8 text-center">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                <path d="M5 13l4 4L19 7" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                </div>
                <p className="text-base font-semibold text-gray-900">Account created.</p>
                <p className="mt-1 text-sm text-gray-500">Welcome to Talk2Doc, {form.fName || "there"}! Please log in to continue.</p>
                    <Link
                        to="/login"
                        className="mt-6 inline-block rounded-full border border-gray-200 px-8 py-2 text-sm font-medium shadow-sm transition hover:bg-gray-50"
                        style={{ color: accent }}
                    >
                    Go to Log In
                    </Link>
                </div>
            ) : step === 1 ? (
                <div className="mt-6">
                    <button
                  className="flex w-full items-center justify-center gap-2.5 rounded-md border border-gray-200 bg-white py-2.5 text-sm font-medium shadow-sm transition hover:bg-gray-50"
                  style={{ color: accent }}
                >
                  <GoogleIcon />
                  Sign Up with Google
                </button>

                <div className="my-5 flex items-center gap-3">
                  <span className="h-px flex-1 bg-gray-200" />
                  <span className="text-[11px] text-gray-400">Or Sign Up with email</span>
                  <span className="h-px flex-1 bg-gray-200" />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="First Name">
                        <input className={inputBox} placeholder="Enter your first name." value = {form.fName} onChange={set("fName")}/>
                    </Field>
                    <Field label="Last Name">
                        <input className={inputBox} placeholder="Enter your last name." value = {form.lName} onChange={set("lName")}/>
                    </Field>
                    <Field label="Date of Birth">
                        <input className={inputBox} placeholder="mm/dd/yyyy" value = {form.DoB} onChange={set("DoB")} type="date" />
                    </Field>
                    <Field label="Phone Number">
                        <input className={inputBox} placeholder="09XXXXXXXXX" value = {form.phone} onChange={set("phone")}/>
                    </Field>
                </div>

                <div className="mt-4">
                    <Field label="Email">
                        <input type="email" className={inputBox} placeholder="your@gmail.com" value = {form.email} onChange={set("email")}/>
                    </Field>
                </div>

                <p className="mt-5 text-center text-[12px] text-gray-500">
                  Already have an account?{" "}
                  <Link to="/login" className="font-medium underline" style={{ color: accent }}>
                    Log In
                  </Link>
                </p>

                {error && (
                    <p className="mt-4 text-center text-[12px] text-red-500">{error}</p>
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
                        <label className="mb-1 block text-[13px font-semibold] text-gray-800">Password</label>
                        <div className="relative">
                            <input
                                type={showPass ? "text" : "password"}
                                className={inputBox + "pr-10"}
                                placeholder="Enter your password" 
                                value={pass}
                                onChange={(e)=> setPass(e.target.value)}/>
                                <button
                                    type="button"
                                    onClick={()=>setShowPass((v)=>!v)}
                                    aira-label={showPass ? "Hide password" : "Show password"}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                                    >
                                        {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                        </div>
                    </div>

                    <p className="mt-2 text-[12px] font-semibold text-gray-700">Set up a strong password with at least</p>
                    <ul className="mt-1 space-y-0.5 pl-5 text-[12px]">
                        {rules.map((r)=>(
                            <li key={r.label} className="list-disc transition-colors" style={{ color: r.ok ? "#059669" : "#6b7280" }}>
                                {r.label}
                            </li>
                        ))}
                    </ul>

                    <div className="mt-5">
                        <label className="mb-1 block text-[13px] font-semibold text-gray-800">Confirm Password</label>
                        <div className="relative">
                            <input
                              type={showConfirm ? "text" : "password"}
                              className={inputBox + "pr-10"}
                              placeholder="Confirm your password"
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
                            <p className="mt-1 text-[11px] text-red-500">Passwords don't match</p>
                        )}
                    </div>

                    <div className="mt-5 flex items-start gap-2.5">
                        <input
                            id="agreeToTerms"
                            type="checkbox"
                            checked={agree}
                            onChange={(e) => setAgree(e.target.checked)}
                            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 focus:ring-2 focus:ring-blue-200 transition-all duration-200"
                            style={{ accentColor: accent }}
                        />
                        <label
                            htmlFor="agreeToTerms"
                            className="text-[11px] leading-relaxed text-gray-500 cursor-pointer select-none"
                        >
                            By clicking Register, you confirm that you have read, understood and accepted our{" "}
                            <a href="/ToS" target="_blank" className="underline" style={{ color: accent }}>Terms and Conditions</a> and{" "}
                            <a href="/privacy-policy" target="_blank" className="underline" style={{ color: accent }}>Privacy Policy</a>
                        </label>
                    </div>

                    {error && (
                        <p className="mt-4 text-center text-[12px] text-red-500">{error}</p>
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
                                {loading ? "Registering..." : "Register"}
                            </button>
                    </div>
                </div>
            )}
        </div>
        </div>
      </main>
        </div>
    )
}
import { useState } from "react";
import { Mail, Phone, Clock } from "lucide-react";
import { Link } from "react-router-dom";
import Footer from "../components/Footer";
import Logo from "../assets/logo.png";
import StatusModal from "../components/StatusModal";

const colors = {
    iconColor: "#0f857a",
};

function LogoDisplay() {
    return (
        <div className="flex items-center gap-2">
            <img src={Logo} alt="Talk2Doc logo" className="h-7 w-7" />
            <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
        </div>
    );
}

function NavBar() {
    const [openMenu, setOpenMenu] = useState(false);

    return (
        <nav className="bg-teal-100 shadow-sm sticky top-0 z-50">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between h-16">
                <Link to="/" onClick={() => window.scrollTo({top:0, behavior:"smooth"})}>
                          <LogoDisplay />
                        </Link>

                <div className="hidden md:flex items-center gap-6">
                    <Link to="/login" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">
                        Log In
                    </Link>
                    <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">
                        Register
                    </Link>
                    <Link to="/doctor-register" className="text-sm font-medium text-teal-600 border border-teal-400 rounded-full px-4 py-1.5 hover:bg-teal-50 transition-all duration-300">
                        Are you a Doctor?
                    </Link>
                </div>

                <button
                    className="md:hidden p-2 rounded-md hover:bg-slate-100 transition-all duration-300"
                    onClick={() => setOpenMenu(!openMenu)}
                    aria-label="Toggle menu"
                    aria-expanded={openMenu}
                >
                    <div className="space-y-1.5">
                        <span className="block w-6 h-0.5 bg-slate-700"></span>
                        <span className="block w-6 h-0.5 bg-slate-700"></span>
                        <span className="block w-6 h-0.5 bg-slate-700"></span>
                    </div>
                </button>
            </div>

            {openMenu && (
                <div className="md:hidden bg-white border-t border-slate-100 px-4 py-3 space-y-2">
                    <Link to="/login" className="block py-2 text-sm font-medium text-slate-700">
                        Log In
                    </Link>
                    <Link to="/patient-register" className="block py-2 text-sm font-medium text-slate-700">
                        Register
                    </Link>
                    <Link to="/doctor-register" className="block py-2 text-sm font-medium text-teal-700">
                        Are you a Doctor?
                    </Link>
                </div>
            )}
        </nav>
    );
}

function Field({ label, children }) {
    return (
        <div>
            <label className="mb-1.5 block text-sm text-gray-500">{label}</label>
            {children}
        </div>
    );
}

const inputContainer =
    "w-full rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-800 placeholder-gray-400 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20";

function ContactForm() {
    const [form, setForm] = useState({
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        message: "",
    });

    const [statusModal, setStatusModal] = useState(null);

    const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const submitHandler = async () => {
        // For Axios
        console.log("Contact form submitted:", form);
        setStatusModal({ status: "loading", title: "Sending your message...", message: "Please wait a moment." });
        await new Promise((resolve) => setTimeout(resolve, 700));
        setStatusModal({ status: "success", title: "Message sent!", message: "We'll get back to you as soon as we can." });
        setForm({ firstName: "", lastName: "", email: "", phone: "", message: "" });
    };

    return (
        <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-xl sm:p-8">
            <h2 className="mb-6 text-2xl font-bold text-gray-800">Talk to Us</h2>

            <div className="flex flex-col gap-5">
                {/* Name row — two columns */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="First Name">
                        <input
                            type="text"
                            placeholder="First name"
                            value={form.firstName}
                            onChange={update("firstName")}
                            className={inputContainer}
                        />
                    </Field>

                    <Field label="Last Name">
                        <input
                            type="text"
                            placeholder="Last name"
                            value={form.lastName}
                            onChange={update("lastName")}
                            className={inputContainer}
                        />
                    </Field>
                </div>

                {/* Full-width fields */}
                <Field label="Email">
                    <input
                        type="email"
                        placeholder="Your email"
                        value={form.email}
                        onChange={update("email")}
                        className={inputContainer}
                    />
                </Field>

                <Field label="Phone Number">
                    <div className="flex gap-2">
                        <span className="flex items-center rounded-lg border border-gray-200 bg-gray-50 px-3.5 text-sm text-gray-500">
                            +63
                        </span>
                        <input
                            type="tel"
                            placeholder="Phone number"
                            value={form.phone}
                            onChange={update("phone")}
                            className={inputContainer}
                        />
                    </div>
                </Field>

                <textarea
                    rows={4}
                    placeholder="Enter your message"
                    value={form.message}
                    onChange={update("message")}
                    className={`${inputContainer} resize-none`}
                />

                <button
                    onClick={submitHandler}
                    disabled={statusModal?.status === "loading"}
                    className="w-full rounded-lg py-3 text-sm font-semibold text-white bg-teal-500 hover:bg-teal-600 transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-teal-500/40 disabled:opacity-60"
                >
                    {statusModal?.status === "loading" ? "Sending..." : "Send Message"}
                </button>

                <p className="text-center text-xs text-gray-400">
                    By submitting this form you agree to our{" "}
                    <a href="#" className="font-medium text-teal-600 underline">
                        privacy policy.
                    </a>
                </p>
            </div>

            <StatusModal
                open={Boolean(statusModal)}
                status={statusModal?.status}
                title={statusModal?.title}
                message={statusModal?.message}
                accent={colors.iconColor}
                onClose={statusModal?.status === "success" ? () => setStatusModal(null) : undefined}
            />
        </div>
    );
}

function ContactInfo({ icon: Icon, children }) {
    return (
        <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white">
                <Icon size={17} style={{ color: colors.iconColor }} />
            </span>
            <span className="text-sm text-gray-600">{children}</span>
        </div>
    );
}

export default function ContactUs() {
    return (
        <div className="min-h-screen font-sans text-slate-800 bg-gradient-to-br from-white via-white to-teal-100">
            <NavBar />

            <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-16">
                <div className="grid grid-cols-1 gap-10 lg:grid-cols-2 lg:gap-x-16">
                    {/* Heading + intro — col 1, row 1 on desktop */}
                    <section className="lg:col-start-1 lg:row-start-1">
                        <span className="inline-block rounded-full border border-gray-200 bg-white px-4 py-1.5 text-sm font-semibold shadow-sm text-teal-600">
                            Contact Us
                        </span>
                        <h1 className="mt-5 text-4xl font-extrabold tracking-tight sm:text-5xl text-teal-600">
                            We&rsquo;re here to help
                        </h1>
                        <p className="mt-4 max-w-md text-sm leading-relaxed text-gray-500 font-bold sm:text-justify">
                            Our Support Center is here to help you with account concerns, technical
                            issues, reports, and appeals. Submit your concerns anytime, and our team
                            will do its best to assist you as soon as possible.
                        </p>
                    </section>

                    {/* Form — col 2, spans both rows on desktop; appears 2nd on mobile */}
                    <section className="lg:col-start-2 lg:row-start-1 lg:row-span-2">
                        <ContactForm />
                    </section>

                    {/* Contact details — col 1, row 2 on desktop; appears last on mobile */}
                    <section className="flex flex-col gap-5  lg:col-start-1 lg:row-start-2 lg:pt-4">
                        <ContactInfo icon={Mail}>talk2doc@gmail.com</ContactInfo>
                        <ContactInfo icon={Phone}>0900-000-0000</ContactInfo>
                        <ContactInfo icon={Clock}>Monday to Friday, 8:00 AM &ndash; 9:00 PM</ContactInfo>
                    </section>
                </div>
            </main>

        <Footer />
        </div>
    );
}
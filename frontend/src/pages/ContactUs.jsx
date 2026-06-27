import { useState } from "react";
import { Mail, Phone, Clock } from "lucide-react";
import { Link } from "react-router-dom";
import Logo from "../assets/logo.png";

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

function FooterDisplay() {
    return (
        <div className="flex items-center gap-2">
            <img src={Logo} alt="Talk2Doc logo" className="h-7 w-7" />
            <span className="text-white text-xl font-semibold">Talk2Doc</span>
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

    const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const submitHandler = () => {
        // For Axios
        console.log("Contact form submitted:", form);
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
                    className="w-full rounded-lg py-3 text-sm font-semibold text-white bg-teal-500 hover:bg-teal-600 transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                >
                    Send Message
                </button>

                <p className="text-center text-xs text-gray-400">
                    By submitting this form you agree to our{" "}
                    <a href="#" className="font-medium text-teal-600 underline">
                        privacy policy.
                    </a>
                </p>
            </div>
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

        <footer className="relative overflow-hidden bg-teal-800 text-slate-100">
          <div className="pointer-events-none absolute inset-0 sm:block text-teal-400/30">
          <svg viewBox="0 0 560 420" preserveAspectRatio="none" className="h-full w-full">
            <g fill="none" stroke ="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
              {[
                {r: 90, m:1.65}, //properties: inner line
                {r: 200, m:1.75}, //properties: middle line
                {r: 270, m:2.7}, //properties: outer line
              ].map(({r,m})=> (<polyline key={r} points={`${400 - r},420 400 ${420 - r * m} ${400 + r}, 420`}/>))}
            </g>
          </svg>
          </div>
        
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-12">
            <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-10">
              <div>
                <Link to="/" onClick={() => window.scrollTo({top:0, behavior:"smooth"})}>
                <FooterDisplay />
                </Link>
                <p className="mt-4 text-sm text-teal-100/80 max-w-xs">
                Secure and simple online consultations for freelance physicians— anytime, anywhere.
                </p>
        
                <div className="mt-5 flex items-center gap-4 text-teal-100">
                  <a href="#" aria-label="X" className="hover:text-white transition-colors duration-300">
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M18.9 1.2h3.7l-8.1 9.2 9.5 12.4h-7.4l-5.8-7.6-6.7 7.6H.4l8.6-9.8L0 1.2h7.6l5.2 6.9 6.1-6.9Zm-1.3 19.5h2L6.5 3.3H4.3l13.3 17.4Z" /></svg>
                  </a>
        
                  <a href="#" aria-label="LinkedIn" className="hover:text-white transition-colors duration-300">
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M4.98 3.5A2.5 2.5 0 1 0 5 8.5a2.5 2.5 0 0 0 0-5ZM3 9h4v12H3V9Zm6 0h3.8v1.7h.05c.53-1 1.83-2.05 3.75-2.05C20.4 8.65 22 10.6 22 14v7h-4v-6.2c0-1.5-.03-3.4-2.07-3.4-2.07 0-2.39 1.6-2.39 3.3V21H9V9Z" /></svg>
                  </a>
        
                  <a href="#" aria-label="Instagram" className="hover:text-white transition-colors duration-300">
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2.2c3.2 0 3.6 0 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.25.07 1.65.07 4.85s0 3.6-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.25.06-1.65.07-4.85.07s-3.6 0-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.7 3.7 0 0 1-1.38-.9 3.7 3.7 0 0 1-.9-1.38c-.16-.42-.36-1.06-.41-2.23C2.21 15.6 2.2 15.2 2.2 12s0-3.6.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41C8.4 2.21 8.8 2.2 12 2.2Zm0 1.8c-3.15 0-3.5 0-4.74.07-.9.04-1.39.19-1.72.32-.43.17-.74.37-1.06.69-.32.32-.52.63-.69 1.06-.13.33-.28.82-.32 1.72C3.4 8.5 3.4 8.85 3.4 12s0 3.5.07 4.74c.04.9.19 1.39.32 1.72.17.43.37.74.69 1.06.32.32.63.52 1.06.69.33.13.82.28 1.72.32 1.24.07 1.59.07 4.74.07s3.5 0 4.74-.07c.9-.04 1.39-.19 1.72-.32.43-.17.74-.37 1.06-.69.32-.32.52-.63.69-1.06.13-.33.28-.82.32-1.72.07-1.24.07-1.59.07-4.74s0-3.5-.07-4.74c-.04-.9-.19-1.39-.32-1.72a2.85 2.85 0 0 0-.69-1.06 2.85 2.85 0 0 0-1.06-.69c-.33-.13-.82-.28-1.72-.32C15.5 4 15.15 4 12 4Zm0 3.05A4.95 4.95 0 1 1 7.05 12 4.95 4.95 0 0 1 12 7.05Zm0 8.16A3.21 3.21 0 1 0 8.79 12 3.21 3.21 0 0 0 12 15.21Zm6.3-8.36a1.16 1.16 0 1 1-1.15-1.16 1.16 1.16 0 0 1 1.15 1.16Z" /></svg>
                  </a>
        
                  <a href="#" aria-label="Facebook" className="hover:text-white transition-colors duration-300">
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 0-11.56 9.88v-7H7.9V12h2.54V9.8c0-2.5 1.5-3.9 3.78-3.9 1.1 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.9h-2.34v7A10 10 0 0 0 22 12Z" /></svg>
                  </a>
                </div>
        
                <button onClick={() => window.scrollTo({top:0, behavior:"smooth"})} className="mt-8 inline-flex items-center gap-2 rounded-full border border-teal-500/60 px-4 py-1.5 text-xs font-semibold text-teal-50 hover:bg-teal-700 hover:cursor-pointer transition-all duration-300">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5 12l7-7 7 7" /></svg>
                  BACK TO TOP
                </button>
              </div>
        
           <div className="grid grid-cols-2 gap-8">
                <div>
                  <h4 className="text-sm font-semibold text-white mb-4">Site Map</h4>
                  <ul className="space-y-2.5 text-sm text-teal-100/80">
                   {[
                   { label: "Find a Doctor", to: "/patient-overview" },
                   { label: "Sign Up/Log In", to: "/login" },
                   { label: "Conditions", to: "#" },
                   { label: "Services", to: "#" },
                   { label: "Support Center", to: "/contact-us" },
                   { label: "FAQ", to: "/#faq" },
                    ].map((l) => (
                  <li key={l.label}>
                  <Link to={l.to} className="hover:text-white transition-colors">
                  {l.label}
                  </Link>
                  </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-white mb-4">Legal</h4>
                  <ul className="space-y-2.5 text-sm text-teal-100/80">
                   {[
                   { label: "Privacy Policy", to: "/privacy-policy" },
                   { label: "Terms of Service", to: "/ToS" },
                   { label: "Cookies", to: "/cookies-policy" },
                    ].map((l) => (
                  <li key={l.label}>
                  <Link to={l.to} className="hover:text-white transition-colors">
                  {l.label}
                  </Link>
                  </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        
        </footer>
        </div>
    );
}
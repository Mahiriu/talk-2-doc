import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { X, Tag, Cookie, Activity } from "lucide-react";
import Logo from "../assets/logo.png";

const cookieTypes = [
  {
    title: "Session Cookies",
    body: "Temporary cookies that exist only while your browser is open. They are deleted automatically when you close the tab or window.",
  },
  {
    title: "Persistent Cookies",
    body: "Stored on your device for a set period — from hours to years. They survive browser restarts and help sites remember your preferences across visits.",
  },
  {
    title: "First-Party Cookies",
    body: "Set directly by the website you are visiting. We use these to provide core functionality and personalization within our own service.",
  },
  {
    title: "Third-Party Cookies",
    body: "Set by external services embedded in our site (e.g. analytics providers). These may track activity across multiple websites.",
  },
];

const usageReasons = [
  {
    title: "Keeping you logged In",
    body: "Session cookies authenticate your identity so you don't have to sign in on every page.",
  },
  {
    title: "Securing your account",
    body: "Security tokens prevent attacks like CSRF and ensure requests to our servers genuinely come from you.",
  },
  {
    title: "Remembering your preferences",
    body: "Session cookies authenticate your identity so you don't have to sign in on every page.",
  },
  {
    title: "Understanding usage patterns",
    body: "Analytics cookies tell us which features are popular and where users encounter friction, helping us prioritize improvements.",
  },
  {
    title: "Measuring performance",
    body: "We track page load times and error rates to identify and fix technical issues before they affect more users.",
  },
];

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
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

export default function CookiesPolicy() {
  const [openMenu, setOpenMenu] = useState(false);
  const navigate = useNavigate();

  const closeHandler = () => {
    if (window.opener && !window.opener.closed) {
      window.close();
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-white via-white to-teal-200/90 text-slate-700">
      <header className="sticky top-0 z-20 border-b border-slate-100 bg-teal-100">
        <nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <Link to="/" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
            <LogoDisplay />
          </Link>

          <div className="hidden items-center gap-6 md:flex">
            <Link to="/login" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Sign In</Link>
            <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Register</Link>
            <Link to="/doctor-register" className="text-sm font-medium text-teal-600 border border-teal-400 rounded-full px-4 py-1.5 hover:bg-teal-50 transition-all duration-300">Are you a Doctor?</Link>
          </div>

          <button
            type="button"
            onClick={() => setOpenMenu((a) => !a)}
            aria-label="Toggle menu"
            aria-expanded={openMenu}
            className="grid h-9 w-9 place-items-center rounded-md text-slate-700 hover:bg-slate-100 md:hidden">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        </nav>

        {openMenu && (
          <div className="md:hidden bg-white border-t border-slate-100 px-4 py-3 space-y-2">
            <Link to="/login" className="block py-2 text-sm font-medium text-slate-700"> Sign In</Link>
            <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Register</Link>
            <Link to="/doctor-register" className="block py-2 text-sm font-medium text-teal-700"> Are you a Doctor?</Link>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-5 pb-20 pt-10 sm:px-8 sm:pt-14">
        <div className="flex justify-start gap-3">
          <button
            type="button"
            onClick={closeHandler}
            aria-label="Close"
            className="grid mb-10 h-6 w-6 place-items-center rounded-lg bg-white cursor-pointer text-slate-600 transition-all duration-300 hover:bg-teal-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <section className="max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-500">
            <Tag className="h-3.5 w-3.5" />
            Legal &amp; Privacy
          </span>

          <h1 className="mt-4 text-3xl font-extrabold leading-tight text-slate-900 sm:text-4xl md:text-5xl">
            Cookie Policy
          </h1>
          <p className="mt-5 text-sm leading-relaxed text-slate-500 sm:text-base">
            We use cookies and similar technologies to make our website work, to understand how
            you use it, and to remember your preferences. This page explains what that means and
            gives you control over your choices.
          </p>
          <p className="mt-4 text-xs font-medium text-slate-400 sm:text-sm">
            Updated May 2026
          </p>
        </section>

        <div className="mt-12 space-y-16 sm:mt-16">
          <section>
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-lg bg-teal-50 text-teal-500">
                <Cookie className="h-5 w-5" />
              </span>
              <h2 className="text-2xl font-bold text-slate-800 sm:text-3xl">What are Cookies</h2>
            </div>

            <div className="mt-4 space-y-4">
              <p className="text-sm leading-relaxed text-slate-500 sm:text-[15px]">
                Cookies are small text files that a website stores on your device when you visit.
                They were invented in 1994 and have since become a foundational part of how the
                web works — enabling everything from staying logged in to personalizing your
                experience.
              </p>
              <p className="text-sm leading-relaxed text-slate-500 sm:text-[15px]">
                When you return to a site, your browser sends the cookie back to the server,
                allowing the website to recognize you and recall information from your previous
                visit. Cookies are not programs and cannot run code — they simply store small
                pieces of data.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {cookieTypes.map((type) => (
                <div
                  key={type.title}
                  className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow duration-300 hover:shadow-sm"
                >
                  <h3 className="text-base font-semibold text-slate-800">{type.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-500">{type.body}</p>
                </div>
              ))}
            </div>
          </section>

          <section>
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-lg bg-teal-50 text-teal-500">
                <Activity className="h-5 w-5" />
              </span>
              <h2 className="text-2xl font-bold text-slate-800 sm:text-3xl">How Do We Use Cookies</h2>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-slate-500 sm:text-[15px]">
              We use cookies for specific, lawful purposes. We do not sell cookie data to third
              parties, and we do not use cookies to build advertising profiles. Here is a
              plain-language summary of why we use them:
            </p>

            <div className="mt-6 divide-y divide-slate-100">
              {usageReasons.map((reason, i) => (
                <div key={reason.title} className="flex gap-4 py-4 first:pt-0">
                  <span className="grid h-6 w-6 flex-shrink-0 place-items-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-800 sm:text-base">{reason.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-500">{reason.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>

      <footer className="relative overflow-hidden bg-teal-800 text-slate-100">
        <div className="pointer-events-none absolute inset-0 sm:block text-teal-400/30">
          <svg viewBox="0 0 560 420" preserveAspectRatio="none" className="h-full w-full">
            <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
              {[
                { r: 90, m: 1.65 }, //properties: inner line
                { r: 200, m: 1.75 }, //properties: middle line
                { r: 270, m: 2.7 }, //properties: outer line
              ].map(({ r, m }) => (<polyline key={r} points={`${400 - r},420 400 ${420 - r * m} ${400 + r}, 420`} />))}
            </g>
          </svg>
        </div>

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-10">
            <div>
              <Link to="/" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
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

              <button onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="mt-8 inline-flex items-center gap-2 rounded-full border border-teal-500/60 px-4 py-1.5 text-xs font-semibold text-teal-50 hover:bg-teal-700 hover:cursor-pointer transition-all duration-300">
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

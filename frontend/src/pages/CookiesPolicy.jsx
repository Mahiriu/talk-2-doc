import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { X, Tag, Cookie, Activity } from "lucide-react";
import Footer from "../components/Footer";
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

      <Footer />
    </div>
  );
}

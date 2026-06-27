import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import Footer from "../components/Footer";
import Logo from "../assets/logo.png";

const sections = [
     {
    title: "1. Conditions of use",
    body: "By accessing and using this online consultation platform, you acknowledge that you have read, understood, and agreed to comply with these Terms & Conditions. This platform is designed to provide users with access to licensed physicians for online medical consultation, guidance, and related healthcare services.\n\nUsers are expected to use the platform responsibly, ethically, and strictly for legitimate health-related concerns. Any form of misuse, including providing false health information, abusing consultation services, or using the platform for unlawful purposes, is strictly prohibited. Users must also comply with all applicable healthcare regulations, telemedicine laws, and local government policies while using the services.\n\nWe reserve the right to modify or update these Terms & Conditions at any time to ensure compliance with legal and medical standards. Continued use of the platform after changes have been made indicates acceptance of the revised terms. Violation of these conditions may result in restricted access, suspension, or permanent termination of the user's account.",
  },
  {
    title: "2. Privacy Policy",
    body: "Before continuing to use our services, users are strongly encouraged to review our Privacy Policy, which explains how personal and medical information is collected, used, stored, and protected. Because this platform involves online medical consultations, we prioritize the confidentiality and security of patient health information.\n\nAll personal data and medical details shared during consultations are treated with strict confidentiality and are only accessible to authorized medical professionals involved in providing care. We implement appropriate security measures to protect your information against unauthorized access, disclosure, or misuse.\n\nHowever, users also play an important role in maintaining privacy by ensuring that their account credentials are kept secure and not shared with others. By using this platform, you consent to the collection and use of your information in accordance with our Privacy Policy.",
  },
  {
    title: "3. User Responsibilities",
    body: "Users are responsible for maintaining the confidentiality of their account information, including login credentials, and ensuring that all personal and medical information provided is accurate, complete, and up to date. Accurate information is essential for physicians to provide safe and appropriate medical advice.\n\nUsers must understand that online consultations are not a replacement for emergency medical services. In case of life-threatening conditions or emergencies, users should immediately seek in-person medical attention or contact emergency services.\n\nAny misuse of the platform, including impersonation, harassment of medical professionals, misuse of consultation services, or provision of misleading health information, may result in restricted access, suspension, or permanent termination of the account.",
  },
  {
    title: "4. Intellectual property",
    body: "All content, materials, features, design elements, logos, consultation systems, and services provided on this platform are the intellectual property of the application and its respective owners, unless otherwise stated. This includes medical interface designs, system functionalities, and informational content.\n\nUnauthorized copying, reproduction, distribution, modification, or commercial use of any part of the platform is strictly prohibited without prior written consent. All medical content provided by physicians during consultations is intended solely for the personal use of the patient and must not be redistributed or published without permission.\n\nRespecting intellectual property ensures the continued development, safety, and reliability of this online medical consultation service.",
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

export default function ToS() {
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
         <Link to="/" onClick={() => window.scrollTo({top:0, behavior:"smooth"})}>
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
          <h1 className="text-3xl font-extrabold leading-tight text-teal-500 sm:text-4xl md:text-5xl">
            Terms of Service
          </h1>
          <p className="mt-5 text-sm leading-relaxed text-slate-500 sm:text-base">
            Please read these Terms of Service carefully before using the platform, as they
            outline your rights, responsibilities, and the rules governing the use of our
            services.
          </p>
          <p className="mt-4 text-xs font-medium text-slate-400 sm:text-sm">
            Updated May 2026
          </p>
        </section>

        <div className="mt-12 space-y-12 sm:mt-16">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-2xl font-bold text-slate-800 sm:text-3xl">{section.title}</h2>
              <div className="mt-4 space-y-4">
                {section.body.split("\n\n").map((paragraph, i) => (
                  <p key={i} className="text-sm leading-relaxed text-slate-500 sm:text-[15px]">
                    {paragraph}
                  </p>
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>

      <Footer />
    </div>
  );
}
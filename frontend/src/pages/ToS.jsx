import { useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import Footer from "../components/Footer";
import Navbar from "../components/Navbar";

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
  {
    title: "5. Consultation, Platform, and Transfer Fees",
    body: "Users agree to pay all applicable fees associated with scheduled consultations and healthcare services. Medical consultation rates are established per service tier or set by licensed physicians, and are transparently presented prior to booking confirmation.\n\nTo support the operation, security, maintenance, and ongoing development of the telemedicine infrastructure, Talk2Doc applies platform service fees. Platform fees cover encrypted video communication, electronic medical records management, appointment scheduling systems, and platform technical support. Platform fees may be included in the total consultation fee or deducted as an administrative service charge.\n\nTransactions processed through third-party payment gateways, financial institutions, and digital wallet rails may incur payment processing and transfer fees. Users acknowledge that bank transfer fees, e-wallet convenience fees, payout transfer fees, and payment gateway rail charges may apply to consultation bookings, doctor disbursements, and eligible refund transfers as disclosed at the time of payment or settlement.",
  },
];

export default function ToS() {
    const navigate = useNavigate();

    const closeHandler = () => navigate("/");

     return (
    <div className="flex flex-col min-h-screen bg-gradient-to-br from-white via-white to-teal-200/90 text-slate-700">
      <Navbar />

      <main className="flex-1 mx-auto max-w-6xl px-5 pb-20 pt-10 sm:px-8 sm:pt-14">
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
            Updated October 2026
          </p>
        </section>

        <div className="mt-12 space-y-12 sm:mt-16">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-2xl font-bold text-slate-800 sm:text-3xl">{section.title}</h2>
              <div className="mt-4 space-y-4">
                {section.body.split("\n\n").map((paragraph, i) => (
                  <p key={i} className="text-sm leading-relaxed text-slate-500 sm:text-[0.9375rem]">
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
import { useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import Footer from "../components/Footer";
import Navbar from "../components/Navbar";

const sections = [
  {
    title: "1. Information We Collect",
    body: "To deliver safe, reliable, and legally compliant telemedicine services, Talk2Doc collects the following categories of information:\n\nPersonal Identifiable Information (PII): Full name, date of birth, age, biological sex, contact number, email address, residential address, and emergency contact details.\n\nSensitive Personal Health Information (PHI): Chief medical complaints, present symptoms, personal and family medical history, allergy information, consultation notes, uploaded diagnostic documents (e.g., lab tests, radiology images), and issued electronic prescriptions (e-prescriptions).\n\nHealthcare Provider Credentials (for Doctors): Professional Regulation Commission (PRC) license number, registration/expiration dates, Professional Tax Receipt (PTR), S2 license details (if applicable), medical specialization, and credential verification documents.\n\nTeleconsultation & Usage Data: Scheduled appointment records, consultation timestamps, chat messages exchanged during sessions, and technical device metadata (IP address, browser type, device logs) used to ensure session stability and prevent unauthorized access. (Audio and video streams during live consultations are encrypted and are not recorded without explicit consent.)",
  },
  {
    title: "2. How We Use Information",
    body: "Your data is processed strictly under lawful bases, professional medical ethics, and authorized consent for the following purposes:\n\nFacilitating Medical Consultations: To connect patients with licensed physicians, enabling accurate clinical evaluations, diagnoses, treatment recommendations, and continuous care.\n\nIssuing Medical Records & Prescriptions: To generate valid electronic prescriptions, medical certificates, diagnostic referrals, and consultation summaries.\n\nProfessional Verification & Patient Safety: To verify physician licenses with the Professional Regulation Commission (PRC) and regulatory bodies, ensuring patients receive care only from authorized medical professionals.\n\nPlatform Communications: To send automated appointment confirmations, consultation reminders, follow-up alerts, system security updates, and administrative notices.\n\nLegal & Regulatory Compliance: To maintain clinical record-keeping standards in accordance with Department of Health (DOH) regulations, comply with legal subpoenas, and prevent fraudulent activity.",
  },
  {
    title: "3. Data Security & Protection Measures",
    body: "We employ industry-standard administrative, physical, and technical safeguards to ensure your sensitive health information remains confidential:\n\nEnd-to-End & In-Transit Encryption: All communications, video/audio consultation streams, and data transfers are encrypted using TLS/SSL protocols. Stored records and attachments are encrypted at rest using AES-256 standard encryption.\n\nStrict Role-Based Access Control (RBAC): Medical notes, diagnoses, and shared records are accessible strictly by the patient and their attending physician. Platform staff and unauthorized third parties cannot view clinical consultation contents.\n\nSecure Telehealth Infrastructure: Real-time consultations utilize secure, peer-to-peer WebRTC connections. No unauthorized recordings of audio or video consultations are stored on public servers.\n\nRetention & Safe Disposal: Personal and medical records are retained only for the duration mandated by healthcare record retention laws, after which data is securely anonymized or permanently deleted.",
  },
  {
    title: "4. Disclosure & Information Sharing",
    body: "Talk2Doc does not sell, rent, or trade your personal or health data to third-party advertisers. Information is disclosed only under the following strict circumstances:\n\nBetween Patient and Attending Physician: Information is shared directly with the medical professional chosen for your consultation to administer medical care.\n\nAuthorized Service Providers: Trusted technical partners (such as secure cloud hosting and payment gateways) who are bound by strict non-disclosure agreements and Data Sharing Agreements (DSAs).\n\nEmergency or Legal Obligations: When required by law, valid court order, or in life-threatening medical emergencies where immediate disclosure is vital to patient health and safety.",
  },
  {
    title: "5. Your Rights as a Data Subject",
    body: "Under the Data Privacy Act and relevant privacy laws, you have the following rights regarding your information:\n\nRight to Be Informed: You have the right to know how your personal and health data is gathered and handled.\n\nRight to Access: You may request access to your consultation history, e-prescriptions, and personal profile at any time.\n\nRight to Rectification: You may request corrections to any inaccurate or incomplete personal information.\n\nRight to Object / Erasure: You may request account deactivation or data deletion, subject to statutory medical record-keeping laws.\n\nRight to File a Complaint: You have the right to lodge a complaint with the National Privacy Commission (NPC) or applicable privacy authorities if your data rights have been violated.",
  },
  {
    title: "6. Contact Us & Data Protection Officer",
    body: "If you have questions regarding this Privacy Policy or wish to exercise any of your privacy rights, you can reach our Data Protection team at:\n\nEmail: talk2doc2000@gmail.com\nAddress: Talk2Doc Support Team",
  },
];

function Stethoscope({ className = "" }) {
  return (
    <svg width="273" height="273" viewBox="0 0 273 273" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path fillRule="evenodd" clipRule="evenodd" d="M15.6343 12.7969C7.55711 12.7969 1.00928 19.3447 1.00928 27.4219V97.5C1.00928 135.669 28.6418 167.385 64.9937 173.734V184.426C64.9937 232.335 103.831 271.171 151.739 271.171C199.647 271.171 238.485 232.335 238.485 184.426V123.703C238.485 115.626 231.937 109.078 223.86 109.078C215.783 109.078 209.235 115.626 209.235 123.703V184.426C209.235 216.181 183.493 241.921 151.739 241.921C119.985 241.921 94.2437 216.181 94.2437 184.426V173.267C129.386 165.956 155.791 134.812 155.791 97.5V27.4219C155.791 19.3447 149.243 12.7969 141.166 12.7969H119.837C111.76 12.7969 105.212 19.3447 105.212 27.4219C105.212 35.499 111.76 42.0469 119.837 42.0469H126.541V97.5C126.541 124.087 104.987 145.641 78.3999 145.641C51.8125 145.641 30.2593 124.087 30.2593 97.5V42.0469H36.9624C45.0395 42.0469 51.5874 35.499 51.5874 27.4219C51.5874 19.3447 45.0395 12.7969 36.9624 12.7969H15.6343Z" fill="#3CBEAE"/>
      <path fillRule="evenodd" clipRule="evenodd" d="M234.606 38.6682C208.488 32.6877 182.468 49.0122 176.487 75.1299C170.506 101.248 186.831 127.268 212.948 133.249C239.066 139.229 265.087 122.905 271.068 96.7874C277.048 70.6696 260.725 44.6489 234.606 38.6682Z" fill="#2859C5"/>
    </svg>
  );
}

export default function PrivacyPolicy() {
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
            <X className="h-5 w-5"/>
          </button>
        </div>
        <section className="flex items-start justify-between gap-4">
          <div className="max-w-xl">
            <h1 className="text-3xl font-extrabold leading-tight text-teal-500 sm:text-4xl md:text-5xl">
              We care about your privacy
            </h1>
            <p className="mt-5 text-sm leading-relaxed text-slate-500 sm:text-base">
              We are committed to protecting your personal and medical information by ensuring
              that all data collected through the Talk2Doc platform is handled securely,
              confidentially, and strictly for authorized healthcare and consultation purposes.
            </p>
          </div>

          <Stethoscope className="w-24 flex-shrink-0 sm:w-36 md:w-48"/>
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

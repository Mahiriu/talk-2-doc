import { useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import Footer from "../components/Footer";
import Navbar from "../components/Navbar";

const sections = [
  {
    title: "1. Introduction and Scope",
    body: "Talk2Doc is committed to upholding your fundamental right to privacy. This Privacy Policy outlines how we collect, process, store, protect, and dispose of your personal data when you use our telehealth consultation and electronic medical records platform.\n\nOur data processing practices strictly comply with Republic Act No. 10173, also known as the Data Privacy Act of 2012 (DPA 2012), its Implementing Rules and Regulations (IRR), and applicable advisories and circulars issued by the National Privacy Commission (NPC) of the Philippines. We also design our security architectures in alignment with international healthcare privacy standards, including the General Data Protection Regulation (GDPR) and the Health Insurance Portability and Accountability Act (HIPAA) Security and Privacy Rules.\n\nBy registering for, accessing, or using Talk2Doc, you acknowledge that you have read, understood, and agreed to the practices described in this Privacy Policy.",
  },
  {
    title: "2. Information We Collect",
    body: "To provide secure and effective telemedicine consultations, we collect both Personal Information and Sensitive Personal Information (SPI):\n\n• Basic Personal Information: Full legal name, email address, contact telephone number, date of birth, biological sex/gender, and residential address.\n\n• Sensitive Personal Information (Government-Issued ID): Front and back photographs of official government identification (such as PhilSys National ID, PRC ID, Passport, Driver's License, UMID, Postal ID, or Voter's ID), license details for healthcare practitioners, and parental/guardian identity documents for pediatric patients.\n\n• Health and Medical Records (ePHI): Chief complaints, history of present illness (HPI), symptoms, clinical diagnoses, allergy histories, reproductive health details (e.g., pregnancy, lactation, LMP), past medical/surgical history, social history, digital physician signatures, and electronic prescriptions.\n\n• Telehealth & Consultation Data: Real-time audio and video streams during live calls, doctor-patient chat communications, audio recordings and automated transcriptions (where explicit AI Scribe consent is granted), and doctor-reviewed clinical SOAP notes.\n\n• Financial & Billing Data: Transaction identifiers, payment statuses, and consultation fee receipts processed through our certified payment partners (PayMongo, GCash, Maya, and credit/debit card processors). Sensitive credit card numbers and wallet PINs are handled directly by the payment processor and are never stored on our servers.",
  },
  {
    title: "3. Purpose of Processing & Government ID Verification",
    body: "Talk2Doc adheres to the core Data Privacy Principles of Transparency, Legitimate Purpose, and Proportionality (DPA 2012, Section 11). Personal data is processed solely for legitimate healthcare, regulatory, and technical operations:\n\n• Patient Identity Verification & Valid ID Requirement: In compliance with Philippine Department of Health (DOH) guidelines, the DOH-NPC-DICT Joint Administrative Order (JAO) No. 2020-0001 on Telemedicine, and physician ethical responsibilities, licensed doctors are legally mandated to confirm patient identity prior to consultation. Identity verification ensures patient safety, prevents prescription fraud and impersonation, guarantees accurate medical record keeping, and ensures that electronic prescriptions (e-prescriptions) and medical certificates comply with Philippine Food and Drug Administration (FDA) and Professional Regulation Commission (PRC) standards.\n\n• Facilitating Clinical Care: Connecting patients with verified licensed physicians, scheduling appointments, conducting video consultations, and maintaining longitudinal Electronic Medical Records (EMR).\n\n• Service Delivery & Communication: Sending appointment reminders, consultation status updates, electronic receipts and invoices, and essential account security notifications.",
  },
  {
    title: "4. Telehealth & AI Scribe Informed Consent",
    body: "Talk2Doc incorporates automated clinical note-taking tools (AI Scribe) to assist doctors in synthesizing consultation dialogues into structured clinical drafts.\n\n• Strict Informed Consent: The use of AI Scribe is strictly voluntary. Prior to every consultation, patients are prompted to either accept or decline AI Scribe recording. Audio recording and transcription will never commence without the patient's explicit, informed consent.\n\n• Right to Decline: Declining AI Scribe consent does not affect the patient's right to receive a complete, standard medical consultation from their attending physician.\n\n• No Secondary Training: Audio recordings and transcripts generated through Talk2Doc are processed solely for clinical drafting and are never utilized to train public artificial intelligence models without explicit, written authorization.",
  },
  {
    title: "5. Security Safeguards & Access Controls",
    body: "We implement rigorous technical, organizational, and physical security measures pursuant to NPC Circular 16-01 and healthcare security best practices:\n\n• Role-Based Access Control (RBAC): Access to patient medical records and diagnostic files is strictly restricted to the patient and their designated attending physician. Other doctors, staff, or unauthenticated users cannot view or search patient charts.\n\n• Encryption in Transit and at Rest: Data transmitted across our web interfaces and APIs is encrypted using industry-standard Transport Layer Security (TLS/HTTPS). Stored medical documents, identification cards, and clinical records are isolated within protected cloud storage and databases accessible only via authenticated, short-lived signed URLs.\n\n• Audit Logging: The platform maintains administrative and technical audit logs tracking authentication events, password updates, appointment lifecycle changes, and record creation to identify and investigate unauthorized system activity.",
  },
  {
    title: "6. Data Sharing & Third-Party Processors",
    body: "Talk2Doc will never sell, rent, or trade your personal or health data to advertisers, insurance brokers, or unauthorized third parties.\n\nWe disclose personal data only to authorized Personal Information Processors (PIPs) necessary to operate the platform under strict confidentiality agreements:\n\n• Telemedicine Infrastructure: Video call streaming powered by LiveKit.\n\n• Cloud Infrastructure & Storage: Encrypted database hosting and secure storage for encrypted ID images and medical documents.\n\n• AI Processing: Secure clinical speech transcription and note generation APIs operating under confidentiality and zero-data-retention standards.\n\n• Payment Gateways: Payment transaction processing through PayMongo for GCash, Maya, and card payments.\n\n• Legal & Regulatory Disclosure: Where required by valid court order, search warrant, or mandatory public health reporting regulations under Philippine law.",
  },
  {
    title: "7. Medical Record Retention & Archiving",
    body: "Medical records and clinical encounter histories are subject to special statutory retention obligations under Philippine Department of Health (DOH) regulations, hospital licensing rules, and medical jurisprudence.\n\n• Clinical Records: Patient EMRs, diagnoses, and prescriptions are retained for a minimum statutory period (typically 5 to 10 years from the date of the last consultation) to ensure continuity of clinical care and legal defense for healthcare providers.\n\n• Identity Documents: Government ID images submitted solely for verification are retained only as long as necessary to validate the account and fulfill medical accountability standards.\n\n• Account Erasure: Upon user request for account deletion, personal login credentials, marketing preferences, and session tokens are permanently expunged, while clinical consultation histories are securely archived in an inactive state to comply with healthcare retention laws.",
  },
  {
    title: "8. Rights of the Data Subject",
    body: "Under Section 16 of the Data Privacy Act of 2012, as well as international data protection principles, you possess the following rights:\n\n• Right to be Informed: The right to know whether your personal data is being processed, including the purpose, scope, and recipients.\n\n• Right to Access: The right to reasonable access to your personal information and complete electronic medical history upon request.\n\n• Right to Rectification: The right to dispute and correct any inaccurate, outdated, or incomplete data in your profile.\n\n• Right to Erasure or Blocking: The right to suspend, withdraw, or order the removal of your personal data, subject to lawful medical record retention mandates.\n\n• Right to Data Portability: The right to obtain an electronic, structured copy of your medical records and prescriptions for transfer to another healthcare provider.\n\n• Right to Damages & Redress: The right to be indemnified for any damages sustained due to inaccurate, incomplete, outdated, false, unlawfully obtained, or unauthorized use of personal data, and the right to lodge a formal complaint with the National Privacy Commission (NPC).",
  },
  {
    title: "9. Contact Us & Data Protection Officer",
    body: "If you have questions, feedback, or wish to exercise any of your data subject rights under the Data Privacy Act of 2012, you may reach our Data Protection team directly:\n\nTalk2Doc Telehealth Platform\nAttention: Data Protection Officer (DPO)\nEmail: privacy@talk2doc.ph / support@talk2doc.ph\nLocation: Pampanga, Philippines\n\nFor grievances that cannot be resolved through our support team, you may contact the National Privacy Commission at complaints@privacy.gov.ph or visit https://privacy.gov.ph.",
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
              We are committed to protecting your personal information by ensuring
              that all data collected through the platform is handled securely,
              confidentially, and only for authorized purposes in accordance with the Data Privacy Act of 2012.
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

import { useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import Footer from "../components/Footer";

const sections = [
  {
    title: "Information We Collect",
    body: "To provide secure, reliable, and legally compliant online healthcare consultations, Talk2Doc collects both personal information and sensitive medical details necessary for clinical evaluation and appointment management.\n\nPersonal Identifiable Information: When you create an account, register as a patient or doctor, or book an appointment, we collect identification details such as your full name, date of birth, age, sex, email address, telephone number, and emergency contact details. For healthcare providers, we also collect professional credentials, including Professional Regulation Commission (PRC) license details, registration dates, PTR, and specialty certifications.\n\nMedical and Consultation Data: To enable attending physicians to provide accurate diagnoses and care, our platform processes patient health records, chief complaints, symptoms, personal and family medical history, allergy information, uploaded diagnostic files (such as lab results and imaging studies), clinical consultation notes, and issued electronic prescriptions (e-prescriptions).\n\nTechnical and Communication Logs: We collect device and connection metadata (such as IP addresses, browser specifications, and login timestamps) to ensure system security and session continuity. Video and audio consultations are encrypted in real time and are never recorded without explicit, informed consent from all participants.",
  },
  {
    title: "How We Use Information",
    body: "All personal and health data is processed lawfully, transparently, and strictly for legitimate medical and operational purposes in compliance with data privacy regulations.\n\nDelivering Healthcare Services: Your data is primarily used to connect patients with licensed physicians, facilitate virtual consultations, support clinical diagnosis, and enable the generation of valid electronic prescriptions and medical summaries.\n\nAccount Verification and Safety: We use your credentials to authenticate patient accounts, verify the official licenses and qualifications of participating medical doctors with regulatory bodies, and prevent identity fraud or unauthorized access.\n\nPlatform Notifications: We use your contact details to deliver critical appointment confirmations, consultation reminders, doctor updates, and administrative security alerts.\n\nLegal and Regulatory Compliance: Medical records and transaction data are processed and retained in compliance with statutory healthcare documentation mandates, telemedicine guidelines, and applicable public health reporting laws.",
  },
  {
    title: "Data Security",
    body: "We implement comprehensive technical, organizational, and physical safeguards designed to protect sensitive personal health information against unauthorized access, accidental loss, disclosure, or alteration.\n\nEncryption Standards: All communications and data transmissions across Talk2Doc are secured using Transport Layer Security (TLS/SSL) encryption. All stored patient records, diagnostic uploads, and sensitive database entries are encrypted at rest using AES-256 standard encryption.\n\nRole-Based Access Control: Access to medical consultations, clinical summaries, and patient files is strictly restricted. Only the patient and their attending physician can access private consultation records. System administrators and unauthorized personnel cannot access private medical consultations.\n\nSecure Telehealth Channels: Live consultation sessions utilize secure peer-to-peer WebRTC connections. Data retention policies ensure that health information is stored securely only for the duration required by medical record-keeping laws, after which data is securely anonymized or permanently purged.",
  },
  {
    title: "Disclosure and Information Sharing",
    body: "Talk2Doc does not sell, rent, trade, or monetize your personal or health data to third-party advertisers or external marketers under any circumstances.\n\nAuthorized Disclosures: Information is disclosed strictly between the patient and their designated healthcare professional to provide clinical care, or to trusted infrastructure partners (such as HIPAA-compliant cloud hosting and secure payment processors) operating under strict data confidentiality agreements.\n\nLegal and Emergency Exceptions: We may only disclose information without prior consent when required by valid court order, subpoena, or in bona fide life-threatening medical emergencies where immediate disclosure is necessary to safeguard human life.\n\nAutomated License Reading: When a doctor uploads or photographs their PRC ID during registration, the images are sent to our AI service provider (OpenAI) to read the license number and dates so the registration form can be filled in automatically. The extracted details are shown to the doctor for review and correction, and are not used on their own to approve an account; license verification is still performed by Talk2Doc staff.",
  },
  {
    title: "Your Rights and Compliance",
    body: "Under applicable data privacy laws—including the Data Privacy Act of 2012 (RA 10173)—you are recognized as a data subject with specific legal rights regarding your information.\n\nYour Data Subject Rights: You have the right to be informed about how your data is collected and processed, the right to access and obtain a copy of your personal and medical records, the right to correct inaccurate or outdated information, and the right to request suspension or removal of your account, subject to mandatory medical record retention requirements.\n\nExercising Your Rights: If you have questions about your privacy or wish to exercise any of your data rights, please reach out through our official platform contact channels. You also retain the right to lodge a complaint with the National Privacy Commission (NPC) if you believe your privacy rights have been infringed.",
  },
];


function Stethoscope({ className = "" }) {
  return (
<svg width="273" height="273" viewBox="0 0 273 273" fill="none" xmlns="http://www.w3.org/2000/svg">
<path fill-rule="evenodd" clip-rule="evenodd" d="M15.6343 12.7969C7.55711 12.7969 1.00928 19.3447 1.00928 27.4219V97.5C1.00928 135.669 28.6418 167.385 64.9937 173.734V184.426C64.9937 232.335 103.831 271.171 151.739 271.171C199.647 271.171 238.485 232.335 238.485 184.426V123.703C238.485 115.626 231.937 109.078 223.86 109.078C215.783 109.078 209.235 115.626 209.235 123.703V184.426C209.235 216.181 183.493 241.921 151.739 241.921C119.985 241.921 94.2437 216.181 94.2437 184.426V173.267C129.386 165.956 155.791 134.812 155.791 97.5V27.4219C155.791 19.3447 149.243 12.7969 141.166 12.7969H119.837C111.76 12.7969 105.212 19.3447 105.212 27.4219C105.212 35.499 111.76 42.0469 119.837 42.0469H126.541V97.5C126.541 124.087 104.987 145.641 78.3999 145.641C51.8125 145.641 30.2593 124.087 30.2593 97.5V42.0469H36.9624C45.0395 42.0469 51.5874 35.499 51.5874 27.4219C51.5874 19.3447 45.0395 12.7969 36.9624 12.7969H15.6343Z" fill="#3CBEAE"/>
<path fill-rule="evenodd" clip-rule="evenodd" d="M234.606 38.6682C208.488 32.6877 182.468 49.0122 176.487 75.1299C170.506 101.248 186.831 127.268 212.948 133.249C239.066 139.229 265.087 122.905 271.068 96.7874C277.048 70.6696 260.725 44.6489 234.606 38.6682Z" fill="#2859C5"/>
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
                        confidentially, and only for authorized purposes.
                        </p>
                    </div>

                    <Stethoscope className="w-24 flex-shrink-0 sm:w-36 md:w-48"/>
                </section>

                <div className="mt-12 space-y-12 sm:mt-16">
                    {sections.map((section)=> (
                        <section key={section.title}>
                            <h2 className="text-2xl font-bold text-slate-800 sm:text-3xl">{section.title}</h2>
                            <div className="mt-4 space-y-4">
                                {section.body.split("\n\n").map((paragraph, i)=> (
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
    )
}

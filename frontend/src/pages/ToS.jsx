import { useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import Footer from "../components/Footer";

// Each body is split on blank lines into blocks. A block whose lines all
// start with "- " renders as a bulleted list; any other block is a paragraph.
const sections = [
     {
    title: "1. Conditions of use",
    body: "By accessing and using this online consultation platform, you acknowledge that you have read, understood, and agreed to comply with these Terms & Conditions. This platform is designed to provide users with access to licensed physicians for online medical consultation, guidance, and related healthcare services.\n\nUsers are expected to use the platform responsibly and strictly for legitimate health-related concerns, and must comply with all applicable healthcare regulations, telemedicine laws, and local government policies.\n\nWe reserve the right to modify or update these Terms & Conditions at any time to ensure compliance with legal and medical standards. Continued use of the platform after changes have been made indicates acceptance of the revised terms.",
  },
  {
    title: "2. Privacy Policy",
    body: "Before continuing to use our services, users are strongly encouraged to review our Privacy Policy, which explains how personal and medical information is collected, used, stored, and protected. Because this platform involves online medical consultations, we prioritize the confidentiality and security of patient health information.\n\nAll personal data and medical details shared during consultations are treated with strict confidentiality and are only accessible to authorized medical professionals involved in providing care. We implement appropriate security measures to protect your information against unauthorized access, disclosure, or misuse.\n\nBy using this platform, you consent to the collection and use of your information in accordance with our Privacy Policy.",
  },
  {
    title: "3. User Responsibilities",
    body: "Users are responsible for:\n\n- Keeping their login credentials secure and not sharing them with others.\n- Providing personal and medical information that is accurate, complete, and up to date.\n\nOnline consultations are not a replacement for emergency medical services. In case of life-threatening conditions or emergencies, users should immediately seek in-person medical attention or contact emergency services.\n\nThe following are prohibited and may result in restricted access, suspension, or permanent termination of the account:\n\n- Providing false or misleading health information.\n- Impersonating another person.\n- Harassing medical professionals or other users.\n- Abusing consultation services.\n- Using the platform for unlawful purposes.",
  },
  {
    title: "4. Accounts and Doctor Verification",
    body: "Users must verify their email address before using the platform. Verification links and one-time passwords (OTPs) sent by email expire after 10 minutes, after which a new one must be requested.\n\nDoctors must register with a valid Professional Regulation Commission (PRC) license and be verified by the Talk2Doc administrators before they can accept appointments or conduct consultations. Doctors are responsible for keeping their license details, specialties, schedules, and consultation rates accurate and up to date.",
  },
  {
    title: "5. Booking and Payment",
    body: "Appointments are booked by selecting an available schedule from a doctor's profile.\n\n- Payment must be completed within 3 minutes of starting a booking. Otherwise, the booking is automatically cancelled and the time slot is released to other patients.\n- Once paid, the booking is sent to the doctor for confirmation.\n- If the doctor does not confirm the booking within 24 hours, or before the scheduled consultation time, whichever comes first, the booking is automatically cancelled and the patient is refunded in full.",
  },
  {
    title: "6. Rescheduling",
    body: "Patients may request to reschedule a confirmed appointment to another available time slot of the same doctor, at no additional cost. If the doctor accepts, the appointment moves to the new schedule. If the doctor declines, the appointment remains confirmed at its original schedule.",
  },
  {
    title: "7. Cancellations",
    body: "Patients must provide a reason when cancelling an appointment.\n\nTo protect doctors' schedules and keep time slots available for other patients, the following limits apply to patient cancellations:\n\n- An appointment can be cancelled within 24 hours of booking it, and is then refunded in full automatically.\n- After this period it can no longer be cancelled by the patient, except for an emergency. Emergency cancellations are reviewed by the Talk2Doc administrators, who decide on the refund. The appointment may still be rescheduled.\n- Each patient may cancel a maximum of 3 appointments per calendar month. The limit resets on the 1st day of the following month. Emergency cancellations do not count toward it.\n- Leaving an unpaid booking before completing payment does not count toward this limit.\n\nDoctors may also decline or cancel appointments, or propose a new time. If the doctor declines or cancels, or the patient declines (or does not answer) a proposed new time, the patient is refunded in full automatically.\n\nNo-shows:\n\n- If the doctor does not start the consultation within 15 minutes of the scheduled time, it is recorded as a doctor no-show and the patient is refunded in full automatically.\n- If the doctor starts the consultation and the patient does not join within 15 minutes of the scheduled time, it is recorded as a patient no-show and the fee is not refunded. The patient may ask for a review within 48 hours if they had an emergency or a technical problem; the Talk2Doc administrators decide on the refund.\n\nThe fee covers the booked session length. A doctor may continue past it at no extra charge; a session that ends early is not partially refunded.",
  },
  {
    title: "8. Refunds",
    body: "A paid appointment is refunded in full automatically when:\n\n- The doctor declines or cancels the booking, or does not confirm it in time.\n- The doctor does not start the consultation (doctor no-show).\n- The patient declines, or does not answer, a new time proposed by the doctor.\n- The patient cancels within 24 hours of booking.\n- A payment arrives after the booking has already expired.\n\nEmergency cancellations, no-show appeals and reported problems with a consultation are reviewed by the Talk2Doc administrators before any refund is released.\n\nRefunds go back through PayMongo. For QR Ph payments the patient receives a link to claim the refund to the bank or e-wallet of their choice; the link is valid for 3 days and is re-issued once if it expires. If a refund cannot be sent automatically, the administrators send it manually and record the transfer reference. Refunds cover the amount paid for the appointment, less any applicable transfer fees described in Section 10. Patients are notified of the status of their refund through the platform.\n\nDoctors are paid for a consultation only after it has taken place (or the patient did not show for a consultation the doctor attended), once the 48-hour review period has passed.",
  },
  {
    title: "9. Online Consultations and Chat",
    body: "- Patients and doctors may join a video or audio consultation starting 10 minutes before the scheduled time until the end of the scheduled consultation period.\n- Users are responsible for having a stable internet connection and a working camera and microphone. A connection test is available before joining.\n- To help doctors prepare consultation notes, the audio of a consultation may be transcribed by an AI service. Generated notes are drafts that the doctor reviews and remains fully responsible for.\n- The chat between a patient and a doctor remains open for 3 days after the appointment date for follow-up questions, and must be used only for matters related to the consultation.",
  },
  {
    title: "10. Consultation, Platform, and Transfer Fees",
    body: "Users agree to pay all applicable fees associated with scheduled consultations. Consultation rates are set per service tier or by licensed physicians, and are presented before the booking is confirmed.\n\nThe following fees may also apply:\n\n- Platform fee: supports the operation, security, and maintenance of Talk2Doc, including video consultations, electronic medical records, appointment scheduling, and technical support. It may be included in the consultation fee or deducted as a service charge.\n- Transfer fees: charged by payment gateways, banks, and e-wallets on consultation bookings, doctor payouts, and eligible refunds, as disclosed at the time of payment or settlement.\n\nThe specific platform fee and transfer fee rates are still being finalized and will be published in these Terms once they take effect.",
  },
  {
    title: "11. Email Changes, Account Suspension, and Deletion",
    body: "Users may change the email address of their account from their settings:\n\n- The current password and a code sent to the new email address are required. The change takes effect only after the code is confirmed.\n- An email address can be changed only once every 30 days.\n- Changing the email address unlinks any connected Google sign-in, which can be linked again for the new address.\n\nTalk2Doc administrators may suspend any account that violates these Terms or shows suspicious activity. A suspended user cannot sign in or use the platform until the account is reinstated, and may contact support if they believe the suspension was made in error.\n\nUsers may request to delete their account from their settings. Deletion is scheduled 30 days after the request, and the request can be cancelled at any time within this period. While a doctor's account deletion is scheduled, the doctor cannot accept new appointments.",
  },
  {
    title: "12. Intellectual property",
    body: "All content, materials, features, design elements, logos, consultation systems, and services provided on this platform are the intellectual property of the application and its respective owners, unless otherwise stated. This includes medical interface designs, system functionalities, and informational content.\n\nUnauthorized copying, reproduction, distribution, modification, or commercial use of any part of the platform is strictly prohibited without prior written consent. All medical content provided by physicians during consultations is intended solely for the personal use of the patient and must not be redistributed or published without permission.",
  },
];

const textClass = "text-sm leading-relaxed text-slate-500 sm:text-[0.9375rem]";

export default function ToS() {
    const navigate = useNavigate();

    const closeHandler = () => navigate("/");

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
                {section.body.split("\n\n").map((block, i) => {
                  const lines = block.split("\n");
                  if (lines.every((line) => line.startsWith("- "))) {
                    return (
                      <ul key={i} className={`list-disc space-y-2 pl-5 marker:text-teal-500 ${textClass}`}>
                        {lines.map((line, j) => (
                          <li key={j}>{line.slice(2)}</li>
                        ))}
                      </ul>
                    );
                  }
                  return (
                    <p key={i} className={textClass}>
                      {block}
                    </p>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </main>

      <Footer />
    </div>
  );
}

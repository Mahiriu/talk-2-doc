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
    body: "Users must verify their email address before using the platform. Verification links and one-time passwords (OTPs) sent by email expire after 10 minutes, after which a new one must be requested. If the details entered during registration were wrong, the registration can be cancelled from the verification window before the email is verified, then corrected and submitted again.\n\nPatients under 18 years old must register with the consent of a parent or guardian, who provides their name, their relationship to the patient, and a valid ID.\n\nDoctors must register with a valid Professional Regulation Commission (PRC) license and be verified by the Talk2Doc administrators before they can accept appointments or conduct consultations. Doctors are responsible for keeping their license details, specialties, schedules, and consultation rates accurate and up to date.",
  },
  {
    title: "5. Booking and Payment",
    body: "Appointments are booked by selecting an available schedule from a doctor's profile and sending a booking request.\n\n- The request is sent to the doctor for confirmation. Nothing is charged at this point.\n- If the doctor declines the request, or does not confirm it within 24 hours or before the scheduled consultation time, whichever comes first, it is automatically cancelled. Nothing is charged.\n- Once the doctor confirms, the patient pays by the deadline shown on the appointment: within 6 hours, and no later than 1 hour before the scheduled time (or 15 minutes before it, if the doctor confirms later than that). A booking that is not paid for by then is automatically cancelled and the time slot is released to other patients.\n- Payment is made on PayMongo's secure checkout page, using the payment methods shown there. Talk2Doc does not handle the payment details entered on that page.\n- Once paid, a numbered receipt is issued and the appointment is confirmed. The consultation room opens only for paid, confirmed appointments.\n- A patient may have up to 3 booking requests waiting for a doctor's confirmation or for payment at a time.",
  },
  {
    title: "6. Consult Now Queue",
    body: "Instead of booking a schedule, a patient may join a doctor's queue for a same-day consultation while the doctor is online during their consultation hours and has an open slot today.\n\n- A queue visit is charged at the doctor's lowest consultation rate and is paid the same way as a booking. The first patient to pay is the first to be served.\n- Patients can join from 10 minutes before the doctor's next open slot.\n- A patient can only be in one queue at a time, and cannot join if they have a booking that starts within 30 minutes.\n\nThe patient is refunded in full automatically if they leave the queue before being called, the doctor removes them, they do not join within 5 minutes of being called, or the doctor can no longer see them. The doctor can no longer see them if the doctor's consultation hours end, the doctor is offline for 5 minutes, or the doctor's profile is hidden, suspended, or scheduled for deletion. Leaving a queue does not count toward the monthly cancellation limit in Section 8.",
  },
  {
    title: "7. Rescheduling",
    body: "Patients may request to reschedule a confirmed appointment to another available time slot of the same doctor, at no additional cost. If the doctor accepts, the appointment moves to the new schedule. If the doctor declines, or does not answer by the original scheduled time, the appointment remains confirmed at its original schedule.\n\nDoctors may also propose a new time. If the patient declines it, or does not answer before the original or the proposed time, whichever comes first, the appointment is cancelled and the patient is refunded in full automatically.",
  },
  {
    title: "8. Cancellations",
    body: "Patients must provide a reason when cancelling an appointment.\n\nTo protect doctors' schedules and keep time slots available for other patients, the following limits apply to patient cancellations:\n\n- An appointment can be cancelled within 24 hours of paying for it, and is then refunded in full automatically.\n- After this period it can no longer be cancelled by the patient, except for an emergency. Emergency cancellations are reviewed by the Talk2Doc administrators, who decide on the refund. The appointment may still be rescheduled.\n- Each patient may cancel a maximum of 3 appointments per calendar month. The limit resets on the 1st day of the following month. Emergency cancellations count toward this limit, but an emergency cancellation can still be submitted after the limit has been reached.\n- Cancelling a booking that has not been paid for yet, or leaving a checkout before completing payment, is free and does not count toward this limit.\n\nDoctors may also decline or cancel appointments. If the doctor declines or cancels, the patient is refunded in full automatically.\n\nNo-shows:\n\n- If the doctor does not start the consultation within 15 minutes of the scheduled time, it is recorded as a doctor no-show and the patient is refunded in full automatically. If the doctor is still finishing another consultation, the patient is notified and the 15 minutes start when that consultation ends, but the consultation must start within 45 minutes of the scheduled time.\n- If the doctor starts the consultation and the patient does not join within 15 minutes of the scheduled time, it is recorded as a patient no-show and the fee is not refunded. The patient may ask for a review within 48 hours if they had an emergency or a technical problem; the Talk2Doc administrators decide on the refund.\n\nThe fee covers the booked session length. A doctor may continue past it at no extra charge; a session that ends early is not partially refunded. A session that nobody ends is closed automatically 30 minutes after its scheduled end once both sides have left, or 3 hours after its scheduled end at the latest.",
  },
  {
    title: "9. Refunds",
    body: "A paid appointment is refunded in full automatically when:\n\n- The doctor declines or cancels the booking, or does not confirm it in time.\n- The doctor does not start the consultation (doctor no-show).\n- The patient declines, or does not answer, a new time proposed by the doctor.\n- The patient cancels within 24 hours of paying.\n- A payment arrives after the booking has already expired.\n- One of the Consult Now queue events in Section 6 occurs.\n\nThe following are reviewed by the Talk2Doc administrators before any refund is released:\n\n- Emergency cancellations.\n- No-show appeals, and reports of a problem with a completed consultation, which must be submitted with a reason within 48 hours.\n\nIf the administrators reject the request, the fee is not refunded. After a rejected emergency cancellation, Talk2Doc keeps the fee. After a completed consultation or a patient no-show, the doctor is paid as usual. Only one refund request can be made per appointment.\n\nA refund returns the full amount the patient paid, including the platform fee. Talk2Doc covers the transfer fee on the refund.\n\nRefunds go back through PayMongo. For QR Ph payments the patient receives a link to claim the refund to the bank or e-wallet of their choice; the link is valid for 3 days and is re-issued once if it expires. If a refund cannot be sent automatically, or more than 30 days have passed since the payment, the administrators send it manually and record the transfer reference. A refund is marked as completed only once the money has been sent. Patients are notified of the status of their refund through the platform.",
  },
  {
    title: "10. Doctor Payouts",
    body: "Doctors are paid for a consultation only after it has taken place (or the patient did not show for a consultation the doctor attended), once the 48-hour review period has passed. Until then the earning stays on hold, and it is cancelled if the appointment is refunded.\n\nPayouts are sent by the Talk2Doc administrators to the GCash, Maya, or bank account the doctor has enabled in their settings, less the withholding tax described in Section 12.",
  },
  {
    title: "11. Online Consultations and Chat",
    body: "- Patients and doctors may join a video or audio consultation starting 10 minutes before the scheduled time until the end of the scheduled consultation period.\n- Users are responsible for having a stable internet connection and a working camera and microphone. A connection test is available before joining.\n- With the patient's permission, the audio of a consultation may be transcribed by an AI service to help the doctor prepare consultation notes. Generated notes are drafts that the doctor reviews and remains fully responsible for.\n- The chat between a patient and a doctor remains open for 3 days after the appointment date for follow-up questions, and must be used only for matters related to the consultation.",
  },
  {
    title: "12. Consultation, Platform, and Transfer Fees",
    body: "Users agree to pay all applicable fees associated with scheduled consultations. Consultation rates are set per service tier or by licensed physicians, and the full amount is presented before the booking is confirmed. Each receipt keeps the rates in force when the payment was made.\n\nThe following fees and taxes apply:\n\n- Platform fee: 10% of the consultation fee, paid by the patient on top of the consultation fee. It supports the operation, security, and maintenance of Talk2Doc, including video consultations, electronic medical records, appointment scheduling, and technical support. It already includes 12% VAT.\n- Transfer fee: 1.5% of the total the patient pays, charged by the payment gateway and covered by Talk2Doc. It is not added to the patient's total or deducted from the doctor's earnings.\n- Withholding tax: 0.5% of the consultation fee, withheld from the doctor's payout.\n\nFor example, on a ₱1,000.00 consultation, the patient pays ₱1,100.00, which includes the ₱100.00 platform fee (of which ₱10.71 is VAT). Talk2Doc covers the ₱16.50 transfer fee, and the doctor receives ₱995.00 after ₱5.00 of withholding tax.",
  },
  {
    title: "13. Email Changes, Account Suspension, and Deletion",
    body: "Users may change the email address of their account from their settings:\n\n- The current password and a code sent to the new email address are required. The change takes effect only after the code is confirmed.\n- An email address can be changed only once every 30 days.\n- Changing the email address unlinks any connected Google sign-in, which can be linked again for the new address.\n\nTalk2Doc administrators may suspend any account that violates these Terms or shows suspicious activity. A suspended user cannot sign in or use the platform until the account is reinstated, and may contact support if they believe the suspension was made in error.\n\nUsers may request to delete their account from their settings:\n\n- Deletion is carried out 30 days after the request. The user can cancel the request at any time within this period, and the administrators may reject a request, in which case the user is notified.\n- Deletion waits until any open appointment, unsettled refund, or unpaid doctor earning has been completed, and does not proceed while the account is suspended.\n- While a doctor's account deletion is scheduled, the doctor cannot accept new appointments.\n- What is removed is described in the Privacy Policy. Deletion cannot be undone, but the same email address can be used to register again.",
  },
  {
    title: "14. Intellectual property",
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

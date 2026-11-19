// Content for the User Guide — the single source for both the guided tour
// (components/GuideTour.jsx, which points at things on the page) and the
// readable guide list (the "?" button in the navbar and Settings > User Guide).
//
// Each topic has one or more `steps`. A step is one stop of the tour:
//   route   - page the tour opens for this stop (omit to stay where you are)
//   target  - data-guide="..." name(s) of the element to point at, most
//             specific first; later names are fallbacks for when the first
//             isn't on the page (e.g. no appointments yet). Omit for a stop
//             that only explains something, with nothing to point at.
//   body    - what the user is looking at / should do
//   items   - [label, explanation] pairs listed under the body
//   note    - a caveat worth setting apart
//   missing - shown when the first target isn't on the page
//   emptyBody - replaces body, items and note when the first target isn't on
//             the page because there is nothing to act on yet (an empty list),
//             so the tour describes what's on screen. The guide list ignores it.
//
// Wording here must match the real labels on screen (button text, tab names),
// since the whole point is that users can find them.
import {
  BadgeCheck,
  Wallet,
  CalendarClock,
  ClipboardCheck,
  ListChecks,
  Captions,
  FileText,
  Pill,
  Search,
  IdCard,
  CreditCard,
  NotebookPen,
  CircleHelp,
  LayoutDashboard,
  Users,
  Undo2,
  Banknote,
  Settings,
  FlaskConical,
  Send,
} from "lucide-react";

// Writing rule for everything below: short and plain. One or two sentences
// per step, a few words per item, everyday words over system terms — a
// first-time user should get it at a glance.
export const DOCTOR_GUIDE = [
  {
    key: "dashboard",
    Icon: LayoutDashboard,
    title: "Your dashboard",
    summary: "Your home page: requests, today's patients, and search.",
    steps: [
      {
        route: "/doctor-dashboard",
        target: "dashboard-search",
        title: "Search",
        body: "Type a patient's name or what you need, like \"schedule\" or \"payment\", then pick a result.",
        note: "Tip: press / to jump to the search box.",
      },
      {
        route: "/doctor-dashboard",
        target: "dashboard-today",
        title: "Today's Appointments",
        body: "Your consultations for today. The next one is highlighted. A green dot means the patient is online. Press Go to Room to start.",
        missing: "Today's Appointments is near the top, below the summary cards.",
      },
      {
        route: "/doctor-dashboard",
        target: "dashboard-attention",
        title: "Pending Actions",
        body: "Everything waiting for your answer is listed here.",
        items: [
          ["Booking requests", "Press Accept, or Decline… to give a reason."],
          ["Reschedule or cancel requests", "Press Review to approve or decline."],
          ["No Medical Record yet", "Press Create Medical Record to write it."],
        ],
        missing: "This list is below today's appointments.",
      },
    ],
  },
  {
    key: "verification",
    Icon: BadgeCheck,
    title: "Get verified",
    summary: "Patients can book you only after an admin verifies you.",
    steps: [
      {
        route: "/doctor-profile",
        target: "verification",
        title: "Get verified",
        body: "Upload a valid government ID here, then press Submit for Verification.",
        items: [
          ["Medical License", "Must be Active. Renew it before it expires."],
          ["Valid ID", "Tick the consent box, choose the ID type, and upload a clear photo."],
          ["Review", "An admin checks it. You get a notification with the result."],
        ],
        note: "Until you are verified, you cannot save a schedule, accept appointments or join calls.",
        missing: "The Verification Documents card is below your profile details.",
      },
    ],
  },
  {
    key: "payment",
    Icon: Wallet,
    title: "Choose a payment method",
    summary: "Tell us where to send your earnings.",
    steps: [
      {
        route: "/settings?section=payment",
        target: "payment-methods",
        title: "Choose a payment method",
        body: "Turn on GCash, Maya or Bank Transfer, enter the account name and number, then press Save changes.",
        note: "You need at least one turned on before patients can book you.",
        missing: "You can find this under Settings › Payment Methods.",
      },
    ],
  },
  {
    key: "schedule",
    Icon: CalendarClock,
    title: "Set up your schedule",
    summary: "Set your fee and the hours patients can book.",
    steps: [
      {
        route: "/doctor-schedule",
        target: "schedule-rate",
        title: "Set your fee",
        body: "Enter how much one consultation costs (₱300 or more).",
        missing: "The Consultation Rate box is the first section on this page.",
      },
      {
        route: "/doctor-schedule",
        target: "schedule-timetable",
        title: "Set your hours",
        body: "Tick the days you are available, set the start and end time, and choose how long each session is. Then press Save Schedule.",
        note: "You can save only after you are verified.",
        missing: "The Weekly Availability Timetable is the second section on this page.",
      },
    ],
  },
  {
    key: "accept",
    Icon: ClipboardCheck,
    title: "Accept appointments",
    summary: "A new booking needs your Accept before it is final.",
    steps: [
      {
        route: "/appointments",
        target: ["appointment-request", "appointment-tabs"],
        title: "Accept appointments",
        body: "Press Accept on a new booking, or Decline and give a reason. The patient pays after you accept, and it's confirmed once they do.",
        items: [
          ["24 hours", "A request you do not answer expires after a day."],
          ["Reschedule or cancel", "These requests show on the appointment for you to approve or decline."],
          ["Tabs", "Today is everyone you'll see today. Upcoming is later dates. Archive is finished. Cancelled is the rest."],
        ],
        emptyBody: "No requests right now. New bookings appear here with Accept and Decline buttons, and you have 24 hours to answer.",
      },
    ],
  },
  {
    key: "actions",
    Icon: ListChecks,
    title: "Appointment buttons",
    summary: "Each appointment has buttons for what you can do.",
    steps: [
      {
        route: "/appointments",
        target: ["appointment-actions", "appointment-tabs"],
        title: "Appointment buttons",
        body: "The buttons you see depend on the appointment's status.",
        items: [
          ["Go to Room", "Chat with the patient and start the video call. Only you can end the meeting."],
          ["Cancel", "Cancel a confirmed appointment. A reason is needed."],
          ["View Conversation", "Archive tab: reopen the chat."],
          ["Create EMR / View/Edit EMR", "Archive tab: write or update the medical record."],
          ["View Transcript", "Archive tab: read the AI Scribe transcript."],
        ],
        emptyBody: "No appointments here yet. Once a patient books you, each appointment has buttons for what you can do, like Go to Room and Cancel.",
      },
    ],
  },
  {
    key: "scribe",
    Icon: Captions,
    title: "AI Scribe",
    summary: "An optional helper that writes your notes during a call.",
    steps: [
      {
        title: "What AI Scribe does",
        body: "AI Scribe listens to the consultation and drafts your notes for you.",
        items: [
          ["Consent first", "The patient is asked when they join. If they say no, nothing is recorded."],
          ["During the call", "Press the captions button to start. You can pause anytime."],
          ["After the call", "You get draft notes. Review, edit, then save them."],
        ],
        note: "Nothing is saved to the patient's record until you save it.",
      },
    ],
  },
  {
    key: "emr",
    Icon: FileText,
    title: "Medical Records (EMR)",
    summary: "Each patient's notes, diagnosis and history.",
    steps: [
      {
        route: "/patient-records",
        target: ["emr-view-details", "emr-list"],
        title: "Medical Records (EMR)",
        body: "Records lists every patient you have seen. Press View Details to open one.",
        items: [
          ["Create an EMR", "Right after a call, or from Appointments › Archive › Create EMR."],
          ["Fill it in", "Complaint, history, notes and diagnosis. Save Draft keeps your work."],
          ["Sign & Finalize", "Add your signature to finish. It needs a diagnosis and one prescription."],
        ],
        emptyBody: "Records lists every patient you have seen. Yours is empty for now. You can create your first EMR after your first consultation.",
      },
    ],
  },
  {
    key: "prescriptions",
    Icon: Pill,
    title: "Prescriptions",
    summary: "Written inside the EMR. The patient sees them right away.",
    steps: [
      {
        route: "/patient-records",
        target: ["emr-view-details", "emr-list"],
        title: "Prescriptions",
        body: "Open a patient's EMR, go to Prescriptions, and press Add Prescription.",
        items: [
          ["What to enter", "Medicine, dosage, how often, how long, and instructions."],
          ["Quick add", "View Details also lets you add one to the latest record."],
          ["For the patient", "It shows in their Profile › Prescription tab as a PDF."],
        ],
        emptyBody: "You write prescriptions inside a patient's EMR. No patient records yet, so you can do this after your first consultation.",
      },
    ],
  },
  {
    key: "labs",
    Icon: FlaskConical,
    title: "Lab requests",
    summary: "Ask a patient to have lab tests done, from their EMR.",
    steps: [
      {
        route: "/patient-records",
        target: ["emr-view-details", "emr-list"],
        title: "Lab requests",
        body: "Open a patient's EMR, go to Lab Requests, and press Request Lab Tests.",
        items: [
          ["Pick the tests", "Tap each test to tick it. Type anything else under Other tests."],
          ["Reason and priority", "The reason fills in from the diagnosis. Choose Routine or Urgent."],
          ["Preparation", "Fasting and sample tips fill in from the tests. Edit them freely."],
          ["Send to patient", "They're notified and can download it under My Records › Lab Requests."],
        ],
        note: "Save the EMR first. Lab requests are optional and not needed to sign.",
        emptyBody: "You request lab tests inside a patient's EMR. No patient records yet, so you can do this after your first consultation.",
      },
    ],
  },
  {
    key: "referrals",
    Icon: Send,
    title: "Referrals",
    summary: "Send a patient to another hospital, clinic or specialist.",
    steps: [
      {
        route: "/patient-records",
        target: ["emr-view-details", "emr-list"],
        title: "Referrals",
        body: "Open a patient's EMR, go to Referrals, and press Refer Patient.",
        items: [
          ["Refer to", "Type the hospital, clinic or specialist. The rest is optional."],
          ["Reason", "Choose Outpatient or Emergency, and tick what it's for."],
          ["Clinical summary", "Filled in from the EMR. Edit it if you like."],
          ["Send to patient", "They're notified and can download it under My Records › Referrals."],
        ],
        note: "Save the EMR first. The patient's details are added for you.",
        emptyBody: "You refer patients from inside their EMR. No patient records yet, so you can do this after your first consultation.",
      },
    ],
  },
];

export const PATIENT_GUIDE = [
  {
    key: "dashboard",
    Icon: LayoutDashboard,
    title: "Your dashboard",
    summary: "Your home page: your next visit, doctors, and updates.",
    steps: [
      {
        route: "/patient-dashboard",
        target: "dashboard-search",
        title: "Search for a doctor",
        body: "Type a doctor's name or specialization, then pick one to see their profile.",
        note: "Tip: press / to jump to the search box.",
      },
      {
        route: "/patient-dashboard",
        target: "dashboard-next",
        title: "Your next consultation",
        body: "Your next confirmed appointment and its countdown. Press Go to Room to chat and join the call.",
        missing: "This is the first card on your dashboard.",
      },
      {
        route: "/patient-dashboard",
        target: "dashboard-attention",
        title: "Updates & Reminders",
        body: "Anything still pending is listed here.",
        items: [
          ["Waiting for a doctor", "Bookings, reschedules or cancellations not answered yet."],
          ["Refunds", "Refunds still being reviewed."],
          ["Rate your visit", "Finished visits you have not rated."],
        ],
        missing: "This list is at the bottom of your dashboard.",
      },
    ],
  },
  {
    key: "find",
    Icon: Search,
    title: "Find a doctor",
    summary: "Browse all verified doctors.",
    steps: [
      {
        route: "/find-doctors",
        target: "doctor-search",
        title: "Find a doctor",
        body: "All verified doctors are listed here. Use these to narrow the list:",
        items: [
          ["Search", "Type a name or specialization."],
          ["Online now", "Show only doctors who are online."],
          ["Select Location / Filters", "Choose a region or a specialization."],
          ["Pages", "15 doctors per page. Use the page numbers below the list."],
        ],
      },
    ],
  },
  {
    key: "info",
    Icon: IdCard,
    title: "View a doctor's information",
    summary: "Check a doctor before you book.",
    steps: [
      {
        route: "/find-doctors",
        target: ["view-info", "doctor-search"],
        title: "View a doctor's information",
        body: "Press View Info to see the doctor's experience, hospitals, schedule, fee and reviews.",
        emptyBody: "No doctors listed right now. Each doctor will have a View Info button with their experience, schedule and fee.",
      },
    ],
  },
  {
    key: "book",
    Icon: CreditCard,
    title: "Book and pay",
    summary: "Pick a time, send a request, and pay once the doctor accepts.",
    steps: [
      {
        route: "/find-doctors",
        target: ["book-now", "doctor-search"],
        title: "Book and pay",
        body: "Press Book Now, then follow the steps:",
        items: [
          ["1. Date and time", "Pick a green date, then a time."],
          ["2. Your concern", "Tell the doctor what you feel."],
          ["3. Health history", "Allergies and past conditions. Only this doctor sees it."],
          ["4. Review", "Check the fee, then press Send Booking Request. Nothing is charged yet."],
        ],
        note: "The doctor has 24 hours to accept. Once they do, press Pay Now in My Appointments before the deadline shown there to confirm it.",
        emptyBody: "No doctors listed right now. Each doctor will have a Book Now button: pick a time, tell the doctor your concern, then send your request.",
      },
    ],
  },
  {
    key: "actions",
    Icon: ListChecks,
    title: "Appointment buttons",
    summary: "Join, reschedule, cancel or rate your appointment.",
    steps: [
      {
        route: "/appointments",
        target: ["appointment-actions", "appointment-tabs"],
        title: "Appointment buttons",
        body: "Each appointment has buttons for what you can do:",
        items: [
          ["Go to Room", "Chat with your doctor and join the video call."],
          ["Reschedule", "Ask to move to another time. No extra fee."],
          ["Cancel", "Cancel within 24 hours of paying for a full refund. You get 3 per month. After that, only for an emergency. Cancelling before you pay is free."],
          ["Rate Doctor", "Archive tab: rate a finished visit."],
        ],
        emptyBody: "No appointments here yet. Once you book a doctor, each appointment has buttons like Go to Room, Reschedule and Cancel.",
      },
    ],
  },
  {
    key: "records",
    Icon: NotebookPen,
    title: "Prescriptions and doctor's notes",
    summary: "What your doctors write for you is in your profile.",
    steps: [
      {
        route: "/patient-profile?tab=prescription",
        target: "profile-tabs",
        title: "Prescriptions and doctor's notes",
        body: "On a computer or tablet they're under My Records in the sidebar. On a phone, open your profile from your photo at the top right and use the tabs:",
        items: [
          ["Prescription", "Your medicines and how to take them. You can download each as a PDF."],
          ["Notes", "Your doctor's diagnosis and notes for each visit."],
          ["My Doctor", "The doctors you have seen."],
          ["Lab Requests", "Tests your doctor asked for, with how to prepare. Download one to bring to the laboratory."],
          ["Referrals", "Where your doctor sent you, and why. Download the form to bring with you."],
        ],
        note: "Your newest notes also show under Latest from your doctors on your dashboard.",
      },
    ],
  },
];

// The admin portal (role "staff"). Its pages sit under AdminHeader.
export const ADMIN_GUIDE = [
  {
    key: "dashboard",
    Icon: LayoutDashboard,
    title: "Your dashboard",
    summary: "Totals and charts for the whole platform.",
    steps: [
      {
        route: "/admin-dashboard",
        target: "admin-stats",
        title: "Your dashboard",
        body: "A quick look at Talk2Doc: patients, doctors, appointments and deleted accounts.",
        items: [
          ["Total Doctors", "Also shows how many are verified."],
          ["Charts below", "Appointments, specializations, users and consultations."],
        ],
      },
    ],
  },
  {
    key: "doctors",
    Icon: BadgeCheck,
    title: "Verify doctors",
    summary: "Check each new doctor's PRC license before they can take patients.",
    steps: [
      {
        route: "/admin-verifications",
        target: ["admin-list", "admin-list-search"],
        title: "Verify doctors",
        body: "New doctors wait here until you check their PRC license.",
        items: [
          ["View", "Open a doctor's license and documents."],
          ["Approve, Reject, Request more information", "Your decision. The doctor is told right away."],
          ["Filter", "Show only Pending, Verified, Rejected or Needs Info."],
          ["Suspend", "Stop a doctor's account from being used."],
        ],
        missing: "Use the Doctors icon in the header to open this list.",
      },
    ],
  },
  {
    key: "patients",
    Icon: Users,
    title: "Patients",
    summary: "Every patient, their ID, and parental consent for minors.",
    steps: [
      {
        route: "/admin-verifications?tab=patients",
        target: ["admin-patient-filters", "admin-list"],
        title: "Patients",
        body: "Every patient on Talk2Doc. Pick a filter to narrow the list.",
        items: [
          ["Minors (<18)", "Patients under 18 and their parental consent."],
          ["ID Submitted / No ID Attached", "Who has uploaded an ID."],
        ],
      },
    ],
  },
  {
    key: "refunds",
    Icon: Undo2,
    title: "Refunds",
    summary: "Decide on refunds for cancelled, paid appointments.",
    steps: [
      {
        route: "/admin-refunds",
        target: ["admin-refund-list", "admin-refund-filters"],
        title: "Refunds",
        body: "Paid appointments that were cancelled wait here for your decision.",
        items: [
          ["View", "Read why it was cancelled."],
          ["Approve Refund / Decline", "Your decision. The patient is told right away."],
        ],
        note: "The red number on the Refunds icon is how many are waiting.",
      },
    ],
  },
  {
    key: "earnings",
    Icon: Banknote,
    title: "Earnings and payouts",
    summary: "What doctors earned, paying them, and payment fees.",
    steps: [
      {
        route: "/admin-earnings",
        target: "admin-earnings-breakdown",
        title: "Doctor earnings",
        body: "What each verified doctor has earned, and what is still unpaid.",
        items: [["View Details", "Every consultation behind a doctor's total."]],
      },
      {
        route: "/admin-earnings",
        target: "admin-payouts",
        title: "Pay doctors",
        body: "Press Payout to send a doctor their pending earnings, then Confirm.",
      },
      {
        route: "/admin-earnings",
        target: "admin-fee-logs",
        title: "Payment fees",
        body: "Every patient payment and the gateway fee Talk2Doc paid on it.",
      },
    ],
  },
  {
    key: "settings",
    Icon: Settings,
    title: "Settings",
    summary: "Your account, plus requests from users.",
    steps: [
      {
        route: "/admin-settings",
        target: "admin-settings-menu",
        title: "Settings",
        body: "Your account, password and text size, and what users have sent in.",
        items: [
          ["Deletion Requests", "Users asking to delete their account."],
          ["Support Queries", "Messages from the Contact Us form."],
          ["Activity Log", "What admins have changed, and when."],
        ],
      },
    ],
  },
];

// Appended to every tour as the last stop: where to find the guide again.
export const GUIDE_CLOSING_STEP = {
  key: "closing",
  Icon: CircleHelp,
  title: "You're all set",
  steps: [
    {
      target: ["nav-guide", "nav-menu"],
      title: "You're all set",
      body: "Open this guide anytime from the User Guide button here.",
      missing: "On a phone, open this menu and choose User Guide.",
    },
  ],
};

// Admin settings have no User Guide entry, so admins are only pointed at the
// header button.
const ADMIN_CLOSING_STEP = {
  ...GUIDE_CLOSING_STEP,
  steps: [
    {
      ...GUIDE_CLOSING_STEP.steps[0],
      body: "Open this guide anytime from the User Guide button here.",
    },
  ],
};

export function getGuideTopics(role) {
  if (role === "doctor") return DOCTOR_GUIDE;
  if (role === "patient") return PATIENT_GUIDE;
  if (role === "staff") return ADMIN_GUIDE;
  return [];
}

export function getGuideClosingStep(role) {
  return role === "staff" ? ADMIN_CLOSING_STEP : GUIDE_CLOSING_STEP;
}

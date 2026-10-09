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
} from "lucide-react";

export const DOCTOR_GUIDE = [
  {
    key: "dashboard",
    Icon: LayoutDashboard,
    title: "Your dashboard",
    summary: "Your home page: what needs your answer, today's patients and a search bar.",
    steps: [
      {
        route: "/doctor-dashboard",
        target: "dashboard-search",
        title: "Search for anything",
        body: "Type what you are looking for — a patient's name, \"schedule\", \"payment\", \"EMR\" — and pick a result to go straight there.",
        items: [
          ["Patients and appointments", "Your own patients and bookings show up by name."],
          ["Actions and pages", "Everything a doctor can do, even if it is tucked inside Settings or your Profile."],
          ["How to…", "Results that start with \"How to\" open this guide at that topic."],
        ],
        note: "Press / on your keyboard to jump to the search box. Use the arrow keys and Enter to choose a result.",
      },
      {
        route: "/doctor-dashboard",
        target: "dashboard-attention",
        title: "Needs your action",
        body: "Anything waiting on you is listed here first, so nothing expires unnoticed.",
        items: [
          ["Booking requests", "Press Accept right here, or Decline… to open the appointment and give a reason."],
          ["Reschedule and cancellation requests", "Review opens the appointment so you can approve or decline."],
          ["No EMR yet", "A finished consultation without a medical record. Create EMR opens a new one."],
        ],
        missing: "The Needs your action list sits near the top of your dashboard.",
      },
      {
        route: "/doctor-dashboard",
        target: "dashboard-today",
        title: "Today's schedule",
        body: "Every consultation booked for today, in order. The next one is highlighted with a countdown, and a green dot means that patient has Talk2Doc open right now. Go to Room opens the consultation room.",
        missing: "Today's schedule sits below the four summary cards on your dashboard.",
      },
    ],
  },
  {
    key: "verification",
    Icon: BadgeCheck,
    title: "Get verified",
    summary: "Patients can only find and book you once an admin has verified your account.",
    steps: [
      {
        route: "/doctor-profile",
        target: "verification",
        title: "Get verified",
        body: "Verification happens here, on your Profile. Your PRC license from registration is already on file — add a valid government ID, then press Submit for Verification.",
        items: [
          ["Medical License", "Has to be Active. Use Renew / Update when it is close to expiring."],
          ["Valid ID", "Tick the consent box, choose the ID type, then upload a clear photo or PDF."],
          ["Review", "An admin checks your documents. You get a notification with the result, or a list of what is still needed."],
        ],
        note: "Until you are verified you can edit your profile, but you cannot save a schedule, accept appointments or join calls.",
        missing: "Your profile is still loading. The Verification Documents card sits below your profile details on this page.",
      },
    ],
  },
  {
    key: "payment",
    Icon: Wallet,
    title: "Choose a payment method",
    summary: "Tell Talk2Doc where your consultation earnings should be sent.",
    steps: [
      {
        route: "/settings?section=payment",
        target: "payment-methods",
        title: "Choose a payment method",
        body: "Switch on each payout method you accept — GCash, Maya or Bank Transfer — fill in the account name and number, then press Save changes.",
        note: "At least one method has to be switched on before patients can see and book you.",
        missing: "Your payment methods are still loading. You can always find them under Settings › Payment Methods.",
      },
    ],
  },
  {
    key: "schedule",
    Icon: CalendarClock,
    title: "Set up your schedule",
    summary: "Your fee and weekly hours decide which time slots patients can book.",
    steps: [
      {
        route: "/doctor-schedule",
        target: "schedule-rate",
        title: "Set your consultation fee",
        body: "Enter the standard fee patients pay for one consultation (₱300 or more).",
        missing: "Your schedule is still loading. The Consultation Rate box is the first section on this page.",
      },
      {
        route: "/doctor-schedule",
        target: "schedule-timetable",
        title: "Set your weekly hours",
        body: "Tick the days you are available, set each day's start and end time, and choose a session length. Talk2Doc turns those hours into bookable time slots. Press Save Schedule when you are done.",
        note: "Saving is locked until your account is verified. You can come back to this page anytime from Profile › Set Schedule.",
        missing: "Your schedule is still loading. The Weekly Availability Timetable is the second section on this page.",
      },
    ],
  },
  {
    key: "accept",
    Icon: ClipboardCheck,
    title: "Accept appointments",
    summary: "A new booking waits for your confirmation before it is final.",
    steps: [
      {
        route: "/appointments",
        target: ["appointment-request", "appointment-tabs"],
        title: "Accept appointments",
        body: "A new booking arrives already paid and marked Pending Confirmation. Press Accept to confirm it, or Decline and give a reason. New requests also appear under Needs your action on your dashboard, where you can accept them in one click.",
        items: [
          ["24 hours", "A request you do not answer expires after a day, and the patient's refund goes to admin review."],
          ["Reschedules and cancellations", "When a patient asks to move or cancel a visit, the request appears on the appointment the same way for you to approve or decline."],
          ["Tabs", "Upcoming is this week, Soon is anything later, Archive holds finished consultations and Cancelled the rest."],
        ],
        missing: "You have no booking requests waiting right now. When one comes in, it appears in the Upcoming or Soon tab with Accept and Decline buttons.",
      },
    ],
  },
  {
    key: "actions",
    Icon: ListChecks,
    title: "Appointment buttons",
    summary: "Everything you can do with an appointment is a button on its card.",
    steps: [
      {
        route: "/appointments",
        target: ["appointment-actions", "appointment-tabs"],
        title: "Appointment buttons",
        body: "Each appointment shows its status badge with its buttons right below it — on the right side of the card, or under the patient's name on a phone. Which buttons appear depends on the appointment's status:",
        items: [
          ["Go to Room", "Opens the consultation room, where you chat with the patient and start the video call. A Ready or Live tag on the button means it is time. Only you can end the meeting — the patient stays in the call until you press End Meeting."],
          ["Cancel", "Cancels a confirmed appointment. A reason is required."],
          ["View Conversation", "In the Archive tab — reopen the chat from a finished consultation."],
          ["Create EMR / View/Edit EMR", "In the Archive tab — write or update the medical record of a finished consultation."],
          ["View Transcript", "In the Archive tab — read the AI Scribe transcript, when one was recorded."],
        ],
        missing: "There is no appointment in this tab to point at yet. Once a patient books you, the buttons appear on each appointment, below its status badge.",
      },
    ],
  },
  {
    key: "scribe",
    Icon: Captions,
    title: "AI Scribe",
    summary: "An optional note-taking assistant for your video consultations.",
    steps: [
      {
        title: "What AI Scribe does",
        body: "AI Scribe listens to the consultation and drafts your clinical notes, so you can focus on the patient instead of typing.",
        items: [
          ["Consent first", "The patient is asked when they join the call. If they decline, nothing is recorded and the AI Scribe button stays disabled."],
          ["During the call", "Press the captions button in the call controls to open AI Scribe and start recording. You can pause it anytime."],
          ["After the call", "When you end the meeting, the recording is transcribed and turned into draft notes. Review and edit them, then save them to the patient's record."],
        ],
        note: "The draft is only a starting point — nothing reaches the patient's record until you save it.",
      },
    ],
  },
  {
    key: "emr",
    Icon: FileText,
    title: "Electronic Medical Records (EMR)",
    summary: "Each consultation's notes, diagnosis and history, kept per patient.",
    steps: [
      {
        route: "/patient-records",
        target: "emr-list",
        title: "Electronic Medical Records (EMR)",
        body: "Records lists every patient you have consulted. View Details opens a patient's information, past encounters and prescriptions.",
        items: [
          ["Create an EMR", "From the notes window right after a call, or later from Appointments › Archive › Create EMR."],
          ["Fill it in", "Chief complaint, history, clinical notes and a diagnosis. Save Draft keeps your progress."],
          ["Sign & Finalize", "Add your signature to finalize the record. It needs a diagnosis and at least one prescription."],
        ],
      },
    ],
  },
  {
    key: "prescriptions",
    Icon: Pill,
    title: "Prescriptions",
    summary: "Written inside the patient's EMR, and visible to the patient right away.",
    steps: [
      {
        route: "/patient-records",
        target: ["emr-view-details", "emr-list"],
        title: "Handling prescriptions",
        body: "Prescriptions are written inside a patient's EMR. Open the record, go to its Prescriptions section and press Add Prescription.",
        items: [
          ["What to enter", "Medicine name, dosage, frequency, duration and any instructions."],
          ["Quick add", "View Details on this page also lets you add a prescription to the patient's latest record."],
          ["What the patient sees", "It appears under their Profile › Prescription tab, where they can download it as a PDF."],
        ],
        missing: "You have no patient records yet. After your first consultation, each patient here gets a View Details button.",
      },
    ],
  },
];

export const PATIENT_GUIDE = [
  {
    key: "dashboard",
    Icon: LayoutDashboard,
    title: "Your dashboard",
    summary: "Your home page: your next consultation, what is pending and a search bar.",
    steps: [
      {
        route: "/patient-dashboard",
        target: "dashboard-search",
        title: "Search for anything",
        body: "Type what you are looking for — a doctor's name, \"prescription\", \"refund\", \"password\" — and pick a result to go straight there.",
        items: [
          ["Doctors and appointments", "Doctors on Talk2Doc and your own bookings show up by name."],
          ["Actions and pages", "Everything a patient can do, even if it is tucked inside Settings or your Profile."],
          ["How to…", "Results that start with \"How to\" open this guide at that topic."],
        ],
        note: "Press / on your keyboard to jump to the search box. Use the arrow keys and Enter to choose a result.",
      },
      {
        route: "/patient-dashboard",
        target: "dashboard-next",
        title: "Your next consultation",
        body: "Your soonest confirmed appointment, with a countdown and whether your doctor is online. Go to Room opens the consultation room, where you chat with the doctor and join the video call.",
        missing: "Your next consultation is the first card on your dashboard.",
      },
      {
        route: "/patient-dashboard",
        target: "dashboard-attention",
        title: "Needs your attention",
        body: "Anything still pending is listed here, so you always know where a booking stands.",
        items: [
          ["Waiting for a doctor", "Bookings, reschedules and cancellations a doctor has not answered yet."],
          ["Refunds", "Refund requests an admin is still reviewing."],
          ["Rate your visit", "Finished consultations you have not rated yet."],
        ],
        missing: "The Needs your attention list sits below your next consultation.",
      },
    ],
  },
  {
    key: "find",
    Icon: Search,
    title: "Find a doctor",
    summary: "Browse every verified doctor available for online consultation.",
    steps: [
      {
        route: "/find-doctors",
        target: "doctor-search",
        title: "Find a doctor",
        body: "Every verified doctor is listed on this page with their specialization, location, fee and the days they are available. Use these controls to narrow the list:",
        items: [
          ["Search", "Type a doctor's name or a specialization."],
          ["Online now", "Shows only doctors with a green dot — they have Talk2Doc open right now."],
          ["Select Location / Filters", "Narrow the list by region or by specialization."],
          ["Pages", "The list shows 15 doctors at a time. Use the page numbers under it to see more."],
        ],
      },
    ],
  },
  {
    key: "info",
    Icon: IdCard,
    title: "View a doctor's information",
    summary: "Check a doctor's background before you book.",
    steps: [
      {
        route: "/find-doctors",
        target: ["view-info", "doctor-search"],
        title: "View a doctor's information",
        body: "View Info opens the doctor's full profile: experience, every hospital they practice at, education, their calendar for the month, the consultation fee and reviews from other patients. On the list itself, a doctor with several hospitals shows the primary one with a “+ more” button for the rest.",
        missing: "No doctors are listed right now, so there is no card to point at. When doctors appear, each one has a View Info button.",
      },
    ],
  },
  {
    key: "book",
    Icon: CreditCard,
    title: "Book and pay",
    summary: "Reserve a time slot and pay online in four short steps.",
    steps: [
      {
        route: "/find-doctors",
        target: ["book-now", "doctor-search"],
        title: "Book and pay",
        body: "Book Now starts the booking steps:",
        items: [
          ["1. Date and time", "Green dates are the doctor's available days. Pick one, then an open time slot."],
          ["2. Your concern", "Describe what is bothering you and confirm your contact details."],
          ["3. Health history", "Allergies, past conditions and the like — shared only with this doctor."],
          ["4. Payment", "Review the fee, then press Proceed to Payment to pay on the secure checkout page."],
        ],
        note: "After you pay, the booking shows as Pending Confirmation until the doctor accepts it. If they do not accept within 24 hours, the request expires and a refund request is submitted for you.",
        missing: "No doctors are listed right now, so there is no card to point at. When doctors appear, each one has a Book Now button.",
      },
    ],
  },
  {
    key: "actions",
    Icon: ListChecks,
    title: "Appointment buttons",
    summary: "Join, reschedule, cancel or rate — each one is a button on the appointment.",
    steps: [
      {
        route: "/appointments",
        target: ["appointment-actions", "appointment-tabs"],
        title: "Appointment buttons",
        body: "Each appointment under My Appointments shows its status badge with its buttons right below it — on the right side of the card, or under the doctor's name on a phone:",
        items: [
          ["Go to Room", "Opens the consultation room, where you chat with your doctor and join the video call once the doctor starts it. The call ends when your doctor ends the meeting."],
          ["Reschedule", "Ask to move a confirmed appointment to another time slot, at no extra fee."],
          ["Cancel", "Cancel, or request a cancellation and refund. You get 3 cancellations per week."],
          ["Rate Doctor", "In the Archive tab — leave a rating after a finished consultation."],
        ],
        missing: "There is no appointment in this tab to point at yet. Once you book a doctor, the buttons appear on each appointment, below its status badge.",
      },
    ],
  },
  {
    key: "records",
    Icon: NotebookPen,
    title: "Prescriptions and doctor's notes",
    summary: "Everything your doctors write for you is kept in your profile.",
    steps: [
      {
        route: "/patient-profile?tab=prescription",
        target: "profile-tabs",
        title: "Prescriptions and doctor's notes",
        body: "Open your profile from your photo at the top-right corner, then use these tabs:",
        items: [
          ["Prescription", "Every medicine prescribed to you, with its dosage and instructions. Each one can be downloaded as a PDF."],
          ["Notes", "Your doctor's diagnosis and consultation notes for each visit."],
          ["My Doctor", "The doctors you have consulted."],
        ],
        note: "Your newest notes and prescriptions also appear under Latest from your doctors on your dashboard. Want everything in one file? Settings › Data Backup exports a PDF summary.",
      },
    ],
  },
];

// Appended to both tours as the last stop: where to find the guide again.
export const GUIDE_CLOSING_STEP = {
  key: "closing",
  Icon: CircleHelp,
  title: "You're all set",
  steps: [
    {
      target: ["nav-guide", "nav-menu"],
      title: "You're all set",
      body: "You can reopen this guide whenever you need it from the User Guide button here, or from Settings › User Guide.",
      missing: "On a phone, open this menu and choose User Guide.",
    },
  ],
};

export function getGuideTopics(role) {
  if (role === "doctor") return DOCTOR_GUIDE;
  if (role === "patient") return PATIENT_GUIDE;
  return [];
}

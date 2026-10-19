import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { BookOpen, Compass, X } from "lucide-react";
import { getCurrentUser, isAuthenticated, saveUser, getMe, completeUserGuide } from "../api/authService";
import { getGuideTopics, getGuideClosingStep } from "../constants/userGuide";
import { UserGuideContext } from "../hooks/useUserGuide";
import GuideTopics from "./GuideTopics";
import GuideTour from "./GuideTour";

const Colors = {
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  tealTint: "#ccfbf1",
  tealDeep: "#0f766e",
};

// Where each role lands after logging in — the first-time welcome appears here.
const DASHBOARDS = { doctor: "/doctor-dashboard", patient: "/patient-dashboard", staff: "/admin-dashboard" };

const WELCOME_COPY = {
  doctor:
    "Take a short tour of getting verified, choosing how you get paid, setting your schedule, and running a consultation from first request to prescription.",
  patient:
    "Take a short tour of finding a doctor, booking and paying for a consultation, and where to find the prescriptions and notes your doctor gives you.",
  staff:
    "Take a short tour of the admin portal: verifying doctors, patients, refunds, paying doctors, and requests from users.",
};

const GUIDE_SUBTITLES = {
  doctor: "What you can do on Talk2Doc as a doctor",
  patient: "What you can do on Talk2Doc as a patient",
  staff: "What you can do in the admin portal",
};

const currentPath = () => window.location.pathname + window.location.search;

// Stops the guide from opening by itself again. The cached user is updated
// first so this takes effect immediately, even if the request is slow or fails.
function markGuideSeen() {
  const cached = getCurrentUser();
  if (!cached || cached.guide_completed === true) return;
  saveUser({ ...cached, guide_completed: true });
  completeUserGuide().catch(() => {});
}

// First-time greeting, shown once per account on the dashboard.
function WelcomeModal({ firstName, role, onStart, onDismiss }) {
  useEffect(() => {
    const handleKeyDown = (e) => e.key === "Escape" && onDismiss();
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onDismiss]);

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-guide-welcome-title"
        className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl animate-modal-in sm:max-w-md sm:p-8"
      >
        <span
          className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full"
          style={{ background: Colors.tealTint, color: Colors.tealDeep }}
        >
          <Compass size={28} />
        </span>
        <h2 id="t2d-guide-welcome-title" className="text-lg font-bold sm:text-xl" style={{ color: Colors.textDark }}>
          Welcome to Talk2Doc{firstName ? `, ${firstName}` : ""}!
        </h2>
        <p className="mt-2 text-sm leading-relaxed" style={{ color: Colors.textMute }}>
          {WELCOME_COPY[role]}
        </p>

        <div className="mt-6 flex flex-col gap-2 sm:flex-row-reverse">
          <button
            type="button"
            autoFocus
            onClick={onStart}
            className="flex-1 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Start the tour
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="flex-1 rounded-lg border border-slate-200 px-5 py-2.5 text-sm font-semibold hover:bg-slate-50"
            style={{ color: Colors.textMute }}
          >
            Maybe later
          </button>
        </div>
        <p className="mt-4 text-xs leading-relaxed" style={{ color: Colors.textMute }}>
          You can open the guide anytime from <strong>User Guide</strong> in the top bar{role === "staff" ? "." : ", or from Settings."}
        </p>
      </div>
    </div>,
    document.body
  );
}

// The readable guide, opened from the navbar's User Guide button.
function GuideModal({ role, topics, onShow, onStartTour, onClose }) {
  useEffect(() => {
    const handleKeyDown = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4 py-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="t2d-guide-title"
        className="flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl animate-modal-in"
      >
        <div className="flex items-start justify-between gap-3 border-b p-5" style={{ borderColor: Colors.cardBorder }}>
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{ background: Colors.tealTint, color: Colors.tealDeep }}
            >
              <BookOpen size={20} />
            </span>
            <div className="min-w-0">
              <h2 id="t2d-guide-title" className="text-lg font-bold" style={{ color: Colors.textDark }}>
                User Guide
              </h2>
              <p className="text-xs" style={{ color: Colors.textMute }}>
                {GUIDE_SUBTITLES[role] ?? GUIDE_SUBTITLES.patient}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the guide"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-slate-100"
            style={{ color: Colors.textMute }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <GuideTopics topics={topics} onShow={onShow} />
        </div>

        <div
          className="flex flex-col gap-3 border-t p-5 sm:flex-row sm:items-center sm:justify-between"
          style={{ borderColor: Colors.cardBorder }}
        >
          <p className="text-xs leading-relaxed" style={{ color: Colors.textMute }}>
            Prefer to be shown? The guided tour walks you through each of these on the real pages.
          </p>
          <button
            type="button"
            onClick={onStartTour}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            <Compass size={16} />
            Start guided tour
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// Owns the User Guide for the whole app: greets first-time users on their
// dashboard, and exposes openGuide()/startTour() (via useUserGuide) to the
// navbar and Settings so everyone else can reach the same guide on demand.
// Lives at the app root because the tour moves between pages as it runs.
export default function UserGuideProvider({ children }) {
  const navigate = useNavigate();
  const location = useLocation();

  // Everything needed from the cached user is read into plain values here,
  // up front, so the memoized values below depend only on primitives.
  const user = isAuthenticated() ? getCurrentUser() : null;
  const userId = user?.id ?? null;
  const role = user?.role;
  const firstName = user?.first_name?.trim() ?? "";
  const guideCompleted = user?.guide_completed === true;
  const topics = useMemo(() => getGuideTopics(role), [role]);
  const tourSteps = useMemo(
    () =>
      [...topics, getGuideClosingStep(role)].flatMap((topic) =>
        topic.steps.map((step) => ({ ...step, topicKey: topic.key, Icon: topic.Icon }))
      ),
    [topics, role]
  );
  const hasGuide = topics.length > 0;

  // What's on screen: null, or { mode: "welcome" | "guide" | "tour", userId,
  // index, returnTo }. Tagged with the user it was opened for, so a tour left
  // open when a session ends can never resume under the next account.
  const [view, setView] = useState(null);
  const active = view && hasGuide && view.userId === userId ? view : null;

  const shouldOfferGuide = hasGuide && !active && location.pathname === DASHBOARDS[role] && !guideCompleted;

  useEffect(() => {
    if (!shouldOfferGuide) return;
    let cancelled = false;
    // The cached user dates from login, so confirm with the server before
    // interrupting anyone — they may have done the tour on another device.
    getMe()
      .then((fresh) => {
        if (!cancelled && fresh.guide_completed === false) setView({ mode: "welcome", userId: fresh.id });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [shouldOfferGuide]);

  const close = useCallback(() => setView(null), []);

  const openGuide = useCallback(() => {
    if (!hasGuide) return;
    markGuideSeen();
    setView({ mode: "guide", userId });
  }, [hasGuide, userId]);

  const startTour = useCallback(
    ({ topicKey, returnTo } = {}) => {
      if (!hasGuide) return;
      markGuideSeen();
      const index = topicKey ? Math.max(0, tourSteps.findIndex((s) => s.topicKey === topicKey)) : 0;
      setView({ mode: "tour", userId, index, returnTo: returnTo ?? currentPath() });
    },
    [hasGuide, userId, tourSteps]
  );

  const dismissWelcome = useCallback(() => {
    markGuideSeen();
    setView(null);
  }, []);

  // Finishing or skipping puts the user back on the page they started from.
  const endTour = () => {
    const returnTo = active?.returnTo;
    setView(null);
    if (returnTo && returnTo !== currentPath()) navigate(returnTo);
  };

  const goToStep = (index) => setView((v) => (v ? { ...v, index } : v));

  const contextValue = useMemo(() => ({ topics, openGuide, startTour }), [topics, openGuide, startTour]);

  return (
    <UserGuideContext.Provider value={contextValue}>
      {children}

      {active?.mode === "welcome" && (
        <WelcomeModal firstName={firstName} role={role} onStart={() => startTour()} onDismiss={dismissWelcome} />
      )}

      {active?.mode === "guide" && (
        <GuideModal
          role={role}
          topics={topics}
          onShow={(topicKey) => startTour({ topicKey })}
          onStartTour={() => startTour()}
          onClose={close}
        />
      )}

      {active?.mode === "tour" && (
        <GuideTour
          steps={tourSteps}
          index={active.index}
          onNext={() => (active.index >= tourSteps.length - 1 ? endTour() : goToStep(active.index + 1))}
          onBack={() => goToStep(Math.max(0, active.index - 1))}
          onExit={endTour}
          onLeftPage={close}
        />
      )}
    </UserGuideContext.Provider>
  );
}

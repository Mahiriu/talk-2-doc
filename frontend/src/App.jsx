import { useEffect, useRef, useState } from "react";
import {Routes, Route, Navigate, Outlet, useLocation, useNavigate, useParams} from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { logout, getCurrentUser, isAuthenticated } from "./api/authService";
import { usePresenceHeartbeat } from "./hooks/usePresence";
import { useTextSize } from "./hooks/useTextSize";
import { useThemeSync } from "./hooks/useTheme";

function LegacyParamRedirect({ toPrefix }) {
    const { id } = useParams();
    return <Navigate to={`${toPrefix}/${id}`} replace />;
}

const LANDING_INFO_SECTIONS = ["#services", "#conditions", "#faq"];

// The landing page is for guests only: anyone logged in who heads back to it
// (logo click, browser Back, typing the URL) is sent to their own dashboard
// instead — or to /login if the account isn't verified yet, since a
// dashboard would only bounce them there anyway.
//
// The footer's Services / Conditions / FAQ links point at sections of this
// page, so those stay reachable when logged in, but as an info-only view
// without the rest of the landing page.
function LandingRoute() {
    const { hash } = useLocation();
    const user = isAuthenticated() ? getCurrentUser() : null;
    if (!user) return <Landing/>;
    if (LANDING_INFO_SECTIONS.includes(hash)) return <Landing infoOnly/>;
    if (user.role === "staff") return <Navigate to="/admin-dashboard" replace />;
    if (!user.is_verified) return <Navigate to="/login" replace />;
    return <Navigate to={user.role === "doctor" ? "/doctor-dashboard" : "/patient-dashboard"} replace />;
}

// The old "Consult now" page's address (links in older notifications, a
// bookmark): joining a queue now happens in the booking wizard, with
// "As soon as possible" chosen.
function ConsultNowRedirect() {
    const { doctorId } = useParams();
    return <Navigate to="/patient-booking" replace state={{ doctor: { id: Number(doctorId) }, mode: "now" }} />;
}

// The doctor directory has two homes: guests get the public page, a
// logged-in patient gets their own paginated version at /find-doctors.
// Anyone logged in who lands on the public address (an old link, the footer,
// browser Back) is passed along — a patient to their version, keeping any
// filters handed over in route state; everyone else to their own dashboard.
function PatientOverviewRoute() {
    const location = useLocation();
    const user = isAuthenticated() ? getCurrentUser() : null;
    if (!user) return <PatientOverview/>;
    if (user.role === "staff") return <Navigate to="/admin-dashboard" replace />;
    if (!user.is_verified) return <Navigate to="/login" replace />;
    if (user.role === "doctor") return <Navigate to="/doctor-dashboard" replace />;
    return <Navigate to={`/find-doctors${location.search}`} state={location.state} replace />;
}
import ScrollToTop from "./components/ScrollToTop";
import ToastNotifications from "./components/ToastNotifications";
import ActiveCallHost from "./components/ActiveCallHost";
import ErrorBoundary from "./components/ErrorBoundary";
import Navbar from "./components/Navbar";
import UserGuideProvider from "./components/UserGuide";
import Landing from "./pages/Landing";
import LogIn from "./pages/LogIn";
import DoctorRegister from "./pages/DoctorRegister";
import PatientRegister from "./pages/PatientRegister";
import AdminLogIn from "./pages/AdminLogIn";
import AdminDashboard from "./pages/AdminDashboard";
import AdminSettings from "./pages/AdminSettings";
import AdminEarnings from "./pages/AdminEarnings";
import AdminVerificationList from "./pages/AdminVerificationList";
import AdminVerificationDetail from "./pages/AdminVerificationDetail";
import AdminRefunds from "./pages/AdminRefunds";
import AdminRefundDetail from "./pages/AdminRefundDetail";
import DoctorDashboard from "./pages/DoctorDashboard";
import DoctorProfile from "./pages/DoctorProfile";
import DoctorSchedule from "./pages/DoctorSchedule";
import PrescriptionTemplates from "./pages/PrescriptionTemplates";
import QueueStatus from "./pages/QueueStatus";
import PatientOverview from "./pages/PatientOverview";
import PatientDoctors from "./pages/PatientDoctors";
import PatientDashboard from "./pages/PatientDashboard";
import PatientProfile from "./pages/PatientProfile";
import PatientBooking from "./pages/PatientBooking";
import DoctorInfo from "./pages/DoctorInfo";
import PatientRecords from "./pages/PatientRecords";
import EmrForm from "./pages/EmrForm";
import Appointments from "./pages/Appointments";
import Room from "./pages/Room";
import AppointmentDetail from "./pages/AppointmentDetail";
import PaymentSuccess from "./pages/PaymentSuccess";
import PaymentCancel from "./pages/PaymentCancel";
import PaymentSimulate from "./pages/PaymentSimulate";
import Notifications from "./pages/Notifications";
import Settings from "./pages/Settings";
import ContactUs from "./pages/ContactUs";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import ToS from "./pages/ToS";
import CookiesPolicy from "./pages/CookiesPolicy";

import VerifyEmail from "./pages/VerifyEmail";
import { setLogoutReason, setLogoutReasonIfNone, loginPathFor } from "./utils/logoutReason";
import { AUTH_CHANGED_EVENT } from "./api/authEvents";

const INACTIVITY_LIMIT_MS = 60 * 60 * 1000;
// Activity is shared between tabs, because they share one session: a tab left
// open for an hour mustn't log out someone busy in another one. Written at most
// this often, since mouse movement fires constantly.
const LAST_ACTIVITY_KEY = "t2d_last_activity";
const ACTIVITY_WRITE_MS = 10 * 1000;

function useInactivityTimer() {
  const navigate = useNavigate();
  const timerRef = useRef(null);

  useEffect(() => {
    let lastWrite = 0;

    const schedule = (delay) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(check, delay);
    };

    const check = () => {
      const idle = Date.now() - (Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || 0);
      if (idle < INACTIVITY_LIMIT_MS) {
        schedule(INACTIVITY_LIMIT_MS - idle);
        return;
      }
      const token = localStorage.getItem("access");
      if (token) {
        // Read before logout() clears it; the log in page says why.
        const loginPath = loginPathFor(getCurrentUser());
        setLogoutReason("inactive");
        logout();
        navigate(loginPath);
      }
    };

    const handleActivity = () => {
      const now = Date.now();
      if (now - lastWrite < ACTIVITY_WRITE_MS) return;
      lastWrite = now;
      localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
      schedule(INACTIVITY_LIMIT_MS);
    };

    handleActivity();
    window.addEventListener("mousemove", handleActivity);
    window.addEventListener("keydown", handleActivity);
    window.addEventListener("click", handleActivity);
    window.addEventListener("scroll", handleActivity);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      window.removeEventListener("mousemove", handleActivity);
      window.removeEventListener("keydown", handleActivity);
      window.removeEventListener("click", handleActivity);
      window.removeEventListener("scroll", handleActivity);
    };
  }, [navigate]);
}

// Session changes made in ANOTHER tab (the "storage" event only fires in the
// other tabs). Logging out there: this tab's page guard sends it to log in
// (useRoleGuard re-checks on session changes), and the log in page says why.
// Signing in as a different account there: reload, so this tab never shows
// one person's page and data under another person's session.
function useCrossTabSession() {
  useEffect(() => {
    // Whether this tab was signed in just before the latest change. Kept
    // here (not from React state, which may already have re-rendered by the
    // time this listener runs) and refreshed on every session change.
    let signedIn = Boolean(localStorage.getItem("access"));
    const track = () => {
      signedIn = Boolean(localStorage.getItem("access"));
    };
    const idOf = (raw) => {
      try {
        return JSON.parse(raw || "null")?.id ?? null;
      } catch {
        return null;
      }
    };
    const onStorage = (e) => {
      if (e.storageArea !== localStorage) return;
      const wasSignedIn = signedIn;
      track();
      const loggedOut = (e.key === "access" || e.key === null) && !signedIn;
      if (loggedOut && wasSignedIn) {
        setLogoutReasonIfNone("elsewhere");
        return;
      }
      if (e.key === "user" && e.oldValue && e.newValue && idOf(e.oldValue) !== idOf(e.newValue)) {
        window.location.reload();
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(AUTH_CHANGED_EVENT, track);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(AUTH_CHANGED_EVENT, track);
    };
  }, []);
}

// Which navbar item is highlighted on each page.
function activeNavKey(pathname) {
    if (["/doctor-dashboard", "/patient-dashboard", "/patient-booking"].includes(pathname) || pathname.startsWith("/payment/")) return "dashboard";
    if (pathname === "/appointments" || pathname.startsWith("/appointments/") || pathname.startsWith("/queue/")) return "appointments";
    if (pathname.startsWith("/consult-now/")) return "dashboard";
    if (pathname === "/notifications") return "alerts";
    if (pathname === "/my-prescriptions") return "prescriptions";
    if (pathname === "/settings") return "settings";
    if (pathname === "/patient-records" || pathname.startsWith("/emr/")) return "records";
    if (["/doctor-profile", "/doctor-schedule", "/patient-profile"].includes(pathname)) return "profile";
    return undefined;
}

// The page itself, below whatever stays put around it. Keyed on the path, so
// each page fades in when it is opened and a crash on one page (caught by the
// ErrorBoundary) is cleared by going to another. Clicking the sidebar item of
// the page already open (utils/pageReset.js) changes the key as well: the page
// starts over from its default state, at the top, with fresh data.
function RoutedPage({ className = "" }) {
    const { pathname, key: locationKey, state } = useLocation();
    const queryClient = useQueryClient();
    const [resetKey, setResetKey] = useState(null);
    if (state?.pageReset && locationKey !== resetKey) setResetKey(locationKey);

    useEffect(() => {
        if (!resetKey) return;
        window.scrollTo(0, 0);
        queryClient.invalidateQueries();
    }, [resetKey, queryClient]);

    return (
        <div key={`${pathname}:${resetKey}`} className={`t2d-page-transition ${className}`}>
            <ErrorBoundary>
                <Outlet />
            </ErrorBoundary>
        </div>
    );
}

// Pages with the site navbar. The navbar lives here, once, instead of inside
// every page — so moving between pages swaps only the page below it: the
// navbar is not torn down and rebuilt, and its notification badge does not
// reload. Staff never get it (Notifications shows them their own header).
// The page's own full-height wrapper is told to fill the rest of the screen
// instead of a whole screen of its own (t2d-shell-page in index.css).
function NavbarLayout() {
    const { pathname } = useLocation();
    const user = isAuthenticated() ? getCurrentUser() : null;
    return (
        <div className="flex min-h-screen flex-col">
            {user?.role !== "staff" && <Navbar active={activeNavKey(pathname)} />}
            <RoutedPage className="t2d-shell-page flex flex-1 flex-col" />
        </div>
    );
}

// Pages that bring their own header, or none: log in, registration, the
// consultation room and every admin page.
function PlainLayout() {
    return <RoutedPage />;
}

function App  () {
    useInactivityTimer();
    useCrossTabSession();
    usePresenceHeartbeat();
    useTextSize();
    useThemeSync();
    return (
        // Wraps every route (rather than living inside one page) because the
        // guided tour keeps running while it moves the user between pages.
        <UserGuideProvider>
        <ScrollToTop/>
        <ToastNotifications/>
        <Routes>
            {/* Pages with the shared navbar. */}
            <Route element={<NavbarLayout/>}>
                <Route path="/" element={<LandingRoute/>}/>
                <Route path="/doctor-dashboard" element={<DoctorDashboard/>}/>
                <Route path="/doctor-profile" element={<DoctorProfile/>}/>
                <Route path="/doctor-schedule" element={<DoctorSchedule/>}/>
                <Route path="/my-prescriptions" element={<PrescriptionTemplates/>}/>
                {/* The queue moved to Appointments > Today; older notifications link here. */}
                <Route path="/my-queue" element={<Navigate to="/appointments?tab=today" replace />}/>
                <Route path="/consult-now/:doctorId" element={<ConsultNowRedirect/>}/>
                <Route path="/queue/:appointmentId" element={<QueueStatus/>}/>
                <Route path="/patient-dashboard" element={<PatientDashboard/>}/>
                <Route path="/patient-profile" element={<PatientProfile/>}/>
                <Route path="/patient-booking" element={<PatientBooking/>}/>
                <Route path="/doctor-info" element={<DoctorInfo/>}/>
                <Route path="/patient-records" element={<PatientRecords/>}/>
                <Route path="/emr/:appointmentId" element={<EmrForm/>}/>
                <Route path="/emr/record/:emrId" element={<EmrForm/>}/>
                <Route path="/appointments" element={<Appointments/>}/>
                <Route path="/appointments/:appointmentId" element={<AppointmentDetail/>}/>
                <Route path="/payment/success" element={<PaymentSuccess/>}/>
                <Route path="/payment/cancel" element={<PaymentCancel/>}/>
                <Route path="/payment/simulate" element={<PaymentSimulate/>}/>
                <Route path="/notifications" element={<Notifications/>}/>
                <Route path="/patient-overview" element={<PatientOverviewRoute/>}/>
                <Route path="/find-doctors" element={<PatientDoctors/>}/>
                <Route path="/settings" element={<Settings/>}/>
                <Route path="/contact-us" element={<ContactUs/>}/>
                <Route path="privacy-policy" element={<PrivacyPolicy/>}/>
                <Route path="ToS" element={<ToS/>}/>
                <Route path="cookies-policy" element={<CookiesPolicy/>}/>
            </Route>
            {/* Log in, registration, the consultation room, admin pages and redirects. */}
            <Route element={<PlainLayout/>}>
                <Route path="/verify-email" element={<VerifyEmail/>}/>
                <Route path="/login" element={<LogIn/>}/>
                <Route path="/doctor-register" element={<DoctorRegister/>}/>
                <Route path="/patient-register" element={<PatientRegister/>}/>
                <Route path="/admin-login" element={<AdminLogIn/>}/>
                <Route path="/admin-dashboard" element={<AdminDashboard/>}/>
                <Route path="/admin-settings" element={<AdminSettings/>}/>
                <Route path="/admin-earnings" element={<AdminEarnings/>}/>
                <Route path="/admin-verifications" element={<AdminVerificationList/>}/>
                <Route path="/admin-verifications/:id" element={<AdminVerificationDetail/>}/>
                <Route path="/admin-refunds" element={<AdminRefunds/>}/>
                <Route path="/admin-refunds/:id" element={<AdminRefundDetail/>}/>
                <Route path="/staff-login" element={<Navigate to="/admin-login" replace />} />
                <Route path="/staff-dashboard" element={<Navigate to="/admin-dashboard" replace />} />
                <Route path="/staff-settings" element={<Navigate to="/admin-settings" replace />} />
                <Route path="/staff-earnings" element={<Navigate to="/admin-earnings" replace />} />
                <Route path="/staff-verifications" element={<Navigate to="/admin-verifications" replace />} />
                <Route path="/staff-verifications/:id" element={<LegacyParamRedirect toPrefix="/admin-verifications" />} />
                <Route path="/staff-refunds" element={<Navigate to="/admin-refunds" replace />} />
                <Route path="/staff-refunds/:id" element={<LegacyParamRedirect toPrefix="/admin-refunds" />} />
                <Route path="/room/:appointmentId" element={<Room/>}/>
                <Route path="/invoice/:appointmentId" element={<Navigate to="/appointments" replace />} />
            </Route>
        </Routes>
        <ActiveCallHost/>
        </UserGuideProvider>
    );
}

export default App;
import { useEffect, useRef } from "react";
import {Routes, Route, Navigate, useLocation, useNavigate, useParams} from "react-router-dom";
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
import ErrorBoundary from "./components/ErrorBoundary";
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
import PaymentSuccess from "./pages/PaymentSuccess";
import PaymentCancel from "./pages/PaymentCancel";
import Notifications from "./pages/Notifications";
import Settings from "./pages/Settings";
import ContactUs from "./pages/ContactUs";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import ToS from "./pages/ToS";
import CookiesPolicy from "./pages/CookiesPolicy";

import VerifyEmail from "./pages/VerifyEmail";

function useInactivityTimer() {
  const navigate = useNavigate();
  const timerRef = useRef(null);

  useEffect(() => {
    const handleActivity = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        const token = localStorage.getItem("access");
        if (token) {
          logout();
          navigate("/login");
        }
      }, 60 * 60 * 1000);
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

// Fades/slides each route's content in on navigation — keyed on pathname so
// React remounts this wrapper (and replays the CSS animation) every time the
// route actually changes, without needing per-page wiring.
function PageTransition({ children }) {
    const { pathname } = useLocation();
    return (
        <div key={pathname} className="t2d-page-transition">
            {children}
        </div>
    );
}

function App  () {
    useInactivityTimer();
    usePresenceHeartbeat();
    useTextSize();
    useThemeSync();
    return (
        // Wraps every route (rather than living inside one page) because the
        // guided tour keeps running while it moves the user between pages.
        <UserGuideProvider>
        <ScrollToTop/>
        <ToastNotifications/>
        <PageTransition>
        <ErrorBoundary>
        <Routes>
            <Route path="/" element={<LandingRoute/>}/>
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

            {/* Legacy redirect aliases for backward compatibility */}
            <Route path="/staff-login" element={<Navigate to="/admin-login" replace />} />
            <Route path="/staff-dashboard" element={<Navigate to="/admin-dashboard" replace />} />
            <Route path="/staff-settings" element={<Navigate to="/admin-settings" replace />} />
            <Route path="/staff-earnings" element={<Navigate to="/admin-earnings" replace />} />
            <Route path="/staff-verifications" element={<Navigate to="/admin-verifications" replace />} />
            <Route path="/staff-verifications/:id" element={<LegacyParamRedirect toPrefix="/admin-verifications" />} />
            <Route path="/staff-refunds" element={<Navigate to="/admin-refunds" replace />} />
            <Route path="/staff-refunds/:id" element={<LegacyParamRedirect toPrefix="/admin-refunds" />} />
            <Route path="/doctor-dashboard" element={<DoctorDashboard/>}/>
            <Route path="/doctor-profile" element={<DoctorProfile/>}/>
            <Route path="/doctor-schedule" element={<DoctorSchedule/>}/>
            <Route path="/patient-dashboard" element={<PatientDashboard/>}/>
            <Route path="/patient-profile" element={<PatientProfile/>}/>
            <Route path="/patient-booking" element={<PatientBooking/>}/>
            <Route path="/doctor-info" element={<DoctorInfo/>}/>
            <Route path="/patient-records" element={<PatientRecords/>}/>
            <Route path="/emr/:appointmentId" element={<EmrForm/>}/>
            <Route path="/emr/record/:emrId" element={<EmrForm/>}/>
            <Route path="/appointments" element={<Appointments/>}/>
            <Route path="/room/:appointmentId" element={<Room/>}/>
            <Route path="/payment/success" element={<PaymentSuccess/>}/>
            <Route path="/payment/cancel" element={<PaymentCancel/>}/>
            <Route path="/invoice/:appointmentId" element={<Navigate to="/appointments" replace />} />
            <Route path="/notifications" element={<Notifications/>}/>
            <Route path="/patient-overview" element={<PatientOverviewRoute/>}/>
            <Route path="/find-doctors" element={<PatientDoctors/>}/>
            <Route path="/settings" element={<Settings/>}/>
            <Route path="/contact-us" element={<ContactUs/>}/>
            <Route path="privacy-policy" element={<PrivacyPolicy/>}/>
            <Route path="ToS" element={<ToS/>}/>
            <Route path="cookies-policy" element={<CookiesPolicy/>}/>
        </Routes>
        </ErrorBoundary>
        </PageTransition>
        </UserGuideProvider>
    );
}

export default App;
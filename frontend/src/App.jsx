import React, { useEffect, useRef } from "react";
import {Routes, Route, Navigate, useLocation, useNavigate, useParams} from "react-router-dom";
import { logout } from "./api/authService";

function LegacyParamRedirect({ toPrefix }) {
    const { id } = useParams();
    return <Navigate to={`${toPrefix}/${id}`} replace />;
}
import ScrollToTop from "./components/ScrollToTop";
import ToastNotifications from "./components/ToastNotifications";
import Landing from "./pages/Landing";
import LogIn from "./pages/LogIn";
import DoctorRegister from "./pages/DoctorRegister";
import PatientRegister from "./pages/PatientRegister";
import StaffLogIn from "./pages/StaffLogIn";
import StaffDashboard from "./pages/StaffDashboard";
import StaffSettings from "./pages/StaffSettings";
import StaffEarnings from "./pages/StaffEarnings";
import StaffVerificationList from "./pages/StaffVerificationList";
import StaffVerificationDetail from "./pages/StaffVerificationDetail";
import StaffRefunds from "./pages/StaffRefunds";
import StaffRefundDetail from "./pages/StaffRefundDetail";
import DoctorDashboard from "./pages/DoctorDashboard";
import DoctorProfile from "./pages/DoctorProfile";
import DoctorSchedule from "./pages/DoctorSchedule";
import PatientOverview from "./pages/PatientOverview";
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
        logout();
        navigate("/login");
      }, 15 * 60 * 1000);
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
    return (
        <>
        <ScrollToTop/>
        <ToastNotifications/>
        <PageTransition>
        <Routes>
            <Route path="/" element={<Landing/>}/>
            <Route path="/verify-email" element={<VerifyEmail/>}/>
            <Route path="/login" element={<LogIn/>}/>
            <Route path="/doctor-register" element={<DoctorRegister/>}/>
            <Route path="/patient-register" element={<PatientRegister/>}/>
            <Route path="/admin-login" element={<StaffLogIn/>}/>
            <Route path="/admin-dashboard" element={<StaffDashboard/>}/>
            <Route path="/admin-settings" element={<StaffSettings/>}/>
            <Route path="/admin-earnings" element={<StaffEarnings/>}/>
            <Route path="/admin-verifications" element={<StaffVerificationList/>}/>
            <Route path="/admin-verifications/:id" element={<StaffVerificationDetail/>}/>
            <Route path="/admin-refunds" element={<StaffRefunds/>}/>
            <Route path="/admin-refunds/:id" element={<StaffRefundDetail/>}/>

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
            <Route path="/patient-overview" element={<PatientOverview/>}/>
            <Route path="/settings" element={<Settings/>}/>
            <Route path="/contact-us" element={<ContactUs/>}/>
            <Route path="privacy-policy" element={<PrivacyPolicy/>}/>
            <Route path="ToS" element={<ToS/>}/>
            <Route path="cookies-policy" element={<CookiesPolicy/>}/>
        </Routes>
        </PageTransition>
        </>
    );
}

export default App;
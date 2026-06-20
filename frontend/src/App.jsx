import React from "react";
import {Routes, Route} from "react-router-dom";
import Landing from "./pages/Landing";
import LogIn from "./pages/LogIn";
import DoctorRegister from "./pages/DoctorRegister";
import PatientRegister from "./pages/PatientRegister";

function App  () {
    return (
        <Routes>
            <Route path="/" element={<Landing/>}/>
            <Route path="/login" element={<LogIn/>}/>
            <Route path="/doctor-register" element={<DoctorRegister/>}/>
            <Route path="/patient-register" element={<PatientRegister/>}/>
        </Routes>
    );
}

export default App;
import React from "react";
import {Routes, Route} from "react-router-dom";
import Landing from "./pages/Landing";
import PatientRegister from "./pages/PatientRegister";
import DoctorRegister from "./pages/DoctorRegister";
import PatientSignIn from "./pages/PatientSignIn";

function App  () {
    return (
        <Routes>
            <Route path="/" element={<Landing/>}/>
            <Route path="/patient-register" element={<PatientRegister/>}/>
            <Route path="/doctor-register" element={<DoctorRegister/>}/>
            <Route path="/patient-signin" element={<PatientSignIn/>}/>
        </Routes>
    );
}

export default App;
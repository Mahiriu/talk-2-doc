import React from "react";
import {Routes, Route} from "react-router-dom";
import Landing from "./pages/Landing";
import PatientRegister from "./pages/PatientRegister";

function App  () {
    return (
        <Routes>
            <Route path="/" element={<Landing/>}/>
            <Route path="/patient-register" element={<PatientRegister/>}/>
        </Routes>
    );
}

export default App;
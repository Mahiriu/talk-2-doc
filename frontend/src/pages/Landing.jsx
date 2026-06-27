import React, {useState} from "react";
import { Link, useNavigate } from "react-router-dom";
import CookiesModal from "./CookiesModal";
import Footer from "../components/Footer";
import Logo from "../assets/logo.png";
import Hero from "../assets/hero-pic.png";

import Feat1 from "../assets/feat-card-1.png";
import Feat2 from "../assets/feat-card-2.png";
import Feat3 from "../assets/feat-card-3.png";

import Every1 from "../assets/every-card-1.png";
import Every2 from "../assets/every-card-2.png";
import Every3 from "../assets/every-card-3.png";

import Spec1 from "../assets/spec-card-1.png";
import Spec2 from "../assets/spec-card-2.png";
import Spec3 from "../assets/spec-card-3.png";
import Spec4 from "../assets/spec-card-4.png";
import Spec5 from "../assets/spec-card-5.png";
import Spec6 from "../assets/spec-card-6.png";
import Spec7 from "../assets/spec-card-7.png";
import Spec8 from "../assets/spec-card-8.png";
import Spec9 from "../assets/spec-card-9.png";

import Concerns1 from "../assets/concerns-card-1.jpg";
import Concerns2 from "../assets/concerns-card-2.jpg";
import Concerns3 from "../assets/concerns-card-3.jpg";
import Concerns4 from "../assets/concerns-card-4.jpg";
import Concerns5 from "../assets/concerns-card-5.jpg";
import Concerns6 from "../assets/concerns-card-6.jpg";
import Concerns7 from "../assets/concerns-card-7.jpg";
import Concerns8 from "../assets/concerns-card-8.jpg";
import Concerns9 from "../assets/concerns-card-9.jpg";


function LogoDisplay() {
  return (
    <div className="flex items-center gap-2">
      <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
      <span className="text-slate-600/90 text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

const ImagePlaceholder = ({label, className=""}) => (
<div className={`flex items-center justify-center bg-gradient-to-br from-teal-100 to-slate-200 text-slate-400 text-xs font-medium ${className}`}>
  {label}
</div>
);

const Landing = () => {
  const [openMenu, setOpenMenu] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);
  const navigate = useNavigate();

return (

  <div className="min-h-screen font-sans bg-slate-100 text-slate-800">
    <nav className="bg-teal-100 shadow-sm sticky top-0 z-50">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between h-16">
          <Link to="/">
          <LogoDisplay />
          </Link>
       <div className="hidden md:flex items-center gap-6">
        <Link to="/login" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Log In</Link>
        <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Register</Link>
        <Link to="/doctor-register" className="text-sm font-medium text-teal-600 border border-teal-400 rounded-full px-4 py-1.5 hover:bg-teal-50 transition-all duration-300">Are you a Doctor?</Link>
      </div>

      
      <button className="md:hidden p-2 rounded rounded-md hover:bg-slate-100 transition-all duration-300" onClick={() => setOpenMenu(!openMenu)} aria-label="Toggle menu">
        <div className="space-y-1.5">
        <span className="block w-6 h-0.5 bg-slate-700"></span>
        <span className="block w-6 h-0.5 bg-slate-700"></span>
        <span className="block w-6 h-0.5 bg-slate-700"></span>
        </div>
      </button>
      </div>

      {openMenu && (
        <div className="md:hidden bg-white border-t border-slate-100 px-4 py-3 space-y-2">
        <Link to="/login" className="block py-2 text-sm font-medium text-slate-700"> Log In</Link>
        <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Register</Link>
        <Link to="/doctor-register" className="block py-2 text-sm font-medium text-teal-700"> Are you a Doctor?</Link> 
        </div>
      )}
    </nav>

<header className="bg-gradient-to-br from-teal-200 via-teal-100 to-slate-100">
<div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 lg:py-0">
  <div className="grid grid-cols-1 lg:grid-cols-2 items-center gap-8">

    <div className="py-4  lg:py-20">
      <p className="text-teal-600 text-sm font-medium mb-2"> Talk to a Doctor Online</p>
      <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight">Get care <span className="text-emerald-400">anywhere.</span></h2>
    <div className="mt-8 flex flex-col md:flex-row gap-3 md:items-center">
      <div className="flex flex-row gap-3 md:contents">
      <select className="flex-1 min-w-0 rounded-full bg-white px-5 py-3 text-sm text-slate-600 shadow-sm border border-slate-200 hover:cursor-pointer hover:ring-2 ring-teal-400 transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-teal-400">
      <option>What do you need help with?</option>
      <option>General consultation</option>
      <option>Follow-up visit</option>
      <option>Lab results review</option>
      </select>

      <select className="flex-1 min-w-0 rounded-full bg-white px-5 py-3 text-sm text-slate-600 shadow-sm border border-slate-200 hover:cursor-pointer hover:ring-2 ring-teal-400 transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-teal-400">
      <option>Select Region (optional)</option>
      <option>Luzon</option>
      <option>Visayas</option>
      <option>Mindanao</option>
      </select>
      </div>
    <button 
    onClick={()=> navigate("/patient-overview")}
    className="mx-auto md:mx-0 rounded-full bg-teal-400 hover:cursor-pointer hover:bg-teal-500 text-white text-sm font-semibold px-8 py-3 shadow-md transition-all duration-300">Search</button>
    </div>
    </div>

    <div className="hidden lg:flex justify-end items-end self-end">
    <img src={Hero} alt="" className="max-h-96 object-contain"/>
   </div>
  </div>
</div>
</header>

<section className="max-w-6xl mx-auto px-4 sm:px-6 -mt-6 lg:-mt-10 relative z-10 pb-16">
  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
    {[
      {title: "Fast online bookings.", img:Feat1},
      {title: "Easy scheduling.", img:Feat2},
      {title: "Access doctors nationwide.", img:Feat3},
    ].map ((card) => 
    (<div key={card.title} className="bg-white rounded-2xl shadow-md overflow-hidden hover:shadow-lg transition-all duration-200">
      <div className="relative">
        <img src={card.img} alt="" className="h-36 w-full object-cover"/>
        <span className="absolute top-3 left-3 bg-white/90 text-slate-700 text-xs font-semibold px-3 py-1 rounded-full shadow">
        {card.title}
        </span>
      </div>
      <p className="p-4 text-xs text-slate-500"> Ang info ipa ay placeholder lamang. Palitan ito ng totoong
      deskripsyon para sa feature na ito.</p>
    </div>))}
  </div>
</section>

<section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
  <h3 className="text-2xl sm:text-3xl font-bold mb-8">
    <span className="text-emerald-400">Everything</span> you need in
    <br className="hidden sm:block"/>
    <span className="text-teal-500"> one place.</span>
  </h3>

<div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
<div className="bg-gradient-to-br from-teal-100 to-slate-200 rounded-3xl p-6 sm:p-8 flex flex-col overflow-hidden">
  <h4 className="text-lg sm:text-xl font-bold text-slate-800">Never miss your next step</h4>
  <p className="text-sm text-slate-600 mt-2 max-w-xs">
    Automatically receive reminders for follow-ups based on your
    doctor's instruction.
  </p>
  <div className="mt-6 flex-1 min-h-[14rem] -mx-6 sm:-mx-8 -mb-6 sm:-mb-8 overflow-hidden">
    <img src={Every1} alt="" className="w-full h-full object-cover object-top"/>
  </div>
</div>

<div className="flex flex-col gap-5">
  <div className="bg-white rounded-3xl shadow-sm flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-[10rem_1fr]">
    <img src={Every2} alt="" className="h-48 w-full lg:h-full object-cover"/>
    <div className="flex flex-col justify-center p-6 sm:p-8">
      <h4 className="text-lg font-bold text-slate-800">
        Share Medical Files Instantly
      </h4>
      <p className="text-sm text-slate-600 mt-2">Send images, lab results, or PDFs for faster, more informed
        care.</p>
    </div>
  </div>

<div className="bg-white rounded-3xl shadow-sm flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-[1fr_18rem]">
  <img src={Every3} alt="" className="h-48 w-full lg:h-full object-contain lg:object-cover object-center lg:col-start-2 lg:row-start-1"/>
  <div className="flex flex-col justify-center p-6 sm:p-8 lg:col-start-1 lg:row-start-1">
    <h4 className="text-lg font-bold text-slate-800">Track every change</h4>
     <p className="text-sm text-slate-600 mt-2">
      Keep a complete history of notes and easily revert to
      previous versions when needed.
      </p>
  </div>
</div>
</div>
</div>
</section>

<section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
  <h3 className="text-2xl sm:text-3xl font-bold"> Top 
  <span className="text-emerald-400"> Specialties</span>
  </h3>
  <p className="text-sm text-slate-500 mt-2 mb-8">
    People have been looking for these specialties.
  </p>

<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-6">
  {[
    {name:"General Medicine", icon:Spec1},
    {name:"Pediatrics", icon:Spec2},
    {name:"Opthalmology", icon:Spec3},
    {name:"Cardiology", icon:Spec4},
    {name:"Ears, Nose and Throat", icon:Spec5},
    {name:"Dermatology", icon:Spec6},
    {name:"Urology", icon:Spec7},
    {name:"Neurology", icon:Spec8},
    {name:"Diabetes", icon:Spec9},
  ].map((spec)=> (<div key={spec.name} className="flex flex-col items-center">
    <div className="w-full h-50 bg-white rounded-2xl shadow-sm aspect-[4/3] flex items-center justify-center p-8">
    <img src={spec.icon} alt="" className="h-60 w-full object-contain"/>
    </div>
    <p className="mt-3 text-md font-bold text-slate-600 text-center">{spec.name}</p>
  </div>))}
</div>
</section>

<section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
<h3 className="text-2xl sm:text-3xl font-bold">Common 
  <span className="text-emerald-400"> Concerns</span>
</h3>
 <p className="text-sm text-slate-500 mt-2 mb-8">
    Easily access doctors treating these conditions.
  </p>

  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-6">
    {[
      {name: "Hypertension", image:Concerns1},
      {name: "Back Pain", image:Concerns2},
      {name: "Muscle Strain", image:Concerns3},
      {name: "Flu & Cough", image:Concerns4},
      {name: "Diabetes", image:Concerns5},
      {name: "Acne & Eczema", image:Concerns6},
      {name: "Achilles Tendinitis", image:Concerns7},
      {name: "Pancreas Inflamation", image:Concerns8},
      {name: "Allergic Rhinitis", image:Concerns9},
    ].map((concerns) => (<div key={concerns.name} className="flex flex-col">
      <div className="w-full h-50 bg-white rounded-2xl shadow-sm overflow-hidden aspect-[4/3]">
      <img src={concerns.image} alt="" className="h-full w-full object-cover"/>
      </div>
      <p className="mt-3 text-md font-bold text-slate-600 text-center">{concerns.name}</p>
    </div>))}
  </div>
</section>

<section id="faq" className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
  <h3 className="text-2xl sm:text-3xl font-bold">Frequently Asked
    <span className="text-emerald-400"> Questions</span>
  </h3>
  <div className="mt-8 max-w-2xl space-y-3">
    {[
      {q:"This is a question.", a:"This is an answer :)."},
      {q:"This is a question.", a:"This is an answer :)."},
      {q:"This is a question.", a:"This is an answer :)."},
      {q:"This is a question.", a:"This is an answer :)."},
    ].map((faq, i) => {const itsOpen = openFaq ===i;
      return (<div key={i} className={`rounded-2xl overflow-hidden hover:shadow-md shadow-teal-200 transition-all duration-300 ${itsOpen ? "bg-gradient-to-r from-white to-slate-50 shadow-sm" : "bg-gradient-to-r from-slate-100 to-slate-200"}`}>
        <button onClick={()=> setOpenFaq(itsOpen?null:i)} className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left hover:cursor-pointer transition-all duration-300" aria-expanded={itsOpen}>
          <span className="text-sm font-medium text-slate-700">{faq.q}</span>
          <span className="text-xl text-slate-400 shrink-0 leading-none ">{itsOpen ? "x" : "+"}</span>
        </button>

        <div className={`grid transition-all duration-300 ${itsOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
          <div className="overflow-hidden">
            <p className="px-5 pb-4 text-xs text-slate-500 leading-relaxed">
              {faq.a}
            </p>
          </div>
        </div>
      </div>)
    })}
  </div>
</section>

<Footer />
<CookiesModal/>
</div>
)
}


export default Landing;
import React, {useState} from "react";
import { Link, useNavigate } from "react-router-dom";
import CookiesModal from "./CookiesModal";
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

function FooterDisplay() {
    return (
        <div className="flex items-center gap-2">
            <img src={Logo} alt="Talk2Doc logo" className="h-7 w-7" />
            <span className="text-white text-xl font-semibold">Talk2Doc</span>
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

<footer className="relative overflow-hidden bg-teal-800 text-slate-100">
  <div className="pointer-events-none absolute inset-0 sm:block text-teal-400/30">
  <svg viewBox="0 0 560 420" preserveAspectRatio="none" className="h-full w-full">
    <g fill="none" stroke ="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
      {[
        {r: 90, m:1.65}, //properties: inner line
        {r: 200, m:1.75}, //properties: middle line
        {r: 270, m:2.7}, //properties: outer line
      ].map(({r,m})=> (<polyline key={r} points={`${400 - r},420 400 ${420 - r * m} ${400 + r}, 420`}/>))}
    </g>
  </svg>
  </div>

  <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-12">
    <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-10">
      <div>
        <Link to="/" onClick={() => window.scrollTo({top:0, behavior:"smooth"})}>
        <FooterDisplay/>
        </Link>
        <p className="mt-4 text-sm text-teal-100/80 max-w-xs">
        Secure and simple online consultations for freelance physicians— anytime, anywhere.
        </p>

        <div className="mt-5 flex items-center gap-4 text-teal-100">
          <a href="#" aria-label="X" className="hover:text-white transition-colors duration-300">
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M18.9 1.2h3.7l-8.1 9.2 9.5 12.4h-7.4l-5.8-7.6-6.7 7.6H.4l8.6-9.8L0 1.2h7.6l5.2 6.9 6.1-6.9Zm-1.3 19.5h2L6.5 3.3H4.3l13.3 17.4Z" /></svg>
          </a>

          <a href="#" aria-label="LinkedIn" className="hover:text-white transition-colors duration-300">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M4.98 3.5A2.5 2.5 0 1 0 5 8.5a2.5 2.5 0 0 0 0-5ZM3 9h4v12H3V9Zm6 0h3.8v1.7h.05c.53-1 1.83-2.05 3.75-2.05C20.4 8.65 22 10.6 22 14v7h-4v-6.2c0-1.5-.03-3.4-2.07-3.4-2.07 0-2.39 1.6-2.39 3.3V21H9V9Z" /></svg>
          </a>

          <a href="#" aria-label="Instagram" className="hover:text-white transition-colors duration-300">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2.2c3.2 0 3.6 0 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.25.07 1.65.07 4.85s0 3.6-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.25.06-1.65.07-4.85.07s-3.6 0-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.7 3.7 0 0 1-1.38-.9 3.7 3.7 0 0 1-.9-1.38c-.16-.42-.36-1.06-.41-2.23C2.21 15.6 2.2 15.2 2.2 12s0-3.6.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41C8.4 2.21 8.8 2.2 12 2.2Zm0 1.8c-3.15 0-3.5 0-4.74.07-.9.04-1.39.19-1.72.32-.43.17-.74.37-1.06.69-.32.32-.52.63-.69 1.06-.13.33-.28.82-.32 1.72C3.4 8.5 3.4 8.85 3.4 12s0 3.5.07 4.74c.04.9.19 1.39.32 1.72.17.43.37.74.69 1.06.32.32.63.52 1.06.69.33.13.82.28 1.72.32 1.24.07 1.59.07 4.74.07s3.5 0 4.74-.07c.9-.04 1.39-.19 1.72-.32.43-.17.74-.37 1.06-.69.32-.32.52-.63.69-1.06.13-.33.28-.82.32-1.72.07-1.24.07-1.59.07-4.74s0-3.5-.07-4.74c-.04-.9-.19-1.39-.32-1.72a2.85 2.85 0 0 0-.69-1.06 2.85 2.85 0 0 0-1.06-.69c-.33-.13-.82-.28-1.72-.32C15.5 4 15.15 4 12 4Zm0 3.05A4.95 4.95 0 1 1 7.05 12 4.95 4.95 0 0 1 12 7.05Zm0 8.16A3.21 3.21 0 1 0 8.79 12 3.21 3.21 0 0 0 12 15.21Zm6.3-8.36a1.16 1.16 0 1 1-1.15-1.16 1.16 1.16 0 0 1 1.15 1.16Z" /></svg>
          </a>

          <a href="#" aria-label="Facebook" className="hover:text-white transition-colors duration-300">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 0-11.56 9.88v-7H7.9V12h2.54V9.8c0-2.5 1.5-3.9 3.78-3.9 1.1 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.9h-2.34v7A10 10 0 0 0 22 12Z" /></svg>
          </a>
        </div>

        <button onClick={() => window.scrollTo({top:0, behavior:"smooth"})} className="mt-8 inline-flex items-center gap-2 rounded-full border border-teal-500/60 px-4 py-1.5 text-xs font-semibold text-teal-50 hover:bg-teal-700 hover:cursor-pointer transition-all duration-300">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5 12l7-7 7 7" /></svg>
          BACK TO TOP
        </button>
      </div>

   <div className="grid grid-cols-2 gap-8">
        <div>
          <h4 className="text-sm font-semibold text-white mb-4">Site Map</h4>
          <ul className="space-y-2.5 text-sm text-teal-100/80">
           {[
           { label: "Find a Doctor", to: "/patient-overview" },
           { label: "Sign Up/Log In", to: "/login" },
           { label: "Conditions", to: "#" },
           { label: "Services", to: "#" },
           { label: "Support Center", to: "/contact-us" },
           { label: "FAQ", to: "/#faq" },
            ].map((l) => (
          <li key={l.label}>
          <Link to={l.to} className="hover:text-white transition-colors">
          {l.label}
          </Link>
          </li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-white mb-4">Legal</h4>
          <ul className="space-y-2.5 text-sm text-teal-100/80">
           {[
           { label: "Privacy Policy", to: "/privacy-policy" },
           { label: "Terms of Service", to: "/ToS" },
           { label: "Cookies", to: "/cookies-policy" },
            ].map((l) => (
          <li key={l.label}>
          <Link to={l.to} className="hover:text-white transition-colors">
          {l.label}
          </Link>
          </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  </div>

</footer>
<CookiesModal/>
</div>
)
}


export default Landing;
import React, {useState} from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import CookiesModal from "./CookiesModal";
import Footer from "../components/Footer";
import Navbar from "../components/Navbar";
import Hero from "../assets/hero-pic.png";
import { PH_REGIONS } from "../utils/phRegions";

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


const ImagePlaceholder = ({label, className=""}) => (
<div className={`flex items-center justify-center bg-gradient-to-br from-teal-100 to-slate-200 text-slate-400 text-xs font-medium ${className}`}>
  {label}
</div>
);

const Landing = () => {
  const [openFaq, setOpenFaq] = useState(0);
  const [region, setRegion] = useState("");
  const navigate = useNavigate();

return (

  <div className="flex flex-col min-h-screen font-sans bg-slate-100 text-slate-800">
    <Navbar />
    <main className="flex-1 w-full">

<header className="bg-gradient-to-br from-teal-200 via-teal-100 to-slate-100">
<div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 lg:py-0">
  <div className="grid grid-cols-1 lg:grid-cols-2 items-center gap-8">

    <div className="py-4  lg:py-20">
      <p className="text-teal-600 text-sm font-medium mb-2"> Talk to a Doctor Online</p>
      <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight">Get care <span className="text-emerald-400">anywhere.</span></h2>
    <div className="mt-8 flex flex-col md:flex-row gap-3 md:items-center">
      <div className="flex flex-col gap-3 md:contents">
      <div className="relative flex-1 min-w-0">
      <select className="w-full appearance-none rounded-full bg-white px-5 py-3 pr-9 text-sm text-slate-600 shadow-sm border border-slate-200 hover:cursor-pointer hover:ring-2 ring-teal-400 transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-teal-400">
      <option>What do you need help with?</option>
      <option>General consultation</option>
      <option>Follow-up visit</option>
      <option>Lab results review</option>
      </select>
      <ChevronDown size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
      </div>

      <div className="relative flex-1 min-w-0">
      <select
      value={region}
      onChange={(e) => setRegion(e.target.value)}
      className="w-full appearance-none rounded-full bg-white px-5 py-3 pr-9 text-sm text-slate-600 shadow-sm border border-slate-200 hover:cursor-pointer hover:ring-2 ring-teal-400 transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-teal-400">
      <option value="">Select Region (optional)</option>
      {PH_REGIONS.map((r) => (
        <option key={r.label} value={r.label}>{r.label}</option>
      ))}
      </select>
      <ChevronDown size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
      </div>
      </div>
    <button
    onClick={()=> navigate("/patient-overview", { state: { region } })}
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
      <p className="p-4 text-xs text-slate-500"> Book your appointment quickly without the hassle
of going to the clinic or hospital. Choose your preferred doctor, date, and time in just one click.</p>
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

<section id="services" className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
    <div>
      <h3 className="text-2xl sm:text-3xl font-bold"> Top
      <span className="text-emerald-400"> Specialties</span>
      </h3>
      <p className="text-sm text-slate-500 mt-2">
        People have been looking for these specialties.
      </p>
    </div>
    <button
      type="button"
      onClick={() => navigate("/patient-overview")}
      className="self-end shrink-0 rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-xs sm:text-sm font-semibold text-teal-600 hover:cursor-pointer hover:bg-teal-100 transition-all duration-300 sm:self-auto"
    >
      View All
    </button>
  </div>

<div className="grid grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-6 sm:gap-x-5 mt-8">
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
    <div className="w-full aspect-[4/3] bg-white rounded-2xl shadow-sm flex items-center justify-center p-5 sm:p-8">
    <img src={spec.icon} alt="" className="h-full w-full object-contain"/>
    </div>
    <p className="mt-3 text-sm sm:text-base font-bold text-slate-600 text-center">{spec.name}</p>
  </div>))}
</div>
</section>

<section id="conditions" className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
<h3 className="text-2xl sm:text-3xl font-bold">Common
  <span className="text-emerald-400"> Concerns</span>
</h3>
 <p className="text-sm text-slate-500 mt-2 mb-8">
    Easily access doctors treating these conditions.
  </p>

  <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-6 sm:gap-x-5">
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
      <div className="w-full aspect-[4/3] bg-white rounded-2xl shadow-sm overflow-hidden">
      <img src={concerns.image} alt="" className="h-full w-full object-cover"/>
      </div>
      <p className="mt-3 text-sm sm:text-base font-bold text-slate-600 text-center">{concerns.name}</p>
    </div>))}
  </div>
</section>

<section id="faq" className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
  <h3 className="text-2xl sm:text-3xl font-bold">Frequently Asked
    <span className="text-emerald-400"> Questions</span>
  </h3>
  <div className="mt-8 max-w-2xl space-y-3">
    {[
      {q:"Can I choose my preferred doctor?", a:"Yes, you can browse all the available doctors and select one based on their specialization and availability."},
      {q:"Can I schedule my appointment?", a:"Yes, you can choose and schedule available appointments from various doctors."},
      {q:"Can I cancel or reschedule my appointment?", a:"Yes, you may cancel or reschedule your appointments."},
      {q:"How will I know if my appointment is confirmed?", a:"A confirmed appointment is settled once payment has been received, which will notify both you and your preferred doctor"},
      {q:"Can I find doctors from locations?", a:"Yes, you can search for doctors based on their location."},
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
</main>
<Footer />
<CookiesModal/>
</div>
)
}


export default Landing;
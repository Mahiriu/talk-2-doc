import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Check } from "lucide-react";
import CookiesModal from "./CookiesModal";
import Footer from "../components/Footer";
import Hero from "../assets/hero-pic.png";
import { useDoctorFilterOptions } from "../hooks/useDoctorFilterOptions";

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

// Hero search dropdown that allows picking any number of options. Stays open
// while options are toggled; the "all" row clears the selection (no filter).
const MultiSelectDropdown = ({
  containerRef,
  open,
  onToggle,
  onClose,
  placeholder,
  allLabel,
  emptyLabel,
  options,
  loading,
  selected,
  onChange,
}) => {
  const toggleOption = (option) =>
    onChange(selected.includes(option) ? selected.filter((o) => o !== option) : [...selected, option]);

  return (
    <div className="relative flex-1 min-w-0" ref={containerRef}>
      <button
        type="button"
        onClick={onToggle}
        className={`flex w-full items-center justify-between rounded-full bg-white px-5 py-3 text-sm shadow-sm border transition-all duration-200 cursor-pointer text-left focus:outline-none focus:ring-2 focus:ring-teal-400 ${
          open
            ? "border-teal-400 ring-2 ring-teal-400"
            : "border-slate-200 hover:ring-2 hover:ring-teal-300"
        } ${selected.length ? "text-slate-800 font-medium" : "text-slate-500"}`}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="flex min-w-0 items-center gap-1.5 pr-2">
          <span className="truncate">{selected[0] || placeholder}</span>
          {selected.length > 1 && (
            <span className="shrink-0 rounded-full bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-700">
              +{selected.length - 1}
            </span>
          )}
        </span>
        <ChevronDown
          size={16}
          className={`shrink-0 text-slate-400 transition-transform duration-200 ${
            open ? "rotate-180 text-teal-500" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 top-full mt-2 z-50 w-full min-w-[16rem] max-h-60 sm:max-h-72 overflow-y-auto rounded-2xl border border-slate-100 bg-white p-1.5 shadow-xl"
        >
          {loading ? (
            <p className="px-3.5 py-2.5 text-sm text-slate-400">Loading…</p>
          ) : options.length === 0 ? (
            <p className="px-3.5 py-2.5 text-sm text-slate-400">{emptyLabel}</p>
          ) : (
            <>
              <button
                type="button"
                role="option"
                aria-selected={!selected.length}
                onClick={() => {
                  onChange([]);
                  onClose();
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                  !selected.length
                    ? "bg-teal-50 font-semibold text-teal-700"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <span>{allLabel}</span>
                {!selected.length && <Check size={14} className="text-teal-600 shrink-0" />}
              </button>
              <div className="my-1 border-t border-slate-100" />
              {options.map((option) => {
                const isSelected = selected.includes(option);
                return (
                  <button
                    key={option}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => toggleOption(option)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-teal-50 font-semibold text-teal-700"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        isSelected ? "border-teal-500 bg-teal-500" : "border-slate-300 bg-white"
                      }`}
                    >
                      {isSelected && <Check size={12} className="text-white" />}
                    </span>
                    <span className="truncate">{option}</span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
};

// `infoOnly` is the logged-in view: the landing page itself is for guests
// only (see LandingRoute in App.jsx), but its Services / Conditions / FAQ
// sections stay reachable from the footer links, so this renders just those.
const Landing = ({ infoOnly = false }) => {
  const [openFaq, setOpenFaq] = useState(0);
  const [regions, setRegions] = useState([]);
  const [specializations, setSpecializations] = useState([]);
  const [specOpen, setSpecOpen] = useState(false);
  const [regionOpen, setRegionOpen] = useState(false);
  // Only specializations/regions that currently have a bookable doctor.
  const available = useDoctorFilterOptions();
  // The two dropdowns narrow each other: each only offers options that have
  // a doctor in combination with what's picked in the other one.
  const options = available.narrow(specializations, regions);

  // Changing one filter also drops any pick in the other that no longer has
  // a doctor in combination with it, so the search can't come back empty.
  const changeSpecializations = (next) => {
    setSpecializations(next);
    const stillOffered = available.narrow(next, []).regions;
    setRegions((prev) => prev.filter((r) => stillOffered.includes(r)));
  };

  const changeRegions = (next) => {
    setRegions(next);
    const stillOffered = available.narrow([], next).specializations;
    setSpecializations((prev) => prev.filter((s) => stillOffered.includes(s)));
  };

  const specRef = useRef(null);
  const regionRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    function handleClickOutside(e) {
      if (specRef.current && !specRef.current.contains(e.target)) {
        setSpecOpen(false);
      }
      if (regionRef.current && !regionRef.current.contains(e.target)) {
        setRegionOpen(false);
      }
    }
    document.addEventListener("pointerdown", handleClickOutside);
    return () => {
      document.removeEventListener("pointerdown", handleClickOutside);
    };
  }, []);

return (

  <div className="flex flex-col min-h-screen font-sans bg-slate-100 text-slate-800">
    <main className={`flex-1 w-full ${infoOnly ? "pt-12" : ""}`}>

{!infoOnly && (<>
<header className="bg-gradient-to-br from-teal-200 via-teal-100 to-slate-100">
<div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 lg:py-0">
  <div className="grid grid-cols-1 lg:grid-cols-2 items-center gap-8">

    <div className="py-4 lg:py-20">
      <p className="text-teal-600 text-sm font-medium mb-2"> Talk to a Doctor Online</p>
      <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight">Get care <span className="text-emerald-400">anywhere.</span></h2>
    {/* z-20: above the cards section below (z-10) so these dropdowns can
        overlap it, but under the sticky navbar (z-40) — at z-40 this row
        tied with the navbar and covered its open Explore menu. */}
    <div className="mt-8 flex flex-col md:flex-row gap-3 md:items-center relative z-20">
      <div className="flex flex-col gap-3 md:contents">
        <MultiSelectDropdown
          containerRef={specRef}
          open={specOpen}
          onToggle={() => {
            setSpecOpen((prev) => !prev);
            setRegionOpen(false);
          }}
          onClose={() => setSpecOpen(false)}
          placeholder="Specializations"
          allLabel="All Specializations"
          emptyLabel="No specializations available yet"
          options={options.specializations}
          loading={available.loading}
          selected={specializations}
          onChange={changeSpecializations}
        />

        <MultiSelectDropdown
          containerRef={regionRef}
          open={regionOpen}
          onToggle={() => {
            setRegionOpen((prev) => !prev);
            setSpecOpen(false);
          }}
          onClose={() => setRegionOpen(false)}
          placeholder="Select Region (optional)"
          allLabel="All Regions (Anywhere)"
          emptyLabel="No regions available yet"
          options={options.regions}
          loading={available.loading}
          selected={regions}
          onChange={changeRegions}
        />
      </div>
    <button
    onClick={()=> navigate("/patient-overview", { state: { regions, specializations } })}
    className="mx-auto md:mx-0 shrink-0 rounded-full bg-teal-400 hover:cursor-pointer hover:bg-teal-500 text-white text-sm font-semibold px-8 py-3 shadow-md transition-all duration-300">Search</button>
    </div>
    </div>

    <div className="hidden lg:flex justify-end items-end self-end">
    <img src={Hero} alt="" className="max-h-96 object-contain"/>
   </div>
  </div>
</div>
</header>

<section className="max-w-6xl mx-auto px-4 sm:px-6 -mt-6 lg:-mt-10 relative z-10 pb-16">
  <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
    {[
      {
        title: "Fast online bookings.",
        img: Feat1,
        desc: "Book your appointment quickly without the hassle of going to the clinic or hospital. Choose your preferred doctor, date, and time in just one click.",
      },
      {
        title: "Easy scheduling.",
        img: Feat2,
        desc: "Manage consultations and appointments effortlessly with real-time doctor availability and automated calendar reminders.",
      },
      {
        title: "Access doctors nationwide.",
        img: Feat3,
        desc: "Connect with certified medical specialists from across the Philippines from the comfort and safety of your home.",
      },
    ].map((card) => (
      <div
        key={card.title}
        className="flex flex-col h-full bg-white rounded-2xl shadow-md overflow-hidden hover:shadow-lg transition-all duration-200"
      >
        <div className="relative">
          <img src={card.img} alt={card.title} className="h-40 w-full object-cover" />
          <span className="absolute top-3 left-3 bg-white/95 backdrop-blur-sm text-slate-700 text-xs font-semibold px-3 py-1 rounded-full shadow-sm">
            {card.title}
          </span>
        </div>
        <p className="flex-1 p-4 sm:p-5 text-xs text-slate-500 leading-relaxed">
          {card.desc}
        </p>
      </div>
    ))}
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
</>)}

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
  </div>

<div className="grid grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-6 sm:gap-x-5 mt-8">
  {[
    {name:"General Medicine", icon:Spec1},
    {name:"Pediatrics", icon:Spec2},
    {name:"Ophthalmology", icon:Spec3},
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
      {name: "Pancreas Inflammation", image:Concerns8},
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
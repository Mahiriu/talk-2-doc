import {useState} from "react";
import { Link, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import Logo from "../assets/logo.png";

const sections = [
     {
    title: "Information we collect",
    body: "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.",
  },
  {
    title: "How we use information",
    body: "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.\n\nSed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium doloremque laudantium, totam rem aperiam, eaque ipsa quae ab illo inventore veritatis et quasi architecto beatae vitae dicta sunt explicabo. Nemo enim ipsam voluptatem quia voluptas sit aspernatur aut odit aut fugit, sed quia consequuntur magni dolores eos qui ratione voluptatem sequi nesciunt.",
  },
  {
    title: "Data Security",
    body: "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.",
  },
];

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


function Stethoscope({ className = "" }) {
  return (
<svg width="273" height="273" viewBox="0 0 273 273" fill="none" xmlns="http://www.w3.org/2000/svg">
<path fill-rule="evenodd" clip-rule="evenodd" d="M15.6343 12.7969C7.55711 12.7969 1.00928 19.3447 1.00928 27.4219V97.5C1.00928 135.669 28.6418 167.385 64.9937 173.734V184.426C64.9937 232.335 103.831 271.171 151.739 271.171C199.647 271.171 238.485 232.335 238.485 184.426V123.703C238.485 115.626 231.937 109.078 223.86 109.078C215.783 109.078 209.235 115.626 209.235 123.703V184.426C209.235 216.181 183.493 241.921 151.739 241.921C119.985 241.921 94.2437 216.181 94.2437 184.426V173.267C129.386 165.956 155.791 134.812 155.791 97.5V27.4219C155.791 19.3447 149.243 12.7969 141.166 12.7969H119.837C111.76 12.7969 105.212 19.3447 105.212 27.4219C105.212 35.499 111.76 42.0469 119.837 42.0469H126.541V97.5C126.541 124.087 104.987 145.641 78.3999 145.641C51.8125 145.641 30.2593 124.087 30.2593 97.5V42.0469H36.9624C45.0395 42.0469 51.5874 35.499 51.5874 27.4219C51.5874 19.3447 45.0395 12.7969 36.9624 12.7969H15.6343Z" fill="#3CBEAE"/>
<path fill-rule="evenodd" clip-rule="evenodd" d="M234.606 38.6682C208.488 32.6877 182.468 49.0122 176.487 75.1299C170.506 101.248 186.831 127.268 212.948 133.249C239.066 139.229 265.087 122.905 271.068 96.7874C277.048 70.6696 260.725 44.6489 234.606 38.6682Z" fill="#2859C5"/>
</svg>
  );
}

export default function PrivacyPolicy() {
    const [openMenu, setOpenMenu] = useState(false);
    const navigate = useNavigate();

    const closeHandler = () => {
        if (window.opener && !window.opener.closed) {
            window.close();
        } else if (window.history.length > 1) {
            navigate(-1);
        } else {
            navigate("/");
        }
    };

    return (
        <div className="min-h-screen bg-gradient-to-br from-white via-white to-teal-200/90 text-slate-700">
            <header className="sticky top-0 z-20 border-b border-slate-100 bg-teal-100">
            <nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
                <Link to="/">
                <LogoDisplay />
                </Link>
                <div className="hidden items-center gap-6 md:flex">
                     <Link to="/login" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Log In</Link>
                     <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Register</Link>
                     <Link to="/doctor-register" className="text-sm font-medium text-teal-600 border border-teal-400 rounded-full px-4 py-1.5 hover:bg-teal-50 transition-all duration-300">Are you a Doctor?</Link>
                </div>
                
                <button
                type="button"
                onClick={()=>setOpenMenu((a)=>!a)}
                aria-label="Toggle menu"
                aria-expanded={openMenu}
                className="grid h-9 w-9 place-items-center rounded-md text-slate-700 hover:bg-slate-100 md:hidden">
                    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" />
                    </svg>
                </button>
            </nav>

            {openMenu && (
                    <div className="md:hidden bg-white border-t border-slate-100 px-4 py-3 space-y-2">
                    <Link to="/login" className="block py-2 text-sm font-medium text-slate-700"> Log In</Link>
                    <Link to="/patient-register" className="text-sm font-medium text-slate-700 hover:text-teal-600 transition-all duration-300">Register</Link>
                    <Link to="/doctor-register" className="block py-2 text-sm font-medium text-teal-700"> Are you a Doctor?</Link> 
                    </div>
                  )}
            </header>

            <main className="mx-auto max-w-6xl px-5 pb-20 pt-10 sm:px-8 sm:pt-14">
                <div className="flex justify-start gap-3">
                    <button
                    type="button"
                    onClick={closeHandler}
                    aria-label="Close"
                    className="grid mb-10 h-6 w-6 place-items-center rounded-lg bg-white cursor-pointer text-slate-600 transition-all duration-300 hover:bg-teal-400 hover:text-white"
                    >
                        <X className="h-5 w-5"/>
                    </button>
                </div>
                <section className="flex items-start justify-between gap-4">
                    <div className="max-w-xl">
                        <h1 className="text-3xl font-extrabold leading-tight text-teal-500 sm:text-4xl md:text-5xl">
                        We care about your privacy
                        </h1>
                        <p className="mt-5 text-sm leading-relaxed text-slate-500 sm:text-base">
                        We are committed to protecting your personal information by ensuring
                        that all data collected through the platform is handled securely,
                        confidentially, and only for authorized purposes.
                        </p>
                    </div>

                    <Stethoscope className="w-24 flex-shrink-0 sm:w-36 md:w-48"/>
                </section>

                <div className="mt-12 space-y-12 sm:mt-16">
                    {sections.map((section)=> (
                        <section key={section.title}>
                            <h2 className="text-2xl font-bold text-slate-800 sm:text-3xl">{section.title}</h2>
                            <div className="mt-4 space-y-4">
                                {section.body.split("\n\n").map((paragraph, i)=> (
                                    <p key={i} className="text-sm leading-relaxed text-slate-500 sm:text-[15px]">
                                    {paragraph}
                                    </p>
                                ))}
                            </div>
                        </section>
                    ))}
                </div>
            </main>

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
                    <FooterDisplay />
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
        </div>
    )
}

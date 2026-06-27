import {useState} from "react";
import { Link, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import Footer from "../components/Footer";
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

            <Footer />
        </div>
    )
}

import { Link } from "react-router-dom";
import Logo from "../assets/logo.png";
import { SITE_MAP_LINKS } from "../utils/siteLinks";

const legalLinks = [
  { label: "Privacy Policy", to: "/privacy-policy" },
  { label: "Terms of Service", to: "/ToS" },
  { label: "Cookies", to: "/cookies-policy" },
];

function FooterDisplay() {
  return (
    <div className="flex items-center gap-1.5 sm:gap-2">
      <img src={Logo} alt="Talk2Doc logo" className="h-5 w-5 sm:h-7 sm:w-7" />
      <span className="text-white text-sm sm:text-xl font-semibold">Talk2Doc</span>
    </div>
  );
}

function LinkColumn({ title, links, newTab = false }) {
  return (
    <div className="min-w-0">
      <h4 className="mb-2 text-[0.6875rem] font-semibold text-white sm:mb-4 sm:text-sm">{title}</h4>
      <ul className="space-y-1.5 text-[0.6875rem] text-teal-100/80 sm:space-y-2.5 sm:text-sm">
        {links.map((l) => (
          <li key={l.label}>
            {/* Site Map links are ordinary in-app navigation (several are
                sections of the landing page itself), so they stay in this
                tab. Legal pages open in a new one so reading them never
                navigates a visitor away from a half-filled form. */}
            <Link
              to={l.to}
              {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className="hover:text-white transition-colors"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Footer() {
  return (
    <footer className="relative overflow-hidden bg-teal-800 text-slate-100">
      <div className="pointer-events-none absolute inset-0 sm:block text-teal-400/30">
        <svg viewBox="0 0 560 420" preserveAspectRatio="none" className="h-full w-full">
          <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            {[
              { r: 90, m: 1.65 }, //properties: inner line
              { r: 200, m: 1.75 }, //properties: middle line
              { r: 270, m: 2.7 }, //properties: outer line
            ].map(({ r, m }) => (<polyline key={r} points={`${400 - r},420 400 ${420 - r * m} ${400 + r}, 420`} />))}
          </g>
        </svg>
      </div>

      <div className="relative max-w-6xl mx-auto px-3 py-8 sm:px-6 sm:py-12">
        {/* Brand, Site Map, and Legal stay side-by-side at every width — text/gaps shrink on
            narrow screens instead of stacking, per design. */}
        <div className="grid grid-cols-[1.15fr_1fr_1fr] gap-3 sm:gap-6 md:gap-10">
          <div className="min-w-0 ml-4">
            <Link to="/" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
              <FooterDisplay />
            </Link>
            <p className="mt-2.5 hidden text-xs text-teal-100/80 max-w-xs sm:mt-4 sm:block sm:text-sm">
              Secure and simple online consultations for freelance physicians— anytime, anywhere.
            </p>

            <div className="mt-3 flex items-center gap-2 text-teal-100 sm:mt-5 sm:gap-4">
              <a href="#" aria-label="X" className="hover:text-white transition-colors duration-300">
                <svg className="h-3 w-3 sm:h-4 sm:w-4" fill="currentColor" viewBox="0 0 24 24"><path d="M18.9 1.2h3.7l-8.1 9.2 9.5 12.4h-7.4l-5.8-7.6-6.7 7.6H.4l8.6-9.8L0 1.2h7.6l5.2 6.9 6.1-6.9Zm-1.3 19.5h2L6.5 3.3H4.3l13.3 17.4Z" /></svg>
              </a>

              <a href="#" aria-label="LinkedIn" className="hover:text-white transition-colors duration-300">
                <svg className="h-3.5 w-3.5 sm:h-5 sm:w-5" fill="currentColor" viewBox="0 0 24 24"><path d="M4.98 3.5A2.5 2.5 0 1 0 5 8.5a2.5 2.5 0 0 0 0-5ZM3 9h4v12H3V9Zm6 0h3.8v1.7h.05c.53-1 1.83-2.05 3.75-2.05C20.4 8.65 22 10.6 22 14v7h-4v-6.2c0-1.5-.03-3.4-2.07-3.4-2.07 0-2.39 1.6-2.39 3.3V21H9V9Z" /></svg>
              </a>

              <a href="#" aria-label="Instagram" className="hover:text-white transition-colors duration-300">
                <svg className="h-3.5 w-3.5 sm:h-5 sm:w-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2.2c3.2 0 3.6 0 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.25.07 1.65.07 4.85s0 3.6-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.25.06-1.65.07-4.85.07s-3.6 0-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.7 3.7 0 0 1-1.38-.9 3.7 3.7 0 0 1-.9-1.38c-.16-.42-.36-1.06-.41-2.23C2.21 15.6 2.2 15.2 2.2 12s0-3.6.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41C8.4 2.21 8.8 2.2 12 2.2Zm0 1.8c-3.15 0-3.5 0-4.74.07-.9.04-1.39.19-1.72.32-.43.17-.74.37-1.06.69-.32.32-.52.63-.69 1.06-.13.33-.28.82-.32 1.72C3.4 8.5 3.4 8.85 3.4 12s0 3.5.07 4.74c.04.9.19 1.39.32 1.72.17.43.37.74.69 1.06.32.32.63.52 1.06.69.33.13.82.28 1.72.32 1.24.07 1.59.07 4.74.07s3.5 0 4.74-.07c.9-.04 1.39-.19 1.72-.32.43-.17.74-.37 1.06-.69.32-.32.52-.63.69-1.06.13-.33.28-.82.32-1.72.07-1.24.07-1.59.07-4.74s0-3.5-.07-4.74c-.04-.9-.19-1.39-.32-1.72a2.85 2.85 0 0 0-.69-1.06 2.85 2.85 0 0 0-1.06-.69c-.33-.13-.82-.28-1.72-.32C15.5 4 15.15 4 12 4Zm0 3.05A4.95 4.95 0 1 1 7.05 12 4.95 4.95 0 0 1 12 7.05Zm0 8.16A3.21 3.21 0 1 0 8.79 12 3.21 3.21 0 0 0 12 15.21Zm6.3-8.36a1.16 1.16 0 1 1-1.15-1.16 1.16 1.16 0 0 1 1.15 1.16Z" /></svg>
              </a>

              <a href="#" aria-label="Facebook" className="hover:text-white transition-colors duration-300">
                <svg className="h-3.5 w-3.5 sm:h-5 sm:w-5" fill="currentColor" viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 0-11.56 9.88v-7H7.9V12h2.54V9.8c0-2.5 1.5-3.9 3.78-3.9 1.1 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.9h-2.34v7A10 10 0 0 0 22 12Z" /></svg>
              </a>
            </div>

            <button
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="mt-4 inline-flex items-center gap-1 rounded-full border border-teal-500/60 px-2.5 py-1 text-[0.5625rem] font-semibold text-teal-50 hover:bg-teal-700 hover:cursor-pointer transition-all duration-300 sm:mt-8 sm:gap-2 sm:px-4 sm:py-1.5 sm:text-xs"
            >
              <svg className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5 12l7-7 7 7" /></svg>
              <span className="hidden sm:inline">BACK TO TOP</span>
              <span className="sm:hidden">TOP</span>
            </button>
          </div>

          <LinkColumn title="Site Map" links={SITE_MAP_LINKS} />
          <LinkColumn title="Legal" links={legalLinks} newTab />
        </div>
      </div>
    </footer>
  );
}

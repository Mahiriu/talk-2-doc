import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Compass } from "lucide-react";
import { SITE_MAP_LINKS } from "../utils/siteLinks";

// "Explore" dropdown in the guest Navbar: the same site links as the
// Footer's Site Map column, reachable without scrolling to the bottom of
// the page. It's its own control at every screen width — deliberately not
// folded into the mobile hamburger menu, which would get crowded — and
// collapses to an icon-only button on mobile to save space.
export default function ExploreMenu({ onOpen }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", handleOutsideClick);
    return () => document.removeEventListener("pointerdown", handleOutsideClick);
  }, []);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => {
          if (!open) onOpen?.();
          setOpen((v) => !v);
        }}
        aria-label="Explore"
        aria-haspopup="menu"
        aria-expanded={open}
        // Tooltip (see index.css) — dropped while the menu is open, where it
        // would sit on top of the menu itself.
        data-tip={open ? undefined : "Explore Talk2Doc"}
        className={`t2d-tip flex items-center gap-1 rounded-full p-1.5 text-sm font-medium transition hover:bg-white/70 hover:text-teal-600 sm:px-3 ${
          open ? "bg-white/70 text-teal-600" : "text-slate-700"
        }`}
      >
        <Compass size={22} className="sm:hidden" />
        <span className="hidden sm:inline">Explore</span>
        <ChevronDown
          size={14}
          className={`hidden transition-transform duration-200 sm:block ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 mt-2 w-48 rounded-xl border border-[#eef0f2] bg-white p-1.5 shadow-lg sm:left-0 sm:right-auto"
        >
          {SITE_MAP_LINKS.map((l) => (
            <Link
              key={l.label}
              role="menuitem"
              to={l.to}
              onClick={() => setOpen(false)}
              className="flex items-center rounded-lg px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-teal-600"
            >
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

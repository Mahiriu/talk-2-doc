import { Link } from "react-router-dom";
import Logo from "../assets/logo.png";
import { PAGE_RESET } from "../utils/pageReset";

// The side navigation for signed-in patients, doctors and admins on tablets
// and desktops (md and up). Phones keep the top bar (Navbar / AdminHeader).
//   md (tablet):  a slim icon rail; each icon shows its name on hover.
//   lg (desktop): icon + name.
// It's fixed to the left edge; index.css pads the page by its width
// whenever one is on screen ([data-sidebar]), so nothing slides under it.
// The header color is the navbar's, so dark-theme.css restyles it the same way.

const ACCENTS = {
  teal: { active: "bg-white text-teal-700 shadow-sm", idle: "text-slate-600 hover:bg-white/70 hover:text-teal-700" },
  blue: { active: "bg-white text-blue-600 shadow-sm", idle: "text-slate-600 hover:bg-white/70 hover:text-blue-600" },
};

function Badge({ count }) {
  if (!count) return null;
  const text = count > 9 ? "9+" : count;
  return (
    <>
      {/* rail: a dot on the icon; desktop: a pill at the end of the row */}
      <span
        className="absolute left-7 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold text-white lg:hidden"
        style={{ background: "#dc2626" }}
      >
        {text}
      </span>
      <span
        className="ml-auto hidden h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[0.6875rem] font-semibold text-white lg:flex"
        style={{ background: "#dc2626" }}
      >
        {text}
      </span>
    </>
  );
}

const rowClass = (active, accent) =>
  `t2d-tip t2d-tip-right relative flex w-full items-center justify-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition lg:justify-start ${
    active ? ACCENTS[accent].active : ACCENTS[accent].idle
  }`;

// One destination. `aria-label` keeps the name for screen readers on the
// rail, where only the icon shows. Clicked while active, it starts that page
// over (utils/pageReset.js).
export function SidebarLink({ label, Icon, to, active, badge, accent = "teal" }) {
  return (
    <Link to={to} state={active ? PAGE_RESET : undefined} aria-label={label} aria-current={active ? "page" : undefined} data-tip={label} className={rowClass(active, accent)}>
      <Icon size={19} className="shrink-0" aria-hidden="true" />
      <span className="hidden truncate lg:inline">{label}</span>
      <Badge count={badge} />
    </Link>
  );
}

// An action in the sidebar (User Guide, dark mode). Extra props (role,
// aria-checked, data-guide, ...) go straight to the button.
export function SidebarButton({ label, tip, icon, onClick, accent = "teal", children, ...props }) {
  return (
    <button type="button" onClick={onClick} aria-label={props["aria-label"] || label} data-tip={tip || label} className={rowClass(false, accent)} {...props}>
      {icon}
      <span className="hidden truncate lg:inline">{label}</span>
      {children}
    </button>
  );
}

// sections: extra groups below the main links, kept apart from them —
// [{ key, title, items, guide }]. On the rail a short divider separates
// them; on desktops the group's title shows above its links. `guide` is the
// group's data-guide name for the User Guide tour.
export default function AppSidebar({ homeTo, portalLabel, accent = "teal", items, active, sections = [], footer }) {
  return (
    <aside
      data-sidebar
      aria-label="Main navigation"
      className="fixed inset-y-0 left-0 z-40 hidden w-[4.5rem] flex-col border-r border-slate-200/70 md:flex lg:w-60"
      style={{ backgroundColor: "#D9EBEF" }}
    >
      <Link to={homeTo} aria-label="Talk2Doc home" className="flex h-16 shrink-0 items-center justify-center gap-2 px-3 lg:justify-start lg:px-5">
        <img src={Logo} alt="" className="h-7 w-7" />
        <span className="hidden text-xl font-semibold text-slate-700 lg:inline">Talk2Doc</span>
      </Link>
      {portalLabel && (
        <span className={`mx-5 -mt-2 mb-2 hidden w-fit rounded-full bg-white px-2.5 py-0.5 text-[0.6875rem] font-semibold lg:block ${accent === "blue" ? "text-blue-600" : "text-teal-700"}`}>
          {portalLabel}
        </span>
      )}
      <nav className="flex min-h-0 flex-1 flex-col gap-1 px-3 py-2 lg:overflow-y-auto lg:overflow-x-hidden">
        {items.map((item) => (
          <SidebarLink key={item.key} {...item} active={active === item.key} accent={accent} />
        ))}
        {sections.map((section) => (
          <div key={section.key} data-guide={section.guide} className="mt-4 flex flex-col gap-1">
            <span aria-hidden="true" className="mx-auto mb-1 block h-px w-8 bg-slate-300/80 lg:hidden" />
            <p className="mb-1 hidden px-3 text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-500 lg:block">{section.title}</p>
            {section.items.map((item) => (
              <SidebarLink key={item.key} {...item} active={active === item.key} accent={accent} />
            ))}
          </div>
        ))}
      </nav>
      {footer && <div className="flex shrink-0 flex-col gap-1 border-t border-slate-200/70 px-3 py-3">{footer}</div>}
    </aside>
  );
}

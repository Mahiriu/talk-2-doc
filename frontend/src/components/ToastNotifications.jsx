import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Bell, X } from "lucide-react";
import { isAuthenticated, getCurrentUser } from "../api/authService";
import { getNotifications, NOTIFICATIONS_CHANGED_EVENT } from "../api/notificationHandler";

// Mounted once at the App root (sibling to the routed pages, not inside any
// one page) so it keeps polling and doesn't reset its "already shown" state
// on every navigation — every page in this app renders its own <Navbar/>,
// which unmounts/remounts on route change.
const POLL_MS = 15000;
const TOAST_DURATION_MS = 6000;
const EXIT_ANIMATION_MS = 250;
const BATCH_THRESHOLD = 3;
const SEEN_ID_KEY = "t2d:last_seen_notification_id";

// Sign-in and sign-up screens. A session left over on the device (say a
// patient's) must not toast its notifications over someone else's log in,
// so nothing polls or shows here.
const AUTH_PATHS = ["/login", "/admin-login", "/staff-login", "/patient-register", "/doctor-register", "/verify-email"];
const isAuthPath = (pathname) => AUTH_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

function batchTitle(n) {
  const shown = n > 9 ? "9+" : n;
  return `You have ${shown} new notification${n === 1 ? "" : "s"}`;
}

export default function ToastNotifications() {
  const [toasts, setToasts] = useState([]);
  const { pathname } = useLocation();
  const onAuthPage = isAuthPath(pathname);
  // Read by the interval's poll, which is created once and can't see props.
  const onAuthPageRef = useRef(onAuthPage);
  useEffect(() => {
    onAuthPageRef.current = onAuthPage;
  }, [onAuthPage]);
  // null = baseline not established yet this page load; a fresh mount
  // re-derives it from localStorage. With nothing stored (a new device or
  // browser) the baseline is the newest notification, so the existing inbox
  // never toasts as "new" — only notifications arriving after that do.
  const baselineRef = useRef(null);
  // Keyed per-user (notification ids are a single global sequence, not
  // per-account) so a shared device switching accounts can't have one user's
  // "already seen" watermark suppress — or falsely burst — another's toasts.
  const baselineUserIdRef = useRef(null);
  const timersRef = useRef({});
  const pollingRef = useRef(false);

  const dismiss = (id) => {
    clearTimeout(timersRef.current[id]);
    delete timersRef.current[id];
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => {
      setToasts((list) => list.filter((t) => t.id !== id));
    }, EXIT_ANIMATION_MS);
  };

  const pushToast = (toast) => {
    setToasts((list) => [...list, { ...toast, leaving: false }]);
    timersRef.current[toast.id] = setTimeout(() => dismiss(toast.id), TOAST_DURATION_MS);
  };

  useEffect(() => {
    const poll = async () => {
      if (!isAuthenticated() || onAuthPageRef.current || pollingRef.current) return;
      const userId = getCurrentUser()?.id;
      if (userId !== baselineUserIdRef.current) {
        baselineUserIdRef.current = userId;
        baselineRef.current = null;
      }
      pollingRef.current = true;
      try {
        const { items } = await getNotifications();
        // Only real, persisted rows carry a numeric id — the synthesized
        // "starting soon" reminders use an "reminder-<id>" string and are
        // recomputed fresh on every request, so they'd otherwise look like a
        // brand new notification on every single poll.
        const real = items
          .map((n) => ({ ...n, numericId: Number(n.id) }))
          .filter((n) => Number.isFinite(n.numericId))
          .sort((a, b) => a.numericId - b.numericId);
        if (!real.length) return;

        const maxId = real[real.length - 1].numericId;
        const seenKey = `${SEEN_ID_KEY}:${userId}`;
        if (baselineRef.current === null) {
          // getItem returns null for a missing key, and Number(null) is 0 —
          // which made every notification look new ("9+ new notifications").
          const raw = localStorage.getItem(seenKey);
          const stored = raw === null || raw === "" ? NaN : Number(raw);
          baselineRef.current = Number.isFinite(stored) ? stored : maxId;
        }

        // Already-read ones (e.g. read on another device) aren't news either.
        const fresh = real.filter((n) => n.numericId > baselineRef.current && !n.is_read);
        baselineRef.current = maxId;
        localStorage.setItem(seenKey, String(maxId));
        if (!fresh.length) return;

        if (fresh.length >= BATCH_THRESHOLD) {
          pushToast({ id: `batch-${Date.now()}`, title: batchTitle(fresh.length), body: "", link: "/notifications" });
        } else {
          fresh.forEach((n) =>
            pushToast({ id: `n-${n.id}`, title: n.title, body: n.body, link: n.link || "/notifications" })
          );
        }
      } catch {
        // A missed toast poll is silent — it isn't worth surfacing an error
        // banner for, and the next tick tries again.
      } finally {
        pollingRef.current = false;
      }
    };

    poll();
    const id = setInterval(poll, POLL_MS);
    // Also poll right away whenever this tab causes a notification change
    // (e.g. marking one read elsewhere), same trigger the navbar badge uses.
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, poll);
    const timers = timersRef.current;
    return () => {
      clearInterval(id);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, poll);
      Object.values(timers).forEach(clearTimeout);
    };
    // Runs once for the component's lifetime (mounted at the App root, not
    // per-page) — poll/pushToast close over refs/state setters that don't
    // need to be dependencies here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!toasts.length || onAuthPage) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[72px] z-[200] flex flex-col items-center gap-2 px-4 sm:left-auto sm:right-4 sm:items-end">
      {toasts.map((t) => (
        <Link
          key={t.id}
          to={t.link}
          onClick={() => dismiss(t.id)}
          className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-gray-100 bg-white p-4 shadow-lg transition-all duration-[250ms] ease-out ${
            t.leaving ? "-translate-y-2 opacity-0" : "animate-toast-in opacity-100"
          }`}
        >
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-50 text-teal-600">
            <Bell size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-gray-900">{t.title}</p>
            {t.body && <p className="mt-0.5 truncate text-xs text-gray-500">{t.body}</p>}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              dismiss(t.id);
            }}
            aria-label="Dismiss notification"
            className="shrink-0 text-gray-300 transition hover:text-gray-500"
          >
            <X size={16} />
          </button>
        </Link>
      ))}
    </div>
  );
}

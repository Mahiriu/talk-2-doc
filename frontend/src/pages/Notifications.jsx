import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  Calendar,
  CalendarCheck,
  AlertCircle,
  Banknote,
  MessageCircle,
  Clock,
  Video,
  FileText,
  Star,
  ShieldCheck,
  ShieldQuestion,
  UploadCloud,
  Loader2,
} from "lucide-react";
import {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  NOTIFICATIONS_CHANGED_EVENT,
} from "../api/notificationHandler";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { getCurrentUser } from "../api/authService";
import AdminHeader from "../components/AdminHeader";

const NOTIFICATIONS_POLL_MS = 30000;

// Notifications that only say the proof of payment was emailed; they have
// nothing to open. The old title is kept for notifications sent before the rename.
const EMAILED_RECEIPT_TITLES = ["Proof of Payment Sent to Email", "Invoice Sent to Email"];

const Colors = {
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  blueTint: "#dbeafe",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  danger: "#dc2626",
  dangerTint: "#fee2e2",
  green: "#16a34a",
};

const TYPE_META = {
  appointment_request: { Icon: Calendar, bg: Colors.blueTint, color: Colors.blue },
  appointment_confirmed: { Icon: CalendarCheck, bg: "#dcfce7", color: Colors.green },
  appointment_cancelled: { Icon: AlertCircle, bg: Colors.dangerTint, color: Colors.danger },
  appointment_completed: { Icon: CalendarCheck, bg: "#dcfce7", color: Colors.green },
  payment_received: { Icon: Banknote, bg: "#ede9fe", color: "#7c3aed" },
  new_message: { Icon: MessageCircle, bg: "#dcfce7", color: Colors.green },
  meet_started: { Icon: Video, bg: Colors.blueTint, color: Colors.blue },
  appointment_reminder: { Icon: Clock, bg: Colors.amberBg, color: Colors.amberText },
  medical_record_updated: { Icon: FileText, bg: "#ede9fe", color: "#7c3aed" },
  new_review: { Icon: Star, bg: Colors.amberBg, color: Colors.amberText },
  verification_reviewed: { Icon: ShieldCheck, bg: "#ccfbf1", color: "#0d9488" },
  verification_submitted: { Icon: ShieldQuestion, bg: Colors.blueTint, color: Colors.blue },
  verification_document_updated: { Icon: UploadCloud, bg: "#ede9fe", color: "#7c3aed" },
  license_renewed: { Icon: ShieldCheck, bg: "#ede9fe", color: "#7c3aed" },
  refund_requested: { Icon: Banknote, bg: "#ede9fe", color: "#7c3aed" },
  refund_approved: { Icon: Banknote, bg: "#dcfce7", color: Colors.green },
  refund_rejected: { Icon: Banknote, bg: Colors.dangerTint, color: Colors.danger },
  deletion_requested: { Icon: AlertCircle, bg: Colors.dangerTint, color: Colors.danger },
  deletion_cancelled: { Icon: Bell, bg: Colors.blueTint, color: Colors.blue },
  deletion_rejected: { Icon: AlertCircle, bg: Colors.dangerTint, color: Colors.danger },
  deletion_approved: { Icon: ShieldCheck, bg: "#dcfce7", color: Colors.green },
  support_ticket_submitted: { Icon: MessageCircle, bg: "#ccfbf1", color: "#0d9488" },
};
const DEFAULT_META = { Icon: Bell, bg: "#f3f4f6", color: Colors.textMute };

function isToday(iso) {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function formatRelativeTime(iso) {
  const d = new Date(iso);
  const diffMin = Math.round((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin} min${diffMin === 1 ? "" : "s"} ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? "" : "s"} ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay === 1) return "Yesterday";
  if (diffDay < 7) return `${diffDay} days ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// Urgent until it's been read: the same rule as the count on the Urgent card.
const isUrgent = (n) => n.is_urgent && !n.is_read;

const FILTERS = [
  { key: "unread", label: "Unread", Icon: Bell, color: Colors.blue, bg: Colors.blueTint, pulse: "rgba(37, 99, 235, 0.42)", match: (n) => !n.is_read },
  { key: "today", label: "Today", Icon: Clock, color: Colors.amberText, bg: Colors.amberBg, pulse: "rgba(234, 179, 8, 0.5)", match: (n) => isToday(n.created_at) },
  { key: "urgent", label: "Urgent", Icon: AlertCircle, color: Colors.danger, bg: Colors.dangerTint, pulse: "rgba(220, 38, 38, 0.4)", match: isUrgent },
];

function StatCard({ filter, count, active, onClick }) {
  const { Icon, label, color, bg, pulse } = filter;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center gap-1.5 rounded-xl border bg-white p-3 text-center transition sm:flex-1 sm:flex-row sm:gap-3 sm:p-4 sm:text-left"
      // Hover pulses in the card's own color: blue Unread, yellow Today, red Urgent.
      style={{ borderColor: active ? color : Colors.cardBorder, boxShadow: active ? `0 0 0 1px ${color}` : undefined, "--btn-pulse": pulse }}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9" style={{ background: bg, color }}>
        <Icon size={16} />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[0.6875rem] sm:text-xs" style={{ color: Colors.textMute }}>{label}</p>
        <p className="text-base font-bold sm:text-lg" style={{ color: Colors.textDark }}>{count}</p>
      </div>
    </button>
  );
}

function NotificationRow({ n, onMarkRead, onView }) {
  const meta = TYPE_META[n.notification_type] || DEFAULT_META;
  const { Icon, bg, color } = meta;
  const hasLink = Boolean(n.link) && !EMAILED_RECEIPT_TITLES.includes(n.title);
  const urgent = isUrgent(n);

  return (
    <div
      onClick={() => hasLink && onView(n)}
      className={`flex flex-col gap-3 border-l-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 transition hover:bg-slate-50/70 ${
        hasLink ? "cursor-pointer" : ""
      } ${urgent ? "border-l-red-500" : "border-l-transparent"}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: bg, color }}>
          <Icon size={16} />
        </span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold" style={{ color: Colors.textDark }}>
            {n.title}
            {!n.is_read && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: Colors.blue }} />}
            {urgent && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-red-700">
                <AlertCircle size={11} aria-hidden="true" />
                Urgent
              </span>
            )}
          </p>
          {n.body && (
            <p className="mt-0.5 text-xs" style={{ color: Colors.textMute }}>{n.body}</p>
          )}
          <p className="mt-1 text-[0.6875rem]" style={{ color: Colors.textMute }}>{formatRelativeTime(n.created_at)}</p>
        </div>
      </div>
      <div
        className="flex shrink-0 items-center gap-2 self-end sm:self-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {!n.is_read && (
          <button
            type="button"
            onClick={() => onMarkRead(n.id)}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:bg-slate-50 cursor-pointer"
            style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
          >
            Mark as read
          </button>
        )}
        {hasLink && (
          <button
            type="button"
            onClick={() => onView(n)}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-white transition active:scale-95 cursor-pointer"
            style={{ background: Colors.blue }}
          >
            View
          </button>
        )}
      </div>
    </div>
  );
}

export default function Notifications() {
  useRoleGuard(["patient", "doctor", "staff"]);
  const navigate = useNavigate();
  const role = getCurrentUser()?.role;
  const isStaff = role === "staff";
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState({ unread: 0, today: 0, urgent: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeFilter, setActiveFilter] = useState(null);
  const [markingAllRead, setMarkingAllRead] = useState(false);

  // `silent` skips the loading spinner for background refreshes (polling,
  // the cross-tab "something changed" event) so the list doesn't flicker
  // every time — only the very first load and manual actions show it.
  const load = (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    getNotifications()
      .then((data) => {
        setItems(data.items ?? []);
        setStats(data.stats ?? { unread: 0, today: 0, urgent: 0 });
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    const poll = () => load(true);
    const id = setInterval(poll, NOTIFICATIONS_POLL_MS);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, poll);
    return () => {
      clearInterval(id);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, poll);
    };
  }, []);

  const handleMarkRead = async (id) => {
    try {
      await markNotificationRead(id);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingAllRead(true);
    try {
      await markAllNotificationsRead();
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setMarkingAllRead(false);
    }
  };

  const handleView = async (n) => {
    if (!n.is_read) {
      try {
        await markNotificationRead(n.id);
      } catch {
        // non-fatal — still navigate even if marking read failed
      }
    }
    let dest = n.link || (isStaff ? "/admin-verifications" : "/appointments");
    if (dest.startsWith("/staff-")) dest = dest.replace("/staff-", "/admin-");
    navigate(dest);
  };

  const filter = FILTERS.find((f) => f.key === activeFilter);
  const visibleItems = filter ? items.filter(filter.match) : items;

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      {isStaff && <AdminHeader active="alerts" />}

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">Notifications</h1>
            <p className="mt-1 text-sm" style={{ color: Colors.textMute }}>Stay updated with important alerts</p>
          </div>
          {stats.unread > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              disabled={markingAllRead}
              className="shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:bg-slate-50 disabled:opacity-60"
              style={{ borderColor: Colors.cardBorder, color: Colors.blue }}
            >
              {markingAllRead ? "Marking…" : "Mark all as read"}
            </button>
          )}
        </div>

        <div className="mt-6 grid grid-cols-3 gap-2 sm:flex sm:flex-row sm:gap-3">
          {FILTERS.map((f) => (
            <StatCard
              key={f.key}
              filter={f}
              count={stats[f.key] ?? 0}
              active={activeFilter === f.key}
              onClick={() => setActiveFilter((cur) => (cur === f.key ? null : f.key))}
            />
          ))}
        </div>

        {activeFilter && (
          <button
            type="button"
            onClick={() => setActiveFilter(null)}
            className="mt-3 text-xs font-medium"
            style={{ color: Colors.blue }}
          >
            Show all notifications
          </button>
        )}

        <div className="mt-5 overflow-hidden rounded-2xl bg-white shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
          {loading ? (
            <p className="flex items-center justify-center gap-2 py-16 text-sm" style={{ color: Colors.textMute }}>
              <Loader2 size={16} className="animate-spin" /> Loading notifications…
            </p>
          ) : error ? (
            <p className="py-16 text-center text-sm" style={{ color: Colors.danger }}>{error}</p>
          ) : visibleItems.length === 0 ? (
            <p className="py-16 text-center text-sm" style={{ color: Colors.textMute }}>
              {activeFilter ? `No ${filter.label.toLowerCase()} notifications.` : "No notifications yet."}
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleItems.map((n) => (
                <NotificationRow key={n.id} n={n} onMarkRead={handleMarkRead} onView={handleView} />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

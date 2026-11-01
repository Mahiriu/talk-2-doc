import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  User,
  MapPin,
  Briefcase,
  GraduationCap,
  Stethoscope,
  Mail,
  Check,
  X,
  FileText,
  ShieldAlert,
  Eye,
  EyeOff,
  Users,
} from "lucide-react";
import { useRoleGuard } from "../hooks/useRoleGuard";
import { getVerificationDetail, reviewVerification, getVerificationRequirements, setDoctorListing, setDoctorBetaTester } from "../api/verificationHandler";
import { extractError } from "../api/authService";
import { resolveMediaUrl } from "../api/axios";
import { getLicenseStatus } from "../utils/validators";
import AdminHeader from "../components/AdminHeader";
import StatusModal from "../components/StatusModal";
import ImageLightboxModal from "../components/ImageLightboxModal";
import RequirementsDropdown from "../components/RequirementsDropdown";

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const isImageFile = (name) => Boolean(name && IMAGE_EXTENSIONS.test(name));

const Colors = {
  page: "#f7f9fb",
  cardBorder: "#eef0f2",
  textDark: "#1f2731",
  textMute: "#5c6166",
  blue: "#2563eb",
  blueTint: "#dbeafe",
  green: "#16a34a",
  greenTint: "#dcfce7",
  amberBg: "#fef9c3",
  amberText: "#a16207",
  danger: "#dc2626",
  dangerBg: "#fee2e2",
};

function licenseStatusMeta(status) {
  if (!status) return null;
  const s = String(status).trim().toLowerCase();
  switch (s) {
    case "active":
      return { label: "Active", bg: Colors.greenTint, color: Colors.green };
    case "expiring":
      return { label: "Expiring", bg: Colors.amberBg, color: Colors.amberText };
    case "expired":
      return { label: "Expired", bg: Colors.dangerBg, color: Colors.danger };
    default:
      return null;
  }
}

function LicenseStatusBadge({ status }) {
  const meta = licenseStatusMeta(status);
  if (!meta) return <span className="text-sm font-medium" style={{ color: Colors.textDark }}>—</span>;
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold"
      style={{ background: meta.bg, color: meta.color }}
    >
      {meta.label}
    </span>
  );
}

function statusMeta(status) {
  switch (status) {
    case "approved":
      return { label: "Verified", bg: Colors.greenTint, color: Colors.green };
    case "rejected":
      return { label: "Rejected", bg: Colors.dangerBg, color: Colors.danger };
    case "needs_more_info":
      return { label: "Needs More Info", bg: Colors.blueTint, color: Colors.blue };
    default:
      return { label: "Pending Verification", bg: Colors.amberBg, color: Colors.amberText };
  }
}

function StatusBadge({ status }) {
  const { label, bg, color } = statusMeta(status);
  return (
    <span className="inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold" style={{ background: bg, color }}>
      {label}
    </span>
  );
}

function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function formatDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const datePart = d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const timePart = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
  return `${datePart} ${timePart}`;
}

function RequirementBadges({ codes, labelFor }) {
  if (!codes?.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {codes.map((code) => (
        <span
          key={code}
          className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium"
          style={{ background: Colors.blueTint, color: Colors.blue }}
        >
          {labelFor(code)}
        </span>
      ))}
    </div>
  );
}

// The "Beta tester" badge patients see on this doctor, and the button that adds
// or removes it.
function BetaTesterCard({ v, onToggle }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const toggle = async () => {
    setBusy(true);
    setErr("");
    try {
      await onToggle();
    } catch (e) {
      setErr(extractError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold" style={{ color: Colors.textDark }}>Beta tester badge</h3>
          <p className="mt-1 text-xs" style={{ color: Colors.textMute }}>
            {v.is_beta_tester ? "Patients see this badge beside the doctor's name." : "Patients don't see this badge on this doctor."}
          </p>
        </div>
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold disabled:opacity-50 ${
            v.is_beta_tester ? "border-red-300 bg-white text-red-600" : "border-teal-600 bg-teal-600 text-white"
          }`}
        >
          {busy ? "Saving…" : v.is_beta_tester ? "Remove badge" : "Add badge"}
        </button>
      </div>
      {err && <p className="mt-2 text-xs text-red-600">{err}</p>}
    </div>
  );
}

// Whether patients can see this doctor in the public list, what's missing if
// not, a switch to hide/show the listing, and any other account that
// registered the same PRC license number (usually a duplicate sign-up).
function PublicListingCard({ v, onToggle }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const listing = v.listing || { listed: false, steps: [], blockers: [] };
  const missing = (listing.steps || []).filter((s) => !s.done).map((s) => s.label);
  const hidden = v.is_listed === false;
  const toggle = async () => {
    setBusy(true);
    setErr("");
    try {
      await onToggle();
    } catch (e) {
      setErr(extractError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold" style={{ color: Colors.textDark }}>Public listing</h3>
          {listing.listed ? (
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-semibold text-green-700">
              <Eye size={13} /> Shown to patients
            </p>
          ) : hidden ? (
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-600">
              <EyeOff size={13} /> Hidden by Talk2Doc
            </p>
          ) : (
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
              <EyeOff size={13} /> Not shown to patients yet
            </p>
          )}
          {!listing.listed && (missing.length > 0 || (listing.blockers || []).some((b) => b.key !== "hidden")) && (
            <p className="mt-2 text-xs" style={{ color: Colors.textMute }}>
              Missing: {[...missing, ...(listing.blockers || []).filter((b) => b.key !== "hidden").map((b) => b.label)].join(" · ")}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold disabled:opacity-50 ${
            hidden ? "border-teal-600 bg-teal-600 text-white" : "border-red-300 bg-white text-red-600"
          }`}
        >
          {hidden ? <Eye size={14} /> : <EyeOff size={14} />}
          {busy ? "Saving…" : hidden ? "Show to patients" : "Hide from patients"}
        </button>
      </div>
      {err && <p className="mt-2 text-xs text-red-600">{err}</p>}

      {(v.duplicate_accounts || []).length > 0 && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5">
          <p className="flex items-center gap-1.5 text-xs font-bold text-red-700">
            <Users size={14} /> Same PRC license number as another account
          </p>
          <p className="mt-1 text-xs text-red-700/80">
            Likely the same doctor signed up twice. Keep one account and hide or suspend the other.
          </p>
          <ul className="mt-2 space-y-1.5">
            {v.duplicate_accounts.slice(0, 5).map((d) => (
              <li key={d.doctor_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs">
                <span className="min-w-0">
                  <span className="font-semibold" style={{ color: Colors.textDark }}>Dr. {d.name || "—"}</span>
                  <span style={{ color: Colors.textMute }}> · {d.email} · License {d.license_number}</span>
                  {d.is_suspended && <span className="ml-1.5 font-semibold text-red-600">Suspended</span>}
                  {!d.listed && <span className="ml-1.5 font-semibold text-amber-700">Hidden</span>}
                </span>
                <Link to={`/admin-verifications/${d.doctor_id}`} className="shrink-0 font-semibold text-teal-700 hover:underline">
                  Open
                </Link>
              </li>
            ))}
          </ul>
          {v.duplicate_accounts.length > 5 && (
            <p className="mt-2 text-xs font-semibold text-red-700">
              +{v.duplicate_accounts.length - 5} more {v.duplicate_accounts.length - 5 === 1 ? "account" : "accounts"} with this license number
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function InfoRow({ Icon, label, value }) {
  return (
    <div className="flex items-center gap-2.5 py-1.5 text-sm min-w-0">
      <Icon size={15} className="shrink-0" style={{ color: Colors.textMute }} />
      <span className="w-28 shrink-0" style={{ color: Colors.textMute }}>{label}</span>
      <span className="font-medium min-w-0 flex-1 truncate break-all" title={value || undefined} style={{ color: Colors.textDark }}>
        {value || "—"}
      </span>
    </div>
  );
}

export default function AdminVerificationDetail() {
  useRoleGuard(["staff"], "/admin-login");
  const { id } = useParams();
  const navigate = useNavigate();

  const [verification, setVerification] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [activeAction, setActiveAction] = useState(null); // null | "rejected" | "needs_more_info"
  const [reviewNotes, setReviewNotes] = useState("");
  const [selectedRequirements, setSelectedRequirements] = useState([]);
  const [requirementOptions, setRequirementOptions] = useState([]);
  const [modal, setModal] = useState({ open: false });
  // Once a review is submitted, the Actions card locks to a single status
  // line; "Edit Actions" flips this back open so staff can change the outcome.
  const [unlocked, setUnlocked] = useState(false);
  const [lightbox, setLightbox] = useState({ open: false, src: null, title: "" });
  const openLightbox = (src, title) => src && setLightbox({ open: true, src, title });

  const load = () => {
    setLoading(true);
    setError("");
    getVerificationDetail(id)
      .then(setVerification)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, [id]);
  useEffect(() => {
    getVerificationRequirements().then(setRequirementOptions).catch(() => {});
  }, []);

  const requirementLabel = (code) => requirementOptions.find((o) => o.code === code)?.label || code;

  const submitReview = async (status, notes, requirements = []) => {
    setModal({ open: true, status: "loading", title: "Submitting review…" });
    try {
      await reviewVerification(id, { status, review_notes: notes, requested_requirements: requirements });
      setActiveAction(null);
      setReviewNotes("");
      setSelectedRequirements([]);
      setUnlocked(false);
      setModal({
        open: true,
        status: "success",
        title:
          status === "approved"
            ? "Doctor verified!"
            : status === "rejected"
            ? "Registration declined"
            : "Requested more information",
        message: "The doctor has been notified.",
      });
      load();
    } catch (err) {
      setModal({ open: true, status: "error", title: "Could not submit review", message: extractError(err) });
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen w-full" style={{ background: Colors.page }}>
        <AdminHeader active="users" />
        <p className="p-8 text-center text-sm" style={{ color: Colors.textMute }}>Loading…</p>
      </div>
    );
  }

  if (error || !verification) {
    return (
      <div className="min-h-screen w-full" style={{ background: Colors.page }}>
        <AdminHeader active="users" />
        <p className="p-8 text-center text-sm" style={{ color: Colors.danger }}>{error || "Verification not found."}</p>
      </div>
    );
  }

  const v = verification;

  return (
    <div className="min-h-screen w-full" style={{ background: Colors.page, color: Colors.textDark }}>
      <AdminHeader active="users" />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <button type="button" onClick={() => navigate("/admin-verifications")} className="mb-4 text-sm text-slate-500 transition hover:text-slate-700">
          ← Back to list
        </button>

        <h1 className="mb-1 text-xl font-bold sm:text-2xl">Verification</h1>
        <p className="mb-5 text-sm" style={{ color: Colors.textMute }}>
          Please review the doctor's information and license details carefully before verification.
        </p>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            {/* Doctor profile card */}
            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <div className="flex items-start gap-4">
                {v.profile_picture ? (
                  <img
                    src={resolveMediaUrl(v.profile_picture)}
                    alt={v.doctor_name}
                    className="h-20 w-20 shrink-0 cursor-pointer rounded-xl object-cover transition hover:opacity-80"
                    onClick={() => openLightbox(resolveMediaUrl(v.profile_picture), `Dr. ${v.doctor_name}`)}
                  />
                ) : (
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-2xl font-semibold text-slate-500">
                    {v.doctor_name?.[0] || "?"}
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="text-lg font-bold" style={{ color: Colors.textDark }}>Dr. {v.doctor_name}</h2>
                  <p className="text-sm" style={{ color: Colors.textMute }}>{v.specialization || "Specialization not set"}</p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-1 border-t pt-4 sm:grid-cols-2" style={{ borderColor: Colors.cardBorder }}>
                <InfoRow Icon={User} label="Gender" value={v.gender} />
                <InfoRow Icon={MapPin} label="Address" value={v.address} />
                <InfoRow Icon={Briefcase} label="Experience" value={v.work_experience_years != null ? `${v.work_experience_years}+ Years` : null} />
                <InfoRow Icon={GraduationCap} label="Education" value={v.education} />
                <InfoRow Icon={Stethoscope} label="Specialization" value={v.specialization} />
                <InfoRow Icon={Mail} label="Email" value={v.email} />
              </div>
            </div>

            <PublicListingCard
              v={v}
              onToggle={async () => {
                const updated = await setDoctorListing(id, !v.is_listed);
                setVerification(updated);
              }}
            />

            <BetaTesterCard
              v={v}
              onToggle={async () => {
                const updated = await setDoctorBetaTester(id, !v.is_beta_tester);
                setVerification(updated);
              }}
            />

            {/* License details */}
            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>License Details</h3>
              <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>PRC License Number</p>
                  <p className="text-sm font-semibold" style={{ color: Colors.green }}>{v.license_number || "—"}</p>
                </div>
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>Issuing Authority</p>
                  <p className="text-sm font-medium" style={{ color: Colors.textDark }}>{v.issuing_authority || "—"}</p>
                </div>
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>Date of Issue</p>
                  <p className="text-sm font-medium" style={{ color: Colors.textDark }}>{formatDate(v.registration_date)}</p>
                </div>
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>Valid Til</p>
                  <p className="text-sm font-medium" style={{ color: Colors.textDark }}>{formatDate(v.expiry_date)}</p>
                </div>
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>License Status</p>
                  <div className="mt-1">
                    <LicenseStatusBadge status={v.license_status || getLicenseStatus(v.registration_date, v.expiry_date)} />
                  </div>
                </div>
              </div>
              {(v.license_image_url || v.license_image_back_url) && (
                <div className="mt-4 flex flex-wrap gap-3 border-t pt-4" style={{ borderColor: Colors.cardBorder }}>
                  {v.license_image_url && (
                    <img
                      src={resolveMediaUrl(v.license_image_url)}
                      alt="License front"
                      className="h-20 w-32 cursor-pointer rounded-lg object-cover transition hover:opacity-80"
                      onClick={() => openLightbox(resolveMediaUrl(v.license_image_url), "License front")}
                    />
                  )}
                  {v.license_image_back_url && (
                    <img
                      src={resolveMediaUrl(v.license_image_back_url)}
                      alt="License back"
                      className="h-20 w-32 cursor-pointer rounded-lg object-cover transition hover:opacity-80"
                      onClick={() => openLightbox(resolveMediaUrl(v.license_image_back_url), "License back")}
                    />
                  )}
                </div>
              )}
            </div>

            {/* Upload documents */}
            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Uploaded ID Documents</h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead>
                    <tr style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                      <th className="py-2 pr-4 font-medium" style={{ color: Colors.textMute }}>Preview</th>
                      <th className="py-2 pr-4 font-medium" style={{ color: Colors.textMute }}>Document Type</th>
                      <th className="py-2 pr-4 font-medium" style={{ color: Colors.textMute }}>File Name</th>
                      <th className="py-2 pr-4 font-medium" style={{ color: Colors.textMute }}>Upload On</th>
                      <th className="py-2 pr-4 font-medium" style={{ color: Colors.textMute }}>Status</th>
                      <th className="py-2 font-medium" style={{ color: Colors.textMute }}>File</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.documents.length ? (
                      v.documents.map((doc) => {
                        const fileUrl = resolveMediaUrl(doc.file_url);
                        const viewableAsImage = fileUrl && isImageFile(doc.original_filename);
                        return (
                          <tr key={doc.id} style={{ borderBottom: `1px solid ${Colors.cardBorder}` }}>
                            <td className="py-2.5 pr-4">
                              {fileUrl ? (
                                viewableAsImage ? (
                                  <img
                                    src={fileUrl}
                                    alt={doc.document_type_label}
                                    className="h-12 w-16 cursor-pointer rounded-md object-cover transition hover:opacity-80"
                                    onClick={() => openLightbox(fileUrl, doc.document_type_label)}
                                  />
                                ) : (
                                  <a
                                    href={fileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex h-12 w-16 items-center justify-center rounded-md border border-dashed transition hover:bg-slate-50"
                                    style={{ borderColor: Colors.cardBorder, color: Colors.textMute }}
                                  >
                                    <FileText size={18} />
                                  </a>
                                )
                              ) : (
                                <span
                                  className="flex h-12 w-16 items-center justify-center rounded-md"
                                  style={{ background: "#f1f5f9", color: Colors.textMute }}
                                >
                                  <FileText size={18} />
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-4" style={{ color: Colors.textDark }}>
                              <span className="flex items-center gap-2">
                                <FileText size={14} style={{ color: Colors.textMute }} />
                                {doc.document_type_label}
                              </span>
                            </td>
                            <td className="py-2.5 pr-4 truncate max-w-[160px]" style={{ color: Colors.textMute }}>
                              {doc.original_filename || "—"}
                            </td>
                            <td className="py-2.5 pr-4" style={{ color: Colors.textMute }}>
                              {formatDateTime(doc.uploaded_at)}
                            </td>
                            <td className="py-2.5 pr-4">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: Colors.green }}>
                                <Check size={13} /> Uploaded
                              </span>
                            </td>
                            <td className="py-2.5">
                              {fileUrl ? (
                                viewableAsImage ? (
                                  <button
                                    type="button"
                                    onClick={() => openLightbox(fileUrl, doc.document_type_label)}
                                    className="inline-flex items-center gap-1 text-xs font-semibold transition hover:opacity-80"
                                    style={{ color: Colors.blue }}
                                  >
                                    <Eye size={13} /> View
                                  </button>
                                ) : (
                                  <a
                                    href={fileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs font-semibold transition hover:opacity-80"
                                    style={{ color: Colors.blue }}
                                  >
                                    <Eye size={13} /> Open
                                  </a>
                                )
                              ) : (
                                <span className="text-xs" style={{ color: Colors.textMute }}>—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-xs" style={{ color: Colors.textMute }}>
                          No documents uploaded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="space-y-5">
            {/* Verification summary */}
            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Verification Summary</h3>
              <div className="space-y-3">
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>Review Status</p>
                  <div className="mt-1"><StatusBadge status={v.status} /></div>
                </div>
                <div>
                  <p className="text-xs" style={{ color: Colors.textMute }}>Applied On</p>
                  <p className="text-sm font-medium" style={{ color: Colors.textDark }}>{formatDateTime(v.applied_on)}</p>
                </div>
                {v.requested_requirements?.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-xs" style={{ color: Colors.textMute }}>Requested From Doctor</p>
                    <RequirementBadges codes={v.requested_requirements} labelFor={requirementLabel} />
                  </div>
                )}
                {v.review_notes && (
                  <div>
                    <p className="text-xs" style={{ color: Colors.textMute }}>Latest Review Notes</p>
                    <p className="text-sm" style={{ color: Colors.textDark }}>{v.review_notes}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Checklist */}
            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>License Verification Checklist</h3>
              <ul className="space-y-2">
                {v.checklist.map((item) => (
                  <li
                    key={item.label}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm"
                    style={{ background: item.checked ? Colors.blueTint : "#f1f0ed", color: Colors.textDark }}
                  >
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                      style={{ background: item.checked ? Colors.blue : "#cbd5e1" }}
                    >
                      {item.checked && <Check size={11} color="white" strokeWidth={3} />}
                    </span>
                    {item.label}
                  </li>
                ))}
              </ul>
            </div>

            {/* Actions */}
            <div className="rounded-2xl bg-white p-5 shadow-sm" style={{ border: `1px solid ${Colors.cardBorder}` }}>
              <h3 className="mb-3 text-sm font-bold" style={{ color: Colors.textDark }}>Verification</h3>

              {v.status !== "pending" && !unlocked ? (
                <div>
                  <button
                    type="button"
                    disabled
                    className="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white opacity-80"
                    style={{
                      background:
                        v.status === "approved" ? Colors.green : v.status === "rejected" ? Colors.danger : Colors.blue,
                    }}
                  >
                    {v.status === "approved" && (<><Check size={16} /> Approved</>)}
                    {v.status === "rejected" && (<><X size={16} /> Rejected</>)}
                    {v.status === "needs_more_info" && (<><ShieldAlert size={16} /> Needs More Info</>)}
                  </button>
                  {v.requested_requirements?.length > 0 && (
                    <div className="mt-2.5">
                      <RequirementBadges codes={v.requested_requirements} labelFor={requirementLabel} />
                    </div>
                  )}
                  {v.review_notes && (
                    <p className="mt-2.5 text-xs" style={{ color: Colors.textMute }}>
                      {v.status === "rejected" ? "Rejection reason: " : "Message: "}
                      {v.review_notes}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => setUnlocked(true)}
                    className="mt-3 w-full rounded-full border px-4 py-2 text-sm font-semibold transition hover:bg-slate-50"
                    style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                  >
                    Edit Actions
                  </button>
                </div>
              ) : activeAction === "needs_more_info" ? (
                (() => {
                  const needsOtherText = selectedRequirements.includes("other") && !reviewNotes.trim();
                  const canSubmit = selectedRequirements.length > 0 && !needsOtherText;
                  return (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold" style={{ color: Colors.textMute }}>
                        What does the doctor need to fix?
                      </label>
                      <RequirementsDropdown
                        value={selectedRequirements}
                        onChange={setSelectedRequirements}
                        otherText={reviewNotes}
                        onOtherTextChange={setReviewNotes}
                        options={requirementOptions.length ? requirementOptions : undefined}
                      />
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => { setActiveAction(null); setReviewNotes(""); setSelectedRequirements([]); }}
                          className="flex-1 rounded-full border px-4 py-2 text-sm font-semibold transition hover:bg-slate-50"
                          style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!canSubmit}
                          onClick={() => submitReview("needs_more_info", reviewNotes.trim(), selectedRequirements)}
                          className="flex-1 rounded-full px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-50"
                          style={{ background: Colors.blue }}
                        >
                          Submit
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : activeAction ? (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold" style={{ color: Colors.textMute }}>
                    Reason for rejection
                  </label>
                  <textarea
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    rows={3}
                    className="w-full rounded-lg border bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                    style={{ borderColor: Colors.cardBorder }}
                    placeholder="Explain why, so the doctor knows what to fix…"
                  />
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => { setActiveAction(null); setReviewNotes(""); }}
                      className="flex-1 rounded-full border px-4 py-2 text-sm font-semibold transition hover:bg-slate-50"
                      style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!reviewNotes.trim()}
                      onClick={() => submitReview(activeAction, reviewNotes.trim())}
                      className="flex-1 rounded-full px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-50"
                      style={{ background: Colors.danger }}
                    >
                      Submit
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => submitReview("approved", "")}
                    className="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
                    style={{ background: Colors.green }}
                  >
                    <Check size={16} /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveAction("rejected")}
                    className="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
                    style={{ background: Colors.danger }}
                  >
                    <X size={16} /> Reject
                  </button>
                  {v.status !== "rejected" && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRequirements(v.status === "needs_more_info" ? v.requested_requirements : []);
                        setReviewNotes(v.status === "needs_more_info" ? v.review_notes : "");
                        setActiveAction("needs_more_info");
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
                      style={{ background: Colors.blue }}
                    >
                      <ShieldAlert size={16} /> Request more information
                    </button>
                  )}
                  {unlocked && (
                    <button
                      type="button"
                      onClick={() => setUnlocked(false)}
                      className="w-full rounded-full border px-4 py-2 text-sm font-semibold transition hover:bg-slate-50"
                      style={{ borderColor: Colors.cardBorder, color: Colors.textDark }}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <StatusModal
        open={modal.open}
        status={modal.status}
        title={modal.title}
        message={modal.message}
        accent={Colors.blue}
        onClose={() => setModal({ open: false })}
      />

      <ImageLightboxModal
        open={lightbox.open}
        src={lightbox.src}
        title={lightbox.title}
        onClose={() => setLightbox({ open: false, src: null, title: "" })}
      />
    </div>
  );
}

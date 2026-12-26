import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  MapPin,
  Clock,
  Info,
  Eye,
  AlertCircle,
  CheckCircle2,
  Camera,
  Upload,
  X,
  LogIn,
  GitBranch,
  Check,
  Trash2,
  ShieldAlert,
  ZoomIn,
} from 'lucide-react';
import ReportMap from '../components/ReportMap';
import SafeImage from '../components/SafeImage';
import PhotoLightbox from '../components/PhotoLightbox';
import { useAuth } from '../features/auth/AuthContext';
import { api } from '../services/api';
import {
  formatCoordinates,
  formatDistance,
  formatEventLabel,
  formatRelativeTime,
  getStatusMeta,
} from '../utils/reports';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'];

const STANCE_ACTIONS = [
  {
    key: 'seen_too',
    label: 'I see this issue too.',
    description: 'Records that you observed this issue at the location (one response per citizen).',
    icon: Eye,
    accentClass: 'hover:border-red-500/40',
    activeClass: 'border-red-500/60 bg-red-500/10 text-red-200',
  },
  {
    key: 'still_there',
    label: "It's still there.",
    description: 'Records that the problem remains unresolved and keeps the issue open.',
    icon: AlertCircle,
    accentClass: 'hover:border-red-500/40',
    activeClass: 'border-red-500/60 bg-red-500/10 text-red-200',
  },
  {
    key: 'appears_fixed',
    label: 'It appears fixed.',
    description:
      'Moves the issue to awaiting recheck; multiple independent citizen observations are needed to confirm fixed.',
    icon: CheckCircle2,
    accentClass: 'hover:border-emerald-500/40',
    activeClass: 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200',
  },
];

function relationLabel(link) {
  const prefix = link.review_status === 'confirmed' ? 'Confirmed' : 'Suggested';
  const kind = link.relation_type === 'recurrence' ? 'recurrence' : 'duplicate';
  return `${prefix} ${kind}`;
}

export default function ReportDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);

  const [submittingAction, setSubmittingAction] = useState('');
  const retractingObservationRef = useRef(false);
  const [obsError, setObsError] = useState('');
  const [obsNotice, setObsNotice] = useState('');

  const [photoFormOpen, setPhotoFormOpen] = useState(false);
  const [photoFiles, setPhotoFiles] = useState([]);
  const [photoFileError, setPhotoFileError] = useState('');
  const [photoNote, setPhotoNote] = useState('');

  const [lightboxState, setLightboxState] = useState(null);

  const [linkBusyId, setLinkBusyId] = useState(null);
  const [linkError, setLinkError] = useState('');

  const [withdrawConfirmOpen, setWithdrawConfirmOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);

  const [moderateOpen, setModerateOpen] = useState(false);
  const [moderateReason, setModerateReason] = useState('spam');
  const [moderateBusy, setModerateBusy] = useState(false);
  const [lifecycleError, setLifecycleError] = useState('');

  const photoPreviews = useMemo(
    () => photoFiles.map(file => ({ file, url: URL.createObjectURL(file) })),
    [photoFiles]
  );

  useEffect(() => {
    return () => {
      photoPreviews.forEach(item => URL.revokeObjectURL(item.url));
    };
  }, [photoPreviews]);

  useEffect(() => {
    let cancelled = false;
    api
      .report(id)
      .then(d => {
        if (!cancelled) {
          setReport(d.report);
          setError('');
        }
      })
      .catch(e => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, user?.id]);

  const handleStanceAction = async actionKey => {
    if (!user) return;
    setSubmittingAction(actionKey);
    setObsError('');
    setObsNotice('');
    try {
      const { report: updated } = await api.submitObservation(id, { action: actionKey });
      setReport(updated);
      setObsNotice('Your observation has been recorded.');
    } catch (err) {
      setObsError(err.message || 'Unable to record your observation.');
    } finally {
      setSubmittingAction('');
    }
  };

  const handleRetractObservation = async () => {
    if (
      !user ||
      !['seen_too', 'appears_fixed', 'still_there'].includes(myObservation?.type) ||
      retractingObservationRef.current
    ) {
      return;
    }
    if (!window.confirm('Retract your active observation? This removes it from the current community counts.')) {
      return;
    }

    retractingObservationRef.current = true;
    setSubmittingAction('clear');
    setObsError('');
    setObsNotice('');
    try {
      const { report: updated } = await api.submitObservation(id, { action: 'clear' });
      setReport(updated);
      setObsNotice('Your observation was retracted and removed from the current community counts.');
    } catch (err) {
      setObsError(err.message || 'Unable to retract your observation.');
    } finally {
      retractingObservationRef.current = false;
      setSubmittingAction('');
    }
  };

  const handlePhotoFiles = e => {
    const incoming = Array.from(e.target.files || []);
    e.target.value = '';
    setPhotoFileError('');

    const valid = [];
    for (const file of incoming) {
      if (!ALLOWED_PHOTO_MIME.includes(file.type)) {
        setPhotoFileError('Only JPEG, PNG, and WebP photographs are supported.');
        continue;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        setPhotoFileError('Each photograph must be 5 MB or smaller.');
        continue;
      }
      valid.push(file);
    }

    if (photoFiles.length + valid.length > 5) {
      setPhotoFileError('Maximum 5 photographs per update.');
    }
    setPhotoFiles(prev => [...prev, ...valid].slice(0, 5));
  };

  const removePhotoFile = index => {
    setPhotoFileError('');
    setPhotoFiles(prev => prev.filter((_, idx) => idx !== index));
  };

  const handlePhotoSubmit = async e => {
    e.preventDefault();
    if (!user || !photoFiles.length) return;
    setSubmittingAction('photo_update');
    setObsError('');
    setObsNotice('');
    try {
      const fd = new FormData();
      fd.append('action', 'photo_update');
      if (photoNote.trim()) {
        fd.append('note', photoNote.trim());
      }
      photoFiles.forEach(file => fd.append('photos', file));
      const { report: updated } = await api.submitObservation(id, fd);
      setReport(updated);
      setPhotoFiles([]);
      setPhotoFileError('');
      setPhotoNote('');
      setPhotoFormOpen(false);
      setObsNotice('Photo update added to the issue timeline.');
    } catch (err) {
      setObsError(err.message || 'Unable to upload photo update.');
    } finally {
      setSubmittingAction('');
    }
  };

  const handleLinkReview = async (linkId, reviewStatus, relationType) => {
    if (!user) return;
    setLinkBusyId(linkId);
    setLinkError('');
    try {
      const { report: updated } = await api.reviewReportLink(id, linkId, {
        review_status: reviewStatus,
        ...(relationType ? { relation_type: relationType } : {}),
      });
      setReport(updated);
    } catch (err) {
      setLinkError(err.message || 'Unable to update relationship status.');
    } finally {
      setLinkBusyId(null);
    }
  };

  const handleWithdraw = async () => {
    setWithdrawBusy(true);
    setLifecycleError('');
    try {
      await api.withdrawReport(id, { reason: withdrawReason });
      navigate('/profile', { replace: true });
    } catch (err) {
      setLifecycleError(err.message || 'Unable to withdraw this report.');
      setWithdrawBusy(false);
    }
  };

  const handleModerateHide = async () => {
    setModerateBusy(true);
    setLifecycleError('');
    try {
      await api.moderateReport(id, { action: 'hide', reason: moderateReason });
      navigate('/', { replace: true });
    } catch (err) {
      setLifecycleError(err.message || 'Unable to hide this report.');
      setModerateBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[920px] space-y-5 p-4 md:p-6">
        <div className="h-72 animate-pulse rounded-2xl border border-white/[0.06] bg-[#161c26]" />
        <div className="h-40 animate-pulse rounded-2xl border border-white/[0.06] bg-[#161c26]" />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="mx-auto max-w-[920px] p-4 md:p-6">
        <Link
          to="/"
          className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-white"
        >
          <ArrowLeft size={16} />
          Back to Explore
        </Link>
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error || 'Report not found'}
        </div>
      </div>
    );
  }

  const statusMeta = getStatusMeta(report.status);
  const allMedia = report.media || [];
  const events = report.events || [];
  const initialEventId = events.find(ev => ev.event_type === 'reported')?.id;
  const primaryMedia = initialEventId
    ? allMedia.filter(m => !m.event_id || m.event_id === initialEventId)
    : allMedia;
  const heroPhotos = primaryMedia.length ? primaryMedia : allMedia;
  const observations = report.observations || {
    seen_too: 0,
    still_there: 0,
    appears_fixed: 0,
    total: 0,
    positive_percent: 0,
  };
  const myObservation = report.my_observation;
  const relatedReports = report.related_reports || [];
  const confirmedEarlierRecurrences = relatedReports.filter(
    link =>
      link.direction === 'earlier' &&
      link.relation_type === 'recurrence' &&
      link.review_status === 'confirmed'
  );
  const rule = report.resolution_rule || { min_confirmations: 2, min_percent: 60 };

  const openLightbox = (items, startIndex = 0) => {
    setLightboxState({
      photos: items.map(item => ({
        url: item.image_url,
        caption: item.caption || report.title,
        timestamp: item.created_at,
      })),
      index: startIndex,
    });
  };

  return (
    <div className="mx-auto max-w-[920px] space-y-6 p-4 md:p-6">
      <Link
        to="/"
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-400 transition hover:text-white"
      >
        <ArrowLeft size={16} />
        Back to Explore
      </Link>

      {/* 1. Main issue photograph */}
      <section
        aria-label="Issue photographs"
        className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#161c26]"
      >
        {heroPhotos.length > 0 ? (
          <div className="space-y-1 bg-[#0d1117]">
            <button
              type="button"
              onClick={() => openLightbox(heroPhotos, 0)}
              className="group relative block w-full overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e79f43]"
            >
              <SafeImage
                src={heroPhotos[0].image_url}
                alt={report.title}
                loading="eager"
                className="max-h-[420px] w-full object-cover transition duration-200 group-hover:scale-[1.01]"
                fallbackClassName="h-56 w-full"
              />
              <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0d1117]/80 px-2.5 py-1 text-xs font-medium text-slate-200 backdrop-blur">
                <ZoomIn size={13} />
                Open photo
              </span>
            </button>
            {heroPhotos.length > 1 && (
              <div className="grid grid-cols-4 gap-1">
                {heroPhotos.slice(1).map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => openLightbox(heroPhotos, idx + 1)}
                    className="overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e79f43]"
                  >
                    <SafeImage
                      src={m.image_url}
                      alt={`${report.title} additional view`}
                      className="h-24 w-full object-cover transition hover:opacity-90"
                      fallbackClassName="h-24 w-full"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="grid h-44 place-items-center bg-[#10151d] text-xs text-slate-500">
            No photographs attached to this report
          </div>
        )}
      </section>

      {/* 2. Issue title, category and current community status */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${statusMeta.badgeClass}`}
          >
            <span className={`h-2 w-2 rounded-full ${statusMeta.dotClass}`} />
            {statusMeta.label}
          </span>

          {report.is_recurring && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/35 bg-violet-500/15 px-3 py-1 text-xs font-medium text-violet-300">
              <span className="h-2 w-2 rounded-full bg-violet-400" />
              Confirmed recurring issue
            </span>
          )}

          <span className="rounded-full border border-white/10 bg-[#161c26] px-3 py-1 text-xs font-medium text-slate-200">
            {report.category}
          </span>

          {Boolean(report.is_demo) && (
            <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300">
              Demo sample
            </span>
          )}
        </div>

        <h1 className="text-2xl font-semibold tracking-tight text-slate-100 md:text-3xl">
          {report.title}
        </h1>

        <p className="whitespace-pre-line text-sm leading-7 text-slate-300 md:text-base">
          {report.description}
        </p>

        {confirmedEarlierRecurrences.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3.5 py-3 text-xs text-violet-200">
            <GitBranch size={15} className="mt-0.5 shrink-0 text-violet-300" />
            <span>
              This issue has a confirmed recurrence linked to earlier nearby report(s):{' '}
              {confirmedEarlierRecurrences.map((link, idx) => (
                <span key={link.link_id}>
                  {idx > 0 ? ', ' : ''}
                  <Link
                    to={`/reports/${link.id}`}
                    className="font-semibold underline decoration-violet-400/60 hover:text-white"
                  >
                    #{link.id} ({link.title})
                  </Link>
                </span>
              ))}
              . Previous report history and resolution records remain preserved separately.
            </span>
          </div>
        )}

        <div className="flex items-start gap-2 rounded-xl border border-white/[0.06] bg-[#161c26]/70 px-3.5 py-2.5 text-xs text-slate-400">
          <Info size={14} className="mt-0.5 shrink-0 text-slate-500" />
          <span>
            Status reflects community observations on CivicTrace and is not official government or municipal verification.
          </span>
        </div>
      </section>

      {/* 3. Location */}
      <section
        aria-label="Issue location"
        className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#161c26]"
      >
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-100">Location</h2>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <MapPin size={14} className="text-[#e79f43]" />
            {formatCoordinates(report.latitude, report.longitude, 5)}
          </span>
        </div>
        <div className="h-56 sm:h-64">
          <ReportMap
            reports={[report]}
            center={[Number(report.latitude), Number(report.longitude)]}
            zoom={15}
            cluster={false}
            showControls={true}
            controlsClassName="right-2.5 top-2.5"
          />
        </div>
      </section>

      {/* 4. Community observation section */}
      <section
        aria-label="Community observations"
        className="rounded-2xl border border-white/[0.08] bg-[#161c26] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Have you visited this location recently?
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              One active status observation per citizen; updating your choice adjusts the unique user counts. Community-confirmed fixed requires at least {rule.min_confirmations} independent confirmations and {rule.min_percent}% positive observations.
            </p>
          </div>

          {myObservation && (
            <span className="rounded-lg border border-[#e79f43]/30 bg-[#e79f43]/10 px-2.5 py-1 text-xs text-[#f3b562]">
              Your response:{' '}
              <strong>
                {STANCE_ACTIONS.find(a => a.key === myObservation.type)?.label || myObservation.type}
              </strong>{' '}
              · {formatRelativeTime(myObservation.updated_at || myObservation.created_at)}
            </span>
          )}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-white/[0.06] bg-[#0f141c] p-3 text-center">
          <div>
            <div className="text-lg font-semibold text-slate-100">{observations.seen_too}</div>
            <div className="text-[11px] text-slate-400">Saw it too</div>
          </div>
          <div className="border-x border-white/[0.06]">
            <div className="text-lg font-semibold text-slate-100">{observations.still_there}</div>
            <div className="text-[11px] text-slate-400">Still there</div>
          </div>
          <div>
            <div className="text-lg font-semibold text-slate-100">{observations.appears_fixed}</div>
            <div className="text-[11px] text-slate-400">Appears fixed</div>
          </div>
        </div>

        {obsError && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {obsError}
          </div>
        )}

        {obsNotice && (
          <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
            {obsNotice}
          </div>
        )}

        {!user ? (
          <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#0f141c] p-4 sm:flex-row sm:items-center">
            <p className="text-xs text-slate-300">
              Sign in with your citizen account to record an observation or upload a recent photo update.
            </p>
            <Link
              to="/login"
              className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#e79f43] px-4 py-2 text-xs font-semibold text-[#0d1117] transition hover:bg-[#f0ae59]"
            >
              <LogIn size={14} />
              Sign in to contribute
            </Link>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            <div className="grid gap-2.5 sm:grid-cols-3">
              {STANCE_ACTIONS.map(action => {
                const Icon = action.icon;
                const isSelected = myObservation?.type === action.key;
                const isBusy = submittingAction === action.key;

                return (
                  <button
                    key={action.key}
                    type="button"
                    disabled={Boolean(submittingAction)}
                    onClick={() => handleStanceAction(action.key)}
                    aria-pressed={isSelected}
                    className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition disabled:opacity-60 ${
                      isSelected
                        ? action.activeClass
                        : `border-white/[0.08] bg-[#0f141c] text-slate-200 ${action.accentClass}`
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 text-sm font-semibold">
                      <Icon size={16} />
                      {isBusy ? 'Saving…' : action.label}
                    </span>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                      {action.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {['seen_too', 'appears_fixed', 'still_there'].includes(myObservation?.type) && (
              <div className="flex flex-col gap-2 rounded-xl border border-red-500/20 bg-red-500/[0.04] p-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-slate-400">
                  Retracting removes your active observation from the current community counts. Its history remains available on this report.
                </p>
                <button
                  type="button"
                  disabled={Boolean(submittingAction)}
                  onClick={handleRetractObservation}
                  className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-300 transition hover:bg-red-500/20 hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submittingAction === 'clear' ? 'Retracting…' : 'Retract my observation'}
                </button>
              </div>
            )}

            <div className="rounded-xl border border-white/[0.08] bg-[#0f141c]">
              <button
                type="button"
                onClick={() => setPhotoFormOpen(prev => !prev)}
                aria-expanded={photoFormOpen}
                className="flex w-full items-center justify-between gap-3 p-3.5 text-left transition hover:bg-white/[0.03]"
              >
                <div>
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-200">
                    <Camera size={16} className="text-[#e79f43]" />
                    Add an update with a photo.
                  </span>
                  <p className="mt-1 text-xs text-slate-400">
                    Uploads 1–5 recent photographs and an optional note as a new chronological timeline entry.
                  </p>
                </div>
                <span className="shrink-0 text-xs font-medium text-[#e79f43]">
                  {photoFormOpen ? 'Close' : 'Add photo'}
                </span>
              </button>

              {photoFormOpen && (
                <form
                  onSubmit={handlePhotoSubmit}
                  className="space-y-3 border-t border-white/[0.06] p-4"
                >
                  <label className="grid cursor-pointer place-items-center rounded-xl border border-dashed border-white/20 bg-[#161c26]/60 p-5 text-slate-400 transition hover:border-[#e79f43]/60 hover:text-slate-200">
                    <Upload size={20} className="text-[#e79f43]" />
                    <span className="mt-1.5 text-xs font-medium">
                      Select 1–5 JPEG, PNG, or WebP photos (max 5 MB each)
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="hidden"
                      onChange={handlePhotoFiles}
                    />
                  </label>

                  {photoFileError && (
                    <p role="alert" className="text-xs text-amber-300">
                      {photoFileError}
                    </p>
                  )}

                  {photoPreviews.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                      {photoPreviews.map((item, idx) => (
                        <div key={item.url} className="relative">
                          <img
                            src={item.url}
                            alt={`Update preview ${idx + 1}`}
                            className="h-20 w-full rounded-lg object-cover ring-1 ring-white/10"
                          />
                          <button
                            type="button"
                            onClick={() => removePhotoFile(idx)}
                            aria-label={`Remove photo ${idx + 1}`}
                            className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-[#0d1117]/85 text-slate-200 hover:bg-red-500"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <label className="block text-xs font-medium text-slate-300">
                    Optional observation note
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={photoNote}
                      onChange={e => setPhotoNote(e.target.value)}
                      placeholder="Describe what changed or what you see now…"
                      className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#161c26] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none focus:border-[#e79f43]"
                    />
                  </label>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPhotoFormOpen(false)}
                      className="rounded-xl px-3.5 py-2 text-xs font-medium text-slate-400 hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!photoFiles.length || submittingAction === 'photo_update'}
                      className="rounded-xl bg-[#e79f43] px-4 py-2 text-xs font-semibold text-[#0d1117] transition hover:bg-[#f0ae59] disabled:opacity-40"
                    >
                      {submittingAction === 'photo_update' ? 'Uploading…' : 'Post photo update'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Related reports / Previous reports nearby */}
      <section
        aria-label="Related reports"
        className="rounded-2xl border border-white/[0.08] bg-[#161c26] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Related reports</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Nearby same-category reports within 50 m. Suggested matches require review and are never merged automatically.
            </p>
          </div>
          <span className="text-xs text-slate-400">
            {relatedReports.length} {relatedReports.length === 1 ? 'link' : 'links'}
          </span>
        </div>

        {linkError && (
          <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
            {linkError}
          </div>
        )}

        {relatedReports.length === 0 ? (
          <p className="mt-4 rounded-xl border border-white/[0.06] bg-[#0f141c] p-4 text-xs text-slate-400">
            No nearby same-category reports linked to this location yet.
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {relatedReports.map(link => {
              const relatedStatus = getStatusMeta(link.status);
              const isConfirmed = link.review_status === 'confirmed';
              const isBusy = linkBusyId === link.link_id;

              return (
                <div
                  key={link.link_id}
                  className="rounded-xl border border-white/[0.07] bg-[#0f141c] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          link.relation_type === 'recurrence' && isConfirmed
                            ? 'border-violet-500/35 bg-violet-500/15 text-violet-300'
                            : isConfirmed
                              ? 'border-sky-500/30 bg-sky-500/15 text-sky-300'
                              : 'border-white/15 bg-white/[0.06] text-slate-300'
                        }`}
                      >
                        <GitBranch size={11} />
                        {relationLabel(link)}
                      </span>
                      <span className="text-xs text-slate-400">
                        {formatDistance(link.distance_m)} away
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${relatedStatus.badgeClass}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${relatedStatus.dotClass}`} />
                        {relatedStatus.shortLabel}
                      </span>
                      {link.archived_at && (
                        <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-slate-300">
                          Archived
                        </span>
                      )}
                    </div>

                    <span className="text-xs text-slate-500">
                      {new Date(link.created_at).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <Link
                      to={`/reports/${link.id}`}
                      className="text-sm font-medium text-slate-100 underline decoration-white/20 hover:text-[#e79f43]"
                    >
                      #{link.id} · {link.title}
                    </Link>

                    {link.review_status === 'suggested' && user && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleLinkReview(link.link_id, 'confirmed', 'recurrence')}
                          className="inline-flex items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/15 px-2.5 py-1 text-[11px] font-medium text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-50"
                        >
                          <Check size={12} />
                          Confirm recurrence
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleLinkReview(link.link_id, 'confirmed', 'duplicate')}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
                        >
                          Confirm duplicate
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleLinkReview(link.link_id, 'rejected')}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-400 transition hover:bg-red-500/15 hover:text-red-300 disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Issue history */}
      <section aria-label="Issue history">
        <button
          type="button"
          aria-expanded={historyOpen}
          aria-controls="report-issue-history"
          onClick={() => setHistoryOpen(open => !open)}
          className="inline-flex min-h-10 items-center rounded-xl border border-white/10 bg-[#161c26] px-3.5 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e79f43]"
        >
          {historyOpen ? 'Hide' : 'View'} Issue History ({events.length})
        </button>

        {historyOpen && (
          <div
            id="report-issue-history"
            className="mt-3 rounded-2xl border border-white/[0.08] bg-[#161c26] p-4 sm:p-5"
          >
            {events.length > 0 ? (
              <div className="space-y-4">
                {events.map((event, idx) => {
                  const eventMeta = getStatusMeta(event.event_type);
                  const eventMedia = event.media || [];
                  return (
                    <div key={event.id} className="relative flex gap-3">
                      {idx < events.length - 1 && (
                        <span className="absolute left-[5px] top-4 h-[calc(100%+6px)] w-px bg-white/10" />
                      )}
                      <span
                        className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ring-4 ring-[#161c26] ${
                          event.event_type === 'note' ? 'bg-slate-400' : eventMeta.dotClass
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-sm font-medium text-slate-200">
                            {formatEventLabel(event.event_type)}
                          </p>
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                            <Clock size={11} />
                            {new Date(event.created_at).toLocaleString()}
                          </span>
                        </div>

                        {event.note && event.note !== 'Report submitted' && (
                          <p className="mt-1 text-xs text-slate-400">{event.note}</p>
                        )}

                        {event.actor_name && (
                          <p className="mt-1 text-[11px] text-slate-500">By {event.actor_name}</p>
                        )}

                        {event.event_type !== 'reported' && eventMedia.length > 0 && (
                          <div className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-4">
                            {eventMedia.map((m, mIdx) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() =>
                                  openLightbox(
                                    eventMedia.map(item => ({
                                      ...item,
                                      caption: event.note || formatEventLabel(event.event_type),
                                    })),
                                    mIdx
                                  )
                                }
                                className="overflow-hidden rounded-lg ring-1 ring-white/10 transition hover:ring-[#e79f43]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e79f43]"
                              >
                                <SafeImage
                                  src={m.image_url}
                                  alt="Community update photograph"
                                  className="h-20 w-full object-cover"
                                  fallbackClassName="h-20 w-full"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-slate-400">No issue history is available yet.</p>
            )}
          </div>
        )}
      </section>

      {/* 6. Additional report information & lifecycle controls */}
      <section
        aria-label="Additional report information"
        className="rounded-2xl border border-white/[0.06] bg-[#121720] p-5"
      >
        <h2 className="text-sm font-semibold text-slate-300">Additional report information</h2>
        <dl className="mt-3 grid gap-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-slate-500">Report ID</dt>
            <dd className="mt-1 font-medium text-slate-300">#{report.id}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Reported</dt>
            <dd className="mt-1 font-medium text-slate-300">
              {new Date(report.created_at).toLocaleDateString()}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Latest update</dt>
            <dd className="mt-1 font-medium text-slate-300">
              {formatRelativeTime(report.updated_at || report.created_at)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Reported by</dt>
            <dd className="mt-1 font-medium text-slate-300">{report.reporter_name}</dd>
          </div>
        </dl>

        {report.confirmed_fixed_at && (
          <p className="mt-3 text-xs text-emerald-300">
            Community-confirmed fixed on {new Date(report.confirmed_fixed_at).toLocaleString()}
          </p>
        )}

        {(report.is_owner || user?.role === 'admin') && (
          <div className="mt-5 space-y-3 border-t border-white/[0.06] pt-4">
            {lifecycleError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                {lifecycleError}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {report.is_owner && (
                <button
                  type="button"
                  onClick={() => {
                    setWithdrawConfirmOpen(prev => !prev);
                    setModerateOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-300 transition hover:bg-red-500/20"
                >
                  <Trash2 size={14} />
                  Withdraw my report
                </button>
              )}

              {user?.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => {
                    setModerateOpen(prev => !prev);
                    setWithdrawConfirmOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20"
                >
                  <ShieldAlert size={14} />
                  Moderate report
                </button>
              )}
            </div>

            {withdrawConfirmOpen && report.is_owner && (
              <div className="space-y-3 rounded-xl border border-red-500/30 bg-[#0f141c] p-4">
                <p className="text-xs text-slate-300">
                  Withdrawing removes this report from the public map and listings while preserving audit history. Are you sure?
                </p>
                <input
                  type="text"
                  maxLength={255}
                  value={withdrawReason}
                  onChange={e => setWithdrawReason(e.target.value)}
                  placeholder="Optional reason (e.g., submitted at wrong location)"
                  className="w-full rounded-xl border border-white/10 bg-[#161c26] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-red-400"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setWithdrawConfirmOpen(false)}
                    className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={withdrawBusy}
                    onClick={handleWithdraw}
                    className="rounded-lg bg-red-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-60"
                  >
                    {withdrawBusy ? 'Withdrawing…' : 'Confirm withdrawal'}
                  </button>
                </div>
              </div>
            )}

            {moderateOpen && user?.role === 'admin' && (
              <div className="space-y-3 rounded-xl border border-amber-500/30 bg-[#0f141c] p-4">
                <p className="text-xs text-slate-300">
                  Hide spam, fake, duplicate, or inappropriate reports from all public listings.
                </p>
                <select
                  value={moderateReason}
                  onChange={e => setModerateReason(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#161c26] px-3 py-2 text-xs text-slate-100 outline-none"
                >
                  <option value="spam">Spam or automated junk</option>
                  <option value="fake">Fabricated or misleading report</option>
                  <option value="duplicate">Confirmed duplicate clutter</option>
                  <option value="inappropriate">Inappropriate or abusive content</option>
                </select>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModerateOpen(false)}
                    className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={moderateBusy}
                    onClick={handleModerateHide}
                    className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-[#0d1117] hover:bg-amber-400 disabled:opacity-60"
                  >
                    {moderateBusy ? 'Hiding…' : 'Hide report'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {lightboxState && (
        <PhotoLightbox
          photos={lightboxState.photos}
          index={lightboxState.index}
          onIndexChange={nextIndex =>
            setLightboxState(prev => (prev ? { ...prev, index: nextIndex } : null))
          }
          onClose={() => setLightboxState(null)}
        />
      )}
    </div>
  );
}

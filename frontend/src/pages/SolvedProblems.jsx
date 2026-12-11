import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  MapPin,
  Calendar,
  Users,
  Info,
  Search,
  ArrowRight,
  GitBranch,
} from 'lucide-react';
import SafeImage from '../components/SafeImage';
import PhotoLightbox from '../components/PhotoLightbox';
import { api } from '../services/api';
import { CATEGORIES, formatCoordinates } from '../utils/reports';

export default function SolvedProblems() {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [lightboxState, setLightboxState] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .solvedReports({ limit: 50 })
      .then(d => {
        if (!cancelled) {
          setReports(d.reports || []);
          setError('');
        }
      })
      .catch(e => {
        if (!cancelled) setError(e.message || 'Unable to load solved problems.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = reports.filter(report => {
    if (category !== 'All' && report.category !== category) return false;
    const q = search.trim().toLowerCase();
    if (q) {
      const hay = `${report.title} ${report.description} ${report.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="mx-auto max-w-[1040px] space-y-5 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Solved problems
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Issues confirmed by multiple independent citizens as appearing fixed.
          </p>
        </div>

        <label className="relative w-full sm:w-64">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search solved issues…"
            className="h-10 w-full rounded-xl border border-white/[0.08] bg-[#161c26] pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 outline-none focus:border-[#e79f43]/70"
          />
        </label>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.07] px-3.5 py-2.5 text-xs text-emerald-200/90">
        <Info size={14} className="mt-0.5 shrink-0 text-emerald-400" />
        <span>
          Community confirmation reflects independent citizen observations on site and is not official government or municipal verification. If an issue reappears later, it stays preserved here while any new report is tracked separately.
        </span>
      </div>

      <div className="dark-scroll flex gap-1.5 overflow-x-auto pb-1">
        {CATEGORIES.map(cat => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              category === cat
                ? 'bg-slate-100 text-[#0d1117]'
                : 'bg-[#161c26] text-slate-400 hover:bg-[#1c2330] hover:text-slate-200'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(n => (
            <div
              key={n}
              className="h-36 animate-pulse rounded-2xl border border-white/[0.06] bg-[#161c26]"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#161c26]/50 p-10 text-center">
          <CheckCircle2 size={24} className="mx-auto text-slate-500" />
          <p className="mt-2.5 text-sm font-medium text-slate-200">
            No community-confirmed solved reports yet
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Reports appear here once enough independent citizens observe that an issue appears fixed.
          </p>
          <Link
            to="/"
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#e79f43] px-4 py-2 text-xs font-semibold text-[#0d1117]"
          >
            Explore active issues
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(report => {
            const media = report.media || [];
            const confirmCount = Number(report.confirmed_fixed_count || 0);
            const recurrenceCount = Number(report.subsequent_recurrence_count || 0);

            return (
              <article
                key={report.id}
                className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#161c26] p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      Community-confirmed fixed
                    </span>
                    <span className="rounded-full border border-white/10 bg-[#0f141c] px-2.5 py-0.5 text-xs font-medium text-slate-300">
                      {report.category}
                    </span>
                    {recurrenceCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/30 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
                        <GitBranch size={11} />
                        Later recurrence reported
                      </span>
                    )}
                  </div>

                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                    <Users size={13} />
                    {confirmCount} {confirmCount === 1 ? 'citizen' : 'citizens'} confirmed fixed
                  </span>
                </div>

                <h2 className="mt-3 text-lg font-semibold text-slate-100">
                  <Link
                    to={`/reports/${report.id}`}
                    className="transition hover:text-[#e79f43]"
                  >
                    {report.title}
                  </Link>
                </h2>

                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin size={13} className="text-slate-500" />
                    {formatCoordinates(report.latitude, report.longitude)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar size={13} className="text-slate-500" />
                    Reported {new Date(report.created_at).toLocaleDateString()}
                  </span>
                  {report.confirmed_fixed_at && (
                    <span className="inline-flex items-center gap-1.5 text-emerald-300/90">
                      <CheckCircle2 size={13} />
                      Confirmed fixed {new Date(report.confirmed_fixed_at).toLocaleDateString()}
                    </span>
                  )}
                </div>

                {media.length > 0 && (
                  <div className="mt-3.5 grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {media.slice(0, 5).map((m, idx) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          setLightboxState({
                            photos: media.map(item => ({
                              url: item.image_url,
                              caption: report.title,
                              timestamp: item.created_at,
                            })),
                            index: idx,
                          })
                        }
                        className="overflow-hidden rounded-xl ring-1 ring-white/10 transition hover:ring-[#e79f43]/60"
                      >
                        <SafeImage
                          src={m.image_url}
                          alt={`${report.title} photo ${idx + 1}`}
                          className="h-20 w-full object-cover"
                          fallbackClassName="h-20 w-full"
                        />
                      </button>
                    ))}
                  </div>
                )}

                <div className="mt-4 flex justify-end border-t border-white/[0.06] pt-3">
                  <Link
                    to={`/reports/${report.id}`}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#e79f43] hover:text-[#f3b562]"
                  >
                    View full issue history
                    <ArrowRight size={14} />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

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

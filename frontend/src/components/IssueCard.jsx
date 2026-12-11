import { Link } from 'react-router-dom';
import { MapPin, Clock, MessageSquare, Crosshair } from 'lucide-react';
import SafeImage from './SafeImage';
import {
  formatCoordinates,
  formatRelativeTime,
  getStatusMeta,
} from '../utils/reports';

export default function IssueCard({
  report,
  active = false,
  onHover,
  onFocusMap,
}) {
  const isWithdrawn = Boolean(report.withdrawn_at);
  const hasStatus = Boolean(report.status || report.is_recurring);
  const statusMeta = hasStatus ? getStatusMeta(report) : null;
  const updatedAt = report.updated_at || report.created_at;

  const observationCount = Array.isArray(report.events)
    ? report.events.length
    : Number.isFinite(Number(report.observation_count))
      ? Number(report.observation_count)
      : null;

  const linkedCount = Number.isFinite(Number(report.linked_reports_count))
    ? Number(report.linked_reports_count)
    : null;

  const content = (
    <div className="flex gap-3 p-3">
      {report.image_url && (
        <SafeImage
          src={report.image_url}
          alt={report.title}
          className="h-20 w-20 shrink-0 rounded-lg bg-[#0d1117] object-cover ring-1 ring-white/[0.06]"
          fallbackClassName="h-20 w-20 shrink-0 rounded-lg ring-1 ring-white/[0.06]"
        />
      )}

      <div className="min-w-0 flex-1">
        {(isWithdrawn || statusMeta || Boolean(report.is_demo)) && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {isWithdrawn ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-slate-300">
                  Withdrawn
                </span>
              ) : (
                statusMeta && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
                    {statusMeta.label}
                  </span>
                )
              )}
              {Boolean(report.is_demo) && (
                <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                  Demo
                </span>
              )}
            </div>
          </div>
        )}

        <h3 className="mt-1.5 line-clamp-1 text-sm font-semibold text-slate-100 group-hover:text-white">
          {report.title}
        </h3>

        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
          <span className="font-medium text-slate-300">{report.category}</span>
          <span className="inline-flex items-center gap-1">
            <MapPin size={12} className="text-slate-500" />
            {formatCoordinates(report.latitude, report.longitude)}
          </span>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Clock size={11} className="text-slate-500" />
            Updated {formatRelativeTime(updatedAt)}
          </span>

          {(observationCount !== null || linkedCount !== null) && (
            <span className="inline-flex items-center gap-2 text-slate-400">
              {observationCount !== null && (
                <span className="inline-flex items-center gap-1">
                  <MessageSquare size={11} className="text-slate-500" />
                  {observationCount}
                </span>
              )}
              {linkedCount !== null && linkedCount > 0 && <span>{linkedCount} linked</span>}
            </span>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <article
      onMouseEnter={() => onHover?.(report.id)}
      onMouseLeave={() => onHover?.(null)}
      className={`group relative rounded-xl border transition ${
        isWithdrawn
          ? 'border-white/[0.05] bg-[#131820] opacity-75'
          : active
            ? 'border-[#e79f43]/60 bg-[#1d2533]'
            : 'border-white/[0.07] bg-[#161c26] hover:border-white/15 hover:bg-[#1a212d]'
      }`}
    >
      {isWithdrawn ? (
        content
      ) : (
        <Link
          to={`/reports/${report.id}`}
          className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e79f43]"
        >
          {content}
        </Link>
      )}

      {onFocusMap && !isWithdrawn && (
        <button
          type="button"
          onClick={e => {
            e.preventDefault();
            e.stopPropagation();
            onFocusMap(report);
          }}
          title="Locate on map"
          aria-label={`Locate ${report.title} on map`}
          className="absolute right-2.5 top-2.5 grid h-7 w-7 place-items-center rounded-lg text-slate-400 opacity-80 transition hover:bg-white/10 hover:text-white md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100"
        >
          <Crosshair size={14} />
        </button>
      )}
    </article>
  );
}

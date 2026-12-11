import { useEffect } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import SafeImage from './SafeImage';

export default function PhotoLightbox({ photos = [], index = 0, onIndexChange, onClose }) {
  const hasMultiple = photos.length > 1;
  const current = photos[index] || null;

  useEffect(() => {
    if (!current) return undefined;

    const handleKeyDown = e => {
      if (e.key === 'Escape') {
        onClose();
      } else if (hasMultiple && e.key === 'ArrowLeft') {
        onIndexChange((index - 1 + photos.length) % photos.length);
      } else if (hasMultiple && e.key === 'ArrowRight') {
        onIndexChange((index + 1) % photos.length);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [current, hasMultiple, index, photos.length, onIndexChange, onClose]);

  if (!current) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photograph preview"
      onClick={onClose}
      className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="relative flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0f141c] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-100">
              {current.caption || 'Issue photograph'}
            </p>
            {current.timestamp && (
              <p className="text-xs text-slate-400">
                {new Date(current.timestamp).toLocaleString()}
              </p>
            )}
          </div>
          <div className="flex items-center gap-3">
            {hasMultiple && (
              <span className="text-xs text-slate-400">
                {index + 1} / {photos.length}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-[#161c26] text-slate-200 transition hover:bg-white/10"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="relative flex min-h-[280px] flex-1 items-center justify-center bg-[#090c10] p-2 sm:p-4">
          <SafeImage
            src={current.url}
            alt={current.caption || 'Issue photograph preview'}
            loading="eager"
            className="max-h-[72dvh] max-w-full rounded-lg object-contain"
            fallbackClassName="h-64 w-full rounded-lg"
          />

          {hasMultiple && (
            <>
              <button
                type="button"
                onClick={() => onIndexChange((index - 1 + photos.length) % photos.length)}
                aria-label="Previous photograph"
                className="absolute left-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-[#0f141c]/90 text-slate-100 shadow-lg transition hover:bg-[#161c26]"
              >
                <ChevronLeft size={20} />
              </button>
              <button
                type="button"
                onClick={() => onIndexChange((index + 1) % photos.length)}
                aria-label="Next photograph"
                className="absolute right-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-[#0f141c]/90 text-slate-100 shadow-lg transition hover:bg-[#161c26]"
              >
                <ChevronRight size={20} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

import { useRef, useState } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';

const SNAP_HEIGHTS = {
  peek: 76,
  half: 46, // dvh percentage
  full: 82, // dvh percentage
};

export default function BottomSheet({
  snap,
  onSnapChange,
  summaryText,
  children,
}) {
  const dragStateRef = useRef({ active: false, startY: 0, deltaY: 0 });
  const [dragOffset, setDragOffset] = useState(0);

  const cycleSnap = () => {
    if (snap === 'peek') onSnapChange('half');
    else if (snap === 'half') onSnapChange('full');
    else onSnapChange('peek');
  };

  const handlePointerDown = e => {
    dragStateRef.current = { active: true, startY: e.clientY, deltaY: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = e => {
    if (!dragStateRef.current.active) return;
    const delta = e.clientY - dragStateRef.current.startY;
    dragStateRef.current.deltaY = delta;
    setDragOffset(Math.max(-140, Math.min(140, delta)));
  };

  const handlePointerUp = () => {
    if (!dragStateRef.current.active) return;
    const delta = dragStateRef.current.deltaY;
    dragStateRef.current.active = false;
    setDragOffset(0);

    if (Math.abs(delta) < 12) {
      cycleSnap();
      return;
    }

    if (delta < -36) {
      onSnapChange(snap === 'peek' ? 'half' : 'full');
    } else if (delta > 36) {
      onSnapChange(snap === 'full' ? 'half' : 'peek');
    }
  };

  const baseHeight =
    snap === 'peek'
      ? `${SNAP_HEIGHTS.peek}px`
      : `${SNAP_HEIGHTS[snap]}dvh`;

  return (
    <section
      aria-label="Nearby civic issues"
      style={{
        height: dragOffset
          ? `calc(${baseHeight} - ${dragOffset}px)`
          : baseHeight,
      }}
      className={`absolute inset-x-0 bottom-0 z-[700] flex flex-col rounded-t-2xl border-t border-white/10 bg-[#0f141c]/96 shadow-[0_-12px_36px_rgba(0,0,0,0.55)] backdrop-blur-md md:hidden ${
        dragOffset === 0 ? 'transition-[height] duration-200 ease-out' : ''
      }`}
    >
      {/* Drag handle & summary bar */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        aria-expanded={snap !== 'peek'}
        className="flex w-full shrink-0 touch-none flex-col items-center px-4 pb-3 pt-2.5 text-left"
      >
        <span className="mb-2 h-1 w-10 rounded-full bg-white/25" />
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-sm font-semibold text-slate-100">
            {summaryText}
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
            {snap === 'full' ? (
              <>
                Collapse <ChevronDown size={15} />
              </>
            ) : (
              <>
                {snap === 'peek' ? 'Browse list' : 'Expand'} <ChevronUp size={15} />
              </>
            )}
          </span>
        </div>
      </button>

      {/* Scrollable sheet content */}
      {snap !== 'peek' && (
        <div className="dark-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4">
          {children}
        </div>
      )}
    </section>
  );
}

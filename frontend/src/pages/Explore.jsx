import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  SlidersHorizontal,
  X,
  Compass,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import ReportMap from '../components/ReportMap';
import IssueCard from '../components/IssueCard';
import BottomSheet from '../components/BottomSheet';
import { api } from '../services/api';
import {
  CATEGORIES,
  STATUS_FILTERS,
  STATUS_META,
  normalizeStatus,
} from '../utils/reports';

const MIN_PANEL_WIDTH = 300;
const MAX_PANEL_WIDTH = 480;
const DEFAULT_PANEL_WIDTH = 340;

function mergeMapAndListReports(mapRows, listRows) {
  const detailsById = new Map(listRows.map(item => [item.id, item]));
  const merged = [];
  const seen = new Set();

  for (const marker of mapRows) {
    const detail = detailsById.get(marker.id);
    merged.push(detail ? { ...marker, ...detail } : marker);
    seen.add(marker.id);
  }

  for (const item of listRows) {
    if (!seen.has(item.id)) {
      merged.push(item);
    }
  }

  return merged;
}

export default function Explore() {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [onlyVisibleArea, setOnlyVisibleArea] = useState(true);

  const [desktopFiltersOpen, setDesktopFiltersOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [panelWidth, setPanelWidth] = useState(DEFAULT_PANEL_WIDTH);

  const [bounds, setBounds] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [hoveredId, setHoveredId] = useState(null);
  const [focusPoint, setFocusPoint] = useState(null);
  const [sheetSnap, setSheetSnap] = useState('peek');

  const resizeRef = useRef({ dragging: false, startX: 0, startWidth: DEFAULT_PANEL_WIDTH });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;

    async function loadExploreData() {
      setLoading(true);
      setError('');
      try {
        const filters = {
          ...(debouncedSearch ? { search: debouncedSearch } : {}),
          ...(category !== 'All' ? { category } : {}),
        };
        const [mapData, firstPage] = await Promise.all([
          api.mapReports(filters),
          api.reports({ limit: 50, page: 1, ...filters }),
        ]);

        let listRows = firstPage.reports || [];
        const total = Number(firstPage.pagination?.total || listRows.length);

        if (total > 50) {
          const extraPages = Math.min(Math.ceil(total / 50), 4);
          const pagePromises = [];
          for (let page = 2; page <= extraPages; page += 1) {
            pagePromises.push(api.reports({ limit: 50, page, ...filters }));
          }
          const extraResults = await Promise.all(pagePromises);
          for (const res of extraResults) {
            listRows = listRows.concat(res.reports || []);
          }
        }

        if (!cancelled) {
          setReports(mergeMapAndListReports(mapData.reports || [], listRows));
          setError('');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Unable to load civic reports');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadExploreData();
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, category]);

  const handleBoundsChange = useCallback(nextBounds => {
    setBounds(nextBounds);
  }, []);

  const handleResizePointerDown = e => {
    resizeRef.current = {
      dragging: true,
      startX: e.clientX,
      startWidth: panelWidth,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerMove = e => {
    if (!resizeRef.current.dragging) return;
    const nextWidth = resizeRef.current.startWidth + (e.clientX - resizeRef.current.startX);
    setPanelWidth(Math.max(MIN_PANEL_WIDTH, Math.min(MAX_PANEL_WIDTH, nextWidth)));
  };

  const handleResizePointerUp = () => {
    resizeRef.current.dragging = false;
  };

  const filteredReports = useMemo(() => {
    return reports.filter(report => {
      if (category !== 'All' && report.category !== category) {
        return false;
      }

      if (statusFilter !== 'All' && normalizeStatus(report) !== statusFilter) {
        return false;
      }

      return true;
    });
  }, [reports, category, statusFilter]);

  const visibleReports = useMemo(() => {
    if (!onlyVisibleArea || !bounds) return filteredReports;

    return filteredReports.filter(report => {
      const lat = Number(report.latitude);
      const lng = Number(report.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
      return bounds.contains([lat, lng]);
    });
  }, [filteredReports, onlyVisibleArea, bounds]);

  const handleFocusOnMap = report => {
    const lat = Number(report.latitude);
    const lng = Number(report.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setSelectedId(report.id);
    setFocusPoint({ lat, lng, zoom: 16, seq: Date.now() });
    if (sheetSnap === 'full') {
      setSheetSnap('half');
    }
  };

  const handleSelectMarker = report => {
    setSelectedId(report.id);
  };

  const resetFilters = () => {
    setSearch('');
    setCategory('All');
    setStatusFilter('All');
    setOnlyVisibleArea(true);
  };

  const hasActiveFilters =
    search.trim() !== '' || category !== 'All' || statusFilter !== 'All' || !onlyVisibleArea;
  const activeFilterCount =
    (category !== 'All' ? 1 : 0) +
    (statusFilter !== 'All' ? 1 : 0) +
    (!onlyVisibleArea ? 1 : 0);

  const summaryLabel = loading
    ? 'Loading civic reports…'
    : onlyVisibleArea
      ? `${visibleReports.length} ${visibleReports.length === 1 ? 'issue' : 'issues'} in map area`
      : `${visibleReports.length} ${visibleReports.length === 1 ? 'issue' : 'issues'} total`;

  const renderFilterControls = () => (
    <div className="space-y-3 pt-3">
      <div>
        <span className="text-xs font-medium text-slate-400">Category</span>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {CATEGORIES.map(cat => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(cat)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-slate-100 text-[#0d1117]'
                    : 'bg-[#161c26] text-slate-400 hover:bg-[#1c2330] hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span className="text-xs font-medium text-slate-400">Community status</span>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map(item => {
            const active = statusFilter === item.key;
            const meta = item.key === 'All' ? null : STATUS_META[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(item.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-white/25 bg-white/10 text-white'
                    : 'border-white/[0.06] bg-transparent text-slate-400 hover:border-white/15 hover:text-slate-200'
                }`}
              >
                {meta && <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />}
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={onlyVisibleArea}
            onChange={e => setOnlyVisibleArea(e.target.checked)}
            className="h-4 w-4 rounded border-white/20 bg-[#161c26] accent-[#e79f43]"
          />
          Only show issues in map area
        </label>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-medium text-[#e79f43] hover:text-[#f3b562]"
          >
            Reset
          </button>
        )}
      </div>
    </div>
  );

  const renderIssueFeed = () => {
    if (error) {
      return (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      );
    }

    if (loading) {
      return (
        <div className="space-y-3">
          {[1, 2, 3, 4].map(item => (
            <div
              key={item}
              className="h-24 animate-pulse rounded-xl border border-white/[0.06] bg-[#161c26]"
            />
          ))}
        </div>
      );
    }

    if (!visibleReports.length) {
      return (
        <div className="py-8 text-center">
          <Compass size={22} className="mx-auto text-slate-500" />
          <p className="mt-2.5 text-sm font-medium text-slate-200">
            {filteredReports.length > 0 && onlyVisibleArea
              ? 'No matching issues in this map area'
              : 'No civic reports match your filters'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {filteredReports.length > 0 && onlyVisibleArea
              ? 'Pan or zoom out on the map, or view all matching reports.'
              : 'Try clearing a category or status filter.'}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {filteredReports.length > 0 && onlyVisibleArea && (
              <button
                type="button"
                onClick={() => setOnlyVisibleArea(false)}
                className="rounded-lg border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10"
              >
                Show all {filteredReports.length} matching
              </button>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-lg bg-[#e79f43] px-3 py-1.5 text-xs font-semibold text-[#0d1117]"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        {visibleReports.map(report => (
          <IssueCard
            key={report.id}
            report={report}
            active={selectedId === report.id || hoveredId === report.id}
            onHover={setHoveredId}
            onFocusMap={handleFocusOnMap}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-[#0d1117]">
      {/* Desktop Nearby Issues Side Panel (collapsible & resizable) */}
      {!panelCollapsed && (
        <aside
          aria-label="Nearby issues panel"
          style={{ width: `${panelWidth}px` }}
          className="relative hidden h-full shrink-0 flex-col border-r border-white/[0.08] bg-[#0f141c] md:flex"
        >
          <div className="border-b border-white/[0.08] px-4 pb-3.5 pt-4">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-base font-semibold tracking-tight text-slate-100">
                Explore
              </h1>
              <button
                type="button"
                onClick={() => setPanelCollapsed(true)}
                title="Collapse issues panel"
                aria-label="Collapse issues panel"
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"
              >
                <PanelLeftClose size={16} />
              </button>
            </div>

            {/* Search + Collapsible Filter Menu Trigger */}
            <div className="mt-3 flex items-center gap-2">
              <label className="relative flex-1">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                />
                <input
                  type="search"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search title, description, ID, or coordinates…"
                  aria-label="Search civic issues by title, description, ID, or coordinates"
                  className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#161c26] pl-9 pr-8 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition focus:border-[#e79f43]/70"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  >
                    <X size={14} />
                  </button>
                )}
              </label>

              <button
                type="button"
                onClick={() => setDesktopFiltersOpen(prev => !prev)}
                aria-expanded={desktopFiltersOpen}
                aria-label="Toggle filters"
                className={`relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition ${
                  desktopFiltersOpen || activeFilterCount > 0
                    ? 'border-[#e79f43]/50 bg-[#1b222e] text-[#e79f43]'
                    : 'border-white/[0.08] bg-[#161c26] text-slate-300 hover:bg-[#1c2330]'
                }`}
              >
                <SlidersHorizontal size={14} />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <span className="grid h-4 min-w-[16px] place-items-center rounded-full bg-[#e79f43] px-1 text-[10px] font-bold text-[#0d1117]">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            {desktopFiltersOpen && renderFilterControls()}
          </div>

          <div className="flex items-center justify-between px-4 py-2.5 text-xs text-slate-400">
            <span>{summaryLabel}</span>
            {activeFilterCount > 0 && !desktopFiltersOpen && (
              <button
                type="button"
                onClick={resetFilters}
                className="font-medium text-[#e79f43] hover:text-[#f3b562]"
              >
                Reset filters
              </button>
            )}
          </div>

          <div className="dark-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-4">
            {renderIssueFeed()}
          </div>

          {/* Horizontal resize handle */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize issues panel"
            onPointerDown={handleResizePointerDown}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerUp}
            onPointerCancel={handleResizePointerUp}
            className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize transition hover:bg-[#e79f43]/40"
          />
        </aside>
      )}

      {/* Primary Interactive Map */}
      <div className="civic-map-explore relative h-full min-w-0 flex-1">
        <ReportMap
          reports={filteredReports}
          autoFit={true}
          cluster={true}
          selectedId={selectedId}
          hoveredId={hoveredId}
          onSelectReport={handleSelectMarker}
          onBoundsChange={handleBoundsChange}
          focusPoint={focusPoint}
          controlsClassName="right-3 top-[68px] md:bottom-8 md:right-4 md:top-auto"
        />

        {/* Desktop floating expand button when panel is collapsed */}
        {panelCollapsed && (
          <button
            type="button"
            onClick={() => setPanelCollapsed(false)}
            className="pointer-events-auto absolute left-4 top-4 z-[650] hidden items-center gap-2 rounded-xl border border-white/10 bg-[#0f141c]/95 px-3.5 py-2 text-xs font-semibold text-slate-100 shadow-lg backdrop-blur transition hover:bg-[#161c26] md:inline-flex"
          >
            <PanelLeftOpen size={15} className="text-[#e79f43]" />
            <span>{summaryLabel}</span>
          </button>
        )}

        {/* Mobile floating search & filter bar */}
        <div className="pointer-events-none absolute inset-x-3 top-3 z-[750] md:hidden">
          <div className="pointer-events-auto flex items-center gap-2">
            <label className="relative flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search title, description, ID, or coordinates…"
                aria-label="Search civic issues by title, description, ID, or coordinates"
                className="h-11 w-full rounded-xl border border-white/10 bg-[#0f141c]/95 pl-9 pr-8 text-sm text-slate-100 placeholder:text-slate-400 shadow-lg backdrop-blur-md outline-none focus:border-[#e79f43]/70"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400"
                >
                  <X size={14} />
                </button>
              )}
            </label>

            <button
              type="button"
              onClick={() => setMobileFiltersOpen(prev => !prev)}
              aria-expanded={mobileFiltersOpen}
              aria-label="Toggle filters"
              className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-xl border shadow-lg backdrop-blur-md transition ${
                mobileFiltersOpen || activeFilterCount > 0
                  ? 'border-[#e79f43]/60 bg-[#1b222e]/95 text-[#e79f43]'
                  : 'border-white/10 bg-[#0f141c]/95 text-slate-200'
              }`}
            >
              <SlidersHorizontal size={17} />
              {activeFilterCount > 0 && (
                <span className="absolute -right-1 -top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-[#e79f43] px-1 text-[10px] font-bold text-[#0d1117]">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>

          {mobileFiltersOpen && (
            <div className="pointer-events-auto mt-2 max-h-[60dvh] overflow-y-auto rounded-xl border border-white/10 bg-[#0f141c]/96 px-3.5 pb-3.5 shadow-xl backdrop-blur-md">
              {renderFilterControls()}
            </div>
          )}
        </div>

        {/* Mobile Draggable Bottom Sheet */}
        <BottomSheet
          snap={sheetSnap}
          onSnapChange={setSheetSnap}
          summaryText={summaryLabel}
        >
          {renderIssueFeed()}
        </BottomSheet>
      </div>
    </div>
  );
}

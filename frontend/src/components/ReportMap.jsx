import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { Link } from 'react-router-dom';
import { Plus, Minus, LocateFixed } from 'lucide-react';
import SafeImage from './SafeImage';
import {
  formatCoordinates,
  formatRelativeTime,
  getStatusMeta,
  normalizeStatus,
} from '../utils/reports';

const DEFAULT_CENTER = [12.952, 77.59];
const CLUSTER_CELL_PX = 56;
const STATUS_PRIORITY = { open: 4, recurring: 3, recheck: 2, fixed: 1 };

function createStatusMarkerIcon(statusMeta, { active = false, picker = false } = {}) {
  const size = picker ? 22 : active ? 22 : 16;
  const ring = active
    ? `box-shadow:0 0 0 5px rgba(255,255,255,0.24),0 4px 14px rgba(0,0,0,0.6);`
    : `box-shadow:0 2px 8px rgba(0,0,0,0.55);`;
  const border = picker ? '3px solid #e79f43' : '2.5px solid #0d1117';
  const fill = picker ? '#0d1117' : statusMeta.color;

  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border:${border};border-radius:9999px;background:${fill};${ring}transition:transform 120ms ease;"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2 + 2)],
  });
}

function createClusterIcon(count, dominantStatusKey) {
  const meta = getStatusMeta(dominantStatusKey);
  const size = count >= 25 ? 42 : count >= 10 ? 38 : 34;

  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:#161c26;border:2.5px solid ${meta.color};box-shadow:0 4px 14px rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;color:#f8fafc;font-size:12px;font-weight:700;">${count}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function PickerEvents({ picker, onPick }) {
  useMapEvents({
    click(e) {
      if (picker) {
        onPick?.(e.latlng.lat, e.latlng.lng);
      }
    },
  });
  return null;
}

function ViewportObserver({ onBoundsChange, onZoomChange }) {
  const map = useMapEvents({
    moveend() {
      onBoundsChange?.(map.getBounds());
    },
    zoomend() {
      onZoomChange?.(map.getZoom());
      onBoundsChange?.(map.getBounds());
    },
  });

  useEffect(() => {
    onZoomChange?.(map.getZoom());
    onBoundsChange?.(map.getBounds());
  }, [map, onBoundsChange, onZoomChange]);

  return null;
}

function MapBehaviorController({
  center,
  zoom,
  focusPoint,
  autoFitReports,
  userLocation,
  containerRef,
}) {
  const map = useMap();
  const lastAutoFitKeyRef = useRef('');
  const prevCenterRef = useRef(null);

  useEffect(() => {
    const el = containerRef?.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [containerRef, map]);

  useEffect(() => {
    if (!center) return;
    const key = `${center[0]},${center[1]}`;
    if (prevCenterRef.current === key) return;
    prevCenterRef.current = key;
    if (center[0] !== DEFAULT_CENTER[0] || center[1] !== DEFAULT_CENTER[1]) {
      map.flyTo(center, Math.max(map.getZoom(), zoom || 15), { duration: 0.45 });
    }
  }, [center, zoom, map]);

  useEffect(() => {
    if (!focusPoint || !Number.isFinite(focusPoint.lat) || !Number.isFinite(focusPoint.lng)) {
      return;
    }
    map.flyTo([focusPoint.lat, focusPoint.lng], focusPoint.zoom ?? Math.max(map.getZoom(), 15), {
      duration: 0.5,
    });
  }, [focusPoint, map]);

  useEffect(() => {
    if (!autoFitReports?.length) return;
    const key = autoFitReports.map(report => report.id).join(',');
    if (lastAutoFitKeyRef.current === key) return;

    const coords = autoFitReports
      .map(r => [Number(r.latitude), Number(r.longitude)])
      .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));

    if (!coords.length) return;
    lastAutoFitKeyRef.current = key;
    const bounds = L.latLngBounds(coords);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 14 });
    }
  }, [autoFitReports, map]);

  useEffect(() => {
    if (!userLocation) return;
    map.flyTo([userLocation.lat, userLocation.lng], 15, { duration: 0.6 });
  }, [userLocation, map]);

  return null;
}

function ClusteredMarkers({
  reports,
  zoom,
  cluster,
  selectedId,
  hoveredId,
  onSelectReport,
}) {
  const map = useMap();

  const items = useMemo(() => {
    const valid = reports
      .map(report => ({
        report,
        lat: Number(report.latitude),
        lng: Number(report.longitude),
      }))
      .filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lng));

    if (!cluster || zoom >= 16 || valid.length <= 1) {
      return valid.map(item => ({ type: 'single', ...item }));
    }

    const buckets = new Map();
    for (const item of valid) {
      const pt = map.project([item.lat, item.lng], zoom);
      const cellX = Math.floor(pt.x / CLUSTER_CELL_PX);
      const cellY = Math.floor(pt.y / CLUSTER_CELL_PX);
      const key = `${cellX}:${cellY}`;
      const list = buckets.get(key) || [];
      list.push(item);
      buckets.set(key, list);
    }

    const result = [];
    for (const [key, group] of buckets.entries()) {
      if (group.length === 1) {
        result.push({ type: 'single', ...group[0] });
        continue;
      }

      let latSum = 0;
      let lngSum = 0;
      let dominantStatus = 'open';
      let bestPriority = 0;

      for (const item of group) {
        latSum += item.lat;
        lngSum += item.lng;
        const st = normalizeStatus(item.report);
        const prio = STATUS_PRIORITY[st] || 1;
        if (prio > bestPriority) {
          bestPriority = prio;
          dominantStatus = st;
        }
      }

      result.push({
        type: 'cluster',
        key,
        lat: latSum / group.length,
        lng: lngSum / group.length,
        count: group.length,
        dominantStatus,
        items: group,
      });
    }

    return result;
  }, [reports, zoom, cluster, map]);

  return (
    <>
      {items.map(entry => {
        if (entry.type === 'cluster') {
          return (
            <Marker
              key={`cluster-${entry.key}`}
              position={[entry.lat, entry.lng]}
              icon={createClusterIcon(entry.count, entry.dominantStatus)}
              eventHandlers={{
                click: () => {
                  const bounds = L.latLngBounds(entry.items.map(i => [i.lat, i.lng]));
                  if (bounds.isValid() && !bounds.getNorthEast().equals(bounds.getSouthWest())) {
                    map.fitBounds(bounds, { padding: [56, 56], maxZoom: 17 });
                  } else {
                    map.setView([entry.lat, entry.lng], Math.min(zoom + 2, 17));
                  }
                },
              }}
            />
          );
        }

        const { report, lat, lng } = entry;
        const statusMeta = getStatusMeta(report);
        const isActive = selectedId === report.id || hoveredId === report.id;

        return (
          <Marker
            key={report.id}
            position={[lat, lng]}
            icon={createStatusMarkerIcon(statusMeta, { active: isActive })}
            zIndexOffset={isActive ? 500 : 0}
            eventHandlers={{
              click: () => onSelectReport?.(report),
            }}
          >
            <Popup minWidth={230} maxWidth={260}>
              <div className="overflow-hidden rounded-xl bg-[#161c26] text-slate-100">
                {report.image_url && (
                  <SafeImage
                    src={report.image_url}
                    alt={report.title}
                    className="h-28 w-full object-cover"
                    fallbackClassName="h-28 w-full"
                  />
                )}
                <div className="p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
                      {statusMeta.shortLabel}
                    </span>
                    <span className="text-[11px] font-medium text-slate-400">
                      {report.category}
                    </span>
                    {Boolean(report.is_demo) && (
                      <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                        Demo
                      </span>
                    )}
                  </div>

                  <div className="mt-2 text-sm font-semibold leading-snug text-slate-100">
                    {report.title}
                  </div>

                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{formatCoordinates(report.latitude, report.longitude)}</span>
                    <span>{formatRelativeTime(report.updated_at || report.created_at)}</span>
                  </div>

                  <Link
                    to={`/reports/${report.id}`}
                    className="mt-3 block rounded-lg bg-[#e79f43] px-3 py-1.5 text-center text-xs font-semibold text-[#0d1117] transition hover:bg-[#f0ae59]"
                  >
                    Open issue details →
                  </Link>
                </div>
              </div>
            </Popup>
          </Marker>
        );
      })}
    </>
  );
}

function CustomMapControls({ onLocate, locating, controlsClassName }) {
  const map = useMap();

  return (
    <div
      className={`pointer-events-auto absolute z-[600] flex flex-col gap-2 ${
        controlsClassName || 'right-3 top-28 md:bottom-8 md:right-4 md:top-auto'
      }`}
    >
      <div className="flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#161c26]/95 text-slate-200 shadow-lg backdrop-blur">
        <button
          type="button"
          onClick={() => map.zoomIn()}
          aria-label="Zoom in"
          title="Zoom in"
          className="grid h-10 w-10 place-items-center border-b border-white/[0.08] transition hover:bg-white/10 md:h-9 md:w-9"
        >
          <Plus size={16} />
        </button>
        <button
          type="button"
          onClick={() => map.zoomOut()}
          aria-label="Zoom out"
          title="Zoom out"
          className="grid h-10 w-10 place-items-center transition hover:bg-white/10 md:h-9 md:w-9"
        >
          <Minus size={16} />
        </button>
      </div>

      {onLocate && (
        <button
          type="button"
          onClick={onLocate}
          disabled={locating}
          aria-label="Center map on my location"
          title="Use my current location"
          className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-[#161c26]/95 text-slate-200 shadow-lg backdrop-blur transition hover:bg-white/10 disabled:opacity-50 md:h-9 md:w-9"
        >
          <LocateFixed size={16} className={locating ? 'animate-pulse text-[#e79f43]' : ''} />
        </button>
      )}
    </div>
  );
}

export default function ReportMap({
  reports = [],
  center = DEFAULT_CENTER,
  zoom = 13,
  picker = false,
  pickedLocation = null,
  onPick,
  onBoundsChange,
  selectedId = null,
  hoveredId = null,
  onSelectReport,
  focusPoint = null,
  autoFit = false,
  cluster = true,
  showControls = true,
  controlsClassName,
  className = '',
}) {
  const containerRef = useRef(null);
  const [locating, setLocating] = useState(false);
  const [userLocation, setUserLocation] = useState(null);
  const [locationError, setLocationError] = useState('');
  const [currentZoom, setCurrentZoom] = useState(zoom);

  const handleLocate = () => {
    if (!navigator.geolocation) {
      setLocationError('Geolocation unavailable in this browser.');
      return;
    }
    setLocating(true);
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      pos => {
        const coords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          seq: Date.now(),
        };
        setUserLocation(coords);
        if (picker) {
          onPick?.(coords.lat, coords.lng);
        }
        setLocating(false);
      },
      () => {
        setLocationError('Location permission denied.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const pickerMarkerIcon = useMemo(
    () => createStatusMarkerIcon(getStatusMeta('open'), { picker: true }),
    []
  );

  const userMarkerIcon = useMemo(
    () =>
      L.divIcon({
        className: '',
        html: '<div style="width:14px;height:14px;border:2.5px solid #ffffff;border-radius:9999px;background:#38bdf8;box-shadow:0 0 0 6px rgba(56,189,248,0.22);"></div>',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      }),
    []
  );

  return (
    <div ref={containerRef} className={`civic-map-muted relative h-full w-full ${className}`}>
      <MapContainer
        center={center}
        zoom={zoom}
        zoomControl={false}
        className="h-full w-full"
        scrollWheelZoom
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <PickerEvents picker={picker} onPick={onPick} />
        <ViewportObserver
          onBoundsChange={onBoundsChange}
          onZoomChange={setCurrentZoom}
        />
        <MapBehaviorController
          center={center}
          zoom={zoom}
          focusPoint={focusPoint}
          autoFitReports={autoFit ? reports : null}
          userLocation={userLocation}
          containerRef={containerRef}
        />

        {showControls && (
          <CustomMapControls
            onLocate={handleLocate}
            locating={locating}
            controlsClassName={controlsClassName}
          />
        )}

        {userLocation && !picker && (
          <Marker position={[userLocation.lat, userLocation.lng]} icon={userMarkerIcon} />
        )}

        {picker && pickedLocation && (
          <Marker position={pickedLocation} icon={pickerMarkerIcon} />
        )}

        {!picker && (
          <ClusteredMarkers
            reports={reports}
            zoom={currentZoom}
            cluster={cluster}
            selectedId={selectedId}
            hoveredId={hoveredId}
            onSelectReport={onSelectReport}
          />
        )}
      </MapContainer>

      {locationError && (
        <div
          role="status"
          className="pointer-events-auto absolute left-3 top-28 z-[650] rounded-lg border border-red-500/30 bg-[#161c26]/95 px-3 py-1.5 text-xs text-red-300 shadow-lg md:bottom-8 md:left-4 md:top-auto"
        >
          {locationError}
        </div>
      )}
    </div>
  );
}

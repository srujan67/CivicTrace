export const CATEGORIES = [
  'All',
  'Pothole',
  'Streetlight',
  'Garbage',
  'Water',
  'Footpath',
  'Other',
];

export const REPORT_CATEGORIES = CATEGORIES.slice(1);

export const STATUS_META = {
  open: {
    key: 'open',
    label: 'Open issue',
    shortLabel: 'Open',
    color: '#ef4444',
    dotClass: 'bg-red-500',
    badgeClass: 'border-red-500/30 bg-red-500/15 text-red-300',
    ringClass: 'ring-red-500/40',
  },
  recheck: {
    key: 'recheck',
    label: 'Awaiting community recheck',
    shortLabel: 'Recheck',
    color: '#f59e0b',
    dotClass: 'bg-amber-400',
    badgeClass: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
    ringClass: 'ring-amber-400/40',
  },
  fixed: {
    key: 'fixed',
    label: 'Community-confirmed fixed',
    shortLabel: 'Fixed',
    color: '#10b981',
    dotClass: 'bg-emerald-500',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
    ringClass: 'ring-emerald-500/40',
  },
  recurring: {
    key: 'recurring',
    label: 'Recurring issue',
    shortLabel: 'Recurring',
    color: '#8b5cf6',
    dotClass: 'bg-violet-500',
    badgeClass: 'border-violet-500/30 bg-violet-500/15 text-violet-300',
    ringClass: 'ring-violet-500/40',
  },
};

export const STATUS_FILTERS = [
  { key: 'All', label: 'All statuses' },
  { key: 'open', label: 'Open issue' },
  { key: 'recheck', label: 'Awaiting recheck' },
  { key: 'fixed', label: 'Confirmed fixed' },
  { key: 'recurring', label: 'Recurring' },
];

export function normalizeStatus(reportOrStatus) {
  if (!reportOrStatus) return 'open';
  const raw = typeof reportOrStatus === 'string'
    ? reportOrStatus
    : reportOrStatus.status;

  const isSolved = raw === 'confirmed_fixed' || raw === 'community_confirmed_fixed' || raw === 'fixed';

  if (
    !isSolved &&
    typeof reportOrStatus === 'object' &&
    (reportOrStatus.is_recurring || Number(reportOrStatus.confirmed_recurrence_count) > 0)
  ) {
    return 'recurring';
  }

  switch (raw) {
    case 'repair_claimed':
    case 'recheck':
      return 'recheck';
    case 'confirmed_fixed':
    case 'community_confirmed_fixed':
    case 'fixed':
      return 'fixed';
    case 'recurring':
    case 'recurrence':
      return 'recurring';
    case 'reported':
    case 'still_broken':
    case 'open':
    default:
      return 'open';
  }
}

export function formatDistance(meters) {
  const num = Number(meters);
  if (!Number.isFinite(num)) return '';
  if (num < 1000) return `${Math.round(num)} m`;
  return `${(num / 1000).toFixed(2)} km`;
}

export function getStatusMeta(reportOrStatus) {
  return STATUS_META[normalizeStatus(reportOrStatus)] || STATUS_META.open;
}

export function formatEventLabel(eventType) {
  switch (eventType) {
    case 'reported':
      return 'Issue reported';
    case 'repair_claimed':
      return 'Repair claimed — awaiting community recheck';
    case 'still_broken':
      return 'Reported still unresolved';
    case 'confirmed_fixed':
      return 'Community-confirmed fixed';
    case 'note':
      return 'Community observation added';
    default:
      return String(eventType || 'Update').replaceAll('_', ' ');
  }
}

export function formatRelativeTime(value) {
  if (!value) return '';
  const date = new Date(value);
  const diffMs = Date.now() - date.getTime();
  if (Number.isNaN(diffMs)) return '';

  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 14) return `${days}d ago`;

  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  });
}

export function formatCoordinates(lat, lng, precision = 4) {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return 'Location unavailable';
  return `${latNum.toFixed(precision)}, ${lngNum.toFixed(precision)}`;
}

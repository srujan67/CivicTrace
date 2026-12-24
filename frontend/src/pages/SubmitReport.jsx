import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LocateFixed, Upload, Check, X, Search } from 'lucide-react';
import ReportMap from '../components/ReportMap';
import { api } from '../services/api';
import { REPORT_CATEGORIES, formatCoordinates } from '../utils/reports';

const DEFAULT_CENTER = [12.952, 77.59];
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];

export default function SubmitReport() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({
    latitude: null,
    longitude: null,
    category: '',
    title: '',
    description: '',
  });
  const [files, setFiles] = useState([]);
  const [fileError, setFileError] = useState('');
  const [error, setError] = useState('');
  const [locError, setLocError] = useState('');
  const [locationQuery, setLocationQuery] = useState('');
  const [locationResults, setLocationResults] = useState([]);
  const [locationLabel, setLocationLabel] = useState('');
  const [searchingLocation, setSearchingLocation] = useState(false);
  const [locating, setLocating] = useState(false);
  const [loading, setLoading] = useState(false);

  const previews = useMemo(
    () => files.map(file => ({ file, url: URL.createObjectURL(file) })),
    [files]
  );

  useEffect(() => {
    return () => {
      previews.forEach(p => URL.revokeObjectURL(p.url));
    };
  }, [previews]);

  const searchLocation = async e => {
    e.preventDefault();
    const query = locationQuery.trim();
    if (!query) {
      setLocError('Enter an area, street, landmark, or address to search.');
      setLocationResults([]);
      return;
    }

    setSearchingLocation(true);
    setLocError('');
    setLocationResults([]);
    try {
      const params = new URLSearchParams({
        q: query,
        format: 'jsonv2',
        limit: '5',
        addressdetails: '1',
      });
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?${params.toString()}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!response.ok) {
        throw new Error('Location search is temporarily unavailable. Try again or pin the map manually.');
      }

      const results = await response.json();
      const validResults = Array.isArray(results)
        ? results.filter(result => {
            const lat = Number(result.lat);
            const lng = Number(result.lon);
            return Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
              Number.isFinite(lng) && lng >= -180 && lng <= 180 &&
              typeof result.display_name === 'string';
          })
        : [];
      setLocationResults(validResults);
      if (!validResults.length) {
        setLocError('No matching locations found. Try a nearby landmark or pin the map manually.');
      }
    } catch (err) {
      setLocError(err.message || 'Unable to search locations. Try again or pin the map manually.');
    } finally {
      setSearchingLocation(false);
    }
  };

  const selectLocation = result => {
    const latitude = Number(result.lat);
    const longitude = Number(result.lon);
    if (
      !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180
    ) {
      setLocError('That result has invalid coordinates. Choose another location.');
      return;
    }
    setForm(prev => ({ ...prev, latitude, longitude }));
    setLocationLabel(result.display_name);
    setLocationResults([]);
    setLocError('');
  };

  const geolocate = () => {
    setLocError('');
    setLocationLabel('');
    if (!navigator.geolocation) {
      setLocError('Geolocation is unavailable. Tap the map to select a point.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      pos => {
        setForm(prev => ({
          ...prev,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        }));
        setLocating(false);
      },
      () => {
        setLocError('Location permission was denied. Tap the map to select a point.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleFileChange = e => {
    setFileError('');
    const incoming = Array.from(e.target.files || []);
    e.target.value = '';

    const valid = [];
    for (const file of incoming) {
      if (!ALLOWED_MIME.includes(file.type)) {
        setFileError('Only JPEG, PNG, and WebP photographs are supported.');
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setFileError('Each photograph must be 5 MB or smaller.');
        continue;
      }
      valid.push(file);
    }

    setFiles(prev => {
      const combined = [...prev, ...valid];
      if (combined.length > 5) {
        setFileError('Maximum 5 photographs per report.');
      }
      return combined.slice(0, 5);
    });
  };

  const removeFile = index => {
    setFileError('');
    setFiles(prev => prev.filter((_, idx) => idx !== index));
  };

  const submit = async () => {
    setLoading(true);
    setError('');
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      files.forEach(f => fd.append('photos', f));
      const { report } = await api.createReport(fd);
      navigate(`/reports/${report.id}`);
    } catch (e) {
      setError(e.message || 'Unable to submit report. Please review your details.');
    } finally {
      setLoading(false);
    }
  };

  const pickedLocation =
    form.latitude !== null && form.longitude !== null
      ? [form.latitude, form.longitude]
      : null;

  const titleLen = form.title.trim().length;
  const descLen = form.description.trim().length;
  const detailsValid = Boolean(form.category) && titleLen >= 5 && descLen >= 10;

  return (
    <div className="mx-auto max-w-[920px] p-4 md:p-6">
      <div className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl">
          Report a civic issue
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Pin the location, attach photos, and describe what you observed.
        </p>
      </div>

      {/* Step progress */}
      <div className="mb-5 grid grid-cols-4 gap-2">
        {['Location', 'Photos', 'Details', 'Review'].map((label, index) => {
          const n = index + 1;
          const active = step >= n;
          return (
            <div key={label} className="space-y-1.5">
              <div
                className={`h-1.5 rounded-full transition ${
                  active ? 'bg-[#e79f43]' : 'bg-white/10'
                }`}
              />
              <span
                className={`block truncate text-[11px] font-medium ${
                  step === n ? 'text-slate-100' : 'text-slate-500'
                }`}
              >
                {n}. {label}
              </span>
            </div>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"
        >
          {error}
        </div>
      )}

      {step === 1 && (
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#161c26]">
          <div className="h-[300px] sm:h-[380px]">
            <ReportMap
              picker={true}
              pickedLocation={pickedLocation}
              center={pickedLocation || DEFAULT_CENTER}
              zoom={pickedLocation ? 15 : 13}
              controlsClassName="right-3 top-3"
              onPick={(lat, lng) => {
                setLocError('');
                setLocationLabel('');
                setForm(prev => ({ ...prev, latitude: lat, longitude: lng }));
              }}
            />
          </div>

          <div className="space-y-4 border-t border-white/[0.06] p-4">
            <form onSubmit={searchLocation} className="space-y-2">
              <label htmlFor="location-search" className="block text-xs font-medium text-slate-300">
                Search by area, street, landmark, or address
              </label>
              <div className="flex gap-2">
                <input
                  id="location-search"
                  type="search"
                  value={locationQuery}
                  onChange={e => setLocationQuery(e.target.value)}
                  placeholder="e.g. Cubbon Park, Bengaluru"
                  className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0d1117] px-3 text-sm text-slate-100 placeholder:text-slate-500 outline-none focus:border-[#e79f43]"
                />
                <button
                  type="submit"
                  disabled={searchingLocation}
                  className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-[#0d1117] px-3.5 text-sm font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-60"
                >
                  <Search size={15} />
                  {searchingLocation ? 'Searching…' : 'Search'}
                </button>
              </div>
            </form>

            {locationResults.length > 0 && (
              <ul className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#0d1117] p-1" aria-label="Location search results">
                {locationResults.map(result => (
                  <li key={result.place_id}>
                    <button
                      type="button"
                      onClick={() => selectLocation(result)}
                      className="w-full rounded-lg px-3 py-2 text-left text-xs text-slate-300 transition hover:bg-white/[0.07] hover:text-white"
                    >
                      {result.display_name}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <p className="text-[11px] text-slate-500">
              Search results provided by{' '}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-slate-300"
              >
                OpenStreetMap contributors
              </a>
              .
            </p>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                <button
                  type="button"
                  onClick={geolocate}
                  disabled={locating}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0d1117] px-3.5 py-2 text-sm font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-60 sm:min-h-0"
                >
                  <LocateFixed
                    size={16}
                    className={locating ? 'animate-pulse text-[#e79f43]' : 'text-[#e79f43]'}
                  />
                  {locating ? 'Locating…' : 'Use my location'}
                </button>
                <span className="min-w-0 break-words text-xs text-slate-400 sm:text-sm">
                  {pickedLocation
                    ? `${locationLabel ? `${locationLabel} · ` : 'Pinned: '}${formatCoordinates(form.latitude, form.longitude, 6)}`
                    : 'Tap anywhere on the map to pin the location'}
                </span>
              </div>

              <button
                type="button"
                disabled={form.latitude === null || form.longitude === null}
                onClick={() => setStep(2)}
                className="min-h-11 w-full rounded-xl bg-[#e79f43] px-5 py-2.5 text-sm font-semibold text-[#0d1117] transition hover:bg-[#f0ae59] disabled:opacity-40 sm:min-h-0 sm:w-auto"
              >
                Continue
              </button>
            </div>
          </div>

          {locError && <p className="px-4 pb-4 text-sm text-red-300">{locError}</p>}
        </section>
      )}

      {step === 2 && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#161c26] p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">Photographs</h2>
            <span className="text-xs text-slate-400">{files.length}/5 selected</span>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Add 1–5 JPEG, PNG, or WebP images (maximum 5 MB each).
          </p>

          <label className="mt-4 grid cursor-pointer place-items-center rounded-2xl border border-dashed border-white/20 bg-[#0d1117]/60 p-7 text-center text-slate-400 transition hover:border-[#e79f43]/60 hover:text-slate-200">
            <Upload size={24} className="text-[#e79f43]" />
            <span className="mt-2 text-sm font-medium">Choose photographs</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={handleFileChange}
            />
          </label>

          {fileError && (
            <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-300">
              {fileError}
            </p>
          )}

          {previews.length > 0 && (
            <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-5">
              {previews.map((item, idx) => (
                <div key={item.url} className="relative">
                  <img
                    src={item.url}
                    alt={`Selected photograph ${idx + 1}`}
                    className="h-24 w-full rounded-xl object-cover ring-1 ring-white/10"
                  />
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    aria-label={`Remove photograph ${idx + 1}`}
                    className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-[#0d1117]/85 text-slate-200 hover:bg-red-500"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <StepButtons step={step} setStep={setStep} disabled={!files.length} />
        </section>
      )}

      {step === 3 && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#161c26] p-4 sm:p-5">
          <h2 className="text-base font-semibold text-slate-100">Issue details</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-300">
              Category
              <select
                value={form.category}
                onChange={e => setForm({ ...form, category: e.target.value })}
                className="mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-[#0d1117] px-3 text-sm text-slate-100 outline-none focus:border-[#e79f43]"
              >
                <option value="">Select category</option>
                {REPORT_CATEGORIES.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-sm font-medium text-slate-300">
              <span className="flex items-center justify-between">
                <span>Short title</span>
                <span className="text-xs font-normal text-slate-500">
                  {titleLen}/120
                </span>
              </span>
              <input
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
                maxLength={120}
                placeholder="e.g., Collapsed drain cover near bus stop"
                className="mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-[#0d1117] px-3 text-sm text-slate-100 placeholder:text-slate-500 outline-none focus:border-[#e79f43]"
              />
              {titleLen > 0 && titleLen < 5 && (
                <span className="mt-1 block text-xs text-amber-300">
                  Enter at least 5 characters.
                </span>
              )}
            </label>

            <label className="text-sm font-medium text-slate-300 sm:col-span-2">
              <span className="flex items-center justify-between">
                <span>Description</span>
                <span className="text-xs font-normal text-slate-500">
                  {descLen}/2000
                </span>
              </span>
              <textarea
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
                rows={4}
                maxLength={2000}
                placeholder="Describe what is happening, nearby landmarks, or safety risks…"
                className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#0d1117] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 outline-none focus:border-[#e79f43]"
              />
              {descLen > 0 && descLen < 10 && (
                <span className="mt-1 block text-xs text-amber-300">
                  Enter at least 10 characters.
                </span>
              )}
            </label>
          </div>

          <StepButtons step={step} setStep={setStep} disabled={!detailsValid} />
        </section>
      )}

      {step === 4 && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#161c26] p-4 sm:p-5">
          <h2 className="text-base font-semibold text-slate-100">Review and submit</h2>
          <p className="mt-1 text-xs text-slate-400">
            Confirm the location, photos, and details before publishing to CivicTrace.
          </p>

          {previews.length > 0 && (
            <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-5">
              {previews.map((item, idx) => (
                <img
                  key={item.url}
                  src={item.url}
                  alt={`Review photograph ${idx + 1}`}
                  className="h-16 w-full rounded-lg object-cover ring-1 ring-white/10"
                />
              ))}
            </div>
          )}

          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <Detail label="Category" value={form.category} />
            <Detail
              label="Location"
              value={formatCoordinates(form.latitude, form.longitude, 5)}
            />
            <Detail label="Title" value={form.title} className="sm:col-span-2" />
            <Detail
              label="Description"
              value={form.description}
              className="sm:col-span-2"
            />
          </dl>

          <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
            <button
              type="button"
              disabled={loading}
              onClick={() => setStep(3)}
              className="min-h-11 px-2 text-sm font-medium text-slate-400 hover:text-white disabled:opacity-50 sm:min-h-0"
            >
              Back
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={loading}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#e79f43] px-5 py-2.5 text-sm font-semibold text-[#0d1117] transition hover:bg-[#f0ae59] disabled:opacity-60 sm:min-h-0"
            >
              <Check size={16} />
              {loading ? 'Submitting…' : 'Submit report'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

function StepButtons({ step, setStep, disabled }) {
  return (
    <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
      <button
        type="button"
        onClick={() => setStep(step - 1)}
        className="min-h-11 px-2 text-sm font-medium text-slate-400 hover:text-white sm:min-h-0"
      >
        Back
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setStep(step + 1)}
        className="min-h-11 rounded-xl bg-[#e79f43] px-5 py-2.5 text-sm font-semibold text-[#0d1117] transition hover:bg-[#f0ae59] disabled:opacity-40 sm:min-h-0"
      >
        Continue
      </button>
    </div>
  );
}

function Detail({ label, value, className = '' }) {
  return (
    <div className={`rounded-xl border border-white/[0.06] bg-[#0f141c] p-3.5 ${className}`}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 break-words whitespace-pre-line text-slate-200">{value}</dd>
    </div>
  );
}

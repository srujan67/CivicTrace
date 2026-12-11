import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { User, LogOut } from 'lucide-react';
import { useAuth } from '../features/auth/AuthContext';
import IssueCard from '../components/IssueCard';
import { api } from '../services/api';

export default function Profile() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .profileReports()
      .then(d => {
        if (!cancelled) setReports(d.reports || []);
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
  }, []);

  const signOut = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="mx-auto max-w-[900px] p-4 md:p-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#161c26] p-5">
        <div className="flex items-center gap-4">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-[#0d1117] text-[#e79f43] ring-1 ring-white/10">
            <User size={20} />
          </span>
          <div>
            <h1 className="text-lg font-semibold text-slate-100">{user?.name}</h1>
            <p className="text-sm text-slate-400">{user?.email}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={signOut}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#0d1117] px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/10 hover:text-white md:hidden"
        >
          <LogOut size={14} />
          Sign out
        </button>
      </section>

      <div className="mb-3 mt-6 flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-100">My reports</h2>
        {!loading && (
          <span className="text-xs text-slate-400">
            {reports.length} {reports.length === 1 ? 'report' : 'reports'}
          </span>
        )}
      </div>

      {error && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map(item => (
            <div
              key={item}
              className="h-20 animate-pulse rounded-xl border border-white/[0.06] bg-[#161c26]"
            />
          ))}
        </div>
      ) : reports.length > 0 ? (
        <div className="grid gap-2.5">
          {reports.map(r => (
            <IssueCard key={r.id} report={r} />
          ))}
        </div>
      ) : (
        <p className="rounded-2xl border border-dashed border-white/10 bg-[#161c26]/50 p-8 text-center text-sm text-slate-400">
          You have not submitted any reports yet.
        </p>
      )}
    </div>
  );
}

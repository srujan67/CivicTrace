import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ScanLine, ArrowLeft } from 'lucide-react';
import { useAuth } from '../features/auth/AuthContext';

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async e => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login(form);
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Sign in to CivicTrace"
      subtitle="Report local issues and follow community observations."
    >
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          value={form.email}
          onChange={v => setForm({ ...form, email: v })}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={v => setForm({ ...form, password: v })}
        />
        {error && (
          <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {error}
          </p>
        )}
        <button
          disabled={loading}
          className="w-full rounded-xl bg-[#e79f43] px-4 py-3 text-sm font-semibold text-[#0d1117] transition hover:bg-[#f0ae59] disabled:opacity-60"
        >
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="mt-5 text-center text-sm text-slate-400">
        New to CivicTrace?{' '}
        <Link className="font-semibold text-[#e79f43] hover:text-[#f3b562]" to="/register">
          Create account
        </Link>
      </p>
    </AuthShell>
  );
}

export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async e => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await register(form);
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Create citizen account"
      subtitle="Contribute verified photos and track civic memory in your area."
    >
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Full name"
          autoComplete="name"
          value={form.name}
          onChange={v => setForm({ ...form, name: v })}
        />
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          value={form.email}
          onChange={v => setForm({ ...form, email: v })}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={v => setForm({ ...form, password: v })}
        />
        {error && (
          <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {error}
          </p>
        )}
        <button
          disabled={loading}
          className="w-full rounded-xl bg-[#e79f43] px-4 py-3 text-sm font-semibold text-[#0d1117] transition hover:bg-[#f0ae59] disabled:opacity-60"
        >
          {loading ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <p className="mt-5 text-center text-sm text-slate-400">
        Already registered?{' '}
        <Link className="font-semibold text-[#e79f43] hover:text-[#f3b562]" to="/login">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}

function AuthShell({ title, subtitle, children }) {
  return (
    <div className="flex min-h-dvh flex-col justify-center bg-[#0d1117] px-4 py-10 text-slate-100">
      <div className="mx-auto w-full max-w-md">
        <Link
          to="/"
          className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-slate-400 transition hover:text-white"
        >
          <ArrowLeft size={16} />
          Back to Explore
        </Link>

        <div className="rounded-2xl border border-white/[0.08] bg-[#161c26] p-6 sm:p-7">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#1f2735] text-[#e79f43] ring-1 ring-white/10">
              <ScanLine size={20} />
            </span>
            <div>
              <h1 className="text-xl font-semibold text-slate-100">{title}</h1>
              <p className="text-xs text-slate-400">{subtitle}</p>
            </div>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function Field({ label, type = 'text', autoComplete, value, onChange }) {
  return (
    <label className="block text-sm font-medium text-slate-300">
      {label}
      <input
        required
        type={type}
        autoComplete={autoComplete}
        value={value}
        onChange={e => onChange(e.target.value)}
        className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#0d1117] px-3.5 py-2.5 text-sm text-slate-100 outline-none transition focus:border-[#e79f43]"
      />
    </label>
  );
}

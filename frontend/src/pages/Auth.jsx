import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';

export function Login() {
  const { login } = useAuth(); const navigate = useNavigate();
  const [form,setForm] = useState({email:'',password:''}); const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const submit=async e=>{e.preventDefault();setLoading(true);setError('');try{await login(form);navigate('/');}catch(err){setError(err.message);}finally{setLoading(false)}};
  return <AuthShell title="Welcome back"><form onSubmit={submit} className="space-y-4">
    <Field label="Email" type="email" value={form.email} onChange={v=>setForm({...form,email:v})}/>
    <Field label="Password" type="password" value={form.password} onChange={v=>setForm({...form,password:v})}/>
    {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <button disabled={loading} className="w-full rounded-lg bg-[#101827] px-4 py-3 font-semibold text-white disabled:opacity-60">{loading?'Signing in…':'Sign in'}</button>
  </form><p className="mt-5 text-center text-sm text-slate-600">New to CivicTrace? <Link className="font-semibold text-[#a66a20]" to="/register">Create account</Link></p></AuthShell>;
}
export function Register() {
  const { register }=useAuth(); const navigate=useNavigate();
  const [form,setForm]=useState({name:'',email:'',password:''}); const [error,setError]=useState(''); const [loading,setLoading]=useState(false);
  const submit=async e=>{e.preventDefault();setLoading(true);setError('');try{await register(form);navigate('/');}catch(err){setError(err.message);}finally{setLoading(false)}};
  return <AuthShell title="Create citizen account"><form onSubmit={submit} className="space-y-4">
    <Field label="Full name" value={form.name} onChange={v=>setForm({...form,name:v})}/>
    <Field label="Email" type="email" value={form.email} onChange={v=>setForm({...form,email:v})}/>
    <Field label="Password" type="password" value={form.password} onChange={v=>setForm({...form,password:v})}/>
    {error&&<p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <button disabled={loading} className="w-full rounded-lg bg-[#101827] px-4 py-3 font-semibold text-white disabled:opacity-60">{loading?'Creating…':'Create account'}</button>
  </form><p className="mt-5 text-center text-sm text-slate-600">Already registered? <Link className="font-semibold text-[#a66a20]" to="/login">Sign in</Link></p></AuthShell>;
}
function AuthShell({title,children}){return <div className="grid min-h-[calc(100vh-64px)] place-items-center bg-[#101827] px-4"><div className="w-full max-w-md rounded-2xl bg-[#fffaf2] p-7 shadow-2xl"><h1 className="mb-6 text-2xl font-bold text-[#172033]">{title}</h1>{children}</div></div>}
function Field({label,type='text',value,onChange}){return <label className="block text-sm font-semibold text-slate-700">{label}<input required type={type} value={value} onChange={e=>onChange(e.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 outline-none focus:border-[#d99a30]"/></label>}

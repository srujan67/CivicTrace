import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { User } from 'lucide-react';
import { useAuth } from '../features/auth/AuthContext';
import { api } from '../services/api';
export default function Profile(){
 const {user}=useAuth(); const [reports,setReports]=useState([]); const [loading,setLoading]=useState(true); const [error,setError]=useState('');
 useEffect(()=>{api.profileReports().then(d=>setReports(d.reports||[])).catch(e=>setError(e.message)).finally(()=>setLoading(false))},[]);
 return <div className="mx-auto max-w-[900px] p-4 md:p-6"><section className="rounded-xl border border-slate-200 bg-[#fffaf2] p-5"><div className="flex items-center gap-4"><span className="grid h-14 w-14 place-items-center rounded-full bg-[#101827] text-white"><User/></span><div><h1 className="text-xl font-bold">{user?.name}</h1><p className="text-sm text-slate-500">{user?.email}</p></div></div></section><h2 className="mt-6 mb-3 font-bold">My reports</h2>{error&&<p className="text-red-700">{error}</p>}{loading?<p className="text-slate-500">Loading…</p>:reports.length?<div className="grid gap-3">{reports.map(r=><Link key={r.id} to={`/reports/${r.id}`} className="rounded-xl border border-slate-200 bg-white p-4"><p className="font-semibold">{r.title}</p><p className="mt-1 text-xs text-slate-500">{r.category} · {new Date(r.created_at).toLocaleDateString()} {r.is_demo&&'· DEMO'}</p></Link>)}</div>:<p className="rounded-xl border border-dashed p-8 text-center text-slate-500">You have not submitted any reports.</p>}</div>
}

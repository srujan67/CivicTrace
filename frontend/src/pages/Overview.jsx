import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, MapPin, ClipboardList } from 'lucide-react';
import ReportMap from '../components/ReportMap';
import { api } from '../services/api';

export default function Overview(){
 const [reports,setReports]=useState([]); const [markers,setMarkers]=useState([]); const [loading,setLoading]=useState(true); const [error,setError]=useState('');
 useEffect(()=>{Promise.all([api.reports({limit:5}),api.mapReports({})]).then(([r,m])=>{setReports(r.reports||[]);setMarkers(m.reports||[])}).catch(e=>setError(e.message)).finally(()=>setLoading(false))},[]);
 return <div className="mx-auto max-w-[1440px] p-4 md:p-6">
  <div className="mb-5 flex items-end justify-between"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-[#b86f20]">Community visibility</p><h1 className="mt-1 text-2xl font-bold text-[#172033] md:text-3xl">Civic overview</h1></div><Link to="/submit" className="hidden items-center gap-2 rounded-lg bg-[#e79f43] px-4 py-3 text-sm font-bold text-[#101827] sm:flex"><Plus size={18}/>Report an issue</Link></div>
  {error&&<div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
  <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
   <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <div className="h-[420px]">{loading?<div className="grid h-full place-items-center text-slate-500">Loading map…</div>:<ReportMap reports={markers}/>}</div>
   </section>
   <aside className="space-y-4">
    <div className="grid grid-cols-2 gap-3">
     <Stat icon={MapPin} value={markers.length} label="Visible reports"/>
     <Stat icon={ClipboardList} value={reports.length} label="Recent reports"/>
    </div>
    <section className="rounded-xl border border-slate-200 bg-[#fffaf2] p-4"><h2 className="mb-3 font-bold">Recent reports</h2><div className="space-y-2">{reports.map(r=><Link key={r.id} to={`/reports/${r.id}`} className="block rounded-lg border border-slate-200 bg-white p-3 hover:border-[#d99a30]"><div className="flex justify-between gap-2"><span className="truncate text-sm font-semibold">{r.title}</span>{r.is_demo&&<span className="text-[9px] font-bold text-amber-700">DEMO</span>}</div><div className="mt-1 text-xs text-slate-500">{r.category} · {new Date(r.created_at).toLocaleDateString()}</div></Link>)}</div></section>
   </aside>
  </div>
 </div>
}
function Stat({icon:Icon,value,label}){return <div className="rounded-xl border border-slate-200 bg-white p-4"><Icon size={18} className="text-[#b86f20]"/><div className="mt-2 text-2xl font-bold">{value}</div><div className="text-xs text-slate-500">{label}</div></div>}

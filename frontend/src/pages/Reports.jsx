import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
const categories=['All','Pothole','Streetlight','Garbage','Water','Footpath','Other'];
export default function Reports(){
 const [category,setCategory]=useState('All'); const [data,setData]=useState({reports:[],pagination:{}}); const [loading,setLoading]=useState(true); const [error,setError]=useState('');
 useEffect(()=>{setLoading(true);api.reports(category==='All'?{limit:20}:{limit:20,category}).then(setData).catch(e=>setError(e.message)).finally(()=>setLoading(false))},[category]);
 return <div className="mx-auto max-w-[1100px] p-4 md:p-6"><h1 className="text-2xl font-bold">Civic reports</h1><div className="mt-4 flex gap-2 overflow-x-auto">{categories.map(c=><button key={c} onClick={()=>setCategory(c)} className={`whitespace-nowrap rounded-full px-3 py-2 text-sm ${category===c?'bg-[#101827] text-white':'border border-slate-200 bg-white'}`}>{c}</button>)}</div>
 {error&&<div className="mt-4 rounded-lg bg-red-50 p-3 text-red-700">{error}</div>}
 {loading?<div className="mt-6 text-slate-500">Loading reports…</div>:<div className="mt-5 grid gap-3">{data.reports.length?data.reports.map(r=><Link key={r.id} to={`/reports/${r.id}`} className="grid gap-3 rounded-xl border border-slate-200 bg-[#fffaf2] p-4 sm:grid-cols-[120px_1fr] hover:border-[#d99a30]">
 {r.image_url?<img src={r.image_url} alt="" className="h-28 w-full rounded-lg object-cover sm:h-full"/>:<div className="grid h-28 place-items-center rounded-lg bg-slate-200 text-xs text-slate-500 sm:h-full">No image</div>}
 <div><div className="flex gap-2">{r.is_demo&&<span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">DEMO SAMPLE</span>}<span className="text-xs font-bold text-[#b86f20]">{r.category}</span></div><h2 className="mt-1 font-bold">{r.title}</h2><p className="mt-1 line-clamp-2 text-sm text-slate-600">{r.description}</p><p className="mt-3 text-xs text-slate-500">{r.latitude}, {r.longitude} · {new Date(r.created_at).toLocaleDateString()}</p></div>
 </Link>):<div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500">No visible reports found.</div>}</div>}
 </div>
}

import { useEffect, useState } from 'react';
import { Filter } from 'lucide-react';
import ReportMap from '../components/ReportMap';
import { api } from '../services/api';
const categories=['All','Pothole','Streetlight','Garbage','Water','Footpath','Other'];
export default function MapPage(){
 const [category,setCategory]=useState('All'); const [reports,setReports]=useState([]); const [loading,setLoading]=useState(true); const [error,setError]=useState('');
 useEffect(()=>{setLoading(true);api.mapReports(category==='All'?{}:{category}).then(d=>setReports(d.reports||[])).catch(e=>setError(e.message)).finally(()=>setLoading(false))},[category]);
 return <div className="h-[calc(100vh-64px)] md:p-4"><div className="mx-auto h-full max-w-[1440px] overflow-hidden md:rounded-xl md:border md:border-slate-200 md:bg-white">
  <div className="flex h-14 items-center gap-3 overflow-x-auto border-b border-slate-200 px-4"><Filter size={16} className="text-slate-500"/>{categories.map(c=> <button key={c} onClick={()=>setCategory(c)} className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${category===c?'bg-[#101827] text-white':'bg-slate-100 text-slate-600'}`}>{c}</button>)}</div>
  <div className="relative h-[calc(100%-56px)]">{loading&&<div className="absolute left-1/2 top-4 z-[500] rounded-lg bg-white px-3 py-2 text-sm shadow">Loading markers…</div>} {error?<div className="grid h-full place-items-center text-red-700">{error}</div>:reports.length===0&&!loading?<div className="absolute left-1/2 top-4 z-[500] rounded-lg bg-white px-3 py-2 text-sm shadow">No visible reports match this filter</div>:null}<ReportMap reports={reports}/></div>
 </div></div>
}

import { MapContainer, TileLayer, Marker, Popup, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { Link } from 'react-router-dom';

const colors = { Pothole:'#dc5a4b', Streetlight:'#d99a30', Garbage:'#7a67d8', Water:'#3988bd', Footpath:'#b16c3c', Other:'#64748b' };

export function markerIcon(category) {
  return L.divIcon({
    className: '',
    html: `<div style="width:18px;height:18px;border:3px solid white;border-radius:50%;background:${colors[category] || '#64748b'};box-shadow:0 3px 10px rgba(0,0,0,.35)"></div>`,
    iconSize: [18,18], iconAnchor:[9,9]
  });
}

export default function ReportMap({ reports = [], center=[12.9716,77.5946], zoom=12, picker=false, onPick }) {
  function PickerEvents() {
    useMapEvents({ click(e) { if (picker) onPick?.(e.latlng.lat, e.latlng.lng); } });
    return null;
  }
  return (
    <MapContainer center={center} zoom={zoom} className="h-full w-full" scrollWheelZoom>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/>
      <PickerEvents/>
      {picker && center[0] !== 12.9716 && <Marker position={center} icon={markerIcon('Other')}/>}
      {reports.map(report => (
        <Marker key={report.id} position={[Number(report.latitude), Number(report.longitude)]} icon={markerIcon(report.category)}>
          <Popup>
            <div className="min-w-44">
              {report.is_demo && <span className="mb-1 inline-block rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">DEMO SAMPLE</span>}
              <strong>{report.title}</strong>
              <div className="mt-1 text-xs text-slate-500">{report.category}</div>
              <Link to={`/reports/${report.id}`} className="mt-2 block text-sm font-semibold text-blue-700">View details →</Link>
            </div>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { FORMS, FORM_BY_CODE } from '../forms';
import { useT } from '../i18n';
import { useGeoWatch, useSettings } from '../hooks';
import { loadRefs } from '../refs';
import { BICHHAT } from '../lib/constants';

export const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const CLASS_COLOR: Record<string, string> = { Low: '#2e7d32', Moderate: '#f9a825', High: '#ef6c00', 'Very high': '#b71c1c' };

const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function MapScreen() {
  const { t, tl } = useT();
  const { s } = useSettings();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const recLayer = useRef<L.LayerGroup | null>(null);
  const me = useRef<{ m: L.CircleMarker; c: L.Circle } | null>(null);
  const { fix } = useGeoWatch(true);
  const [follow, setFollow] = useState(false);
  const recs = useLiveQuery(() => db.records.filter((r) => !r.void && r.demo === s.demo_mode).toArray(), [s.demo_mode]) ?? [];

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true, preferCanvas: true }).setView([BICHHAT.lat, BICHHAT.lon], 13);
    map.current = m;
    const base = L.tileLayer(OSM_URL, { maxZoom: 19, maxNativeZoom: 19, crossOrigin: true, attribution: '© OpenStreetMap contributors' }).addTo(m);
    recLayer.current = L.layerGroup().addTo(m);
    const bichhat = L.marker([BICHHAT.lat, BICHHAT.lon], { icon: L.divIcon({ className: 'star-icon', html: '★', iconSize: [24, 24] }) })
      .bindPopup(`<b>Bichhat breach</b><br>31 Mar 2025 · Kholpetua · polder 7/2<br>${BICHHAT.lat}, ${BICHHAT.lon}`)
      .addTo(m);
    const overlays: Record<string, L.Layer> = { 'Bichhat breach': bichhat, 'Field records': recLayer.current };
    const ctl = L.control.layers({ OpenStreetMap: base }, overlays, { collapsed: true }).addTo(m);
    loadRefs().then((refs) => {
      const reaches = L.geoJSON(refs.reaches, {
        pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 4, weight: 1, color: '#333', fillColor: CLASS_COLOR[f.properties.class] ?? '#999', fillOpacity: 0.85 }),
        onEachFeature: (f, l) => l.bindPopup(`<b>${esc(f.properties.seg_id)}</b><br>Susceptibility: ${esc(f.properties.class)} (${esc(f.properties.susceptibility)})<br>Past breaches: ${esc(f.properties.breach_events)}`),
      }).addTo(m);
      const inv = L.geoJSON(
        { ...refs.inventory, features: refs.inventory.features.filter((f: any) => f.geometry) },
        {
          pointToLayer: (f, ll) => L.marker(ll, { icon: L.divIcon({ className: 'inv-icon', html: esc(f.properties.ID), iconSize: [30, 18] }) }),
          onEachFeature: (f, l) => {
            const p = f.properties;
            l.bindPopup(`<b>${esc(p.ID)}</b> ${esc(p['Breach point / village'])}<br>${esc(p.Date)} · ${esc(p.Event)}<br>${esc(p.River)} · ${esc(p.Union)}, ${esc(p.Upazila)}<br><i>${esc(p['Coordinate quality'])}</i>`);
          },
        },
      ).addTo(m);
      ctl.addOverlay(reaches, 'Embankment reaches (susceptibility)');
      ctl.addOverlay(inv, 'Breach inventory');
      if (refs.sw26) {
        const gauge = L.marker([refs.sw26.lat, refs.sw26.lon], { icon: L.divIcon({ className: 'gauge-icon', html: 'SW26', iconSize: [40, 18] }) }).bindPopup(
          `<b>BWDB gauge SW26</b> ${esc(refs.sw26.name)}<br>Max 2022–2025: ${refs.sw26.record_max.max} m MSL (${refs.sw26.record_max.date})`,
        );
        gauge.addTo(m);
        ctl.addOverlay(gauge, 'SW26 gauge');
      }
    });
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  // Records layer
  useEffect(() => {
    const g = recLayer.current;
    if (!g) return;
    g.clearLayers();
    for (const r of recs) {
      const f = FORM_BY_CODE[r.form];
      const link = `<a href="#/rec/${encodeURIComponent(r.record_id)}">${esc(r.record_id)}</a>`;
      const tr = r.data.track?.points;
      if (r.form === 'FLOOD' && tr?.length >= 2) {
        const ll = tr.map((p: any) => [p.lat, p.lon]) as L.LatLngExpression[];
        (r.data.track.closed ? L.polygon(ll, { color: f.color, weight: 3, fillOpacity: 0.15 }) : L.polyline(ll, { color: f.color, weight: 3 })).bindPopup(`${f.icon} ${link}<br>${r.data.track_length_m ?? ''} m ${r.data.area_km2 != null ? `· ${r.data.area_km2} km²` : ''}`).addTo(g);
      }
      for (const key of ['end_a', 'end_b', 'line']) {
        const pts = r.data[key];
        if (Array.isArray(pts) && pts.length >= 2) L.polyline(pts.map((p: any) => [p.lat, p.lon]), { color: f.color, weight: 4, dashArray: key === 'line' ? undefined : '4 4' }).addTo(g);
      }
      if (r.gps) {
        L.circleMarker([r.gps.lat, r.gps.lon], { radius: 8, color: '#fff', weight: 2, fillColor: f.color, fillOpacity: 1 })
          .bindPopup(`${f.icon} ${esc(tl(f.short))}<br>${link}<br>${esc(r.created_local.slice(0, 16).replace('T', ' '))} · ${esc(r.surveyor)}${r.status === 'draft' ? '<br><i>draft</i>' : ''}`)
          .addTo(g);
      }
    }
  }, [recs]);

  // Live position
  useEffect(() => {
    const m = map.current;
    if (!m || !fix) return;
    const ll: L.LatLngExpression = [fix.lat, fix.lon];
    if (!me.current) {
      me.current = {
        c: L.circle(ll, { radius: fix.accuracy, color: '#1976d2', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(m),
        m: L.circleMarker(ll, { radius: 7, color: '#fff', weight: 3, fillColor: '#1976d2', fillOpacity: 1 }).addTo(m),
      };
    } else {
      me.current.m.setLatLng(ll);
      me.current.c.setLatLng(ll).setRadius(fix.accuracy);
    }
    if (follow) m.panTo(ll);
  }, [fix, follow]);

  return (
    <div className="map-page">
      <div ref={el} className="map" />
      <div className="map-tools">
        <button className={`btn ${follow ? 'primary' : ''}`} onClick={() => (setFollow(!follow), fix && map.current?.setView([fix.lat, fix.lon], Math.max(map.current.getZoom(), 16)))}>
          ◎ {t('my_position')} {fix ? `±${fix.accuracy.toFixed(0)} m` : ''}
        </button>
      </div>
      <div className="map-legend">
        {FORMS.filter((f) => recs.some((r) => r.form === f.code)).map((f) => (
          <span key={f.code}>
            <i style={{ background: f.color }} /> {tl(f.short)}
          </span>
        ))}
        {Object.entries(CLASS_COLOR).map(([k, c]) => (
          <span key={k}>
            <i className="small-dot" style={{ background: c }} /> {k}
          </span>
        ))}
      </div>
    </div>
  );
}

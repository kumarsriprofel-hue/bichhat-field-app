import proj4 from 'proj4';

const UTM45N = '+proj=utm +zone=45 +datum=WGS84 +units=m +no_defs';
const R_EARTH = 6371008.8;

export interface LatLon {
  lat: number;
  lon: number;
}

export const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** WGS 84 lat/lon → UTM zone 45N (EPSG:32645) easting/northing in metres. */
export function toUtm45(lat: number, lon: number): { e: number; n: number } {
  const [e, n] = proj4('WGS84', UTM45N, [lon, lat]);
  return { e, n };
}

export function fromUtm45(e: number, n: number): LatLon {
  const [lon, lat] = proj4(UTM45N, 'WGS84', [e, n]);
  return { lat, lon };
}

/** Great-circle distance (m). */
export function distanceM(a: LatLon, b: LatLon): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLon = (b.lon - a.lon) * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface NamedPoint extends LatLon {
  id: string;
}

export function nearest(p: LatLon, pts: NamedPoint[]): { id: string; distance_m: number } | null {
  let best: { id: string; distance_m: number } | null = null;
  for (const q of pts) {
    const d = distanceM(p, q);
    if (!best || d < best.distance_m) best = { id: q.id, distance_m: d };
  }
  return best;
}

/** Length of a polyline (m), summed great-circle segments. */
export function polylineLengthM(pts: LatLon[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += distanceM(pts[i - 1], pts[i]);
  return s;
}

/** Area of a closed polygon (km²), shoelace formula on UTM 45N coordinates. */
export function polygonAreaKm2(pts: LatLon[]): number {
  if (pts.length < 3) return 0;
  const xy = pts.map((p) => toUtm45(p.lat, p.lon));
  let a = 0;
  for (let i = 0; i < xy.length; i++) {
    const j = (i + 1) % xy.length;
    a += xy[i].e * xy[j].n - xy[j].e * xy[i].n;
  }
  return Math.abs(a) / 2 / 1e6;
}

/** Bearing from a to b (degrees clockwise from true north). */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const toRad = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * toRad) * Math.cos(b.lat * toRad);
  const x =
    Math.cos(a.lat * toRad) * Math.sin(b.lat * toRad) -
    Math.sin(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.cos((b.lon - a.lon) * toRad);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export interface Fix extends LatLon {
  accuracy: number;
  altitude: number | null;
  time: number;
}

/**
 * Average several GPS fixes. Position is the arithmetic mean; spread is the RMS
 * distance of the fixes from the mean (m). Reported accuracy is the median of the
 * accuracies the device reported (it is NOT reduced by averaging).
 */
export function averageFixes(fixes: Fix[]): { lat: number; lon: number; accuracy: number; spread_m: number; n: number; altitude: number | null } {
  if (!fixes.length) throw new Error('no fixes');
  const n = fixes.length;
  const lat = fixes.reduce((s, f) => s + f.lat, 0) / n;
  const lon = fixes.reduce((s, f) => s + f.lon, 0) / n;
  const spread = Math.sqrt(fixes.reduce((s, f) => s + distanceM(f, { lat, lon }) ** 2, 0) / n);
  const accs = fixes.map((f) => f.accuracy).sort((a, b) => a - b);
  const median = n % 2 ? accs[(n - 1) / 2] : (accs[n / 2 - 1] + accs[n / 2]) / 2;
  const alts = fixes.map((f) => f.altitude).filter((a): a is number => a != null);
  return { lat, lon, accuracy: median, spread_m: spread, n, altitude: alts.length ? alts.reduce((a, b) => a + b, 0) / alts.length : null };
}

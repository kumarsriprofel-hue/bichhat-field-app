// Offline base-map tiles. OpenStreetMap's tile policy forbids bulk downloading, so we fetch a
// modest set: the whole study area at zoom 10–14 plus zoom 15–17 within a radius of a chosen
// centre. Two parallel requests, skipping tiles that are already cached.
import { STUDY_BBOX } from './lib/constants';

export const TILE_CACHE = 'osm-tiles';
const URL_T = (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

function lon2x(lon: number, z: number) {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}
function lat2y(lat: number, z: number) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}
function bboxTiles(b: { south: number; north: number; west: number; east: number }, z: number) {
  const out: [number, number, number][] = [];
  for (let x = lon2x(b.west, z); x <= lon2x(b.east, z); x++) for (let y = lat2y(b.north, z); y <= lat2y(b.south, z); y++) out.push([z, x, y]);
  return out;
}

export function tileList(centerLat: number, centerLon: number, radiusKm: number) {
  const tiles: [number, number, number][] = [];
  for (let z = 10; z <= 14; z++) tiles.push(...bboxTiles(STUDY_BBOX, z));
  const dLat = radiusKm / 111.32;
  const dLon = radiusKm / (111.32 * Math.cos((centerLat * Math.PI) / 180));
  const local = { south: centerLat - dLat, north: centerLat + dLat, west: centerLon - dLon, east: centerLon + dLon };
  for (let z = 15; z <= 17; z++) tiles.push(...bboxTiles(local, z));
  return tiles.map(([z, x, y]) => URL_T(z, x, y));
}

export async function cachedTileCount(): Promise<number> {
  if (!('caches' in window)) return 0;
  const c = await caches.open(TILE_CACHE);
  return (await c.keys()).length;
}

export async function downloadTiles(urls: string[], onProgress: (done: number, failed: number) => void, signal: AbortSignal) {
  const cache = await caches.open(TILE_CACHE);
  let i = 0;
  let done = 0;
  let failed = 0;
  async function worker() {
    while (i < urls.length && !signal.aborted) {
      const url = urls[i++];
      try {
        if (!(await cache.match(url))) {
          const res = await fetch(url, { mode: 'cors', signal });
          if (!res.ok) throw new Error(String(res.status));
          await cache.put(url, res);
          await new Promise((r) => setTimeout(r, 100)); // be gentle with the OSM servers
        }
        done++;
      } catch {
        if (signal.aborted) return;
        failed++;
      }
      onProgress(done, failed);
    }
  }
  await Promise.all([worker(), worker()]);
}

export async function clearTiles() {
  await caches.delete(TILE_CACHE);
}

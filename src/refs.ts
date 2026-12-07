import { BICHHAT } from './lib/constants';
import { distanceM, nearest, NamedPoint } from './lib/geo';
import type { RefData } from './types';

export interface InventoryItem {
  id: string;
  props: Record<string, string>;
  lat: number | null;
  lon: number | null;
}
export interface Refs {
  reaches: any; // GeoJSON FeatureCollection
  inventory: any;
  reachPts: NamedPoint[];
  invItems: InventoryItem[];
  invPts: NamedPoint[];
  /** null when the (purchased) SW26 file was not bundled with this build */
  sw26: { name: string; lat: number; lon: number; record_max: { date: string; max: number }; byDate: Record<string, { max: number; min: number }> } | null;
}

let cache: Promise<Refs> | null = null;

export function loadRefs(): Promise<Refs> {
  if (cache) return cache;
  const base = import.meta.env.BASE_URL;
  cache = Promise.all([
    fetch(`${base}data/reaches.geojson`).then((r) => r.json()),
    fetch(`${base}data/inventory.geojson`).then((r) => r.json()),
    fetch(`${base}data/sw26.json`).then((r) => r.json()),
  ]).then(([reaches, inventory, sw]) => {
    const reachPts: NamedPoint[] = reaches.features.map((f: any) => ({ id: f.properties.seg_id, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
    const invItems: InventoryItem[] = inventory.features.map((f: any) => ({
      id: f.properties.ID,
      props: f.properties,
      lat: f.geometry ? f.geometry.coordinates[1] : null,
      lon: f.geometry ? f.geometry.coordinates[0] : null,
    }));
    const invPts = invItems.filter((i) => i.lat != null).map((i) => ({ id: i.id, lat: i.lat!, lon: i.lon! }));
    const byDate: Record<string, { max: number; min: number }> = {};
    for (const d of sw.daily) byDate[d.date] = { max: d.max, min: d.min };
    const sw26 = sw.available === false || !sw.daily?.length ? null : { name: sw.name, lat: sw.lat, lon: sw.lon, record_max: sw.record_max, byDate };
    return { reaches, inventory, reachPts, invItems, invPts, sw26 };
  });
  cache.catch(() => (cache = null));
  return cache;
}

export function refDataFor(refs: Refs, lat: number, lon: number): RefData {
  const p = { lat, lon };
  const r = nearest(p, refs.reachPts);
  const i = nearest(p, refs.invPts);
  return {
    nearest_seg_id: r?.id ?? null,
    nearest_seg_dist_m: r ? Math.round(r.distance_m * 10) / 10 : null,
    nearest_inv_id: i?.id ?? null,
    nearest_inv_dist_m: i ? Math.round(i.distance_m * 10) / 10 : null,
    dist_bichhat_m: Math.round(distanceM(p, BICHHAT) * 10) / 10,
  };
}

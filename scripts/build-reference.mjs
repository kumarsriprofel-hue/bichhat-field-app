// Converts the raw reference files in data/raw/ into small WGS 84 GeoJSON / JSON
// files in public/data/ that the app loads and caches for offline use.
// Run with: npm run data   (also runs automatically before dev and build)
import fs from 'node:fs';
import path from 'node:path';
import proj4 from 'proj4';
import * as XLSX from 'xlsx';

const RAW = 'data/raw';
const OUT = 'public/data';
fs.mkdirSync(OUT, { recursive: true });

const UTM45N = '+proj=utm +zone=45 +datum=WGS84 +units=m +no_defs';
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// 1. Embankment reaches (segment centre points, EPSG:32645 -> EPSG:4326)
const seg = JSON.parse(fs.readFileSync(path.join(RAW, 'segments_susceptibility_utm45n.geojson'), 'utf8'));
const segCrs = seg.crs?.properties?.name ?? '';
if (!segCrs.includes('32645')) throw new Error(`Unexpected CRS in reaches file: ${segCrs}`);
const reaches = {
  type: 'FeatureCollection',
  name: 'embankment_reaches',
  source: 'segments_susceptibility_utm45n.geojson (converted from EPSG:32645)',
  features: seg.features.map((f) => {
    if (f.geometry.type !== 'Point') throw new Error('Reach geometry is not a Point');
    const [lon, lat] = proj4(UTM45N, 'WGS84', f.geometry.coordinates);
    return {
      type: 'Feature',
      properties: f.properties,
      geometry: { type: 'Point', coordinates: [round(lon, 7), round(lat, 7)] },
    };
  }),
};
fs.writeFileSync(path.join(OUT, 'reaches.geojson'), JSON.stringify(reaches));

// 2. Breach inventory (all rows; only rows with coordinates get a geometry)
const inv = XLSX.read(fs.readFileSync(path.join(RAW, 'Breach_Inventory_Satkhira_v2.xlsx')));
const rows = XLSX.utils.sheet_to_json(inv.Sheets['Breach_List'], { defval: '', raw: false });
const invFeatures = rows
  .filter((r) => String(r.ID).trim() !== '')
  .map((r) => {
    const lat = parseFloat(r.Latitude);
    const lon = parseFloat(r.Longitude);
    const has = Number.isFinite(lat) && Number.isFinite(lon);
    const props = {};
    for (const [k, v] of Object.entries(r)) props[k] = typeof v === 'string' ? v.trim() : v;
    return {
      type: 'Feature',
      properties: props,
      geometry: has ? { type: 'Point', coordinates: [round(lon, 7), round(lat, 7)] } : null,
    };
  });
fs.writeFileSync(
  path.join(OUT, 'inventory.geojson'),
  JSON.stringify({ type: 'FeatureCollection', name: 'breach_inventory', source: 'Breach_Inventory_Satkhira_v2.xlsx', features: invFeatures }),
);

// 3. SW26 gauge (BWDB daily high/low, mMSL). Purchased data: kept out of the public repository.
//    If the file is missing, an empty placeholder is written and the app hides SW26 values.
const SW26_FILE = path.join(RAW, 'Water_Level_Daily_High-Low_(Tidal)_SW26_2607123636.xlsx');
let daily = [];
let max = null;
if (fs.existsSync(SW26_FILE)) {
  const sw = XLSX.read(fs.readFileSync(SW26_FILE));
  const swRows = XLSX.utils.sheet_to_json(sw.Sheets[sw.SheetNames[0]], { header: 1, raw: true });
  const header = swRows.find((r) => String(r[2] ?? '').includes('Daily Max WL'));
  if (!header || !String(header[2]).includes('mMSL')) throw new Error('SW26 header with mMSL not found');
  const latRow = swRows.flat().find((c) => String(c ?? '').startsWith('Latitude:'));
  const lonRow = swRows.flat().find((c) => String(c ?? '').startsWith('Longitude:'));
  daily = swRows
    .filter((r) => typeof r[0] === 'number' && typeof r[1] === 'string')
    .map((r) => {
      const [d, m, y] = r[1].split('/');
      return { date: `${y}-${m}-${d}`, max: r[2], min: r[3], avg: r[4] };
    });
  max = daily.reduce((a, r) => (r.max > a.max ? r : a));
  fs.writeFileSync(
    path.join(OUT, 'sw26.json'),
    JSON.stringify({
      station: 'SW26',
      name: 'Protapnagar',
      river: 'Betna-Kholpetua',
      lat: parseFloat(String(latRow).split(':')[1]),
      lon: parseFloat(String(lonRow).split(':')[1]),
      datum: 'mMSL',
      source: 'BWDB Hydroinformatics and Flood Forecasting Circle, Daily High-Low (Tidal), 2022-2025',
      record_max: max,
      daily,
    }),
  );

} else {
  fs.writeFileSync(path.join(OUT, 'sw26.json'), JSON.stringify({ station: 'SW26', available: false, daily: [] }));
}

console.log(
  `reference data: ${reaches.features.length} reaches, ${invFeatures.length} inventory records ` +
    `(${invFeatures.filter((f) => f.geometry).length} with coordinates), ${daily.length} SW26 days, ${max ? `max ${max.max} m MSL on ${max.date}` : '(SW26 file not present)'}`,
);

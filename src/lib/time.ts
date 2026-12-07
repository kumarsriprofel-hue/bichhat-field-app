// Bangladesh Standard Time is UTC+06:00 all year (no daylight saving).
const DHAKA_OFFSET_MIN = 6 * 60;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** ISO-8601 with +06:00 offset, e.g. 2026-12-14T09:05:12+06:00 */
export function dhakaIso(d: Date = new Date()): string {
  const t = new Date(d.getTime() + DHAKA_OFFSET_MIN * 60000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}+06:00`;
}

export function utcIso(d: Date = new Date()): string {
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** YYYY-MM-DD in Dhaka time */
export function dhakaDate(d: Date = new Date()): string {
  return dhakaIso(d).slice(0, 10);
}

/** YYYYMMDD in Dhaka time (used in record IDs) */
export function dhakaYmd(d: Date = new Date()): string {
  return dhakaDate(d).replace(/-/g, '');
}

export function dhakaHm(d: Date = new Date()): string {
  return dhakaIso(d).slice(11, 16);
}

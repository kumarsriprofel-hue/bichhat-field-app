function isNativeApp() {
  return !!(window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
}

/**
 * Saves a generated file. In a browser it downloads normally. In the Android app (where browser
 * downloads do nothing) it writes the file to the phone, keeps a copy in Documents/Bichhat when
 * Android allows it, and opens the share menu (Drive, Files, WhatsApp, e-mail…).
 */
export async function downloadBlob(blob: Blob, name: string): Promise<void> {
  if (isNativeApp()) return saveNative(blob, name);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function saveNative(blob: Blob, name: string) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  // Written in pieces so large exports with many photos do not run out of memory.
  const write = async (path: string, directory: (typeof Directory)[keyof typeof Directory]) => {
    const CHUNK = 3 * 1024 * 1024; // multiple of 3 bytes, so each piece is valid base64 on its own
    for (let off = 0; off < blob.size || off === 0; off += CHUNK) {
      const data = await toBase64(blob.slice(off, off + CHUNK));
      if (off === 0) await Filesystem.writeFile({ path, data, directory, recursive: true });
      else await Filesystem.appendFile({ path, data, directory });
      if (blob.size === 0) break;
    }
    return (await Filesystem.getUri({ path, directory })).uri;
  };
  const uri = await write(`exports/${name}`, Directory.Cache);
  try {
    await write(`Bichhat/${name}`, Directory.Documents);
  } catch {
    /* some Android versions refuse; the share menu below still lets the user save it */
  }
  try {
    await Share.share({ title: name, files: [uri], dialogTitle: name });
  } catch (e) {
    if (!/cancel/i.test(String((e as Error)?.message ?? e))) throw e;
  }
}

function toBase64(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] ?? '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  const h = await crypto.subtle.digest('SHA-256', buf as BufferSource);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function csvCell(v: any): string {
  if (v == null) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(cols: string[], rows: Record<string, any>[]): string {
  return [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n') + '\r\n';
}

export function extFor(mime: string, fallback = 'bin') {
  const m: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a' };
  return m[mime.split(';')[0]] ?? fallback;
}

export function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  const t = new Date(d.getTime() + 6 * 3600000);
  return `${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}-${p(t.getUTCHours())}${p(t.getUTCMinutes())}`;
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db';
import { useT } from '../i18n';
import { useHeading } from '../hooks';
import { dhakaIso, utcIso } from '../lib/time';
import { round } from '../lib/geo';
import type { Audio, Option, Photo, Rec } from '../types';

async function makeThumb(file: Blob, max = 800): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('thumb failed'))), 'image/jpeg', 0.7));
}

function quickFix(): Promise<GeolocationPosition | null> {
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(res, () => res(null), { enableHighAccuracy: true, maximumAge: 15000, timeout: 8000 });
  });
}

function useObjectUrl(b: Blob | undefined) {
  const url = useMemo(() => (b ? URL.createObjectURL(b) : ''), [b]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  return url;
}

function Thumb({ p, kinds, canRemove }: { p: Photo; kinds?: Option[]; canRemove: boolean }) {
  const { t, tl } = useT();
  const url = useObjectUrl(p.thumb);
  const [big, setBig] = useState(false);
  return (
    <div className="thumb">
      <img src={url} alt={p.caption || p.photo_id} onClick={() => setBig(!big)} className={big ? 'big' : ''} />
      <div className="thumb-meta">
        #{p.n} · {p.time_local.slice(11, 16)} {p.bearing_deg != null ? `· ${Math.round(p.bearing_deg)}°` : ''}
      </div>
      {kinds && (
        <select value={p.kind} onChange={(e) => db.photos.update(p.photo_id, { kind: e.target.value })}>
          {kinds.map((k) => (
            <option key={k.v} value={k.v}>
              {tl(k.l)}
            </option>
          ))}
        </select>
      )}
      <input placeholder={t('caption')} value={p.caption} onChange={(e) => db.photos.update(p.photo_id, { caption: e.target.value })} />
      {canRemove && (
        <button className="btn tiny" onClick={() => db.photos.delete(p.photo_id)}>
          {t('remove')}
        </button>
      )}
    </div>
  );
}

export function PhotoBlock({ rec, kinds }: { rec: Rec; kinds?: Option[] }) {
  const { t } = useT();
  const photos = useLiveQuery(() => db.photos.where('record_id').equals(rec.record_id).sortBy('n'), [rec.record_id]) ?? [];
  const heading = useHeading();
  const inp = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    const bearing = heading.current;
    const pos = await quickFix();
    try {
      for (const f of Array.from(files)) {
        const n = (await db.photos.where('record_id').equals(rec.record_id).count()) + 1;
        const now = new Date();
        const ph: Photo = {
          photo_id: uid(),
          record_id: rec.record_id,
          n,
          kind: kinds?.[0]?.v ?? '',
          caption: '',
          time_utc: utcIso(now),
          time_local: dhakaIso(now),
          lat: pos ? round(pos.coords.latitude, 7) : rec.gps?.lat ?? null,
          lon: pos ? round(pos.coords.longitude, 7) : rec.gps?.lon ?? null,
          acc_m: pos ? round(pos.coords.accuracy, 1) : rec.gps?.acc_m ?? null,
          bearing_deg: bearing == null ? null : round(bearing, 1),
          mime: f.type || 'image/jpeg',
          original_name: f.name,
          original: f,
          thumb: await makeThumb(f),
          demo: rec.demo,
        };
        await db.photos.add(ph);
      }
    } catch (e) {
      alert(`Photo could not be saved: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      if (inp.current) inp.current.value = '';
    }
  }

  return (
    <div className="card">
      <div className="card-title">
        📷 {t('photos')} ({photos.length})
      </div>
      <div className="thumbs">
        {photos.map((p) => (
          <Thumb key={p.photo_id} p={p} kinds={kinds} canRemove={rec.status === 'draft'} />
        ))}
      </div>
      <input ref={inp} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFiles(e.target.files)} />
      <button className="btn big" disabled={busy} onClick={() => inp.current?.click()}>
        {busy ? '…' : `📷 ${t('add_photo')}`}
      </button>
    </div>
  );
}

function AudioItem({ a }: { a: Audio }) {
  const url = useObjectUrl(a.blob);
  return (
    <li>
      #{a.n} · {a.time_local.slice(11, 16)} · {a.duration_s.toFixed(0)} s
      <audio controls src={url} />
    </li>
  );
}

export function AudioBlock({ rec, allowed }: { rec: Rec; allowed: boolean }) {
  const { t } = useT();
  const items = useLiveQuery(() => db.audio.where('record_id').equals(rec.record_id).sortBy('n'), [rec.record_id]) ?? [];
  const mr = useRef<MediaRecorder | null>(null);
  const [rec_, setRec] = useState(false);
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (!rec_) return;
    const id = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [rec_]);

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const m = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const t0 = Date.now();
      m.ondataavailable = (e) => chunks.push(e.data);
      m.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunks, { type: m.mimeType || 'audio/webm' });
        const n = (await db.audio.where('record_id').equals(rec.record_id).count()) + 1;
        const now = new Date();
        await db.audio.add({ audio_id: uid(), record_id: rec.record_id, n, time_utc: utcIso(now), time_local: dhakaIso(now), duration_s: (Date.now() - t0) / 1000, mime: blob.type, blob, demo: rec.demo });
      };
      m.start(1000);
      mr.current = m;
      setSecs(0);
      setRec(true);
    } catch (e) {
      alert(`Microphone not available: ${(e as Error).message}`);
    }
  }
  function stop() {
    mr.current?.stop();
    mr.current = null;
    setRec(false);
  }

  return (
    <div className="card">
      <div className="card-title">🎙 {t('audio')}</div>
      {items.length > 0 && (
        <ul className="audio-list">
          {items.map((a) => (
            <AudioItem key={a.audio_id} a={a} />
          ))}
        </ul>
      )}
      {!allowed ? (
        <div className="muted">{t('audio_needs_consent')}</div>
      ) : rec_ ? (
        <button className="btn danger big" onClick={stop}>
          ■ {t('stop_audio')} ({secs} s)
        </button>
      ) : (
        <button className="btn big" onClick={start}>
          🎙 {t('record_audio')}
        </button>
      )}
    </div>
  );
}

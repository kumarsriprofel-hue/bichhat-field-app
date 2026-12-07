import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { Settings } from './db';
import type { Fix } from './lib/geo';

export const SettingsCtx = createContext<{ s: Settings; update: (p: Partial<Settings>) => Promise<void> }>(null as any);
export const useSettings = () => useContext(SettingsCtx);

export function toFix(p: GeolocationPosition): Fix {
  return { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, altitude: p.coords.altitude, time: p.timestamp };
}

/** Live GPS stream while `active` is true. */
export function useGeoWatch(active: boolean) {
  const [fix, setFix] = useState<Fix | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    if (!('geolocation' in navigator)) {
      setError('unavailable');
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setFix(toFix(p));
        setError(null);
      },
      (e) => setError(e.code === 1 ? 'denied' : e.message || 'error'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active]);
  return { fix, error };
}

/** Compass heading in degrees from true/magnetic north, if the device provides it. */
export function useHeading() {
  const ref = useRef<number | null>(null);
  useEffect(() => {
    const onAbs = (e: DeviceOrientationEvent) => {
      if (e.alpha != null) ref.current = (360 - e.alpha) % 360;
    };
    const onRel = (e: any) => {
      if (typeof e.webkitCompassHeading === 'number') ref.current = e.webkitCompassHeading;
      else if (e.absolute && e.alpha != null) ref.current = (360 - e.alpha) % 360;
    };
    window.addEventListener('deviceorientationabsolute' as any, onAbs as any, true);
    window.addEventListener('deviceorientation', onRel, true);
    return () => {
      window.removeEventListener('deviceorientationabsolute' as any, onAbs as any, true);
      window.removeEventListener('deviceorientation', onRel, true);
    };
  }, []);
  return ref;
}

/** Keep the screen on (track recording). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: any = null;
    let cancelled = false;
    const get = () =>
      (navigator as any).wakeLock
        .request('screen')
        .then((l: any) => {
          if (cancelled) l.release();
          else lock = l;
        })
        .catch(() => {});
    get();
    const onVis = () => document.visibilityState === 'visible' && get();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      lock?.release?.();
    };
  }, [active]);
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} kB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function navigate(path: string) {
  location.hash = path;
}

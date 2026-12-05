/** Stamped by CI (APP_VERSION=0.1.<run>) — "dev" for local builds. */
export const APP_VERSION: string = (import.meta.env.VITE_APP_VERSION as string) || 'dev';
/** Where updates (and the download website) live. Empty = self-updates off (set VITE_UPDATE_BASE to your own server to enable). */
export const UPDATE_BASE = (import.meta.env.VITE_UPDATE_BASE as string) || '';

/** "0.1.42" → comparable number; "dev" → 0 */
export function vnum(v?: string): number {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? '');
  return m ? Number(m[1]) * 1e8 + Number(m[2]) * 1e5 + Number(m[3]) : 0;
}

export interface VersionInfo {
  version: string;
  /** oldest PC app (hub) level / Android app level this bundle works with */
  minHub: number;
  minNative: number;
  hub: { level: number; url: string };
  android: { level: number; url: string };
  notes?: string;
}

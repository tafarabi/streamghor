/**
 * Auto-update for every StreamGhor:
 *  • Android phone / TV : downloads the new app bundle in the background, switches on next launch
 *  • PC app (hub)        : the hub itself keeps the UI fresh (apps/hub/src/updater.ts); here we
 *                          only offer "reload" when it has a newer UI ready
 *  • When the installed APK / exe itself is too old for the newest features, show a notice.
 */
import { APP_VERSION, UPDATE_BASE, vnum, type VersionInfo } from './version';
import { isAndroid, platform } from './platform';
import { useStore } from './store';

const CHECK_EVERY = 6 * 3600_000;

async function latest(): Promise<VersionInfo | null> {
  if (!UPDATE_BASE) return null; // no update server configured → self-updates disabled
  try {
    const r = await fetch(`${UPDATE_BASE}/app/version.json?t=${Date.now()}`, { cache: 'no-store' });
    return r.ok ? ((await r.json()) as VersionInfo) : null;
  } catch {
    return null;
  }
}

/** the installed APK's version name, e.g. "0.11.0"; null off Android */
export async function nativeVersion(): Promise<string | null> {
  if (!isAndroid()) return null;
  try {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    return (await CapacitorUpdater.current()).native || null;
  } catch {
    return null;
  }
}

/** the installed APK's level (the minor number of its version: 0.11.0 → 11); 99 off Android */
export async function nativeLevel(): Promise<number> {
  if (!isAndroid()) return 99;
  try {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    return Number(((await CapacitorUpdater.current()).native || '0.0.0').split('.')[1]) || 0;
  } catch {
    return 0;
  }
}

export type UpdateResult = 'updated' | 'latest' | 'needApk' | 'off';

/** now = the user pressed "Check for update": switch to the new version at once instead of on the next start */
async function androidUpdate(v: VersionInfo, now = false): Promise<UpdateResult> {
  const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
  const cur = await CapacitorUpdater.current();
  const nativeLevel = Number((cur.native || '0.0.0').split('.')[1]) || 0;
  if (nativeLevel < v.android.level) useStore.setState({ nativeUpdate: { url: v.android.url, kind: 'android' } });
  if (nativeLevel < v.minNative) return 'needApk'; // this APK is too old for the new bundle → needs a new APK
  const running = cur.bundle.version === 'builtin' ? APP_VERSION : cur.bundle.version;
  if (vnum(v.version) <= vnum(running)) return 'latest';
  // the background check may already have downloaded it
  const have = (await CapacitorUpdater.list()).bundles.find((b) => b.version === v.version && (b.status === 'pending' || b.status === 'success'));
  const b = have ?? (await CapacitorUpdater.download({ url: `${UPDATE_BASE}/app/bundle.zip?v=${v.version}`, version: v.version }));
  if (now) await CapacitorUpdater.set({ id: b.id }); // reloads the app into the new version
  else await CapacitorUpdater.next({ id: b.id }); // used the next time the app starts
  return 'updated';
}

/** Settings → "Check for update" (Android). Throws when offline / the update site can't be reached. */
export async function updateNow(): Promise<UpdateResult> {
  if (!UPDATE_BASE || !isAndroid()) return 'off';
  const v = await latest();
  if (!v) throw new Error('update site unreachable');
  return androidUpdate(v, true);
}

async function hubUpdate(v: VersionInfo) {
  const r = await fetch('/hub-info').then((x) => x.json() as Promise<{ level?: number; webVersion?: string }>).catch(() => null);
  if (!r) return;
  if ((r.level ?? 1) < v.hub.level) useStore.setState({ nativeUpdate: { url: v.hub.url, kind: 'pc' } });
  // the hub downloaded a newer UI than the one on screen → offer a reload
  if (r.webVersion && vnum(r.webVersion) > vnum(APP_VERSION)) useStore.setState({ uiUpdateReady: true });
}

export async function checkForUpdates() {
  const v = await latest();
  if (!v) return;
  try {
    if (isAndroid()) await androidUpdate(v);
    else if (platform() === 'hub') await hubUpdate(v);
  } catch {
    /* never let updates break the app */
  }
}

export async function initUpdater() {
  if (isAndroid()) {
    try {
      const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
      await CapacitorUpdater.notifyAppReady(); // tells the updater this bundle works (else it rolls back)
    } catch {
      /* plugin missing in very old APKs */
    }
  }
  setTimeout(checkForUpdates, 8000);
  setInterval(checkForUpdates, CHECK_EVERY);
}

/**
 * Offline downloads (Android only). Saves a direct-file stream to app storage with the
 * Capacitor Filesystem plugin and plays it back with no network. Streams that only play in a
 * site's web player (format 'web') or segmented live/HLS are not downloadable.
 */
import { Filesystem, Directory } from '@capacitor/filesystem';
import type { PluginListenerHandle } from '@capacitor/core';
import type { MediaFile } from '@janala/core';
import { db } from './db';
import { isAndroid } from './platform';

export interface Download {
  id: string;
  title: string;
  label?: string; // e.g. "S1 E3"
  poster?: string;
  url: string; // source
  name: string;
  path: string; // relative path in Directory.Data
  uri?: string; // native file:// uri, set when done
  size?: number;
  got?: number; // bytes saved so far
  speed?: number; // bytes per second, averaged over the last second or so
  progress: number; // 0..1
  status: 'downloading' | 'done' | 'error';
  error?: string;
  ts: number;
}

const KEY = 'downloads';
let list: Download[] = [];
let loaded = false;
const listeners = new Set<() => void>();
const active = new Map<string, PluginListenerHandle>(); // id -> progress listener

function emit() {
  for (const l of listeners) l();
}
async function persist() {
  await db.set(KEY, list);
  emit();
}

export const downloads = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  snapshot(): Download[] {
    if (!loaded) {
      loaded = true;
      void db.get<Download[]>(KEY).then((v) => {
        // any download still "downloading" from a previous run was interrupted → mark error
        list = (v ?? []).map((d) => (d.status === 'downloading' ? { ...d, status: 'error' as const } : d));
        emit();
      });
    }
    return list;
  },
};

/** Can this file be saved for offline? Direct files only (not web-player or live/HLS streams). */
export function canDownload(f: MediaFile): boolean {
  return isAndroid() && f.format !== 'web' && f.format !== 'hls' && f.format !== 'dash';
}

const extOf = (name: string, url: string) => (name.match(/\.(mkv|mp4|avi|webm|m4v|mov|ts)$/i)?.[1] || url.match(/\.(mkv|mp4|avi|webm|m4v|mov|ts)(?:\?|$)/i)?.[1] || 'mp4').toLowerCase();

export async function startDownload(meta: { title: string; label?: string; poster?: string }, file: MediaFile): Promise<void> {
  if (!canDownload(file)) throw new Error('This source cannot be downloaded (web-player or live stream).');
  if (list.some((x) => x.url === file.url && x.status !== 'error')) throw new Error('Already in Downloads');
  const id = String(Date.now()) + Math.random().toString(36).slice(2, 7);
  const path = `downloads/${id}.${extOf(file.name, file.url)}`;
  const d: Download = { id, title: meta.title, label: meta.label, poster: meta.poster, url: file.url, name: file.name, path, progress: 0, status: 'downloading', ts: Date.now() };
  list = [d, ...list];
  await persist();

  // progress ticks arrive ~10x a second: redraw only, write to storage on real state changes
  const update = (patch: Partial<Download>, save = true) => {
    list = list.map((x) => (x.id === id ? { ...x, ...patch } : x));
    if (save) void persist();
    else emit();
  };

  let mark = { t: Date.now(), got: 0, speed: 0 };
  const handle = await Filesystem.addListener('progress', (e: { url: string; bytes: number; contentLength: number }) => {
    if (e.url !== file.url) return;
    // shortcut: the plugin counts in 32-bit ints, so past 2 GB it reports size 0 and negative bytes;
    // use the size from the server listing and unwrap the counter (correct up to 4 GB)
    const total = e.contentLength > 0 ? e.contentLength : file.size;
    const got = e.bytes < 0 ? e.bytes + 4294967296 : e.bytes;
    const now = Date.now();
    if (now - mark.t >= 1000) {
      // half old, half new: steady enough to read, still follows a real change within a few seconds
      const fresh = ((got - mark.got) * 1000) / (now - mark.t);
      mark = { t: now, got, speed: mark.speed ? (mark.speed + fresh) / 2 : fresh };
    }
    update({ got, speed: mark.speed, size: total, progress: total ? Math.min(1, got / total) : 0 }, false);
  });
  active.set(id, handle);

  try {
    // the plugin does not create the parent folder for a download, so make it first
    await Filesystem.mkdir({ path: 'downloads', directory: Directory.Data, recursive: true }).catch(() => {});
    await Filesystem.downloadFile({ url: file.url, path, directory: Directory.Data, progress: true });
    const { uri } = await Filesystem.getUri({ directory: Directory.Data, path });
    update({ status: 'done', progress: 1, uri, speed: undefined });
  } catch (e) {
    update({ status: 'error', error: e instanceof Error ? e.message : String(e) });
  } finally {
    await active.get(id)?.remove().catch(() => {});
    active.delete(id);
  }
}

export async function removeDownload(id: string): Promise<void> {
  const d = list.find((x) => x.id === id);
  await active.get(id)?.remove().catch(() => {});
  active.delete(id);
  if (d) await Filesystem.deleteFile({ path: d.path, directory: Directory.Data }).catch(() => {});
  list = list.filter((x) => x.id !== id);
  await persist();
}

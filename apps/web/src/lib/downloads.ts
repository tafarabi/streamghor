/**
 * Offline downloads (Android only), done by the app's own background service through the
 * Downloader plugin: a download keeps going when the app is in the background, and shows in the
 * notification bar. This file keeps the list and asks the service how each one is doing.
 * Streams that only play in a site's web player (format 'web') or segmented live/HLS are not downloadable.
 */
import { registerPlugin } from '@capacitor/core';
import type { MediaFile } from '@streamghor/core';
import { db } from './db';
import { isAndroid } from './platform';

export interface Download {
  id: string;
  /** the download service's own number for it; missing on files saved by an older version */
  dmId?: number;
  title: string;
  label?: string; // e.g. "S1 E3"
  poster?: string;
  url: string; // source
  name: string;
  /** older versions only: path inside the app's private storage */
  path?: string;
  uri?: string; // native file:// address, set when done
  size?: number;
  got?: number; // bytes saved so far
  speed?: number; // bytes per second
  progress: number; // 0..1
  status: 'downloading' | 'done' | 'error';
  /** paused by the system: no network, or waiting to retry */
  waiting?: boolean;
  /** in line behind three running downloads */
  queued?: boolean;
  error?: string;
  ts: number;
}

interface State {
  id: number;
  status: 'queued' | 'downloading' | 'waiting' | 'done' | 'error';
  reason: number;
  got: number;
  size: number;
  uri: string | null;
}
interface DownloaderPlugin {
  start(o: { url: string; name: string; title: string }): Promise<{ id: number }>;
  query(o: { ids: number[] }): Promise<{ items: State[] }>;
  remove(o: { id?: number; path?: string }): Promise<void>;
  prune(o: { keep: number[] }): Promise<{ removed: number }>;
}
const Downloader = registerPlugin<DownloaderPlugin>('Downloader');

const KEY = 'downloads';
let list: Download[] = [];
let loading: Promise<void> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();
const marks = new Map<string, { t: number; got: number }>(); // for the speed

function emit() {
  for (const l of listeners) l();
}
async function persist() {
  await db.set(KEY, list);
  emit();
}

/** the service's reason numbers → words a person can act on */
function why(reason: number): string {
  if (reason === 1004) return 'Connection lost. Delete it and try again';
  if (reason === 1006) return 'Not enough storage space';
  if (reason === 1007) return 'No storage available';
  if (reason === 1008) return 'The server cannot continue this download';
  if (reason >= 400 && reason < 600) return `The server answered ${reason}`;
  return `Error ${reason}`;
}

/** Ask the download service about everything still running; stops itself when nothing is. */
async function poll() {
  const running = list.filter((d) => d.status === 'downloading' && d.dmId !== undefined);
  if (!running.length) {
    if (timer) clearInterval(timer);
    timer = null;
    return;
  }
  let items: State[];
  try {
    items = (await Downloader.query({ ids: running.map((d) => d.dmId!) })).items;
  } catch {
    return; // plugin busy or missing: try again on the next tick
  }
  const byId = new Map(items.map((s) => [s.id, s]));
  const now = Date.now();
  let changed = false; // a status change is saved; plain progress only redraws
  list = list.map((d) => {
    if (d.status !== 'downloading' || d.dmId === undefined) return d;
    const s = byId.get(d.dmId);
    if (!s) {
      // cancelled from the notification bar, or cleared by the system
      changed = true;
      return { ...d, status: 'error' as const, error: 'Cancelled', speed: undefined };
    }
    if (s.status === 'done') {
      changed = true;
      marks.delete(d.id);
      return { ...d, status: 'done' as const, progress: 1, got: s.size, size: s.size, uri: s.uri ?? undefined, speed: undefined, waiting: false, queued: false };
    }
    if (s.status === 'error') {
      changed = true;
      marks.delete(d.id);
      return { ...d, status: 'error' as const, error: why(s.reason), speed: undefined, waiting: false };
    }
    const m = marks.get(d.id);
    let speed = d.speed;
    if (!m) marks.set(d.id, { t: now, got: s.got });
    else if (now - m.t >= 1000) {
      // half old, half new: steady enough to read, still follows a real change within a few seconds
      const fresh = Math.max(0, ((s.got - m.got) * 1000) / (now - m.t));
      speed = speed ? (speed + fresh) / 2 : fresh;
      marks.set(d.id, { t: now, got: s.got });
    }
    const size = s.size > 0 ? s.size : d.size;
    return { ...d, got: s.got, size, progress: size ? Math.min(1, s.got / size) : 0, speed: s.status === 'downloading' ? speed : 0, waiting: s.status === 'waiting', queued: s.status === 'queued' };
  });
  if (changed) void persist();
  else emit();
}

/** Reads the saved list once. Everything that changes the list waits for this first. */
function load(): Promise<void> {
  return (loading ??= db.get<Download[]>(KEY).then((v) => {
    // a "downloading" entry from the older in-app downloader died with the app; the service's own keep running
    list = (v ?? []).map((d) => (d.status === 'downloading' && d.dmId === undefined ? { ...d, status: 'error' as const, error: 'Interrupted' } : d));
    emit();
    watch();
    // a download the list no longer knows (deleted while an older version could not cancel it) is stopped and removed
    if (isAndroid()) void Downloader.prune({ keep: list.flatMap((d) => (d.dmId === undefined ? [] : [d.dmId])) }).catch(() => {});
  }));
}

function watch() {
  if (!timer && isAndroid()) timer = setInterval(() => void poll(), 1000);
}

export const downloads = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  snapshot(): Download[] {
    void load();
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
  await load(); // or starting one from a title page would overwrite the saved list
  if (list.some((x) => x.url === file.url && x.status !== 'error')) throw new Error('Already in Downloads');
  const id = String(Date.now()) + Math.random().toString(36).slice(2, 7);
  const { id: dmId } = await Downloader.start({ url: file.url, name: `${id}.${extOf(file.name, file.url)}`, title: meta.label ? `${meta.title} ${meta.label}` : meta.title });
  list = [{ id, dmId, title: meta.title, label: meta.label, poster: meta.poster, url: file.url, name: file.name, size: file.size, progress: 0, status: 'downloading', ts: Date.now() }, ...list];
  await persist();
  watch();
}

/** Cancels it if it is still running, deletes the file, and takes it off the list. */
export async function removeDownload(id: string): Promise<void> {
  await load();
  const d = list.find((x) => x.id === id);
  if (d) await Downloader.remove({ id: d.dmId, path: d.path }).catch(() => {});
  marks.delete(id);
  list = list.filter((x) => x.id !== id);
  await persist();
}

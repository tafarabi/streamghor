/**
 * Movie / series details (IMDb rating, story, genres, cast, poster) with no API key:
 * Cinemeta — the free, public IMDb-based catalogue used by Stremio.
 * Falls back to the community directory (TMDB) when Cinemeta has nothing.
 */
import { pickMatch, type Meta } from '@streamghor/core';
import { directory } from './directory';
import { tmdb } from './tmdb';

const CINEMETA = localStorage.getItem('streamghor:cinemeta') || 'https://v3-cinemeta.strem.io';

interface CMeta {
  id: string;
  name: string;
  type?: string;
  poster?: string;
  background?: string;
  description?: string;
  releaseInfo?: string;
  year?: string | number;
  imdbRating?: string;
  genres?: string[];
  genre?: string[];
  cast?: string[];
  director?: string[] | string;
  runtime?: string;
  trailers?: { source: string; type?: string }[];
  trailerStreams?: { ytId: string }[];
}

async function getJson<T>(url: string, ms = 9000): Promise<T | null> {
  const r = await getJsonOnce<T>(url, ms);
  if (r.ok || !r.network || !url.startsWith('https:')) return r.data;
  // old TVs can't check some newer https certificates → same address over plain http
  return (await getJsonOnce<T>('http:' + url.slice(6), ms)).data;
}

async function getJsonOnce<T>(url: string, ms: number): Promise<{ ok: boolean; network: boolean; data: T | null }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    return { ok: r.ok, network: false, data: r.ok ? ((await r.json()) as T) : null };
  } catch {
    return { ok: false, network: true, data: null };
  } finally {
    clearTimeout(t);
  }
}

const yearOf = (m: CMeta) => Number(String(m.releaseInfo ?? m.year ?? '').slice(0, 4)) || undefined;

export async function cinemeta(q: string, year: number | undefined, type: string): Promise<Meta | null> {
  const kind = type === 'series' ? 'series' : 'movie';
  const search = await getJson<{ metas?: CMeta[] }>(`${CINEMETA}/catalog/${kind}/top/search=${encodeURIComponent(q)}.json`);
  // a series folder carries the season's year, Cinemeta the first-air year: score the year strictly only for films
  const hit = search?.metas && pickMatch(search.metas, q, year, (m) => ({ name: m.name, year: yearOf(m) }), kind === 'movie');
  if (!hit) return null;
  const full = (await getJson<{ meta?: CMeta }>(`${CINEMETA}/meta/${kind}/${hit.id}.json`))?.meta ?? hit;
  const rating = Number(full.imdbRating);
  const director = Array.isArray(full.director) ? full.director : full.director ? [full.director] : undefined;
  return {
    imdbId: hit.id,
    title: full.name,
    year: yearOf(full) ?? year,
    poster: full.poster?.replace(/^http:/, 'https:'),
    backdrop: full.background?.replace(/^http:/, 'https:'),
    overview: full.description,
    rating: rating > 0 ? Math.round(rating * 10) / 10 : undefined,
    genres: full.genres ?? full.genre,
    cast: full.cast?.slice(0, 6),
    director: director?.slice(0, 2),
    runtime: full.runtime,
    trailer: full.trailerStreams?.[0]?.ytId ?? full.trailers?.find((x) => !x.type || x.type === 'Trailer')?.source,
  };
}

/** Best available details: Cinemeta first (no key), then TMDB (your key), then the directory. */
export async function fetchMeta(q: string, year: number | undefined, type: string): Promise<Meta | null> {
  const a = await cinemeta(q, year, type);
  if (a?.overview && a.poster) return a;
  const b = (await tmdb(q, year, type)) ?? (await directory.meta(q, year, type));
  if (!a) return b;
  // keep Cinemeta's fields, fill the gaps (poster, overview, ...) from the fallback
  return b ? { ...b, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)) } : a;
}

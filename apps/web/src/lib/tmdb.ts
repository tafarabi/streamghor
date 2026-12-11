/**
 * TMDB fallback for covers/details — fills in titles Cinemeta misses (new & regional films,
 * Bangla/Hindi). Needs a free TMDB v3 API key: set VITE_TMDB_KEY at build time, or paste one
 * into Settings (stored as 'streamghor:tmdb'). No key = this source is simply skipped.
 */
import { pickMatch, type Meta } from '@streamghor/core';

const KEY = () => localStorage.getItem('streamghor:tmdb') || (import.meta.env.VITE_TMDB_KEY as string) || '';
const IMG = 'https://image.tmdb.org/t/p';

interface TmdbItem {
  id: number;
  title?: string; // movie
  name?: string; // tv
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
}
interface TmdbDetail extends TmdbItem {
  overview?: string;
  vote_average?: number;
  runtime?: number;
  episode_run_time?: number[];
  genres?: { name: string }[];
  credits?: { cast?: { name: string }[]; crew?: { job: string; name: string }[] };
  created_by?: { name: string }[];
  videos?: { results?: { site: string; type: string; key: string }[] };
}

async function get<T>(path: string, params: Record<string, string> = {}, ms = 9000): Promise<T | null> {
  const key = KEY();
  if (!key) return null;
  const q = new URLSearchParams({ api_key: key, ...params }).toString();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(`https://api.themoviedb.org/3${path}?${q}`, { signal: ctrl.signal });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const yr = (i: TmdbItem) => Number((i.release_date || i.first_air_date || '').slice(0, 4)) || undefined;

async function searchKind(kind: 'movie' | 'tv', q: string, year?: number): Promise<TmdbItem | undefined> {
  // don't pin the search by year for TV (season year != first-air year); score strictly only for movies
  const params: Record<string, string> = kind === 'movie' && year ? { query: q, year: String(year) } : { query: q };
  const r = await get<{ results?: TmdbItem[] }>(`/search/${kind}`, params);
  return r?.results && pickMatch(r.results, q, year, (m) => ({ name: m.title || m.name || '', year: yr(m) }), kind === 'movie');
}

export async function tmdb(q: string, year: number | undefined, type: string): Promise<Meta | null> {
  if (!KEY()) return null;
  // try the given type first, then the other — BDIX servers often list a series under "movies"
  const order: ('movie' | 'tv')[] = type === 'series' ? ['tv', 'movie'] : ['movie', 'tv'];
  let kind = order[0];
  let found = await searchKind(kind, q, year);
  if (!found) {
    kind = order[1];
    found = await searchKind(kind, q, year);
  }
  if (!found) return null;
  const d = await get<TmdbDetail>(`/${kind}/${found.id}`, { append_to_response: 'credits,videos' });
  const m = d ?? found;
  const director = (d?.created_by?.map((c) => c.name) ?? d?.credits?.crew?.filter((c) => c.job === 'Director').map((c) => c.name) ?? []).slice(0, 2);
  const yt = d?.videos?.results?.find((v) => v.site === 'YouTube' && v.type === 'Trailer')?.key;
  return {
    title: m.title || m.name || q,
    year: yr(m) ?? year,
    poster: m.poster_path ? `${IMG}/w500${m.poster_path}` : undefined,
    backdrop: m.backdrop_path ? `${IMG}/w1280${m.backdrop_path}` : undefined,
    overview: d?.overview || undefined,
    rating: d?.vote_average ? Math.round(d.vote_average * 10) / 10 : undefined,
    genres: d?.genres?.map((g) => g.name),
    cast: d?.credits?.cast?.slice(0, 6).map((c) => c.name),
    director: director.length ? director : undefined,
    runtime: d?.runtime ? `${d.runtime} min` : d?.episode_run_time?.[0] ? `${d.episode_run_time[0]} min` : undefined,
    trailer: yt,
  };
}

export const hasTmdbKey = () => !!KEY();

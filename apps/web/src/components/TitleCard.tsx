import type { Title } from '@streamghor/core';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { t } from '../lib/i18n';
import { useStore } from '../lib/store';
import { F } from './ui';

// quiet, deep tints for titles that have no cover picture
const TINTS = ['from-[#22315a] to-[#0d1529]', 'from-[#33284f] to-[#130f24]', 'from-[#17403f] to-[#0a1a1d]', 'from-[#463420] to-[#17110a]', 'from-[#43243a] to-[#170c14]'];

/** Poster with a fallback chain: TMDB → server poster → folder guesses → a clean generated card. */
export function Poster({ title, className = '' }: { title: Title; className?: string }) {
  // each https picture gets a plain-http twin right after it: old TVs that can't check a newer
  // https certificate still show the cover
  const list = ([title.meta?.poster, title.poster, ...title.posterCandidates].filter(Boolean) as string[]).flatMap((u) =>
    u.startsWith('https:') ? [u, 'http:' + u.slice(6)] : [u],
  );
  const [i, setI] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const src = list[i];
  if (!src)
    return (
      // text pinned with absolute positioning (not flex), so the old-TV aspect-ratio
      // fallback in postcss.config.js can't push it around
      <div className={`relative overflow-hidden bg-gradient-to-br ${TINTS[title.title.length % TINTS.length]} ${className}`}>
        <div className="absolute -right-2 -top-4 select-none text-[5.5rem] font-extrabold leading-none text-white/[.07]">{title.title.trim().charAt(0).toUpperCase()}</div>
        <div className="absolute inset-x-0 bottom-0 p-2.5">
          <div className="mb-1.5 h-0.5 w-5 rounded-full bg-brand" />
          <div className="line-clamp-3 text-[0.8125rem] font-bold leading-tight">{title.title}</div>
        </div>
      </div>
    );
  return (
    <div className={`poster-wrap overflow-hidden ${loaded ? 'is-loaded' : ''} ${className}`}>
      <img
        key={src}
        src={src}
        alt={title.title}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false);
          setI(i + 1);
        }}
        className={`poster-img h-full w-full object-cover ${loaded ? 'is-loaded' : ''}`}
      />
    </div>
  );
}

/**
 * One title: cover on top, name and year underneath (always readable, also on touch screens).
 * `fluid` fills its grid cell; otherwise it has the fixed width a scrolling row needs.
 */
export function TitleCard({ title, wide = false, fluid = false, index = 0, focusKey }: { title: Title; wide?: boolean; fluid?: boolean; index?: number; focusKey?: string }) {
  const nav = useNavigate();
  const prog = useStore((s) => Object.entries(s.progress).find(([k]) => k.startsWith(title.key + '|'))?.[1]);
  const isNew = title.addedAt && Date.now() - title.addedAt < 7 * 864e5;
  const width = fluid ? 'w-full min-w-0' : wide ? 'w-[16.25rem] shrink-0 md:w-[18.75rem]' : 'w-[7.6rem] shrink-0 sm:w-[8.75rem] md:w-[10rem] lg:w-[11rem]';
  return (
    <F
      focusKey={focusKey}
      onPress={() => {
        try {
          sessionStorage.setItem('streamghor:last-title', title.key);
        } catch {
          /* no storage */
        }
        nav('/title/' + encodeURIComponent(title.key));
      }}
      style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}
      className={`group relative animate-cardIn text-left transition-transform duration-300 ease-out ${width} [&.is-focused]:z-10 [&.is-focused]:scale-[1.06]`}
    >
      <div className="relative overflow-hidden rounded-2xl bg-ink-800 shadow-card ring-1 ring-white/[.07] transition-shadow duration-300 group-hover:ring-white/25 group-[.is-focused]:shadow-focus group-[.is-focused]:ring-0">
        <Poster title={title} className={`w-full ${wide ? 'aspect-video' : 'aspect-[2/3]'}`} />
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-1.5">
          {isNew ? <span className="rounded-md bg-brand px-1.5 py-0.5 text-[0.5625rem] font-extrabold uppercase tracking-wide text-ink-950">{t('newBadge')}</span> : <span />}
          {title.quality && (
            <span className="rounded-md border border-white/10 bg-ink-950/75 px-1.5 py-0.5 text-[0.5625rem] font-bold tracking-wide text-white/90">{title.quality === '2160p' ? '4K' : title.quality.replace('p', 'P')}</span>
          )}
        </div>
        {prog && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
            <div className="h-full bg-brand" style={{ width: `${Math.min(100, (prog.pos / prog.dur) * 100)}%` }} />
          </div>
        )}
      </div>
      <div className="mt-2 px-0.5">
        <div className="truncate text-[0.8125rem] font-semibold leading-tight text-white/90">{title.meta?.title ?? title.title}</div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[0.6875rem] text-white/45">
          {title.year && <span>{title.year}</span>}
          {title.meta?.rating ? (
            <span className="inline-flex items-center gap-0.5 text-brand/90">
              <Star className="h-2.5 w-2.5 fill-current" />
              {title.meta.rating}
            </span>
          ) : null}
          {title.sources.length > 1 && <span className="truncate">{title.sources.length} servers</span>}
        </div>
      </div>
    </F>
  );
}

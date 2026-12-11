import type { Title } from '@streamghor/core';
import { Info, Laptop, Play, Plus, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Row } from '../components/Row';
import { BackdropMotion } from '../components/BackdropMotion';
import { Poster } from '../components/TitleCard';
import { Button, Empty, Zone } from '../components/ui';
import { canBrowseServers } from '../lib/http';
import { t, useLang } from '../lib/i18n';
import { isTV } from '../lib/platform';
import { useStore } from '../lib/store';

function Hero({ titles }: { titles: Title[] }) {
  const nav = useNavigate();
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  // while a trailer is playing the banner waits (rotates after ~40 s instead of 9 s)
  const [playing, setMoving] = useState(false);
  // phones keep the 9 s pace even with a trailer playing: waiting 40 s there looked like the banner never moved
  const moving = playing && (isTV() || !matchMedia('(hover: none)').matches);
  const title = titles[i % titles.length];
  // rotate every 9 s; pause while the remote/mouse is on the hero so "Play" never changes under you
  useEffect(() => {
    if (titles.length < 2 || hold) return;
    const t = setInterval(() => document.visibilityState === 'visible' && setI((x) => (x + 1) % titles.length), moving ? 40000 : 9000);
    return () => clearInterval(t);
  }, [titles.length, hold, moving, i]);
  const touch = useRef<{ x: number; y: number } | null>(null);
  if (!title) return null;
  const m = title.meta;
  const go = () => nav('/title/' + encodeURIComponent(title.key));
  return (
    <div
      className="relative mx-4 mt-1 h-[56vh] min-h-[23rem] overflow-hidden rounded-[1.75rem] ring-1 ring-white/10 [contain:paint] md:mx-0 md:mt-0 md:h-[82vh] md:w-full md:rounded-none md:ring-0"
      // only a real mouse or the TV remote pauses it: on phones Play keeps focus and a tap fakes a mouseenter, so it never rotated
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHold(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setHold(false)}
      onFocusCapture={() => isTV() && setHold(true)}
      onBlurCapture={() => isTV() && setHold(false)}
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const s = touch.current;
        touch.current = null;
        if (!s || titles.length < 2) return;
        const dx = e.changedTouches[0].clientX - s.x;
        const dy = e.changedTouches[0].clientY - s.y;
        // a sideways swipe, not a page scroll
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) setI((x) => (x + (dx < 0 ? 1 : titles.length - 1)) % titles.length);
      }}
    >
      <div key={title.key} className="absolute inset-0 animate-fadeIn">
        <BackdropMotion title={title} delay={3500} onPlaying={setMoving} />
        {!m?.backdrop && (
          <div className="absolute bottom-[24%] right-[8%] hidden aspect-[2/3] h-[62%] rotate-[4deg] animate-cardIn overflow-hidden rounded-3xl shadow-2xl ring-1 ring-white/20 md:block">
            <Poster title={title} className="h-full w-full" />
          </div>
        )}
      </div>
      <div className="absolute inset-0 hidden bg-gradient-to-r from-ink-950 via-ink-950/60 to-transparent md:block" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/35 to-transparent md:via-transparent md:to-ink-950/40" />
      <Zone className="absolute bottom-5 left-5 right-5 max-w-2xl md:bottom-[22%] md:left-12 md:right-4">
        <div key={title.key} className="animate-pageIn">
          <div className="mb-2 flex items-center gap-2 text-[0.6875rem] font-bold uppercase tracking-[.2em] text-brand">
            {title.type === 'series' ? 'Series' : 'Film'}
            {title.quality && <span className="rounded border border-white/25 px-1.5 py-0.5 tracking-normal text-white/80">{title.quality}</span>}
            {title.addedAt && Date.now() - title.addedAt < 7 * 864e5 && <span className="rounded bg-brand px-1.5 py-0.5 tracking-normal text-ink-950">{t('newBadge')}</span>}
          </div>
          <h1 className="line-clamp-2 text-[1.75rem] font-extrabold leading-[1.1] drop-shadow-2xl md:text-6xl">{m?.title ?? title.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-white/80 md:mt-3 md:text-sm">
            {title.year && <span>{title.year}</span>}
            {m?.rating && (
              <span className="inline-flex items-center gap-1 font-bold text-brand">
                <Star className="h-3.5 w-3.5 fill-current" />
                {m.rating}
              </span>
            )}
            {m?.genres?.slice(0, 3).map((g) => (
              <span key={g} className="text-white/60">
                {g}
              </span>
            ))}
          </div>
          {m?.overview && <p className="mt-3 line-clamp-2 max-w-xl text-[0.8125rem] leading-relaxed text-white/70 md:mt-4 md:line-clamp-3 md:text-base md:text-white/80">{m.overview}</p>}
        </div>
        <div className="mt-4 flex items-center gap-2.5 md:mt-6 md:gap-3">
          <Button autoFocus icon={<Play className="h-5 w-5 fill-current" />} onPress={go} className="flex-1 md:flex-none md:px-8 md:text-base">
            {t('play')}
          </Button>
          <Button variant="glass" icon={<Info className="h-5 w-5" />} onPress={go} className="flex-1 md:flex-none md:text-base">
            {t('moreInfo')}
          </Button>
        </div>
        {titles.length > 1 && (
          <div className="mt-4 flex justify-center gap-1.5 md:mt-6 md:justify-start" aria-hidden>
            {titles.map((x, j) => (
              <button
                key={x.key}
                tabIndex={-1}
                onClick={() => setI(j)}
                className={`h-1.5 overflow-hidden rounded-full bg-white/25 transition-all duration-500 ${j === i % titles.length ? 'w-8' : 'w-1.5 hover:bg-white/50'}`}
              >
                {j === i % titles.length && !hold && <span key={moving ? 'm' : 's'} className="block h-full origin-left bg-brand" style={{ animation: `progress ${moving ? 40 : 9}s linear both` }} />}
              </button>
            ))}
          </div>
        )}
      </Zone>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-8 px-4 pt-4 md:px-12 md:pt-[50vh]">
      <div className="h-[56vh] min-h-[23rem] rounded-[1.75rem] bg-white/[.04] md:hidden" />
      {[0, 1, 2].map((r) => (
        <div key={r}>
          <div className="mb-3 h-6 w-48 rounded bg-white/5" />
          <div className="flex gap-3 overflow-hidden">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="relative aspect-[2/3] w-[7.6rem] shrink-0 overflow-hidden rounded-2xl bg-white/5 md:w-[10rem]">
                <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/5 to-transparent" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Home() {
  useLang();
  const nav = useNavigate();
  const rows = useStore((s) => s.rows);
  const ready = useStore((s) => s.ready);
  const scanning = useStore((s) => s.scan.active || s.servers.some((x) => x.enabled !== false && x.reachable === undefined));
  // up to 6 featured titles: trending/new ones with artwork first
  const heroes = useMemo(() => {
    const pool = rows.find((r) => r.id === 'trending')?.items ?? rows.find((r) => r.id === 'new')?.items ?? [];
    const withArt = pool.filter((x) => x.meta?.backdrop);
    return (withArt.length >= 3 ? withArt : [...withArt, ...pool.filter((x) => !x.meta?.backdrop)]).filter((x) => !x.tags.includes('CAM')).slice(0, 6);
  }, [rows]);

  if (!canBrowseServers())
    return (
      <Empty
        icon={<Laptop className="h-8 w-8" />}
        title={t('needApp')}
        sub={t('needAppSub')}
        action={
          <a className="mt-2 rounded-2xl bg-gradient-to-b from-brand-400 to-brand-500 px-6 py-3 font-bold text-ink-950 shadow-gold" href="https://github.com/tafarabi/streamghor/releases/latest">
            Download
          </a>
        }
      />
    );
  if (!rows.length) return !ready || scanning ? <Skeleton /> : <Empty icon={<Plus className="h-8 w-8" />} title={t('emptyTitle')} sub={t('emptySub')} action={<Button autoFocus onPress={() => nav('/servers')}>{t('addServer')}</Button>} />;

  return (
    <div className="pb-6">
      {heroes.length > 0 && <Hero titles={heroes} />}
      <div className="relative z-10 mt-6 md:-mt-32">
        {rows.map((r) => (
          <Row key={r.id} row={r} />
        ))}
      </div>
    </div>
  );
}

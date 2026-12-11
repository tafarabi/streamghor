import type { Episode, MediaFile } from '@streamghor/core';
import { ArrowLeft, Download, ExternalLink, Film, Play, Server, Star, X, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { norm } from '@streamghor/core';
import { Poster } from '../components/TitleCard';
import { Button, Chip, Empty, F, Spinner, Zone } from '../components/ui';
import { ensureMeta, resolveTitle, type SourceOption } from '../lib/engine';
import { t, useLang } from '../lib/i18n';
import { backGuard, openExternal } from '../lib/native';
import { setPlayback, type Playback } from './Player';
import { BackdropMotion } from '../components/BackdropMotion';
import { useStore, toast } from '../lib/store';
import { canDownload, startDownload } from '../lib/downloads';

function fmtSize(b?: number) {
  if (!b) return '';
  return b > 1e9 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB';
}

export function TitlePage() {
  useLang();
  const nav = useNavigate();
  const { key = '' } = useParams();
  const title = useStore((s) => s.catalog.find((x) => x.key === decodeURIComponent(key)));
  const progress = useStore((s) => s.progress);
  const [opts, setOpts] = useState<SourceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState(0);
  const [season, setSeason] = useState<number | null>(null);
  const [trailer, setTrailer] = useState(false);
  // the phone's Back button closes the trailer first
  useEffect(() => {
    if (!trailer) return;
    backGuard.fn = () => (setTrailer(false), true);
    return () => {
      backGuard.fn = null;
    };
  }, [trailer]);

  useEffect(() => {
    if (!title) return;
    ensureMeta(title);
    setOpts([]);
    setLoading(true);
    resolveTitle(title, (o) => setOpts((p) => [...p, o].sort((a, b) => (a.server.latencyMs ?? 9e9) - (b.server.latencyMs ?? 9e9)))).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title?.key]);

  const cur = opts[sel];
  const seasons = useMemo(() => [...new Set(cur?.episodes?.map((e) => e.season) ?? [])], [cur]);
  const curSeason = season ?? seasons[0] ?? 1;

  if (!title) return <Empty icon={<Server className="h-8 w-8" />} title={t('noResults')} />;
  const m = title.meta;

  const toPlayback = (file: MediaFile, label: string, alternatives: MediaFile[], ep?: Episode): Playback => {
    const pkey = `${title.key}|${ep ? `${ep.season}x${ep.episode}` : 'movie'}`;
    const eps = [...(cur?.episodes ?? [])].sort((a, b) => a.season - b.season || a.episode - b.episode);
    const i = ep ? eps.findIndex((e) => e.season === ep.season && e.episode === ep.episode) : -1;
    const nx = i >= 0 ? eps[i + 1] : undefined;
    return {
      file, alternatives, title: m?.title ?? title.title, label, progressKey: pkey, poster: m?.backdrop, imdbId: m?.imdbId, type: title.type, season: ep?.season, episode: ep?.episode,
      next: nx?.files[0] ? () => toPlayback(nx.files[0], `S${nx.season} E${nx.episode}`, nx.files.slice(1), nx) : undefined,
    };
  };
  const play = (file: MediaFile, label: string, alternatives: MediaFile[], ep?: Episode) => {
    setPlayback(toPlayback(file, label, alternatives, ep));
    nav('/play');
  };
  const dl = async (file: MediaFile, label?: string) => {
    try {
      await startDownload({ title: title.title, label, poster: m?.poster ?? title.poster }, file);
      toast(t('downloadStarted'));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('cantDownload'), 'err');
    }
  };

  const bestMovie = () => {
    const all = opts.flatMap((o) => o.files);
    if (all.length) play(all[0], title.title, all.slice(1));
  };
  const firstEp = cur?.episodes?.[0];
  const resumeEntry = Object.entries(progress).filter(([k]) => k.startsWith(title.key + '|')).sort((a, b) => b[1].at - a[1].at)[0];

  return (
    <div className="relative min-h-screen pb-10">
      {trailer && m?.trailer && (
        <Zone trap className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/95 p-3">
          <F autoFocus onPress={() => setTrailer(false)} title={t('close')} className="absolute right-4 top-[calc(env(safe-area-inset-top)+1rem)] grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-white/10 text-white [&.is-focused]:bg-white [&.is-focused]:text-black">
            <X className="h-5 w-5" />
          </F>
          <iframe
            title={t('trailer')}
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(m.trailer)}?autoplay=1&playsinline=1&rel=0`}
            allow="autoplay; encrypted-media; fullscreen"
            allowFullScreen
            className="aspect-video w-full max-w-5xl rounded-2xl border-0 bg-black"
          />
        </Zone>
      )}
      <div className="absolute inset-x-0 top-0 h-[52vh] overflow-hidden [contain:paint] md:h-[80vh]">
        <BackdropMotion title={title} files={opts.flatMap((o) => o.files)} delay={1800} className={m?.backdrop ? 'opacity-70' : ''} />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/75 to-ink-950/25" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-ink-950/95 via-ink-950/50 to-transparent" />
      </div>

      <Zone className="relative px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] md:px-12 md:pt-10">
        <F onPress={() => nav(-1)} title={t('back')} className="grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-ink-950/60 text-white backdrop-blur [&.is-focused]:bg-white [&.is-focused]:text-black">
          <ArrowLeft className="h-5 w-5" />
        </F>
        <div className="mt-[18vh] grid grid-cols-[7rem_minmax(0,1fr)] items-start gap-x-4 gap-y-5 md:mt-6 md:grid-cols-[16rem_minmax(0,1fr)] md:gap-x-10">
          <Poster title={title} className="aspect-[2/3] w-full animate-cardIn rounded-2xl shadow-2xl ring-1 ring-white/10 md:row-span-2" />
          <div className="min-w-0 animate-fadeUp self-end md:self-start">
            <h1 className="line-clamp-3 text-[1.375rem] font-extrabold leading-tight md:line-clamp-none md:text-5xl">{m?.title ?? title.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[0.8125rem] text-white/70 md:mt-3 md:text-sm">
              {title.year && <span>{title.year}</span>}
              {m?.rating && (
                <span className="inline-flex items-center gap-1 font-bold text-brand">
                  <Star className="h-3.5 w-3.5 fill-current" />
                  {m.rating}
                </span>
              )}
              {m?.runtime && <span>{m.runtime}</span>}
              {title.quality && <span className="rounded border border-white/25 px-1.5 text-xs font-semibold text-white/85">{title.quality}</span>}
              {title.tags.filter((x) => x !== 'HEVC').slice(0, 4).map((g) => (
                <span key={g} className="rounded bg-white/10 px-2 py-0.5 text-xs">
                  {g}
                </span>
              ))}
              {m?.genres?.slice(0, 3).map((g) => (
                <span key={g} className="text-white/55">
                  {g}
                </span>
              ))}
            </div>
          </div>
          <div className="col-span-2 min-w-0 max-w-3xl animate-fadeUp md:col-span-1 md:col-start-2">
            {(m?.overview || cur?.overview) && <p className="text-[0.875rem] leading-relaxed text-white/75 md:text-base">{m?.overview || cur?.overview}</p>}
            {(m?.director?.length || m?.cast?.length) && (
              <div className="mt-3 space-y-1 text-sm text-white/60">
                {m?.director?.length ? (
                  <p>
                    <span className="text-white/40">{t('director')}:</span> {m.director.join(', ')}
                  </p>
                ) : null}
                {m?.cast?.length ? (
                  <p className="line-clamp-2">
                    <span className="text-white/40">{t('cast')}:</span> {m.cast.join(', ')}
                  </p>
                ) : null}
              </div>
            )}

            <div className="mt-5 flex gap-2.5 md:mt-6 md:gap-3">
              {title.type === 'movie' ? (
                <Button autoFocus disabled={!opts.length} icon={loading && !opts.length ? <Spinner className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />} onPress={bestMovie} className="flex-1 md:flex-none md:px-10 md:text-base">
                  {resumeEntry ? t('resume') : t('play')}
                </Button>
              ) : (
                firstEp && (
                  <Button autoFocus icon={<Play className="h-5 w-5 fill-current" />} onPress={() => play(firstEp.files[0], firstEp.title, firstEp.files.slice(1), firstEp)} className="flex-1 md:flex-none md:px-10 md:text-base">
                    {t('play')} S{firstEp.season} E{firstEp.episode}
                  </Button>
                )
              )}
              {m?.trailer && (
                <Button variant="glass" icon={<Film className="h-5 w-5" />} onPress={() => setTrailer(true)} className="shrink-0 px-4">
                  {t('trailer')}
                </Button>
              )}
              {cur?.files[0] && (
                <Button variant="glass" icon={<ExternalLink className="h-5 w-5" />} onPress={() => openExternal(cur.files[0].url, title.title)} className="shrink-0 px-4">
                  <span className="hidden sm:inline">{t('openExternal')}</span>
                </Button>
              )}
            </div>

            {/* servers & qualities */}
            <h3 className="section-label mt-7">{t('chooseServer')}</h3>
            <Zone className="mt-3 flex flex-wrap gap-2">
              {opts.map((o, i) => (
                <F
                  key={o.server.id + i}
                  onPress={() => (setSel(i), setSeason(null))}
                  className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm ${
                    i === sel ? 'border-brand/60 bg-brand/10' : 'border-white/[.08] bg-white/[.04] hover:bg-white/10'
                  } [&.is-focused]:border-white [&.is-focused]:bg-white [&.is-focused]:text-black`}
                >
                  <Zap className={`h-4 w-4 ${(o.server.latencyMs ?? 999) < 150 ? 'text-bd-green' : 'text-amber-400'}`} />
                  <span className="font-semibold">{o.server.name}</span>
                  <span className="opacity-60">{o.server.latencyMs ?? '?'} ms</span>
                </F>
              ))}
              {loading && <Spinner className="m-2 h-5 w-5" />}
            </Zone>

            {title.type === 'movie' && cur && (
              <Zone className="mt-4 space-y-2">
                {cur.files.map((f) => (
                  <div key={f.url} className="flex items-center gap-2">
                    <F
                      onPress={() => play(f, title.title, cur.files.filter((x) => x !== f))}
                      className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-white/[.07] bg-white/[.04] px-3 py-2.5 text-left hover:bg-white/10 [&.is-focused]:bg-white [&.is-focused]:text-black"
                    >
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand/15 text-brand"><Play className="h-3.5 w-3.5 fill-current" /></span>
                      <span className="min-w-0 flex-1 truncate text-sm">{f.format === 'web' ? t('openSite') : f.name}</span>
                      <span className="shrink-0 text-xs opacity-60">{[f.quality, fmtSize(f.size)].filter(Boolean).join(' · ')}</span>
                    </F>
                    {canDownload(f) && (
                      <F onPress={() => dl(f)} title={t('downloads')} className="grid h-[3.25rem] w-12 shrink-0 place-items-center rounded-2xl border border-white/[.07] bg-white/[.04] text-white/70 hover:bg-white/10 [&.is-focused]:bg-white [&.is-focused]:text-black">
                        <Download className="h-5 w-5" />
                      </F>
                    )}
                  </div>
                ))}
              </Zone>
            )}

            {cur?.episodes && (
              <>
                <h3 className="section-label mt-7">{t('episodes')}</h3>
                {seasons.length > 1 && (
                  <Zone className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
                    {seasons.map((s) => (
                      <Chip key={s} active={s === curSeason} onPress={() => setSeason(s)}>
                        {t('season')} {s}
                      </Chip>
                    ))}
                  </Zone>
                )}
                <Zone className="mt-3 grid gap-2 sm:grid-cols-2">
                  {cur.episodes
                    .filter((e) => e.season === curSeason)
                    .map((e) => {
                      const p = progress[`${title.key}|${e.season}x${e.episode}`];
                      return (
                        <div key={e.season + 'x' + e.episode + e.files[0]?.url} className="flex items-center gap-2">
                        <F
                          onPress={() => play(e.files[0], `S${e.season} E${e.episode}`, e.files.slice(1), e)}
                          className="relative flex min-w-0 flex-1 items-center gap-3 overflow-hidden rounded-2xl border border-white/[.07] bg-white/[.04] px-3 py-2.5 text-left hover:bg-white/10 [&.is-focused]:bg-white [&.is-focused]:text-black"
                        >
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand/15 text-sm font-bold text-brand">{e.episode}</span>
                          <span className="min-w-0 flex-1 truncate text-sm">
                            {t('episode')} {e.episode}
                            {e.title && norm(e.title) !== norm(title.title) && !/^(episode|ep)\s*\d+$/i.test(e.title) ? <span className="opacity-60"> · {e.title}</span> : null}
                          </span>
                          {p && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-brand" style={{ width: `${(p.pos / p.dur) * 100}%` }} />}
                        </F>
                        {e.files[0] && canDownload(e.files[0]) && (
                          <F onPress={() => dl(e.files[0], `S${e.season} E${e.episode}`)} title={t('downloads')} className="grid h-[3.25rem] w-12 shrink-0 place-items-center rounded-2xl border border-white/[.07] bg-white/[.04] text-white/70 hover:bg-white/10 [&.is-focused]:bg-white [&.is-focused]:text-black">
                            <Download className="h-5 w-5" />
                          </F>
                        )}
                        </div>
                      );
                    })}
                </Zone>
              </>
            )}
            {!loading && !opts.length && <p className="mt-4 text-white/50">{t('notReachable')}</p>}
          </div>
        </div>
      </Zone>
    </div>
  );
}

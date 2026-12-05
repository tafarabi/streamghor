import { Trash2, Play, Download as DownloadIcon, AlertCircle } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { downloads, removeDownload, type Download } from '../lib/downloads';
import { playNative } from '../lib/native';
import { t, useLang } from '../lib/i18n';
import { toast } from '../lib/store';
import { F, Zone } from '../components/ui';

const mb = (b?: number) => (b ? (b / 1048576 >= 1024 ? (b / 1073741824).toFixed(2) + ' GB' : (b / 1048576).toFixed(b < 104857600 ? 1 : 0) + ' MB') : '');
/** seconds → "1 h 12 min", "4 min 05 s", "38 s" */
export function eta(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '';
  const s = Math.round(sec);
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  if (s >= 60) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
  return `${s} s`;
}

export function Downloads() {
  useLang();
  const list = useSyncExternalStore(downloads.subscribe, downloads.snapshot, () => [] as Download[]);

  const open = async (d: Download) => {
    if (d.status !== 'done' || !d.uri) return;
    // built-in player: other apps cannot read this app's private files
    const r = await playNative({ url: d.uri, title: d.label ? `${d.title} ${d.label}` : d.title, engine: 'vlc' });
    if (!r) toast(t('playError'), 'err');
  };

  return (
    <Zone className="mx-auto max-w-3xl px-4 pb-6 pt-2 md:pt-10">
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight md:text-4xl">{t('downloads')}</h1>
      {!list.length ? (
        <div className="mt-16 flex flex-col items-center gap-4 px-6 text-center">
          <div className="grid h-16 w-16 place-items-center rounded-2xl border border-brand/20 bg-brand/10 text-brand">
            <DownloadIcon className="h-7 w-7" />
          </div>
          <p className="max-w-xs text-sm leading-relaxed text-white/55">{t('downloadsEmpty')}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((d) => (
            <div key={d.id} className="surface flex items-center gap-3 p-3">
              <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-white/10">
                {d.poster && <img src={d.poster} alt="" className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{d.title}{d.label ? ` · ${d.label}` : ''}</div>
                <div className="mt-1 text-xs text-white/50">
                  {d.status === 'done' && mb(d.size)}
                  {d.status === 'error' && <span className="flex items-center gap-1 text-red-400"><AlertCircle className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{t('downloadFailed')}{d.error ? `: ${d.error}` : ''}</span></span>}
                </div>
                {d.status === 'downloading' && (
                  <>
                    <div className="mt-1 flex items-baseline justify-between gap-2 text-xs tabular-nums">
                      <span className="font-bold text-brand">{d.size ? `${Math.floor(d.progress * 100)}%` : mb(d.got) || '0 MB'}</span>
                      <span className="truncate text-white/60">
                        {[d.size ? `${mb(d.got) || '0 MB'} / ${mb(d.size)}` : '', d.speed ? `${mb(d.speed)}/s` : ''].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${Math.round(d.progress * 100)}%` }} />
                    </div>
                    {d.waiting || d.queued ? (
                      <div className="mt-1 text-[0.6875rem] text-amber-300/80">{t(d.queued ? 'inLine' : 'waitingNet')}</div>
                    ) : d.size && d.speed ? (
                      <div className="mt-1 text-[0.6875rem] tabular-nums text-white/45">
                        {mb(Math.max(0, d.size - (d.got ?? 0)))} {t('left')} · {eta((d.size - (d.got ?? 0)) / d.speed)}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
              {d.status === 'done' && (
                <F onPress={() => open(d)} title={t('watchOffline')} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-b from-brand-400 to-brand-500 text-ink-950 shadow-gold">
                  <Play className="h-5 w-5 fill-current" />
                </F>
              )}
              <F onPress={() => void removeDownload(d.id)} title={t('deleteDownload')} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white/60 hover:bg-white/10">
                <Trash2 className="h-5 w-5" />
              </F>
            </div>
          ))}
        </div>
      )}
    </Zone>
  );
}

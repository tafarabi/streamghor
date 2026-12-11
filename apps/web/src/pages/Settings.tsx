import { Github, Heart, RefreshCw } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { PINNABLE_ROWS } from '@streamghor/core';
import { Button, Chip, F, FocusWrap, Zone } from '../components/ui';
import { t, useLang } from '../lib/i18n';
import { isAndroid, platform } from '../lib/platform';
import { openUrl } from '../lib/native';
import { toast } from '../lib/store';
import { nativeVersion, updateNow } from '../lib/updater';
import { APP_VERSION } from '../lib/version';
import { settings } from '../lib/settings';

function Toggle({ on, onPress, label, sub }: { on: boolean; onPress: () => void; label: string; sub?: string }) {
  return (
    <F onPress={onPress} className="surface flex w-full items-center gap-4 p-4 text-left hover:bg-white/[.07] [&.is-focused]:ring-2 [&.is-focused]:ring-white">
      <div className="flex-1">
        <div className="font-semibold">{label}</div>
        {sub && <div className="mt-0.5 text-sm text-white/50">{sub}</div>}
      </div>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? 'bg-brand' : 'bg-white/15'}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-6' : 'left-1'}`} />
      </span>
    </F>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <section className="space-y-3">{children}</section>;
}

// online addon comes from the configured directory server (none by default)
const onlineAddon = () => {
  const d = settings.get().directoryUrl?.replace(/\/$/, '');
  return d ? `${d}/stremio/manifest.json` : '';
};

/** "Add StreamGhor to Stremio" — the PC's own addon (full library) and the online one (per ISP). */
function StremioCard() {
  useLang();
  const local = platform() === 'hub' ? `http://127.0.0.1:${location.port || '7777'}/stremio/manifest.json` : null;
  const copy = async (u: string) => {
    try {
      await navigator.clipboard.writeText(u);
      toast(t('copied'));
    } catch {
      prompt('', u);
    }
  };
  const Line = ({ title, sub, url }: { title: string; sub: string; url: string }) => (
    <div className="surface p-4">
      <div className="font-semibold">{title}</div>
      <p className="mt-1 text-sm text-white/55">{sub}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button className="text-sm" onPress={() => openUrl(url.replace(/^https?:\/\//, 'stremio://'))}>
          {t('addToStremio')}
        </Button>
        <Button variant="glass" className="text-sm" onPress={() => copy(url)}>
          {t('copyLink')}
        </Button>
      </div>
      <code className="mt-2 block break-all text-xs text-white/35">{url}</code>
    </div>
  );
  return (
    <Card>
      <h3 className="section-label">Stremio</h3>
      {local && <Line title={t('stremioLocal')} sub={t('stremioLocalSub')} url={local} />}
      {onlineAddon() && <Line title={t('stremioOnline')} sub={t('stremioOnlineSub')} url={onlineAddon()} />}
    </Card>
  );
}

/** Settings → "সংযোগ পরীক্ষা": which internet services this device can reach (covers, movie info, phone pairing). */
const CHECKS: { name: string; url: string; img?: boolean }[] = [
  { name: 'Movie info (https)', url: 'https://v3-cinemeta.strem.io/manifest.json' },
  { name: 'Movie info (http)', url: 'http://v3-cinemeta.strem.io/manifest.json' },
  { name: 'Covers (https)', url: 'https://image.tmdb.org/t/p/w92/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg', img: true },
  { name: 'Covers (http)', url: 'http://image.tmdb.org/t/p/w92/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg', img: true },
  // directory checks only when a directory server is configured (none by default)
  ...(settings.get().directoryUrl
    ? (() => {
        const d = settings.get().directoryUrl!.replace(/\/$/, '');
        return [
          { name: 'Directory (https)', url: `${d.replace(/^http:/, 'https:')}/v1/whoami` },
          { name: 'Directory (http)', url: `${d.replace(/^https:/, 'http:')}/v1/whoami` },
        ];
      })()
    : []),
];
function checkOne(c: { url: string; img?: boolean }): Promise<boolean> {
  return new Promise((ok) => {
    const done = (v: boolean) => (clearTimeout(timer), ok(v));
    const timer = setTimeout(() => ok(false), 8000);
    if (c.img) {
      const im = new Image();
      im.onload = () => done(true);
      im.onerror = () => done(false);
      im.src = c.url + '?t=' + Date.now();
    } else {
      fetch(c.url, { cache: 'no-store' }).then((r) => done(r.ok), () => done(false));
    }
  });
}
function ConnectionCheck() {
  const [res, setRes] = useState<Record<string, boolean | null>>({});
  const run = () => {
    setRes(Object.fromEntries(CHECKS.map((c) => [c.name, null])));
    for (const c of CHECKS) checkOne(c).then((v) => setRes((r) => ({ ...r, [c.name]: v })));
  };
  return (
    <div className="surface p-4">
      <p className="font-semibold">{settings.get().lang === 'bn' ? 'সংযোগ পরীক্ষা' : 'Connection check'}</p>
      <p className="mb-3 text-sm text-white/55">
        {settings.get().lang === 'bn' ? 'কভার, মুভির তথ্য আর ফোন-সংযোগের জন্য ইন্টারনেটের কোন অংশ এই ডিভাইসে খোলে, দেখুন।' : 'See which internet services this device can reach (covers, movie info, phone pairing).'}
      </p>
      <Button variant="glass" className="text-sm" onPress={run}>
        {settings.get().lang === 'bn' ? 'পরীক্ষা করুন' : 'Run check'}
      </Button>
      <div className="mt-3 space-y-1 text-sm">
        {CHECKS.filter((c) => c.name in res).map((c) => (
          <div key={c.name} className="flex justify-between gap-4">
            <span className="text-white/70">{c.name}</span>
            <span className={res[c.name] === null ? 'text-white/40' : res[c.name] ? 'text-bd-green' : 'text-red-400'}>{res[c.name] === null ? '…' : res[c.name] ? '✓ OK' : '✗'}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// the two built-in players. Anything else saved by an older build plays in the standard one.
const PLAYERS = [
  ['vlc', 'Standard (VLC), plays every file', 'স্ট্যান্ডার্ড (VLC), সব ফাইল চলে'],
  ['exo', 'Light (ExoPlayer), for slow devices', 'হালকা (ExoPlayer), ধীর ডিভাইসের জন্য'],
] as const;

/** saved at once (no Save button), so say so */
function pickPlayer(e: (typeof PLAYERS)[number][0], name: string, bn: boolean) {
  settings.set({ playerEngine: e, nativePlayer: true });
  toast(bn ? `সেভ হয়েছে ✓ এখন থেকে ${name}` : `Saved ✓ Videos now play in ${name}`);
}

const RELEASES_URL = 'https://github.com/tafarabi/streamghor/releases/latest';

function UpdateButton({ bn }: { bn: boolean }) {
  const [busy, setBusy] = useState(false);
  const check = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await updateNow(); // 'updated' reloads the app into the new version
      if (r === 'latest') toast(bn ? 'আপনি সর্বশেষ ভার্সন ব্যবহার করছেন' : 'You have the latest version');
      else if (r === 'needApk') {
        toast(bn ? 'নতুন APK লাগবে, ডাউনলোড পেজ খুলছে' : 'This update needs a new APK, opening the download page');
        openUrl(RELEASES_URL);
      } else if (r === 'off') toast(bn ? 'এই বিল্ডে আপডেট বন্ধ' : 'Updates are off in this build');
    } catch {
      toast(bn ? 'আপডেট চেক করা যায়নি, ইন্টারনেট দেখুন' : 'Could not check for updates, check your internet');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="glass" icon={<RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />} onPress={check}>
      {busy ? (bn ? 'চেক করা হচ্ছে...' : 'Checking...') : bn ? 'আপডেট চেক করুন' : 'Check for update'}
    </Button>
  );
}

export function SettingsPage() {
  const lang = useLang();
  const s = useSyncExternalStore(settings.subscribe, settings.get);
  const [hub, setHub] = useState(s.hubUrl);
  const [apk, setApk] = useState<string | null>(null);
  useEffect(() => {
    nativeVersion().then(setApk);
  }, []);
  return (
    <Zone className="mx-auto max-w-2xl space-y-7 px-4 pb-6 pt-2 md:pt-10">
      <h1 className="text-2xl font-extrabold tracking-tight md:text-4xl">{t('settings')}</h1>
      <Card>
        <h3 className="section-label">{t('language')}</h3>
        <div className="flex gap-2">
          <Chip active={s.lang === 'en'} onPress={() => settings.set({ lang: 'en' })}>
            English
          </Chip>
          <Chip active={s.lang === 'bn'} onPress={() => settings.set({ lang: 'bn' })}>
            বাংলা
          </Chip>
        </div>
      </Card>
      <Card>
        <h3 className="section-label">{t('subtitleSetting')}</h3>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['eng', 'English'],
              ['ben', 'বাংলা'],
              ['hin', 'हिन्दी'],
              ['off', t('off')],
            ] as const
          ).map(([v, label]) => (
            <Chip key={v} active={(s.subLang === 'auto' ? 'eng' : s.subLang) === v} onPress={() => settings.set({ subLang: v })}>
              {label}
            </Chip>
          ))}
        </div>
        <p className="text-sm text-white/50">{t('subtitleSettingSub')}</p>
      </Card>
      <StremioCard />
      <Card>
        <h3 className="section-label">{t('appVersion')}</h3>
        <p className="text-white/70">
          {APP_VERSION} · {t('autoUpdates')}
        </p>
        {isAndroid() && <UpdateButton bn={lang === 'bn'} />}
      </Card>
      <Card>
        <ConnectionCheck />
        {s.directoryUrl && <Toggle on={s.shareServers} onPress={() => settings.set({ shareServers: !s.shareServers })} label={t('share')} sub={t('shareSub')} />}
        <div className="surface p-4">
          <p className="font-semibold">{lang === 'bn' ? 'Home-এ সবার ওপরে' : 'Keep on top of Home'}</p>
          <p className="mb-3 text-sm text-white/55">{lang === 'bn' ? 'যে ধরনগুলো বেশি দেখেন, বেছে নিন, Home-এ সবার আগে থাকবে। (যা বেশি দেখেন, StreamGhor নিজেও সেগুলো ওপরে আনে।)' : 'Pick the kinds you watch most, they stay at the top of Home. (StreamGhor also moves up what you watch most.)'}</p>
          <div className="flex flex-wrap gap-2">
            {PINNABLE_ROWS.filter((r) => !['wrestling', 'shows', '4k'].includes(r.id)).map((r) => {
              const on = (s.pinRows ?? []).includes(r.id);
              return (
                <Button
                  key={r.id}
                  variant={on ? 'primary' : 'glass'}
                  className="text-sm"
                  onPress={() => settings.set({ pinRows: on ? s.pinRows.filter((x) => x !== r.id) : [...(s.pinRows ?? []), r.id] })}
                >
                  {on ? '✓ ' : ''}
                  {lang === 'bn' ? r.bn : r.en}
                </Button>
              );
            })}
          </div>
        </div>
        <Toggle on={s.bgTrailer} onPress={() => settings.set({ bgTrailer: !s.bgTrailer })} label={t('bgTrailer')} sub={t('bgTrailerSub')} />
        <Toggle on={s.introSound} onPress={() => settings.set({ introSound: !s.introSound })} label={t('introSound')} sub={t('introSoundSub')} />
        {isAndroid() && <Toggle on={s.nativePlayer} onPress={() => settings.set({ nativePlayer: !s.nativePlayer })} label={t('nativePlayer')} sub="VLC · MKV · HEVC · AC3" />}
        {isAndroid() && (
          <div className="space-y-2 pl-1">
            <p className="text-sm text-white/60">{lang === 'bn' ? 'কোন প্লেয়ারে চলবে' : 'Play videos with'}</p>
            <div className="flex flex-wrap gap-2">
              {PLAYERS.map(([e, en, bn]) => {
                const on = s.nativePlayer && (e === 'exo' ? s.playerEngine === 'exo' : s.playerEngine !== 'exo');
                return (
                  <Button key={e} variant={on ? 'primary' : 'glass'} className="text-sm" onPress={() => pickPlayer(e, lang === 'bn' ? bn : en, lang === 'bn')}>
                    {on ? '✓ ' : ''}
                    {lang === 'bn' ? bn : en}
                  </Button>
                );
              })}
            </div>
          </div>
        )}
      </Card>
      <Card>
        <h3 className="section-label">{t('hub')}</h3>
        <div className="flex gap-2">
          <FocusWrap className="min-w-0 flex-1 rounded-2xl">
          <input
            value={hub}
            onChange={(e) => setHub(e.target.value)}
            placeholder="http://192.168.0.10:7777"
            className="field px-4 py-3"
          />
          </FocusWrap>
          <Button variant="glass" onPress={() => settings.set({ hubUrl: hub.trim() })}>
            OK
          </Button>
        </div>
      </Card>
      <Card>
        <h3 className="section-label">{t('about')}</h3>
        <div className="surface p-5 text-sm leading-relaxed text-white/70">
          <p>
            <b className="text-white">StreamGhor</b> {APP_VERSION}
            {apk && <> · {lang === 'bn' ? 'অ্যাপ (APK)' : 'app (APK)'} {apk}</>} · free & open source (AGPL-3.0).
          </p>
          <p className="mt-2">{t('disclaimer')}</p>
          <a href="https://github.com/tafarabi/streamghor" target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.08] px-4 py-2 font-semibold text-white">
            <Github className="h-4 w-4" /> Star on GitHub <Heart className="h-4 w-4 fill-brand text-brand" />
          </a>
          <p className="mt-4 text-xs text-white/45">
            Crafted By{' '}
            <a href="https://faraitltd.com" target="_blank" rel="noopener" className="font-semibold text-brand">
              Fara IT Fusion Ltd.
            </a>
          </p>
        </div>
      </Card>
    </Zone>
  );
}

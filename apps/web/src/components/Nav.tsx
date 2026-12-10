import { Clapperboard, Download, Home, Radio, Search, Server, Settings, Tv } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { t, useLang, type TKey } from '../lib/i18n';
import { useStore } from '../lib/store';
import { F, Zone } from './ui';

type Item = { to: string; icon: typeof Home; label: TKey };

// TV / PC side menu: everything
const ITEMS: Item[] = [
  { to: '/search', icon: Search, label: 'search' },
  { to: '/', icon: Home, label: 'home' },
  { to: '/browse/movies', icon: Clapperboard, label: 'movies' },
  { to: '/browse/series', icon: Tv, label: 'series' },
  { to: '/live', icon: Radio, label: 'live' },
  { to: '/downloads', icon: Download, label: 'downloads' },
  { to: '/servers', icon: Server, label: 'servers' },
  { to: '/settings', icon: Settings, label: 'settings' },
];

// phone bottom bar: the five things people do every day. Servers and Settings sit in the top bar.
const TABS: Item[] = [
  { to: '/', icon: Home, label: 'home' },
  { to: '/search', icon: Search, label: 'search' },
  { to: '/browse/movies', icon: Clapperboard, label: 'movies' },
  { to: '/browse/series', icon: Tv, label: 'series' },
  { to: '/downloads', icon: Download, label: 'downloads' },
];

const isActive = (to: string, pathname: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to));

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className="flex select-none items-center gap-2.5">
      <img src="./icon.svg" alt="StreamGhor" className="h-9 w-9" />
      {!small && (
        <span className="flex flex-col leading-none">
          <span className="font-bn text-[1.25rem] font-bold">স্ট্রিমঘর</span>
          <span className="mt-1 text-[0.5rem] font-bold tracking-[.38em] text-brand">STREAMGHOR</span>
        </span>
      )}
    </div>
  );
}

/** Phones: brand on the left, Live TV, Servers and Settings one tap away on the right. */
export function MobileHeader() {
  useLang();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const online = useStore((s) => s.servers.filter((x) => x.enabled !== false && x.reachable).length);
  const btn = (to: string, Icon: typeof Home, label: TKey, dot = false) => (
    <button
      onClick={() => nav(to)}
      aria-label={t(label)}
      className={`relative grid h-10 w-10 place-items-center rounded-full border ${isActive(to, pathname) ? 'border-brand/50 bg-brand/15 text-brand' : 'border-white/[.08] bg-white/[.05] text-white/75'}`}
    >
      <Icon className="h-[1.125rem] w-[1.125rem]" strokeWidth={2} />
      {dot && <span className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full border-2 border-ink-950 bg-bd-green" />}
    </button>
  );
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between bg-ink-950/85 px-4 pb-2.5 pt-[calc(env(safe-area-inset-top)+0.625rem)] backdrop-blur-xl md:hidden">
      <button onClick={() => nav('/')} aria-label={t('home')}>
        <Logo />
      </button>
      <div className="flex items-center gap-2">
        {btn('/live', Radio, 'live')}
        {btn('/servers', Server, 'servers', online > 0)}
        {btn('/settings', Settings, 'settings')}
      </div>
    </header>
  );
}

export function SideNav() {
  useLang();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const scan = useStore((s) => s.scan);
  return (
    <Zone as="nav" focusKey="NAV" trapVertical className="group/nav fixed inset-y-0 left-0 z-40 hidden w-[4.75rem] flex-col items-center gap-1 border-r border-white/[.06] bg-ink-900/90 py-6 backdrop-blur-xl md:flex">
      <div className="mb-6">
        <Logo small />
      </div>
      {ITEMS.map(({ to, icon: Icon, label }) => {
        const active = isActive(to, pathname);
        return (
          <F
            key={to}
            onPress={() => nav(to)}
            title={t(label)}
            className={`relative grid h-12 w-12 place-items-center rounded-2xl ${active ? 'bg-brand/15 text-brand' : 'text-white/50'} hover:bg-white/10 hover:text-white [&.is-focused]:bg-white [&.is-focused]:text-black`}
          >
            <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 1.8} />
            {active && <span className="absolute -left-3 top-1/2 h-6 w-1 -translate-y-1/2 rounded-full bg-brand" />}
            <span className="pointer-events-none absolute left-14 whitespace-nowrap rounded-lg bg-white px-2.5 py-1 text-sm font-semibold text-black opacity-0 shadow-lg transition group-[.is-focused]:opacity-100 [.is-focused>&]:opacity-100">
              {t(label)}
            </span>
          </F>
        );
      })}
      {scan.active && (
        <div className="mt-auto flex flex-col items-center gap-1 text-[0.625rem] text-white/50" title={t('scanning')}>
          <span className="h-2 w-2 animate-ping rounded-full bg-bd-green" />
          {scan.items || ''}
        </div>
      )}
    </Zone>
  );
}

/** Phones: a floating bar with five tabs; the current one is gold. */
export function BottomNav() {
  useLang();
  const nav = useNavigate();
  const { pathname } = useLocation();
  return (
    <nav className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.625rem)] z-40 flex rounded-[1.375rem] border border-white/10 bg-ink-900/90 px-1.5 shadow-[0_18px_40px_-12px_rgba(0,0,0,.9)] backdrop-blur-xl md:hidden">
      {TABS.map(({ to, icon: Icon, label }) => {
        const active = isActive(to, pathname);
        return (
          <button key={to} onClick={() => nav(to)} className={`relative flex min-w-0 flex-1 flex-col items-center gap-1 py-2.5 text-[0.625rem] font-semibold ${active ? 'text-brand' : 'text-white/45'}`}>
            {active && <span className="absolute top-0 h-[3px] w-7 rounded-b-full bg-brand" />}
            <Icon className="h-[1.375rem] w-[1.375rem]" strokeWidth={active ? 2.4 : 1.8} />
            <span className="w-full truncate text-center">{t(label)}</span>
          </button>
        );
      })}
    </nav>
  );
}

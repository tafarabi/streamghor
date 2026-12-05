/** Small synchronous settings store (localStorage, safe on every TV). */
export interface Settings {
  lang: 'bn' | 'en';
  shareServers: boolean;
  hubUrl: string;
  externalPlayer: boolean;
  onboarded: boolean;
  directoryUrl: string;
  introSound: boolean;
  /** Android: use the built-in ExoPlayer instead of the web player */
  nativePlayer: boolean;
  /** Android player engine: VLC plays almost everything; ExoPlayer is the lighter fallback */
  /** vlc / exo = Janala's own player; mx / vlcapp = that app; ask = Android's "Open with" every time */
  playerEngine: 'vlc' | 'exo' | 'mx' | 'vlcapp' | 'ask';
  /** Home rows kept on top, in this order (e.g. ['animation', 'anime']) */
  pinRows: string[];
  /** subtitles: 'auto' (Bangla, else English), 'off', or a language code */
  subLang: string;
  /** play trailers / clips behind the hero and title pages */
  bgTrailer: boolean;
}

const DEFAULTS: Settings = {
  lang: 'en',
  shareServers: true,
  hubUrl: '',
  externalPlayer: false,
  onboarded: false,
  introSound: true,
  nativePlayer: true,
  playerEngine: 'vlc',
  pinRows: [],
  subLang: 'auto',
  bgTrailer: true,
  directoryUrl: (import.meta.env.VITE_DIRECTORY_URL as string) || '',
};

let cache: Settings | null = null;
const listeners = new Set<() => void>();

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem('janala:settings') || '{}') as Partial<Settings>;
    // the old placeholder address never existed — move everyone to the live directory
    if (saved.directoryUrl === 'https://janala-directory.workers.dev' || saved.directoryUrl === 'https://janala-directory.janala-bd.workers.dev') delete saved.directoryUrl;
    // the old "external player" switch is now the "Ask every time" player choice
    if (saved.externalPlayer) Object.assign(saved, { externalPlayer: false, nativePlayer: true, playerEngine: 'ask' });
    return { ...DEFAULTS, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings = {
  get(): Settings {
    return (cache ??= load());
  },
  set(patch: Partial<Settings>) {
    cache = { ...settings.get(), ...patch };
    try {
      localStorage.setItem('janala:settings', JSON.stringify(cache));
    } catch {
      /* private mode */
    }
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

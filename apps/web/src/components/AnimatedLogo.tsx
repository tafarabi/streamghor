import { useEffect } from 'react';
import { playIntroSound } from '../lib/sound';
/**
 * StreamGhor mark: a gold play button on a navy badge, with a soft glow.
 * On the splash/onboarding it pops in and the glow pulses (self-contained SMIL,
 * so it needs no external CSS and still renders inside the Android/TV WebView).
 */
export function AnimatedLogo({ size = 160, play = true }: { size?: number; play?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" role="img" aria-label="StreamGhor">
      <defs>
        <linearGradient id="sg-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#16213D" />
          <stop offset="1" stopColor="#070B14" />
        </linearGradient>
        <linearGradient id="sg-play" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F7D98A" />
          <stop offset="1" stopColor="#D9A441" />
        </linearGradient>
        <radialGradient id="sg-glow" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#F2C96B" stopOpacity=".5" />
          <stop offset="1" stopColor="#F2C96B" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#sg-bg)" />
      <circle cx="256" cy="256" r="150" fill="url(#sg-glow)">
        {play && <animate attributeName="r" values="120;170;150" dur="1.4s" repeatCount="indefinite" />}
      </circle>
      <path
        d="M212 170q-14 0 -14 16v140q0 16 14 16 q6 0 11 -4 l104 -66 q12 -8 0 -16 l-104 -66 q-5 -4 -11 -4 z"
        fill="url(#sg-play)"
      >
        {play && <animate attributeName="opacity" values="0;1" dur="0.5s" fill="freeze" />}
      </path>
    </svg>
  );
}

export function Splash({ leaving }: { leaving?: boolean }) {
  useEffect(() => {
    playIntroSound(); // works in the Android/TV apps; browsers play it on the first tap instead
  }, []);
  return (
    <div className={`fixed inset-0 z-[100] grid place-items-center bg-ink-950 transition-opacity duration-500 ${leaving ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
      <div className="flex flex-col items-center gap-6">
        <AnimatedLogo size={176} />
        <div className="sg-word text-center">
          <div className="text-5xl font-extrabold leading-none tracking-tight">
            Stream<span className="text-brand">Ghor</span>
          </div>
          <div className="mt-3 text-xs font-semibold tracking-[.4em] text-white/55">MOVIES · SERIES · LIVE TV</div>
        </div>
      </div>
    </div>
  );
}

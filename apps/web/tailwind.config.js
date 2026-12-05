/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // midnight navy surfaces
        ink: { 950: '#070B14', 900: '#0B1120', 850: '#0F172A', 800: '#141D33', 700: '#1C2742', 600: '#27345A' },
        // gold accent
        brand: { DEFAULT: '#E6B450', 300: '#F7DC9B', 400: '#F2C96B', 500: '#E6B450', 600: '#C4922E' },
        bd: { green: '#34D399', red: '#F87171' },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans Variable"', '"Noto Sans Bengali"', 'system-ui', 'sans-serif'],
        bn: ['"Noto Sans Bengali"', '"Plus Jakarta Sans Variable"', 'sans-serif'],
      },
      boxShadow: {
        focus: '0 0 0 3px #fff, 0 10px 40px -8px rgba(230,180,80,.55)',
        gold: '0 10px 28px -10px rgba(230,180,80,.65)',
        card: '0 12px 28px -14px rgba(0,0,0,.9)',
      },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        pageIn: { from: { opacity: 0, transform: 'translateY(10px)' }, to: { opacity: 1, transform: 'none' } },
        fadeIn: { from: { opacity: 0 }, to: { opacity: 1 } },
        kenburns: { '0%': { transform: 'scale(1.04) translate(0,0)' }, '100%': { transform: 'scale(1.14) translate(-1.5%,-1%)' } },
        cardIn: { from: { opacity: 0, transform: 'translateY(14px) scale(.97)' }, to: { opacity: 1, transform: 'none' } },
        popIn: { '0%': { opacity: 0, transform: 'scale(.6)' }, '70%': { opacity: 1, transform: 'scale(1.08)' }, '100%': { transform: 'scale(1)' } },
        toastIn: { from: { opacity: 0, transform: 'translate(-50%,-16px) scale(.96)' }, to: { opacity: 1, transform: 'translate(-50%,0) scale(1)' } },
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-8px)' } },
        progress: { from: { transform: 'scaleX(0)' }, to: { transform: 'scaleX(1)' } },
        fadeUp: { from: { opacity: 0, transform: 'translateY(12px)' }, to: { opacity: 1, transform: 'none' } },
        pulseRing: { '0%': { boxShadow: '0 0 0 0 rgba(230,180,80,.6)' }, '100%': { boxShadow: '0 0 0 28px rgba(230,180,80,0)' } },
      },
      animation: {
        shimmer: 'shimmer 1.4s infinite',
        fadeUp: 'fadeUp .45s ease-out both',
        pulseRing: 'pulseRing 1.2s ease-out infinite',
        pageIn: 'pageIn .35s cubic-bezier(.2,.8,.2,1) backwards',
        fadeIn: 'fadeIn .6s ease-out both',
        kenburns: 'kenburns 18s ease-in-out infinite alternate',
        cardIn: 'cardIn .5s cubic-bezier(.2,.8,.2,1) backwards',
        popIn: 'popIn .35s ease-out both',
        toastIn: 'toastIn .3s cubic-bezier(.2,.8,.2,1) both',
        float: 'float 4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

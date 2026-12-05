import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'net.streamghor.app',
  appName: 'StreamGhor',
  webDir: 'dist',
  android: {
    // BDIX servers are plain http:// on private IPs
    allowMixedContent: true,
    backgroundColor: '#070B14',
  },
  server: { androidScheme: 'http', cleartext: true },
  plugins: {
    // native HTTP: reads BDIX listings without CORS problems
    CapacitorHttp: { enabled: true },
    // self-hosted live updates (no Capgo cloud): see src/lib/updater.ts
    CapacitorUpdater: { autoUpdate: false, appReadyTimeout: 15000, autoDeleteFailed: true, autoDeletePrevious: true, resetWhenUpdate: true },
  },
};

export default config;

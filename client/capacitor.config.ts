import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'live.krikbuzz.app',
  appName: 'Krikbuzz Live',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;

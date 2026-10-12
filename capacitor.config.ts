import type { CapacitorConfig } from '@capacitor/cli';

// Android app shell (see docs/ANDROID_APP.md). It bundles the same static build
// as the web app (dist/) and adds the notification capture plugin.
const config: CapacitorConfig = {
  appId: 'app.meridian.finance',
  appName: 'Meridian',
  webDir: 'dist',
  android: {
    // No remote content: the app never loads pages from the network.
    allowMixedContent: false,
  },
};

export default config;

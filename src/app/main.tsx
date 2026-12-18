import { StrictMode } from 'react';
import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AppLockGate } from './security/AppLockGate';
import '../design-system/fonts.css';
import '../design-system/tokens.css';
import '../design-system/global.css';
// The Meridian design system (meridian-ds/DESIGN.md). Imported once, here, at the app root.
import '../../meridian-ds/meridian-tokens.css';
import { applyAccentPreference, readAccentPreference } from './theme/accent';
import { applyTextSizePreference, readTextSizePreference } from './theme/text-size';
import { prepareSync } from './sync/startup';

const NATIVE_VIEWPORT = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no';

// Apply the saved accent and text size before the first render so there is no flash.
applyAccentPreference(readAccentPreference());
applyTextSizePreference(readTextSizePreference());
// The Android app styles itself as an app, not a web page (global.css, html[data-native]).
if (Capacitor.isNativePlatform()) {
  document.documentElement.dataset.native = '';
  // An app does not pinch-zoom (the Text size setting enlarges text instead). The website still zooms.
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', NATIVE_VIEWPORT);
}

const rootElement = document.getElementById('root');
if (rootElement === null) {
  throw new Error('Root element #root was not found in index.html');
}

// Finish a Google sign-in (or renew an expired one) before rendering; when the
// page is leaving for Google there is nothing to render.
void prepareSync().then((render) => {
  if (!render) return;
  createRoot(rootElement).render(
    <StrictMode>
      <AppLockGate>
        <App />
      </AppLockGate>
    </StrictMode>,
  );
});

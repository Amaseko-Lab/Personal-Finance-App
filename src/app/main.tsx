import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '../design-system/tokens.css';
import '../design-system/global.css';
import { applyThemePreference, readThemePreference } from './theme/theme';
import { prepareSync } from './sync/startup';

// Apply the saved theme before the first render so there is no flash.
applyThemePreference(readThemePreference());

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
      <App />
    </StrictMode>,
  );
});

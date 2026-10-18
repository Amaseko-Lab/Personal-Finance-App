import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '../design-system/fonts.css';
import '../design-system/tokens.css';
import '../design-system/global.css';
import { prepareSync } from './sync/startup';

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

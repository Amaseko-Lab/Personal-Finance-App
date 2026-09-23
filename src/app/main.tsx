import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '../design-system/tokens.css';
import '../design-system/global.css';
import { applyThemePreference, readThemePreference } from './theme/theme';

// Apply the saved theme before the first render so there is no flash.
applyThemePreference(readThemePreference());

const rootElement = document.getElementById('root');
if (rootElement === null) {
  throw new Error('Root element #root was not found in index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

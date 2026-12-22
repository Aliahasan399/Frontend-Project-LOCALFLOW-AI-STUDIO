import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import { App } from './app/App';
import { applyStoredTheme } from './lib/theme';
import { registerServiceWorker } from './lib/pwa';

// Apply the persisted theme before React mounts so there is no flash.
applyStoredTheme();

// Cache the app shell for offline use (production only; see src/lib/pwa.ts).
registerServiceWorker();

const container = document.getElementById('root');

if (!container) {
  throw new Error('Root element is missing from index.html');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

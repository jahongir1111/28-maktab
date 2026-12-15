import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import '@fontsource-variable/space-grotesk';
import './styles/tokens.css';
import './styles/global.css';
import './styles/app.css';
import './styles/home.css';
import './styles/features.css';
import './styles/premium.css';
import './styles/glass.css';
import './styles/modules.css';
import './styles/live.css';
import './styles/platform.css';
import './styles/rtl.css';
import App from './App';
import { registerServiceWorker } from './lib/pwa';
import { prepareLanguage } from './lib/locale';
import { installErrorReporting } from './lib/report';
import { installVitals } from './lib/vitals';
import { guardForeignDomChanges } from './lib/dom-guard';

// Before React touches the page: a translated page (Chrome «Translate») must not break on the next update.
guardForeignDomChanges();
installErrorReporting();
// A tab opened before a new version was put on the server asks for code files that are gone (or the network dropped
// one): load the page again — once, not in a loop — instead of «Sahifada xatolik yuz berdi».
window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(sessionStorage.getItem('m28.reloadedForUpdate') || 0);
    if (Date.now() - last < 30_000) return; // just reloaded and still failing: let the page show the error
    sessionStorage.setItem('m28.reloadedForUpdate', String(Date.now()));
  } catch {
    return; // no storage to remember the reload: never risk a reload loop
  }
  event.preventDefault();
  window.location.reload();
});
installVitals();

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing from index.html');

// The page's language first (direction, translations), so the first paint is already in it.
prepareLanguage()
  .catch(() => undefined)
  .finally(() =>
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  );

registerServiceWorker();

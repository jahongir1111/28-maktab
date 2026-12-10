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

import { StrictMode } from 'react';
import ReactDOM from 'react-dom/client';

import App from './App';
import AppRouter from './browser';
import { documentLanguage } from './language';

// What the site does once of its own: its style sheets, Carbon's with the
// component styles it renders and the one for print, and its lines on the
// console. The only file of the site this one names.
import '@local/start';

// Before the app renders, so the listener is in place before the first lazy
// route is reached. See the module comment for what it recovers from.
import { installChunkReloadGuard } from '@shared/lib/chunk-reload';
installChunkReloadGuard();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Failed to find the root element');
}

// A document rendered at build time is adopted as it stands, in the locale
// and theme it was written in. An empty root (the development server) is
// rendered from scratch, in the language its address names (language.ts).
const rendered = rootElement.hasChildNodes();
const html = document.documentElement;

const app = (
  <StrictMode>
    <App
      locale={documentLanguage()}
      theme={rendered ? (html.getAttribute('data-carbon-theme') ?? undefined) : undefined}
    >
      <AppRouter />
    </App>
  </StrictMode>
);

if (rendered) {
  ReactDOM.hydrateRoot(rootElement, app);
} else {
  ReactDOM.createRoot(rootElement).render(app);
}

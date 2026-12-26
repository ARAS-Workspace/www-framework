import { StrictMode } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router-dom';

import App from './App';
import { routes } from '@routes';
import { rooted } from './root';
import { isLocale, languageOfPath } from '@shared/i18n';
import { ServerHeadContext, type HeadConfig } from '@shared/seo';

// The same route table the browser's router is made from, started under a
// language as that one is (browser.tsx): one handler for each language a
// document is rendered in.
const handlers = new Map<string, ReturnType<typeof createStaticHandler>>();
const handlerOf = (locale: string) => {
  const made = handlers.get(locale) ?? createStaticHandler(rooted(routes), { basename: `/${locale}` });
  handlers.set(locale, made);
  return made;
};

export interface Rendered {
  /** The markup of the root element. */
  html: string;
  /** The head the page asked for, null when no page set one. */
  head: HeadConfig | null;
}

/**
 * Render the page of one address in one locale and theme, to completion:
 * every lazy part is waited for, so the markup holds no loading indicator and
 * the browser can adopt it as it stands.
 *
 * The address is the one the document is served at, the page's route under
 * the locale's name, and the locale is the one that address names. An
 * address outside its language is no page of the router: nothing is rendered
 * for it, since the document would be drawn as another page than the one it
 * is written for.
 */
export async function render(url: string, locale: string, theme: string): Promise<Rendered> {
  const named = languageOfPath(new URL(url).pathname).locale;
  if (!isLocale(locale) || named !== locale) {
    throw new Error(`${url} is not an address in "${locale}": a document is rendered from its route under its language`);
  }
  const handler = handlerOf(locale);
  const context = await handler.query(new Request(url));
  if (context instanceof Response) {
    throw new Error(`${url} answered with a response of its own (${context.status}), not a page`);
  }
  if (context.statusCode !== 200 || context.errors) {
    throw new Error(`${url} is no page of the router (${context.statusCode})`);
  }

  const router = createStaticRouter(handler.dataRoutes, context);
  const head: { current: HeadConfig | null } = { current: null };
  let failure: unknown = null;

  const stream = await renderToReadableStream(
    <StrictMode>
      <ServerHeadContext.Provider value={head}>
        <App locale={locale} theme={theme}>
          <StaticRouterProvider router={router} context={context} hydrate={false} />
        </App>
      </ServerHeadContext.Provider>
    </StrictMode>,
    {
      // React sets a finished part aside once the markup written so far
      // passes this size, and writes the loading indicator in its place with
      // a script that swaps the two. A document is written whole, so nothing
      // is set aside.
      progressiveChunkSize: Number.POSITIVE_INFINITY,
      onError(error) {
        failure ??= error;
      },
    }
  );
  await stream.allReady;
  const html = await new Response(stream).text();
  if (failure !== null) throw failure;

  return { html, head: head.current };
}

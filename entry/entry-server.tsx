import { StrictMode } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router-dom';

import App from './App';
import { routes } from '@routes';
import { rooted } from './root';
import { ServerHeadContext, type HeadConfig } from '@shared/seo';

// The same route table the browser's router is made from.
const handler = createStaticHandler(rooted(routes));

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
 */
export async function render(url: string, locale: string, theme: string): Promise<Rendered> {
  const context = await handler.query(new Request(url));
  if (context instanceof Response) {
    throw new Error(`${url} answered with a response of its own (${context.status}), not a page`);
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

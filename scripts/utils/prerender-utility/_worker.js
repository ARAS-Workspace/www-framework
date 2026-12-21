// Written in during the build (prerender.js): the locales from the language
// module's languages.json, the default one, the themes and the redirects from
// src/local/site.json, the routes from the router, the not-found route from
// config.yaml, the policies documents are sent with from lib/csp.js and the
// site's own sources.
// noinspection JSUnresolvedVariable,JSUnresolvedReference

const LOCALES = __LOCALES__;
const DEFAULT_LOCALE = __DEFAULT_LOCALE__;
const THEMES = __THEMES__;
const DEFAULT_THEME = __DEFAULT_THEME__;
const ROUTES = __ROUTES__;
const REDIRECTS = __REDIRECTS__;
const NOT_FOUND_ROUTE = __NOT_FOUND_ROUTE__;
const CONTENT_SECURITY_POLICY = __CONTENT_SECURITY_POLICY__;
const PERMISSIONS_POLICY = __PERMISSIONS_POLICY__;
const NONCE_PLACEHOLDER = __NONCE_PLACEHOLDER__;

// ─────────────────────────────────────────────────────────────────────────────
// The site's edge worker. Every request flows through seven stages, in order:
//
//   0. negotiation           locale (query → cookie → default), theme (cookie)
//   1. llms endpoints        <route>/llms.txt, /llms-full.txt → negotiated markdown
//   2. the route             is the path one of the site's own pages?
//   3. static files          any other dotted path; a miss is a real 404
//   4. markdown negotiation  Accept: text/markdown → this page's llms text
//   5. the document          index[.theme][.locale].html fallback chain
//   6. not found             every other path: 404, the app's not-found document
//
// The order is correctness, not style: llms paths end in `.txt`, so stage 3
// would swallow them if it ran first.
//
// The worker knows the site's pages. The build bakes the list of prerendered
// routes in (ROUTES, next to the locales and themes), so a path either names a
// page or it does not. Pages answers a file it cannot find with the home
// document and a 200; no stage reads that answer as a hit.
//
// A path that names no page may still lead to one: the site lists the
// addresses its pages moved from, and the ones another page stands in for
// (REDIRECTS). The llms text of such an address is sent on with it.
//
// A miss is a 404 for everyone. A machine gets the protocol's plain answer,
// because agents read status codes, not rendered pages. A person gets the
// application's own not-found document, prerendered in every locale and theme
// like any page, under the status that tells the truth about the address.
//
// This contract is executable: tools/scripts/test-worker.js asserts it stage by
// stage against the built dist/ running under `wrangler pages dev`.
// ─────────────────────────────────────────────────────────────────────────────

// ── Cache policy ─────────────────────────────────────────────────────────────
// A URL either names its bytes forever or it does not. Content-hashed build
// output cannot change under its URL → cache it for a year. Everything a
// deploy rewrites in place — HTML, llms markdown, sitemap, public images —
// must be revalidated, or a stale document would point at hashed chunks the
// new deploy has already purged. `no-cache` is "store, but ask first". A file
// is asked of the asset store with the request as it came, so one that has
// not changed is a 304, not a re-download. A document and an llms text are
// asked of the store by their path, without the visitor's validators, and
// are sent whole each time.

const IMMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDATE = 'no-cache';

/**
 * Only Vite's hashed output lives at `/assets/*.{js,css,woff2}` (public/ ships
 * images and svg there, never these), so that pattern is a safe immutable
 * signal; anything else revalidates. Widen the extension group only together
 * with everything that mirrors this contract in the build tooling.
 * @param {string} pathname
 * @returns {string}
 */
function assetCacheControl(pathname) {
  return /^\/assets\/.+\.(js|css|woff2)$/i.test(pathname) ? IMMUTABLE : REVALIDATE;
}

// ── Negotiation ──────────────────────────────────────────────────────────────
// One symmetric helper per preference, each validating against the injected
// values so the files they are read from stay the single authority on what
// exists.
// Both are pure: the same request always negotiates the same answer.

/**
 * Explicit `?locale=` wins, then the `preferred_locale` cookie, then the
 * default. Agents send no cookie, so the query param is their lever; the
 * cookie is the human's persistent choice.
 * @param {URL} url
 * @param {Request} request
 * @returns {string}
 */
function detectLocale(url, request) {
  const queryLocale = url.searchParams.get('locale');
  if (queryLocale && LOCALES.includes(queryLocale)) return queryLocale;
  const cookieLocale = (request.headers.get('cookie') || '').match(/preferred_locale=(\w+)/)?.[1];
  if (cookieLocale && LOCALES.includes(cookieLocale)) return cookieLocale;
  return DEFAULT_LOCALE;
}

/**
 * Cookie only — no query lever on purpose: a shared link should not force the
 * sender's colours on the reader the way it may fix the language.
 * @param {Request} request
 * @returns {string}
 */
function detectTheme(request) {
  const cookieTheme = (request.headers.get('cookie') || '').match(/preferred_theme=(\w+)/)?.[1];
  if (cookieTheme && THEMES.includes(cookieTheme)) return cookieTheme;
  return DEFAULT_THEME;
}

// ── The route ────────────────────────────────────────────────────────────────

/**
 * The redirect the site lists for an address.
 * @param {string} address
 * @returns {{ from: string, to: string, status: number } | undefined}
 */
function sentOn(address) {
  return REDIRECTS.find(({ from }) => from === address);
}

/**
 * Match a path against the routes the build prerendered. A trailing slash is
 * the same page. A path that differs from a route only in letter case, or that
 * names a page by its file (`/index.html`, `/<route>/index.html`,
 * `/<route>.html`), is not a page of its own: it redirects to the route, the
 * way the client router and a static host read such an address. An address
 * the site sends on is read in the same spellings.
 * @param {string} pathname
 * @returns {{ route: string } | { redirect: string, status: number } | null} null when no page stands behind the path
 */
function resolveRoute(pathname) {
  const trimmed = pathname.replace(/\/+$/, '') || '/';
  if (ROUTES.includes(trimmed)) return { route: trimmed };

  const named = (trimmed.replace(/\/index\.html$/i, '').replace(/\.html$/i, '') || '/').toLowerCase();
  const match = ROUTES.find((route) => route.toLowerCase() === named);
  if (match) return { redirect: match, status: 308 };
  const sent = sentOn(named);
  return sent ? { redirect: sent.to, status: sent.status } : null;
}

/**
 * The answer that sends a visitor on. It is asked again each time, like
 * everything a deploy may change.
 * @param {string} location
 * @param {number} status
 * @returns {Response}
 */
function sendTo(location, status) {
  return new Response(null, { status, headers: { Location: location, 'Cache-Control': REVALIDATE } });
}

/**
 * The files one page may be served from, most specific first:
 * index[.theme][.locale].html. Each candidate carries the locale its file
 * actually holds, so Content-Language reports what was served.
 * @param {string} route
 * @param {string} locale
 * @param {string} theme
 * @returns {Array<{ path: string, serves: string }>}
 */
function documentCandidates(route, locale, theme) {
  const basePath = route === '/' ? '/index' : `${route}/index`;
  const themeSuffix = theme === DEFAULT_THEME ? '' : `.${theme}`;
  const localeSuffix = locale === DEFAULT_LOCALE ? '' : `.${locale}`;
  return [
    { path: `${basePath}${themeSuffix}${localeSuffix}.html`, serves: locale },
    { path: `${basePath}${localeSuffix}.html`, serves: locale },
    { path: `${basePath}${themeSuffix}.html`, serves: DEFAULT_LOCALE },
    { path: `${basePath}.html`, serves: DEFAULT_LOCALE },
  ];
}

/**
 * A document as it is sent: with a nonce of its own, written into the policy
 * and into every tag the build marked for it. A script runs only where its
 * tag carries the nonce of the response it came in, so the nonce is new each
 * time and the document is never stored with it.
 * @param {Response} response  The document as the asset store holds it.
 * @param {number} status
 * @param {Headers} headers
 * @returns {Promise<Response>}
 */
async function sendDocument(response, status, headers) {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const body = (await response.text()).replaceAll(`nonce="${NONCE_PLACEHOLDER}"`, `nonce="${nonce}"`);
  headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY.replace(`'nonce-${NONCE_PLACEHOLDER}'`, `'nonce-${nonce}'`));
  headers.set('Permissions-Policy', PERMISSIONS_POLICY);
  // The length of the stored file is not the length of this body.
  headers.delete('Content-Length');
  headers.delete('ETag');
  return new Response(body, { status, headers });
}

// ── Misses ───────────────────────────────────────────────────────────────────

/**
 * The protocol's answer to a miss: plain text, never stored. `no-store`
 * because a miss must not be remembered — the file or the page may exist one
 * deploy later.
 * @returns {Response}
 */
function plainNotFound() {
  return new Response('Not Found\n', {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * The answer for a path no page and no file stands behind. A client that asked
 * for markdown is a machine and gets the plain answer. Everyone else gets the
 * application's not-found document in the negotiated locale and theme — the
 * page the client router draws for this address — so the status and the page
 * agree.
 * @param {{ ASSETS: { fetch: (input: string) => Promise<Response> } }} env
 * @param {URL} url
 * @param {Request} request
 * @param {string} locale
 * @param {string} theme
 * @returns {Promise<Response>}
 */
async function notFound(env, url, request, locale, theme) {
  if ((request.headers.get('accept') || '').includes('text/markdown')) return plainNotFound();

  for (const candidate of documentCandidates(NOT_FOUND_ROUTE, locale, theme)) {
    try {
      const response = await env.ASSETS.fetch(new URL(candidate.path, url.origin).toString());
      if (response.status === 200) {
        const headers = new Headers(response.headers);
        headers.set('Content-Language', candidate.serves);
        headers.set('Vary', 'Accept, Cookie');
        headers.set('Cache-Control', 'no-store');
        return sendDocument(response, 404, headers);
      }
    } catch {
      // try next
    }
  }
  return plainNotFound();
}

// ── Markdown lookup ──────────────────────────────────────────────────────────

/**
 * Serve `<dir>/<locale>.txt` as markdown, falling back to the default locale's
 * file. Returns null on a miss so each caller decides what a miss means: an
 * explicit `.txt` request 404s, a negotiated page request falls through to HTML.
 * @param {{ ASSETS: { fetch: (input: string) => Promise<Response> } }} env
 * @param {URL} url
 * @param {string} locale  Already negotiated by the caller.
 * @param {string} dir  Asset directory holding `<locale>.txt`, e.g. `/docs/api/llms`.
 * @returns {Promise<Response|null>}
 */
async function tryServeMarkdown(env, url, locale, dir) {
  const wanted = `${dir}/${locale}.txt`;
  const base = `${dir}/${DEFAULT_LOCALE}.txt`;
  for (const p of [wanted, base]) {
    const r = await env.ASSETS.fetch(new URL(p, url.origin).toString());
    // Pages answers a missing asset with the SPA shell (200 HTML), so a real
    // hit must not be HTML — otherwise the app shell ships as markdown.
    if (r.status === 200 && !/text\/html/i.test(r.headers.get('content-type') || '')) {
      const headers = new Headers(r.headers);
      headers.set('Content-Type', 'text/markdown; charset=utf-8');
      // Names the locale actually served, not the one asked for.
      headers.set('Content-Language', p === wanted ? locale : DEFAULT_LOCALE);
      headers.set('Vary', 'Accept, Cookie');
      // Regenerated every deploy — agents must never read a stale dump.
      headers.set('Cache-Control', REVALIDATE);
      return new Response(r.body, { status: 200, headers });
    }
  }
  return null;
}

// noinspection JSUnusedGlobalSymbols
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // ── 0. Negotiation ───────────────────────────────────────────────────────
    // Once, up front; every stage below reads these and none re-negotiates.
    const locale = detectLocale(url, request);
    const theme = detectTheme(request);

    // ── 1. llms endpoints ────────────────────────────────────────────────────
    // `<name>.txt` maps to `<name>/<locale>.txt`: per-page files live at
    // `<route>/llms/<locale>.txt`, the concatenated dump at `/llms-full/…`.
    // A miss is an explicit text 404 — falling through would answer a .txt
    // address with a document no agent can read as text. The text of a page
    // that is sent on is sent on too.
    if (pathname.endsWith('/llms.txt') || pathname.endsWith('/llms-full.txt')) {
      const md = await tryServeMarkdown(env, url, locale, pathname.replace(/\.txt$/, ''));
      if (md) return md;
      const sent = sentOn(pathname.replace(/\/llms\.txt$/, ''));
      return sent ? sendTo(`${sent.to.replace(/\/$/, '')}/llms.txt${url.search}`, sent.status) : plainNotFound();
    }

    // ── 2. The route ─────────────────────────────────────────────────────────
    // Asked once, before anything touches the asset store. A second spelling
    // of a page's address is sent to the page, and so is an address the site
    // lists, query string kept.
    const resolved = resolveRoute(pathname);
    if (resolved && 'redirect' in resolved) return sendTo(resolved.redirect + url.search, resolved.status);

    // ── 3. Static files ──────────────────────────────────────────────────────
    // Any dotted path that is not a page and not an .html address. A miss is a
    // real, uncacheable 404, wherever the file would have lived. Pages answers
    // a missing file with the home document instead, and stamping that
    // document with an asset's Cache-Control once pinned HTML under a hashed
    // .js URL as immutable for a year — the loader MIME-rejected it on every
    // later load (the white "Hata" page). A file is never an HTML document
    // here, so HTML means the platform found nothing. A 200/206/304 for a real
    // file passes through untouched — revalidations and range requests must
    // not be swallowed.
    if (!resolved && pathname.includes('.') && !/\.html$/i.test(pathname)) {
      const res = await env.ASSETS.fetch(request);
      const isHtml = /text\/html/i.test(res.headers.get('content-type') || '');
      if (res.status >= 400 || isHtml) return plainNotFound();

      const headers = new Headers(res.headers);
      headers.set('Cache-Control', assetCacheControl(pathname));
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    }

    // No page and no file: the miss is answered here, before the stages that
    // serve a page.
    if (!resolved) return notFound(env, url, request, locale, theme);
    const { route } = resolved;

    // ── 4. Markdown negotiation ──────────────────────────────────────────────
    // An agent that asks for markdown gets this page's llms text at the same
    // URL. Browsers never send `text/markdown`, and a bare `*/*` is no
    // preference — HTML stays the page's primary representation. A route
    // without llms/ falls through too: serving what we have beats a 406.
    if ((request.headers.get('accept') || '').includes('text/markdown')) {
      const dir = route === '/' ? '/llms' : `${route}/llms`;
      const md = await tryServeMarkdown(env, url, locale, dir);
      if (md) return md;
    }

    // ── 5. The document ──────────────────────────────────────────────────────
    // Pattern: index[.theme][.locale].html, most specific first. Locale
    // outranks theme on a partial miss — the wrong colours in the right
    // language beat the right colours in the wrong one. The build renders
    // every variant of every route and fails when one is missing; that, and
    // not the chain, is what guarantees the first candidate. On Pages a
    // missing variant would come back as the home document with a 200, so the
    // tail can only catch a miss where the asset store reports one.
    for (const candidate of documentCandidates(route, locale, theme)) {
      try {
        const response = await env.ASSETS.fetch(new URL(candidate.path, url.origin).toString());
        if (response.status === 200) {
          const headers = new Headers(response.headers);
          headers.set('Content-Language', candidate.serves);
          // This URL also answers markdown, and the body follows the cookie.
          headers.set('Vary', 'Accept, Cookie');
          // The document is the map to the current hashed chunks — a stale
          // copy points at purged files, so it is revalidated every time.
          headers.set('Cache-Control', REVALIDATE);
          return sendDocument(response, 200, headers);
        }
      } catch {
        // try next
      }
    }

    // ── 6. Not found ─────────────────────────────────────────────────────────
    // A route of the build whose documents are not in the asset store: the
    // deploy is broken, and a 404 says so.
    return notFound(env, url, request, locale, theme);
  }
};

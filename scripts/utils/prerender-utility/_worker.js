// Written in during the build (prerender.js): the locales from the language
// module's languages.json, the default one, the themes and the redirects from
// src/local/site.json, the routes from the router, the not-found route from
// config.yaml, the policies documents are sent with from lib/csp.js and the
// site's own sources, and the names of a document's file and of a text's
// from lib/site.js.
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
// Whose visitors are asked before a visit is measured, and the word a document
// holds for one who is and for one who is not (tools/scripts/lib/measurement.js).
const ASKED_COUNTRIES = __ASKED_COUNTRIES__;
const ASKED_MARK = __ASKED_MARK__;
const UNASKED_MARK = __UNASKED_MARK__;
// The name of the file a document is written to, by its theme and its locale:
// the function the prerender names the documents with, as it stands there.
const documentFile = __DOCUMENT_FILE__;
// The name of a file in one locale: the function the build names the llms
// texts with, as it stands there.
const fileIn = __FILE_IN__;

// ─────────────────────────────────────────────────────────────────────────────
// The site's edge worker. Every request flows through seven stages, in order:
//
//   0. the address           locale (the first part of the path), theme (cookie)
//   1. llms endpoints        <route>/llms.txt, /llms-full.txt → markdown
//   2. the route             is the path one of the site's own pages?
//   3. static files          any other dotted path; a miss is a real 404, and
//                            a path that is no page either is not found here
//   4. markdown negotiation  Accept: text/markdown → this page's llms text
//   5. the document          index.<theme>.<locale>.html
//   6. not found             a page whose documents are missing: the same 404
//
// A path that is no page and no file gets the app's not-found document, with
// a 404, before the stages that serve a page.
//
// The order is correctness, not style: llms paths end in `.txt`, so stage 3
// would swallow them if it ran first.
//
// A page has one address in each language: its route under the language's
// name (/en/company). The language is read from there and from nowhere else:
// no cookie and no header of the visitor has a part in it, so an address is
// the same page for everyone who opens it. An address that names no language
// serves no page. It is sent on, for good, to the page in the site's default
// language: that language decides where such an address leads and nothing
// else. The parameter the language once stood in (?locale=) is read for this
// alone: an address that carries it is sent on to the page it meant. An llms
// text once stood at the address of its file, which named the language after
// the text (/llms-full/tr.txt). That address is sent on to the text as well.
// The name a text's file has now is no address, as a document's is none.
//
// Every second spelling of an address is answered in one step, with the
// address of the page as it is written everywhere: the language in lower
// case, the route as the router names it, one slash between its parts and
// none at the end, no parameter of the language. The rest of the query goes
// with it as it came.
//
// The worker knows the site's pages. The build bakes the list of prerendered
// routes in (ROUTES, next to the locales and themes), so a path either names a
// page or it does not. The asset store answers a file it does not hold with
// a 404: the build leaves no index.html at the root of dist/, which is what
// the store would answer every miss with, under a 200. A file a deploy took
// out may still be answered for up to seven days, from the store's own cache.
// The store also answers a
// path from the file of the same name with .html after it, so a document has
// a second path there (/company/index.g90.tr). No stage reads an HTML answer
// to a file's path as a hit.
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

// ── The address ──────────────────────────────────────────────────────────────
// Each reader validates against the injected values, so the files they are
// read from stay the single authority on what exists. All are pure: the same
// request is always read the same way.

/**
 * The language an address names, and the path that follows it. The name is the
 * first part of the path, read without regard to letter case: /EN/company
 * names English, and is a second spelling of /en/company. An address that
 * names no language keeps its whole path.
 * @param {string} pathname
 * @returns {{ locale: string | null, written: boolean, path: string }} `written` is false where the name stands in another letter case
 */
function readLanguage(pathname) {
  const [, first = '', ...rest] = pathname.split('/');
  const locale = LOCALES.find((name) => name === first.toLowerCase()) ?? null;
  return locale ? { locale, written: first === locale, path: `/${rest.join('/')}` } : { locale: null, written: true, path: pathname };
}

/**
 * The parameter the language once stood in, and the query without it. A
 * query that does not hold the parameter goes on as it came. From one that
 * holds it the parameter is taken out, wherever and however often it stands
 * (the first one names the language), and the other pairs go on as they were
 * written: they are not parsed and written again.
 * @param {string} search  The query of the address, with its question mark.
 * @returns {{ asked: boolean, locale: string | null, rest: string }} `locale` is null where the parameter names no language of the site
 */
function readOldParameter(search) {
  // A name or a value as it reads once the address is decoded. One that does not decode names nothing.
  const read = (/** @type {string} */ written) => {
    try {
      return decodeURIComponent(written.replace(/\+/g, ' '));
    } catch {
      return null;
    }
  };
  const named = (/** @type {string} */ pair) => read(pair.split('=')[0]) === 'locale';
  const pairs = search.replace(/^\?/, '').split('&');
  const old = pairs.filter(named);
  if (old.length === 0) return { asked: false, locale: null, rest: search };
  const value = old[0].includes('=') ? read(old[0].slice(old[0].indexOf('=') + 1)) : null;
  const kept = pairs.filter((pair) => !named(pair) && pair !== '').join('&');
  return { asked: true, locale: LOCALES.find((name) => name === value) ?? null, rest: kept ? `?${kept}` : '' };
}

/**
 * The address an llms text once stood at, that of its file: /llms-full/tr.txt,
 * /company/llms/tr.txt. It named its language there, and stood under none.
 * @param {string} pathname  An address that names no language at its start.
 * @returns {{ locale: string, path: string } | null} The language, and the address of the text without it. Null for any other address
 */
function readOldFile(pathname) {
  const [, text, name] = pathname.match(/^(.*\/llms(?:-full)?)\/([^/]+)\.txt$/) ?? [];
  return LOCALES.includes(name) ? { locale: name, path: `${text}.txt` } : null;
}

/**
 * Whether a path is that of a built llms text, by the name of its file.
 * @param {string} pathname
 * @returns {boolean}
 */
function isTextFile(pathname) {
  const name = pathname.slice(pathname.lastIndexOf('/') + 1);
  return LOCALES.some((locale) => name === fileIn('llms', locale, 'txt') || name === fileIn('llms-full', locale, 'txt'));
}

/**
 * The address of a page in a language: its route under the language's name.
 * @param {string} locale
 * @param {string} route
 * @returns {string}
 */
function addressIn(locale, route) {
  return route === '/' ? `/${locale}` : `/${locale}${route}`;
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
 * The files one page may be served from in a language, the one in the
 * visitor's theme first, then the one in the default theme: each by its
 * whole name, index.<theme>.<locale>.html. A page is never served from the
 * file of another language: an address names its language, and what stands
 * there is that page or nothing.
 * @param {string} route
 * @param {string} locale
 * @param {string} theme
 * @returns {string[]}
 */
function documentCandidates(route, locale, theme) {
  const folder = route === '/' ? '' : route;
  return [...new Set([theme, DEFAULT_THEME])].map((name) => `${folder}/${documentFile(name, locale)}`);
}

/**
 * Whether a visitor is asked before the visit is measured, by the country
 * Cloudflare says the request came from. One it cannot place is asked: a
 * request without a country, from an unknown one (XX) or from Tor (T1).
 * @param {Request & { cf?: { country?: string } }} request
 * @returns {boolean}
 */
function isAsked(request) {
  const country = request.cf?.country ?? 'XX';
  return !/^[A-Z]{2}$/.test(country) || country === 'XX' || ASKED_COUNTRIES.includes(country);
}

/**
 * A document as it is sent: with a nonce of its own, written into the policy
 * and into every tag the build marked for it. A script runs only where its
 * tag carries the nonce of the response it came in, so the nonce is new each
 * time and the document is never stored with it. The build writes a document
 * for a visitor who is asked before the visit is measured. For one who is
 * not, the other word is written in.
 * @param {Request} request
 * @param {Response} response  The document as the asset store holds it.
 * @param {number} status
 * @param {Headers} headers
 * @returns {Promise<Response>}
 */
async function sendDocument(request, response, status, headers) {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const marked = (await response.text()).replaceAll(`nonce="${NONCE_PLACEHOLDER}"`, `nonce="${nonce}"`);
  const body = isAsked(request) ? marked : marked.replace(ASKED_MARK, UNASKED_MARK);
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
 * Whether the client asks for markdown: it names it, does not turn it down
 * (`q=0`), and does not want HTML more. A type is wanted by its `q`, wholly
 * where none is given. HTML that is not named is wanted as much as the closest
 * wildcard that takes it in; markdown is asked for by its name alone.
 * @param {Request} request
 * @returns {boolean}
 */
function wantsMarkdown(request) {
  const accept = (request.headers.get('accept') || '').toLowerCase();
  const ranges = accept.split(',').map((one) => one.split(';').map((part) => part.trim()));
  // By the first of these names the client gives.
  const wished = (/** @type {string[]} */ ...names) => {
    const range = names.map((name) => ranges.find(([given]) => given === name)).find((one) => one !== undefined);
    if (!range) return 0;
    const weight = range.find((part) => part.startsWith('q='));
    return weight === undefined ? 1 : Number(weight.slice(2)) || 0;
  };
  const markdown = wished('text/markdown');
  return markdown > 0 && markdown >= wished('text/html', 'text/*', '*/*');
}

/**
 * The answer for a path no page and no file stands behind. A client that asked
 * for markdown is a machine and gets the plain answer. Everyone else gets the
 * application's not-found document in the language the address names (the
 * default one where it names none) and the visitor's theme — the page the
 * client router draws for this address — so the status and the page agree.
 * @param {{ ASSETS: { fetch: (input: string) => Promise<Response> } }} env
 * @param {URL} url
 * @param {Request} request
 * @param {string} locale
 * @param {string} theme
 * @returns {Promise<Response>}
 */
async function notFound(env, url, request, locale, theme) {
  if (wantsMarkdown(request)) return plainNotFound();

  for (const candidate of documentCandidates(NOT_FOUND_ROUTE, locale, theme)) {
    try {
      const response = await env.ASSETS.fetch(new URL(candidate, url.origin).toString());
      if (response.status === 200) {
        const headers = new Headers(response.headers);
        headers.set('Content-Language', locale);
        headers.set('Vary', 'Accept, Cookie');
        headers.set('Cache-Control', 'no-store');
        return sendDocument(request, response, 404, headers);
      }
    } catch {
      // try next
    }
  }
  return plainNotFound();
}

// ── Markdown lookup ──────────────────────────────────────────────────────────

/**
 * Serve an llms text as markdown, from its file in the language asked for
 * (llms.tr.txt, in the folder of its page). A text is never served from the
 * file of another language. Returns null on a miss so each caller decides
 * what a miss means: an explicit `.txt` request 404s, a negotiated page
 * request falls through to HTML.
 * @param {{ ASSETS: { fetch: (input: string) => Promise<Response> } }} env
 * @param {URL} url
 * @param {string} locale  The language the address names.
 * @param {string} route  The page the text belongs to, '/' for a text of the whole site.
 * @param {string} [stem]  The name of the text: 'llms', or 'llms-full' for every page in one file.
 * @returns {Promise<Response|null>}
 */
async function tryServeMarkdown(env, url, locale, route, stem = 'llms') {
  const file = `${route === '/' ? '' : route}/${fileIn(stem, locale, 'txt')}`;
  const r = await env.ASSETS.fetch(new URL(file, url.origin).toString());
  // A text the store does not hold is a 404 there. A hit is never HTML: a
  // store that answered a miss with a document (an index.html at the root
  // of dist/) would otherwise ship that document as markdown.
  if (r.status !== 200 || /text\/html/i.test(r.headers.get('content-type') || '')) return null;
  const headers = new Headers(r.headers);
  headers.set('Content-Type', 'text/markdown; charset=utf-8');
  headers.set('Content-Language', locale);
  headers.set('Vary', 'Accept, Cookie');
  // Regenerated every deploy — agents must never read a stale dump.
  headers.set('Cache-Control', REVALIDATE);
  return new Response(r.body, { status: 200, headers });
}

// The answer to a request, stage by stage.
const site = {
  async fetch(request, env) {
    const url = new URL(request.url);

    // ── 0. The address ───────────────────────────────────────────────────────
    // Read once, up front; every stage below reads these and none reads the
    // request for them again. `meant` is the language the address names: at
    // its start, else in the old address of a text's file, else in the old
    // parameter. `asked` is the language of the answer: that one, or the
    // default. `own` says the address is written as the site writes it (a
    // language in lower case, no old parameter, no slash at the end, no two in
    // a row), so what stands there is served and not sent on.
    const single = url.pathname.replace(/\/{2,}/g, '/');
    const named = readLanguage(single);
    const oldFile = named.locale === null ? readOldFile(single) : null;
    const old = readOldParameter(url.search);
    const pathname = oldFile?.path ?? named.path;
    const meant = named.locale ?? oldFile?.locale ?? old.locale;
    const asked = meant ?? DEFAULT_LOCALE;
    const slashed = url.pathname.length > 1 && url.pathname.endsWith('/');
    const doubled = single !== url.pathname;
    const own = named.locale !== null && named.written && !old.asked && !slashed && !doubled;
    const theme = detectTheme(request);

    // ── 1. llms endpoints ────────────────────────────────────────────────────
    // The file of a text stands in the folder of its page and names its
    // language (`<route>/llms.<locale>.txt`), and the whole site in one file
    // stands at the root (`/llms-full.<locale>.txt`).
    // A text has the address of its page with /llms.txt after it, under the
    // language as the page is. The two texts of the whole site stand at the
    // root as well, where an agent looks for them first, in the default
    // language. A miss is an explicit text 404 — falling through would
    // answer a .txt address with a document no agent can read as text — and
    // no address is sent on to a text that is not there.
    if (pathname === '/llms.txt' || pathname === '/llms-full.txt') {
      // Served where the address is written as the site writes it: under a
      // language, or at the root with nothing else in it.
      const atRoot = meant === null && !old.asked && !doubled;
      const md = await tryServeMarkdown(env, url, asked, '/', pathname === '/llms.txt' ? 'llms' : 'llms-full');
      if (!md) return plainNotFound();
      if (own || atRoot) return md;
      // The old parameter with no language of the site in it names the root file.
      return sendTo(`${meant !== null ? `/${asked}` : ''}${pathname}${old.rest}`, 308);
    }
    if (pathname.endsWith('/llms.txt')) {
      const page = resolveRoute(pathname.replace(/\/llms\.txt$/, ''));
      if (!page) return plainNotFound();
      const route = 'redirect' in page ? page.redirect : page.route;
      const md = await tryServeMarkdown(env, url, asked, route);
      if (!md) return plainNotFound();
      // Served where the address is written as the site writes it. Another
      // spelling of the page before /llms.txt is a second spelling of the text.
      if (own && 'route' in page && pathname === `${route === '/' ? '' : route}/llms.txt`) return md;
      // The text of a page that is sent on is sent on with it, in the same
      // one step and for as long as the site lists.
      return sendTo(`${addressIn(asked, route)}/llms.txt${old.rest}`, 'redirect' in page ? page.status : 308);
    }

    // ── 2. The route ─────────────────────────────────────────────────────────
    // Asked once, before anything touches the asset store. A second spelling
    // of a page's address is sent to the page, and so is an address the site
    // lists: in one step, under the language, the rest of the query kept. A
    // page asked for without a language, with the old parameter, with a slash at
    // its end or with two in a row is a second spelling too.
    const resolved = resolveRoute(pathname);
    if (resolved && 'redirect' in resolved) return sendTo(addressIn(asked, resolved.redirect) + old.rest, resolved.status);
    if (resolved && (!own || pathname !== resolved.route)) return sendTo(addressIn(asked, resolved.route) + old.rest, 308);

    // ── 3. Static files ──────────────────────────────────────────────────────
    // Any dotted path that is not a page and not an .html address. A file is
    // served at its own path, with no language before it. A miss is a
    // real, uncacheable 404, wherever the file would have lived. A file is
    // never an HTML document here, so an HTML answer is a miss too. The store
    // answers a path from the file of the same name with .html after it:
    // asked for /company/index.g90.tr it gives the document, which would
    // leave here as a plain file, with no nonce and no policy. And a store
    // that held an index.html at its root would answer every miss with it:
    // stamping that document with an asset's Cache-Control once pinned HTML
    // under a hashed .js URL as immutable for a year — the loader
    // MIME-rejected it on every later load (the white "Hata" page). A
    // 200/206/304 for a real file passes through untouched — revalidations
    // and range requests must not be swallowed. The file of an llms text is
    // not served as a file: the text has its address in stage 1, and one
    // address alone.
    if (!resolved && url.pathname.includes('.') && !/\.html$/i.test(url.pathname)) {
      if (isTextFile(url.pathname)) return plainNotFound();
      const res = await env.ASSETS.fetch(request);
      const isHtml = /text\/html/i.test(res.headers.get('content-type') || '');
      if (res.status >= 400 || isHtml) return plainNotFound();

      const headers = new Headers(res.headers);
      headers.set('Cache-Control', assetCacheControl(url.pathname));
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    }

    // No page and no file: the miss is answered here, before the stages that
    // serve a page, and it is not sent on. An address that names no language
    // gets the not-found document of the default one, whatever its query
    // says: the application then writes the address under that language
    // before it starts (base/entry/language.ts).
    const locale = named.locale ?? DEFAULT_LOCALE;
    if (!resolved) return notFound(env, url, request, locale, theme);
    const { route } = resolved;

    // ── 4. Markdown negotiation ──────────────────────────────────────────────
    // An agent that asks for markdown gets this page's llms text at the same
    // URL (wantsMarkdown). Browsers never send `text/markdown`, and a bare
    // `*/*` is no preference — HTML stays the page's primary representation. A route
    // without a text falls through too: serving what we have beats a 406.
    if (wantsMarkdown(request)) {
      const md = await tryServeMarkdown(env, url, locale, route);
      if (md) return md;
    }

    // ── 5. The document ──────────────────────────────────────────────────────
    // Pattern: index.<theme>.<locale>.html, the visitor's theme first. A
    // page in the wrong colours is still the page, so a missing theme falls to
    // the file of the default one. The build renders every variant of every
    // route and fails when one is missing; that, and not the chain, is what
    // guarantees the first candidate. The asset store reports a missing
    // variant with a 404, and the chain goes on to the next.
    for (const candidate of documentCandidates(route, locale, theme)) {
      try {
        const response = await env.ASSETS.fetch(new URL(candidate, url.origin).toString());
        if (response.status === 200) {
          const headers = new Headers(response.headers);
          headers.set('Content-Language', locale);
          // This URL also answers markdown, and the body follows the theme's cookie.
          headers.set('Vary', 'Accept, Cookie');
          // The document is the map to the current hashed chunks — a stale
          // copy points at purged files, so it is revalidated every time.
          headers.set('Cache-Control', REVALIDATE);
          return sendDocument(request, response, 200, headers);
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

// noinspection JSUnusedGlobalSymbols
export default {
  // The same site stands under the platform's own name (<project>.pages.dev)
  // as well. It is served there, and a search engine is told to leave that
  // copy out.
  async fetch(request, env) {
    const response = await site.fetch(request, env);
    if (!new URL(request.url).hostname.endsWith('.pages.dev')) return response;
    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', 'noindex');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
};

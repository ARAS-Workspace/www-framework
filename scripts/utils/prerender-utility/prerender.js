#!/usr/bin/env node

/**
 * SSG Pre-Rendering Pipeline
 *
 * One document for each page, locale and theme: index[.theme][.locale].html,
 * the source locale's named without it. Each is rendered from the address it
 * is served at, the page's route under the locale's name.
 *
 * The documents are React's own server render of the application
 * (base/entry/entry-server.tsx, built by `npm run build:server`), set into the shell
 * the client build wrote. The browser adopts them as they stand.
 *
 * Usage: npm run prod
 * Requirements: npm --prefix tools/scripts ci
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, join, relative, sep } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import yaml from 'js-yaml';
import { loadEnv } from 'vite';
import { contentSecurityPolicy, NONCE_PLACEHOLDER, PERMISSIONS_POLICY } from '../../lib/csp.js';
import { buildRouteList, buildRoutePages } from '../../lib/route-sources.js';
import { addressIn, fileIn, isFilePath, readSite, SITE_FILE } from '../../lib/site.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PROJECT_ROOT = join(__dirname, '..', '..', '..', '..');
const DIST_DIR = join(PROJECT_ROOT, 'dist');
const CONFIG_PATH = join(__dirname, 'config.yaml');
const ROUTER_PATH = join(PROJECT_ROOT, 'src/router/index.tsx');
const SRC_ROOT = join(PROJECT_ROOT, 'src');
// The application's server render, built by `npm run build:server`.
const SERVER_ENTRY = join(PROJECT_ROOT, 'build/server/entry-server.js');
// Which file each module became, written by the client build.
const MANIFEST_DIR = join(DIST_DIR, '.vite');

/**
 * @typedef {Object} Config
 * @property {string} production_url
 * @property {string} default_locale  Where an address that names no locale is sent.
 * @property {string} source_locale  The locale a file is named without.
 * @property {string} default_theme
 * @property {string[]} locales
 * @property {string[]} themes
 * @property {string[]} routes
 * @property {string} not_found_route
 * @property {string[]} unlisted_routes
 * @property {import('../../lib/site.js').Redirect[]} redirects
 * @property {string[]} preload_fonts
 * @property {string} content_security_policy  With the nonce left as lib/csp.js names it.
 */

/**
 * @typedef {Object} RenderedDocument
 * @property {string} route
 * @property {string} outputPath
 * @property {string} html
 * @property {string | undefined} changed  When the page last changed, as its own structured data says it.
 */

const log = {
  info: (/** @type {string} */ msg) => console.log(`[INFO] ${msg}`),
  error: (/** @type {string} */ msg) => console.error(`[ERROR] ${msg}`),
};

/**
 * Load the configuration, from the three places it stands in: the values of
 * the site and its languages (lib/site.js reads both, from the files the
 * application reads them from too), this tool's own settings (config.yaml
 * beside this file), and the routes of the site: the router's own list,
 * taken from the library every script reads the router through.
 * @returns {Config}
 */
function loadConfig() {
  const site = readSite(PROJECT_ROOT);
  /** @type {{ not_found_route: string, preload_fonts?: string[] }} */
  const own = /** @type {any} */ (yaml.load(readFileSync(CONFIG_PATH, 'utf8')));
  const routes = buildRouteList(ROUTER_PATH, SRC_ROOT);
  const unknown = site.unlistedRoutes.filter((route) => !routes.includes(route));
  if (unknown.length > 0) throw new Error(`${SITE_FILE}: unlistedRoutes names ${unknown.join(', ')}, which is no route of the site`);
  for (const { from, to } of site.redirects) {
    if (routes.includes(from)) throw new Error(`${SITE_FILE}: redirects sends ${from} away, which is a route of the site`);
    if (!routes.includes(to)) throw new Error(`${SITE_FILE}: redirects sends ${from} to ${to}, which is no route of the site`);
  }
  // The first part of an address is where its language stands. A route or a
  // listed address that begins with the name of one would be read as the
  // home page, or as another page, in that language. And a route that ends
  // the way a file's name does would be read as a file by everything that
  // tells a page from a file by its name (lib/site.js, the links).
  const first = (/** @type {string} */ address) => address.split('/')[1].toLowerCase();
  for (const [what, address] of [
    ...routes.map((route) => ['the router names the route', route]),
    ...site.redirects.map(({ from }) => [`${SITE_FILE}: redirects sends on`, from]),
    ['config.yaml: not_found_route is', own.not_found_route],
  ]) {
    if (site.locales.includes(first(address))) throw new Error(`${what} ${address}, which begins with the name of a language`);
  }
  const dotted = routes.filter((route) => isFilePath(route));
  if (dotted.length > 0) throw new Error(`the router names ${dotted.join(', ')}: a route that ends in an extension is read as a file`);

  return {
    production_url: site.url,
    locales: site.locales,
    default_locale: site.defaultLocale,
    source_locale: site.sourceLocale,
    // The light theme is the one a first visit gets, and the one a document
    // is named without.
    themes: [site.themes.light, site.themes.dark],
    default_theme: site.themes.light,
    not_found_route: own.not_found_route,
    unlisted_routes: site.unlistedRoutes,
    redirects: site.redirects,
    preload_fonts: own.preload_fonts ?? [],
    // A source the site names by a variable is read from the variables the
    // client build was given (vite build runs in the production mode).
    content_security_policy: contentSecurityPolicy(site.contentSecurityPolicy, loadEnv('production', PROJECT_ROOT, 'VITE_')),
    routes,
  };
}

/**
 * The files each document loads, keyed `<route>|<locale>`: the module of the
 * route's page, its MDX body in that locale, and everything the two import,
 * as the client build named them. In the browser Vite adds these links itself
 * when the page's code runs. Written into the document, the page is styled
 * before any script and its scripts are fetched together.
 * @param {Config} config
 * @returns {Map<string, { scripts: string[], styles: string[] }>}
 */
function collectPageFiles(config) {
  /** @type {Record<string, { file: string, imports?: string[], css?: string[] }>} */
  const manifest = JSON.parse(readFileSync(join(MANIFEST_DIR, 'manifest.json'), 'utf8'));

  /**
   * A module and everything it imports statically.
   * @param {string} key
   * @param {Set<string>} seen
   * @returns {Set<string>}
   */
  const reach = (key, seen) => {
    if (seen.has(key)) return seen;
    if (!manifest[key]) throw new Error(`The client build has no module ${key}`);
    seen.add(key);
    for (const imported of manifest[key].imports ?? []) reach(imported, seen);
    return seen;
  };

  // What the entry script brings is in every document already.
  const entry = reach('index.html', new Set());
  const entryStyles = new Set([...entry].flatMap((key) => manifest[key].css ?? []));

  const pages = buildRoutePages(ROUTER_PATH, SRC_ROOT);
  const files = new Map();
  for (const route of config.routes) {
    const page = pages.get(route);
    if (!page) throw new Error(`The router has no page for ${route}`);

    // A page written in MDX has a body in every locale: its address under a
    // locale serves that body or nothing, and no page is drawn from another
    // language's.
    const bodies = config.locales.map((locale) => join(page.content, fileIn({ sourceLocale: config.source_locale }, 'index', locale, 'mdx')));
    const written = bodies.filter((file) => existsSync(file));
    if (written.length > 0 && written.length < bodies.length) {
      const lacking = bodies.filter((file) => !existsSync(file)).map((file) => relative(PROJECT_ROOT, file).split(sep).join('/'));
      throw new Error(`${route} is not written in every language of the site: ${lacking.join(', ')} is not there`);
    }

    // A page that keeps what it says of itself beside its body (a post's
    // meta.json) says it in every locale too: its title is drawn from there
    // in the language of the document, and from no other.
    const said = join(page.content, 'meta.json');
    if (existsSync(said)) {
      const { seo } = JSON.parse(readFileSync(said, 'utf8'));
      const untitled = config.locales.filter((locale) => typeof seo?.[locale]?.title !== 'string' || seo[locale].title.trim() === '');
      if (untitled.length > 0) throw new Error(`${route}: ${relative(PROJECT_ROOT, said).split(sep).join('/')} gives no title in ${untitled.join(', ')}`);
    }

    for (const [at, locale] of config.locales.entries()) {
      const body = existsSync(bodies[at]) ? bodies[at] : undefined;

      const keys = new Set();
      for (const module of body ? [page.component, body] : [page.component]) {
        reach(relative(PROJECT_ROOT, module).split(sep).join('/'), keys);
      }
      const added = [...keys].filter((key) => !entry.has(key));
      files.set(`${route}|${locale}`, {
        scripts: added.map((key) => manifest[key].file),
        styles: [...new Set(added.flatMap((key) => manifest[key].css ?? []))].filter((file) => !entryStyles.has(file)),
      });
    }
  }
  return files;
}

/**
 * The links that have the browser fetch the fonts of config.yaml with the
 * document. A font is always fetched without credentials, and a link that
 * does not say so (crossorigin) would have it fetched a second time.
 * @param {Config} config
 * @returns {string[]}
 */
function fontLinks(config) {
  const assets = readdirSync(join(DIST_DIR, 'assets'));
  return config.preload_fonts.map((name) => {
    const files = assets.filter((file) => file.replace(/-[\w-]{8}\.woff2$/, '') === name);
    if (files.length !== 1) throw new Error(`config.yaml: preload_fonts names ${name}, and the build has ${files.length} files of that name`);
    return `<link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/${files[0]}">`;
  });
}

const attr = (/** @type {unknown} */ value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * The head a page asked for, as the tags the application writes in the
 * browser (src/shared/seo/useHead.ts): what its first effect finds there is
 * what it would have written.
 * @param {{ meta?: any[], links?: any[], schemas?: any[] }} head
 * @returns {string[]}
 */
function headMarkup(head) {
  const tags = [];
  for (const tag of head.meta ?? []) {
    const name = tag.name ? ` name="${attr(tag.name)}"` : '';
    const property = tag.property ? ` property="${attr(tag.property)}"` : '';
    const equiv = tag.httpEquiv ? ` http-equiv="${attr(tag.httpEquiv)}"` : '';
    tags.push(`<meta${name}${property}${equiv} content="${attr(tag.content)}" data-head="true">`);
  }
  for (const tag of head.links ?? []) {
    const lang = tag.hrefLang ? ` hreflang="${attr(tag.hrefLang)}"` : '';
    tags.push(`<link rel="${attr(tag.rel)}" href="${attr(tag.href)}"${lang} data-head="true">`);
  }
  for (const schema of head.schemas ?? []) {
    tags.push(`<script type="application/ld+json" data-head="true">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>`);
  }
  return tags;
}

// The places of the shell a document is set into, each there exactly once.
const SHELL = {
  html: /<html lang="[^"]*">/,
  head: /<\/head>/,
  root: /<div id="root"><\/div>/,
};

/**
 * Render a single route with locale and theme. Writes nothing: the document
 * goes back to prerenderAll, which writes every document after the last
 * render.
 * @param {(url: string, locale: string, theme: string) => Promise<{ html: string, head: any }>} render
 * @param {string} shell
 * @param {Map<string, { scripts: string[], styles: string[] }>} files
 * @param {string[]} fonts
 * @param {string} route
 * @param {string} locale
 * @param {string} theme
 * @param {Config} config
 * @returns {Promise<RenderedDocument | null>} null when the render failed
 */
async function prerenderRoute(render, shell, files, fonts, route, locale, theme, config) {
  // Filename pattern: index[.theme][.locale].html
  const outputFile = route === '/' ? 'index' : `${route.replace(/^\//, '')}/index`;
  const themeSuffix = theme === config.default_theme ? '' : `.${theme}`;
  const outputPath = join(DIST_DIR, fileIn({ sourceLocale: config.source_locale }, `${outputFile}${themeSuffix}`, locale, 'html'));

  const label = `${route} [${locale}] [${theme}]`;
  log.info(`Rendering ${label}`);

  try {
    // The address the document is served at. The application reads its
    // language from there, as it does in the browser.
    const rendered = await render(`${config.production_url.replace(/\/$/, '')}${addressIn(locale, route)}`, locale, theme);

    // A page names its own address to a search engine (canonical). A document
    // that names another one would send its readers there.
    const own = `${config.production_url.replace(/\/$/, '')}${addressIn(locale, route)}`;
    const canonical = (rendered.head?.links ?? []).find((/** @type {{ rel: string }} */ link) => link.rel === 'canonical')?.href;
    if (canonical !== undefined && canonical !== own) {
      log.error(`${label} names ${canonical} as its address, and is served at ${own}`);
      return null;
    }

    // React marks a part that was still loading, or that failed, when the
    // render ended. Such a part would be the loading indicator in the file,
    // for every visitor: the document is whole or it is not written.
    if (/<!--\$[?!]-->/.test(rendered.html)) {
      log.error(`A part of ${label} was not rendered`);
      return null;
    }

    const links = files.get(`${route}|${locale}`);
    const inHead = [
      ...(rendered.head ? headMarkup(rendered.head) : []),
      ...fonts,
      // The nonce of the response goes where the client build writes it too.
      ...(links?.scripts ?? []).map((file) => `<link rel="modulepreload" as="script" crossorigin href="/${file}" nonce="${NONCE_PLACEHOLDER}">`),
      ...(links?.styles ?? []).map((file) => `<link rel="stylesheet" crossorigin href="/${file}" nonce="${NONCE_PLACEHOLDER}">`),
    ];
    // data-route: the address this document was rendered from. The not-found
    // document is served for other addresses, and the application's first
    // render there has to be the render this one was.
    let html = shell
      .replace(SHELL.html, () => `<html lang="${locale}" data-carbon-theme="${theme}" data-route="${route}">`)
      .replace(SHELL.head, () => `  ${inHead.join('\n    ')}\n  </head>`)
      .replace(SHELL.root, () => `<div id="root">${rendered.html}</div>`);
    if (rendered.head) html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${attr(rendered.head.title)}</title>`);

    if (html.length < 1000) {
      log.error(`Empty HTML for ${label}`);
      return null;
    }

    log.info(`Success: ${label}`);
    // The page says when it last changed (dateModified) or says nothing.
    const changed = (rendered.head?.schemas ?? []).map((schema) => schema.dateModified).find(Boolean);
    return { route, outputPath, html, changed };
  } catch (error) {
    log.error(`Failed ${label}: ${error.message.substring(0, 150)}`);
    return null;
  }
}

/**
 * Pre-render all route × locale × theme combinations
 * @param {Config} config
 * @returns {Promise<RenderedDocument[]>} The documents that were rendered and written
 */
async function prerenderAll(config) {
  const shell = readFileSync(join(DIST_DIR, 'index.html'), 'utf8');
  for (const [name, part] of Object.entries(SHELL)) {
    if ((shell.match(new RegExp(part.source, 'g')) ?? []).length !== 1) {
      throw new Error(`dist/index.html is not the shell of the client build (its ${name} part is not there once). Run npm run build first`);
    }
  }
  // Every document carries what the shell says of the site. A value that was
  // not written into it (lib/shell.js) would stand in all of them by its name.
  const unwritten = shell.match(/%SITE_\w+%/g);
  if (unwritten) throw new Error(`dist/index.html asks for ${unwritten.join(', ')}: the build did not write the site's values into it`);
  // A script of the shell without the place of the nonce would be refused in
  // every document (html.cspNonce in base/vite.config.ts).
  const scripts = shell.match(/<script\b[^>]*\ssrc=[^>]*>/g) ?? [];
  const unplaced = scripts.filter((tag) => !tag.includes(` nonce="${NONCE_PLACEHOLDER}"`));
  if (scripts.length === 0 || unplaced.length > 0) throw new Error(`dist/index.html: ${unplaced.length || 'no'} script(s) of the client build carry no nonce placeholder: the build did not write it (html.cspNonce)`);

  const files = collectPageFiles(config);
  const fonts = fontLinks(config);
  // The manifest is the build's own record, not a file of the site.
  rmSync(MANIFEST_DIR, { recursive: true, force: true });

  const { render } = await import(pathToFileURL(SERVER_ENTRY).href);

  log.info(`Pre-rendering ${config.routes.length} routes and the not-found page × ${config.locales.length} locales × ${config.themes.length} themes`);

  /** @type {Array<{ route: string, locale: string, theme: string }>} */
  const tasks = [];
  // The not-found page is rendered like a route, from an address that names
  // no page: the router's catch-all route draws it. It is not one of
  // config.routes: the sitemap and the worker's route list leave it out, and
  // the worker serves it with a 404.
  for (const route of [...config.routes, config.not_found_route]) {
    for (const locale of config.locales) {
      for (const theme of config.themes) {
        tasks.push({ route, locale, theme });
      }
    }
  }

  const results = [];
  for (const { route, locale, theme } of tasks) {
    results.push(await prerenderRoute(render, shell, files, fonts, route, locale, theme, config));
  }

  // Written after the last render. The home document takes the shell's place
  // in dist/, and the shell was read before any document existed.
  const rendered = results.filter((result) => result !== null);
  for (const { outputPath, html } of rendered) {
    const outputDir = dirname(outputPath);
    if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
    writeFileSync(outputPath, html, 'utf-8');
  }

  return rendered;
}

/**
 * Generate the edge worker from its template (_worker.js beside this file),
 * with what the build knows of the site written in
 * @param {Config} config
 */
function generateWorker(config) {
  const workerTemplate = readFileSync(join(__dirname, '_worker.js'), 'utf-8');
  const workerCode = workerTemplate
    .replace('__LOCALES__', JSON.stringify(config.locales))
    .replace('__DEFAULT_LOCALE__', `'${config.default_locale}'`)
    .replace('__SOURCE_LOCALE__', `'${config.source_locale}'`)
    .replace('__THEMES__', JSON.stringify(config.themes))
    .replace('__DEFAULT_THEME__', `'${config.default_theme}'`)
    .replace('__ROUTES__', JSON.stringify(config.routes))
    .replace('__REDIRECTS__', JSON.stringify(config.redirects))
    .replace('__NOT_FOUND_ROUTE__', `'${config.not_found_route}'`)
    .replace('__CONTENT_SECURITY_POLICY__', () => JSON.stringify(config.content_security_policy))
    .replace('__PERMISSIONS_POLICY__', () => JSON.stringify(PERMISSIONS_POLICY))
    .replace('__NONCE_PLACEHOLDER__', () => JSON.stringify(NONCE_PLACEHOLDER));

  writeFileSync(join(DIST_DIR, '_worker.js'), workerCode, 'utf-8');
  log.info(`CF Worker built (locales: ${config.locales.join(', ')}, themes: ${config.themes.join(', ')}, routes: ${config.routes.length})`);
}

/**
 * Generate sitemap.xml from routes and config. A page stands in it once for
 * each language, at the address that language is served at, and every entry
 * names all of them: itself, the others, and under x-default the one an
 * address without a language is sent to. That is the list the page's own
 * document carries (src/shared/seo/SEO.tsx). An address without a language
 * is no page and is not listed. A page stands with the date it gives itself
 * (lastmod). A page that gives none has no date here either: the day of the
 * build would say that every page changed in every build.
 * @param {Config} config
 * @param {RenderedDocument[]} documents
 */
function generateSitemap(config, documents) {
  const changed = new Map(documents.filter((document) => document.changed).map((document) => [document.route, document.changed]));
  const productionUrl = config.production_url.replace(/\/$/, '');
  const listed = config.routes.filter((route) => !config.unlisted_routes.includes(route));
  const at = (/** @type {string} */ locale, /** @type {string} */ route) => `${productionUrl}${addressIn(locale, route)}`;

  const urls = listed.flatMap((route) => {
    const alternates = config.locales.map((locale) => `    <xhtml:link rel="alternate" hreflang="${locale}" href="${at(locale, route)}" />`);
    alternates.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${at(config.default_locale, route)}" />`);

    return config.locales.map((locale) =>
      [
        '  <url>',
        `    <loc>${at(locale, route)}</loc>`,
        ...(changed.has(route) ? [`    <lastmod>${changed.get(route)}</lastmod>`] : []),
        ...alternates,
        '  </url>',
      ].join('\n')
    );
  });

  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');

  writeFileSync(join(DIST_DIR, 'sitemap.xml'), sitemap, 'utf-8');
  log.info(`Sitemap generated (${urls.length} URLs)`);
}

/**
 * Generate robots.txt with sitemap reference
 * @param {Config} config
 */
function generateRobotsTxt(config) {
  const productionUrl = config.production_url.replace(/\/$/, '');

  const robotsTxt = [
    'User-agent: *',
    'Allow: /',
    '',
    `Sitemap: ${productionUrl}/sitemap.xml`,
    '',
  ].join('\n');

  writeFileSync(join(DIST_DIR, 'robots.txt'), robotsTxt, 'utf-8');
  log.info('robots.txt generated');
}

/**
 * Main execution
 */
async function main() {
  log.info('SSG Pre-Rendering - Starting');

  try {
    const config = loadConfig();
    log.info(`Config: ${config.routes.length} routes, ${config.locales.length} locales, ${config.themes.length} themes`);

    // With no route the worker would hold an empty list and the home document
    // would stay the shell of the client build: the build stops here.
    if (config.routes.length === 0) {
      log.error('The router names no route');
      return false;
    }

    if (!existsSync(DIST_DIR)) {
      log.error('dist/ not found. Run npm run build first');
      return false;
    }

    if (!existsSync(SERVER_ENTRY)) {
      log.error('build/server/ not found. Run npm run build:server first');
      return false;
    }

    // Pre-render all routes
    const documents = await prerenderAll(config);
    const successCount = documents.length;
    const total = (config.routes.length + 1) * config.locales.length * config.themes.length;

    // The worker, the site map and robots.txt are part of the build like the
    // documents: one that cannot be written ends the run below.
    generateWorker(config);
    generateSitemap(config, documents);
    generateRobotsTxt(config);

    log.info(`Complete: ${successCount}/${total} successful`);
    return successCount === total;
  } catch (error) {
    if (error.code === 'ENOENT') {
      log.error(`File not found: ${error.path}`);
    } else {
      log.error(`Fatal error: ${error.message}`);
    }
    return false;
  }
}

// Run
main()
  .then((success) => process.exit(success ? 0 : 1))
  .catch((error) => {
    log.error(`Unhandled error: ${error}`);
    process.exit(1);
  });

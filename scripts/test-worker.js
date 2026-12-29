#!/usr/bin/env node
/*
 * Copyright (C) 2026 Rıza Emre ARAS <r.emrearas@proton.me>
 *
 * This file is part of www-framework.
 *
 * www-framework is free software: you can redistribute it and/or modify it
 * under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or (at your
 * option) any later version. See <https://www.gnu.org/licenses/>.
 */

/**
 * End-to-end contract suite for the edge worker.
 *
 * The worker's header comment describes seven stages; this file is that
 * description made executable. It runs against the real production artefact —
 * `wrangler pages dev` over the built `dist/`, the same worker and the same
 * asset store the deployment uses — because the behaviors under test live in
 * the seams between the worker and the platform (what Pages answers for a
 * miss, how redirects surface, which headers survive), and no unit test sees
 * a seam.
 *
 * Sections mirror the worker's stages, so a failure names the stage that
 * broke. Every assertion states the *observed, intended* contract. A page has
 * one address in each language, its route under the language's name, and it
 * is served there and nowhere else. Every other spelling of that address is
 * sent on to it in one step: the address without a language, the one with
 * the parameter the language once stood in, another letter case, a slash at
 * the end or two in a row, the name of the page's file. A path with no page
 * and no file behind it answers 404 (the application's not-found document for
 * a person, plain text for a machine) and is not sent on. An address the site
 * sends on leads to its page, and no step of a page's address is left without
 * an answer.
 *
 * One section holds what a search engine is told: the address a document
 * names for itself, the site map and what the worker serves at that address
 * agree, and both list the languages in one order. The site map gives a page
 * the date the page gives itself. A page that asks to stay out of indexes
 * names no address of its own, as the not-found document does, and the site
 * map leaves it out. The structured data of a page names the site at its
 * root, a page under the language of the document, and a file where it lies.
 *
 * The section after it follows every link: what a document or an llms text
 * names of the site is under the language it is written in, and is there
 * when it is asked for.
 *
 * A file of the site a document names is there as well: the scripts, style
 * sheets, fonts, icons and images of its head, and the files of its
 * structured data.
 *
 * The last section is the exception to the first paragraph. The worker has an
 * answer for a file that is missing, and a whole build misses none. There the
 * worker of the build is called in this process, over a store that holds only
 * what a test puts in it.
 *
 * The suite knows no site. Its pages, its languages and its two themes are
 * read from where the build reads them, and the examples the tests ask for
 * are picked from those. The run prints the ones it picked.
 *
 * Usage:
 *   npm run prod           # the suite tests the build output — build first
 *   npm run test:worker    # spawns wrangler on a scratch port, tears it down
 *   node tools/scripts/test-worker.js --url http://127.0.0.1:8788   # reuse a server
 *
 * The server may be a deployed one: with the address of a deploy the suite
 * asks the platform itself, against the dist/ that was deployed.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';
import { loadEnv } from 'vite';
import { contentSecurityPolicy, NONCE_PLACEHOLDER, NONCE_SOURCE, PERMISSIONS_POLICY } from './lib/csp.js';
import { buildRouteList, buildRouteMap } from './lib/route-sources.js';
import { addressIn, documentFile, fileIn, isFilePath, readIdentity, readSite, readTexts } from './lib/site.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const DIST = path.join(ROOT, 'dist');
// wrangler belongs to this package (tools/scripts/), so it is run by path: `npx`
// from ROOT would look in the site's own node_modules.
const WRANGLER = path.join(__dirname, 'node_modules', '.bin', 'wrangler');
// Overridable, so the suite can run where another server holds the port, or
// beside a second run of itself.
const PORT = Number(process.env.TEST_WORKER_PORT) || 8790;

const urlFlag = process.argv.indexOf('--url');
const EXTERNAL = urlFlag !== -1 ? process.argv[urlFlag + 1].replace(/\/$/, '') : null;
const BASE = EXTERNAL ?? `http://127.0.0.1:${PORT}`;

const log = (msg) => console.log(`[test-worker] ${msg}`);

// ── Fixtures from the build ──────────────────────────────────────────────────
// Hashed filenames rotate every content change, so the suite reads them from
// the build it is testing instead of hard-coding names that were true once.

if (!existsSync(path.join(DIST, '_worker.js'))) {
  console.error('[test-worker] dist/_worker.js not found — run `npm run prod` first');
  process.exit(1);
}

// The routes are not read from the build: they are the site's, taken from the
// router through the library the prerender takes them from. A build that
// lacks one of them fails the route tests.
const ROUTER = [path.join(ROOT, 'src/router/index.tsx'), path.join(ROOT, 'src')];
const ROUTES = buildRouteList(...ROUTER);
// The folder each page is written in, by its route.
const PAGES = buildRouteMap(...ROUTER);
// What the site says of itself, from the files the build reads it from: its
// address, the language an address without one is sent to, the routes its
// site map leaves out and the addresses it sends on (src/local/site.json),
// and the languages it is served in (the language module's languages.json).
// The address the not-found document is rendered from and the fonts every
// document names are the prerender's own settings (its config.yaml).
const SITE = readSite(ROOT);
const ORIGIN = SITE.url.replace(/\/$/, '');
const { not_found_route: NOT_FOUND_ROUTE, preload_fonts: FONTS = [] } = yaml.load(
  readFileSync(path.join(__dirname, 'utils/prerender-utility/config.yaml'), 'utf8')
);

// The script and the style sheet of every document are read out of one the
// build wrote: the not-found document, which names only what every document
// does. It is asked for by the name the build gives a document (lib/site.js).
const SHELL_DOCUMENT = `${NOT_FOUND_ROUTE}/${documentFile(SITE.themes.light, SITE.defaultLocale)}`;
if (!existsSync(path.join(DIST, SHELL_DOCUMENT))) {
  console.error(`[test-worker] dist${SHELL_DOCUMENT} not found — run \`npm run prod\` first`);
  process.exit(1);
}
const shellHtml = readFileSync(path.join(DIST, SHELL_DOCUMENT), 'utf8');
const HASHED_JS = shellHtml.match(/\/assets\/index-[\w-]{8}\.js/)?.[0];
const HASHED_CSS = shellHtml.match(/\/assets\/index-[\w-]{8}\.css/)?.[0];
const assetNames = readdirSync(path.join(DIST, 'assets'));
const HASHED_WOFF2 = assetNames.find((n) => n.endsWith('.woff2'));

if (!HASHED_JS || !HASHED_CSS || !HASHED_WOFF2) {
  console.error('[test-worker] could not locate hashed js/css/woff2 fixtures in dist/');
  process.exit(1);
}

// ── Examples from the site ───────────────────────────────────────────────────
// What the tests ask the worker for, picked from what the site has.

// The languages the site is served in, the one an address that names none is
// sent to, and another one.
const LOCALES = SITE.locales;
const DEFAULT = SITE.defaultLocale;
const OTHER = LOCALES.find((locale) => locale !== DEFAULT);
// The theme a visitor who has chosen none is served, and the other one.
const { light: LIGHT, dark: DARK } = SITE.themes;
// Names the site does not have: a language no site is served in, and a
// language and a theme with a letter too many, which a match by the first
// letters alone would take.
const UNKNOWN = 'xx';
const LONGER_LOCALE = `${OTHER}x`;
const LONGER_THEME = `${DARK}x`;
// The pages beside the home page. A site of one page has none, and what can
// only be seen on such a page is not tried there.
const SUBPAGES = ROUTES.filter((route) => route !== '/');
const ONE_PAGE = 'the home page is the only page';
// The page that stands for all where a test asks for a single one, and the
// path its files stand under. It is the home page where there is no other.
const PAGE = SUBPAGES[0] ?? '/';
const UNDER = PAGE.replace(/\/$/, '');
// The pages that ship an llms text (the committed llms.<language>.txt files of
// the page, which the build copies), and the ones that do not. Asked of the
// reader the build copies them by (lib/site.js): the suite and the build
// cannot differ on which page has one.
const TEXTS_OF = new Map();
try {
  for (const route of ROUTES) TEXTS_OF.set(route, readTexts(ROOT, SITE, PAGES.get(route)));
} catch (error) {
  console.error(`[test-worker] ${error.message}`);
  process.exit(1);
}
// Asked of a route of the site alone. Of another one the map holds nothing,
// which is not the answer of a page that ships no text: the suite stops there.
const hasText = (route) => {
  if (!TEXTS_OF.has(route)) {
    console.error(`[test-worker] ${route} is no route of the site: the suite does not know whether it ships an llms text`);
    stopServer();
    process.exit(1);
  }
  return TEXTS_OF.get(route) !== null;
};
const WITH_TEXT = SUBPAGES.filter(hasText);
const WITHOUT_TEXT = SUBPAGES.filter((route) => !hasText(route));
// The file a page's text is committed in, and the one the build puts all of
// them into. That one is named here in words, and not by the function the
// build and the worker name it with: they would follow a change of the rule
// together, and nothing would see it.
const textOf = (route, locale) => TEXTS_OF.get(route)[locale];
const wholeOf = (locale) => path.join(DIST, `llms-full.${locale}.txt`);
// The file a page's document is written to in a language and a theme, from
// the root of the build: the name is the build's own rule (lib/site.js).
const documentOf = (route, locale, theme) => `${route === '/' ? '' : route}/${documentFile(theme, locale)}`;
// Every document of the build: each page and the not-found document, in each
// language and each of the two themes.
const BUILT = [...ROUTES, NOT_FOUND_ROUTE].flatMap((route) => LOCALES.flatMap((locale) => [LIGHT, DARK].map((theme) => documentOf(route, locale, theme))));
// An address no page and no file stands behind.
const NOWHERE = '/no-page-stands-here';
// The address of a page in a language, from the root of the site.
const at = addressIn;

if (!OTHER) {
  console.error('[test-worker] the suite asks for a second language: the site has no such example');
  process.exit(1);
}

// ── Server lifecycle ─────────────────────────────────────────────────────────
// Spawned detached so the whole process group (npx → wrangler → workerd) can
// be torn down with one signal; a stray workerd would hold the port hostage
// for every later run.

let server = null;
let serverLog = '';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer() {
  server = spawn(WRANGLER, ['pages', 'dev', 'dist', '--port', String(PORT), '--ip', '127.0.0.1'], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => (serverLog += d));
  server.stderr.on('data', (d) => (serverLog += d));

  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try {
      await fetch(`${BASE}/`, { signal: AbortSignal.timeout(2000), redirect: 'manual' });
      return;
    } catch {
      await sleep(500);
    }
  }
  console.error('[test-worker] server did not come up; last output:');
  console.error(serverLog.split('\n').slice(-15).join('\n'));
  stopServer();
  process.exit(1);
}

function stopServer() {
  if (!server) return;
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill('SIGTERM');
  }
  server = null;
}

process.on('SIGINT', () => {
  stopServer();
  process.exit(130);
});

// ── Assertion helpers ────────────────────────────────────────────────────────

let pass = 0;
let fail = 0;
let untried = 0;

// Redirects are never followed: a 308 is part of the contract under test,
// and following it would assert the wrong URL's behavior.
async function probe(pathname, headers = {}) {
  const res = await fetch(BASE + pathname, { headers, redirect: 'manual' });
  const body = await res.text();
  return { status: res.status, headers: res.headers, body };
}

// The same worker asked under another name: fetch does not let a request name
// its host, so this one is written by hand.
function probeAs(host, pathname) {
  return new Promise((resolve, reject) => {
    const request = http.request(BASE + pathname, { headers: { host } }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: new Headers(res.headers) }));
    });
    request.on('error', reject);
    request.end();
  });
}

function expect(cond, detail) {
  if (!cond) throw new Error(detail);
}

const header = (r, name) => r.headers.get(name) || '';
// What the worker says an answer varies on. In front of a site's own domain
// Cloudflare adds `accept-encoding` to an answer it compresses: that is the
// platform's word, not the worker's.
const varies = (r) =>
  header(r, 'vary').split(/,\s*/).filter((name) => name.toLowerCase() !== 'accept-encoding').join(', ');

// What a test reads: a document, a text or a file. An answer that sends on
// carries nothing, and a test that looked into it for what must not be there
// would pass on its empty body. So whatever is read is asked for here, and an
// address that sends on, or answers with nothing, fails the test that reads it.
async function read(pathname, headers = {}) {
  const r = await probe(pathname, headers);
  expect(r.status < 300 || r.status >= 400, `${pathname}: sent on to ${header(r, 'location')} (${r.status}), nothing to read`);
  expect(r.body !== '', `${pathname}: an empty answer (${r.status}), nothing to read`);
  return r;
}

// A text as it is served, wherever it stands: markdown in its language, asked
// for again each time, and word for word what its file holds.
function expectText(r, asked, locale, file) {
  expect(r.status === 200, `${asked}: status ${r.status}`);
  expect(header(r, 'content-type').startsWith('text/markdown'), `${asked}: ${header(r, 'content-type')}`);
  expect(header(r, 'content-language') === locale, `${asked}: Content-Language ${header(r, 'content-language')}`);
  expect(header(r, 'cache-control') === 'no-cache', `${asked}: Cache-Control ${header(r, 'cache-control')}`);
  expect(varies(r) === 'Accept, Cookie', `${asked}: Vary ${header(r, 'vary')}`);
  expect(r.body === readFileSync(file, 'utf8'), `${asked}: not the text of ${path.relative(ROOT, file)}`);
}

// An answer that sends on: where to, for how long, and asked again each time.
function expectSentOn(r, asked, location, status = 308) {
  expect(r.status === status, `${asked}: status ${r.status}, not ${status}`);
  expect(header(r, 'location') === location, `${asked}: Location ${header(r, 'location') || 'none'}, not ${location}`);
  expect(header(r, 'cache-control') === 'no-cache', `${asked}: Cache-Control ${header(r, 'cache-control')}`);
}

const sha = (s) => createHash('sha256').update(s).digest('hex');
// A document as the build wrote it: each response carries a nonce of its own,
// and two answers are the same document when only that differs.
const documentSha = (r) => sha(r.body.replace(/\snonce="[^"]*"/g, ' nonce=""'));

// The language and the theme a document says it is in: the attributes of its
// <html> tag, where the build writes them. They are not looked for in the
// whole document: a page names its other languages in its head
// (hreflang="en"), so the text lang="en" stands in the Turkish document too.
const htmlTag = (r) => r.body.match(/<html\b[^>]*>/)?.[0] ?? '';
const langOf = (r) => htmlTag(r).match(/\slang="([^"]*)"/)?.[1] ?? 'no language';
const themeOf = (r) => htmlTag(r).match(/\sdata-carbon-theme="([^"]*)"/)?.[1] ?? 'no';
// The attributes a tag is written with.
const attributes = (text) => Object.fromEntries([...text.matchAll(/([\w:-]+)="([^"]*)"/g)].map((held) => [held[1], held[2]]));
// The tags of a kind in a document, each as its attributes.
const tags = (r, name) => [...r.body.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map((tag) => attributes(tag[1]));
// A text of a document as it was written: the build writes & as an entity.
const plain = (text) => text.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<');

async function test(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`  ✗ ${name} — ${error.message}`);
  }
}

/**
 * A test of something a site may be without, such as a page that ships no
 * llms text. Where the site has no example of it the line says so and the
 * last line counts it: it is not a pass.
 */
async function testIf(example, missing, name, fn) {
  if (example) return test(name, fn);
  untried += 1;
  console.log(`  – ${name} — not tried: ${missing}`);
}

const section = (title) => console.log(`\n── ${title} ${'─'.repeat(Math.max(1, 66 - title.length))}`);

// ── The suite ────────────────────────────────────────────────────────────────

async function run() {
  section('0. The address — the language is its first part, the theme a cookie');

  await test(`the home page of each language is its document, in ${LIGHT}, no-cache, Vary set`, async () => {
    for (const locale of LOCALES) {
      const r = await read(at(locale, '/'));
      expect(r.status === 200, `${locale}: status ${r.status}`);
      expect(langOf(r) === locale, `${locale}: the document is in ${langOf(r)}`);
      expect(themeOf(r) === LIGHT, `${locale}: the document is in the ${themeOf(r)} theme`);
      expect(header(r, 'content-language') === locale, `${locale}: Content-Language ${header(r, 'content-language')}`);
      expect(header(r, 'cache-control') === 'no-cache', `${locale}: Cache-Control ${header(r, 'cache-control')}`);
      expect(varies(r) === 'Accept, Cookie', `${locale}: Vary ${header(r, 'vary')}`);
    }
  });

  await test(`an address that names no language serves no page: it is sent to ${DEFAULT}, for good`, async () => {
    for (const route of ROUTES) expectSentOn(await probe(route), route, at(DEFAULT, route));
  });

  await test('no cookie and no header of the visitor has a part in the language', async () => {
    const visitor = { cookie: `preferred_locale=${OTHER}`, 'accept-language': `${OTHER},${OTHER}-US;q=0.9` };
    for (const route of [...new Set(['/', PAGE])]) {
      expectSentOn(await probe(route, visitor), route, at(DEFAULT, route));
      const own = await read(at(DEFAULT, route));
      const r = await read(at(DEFAULT, route), visitor);
      expect(langOf(r) === DEFAULT, `${at(DEFAULT, route)}: the document is in ${langOf(r)}`);
      expect(documentSha(r) === documentSha(own), `${at(DEFAULT, route)}: not the document every visitor is served`);
    }
  });

  await test('the parameter the language once stood in sends on to the page it meant', async () => {
    for (const route of [...new Set(['/', PAGE])]) {
      for (const locale of LOCALES) expectSentOn(await probe(`${route}?locale=${locale}`), `${route}?locale=${locale}`, at(locale, route));
    }
    // An address is read as it decodes: the parameter and its value written with an escape are the same ones.
    const escaped = (text) => `%${text.charCodeAt(0).toString(16)}${text.slice(1)}`;
    for (const asked of [`${PAGE}?${escaped('locale')}=${OTHER}`, `${PAGE}?locale=${escaped(OTHER)}`]) expectSentOn(await probe(asked), asked, at(OTHER, PAGE));
  });

  await test('the old parameter with no language of the site in it leads to the default one', async () => {
    for (const value of [UNKNOWN, LONGER_LOCALE, '', 'constructor']) {
      expectSentOn(await probe(`${PAGE}?locale=${value}`), `${PAGE}?locale=${value}`, at(DEFAULT, PAGE));
    }
    expectSentOn(await probe(`${PAGE}?locale`), `${PAGE}?locale`, at(DEFAULT, PAGE));
  });

  await test('under a language the path decides: the old parameter is dropped', async () => {
    for (const locale of LOCALES) {
      const other = LOCALES.find((name) => name !== locale);
      const asked = `${at(locale, PAGE)}?locale=${other}`;
      expectSentOn(await probe(asked), asked, at(locale, PAGE));
    }
  });

  await test('the rest of the query goes on as it came, not parsed and written again', async () => {
    const rest = 'page=2&q=%41+b%20c&empty=&flag';
    for (const [asked, location] of [
      [`${PAGE}?${rest}`, `${at(DEFAULT, PAGE)}?${rest}`],
      [`${PAGE}?locale=${OTHER}&${rest}`, `${at(OTHER, PAGE)}?${rest}`],
      [`${PAGE}?page=2&locale=${OTHER}&q=%41+b%20c&empty=&flag`, `${at(OTHER, PAGE)}?${rest}`],
      [`${at(OTHER, PAGE)}/?${rest}`, `${at(OTHER, PAGE)}?${rest}`],
    ]) {
      expectSentOn(await probe(asked), asked, location);
    }
    const kept = await read(`${at(OTHER, PAGE)}?${rest}`);
    expect(kept.status === 200 && langOf(kept) === OTHER, `${at(OTHER, PAGE)}?${rest}: ${kept.status}, a document in ${langOf(kept)}`);
  });

  await test('a language in another letter case is a second spelling of the address', async () => {
    for (const locale of LOCALES) {
      for (const spelled of [locale.toUpperCase(), `${locale[0].toUpperCase()}${locale.slice(1)}`]) {
        for (const route of [...new Set(['/', PAGE])]) {
          const asked = route === '/' ? `/${spelled}` : `/${spelled}${route}`;
          expectSentOn(await probe(asked), asked, at(locale, route));
        }
      }
    }
  });

  await test('a slash at the end is a second spelling of the address, the home page of a language included', async () => {
    for (const locale of LOCALES) {
      for (const route of ROUTES) {
        const asked = `${at(locale, route)}/`;
        expectSentOn(await probe(asked), asked, at(locale, route));
      }
    }
  });

  await test('two slashes in a row are a second spelling of the address, wherever they stand in it', async () => {
    for (const locale of LOCALES) {
      for (const route of ROUTES.filter((name) => name !== '/')) {
        const address = at(locale, route);
        for (const asked of [`/${address}`, `/${locale}/${route}`, address.replaceAll('/', '//'), `${address}//`]) {
          expectSentOn(await probe(asked), asked, address);
        }
      }
    }
    // Every other second spelling is put right in the same step.
    for (const [asked, location] of [
      ['//', at(DEFAULT, '/')],
      [`//${OTHER}`, at(OTHER, '/')],
      [`/${PAGE}`, at(DEFAULT, PAGE)],
      [`/${PAGE}?locale=${OTHER}&page=2`, `${at(OTHER, PAGE)}?page=2`],
      [`//${OTHER.toUpperCase()}/${PAGE}/`, at(OTHER, PAGE)],
      ['//llms.txt', '/llms.txt'],
      [`//${OTHER}//llms-full.txt`, `/${OTHER}/llms-full.txt`],
    ]) {
      expectSentOn(await probe(asked), asked, location);
    }
    // One that names no page is a miss, and is not sent on.
    for (const asked of [`//${UNKNOWN}`, `/${OTHER}//${UNKNOWN}`, `//${UNKNOWN}//${OTHER}`]) {
      const r = await read(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
    }
  });

  await test('a first part that only begins like a language names none', async () => {
    for (const asked of [`/${LONGER_LOCALE}`, `/${LONGER_LOCALE}${UNDER}`, `/${UNKNOWN}${UNDER}`]) {
      const r = await read(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
    }
  });

  await test('preferred_theme cookie switches the document', async () => {
    const r = await read(at(DEFAULT, '/'), { cookie: `preferred_theme=${DARK}` });
    expect(themeOf(r) === DARK, `the document is in the ${themeOf(r)} theme`);
  });

  await test('malformed theme cookie falls to the default, not a prefix match', async () => {
    const r = await read(at(DEFAULT, '/'), { cookie: `preferred_theme=${LONGER_THEME}` });
    expect(themeOf(r) === LIGHT, `${LONGER_THEME} was prefix-matched: the document is in the ${themeOf(r)} theme`);
  });

  await test('the theme has no lever in the query', async () => {
    const r = await read(`${at(DEFAULT, '/')}?theme=${DARK}`);
    expect(themeOf(r) === LIGHT, `the document is in the ${themeOf(r)} theme`);
  });

  await testIf(SUBPAGES.length > 0, ONE_PAGE, 'a theme the site does not have, and a query it does not read, leave a subpage as it is', async () => {
    // Held on a page beside the home page too, in each language: what is
    // served is the whole document the page serves by default.
    for (const locale of LOCALES) {
      const own = await read(at(locale, PAGE));
      for (const [asked, cookie] of [[at(locale, PAGE), `preferred_theme=${LONGER_THEME}`], [`${at(locale, PAGE)}?theme=${DARK}&lang=${UNKNOWN}`, '']]) {
        const r = await read(asked, cookie ? { cookie } : {});
        const what = `${asked} ${cookie}`.trim();
        expect(r.status === 200, `${what}: status ${r.status}`);
        expect(documentSha(r) === documentSha(own), `${what}: not the document the page serves by default`);
        expect(header(r, 'content-language') === locale, `${what}: Content-Language ${header(r, 'content-language')}`);
      }
    }
  });

  section('1. llms endpoints — markdown under the language, explicit 404 on a miss');

  // The two texts of the whole site: the index, which is the home page's own
  // text, and every page in one file. A site has both: they are where an
  // agent looks first.
  const WHOLE = ['/llms-full.txt', '/llms.txt'];
  const fileOf = (name, locale) => (name === '/llms.txt' ? textOf('/', locale) : wholeOf(locale));

  await test('the texts of the whole site are served under each language, as markdown', async () => {
    for (const name of WHOLE) {
      const bodies = new Set();
      for (const locale of LOCALES) {
        const r = await read(`/${locale}${name}`);
        expectText(r, `/${locale}${name}`, locale, fileOf(name, locale));
        bodies.add(sha(r.body));
      }
      expect(bodies.size === LOCALES.length, `${name}: ${bodies.size} distinct texts for ${LOCALES.length} languages`);
    }
  });

  await test('the text of the whole site holds the text of every page, each once and word for word, and says how many there are', async () => {
    const pages = ['/', ...WITH_TEXT];
    for (const locale of LOCALES) {
      const file = path.relative(ROOT, wholeOf(locale));
      const [head, ...sections] = readFileSync(wholeOf(locale), 'utf8').split(/^-{80}$/m).map((part) => part.trim());
      expect(sections.length === pages.length, `${file}: ${sections.length} parts for ${pages.length} pages`);
      for (const route of pages) {
        // The notice a page's text opens with stands in the file once, at its head.
        const text = readFileSync(textOf(route, locale), 'utf8');
        const times = sections.filter((section) => section === text.slice(text.indexOf('**path:**')).trim()).length;
        expect(times === 1, `${file}: the text of ${route} stands in it ${times} times`);
      }
      expect(head.includes(`**pages:** ${pages.length} `), `${file}: its head does not say ${pages.length} pages`);
    }
  });

  await test(`at the root they stand too, where an agent looks first, in ${DEFAULT}`, async () => {
    for (const name of WHOLE) {
      expectText(await read(name), name, DEFAULT, fileOf(name, DEFAULT));
      const visited = await read(name, { cookie: `preferred_locale=${OTHER}`, 'accept-language': OTHER });
      expect(header(visited, 'content-language') === DEFAULT, `${name}: a cookie or a header changed its language to ${header(visited, 'content-language')}`);
    }
  });

  await test('the old parameter on a text of the whole site sends on to the text it meant', async () => {
    for (const name of WHOLE) {
      for (const locale of LOCALES) expectSentOn(await probe(`${name}?locale=${locale}`), `${name}?locale=${locale}`, `/${locale}${name}`);
      // No language of the site: the root file, without the parameter.
      expectSentOn(await probe(`${name}?locale=${UNKNOWN}&v=1`), `${name}?locale=${UNKNOWN}&v=1`, `${name}?v=1`);
      expectSentOn(await probe(`/${OTHER}${name}?locale=${DEFAULT}`), `/${OTHER}${name}?locale=${DEFAULT}`, `/${OTHER}${name}`);
      expectSentOn(await probe(`/${OTHER.toUpperCase()}${name}`), `/${OTHER.toUpperCase()}${name}`, `/${OTHER}${name}`);
    }
  });

  await testIf(WITH_TEXT.length > 0, 'no page beside the home page ships an llms text', 'a page that ships an llms text serves it under each language, at the page\'s address with /llms.txt', async () => {
    for (const route of WITH_TEXT) {
      for (const locale of LOCALES) {
        const asked = `${at(locale, route)}/llms.txt`;
        expectText(await read(asked), asked, locale, textOf(route, locale));
      }
    }
  });

  await testIf(WITH_TEXT.length > 0, 'no page beside the home page ships an llms text', 'the text of a page asked for without a language, or by a second spelling of the page, is sent on in one step', async () => {
    for (const route of WITH_TEXT) {
      for (const [asked, location] of [
        [`${route}/llms.txt`, `${at(DEFAULT, route)}/llms.txt`],
        [`${route}/llms.txt?locale=${OTHER}`, `${at(OTHER, route)}/llms.txt`],
        [`${at(OTHER, route)}/llms.txt?locale=${DEFAULT}&v=1`, `${at(OTHER, route)}/llms.txt?v=1`],
        [`/${OTHER.toUpperCase()}${route.toUpperCase()}/llms.txt`, `${at(OTHER, route)}/llms.txt`],
        [`${at(OTHER, route)}/index.html/llms.txt`, `${at(OTHER, route)}/llms.txt`],
        [`${at(OTHER, route)}//llms.txt`, `${at(OTHER, route)}/llms.txt`],
      ]) {
        expectSentOn(await probe(asked), asked, location);
      }
    }
    for (const name of WHOLE) expectSentOn(await probe(`/${OTHER}/${name}`), `/${OTHER}/${name}`, `/${OTHER}${name}`);
  });

  await testIf(WITHOUT_TEXT.length > 0, 'every page ships an llms text', 'a page that ships no llms text answers a real 404 where one would stand, and is not sent on to one', async () => {
    for (const route of WITHOUT_TEXT) {
      for (const asked of [`${at(OTHER, route)}/llms.txt`, `${route}/llms.txt`, `${route}/llms.txt?locale=${OTHER}`]) {
        const r = await probe(asked);
        expect(r.status === 404, `${asked}: status ${r.status}`);
        expect(header(r, 'content-type').startsWith('text/plain'), `${asked}: ${header(r, 'content-type')}`);
      }
    }
  });

  // Where the file of a text stood, and its address, before a file named its
  // language in its own name. The chat, and any other reader of the time,
  // may still ask there.
  const OLD_FILES = LOCALES.flatMap((locale) => [
    ...WHOLE.map((name) => [`${name.replace(/\.txt$/, '')}/${locale}.txt`, `/${locale}${name}`]),
    ...WITH_TEXT.map((route) => [`${route}/llms/${locale}.txt`, `${at(locale, route)}/llms.txt`]),
  ]);

  await test('the address of the file a text once stood in is sent on to the text, in its language, in one step', async () => {
    for (const [asked, location] of OLD_FILES) {
      expectSentOn(await probe(asked), asked, location);
      expectSentOn(await probe(`${asked}?v=1`), `${asked}?v=1`, `${location}?v=1`);
      const there = await read(location);
      expect(there.status === 200 && header(there, 'content-language') === location.split('/')[1], `${asked}: sent on to ${location}, which answers ${there.status} in ${header(there, 'content-language')}`);
    }
    // The file named its language: the old parameter has no part in it, and the rest of the query goes on.
    const [whole] = WHOLE;
    const file = `${whole.replace(/\.txt$/, '')}/${OTHER}.txt`;
    expectSentOn(await probe(`${file}?locale=${DEFAULT}&v=1`), `${file}?locale=${DEFAULT}&v=1`, `/${OTHER}${whole}?v=1`);
  });

  await test('an address like it that no text stood at is a plain 404', async () => {
    const full = WHOLE[0].replace(/\.txt$/, '');
    for (const asked of [
      `${full}/${UNKNOWN}.txt`,
      `${full}/${LONGER_LOCALE}.txt`,
      `/${OTHER}${full}/${DEFAULT}.txt`,
      `${NOWHERE}/llms/${DEFAULT}.txt`,
      `${UNDER || NOWHERE}${full}/${DEFAULT}.txt`,
      ...WITHOUT_TEXT.map((route) => `${route}/llms/${DEFAULT}.txt`),
    ]) {
      const r = await probe(asked);
      expect(r.status === 404 && r.body === 'Not Found\n', `${asked}: status ${r.status}, ${JSON.stringify(r.body.slice(0, 40))}`);
      expect(header(r, 'content-type').startsWith('text/plain'), `${asked}: ${header(r, 'content-type')}`);
    }
  });

  await test('an unknown route follows the same 404 rule', async () => {
    for (const asked of [`${NOWHERE}/llms.txt`, `${at(OTHER, NOWHERE)}/llms.txt`, `${at(OTHER, PAGE)}/llms-full.txt`]) {
      const r = await probe(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/plain'), `${asked}: ${header(r, 'content-type')}`);
    }
  });

  section('2. The route — every page of the site, and the second spellings of its address');

  await test(`each of the ${ROUTES.length} routes of the site answers 200 under each language, with a document of its own in that language`, async () => {
    expect(ROUTES.length > 0, 'the router names no route');
    for (const locale of LOCALES) {
      const titles = new Set();
      for (const route of ROUTES) {
        const r = await read(at(locale, route));
        expect(r.status === 200, `${at(locale, route)}: status ${r.status}`);
        expect(langOf(r) === locale, `${at(locale, route)}: the document is in ${langOf(r)}`);
        expect(header(r, 'content-language') === locale, `${at(locale, route)}: Content-Language ${header(r, 'content-language')}`);
        expect(!r.body.includes('error-page-section'), `${at(locale, route)}: the not-found document`);
        titles.add(r.body.match(/<title>([^<]*)<\/title>/)?.[1]);
      }
      expect(titles.size === ROUTES.length, `${locale}: ${titles.size} distinct titles for ${ROUTES.length} routes`);
    }
  });

  await test('the home page asked for by its file is sent to the home page', async () => {
    expectSentOn(await probe('/index.html'), '/index.html', at(DEFAULT, '/'));
    for (const locale of LOCALES) expectSentOn(await probe(`/${locale}/index.html`), `/${locale}/index.html`, at(locale, '/'));
  });

  await testIf(SUBPAGES.length > 0, ONE_PAGE, 'a page asked for by its file is sent to the page', async () => {
    for (const page of SUBPAGES) {
      for (const file of [`${page}/index.html`, `${page}.html`]) {
        expectSentOn(await probe(file), file, at(DEFAULT, page));
        expectSentOn(await probe(`/${OTHER}${file}`), `/${OTHER}${file}`, at(OTHER, page));
      }
    }
  });

  await testIf(SUBPAGES.length > 0, ONE_PAGE, 'a route in another letter case is sent to the route', async () => {
    for (const page of SUBPAGES) {
      const spelled = page.toUpperCase();
      expectSentOn(await probe(spelled), spelled, at(DEFAULT, page));
      expectSentOn(await probe(`/${OTHER}${spelled}`), `/${OTHER}${spelled}`, at(OTHER, page));
    }
  });

  await testIf(SUBPAGES.length > 0, ONE_PAGE, 'every second spelling at once is still one step, and the page is there', async () => {
    for (const page of SUBPAGES) {
      const asked = `/${OTHER.toUpperCase()}${page.toUpperCase()}/INDEX.HTML?locale=${DEFAULT}&page=2`;
      const r = await probe(asked);
      expectSentOn(r, asked, `${at(OTHER, page)}?page=2`);
      const there = await read(header(r, 'location'));
      expect(there.status === 200 && langOf(there) === OTHER, `${header(r, 'location')}: ${there.status}, a document in ${langOf(there)}`);
    }
  });

  const SENT = SITE.redirects;
  const NONE_SENT = 'the site sends no address on';
  await testIf(SENT.length > 0, NONE_SENT, `each of the ${SENT.length} addresses the site sends on leads to its page in one step, for good or for now as listed`, async () => {
    for (const { from, to, status } of SENT) {
      for (const [asked, location] of [
        [from, at(DEFAULT, to)],
        [`${from}/`, at(DEFAULT, to)],
        [from.toUpperCase(), at(DEFAULT, to)],
        [`${from}?locale=${OTHER}`, at(OTHER, to)],
        [`${from}?locale=${OTHER}&page=2`, `${at(OTHER, to)}?page=2`],
        ...LOCALES.flatMap((locale) => [
          [`/${locale}${from}`, at(locale, to)],
          [`/${locale}${from}/`, at(locale, to)],
          [`/${locale.toUpperCase()}${from.toUpperCase()}`, at(locale, to)],
        ]),
      ]) {
        const r = await probe(asked);
        expectSentOn(r, asked, location, status);
        const there = await read(location);
        expect(there.status === 200, `${asked}: sent on to ${location}, which answers ${there.status}`);
      }
    }
  });

  await testIf(SENT.some(({ to }) => hasText(to)), 'no address the site sends on leads to a page with an llms text', 'the llms text of such an address is sent on with it, in the same one step', async () => {
    for (const { from, to, status } of SENT.filter((sent) => hasText(sent.to))) {
      for (const [asked, location] of [
        [`${from}/llms.txt`, `${at(DEFAULT, to)}/llms.txt`],
        [`${from}/llms.txt?locale=${OTHER}`, `${at(OTHER, to)}/llms.txt`],
        [`/${OTHER}${from}/llms.txt`, `${at(OTHER, to)}/llms.txt`],
        [`${from}/llms/${OTHER}.txt`, `${at(OTHER, to)}/llms.txt`],
      ]) {
        const r = await probe(asked);
        expectSentOn(r, asked, location, status);
        const there = await read(location);
        expect(there.status === 200 && header(there, 'content-language') === location.split('/')[1], `${asked}: sent on to ${location}, which answers ${there.status} in ${header(there, 'content-language')}`);
      }
    }
  });

  // A visitor who cuts the end off an address asks for the step above it.
  const STEPS = [...new Set(SUBPAGES.flatMap((route) => route.split('/').slice(2).map((_, index) => route.split('/').slice(0, index + 2).join('/'))))];
  await testIf(STEPS.length > 0, 'no page stands below another step', `each of the ${STEPS.length} steps above a page is a page, or leads to one, under each language`, async () => {
    for (const locale of LOCALES) {
      for (const step of STEPS) {
        const r = await probe(at(locale, step));
        expect([200, 307, 308].includes(r.status), `${at(locale, step)}: status ${r.status}`);
        if (r.status !== 200) {
          const there = await read(header(r, 'location'));
          expect(there.status === 200 && langOf(there) === locale, `${at(locale, step)}: sent on to ${header(r, 'location')}, which answers ${there.status} in ${langOf(there)}`);
        }
      }
    }
  });

  await test('an .html address with no page behind it is a 404', async () => {
    for (const asked of ['/no-such.html', `/${OTHER}/no-such.html`, `/${OTHER}.html`]) {
      const r = await read(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
    }
  });

  await test(`a document asked for by the name of its file is a 404, in each language and theme: each of the ${BUILT.length} documents of the build`, async () => {
    for (const file of BUILT) {
      // The name asked for is one the build wrote: a name no build writes would be a 404 for another reason.
      expect(existsSync(path.join(DIST, file)), `dist${file}: the build wrote no such document`);
      for (const asked of [file, ...LOCALES.map((locale) => `/${locale}${file}`)]) {
        const r = await read(asked);
        expect(r.status === 404, `${asked}: status ${r.status}`);
        expect(r.body.includes('error-page-section'), `${asked}: not the not-found document`);
      }
    }
  });

  section('3. Static files — immutable hashes, a protocol 404 for every miss');

  await test('hashed js is immutable for a year', async () => {
    const r = await read(HASHED_JS);
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'public, max-age=31536000, immutable', header(r, 'cache-control'));
  });

  await test('hashed css is immutable for a year', async () => {
    const r = await read(HASHED_CSS);
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'public, max-age=31536000, immutable', header(r, 'cache-control'));
  });

  await test('hashed woff2 is immutable for a year', async () => {
    const r = await read(`/assets/${HASHED_WOFF2}`);
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'public, max-age=31536000, immutable', header(r, 'cache-control'));
  });

  await test('a query string does not change asset routing, the old parameter of the language included', async () => {
    for (const asked of [`${HASHED_JS}?cb=12345`, `${HASHED_JS}?locale=${OTHER}`]) {
      const r = await read(asked);
      expect(r.status === 200, `${asked}: status ${r.status}`);
      expect(header(r, 'cache-control') === 'public, max-age=31536000, immutable', `${asked}: ${header(r, 'cache-control')}`);
    }
  });

  await test('a file asked for again with its ETag is a 304, the cache policy still on it', async () => {
    const first = await read(HASHED_JS);
    const etag = header(first, 'etag');
    expect(etag !== '', 'the file carries no ETag');
    const again = await probe(HASHED_JS, { 'if-none-match': etag });
    expect(again.status === 304, `status ${again.status}`);
    expect(again.body === '', 'the 304 carries a body');
    expect(header(again, 'cache-control') === 'public, max-age=31536000, immutable', header(again, 'cache-control'));
  });

  await test('a missing /assets/ js is a real 404 and never cached', async () => {
    const r = await read('/assets/missing-AAAAAAAA.js');
    expect(r.status === 404, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/plain'), header(r, 'content-type'));
    expect(header(r, 'cache-control') === 'no-store', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('a missing /assets/ css follows the same rule', async () => {
    const r = await read('/assets/missing-AAAAAAAA.css');
    expect(r.status === 404, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'no-store', `Cache-Control ${header(r, 'cache-control')}`);
  });

  for (const missing of ['/no-such-image.png', '/no-such.txt', '/wp-login.php', '/.env', '/.well-known/security.txt']) {
    await test(`a missing file outside /assets/ is a real 404 too: ${missing}`, async () => {
      const r = await read(missing);
      expect(r.status === 404, `status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/plain'), header(r, 'content-type'));
      expect(header(r, 'cache-control') === 'no-store', `Cache-Control ${header(r, 'cache-control')}`);
    });
  }

  await test('a file is served at its own path: under a language it is a miss, not sent on', async () => {
    for (const asked of [`/${OTHER}${HASHED_JS}`, `/${OTHER}/favicon.svg`, `/${DEFAULT}/robots.txt`, `/${OTHER}/sitemap.xml`]) {
      const r = await read(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/plain'), `${asked}: ${header(r, 'content-type')}`);
    }
  });

  await test('favicon.svg revalidates (not hashed, not immutable)', async () => {
    const r = await read('/favicon.svg');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('robots.txt is a file, not an llms endpoint', async () => {
    const r = await read('/robots.txt');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/plain'), header(r, 'content-type'));
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('sitemap.xml revalidates', async () => {
    const r = await read('/sitemap.xml');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('a request for the head alone is answered as one for the whole, with no body', async () => {
    for (const asked of [`/${OTHER}/llms-full.txt`, at(OTHER, PAGE), PAGE, `/llms-full/${OTHER}.txt`, '/robots.txt', `/${OTHER}${NOWHERE}`]) {
      const whole = await probe(asked);
      const head = await fetch(BASE + asked, { method: 'HEAD', redirect: 'manual' });
      expect(head.status === whole.status, `HEAD ${asked}: status ${head.status}, not ${whole.status}`);
      for (const name of ['content-type', 'content-language', 'cache-control', 'location']) {
        expect(header(head, name) === header(whole, name), `HEAD ${asked}: ${name} ${header(head, name) || 'none'}, not ${header(whole, name) || 'none'}`);
      }
      expect((await head.text()) === '', `HEAD ${asked}: it has a body`);
    }
  });

  await test('manifest.json revalidates', async () => {
    const r = await read('/manifest.json');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('the name of a text\'s file is no address: a plain 404, for each text of the build', async () => {
    const files = LOCALES.flatMap((locale) => [
      `/${fileIn('llms-full', locale, 'txt')}`,
      ...ROUTES.filter(hasText).map((route) => `${route === '/' ? '' : route}/${fileIn('llms', locale, 'txt')}`),
    ]);
    for (const file of files) {
      expect(existsSync(path.join(DIST, file)), `dist${file} is not there: the build names the text otherwise`);
      for (const asked of [file, `/${OTHER}${file}`]) {
        const r = await read(asked);
        expect(r.status === 404 && r.body === 'Not Found\n', `${asked}: status ${r.status}`);
        expect(header(r, 'content-type').startsWith('text/plain'), `${asked}: ${header(r, 'content-type')}`);
        expect(header(r, 'cache-control') === 'no-store', `${asked}: Cache-Control ${header(r, 'cache-control')}`);
      }
    }
  });

  await test('the name of a document without .html is no file: a plain 404, for each document of the build', async () => {
    // The asset store answers a path from the file of that name with .html
    // after it, so each document has a second path there. Served from it, a
    // document would leave as a file: no nonce, no policy.
    for (const file of BUILT) {
      const asked = file.replace(/\.html$/, '');
      const r = await read(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/plain'), `${asked}: ${header(r, 'content-type')}`);
      expect(r.body === 'Not Found\n', `${asked}: the body is not the plain answer`);
      expect(header(r, 'cache-control') === 'no-store', `${asked}: Cache-Control ${header(r, 'cache-control')}`);
    }
  });

  section('4. Markdown negotiation — the same URL, a second representation');

  await testIf(WITH_TEXT.length > 0, 'no page beside the home page ships an llms text', 'Accept: text/markdown turns a page into its llms text, in the language of its address', async () => {
    for (const route of WITH_TEXT) {
      for (const locale of LOCALES) {
        const r = await read(at(locale, route), { accept: 'text/markdown', cookie: `preferred_locale=${LOCALES.find((name) => name !== locale)}` });
        expectText(r, `${at(locale, route)} as markdown`, locale, textOf(route, locale));
      }
    }
  });

  await test('the home page has its markdown too', async () => {
    for (const locale of LOCALES) {
      expectText(await read(at(locale, '/'), { accept: 'text/markdown' }), `${at(locale, '/')} as markdown`, locale, textOf('/', locale));
    }
  });

  await test('an agent that asks an address without a language for markdown is sent on like anyone', async () => {
    expectSentOn(await probe(PAGE, { accept: 'text/markdown' }), PAGE, at(DEFAULT, PAGE));
  });

  await test('Accept: text/html keeps the page HTML', async () => {
    const r = await read(at(DEFAULT, WITH_TEXT[0] ?? PAGE), { accept: 'text/html' });
    expect(header(r, 'content-type').startsWith('text/html'), header(r, 'content-type'));
  });

  await test('Accept: */* means no preference — HTML stays primary', async () => {
    const r = await read(at(DEFAULT, WITH_TEXT[0] ?? PAGE), { accept: '*/*' });
    expect(header(r, 'content-type').startsWith('text/html'), header(r, 'content-type'));
  });

  await test('markdown that is named to be turned down, or wanted less than HTML, keeps the page HTML', async () => {
    for (const accept of ['text/markdown;q=0', 'text/html, text/markdown;q=0', 'text/markdown; q=0.0, */*', 'text/html, text/markdown;q=0.5', 'text/markdown;q=0.4,text/html;q=0.8']) {
      for (const address of [at(DEFAULT, WITH_TEXT[0] ?? PAGE), at(DEFAULT, '/')]) {
        const r = await read(address, { accept });
        expect(r.status === 200 && header(r, 'content-type').startsWith('text/html'), `${address} for ${accept}: ${r.status}, ${header(r, 'content-type')}`);
      }
      const missing = await read(at(DEFAULT, NOWHERE), { accept });
      expect(missing.status === 404 && header(missing, 'content-type').startsWith('text/html'), `${at(DEFAULT, NOWHERE)} for ${accept}: ${missing.status}, ${header(missing, 'content-type')}`);
    }
  });

  await test('markdown that is wanted as much as HTML or more is given, however it is written', async () => {
    for (const accept of ['text/markdown;q=0.1', 'text/markdown, text/html;q=0.9', 'text/html;q=0.5 , Text/Markdown ; Q=0.5', 'text/markdown;charset=utf-8, */*;q=0.8']) {
      expectText(await read(at(DEFAULT, '/'), { accept }), `${at(DEFAULT, '/')} for ${accept}`, DEFAULT, textOf('/', DEFAULT));
    }
  });

  await test('HTML that is not named is wanted as much as the wildcard that takes it in', async () => {
    const address = at(DEFAULT, '/');
    for (const accept of ['text/markdown;q=0.1, */*', 'text/markdown;q=0.5, text/*;q=0.9', 'text/markdown;q=0.5, text/*, */*;q=0.1']) {
      const r = await read(address, { accept });
      expect(r.status === 200 && header(r, 'content-type').startsWith('text/html'), `${address} for ${accept}: ${r.status}, ${header(r, 'content-type')}`);
    }
    for (const accept of ['text/markdown, */*', 'text/markdown;q=0.5, text/html;q=0.1, */*', 'text/markdown;q=0.5, text/*;q=0.1, */*']) {
      expectText(await read(address, { accept }), `${address} for ${accept}`, DEFAULT, textOf('/', DEFAULT));
    }
  });

  await testIf(WITHOUT_TEXT.length > 0, 'every page ships an llms text', 'a page that ships no llms text falls through to HTML instead of 406', async () => {
    for (const route of WITHOUT_TEXT) {
      const r = await read(at(OTHER, route), { accept: 'text/markdown' });
      expect(r.status === 200, `${at(OTHER, route)}: status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/html'), `${at(OTHER, route)}: ${header(r, 'content-type')}`);
      expect(langOf(r) === OTHER, `${at(OTHER, route)}: the document is in ${langOf(r)}`);
    }
  });

  section('5. The document — one for each page, language and theme');

  await test('dist/ holds no index.html: the asset store has no document to answer a miss with', async () => {
    expect(!existsSync(path.join(DIST, 'index.html')), 'dist/index.html is there: the store would answer every file it does not hold with it, under a 200');
  });

  await test(`the documents of the build are the ${BUILT.length} the site has, each named index.<theme>.<language>.html`, async () => {
    // Read off dist/ itself, and held to the form in words: a name written
    // another way would be asked for the same way by a worker built with it.
    const name = new RegExp(`^index\\.(${[LIGHT, DARK].join('|')})\\.(${LOCALES.join('|')})\\.html$`);
    const written = readdirSync(DIST, { recursive: true })
      .map((file) => `/${file.split(path.sep).join('/')}`)
      .filter((file) => file.endsWith('.html'));
    for (const file of written) {
      expect(name.test(path.posix.basename(file)), `dist${file}: not named index.<theme>.<language>.html`);
      expect(BUILT.includes(file), `dist${file}: no page of the site stands there`);
    }
    for (const file of BUILT) expect(written.includes(file), `dist${file}: not written`);
  });

  await test('the full matrix resolves: every page, in each language and each theme', async () => {
    for (const route of ROUTES) {
      for (const locale of LOCALES) {
        for (const theme of [LIGHT, DARK]) {
          const r = await read(at(locale, route), { cookie: `preferred_theme=${theme}; preferred_locale=${LOCALES.find((name) => name !== locale)}` });
          const what = `${at(locale, route)} in ${theme}`;
          expect(r.status === 200, `${what}: status ${r.status}`);
          expect(themeOf(r) === theme, `${what}: the theme is lost: the document is in the ${themeOf(r)} theme`);
          expect(langOf(r) === locale, `${what}: the language is lost: the document is in ${langOf(r)}`);
          expect(header(r, 'content-language') === locale, `${what}: Content-Language ${header(r, 'content-language')}`);
        }
      }
    }
  });

  // What a document has its page fetch before any script has run: the code of
  // the page and its style sheets. The not-found document is no page of the
  // router, so it names only what every document of the site does.
  const named = (r, rel) => tags(r, 'link').filter((link) => link.rel === rel).map((link) => link.href);
  const shell = await read(at(DEFAULT, NOWHERE));
  const own = (r, rel) => named(r, rel).filter((file) => !named(shell, rel).includes(file));
  // Every document the site serves to a person: each page and the not-found
  // document, under each language.
  const DOCUMENTS = LOCALES.flatMap((locale) => [...ROUTES, NOWHERE].map((route) => at(locale, route)));

  await test('each page names the code of its own, and that of its text in each language', async () => {
    for (const route of ROUTES) {
      const bodies = new Set();
      for (const locale of LOCALES) {
        const code = own(await read(at(locale, route)), 'modulepreload');
        expect(code.length > 0, `${at(locale, route)}: no script beside those of every document`);
        bodies.add(code.join(' '));
      }
      // A page written in MDX has a file for each language it is written in.
      const written = LOCALES.filter((locale) => existsSync(path.join(PAGES.get(route), fileIn('index', locale, 'mdx'))));
      expect(written.length === 0 || written.length === LOCALES.length, `${route}: written in ${written.join(', ')} alone`);
      expect(written.length < 2 || bodies.size === written.length, `${route}: ${bodies.size} set(s) of scripts for a text in ${written.join(', ')}`);
    }
  });

  const sheets = assetNames.filter((name) => name.endsWith('.css') && !named(shell, 'stylesheet').includes(`/assets/${name}`));
  await testIf(sheets.length > 0, 'one style sheet serves every page', 'the pages name the style sheets of their own', async () => {
    let count = 0;
    for (const route of ROUTES) count += own(await read(at(DEFAULT, route)), 'stylesheet').length;
    expect(count > 0, `no page names one, and the build has ${sheets.length}`);
  });

  await testIf(FONTS.length > 0, 'the prerender names no font', 'every document names the fonts of the prerender, as its style sheet asks for them', async () => {
    const sheet = (await read(named(shell, 'stylesheet')[0])).body;
    for (const page of DOCUMENTS) {
      for (const cookie of ['', `preferred_theme=${DARK}`]) {
        const r = await read(page, { cookie });
        const links = [...r.body.matchAll(/<link rel="preload" as="font"[^>]*>/g)].map((link) => link[0]);
        const files = links.map((link) => attributes(link).href);
        const names = files.map((file) => file.replace(/^\/assets\//, '').replace(/-[\w-]{8}\.woff2$/, ''));
        expect(names.join(' ') === FONTS.join(' '), `${page}: ${names.join(', ') || 'none'}`);
        for (const [index, file] of files.entries()) {
          expect(/\scrossorigin[\s>]/.test(links[index]), `${page}: ${file} would be fetched twice: the link is not crossorigin`);
          expect(sheet.includes(file), `${page}: no @font-face asks for ${file}`);
        }
      }
    }
  });

  // Every file of the site the head of a document names: what a <link> holds
  // as its href and a <meta> as its content (an icon, the manifest, the image
  // of og:image and twitter:image), where it is an address of the site and
  // names a file by the rule a file is told from a page with (lib/site.js).
  const filesNamed = (r) =>
    [...tags(r, 'link').map((link) => link.href), ...tags(r, 'meta').map((meta) => meta.content)]
      .filter((held) => held !== undefined)
      .map((held) => plain(held))
      .map((held) => (held.startsWith(`${ORIGIN}/`) ? held.slice(ORIGIN.length) : held))
      .filter((held) => held.startsWith('/') && !held.startsWith('//') && isFilePath(held));

  await test('every script, style sheet and font a document names is served as one, and every other file its head names is there', async () => {
    const files = new Map();
    const others = new Map();
    for (const page of DOCUMENTS) {
      const r = await read(page);
      for (const file of named(r, 'modulepreload')) files.set(file, 'javascript');
      for (const file of named(r, 'stylesheet')) files.set(file, 'text/css');
      // React preloads an image of the page the same way: only the fonts are held to a type here.
      for (const link of tags(r, 'link')) if (link.rel === 'preload' && link.as === 'font') files.set(link.href, 'font/woff2');
      for (const file of filesNamed(r)) if (!others.has(file)) others.set(file, page);
    }
    for (const [file, type] of files) {
      const r = await read(file);
      expect(r.status === 200 && header(r, 'content-type').includes(type), `${file}: ${r.status}, ${header(r, 'content-type')}`);
    }
    // Each of the others is asked for once, whichever documents name it.
    for (const [file, page] of others) {
      if (files.has(file)) continue;
      const r = await read(file);
      expect(r.status === 200, `${page}: names ${file}, which answers ${r.status}`);
    }
  });

  await test("every document describes the picture of a shared link: its size as the file has it, and in words the site's name on the site's picture and the page's title on its own", async () => {
    const sizes = new Map();
    const identity = new Map(LOCALES.map((locale) => [locale, readIdentity(ROOT, SITE, locale)]));
    for (const page of DOCUMENTS) {
      const head = Object.fromEntries(tags(await read(page), 'meta').filter((meta) => meta.property?.startsWith('og:')).map((meta) => [meta.property, plain(meta.content)]));
      const file = (head['og:image'] ?? '').replace(ORIGIN, '');
      const { name, defaultImage } = identity.get(page.split('/')[1]);
      if (!sizes.has(file)) {
        // A PNG holds its width and its height in the first bytes after its name.
        const bytes = readFileSync(path.join(DIST, file));
        expect(bytes.subarray(1, 4).toString() === 'PNG', `${page}: ${file} is no PNG, and its size cannot be read here`);
        sizes.set(file, `${bytes.readUInt32BE(16)} x ${bytes.readUInt32BE(20)}`);
      }
      expect(`${head['og:image:width']} x ${head['og:image:height']}` === sizes.get(file), `${page}: ${file} is ${sizes.get(file)}, the page says ${head['og:image:width']} x ${head['og:image:height']}`);
      const shown = file === defaultImage ? name : head['og:title'];
      expect(shown && head['og:image:alt'] === shown, `${page}: ${file} shows "${shown}", the page says "${head['og:image:alt']}"`);
    }
  });

  await test('the headings of every document begin with its title and skip no level', async () => {
    for (const page of DOCUMENTS) {
      const body = (await read(page)).body.replace(/<(script|style|template)[\s\S]*?<\/\1>/g, '');
      const levels = [...body.matchAll(/<h([1-6])[\s>]/g)].map((heading) => Number(heading[1]));
      const skips = levels.some((level, index) => level > (levels[index - 1] ?? 0) + 1);
      expect(levels.length > 0 && !skips, `${page}: ${levels.join(' ') || 'no heading'}`);
    }
  });

  await testIf(!EXTERNAL, 'a deployed site is asked under its own name', "under the platform's own name every answer tells a search engine to leave it out, and under another none does", async () => {
    const asked = [at(DEFAULT, '/'), '/', '/llms.txt', '/robots.txt', '/no-such-page'];
    for (const pathname of asked) {
      const copy = await probeAs('project.pages.dev', pathname);
      const own = await probeAs(new URL(ORIGIN).hostname, pathname);
      expect(copy.status === own.status, `${pathname}: ${copy.status} there and ${own.status} here`);
      expect(header(copy, 'x-robots-tag') === 'noindex', `${pathname}: X-Robots-Tag "${header(copy, 'x-robots-tag')}" there`);
      expect(header(own, 'x-robots-tag') === '', `${pathname}: X-Robots-Tag "${header(own, 'x-robots-tag')}" here`);
    }
  });

  // A document is sent with a nonce of its own (lib/csp.js): the policy names
  // it, and so does every tag the build marked for it. The policy is the one
  // every site has, with the sources this site adds.
  const POLICY = contentSecurityPolicy(SITE.contentSecurityPolicy, loadEnv('production', ROOT, 'VITE_'));
  const nonceOf = (r) => header(r, 'content-security-policy').match(/'nonce-([^']+)'/)?.[1] ?? '';

  await test('every document is sent with the policy of the site and a nonce of its own', async () => {
    for (const page of [...DOCUMENTS, NOWHERE]) {
      for (const cookie of ['', `preferred_theme=${DARK}`]) {
        const r = await read(page, { cookie });
        const nonce = nonceOf(r);
        expect(nonce.length >= 16 && nonce !== NONCE_PLACEHOLDER, `${page}: the policy names no nonce of its own`);
        expect(header(r, 'content-security-policy') === POLICY.replace(NONCE_SOURCE, `'nonce-${nonce}'`), `${page}: ${header(r, 'content-security-policy')}`);
        expect(header(r, 'permissions-policy') === PERMISSIONS_POLICY, `${page}: Permissions-Policy ${header(r, 'permissions-policy')}`);
      }
    }
  });

  await test('every script and style sheet a document names carries the nonce of its answer', async () => {
    for (const page of [...DOCUMENTS, NOWHERE]) {
      const r = await read(page);
      const nonce = nonceOf(r);
      const marked = [
        ...tags(r, 'script').filter((script) => script.src),
        ...tags(r, 'link').filter((link) => ['modulepreload', 'stylesheet'].includes(link.rel)),
        // Vite reads the nonce from here for a tag it adds in the browser.
        ...tags(r, 'meta').filter((meta) => meta.property === 'csp-nonce'),
      ];
      expect(marked.some((tag) => tag.property === 'csp-nonce'), `${page}: no tag gives Vite the nonce`);
      const unmarked = marked.filter((tag) => tag.nonce !== nonce).map((tag) => tag.src ?? tag.href ?? tag.property);
      expect(unmarked.length === 0, `${page}: ${unmarked.length} without the nonce, ${unmarked[0]}`);
      expect(!r.body.includes(NONCE_PLACEHOLDER), `${page}: the placeholder of the nonce is left in it`);
    }
  });

  await test('the next answer of a document has another nonce', async () => {
    const answers = await Promise.all([PAGE, PAGE, PAGE].map((page) => read(at(DEFAULT, page))));
    const nonces = new Set(answers.map(nonceOf));
    expect(nonces.size === 3, `${nonces.size} nonce(s) in three answers`);
  });

  // The measurement of visits (lib/measurement.js). What a document holds of
  // it is named here in words, and the countries too: the build and the worker
  // would follow a change of that file together, and nothing would see it.
  const MARKS = /<meta name="measurement" content="([^"]*)">/g;
  const marksOf = (body) => [...body.matchAll(MARKS)].map((mark) => mark[1]);
  const UNMEASURED = 'the site measures no visits';

  await test('a document says once whether its visitor is asked before the visit is measured, and holds no script of the measurement', async () => {
    for (const page of [...DOCUMENTS, NOWHERE]) {
      const { body } = await read(page);
      const marks = marksOf(body);
      expect(SITE.measurement ? marks.length === 1 && ['asked', 'unasked'].includes(marks[0]) : marks.length === 0, `${page}: says [${marks.join(', ')}]`);
      expect(!body.includes('cloudflareinsights.com'), `${page}: names the address of the measurement`);
    }
  });

  await testIf(SITE.measurement, UNMEASURED, 'the policy of a document lets the measurement report where it does', async () => {
    const policy = header(await read(at(DEFAULT, '/')), 'content-security-policy');
    const reached = policy.match(/connect-src ([^;]*)/)?.[1].split(' ') ?? [];
    expect(reached.includes('https://cloudflareinsights.com'), `connect-src ${reached.join(' ')}`);
  });

  // Read from the site's file as it is written, and not through the reader
  // the build takes it from: what that one left out, the policy above would
  // leave out as well.
  const ADDED = Object.entries(JSON.parse(readFileSync(path.join(ROOT, 'src/local/site.json'), 'utf8')).contentSecurityPolicy ?? {});

  await testIf(ADDED.length > 0, 'the site adds no source of its own', 'the policy of a document holds every source the site adds', async () => {
    const policy = header(await read(at(DEFAULT, '/')), 'content-security-policy');
    const variables = loadEnv('production', ROOT, 'VITE_');
    for (const [directive, sources] of ADDED) {
      const held = policy.match(new RegExp(`(?:^|; )${directive} ([^;]*)`))?.[1].split(' ') ?? [];
      for (const source of sources) {
        const name = source.match(/^%(\w+)%$/)?.[1];
        expect(held.includes(name ? new URL(variables[name]).origin : source), `${directive} ${held.join(' ')}: ${source} is not in it`);
      }
    }
  });

  section('6. Not found — a 404 for everyone, the app\'s not-found document for a person');

  await test('an unknown route under a language is a 404 with the not-found document in that language, never stored', async () => {
    for (const locale of LOCALES) {
      const r = await read(at(locale, NOWHERE));
      expect(r.status === 404, `${locale}: status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/html'), `${locale}: ${header(r, 'content-type')}`);
      expect(header(r, 'cache-control') === 'no-store', `${locale}: Cache-Control ${header(r, 'cache-control')}`);
      expect(varies(r) === 'Accept, Cookie', `${locale}: Vary ${header(r, 'vary')}`);
      expect(langOf(r) === locale, `${locale}: the document is in ${langOf(r)}`);
      expect(themeOf(r) === LIGHT, `${locale}: the document is in the ${themeOf(r)} theme`);
      expect(header(r, 'content-language') === locale, `${locale}: Content-Language ${header(r, 'content-language')}`);
      expect(r.body.includes('id="root"'), `${locale}: document has no root element`);
      expect(r.body.includes('error-page-section'), `${locale}: not the not-found document`);
      expect(/<meta[^>]*name="robots"[^>]*content="noindex/.test(r.body.replace(/\s+/g, ' ')), `${locale}: the document does not ask to stay out of indexes`);
    }
  });

  await test(`an unknown route without a language is a 404 at once, not sent on: the not-found document in ${DEFAULT}`, async () => {
    for (const [asked, headers] of [
      [NOWHERE, {}],
      [`${NOWHERE}/`, {}],
      [NOWHERE, { cookie: `preferred_locale=${OTHER}`, 'accept-language': OTHER }],
      // The old parameter sends an address on. It picks no document.
      [`${NOWHERE}?locale=${OTHER}`, {}],
    ]) {
      const r = await read(asked, headers);
      expect(r.status === 404, `${asked}: status ${r.status}`);
      expect(r.body.includes('error-page-section'), `${asked}: not the not-found document`);
      expect(langOf(r) === DEFAULT, `${asked}: the document is in ${langOf(r)}`);
      expect(header(r, 'content-language') === DEFAULT, `${asked}: Content-Language ${header(r, 'content-language')}`);
    }
  });

  await test('an unknown route under a language in another letter case is a 404 in that language, not sent on', async () => {
    const asked = `/${OTHER.toUpperCase()}${NOWHERE}`;
    const r = await read(asked);
    expect(r.status === 404, `${asked}: status ${r.status}`);
    expect(langOf(r) === OTHER, `${asked}: the document is in ${langOf(r)}`);
  });

  await test('the not-found document is a page of the site: it stands inside the layout', async () => {
    for (const locale of LOCALES) {
      const r = await read(at(locale, NOWHERE));
      expect(/<header\b/.test(r.body), `${locale}: no header`);
      expect(r.body.includes('id="main-content"'), `${locale}: no content region`);
      expect(/<footer\b/.test(r.body), `${locale}: no footer`);
    }
  });

  await test('the not-found document names no address of its own', async () => {
    for (const asked of [NOWHERE, ...LOCALES.map((locale) => at(locale, NOWHERE))]) {
      const r = await read(asked);
      const head = r.body.replace(/\s+/g, ' ');
      expect(!/rel="canonical"/.test(head), `${asked}: a canonical link`);
      expect(!/hreflang=/.test(head), `${asked}: an hreflang link`);
      expect(!/property="og:url"/.test(head), `${asked}: an og:url`);
    }
  });

  await test('the not-found document follows the theme cookie', async () => {
    const r = await read(at(OTHER, NOWHERE), { cookie: `preferred_theme=${DARK}; preferred_locale=${DEFAULT}` });
    expect(themeOf(r) === DARK, `the theme is lost: the document is in the ${themeOf(r)} theme`);
    expect(langOf(r) === OTHER, `the language is lost: the document is in ${langOf(r)}`);
  });

  await test('a miss beneath a page, a nested path and a trailing slash are 404s as well', async () => {
    const misses = [...SUBPAGES.map((page) => `${page}${NOWHERE}`), '/a/b/c', `${NOWHERE}/`];
    for (const asked of [...misses, ...misses.map((miss) => `/${OTHER}${miss}`)]) {
      const r = await read(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
      expect(r.body.includes('error-page-section'), `${asked}: not the not-found document`);
    }
  });

  await test('a client that asks for markdown gets the plain 404', async () => {
    for (const asked of [NOWHERE, at(OTHER, NOWHERE)]) {
      const r = await read(asked, { accept: 'text/markdown' });
      expect(r.status === 404, `${asked}: status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/plain'), `${asked}: ${header(r, 'content-type')}`);
    }
  });

  await test('the address the not-found document was rendered from is a 404 itself', async () => {
    for (const asked of [NOT_FOUND_ROUTE, ...LOCALES.map((locale) => at(locale, NOT_FOUND_ROUTE))]) {
      const r = await read(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
      expect(r.body.includes('error-page-section'), `${asked}: not the not-found document`);
    }
  });

  await test('no miss carries the home document', async () => {
    const homes = [];
    for (const locale of LOCALES) homes.push(documentSha(await read(at(locale, '/'))));
    for (const asked of [NOWHERE, at(OTHER, NOWHERE), `${at(OTHER, UNDER)}${NOWHERE}`, '/no-such.html', '/no-such-image.png', '/.env', `/${OTHER}/no-such-image.png`]) {
      const r = await read(asked);
      expect(!homes.includes(documentSha(r)), `${asked}: the home document`);
    }
  });

  section('7. What a search engine is told — the document, the site map and the worker agree');

  // The address of a page in a language, as the site writes it everywhere:
  // its route under the language's name.
  const addressOf = (route, locale) => `${ORIGIN}${at(locale, route)}`;
  // The order the languages are listed in, wherever the site lists them: as
  // the language module's file names them, and x-default after them. The
  // application writes the list into a document and the build tools write it
  // into the site map, each from its own reading of the site.
  const LISTED = [...LOCALES, 'x-default'].join(', ');
  // The blocks of structured data in a document, null for one that does not read.
  const structuredData = (r) =>
    [...r.body.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((block) => {
      try {
        return JSON.parse(block[1]);
      } catch {
        return null;
      }
    });

  // Whether a document asks to stay out of indexes. A page that asks it names
  // no address of its own (src/shared/seo/SEO.tsx), as the not-found document
  // does, and the site map leaves it out.
  const staysOut = (r) => tags(r, 'meta').some((meta) => meta.name === 'robots' && /\bnoindex\b/.test(meta.content ?? ''));
  const UNINDEXED = [];
  for (const route of ROUTES) if (staysOut(await read(at(DEFAULT, route)))) UNINDEXED.push(route);
  const INDEXED = ROUTES.filter((route) => !UNINDEXED.includes(route));

  await test('each page names its own address in each language, and the worker serves that language there', async () => {
    for (const route of INDEXED) {
      const lists = new Set();
      for (const locale of LOCALES) {
        const own = addressOf(route, locale);
        const where = `${route} in ${locale}`;
        const r = await read(own.slice(ORIGIN.length));
        expect(r.status === 200 && langOf(r) === locale, `${where}: ${own} answers ${r.status}, a document in ${langOf(r)}`);
        const links = tags(r, 'link');
        const canonical = links.filter((link) => link.rel === 'canonical').map((link) => link.href);
        expect(canonical.length === 1 && canonical[0] === own, `${where}: canonical ${canonical.join(', ') || 'none'}, not ${own}`);
        const alternates = links.filter((link) => link.rel === 'alternate' && link.hreflang);
        expect(alternates.length === LOCALES.length + 1, `${where}: ${alternates.length} alternates for ${LOCALES.length} languages and x-default`);
        const order = alternates.map((link) => link.hreflang).join(', ');
        expect(order === LISTED, `${where}: the alternates stand as ${order}, not as ${LISTED}`);
        for (const other of LOCALES) {
          const named = alternates.find((link) => link.hreflang === other)?.href;
          expect(named === addressOf(route, other), `${where}: the alternate of ${other} is ${named}`);
        }
        const fallback = alternates.find((link) => link.hreflang === 'x-default')?.href;
        expect(fallback === addressOf(route, DEFAULT), `${where}: x-default is ${fallback}, not ${addressOf(route, DEFAULT)}`);
        const shared = tags(r, 'meta').find((meta) => meta.property === 'og:url')?.content;
        expect(shared === own, `${where}: og:url is ${shared}`);
        lists.add(alternates.map((link) => `${link.hreflang} ${link.href}`).join(', '));
      }
      // Each language names the others, and is named by them: one list, in every document of the page.
      expect(lists.size === 1, `${route}: its documents carry ${lists.size} different lists of alternates`);
    }
  });

  await testIf(UNINDEXED.length > 0, 'no page asks to stay out of indexes', 'a page that asks to stay out of indexes does so in each language, names no address of its own, and the site map leaves it out', async () => {
    for (const route of UNINDEXED) {
      expect(SITE.unlistedRoutes.includes(route), `${route}: asks to stay out of indexes, and site.json does not leave it out of the site map`);
      for (const locale of LOCALES) {
        const own = addressOf(route, locale);
        const where = `${route} in ${locale}`;
        const r = await read(own.slice(ORIGIN.length));
        expect(r.status === 200 && langOf(r) === locale, `${where}: ${own} answers ${r.status}, a document in ${langOf(r)}`);
        expect(staysOut(r), `${where}: the document does not ask to stay out of indexes`);
        const head = r.body.replace(/\s+/g, ' ');
        expect(!/rel="canonical"/.test(head), `${where}: a canonical link`);
        expect(!/hreflang=/.test(head), `${where}: an hreflang link`);
        expect(!/property="og:url"/.test(head), `${where}: an og:url`);
      }
    }
  });

  // The site map as its entries: the address of each, and the alternates it names.
  const siteMap = async () =>
    [...(await read('/sitemap.xml')).body.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((entry) => ({
      text: entry[1],
      address: entry[1].match(/<loc>([^<]*)<\/loc>/)?.[1],
      alternates: [...entry[1].matchAll(/<xhtml:link\b([^>]*)>/g)].map((link) => attributes(link[1])),
    }));
  const LISTED_ROUTES = ROUTES.filter((route) => !SITE.unlistedRoutes.includes(route));

  await test('the site map lists every page once in each language, with the alternates the page names, itself among them', async () => {
    const entries = await siteMap();
    expect(entries.length === LISTED_ROUTES.length * LOCALES.length, `${entries.length} entries for ${LISTED_ROUTES.length} pages in ${LOCALES.length} languages`);
    for (const route of LISTED_ROUTES) {
      for (const locale of LOCALES) {
        const own = entries.filter((entry) => entry.address === addressOf(route, locale));
        const where = `${route} in ${locale}`;
        expect(own.length === 1, `${where}: ${own.length} entries`);
        const { alternates } = own[0];
        expect(alternates.length === LOCALES.length + 1, `${where}: ${alternates.length} alternates`);
        const order = alternates.map((link) => link.hreflang).join(', ');
        expect(order === LISTED, `${where}: the alternates stand as ${order}, not as ${LISTED}`);
        for (const other of LOCALES) {
          const named = alternates.find((link) => link.hreflang === other)?.href;
          expect(named === addressOf(route, other), `${where}: the alternate of ${other} is ${named}`);
        }
        const fallback = alternates.find((link) => link.hreflang === 'x-default')?.href;
        expect(fallback === addressOf(route, DEFAULT), `${where}: x-default is ${fallback}`);
      }
    }
  });

  await test('the site map names no address without a language: such an address is no page', async () => {
    const entries = await siteMap();
    const under = (address) => LOCALES.some((locale) => address === `${ORIGIN}/${locale}` || address?.startsWith(`${ORIGIN}/${locale}/`));
    for (const entry of entries) {
      expect(under(entry.address), `an entry at ${entry.address}`);
      for (const link of entry.alternates) expect(under(link.href), `${entry.address}: names ${link.href} under ${link.hreflang}`);
    }
  });

  await test('the site map dates a page as the page dates itself, and no other page', async () => {
    const entries = await siteMap();
    for (const route of LISTED_ROUTES) {
      for (const locale of LOCALES) {
        const page = await read(at(locale, route));
        const said = structuredData(page).map((data) => data?.dateModified).find(Boolean) ?? 'no date';
        const entry = entries.find((held) => held.address === addressOf(route, locale));
        const listed = entry?.text.match(/<lastmod>([^<]*)<\/lastmod>/)?.[1] ?? 'no date';
        expect(listed === said, `${route} in ${locale}: the site map says ${listed}, the page ${said}`);
      }
    }
  });

  // A page that others say they are part of (isPartOf) is a list of them, as
  // the blog is of its posts: it changes when one of them does.
  const nodes = [];
  for (const route of ROUTES) nodes.push(...structuredData(await read(at(DEFAULT, route))).filter((node) => node !== null));
  const partsOf = (list) => nodes.filter((node) => node.isPartOf?.['@id'] === list['@id'] && node.dateModified);
  const lists = nodes.filter((node) => partsOf(node).length > 0);

  await testIf(lists.length > 0, 'no page lists others', 'a page that lists others carries the date of the newest', async () => {
    for (const list of lists) {
      const newest = Math.max(...partsOf(list).map((part) => Date.parse(part.dateModified)));
      expect(Date.parse(list.dateModified) === newest, `${list['@id']}: ${list.dateModified ?? 'no date'}, its newest part is of ${new Date(newest).toISOString()}`);
    }
  });

  await test('robots.txt names the site map at the address of the site', async () => {
    const r = await read('/robots.txt');
    expect(r.body.split('\n').includes(`Sitemap: ${ORIGIN}/sitemap.xml`), `no line says Sitemap: ${ORIGIN}/sitemap.xml`);
  });

  await test('the structured data a page carries reads as JSON, and the site carries some', async () => {
    let blocks = 0;
    for (const page of LOCALES.flatMap((locale) => ROUTES.map((route) => at(locale, route)))) {
      for (const data of structuredData(await read(page))) {
        expect(data !== null && typeof data === 'object' && '@context' in data && '@type' in data, `${page}: a block that is not structured data`);
        blocks += 1;
      }
    }
    expect(blocks > 0, 'no page carries structured data');
  });

  // Every address of the site in a block of structured data, with the name it
  // stands under (@id, url, item, image …) and the type of the node that
  // holds it.
  const addressesIn = (value, key = '', type = '') => {
    if (typeof value === 'string') return value === ORIGIN || value.startsWith(`${ORIGIN}/`) || value.startsWith(`${ORIGIN}#`) ? [{ key, type, address: value }] : [];
    if (Array.isArray(value)) return value.flatMap((held) => addressesIn(held, key, type));
    if (value === null || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([name, held]) => addressesIn(held, name, String(value['@type'] ?? type)));
  };
  // The first part of a path of the site, where a language would stand.
  const languageOf = (pathname) => LOCALES.find((locale) => pathname === `/${locale}` || pathname.startsWith(`/${locale}/`)) ?? null;
  // The nodes that describe a page a reader opens, by their type as schema.org
  // names it, and the names such a node gives the page's address under. The
  // address of the site alone is no page: it serves none.
  const isPageNode = (type) => /(?:^|,)(?:[A-Za-z]*Page|Blog|BlogPosting|Article|NewsArticle|ListItem)(?:,|$)/.test(type);
  const PAGE_KEYS = ['url', 'item', 'mainEntityOfPage'];

  await test('structured data names the site at its root, a page under the language of the document, and a file where it lies: each page and file it names is there', async () => {
    const pages = new Map();
    const files = new Map();
    for (const locale of LOCALES) {
      for (const route of ROUTES) {
        const where = at(locale, route);
        for (const { key, type, address } of structuredData(await read(where)).flatMap((data) => addressesIn(data))) {
          const { pathname } = new URL(address);
          const what = `${where}: ${type || 'a node'} names ${address} as its ${key}`;
          if (key === '@id') {
            // A node is one thing in every language: its name does not change with the document.
            expect(languageOf(pathname) === null, `${what}: a name that changes with the language`);
          } else if (type === 'WebSite' && key === 'url') {
            expect(pathname === '/', `${what}: the site is named at its root`);
          } else if (pathname === '/') {
            // The site itself: its name, for a node that is no page.
            expect(!(isPageNode(type) && PAGE_KEYS.includes(key)), `${what}: a page named by the address of the site, which serves no page`);
          } else if (isFilePath(pathname)) {
            expect(languageOf(pathname) === null, `${what}: a file under a language`);
            files.set(pathname, where);
          } else {
            expect(languageOf(pathname) === locale, `${what}: a page that is not under ${locale}`);
            pages.set(pathname, where);
          }
        }
      }
    }
    // Each is asked for once, whichever documents name it.
    for (const [pathname, where] of [...pages, ...files]) {
      const r = await read(pathname);
      expect(r.status === 200, `${where}: names ${pathname}, which answers ${r.status}`);
    }
  });

  section('8. Links — what a document or a text names of the site is under its language, and there');

  // The addresses of the site a document links to: every href of an <a> that
  // begins with one slash, and one that names the site by its whole address,
  // read as the path it holds. The site's address alone is its name, not a
  // page, and is no link to one.
  const linksOf = (r) =>
    [...r.body.matchAll(/<a\b[^>]*?\shref=(?:"([^"]*)"|'([^']*)')/g)]
      .map((link) => plain(link[1] ?? link[2]))
      .map((href) => (href === ORIGIN || href.startsWith(`${ORIGIN}/`) ? href.slice(ORIGIN.length) : href))
      .filter((href) => href.startsWith('/') && !href.startsWith('//') && href !== '/');
  // A link as the worker is asked for it: without the part the browser keeps.
  const asked = (href) => href.split('#')[0];

  await test('every link of a document to a page of the site carries the language of the document', async () => {
    let count = 0;
    for (const locale of LOCALES) {
      for (const route of [...ROUTES, NOWHERE]) {
        const where = at(locale, route);
        const links = linksOf(await read(where));
        // The not-found document is written once, from an address of its own,
        // and is served as it was written.
        const drawn = ROUTES.includes(route) ? route : NOT_FOUND_ROUTE;
        for (const href of links) {
          const pathname = asked(href).split('?')[0];
          // A link to the same page in another language names that language: it is the one link that leaves.
          if (LOCALES.some((other) => other !== locale && pathname === at(other, drawn))) continue;
          expect(isFilePath(pathname) ? languageOf(pathname) === null : languageOf(pathname) === locale, `${where}: links to ${href}`);
          count += 1;
        }
      }
    }
    expect(count > 0, 'no document links to the site');
  });

  await test('every address of the site a document links to is there', async () => {
    const targets = new Map();
    for (const locale of LOCALES) {
      for (const route of ROUTES) {
        const where = at(locale, route);
        for (const href of linksOf(await read(where))) if (!targets.has(asked(href))) targets.set(asked(href), where);
      }
    }
    for (const [target, where] of targets) {
      const r = await read(target);
      expect(r.status === 200, `${where}: links to ${target}, which answers ${r.status}`);
    }
  });

  // A page that asks to stay out of indexes offers no address of its own, and
  // may stand outside the layout the link is drawn in.
  await test('each page offers itself in the other languages, as a link a reader and a crawler can follow', async () => {
    for (const route of INDEXED) {
      for (const locale of LOCALES) {
        const links = linksOf(await read(at(locale, route))).map(asked);
        for (const other of LOCALES.filter((name) => name !== locale)) {
          expect(links.includes(at(other, route)), `${at(locale, route)}: no link to ${at(other, route)}`);
        }
      }
    }
  });

  // The addresses of the site a text names: the target of a markdown link
  // that begins with one slash, and the site's own address wherever it
  // stands. What stands in code (a fenced block, a span) is quoted text, and
  // names nothing.
  const prose = (text) => text.replace(/^(?:```|~~~)[\s\S]*?^(?:```|~~~)[^\n]*$|`[^`\n]*`/gm, '');
  const namedIn = (text) => [
    ...[...prose(text).matchAll(/\]\((\/[^\s)>]*)/g)].map((link) => link[1]).filter((target) => !target.startsWith('//')),
    ...[...prose(text).matchAll(new RegExp(`${ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(/[^\\s)>\\]|]*)?`, 'g'))].map((link) => link[1] ?? '/'),
  ];
  // Every llms text of the build: the address it is served at, its language, and the route of its page.
  const TEXTS = LOCALES.flatMap((locale) => [
    ...WHOLE.map((name) => ({ address: `/${locale}${name}`, locale, route: name === '/llms.txt' ? '/' : null })),
    ...WITH_TEXT.map((route) => ({ address: `${at(locale, route)}/llms.txt`, locale, route })),
  ]);

  await test('every address of the site an llms text names carries the language of the text, or is a file, and is there', async () => {
    const targets = new Map();
    for (const { address, locale, route } of TEXTS) {
      // The addresses of another language a text holds: its own twin, and the
      // twin of each page that says where it stands in the text (one page in
      // its own text, every page in the text of the whole site). The twin of
      // a page is the text of the same route under the other language.
      const body = (await read(address)).body;
      const whole = address.match(/\/llms(-full)?\.txt$/)[0];
      const others = LOCALES.filter((other) => other !== locale);
      const stands = [...body.matchAll(/^\*\*path:\*\* (\S+)/gm)].map((line) => line[1]).filter((stood) => languageOf(stood) === locale);
      const twins = others.flatMap((other) => [
        route === null || route === '/' ? `/${other}${whole}` : `${at(other, route)}/llms.txt`,
        ...stands.map((stood) => `/${other}${stood.slice(locale.length + 1)}/llms.txt`),
      ]);
      const names = namedIn(body);
      expect(names.length > 0, `${address}: names no address of the site`);
      for (const target of names) {
        const pathname = asked(target).split('?')[0];
        // The site's address alone is its name.
        if (pathname === '/') continue;
        if (!twins.includes(pathname)) expect(isFilePath(pathname) ? languageOf(pathname) === null : languageOf(pathname) === locale, `${address}: names ${target}`);
        expect(!/[?&]locale=/.test(target), `${address}: names ${target}, with the parameter the language once stood in`);
        if (!targets.has(asked(target))) targets.set(asked(target), address);
      }
    }
    for (const [target, where] of targets) {
      const r = await read(target);
      expect(r.status === 200, `${where}: names ${target}, which answers ${r.status}`);
    }
  });

  await testIf(WITH_TEXT.length > 0, 'no page beside the home page ships an llms text', 'the text of a page does not name the page by its route without the language, in its sentences either', async () => {
    // A sentence is no link, and the test above does not read it: what a
    // sentence can be held to is the address of the page it stands on.
    for (const { address, route } of TEXTS.filter((text) => text.route !== null && text.route !== '/')) {
      const held = prose((await read(address)).body);
      const bare = new RegExp(`(?:^|[\\s(\`'"])${route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\s.,;:)'"\`]|$)`, 'm');
      expect(!bare.test(held), `${address}: names its page as ${route}`);
    }
  });

  await test('an llms text says where its page stands, under its language, and where its twin does', async () => {
    for (const { address, locale, route } of TEXTS) {
      const text = (await read(address)).body;
      const lines = [...text.matchAll(/^\*\*path:\*\* (\S+)(.*)$/gm)];
      if (route === null) {
        // Every page in one file: each opens with the line of its own.
        expect(lines.length > 0, `${address}: no page says where it stands`);
        for (const line of lines) expect(languageOf(line[1]) === locale, `${address}: a page stands at ${line[1]}`);
        continue;
      }
      expect(lines.length === 1 && lines[0][1] === at(locale, route), `${address}: stands at ${lines.map((line) => line[1]).join(', ') || 'no address'}, not at ${at(locale, route)}`);
      for (const other of LOCALES.filter((name) => name !== locale)) {
        const twin = `${ORIGIN}${route === '/' ? `/${other}/llms.txt` : `${at(other, route)}/llms.txt`}`;
        expect(lines[0][2].includes(`**${other}:** ${twin}`), `${address}: its twin in ${other} is not ${twin}`);
        const there = await read(twin.slice(ORIGIN.length));
        expect(there.status === 200 && header(there, 'content-language') === other, `${address}: its twin ${twin} answers ${there.status} in ${header(there, 'content-language')}`);
      }
    }
  });

  section('9. A build that is not whole — what the worker answers where a file is missing');

  const { default: worker } = await import(pathToFileURL(path.join(DIST, '_worker.js')).href);
  const TYPES = { '.html': 'text/html', '.txt': 'text/plain', '.js': 'text/javascript' };
  // Ask the worker over a store of the files given, each holding its own path
  // as its text. One the store does not hold is a 404 there. A file is
  // answered with the type of its extension, or with the one a test names
  // for it.
  const askOver = async (files, pathname, headers = {}, types = {}) => {
    const fetch = async (asked) => {
      const file = new URL(asked.url ?? asked).pathname;
      if (!files.includes(file)) return new Response('', { status: 404 });
      return new Response(file, { headers: { 'Content-Type': types[file] ?? TYPES[path.extname(file)] } });
    };
    const res = await worker.fetch(new Request(ORIGIN + pathname, { headers }), { ASSETS: { fetch } });
    return { status: res.status, headers: res.headers, body: await res.text() };
  };
  const IN_DARK = { cookie: `preferred_theme=${DARK}` };

  await test('a page without its llms text in a language is a plain 404 there: no text of another language is served', async () => {
    for (const locale of LOCALES) {
      const other = LOCALES.find((name) => name !== locale);
      const held = `${UNDER}/${fileIn('llms', other, 'txt')}`;
      for (const [asked, headers] of [[`${at(locale, PAGE)}/llms.txt`, {}], [`${PAGE}/llms.txt?locale=${locale}`, {}]]) {
        const r = await askOver([held], asked, headers);
        expect(r.status === 404 && r.body === 'Not Found\n', `${asked}: ${r.status}, ${JSON.stringify(r.body)}`);
      }
      const there = await askOver([held], `${at(other, PAGE)}/llms.txt`);
      expect(there.status === 200 && there.body === held, `${at(other, PAGE)}/llms.txt: ${there.status}, ${there.body}`);
      // A client that asks for markdown gets the page in its language, as anyone does.
      const pageDocument = documentOf(PAGE, locale, LIGHT);
      const page = await askOver([held, pageDocument], at(locale, PAGE), { accept: 'text/markdown' });
      expect(page.status === 200 && page.body === pageDocument, `${at(locale, PAGE)} as markdown: ${page.status}, ${page.body}, not the document of the page`);
    }
  });

  await test('a text of the whole site that is missing in a language is a plain 404 there, and nothing is sent on to it', async () => {
    for (const locale of LOCALES) {
      // Every other text of the site stands: none of them is an answer.
      const files = LOCALES.flatMap((name) => ['llms', 'llms-full'].map((stem) => `/${fileIn(stem, name, 'txt')}`));
      for (const stem of ['llms', 'llms-full']) {
        const held = files.filter((file) => file !== `/${fileIn(stem, locale, 'txt')}`);
        for (const asked of [`/${locale}/${stem}.txt`, `/${stem}.txt?locale=${locale}`, `/${stem}/${locale}.txt`, ...(locale === DEFAULT ? [`/${stem}.txt`] : [])]) {
          const r = await askOver(held, asked);
          expect(r.status === 404 && r.body === 'Not Found\n', `${asked}: ${r.status}, ${JSON.stringify(r.body)}`);
        }
      }
    }
  });

  await test('an HTML answer where an llms text would stand is no text: a plain 404 at the address of the text, and the document of the page for a client that asks for markdown', async () => {
    // A store that answers a miss with a document does so under a 200, as
    // HTML: the type is all that tells such an answer from a text.
    const asMarkdown = { accept: 'text/markdown' };
    for (const locale of LOCALES) {
      const held = `${UNDER}/${fileIn('llms', locale, 'txt')}`;
      const pageDocument = documentOf(PAGE, locale, LIGHT);
      const address = `${at(locale, PAGE)}/llms.txt`;
      // Answered as a text, the file is the text at both addresses: what
      // follows is the doing of its type alone.
      for (const [asked, headers] of [[address, {}], [at(locale, PAGE), asMarkdown]]) {
        const text = await askOver([held, pageDocument], asked, headers);
        expect(text.status === 200 && text.body === held, `${asked}: ${text.status}, ${text.body}, not the text the store holds`);
      }
      const html = { [held]: 'text/html' };
      const r = await askOver([held, pageDocument], address, {}, html);
      expect(r.status === 404 && r.body === 'Not Found\n', `${address}: ${r.status}, ${JSON.stringify(r.body)}`);
      const page = await askOver([held, pageDocument], at(locale, PAGE), asMarkdown, html);
      expect(page.status === 200 && page.body === pageDocument, `${at(locale, PAGE)}: ${page.status}, ${page.body}, not the document of the page`);
      expect(header(page, 'content-type').startsWith('text/html'), `${at(locale, PAGE)}: ${header(page, 'content-type')}`);
    }
  });

  await test('a file the store does not hold is a plain 404, never stored', async () => {
    const r = await askOver([], '/no-such-image.png');
    expect(r.status === 404 && r.body === 'Not Found\n', `${r.status}, ${JSON.stringify(r.body)}`);
    expect(header(r, 'cache-control') === 'no-store', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('a script outside /assets/ is revalidated: its name does not say what it holds', async () => {
    const r = await askOver(['/script.js'], '/script.js');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('a page without its document in a theme keeps the language, not the theme', async () => {
    for (const locale of LOCALES) {
      const other = LOCALES.find((name) => name !== locale);
      const inLanguage = documentOf(PAGE, locale, LIGHT);
      const r = await askOver([inLanguage, documentOf(PAGE, other, DARK), documentOf(PAGE, other, LIGHT)], at(locale, PAGE), IN_DARK);
      expect(r.status === 200 && r.body === inLanguage, `${at(locale, PAGE)}: ${r.status}, ${r.body}`);
      expect(header(r, 'content-language') === locale, `${at(locale, PAGE)}: Content-Language ${header(r, 'content-language')}`);
    }
  });

  await test('a page without a document in a language is a 404 there: no document of another language is served', async () => {
    for (const locale of LOCALES) {
      const other = LOCALES.find((name) => name !== locale);
      const others = [documentOf(PAGE, other, DARK), documentOf(PAGE, other, LIGHT)];
      const missing = documentOf(NOT_FOUND_ROUTE, locale, LIGHT);
      const r = await askOver([...others, missing, documentOf(NOT_FOUND_ROUTE, other, LIGHT)], at(locale, PAGE), IN_DARK);
      expect(r.status === 404 && r.body === missing, `${at(locale, PAGE)}: ${r.status}, ${r.body}, not the not-found document of ${locale}`);
      expect(header(r, 'content-language') === locale, `${at(locale, PAGE)}: Content-Language ${header(r, 'content-language')}`);
      const bare = await askOver([...others, documentOf(NOT_FOUND_ROUTE, other, LIGHT)], at(locale, PAGE), IN_DARK);
      expect(bare.status === 404 && bare.body === 'Not Found\n', `${at(locale, PAGE)}: ${bare.status}, ${JSON.stringify(bare.body)}`);
    }
  });

  // The country of a request is Cloudflare's own word (request.cf), which no
  // client can write. It is given to the worker here the way the platform does.
  const askFrom = async (country, pathname, headers = {}) => {
    const fetch = async (asked) => {
      const file = path.join(DIST, new URL(asked.url ?? asked).pathname);
      return existsSync(file) ? new Response(readFileSync(file), { headers: { 'Content-Type': TYPES[path.extname(file)] } }) : new Response('', { status: 404 });
    };
    const request = new Request(ORIGIN + pathname, { headers });
    if (country !== undefined) Object.defineProperty(request, 'cf', { value: { country } });
    const res = await worker.fetch(request, { ASSETS: { fetch } });
    return { status: res.status, headers: res.headers, body: await res.text() };
  };
  const ASKED = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH AX GF GP MF MQ RE YT'.split(' ');
  const NOT_ASKED = 'TR US CA JP AU RS UA GE AZ RU BA AL MK ME MD GG JE IM GI GL NC PF BL'.split(' ');

  await testIf(SITE.measurement, UNMEASURED, 'a visitor from the European Economic Area, the United Kingdom or Switzerland is asked before the visit is measured', async () => {
    for (const country of ASKED) {
      const marks = marksOf((await askFrom(country, at(DEFAULT, PAGE))).body);
      expect(marks.join() === 'asked', `${country}: [${marks.join(', ')}]`);
    }
  });

  await testIf(SITE.measurement, UNMEASURED, 'one from another country is not', async () => {
    for (const country of NOT_ASKED) {
      const marks = marksOf((await askFrom(country, at(DEFAULT, PAGE))).body);
      expect(marks.join() === 'unasked', `${country}: [${marks.join(', ')}]`);
    }
  });

  await testIf(SITE.measurement, UNMEASURED, 'one whose country is not known is asked', async () => {
    for (const country of [undefined, '', 'XX', 'T1', 'tr']) {
      const marks = marksOf((await askFrom(country, at(DEFAULT, PAGE))).body);
      expect(marks.join() === 'asked', `${country}: [${marks.join(', ')}]`);
    }
  });

  await testIf(SITE.measurement, UNMEASURED, 'every document follows the country, the not-found one too, in each language and theme, and differs in that word alone', async () => {
    for (const locale of LOCALES) {
      for (const [address, status] of [[at(locale, '/'), 200], [at(locale, PAGE), 200], [at(locale, NOWHERE), 404]]) {
        for (const headers of [{}, IN_DARK]) {
          const [here, there] = [await askFrom('DE', address, headers), await askFrom('TR', address, headers)];
          expect(here.status === status && there.status === status, `${address}: ${here.status} and ${there.status}`);
          expect(marksOf(here.body).join() === 'asked' && marksOf(there.body).join() === 'unasked', `${address}: [${marksOf(here.body)}] and [${marksOf(there.body)}]`);
          expect(documentSha(here) === documentSha({ body: there.body.replace(MARKS, '<meta name="measurement" content="asked">') }), `${address}: the two documents differ in more than that`);
        }
      }
    }
  });

  await test('an address is sent on whatever the store holds: the worker does not ask it first', async () => {
    const r = await askOver([], PAGE);
    expect(r.status === 308 && header(r, 'location') === at(DEFAULT, PAGE), `${PAGE}: ${r.status}, ${header(r, 'location')}`);
  });
}

// ── Entry ────────────────────────────────────────────────────────────────────

if (EXTERNAL) {
  log(`using the already-running server at ${BASE}`);
} else {
  log(`starting wrangler pages dev on :${PORT} …`);
  await startServer();
}

log(`languages ${LOCALES.join(', ')} (an address without one is sent to ${DEFAULT}), themes ${LIGHT} and ${DARK}, ${ROUTES.length} pages, ${WITH_TEXT.length} of them beside the home page with an llms text. The page of the single examples: ${PAGE}`);
try {
  await run();
} finally {
  stopServer();
}

console.log(`\n[test-worker] ${pass} passed, ${fail} failed${untried === 0 ? '' : `, ${untried} not tried`}`);
process.exit(fail === 0 ? 0 : 1);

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
 * broke. Every assertion states the *observed, intended* contract: a path
 * with no page and no file behind it answers 404 (the application's not-found
 * document for a person, plain text for a machine), and a second spelling of
 * a page's address redirects to the page. An address the site sends on leads
 * to its page, and no step of a page's address is left without an answer.
 *
 * One more section holds what a search engine is told: the address a document
 * names for itself, the site map and what the worker serves at that address
 * agree, and both list the languages in one order, the default one first. The
 * site map gives a page the date the page gives itself. A page that asks to
 * stay out of indexes names no address of its own, as the not-found document
 * does, and the site map leaves it out.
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
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';
import { loadEnv } from 'vite';
import { contentSecurityPolicy, NONCE_PLACEHOLDER, NONCE_SOURCE, PERMISSIONS_POLICY } from './lib/csp.js';
import { buildRouteList, buildRouteMap } from './lib/route-sources.js';
import { readSite } from './lib/site.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const DIST = path.join(ROOT, 'dist');
// wrangler belongs to this package (tools/scripts/), so it is run by path: `npx`
// from ROOT would look in the site's own node_modules.
const WRANGLER = path.join(__dirname, 'node_modules', '.bin', 'wrangler');
// Overridable for the one environment the suite shares with other work — the
// self-hosted CI runner — so a port collision is a one-line workflow fix.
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

const indexHtml = readFileSync(path.join(DIST, 'index.html'), 'utf8');
const HASHED_JS = indexHtml.match(/\/assets\/index-[\w-]{8}\.js/)?.[0];
const HASHED_CSS = indexHtml.match(/\/assets\/index-[\w-]{8}\.css/)?.[0];
const assetNames = readdirSync(path.join(DIST, 'assets'));
const HASHED_WOFF2 = assetNames.find((n) => n.endsWith('.woff2'));
// The routes are not read from the build: they are the site's, taken from the
// router through the library the prerender takes them from. A build that
// lacks one of them fails the route tests.
const ROUTER = [path.join(ROOT, 'src/router/index.tsx'), path.join(ROOT, 'src')];
const ROUTES = buildRouteList(...ROUTER);
// The folder each page is written in, by its route.
const PAGES = buildRouteMap(...ROUTER);
// What the site says of itself, from the files the build reads it from: its
// address, its default language, the routes its site map leaves out and the
// addresses it sends on (src/local/site.json), and the languages it is served
// in (the language module's languages.json). The address the not-found
// document is rendered from and the fonts every document names are the
// prerender's own settings (its config.yaml).
const SITE = readSite(ROOT);
const ORIGIN = SITE.url.replace(/\/$/, '');
const { not_found_route: NOT_FOUND_ROUTE, preload_fonts: FONTS = [] } = yaml.load(
  readFileSync(path.join(__dirname, 'utils/prerender-utility/config.yaml'), 'utf8')
);

if (!HASHED_JS || !HASHED_CSS || !HASHED_WOFF2) {
  console.error('[test-worker] could not locate hashed js/css/woff2 fixtures in dist/');
  process.exit(1);
}

// ── Examples from the site ───────────────────────────────────────────────────
// What the tests ask the worker for, picked from what the site has.

// The language and the theme a visitor who has chosen none is served, and
// the other ones a visitor may choose.
const DEFAULT = SITE.defaultLocale;
const OTHER = SITE.locales.find((locale) => locale !== DEFAULT);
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
// The pages that ship an llms text (the committed llms/ folder of the page,
// which the build copies), and the ones that do not.
const hasText = (route) => SITE.locales.every((locale) => existsSync(path.join(PAGES.get(route), 'llms', `${locale}.txt`)));
const WITH_TEXT = SUBPAGES.filter(hasText);
const WITHOUT_TEXT = SUBPAGES.filter((route) => !existsSync(path.join(PAGES.get(route), 'llms')));
// An address no page and no file stands behind.
const NOWHERE = '/no-page-stands-here';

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
      await fetch(`${BASE}/`, { signal: AbortSignal.timeout(2000) });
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

function expect(cond, detail) {
  if (!cond) throw new Error(detail);
}

const header = (r, name) => r.headers.get(name) || '';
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
  section('0. Negotiation — locale (query → cookie → default), theme (cookie)');

  await test(`the default document is in ${DEFAULT} and ${LIGHT}, no-cache, Vary set`, async () => {
    const r = await probe('/');
    expect(r.status === 200, `status ${r.status}`);
    expect(langOf(r) === DEFAULT, `the document is in ${langOf(r)}`);
    expect(themeOf(r) === LIGHT, `the document is in the ${themeOf(r)} theme`);
    expect(header(r, 'content-language') === DEFAULT, `Content-Language ${header(r, 'content-language')}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
    expect(header(r, 'vary') === 'Accept, Cookie', `Vary ${header(r, 'vary')}`);
  });

  await test('?locale= switches the document', async () => {
    const r = await probe(`/?locale=${OTHER}`);
    expect(langOf(r) === OTHER, `the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === OTHER, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('preferred_locale cookie switches the document', async () => {
    const r = await probe('/', { cookie: `preferred_locale=${OTHER}` });
    expect(langOf(r) === OTHER, `the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === OTHER, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('explicit query outranks the cookie', async () => {
    const r = await probe(`/?locale=${DEFAULT}`, { cookie: `preferred_locale=${OTHER}` });
    expect(langOf(r) === DEFAULT, `the query did not win: the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === DEFAULT, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('unknown query locale falls through to the cookie', async () => {
    const r = await probe(`/?locale=${UNKNOWN}`, { cookie: `preferred_locale=${OTHER}` });
    expect(langOf(r) === OTHER, `did not fall to the cookie: the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === OTHER, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('unknown query locale without a cookie falls to the default', async () => {
    const r = await probe(`/?locale=${UNKNOWN}`);
    expect(langOf(r) === DEFAULT, `did not fall to the default: the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === DEFAULT, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('malformed locale cookie falls to the default', async () => {
    const r = await probe('/', { cookie: `preferred_locale=${LONGER_LOCALE}` });
    expect(langOf(r) === DEFAULT, `the malformed cookie was honored: the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === DEFAULT, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('preferred_theme cookie switches the document', async () => {
    const r = await probe('/', { cookie: `preferred_theme=${DARK}` });
    expect(themeOf(r) === DARK, `the document is in the ${themeOf(r)} theme`);
  });

  await test('malformed theme cookie falls to the default, not a prefix match', async () => {
    const r = await probe('/', { cookie: `preferred_theme=${LONGER_THEME}` });
    expect(themeOf(r) === LIGHT, `${LONGER_THEME} was prefix-matched: the document is in the ${themeOf(r)} theme`);
  });

  await test('theme and locale combine', async () => {
    const r = await probe('/', { cookie: `preferred_theme=${DARK}; preferred_locale=${OTHER}` });
    expect(themeOf(r) === DARK, `the theme is lost: the document is in the ${themeOf(r)} theme`);
    expect(langOf(r) === OTHER, `the locale is lost: the document is in ${langOf(r)}`);
  });

  await test('the theme has no lever in the query', async () => {
    const r = await probe(`/?theme=${DARK}`);
    expect(themeOf(r) === LIGHT, `the document is in the ${themeOf(r)} theme`);
  });

  await testIf(SUBPAGES.length > 0, ONE_PAGE, 'a locale and a theme the site does not have leave a subpage as it is', async () => {
    // The home page hides such a value: the asset store answers a file it does
    // not hold with the home document. A subpage shows it.
    const plain = await probe(PAGE);
    for (const [asked, cookie] of [[`${PAGE}?locale=${UNKNOWN}`, ''], [PAGE, `preferred_locale=${LONGER_LOCALE}`], [PAGE, `preferred_theme=${LONGER_THEME}`]]) {
      const r = await probe(asked, cookie ? { cookie } : {});
      const what = `${asked} ${cookie}`.trim();
      expect(r.status === 200, `${what}: status ${r.status}`);
      expect(documentSha(r) === documentSha(plain), `${what}: not the document the page serves by default`);
      expect(header(r, 'content-language') === DEFAULT, `${what}: Content-Language ${header(r, 'content-language')}`);
    }
  });

  section('1. llms endpoints — negotiated markdown, explicit 404 on a miss');

  await test('/llms-full.txt serves markdown with the default locale', async () => {
    const r = await probe('/llms-full.txt');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/markdown'), header(r, 'content-type'));
    expect(header(r, 'content-language') === DEFAULT, `Content-Language ${header(r, 'content-language')}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
    expect(header(r, 'vary') === 'Accept, Cookie', `Vary ${header(r, 'vary')}`);
  });

  await test('/llms-full.txt?locale= is a different document', async () => {
    const own = await probe('/llms-full.txt');
    const other = await probe(`/llms-full.txt?locale=${OTHER}`);
    expect(header(other, 'content-language') === OTHER, `Content-Language ${header(other, 'content-language')}`);
    expect(sha(own.body) !== sha(other.body), `the bodies in ${DEFAULT} and ${OTHER} are identical`);
  });

  await test('the locale cookie reaches llms too', async () => {
    const r = await probe('/llms-full.txt', { cookie: `preferred_locale=${OTHER}` });
    expect(header(r, 'content-language') === OTHER, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('unknown ?locale on llms falls to the default', async () => {
    const r = await probe(`/llms-full.txt?locale=${UNKNOWN}`);
    expect(header(r, 'content-language') === DEFAULT, `Content-Language ${header(r, 'content-language')}`);
  });

  await testIf(hasText('/'), 'the home page ships no llms text', 'root /llms.txt maps to the home page dump', async () => {
    const r = await probe('/llms.txt');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/markdown'), header(r, 'content-type'));
  });

  await testIf(WITH_TEXT.length > 0, 'no page beside the home page ships an llms text', 'a page that ships an llms text serves it at its own llms.txt', async () => {
    for (const route of WITH_TEXT) {
      const r = await probe(`${route}/llms.txt`);
      expect(r.status === 200, `${route}: status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/markdown'), `${route}: ${header(r, 'content-type')}`);
    }
  });

  await testIf(WITHOUT_TEXT.length > 0, 'every page ships an llms text', 'a route without llms/ answers a real 404, not the shell', async () => {
    for (const route of WITHOUT_TEXT) {
      const r = await probe(`${route}/llms.txt`);
      expect(r.status === 404, `${route}: status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/plain'), `${route}: ${header(r, 'content-type')}`);
    }
  });

  await test('an unknown route follows the same 404 rule', async () => {
    const r = await probe(`${NOWHERE}/llms.txt`);
    expect(r.status === 404, `status ${r.status}`);
  });

  await test('llms bodies are markdown, never the HTML shell', async () => {
    const r = await probe('/llms-full.txt');
    expect(!/^\s*<!doctype/i.test(r.body), 'body is the HTML shell');
  });

  section('2. The route — every page of the site, and the second spellings of its address');

  await test(`each of the ${ROUTES.length} routes of the site answers 200 with a document of its own`, async () => {
    expect(ROUTES.length > 0, 'the router names no route');
    const titles = new Set();
    for (const route of ROUTES) {
      const r = await probe(route);
      expect(r.status === 200, `${route}: status ${r.status}`);
      expect(!r.body.includes('error-page-section'), `${route}: the not-found document`);
      titles.add(r.body.match(/<title>([^<]*)<\/title>/)?.[1]);
    }
    expect(titles.size === ROUTES.length, `${titles.size} distinct titles for ${ROUTES.length} routes`);
  });

  await test('/index.html redirects to /, stamped no-cache', async () => {
    const r = await probe('/index.html');
    expect(r.status === 308, `status ${r.status}`);
    expect(header(r, 'location') === '/', `Location ${header(r, 'location')}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await testIf(SUBPAGES.length > 0, ONE_PAGE, 'a page asked for by its file redirects to the page', async () => {
    for (const page of SUBPAGES) {
      for (const asked of [`${page}/index.html`, `${page}.html`]) {
        const r = await probe(asked);
        expect(r.status === 308, `${asked}: status ${r.status}`);
        expect(header(r, 'location') === page, `${asked}: Location ${header(r, 'location')}`);
      }
    }
  });

  await testIf(SUBPAGES.length > 0, ONE_PAGE, 'a route in another letter case redirects to the route', async () => {
    for (const page of SUBPAGES) {
      const asked = page.toUpperCase();
      const r = await probe(asked);
      expect(r.status === 308, `${asked}: status ${r.status}`);
      expect(header(r, 'location') === page, `${asked}: Location ${header(r, 'location')}`);
    }
  });

  await test('a redirect keeps the query string', async () => {
    const r = await probe(`${UNDER}/index.html?locale=${OTHER}`);
    expect(r.status === 308, `status ${r.status}`);
    expect(header(r, 'location') === `${PAGE}?locale=${OTHER}`, `Location ${header(r, 'location')}`);
  });

  const SENT = SITE.redirects;
  const NONE_SENT = 'the site sends no address on';
  await testIf(SENT.length > 0, NONE_SENT, `each of the ${SENT.length} addresses the site sends on leads to its page, for good or for now as listed`, async () => {
    for (const { from, to, status } of SENT) {
      for (const asked of [from, `${from}/`, from.toUpperCase(), `${from}?locale=${OTHER}`]) {
        const r = await probe(asked);
        const location = `${to}${asked.includes('?') ? `?locale=${OTHER}` : ''}`;
        expect(r.status === status, `${asked}: status ${r.status}, not ${status}`);
        expect(header(r, 'location') === location, `${asked}: Location ${header(r, 'location')}, not ${location}`);
        expect(header(r, 'cache-control') === 'no-cache', `${asked}: Cache-Control ${header(r, 'cache-control')}`);
      }
    }
  });

  await testIf(SENT.length > 0, NONE_SENT, 'the llms text of such an address is sent on with it', async () => {
    for (const { from, to, status } of SENT) {
      const r = await probe(`${from}/llms.txt?locale=${OTHER}`);
      const location = `${to === '/' ? '' : to}/llms.txt?locale=${OTHER}`;
      expect(r.status === status, `${from}/llms.txt: status ${r.status}, not ${status}`);
      expect(header(r, 'location') === location, `${from}/llms.txt: Location ${header(r, 'location')}, not ${location}`);
    }
  });

  // A visitor who cuts the end off an address asks for the step above it.
  const STEPS = [...new Set(SUBPAGES.flatMap((route) => route.split('/').slice(2).map((_, index) => route.split('/').slice(0, index + 2).join('/'))))];
  await testIf(STEPS.length > 0, 'no page stands below another step', `each of the ${STEPS.length} steps above a page is a page, or leads to one`, async () => {
    for (const step of STEPS) {
      const r = await probe(step);
      expect([200, 307, 308].includes(r.status), `${step}: status ${r.status}`);
    }
  });

  await test('an .html address with no page behind it is a 404, a variant file by its name included', async () => {
    for (const asked of ['/no-such.html', `${UNDER}/index.${OTHER}.html`, `/index.${DARK}.html`]) {
      const r = await probe(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
    }
  });

  section('3. Static files — immutable hashes, a protocol 404 for every miss');

  await test('hashed js is immutable for a year', async () => {
    const r = await probe(HASHED_JS);
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'public, max-age=31536000, immutable', header(r, 'cache-control'));
  });

  await test('hashed css is immutable for a year', async () => {
    const r = await probe(HASHED_CSS);
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'public, max-age=31536000, immutable', header(r, 'cache-control'));
  });

  await test('hashed woff2 is immutable for a year', async () => {
    const r = await probe(`/assets/${HASHED_WOFF2}`);
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'public, max-age=31536000, immutable', header(r, 'cache-control'));
  });

  await test('a query string does not change asset routing', async () => {
    const r = await probe(`${HASHED_JS}?cb=12345`);
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'public, max-age=31536000, immutable', header(r, 'cache-control'));
  });

  await test('a file asked for again with its ETag is a 304, the cache policy still on it', async () => {
    const first = await probe(HASHED_JS);
    const etag = header(first, 'etag');
    expect(etag !== '', 'the file carries no ETag');
    const again = await probe(HASHED_JS, { 'if-none-match': etag });
    expect(again.status === 304, `status ${again.status}`);
    expect(again.body === '', 'the 304 carries a body');
    expect(header(again, 'cache-control') === 'public, max-age=31536000, immutable', header(again, 'cache-control'));
  });

  await test('a missing /assets/ js is a real 404 and never cached', async () => {
    const r = await probe('/assets/missing-AAAAAAAA.js');
    expect(r.status === 404, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/plain'), header(r, 'content-type'));
    expect(header(r, 'cache-control') === 'no-store', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('a missing /assets/ css follows the same rule', async () => {
    const r = await probe('/assets/missing-AAAAAAAA.css');
    expect(r.status === 404, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'no-store', `Cache-Control ${header(r, 'cache-control')}`);
  });

  for (const missing of ['/no-such-image.png', '/no-such.txt', '/wp-login.php', '/.env', '/.well-known/security.txt']) {
    await test(`a missing file outside /assets/ is a real 404 too: ${missing}`, async () => {
      const r = await probe(missing);
      expect(r.status === 404, `status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/plain'), header(r, 'content-type'));
      expect(header(r, 'cache-control') === 'no-store', `Cache-Control ${header(r, 'cache-control')}`);
    });
  }

  await test('favicon.svg revalidates (not hashed, not immutable)', async () => {
    const r = await probe('/favicon.svg');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('robots.txt is a file, not an llms endpoint', async () => {
    const r = await probe('/robots.txt');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/plain'), header(r, 'content-type'));
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('sitemap.xml revalidates', async () => {
    const r = await probe('/sitemap.xml');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
  });

  await test('manifest.json revalidates', async () => {
    const r = await probe('/manifest.json');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
  });

  section('4. Markdown negotiation — the same URL, a second representation');

  await testIf(WITH_TEXT.length > 0, 'no page beside the home page ships an llms text', 'Accept: text/markdown turns a page into its llms text', async () => {
    for (const route of WITH_TEXT) {
      const r = await probe(route, { accept: 'text/markdown' });
      expect(r.status === 200, `${route}: status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/markdown'), `${route}: ${header(r, 'content-type')}`);
    }
  });

  await testIf(hasText('/'), 'the home page ships no llms text', 'the home page has its markdown too', async () => {
    const r = await probe('/', { accept: 'text/markdown' });
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/markdown'), header(r, 'content-type'));
  });

  await testIf(WITH_TEXT.length > 0, 'no page beside the home page ships an llms text', 'the markdown representation negotiates locale too', async () => {
    for (const route of WITH_TEXT) {
      const r = await probe(route, { accept: 'text/markdown', cookie: `preferred_locale=${OTHER}` });
      expect(header(r, 'content-type').startsWith('text/markdown'), `${route}: ${header(r, 'content-type')}`);
      expect(header(r, 'content-language') === OTHER, `${route}: Content-Language ${header(r, 'content-language')}`);
    }
  });

  await test('Accept: text/html keeps the page HTML', async () => {
    const r = await probe(WITH_TEXT[0] ?? PAGE, { accept: 'text/html' });
    expect(header(r, 'content-type').startsWith('text/html'), header(r, 'content-type'));
  });

  await test('Accept: */* means no preference — HTML stays primary', async () => {
    const r = await probe(WITH_TEXT[0] ?? PAGE, { accept: '*/*' });
    expect(header(r, 'content-type').startsWith('text/html'), header(r, 'content-type'));
  });

  await testIf(WITHOUT_TEXT.length > 0, 'every page ships an llms text', 'a route without llms/ falls through to HTML instead of 406', async () => {
    for (const route of WITHOUT_TEXT) {
      const r = await probe(route, { accept: 'text/markdown' });
      expect(r.status === 200, `${route}: status ${r.status}`);
      expect(header(r, 'content-type').startsWith('text/html'), `${route}: ${header(r, 'content-type')}`);
    }
  });

  section('5. The document — variant chain');

  await test('a real route resolves its variant', async () => {
    const r = await probe(PAGE);
    expect(r.status === 200, `status ${r.status}`);
    expect(langOf(r) === DEFAULT, `the document is in ${langOf(r)}`);
  });

  await testIf(SUBPAGES.length > 0, ONE_PAGE, 'a trailing slash is the same page', async () => {
    for (const page of SUBPAGES) {
      const plain = await probe(page);
      const r = await probe(`${page}/`);
      expect(r.status === 200, `${page}/: status ${r.status}`);
      expect(documentSha(r) === documentSha(plain), `${page}/: not the document of ${page}`);
    }
  });

  await testIf(SUBPAGES.length > 0, ONE_PAGE, 'the full matrix resolves: the other theme and the other language on every subpage', async () => {
    for (const page of SUBPAGES) {
      const r = await probe(page, { cookie: `preferred_theme=${DARK}; preferred_locale=${OTHER}` });
      expect(themeOf(r) === DARK, `${page}: the theme is lost: the document is in the ${themeOf(r)} theme`);
      expect(langOf(r) === OTHER, `${page}: the locale is lost: the document is in ${langOf(r)}`);
      expect(header(r, 'content-language') === OTHER, `${page}: Content-Language ${header(r, 'content-language')}`);
    }
  });

  // What a document has its page fetch before any script has run: the code of
  // the page and its style sheets. The not-found document is no page of the
  // router, so it names only what every document of the site does.
  const named = (r, rel) => tags(r, 'link').filter((link) => link.rel === rel).map((link) => link.href);
  const shell = await probe(NOWHERE);
  const own = (r, rel) => named(r, rel).filter((file) => !named(shell, rel).includes(file));

  await test('each page names the code of its own, and that of its text in each language', async () => {
    for (const route of ROUTES) {
      const bodies = new Set();
      for (const locale of SITE.locales) {
        const code = own(await probe(`${route}?locale=${locale}`), 'modulepreload');
        expect(code.length > 0, `${route} in ${locale}: no script beside those of every document`);
        bodies.add(code.join(' '));
      }
      // A page written in MDX has a file for each language it is written in.
      const written = SITE.locales.filter((locale) => existsSync(path.join(PAGES.get(route), locale === DEFAULT ? 'index.mdx' : `index.${locale}.mdx`)));
      expect(written.length < 2 || bodies.size === written.length, `${route}: ${bodies.size} set(s) of scripts for a text in ${written.join(', ')}`);
    }
  });

  const sheets = assetNames.filter((name) => name.endsWith('.css') && !named(shell, 'stylesheet').includes(`/assets/${name}`));
  await testIf(sheets.length > 0, 'one style sheet serves every page', 'the pages name the style sheets of their own', async () => {
    let count = 0;
    for (const route of ROUTES) count += own(await probe(route), 'stylesheet').length;
    expect(count > 0, `no page names one, and the build has ${sheets.length}`);
  });

  await testIf(FONTS.length > 0, 'the prerender names no font', 'every document names the fonts of the prerender, as its style sheet asks for them', async () => {
    const sheet = (await probe(named(shell, 'stylesheet')[0])).body;
    for (const page of [...ROUTES, NOWHERE]) {
      for (const cookie of ['', `preferred_theme=${DARK}; preferred_locale=${OTHER}`]) {
        const r = await probe(page, { cookie });
        const links = [...r.body.matchAll(/<link rel="preload" as="font"[^>]*>/g)].map((link) => link[0]);
        const files = links.map((link) => attributes(link).href);
        const names = files.map((file) => file.replace(/^\/assets\//, '').replace(/-[\w-]{8}\.woff2$/, ''));
        expect(names.join(' ') === FONTS.join(' '), `${page}: ${names.join(', ') || 'none'}`);
        for (const [at, file] of files.entries()) {
          expect(/\scrossorigin[\s>]/.test(links[at]), `${page}: ${file} would be fetched twice: the link is not crossorigin`);
          expect(sheet.includes(file), `${page}: no @font-face asks for ${file}`);
        }
      }
    }
  });

  await test('every script, style sheet and font a document names is served as one', async () => {
    const files = new Map();
    for (const page of [...ROUTES, NOWHERE]) {
      for (const locale of SITE.locales) {
        const r = await probe(`${page}?locale=${locale}`);
        for (const file of named(r, 'modulepreload')) files.set(file, 'javascript');
        for (const file of named(r, 'stylesheet')) files.set(file, 'text/css');
        // React preloads an image of the page the same way: only the fonts are asked here.
        for (const link of tags(r, 'link')) if (link.rel === 'preload' && link.as === 'font') files.set(link.href, 'font/woff2');
      }
    }
    for (const [file, type] of files) {
      const r = await probe(file);
      expect(r.status === 200 && header(r, 'content-type').includes(type), `${file}: ${r.status}, ${header(r, 'content-type')}`);
    }
  });

  // A document is sent with a nonce of its own (lib/csp.js): the policy names
  // it, and so does every tag the build marked for it. The policy is the one
  // every site has, with the sources this site adds.
  const POLICY = contentSecurityPolicy(SITE.contentSecurityPolicy, loadEnv('production', ROOT, 'VITE_'));
  const nonceOf = (r) => header(r, 'content-security-policy').match(/'nonce-([^']+)'/)?.[1] ?? '';

  await test('every document is sent with the policy of the site and a nonce of its own', async () => {
    for (const page of [...ROUTES, NOWHERE]) {
      for (const cookie of ['', `preferred_theme=${DARK}; preferred_locale=${OTHER}`]) {
        const r = await probe(page, { cookie });
        const nonce = nonceOf(r);
        expect(nonce.length >= 16 && nonce !== NONCE_PLACEHOLDER, `${page}: the policy names no nonce of its own`);
        expect(header(r, 'content-security-policy') === POLICY.replace(NONCE_SOURCE, `'nonce-${nonce}'`), `${page}: ${header(r, 'content-security-policy')}`);
        expect(header(r, 'permissions-policy') === PERMISSIONS_POLICY, `${page}: Permissions-Policy ${header(r, 'permissions-policy')}`);
      }
    }
  });

  await test('every script and style sheet a document names carries the nonce of its answer', async () => {
    for (const page of [...ROUTES, NOWHERE]) {
      for (const locale of SITE.locales) {
        const r = await probe(`${page}?locale=${locale}`);
        const nonce = nonceOf(r);
        const marked = [
          ...tags(r, 'script').filter((script) => script.src),
          ...tags(r, 'link').filter((link) => ['modulepreload', 'stylesheet'].includes(link.rel)),
          // Vite reads the nonce from here for a tag it adds in the browser.
          ...tags(r, 'meta').filter((meta) => meta.property === 'csp-nonce'),
        ];
        expect(marked.some((tag) => tag.property === 'csp-nonce'), `${page} in ${locale}: no tag gives Vite the nonce`);
        const unmarked = marked.filter((tag) => tag.nonce !== nonce).map((tag) => tag.src ?? tag.href ?? tag.property);
        expect(unmarked.length === 0, `${page} in ${locale}: ${unmarked.length} without the nonce, ${unmarked[0]}`);
        expect(!r.body.includes(NONCE_PLACEHOLDER), `${page} in ${locale}: the placeholder of the nonce is left in it`);
      }
    }
  });

  await test('the next answer of a document has another nonce', async () => {
    const answers = await Promise.all([PAGE, PAGE, PAGE].map((page) => probe(page)));
    const nonces = new Set(answers.map(nonceOf));
    expect(nonces.size === 3, `${nonces.size} nonce(s) in three answers`);
  });

  section('6. Not found — a 404 for everyone, the app\'s not-found document for a person');

  await test('an unknown route is a 404 with the not-found document, never stored', async () => {
    const r = await probe(NOWHERE);
    expect(r.status === 404, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/html'), header(r, 'content-type'));
    expect(header(r, 'cache-control') === 'no-store', `Cache-Control ${header(r, 'cache-control')}`);
    expect(header(r, 'vary') === 'Accept, Cookie', `Vary ${header(r, 'vary')}`);
    expect(r.body.includes('id="root"'), 'document has no root element');
    expect(r.body.includes('error-page-section'), 'not the not-found document');
    expect(/<meta[^>]*name="robots"[^>]*content="noindex/.test(r.body.replace(/\s+/g, ' ')), 'the document does not ask to stay out of indexes');
  });

  await test('the not-found document is a page of the site: it stands inside the layout', async () => {
    const r = await probe(NOWHERE);
    expect(/<header\b/.test(r.body), 'no header');
    expect(r.body.includes('id="main-content"'), 'no content region');
    expect(/<footer\b/.test(r.body), 'no footer');
  });

  await test('the not-found document names no address of its own', async () => {
    const r = await probe(NOWHERE);
    const head = r.body.replace(/\s+/g, ' ');
    expect(!/rel="canonical"/.test(head), 'a canonical link');
    expect(!/hreflang=/.test(head), 'an hreflang link');
    expect(!/property="og:url"/.test(head), 'an og:url');
  });

  await test(`the not-found document is in ${DEFAULT} and ${LIGHT} by default, and says so`, async () => {
    const r = await probe(NOWHERE);
    expect(langOf(r) === DEFAULT, `the document is in ${langOf(r)}`);
    expect(themeOf(r) === LIGHT, `the document is in the ${themeOf(r)} theme`);
    expect(header(r, 'content-language') === DEFAULT, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('the not-found document follows the locale cookie, header and document alike', async () => {
    const r = await probe(NOWHERE, { cookie: `preferred_locale=${OTHER}` });
    expect(r.status === 404, `status ${r.status}`);
    expect(langOf(r) === OTHER, `the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === OTHER, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('?locale= reaches the not-found document', async () => {
    const r = await probe(`${NOWHERE}?locale=${OTHER}`);
    expect(langOf(r) === OTHER, `the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === OTHER, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('the not-found document follows the theme cookie', async () => {
    const r = await probe(NOWHERE, { cookie: `preferred_theme=${DARK}; preferred_locale=${OTHER}` });
    expect(themeOf(r) === DARK, `the theme is lost: the document is in the ${themeOf(r)} theme`);
    expect(langOf(r) === OTHER, `the locale is lost: the document is in ${langOf(r)}`);
  });

  await test('a miss beneath a page, a nested path and a trailing slash are 404s as well', async () => {
    for (const asked of [...SUBPAGES.map((page) => `${page}${NOWHERE}`), '/a/b/c', `${NOWHERE}/`]) {
      const r = await probe(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
      expect(r.body.includes('error-page-section'), `${asked}: not the not-found document`);
    }
  });

  await test('a client that asks for markdown gets the plain 404', async () => {
    const r = await probe(NOWHERE, { accept: 'text/markdown' });
    expect(r.status === 404, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/plain'), header(r, 'content-type'));
  });

  await test('the address the not-found document was rendered from is a 404 itself', async () => {
    const r = await probe(NOT_FOUND_ROUTE);
    expect(r.status === 404, `status ${r.status}`);
    expect(r.body.includes('error-page-section'), 'not the not-found document');
  });

  await test('no miss carries the home document', async () => {
    const home = await probe('/');
    for (const asked of [NOWHERE, `${UNDER}${NOWHERE}`, '/no-such.html', '/no-such-image.png', '/.env']) {
      const r = await probe(asked);
      expect(documentSha(r) !== documentSha(home), `${asked}: the home document`);
    }
  });

  section('7. What a search engine is told — the document, the site map and the worker agree');

  // The address of a page in a language, as the site writes it everywhere:
  // the bare address is the default language's, and another language stands
  // behind ?locale=, the lever the worker reads.
  const addressOf = (route, locale) => `${ORIGIN}${route}${locale === SITE.defaultLocale ? '' : `?locale=${locale}`}`;
  // The order the languages are listed in, wherever the site lists them: the
  // default one first, then the others, and x-default after them. The
  // application writes the list into a document and the build tools write it
  // into the site map, each from its own reading of the site.
  const LISTED = [SITE.defaultLocale, ...SITE.locales.filter((locale) => locale !== SITE.defaultLocale), 'x-default'].join(', ');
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
  // does, and the site map leaves it out. Read from the document the bare
  // address serves.
  const staysOut = (r) => tags(r, 'meta').some((meta) => meta.name === 'robots' && /\bnoindex\b/.test(meta.content ?? ''));
  const UNINDEXED = [];
  for (const route of ROUTES) if (staysOut(await probe(route))) UNINDEXED.push(route);

  await test('each page names its own address in each language, and the worker serves that language there', async () => {
    for (const route of ROUTES.filter((route) => !UNINDEXED.includes(route))) {
      for (const locale of SITE.locales) {
        const own = addressOf(route, locale);
        const at = `${route} in ${locale}`;
        const r = await probe(own.slice(ORIGIN.length));
        expect(r.status === 200 && langOf(r) === locale, `${at}: ${own} answers ${r.status}, a document in ${langOf(r)}`);
        const links = tags(r, 'link');
        const canonical = links.filter((link) => link.rel === 'canonical').map((link) => link.href);
        expect(canonical.length === 1 && canonical[0] === own, `${at}: canonical ${canonical.join(', ') || 'none'}, not ${own}`);
        const alternates = links.filter((link) => link.rel === 'alternate' && link.hreflang);
        expect(alternates.length === SITE.locales.length + 1, `${at}: ${alternates.length} alternates for ${SITE.locales.length} languages and x-default`);
        const order = alternates.map((link) => link.hreflang).join(', ');
        expect(order === LISTED, `${at}: the alternates stand as ${order}, not as ${LISTED}`);
        for (const other of SITE.locales) {
          const named = alternates.find((link) => link.hreflang === other)?.href;
          expect(named === addressOf(route, other), `${at}: the alternate of ${other} is ${named}`);
        }
        const fallback = alternates.find((link) => link.hreflang === 'x-default')?.href;
        expect(fallback === addressOf(route, SITE.defaultLocale), `${at}: x-default is ${fallback}`);
        const shared = tags(r, 'meta').find((meta) => meta.property === 'og:url')?.content;
        expect(shared === own, `${at}: og:url is ${shared}`);
      }
    }
  });

  await testIf(UNINDEXED.length > 0, 'no page asks to stay out of indexes', 'a page that asks to stay out of indexes does so in each language, names no address of its own, and the site map leaves it out', async () => {
    for (const route of UNINDEXED) {
      expect(SITE.unlistedRoutes.includes(route), `${route}: asks to stay out of indexes, and site.json does not leave it out of the site map`);
      for (const locale of SITE.locales) {
        const own = addressOf(route, locale);
        const at = `${route} in ${locale}`;
        const r = await probe(own.slice(ORIGIN.length));
        expect(r.status === 200 && langOf(r) === locale, `${at}: ${own} answers ${r.status}, a document in ${langOf(r)}`);
        expect(staysOut(r), `${at}: the document does not ask to stay out of indexes`);
        const head = r.body.replace(/\s+/g, ' ');
        expect(!/rel="canonical"/.test(head), `${at}: a canonical link`);
        expect(!/hreflang=/.test(head), `${at}: an hreflang link`);
        expect(!/property="og:url"/.test(head), `${at}: an og:url`);
      }
    }
  });

  await test('the site map lists every page once, with the alternates the page names', async () => {
    const r = await probe('/sitemap.xml');
    const entries = [...r.body.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((entry) => ({
      address: entry[1].match(/<loc>([^<]*)<\/loc>/)?.[1],
      alternates: Object.fromEntries(
        [...entry[1].matchAll(/<xhtml:link\b([^>]*)>/g)].map((link) => [attributes(link[1]).hreflang, attributes(link[1]).href])
      ),
    }));
    const listed = ROUTES.filter((route) => !SITE.unlistedRoutes.includes(route));
    expect(entries.length === listed.length, `${entries.length} entries for ${listed.length} pages`);
    for (const route of listed) {
      const own = entries.filter((entry) => entry.address === addressOf(route, SITE.defaultLocale));
      expect(own.length === 1, `${route}: ${own.length} entries`);
      const { alternates } = own[0];
      expect(Object.keys(alternates).length === SITE.locales.length + 1, `${route}: ${Object.keys(alternates).length} alternates`);
      const order = Object.keys(alternates).join(', ');
      expect(order === LISTED, `${route}: the alternates stand as ${order}, not as ${LISTED}`);
      for (const locale of SITE.locales) {
        expect(alternates[locale] === addressOf(route, locale), `${route}: the alternate of ${locale} is ${alternates[locale]}`);
      }
      expect(alternates['x-default'] === addressOf(route, SITE.defaultLocale), `${route}: x-default is ${alternates['x-default']}`);
    }
  });

  await test('the site map dates a page as the page dates itself, and no other page', async () => {
    const map = await probe('/sitemap.xml');
    const entries = [...map.body.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((entry) => entry[1]);
    for (const route of ROUTES.filter((listed) => !SITE.unlistedRoutes.includes(listed))) {
      const page = await probe(route);
      const said = structuredData(page).map((data) => data?.dateModified).find(Boolean) ?? 'no date';
      const entry = entries.find((text) => text.includes(`<loc>${addressOf(route, SITE.defaultLocale)}</loc>`));
      const listed = entry?.match(/<lastmod>([^<]*)<\/lastmod>/)?.[1] ?? 'no date';
      expect(listed === said, `${route}: the site map says ${listed}, the page ${said}`);
    }
  });

  // A page that others say they are part of (isPartOf) is a list of them, as
  // the blog is of its posts: it changes when one of them does.
  const nodes = [];
  for (const route of ROUTES) nodes.push(...structuredData(await probe(route)).filter((node) => node !== null));
  const partsOf = (list) => nodes.filter((node) => node.isPartOf?.['@id'] === list['@id'] && node.dateModified);
  const lists = nodes.filter((node) => partsOf(node).length > 0);

  await testIf(lists.length > 0, 'no page lists others', 'a page that lists others carries the date of the newest', async () => {
    for (const list of lists) {
      const newest = Math.max(...partsOf(list).map((part) => Date.parse(part.dateModified)));
      expect(Date.parse(list.dateModified) === newest, `${list['@id']}: ${list.dateModified ?? 'no date'}, its newest part is of ${new Date(newest).toISOString()}`);
    }
  });

  await test('robots.txt names the site map at the address of the site', async () => {
    const r = await probe('/robots.txt');
    expect(r.body.split('\n').includes(`Sitemap: ${ORIGIN}/sitemap.xml`), `no line says Sitemap: ${ORIGIN}/sitemap.xml`);
  });

  await test('the structured data a page carries reads as JSON, and the site carries some', async () => {
    let blocks = 0;
    for (const route of ROUTES) {
      for (const data of structuredData(await probe(route))) {
        expect(data !== null && typeof data === 'object' && '@context' in data && '@type' in data, `${route}: a block that is not structured data`);
        blocks += 1;
      }
    }
    expect(blocks > 0, 'no page carries structured data');
  });

  section('8. A build that is not whole — what the worker answers where a file is missing');

  const { default: worker } = await import(pathToFileURL(path.join(DIST, '_worker.js')).href);
  const TYPES = { '.html': 'text/html', '.txt': 'text/plain', '.js': 'text/javascript' };
  // Ask the worker over a store of the files given, each holding its own path
  // as its text. One the store does not hold is a 404 there.
  const askOver = async (files, pathname, headers = {}) => {
    const fetch = async (asked) => {
      const file = new URL(asked.url ?? asked).pathname;
      if (!files.includes(file)) return new Response('', { status: 404 });
      return new Response(file, { headers: { 'Content-Type': TYPES[path.extname(file)] } });
    };
    const res = await worker.fetch(new Request(ORIGIN + pathname, { headers }), { ASSETS: { fetch } });
    return { status: res.status, headers: res.headers, body: await res.text() };
  };
  const BOTH = { cookie: `preferred_theme=${DARK}; preferred_locale=${OTHER}` };

  await test('a page without its llms text in a language gives the default one, and says which it is', async () => {
    const text = `${UNDER}/llms/${DEFAULT}.txt`;
    const r = await askOver([text], `${UNDER}/llms.txt?locale=${OTHER}`);
    expect(r.status === 200 && r.body === text, `${r.status}, ${r.body}`);
    expect(header(r, 'content-language') === DEFAULT, `Content-Language ${header(r, 'content-language')}`);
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
    const inLanguage = `${UNDER}/index.${OTHER}.html`;
    const r = await askOver([inLanguage, `${UNDER}/index.${DARK}.html`, `${UNDER}/index.html`], PAGE, BOTH);
    expect(r.status === 200 && r.body === inLanguage, `${r.status}, ${r.body}`);
    expect(header(r, 'content-language') === OTHER, `Content-Language ${header(r, 'content-language')}`);
  });

  await test('a page without a document in a language gives the default one, and says which it is', async () => {
    const inTheme = `${UNDER}/index.${DARK}.html`;
    const bare = `${UNDER}/index.html`;
    for (const [held, served] of [[[inTheme, bare], inTheme], [[bare], bare]]) {
      const r = await askOver(held, PAGE, BOTH);
      expect(r.status === 200 && r.body === served, `${r.status}, ${r.body}, not ${served}`);
      expect(header(r, 'content-language') === DEFAULT, `${served}: Content-Language ${header(r, 'content-language')}`);
    }
  });

  await test('a page without any document is a 404: the not-found document, or the plain answer without one', async () => {
    const document = `${NOT_FOUND_ROUTE}/index.html`;
    const r = await askOver([document], PAGE);
    expect(r.status === 404 && r.body === document, `${r.status}, ${r.body}`);
    const plain = await askOver([], PAGE);
    expect(plain.status === 404 && plain.body === 'Not Found\n', `${plain.status}, ${JSON.stringify(plain.body)}`);
  });
}

// ── Entry ────────────────────────────────────────────────────────────────────

if (EXTERNAL) {
  log(`using the already-running server at ${BASE}`);
} else {
  log(`starting wrangler pages dev on :${PORT} …`);
  await startServer();
}

log(`languages ${SITE.locales.join(', ')}, themes ${LIGHT} and ${DARK}, ${ROUTES.length} pages, ${WITH_TEXT.length} of them beside the home page with an llms text. The page of the single examples: ${PAGE}`);
try {
  await run();
} finally {
  stopServer();
}

console.log(`\n[test-worker] ${pass} passed, ${fail} failed${untried === 0 ? '' : `, ${untried} not tried`}`);
process.exit(fail === 0 ? 0 : 1);

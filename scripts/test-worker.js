#!/usr/bin/env node
/*
 * Copyright (C) 2026 Rıza Emre ARAS <r.emrearas@proton.me>
 *
 * This file is part of emrearas.com.
 *
 * emrearas.com is free software: you can redistribute it and/or modify it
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
 * a page's address redirects to the page.
 *
 * A last section holds what a search engine is told: the address a document
 * names for itself, the site map and what the worker serves at that address
 * agree, and both list the languages in one order, the default one first.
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
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { buildRouteList } from './lib/route-sources.js';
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
const ROUTES = buildRouteList(path.join(ROOT, 'src/router/index.tsx'), path.join(ROOT, 'src'));
// What the site says of itself, from the files the build reads it from: its
// address and its default language (src/local/site.json), the languages it
// is served in (the language module's languages.json), and the routes the
// prerender leaves out of the site map (its own config.yaml).
const SITE = readSite(ROOT);
const ORIGIN = SITE.url.replace(/\/$/, '');
const UNLISTED = yaml.load(readFileSync(path.join(__dirname, 'utils/prerender-utility/config.yaml'), 'utf8')).exclude_from_sitemap ?? [];

if (!HASHED_JS || !HASHED_CSS || !HASHED_WOFF2) {
  console.error('[test-worker] could not locate hashed js/css/woff2 fixtures in dist/');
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

// The language and the theme a document says it is in: the attributes of its
// <html> tag, where the build writes them. They are not looked for in the
// whole document: a page names its other languages in its head
// (hreflang="en"), so the text lang="en" stands in the Turkish document too.
const htmlTag = (r) => r.body.match(/<html\b[^>]*>/)?.[0] ?? '';
const langOf = (r) => htmlTag(r).match(/\slang="([^"]*)"/)?.[1] ?? 'no language';
const themeOf = (r) => htmlTag(r).match(/\sdata-carbon-theme="([^"]*)"/)?.[1] ?? 'no';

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

const section = (title) => console.log(`\n── ${title} ${'─'.repeat(Math.max(1, 66 - title.length))}`);

// ── The suite ────────────────────────────────────────────────────────────────

async function run() {
  section('0. Negotiation — locale (query → cookie → default), theme (cookie)');

  await test('default document is Turkish, white, no-cache, Vary set', async () => {
    const r = await probe('/');
    expect(r.status === 200, `status ${r.status}`);
    expect(langOf(r) === 'tr', `the document is in ${langOf(r)}`);
    expect(themeOf(r) === 'white', `the document is in the ${themeOf(r)} theme`);
    expect(header(r, 'content-language') === 'tr', `Content-Language ${header(r, 'content-language')}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
    expect(header(r, 'vary') === 'Accept, Cookie', `Vary ${header(r, 'vary')}`);
  });

  await test('?locale=en switches the document', async () => {
    const r = await probe('/?locale=en');
    expect(langOf(r) === 'en', `the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === 'en', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('preferred_locale cookie switches the document', async () => {
    const r = await probe('/', { cookie: 'preferred_locale=en' });
    expect(langOf(r) === 'en', `the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === 'en', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('explicit query outranks the cookie', async () => {
    const r = await probe('/?locale=tr', { cookie: 'preferred_locale=en' });
    expect(langOf(r) === 'tr', `the query did not win: the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === 'tr', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('unknown query locale falls through to the cookie', async () => {
    const r = await probe('/?locale=de', { cookie: 'preferred_locale=en' });
    expect(langOf(r) === 'en', `did not fall to the cookie: the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === 'en', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('unknown query locale without a cookie falls to the default', async () => {
    const r = await probe('/?locale=de');
    expect(langOf(r) === 'tr', `did not fall to the default: the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === 'tr', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('malformed locale cookie falls to the default', async () => {
    const r = await probe('/', { cookie: 'preferred_locale=enx' });
    expect(langOf(r) === 'tr', `the malformed cookie was honored: the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === 'tr', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('preferred_theme=g100 switches the document', async () => {
    const r = await probe('/', { cookie: 'preferred_theme=g100' });
    expect(themeOf(r) === 'g100', `the document is in the ${themeOf(r)} theme`);
  });

  await test('malformed theme cookie falls to the default, not a prefix match', async () => {
    const r = await probe('/', { cookie: 'preferred_theme=g100x' });
    expect(themeOf(r) === 'white', `g100x was prefix-matched: the document is in the ${themeOf(r)} theme`);
  });

  await test('theme and locale combine', async () => {
    const r = await probe('/', { cookie: 'preferred_theme=g100; preferred_locale=en' });
    expect(themeOf(r) === 'g100', `the theme is lost: the document is in the ${themeOf(r)} theme`);
    expect(langOf(r) === 'en', `the locale is lost: the document is in ${langOf(r)}`);
  });

  await test('the theme has no lever in the query', async () => {
    const r = await probe('/?theme=g100');
    expect(themeOf(r) === 'white', `the document is in the ${themeOf(r)} theme`);
  });

  await test('a locale and a theme the site does not have leave a subpage as it is', async () => {
    // The home page hides such a value: the asset store answers a file it does
    // not hold with the home document. A subpage shows it.
    const plain = await probe('/privacy');
    for (const [asked, cookie] of [['/privacy?locale=de', ''], ['/privacy', 'preferred_locale=enx'], ['/privacy', 'preferred_theme=g100x']]) {
      const r = await probe(asked, cookie ? { cookie } : {});
      const what = `${asked} ${cookie}`.trim();
      expect(r.status === 200, `${what}: status ${r.status}`);
      expect(sha(r.body) === sha(plain.body), `${what}: not the document the page serves by default`);
      expect(header(r, 'content-language') === 'tr', `${what}: Content-Language ${header(r, 'content-language')}`);
    }
  });

  section('1. llms endpoints — negotiated markdown, explicit 404 on a miss');

  await test('/llms-full.txt serves markdown with the default locale', async () => {
    const r = await probe('/llms-full.txt');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/markdown'), header(r, 'content-type'));
    expect(header(r, 'content-language') === 'tr', `Content-Language ${header(r, 'content-language')}`);
    expect(header(r, 'cache-control') === 'no-cache', `Cache-Control ${header(r, 'cache-control')}`);
    expect(header(r, 'vary') === 'Accept, Cookie', `Vary ${header(r, 'vary')}`);
  });

  await test('/llms-full.txt?locale=en is a different document', async () => {
    const tr = await probe('/llms-full.txt');
    const en = await probe('/llms-full.txt?locale=en');
    expect(header(en, 'content-language') === 'en', `Content-Language ${header(en, 'content-language')}`);
    expect(sha(tr.body) !== sha(en.body), 'tr and en bodies are identical');
  });

  await test('the locale cookie reaches llms too', async () => {
    const r = await probe('/llms-full.txt', { cookie: 'preferred_locale=en' });
    expect(header(r, 'content-language') === 'en', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('unknown ?locale on llms falls to the default', async () => {
    const r = await probe('/llms-full.txt?locale=de');
    expect(header(r, 'content-language') === 'tr', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('root /llms.txt maps to the home page dump', async () => {
    const r = await probe('/llms.txt');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/markdown'), header(r, 'content-type'));
  });

  await test('/ai/llms.txt serves the agent page dump', async () => {
    const r = await probe('/ai/llms.txt');
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/markdown'), header(r, 'content-type'));
  });

  await test('a route without llms/ answers a real 404, not the shell', async () => {
    const r = await probe('/blog/llms.txt');
    expect(r.status === 404, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/plain'), header(r, 'content-type'));
  });

  await test('an unknown route follows the same 404 rule', async () => {
    const r = await probe('/olmayan/llms.txt');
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

  await test('a page asked for by its file redirects to the page', async () => {
    for (const [asked, page] of [['/privacy/index.html', '/privacy'], ['/privacy.html', '/privacy'], ['/blog/index.html', '/blog']]) {
      const r = await probe(asked);
      expect(r.status === 308, `${asked}: status ${r.status}`);
      expect(header(r, 'location') === page, `${asked}: Location ${header(r, 'location')}`);
    }
  });

  await test('a route in another letter case redirects to the route', async () => {
    const r = await probe('/Privacy');
    expect(r.status === 308, `status ${r.status}`);
    expect(header(r, 'location') === '/privacy', `Location ${header(r, 'location')}`);
  });

  await test('a redirect keeps the query string', async () => {
    const r = await probe('/privacy/index.html?locale=en');
    expect(r.status === 308, `status ${r.status}`);
    expect(header(r, 'location') === '/privacy?locale=en', `Location ${header(r, 'location')}`);
  });

  await test('an .html address with no page behind it is a 404, a variant file by its name included', async () => {
    for (const asked of ['/no-such.html', '/privacy/index.en.html', '/index.g100.html']) {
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

  await test('Accept: text/markdown turns a page into its llms text', async () => {
    const r = await probe('/privacy', { accept: 'text/markdown' });
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/markdown'), header(r, 'content-type'));
  });

  await test('the home page has its markdown too', async () => {
    const r = await probe('/', { accept: 'text/markdown' });
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/markdown'), header(r, 'content-type'));
  });

  await test('the markdown representation negotiates locale too', async () => {
    const r = await probe('/privacy', { accept: 'text/markdown', cookie: 'preferred_locale=en' });
    expect(header(r, 'content-type').startsWith('text/markdown'), header(r, 'content-type'));
    expect(header(r, 'content-language') === 'en', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('Accept: text/html keeps the page HTML', async () => {
    const r = await probe('/privacy', { accept: 'text/html' });
    expect(header(r, 'content-type').startsWith('text/html'), header(r, 'content-type'));
  });

  await test('Accept: */* means no preference — HTML stays primary', async () => {
    const r = await probe('/privacy', { accept: '*/*' });
    expect(header(r, 'content-type').startsWith('text/html'), header(r, 'content-type'));
  });

  await test('a route without llms/ falls through to HTML instead of 406', async () => {
    const r = await probe('/blog', { accept: 'text/markdown' });
    expect(r.status === 200, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/html'), header(r, 'content-type'));
  });

  section('5. The document — variant chain');

  await test('a real route resolves its variant', async () => {
    const r = await probe('/blog');
    expect(r.status === 200, `status ${r.status}`);
    expect(langOf(r) === 'tr', `the document is in ${langOf(r)}`);
  });

  await test('a trailing slash is the same page', async () => {
    const r = await probe('/blog/');
    expect(r.status === 200, `status ${r.status}`);
    expect(/<title>Blog/.test(r.body), 'did not serve the Blog document');
  });

  await test('the full matrix resolves: g100 + en on a subpage', async () => {
    const r = await probe('/privacy', { cookie: 'preferred_theme=g100; preferred_locale=en' });
    expect(themeOf(r) === 'g100', `the theme is lost: the document is in the ${themeOf(r)} theme`);
    expect(langOf(r) === 'en', `the locale is lost: the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === 'en', `Content-Language ${header(r, 'content-language')}`);
  });

  section('6. Not found — a 404 for everyone, the app\'s not-found document for a person');

  await test('an unknown route is a 404 with the not-found document, never stored', async () => {
    const r = await probe('/tamamen-olmayan-bir-sayfa');
    expect(r.status === 404, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/html'), header(r, 'content-type'));
    expect(header(r, 'cache-control') === 'no-store', `Cache-Control ${header(r, 'cache-control')}`);
    expect(header(r, 'vary') === 'Accept, Cookie', `Vary ${header(r, 'vary')}`);
    expect(r.body.includes('id="root"'), 'document has no root element');
    expect(r.body.includes('error-page-section'), 'not the not-found document');
    expect(/<meta[^>]*name="robots"[^>]*content="noindex/.test(r.body.replace(/\s+/g, ' ')), 'the document does not ask to stay out of indexes');
  });

  await test('the not-found document is a page of the site: it stands inside the layout', async () => {
    const r = await probe('/tamamen-olmayan-bir-sayfa');
    expect(/<header\b/.test(r.body), 'no header');
    expect(r.body.includes('id="main-content"'), 'no content region');
    expect(/<footer\b/.test(r.body), 'no footer');
  });

  await test('the not-found document names no address of its own', async () => {
    const r = await probe('/tamamen-olmayan-bir-sayfa');
    const head = r.body.replace(/\s+/g, ' ');
    expect(!/rel="canonical"/.test(head), 'a canonical link');
    expect(!/hreflang=/.test(head), 'an hreflang link');
    expect(!/property="og:url"/.test(head), 'an og:url');
  });

  await test('the not-found document is Turkish and white by default, and says so', async () => {
    const r = await probe('/tamamen-olmayan-bir-sayfa');
    expect(langOf(r) === 'tr', `the document is in ${langOf(r)}`);
    expect(themeOf(r) === 'white', `the document is in the ${themeOf(r)} theme`);
    expect(header(r, 'content-language') === 'tr', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('the not-found document follows the locale cookie, header and document alike', async () => {
    const r = await probe('/tamamen-olmayan-bir-sayfa', { cookie: 'preferred_locale=en' });
    expect(r.status === 404, `status ${r.status}`);
    expect(langOf(r) === 'en', `the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === 'en', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('?locale= reaches the not-found document', async () => {
    const r = await probe('/tamamen-olmayan-bir-sayfa?locale=en');
    expect(langOf(r) === 'en', `the document is in ${langOf(r)}`);
    expect(header(r, 'content-language') === 'en', `Content-Language ${header(r, 'content-language')}`);
  });

  await test('the not-found document follows the theme cookie', async () => {
    const r = await probe('/tamamen-olmayan-bir-sayfa', { cookie: 'preferred_theme=g100; preferred_locale=en' });
    expect(themeOf(r) === 'g100', `the theme is lost: the document is in the ${themeOf(r)} theme`);
    expect(langOf(r) === 'en', `the locale is lost: the document is in ${langOf(r)}`);
  });

  await test('an unknown post, a nested path and a trailing slash are 404s as well', async () => {
    for (const asked of ['/blog/olmayan-yazi', '/a/b/c', '/tamamen-olmayan-bir-sayfa/']) {
      const r = await probe(asked);
      expect(r.status === 404, `${asked}: status ${r.status}`);
      expect(r.body.includes('error-page-section'), `${asked}: not the not-found document`);
    }
  });

  await test('a client that asks for markdown gets the plain 404', async () => {
    const r = await probe('/tamamen-olmayan-bir-sayfa', { accept: 'text/markdown' });
    expect(r.status === 404, `status ${r.status}`);
    expect(header(r, 'content-type').startsWith('text/plain'), header(r, 'content-type'));
  });

  await test('the address the not-found document was rendered from is a 404 itself', async () => {
    const r = await probe('/not-found');
    expect(r.status === 404, `status ${r.status}`);
    expect(r.body.includes('error-page-section'), 'not the not-found document');
  });

  await test('no miss carries the home document', async () => {
    const home = await probe('/');
    for (const asked of ['/tamamen-olmayan-bir-sayfa', '/blog/olmayan-yazi', '/no-such.html', '/no-such-image.png', '/.env']) {
      const r = await probe(asked);
      expect(sha(r.body) !== sha(home.body), `${asked}: the home document`);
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
  // The attributes a tag is written with.
  const attributes = (text) => Object.fromEntries([...text.matchAll(/([\w:-]+)="([^"]*)"/g)].map((held) => [held[1], held[2]]));
  // The tags of a kind in a document, each as its attributes.
  const tags = (r, name) => [...r.body.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map((tag) => attributes(tag[1]));

  await test('each page names its own address in each language, and the worker serves that language there', async () => {
    for (const route of ROUTES) {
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

  await test('the site map lists every page once, with the alternates the page names', async () => {
    const r = await probe('/sitemap.xml');
    const entries = [...r.body.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((entry) => ({
      address: entry[1].match(/<loc>([^<]*)<\/loc>/)?.[1],
      alternates: Object.fromEntries(
        [...entry[1].matchAll(/<xhtml:link\b([^>]*)>/g)].map((link) => [attributes(link[1]).hreflang, attributes(link[1]).href])
      ),
    }));
    const listed = ROUTES.filter((route) => !UNLISTED.includes(route));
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

  await test('robots.txt names the site map at the address of the site', async () => {
    const r = await probe('/robots.txt');
    expect(r.body.split('\n').includes(`Sitemap: ${ORIGIN}/sitemap.xml`), `no line says Sitemap: ${ORIGIN}/sitemap.xml`);
  });

  await test('the structured data a page carries reads as JSON, and the site carries some', async () => {
    let blocks = 0;
    for (const route of ROUTES) {
      const r = await probe(route);
      for (const block of r.body.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
        let data = null;
        try {
          data = JSON.parse(block[1]);
        } catch {
          // said below
        }
        expect(data !== null && typeof data === 'object' && '@context' in data && '@type' in data, `${route}: a block that is not structured data`);
        blocks += 1;
      }
    }
    expect(blocks > 0, 'no page carries structured data');
  });
}

// ── Entry ────────────────────────────────────────────────────────────────────

if (EXTERNAL) {
  log(`using the already-running server at ${BASE}`);
} else {
  log(`starting wrangler pages dev on :${PORT} …`);
  await startServer();
}

try {
  await run();
} finally {
  stopServer();
}

console.log(`\n[test-worker] ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);

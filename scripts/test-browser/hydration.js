// noinspection JSUnresolvedReference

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
 * The ground the browser suite stands on: the pages of the site, the watch
 * that follows what goes wrong while a page takes its document over
 * (hydration), and the walk along the links a page draws.
 *
 * The documents are React's server render, written at build time. In the
 * browser the application adopts each as it stands. When it cannot, React
 * throws the served part away and draws it again, and a visitor sees the page
 * replaced under their eyes. The suite opens every page and follows five
 * things, none of which knows what a page holds:
 *
 *   the console      every error the page writes or throws
 *   the boundaries   the parts (Suspense boundaries) the document was served
 *                    with, and whether React still holds each of them once
 *                    the page has gone quiet
 *   the document     the language and the theme the served document says it
 *                    is in (two of the attributes the build writes on its
 *                    <html> tag), against the language of the address and
 *                    the theme of the visitor: a walk that is served the
 *                    default document every time opens that one alone and
 *                    finds no fault in the others
 *   the address      whether the address was answered where it was asked
 *                    (a page that is sent on is opened somewhere else, and
 *                    a walk that follows would not say so), and where the
 *                    tab stands once the page has gone quiet
 *   the cookie       the one a language was once kept in, which a page
 *                    leaves as the visitor brought it: a page's language is
 *                    its address, and nothing is written down about it
 *
 * The matrix: what can go wrong, and where it shows in a production build.
 * Measured kind by kind with React 19.2, each produced once in a page.
 *
 *   what goes wrong                                     the console       the boundaries
 *   ────────────────────────────────────────────────────────────────────────────────────
 *   the page draws a text its document does not hold    React error 418   drawn again
 *     (a server/browser branch, a random or timed
 *     value, a date in the reader's zone or language)
 *   markup the browser cannot hold as written           React error 418   drawn again
 *     (a <div> inside a <p>)
 *   a component throws while its document is taken      React error 422   drawn again
 *     over
 *   an update reaches a part before its code arrives    silent            drawn again
 *   the page's own code throws once it runs             the error         held
 *   the code of the page is not in the build            the error         drawn again
 *   the page draws an attribute its document holds      silent            held
 *     another value of
 *
 * The last row shows nowhere in a production build: React leaves the served
 * attribute as it is, and says so only in its development build, as a line
 * on the console. So the suite is run on two builds of the site: the one that
 * is deployed, and one that carries React's development build
 * (NODE_ENV=development npm run prod), where that line is one of the errors
 * the watch follows. React has three more codes for a document it gives up on
 * (419, 423, 424). They were not produced here, and are named the same way
 * when they are thrown.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base } from '@playwright/test';
import { buildRouteList } from '../lib/route-sources.js';
import { addressIn, readSite } from '../lib/site.js';

export { expect } from '@playwright/test';

// ── The pages ────────────────────────────────────────────────────────────────
// Read from where the build reads them: a page or a language the site gains
// is walked without a change here.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const site = readSite(ROOT);

export const ROUTES = buildRouteList(path.join(ROOT, 'src/router/index.tsx'), path.join(ROOT, 'src'));
// An address no page stands behind, beneath every page. The site answers each
// of them with the not-found document, which is written once, from an address
// of its own: what the page draws from the address it is opened at (the mark
// on a menu, a link) has to agree with that document wherever it is served.
// One of them carries a query and a fragment: a page that draws either into
// its first render draws what its document does not hold.
export const MISSING = ROUTES.map((route, index) => `${route.replace(/\/$/, '')}/no-page-stands-here${index === 0 ? '?seen=1&again#here' : ''}`);
export const LOCALES = site.locales;
// The language an address that names none is answered in, where it is a
// page no more than these are.
export const DEFAULT_LOCALE = site.defaultLocale;
/** The address of a page in a language: its route under the language's name (lib/site.js). */
export const at = addressIn;
// The two themes the build writes every document in. The light one is what a
// visitor who has chosen none is served.
export const THEMES = site.themes;
const DEFAULT_THEME = site.themes.light;
/** The address the site is served at, without a slash at its end. */
export const ORIGIN = new URL(site.url).origin;
/** How the site measures its visits, or null for one that measures none. */
export const MEASUREMENT = site.measurement;
// Where the browser keeps what a visitor said to being measured
// (src/shared/measurement/visit.ts).
const ANSWER = 'measurement';
// The cookie the worker reads a visitor's theme from (_worker.js), and the
// one the language stood in before it stood in the address. A visitor who
// chose a language then still carries it, and nothing reads it.
const THEME_COOKIE = 'preferred_theme';
const OLD_LOCALE_COOKIE = 'preferred_locale';

// ── The matrix ───────────────────────────────────────────────────────────────

/** React's own codes for a document it could not adopt, in the words of what a visitor gets. */
const REACT_NAMES = {
  418: 'the document does not hold what the page draws, so React drew the part again',
  419: 'the server render left a part unfinished, so React drew it in the browser',
  421: 'an update reached a part before its document was taken over, so React drew the part again',
  422: 'a component threw while its document was taken over, so React drew the part again',
  423: 'a component threw while the document was taken over, so React drew the whole page again',
  424: 'an update reached the page before any of its document was taken over, so React drew the whole page again',
};

/**
 * An error of the page in the matrix's words, where React names it.
 * @param {string} message
 * @returns {string}
 */
function named(message) {
  const code = message.match(/Minified React error #(\d+)/)?.[1];
  return code && REACT_NAMES[code] ? `React error ${code}: ${REACT_NAMES[code]}` : message;
}

/** The comments React marks a part with in a served document, and holds on to while the part is the document's. */
const BOUNDARY = /^\$[?!~]?$/;

// ── The watch ────────────────────────────────────────────────────────────────

/**
 * What the pages of the running test wrote or threw, the documents the walk
 * expects no page behind, and the theme and the old cookie of its visitor, by
 * its TestInfo.
 * @type {WeakMap<object, { errors: string[], missing: Set<string>, theme: string, oldLanguage: string | null }>}
 */
const heard = new WeakMap();

/**
 * What a page asked for and was not told the end of, with the time it was
 * asked, and when the last of it ended, by the page.
 * @type {WeakMap<import('@playwright/test').Page, { asked: Map<object, number>, ended: number }>}
 */
const asking = new WeakMap();

export const test = base.extend({
  /** The language an old cookie of the visitor names, from before the language stood in the address. Null for a visitor without one. */
  oldLanguage: [null, { option: true }],

  /** The theme the visitor reads in: chosen before, so the site holds it in a cookie. */
  theme: [DEFAULT_THEME, { option: true }],

  /**
   * What the visitor said to being measured, on an earlier visit. A walk's
   * visitor said no: whether the question stands at the foot of a page is
   * decided by the country the run is made in, and a walk is the same
   * everywhere. Null for a visitor who has not answered (measurement.spec.js).
   */
  answered: ['no', { option: true }],

  /** Every page of the test is listened to, and let out to no host but the server under test. */
  listening: [
    async ({ context, baseURL, oldLanguage, theme, answered }, use, testInfo) => {
      const origin = new URL(baseURL).origin;
      const errors = [];
      const missing = new Set();
      heard.set(testInfo, { errors, missing, theme, oldLanguage });
      if (oldLanguage !== null) await context.addCookies([{ name: OLD_LOCALE_COOKIE, value: oldLanguage, url: baseURL }]);
      if (theme !== DEFAULT_THEME) await context.addCookies([{ name: THEME_COOKIE, value: theme, url: baseURL }]);

      // The browser runs it in the empty document of a new tab too, which has no storage.
      if (answered !== null) await context.addInitScript(([kept, answer]) => window.origin !== 'null' && window.localStorage.setItem(kept, answer), [ANSWER, answered]);

      // A run stays on the server it started. What a page asks of another
      // host is refused, and the browser's own line about that is not the
      // page's error: a line that comes from the refused address, or that
      // names it (Firefox writes its line about a refused fetch as the
      // page's own). Nor is its line about the status of a document the
      // walk opened knowing no page stands behind it.
      const refused = new Set();
      await context.route('**/*', (route) => {
        const url = route.request().url();
        if (new URL(url).origin === origin) return route.continue();
        refused.add(url);
        return route.abort();
      });
      context.on('page', (page) => {
        const open = { asked: new Map(), ended: Date.now() };
        asking.set(page, open);
        // A film is asked for piece by piece, for as long as the page that plays it is open.
        page.on('request', (request) => request.resourceType() !== 'media' && open.asked.set(request, Date.now()));
        for (const over of ['requestfinished', 'requestfailed']) {
          page.on(over, (request) => {
            if (open.asked.delete(request)) open.ended = Date.now();
          });
        }
        page.on('pageerror', (error) => errors.push(`thrown: ${named(error.message)}`));
        page.on('console', (message) => {
          if (message.type() !== 'error') return;
          const about = message.location().url;
          const text = message.text();
          if (refused.has(about) || [...refused].some((address) => text.includes(address))) return;
          if (missing.has(about) && text.startsWith('Failed to load resource')) return;
          errors.push(`written: ${named(text)}`);
        });
      });

      await use(errors);
    },
    { auto: true },
  ],
});

/** How long a link is given to lead where it says, and a page to go quiet. */
const ARRIVAL = 10_000;
/** How long nothing is asked for before a page is taken to have gone quiet. */
const QUIET = 500;
/** How long a request is waited for. The end of one that was dropped with its document is not always told. */
const PATIENCE = 3_000;

/**
 * Wait until a page has gone quiet: nothing it is made of is on its way, and
 * nothing was for as long as `still`.
 *
 * Playwright's own measure (networkidle) waits for the end of every request,
 * and two kinds have none to wait for: a film, which is asked for as long as
 * the page that plays it is open, and a request whose end is never told. A
 * page with either of them was waited for until the test ran out of time. The
 * first is not followed here, the second is waited for as long as `patience`.
 * @param {import('@playwright/test').Page} page
 * @param {{ still?: number, patience?: number }} [of]
 * @returns {Promise<void>}
 */
export async function settled(page, { still = QUIET, patience = PATIENCE } = {}) {
  const open = asking.get(page);
  open.ended = Date.now();
  const until = open.ended + ARRIVAL;
  const waiting = () => [...open.asked.values()].some((since) => Date.now() - since < patience);
  while (Date.now() < until && (waiting() || Date.now() - open.ended < still)) await page.waitForTimeout(25);
}

/**
 * What a page did to the cookie the language was once kept in: nothing, when
 * the visitor still holds what they came with.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string[]>}
 */
async function languageKept(page) {
  const { oldLanguage } = heard.get(base.info());
  const held = (await page.context().cookies()).find(({ name }) => name === OLD_LOCALE_COOKIE)?.value ?? null;
  if (held === oldLanguage) return [];
  return [`the cookie ${OLD_LOCALE_COOKIE} is ${held ?? 'gone'}, and the visitor came ${oldLanguage === null ? 'without one' : `with ${oldLanguage}`}: a page writes no language down`];
}

/**
 * Open a page at its address, wait until it has gone quiet, and say what went
 * wrong while it took its document over. An empty answer is a page that
 * adopted its document as it was served.
 *
 * A page answers 200. An address no page stands behind answers 404 with the
 * not-found document, which is taken over like any other: `answers` says
 * which of the two the address is. Either is served in the language its
 * address names and in the theme of the visitor, at the address it was asked
 * for: an answer that sends on is a fault here, whatever stands where it
 * leads. `language` is the language of the address. `ends` is where the tab
 * stands once the page has gone quiet, where that is not the address asked
 * for: an address without a language that no page stands behind is answered
 * with the not-found document, and the application writes the address under
 * its language before it starts.
 * @param {import('@playwright/test').Page} page
 * @param {string} address
 * @param {{ language: string, answers?: number, ends?: string }} expected
 * @returns {Promise<string[]>}
 */
export async function takenOver(page, address, { language, answers = 200, ends = address }) {
  const { errors, missing, theme } = heard.get(base.info());
  // The document as served, read apart from the page and without following
  // an answer that sends on.
  const response = await page.request.get(address, { maxRedirects: 0 });
  const text = await response.text();
  const served = text.match(/<!--\$[?!~]?-->/g)?.length ?? 0;
  // The language and the theme the document says it is in.
  const tag = text.match(/<html\b[^>]*>/)?.[0] ?? '';
  const written = {
    language: tag.match(/\slang="([^"]*)"/)?.[1] ?? 'no language',
    theme: tag.match(/\sdata-carbon-theme="([^"]*)"/)?.[1] ?? 'no',
  };
  if (answers === 404) missing.add(response.url());

  await page.goto(address);
  await settled(page, { patience: ARRIVAL });

  const held = await page.evaluate((boundary) => {
    const walker = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
    let count = 0;
    while (walker.nextNode()) {
      const comment = /** @type {Comment} */ (walker.currentNode);
      if (new RegExp(boundary).test(comment.data)) count += 1;
    }
    return count;
  }, BOUNDARY.source);

  const found = [...errors, ...(await languageKept(page))];
  if (response.status() >= 300 && response.status() < 400) found.push(`sent on to ${response.headers().location}: the address was expected to answer where it was asked`);
  else if (response.status() !== answers) found.push(`answered ${response.status()}: the address was expected to answer ${answers}`);
  const stands = new URL(page.url());
  if (`${stands.pathname}${stands.search}${stands.hash}` !== ends) found.push(`the tab stands at ${stands.pathname}${stands.search}${stands.hash}, not at ${ends}`);
  if (written.language !== language || written.theme !== theme) {
    found.push(`served another document: it is in ${written.language}, in the ${written.theme} theme, and the visitor reads in ${language}, in the ${theme} theme`);
  }
  if (held < served) found.push(`drawn again: React holds ${held} of the ${served} parts the document was served with`);
  return found;
}

// ── The walk along the links ─────────────────────────────────────────────────

/** How long nothing is asked for between two steps of the walk. */
const STEP = 100;

/**
 * Where the router keeps the place a page was left at. The place of a document
 * that was loaded is kept under its address (base/entry/root.tsx).
 */
const PLACES = 'react-router-scroll-positions';

/** The language an address stands under, by its first part, or undefined for one that names none. */
const languageOf = (address) => site.locales.find((name) => address.split(/[/?#]/)[1] === name);

/**
 * The links that lead to a page of the site in this tab: those of the open
 * page, or of a document as it is served. A file (a path that ends in an
 * extension), a place on the page itself and an address of another host are
 * none of them. `way` says which link of the page it is: where it stands in
 * the document, how it is dressed and what it leads to.
 *
 * `wanted` is clicked too, the way a reader does it, from the foot of the
 * page: a move that does not begin at the top of the next page shows. The
 * click is the document's own, since a menu that is folded away holds links
 * as well.
 * @param {import('@playwright/test').Page} page
 * @param {{ wanted?: string, html?: string }} [of]
 * @returns {Promise<Array<{ way: string, href: string }>>}
 */
const linksOf = (page, { wanted, html } = {}) =>
  page.evaluate(
    ({ sought, served }) => {
      const links = [];
      const from = served === undefined ? document : new DOMParser().parseFromString(served, 'text/html');
      for (const link of from.querySelectorAll('a[href]')) {
        const written = link.getAttribute('href');
        const { origin, pathname, search, hash } = new URL(written, window.location.href);
        if (origin !== window.location.origin || written.startsWith('#') || /\.[a-z0-9]+$/i.test(pathname)) continue;
        if (link.hasAttribute('download') || !['', '_self'].includes(link.getAttribute('target') ?? '')) continue;
        const above = [];
        for (let node = link.parentElement; node && node !== from.body; node = node.parentElement) above.unshift(node.localName);
        const way = `${above.join('>')} ${link.getAttribute('class') ?? ''} ${written}`;
        if (way === sought && !links.some((other) => other.way === way)) {
          window.scrollTo(0, document.documentElement.scrollHeight);
          // After this call has answered: a link may load a document, which ends the one that was asked.
          setTimeout(() => link.click(), 0);
        }
        links.push({ way, href: `${pathname}${search}${hash}` });
      }
      return links;
    },
    { sought: wanted, served: html }
  );

/**
 * Follow the links a page draws, each once, and say which of them does not
 * lead where it is drawn to lead. An empty answer is a page whose links all
 * do.
 *
 * A link says an address, and a click on it ends at that address: whether the
 * router moves in place or the browser loads a document is the site's own
 * business, and so is what the page there holds. What is held to is the
 * address of the tab, and that the page that stands there is the one the site
 * serves at that address: its language and its title are those of the
 * document. The new page is seen from its top, unless the link names a place
 * on it, and going back ends at the page the link stands on. A link to the
 * page that is open leaves the visitor's history as long as it was. The place
 * a document was left at is kept under its whole address: the same page in
 * two languages is two documents, and neither takes the other's place.
 *
 * `before` are the pages whose links other tests follow: a link one of their
 * documents holds, the same in every way, is left to them. The menu of a
 * layout is drawn on every page of it, and following it once says all there
 * is to say.
 *
 * Each step waits for what the page still asks for. A reader is slower than
 * that, and a browser drops the requests of a page that is left while they
 * are on their way. What a document writes about its dropped requests while
 * another takes its place is not held against it. A move in place leaves no
 * document, and everything that is written on the way counts. (What a page
 * writes while it is loaded is followed where it is opened, see takenOver.)
 *
 * What a page draws only after something is done on it (an answer to a
 * question, a menu that is built when it is opened) is not seen: the walk
 * knows no page, and so not what to do on one.
 * @param {import('@playwright/test').Page} page
 * @param {string} address
 * @param {{ before: string[] }} walk
 * @returns {Promise<string[]>}
 */
export async function linksFollowed(page, address, { before }) {
  const { errors } = heard.get(base.info());
  const found = [];

  const quiet = () => settled(page, { still: STEP });
  /** Do something that may lead to another document, and forget what was written while one took the place of the other. */
  const moved = async (move) => {
    const written = errors.length;
    await page.evaluate(() => void (window.sameDocument = true));
    const answer = await move();
    if (!(await page.evaluate(() => window.sameDocument === true))) errors.length = written;
    return answer;
  };
  const open = async () => {
    await page.goto(address);
    await settled(page);
  };
  /** The document the site serves at an address, or an empty text where no page answers. */
  const served = async (at) => {
    const response = await page.request.get(at, { maxRedirects: 0 });
    return response.status() === 200 ? response.text() : '';
  };
  const titleOf = (html) => page.evaluate((text) => new DOMParser().parseFromString(text, 'text/html').title, html);
  /** Wait until the tab shows the page of an address. Null when it came to that, or else where the tab stands. */
  const strayed = async (at, title, top = false) => {
    const arrived = await page
      .waitForFunction(
        (sought) =>
          `${window.location.pathname}${window.location.search}${window.location.hash}` === sought.at &&
          document.title === sought.title &&
          document.documentElement.lang === sought.language &&
          (!sought.top || window.scrollY === 0),
        { at, title, top, language: languageOf(at) },
        { timeout: ARRIVAL }
      )
      .then(() => true, () => false);
    await page.waitForLoadState('load');
    await quiet();
    if (arrived) return null;
    return page.evaluate(
      () =>
        `the tab stands at ${window.location.pathname}${window.location.search}${window.location.hash}, in ${document.documentElement.lang}, titled "${document.title}", ${Math.round(window.scrollY)} pixels down`
    );
  };

  await open();
  const elsewhere = new Set();
  for (const other of before) for (const { way } of await linksOf(page, { html: await served(other) })) elsewhere.add(way);
  const own = await titleOf(await served(address));
  const links = await linksOf(page);
  // The first page is the home page, which leads into the site. Another may stand alone.
  if (before.length === 0 && links.length === 0) found.push(`${address} draws no link to a page of the site`);

  const followed = new Set();
  for (const { way, href } of links) {
    if (elsewhere.has(way) || followed.has(way)) continue;
    followed.add(way);
    const said = `the link to ${href} on ${address}`;
    if (!languageOf(href)) {
      found.push(`${said} names no language: a page stands under one`);
      continue;
    }
    const title = await titleOf(await served(href));
    if (!title) {
      found.push(`${said} names no page: the site serves none there`);
      continue;
    }
    // A part of the page may be drawn after the page itself is.
    const until = Date.now() + ARRIVAL;
    const drawn = async () => (await linksOf(page)).some((link) => link.way === way);
    while (!(await drawn()) && Date.now() < until) await page.waitForTimeout(STEP);
    const length = await page.evaluate(() => window.history.length);
    if (!(await drawn())) {
      found.push(`${said} is not drawn any more once the visitor has come back to the page`);
      await open();
      continue;
    }
    if (href === address) {
      await linksOf(page, { wanted: way });
      // Nothing but time shows that a click on it was answered.
      await quiet();
      const left = await strayed(href, title);
      const longer = (await page.evaluate(() => window.history.length)) - length;
      if (left) found.push(`${said}, the page that is open, leaves it: ${left}`);
      if (longer !== 0) found.push(`${said}, the page that is open, adds ${longer} to the visitor's history`);
      if (left) await open();
      continue;
    }
    const astray = await moved(async () => {
      await linksOf(page, { wanted: way });
      return strayed(href, title, !href.includes('#'));
    });
    if (astray) {
      found.push(`${said} does not lead to "${title}", at its top: ${astray}`);
      await open();
      continue;
    }
    // Back as the reader's button takes it, whether the page before is still
    // in this document or in one of its own. Where it leads is asked next.
    const lost = await moved(async () => {
      await page.evaluate(() => void setTimeout(() => window.history.back(), 0));
      return strayed(address, own);
    });
    if (lost) {
      found.push(`going back after ${said} does not end at that page: ${lost}`);
      await open();
    }
  }
  const places = await page.evaluate((name) => Object.keys(JSON.parse(window.sessionStorage.getItem(name) ?? '{}')), PLACES);
  for (const place of places.filter((name) => name.startsWith('/') && !languageOf(name))) {
    found.push(`the place a document was left at is kept as ${place}, which names no language`);
  }
  return [...found, ...errors, ...(await languageKept(page))];
}

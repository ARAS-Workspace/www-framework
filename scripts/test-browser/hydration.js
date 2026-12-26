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
 * The ground the browser suite stands on: the pages of the site, and the
 * watch that follows what goes wrong while a page takes its document over
 * (hydration).
 *
 * The documents are React's server render, written at build time. In the
 * browser the application adopts each as it stands. When it cannot, React
 * throws the served part away and draws it again, and a visitor sees the page
 * replaced under their eyes. The suite opens every page and follows three
 * things, none of which knows what a page holds:
 *
 *   the console      every error the page writes or throws
 *   the boundaries   the parts (Suspense boundaries) the document was served
 *                    with, and whether React still holds each of them once
 *                    the page has gone quiet
 *   the document     the language and the theme the served document says it
 *                    is in (the two attributes the build writes on its
 *                    <html> tag), against the language of the address and
 *                    the theme of the visitor: a walk that is served the
 *                    default document every time opens that one alone and
 *                    finds no fault in the others
 *   the address      whether the address was answered where it was asked
 *                    (a page that is sent on is opened somewhere else, and
 *                    a walk that follows would not say so), and where the
 *                    tab stands once the page has gone quiet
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
 * expects no page behind, and the theme of its visitor, by its TestInfo.
 * @type {WeakMap<object, { errors: string[], missing: Set<string>, theme: string }>}
 */
const heard = new WeakMap();

export const test = base.extend({
  /** The language an old cookie of the visitor names, from before the language stood in the address. Null for a visitor without one. */
  oldLanguage: [null, { option: true }],

  /** The theme the visitor reads in: chosen before, so the site holds it in a cookie. */
  theme: [DEFAULT_THEME, { option: true }],

  /** Every page of the test is listened to, and let out to no host but the server under test. */
  listening: [
    async ({ context, baseURL, oldLanguage, theme }, use, testInfo) => {
      const origin = new URL(baseURL).origin;
      const errors = [];
      const missing = new Set();
      heard.set(testInfo, { errors, missing, theme });
      if (oldLanguage !== null) await context.addCookies([{ name: OLD_LOCALE_COOKIE, value: oldLanguage, url: baseURL }]);
      if (theme !== DEFAULT_THEME) await context.addCookies([{ name: THEME_COOKIE, value: theme, url: baseURL }]);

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
  await page.waitForLoadState('networkidle');

  const held = await page.evaluate((boundary) => {
    const walker = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
    let count = 0;
    while (walker.nextNode()) {
      const comment = /** @type {Comment} */ (walker.currentNode);
      if (new RegExp(boundary).test(comment.data)) count += 1;
    }
    return count;
  }, BOUNDARY.source);

  const found = [...errors];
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

// noinspection JSUnresolvedReference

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
 * The ground the browser suite stands on: the pages of the site, and the
 * watch that follows what goes wrong while a page takes its document over
 * (hydration).
 *
 * The documents are React's server render, written at build time. In the
 * browser the application adopts each as it stands. When it cannot, React
 * throws the served part away and draws it again, and a visitor sees the page
 * replaced under their eyes. The suite opens every page and follows two
 * things, neither of which knows what a page holds:
 *
 *   the console      every error the page writes or throws
 *   the boundaries   the parts (Suspense boundaries) the document was served
 *                    with, and whether React still holds each of them once
 *                    the page has gone quiet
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
 * The last row is the one the suite cannot see: React leaves the served
 * attribute as it is, and says so only in its development build. React has
 * three more codes for a document it gives up on (419, 423, 424). They were
 * not produced here, and are named the same way when they are thrown.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base } from '@playwright/test';
import yaml from 'js-yaml';
import { buildRouteList } from '../lib/route-sources.js';

export { expect } from '@playwright/test';

// ── The pages ────────────────────────────────────────────────────────────────
// Read from where the build reads them: a page or a language the site gains
// is walked without a change here.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const config = yaml.load(readFileSync(path.join(ROOT, 'tools/scripts/utils/prerender-utility/config.yaml'), 'utf8'));

export const ROUTES = buildRouteList(path.join(ROOT, 'src/router/index.tsx'), path.join(ROOT, 'src'));
export const LOCALES = config.locales;
const DEFAULT_LOCALE = config.default_locale;
// The cookie the worker reads a visitor's language from (_worker.js).
const LOCALE_COOKIE = 'preferred_locale';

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

/** @type {WeakMap<object, string[]>} What the pages of the running test wrote or threw, by its TestInfo. */
const heard = new WeakMap();

export const test = base.extend({
  /** The language the visitor reads in: chosen before, so the site holds it in a cookie. */
  language: [DEFAULT_LOCALE, { option: true }],

  /** Every page of the test is listened to, and let out to no host but the server under test. */
  listening: [
    async ({ context, baseURL, language }, use, testInfo) => {
      const origin = new URL(baseURL).origin;
      const errors = [];
      heard.set(testInfo, errors);
      if (language !== DEFAULT_LOCALE) await context.addCookies([{ name: LOCALE_COOKIE, value: language, url: baseURL }]);

      // A run stays on the server it started. What a page asks of another
      // host is refused, and the browser's own line about that is not the
      // page's error.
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
          if (message.type() === 'error' && !refused.has(message.location().url)) errors.push(`written: ${named(message.text())}`);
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
 * @param {import('@playwright/test').Page} page
 * @param {string} address
 * @returns {Promise<string[]>}
 */
export async function takenOver(page, address) {
  const errors = heard.get(base.info());
  // The document as served, read apart from the page.
  const served = (await (await page.request.get(address)).text()).match(/<!--\$[?!~]?-->/g)?.length ?? 0;

  await page.goto(address);
  await page.waitForLoadState('networkidle');

  const held = await page.evaluate((boundary) => {
    const walker = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
    let count = 0;
    while (walker.nextNode()) if (new RegExp(boundary).test(/** @type {Comment} */ (walker.currentNode).data)) count += 1;
    return count;
  }, BOUNDARY.source);

  const found = [...errors];
  if (held < served) found.push(`drawn again: React holds ${held} of the ${served} parts the document was served with`);
  return found;
}

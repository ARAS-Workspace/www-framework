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
 * What the chat (chat.spec.js) and a form of a site stand behind: the
 * security check, Cloudflare's Turnstile. No run asks Cloudflare for it. It is
 * stood in for by a script that does what the site has to let it do: it draws
 * a widget where it is told to, in the size Turnstile draws it in, hands over
 * a token once, and takes the widget away. A test says what becomes of the
 * check: whether its script comes, whether the widget has something to show,
 * whether it is passed by itself, and when it is passed or fails.
 *
 * And the texts the pages are drawn with, read from the files the application
 * reads them from: a sentence that is written another way is asked for in its
 * new words, without a change in a test.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileIn } from '../lib/site.js';
import { test as base, expect } from './hydration.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/**
 * The texts of a folder in a language: its lang.<language>.json.
 * @param {string} folder  From the root of the repository.
 * @param {string} language
 * @returns {any}
 */
export const textsOf = (folder, language) => JSON.parse(readFileSync(path.join(ROOT, folder, fileIn('lang', language, 'json')), 'utf8'));

/**
 * What turns while something is on its way (shared/ui/LoadingSpinner), by the
 * name a screen reader is told. One that stands under something is still
 * drawn, and is told to nobody.
 * @param {import('@playwright/test').Page} page
 * @param {string} language
 * @param {boolean} [told]
 */
export const spinnerOf = (page, language, told = true) =>
  page.getByRole('img', { name: textsOf('src/shared/ui/LoadingSpinner', language).loading, exact: true, includeHidden: !told });

/** The widths of the screens of phones, four pixels apart. */
export const PHONES = Array.from({ length: 41 }, (_, step) => 320 + 4 * step);

/**
 * The script of the check. A widget is drawn as an element of its own, and a
 * token is good for one use: every pass brings another. The size is the one
 * Turnstile names for its widget ("normal"). Its frame has none before its
 * content comes, and takes less width where it is not given all of it.
 */
const widgets = (/** @type {boolean} */ passes, /** @type {boolean} */ filled) => `{
  const drawn = new Map();
  let made = 0;
  let given = 0;
  const pass = (widget) => {
    window.check.passed.push(Date.now());
    widget.options.callback('pass-' + ++given);
  };
  const fill = ({ element }) => {
    element.style.inlineSize = '300px';
    element.style.maxInlineSize = '100%';
    element.style.blockSize = '65px';
    element.textContent = 'The security check';
  };
  const turn = (name) => setTimeout(() => window.check.passes && drawn.has(name) && pass(drawn.get(name)), 0);
  window.check = {
    passes: ${passes},
    passed: [],
    fill: () => [...drawn.values()].forEach(fill),
    pass: () => [...drawn.values()].forEach(pass),
    fail: () => [...drawn.values()].forEach((widget) => widget.options['error-callback']()),
  };
  window.turnstile = {
    render: (place, options) => {
      const name = 'widget-' + ++made;
      const element = document.createElement('div');
      element.setAttribute('data-testid', 'security-check');
      place.append(element);
      drawn.set(name, { element, options });
      if (${filled}) fill(drawn.get(name));
      turn(name);
      return name;
    },
    reset: turn,
    remove: (name) => {
      drawn.get(name)?.element.remove();
      drawn.delete(name);
    },
  };
  window.onTurnstileLoadCallback();
}`;

export const test = base.extend({
  /** The security check of the pages of the test. Its script comes, and it is passed by itself, unless the test says otherwise. */
  check: async ({ context, page }, use) => {
    let comes = true;
    let passes = true;
    let filled = true;
    /** The requests for the script that are left on their way. Null while each is answered. */
    let held = null;
    const check = {
      /** How often a page asked for the script. */
      asked: 0,
      /** The widget, as long as it stands in the page. */
      widget: page.getByTestId('security-check'),
      /**
       * Opens a page and waits until what stands behind the check is there: it
       * asks for the script. The page's own load event is not waited for. In
       * two of the engines a script that is on its way holds it back.
       */
      opened: async (address) => {
        const before = check.asked;
        await page.goto(address, { waitUntil: 'domcontentloaded' });
        await expect.poll(() => check.asked, 'how often the script was asked for').toBeGreaterThan(before);
      },
      /** From here on the script does not come. */
      lose: () => void (comes = false),
      /** From here on the script is left on its way. Returns the way to let come what was asked for until then. */
      hold: () => {
        const waiting = [];
        held = waiting;
        return () => Promise.all(waiting.map((answer) => answer()));
      },
      /** From here on the script comes. One that was left on its way stays there. */
      find: () => {
        comes = true;
        held = null;
      },
      /** From here on a widget is drawn with nothing in it, as Turnstile's is while its content is on the way. */
      empty: () => void (filled = false),
      /** The content of the widgets that are drawn has come. */
      fill: () => page.evaluate(() => window.check.fill()),
      /** From here on the check is passed when the test says so, in the page that is open and in those that are opened. */
      wait: async () => {
        passes = false;
        await page.evaluate(() => void (window.check && (window.check.passes = false)));
      },
      pass: () => page.evaluate(() => window.check.pass()),
      /**
       * The widget on a screen of a width, in pixels of its own width: what is
       * cut off by the things it stands in, what its frame was not given, and
       * how wide it is drawn.
       */
      seenAt: async (width) => {
        await page.setViewportSize({ width, height: 900 });
        await check.widget.scrollIntoViewIfNeeded();
        return check.widget.evaluate(
          (widget) =>
            new Promise((tell) => {
              new IntersectionObserver(([{ boundingClientRect, intersectionRect }], observer) => {
                observer.disconnect();
                tell({ cut: Math.round(boundingClientRect.width - intersectionRect.width), squeezed: 300 - widget.offsetWidth, drawn: Math.round(boundingClientRect.width) });
              }).observe(widget);
            })
        );
      },
      /** When the check was passed, each time, by the clock of the page. */
      passed: () => page.evaluate(() => window.check.passed),
      fail: () => page.evaluate(() => window.check.fail()),
    };
    await context.route('https://challenges.cloudflare.com/**', async (route) => {
      check.asked += 1;
      const answer = () => route.fulfill({ contentType: 'text/javascript', body: widgets(passes, filled) });
      // A script that is lost is refused with everything else that is asked of another host (hydration.js).
      if (!comes) return route.fallback();
      if (held === null) return answer();
      held.push(answer);
    });
    await use(check);
  },
});

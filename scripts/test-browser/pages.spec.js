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
 * Every page of the site, opened at its own address in every language, with
 * what goes wrong while it takes its document over followed (hydration.js).
 * The address of a page in a language is its route under the language's
 * name, and the language of the visitor is nothing but the address opened.
 *
 * The pages come from the route list, so the walk knows no page by name and
 * looks at nothing a page holds. Beneath every page it also opens an address
 * no page stands behind: the not-found document is a document too, and the
 * one the site serves wherever a visitor mistypes. It is opened under each
 * language, and without one, where the application has to write the address
 * under the language of the document before it starts.
 *
 * Each page is opened by two visitors unlike the machine that built it. A
 * document is written once, at build time, and a text the page draws from
 * the reader's own clock or language is not the text its document holds.
 *
 * The build writes every document twice, once in each theme of the site. One
 * of the two visitors reads in the light theme and the other in the dark
 * one, so every document the site serves is opened.
 *
 * One of the two came before the language stood in the address, and still
 * carries the cookie it was kept in then, naming the other language than the
 * one of the address. That visitor's browser speaks the other language as
 * well. Nothing reads the cookie or the browser's language: every page is
 * the page of its address for this visitor too.
 *
 * And the links the pages draw are followed, each once in each language: a
 * click ends at the address the link says, at the page the site serves
 * there. The walk knows no link by name either: a page's test takes those
 * its page holds and no page before it in the list does.
 *
 * A page that is moved to in place asks for its parts then, and they may not
 * come: the visitor leaves while they are on their way, or a deploy took them
 * away since the document was loaded. What the visitor gets then is held to at
 * the end: the documents the tab asks for, and the address it stands at.
 */

import { test, expect, takenOver, linksFollowed, settled, at, ROUTES, MISSING, LOCALES, DEFAULT_LOCALE, THEMES } from './hydration.js';

// The two ends of the world's clocks: whatever the instant, the calendar day
// in at least one of them is not the build's. One of the two speaks a
// language that writes dates and numbers unlike the build machine's, and no
// site here is written in it. The other speaks the site's other language
// (visitorOf). Each of the two reads in one of the site's two themes.
const VISITORS = {
  'a day ahead': { timezoneId: 'Pacific/Kiritimati', locale: 'ja-JP', theme: THEMES.light, returning: false },
  'a day behind, with the cookie and the browser of the other language': { timezoneId: 'Etc/GMT+12', locale: 'ar-EG', theme: THEMES.dark, returning: true },
};

/**
 * What Playwright sets a visitor up with. One who returns has the old cookie
 * of a language that is not the one given, and a browser that speaks it. A
 * site in one language has no other: that visitor speaks their own.
 */
const visitorOf = ({ returning, ...browser }, language) => {
  const other = returning ? (LOCALES.find((name) => name !== language) ?? null) : null;
  return { ...browser, locale: other ?? browser.locale, oldLanguage: other };
};

for (const language of LOCALES) {
  for (const [visitor, browser] of Object.entries(VISITORS)) {
    test.describe(`in ${language}, for a visitor ${visitor}, in the ${browser.theme} theme`, () => {
      test.use(visitorOf(browser, language));

      for (const route of ROUTES) {
        test(at(language, route), async ({ page }) => {
          expect(await takenOver(page, at(language, route), { language }), 'what went wrong while the page took its document over').toEqual([]);
        });
      }

      for (const address of MISSING) {
        test(at(language, address), async ({ page }) => {
          expect(await takenOver(page, at(language, address), { language, answers: 404 }), 'what went wrong while the not-found document was taken over').toEqual([]);
        });
      }
    });
  }
}

for (const [visitor, browser] of Object.entries(VISITORS)) {
  test.describe(`without a language in the address, for a visitor ${visitor}, in the ${browser.theme} theme`, () => {
    test.use(visitorOf(browser, DEFAULT_LOCALE));

    for (const address of MISSING) {
      test(address, async ({ page }) => {
        expect(
          await takenOver(page, address, { language: DEFAULT_LOCALE, answers: 404, ends: at(DEFAULT_LOCALE, address) }),
          'what went wrong while the not-found document was taken over'
        ).toEqual([]);
      });
    }
  });
}

for (const language of LOCALES) {
  test.describe(`the links, in ${language}`, () => {
    for (const [index, route] of ROUTES.entries()) {
      test(at(language, route), async ({ page }) => {
        // A page can draw many links that no page before it draws.
        test.setTimeout(180_000);
        const before = ROUTES.slice(0, index).map((other) => at(language, other));
        expect(await linksFollowed(page, at(language, route), { before }), 'the links that do not lead where they say').toEqual([]);
      });
    }
  });
}

test.describe('the parts of a page that do not come', () => {
  const START = at(DEFAULT_LOCALE, '/');
  /** How long a document is on its way: a page that is being left hears of its dropped parts before the next one is there. */
  const SLOW = 1_500;

  /**
   * The start page and two pages it links to, with a hand on the scripts that
   * are asked for from now on: `hold` leaves them on their way, `lose` answers
   * that they are not there. What was lost once stays lost, and the scripts of
   * a document that is loaded anew are served.
   */
  const standing = async (page) => {
    const asked = [];
    const documents = [];
    const lost = new Set();
    let fate = null;
    page.on('request', (request) => {
      if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return;
      documents.push(new URL(request.url()).pathname);
      fate = null;
    });
    await page.route(({ pathname }) => pathname.endsWith('.js'), (route) => {
      const { pathname } = new URL(route.request().url());
      if (fate !== null) asked.push(pathname);
      if (fate === 'hold') return undefined;
      if (fate === 'lose') lost.add(pathname);
      return lost.has(pathname) ? route.fulfill({ status: 404, body: '' }) : route.fallback();
    });
    await page.goto(START);
    await settled(page);
    const pages = ROUTES.map((route) => at(DEFAULT_LOCALE, route)).filter((address) => address !== START);
    const linked = await page.evaluate((known) => [...new Set([...document.querySelectorAll('a')].map((link) => link.pathname))].filter((address) => known.includes(address)), pages);
    const [first, second] = linked;
    return {
      first,
      second,
      documents,
      /** A click on the link to a page, with what is to become of its parts. */
      follow: async (address, next) => {
        documents.length = asked.length = 0;
        fate = next;
        await page.evaluate((wanted) => [...document.querySelectorAll('a')].find((link) => link.pathname === wanted).click(), address);
        await expect.poll(() => asked.length, `the parts ${address} asks for`).toBeGreaterThan(0);
      },
      /** From here on the document of an address takes its time. */
      slow: (address) =>
        page.route(({ pathname }) => pathname === address, async (route) => {
          await new Promise((resolve) => setTimeout(resolve, SLOW));
          return route.fallback();
        }),
    };
  };
  const stands = (page) => new URL(page.url()).pathname;

  test('left by another address while they are on their way: the visitor is there in one step', async ({ page }) => {
    const { first, second, documents, follow, slow } = await standing(page);
    await slow(second);
    await follow(first, 'hold');
    documents.length = 0;
    await page.goto(second).catch(() => {});
    await settled(page);
    expect({ documents, stands: stands(page) }).toEqual({ documents: [second], stands: second });
  });

  // Safari on a phone has no `beforeunload`: there the Navigation API alone tells the page that it is being left.
  for (const [browser, silent] of [['', false], [', in a browser without `beforeunload`', true]]) {
    test(`left by the way back while they are on their way${browser}: a page that is gone later is still loaded anew`, async ({ page }) => {
      if (silent) {
        await page.addInitScript(() => {
          const listen = window.addEventListener;
          window.addEventListener = function (type, ...rest) {
            if (type !== 'beforeunload') listen.call(this, type, ...rest);
          };
        });
      }
      const { first, second, documents, follow, slow } = await standing(page);
      await page.goto(second);
      await settled(page);
      await slow(START);
      await follow(first, 'hold');
      await page.evaluate(() => void setTimeout(() => window.history.go(-2), 0));
      await page.waitForURL(START);
      await settled(page);
      await follow(first, 'lose');
      await expect.poll(() => documents, 'the documents asked for once the parts are gone').toEqual([first]);
    });
  }

  test('gone from the server: the page is loaded anew, once', async ({ page }) => {
    const { first, documents, follow } = await standing(page);
    await follow(first, 'lose');
    await expect.poll(() => documents).toEqual([first]);
    await page.waitForLoadState('load');
    await settled(page);
    expect({ documents, stands: stands(page) }).toEqual({ documents: [first], stands: first });
  });

  test('gone from the server right after a file was downloaded: the page is loaded anew all the same', async ({ page }) => {
    const { first, documents, follow } = await standing(page);
    await Promise.all([
      page.waitForEvent('download'),
      page.evaluate(() => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob(['a,b']));
        link.download = 'table.csv';
        document.body.append(link);
        link.click();
        link.remove();
      }),
    ]);
    await follow(first, 'lose');
    await expect.poll(() => documents).toEqual([first]);
  });

  test('gone from the server, in a page the browser had kept and shows again: the page is loaded anew all the same', async ({ page }) => {
    const { first, documents, follow } = await standing(page);
    // The browsers of the tests keep no page. What one that does tells the page is told by hand.
    await page.evaluate(() => {
      window.dispatchEvent(new Event('beforeunload'));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await follow(first, 'lose');
    await expect.poll(() => documents).toEqual([first]);
  });

  test('gone from the server, and the visitor is on another page a moment later: that page is left alone', async ({ page }) => {
    const { first, documents, follow } = await standing(page);
    await page.evaluate((address) => {
      window.addEventListener('vite:preloadError', () => {
        window.history.pushState(null, '', address);
        window.movedOn = true;
      });
    }, START);
    await follow(first, 'lose');
    await expect.poll(() => page.evaluate(() => window.movedOn === true), 'the part was lost').toBe(true);
    await settled(page);
    expect({ documents, stands: stands(page) }).toEqual({ documents: [], stands: START });
  });
});

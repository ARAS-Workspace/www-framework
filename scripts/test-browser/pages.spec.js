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
 */

import { test, expect, takenOver, linksFollowed, at, ROUTES, MISSING, LOCALES, DEFAULT_LOCALE, THEMES } from './hydration.js';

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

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
 *
 * The pages come from the route list, so the walk knows no page by name and
 * looks at nothing a page holds. Beneath every page it also opens an address
 * no page stands behind: the not-found document is a document too, and the
 * one the site serves wherever a visitor mistypes.
 *
 * Each page is opened by two visitors unlike the machine that built it. A
 * document is written once, at build time, and a text the page draws from
 * the reader's own clock or language is not the text its document holds.
 *
 * The build writes every document twice, once in each theme of the site. One
 * of the two visitors reads in the light theme and the other in the dark
 * one, so every document the site serves is opened.
 */

import { test, expect, takenOver, ROUTES, MISSING, LOCALES, THEMES } from './hydration.js';

// The two ends of the world's clocks: whatever the instant, the calendar day
// in at least one of them is not the build's. And two languages that write
// dates and numbers unlike the build machine's. Each of the two reads in one
// of the site's two themes.
const VISITORS = {
  'a day ahead': { timezoneId: 'Pacific/Kiritimati', locale: 'ja-JP', theme: THEMES.light },
  'a day behind': { timezoneId: 'Etc/GMT+12', locale: 'ar-EG', theme: THEMES.dark },
};

for (const language of LOCALES) {
  for (const [visitor, browser] of Object.entries(VISITORS)) {
    test.describe(`in ${language}, for a visitor ${visitor}, in the ${browser.theme} theme`, () => {
      test.use({ language, ...browser });

      for (const route of ROUTES) {
        test(route, async ({ page }) => {
          expect(await takenOver(page, route), 'what went wrong while the page took its document over').toEqual([]);
        });
      }

      for (const address of MISSING) {
        test(address, async ({ page }) => {
          expect(await takenOver(page, address, { answers: 404 }), 'what went wrong while the not-found document was taken over').toEqual([]);
        });
      }
    });
  }
}

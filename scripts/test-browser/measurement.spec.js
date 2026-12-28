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
 * The measurement of visits (Cloudflare Web Analytics), and the question that
 * goes before it (src/shared/measurement).
 *
 * What is held to is what reaches Cloudflare. A visitor who is asked first
 * has nothing sent there until they accept, and nothing at all once they
 * decline. One who is not asked is measured from the start, and stops being
 * so once they say no. Whatever they said holds in the next document too.
 *
 * A visit is measured at the site's own address alone, so the pages are
 * opened there: every request to it is answered from the server under test,
 * and no run leaves the machine. Who is asked is written in the document by
 * the worker, by the country of the request (the contract suite holds it to
 * that). Here the word is written over, for a visitor of either kind.
 *
 * Cloudflare's script is stood in for by one that does the one thing the
 * site has to let it do: it finds its own tag and reports to Cloudflare's
 * address, with the token the tag carries. A report that is cut off because the
 * page is left is no error of the page. One that is refused is missed where the
 * reports are counted.
 *
 * A site that measures no visits draws no question, and has one test.
 */

import { test as base, expect, at, LOCALES, MEASUREMENT, ORIGIN } from './hydration.js';

/** The page every visit starts at. */
const START = '/';
const SCRIPT = 'https://static.cloudflareinsights.com/beacon.min.js';
const REPORT = 'https://cloudflareinsights.com/cdn-cgi/rum';
const STAND_IN = `fetch('${REPORT}', { method: 'POST', mode: 'no-cors', body: document.querySelector('script[data-cf-beacon]').getAttribute('data-cf-beacon') }).catch(() => {});`;
/** What a page is made of. A film it plays may be asked for as long as the page is open. */
const PARTS = ['document', 'script', 'stylesheet', 'font', 'fetch', 'xhr'];
/** How long a part is waited for. The end of one that was dropped with its document is not always told. */
const PATIENCE = 3_000;
const MARK = /<meta name="measurement" content="[^"]*">/g;

const test = base.extend({
  /** The visitor has not answered: the question is what these tests are about. */
  answered: [null, { option: true }],

  /** Opens the site at its own address, for a visitor who is asked first, for one who is not, or with a document that does not say (null). */
  site: async ({ context, page, baseURL, listening }, use) => {
    /** What reached Cloudflare, in the order it did: the script, and the token of each report. */
    const sent = [];
    let word = 'asked';
    await context.route(`${ORIGIN}/**`, async (route) => {
      const url = new URL(route.request().url());
      const response = await route.fetch({ url: `${baseURL}${url.pathname}${url.search}`, maxRedirects: 0 });
      if (!(response.headers()['content-type'] ?? '').includes('text/html')) return route.fulfill({ response });
      const body = await response.text();
      expect(body.match(MARK)?.length, `${url.pathname} says once whether its visitor is asked`).toBe(1);
      return route.fulfill({ response, body: body.replace(MARK, word === null ? '' : `<meta name="measurement" content="${word}">`) });
    });
    await context.route('https://static.cloudflareinsights.com/**', (route) => {
      sent.push(route.request().url());
      return route.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: STAND_IN });
    });
    await context.route('https://cloudflareinsights.com/**', (route) => {
      sent.push(`${route.request().url()} ${JSON.parse(route.request().postData() ?? '{}').token}`);
      return route.fulfill({ status: 204 });
    });
    // A page that is moved to in place asks for its parts after the document
    // was loaded. One that is left while they are on their way drops them, and
    // the application loads the document anew for a part it did not get.
    const waiting = new Set();
    page.on('request', (request) => PARTS.includes(request.resourceType()) && waiting.add(request));
    for (const over of ['requestfinished', 'requestfailed']) page.on(over, (request) => waiting.delete(request));
    const quiet = async () => {
      await page.waitForLoadState('networkidle');
      const until = Date.now() + PATIENCE;
      for (let still = 0; still < 4 && Date.now() < until; still = waiting.size === 0 ? still + 1 : 0) await page.waitForTimeout(50);
      waiting.clear();
    };
    // Do something that loads a document. What the one that is left writes
    // about its dropped requests is not held against the page, as in the walk
    // along the links (hydration.js).
    const leave = async (move) => {
      const written = listening.length;
      await Promise.all([page.waitForEvent('load'), move()]);
      listening.length = written;
      await quiet();
    };
    await use({
      sent,
      leave,
      question: page.locator('.measurement-question'),
      choice: page.locator('.measurement-choice'),
      /** The tag of the script. A browser runs a module once however often it is named, so the tags are counted too. */
      tag: page.locator('script[data-cf-beacon]'),
      open: async (language, visitor = 'asked') => {
        word = visitor;
        await page.goto(`${ORIGIN}${at(language, START)}`);
        await quiet();
      },
      /** The next document: the page that is open, asked for anew. */
      again: async () => {
        sent.length = 0;
        await leave(() => page.goto(page.url()));
      },
      quiet,
      /** The title of a page, as its document is served. */
      titleOf: async (address) => {
        const html = await (await page.request.get(`${baseURL}${address}`)).text();
        return page.evaluate((text) => new DOMParser().parseFromString(text, 'text/html').title, html);
      },
    });
  },
});

/** A visit that is measured: the script once, and one report with the site's token. */
const MEASURED = MEASUREMENT && [SCRIPT, `${REPORT} ${MEASUREMENT.token}`];

if (MEASUREMENT === null) {
  test('a site that measures no visits asks nobody', async ({ page }) => {
    await page.goto(at(LOCALES[0], START));
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.measurement-question, .measurement-choice')).toHaveCount(0);
  });
} else {
  for (const language of LOCALES) {
    test.describe(`in ${language}`, () => {
      test('a visitor who is asked has nothing sent before they answer, wherever they go on the site', async ({ page, site, listening }) => {
        await site.open(language);
        await expect(site.question).toBeVisible();
        expect(site.sent, 'what was sent before an answer').toEqual([]);
        // The two answers are drawn alike: they differ in colour, and one is not
        // larger, bolder or filled where the other is not.
        const [one, other] = await site.question.locator('button').evaluateAll((buttons) =>
          buttons.map((button) => {
            const { width, height } = button.getBoundingClientRect();
            const { fontSize, fontWeight, borderTopWidth, backgroundColor } = getComputedStyle(button);
            return { width: Math.round(width), height: Math.round(height), fontSize, fontWeight, borderTopWidth, filled: backgroundColor !== 'rgba(0, 0, 0, 0)' && backgroundColor !== 'transparent' };
          })
        );
        expect(one, 'the two answers are drawn alike').toEqual(other);
        const notice = await site.titleOf(at(language, MEASUREMENT.notice));
        await site.question.locator('a').click();
        await page.waitForURL(`${ORIGIN}${at(language, MEASUREMENT.notice)}`);
        // The page writes its title once its code is there and it is drawn.
        await expect(page).toHaveTitle(notice);
        await site.quiet();
        await expect(site.question).toBeVisible();
        await site.again();
        await expect(site.question).toBeVisible();
        expect(site.sent, 'what was sent before an answer').toEqual([]);
        expect(listening, 'what the page wrote or threw').toEqual([]);
      });

      test('a document that does not say whether its visitor is asked asks', async ({ site }) => {
        await site.open(language, null);
        await expect(site.question).toBeVisible();
        expect(site.sent, 'what was sent before an answer').toEqual([]);
      });

      test('one who declines has nothing sent, then or later', async ({ site, listening }) => {
        await site.open(language);
        await site.question.locator('button').first().click();
        await expect(site.question).toHaveCount(0);
        await site.quiet();
        expect(site.sent, 'what was sent after a no').toEqual([]);
        await site.again();
        await expect(site.question).toHaveCount(0);
        expect(site.sent, 'what was sent in the next document').toEqual([]);
        expect(listening, 'what the page wrote or threw').toEqual([]);
      });

      test('one who accepts is measured with the token of the site, from then on and without being asked again', async ({ site, listening }) => {
        await site.open(language);
        await site.question.locator('button').last().click();
        await expect(site.question).toHaveCount(0);
        await expect.poll(() => site.sent, 'what was sent after a yes').toEqual(MEASURED);
        await expect(site.tag).toHaveCount(1);
        await site.again();
        await expect(site.question).toHaveCount(0);
        await expect.poll(() => site.sent, 'what was sent in the next document').toEqual(MEASURED);
        expect(listening, 'what the page wrote or threw').toEqual([]);
      });

      test('one who accepted takes it back at the foot of the page', async ({ page, site, listening }) => {
        await site.open(language);
        await site.question.locator('button').last().click();
        await expect.poll(() => site.sent).toEqual(MEASURED);
        await site.choice.click();
        await expect(site.question).toBeFocused();
        site.sent.length = 0;
        // The script runs: the page is loaded anew, without it.
        await site.leave(() => site.question.locator('button').first().click());
        await expect(site.question).toHaveCount(0);
        await site.again();
        expect(site.sent, 'what was sent once it was taken back').toEqual([]);
        expect(listening, 'what the page wrote or threw').toEqual([]);
      });

      test('one who is not asked is measured from the start, and can say no', async ({ site, listening }) => {
        await site.open(language, 'unasked');
        await expect(site.question).toHaveCount(0);
        await expect.poll(() => site.sent, 'what was sent of a visitor who is not asked').toEqual(MEASURED);
        await expect(site.tag).toHaveCount(1);
        await site.choice.click();
        await expect(site.question).toBeVisible();
        site.sent.length = 0;
        await site.leave(() => site.question.locator('button').first().click());
        await site.again();
        await expect(site.question).toHaveCount(0);
        expect(site.sent, 'what was sent after a no').toEqual([]);
        expect(listening, 'what the page wrote or threw').toEqual([]);
      });

      test('one whose browser keeps nothing is asked wherever they come from, and a no holds', async ({ context, site, listening }) => {
        await context.addInitScript(() => {
          Object.defineProperty(window, 'localStorage', {
            get() {
              throw new DOMException('The storage is closed to this site.', 'SecurityError');
            },
          });
        });
        await site.open(language, 'unasked');
        await expect(site.question).toBeVisible();
        expect(site.sent, 'what was sent before an answer').toEqual([]);
        await site.question.locator('button').last().click();
        await expect.poll(() => site.sent, 'what was sent after a yes').toEqual(MEASURED);
        await site.choice.click();
        site.sent.length = 0;
        await site.leave(() => site.question.locator('button').first().click());
        await expect(site.question).toBeVisible();
        expect(site.sent, 'what was sent after a no').toEqual([]);
        expect(listening, 'what the page wrote or threw').toEqual([]);
      });

      test('the question that was opened again says how things stand, and gives the keyboard back', async ({ site, listening }) => {
        await site.open(language);
        await site.question.locator('button').first().click();
        await site.choice.click();
        const off = await site.question.innerText();
        await site.question.locator('button').last().click();
        await expect(site.choice).toBeFocused();
        await site.choice.click();
        const on = await site.question.innerText();
        expect(on, 'the question says the same whether visits are measured or not').not.toBe(off);
        await site.question.locator('button').last().click();
        await expect.poll(() => site.sent, 'the same answer given twice').toEqual(MEASURED);
        expect(listening, 'what the page wrote or threw').toEqual([]);
      });
    });
  }

  test('at an address that is not the site\'s own the question is asked and nothing is sent', async ({ page, site, listening }) => {
    // The server under test answers here by itself, so the word in the document is its own.
    await page.goto(at(LOCALES[0], START));
    await page.waitForLoadState('networkidle');
    await site.choice.click();
    await site.question.locator('button').last().click();
    await expect(site.question).toHaveCount(0);
    await page.reload();
    await page.waitForLoadState('networkidle');
    expect(site.sent, 'what was sent from another address').toEqual([]);
    expect(listening, 'what the page wrote or threw').toEqual([]);
  });
}

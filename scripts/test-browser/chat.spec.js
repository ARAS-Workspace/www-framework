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
 * The chat with the assistant of the site (src/shared/ai-chat), as a visitor
 * uses it and as its worker meets it.
 *
 * What is held to is what goes out to the worker and what the visitor reads,
 * whatever becomes of the security check, of the session, and of the answer in
 * between: a question that was asked is answered once, a conversation goes on
 * as the one it was, what was written or read stays where it stood, and what
 * went wrong is said in the language of the page.
 *
 * The worker is stood in for by one that keeps to its contract: a session for
 * a passed check, a key for a conversation, an answer as a stream of events.
 * A run spends nothing and leaves nothing on record. The stand-in answers
 * whichever address the build was given, so no test names one. The security
 * check is stood in for as well (stand-ins.js).
 *
 * Much of this is a matter of minutes: a session runs out, a question waits.
 * Nobody waits for them here. The page is given a clock that the test moves
 * on.
 *
 * The page of the chat is found by what the build drew, and its parts are
 * found the way a visitor finds them, by their names and their words, which
 * are read from the files the chat reads them from.
 *
 * A site whose pages hold no chat has one test.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCarbonTexts } from '../lib/carbon-texts.js';
import { documentFile, readSite } from '../lib/site.js';
import { expect, at, settled, ROUTES, LOCALES, DEFAULT_LOCALE, THEMES } from './hydration.js';
import { listen, textsIn, toldOf } from './names.js';
import { PHONES, spinnerOf, test as base, textsOf } from './stand-ins.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** The page the chat stands on, by its document in the build. */
const PAGE = ROUTES.find((route) => {
  const file = path.join(ROOT, 'dist', route, documentFile(THEMES.light, DEFAULT_LOCALE));
  return existsSync(file) && readFileSync(file, 'utf8').includes('class="ai-chat"');
});

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
/** How long the worker lets a session last. */
const SESSION = 15 * MINUTE;
/** A session that runs out while one question is under way: the chat gives it up a minute early. */
const SHORT = 3 * MINUTE;
/** Past the end of a short session. The library gives an answer 150 seconds, and no question here takes that long unless it is what the test is about. */
const PAST_SHORT = 125 * SECOND;

/** One event of an answer, as the worker writes it. */
const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
const said = (...pieces) => [...pieces.map((text) => event('delta', { text })), event('done', {})].join('');
/** What the worker answers when a test does not say. */
const answerTo = (question) => `The answer to ${question}`;

/** A session's token in the form of the worker's: when it was issued stands in it. */
const tokenOf = (count, issued) => `${Buffer.from(JSON.stringify({ iat: Math.floor(issued / SECOND), count })).toString('base64url')}.signature`;

/**
 * The first question to the worker is answered in the page itself, piece by
 * piece as the test hands them over. An answer that is served to the page
 * comes whole: this is how one that is still being written is stood in for.
 */
const IN_PIECES = () => {
  const { fetch } = window;
  window.fetch = (request, init) => {
    if (!new URL(request, window.location.href).pathname.endsWith('/api/v1/chat')) return fetch.call(window, request, init);
    window.fetch = fetch;
    const body = new ReadableStream({
      start: (stream) => {
        window.answer = { write: (text) => stream.enqueue(new TextEncoder().encode(text)) };
        init.signal.addEventListener('abort', () => stream.error(new DOMException('The request was given up.', 'AbortError')));
      },
    });
    return Promise.resolve(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
  };
};

/**
 * Counts, in the page, what the style sheets that shadow roots share are used
 * by whenever one is written anew: the roots on the page, and those that have
 * left it. WebKit crashes over one of the second kind now and then, so they
 * are counted in every engine.
 */
const COUNT_USERS = () => {
  const roots = [];
  window.users = { present: 0, gone: 0 };
  const { attachShadow } = Element.prototype;
  Element.prototype.attachShadow = function (init) {
    const root = attachShadow.call(this, init);
    roots.push(new WeakRef(root));
    return root;
  };
  const { replaceSync } = CSSStyleSheet.prototype;
  CSSStyleSheet.prototype.replaceSync = function (text) {
    for (const root of roots.map((held) => held.deref())) if (root?.adoptedStyleSheets.includes(this)) window.users[root.isConnected ? 'present' : 'gone'] += 1;
    return replaceSync.call(this, text);
  };
};

const test = base.extend({
  /** The chat of the page that is open, and the worker behind it. */
  chat: async ({ context, page, check, listening }, use) => {
    let texts;
    const worker = {
      /** What was asked of it, in the order it was. */
      asked: [],
      /** How long a session lasts. */
      lasts: SESSION,
      /** The sentence a check is turned down with. Null while every check earns a session. */
      refuses: null,
      /** Whether it takes a session that comes with a request, by its number. */
      takes: () => true,
      /** The answer to a question, as the text of a stream. A promise is an answer that takes its time. */
      answers: (question) => said(answerTo(question)),
    };
    const of = (route) => worker.asked.filter((request) => request.route === route);
    const headers = { 'Access-Control-Allow-Origin': '*' };

    await context.route(({ pathname }) => pathname.startsWith('/api/v1/'), async (route) => {
      const request = route.request();
      const { pathname, searchParams } = new URL(request.url());
      const token = request.headers().authorization?.replace('Bearer ', '');
      const asked = { route: pathname.split('/').pop(), language: searchParams.get('locale'), body: request.postDataJSON() };
      const refuse = (status, type, message) => route.fulfill({ status, headers, json: { error: { type, message } } });
      worker.asked.push(asked);
      if (asked.route === 'session') {
        if (worker.refuses !== null) return refuse(403, 'TURNSTILE_FAILED', worker.refuses);
        const issued = Date.now();
        return route.fulfill({ headers, json: { token: tokenOf(of('session').length, issued), expiresAt: Math.floor(issued / SECOND) * SECOND + worker.lasts } });
      }
      const { count } = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString());
      if (!worker.takes(count)) return refuse(401, 'SESSION_EXPIRED', 'The worker does not take the session.');
      if (asked.route === 'conversation') return route.fulfill({ headers, json: { key: `key-${of('conversation').length}` } });
      const body = await worker.answers(asked.body.messages.at(-1).content);
      // The page may have given the question up in the meantime.
      return route.fulfill({ headers: { ...headers, 'Content-Type': 'text/event-stream' }, body }).catch(() => {});
    });

    /** How often a text stands on the screen. What is said to a screen reader alone is drawn a pixel wide, and is not counted. */
    const standing = (text) =>
      page.getByText(text).evaluateAll((all) => all.filter((element) => element.checkVisibility({ visibilityProperty: true }) && element.getBoundingClientRect().width > 1).length);
    const chat = {
      worker,
      /** What was asked of the worker at one of its addresses. */
      of,
      /** The field a question is written in. */
      get field() {
        return page.getByLabel(texts.carbon.input_ariaLabel);
      },
      open: async (language) => {
        texts = textsOf('src/shared/ai-chat', language);
        await check.opened(at(language, PAGE));
      },
      /** Writes a question and sends it. The click waits until the chat can be reached. */
      ask: async (question) => {
        await chat.field.click();
        await page.keyboard.type(question);
        await page.keyboard.press('Enter');
      },
      reads: (text, times = 1) => expect.poll(() => standing(text), `how often "${text}" stands on the screen`).toBe(times),
      /** What the page wrote or threw. The browser's own line about a request the worker turned down is not the page's. */
      written: () => listening.filter((line) => !line.includes('the server responded with a status of')),
    };
    await use(chat);
  },
});

if (PAGE === undefined) {
  test('a site whose pages hold no chat names no worker of one', () => {
    expect(JSON.stringify(readSite(ROOT).contentSecurityPolicy)).not.toContain('AI_WORKER');
  });
} else {
  for (const language of LOCALES) {
    const t = textsOf('src/shared/ai-chat', language);

    test.describe(`the chat, in ${language}`, () => {
      test('questions are answered in one conversation, which the next document goes on with', async ({ page, chat }) => {
        await chat.open(language);
        await chat.ask('one');
        await chat.reads(answerTo('one'));
        await chat.ask('two');
        await chat.reads(answerTo('two'));
        await page.reload();
        await chat.reads(answerTo('one'));
        await chat.reads(answerTo('two'));
        await chat.ask('three');
        await chat.reads(answerTo('three'));
        const conversation = ['one', 'two', 'three'].flatMap((question) => [
          { role: 'user', content: question },
          { role: 'assistant', content: answerTo(question) },
        ]);
        expect(chat.of('chat').map(({ body }) => body)).toEqual([1, 3, 5].map((length) => ({ conversation: 'key-1', messages: conversation.slice(0, length), locale: language })));
        expect(chat.of('session').map(({ body }) => body), 'a session for each document').toEqual([1, 1].map((count) => ({ turnstileToken: `pass-${count}`, locale: language })));
        expect(chat.of('conversation'), 'the keys that were asked for').toHaveLength(1);
        expect(new Set(chat.worker.asked.map((request) => request.language)), 'the language of the requests').toEqual(new Set([language]));
        expect(chat.written()).toEqual([]);
      });

      test('a check whose script does not come is said, and the button asks for it again', async ({ page, check, chat }) => {
        check.lose();
        await chat.open(language);
        await chat.reads(t.errors.turnstileLoad);
        const asked = check.asked;
        await page.getByRole('button', { name: t.retry }).click();
        await expect.poll(() => check.asked, 'how often the script was asked for').toBe(asked + 1);
        await chat.reads(t.errors.turnstileLoad);
        check.find();
        await page.getByRole('button', { name: t.retry }).click();
        await chat.ask('one');
        await chat.reads(answerTo('one'));
        await chat.reads(t.errors.turnstileLoad, 0);
        expect(chat.written()).toEqual([]);
      });

      test('a check that fails is said, and the button brings a new one', async ({ page, check, chat }) => {
        await check.wait();
        await chat.open(language);
        await expect(check.widget).toBeVisible();
        await check.fail();
        await chat.reads(t.errors.turnstile);
        // The button answers to the keyboard as well.
        await page.getByRole('button', { name: t.retry }).press('Enter');
        await chat.reads(t.errors.turnstile, 0);
        await expect(check.widget).toHaveCount(1);
        await check.pass();
        await chat.ask('one');
        await chat.reads(answerTo('one'));
        expect(chat.written()).toEqual([]);
      });

      test('a question no session comes for is given up after two minutes, and the next one is answered', async ({ page, check, chat }) => {
        chat.worker.takes = (session) => session > 1;
        await page.clock.install();
        await chat.open(language);
        await expect(chat.field).toBeFocused();
        await check.wait();
        await chat.ask('one');
        await expect(check.widget).toBeVisible();
        const over = `${t.expired.title}. ${t.expired.text}`;
        await page.clock.fastForward(90 * SECOND);
        await settled(page);
        await chat.reads(over, 0);
        await page.clock.fastForward(32 * SECOND);
        await chat.reads(over);
        await check.pass();
        await chat.ask('two');
        await chat.reads(answerTo('two'));
        expect(chat.written()).toEqual([]);
      });

      test('an answer that never comes is given up, in the words of the page', async ({ page, chat }) => {
        chat.worker.answers = () => new Promise(() => {});
        await page.addInitScript(listen);
        await page.clock.install();
        await chat.open(language);
        await chat.ask('one');
        await expect.poll(() => chat.of('chat').length, 'the questions the worker has').toBe(1);
        await page.clock.fastForward(155 * SECOND);
        await chat.reads(t.carbon.errors_singleMessage);
        await expect.poll(async () => (await toldOf(page)).join('\n'), 'what a screen reader is told').toContain(t.carbon.errors_ariaMessageFailed);
        // The library writes lines of its own about it.
        expect(chat.written().filter((line) => !line.includes('[Chat] An error'))).toEqual([]);
      });
    });
  }

  const language = DEFAULT_LOCALE;
  const t = textsOf('src/shared/ai-chat', language);

  test.describe('the place of the chat', () => {
    const spinner = (page, told = true) => spinnerOf(page, language, told);

    test('is as large before the chat is there as with it, and says that it is on its way', async ({ page, check, chat }) => {
      let letCome;
      const held = new Promise((resolve) => (letCome = resolve));
      await page.route(({ pathname }) => pathname.endsWith('.js'), async (route) => {
        await held;
        await route.fallback();
      });
      await check.wait();
      await page.goto(at(language, PAGE), { waitUntil: 'commit' });
      await expect(spinner(page)).toBeVisible();
      // Nobody sees the page before its styles are there, and a test may.
      await page.waitForFunction(() => [...document.querySelectorAll('link[rel="stylesheet"]')].every(({ sheet }) => sheet !== null));
      const place = page.locator('.ai-chat');
      const before = await place.boundingBox();
      letCome();
      await expect(check.widget).toBeVisible();
      await expect(page.getByLabel(t.carbon.input_ariaLabel)).toBeVisible();
      expect(await place.boundingBox()).toEqual(before);
      expect(chat.written()).toEqual([]);
    });

    test('holds the card of the check in one size, with a spinner until the widget has something to show', async ({ page, check, chat }) => {
      const card = page.locator('.ai-chat__check-card');
      const letCome = check.hold();
      await check.wait();
      check.empty();
      await chat.open(language);
      await expect(spinner(page)).toBeVisible();
      const before = await card.boundingBox();
      await letCome();
      await expect(check.widget, 'the widget, with nothing in it').toBeAttached();
      await expect(spinner(page), 'the spinner, for a screen reader').toHaveCount(0);
      await expect(spinner(page, false), 'the spinner, on the screen').toBeVisible();
      expect(await card.boundingBox(), 'the card around a widget with nothing in it').toEqual(before);
      await check.fill();
      expect(await card.boundingBox(), 'the card around the widget').toEqual(before);
      const [within, around] = [await spinner(page, false).boundingBox(), await check.widget.boundingBox()];
      const covered = await check.widget.evaluate((widget, [x, y]) => document.elementFromPoint(x, y) === widget, [within.x + within.width / 2, within.y + within.height / 2]);
      expect(covered, `the widget (${JSON.stringify(around)}) stands over the spinner (${JSON.stringify(within)})`).toBe(true);
      await check.pass();
      await expect(card).toHaveCount(0);
      expect(chat.written()).toEqual([]);
    });

    test('keeps neither the spinner nor an empty place in the card once the script did not come', async ({ page, check, chat }) => {
      check.lose();
      await chat.open(language);
      await chat.reads(t.errors.turnstileLoad);
      await expect(spinner(page, false)).toHaveCount(0);
      const [said, button] = [await page.getByRole('alert').boundingBox(), await page.getByRole('button', { name: t.retry }).boundingBox()];
      expect(button.y - said.y - said.height, 'the room between what is said and the button').toBeLessThan(40);
    });

    test('leaves no style behind when the visitor goes to another page and comes back', async ({ page, chat }) => {
      await page.addInitScript(COUNT_USERS);
      await chat.open(language);
      await chat.ask('one');
      await chat.reads(answerTo('one'));
      const others = ROUTES.filter((route) => route !== PAGE).map((route) => at(language, route));
      for (const time of ['first', 'second']) {
        await page.evaluate((known) => [...document.querySelectorAll('a')].find((link) => known.includes(link.pathname)).click(), others);
        await expect(page.locator('.ai-chat'), `the chat, left for the ${time} time`).toHaveCount(0);
        await page.goBack();
        await chat.reads(answerTo('one'));
      }
      const { present, gone } = await page.evaluate(() => window.users);
      expect(present, 'the users of a sheet that was written anew').toBeGreaterThan(0);
      expect(gone, 'those among them that had left the page').toBe(0);
      expect(chat.written()).toEqual([]);
    });

    test('shows the widget whole on a phone of any width, no wider than what is said over it, and in its own size where there is room', async ({ page, check, chat }) => {
      await check.wait();
      await chat.open(language);
      await expect(check.widget).toBeVisible();
      await check.fail();
      await chat.reads(t.errors.turnstile);
      const said = page.getByRole('alert');
      const card = page.locator('.ai-chat__check-card');
      const less = {};
      const narrow = {};
      for (const width of PHONES) {
        const { cut, squeezed, drawn } = await check.seenAt(width);
        // The card has four pixels left at each side of a widget that fills it.
        const room = Math.min(300, (await card.evaluate(({ clientWidth }) => clientWidth)) - 8);
        if (cut > 0 || squeezed > 0 || room - drawn > 1) less[width] = { cut, squeezed, room, drawn };
        const missing = Math.round(drawn - (await said.boundingBox()).width);
        if (missing > 0) narrow[width] = missing;
      }
      expect(less, 'the widget that is cut off, squeezed or narrower than it could be, by the width of the screen').toEqual({});
      expect(narrow, 'the pixels what is said is narrower than the widget, by the width of the screen').toEqual({});
      expect(await check.seenAt(1280)).toEqual({ cut: 0, squeezed: 0, drawn: 300 });
      expect(chat.written()).toEqual([]);
    });
  });

  test.describe('the security check', () => {
    test('a script that hangs is said after ten seconds, and opens the chat when it comes after all', async ({ page, check, chat }) => {
      const letCome = check.hold();
      await check.wait();
      await page.clock.install();
      await chat.open(language);
      await page.clock.fastForward(10 * SECOND);
      await chat.reads(t.errors.turnstileLoad);
      await letCome();
      await expect(check.widget).toBeVisible();
      await chat.reads(t.errors.turnstileLoad, 0);
      await check.pass();
      await chat.ask('one');
      await chat.reads(answerTo('one'));
      expect(chat.written()).toEqual([]);
    });

    test('the button does not wait for a script that hangs: it asks for it anew', async ({ page, check, chat }) => {
      check.hold();
      await page.clock.install();
      await chat.open(language);
      await page.clock.fastForward(10 * SECOND);
      await chat.reads(t.errors.turnstileLoad);
      check.find();
      await page.getByRole('button', { name: t.retry }).click();
      await chat.ask('one');
      await chat.reads(answerTo('one'));
      expect(chat.written()).toEqual([]);
    });

    test('the chat cannot be reached before the check is passed, and takes the keyboard once it is', async ({ page, check, chat }) => {
      await check.wait();
      await chat.open(language);
      await expect(check.widget).toBeVisible();
      await expect(chat.field).toBeVisible();
      const { x, y, width, height } = await chat.field.boundingBox();
      await page.mouse.click(x + width / 2, y + height / 2);
      await expect(chat.field, 'the field, after a click on it').not.toBeFocused();
      await chat.field.focus();
      await expect(chat.field, 'the field, after the keyboard was led to it').not.toBeFocused();
      await check.pass();
      await expect(check.widget).toHaveCount(0);
      await expect(chat.field).toBeFocused();
      expect(chat.written()).toEqual([]);
    });

    test('a check the worker turns down is tried again, each time after a longer wait', async ({ page, check, chat }) => {
      chat.worker.refuses = 'The worker does not take the check.';
      await page.clock.install();
      await chat.open(language);
      await chat.reads(chat.worker.refuses);
      const tried = async () => {
        await page.clock.fastForward(20 * SECOND);
        return chat.of('session').length;
      };
      await expect.poll(tried, { message: 'the sessions that were asked for', intervals: [100] }).toBeGreaterThanOrEqual(5);
      // The waits are those of the page's own clock: at once the first time, then longer each time.
      const passed = await check.passed();
      for (const [index, wait] of [0, 5, 15, 60].entries()) {
        expect(passed[index + 1] - passed[index], `the wait before try ${index + 2}`).toBeGreaterThanOrEqual(wait * SECOND);
      }
      // A token is good for one use, so each try brings another.
      const tokens = chat.of('session').map(({ body }) => body.turnstileToken);
      expect(new Set(tokens).size, 'the tokens that were handed over').toBe(tokens.length);
      chat.worker.refuses = null;
      await page.getByRole('button', { name: t.retry }).click();
      await chat.ask('one');
      await chat.reads(answerTo('one'));
      expect(chat.written()).toEqual([]);
    });

    test('a session that is over as it comes is said to have failed, and no other is asked for', async ({ page, chat }) => {
      chat.worker.lasts = 0;
      await page.clock.install();
      await chat.open(language);
      await chat.reads(t.errors.sessionFailed);
      await page.clock.fastForward(5 * MINUTE);
      await settled(page);
      expect(chat.of('session')).toHaveLength(1);
      expect(chat.written()).toEqual([]);
    });
  });

  test.describe('a session that runs out', () => {
    test('while a question is written: the conversation and the half question stay, and the visitor goes on writing', async ({ page, check, chat }) => {
      chat.worker.lasts = SHORT;
      await page.clock.install();
      await chat.open(language);
      await chat.ask('one');
      await chat.reads(answerTo('one'));
      await check.wait();
      await chat.field.click();
      await page.keyboard.type('half a');
      await page.clock.fastForward(PAST_SHORT);
      await expect(check.widget).toBeVisible();
      await chat.reads(t.expired.title);
      await chat.reads(answerTo('one'));
      await expect(chat.field).toHaveText('half a');
      await page.keyboard.type('lost');
      await page.keyboard.press('Backspace');
      await expect(chat.field, 'the question, after keys that were pressed under the check').toHaveText('half a');
      await check.pass();
      await expect(check.widget).toHaveCount(0);
      await expect(chat.field).toBeFocused();
      await page.keyboard.type(' question');
      await page.keyboard.press('Enter');
      await chat.reads(answerTo('half a question'));
      const [first, second] = chat.of('chat').map(({ body }) => body);
      expect(second.conversation, 'the conversation that goes on').toBe(first.conversation);
      expect(second.messages.map(({ content }) => content)).toEqual(['one', answerTo('one'), 'half a question']);
      expect(chat.written()).toEqual([]);
    });

    for (const [where, holder] of [['on a link', 'link'], ['nowhere', null]]) {
      test(`while the keyboard is ${where}: the next one leaves it there`, async ({ page, chat }) => {
        chat.worker.lasts = SHORT;
        await page.clock.install();
        await chat.open(language);
        await expect(chat.field).toBeFocused();
        if (holder) await page.getByRole(holder).first().focus();
        else await chat.field.blur();
        const held = () => page.evaluate(() => (document.activeElement === document.body ? null : document.activeElement.outerHTML));
        const before = await held();
        expect(before === null, 'nothing holds the keyboard').toBe(holder === null);
        await page.clock.fastForward(PAST_SHORT);
        await expect.poll(() => chat.of('session').length, 'the sessions that were asked for').toBe(2);
        await settled(page);
        expect(await held(), 'what holds the keyboard').toBe(before);
        expect(await page.evaluate(() => window.scrollY), 'how far the page was scrolled').toBe(0);
        expect(chat.written()).toEqual([]);
      });
    }

    test('while an answer is awaited: the check comes up once it is read', async ({ page, check, chat }) => {
      let answer;
      chat.worker.lasts = SHORT;
      chat.worker.answers = () => new Promise((resolve) => (answer = resolve));
      await page.clock.install();
      await chat.open(language);
      await expect(chat.field).toBeFocused();
      await check.wait();
      await chat.ask('one');
      await expect.poll(() => chat.of('chat').length, 'the questions the worker has').toBe(1);
      await page.clock.fastForward(PAST_SHORT);
      await settled(page);
      await expect(check.widget, 'the check over an answer that is under way').toHaveCount(0);
      answer(said('to the ', 'last word'));
      await expect(check.widget).toBeVisible();
      await chat.reads('to the last word');
      await check.pass();
      chat.worker.answers = (question) => said(answerTo(question));
      await chat.ask('two');
      await chat.reads(answerTo('two'));
      expect(chat.of('chat').at(-1).body.messages.map(({ content }) => content)).toEqual(['one', 'to the last word', 'two']);
      expect(chat.written()).toEqual([]);
    });

    test('while an answer is awaited that is cut short: what there is of it stays, with the reason', async ({ page, check, chat }) => {
      let answer;
      chat.worker.lasts = SHORT;
      chat.worker.answers = () => new Promise((resolve) => (answer = resolve));
      await page.clock.install();
      await chat.open(language);
      await expect(chat.field).toBeFocused();
      await check.wait();
      await chat.ask('one');
      await expect.poll(() => chat.of('chat').length, 'the questions the worker has').toBe(1);
      await page.clock.fastForward(PAST_SHORT);
      answer(event('delta', { text: 'as far as it' }) + event('incomplete', { reason: 'length', message: 'The answer reached its length.' }));
      await expect(check.widget).toBeVisible();
      await check.pass();
      await expect(check.widget).toHaveCount(0);
      await settled(page);
      await chat.reads('as far as it');
      await chat.reads('The answer reached its length.');
      expect(chat.written()).toEqual([]);
    });

    test('while an answer is written that the visitor stops: what there is of it stays, and is no part of the conversation', async ({ page, check, chat }) => {
      chat.worker.lasts = SHORT;
      await page.clock.install();
      await page.addInitScript(IN_PIECES);
      await chat.open(language);
      await expect(chat.field).toBeFocused();
      await check.wait();
      await chat.ask('one');
      await page.waitForFunction(() => window.answer !== undefined);
      await page.evaluate((piece) => window.answer.write(piece), event('delta', { text: 'as far as it' }));
      await chat.reads('as far as it');
      await page.clock.fastForward(PAST_SHORT);
      await settled(page);
      await expect(check.widget, 'the check over an answer that is being written').toHaveCount(0);
      await page.getByRole('button', { name: t.carbon.input_stopResponse }).click();
      await expect(check.widget).toBeVisible();
      await check.pass();
      await chat.ask('two');
      await chat.reads(answerTo('two'));
      await chat.reads('as far as it');
      expect(chat.of('chat').at(-1).body.messages.map(({ content }) => content)).toEqual(['two']);
      expect(chat.written()).toEqual([]);
    });

    test('while the computer sleeps: the question asked after it waits for the next session and goes out by itself', async ({ page, check, chat }) => {
      await page.clock.install();
      await chat.open(language);
      await expect(chat.field).toBeFocused();
      await check.wait();
      // The time went by, and no timer of the page was run.
      await page.clock.setSystemTime(Date.now() + 2 * SESSION);
      await chat.ask('one');
      await expect(check.widget).toBeVisible();
      await chat.reads(/^one$/);
      await check.pass();
      await chat.reads(answerTo('one'));
      expect(chat.of('chat')).toHaveLength(1);
      expect(chat.written()).toEqual([]);
    });
  });

  test.describe('a session the worker does not take', () => {
    test('the question goes out once more with the next one, and stands there once', async ({ chat }) => {
      chat.worker.takes = (session) => session > 1;
      await chat.open(language);
      await chat.ask('one');
      await chat.reads(answerTo('one'));
      await chat.reads(/^one$/);
      await chat.ask('two');
      await chat.reads(answerTo('two'));
      expect(chat.of('chat').map(({ body }) => body.messages.map(({ content }) => content))).toEqual([['one'], ['one', answerTo('one'), 'two']]);
      expect(chat.of('session')).toHaveLength(2);
      expect(chat.written()).toEqual([]);
    });

    test('nor the next one: the question ends with the word of the worker, and is not sent again', async ({ page, chat }) => {
      chat.worker.takes = () => false;
      await chat.open(language);
      await chat.ask('one');
      await chat.reads('The worker does not take the session.');
      await settled(page, { still: 2 * SECOND });
      expect(chat.of('conversation')).toHaveLength(2);
      expect(chat.written()).toEqual([]);
    });
  });

  test.describe('the clock of the visitor', () => {
    for (const [how, ahead] of [['twenty minutes ahead', 20], ['an hour behind', -60]]) {
      test(`${how}: a session lasts as long as the worker gave it`, async ({ page, chat }) => {
        await page.clock.install({ time: Date.now() + ahead * MINUTE });
        await chat.open(language);
        await chat.ask('one');
        await chat.reads(answerTo('one'));
        await page.clock.fastForward(SESSION - 2 * MINUTE);
        await settled(page);
        expect(chat.of('session'), 'the sessions before the first one is over').toHaveLength(1);
        await page.clock.fastForward(MINUTE);
        await expect.poll(() => chat.of('session').length, 'the sessions once the first one is over').toBe(2);
        await chat.ask('two');
        await chat.reads(answerTo('two'));
        expect(chat.written()).toEqual([]);
      });
    }
  });

  test.describe('the words of the library', () => {
    /** The language of the pack the library ships with. */
    const PACK_LANGUAGE = 'en';
    /**
     * The library has a text for the marks that fold a block of code, and
     * draws its own English ones whatever it is given (@carbon/ai-chat 1.17).
     * A version that takes ours makes the test fail: then they are given to it
     * and taken out of here.
     */
    const NOT_TAKEN = ['codeSnippet_foldCollapse', 'codeSnippet_foldExpand'];
    /** An answer with what a model may write in one: a list, a table of more rows than are shown at once, a long block of code that can be folded and a link. */
    const RICH = [
      '- bir\n- iki\n',
      `| ad | oran |\n|---|---|\n${Array.from({ length: 14 }, (_, row) => `| satır${row} | %${row} |`).join('\n')}\n`,
      `\`\`\`js\nfunction hesap() {\n${Array.from({ length: 24 }, (_, line) => `  satir(${line});`).join('\n')}\n}\n\`\`\`\n`,
      '[bağlantı](https://example.com)\n\nson söz',
    ].join('\n');

    /**
     * A text of the pack as it may stand in a page, as a pattern: its places
     * are filled, and where it counts it stands in one of its forms.
     */
    const asItStands = (text) => {
      let pattern = '';
      for (let from = 0; from < text.length; ) {
        if (text[from] !== '{') {
          pattern += text[from].replace(/[.*+?^$()|[\]\\]/, '\\$&');
          from += 1;
          continue;
        }
        let depth = 0;
        let to = from;
        do {
          if (text[to] === '{') depth += 1;
          if (text[to] === '}') depth -= 1;
          to += 1;
        } while (depth > 0);
        const place = text.slice(from + 1, to - 1);
        // "one {page} other {pages}": the forms are what stands in the braces.
        const forms = /, (?:plural|select), /.test(place) ? [...place.matchAll(/\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map(([, form]) => asItStands(form)) : ['.+'];
        pattern += `(?:${forms.join('|')})`;
        from = to;
      }
      return pattern;
    };

    for (const language of LOCALES.filter((name) => name !== PACK_LANGUAGE)) {
      test(`are those of the page, in ${language}, on the screen and for a screen reader`, async ({ page, chat }) => {
        const t = textsOf('src/shared/ai-chat', language).carbon;
        const { pack } = await readCarbonTexts(ROOT, Object.keys(t));
        const met = new Set();
        const meet = async () => {
          await settled(page);
          for (const text of await textsIn(page.locator('.ai-chat'))) met.add(text);
        };
        await page.addInitScript(listen);
        await page.clock.install();
        chat.worker.answers = () => said(RICH);
        await chat.open(language);
        await chat.ask('bir');
        await chat.reads('son söz');
        await meet();
        await page.reload();
        await chat.reads('son söz');
        await meet();
        chat.worker.answers = () => new Promise(() => {});
        await chat.ask('iki');
        await expect.poll(() => chat.of('chat').length, 'the questions the worker has').toBe(2);
        await page.clock.fastForward(155 * SECOND);
        await chat.reads(t.errors_singleMessage);
        await meet();
        await page.getByRole('button', { name: t.buttons_restart }).click();
        await chat.reads('son söz', 0);
        await meet();
        const told = await toldOf(page);
        const english = Object.entries(pack).filter(([, text]) => {
          const standing = asItStands(text);
          // One that is nothing but places says nothing in any language.
          if (!/\p{L}{2}/u.test(standing)) return false;
          const whole = new RegExp(`^${standing}$`);
          // Several words are told in one breath. A single word is looked for on its own alone.
          const among = /\p{L}\s+\p{L}/u.test(standing) ? new RegExp(`(^|\\s)${standing}(\\s|$)`) : whole;
          return [...met].some((words) => whole.test(words)) || told.some((words) => among.test(words));
        });
        const line = ([key, text]) => `${key}: ${text}`;
        expect(english.map(line), 'what the chat says in the words of the English pack').toEqual(NOT_TAKEN.map((key) => line([key, pack[key]])));
      });
    }
  });

  test.describe('the numbers of a list', () => {
    /** The mark the browser draws before the line a text stands on, and whether the line counts for itself as well. Null where no list holds it. */
    const markOf = (page, text) =>
      page.getByText(text, { exact: true }).evaluateAll((all) => {
        const line = all.find((element) => element.getBoundingClientRect().width > 1);
        let item = line;
        while (item && getComputedStyle(item).display !== 'list-item') item = item.parentElement ?? item.getRootNode().host;
        return item ? { mark: getComputedStyle(item).listStyleType, counts: getComputedStyle(item, '::before').content.includes('counter') } : null;
      });
    const NUMBERED = { apple: '3. ', pear: '5. ', fig: '6. ', plum: '12) ' };

    test('stand as they were written, in a question and in an answer, now and in the next document', async ({ page, chat }) => {
      chat.worker.answers = () => said('3. apple\n5. pear\n6. [x] fig\n\nand\n\n12) plum\n\nand\n\n- grape\n');
      await chat.open(language);
      await chat.ask('6. region');
      for (const when of ['as they come', 'in the next document']) {
        await chat.reads('plum');
        await chat.reads('grape');
        expect(await markOf(page, 'region'), `the question, ${when}`).toEqual({ mark: '"6. "', counts: false });
        for (const [text, mark] of Object.entries(NUMBERED)) expect(await markOf(page, text), `${text}, ${when}`).toEqual({ mark: `"${mark}"`, counts: false });
        // The marks that are written for a line stand in quotes. A line without a number has the mark of the library.
        expect((await markOf(page, 'grape')).mark, `a line without a number, ${when}`).not.toMatch(/"|decimal/);
        await page.reload();
      }
      expect(chat.written()).toEqual([]);
    });
  });
}

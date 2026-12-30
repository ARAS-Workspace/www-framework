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
 * What a screen reader alone is told on a page is in the language of the page
 * (names.js). Every page of the route list is opened in every language, and a
 * name that is the same in two of them is a fault.
 *
 * Some are the same with reason: a company's own name, or a word a library
 * writes and takes no other for. The site lists them with the reason in
 * scripts/test-browser/same-names.json. A name that is listed and that no page
 * holds any more is a fault as well, so the list says how things stand.
 *
 * A page is read as it stands once it has gone quiet. What it draws only after
 * something is done on it is not seen here. The chat is held to its own
 * measure (chat.spec.js).
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, settled, at, ROUTES, LOCALES } from './hydration.js';
import { namesOf, sameNames } from './names.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const LIST = 'scripts/test-browser/same-names.json';
/** @type {{ name: string, why: string }[]} */
const known = existsSync(path.join(ROOT, LIST)) ? JSON.parse(readFileSync(path.join(ROOT, LIST), 'utf8')) : [];

test.skip(({ browserName }) => browserName !== 'chromium', 'a page has the same names in every browser');
test.skip(LOCALES.length < 2, 'a site in one language has nothing to compare');

test('what a screen reader alone is told is in the language of the page', async ({ context }) => {
  test.setTimeout(180_000);
  const met = new Map();
  const queue = [...ROUTES];
  const walk = async () => {
    const page = await context.newPage();
    for (let route; (route = queue.shift()) !== undefined; ) {
      const readings = [];
      for (const language of LOCALES) {
        await page.goto(at(language, route));
        await settled(page);
        readings.push(await namesOf(page));
      }
      for (const name of sameNames(readings)) met.set(name, [...(met.get(name) ?? []), route]);
    }
  };
  await Promise.all(Array.from({ length: 4 }, walk));

  const listed = known.map(({ name }) => name);
  expect(known.filter(({ why }) => !why).map(({ name }) => name), `the names ${LIST} gives no reason for`).toEqual([]);
  expect([...met].filter(([name]) => !listed.includes(name)).map(([name, routes]) => `"${name}" on ${routes.join(', ')}`), 'the names that are the same in two languages').toEqual([]);
  expect(listed.filter((name) => !met.has(name)), `the names ${LIST} lists and no page holds any more`).toEqual([]);
});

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

import { readFileSync } from 'node:fs';
import path from 'node:path';

/** The file the site's values stand in, from the repository's root. */
export const SITE_FILE = 'src/local/site.json';

/**
 * @typedef {Object} Site
 * @property {string} url  The address the site is served at.
 * @property {string[]} locales  The locales the site is served in, in the site's own order.
 * @property {string} defaultLocale  The locale the bare address serves.
 * @property {{ light: string, dark: string }} themes  The two themes. The light one is what a first visit gets.
 * @property {string} timeZone  The time zone the dates of the content are written in, by its name in the IANA database.
 */

/**
 * Whether the runtime takes a name as a time zone.
 *
 * @param {string} name
 * @returns {boolean}
 */
function knownZone(name) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/**
 * The values of the site, read from the one file the application reads them
 * from too (src/local/site.ts). The application holds each language and theme
 * to the names the shared modules know. Here the file is held to what the
 * build tools take from it: a value that is missing or of another kind stops
 * the tool with the name of the value, before anything is written with it.
 *
 * @param {string} root  Absolute path to the repository's root.
 * @returns {Site}
 */
export function readSite(root) {
  const site = JSON.parse(readFileSync(path.join(root, SITE_FILE), 'utf8'));
  const text = (/** @type {unknown} */ value) => typeof value === 'string' && value.length > 0;
  const problems = [];
  if (!text(site.url) || !/^https?:\/\/[^/]/.test(site.url)) problems.push('url is not an address');
  if (!Array.isArray(site.locales) || site.locales.length === 0 || !site.locales.every(text)) {
    problems.push('locales is not a list of names');
  } else if (!site.locales.includes(site.defaultLocale)) {
    problems.push('defaultLocale is not one of locales');
  }
  if (!text(site.themes?.light) || !text(site.themes?.dark)) problems.push('themes does not name a light and a dark theme');
  if (!text(site.timeZone) || !knownZone(site.timeZone)) problems.push('timeZone is not a time zone the runtime knows');
  if (problems.length > 0) throw new Error(`${SITE_FILE}: ${problems.join(', ')}`);
  return site;
}

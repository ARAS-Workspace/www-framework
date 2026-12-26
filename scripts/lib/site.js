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

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { SITE_DIRECTIVES } from './csp.js';

/** The file the site's values stand in, from the repository's root. */
export const SITE_FILE = 'src/local/site.json';
/** The file the languages of the shared modules stand in: a key of it is a language. */
export const LANGUAGES_FILE = 'src/shared/i18n/languages.json';

/**
 * @typedef {Object} Site
 * @property {string} url  The address the site is served at.
 * @property {string[]} locales  The locales the site is served in: the languages of the shared modules, in the order their file names them.
 * @property {string} defaultLocale  The locale an address that names none is sent to. No page is served by it.
 * @property {string} sourceLocale  The locale of a file with no locale in its name: index.mdx and seo.json in the sources, index.html in the build.
 * @property {{ light: string, dark: string }} themes  The two themes. The light one is what a first visit gets.
 * @property {string} timeZone  The time zone the dates of the content are written in, by its name in the IANA database.
 * @property {string[]} unlistedRoutes  The routes of the site its site map leaves out. None where the file does not name the value.
 * @property {Redirect[]} redirects  The addresses that are no page and lead to one. None where the file does not name the value.
 * @property {Record<string, string[]>} contentSecurityPolicy  The sources the site adds to the policy of its documents (lib/csp.js), by directive. None where the file does not name the value.
 */

/**
 * An address that is no page of the site and the page it leads to: one that
 * moved for good (308), or one another page stands in for (307).
 *
 * @typedef {{ from: string, to: string, status: 307 | 308 }} Redirect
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
 * The redirects as the site's file names them, from address to address under
 * "permanent" and "temporary".
 *
 * @param {any} named
 * @returns {Redirect[] | null} null when the file names something else there
 */
function readRedirects(named) {
  const { permanent = {}, temporary = {}, ...rest } = named ?? {};
  const route = (/** @type {unknown} */ value) => typeof value === 'string' && /^\/.*[^/]$|^\/$/.test(value);
  const list = [permanent, temporary].flatMap((held, index) =>
    Object.entries(held ?? {}).map(([from, to]) => ({ from, to, status: /** @type {307 | 308} */ (index === 0 ? 308 : 307) }))
  );
  return Object.keys(rest).length === 0 && list.every(({ from, to }) => route(from) && route(to)) ? list : null;
}

/**
 * The sources the site adds to the policy of its documents, by directive. A
 * source is one word: a directive and the next source would stand in it.
 *
 * @param {any} named
 * @returns {Record<string, string[]> | null} null when the file names something else there
 */
function readPolicy(named) {
  if (named === null || typeof named !== 'object' || Array.isArray(named)) return null;
  const source = (/** @type {unknown} */ value) => typeof value === 'string' && /^[^\s;,]+$/.test(value);
  const known = Object.entries(named).every(([directive, sources]) => SITE_DIRECTIVES.includes(directive) && Array.isArray(sources) && sources.every(source));
  return known ? named : null;
}

/**
 * The names of the languages the shared modules carry their text in: the keys
 * of their own file, in the order the file names them.
 *
 * @param {string} root  Absolute path to the repository's root.
 * @returns {string[]}
 */
function readLanguages(root) {
  const languages = JSON.parse(readFileSync(path.join(root, LANGUAGES_FILE), 'utf8'));
  const names = languages !== null && typeof languages === 'object' && !Array.isArray(languages) ? Object.keys(languages) : [];
  if (names.length === 0) throw new Error(`${LANGUAGES_FILE}: names no language`);
  return names;
}

/**
 * The values of the site, read from the one file the application reads them
 * from too (src/local/site.ts), and the languages it is served in. Those are
 * not the site's to name: they are the languages of the shared modules, in
 * the order their file names them, the way the application lists them
 * (src/shared/i18n/locale.ts). The application holds the default language
 * and each theme to the names the shared modules know. Here the
 * file is held to what the build tools take from it: a value that is missing
 * or of another kind stops the tool with the name of the value, before
 * anything is written with it. A list of locales in the site's file stops
 * the tool too: nothing would read that list.
 *
 * @param {string} root  Absolute path to the repository's root.
 * @returns {Site}
 */
export function readSite(root) {
  const site = JSON.parse(readFileSync(path.join(root, SITE_FILE), 'utf8'));
  const languages = readLanguages(root);
  const text = (/** @type {unknown} */ value) => typeof value === 'string' && value.length > 0;
  const problems = [];
  if (!text(site.url) || !/^https?:\/\/[^/]/.test(site.url)) problems.push('url is not an address');
  if (site.locales !== undefined) problems.push(`locales is not read from this file: the site is served in the languages of ${LANGUAGES_FILE}`);
  if (!languages.includes(site.defaultLocale)) problems.push(`defaultLocale is not one of the languages of ${LANGUAGES_FILE}`);
  if (!languages.includes(site.sourceLocale)) problems.push(`sourceLocale is not one of the languages of ${LANGUAGES_FILE}`);
  if (!text(site.themes?.light) || !text(site.themes?.dark)) problems.push('themes does not name a light and a dark theme');
  if (!text(site.timeZone) || !knownZone(site.timeZone)) problems.push('timeZone is not a time zone the runtime knows');
  const unlistedRoutes = site.unlistedRoutes ?? [];
  if (!Array.isArray(unlistedRoutes) || !unlistedRoutes.every((route) => text(route) && route.startsWith('/'))) problems.push('unlistedRoutes is not a list of routes');
  const redirects = readRedirects(site.redirects);
  if (redirects === null) problems.push('redirects does not name addresses under "permanent" and "temporary"');
  const contentSecurityPolicy = readPolicy(site.contentSecurityPolicy ?? {});
  if (contentSecurityPolicy === null) problems.push(`contentSecurityPolicy does not name sources under ${SITE_DIRECTIVES.join(', ')}`);
  if (problems.length > 0) throw new Error(`${SITE_FILE}: ${problems.join(', ')}`);
  return {
    url: site.url,
    locales: languages,
    defaultLocale: site.defaultLocale,
    sourceLocale: site.sourceLocale,
    themes: site.themes,
    timeZone: site.timeZone,
    unlistedRoutes,
    redirects: redirects ?? [],
    contentSecurityPolicy: contentSecurityPolicy ?? {},
  };
}

/**
 * The name of a file in one locale. The file of the source locale carries no
 * locale in its name (index.mdx, seo.json, index.html), the file of any other
 * carries it before the extension (index.en.mdx). Which locale an address
 * that names none is sent to has no part in it.
 *
 * @param {Pick<Site, 'sourceLocale'>} site
 * @param {string} stem  The name without a locale and an extension: 'index', 'seo', 'index.g90'.
 * @param {string} locale
 * @param {string} extension  Without its dot.
 * @returns {string}
 */
export function fileIn(site, stem, locale, extension) {
  return `${stem}${locale === site.sourceLocale ? '' : `.${locale}`}.${extension}`;
}

/**
 * The address of a page in one locale, from the root of the site: the route
 * under the locale's name. Every page is served there and nowhere else.
 *
 * @param {string} locale
 * @param {string} route
 * @returns {string}
 */
export function addressIn(locale, route) {
  return route === '/' ? `/${locale}` : `/${locale}${route}`;
}

/**
 * Whether a path of the site names a file, by the extension of its last part.
 * A file is served at its own path, with no locale before it. An llms text is
 * the one exception: it ends in .txt, and is served under a locale as the
 * page it belongs to is.
 *
 * @param {string} pathname
 * @returns {boolean}
 */
export function isFilePath(pathname) {
  const plain = pathname.split(/[?#]/)[0];
  return /\.[a-z0-9]+$/i.test(plain) && !/(^|\/)llms(-full)?\.txt$/.test(plain);
}

/**
 * A path of the site as a text in one locale links to it: under the locale's
 * name, unless it names a file.
 *
 * @param {string} locale
 * @param {string} pathname  From the root of the site, with what follows it (query, fragment).
 * @returns {string}
 */
export function linkedIn(locale, pathname) {
  if (isFilePath(pathname)) return pathname;
  const at = pathname.search(/[?#]/);
  const plain = at === -1 ? pathname : pathname.slice(0, at);
  return `${addressIn(locale, plain.replace(/\/+$/, '') || '/')}${at === -1 ? '' : pathname.slice(at)}`;
}

/**
 * The site's SEO identity in one locale, the file the application gives to
 * its SEO module: seo.json in the source locale, seo.<locale>.json in any
 * other. The path of the file comes with it, for the words of an error.
 *
 * @param {string} root  Absolute path to the repository's root.
 * @param {Site} site
 * @param {string} locale
 * @returns {Record<string, any> & { file: string }}
 */
export function readIdentity(root, site, locale) {
  const file = `src/local/seo/${fileIn(site, 'seo', locale, 'json')}`;
  return { file, ...JSON.parse(readFileSync(path.join(root, file), 'utf8')) };
}

/**
 * The host of the site as its address names it, and the same host without
 * www, which is the name the site is called by in a text.
 *
 * @param {Site} site
 * @returns {{ host: string, name: string }}
 */
export function siteHost(site) {
  const host = new URL(site.url).hostname;
  return { host, name: host.replace(/^www\./, '') };
}

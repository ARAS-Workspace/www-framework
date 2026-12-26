/**
 *  █████╗ ██████╗  █████╗ ███████╗
 * ██╔══██╗██╔══██╗██╔══██╗██╔════╝
 * ███████║██████╔╝███████║███████╗
 * ██╔══██║██╔══██╗██╔══██║╚════██║
 * ██║  ██║██║  ██║██║  ██║███████║
 * ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝
 *
 * Copyright (C) 2026 Rıza Emre ARAS <r.emrearas@proton.me>
 *
 * This file is part of www-framework.
 *
 * www-framework is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { transformMdx } from './transform.js';
import { loadTemplate } from './config.js';
import { log, rel } from './formatters.js';

/**
 * Options for a single generation.
 * @typedef {object} GenerateOptions
 * @property {boolean} header  Prepend the template header + coordinates (default true).
 */

/**
 * Page coordinates injected after the header.
 * @typedef {object} Coordinates
 * @property {string} route      Route, e.g. '/docs/architecture/bridge'.
 * @property {string} path       The address the page is served at in this file's locale, from the root of the site: the route under the locale's name.
 * @property {string} locale     This file's locale (from the output filename).
 * @property {string} altLocale  The other locale.
 * @property {string} altUrl     Full URL to the other-locale llms.txt.
 * @property {string} site       The name the site is called by: its host without www.
 * @property {string} origin     The address the site is served at, with no slash at its end.
 * @property {(pathname: string) => string} linked  A path of the site as this text links to it: under the locale's name, unless it names a file.
 */

/** Where a site keeps the rules of the components only it has. */
const SITE_RULES = 'src/local/llms/rules.ts';

/**
 * The root of the site an input belongs to: the folder that holds its
 * `src/pages`. Null when the input stands under no such folder.
 * @param {string} input
 * @returns {string | null}
 */
function siteRoot(input) {
  const abs = path.resolve(input);
  const idx = abs.indexOf(`${path.sep}src${path.sep}pages${path.sep}`);
  return idx === -1 ? null : abs.slice(0, idx);
}

/**
 * The rules of the site's own components: what its rules.ts exports as
 * `rules`, component tag → rule. A site whose MDX draws shared components
 * alone has no such file. A file that gives no rules stops the run: its
 * components would be left on the fallback without a word.
 * @param {string | null} root
 * @returns {Promise<import('./types.js').Rules>}
 */
async function loadSiteRules(root) {
  if (!root || !existsSync(path.join(root, SITE_RULES))) return {};
  const { rules } = await import(pathToFileURL(path.join(root, SITE_RULES)).href);
  const given = rules !== null && typeof rules === 'object' ? Object.entries(rules) : [];
  if (given.length === 0) throw new Error(`${SITE_RULES}: exports no rules`);
  for (const [tag, rule] of given) {
    if (typeof rule !== 'function') throw new Error(`${SITE_RULES}: the rule of ${tag} is not a function`);
  }
  return rules;
}

/**
 * Derive coordinates by matching the input's directory to a route via the www
 * router (lib/route-sources.js), resolved from the input's own `…/www` root.
 * Returns null when the input is not a mapped www page — the caller then omits
 * the coordinate line. The tool is intentionally coupled to www: the name of
 * the site in the notice, the address and the locales of the alternate link
 * are the site's too, read with the reader its build tools use (lib/site.js).
 *
 * @param {string | null} wwwRoot
 * @param {string} input
 * @param {string} output
 * @returns {Promise<Coordinates | null>}
 */
async function resolveCoordinates(wwwRoot, input, output) {
  if (!wwwRoot) return null; // not under www/src/pages
  const inputDir = path.dirname(path.resolve(input));
  /** A module of the site's own tools, by its path from the site's root. */
  const fromSite = (/** @type {string} */ file) =>
    import(pathToFileURL(path.join(wwwRoot, file)).href);

  let route;
  try {
    const { buildRouteMap } = await fromSite('tools/scripts/lib/route-sources.js');
    // Both the `@pages` and the `@shared` alias are resolved against src/.
    const map = buildRouteMap(
      path.join(wwwRoot, 'src/router/index.tsx'),
      path.join(wwwRoot, 'src'),
    );
    route = [...map].find(([, dir]) => path.resolve(dir) === inputDir)?.[0];
  } catch {
    return null; // route-sources unavailable → skip coordinates
  }
  if (!route) return null;

  // A page with a route is a page of the site. What the site's reader cannot
  // give stops the run: it does not drop the coordinate line.
  const { addressIn, linkedIn, readSite, siteHost } = await fromSite('tools/scripts/lib/site.js');
  const site = readSite(wwwRoot);
  const origin = site.url.replace(/\/$/, '');
  const locale = path.basename(output, '.txt'); // en.txt → en
  const altLocale = site.locales.find((l) => l !== locale) ?? '';
  const altUrl = `${origin}${addressIn(altLocale, route)}/llms.txt`;
  return {
    route,
    path: addressIn(locale, route),
    locale,
    altLocale,
    altUrl,
    site: siteHost(site).name,
    origin,
    linked: (pathname) => linkedIn(locale, pathname),
  };
}

/**
 * The links of a text to the site itself, each under the language the text
 * is written in. It is done here, once, over the text every rule has written:
 * a rule names a page by its route, as the MDX it reads does, and none has to
 * know that a page is served under its language. A link is the target of a
 * markdown link, by a path from the root of the site or by the site's own
 * address, or the site's own address between angle brackets. (A path alone
 * between angle brackets is not read as one: a closing tag is written the
 * same way.) The site's address alone is its name, and stays. What stands in
 * code (a fenced block, a span) is quoted text, not a link, and is left as it
 * was written.
 *
 * @param {string} body
 * @param {Coordinates} coords
 * @returns {string}
 */
function underLanguage(body, coords) {
  const origin = coords.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const target = new RegExp(`(?:(\\]\\()(${origin})?|(<)(${origin}))(/[^\\s)>]*)`, 'g');
  const linked = (/** @type {string} */ text) =>
    text.replace(target, (whole, link, linkHost, bracket, bracketHost, pathname) => {
      const host = linkHost ?? bracketHost;
      if (host === undefined && pathname.startsWith('//')) return whole;
      if (host !== undefined && pathname === '/') return whole;
      return `${link ?? bracket}${host ?? ''}${coords.linked(pathname)}`;
    });
  // Odd parts are code: a split by a pattern with one group keeps what it matched.
  return body
    .split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)[^\n]*$|`[^`\n]*`)/m)
    .map((part, index) => (index % 2 === 1 ? part : linked(part)))
    .join('');
}

/**
 * Fill the template. When `coords` is null the coordinate line is removed
 * entirely and the notice names no site, leaving header + content.
 *
 * @param {string} template
 * @param {Coordinates | null} coords
 * @param {string} body
 * @returns {string}
 */
function fillTemplate(template, coords, body) {
  let out = template;
  if (coords) {
    out = out
      .replaceAll('{{site}}', coords.site)
      .replaceAll('{{path}}', coords.path)
      .replaceAll('{{locale}}', coords.locale)
      .replaceAll('{{alt_locale}}', coords.altLocale)
      .replaceAll('{{alt_url}}', coords.altUrl);
  } else {
    out = out.replaceAll('{{site}} — ', '').replace(/^\*\*path:\*\*.*(?:\r?\n){1,2}/m, '');
  }
  return out.replace('{{content}}', body);
}

/**
 * Transform one MDX file into agentic markdown and write it to `output`.
 * Parent directories are created as needed.
 *
 * @param {string} input   Path to the source .mdx file.
 * @param {string} output  Path to write the generated .txt/.md file.
 * @param {GenerateOptions} opts
 * @returns {Promise<void>}
 */
export async function generate(input, output, opts) {
  if (!existsSync(input)) {
    throw new Error(`Input not found: ${input}`);
  }

  const source = readFileSync(input, 'utf8');
  /** @type {string[]} */
  const unknown = [];
  const root = siteRoot(input);
  const coords = await resolveCoordinates(root, input, output);
  // The language of the text is the OUTPUT's (en.txt): the notice template
  // (template.en.md) and the sentences a rule writes of its own follow it.
  const outLocale = path.basename(output, '.txt');
  const written = transformMdx(source, {
    onUnknown: (t) => unknown.push(t),
    sourcePath: input,
    locale: outLocale,
    route: coords?.route,
    address: coords?.path,
    origin: coords?.origin,
    rules: await loadSiteRules(root),
  });
  const body = coords ? underLanguage(written, coords) : written;

  let out = body;
  if (opts.header) {
    out = fillTemplate(loadTemplate(outLocale), coords, body).trimEnd() + '\n';
  }

  mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  writeFileSync(output, out, 'utf8');

  log.success(`${rel(input)} → ${rel(output)}`);
  if (unknown.length) {
    log.warn(`No rule for: ${[...new Set(unknown)].join(', ')} (used fallback directive)`);
  }
}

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
 * @property {string} path       Route, e.g. '/docs/architecture/bridge'.
 * @property {string} locale     This file's locale (from the output filename).
 * @property {string} altLocale  The other locale.
 * @property {string} altUrl     Full URL to the other-locale llms.txt.
 * @property {string} site       The name the site is called by: its host without www.
 * @property {string} defaultLocale  The site's default locale.
 */

/**
 * Derive coordinates by matching the input's directory to a route via the www
 * router (lib/route-sources.js), resolved from the input's own `…/www` root.
 * Returns null when the input is not a mapped www page — the caller then omits
 * the coordinate line. The tool is intentionally coupled to www: the name of
 * the site in the notice, the address and the locales of the alternate link
 * are the site's too, read with the reader its build tools use (lib/site.js).
 *
 * @param {string} input
 * @param {string} output
 * @returns {Promise<Coordinates | null>}
 */
async function resolveCoordinates(input, output) {
  const abs = path.resolve(input);
  const idx = abs.indexOf(`${path.sep}src${path.sep}pages${path.sep}`);
  if (idx === -1) return null; // not under www/src/pages
  const wwwRoot = abs.slice(0, idx);
  const inputDir = path.dirname(abs);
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
  const { readSite, siteHost } = await fromSite('tools/scripts/lib/site.js');
  const site = readSite(wwwRoot);
  const base = site.url.replace(/\/$/, '');
  const locale = path.basename(output, '.txt'); // en.txt → en
  const altLocale = site.locales.find((l) => l !== locale) ?? '';
  const altUrl = `${base}${route === '/' ? '' : route}/llms.txt?locale=${altLocale}`;
  return { path: route, locale, altLocale, altUrl, site: siteHost(site).name, defaultLocale: site.defaultLocale };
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
  const coords = await resolveCoordinates(input, output);
  // The language of the text is the OUTPUT's (en.txt): the notice template
  // (template.en.md) and the sentences a rule writes of its own follow it.
  const outLocale = path.basename(output, '.txt');
  const body = transformMdx(source, {
    onUnknown: (t) => unknown.push(t),
    sourcePath: input,
    locale: outLocale,
    route: coords?.path,
  });

  let out = body;
  if (opts.header) {
    out = fillTemplate(loadTemplate(outLocale, coords?.defaultLocale), coords, body).trimEnd() + '\n';
  }

  mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  writeFileSync(output, out, 'utf8');

  log.success(`${rel(input)} → ${rel(output)}`);
  if (unknown.length) {
    log.warn(`No rule for: ${[...new Set(unknown)].join(', ')} (used fallback directive)`);
  }
}

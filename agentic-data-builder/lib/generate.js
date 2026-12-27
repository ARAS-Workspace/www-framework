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
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { transformMdx } from './transform.js';
import { loadTemplate } from './config.js';
import { rel } from './formatters.js';

/**
 * Options for a generation.
 * @typedef {object} GenerateOptions
 * @property {boolean} header  Prepend the template header + coordinates (default true).
 */

/**
 * A text the builder wrote.
 * @typedef {object} Written
 * @property {string} input      The body it was written from.
 * @property {string} output     The text, beside its body.
 * @property {string} locale     The locale of both, as the body's name says it.
 * @property {string[]} unknown  The components of the body that have no rule.
 * @property {string[]} drawn    The entries of the site's rules the body asked for.
 * @property {string[]} nameless  The icons of the body that Carbon's data gives no name to: each is written by its tag.
 */

/**
 * Page coordinates injected after the header.
 * @typedef {object} Coordinates
 * @property {string} route      Route, e.g. '/docs/architecture/bridge'.
 * @property {string} path       The address the page is served at in this file's locale, from the root of the site: the route under the locale's name.
 * @property {string} locale     This file's locale (from the name of its body).
 * @property {string} altLocale  The locale of the page's twin: another body its folder holds.
 * @property {string} altUrl     Full URL to the llms.txt of that twin.
 * @property {string} site       The name the site is called by: its host without www.
 * @property {string} origin     The address the site is served at, with no slash at its end.
 * @property {(pathname: string) => string} linked  A path of the site as this text links to it: under the locale's name, unless it names a file.
 * @property {string | null} title  The title of a post in this file's locale, from its meta.json. Null for a page that is no post, and for a post that gives none.
 */

/**
 * The table of the rules of the components only a site has: component tag →
 * rule. The rules themselves stand beside it, each under lib/ in the file its
 * tag names.
 */
const SITE_RULES = 'src/local/llms/rules.ts';

/**
 * The body of a page in a locale is `index.<locale>.mdx`, and its text is
 * written beside it as `llms.<locale>.txt`. The locale of a text is read from
 * the name of its body, and from nowhere else.
 */
const BODY = /^index\.([^.]+)\.mdx$/;
const bodyFile = (/** @type {string} */ locale) => `index.${locale}.mdx`;
const textFile = (/** @type {string} */ locale) => `llms.${locale}.txt`;

/**
 * The locales a page folder holds a body in, by name. A body named without a
 * locale (`index.mdx`) stops the run, and so does a folder whose MDX is all
 * under other names (`notice.en.mdx`): no text would be written from it, the
 * page would pass for one whose text is written by hand, and nothing would
 * say so. MDX of another name beside a body is a part the page takes in.
 * @param {string} dir
 * @returns {string[]}
 */
function bodiesOf(dir) {
  const held = readdirSync(dir).filter((file) => file.endsWith('.mdx'));
  const files = held.filter((file) => /^index(\..*)?\.mdx$/.test(file));
  if (files.length === 0 && held.length > 0) {
    throw new Error(`${held.map((file) => rel(path.join(dir, file))).join(', ')}: the body of a page is named index.<locale>.mdx, and this folder holds none`);
  }
  const nameless = files.filter((file) => !BODY.test(file));
  if (nameless.length > 0) {
    throw new Error(`${nameless.map((file) => rel(path.join(dir, file))).join(', ')}: the body of a page is named index.<locale>.mdx`);
  }
  return files.map((file) => /** @type {RegExpMatchArray} */ (file.match(BODY))[1]).sort();
}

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

/** A module of a site's own tools, by its path from the site's root. */
const fromSite = (/** @type {string} */ root, /** @type {string} */ file) => import(pathToFileURL(path.join(root, file)).href);

/**
 * Derive coordinates by matching the input's directory to a route via the www
 * router (lib/route-sources.js), resolved from the input's own `…/www` root.
 * Returns null when the input stands in no site: under no `src/pages`, or
 * under one that has no router beside it — the caller then omits the
 * coordinate line. In a site the coordinates are not left out: routes that
 * cannot be read stop the run, and so does a body whose folder is no page
 * of the router. The tool is intentionally coupled to www: the name of the
 * site in the notice and the address of the alternate link are the site's
 * too, read with the reader its build tools use (lib/site.js). The locale
 * of that link is not asked of the site: the page's twin is another body of
 * its own folder, the first by name, held like every body to a language the
 * builder has a template for.
 *
 * @param {string | null} wwwRoot
 * @param {string} input
 * @param {string} locale  The locale of the input, as its name says it.
 * @returns {Promise<Coordinates | null>}
 */
async function resolveCoordinates(wwwRoot, input, locale) {
  if (!wwwRoot) return null; // not under www/src/pages
  const router = path.join(wwwRoot, 'src/router/index.tsx');
  if (!existsSync(router)) return null; // a src/pages with no router: no site
  const inputDir = path.dirname(path.resolve(input));

  const { buildRoutePages } = await fromSite(wwwRoot, 'tools/scripts/lib/route-sources.js');
  // Both the `@pages` and the `@shared` alias are resolved against src/.
  const pages = buildRoutePages(router, path.join(wwwRoot, 'src'));
  const [route, page] = [...pages].find(([, held]) => path.resolve(held.content) === inputDir) ?? [];
  if (!route) throw new Error(`${rel(input)} is the body of no page the router knows`);

  // A page with a route is a page of the site. What the site's reader cannot
  // give stops the run: it does not drop the coordinate line.
  const { addressIn, linkedIn, readSite, siteHost } = await fromSite(wwwRoot, 'tools/scripts/lib/site.js');
  const site = readSite(wwwRoot);
  const origin = site.url.replace(/\/$/, '');
  const altLocale = bodiesOf(inputDir).find((l) => l !== locale);
  if (!altLocale) throw new Error(`${rel(input)}: its folder holds no body in another locale, and the notice names the text's twin`);
  // The twin is held to a language the builder writes in, as every body is.
  loadTemplate(altLocale, rel(path.join(inputDir, bodyFile(altLocale))));
  const altUrl = `${origin}${addressIn(altLocale, route)}/llms.txt`;
  // A post is one of many folders a single page of the router draws: its
  // content stands in a folder that is not the page's own. A page of its own
  // folder is no post, whatever else that folder holds.
  const post = path.dirname(path.resolve(page.component)) !== inputDir;
  return {
    route,
    path: addressIn(locale, route),
    locale,
    altLocale,
    altUrl,
    site: siteHost(site).name,
    origin,
    linked: (pathname) => linkedIn(locale, pathname),
    title: post ? postTitle(inputDir, locale) : null,
  };
}

/**
 * The title a post gives itself in a locale: `seo.<locale>.title` of the
 * meta.json in its folder. Null for a post that gives none.
 * @param {string} dir
 * @param {string} locale
 * @returns {string | null}
 */
function postTitle(dir, locale) {
  const meta = JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  return meta.seo?.[locale]?.title || null;
}

/**
 * Insert a post's title as an H1 into its text.
 *
 * The builder works from the MDX body, which starts at `##` (the post's H1
 * comes from meta.json, not the body), so the text would otherwise carry no
 * title and no top-level heading — failing the llms.txt "at least one H1"
 * rule and leaving the post untitled inside llms-full. This places
 * `# <title>` right after the `**path:**` line, matching the hand-written
 * home llms layout. An H1 the body opens with is replaced by it, and a text
 * with no path line is left as it is: there is nothing to anchor to.
 *
 * Only a post is given one. A page says its title in its own body, and a
 * meta.json beside it does not make it a post.
 *
 * @param {string} text
 * @param {string} title
 * @returns {string}
 */
function withTitle(text, title) {
  return text.replace(/(\*\*path:\*\*[^\n]*\n)(?:\n# [^\n]*\n)?/, (_m, pathLine) => `${pathLine}\n# ${title}\n`);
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
  // Given as a function: put in as a text, a dollar sign of the body would be
  // read as a pattern of the replacement.
  return out.replace('{{content}}', () => body);
}

/**
 * Transform the body of a page into agentic markdown and write it beside the
 * body: `index.<locale>.mdx` → `llms.<locale>.txt`.
 *
 * @param {string} input  Path to the source body, `index.<locale>.mdx`.
 * @param {GenerateOptions} opts
 * @returns {Promise<Written>}
 */
export async function generate(input, opts) {
  if (!existsSync(input)) {
    throw new Error(`Input not found: ${input}`);
  }
  // The language of the text is its body's (index.en.mdx): the notice
  // template (template.en.md) and the sentences a rule writes of its own
  // follow it. The template is read before anything else: a language the
  // builder has none for stops here.
  const locale = path.basename(input).match(BODY)?.[1];
  if (!locale) throw new Error(`${rel(input)}: the body of a page is named index.<locale>.mdx`);
  const template = loadTemplate(locale, rel(input));
  const output = path.join(path.dirname(input), textFile(locale));

  const source = readFileSync(input, 'utf8');
  /** @type {string[]} */
  const unknown = [];
  /** @type {Set<string>} */
  const drawn = new Set();
  /** @type {Set<string>} */
  const nameless = new Set();
  const root = siteRoot(input);
  const coords = await resolveCoordinates(root, input, locale);
  const rules = await loadSiteRules(root);
  /** @type {string} */
  let written;
  try {
    written = transformMdx(source, {
      onUnknown: (t) => unknown.push(t),
      onOwn: (entry) => drawn.add(entry),
      onNameless: (icon) => nameless.add(icon),
      sourcePath: input,
      locale,
      route: coords?.route,
      address: coords?.path,
      origin: coords?.origin,
      rules,
    });
  } catch (error) {
    // A rule that stops says what is wrong with its component, and not which
    // body the component stands in. On a run over a whole site that is the
    // first thing to know.
    throw new Error(`${rel(input)}: ${error instanceof Error ? error.message : error}`, { cause: error });
  }
  const body = coords ? underLanguage(written, coords) : written;

  let out = body;
  if (opts.header) {
    out = fillTemplate(template, coords, body).trimEnd() + '\n';
  }
  if (coords?.title) out = withTitle(out, coords.title);

  writeFileSync(output, out, 'utf8');
  return { input, output, locale, unknown: [...new Set(unknown)], drawn: [...drawn], nameless: [...nameless] };
}

/**
 * Write the texts of a whole site: every page the router knows
 * (lib/route-sources.js, which gives a post its own route too), in the order
 * of their routes, and in each page folder every body it holds. A page
 * without a body is left alone, which is how a text written by hand
 * survives: nothing is generated over it. Every body is held to a locale the
 * builder has a template for before the first text is written, and the stop
 * names the body that is not.
 *
 * @param {string} root  Absolute path to the site's root.
 * @param {GenerateOptions} opts
 * @returns {Promise<{ pages: Array<{ route: string, texts: Written[] }>, skipped: string[], idle: string[] }>}
 *   The pages a text was written for, the routes of the pages without a body,
 *   and the entries of the site's rules that no body asked for.
 */
export async function generateSite(root, opts) {
  const router = path.join(root, 'src/router/index.tsx');
  if (!existsSync(router)) throw new Error(`${rel(router)} is not there: the builder stands in no site, and was given no body`);
  const { buildRouteMap } = await fromSite(root, 'tools/scripts/lib/route-sources.js');
  const routes = [...buildRouteMap(router, path.join(root, 'src'))].sort((a, b) => a[0].localeCompare(b[0]));

  const found = routes.map(([route, dir]) => ({ route, dir, locales: bodiesOf(dir) }));
  for (const { dir, locales } of found) {
    for (const locale of locales) loadTemplate(locale, rel(path.join(dir, bodyFile(locale))));
  }

  const pages = [];
  for (const { route, dir, locales } of found.filter((page) => page.locales.length > 0)) {
    const texts = [];
    for (const locale of locales) texts.push(await generate(path.join(dir, bodyFile(locale)), opts));
    pages.push({ route, texts });
  }
  // The rule of a component that is gone, or goes by another name now, is
  // asked for by no body, and the texts are written as before: it is seen
  // here alone, where every body of the site has been read. A rule that only
  // another rule calls, and one whose tag stands only inside a component that
  // writes what it holds itself, is asked for by no body either.
  const drawn = new Set(pages.flatMap((page) => page.texts.flatMap((text) => text.drawn)));
  const idle = Object.keys(await loadSiteRules(root)).filter((entry) => !drawn.has(entry));
  return { pages, skipped: found.filter((page) => page.locales.length === 0).map((page) => page.route), idle };
}

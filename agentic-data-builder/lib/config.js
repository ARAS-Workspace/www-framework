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
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Absolute path to the tool root (…/tools/agentic-data-builder). */
export const TOOL_ROOT = path.resolve(__dirname, '..');

/** Where the notice templates stand, from the tool root: one file for each language. */
const TEMPLATES = 'templates';

/**
 * Read the notice template for a locale (`templates/template.<locale>.md`),
 * so each generated file opens in its own language — matching the
 * hand-written llms files. The templates are how the builder knows a
 * language: a text is written in a language that has one, and a locale
 * without one stops the run with the name of the template it lacks and of
 * the body that asks for it. A template holds `{{content}}` exactly once,
 * the place the body of a page is written into: one that holds it more or
 * less often stops the run with its name.
 *
 * @param {string} locale
 * @param {string} body  The body that asks for it, as a stop names it.
 * @returns {string}
 */
export function loadTemplate(locale, body) {
  const name = `${TEMPLATES}/template.${locale}.md`;
  const file = path.join(TOOL_ROOT, name);
  if (!existsSync(file)) throw new Error(`${body}: The builder has no ${name}: it writes no text in "${locale}"`);
  const template = readFileSync(file, 'utf8');
  const places = template.split('{{content}}').length - 1;
  if (places !== 1) throw new Error(`${name} holds {{content}} ${places} times, not once: the body of a page is written into that one place`);
  return template;
}

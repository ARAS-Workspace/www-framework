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

/**
 * Read the notice template for a locale (`template.<locale>.md`), so each
 * generated file opens in its own language — matching the hand-written
 * llms files. The templates beside this tool say which locales have one:
 * any other locale gets the template of the site's default one, and an empty
 * string comes back when nothing exists, so `--no-header` and a missing
 * template behave the same.
 *
 * @param {string} [locale]
 * @param {string} [fallback]  The site's default locale.
 * @returns {string}
 */
export function loadTemplate(locale, fallback) {
  for (const name of [locale, fallback].filter(Boolean)) {
    const file = path.join(TOOL_ROOT, `template.${name}.md`);
    if (existsSync(file)) return readFileSync(file, 'utf8');
  }
  return '';
}

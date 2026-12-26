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
 * llms files. The templates beside this tool say which locales have one. A
 * locale without one gets an empty string, so `--no-header` and a missing
 * template behave the same: a text is not opened in another language.
 *
 * @param {string} [locale]
 * @returns {string}
 */
export function loadTemplate(locale) {
  const file = path.join(TOOL_ROOT, `template.${locale}.md`);
  return locale && existsSync(file) ? readFileSync(file, 'utf8') : '';
}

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
// Rule (descriptive): <DinoGame /> → a sentence on what occupies the place. The
// component is a playable mini-game with no text to extract, so the rule says
// what it is, in the language the text is generated in. A language without a
// sentence here gets the English one.

/** @typedef {import('../types.js').MdxProps} MdxProps */

/** @type {Record<string, string>} */
const TEXT = {
  en: '> [Interactive] A playable mini-game (Chrome-dino style). Visual/interactive content with no textual equivalent.',
  tr: '> [İnteraktif] Oynanabilir bir mini oyun (Chrome-dino tarzı). Metinsel karşılığı olmayan görsel/interaktif içerik.',
};

/**
 * @param {MdxProps} _props
 * @param {unknown} _node
 * @param {{ locale: string|null }} [context]
 * @returns {string}
 */
export function rule(_props, _node, context) {
  return TEXT[context?.locale ?? 'en'] ?? TEXT.en;
}

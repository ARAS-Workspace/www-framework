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
// Rule (mechanical): <AIChatAssistant /> → a one-line description of the
// widget, with the address of the page it stands on. It is often the whole
// body of that page, an H1 and the component, so without this rule the page's
// llms.txt would carry nothing but the generic "interactive component"
// fallback.
//
// The component shows no content of the page — its text comes from its own
// lang files at runtime, and its two props are the greeting a conversation
// opens with and the name its history is stored under — so the rule is a
// sentence per language. The language is the one the text is generated in, as
// the generator names its outputs (`llms/tr.txt`). Every other rule derives its
// text from the MDX and so is already in the page's own language; a fixed
// English sentence would be the only foreign line in `llms/tr.txt`, and on
// such a page the only line at all. A language without a sentence here gets
// the English one.

/** @typedef {import('../types.js').MdxProps} MdxProps */

/** @type {Record<string, (address: string | null) => string>} */
const TEXT = {
  en: (address) =>
    `> [AIChatAssistant] Interactive chat with the site agent — a Claude-backed assistant grounded in this site's content. Available on the live page${address ? ` at ${address}` : ''}.`,
  tr: (address) =>
    `> [AIChatAssistant] Site ajanıyla etkileşimli sohbet — sitenin içeriğiyle beslenen Claude tabanlı bir asistan. Canlı sayfada${address ? ` ${address} adresinde` : ''} kullanılabilir.`,
};

/**
 * The page is named by the address it is served at in the language of the
 * text, not by its route: the sentence is prose, so the links of the text
 * are not where it would be found.
 * @param {MdxProps} _props
 * @param {unknown} _node
 * @param {{ locale: string|null, address: string|null }} [context]
 * @returns {string}
 */
export function rule(_props, _node, context) {
  const sentence = TEXT[context?.locale ?? 'en'] ?? TEXT.en;
  return sentence(context?.address ?? null);
}

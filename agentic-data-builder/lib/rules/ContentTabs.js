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
// Rule (import-following): <ContentTabs tabs={[{ label, content: <Imported> }]} />
// → each tab under its label, separated. The `content` of a tab is the name of
// an imported component: the rule follows it through the transform context
// (context.resolve), which reads and transforms the imported MDX file relative
// to the source page. A tab whose content is a plain React component (not MDX)
// goes to context.dispatch, which writes it as a tag of the body would be.
//
// The list is read as the body writes it, each tab whatever else it names. A
// list, a label or a content that is no such thing stops the run: a tab that
// was passed over would be missing from the text, and nothing would say so.

import { writtenText } from './_shared/mdast-text.js';

/** @typedef {import('../types.js').MdxProps} MdxProps */

/**
 * @param {any} entry  An element of the list, as it stands in the body.
 * @param {number} index
 * @returns {{ label: string, content: string }}
 */
function readTab(entry, index) {
  const given = entry?.type === 'ObjectExpression' ? entry.properties : [];
  const valueOf = (/** @type {string} */ name) => given.find((/** @type {any} */ p) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === name)?.value;
  const label = writtenText(valueOf('label'));
  const content = valueOf('content');
  if (!label) throw new Error(`ContentTabs: the label of tab ${index + 1} is not a text written in the body`);
  if (content?.type !== 'Identifier') throw new Error(`ContentTabs: the content of the tab "${label}" is not the name of a component the body imports`);
  return { label, content: content.name };
}

/**
 * @param {MdxProps} props
 * @param {object} _node
 * @param {{ resolve: (id: string) => string | null, dispatch: (id: string) => string }} context
 * @returns {string}
 */
export function rule({ tabs }, _node, context) {
  const list = typeof tabs === 'object' ? tabs.estree : null;
  if (list?.type !== 'ArrayExpression' || list.elements.length === 0) throw new Error('ContentTabs: its tabs are not a list written in the body');
  return list.elements
    .map(readTab)
    .map(({ label, content }) => {
      const text = context.resolve(content) ?? context.dispatch(content);
      if (!text) throw new Error(`ContentTabs: the tab "${label}" holds nothing to write`);
      return `**Tab: ${label}**\n\n${text}`;
    })
    .join('\n\n---\n\n');
}

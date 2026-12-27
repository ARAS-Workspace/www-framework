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
// Shared helpers: the words a body writes, read from its tree. Used by rules
// whose components wrap real text in JSX (Link, Button), by rules that read a
// value given between braces (ContentTabs, Mermaid), and by the transform for
// an expression among the words of a page.

/**
 * The text an expression is, where the body writes it out: a string, a
 * number, or a template with nothing put into it. Null for one that is put
 * together while the page runs.
 * @param {any} estree
 * @returns {string | null}
 */
export function writtenText(estree) {
  if (estree?.type === 'Literal' && ['string', 'number'].includes(typeof estree.value)) return String(estree.value);
  if (estree?.type === 'TemplateLiteral' && estree.expressions.length === 0) return estree.quasis[0].value.cooked;
  return null;
}

/**
 * The words an expression between braces puts on the page. A comment, null
 * and a truth value put none there. One that is put together while the page
 * runs stops the run: the text would lack its words, and nothing would say so.
 * @param {any} node  An mdxTextExpression or mdxFlowExpression.
 * @returns {string}
 */
export function wordsOf(node) {
  const expression = node.data?.estree?.body?.[0]?.expression;
  if (!expression || (expression.type === 'Literal' && (expression.value === null || typeof expression.value === 'boolean'))) return '';
  const text = writtenText(expression);
  if (text === null) throw new Error(`{${node.value.trim()}}: the words between the braces are not written in the body`);
  return text;
}

/**
 * Concatenate the plain text of a node and its descendants, and normalise the
 * whitespace that MDX source indentation leaves behind.
 * @param {any} node
 * @returns {string}
 */
export function textContent(node) {
  if (!node) return '';
  if (node.type === 'text' || node.type === 'inlineCode') return String(node.value ?? '');
  if (node.type === 'mdxTextExpression' || node.type === 'mdxFlowExpression') return wordsOf(node);
  const children = Array.isArray(node.children) ? node.children : [];
  return children
    .map(textContent)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

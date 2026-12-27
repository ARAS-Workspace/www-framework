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
// Central JSDoc typedefs for agentic-data-builder. No runtime code lives here.
// Reference via `@typedef {import('../types.js').Name} Name` in consuming files.

/**
 * A prop value extracted from an MDX JSX attribute.
 * - `string`          → literal attribute (`prop="x"`)
 * - `true`            → boolean attribute (`prop`)
 * - an object         → JS expression attribute (`prop={…}`): `expression` is
 *                       its source text, `estree` the same as a tree, and
 *                       `value` the data it is where it is data written in
 *                       the body (a list, an object), undefined otherwise.
 *                       A rule that asks for such a prop and reads none of
 *                       the three stops the run.
 *
 * @typedef {string | true | { expression: string, estree: any, value: unknown }} RulePropValue
 */

/**
 * The props object handed to a component rule: attribute name → value.
 * @typedef {Record<string, RulePropValue>} MdxProps
 */

/**
 * The raw mdast JSX node of a component.
 * @typedef {object} RuleNode
 * @property {string} type
 * @property {string} name        The tag as it is written in the MDX.
 * @property {Array<object>} attributes
 * @property {Array<object>} children
 */

/**
 * What a rule can read beside the props: the page, the language and the site
 * the text is written for, and the data the MDX imports or exports.
 * @typedef {object} RuleContext
 * @property {string|null} sourceDir             Source MDX directory (for relative imports).
 * @property {string|null} sourcePath            Absolute path of the source MDX file.
 * @property {string|null} locale                The locale the text is written in.
 * @property {string|null} route                 The route of the page, or null for a source that is no page.
 * @property {string|null} address               The address the page is served at in the locale of the text, from the root of the site (the route under the locale's name), or null for a source that is no page.
 * @property {string|null} origin                The address the site is served at, with no slash at its end, or null for a source that is no page.
 * @property {Map<string,string>} imports        Imported identifier → import path.
 * @property {Map<string,unknown>} exports        `export const` name → literal value.
 * @property {(id: string) => string|null} resolve  Imported identifier → transformed Markdown, or null.
 * @property {(id: string) => string} dispatch  Identifier → what a tag of that name is written as: its rule's Markdown, or the line of a component no rule writes.
 * @property {(tag: string) => RuleFn|null} ruleOf  Tag → the builder's own rule for it, or null: for a rule of a site whose component wraps one every site has.
 */

/**
 * A component rule: turns a component into agentic Markdown text. A rule takes
 * of the three what it needs. It gives null where its component has nothing to
 * say, and an empty text stops the run.
 * @typedef {(props: MdxProps, node: RuleNode, context: RuleContext) => string | null} RuleFn
 */

/**
 * Component tag → rule.
 * @typedef {Record<string, RuleFn>} Rules
 */

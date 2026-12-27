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
// noinspection JSUnresolvedReference

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMdx from 'remark-mdx';
import remarkStringify from 'remark-stringify';
import { visit, SKIP } from 'unist-util-visit';
import { getRule, ownEntry } from './registry.js';
import { ICONS, nameOf, rule as CarbonIcons } from './rules/CarbonIcons.js';
import { wordsOf } from './rules/_shared/mdast-text.js';

/** What a body puts between braces among its words: a comment, or an expression. */
const EXPRESSION_TYPES = new Set(['mdxFlowExpression', 'mdxTextExpression']);

/** JSX component nodes that are dispatched to a rule. */
const JSX_TYPES = new Set(['mdxJsxFlowElement', 'mdxJsxTextElement']);

/**
 * Lowercase HTML container tags that carry layout only: instead of dispatching
 * to a rule (which would swallow their children), the transform splices their
 * children into the parent and keeps visiting them.
 */
const UNWRAP_TAGS = new Set(['div', 'span', 'section']);

/**
 * The line that stands for a component no rule writes, in the language of the
 * text. A language without one here gets the English line.
 * @type {Record<string, (tag: string) => string>}
 */
const FALLBACK = {
  en: (tag) => `> [${tag}] interactive component — see the live page.`,
  tr: (tag) => `> [${tag}] interaktif bileşen — canlı sayfaya bakın.`,
};

/** How deep import-following may recurse (circular-import backstop). */
const MAX_DEPTH = 6;

/** @typedef {import('./types.js').RuleContext} RuleContext */

/**
 * @typedef {object} TransformOptions
 * @property {(tag: string) => void} [onUnknown]  Told of each tag that has no rule.
 * @property {string} [sourcePath]
 * @property {string} [locale]
 * @property {string} [route]
 * @property {string} [address]
 * @property {string} [origin]
 * @property {import('./types.js').Rules} [rules]  The rules of the site's own components.
 * @property {(entry: string) => void} [onOwn]  Told of each entry of the site's rules a rule is taken from.
 * @property {(icon: string) => void} [onNameless]  Told of each icon Carbon's data gives no name to.
 * @property {number} [depth]
 */

/**
 * Evaluate an ESTree node that is a pure data literal (string/number/boolean,
 * array, object, template literal). Anything computed returns undefined.
 * @param {any} node
 * @returns {unknown}
 */
function estreeToValue(node) {
  switch (node?.type) {
    case 'Literal':
      return node.value;
    case 'ArrayExpression':
      return node.elements.map((el) => (el ? estreeToValue(el) : null));
    case 'ObjectExpression': {
      /** @type {Record<string, unknown>} */
      const obj = {};
      for (const p of node.properties) {
        if (p.type !== 'Property') continue;
        const key = p.key.type === 'Identifier' ? p.key.name : p.key.value;
        obj[key] = estreeToValue(p.value);
      }
      return obj;
    }
    case 'TemplateLiteral':
      return node.expressions.length === 0 ? node.quasis[0].value.cooked : undefined;
    default:
      return undefined;
  }
}

/**
 * Collect `export const <name> = <literal>` values from an mdxjsEsm node's
 * ESTree into the exports map (attached by remark-mdx).
 * @param {any} node
 * @param {Map<string,unknown>} exportsMap  Named `exportsMap`, not `exports`,
 *   so it isn't confused with the CommonJS `exports` global (which has no `.set`).
 */
function collectExports(node, exportsMap) {
  const body = node.data?.estree?.body;
  if (!Array.isArray(body)) return;
  for (const stmt of body) {
    if (stmt.type !== 'ExportNamedDeclaration' || stmt.declaration?.type !== 'VariableDeclaration') continue;
    for (const decl of stmt.declaration.declarations) {
      if (decl.id?.type === 'Identifier' && decl.init) {
        exportsMap.set(decl.id.name, estreeToValue(decl.init));
      }
    }
  }
}

/**
 * What a body imports, read from its tree: a line of code a page quotes is no
 * import.
 *
 * `defaults` are the parts of the page, name → path (`import First from
 * './parts/first.tr.mdx'`), which a rule follows. `icons` are those the body
 * takes from Carbon's package, the tag the body draws → the name the package
 * gives the icon. The two differ where the body renames it (`import { Link as
 * LinkIcon }`). An icon is the one component whose import says which rule
 * writes it: many are named as other components are.
 * @param {any} tree
 * @returns {{ defaults: Map<string, string>, icons: Map<string, string> }}
 */
function importsOf(tree) {
  const defaults = new Map();
  const icons = new Map();
  for (const node of tree.children) {
    if (node.type !== 'mdxjsEsm') continue;
    for (const stmt of node.data?.estree?.body ?? []) {
      if (stmt.type !== 'ImportDeclaration') continue;
      for (const taken of stmt.specifiers) {
        if (taken.type === 'ImportDefaultSpecifier') defaults.set(taken.local.name, stmt.source.value);
        if (taken.type === 'ImportSpecifier' && stmt.source.value === ICONS) icons.set(taken.local.name, taken.imported.name);
      }
    }
  }
  return { defaults, icons };
}

/**
 * The props a tag is given, and a check to make once its rule has read them.
 *
 * A value the body writes out (title="…") is its text. One between braces is
 * an object that holds the expression. A rule that is made for such a value
 * reads what the object holds. One that is not takes it for a text or for a
 * value that is not given, and the page would show what the text lacks. So
 * the check stops the run on a value that was asked for and not read, and on
 * props handed on by a spread, which no rule can see.
 * @param {any} node
 * @returns {{ props: import('./types.js').MdxProps, check: () => void }}
 */
function readProps(node) {
  const attributes = node.attributes ?? [];
  /** @type {Set<string>} */
  const unread = new Set();
  // Cast the empty literal on the initializer so it types as MdxProps (a Record)
  // from the start, rather than the narrower `{}` the IDE otherwise infers.
  const props = /** @type {import('./types.js').MdxProps} */ ({});
  for (const attr of attributes) {
    if (attr.type !== 'mdxJsxAttribute') continue; // a spread: see the check
    if (attr.value == null) props[attr.name] = true;
    else if (typeof attr.value === 'string') props[attr.name] = attr.value;
    else {
      const { name, value: { value: expression, data } } = attr;
      const estree = data?.estree?.body?.[0]?.expression ?? null;
      const read = (/** @type {unknown} */ held) => {
        unread.delete(name);
        return held;
      };
      const given = {
        get expression() { return read(expression); },
        get estree() { return read(estree); },
        get value() { return read(estreeToValue(estree)); },
      };
      let asked = false;
      Object.defineProperty(props, name, {
        enumerable: true,
        get() {
          if (!asked) unread.add(name);
          asked = true;
          return given;
        },
      });
    }
  }
  return {
    props,
    check() {
      if (attributes.some((/** @type {any} */ attr) => attr.type !== 'mdxJsxAttribute')) throw new Error(`${node.name}: its props are handed on by a spread, and not written in the body`);
      for (const name of unread) throw new Error(`${node.name}: its ${name} is not a text written in the body`);
    },
  };
}

/**
 * What a rule writes for a tag. A rule that gives no text stops the run: its
 * component would be gone from the text, and nothing would say so. One whose
 * component has nothing to say gives null, and the tag leaves no residue.
 * @param {import('./types.js').RuleFn} rule
 * @param {any} node
 * @param {RuleContext} context
 * @returns {string}
 */
function writeBy(rule, node, context) {
  const { props, check } = readProps(node);
  let text;
  try {
    text = rule(props, node, context);
  } catch (error) {
    check(); // A value the rule could not read says more than what followed from it.
    throw error;
  }
  check();
  if (text === null) return '';
  if (typeof text !== 'string' || text.trim() === '') throw new Error(`${node.name}: its rule gives no text (null is how a rule says that there is none)`);
  return text;
}

/**
 * Turn one JSX node into Markdown via its rule, or a visible fallback directive.
 * @param {object} node
 * @param {RuleContext} context
 * @param {TransformOptions} options
 * @param {Map<string, string>} icons  The icons of the body (importsOf).
 * @returns {string}
 */
function renderComponent(node, context, { rules, onUnknown, onOwn, onNameless }, icons) {
  const icon = icons.get(node.name);
  if (icon !== undefined) {
    if (nameOf(icon) === null && onNameless) onNameless(icon);
    return CarbonIcons({}, { name: icon });
  }
  const rule = getRule(node.name, rules);
  const own = ownEntry(node.name, rules);
  if (own !== null && onOwn) onOwn(own);
  if (rule) return writeBy(rule, node, context);
  if (onUnknown) onUnknown(node.name);
  return (FALLBACK[context.locale ?? 'en'] ?? FALLBACK.en)(node.name);
}

/**
 * unified transformer: collect `export const` data, drop MDX plumbing, and swap
 * each JSX component for its rule's Markdown. Rules get a context that can
 * resolve imported components (import-following) and read exported literals.
 *
 * @param {TransformOptions} [options]
 */
function agenticRules(options = {}) {
  const sourceDir = options.sourcePath ? path.dirname(path.resolve(options.sourcePath)) : null;
  /** @type {Map<string, string>} */
  const imports = new Map();
  /** @type {Map<string, unknown>} */
  const exportsMap = new Map();
  const depth = options.depth ?? 0;
  /** @type {Map<string, string>} */
  let icons = new Map();

  /** @type {RuleContext} */
  const context = {
    sourceDir,
    sourcePath: options.sourcePath ? path.resolve(options.sourcePath) : null,
    locale: options.locale ?? null,
    route: options.route ?? null,
    address: options.address ?? null,
    origin: options.origin ?? null,
    imports,
    exports: exportsMap,
    resolve(id) {
      const rel = imports.get(id);
      if (!rel || !sourceDir || depth >= MAX_DEPTH) return null;
      const abs = path.resolve(sourceDir, rel);
      if (!existsSync(abs)) return null;
      return transformMdx(readFileSync(abs, 'utf8'), {
        ...options,
        sourcePath: abs,
        depth: depth + 1,
      }).trim();
    },
    // Write an identifier as a bare <Identifier /> tag of the body would be
    // written. Lets container rules (ContentTabs) hand non-MDX tab content —
    // plain React components — to the registry instead of losing it. One that
    // no rule writes is named, and stands in the text as the line of such a tag.
    dispatch(id) {
      return renderComponent({ type: 'mdxJsxFlowElement', name: id, attributes: [], children: [] }, context, options, icons);
    },
    // The builder's own rule for a tag, whatever the site's rules hold. A
    // rule of the site calls it where its component hands the props it is
    // given straight to one of the components every site has (a wrapper of
    // Carbon's notification): the text is then the one written for that
    // component, from the props of the wrapper. The node it is called with
    // is the wrapper's, so a rule that reads the name of its tag reads the
    // wrapper's.
    ruleOf(tag) {
      return getRule(tag);
    },
  };

  return (/** @type {object} */ tree) => {
    const taken = importsOf(tree);
    icons = taken.icons;
    for (const [name, from] of taken.defaults) imports.set(name, from);
    visit(tree, (node, index, parent) => {
      if (!parent || index == null) return undefined;

      if (node.type === 'mdxjsEsm') {
        collectExports(node, exportsMap); // capture `export const …` before dropping
        parent.children.splice(index, 1);
        return index;
      }
      if (node.type === 'yaml') {
        parent.children.splice(index, 1); // frontmatter
        return index;
      }
      if (EXPRESSION_TYPES.has(node.type)) {
        const words = wordsOf(node);
        if (words === '') {
          parent.children.splice(index, 1);
          return index;
        }
        const text = { type: 'text', value: words };
        parent.children[index] = node.type === 'mdxTextExpression' ? text : { type: 'paragraph', children: [text] };
        return SKIP;
      }
      if (JSX_TYPES.has(node.type)) {
        // HTML containers are layout, not content: unwrap and keep visiting.
        if (typeof node.name === 'string' && UNWRAP_TAGS.has(node.name)) {
          parent.children.splice(index, 1, ...node.children);
          return index; // revisit from the first spliced child
        }
        const value = renderComponent(node, context, options, icons);
        if (value === '') {
          parent.children.splice(index, 1); // nothing to say — leave no residue
          // Removing an inline node strands the space that followed it (it
          // would stringify as a hard `&#x20;` at a heading start) — trim it.
          const next = parent.children[index];
          if (node.type === 'mdxJsxTextElement' && next?.type === 'text') {
            next.value = String(next.value).replace(/^[ \t]+/, '');
          }
          return index;
        }
        parent.children[index] = { type: 'html', value };
        return SKIP; // replacement is verbatim; do not descend
      }
      return undefined;
    });
  };
}

/**
 * Transform MDX source into agentic Markdown text.
 *
 * @param {string} source
 * @param {TransformOptions} [options]
 * @returns {string}
 */
export function transformMdx(source, options = {}) {
  // noinspection JSValidateTypes
  const file = unified()
    .use(remarkParse)
    .use(remarkFrontmatter, ['yaml'])
    .use(remarkGfm)
    .use(remarkMdx)
    .use(agenticRules, options)
    .use(remarkStringify, {
      bullet: '-',
      fences: true,
      rule: '-',
      emphasis: '_',
      strong: '*',
    })
    .processSync(source);

  return String(file).trimEnd() + '\n';
}

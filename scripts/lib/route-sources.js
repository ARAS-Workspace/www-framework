// noinspection JSUnusedGlobalSymbols
// noinspection JSUnresolvedReference

/*
 * Copyright (C) 2026 Rıza Emre ARAS <r.emrearas@proton.me>
 *
 * This file is part of www-framework.
 *
 * www-framework is free software: you can redistribute it and/or modify it
 * under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or (at your
 * option) any later version. See <https://www.gnu.org/licenses/>.
 */

import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import _traverse from '@babel/traverse';

// Handle ESM/CJS interop for @babel/traverse. The `any` cast is because the
// CJS default export's `.default` property isn't visible to type inference.
const traverse = /** @type {any} */ (_traverse).default || _traverse;

/**
 * Expand a dynamic route into its concrete, content-backed routes.
 *
 * The renderer component lives at `<blog>/post`; its content lives in the
 * sibling `<blog>/posts/<slug>/`. Only directories holding a `meta.json`
 * qualify, so assets and scratch folders never become routes — and an absent
 * `posts/` directory simply yields nothing, which is the right answer for a
 * blog with no posts yet.
 *
 * Only a single trailing dynamic segment is supported; that is the only shape
 * the router uses.
 *
 * @param {string} rawRoute      Route carrying its dynamic segment, e.g. '/blog/:slug'.
 * @param {string} componentDir  Absolute directory of the renderer component.
 * @returns {Array<[string, string]>}  [concrete route, content directory] pairs.
 */
function expandContentRoute(rawRoute, componentDir) {
  const contentRoot = path.join(path.dirname(componentDir), 'posts');
  if (!existsSync(contentRoot)) return [];

  return readdirSync(contentRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => existsSync(path.join(contentRoot, entry.name, 'meta.json')))
    .map((entry) => [
      rawRoute.replace(/:[^/]+$/, entry.name),
      path.join(contentRoot, entry.name),
    ])
    .sort((a, b) => a[0].localeCompare(b[0]));
}

/**
 * Parse src/router/index.tsx and build a route → absolute page-directory map.
 *
 * The router is the single authority for route ↔ page directory. Only lazy
 * page components are mapped (`const X = lazy(() => import('…'))`). A route
 * with routes beneath it is a layout, and the one at `*` is the not-found page:
 * neither is a page of its own. Any other route whose page is taken another way
 * stops the reader. The browser would draw it, and no tool would know it: it
 * would have no document, no line in the site map and no test.
 *
 * Import → directory resolution (every page is a bare directory import
 * resolved via its own index.tsx):
 *   - `@pages/home`               → src/pages/home
 *   - `@pages/blog/index`         → src/pages/blog/index
 *   - `@pages/blog/post`          → src/pages/blog/post   (the :slug renderer)
 *   - `@shared/pages/x/CompFile`  → src/shared/pages/x    (component-file leaf)
 * Rule: an existing directory maps to itself; anything else (a component file)
 * maps to its parent directory.
 *
 * Dynamic routes are **expanded from the filesystem**, not stripped. A route
 * ending in a dynamic segment (`/blog/:slug`) is rendered by one generic
 * component (`src/pages/blog/post`) but resolves to many concrete URLs, one per
 * content directory in the renderer's sibling `posts/` folder:
 *
 *   /blog/:slug  +  src/pages/blog/post
 *       → /blog/merhaba-dunya  →  src/pages/blog/posts/merhaba-dunya
 *       → /blog/…              →  src/pages/blog/posts/…
 *
 * A content directory counts only when it holds a `meta.json`, so scaffolding
 * (`_template/`, which lives outside `posts/` anyway) and stray folders never
 * become routes. Expansion has to happen HERE rather than in a consumer
 * because every consumer shares this map — the prerender and the worker's
 * contract suite (through `buildRouteList`), generate-llms.js, build-llms.js
 * and the agentic-data-builder's coordinate resolver, which imports this file
 * dynamically — and all of them need the concrete per-post routes and
 * directories. Stripping the segment instead would also collapse
 * `/blog/:slug` onto `/blog` and clobber the index route.
 *
 * @param {string} routerPath  Absolute path to src/router/index.tsx.
 * @param {string} srcRoot     Absolute path to src/ — `@pages` resolves to
 *   `<srcRoot>/pages`, `@shared` to `<srcRoot>/shared`.
 * @returns {{ routeDir: Map<string, string>, routePage: Map<string, { component: string, content: string }> }}
 *   route → page directory, and route → the module file of its page with the
 *   directory its MDX bodies live in
 */
function readRouter(routerPath, srcRoot) {
  const ast = parse(readFileSync(routerPath, 'utf8'), {
    sourceType: 'module',
    plugins: ['typescript', 'jsx'],
  });

  const ALIASES = [
    { prefix: '@pages/', root: path.join(srcRoot, 'pages') },
    { prefix: '@shared/', root: path.join(srcRoot, 'shared') },
  ];

  /** @param {string} lit  Lazy-import string literal. @returns {string|null} */
  const resolveDir = (lit) => {
    const alias = ALIASES.find((a) => lit.startsWith(a.prefix));
    if (!alias) return null;
    const abs = path.join(alias.root, lit.slice(alias.prefix.length));
    if (existsSync(abs) && statSync(abs).isDirectory()) return abs;
    return path.dirname(abs);
  };

  /** @param {string} lit  Lazy-import string literal. @returns {string|null} The module file behind it. */
  const resolveFile = (lit) => {
    const alias = ALIASES.find((a) => lit.startsWith(a.prefix));
    if (!alias) return null;
    const abs = path.join(alias.root, lit.slice(alias.prefix.length));
    return existsSync(abs) && statSync(abs).isDirectory() ? path.join(abs, 'index.tsx') : `${abs}.tsx`;
  };

  // ── Pass 1: component name → source directory ─────────────────────
  /** @type {Map<string, string>} */
  const componentDir = new Map();
  /** @type {Map<string, string>} */
  const componentFile = new Map();
  // Arrow-as-property (not a method shorthand) so it isn't misread as an unused
  // named method — Babel invokes it as a visitor, it's never "unused".
  traverse(ast, {
    VariableDeclarator: (p) => {
      const name = p.node.id?.name;
      const init = p.node.init;
      if (!name || init?.type !== 'CallExpression' || init.callee?.name !== 'lazy') return;
      const body = init.arguments[0]?.body; // () => import('…')
      if (body?.type !== 'CallExpression' || body.callee?.type !== 'Import') return;
      const lit = body.arguments[0];
      if (lit?.type !== 'StringLiteral') return;
      const dir = resolveDir(lit.value);
      if (dir) {
        componentDir.set(name, dir);
        componentFile.set(name, resolveFile(lit.value));
      }
    },
  });

  // ── Pass 2: walk the route tree, accumulate paths, map route → dir ─
  /** @type {Map<string, string>} */
  const routeDir = new Map();
  /** @type {Map<string, { component: string, content: string }>} */
  const routePage = new Map();

  const joinPath = (parent, child) => {
    if (!child) return parent;
    if (child.startsWith('/')) return child;
    return parent === '/' ? `/${child}` : `${parent}/${child}`;
  };

  /**
   * @param {any} objNode
   * @param {string} parentPath
   */
  const walk = (objNode, parentPath) => {
    let curPath = parentPath;
    let isIndex = false;
    let elementName;
    let children;
    for (const prop of objNode.properties) {
      if (prop.type !== 'ObjectProperty') continue;
      const key = prop.key.name ?? prop.key.value;
      if (key === 'path' && prop.value.type === 'StringLiteral') {
        curPath = joinPath(parentPath, prop.value.value);
      } else if (key === 'index' && prop.value.type === 'BooleanLiteral') {
        isIndex = prop.value.value;
      } else if (key === 'element' && prop.value.type === 'JSXElement') {
        elementName = prop.value.openingElement?.name?.name;
      } else if (key === 'children' && prop.value.type === 'ArrayExpression') {
        children = prop.value.elements;
      }
    }

    const raw = (isIndex ? parentPath : curPath) || '/';
    if (elementName && componentDir.has(elementName)) {
      const dir = componentDir.get(elementName);
      if (raw.includes(':')) {
        // Content-driven route → one entry per content directory (see header).
        for (const [route, contentDir] of expandContentRoute(raw, dir)) {
          routeDir.set(route, contentDir);
          routePage.set(route, { component: componentFile.get(elementName), content: contentDir });
        }
      } else {
        routeDir.set(raw, dir);
        routePage.set(raw, { component: componentFile.get(elementName), content: dir });
      }
    }
    if (!children && curPath !== '*' && !curPath.endsWith('/*') && !(elementName && componentDir.has(elementName))) {
      throw new Error(
        `src/router/index.tsx: the route ${raw} draws ${elementName ? `<${elementName}>` : 'nothing that is written there'}, which is no page the build knows: a page is taken with lazy(() => import('@pages/…')) and stands in the route's element`
      );
    }
    if (children) for (const c of children) entry(c, curPath);
  };

  /**
   * One entry of a list of routes. One that is not written out there (a
   * spread, a name) would be passed by without a word.
   * @param {any} node
   * @param {string} parentPath
   */
  const entry = (node, parentPath) => {
    if (node?.type !== 'ObjectExpression') throw new Error(`src/router/index.tsx: an entry of the route table under ${parentPath || '/'} is not written out there: the build reads the routes from the file`);
    walk(node, parentPath);
  };

  traverse(ast, {
    CallExpression(p) {
      if (p.node.callee?.name !== 'createBrowserRouter') return;
      const arr = p.node.arguments[0];
      if (arr?.type !== 'ArrayExpression') return;
      for (const el of arr.elements) entry(el, '');
    },
    // The table as an exported array of its own, apart from the call that
    // makes the browser's router from it.
    VariableDeclarator(p) {
      if (p.node.id?.name !== 'routes' || p.node.init?.type !== 'ArrayExpression') return;
      for (const el of p.node.init.elements) entry(el, '');
    },
  });

  return { routeDir, routePage };
}

/**
 * Route → page directory, read from the router (see `readRouter`).
 *
 * @param {string} routerPath  Absolute path to src/router/index.tsx.
 * @param {string} srcRoot     Absolute path to src/.
 * @returns {Map<string, string>}
 */
export function buildRouteMap(routerPath, srcRoot) {
  return readRouter(routerPath, srcRoot).routeDir;
}

/**
 * Route → the module file of its page (the router's lazy import) and the
 * directory its MDX bodies live in: the page's own directory, or the content
 * directory of a post. The prerender reads the files a document loads from
 * these.
 *
 * @param {string} routerPath  Absolute path to src/router/index.tsx.
 * @param {string} srcRoot     Absolute path to src/.
 * @returns {Map<string, { component: string, content: string }>}
 */
export function buildRoutePages(routerPath, srcRoot) {
  return readRouter(routerPath, srcRoot).routePage;
}

/**
 * Order routes by depth then name: the order the list is handed out in.
 * @param {Iterable<string>} routes
 * @returns {string[]}
 */
function sortRoutes(routes) {
  return [...routes].sort((a, b) => {
    const depthA = (a.match(/\//g) || []).length;
    const depthB = (b.match(/\//g) || []).length;
    if (depthA !== depthB) return depthA - depthB;
    return a.localeCompare(b);
  });
}

/**
 * The routes of the site as a list, ordered by depth then name: what the
 * prerender renders and writes into the worker and the sitemap, and what the
 * worker's contract suite asks the build for. A caller reads the router for
 * itself, so the list is the router's and the posts directory's as they
 * stand, with no file kept in between.
 *
 * @param {string} routerPath  Absolute path to src/router/index.tsx.
 * @param {string} srcRoot     Absolute path to src/.
 * @returns {string[]}
 */
export function buildRouteList(routerPath, srcRoot) {
  return sortRoutes(readRouter(routerPath, srcRoot).routeDir.keys());
}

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
// noinspection JSUnusedGlobalSymbols

import { rule as Mermaid } from './rules/Mermaid.js';
import { rule as ContentTabs } from './rules/ContentTabs.js';
import { rule as InlineNotification } from './rules/InlineNotification.js';
import { rule as Link } from './rules/Link.js';
import { rule as Button } from './rules/Button.js';
import { rule as CarbonIcons } from './rules/CarbonIcons.js';
import { rule as AIChatAssistant } from './rules/AIChatAssistant.js';
import { rule as DinoGame } from './rules/DinoGame.js';
import { rule as Figure } from './rules/Figure.js';

/**
 * The components every site has: those of the shared modules, Carbon's and the
 * router's link. To teach the builder about one of them, add a rule module
 * named by its tag (rules/<Tag>.js), which exports the rule as `rule`, and
 * one entry here. A rule that writes a sentence of its own keeps one for
 * each language and gives the English one to any other. What rules share
 * stands under rules/_shared. The rule of a component only one site has
 * stands in that site: src/local/llms/rules.ts is its table, read by
 * generate.js, and its rules stand beside it (lib/<Tag>.ts).
 * @type {import('./types.js').Rules}
 */
const REGISTRY = {
  Mermaid,
  AIChatAssistant,
  DinoGame,
  ContentTabs,
  Figure,
  InlineNotification,
  // Navigation: react-router links and raw anchors share one markdown-link rule.
  Link,
  a: Link,
  Button,
  // @carbon/icons-react tags — one name-dispatched rule (✓/✗ or dropped).
  Checkmark: CarbonIcons,
  Close: CarbonIcons,
  Industry: CarbonIcons,
  Building: CarbonIcons,
  Rocket: CarbonIcons,
  Enterprise: CarbonIcons,
  Chemistry: CarbonIcons,
  Education: CarbonIcons,
  Idea: CarbonIcons,
};

/**
 * Look up the rule for a JSX tag, or `null` when none is registered. A rule of
 * the site's own comes first.
 * @param {string} tag
 * @param {import('./types.js').Rules} [own]  The rules of the site.
 * @returns {import('./types.js').RuleFn | null}
 */
export function getRule(tag, own = {}) {
  // Member tags (e.g. `Mermaid.Lazy`) fall back to their base component's rule.
  const base = tag.split('.')[0];
  return own[tag] ?? own[base] ?? REGISTRY[tag] ?? REGISTRY[base] ?? null;
}

/**
 * The entry of a site's table a tag takes its rule from: the tag or, for a
 * member tag, its base. Null when the site holds no rule for it.
 * @param {string} tag
 * @param {import('./types.js').Rules} [own]  The rules of the site.
 * @returns {string | null}
 */
export function ownEntry(tag, own = {}) {
  const base = tag.split('.')[0];
  if (own[tag]) return tag;
  return own[base] ? base : null;
}

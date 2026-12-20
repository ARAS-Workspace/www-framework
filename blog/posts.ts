// SPDX-License-Identifier: AGPL-3.0-or-later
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

/**
 * The post registry: what a site's posts become once the site hands them
 * over.
 *
 * A site reads its own posts from where it keeps them and calls
 * `createPostRegistry` once with what it read: every `meta.json` by its
 * path, and for each language the loaders of the bodies by their path (the
 * two shapes `import.meta.glob` gives). With them it names the language a
 * post falls back to. The path of a post ends in `<slug>/<file>`, and that
 * is all this module reads from it: it names no folder and no language of a
 * site.
 */

import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

import type { Locale } from '@shared/i18n';
import type { BlogPostFile, BlogPostMeta } from './blog-types';
import { byCreatedDesc } from './blog-helpers';

/** '…/<slug>/meta.json' → '<slug>'. */
const slugFromKey = (key: string): string => key.split('/').at(-2) ?? '';

/** The loaders of the bodies of one language, by the path of each file. */
type BodyLoaders = Record<string, () => Promise<unknown>>;

export interface PostRegistry {
  /** Every published post, newest first. */
  posts: BlogPostMeta[];
  /**
   * Look up one post's metadata.
   *
   * @param slug - Slug from the route params; `undefined` is tolerated so
   *   callers can pass `useParams()` output straight through.
   */
  getPost: (slug: string | undefined) => BlogPostMeta | undefined;
  /**
   * Lazy MDX body for a post, falling back to the body in the site's default
   * language when a post has not been translated.
   *
   * @param slug   - The post's slug
   * @param locale - Preferred language
   * @returns The lazy component, or `null` when the post has no body at all.
   */
  getPostBody: (slug: string, locale: Locale) => LazyExoticComponent<ComponentType> | null;
}

/**
 * Build the registry of a site's posts.
 *
 * @param metaModules - Every post's `meta.json`, by the path of the file
 * @param bodyModules - For each language, the loaders of the MDX bodies
 * @param defaultLocale - The language a post falls back to where it has no
 *   body in the one that is asked for
 */
export const createPostRegistry = (
  metaModules: Record<string, BlogPostFile>,
  bodyModules: Record<Locale, BodyLoaders>,
  defaultLocale: Locale
): PostRegistry => {
  const posts: BlogPostMeta[] = Object.entries(metaModules)
    .map(([key, meta]) => ({ ...meta, slug: slugFromKey(key) }))
    .sort((a, b) => byCreatedDesc(a.kv.createdAt, b.kv.createdAt));

  const postsBySlug = new Map(posts.map((post) => [post.slug, post]));

  // One map for each language the site handed over, whichever they are.
  const bodiesBySlug = Object.fromEntries(
    Object.entries(bodyModules).map(([locale, loaders]) => [
      locale,
      new Map(Object.entries(loaders).map(([key, load]) => [slugFromKey(key), load])),
    ])
  ) as Record<Locale, Map<string, () => Promise<unknown>>>;

  // `lazy()` must return a stable component identity across renders — a fresh
  // one on every render would unmount and refetch the body each time.
  const bodyCache = new Map<string, LazyExoticComponent<ComponentType>>();

  return {
    posts,
    getPost: (slug) => (slug ? postsBySlug.get(slug) : undefined),
    getPostBody: (slug, locale) => {
      const cacheKey = `${locale}:${slug}`;
      const cached = bodyCache.get(cacheKey);
      if (cached) return cached;

      const load = bodiesBySlug[locale]?.get(slug) ?? bodiesBySlug[defaultLocale]?.get(slug);
      if (!load) return null;

      const Body = lazy(load as () => Promise<{ default: ComponentType }>);
      bodyCache.set(cacheKey, Body);
      return Body;
    },
  };
};

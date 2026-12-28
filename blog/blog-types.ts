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

import type { Locale } from '@shared/i18n';

// ============================================================================
// Blog content types
// ----------------------------------------------------------------------------
// `BlogPostFile` is exactly what a post's meta.json holds. `slug` is NOT part
// of it — it is derived from the containing directory name, so the folder is
// the single source of truth and the two can never disagree. The content
// registry injects it, producing `BlogPostMeta`.
// ============================================================================

export interface BlogPostSeo {
  title: string;
  description: string;
  /** Per-locale labels ('ağ' vs 'networking'). Data only — rendered as chips
   *  and emitted as schema `keywords`; deliberately not a navigable taxonomy. */
  tags: string[];
}

export interface BlogPostFile {
  /** Wall-clock stamps in the site's time zone, 'DD/MM/YYYY HH:mm'. Shared across locales. */
  kv: { createdAt: string; updatedAt: string };
  /** Byline. Optional — omit it and the post is attributed to the site owner.
   *  Shared across locales. */
  author?: string;
  seo: Record<Locale, BlogPostSeo>;
}

export interface BlogPostMeta extends BlogPostFile {
  /** Derived from the post's directory name. */
  slug: string;
}

/**
 * Root-relative cover URL for a post. Every post gets a generated card at a
 * fixed, unhashed path under `public/assets/blog/` (a build artifact — see
 * tools/scripts/generate-covers.js), so there is always an image and nothing to
 * configure per post. Both the SEO meta tags and the BlogPosting schema resolve
 * the cover through here so they never diverge.
 */
export const coverPath = (meta: BlogPostMeta, locale: Locale): string =>
  `/assets/blog/${meta.slug}/cover.${locale}.png`;

/** The size of a cover: the canvas the site's design draws on (src/local/brand/cover.ts). */
export const COVER_SIZE = { width: 1200, height: 630 };

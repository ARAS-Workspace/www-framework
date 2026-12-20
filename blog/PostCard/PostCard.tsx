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

import React from 'react';
import { Link } from 'react-router-dom';
import { Tag } from '@carbon/react';
import { Calendar, ArrowRight } from '@carbon/icons-react';

import { useLocale, useLang } from '@shared/i18n';
import { useSiteConfig, languageTag } from '@shared/seo';
import type { BlogPostMeta } from '../blog-types';
import { toISO } from '@shared/lib/date-helpers';
import { formatBlogDate } from '../blog-helpers';
import en from './lang/en.json';
import tr from './lang/tr.json';
import './PostCard.scss';

// The text of the card: one file for each language, read through useLang.
const lang = { en, tr };

export interface PostCardProps {
  meta: BlogPostMeta;
  /** The time zone the dates of the post are written in. The site names it, and the page hands it over. */
  timeZone: string;
}

const PostCard: React.FC<PostCardProps> = ({ meta, timeZone }) => {
  const { locale, defaultLocale } = useLocale();
  const site = useSiteConfig(locale);
  const s = useLang(lang);
  // A post that is not translated shows what it says in the site's default language.
  const seo = meta.seo[locale] ?? meta.seo[defaultLocale];

  return (
    <article className="post-card">
      <Link to={`/blog/${meta.slug}`} className="post-card__link">
        <div className="post-card__date">
          <Calendar size={16} />
          <time dateTime={toISO(meta.kv.createdAt, timeZone)}>
            {formatBlogDate(meta.kv.createdAt, languageTag(site), timeZone)}
          </time>
        </div>

        <h3 className="post-card__title">{seo.title}</h3>
        <p className="post-card__excerpt">{seo.description}</p>

        {/* Tags are labels, not links — the site has no tag taxonomy. */}
        {(seo.tags ?? []).length > 0 && (
          <div className="post-card__tags">
            {seo.tags.map((tag) => (
              <Tag key={tag} type="cool-gray" size="sm">
                {tag}
              </Tag>
            ))}
          </div>
        )}

        <span className="post-card__cta">
          {s.readMore}
          <ArrowRight size={16} />
        </span>
      </Link>
    </article>
  );
};

export default PostCard;

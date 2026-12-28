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

import React, { Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Grid, Column, Tag, Button } from '@carbon/react';
import { Calendar, UserAvatar, ArrowLeft } from '@carbon/icons-react';

import { useLocale, useLang } from '@shared/i18n';
import { SEO, useSiteConfig, languageTag, type Schema } from '@shared/seo';
import { MDXPageRenderer } from '@shared/mdx/MDXPageRenderer';
import { LoadingSpinner } from '@shared/ui/LoadingSpinner';
import { toISO } from '@shared/lib/date-helpers';
import { formatBlogDate } from '../blog-helpers';
import { COVER_SIZE, coverPath, type BlogPostMeta } from '../blog-types';
import en from './lang.en.json';
import tr from './lang.tr.json';
import './BlogPost.scss';

// The text of the post's frame: one file for each language, read through useLang.
const lang = { en, tr };

export interface BlogPostProps {
  meta: BlogPostMeta;
  /**
   * The body of the post in the language of the page, or null when the post
   * has none. The site reads its posts, and the page hands the body over.
   */
  body: LazyExoticComponent<ComponentType> | null;
  /** The structured data of the post. The site writes its own, and the page hands it over. */
  schemas?: readonly Schema[];
  /** The time zone the dates of the post are written in. The site names it, and the page hands it over. */
  timeZone: string;
}

const BlogPost: React.FC<BlogPostProps> = ({ meta, body: Body, schemas, timeZone }) => {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const site = useSiteConfig(locale);
  const s = useLang(lang);
  // A post is written in every language of the site: the build stops on one that is not.
  const seo = meta.seo[locale];

  // Posts are attributed to the site owner unless the byline says otherwise.
  const author = meta.author ?? site.author.name;

  return (
    <>
      <SEO
        type="article"
        title={seo.title}
        description={seo.description}
        path={`/blog/${meta.slug}`}
        image={coverPath(meta, locale)}
        imageSize={COVER_SIZE}
        schemas={schemas}
      />

      <article className="blog-post">
        <Grid className="blog-post__head">
          <Column lg={16} md={8} sm={4}>
            <Button
              kind="ghost"
              size="sm"
              renderIcon={ArrowLeft}
              className="blog-post__back"
              onClick={() => navigate('/blog')}
            >
              {s.backToBlog}
            </Button>

            <h1 className="blog-post__title">{seo.title}</h1>

            <div className="blog-post__meta">
              <span className="blog-post__meta-item">
                <Calendar size={16} />
                <time dateTime={toISO(meta.kv.createdAt, timeZone)}>
                  {formatBlogDate(meta.kv.createdAt, languageTag(site), timeZone)}
                </time>
              </span>
              <span className="blog-post__meta-item">
                <UserAvatar size={16} />
                {author}
              </span>
            </div>

            {(seo.tags ?? []).length > 0 && (
              <div className="blog-post__tags">
                {seo.tags.map((tag) => (
                  <Tag key={tag} type="cool-gray" size="sm">
                    {tag}
                  </Tag>
                ))}
              </div>
            )}
          </Column>
        </Grid>

        <div className="blog-post__body">
          {Body && (
            <Suspense fallback={<LoadingSpinner fullpage />}>
              <MDXPageRenderer content={Body} />
            </Suspense>
          )}
        </div>
      </article>
    </>
  );
};

export default BlogPost;

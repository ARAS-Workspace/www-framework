import React, { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { resolveSiteConfig, useSeoConfig } from './seoConfig';
import { generateTitle, generateUrl, generateImageUrl } from './seo-utils';
import { createSchemaContext, resolveSchemas, type Schema } from './schema';
import { useLocale } from '@shared/hooks';
import type { Locale } from '@shared/translations';
import { useHead } from './useHead';

export interface SEOProps {
  title?: string;
  description?: string;
  image?: string;
  path?: string;
  type?: 'website' | 'article';
  noIndex?: boolean;
  /** The structured data of the page: schemas, each built from the context `SEO` makes. */
  schemas?: readonly Schema[];
}

const SEO: React.FC<SEOProps> = ({
  title,
  description,
  image,
  path,
  type = 'website',
  noIndex = false,
  schemas: propSchemas = [],
}) => {
  const { locale, locales, defaultLocale } = useLocale();

  const seoConfig = useSeoConfig();
  const siteConfig = resolveSiteConfig(seoConfig, locale);
  const finalDescription = description || siteConfig.description;
  const fullTitle = generateTitle(siteConfig, title);
  // The router's address: the same in the server render and in the browser.
  const { pathname } = useLocation();
  const currentPath = path || pathname;
  const fullUrl = generateUrl(siteConfig, currentPath);
  const fullImage = generateImageUrl(siteConfig, image);
  const robotsContent = noIndex ? 'noindex, nofollow' : 'index, follow';

  // The bare URL serves the default locale; other locales live behind
  // `?locale=` (the Worker negotiates). Canonical and hreflang below must
  // agree with that contract — and with the sitemap's alternates.
  //
  // Each locale variant is canonical to ITSELF: the default locale to the
  // bare URL, others to their `?locale=` URL. A TR page whose canonical
  // pointed at the bare (EN) URL would tell Google to drop the TR variant.
  const localeUrl = (l: Locale) => (l === defaultLocale ? fullUrl : `${fullUrl}?locale=${l}`);
  const canonicalUrl = localeUrl(locale);
  const altOgLocales = locales.filter((l) => l !== locale).map((l) => seoConfig[l].locale);

  // The page hands over schemas, not finished nodes: each is built here,
  // from the language of the page and the identity of the site.
  const allSchemas = useMemo(
    () => resolveSchemas(propSchemas, createSchemaContext(siteConfig, locale)),
    [propSchemas, siteConfig, locale]
  );

  // A page that asks to stay unindexed names no address of its own: no
  // og:url, no twitter:url, and below no canonical and no hreflang. The
  // not-found document is rendered once and served for every missing path, so
  // an address written into it would be the one it was rendered from.
  const meta = useMemo(() => [
    { name: 'title', content: fullTitle },
    { name: 'description', content: finalDescription },
    { name: 'author', content: siteConfig.author.name },
    { name: 'robots', content: robotsContent },
    { httpEquiv: 'content-language', content: locale },
    { property: 'og:type', content: type },
    ...(noIndex ? [] : [{ property: 'og:url', content: canonicalUrl }]),
    { property: 'og:title', content: fullTitle },
    { property: 'og:description', content: finalDescription },
    { property: 'og:image', content: fullImage },
    { property: 'og:site_name', content: siteConfig.name },
    { property: 'og:locale', content: siteConfig.locale },
    ...altOgLocales.map((content) => ({ property: 'og:locale:alternate', content })),
    { name: 'twitter:card', content: 'summary_large_image' },
    ...(noIndex ? [] : [{ name: 'twitter:url', content: canonicalUrl }]),
    { name: 'twitter:title', content: fullTitle },
    { name: 'twitter:description', content: finalDescription },
    { name: 'twitter:image', content: fullImage },
  ], [fullTitle, finalDescription, canonicalUrl, fullImage, type, robotsContent, noIndex, locale, siteConfig, altOgLocales]);

  const links = useMemo(() => (noIndex ? [] : [
    { rel: 'canonical', href: canonicalUrl },
    // hreflang pair + x-default — identical on every locale variant, and
    // each href matches that variant's own canonical (sitemap agrees).
    ...locales.map((l) => ({ rel: 'alternate', href: localeUrl(l), hrefLang: l })),
    { rel: 'alternate', href: fullUrl, hrefLang: 'x-default' },
  ]), [canonicalUrl, fullUrl, locale, locales, defaultLocale, noIndex]);

  useHead({
    title: fullTitle,
    lang: locale,
    meta,
    links,
    schemas: allSchemas,
  });

  return null;
};

export default SEO;

import React, { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { resolveSiteConfig, useSeoConfig, type ImageSize } from './seoConfig';
import { generateTitle, generateUrl, generateImageUrl } from './seo-utils';
import { createSchemaContext, resolveSchemas, type Schema } from './schema';
import { addressIn, useLocale, type Locale } from '@shared/i18n';
import { useHead } from './useHead';

export interface SEOProps {
  title?: string;
  description?: string;
  image?: string;
  path?: string;
  /** The size of the picture. A page that names a picture names its size too. */
  imageSize?: ImageSize;
  type?: 'website' | 'article';
  noIndex?: boolean;
  /** The structured data of the page: schemas, each built from the context `SEO` makes. */
  schemas?: readonly Schema[];
}

const SEO: React.FC<SEOProps> = ({
  title,
  description,
  image,
  imageSize,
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
  // The router's route: the same in the server render and in the browser,
  // and without the language, which the router was started under. A slash
  // at its end is not part of it.
  const { pathname } = useLocation();
  const asked = path || pathname;
  const route = asked.length > 1 ? asked.replace(/\/+$/, '') : asked;
  const fullImage = generateImageUrl(siteConfig, image);
  // The picture of the site holds its name, and the picture of a page its title.
  const imageAlt = image ? fullTitle : siteConfig.name;
  const { width, height } = image ? (imageSize ?? {}) : siteConfig.defaultImageSize;
  const robotsContent = noIndex ? 'noindex, nofollow' : 'index, follow';

  // A page has one address in each language: its route under the language's
  // name, where the worker serves it. Canonical and hreflang below must
  // agree with that contract — and with the sitemap's alternates.
  //
  // Each language is canonical to ITSELF: a Turkish page whose canonical
  // pointed at the English address would tell Google to drop the Turkish
  // one. x-default is the language an address that names none is sent to.
  const localeUrl = (l: Locale) => generateUrl(siteConfig, addressIn(l, route));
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
    ...(width && height
      ? [
          { property: 'og:image:width', content: String(width) },
          { property: 'og:image:height', content: String(height) },
        ]
      : []),
    { property: 'og:image:alt', content: imageAlt },
    { property: 'og:site_name', content: siteConfig.name },
    { property: 'og:locale', content: siteConfig.locale },
    ...altOgLocales.map((content) => ({ property: 'og:locale:alternate', content })),
    { name: 'twitter:card', content: 'summary_large_image' },
    ...(noIndex ? [] : [{ name: 'twitter:url', content: canonicalUrl }]),
    { name: 'twitter:title', content: fullTitle },
    { name: 'twitter:description', content: finalDescription },
    { name: 'twitter:image', content: fullImage },
  ], [fullTitle, finalDescription, canonicalUrl, fullImage, imageAlt, width, height, type, robotsContent, noIndex, locale, siteConfig, altOgLocales]);

  const links = useMemo(() => (noIndex ? [] : [
    { rel: 'canonical', href: canonicalUrl },
    // hreflang pair + x-default — identical on every locale variant, and
    // each href matches that variant's own canonical (sitemap agrees).
    ...locales.map((l) => ({ rel: 'alternate', href: localeUrl(l), hrefLang: l })),
    { rel: 'alternate', href: localeUrl(defaultLocale), hrefLang: 'x-default' },
  ]), [canonicalUrl, siteConfig.url, route, locales, defaultLocale, noIndex]);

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

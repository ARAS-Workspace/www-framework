import React, { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { getSiteConfig } from '@shared/config/seoConfig';
import { generateTitle, generateUrl, generateImageUrl } from '@shared/utils/seo-utils';
import { useLocale } from '@shared/hooks';
import { useHead } from '@shared/hooks/useHead';

export interface SEOProps {
  title?: string;
  description?: string;
  image?: string;
  path?: string;
  type?: 'website' | 'article';
  noIndex?: boolean;
  schemas?: any[];
}

// The bare URL serves the default locale; other locales live behind
// `?locale=` (the Worker negotiates). Canonical and hreflang below must
// agree with that contract — and with the sitemap's alternates.
const DEFAULT_LOCALE = 'tr';
const LOCALES: Array<'tr' | 'en'> = ['tr', 'en'];

const SEO: React.FC<SEOProps> = ({
  title,
  description,
  image,
  path,
  type = 'website',
  noIndex = false,
  schemas: propSchemas = [],
}) => {
  const { locale } = useLocale();

  const siteConfig = getSiteConfig(locale);
  const finalDescription = description || siteConfig.description;
  const fullTitle = generateTitle(title, locale);
  // The router's address: the same in the server render and in the browser.
  const { pathname } = useLocation();
  const currentPath = path || pathname;
  const fullUrl = generateUrl(currentPath, locale);
  const fullImage = generateImageUrl(image, locale);
  const robotsContent = noIndex ? 'noindex, nofollow' : 'index, follow';

  // Each locale variant is canonical to ITSELF: the default locale to the
  // bare URL, others to their `?locale=` URL. A TR page whose canonical
  // pointed at the bare (EN) URL would tell Google to drop the TR variant.
  const localeUrl = (l: 'tr' | 'en') => (l === DEFAULT_LOCALE ? fullUrl : `${fullUrl}?locale=${l}`);
  const canonicalUrl = localeUrl(locale);
  const altOgLocale = getSiteConfig(locale === 'en' ? 'tr' : 'en').locale;

  const allSchemas = propSchemas;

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
    { property: 'og:locale:alternate', content: altOgLocale },
    { name: 'twitter:card', content: 'summary_large_image' },
    ...(noIndex ? [] : [{ name: 'twitter:url', content: canonicalUrl }]),
    { name: 'twitter:title', content: fullTitle },
    { name: 'twitter:description', content: finalDescription },
    { name: 'twitter:image', content: fullImage },
  ], [fullTitle, finalDescription, canonicalUrl, fullImage, type, robotsContent, noIndex, locale, siteConfig, altOgLocale]);

  const links = useMemo(() => (noIndex ? [] : [
    { rel: 'canonical', href: canonicalUrl },
    // hreflang pair + x-default — identical on every locale variant, and
    // each href matches that variant's own canonical (sitemap agrees).
    ...LOCALES.map((l) => ({ rel: 'alternate', href: localeUrl(l), hrefLang: l })),
    { rel: 'alternate', href: fullUrl, hrefLang: 'x-default' },
  ]), [canonicalUrl, fullUrl, locale, noIndex]);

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

import React, { createContext, useContext, type ReactNode } from 'react';
import type { Locale } from '@shared/i18n';

/** The size of a picture, in pixels. */
export interface ImageSize {
  width: number;
  height: number;
}

export interface SiteConfig {
  name: string;
  title: string;
  description: string;
  url: string;
  href?: string;
  locale: string;
  author: {
    name: string;
    url?: string;
  };
  social: {
    twitter?: string | null;
    linkedin?: string | null;
    github?: string | null;
  };
  defaultImage: string;
  /** The size of that picture, in pixels. */
  defaultImageSize: ImageSize;
  logo: string;
}

/**
 * What a site tells the SEO module about itself: its identity, once per
 * language. The site writes it in its own area and gives it to `SeoProvider`
 * where the application is put together. Nothing here knows which site it is.
 */
export type SeoConfig = Record<Locale, SiteConfig>;

const SeoConfigContext = createContext<SeoConfig | undefined>(undefined);

export const SeoProvider: React.FC<{ children: ReactNode; config: SeoConfig }> = ({ children, config }) => (
  <SeoConfigContext.Provider value={config}>{children}</SeoConfigContext.Provider>
);

/** The identity of the site in every language, as the site gave it. */
export const useSeoConfig = (): SeoConfig => {
  const config = useContext(SeoConfigContext);
  if (!config) {
    throw new Error('useSeoConfig must be used within SeoProvider');
  }
  return config;
};

/**
 * The identity in one language. In the browser the address is the one the
 * page was opened at, so a copy served from another address names itself.
 */
export const resolveSiteConfig = (config: SeoConfig, locale: Locale): SiteConfig => {
  const site = config[locale];
  const isClient = typeof window !== 'undefined';
  return {
    ...site,
    url: isClient ? window.location.origin : site.url,
    href: isClient ? `${window.location.origin}${window.location.pathname}` : site.url,
  };
};

/** The identity of the site in the given language, for a component. */
export const useSiteConfig = (locale: Locale): SiteConfig => resolveSiteConfig(useSeoConfig(), locale);

/**
 * The language and region of an identity as a BCP 47 tag ('tr-TR'), the form
 * `Intl` and `inLanguage` take. An identity names them the way Open Graph
 * does, with an underscore ('tr_TR').
 */
export const languageTag = (site: Pick<SiteConfig, 'locale'>): string => site.locale.replace('_', '-');

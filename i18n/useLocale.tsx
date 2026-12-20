import React, { createContext, useContext, useState, useCallback, useMemo, ReactNode } from 'react';
import { isLocale, localesLedBy, type Locale } from './locale';

interface LocaleContextValue {
  locale: Locale;
  changeLocale: (newLocale: Locale) => void;
  /** The locales the site is served in: the languages of the module, the default one first. */
  locales: readonly Locale[];
  /** The locale the bare address serves. */
  defaultLocale: Locale;
}

interface LocaleProviderProps {
  children: ReactNode;
  /** The locale the bare address serves. The site is served in every language of the module. */
  defaultLocale: Locale;
  /** The locale of the document, where one was rendered. */
  initial?: string;
}

const LocaleContext = createContext<LocaleContextValue | undefined>(undefined);

export const LocaleProvider: React.FC<LocaleProviderProps> = ({ children, defaultLocale, initial }) => {
  const locales = useMemo(() => localesLedBy(defaultLocale), [defaultLocale]);
  const [locale, setLocale] = useState<Locale>(() => {
    // Every candidate below is attacker-supplied. It is held to the names of
    // the module's own languages and never used as a key first:
    // `?locale=constructor` names a property of every object, and no locale.

    // The locale of the document: the server render names it, and the browser
    // reads it back from the document it adopts.
    if (initial && isLocale(initial)) return initial;

    try {
      // 1. URL parameter (an address may name its language, as in the worker)
      const urlLocale = new URLSearchParams(window.location.search).get('locale');
      if (urlLocale && isLocale(urlLocale)) return urlLocale;

      // 2. Cookie (user explicit choice - persistent)
      const cookieLocale = document.cookie.match(/preferred_locale=(\w+)/)?.[1];
      if (cookieLocale && isLocale(cookieLocale)) return cookieLocale;

      // 3. HTML lang attribute (server/worker decision)
      const htmlLang = document.documentElement.getAttribute('lang');
      if (htmlLang && isLocale(htmlLang)) return htmlLang;

      // 4. Browser language fallback
      const browserLang = navigator.language.split('-')[0];
      if (isLocale(browserLang)) return browserLang;

      // 5. Default
      return defaultLocale;
    } catch {
      return defaultLocale;
    }
  });

  if (typeof document !== 'undefined') document.documentElement.lang = locale;

  const changeLocale = useCallback((newLocale: Locale) => {
    setLocale(newLocale);
    document.documentElement.lang = newLocale;
    try {
      const maxAge = 60 * 60 * 24 * 365;
      const secure = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `preferred_locale=${newLocale}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
    } catch (error) {
      console.warn('Failed to set cookie:', error);
    }
  }, []);

  const value = useMemo(
    () => ({ locale, changeLocale, locales, defaultLocale }),
    [locale, changeLocale, locales, defaultLocale]
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
};

export const useLocale = (): LocaleContextValue => {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error('useLocale must be used within LocaleProvider');
  }
  return context;
};

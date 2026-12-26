import React, { createContext, useContext, useMemo, ReactNode } from 'react';
import { LOCALES, type Locale } from './locale';

interface LocaleContextValue {
  /** The language of the document. It does not change while the document is open: another language is another address. */
  locale: Locale;
  /** The locales the site is served in: the languages of the module, as its file names them. */
  locales: readonly Locale[];
  /** The locale an address that names none is sent to. No page is drawn from it. */
  defaultLocale: Locale;
}

interface LocaleProviderProps {
  children: ReactNode;
  /**
   * The language of the document, from where the application starts: the
   * address names it, the server render is told it, and the browser reads it
   * back from the document it adopts. Nothing else is asked: no cookie, no
   * parameter and no setting of the browser has a part in it.
   */
  locale: Locale;
  /** The locale an address that names none is sent to. The site is served in every language of the module. */
  defaultLocale: Locale;
}

const LocaleContext = createContext<LocaleContextValue | undefined>(undefined);

export const LocaleProvider: React.FC<LocaleProviderProps> = ({ children, locale, defaultLocale }) => {
  if (typeof document !== 'undefined') document.documentElement.lang = locale;

  const value = useMemo(() => ({ locale, locales: LOCALES, defaultLocale }), [locale, defaultLocale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
};

export const useLocale = (): LocaleContextValue => {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error('useLocale must be used within LocaleProvider');
  }
  return context;
};

import React, { Suspense } from 'react';
import { Theme } from '@carbon/react';
import { LocaleProvider, type Locale } from '@shared/i18n';
import { ThemeProvider, useTheme } from '@shared/theme';
import { LoadingSpinner } from '@shared/ui/LoadingSpinner';
import { SeoProvider } from '@shared/seo';
import { seoConfig } from '@local/seo/config';
import { site } from '@local/site';

interface AppProps {
  /** The router: the browser's own in the browser, a static one in the server render. */
  children: React.ReactNode;
  /**
   * The locale of the document: the one its address names. The server render
   * is told it with the address, and the browser reads it once, where the
   * router is started under it (language.ts).
   */
  locale: Locale;
  /**
   * The theme of the document. The server render names it, and the browser
   * reads it back from the document it adopts.
   */
  theme?: string;
}

const AppContent: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { theme } = useTheme();

  return (
    <Theme theme={theme}>
      <div className="app">
        <Suspense fallback={<LoadingSpinner fullscreen />}>{children}</Suspense>
      </div>
    </Theme>
  );
};

const App: React.FC<AppProps> = ({ children, locale, theme }) => {
  return (
    <SeoProvider config={seoConfig}>
      <LocaleProvider locale={locale} defaultLocale={site.defaultLocale}>
        <ThemeProvider themes={site.themes} initial={theme}>
          <AppContent>{children}</AppContent>
        </ThemeProvider>
      </LocaleProvider>
    </SeoProvider>
  );
};

export default App;

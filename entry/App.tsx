import React, { Suspense } from 'react';
import { Theme } from '@carbon/react';
import { LocaleProvider } from '@shared/i18n';
import { ThemeProvider, useTheme } from '@shared/theme';
import { LoadingSpinner } from '@shared/ui/LoadingSpinner';
import { SeoProvider } from '@shared/seo';
import { seoConfig } from '@local/seo/config';
import { site } from '@local/site';

interface AppProps {
  /** The router: the browser's own in the browser, a static one in the server render. */
  children: React.ReactNode;
  /**
   * The locale and theme of the document. The server render names them, and
   * the browser reads them back from the document it adopts.
   */
  locale?: string;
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
      <LocaleProvider defaultLocale={site.defaultLocale} initial={locale}>
        <ThemeProvider themes={site.themes} initial={theme}>
          <AppContent>{children}</AppContent>
        </ThemeProvider>
      </LocaleProvider>
    </SeoProvider>
  );
};

export default App;

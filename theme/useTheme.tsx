import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  useEffect,
  ReactNode,
} from 'react';

/** A Carbon theme, by its name. */
export type AppTheme = 'white' | 'g10' | 'g90' | 'g100';

// The same themes by name, for a text that has to be held to them. The type
// holds this list to its own members: a name too few or too many does not
// pass the type check.
const THEMES: Record<AppTheme, true> = { white: true, g10: true, g90: true, g100: true };

/**
 * Whether a text names one of the themes above. The values of a site come as
 * plain text (a JSON file), and this is what they are held to.
 */
export const isAppTheme = (name: string): name is AppTheme => Object.hasOwn(THEMES, name);

/** The two themes a site's theme switch goes between. */
export interface ThemePair {
  light: AppTheme;
  dark: AppTheme;
}

/**
 * Whether a Carbon theme is one of the two light ones. The name is all it
 * takes: which pair a site uses does not matter here.
 */
export const isLightTheme = (theme: string | null | undefined): boolean => theme === 'white' || theme === 'g10';

interface ThemeProviderProps {
  children: ReactNode;
  /** The site's pair. The light one is the theme a first visit gets. */
  themes: ThemePair;
  /** The theme of the document, where one was rendered. */
  initial?: string;
}

interface ThemeContextValue {
  theme: AppTheme;
  toggleTheme: () => void;
  isThemeTransitioning: boolean;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ children, themes, initial }) => {
  const [theme, setTheme] = useState<AppTheme>(() => {
    const validThemes: AppTheme[] = [themes.light, themes.dark];

    // The theme of the document: the server render names it, and the browser
    // reads it back from the document it adopts.
    if (initial && validThemes.includes(initial as AppTheme)) return initial as AppTheme;

    try {
      // 1. URL parameter (pre-rendering control)
      const urlTheme = new URLSearchParams(window.location.search).get('theme');
      if (urlTheme && validThemes.includes(urlTheme as AppTheme)) {
        return urlTheme as AppTheme;
      }

      // 2. Cookie (user explicit choice - persistent)
      const cookieTheme = document.cookie.match(/preferred_theme=(\w+)/)?.[1];
      if (cookieTheme && validThemes.includes(cookieTheme as AppTheme)) {
        return cookieTheme as AppTheme;
      }

      // 3. HTML data-carbon-theme attribute (server/worker decision)
      const htmlTheme = document.documentElement.getAttribute('data-carbon-theme');
      if (htmlTheme && validThemes.includes(htmlTheme as AppTheme)) {
        return htmlTheme as AppTheme;
      }

      // 4. Default
      return themes.light;
    } catch {
      return themes.light;
    }
  });

  const [isThemeTransitioning, setIsThemeTransitioning] = useState(false);

  const toggleTheme = useCallback(() => {
    if (isThemeTransitioning) return;

    setIsThemeTransitioning(true);
    const newTheme = theme === themes.light ? themes.dark : themes.light;
    setTheme(newTheme);

    try {
      const maxAge = 60 * 60 * 24 * 365;
      const secure = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `preferred_theme=${newTheme}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
      document.documentElement.setAttribute('data-carbon-theme', newTheme);
    } catch {
      // Silent fail
    }

    setTimeout(() => {
      setIsThemeTransitioning(false);
    }, 800);
  }, [theme, isThemeTransitioning, themes]);

  useEffect(() => {
    document.documentElement.setAttribute('data-carbon-theme', theme);
  }, [theme]);

  const value = useMemo(
    () => ({ theme, toggleTheme, isThemeTransitioning }),
    [theme, toggleTheme, isThemeTransitioning]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = (): ThemeContextValue => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return context;
};

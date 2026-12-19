/**
 * The door of the theme module.
 *
 * Code outside this folder takes what it needs from here ('@shared/theme') and
 * names no file of the folder by its own path.
 */
export { ThemeProvider, useTheme, isLightTheme, isAppTheme, type AppTheme, type ThemePair } from './useTheme';
export { ThemeSwitcher } from './ThemeSwitcher';

/**
 * The door of the theme module.
 *
 * Code outside this folder takes what it needs from here ('@shared/theme').
 * One file is named by its own path: ThemeSwitcher.scss. A style sheet has no
 * name to export, and the layout that draws the switch imports it as a file.
 */
export { ThemeProvider, useTheme, isLightTheme, type AppTheme, type ThemePair } from './useTheme';

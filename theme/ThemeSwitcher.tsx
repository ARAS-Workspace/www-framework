import React from 'react';
import { HeaderGlobalAction } from '@carbon/react';
import { Asleep, Light, RotateClockwise } from '@carbon/icons-react';

import { isLightTheme, useTheme } from './useTheme';
import './ThemeSwitcher.scss';

interface ThemeSwitcherProps {
  /** What the switch says it does while a light theme is shown. */
  toDark: string;
  /** What it says while a dark theme is shown. */
  toLight: string;
}

/**
 * The theme switch, for the bar on the right of Carbon's header: one button
 * that goes between the two themes of the site. It shows where it leads (a
 * moon in a light theme, a sun in a dark one) and turns for as long as the
 * change takes.
 */
export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({ toDark, toLight }) => {
  const { theme, toggleTheme, isThemeTransitioning } = useTheme();
  const light = isLightTheme(theme);

  return (
    <HeaderGlobalAction
      aria-label={light ? toDark : toLight}
      onClick={toggleTheme}
      className={`theme-switcher${isThemeTransitioning ? ' theme-transitioning' : ''}`}
      tooltipAlignment="end"
    >
      {isThemeTransitioning ? (
        <RotateClockwise size={20} className="spinner-icon" />
      ) : light ? (
        <Asleep size={20} />
      ) : (
        <Light size={20} />
      )}
    </HeaderGlobalAction>
  );
};

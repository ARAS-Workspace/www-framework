import React from 'react';
import { HeaderGlobalAction } from '@carbon/react';
import { Asleep, Light, RotateClockwise } from '@carbon/icons-react';

import { useLang } from '@shared/i18n';
import { isLightTheme, useTheme } from './useTheme';
import en from './lang/en.json';
import tr from './lang/tr.json';
import './ThemeSwitcher.scss';

// The text of the switch: one file for each language, read through useLang.
const lang = { en, tr };

/**
 * The theme switch, for the bar on the right of Carbon's header: one button
 * that goes between the two themes of the site. It shows where it leads (a
 * moon in a light theme, a sun in a dark one) and turns for as long as the
 * change takes.
 */
export const ThemeSwitcher: React.FC = () => {
  const { theme, toggleTheme, isThemeTransitioning } = useTheme();
  const t = useLang(lang);
  const light = isLightTheme(theme);

  return (
    <HeaderGlobalAction
      aria-label={light ? t.darkMode : t.lightMode}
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

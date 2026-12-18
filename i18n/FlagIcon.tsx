import React from 'react';
import type { Locale } from './translations';
import en from './lang/en.json';
import tr from './lang/tr.json';

// What each language says of itself: the name it gives itself and the path
// of its flag, one file for each language. The flag drawn is that of the
// language the caller names, not of the language of the page, so the files
// are read by that name and not through useLang.
const lang: Record<Locale, typeof en> = { en, tr };

interface FlagIconProps {
  locale: Locale;
  size?: number;
  className?: string;
}

export const FlagIcon: React.FC<FlagIconProps> = ({ locale, size = 20, className = '' }) => {
  const language = lang[locale];

  return (
    <img
      src={language.flag}
      alt={`${language.nativeName} flag`}
      width={size}
      height={size}
      className={`flag-icon ${className}`.trim()}
      style={{
        display: 'block',
        objectFit: 'cover',
        borderRadius: '2px',
      }}
    />
  );
};

export default FlagIcon;

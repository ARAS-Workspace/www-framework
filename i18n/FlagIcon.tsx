import React from 'react';
import type { Locale } from './locale';
// What each language says of itself: the name it gives itself and the path
// of its flag. The flag drawn is that of the language the caller names, not
// of the language of the page, so the file is read by that name and not
// through useLang. A flag stands for its language: the text that takes the
// place of the picture is that name.
import languages from './languages.json';

interface FlagIconProps {
  locale: Locale;
  size?: number;
  className?: string;
}

export const FlagIcon: React.FC<FlagIconProps> = ({ locale, size = 20, className = '' }) => {
  const language = languages[locale];

  return (
    <img
      src={language.flag}
      alt={language.nativeName}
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

import React from 'react';
import type { Locale } from './locale';
// What each language says of itself: the name it gives itself. The flag drawn
// is that of the language the caller names, not of the language of the page,
// so the name and the picture are read by that language and not through
// useLang. A flag stands for its language: the text that takes the place of
// the picture is that name.
import languages from './languages.json';
import en from './flags/en.svg?no-inline';
import tr from './flags/tr.svg?no-inline';

/** The flag of each language. A language without one does not pass the type check. */
const flags: Record<Locale, string> = { en, tr };

interface FlagIconProps {
  locale: Locale;
  size?: number;
  className?: string;
}

export const FlagIcon: React.FC<FlagIconProps> = ({ locale, size = 20, className = '' }) => {
  const language = languages[locale];

  return (
    <img
      src={flags[locale]}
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

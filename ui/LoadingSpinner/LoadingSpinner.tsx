import React from 'react';
import { Loading } from '@carbon/react';
import { useLang } from '@shared/i18n';
import en from './lang/en.json';
import tr from './lang/tr.json';
import './LoadingSpinner.scss';

// The text of the indicator: one file for each language, read through useLang.
const lang = { en, tr };

interface LoadingSpinnerProps {
  text?: string;
  fullscreen?: boolean;
  fullpage?: boolean;
  small?: boolean;
}

const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
  text,
  fullscreen = false,
  fullpage = false,
  small = false,
}) => {
  const t = useLang(lang);

  const loadingText =
    text || (fullscreen || fullpage ? t.pageLoading : t.loading);

  // `fullscreen` lives outside the layout (the router's root fallback) and owns
  // the whole viewport. `fullpage` is its in-layout sibling: header and footer
  // stay on screen, the spinner centers in the content region between them.
  if (fullscreen || fullpage) {
    return (
      <div
        className={`loading-spinner-container${fullpage ? ' loading-spinner-container--fullpage' : ''}`}
      >
        <div className="loading-spinner-content">
          <Loading withOverlay={false} description={loadingText} className="loading-spinner-icon" />
          <p className="loading-spinner-text">{loadingText}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`loading-spinner-inline ${small ? 'loading-spinner-inline--small' : ''}`}>
      <Loading withOverlay={false} small={small} description={loadingText} />
    </div>
  );
};

export default LoadingSpinner;

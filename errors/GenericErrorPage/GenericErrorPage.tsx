import React from 'react';
import { MisuseOutline } from '@carbon/icons-react';
import { useLang } from '@shared/i18n';
import en from './lang/en.json';
import tr from './lang/tr.json';
import '../common.scss';

// The text of the page: one file for each language, read through useLang.
const lang = { en, tr };

interface GenericErrorPageProps {
  error?: unknown;
}

const GenericErrorPage: React.FC<GenericErrorPageProps> = ({ error }) => {
  const t = useLang(lang);

  const getErrorMessage = (): string => {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    return t.defaultMessage;
  };

  return (
    <div className="error-page-container">
      <div className="error-page-content">
        <div className="error-icon-wrapper">
          <MisuseOutline className="error-icon" />
        </div>
        <h1 className="error-code">{t.code}</h1>
        <h2 className="error-title">{t.title}</h2>
        <p className="error-description">{getErrorMessage()}</p>
        {import.meta.env.DEV && error instanceof Error && (
          <details className="error-details">
            <summary>{t.technicalDetails}</summary>
            <pre className="error-stack">{error.stack}</pre>
          </details>
        )}
      </div>
    </div>
  );
};

export default GenericErrorPage;
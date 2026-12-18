import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@carbon/react';
import { ArrowLeft, ErrorFilled } from '@carbon/icons-react';
import { useLang } from '@shared/i18n';
import en from './lang/en.json';
import tr from './lang/tr.json';
import '../common.scss';

// The text of the page: one file for each language, read through useLang.
const lang = { en, tr };

const ServerErrorPage: React.FC = () => {
  const navigate = useNavigate();
  const t = useLang(lang);

  return (
    <div className="error-page-container">
      <div className="error-page-content">
        <div className="error-icon-wrapper error-icon-wrapper--server">
          <ErrorFilled className="error-icon error-icon--server" />
        </div>
        <h1 className="error-code">{t.code}</h1>
        <h2 className="error-title">{t.title}</h2>
        <p className="error-description">{t.description}</p>
        <div className="error-actions">
          <Button renderIcon={ArrowLeft} onClick={() => navigate('/')} size="lg">
            {t.backHome}
          </Button>
          <Button kind="secondary" onClick={() => window.location.reload()} size="lg">
            {t.reload}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ServerErrorPage;
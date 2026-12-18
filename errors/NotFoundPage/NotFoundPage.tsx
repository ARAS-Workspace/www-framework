import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@carbon/react';
import { ArrowLeft, WarningAlt } from '@carbon/icons-react';
import { useLang } from '@shared/i18n';
import { SEO } from '@shared/seo';
import en from './lang/en.json';
import tr from './lang/tr.json';
import '../common.scss';

// The text of the page: one file for each language, read through useLang.
const lang = { en, tr };

interface NotFoundPageProps {
  /**
   * Set where the page stands without the layout around it (the router's
   * error element): it then takes the full height of the viewport itself.
   */
  standalone?: boolean;
}

/**
 * The one page for an address that names no page, and for a post that does
 * not exist. The router's catch-all route and the post page draw it inside
 * the layout.
 */
const NotFoundPage: React.FC<NotFoundPageProps> = ({ standalone = false }) => {
  const navigate = useNavigate();
  const t = useLang(lang);

  return (
    <div className={standalone ? 'error-page-container' : 'error-page-section'}>
      <SEO title={t.title} description={t.description} noIndex />
      <div className="error-page-content">
        <div className="error-icon-wrapper">
          <WarningAlt className="error-icon" />
        </div>
        <h1 className="error-code">{t.code}</h1>
        <h2 className="error-title">{t.title}</h2>
        <p className="error-description">{t.description}</p>
        <div className="error-actions">
          <Button renderIcon={ArrowLeft} onClick={() => navigate('/')} size="lg">
            {t.backHome}
          </Button>
          <Button kind="ghost" onClick={() => navigate(-1)} size="lg">
            {t.goBack}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default NotFoundPage;

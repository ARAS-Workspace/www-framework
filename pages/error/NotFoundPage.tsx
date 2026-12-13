import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@carbon/react';
import { ArrowLeft, WarningAlt } from '@carbon/icons-react';
import { useLocale } from '@shared/hooks';
import { translate } from '@shared/translations';
import SEO from '@shared/components/content/SEO';
import './styles/common.scss';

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
  const { locale } = useLocale();
  const t = translate(locale);

  return (
    <div className={standalone ? 'error-page-container' : 'error-page-section'}>
      <SEO title={t.errorPages.notFound.title} description={t.errorPages.notFound.description} noIndex />
      <div className="error-page-content">
        <div className="error-icon-wrapper">
          <WarningAlt className="error-icon" />
        </div>
        <h1 className="error-code">{t.errorPages.notFound.code}</h1>
        <h2 className="error-title">{t.errorPages.notFound.title}</h2>
        <p className="error-description">{t.errorPages.notFound.description}</p>
        <div className="error-actions">
          <Button renderIcon={ArrowLeft} onClick={() => navigate('/')} size="lg">
            {t.errorPages.notFound.backHome}
          </Button>
          <Button kind="ghost" onClick={() => navigate(-1)} size="lg">
            {t.errorPages.notFound.goBack}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default NotFoundPage;

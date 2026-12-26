import React, { useEffect, useState, type ReactNode } from 'react';
import { Button, usePrefix } from '@carbon/react';
import { useLocation } from 'react-router-dom';
import { addressIn, type Locale } from '@shared/i18n';
import { beforeAdoption, useDocumentRoute } from '@shared/lib/useDocumentRoute';

interface LanguageLinkProps {
  /** The language the link leads to. */
  to: Locale;
  /** What the link is called: its accessible name and its tooltip. The site writes it, in the language of the document. */
  label: string;
  /** What the link shows: an icon, a flag, the code of a language. */
  children: ReactNode;
  className?: string;
  tooltipAlignment?: 'start' | 'center' | 'end';
}

/**
 * The page that is open, in another language: an action of the header that is
 * a link.
 *
 * A language is an address, so changing it is going there. The link carries
 * the address of the same page under the other language, a reader opens it
 * like any link (in this tab, in a new one, by copying it), and a crawler
 * that reads the document finds the other language from every page. The
 * browser loads that document: the language of a document does not change
 * while it is open.
 *
 * It is drawn as Carbon draws an action of the header (HeaderGlobalAction),
 * which takes no address: Carbon's button with an address is a link, in the
 * same dress. The language it leads to stands on it (data-language), for
 * whatever looks for the link by where it leads.
 *
 * At its first draw the link names the route the document was rendered from
 * and nothing else, so the application adopts the link the document holds.
 * Once the document is taken over it also carries what the address has
 * beside the route, its query and its fragment, so the reader lands at the
 * same place of the other page. An address with neither changes nothing
 * after the first draw.
 */
const LanguageLink: React.FC<LanguageLinkProps> = ({ to, label, children, className, tooltipAlignment }) => {
  const prefix = usePrefix();
  const route = useDocumentRoute();
  const { search, hash } = useLocation();
  const [bare, setBare] = useState(() => beforeAdoption() && `${search}${hash}` !== '');
  useEffect(() => setBare(false), []);

  return (
    <Button
      href={`${addressIn(to, route)}${bare ? '' : `${search}${hash}`}`}
      data-language={to}
      aria-label={label}
      iconDescription={label}
      className={[className, `${prefix}--header__action`].filter(Boolean).join(' ')}
      hasIconOnly
      size="lg"
      kind="ghost"
      tooltipPosition="bottom"
      tooltipAlignment={tooltipAlignment}
      tooltipHighContrast
    >
      {children}
    </Button>
  );
};

export default LanguageLink;

import type { MouseEvent } from 'react';
import { CodeSnippet } from '@carbon/react';
import { useLang } from '@shared/i18n';
import { useLinkNavigation, useSiteHref } from '@shared/lib/useLinkNavigation';
import { CodeHighlight } from '../CodeHighlight';
import { SimpleTable } from '../SimpleTable';
import { Figure } from '../Figure';
import en from './lang.en.json';
import tr from './lang.tr.json';

// The text of the module: one file for each language, read through useLang.
const lang = { en, tr };

/**
 * A link of a page's text. Another site (http, https) opens in a new tab. An
 * address of this site is taken over in place by the router
 * (useLinkNavigation), the rest stays the browser's. The text names a page by
 * its route, and the link is drawn under the language of the document
 * (useSiteHref).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function MDXLink(props: any) {
  const go = useLinkNavigation();
  const drawn = useSiteHref();
  if (/^https?:\/\//.test(props.href ?? '')) {
    return <a {...props} target="_blank" rel="noopener noreferrer" />;
  }
  return (
    <a
      {...props}
      href={typeof props.href === 'string' ? drawn(props.href) : props.href}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        props.onClick?.(event);
        go(event, props.href);
      }}
    />
  );
}

/**
 * A block of text to copy. Carbon draws it as a text box, and names it in
 * English unless it is given a name.
 */
function PlainText({ children }: { children: string }) {
  const t = useLang(lang);
  return (
    <CodeSnippet type="multi" hideCopyButton aria-label={t.plainText}>
      {children}
    </CodeSnippet>
  );
}

// noinspection JSUnusedGlobalSymbols
export const components = {
  // Carbon-styled content image for posts: <Figure src alt caption width height />
  Figure,
  // Bare markdown images (![]()) load lazily; Figure.scss keeps them responsive.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  img: (props: any) => <img {...props} loading="lazy" decoding="async" alt={props.alt ?? ''} />,
  // Off-site links open in a new tab, the site's own are taken over in place.
  a: MDXLink,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pre: (props: any) => {
    const code = props.children;
    if (!code?.props?.children) return <pre {...props} />;

    const content = code.props.children as string;
    const lang = (code.props.className as string | undefined)
      ?.replace('language-', '')
      ?.trim();

    // Language specified → shiki syntax highlighting
    if (lang) {
      return <CodeHighlight.Lazy code={content} lang={lang} />;
    }

    // No language → plain Carbon CodeSnippet
    return <PlainText>{content}</PlainText>;
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  code: (props: any) => <code {...props} />,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: (props: any) => <SimpleTable>{props.children}</SimpleTable>,
};

import type { Locale } from '@shared/translations';
import type { SiteConfig } from './seoConfig';

/** One node of structured data (JSON-LD), as a plain object. */
export type SchemaNode = Record<string, unknown>;

/**
 * What a schema is built from. `SEO` makes it once, for the page it stands
 * on, and hands it to every schema of that page.
 */
export interface SchemaContext {
  /** The language of the page. */
  locale: Locale;
  /** The same language as a BCP 47 tag, for `inLanguage`. */
  language: string;
  /** The identity of the site in that language. */
  site: SiteConfig;
  /** Absolute address of a root-relative path. Without a path, the site's own address. */
  url: (path?: string) => string;
  /**
   * Stable `@id` of a node: the address of the page it belongs to (the home
   * page when none is given) and a fragment. Nodes point at each other by it.
   */
  id: (fragment: string, path?: string) => string;
}

/**
 * A schema: given the context, the node.
 *
 * Every schema has this one form, whichever site writes it and whatever it
 * describes. The facts of a site are written out in its own schemas, in its
 * own area. A page hands `SEO` a list of schemas and does not touch the
 * context itself.
 */
export type Schema = (context: SchemaContext) => SchemaNode;

export const createSchemaContext = (site: SiteConfig, locale: Locale): SchemaContext => {
  const url = (path?: string): string =>
    path ? `${site.url}${path.startsWith('/') ? path : `/${path}`}` : site.url;
  return {
    locale,
    language: site.locale.replace('_', '-'),
    site,
    url,
    id: (fragment, path = '/') => `${url(path)}#${fragment}`,
  };
};

/** The nodes of a page as they are written into the document, each with its `@context`. */
export const resolveSchemas = (schemas: readonly Schema[], context: SchemaContext): SchemaNode[] =>
  schemas.map((schema) => ({ '@context': 'https://schema.org', ...schema(context) }));

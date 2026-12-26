import { addressIn, type Locale } from '@shared/i18n';
import { languageTag, type SiteConfig } from './seoConfig';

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
  /**
   * Absolute address of a file of the site, by its path from the root (a
   * logo, an image, a cover). A file has one address for every language.
   * Without a path, the site's own address, which is its name: the root,
   * whichever language the document is in.
   */
  url: (path?: string) => string;
  /**
   * Absolute address of a page, by its route: where the page is served in
   * the language of the document (/en/company). Without a route, the home
   * page in that language. What a node says a reader can open (`url`,
   * `item`, `mainEntityOfPage`) is written with this.
   */
  page: (route?: string) => string;
  /**
   * Stable `@id` of a node: the route of the page it belongs to (the home
   * page when none is given) and a fragment, under the root of the site.
   * Nodes point at each other by it. It is a name, not an address a reader
   * opens: a node is the same thing in every language, and is named the
   * same in each.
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
    language: languageTag(site),
    site,
    url,
    page: (route = '/') => `${site.url}${addressIn(locale, route)}`,
    id: (fragment, path = '/') => `${url(path)}#${fragment}`,
  };
};

/** The nodes of a page as they are written into the document, each with its `@context`. */
export const resolveSchemas = (schemas: readonly Schema[], context: SchemaContext): SchemaNode[] =>
  schemas.map((schema) => ({ '@context': 'https://schema.org', ...schema(context) }));

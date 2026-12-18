/**
 * The door of the SEO module.
 *
 * Code outside this folder takes what it needs from here ('@shared/seo') and
 * names no file of the folder by its own path. The list holds what is taken
 * from outside today: a name is added when something outside needs it.
 */
export { default as SEO } from './SEO';
export { ServerHeadContext, type HeadConfig } from './useHead';
export { getSiteConfig } from './seoConfig';
export {
  coverPath,
  createBlogPostingSchema,
  createBlogSchema,
  createPersonSchema,
  createProfilePageSchema,
  type BlogPostFile,
  type BlogPostMeta,
} from './schema-helpers';

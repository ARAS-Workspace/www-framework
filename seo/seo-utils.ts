import type { SiteConfig } from './seoConfig';

export const generateTitle = (siteConfig: SiteConfig, pageTitle?: string): string => {
  if (!pageTitle) return siteConfig.title;
  return `${pageTitle} | ${siteConfig.name}`;
};

export const generateUrl = (siteConfig: SiteConfig, path?: string): string => {
  if (!path) return siteConfig.url;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${siteConfig.url}${cleanPath}`;
};

export const generateImageUrl = (siteConfig: SiteConfig, imagePath?: string): string => {
  if (!imagePath) return `${siteConfig.url}${siteConfig.defaultImage}`;
  if (imagePath.startsWith('http')) return imagePath;
  const cleanPath = imagePath.startsWith('/') ? imagePath : `/${imagePath}`;
  return `${siteConfig.url}${cleanPath}`;
};

/**
 * The door of the renderer that draws an MDX body. Code outside this folder
 * takes the component from here ('@shared/mdx/MDXPageRenderer') and names no
 * file of the folder by its own path. The link of a body is given out too,
 * for a text that is drawn from markdown by another renderer.
 */
export { default as MDXPageRenderer } from './MDXPageRenderer';
export { MDXLink } from './MDXComponents';

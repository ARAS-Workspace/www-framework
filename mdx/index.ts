/**
 * The door of the mdx module.
 *
 * Code outside this folder that draws an MDX body takes the renderer from
 * here ('@shared/mdx').
 *
 * The blocks an author places in a post are entries of their own and are
 * imported by the post from their file: '@shared/mdx/Mermaid.tsx',
 * '@shared/mdx/Figure.tsx'. They stay out of this list on purpose. Mermaid.tsx
 * imports the diagram library, and whatever a door exports is loaded with
 * every page that imports the door.
 */
export { default as MDXPageRenderer } from './MDXPageRenderer';

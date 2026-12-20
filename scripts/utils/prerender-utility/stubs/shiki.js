// Stands in for shiki in the server render (base/vite.server.config.ts). Code is
// highlighted in a browser only: the server render writes the skeleton that
// stands in its place and never calls into the library.
export const createHighlighter = () => {
  throw new Error('shiki is not part of the server render');
};

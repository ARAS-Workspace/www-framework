import { defineConfig, mergeConfig, type UserConfig } from 'vite';
import * as path from 'path';

// The site's own configuration, which holds the one beside this file.
import site from '../vite.config.ts';

// The application's server render, built as one file (`npm run build:server`).
// `npm run prerender` imports it and writes the documents with it.
//
// It is built for the Workers runtime's module conditions: React's server
// render then needs web streams only, so the file runs in Node at build time
// and would run in a worker as it is.
const stubs = path.resolve(import.meta.dirname, '../tools/scripts/utils/prerender-utility/stubs');

export default mergeConfig(
  site as UserConfig,
  defineConfig({
    publicDir: false,
    resolve: {
      alias: {
        // Only a browser draws these. The server render writes the
        // placeholder each one stands behind, and never calls into them.
        mermaid: path.join(stubs, 'mermaid.js'),
        shiki: path.join(stubs, 'shiki.js'),
        '@carbon/ai-chat': path.join(stubs, 'carbon-ai-chat.js'),
      },
    },
    ssr: {
      target: 'webworker',
      noExternal: true,
      resolve: { conditions: ['workerd', 'worker', 'module', 'browser', 'production'] },
    },
    build: {
      ssr: 'base/entry/entry-server.tsx',
      outDir: 'build/server',
      emptyOutDir: true,
      manifest: false,
      rolldownOptions: { output: { entryFileNames: '[name].js' } },
    },
  })
);

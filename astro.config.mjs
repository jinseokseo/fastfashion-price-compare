import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

const rawSite = process.env.SITE_URL || '';

export default defineConfig({
  output: 'server',
  adapter: node({
    mode: 'middleware',
  }),
  ...(rawSite ? { site: rawSite.replace(/\/+$/, '') } : {}),
  trailingSlash: 'always',
  security: {
    // Mutating API routes strictly verify Firebase ID tokens via Authorization: Bearer
    checkOrigin: false,
  },
});

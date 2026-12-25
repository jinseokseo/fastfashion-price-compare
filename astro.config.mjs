import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const rawSite = process.env.SITE_URL || 'https://jinseokseo.github.io';
const rawBase =
  process.env.BASE_PATH !== undefined
    ? process.env.BASE_PATH
    : '/fastfashion-price-compare';

// Normalize base: '' or '/subpath' without trailing slash
const normalizedBase =
  rawBase === '/' || rawBase === '' ? undefined : `/${rawBase.replace(/^\/+|\/+$/g, '')}`;

export default defineConfig({
  output: 'static',
  site: rawSite.replace(/\/+$/, ''),
  base: normalizedBase,
  trailingSlash: 'always',
  build: {
    format: 'directory',
  },
  integrations: [
    sitemap({
      changefreq: 'daily',
      priority: 0.7,
      lastmod: new Date(),
    }),
  ],
});

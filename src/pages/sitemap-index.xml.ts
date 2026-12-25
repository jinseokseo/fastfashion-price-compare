import type { APIRoute } from 'astro';
import { getAbsoluteUrl } from '../lib/pricing-shared';

export const GET: APIRoute = ({ url }) => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>${getAbsoluteUrl('/sitemap.xml', url)}</loc>
    <lastmod>${new Date().toISOString()}</lastmod>
  </sitemap>
</sitemapindex>
`;
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};

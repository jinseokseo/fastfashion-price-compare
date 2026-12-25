import type { APIRoute } from 'astro';
import { getLiveCatalogSnapshot } from '../lib/server/catalog-service';
import { getAbsoluteUrl } from '../lib/pricing-shared';

export const GET: APIRoute = async ({ url }) => {
  const snapshot = await getLiveCatalogSnapshot();
  const lastmod = snapshot.catalogUpdatedAt.slice(0, 10);

  const staticPaths = ['/', '/sales/', '/lookup/', '/about/'];
  const brandPaths = snapshot.brands.map((b) => `/brands/${b.id}/`);
  const productPaths = snapshot.products.map((p) => `/products/${p.slug}/`);
  const allPaths = [...staticPaths, ...brandPaths, ...productPaths];

  const entries = allPaths
    .map(
      (p) => `  <url>
    <loc>${getAbsoluteUrl(p, url)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
  </url>`
    )
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};

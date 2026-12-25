import type { APIRoute } from 'astro';
import { getLiveCatalogSnapshot } from '../../lib/server/catalog-service';
import { normalizeSkuKey, withBase } from '../../lib/pricing-shared';

export const GET: APIRoute = async ({ url }) => {
  const rawSku = (url.searchParams.get('sku') || '').trim();
  const brandId = (url.searchParams.get('brand') || '').trim();

  if (!rawSku) {
    return new Response(
      JSON.stringify({ error: 'sku query parameter is required' }),
      { status: 400, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  const snapshot = await getLiveCatalogSnapshot();
  const normQ = normalizeSkuKey(rawSku);

  const match = snapshot.comparisons.find((c) => {
    if (brandId && c.brand.id !== brandId) return false;
    const fields = [c.product.sku, c.product.lookupCode, c.product.name, c.product.nameKo];
    return fields.some(
      (f) => normalizeSkuKey(f) === normQ || (normQ.length >= 3 && normalizeSkuKey(f).includes(normQ))
    );
  });

  if (match) {
    return new Response(
      JSON.stringify({
        found: true,
        fx: {
          source: snapshot.fx.source,
          isLive: snapshot.fx.isLive,
          updatedAt: snapshot.fx.updatedAt,
          ratesToKrw: snapshot.fx.ratesToKrw,
        },
        product: {
          sku: match.product.sku,
          lookupCode: match.product.lookupCode,
          slug: match.product.slug,
          detailUrl: withBase(`/products/${match.product.slug}/`),
          brandId: match.brand.id,
          brandName: match.brand.name,
          brandNameKo: match.brand.nameKo,
          name: match.product.name,
          nameKo: match.product.nameKo,
          categoryKo: match.product.categoryKo,
          color: match.product.color,
          colorHex: match.product.colorHex,
          krPriceKrw: match.krPriceKrw,
          aeoSummary: match.aeoSummary,
          lowestCode: match.lowestCountry.country.code,
          lowestNameKo: match.lowestCountry.country.nameKo,
          lowestLocal: match.lowestCountry.localFormatted,
          lowestKrw: match.lowestCountry.krwPrice,
          savingsKrw: match.lowestCountry.savingsKrw,
          discountPercent: Number(match.lowestCountry.discountPercent.toFixed(1)),
          countryPrices: match.countryPrices.map((cp) => ({
            code: cp.country.code,
            nameKo: cp.country.nameKo,
            currency: cp.currency,
            localFormatted: cp.localFormatted,
            originalLocalFormatted: cp.originalLocalFormatted,
            isOnSale: cp.isOnSale,
            saleLabel: cp.saleLabel,
            salePercent: Number(cp.salePercent.toFixed(0)),
            krwPrice: cp.krwPrice,
            usdPrice: Number(cp.usdPrice.toFixed(2)),
            diffVsKrKrw: cp.diffVsKrKrw,
            discountPercent: Number(cp.discountPercent.toFixed(1)),
            dutyStatus: cp.dutyStatus,
            unlockedDutyFreeBySale: cp.unlockedDutyFreeBySale,
            dutyThresholdUsd: cp.dutyThresholdUsd,
            url: cp.url,
            urlType: cp.urlType,
            isLowest: cp.isLowest,
          })),
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  const enc = encodeURIComponent(rawSku);
  const candidateBrands = brandId
    ? snapshot.brands.filter((b) => b.id === brandId)
    : snapshot.brands;

  const searchLinks = candidateBrands.map((b) => ({
    brandId: b.id,
    brandName: b.name,
    brandNameKo: b.nameKo,
    links: snapshot.countries.map((c) => {
      const tpl = b.searchUrlTemplates[c.code];
      const hasQuery = tpl.includes('{query}');
      const isGoogle = tpl.includes('google.com/search');
      const resolvedUrl = hasQuery ? tpl.replace('{query}', enc) : tpl;
      const linkKind = isGoogle ? 'google' : hasQuery ? 'store_search' : 'category';
      return {
        code: c.code,
        nameKo: c.nameKo,
        storeSearchUrl: resolvedUrl,
        linkKind,
        googleSearchUrl: `https://www.google.com/search?q=${encodeURIComponent(
          `site:${b.siteDomains[c.code]} "${rawSku}"`
        )}`,
      };
    }),
  }));

  return new Response(
    JSON.stringify({
      found: false,
      query: rawSku,
      fx: {
        source: snapshot.fx.source,
        isLive: snapshot.fx.isLive,
        updatedAt: snapshot.fx.updatedAt,
        ratesToKrw: snapshot.fx.ratesToKrw,
      },
      searchLinks,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
  );
};

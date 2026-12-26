import type { APIRoute } from 'astro';
import { getLiveCatalogSnapshot } from '../../lib/server/catalog-service';

export const GET: APIRoute = async () => {
  const snapshot = await getLiveCatalogSnapshot();
  const sales = snapshot.comparisons
    .filter((c) => c.hasVerifiedPrices && c.hasAnySale && c.lowestCountry !== null)
    .sort(
      (a, b) =>
        (b.lowestCountry?.discountPercent ?? -999) - (a.lowestCountry?.discountPercent ?? -999)
    );
  const dutyFlips = sales.filter((c) => c.unlockedDutyFreeBySale);

  return new Response(
    JSON.stringify({
      updatedAt: snapshot.catalogUpdatedAt,
      fxSource: snapshot.fx.source,
      saleCount: sales.length,
      dutyFlipCount: dutyFlips.length,
      items: sales.map((c) => ({
        sku: c.product.sku,
        lookupCode: c.product.lookupCode,
        slug: c.product.slug,
        brandName: c.brand.name,
        nameKo: c.product.nameKo,
        categoryKo: c.product.categoryKo,
        maxSalePercent: Number(c.maxSalePercent.toFixed(1)),
        bestSaleCountry: c.bestSaleCountry
          ? {
              code: c.bestSaleCountry.country.code,
              nameKo: c.bestSaleCountry.country.nameKo,
              saleLabel: c.bestSaleCountry.saleLabel,
              originalLocalFormatted: c.bestSaleCountry.originalLocalFormatted,
              localFormatted: c.bestSaleCountry.localFormatted,
              krwPrice: c.bestSaleCountry.krwPrice,
              url: c.bestSaleCountry.url,
              urlType: c.bestSaleCountry.urlType,
            }
          : null,
        lowestCountryCode: c.lowestCountry?.country.code ?? null,
        lowestKrwPrice: c.lowestCountry?.krwPrice ?? null,
        savingsKrw: c.lowestCountry?.savingsKrw ?? null,
        discountPercent:
          c.lowestCountry?.discountPercent !== null && c.lowestCountry?.discountPercent !== undefined
            ? Number(c.lowestCountry.discountPercent.toFixed(1))
            : null,
        unlockedDutyFreeBySale: c.unlockedDutyFreeBySale,
      })),
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }
  );
};

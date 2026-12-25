import type { APIRoute } from 'astro';
import { getLiveCatalogSnapshot } from '../../lib/server/catalog-service';

export const GET: APIRoute = async () => {
  const snapshot = await getLiveCatalogSnapshot();
  const sales = snapshot.comparisons
    .filter((c) => c.hasAnySale)
    .sort((a, b) => b.lowestCountry.discountPercent - a.lowestCountry.discountPercent);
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
        lowestCountryCode: c.lowestCountry.country.code,
        lowestKrwPrice: c.lowestCountry.krwPrice,
        savingsKrw: c.lowestCountry.savingsKrw,
        discountPercent: Number(c.lowestCountry.discountPercent.toFixed(1)),
        unlockedDutyFreeBySale: c.unlockedDutyFreeBySale,
      })),
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }
  );
};

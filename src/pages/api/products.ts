import type { APIRoute } from 'astro';
import { getLiveCatalogSnapshot } from '../../lib/server/catalog-service';

export const GET: APIRoute = async ({ url }) => {
  const snapshot = await getLiveCatalogSnapshot();
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const brand = url.searchParams.get('brand') || 'all';
  const category = url.searchParams.get('category') || 'all';
  const duty = url.searchParams.get('duty') || 'all';
  const saleOnly = url.searchParams.get('saleOnly') === 'true';
  const sort = url.searchParams.get('sort') || 'sale_first';

  let items = snapshot.comparisons.filter((c) => {
    if (brand !== 'all' && c.brand.id !== brand) return false;
    if (category !== 'all' && c.product.category !== category) return false;
    if (saleOnly && !c.hasAnySale) return false;
    if (duty === 'duty_flip' && !c.unlockedDutyFreeBySale) return false;
    if (duty === 'duty_free' && c.lowestCountry?.dutyStatus !== 'duty_free') return false;
    if (duty === 'duty_exceeded' && c.lowestCountry?.dutyStatus !== 'duty_exceeded') return false;
    if (q) {
      const hay = `${c.brand.name} ${c.brand.nameKo} ${c.product.name} ${c.product.nameKo} ${c.product.sku} ${c.product.lookupCode} ${c.product.color} ${c.product.categoryKo}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  items = [...items].sort((a, b) => {
    if (a.hasVerifiedPrices !== b.hasVerifiedPrices) return a.hasVerifiedPrices ? -1 : 1;
    if (sort === 'sale_pct_desc') return b.maxSalePercent - a.maxSalePercent;
    if (sort === 'discount_desc') {
      return (b.lowestCountry?.discountPercent ?? -999) - (a.lowestCountry?.discountPercent ?? -999);
    }
    if (sort === 'savings_desc') {
      return (b.lowestCountry?.savingsKrw ?? -999999999) - (a.lowestCountry?.savingsKrw ?? -999999999);
    }
    if (sort === 'lowest_asc') {
      return (a.lowestCountry?.krwPrice ?? 999999999) - (b.lowestCountry?.krwPrice ?? 999999999);
    }
    if (a.hasAnySale !== b.hasAnySale) return a.hasAnySale ? -1 : 1;
    return (b.lowestCountry?.discountPercent ?? -999) - (a.lowestCountry?.discountPercent ?? -999);
  });

  return new Response(
    JSON.stringify({
      updatedAt: snapshot.catalogUpdatedAt,
      fx: {
        source: snapshot.fx.source,
        isLive: snapshot.fx.isLive,
        updatedAt: snapshot.fx.updatedAt,
        ratesToKrw: snapshot.fx.ratesToKrw,
      },
      total: items.length,
      verifiedCount: items.filter((c) => c.hasVerifiedPrices).length,
      items: items.map((c) => ({
        sku: c.product.sku,
        lookupCode: c.product.lookupCode,
        slug: c.product.slug,
        brandId: c.brand.id,
        brandName: c.brand.name,
        nameKo: c.product.nameKo,
        category: c.product.category,
        categoryKo: c.product.categoryKo,
        color: c.product.color,
        hasVerifiedPrices: c.hasVerifiedPrices,
        verifiedCountryCount: c.verifiedCountryCount,
        krPriceKrw: c.krPriceKrw,
        hasAnySale: c.hasAnySale,
        maxSalePercent: Number(c.maxSalePercent.toFixed(1)),
        unlockedDutyFreeBySale: c.unlockedDutyFreeBySale,
        lowestCountry: c.lowestCountry
          ? {
              code: c.lowestCountry.country.code,
              nameKo: c.lowestCountry.country.nameKo,
              localFormatted: c.lowestCountry.localFormatted,
              krwPrice: c.lowestCountry.krwPrice,
              usdPrice:
                c.lowestCountry.usdPrice !== null
                  ? Number(c.lowestCountry.usdPrice.toFixed(2))
                  : null,
              savingsKrw: c.lowestCountry.savingsKrw,
              discountPercent:
                c.lowestCountry.discountPercent !== null
                  ? Number(c.lowestCountry.discountPercent.toFixed(1))
                  : null,
              dutyStatus: c.lowestCountry.dutyStatus,
              unlockedDutyFreeBySale: c.lowestCountry.unlockedDutyFreeBySale,
              url: c.lowestCountry.url,
              urlType: c.lowestCountry.urlType,
            }
          : null,
      })),
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }
  );
};

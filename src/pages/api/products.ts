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
    if (duty === 'duty_free' && c.lowestCountry.dutyStatus !== 'duty_free') return false;
    if (duty === 'duty_exceeded' && c.lowestCountry.dutyStatus !== 'duty_exceeded') return false;
    if (q) {
      const hay = `${c.brand.name} ${c.brand.nameKo} ${c.product.name} ${c.product.nameKo} ${c.product.sku} ${c.product.lookupCode} ${c.product.color} ${c.product.categoryKo}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  items = [...items].sort((a, b) => {
    if (sort === 'sale_pct_desc') return b.maxSalePercent - a.maxSalePercent;
    if (sort === 'discount_desc') return b.lowestCountry.discountPercent - a.lowestCountry.discountPercent;
    if (sort === 'savings_desc') return b.lowestCountry.savingsKrw - a.lowestCountry.savingsKrw;
    if (sort === 'lowest_asc') return a.lowestCountry.krwPrice - b.lowestCountry.krwPrice;
    if (a.hasAnySale !== b.hasAnySale) return a.hasAnySale ? -1 : 1;
    return b.lowestCountry.discountPercent - a.lowestCountry.discountPercent;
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
        krPriceKrw: c.krPriceKrw,
        hasAnySale: c.hasAnySale,
        maxSalePercent: Number(c.maxSalePercent.toFixed(1)),
        unlockedDutyFreeBySale: c.unlockedDutyFreeBySale,
        lowestCountry: {
          code: c.lowestCountry.country.code,
          nameKo: c.lowestCountry.country.nameKo,
          localFormatted: c.lowestCountry.localFormatted,
          krwPrice: c.lowestCountry.krwPrice,
          usdPrice: Number(c.lowestCountry.usdPrice.toFixed(2)),
          savingsKrw: c.lowestCountry.savingsKrw,
          discountPercent: Number(c.lowestCountry.discountPercent.toFixed(1)),
          dutyStatus: c.lowestCountry.dutyStatus,
          unlockedDutyFreeBySale: c.lowestCountry.unlockedDutyFreeBySale,
          url: c.lowestCountry.url,
          urlType: c.lowestCountry.urlType,
        },
      })),
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }
  );
};

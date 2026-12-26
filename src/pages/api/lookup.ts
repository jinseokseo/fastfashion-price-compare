import type { APIRoute } from 'astro';
import {
  enrichComparisonWithLive,
  getLiveCatalogSnapshot,
} from '../../lib/server/catalog-service';
import {
  detectAndParseSku,
  getAllBrandCapabilities,
  resolveBrandSkuLive,
} from '../../lib/server/brand-resolvers';
import {
  formatLocalPrice,
  getDutyThresholdUsd,
  normalizeSkuKey,
  withBase,
  type CountryCode,
  type ProductComparison,
} from '../../lib/pricing-shared';

function serializeComparison(match: ProductComparison) {
  return {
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
    priceVerified: Boolean(match.hasVerifiedPrices),
    verifiedCountryCount: match.verifiedCountryCount,
    krPriceKrw: match.krPriceKrw,
    aeoSummary: match.aeoSummary,
    lowestCode: match.lowestCountry?.country.code ?? null,
    lowestNameKo: match.lowestCountry?.country.nameKo ?? null,
    lowestLocal: match.lowestCountry?.localFormatted ?? null,
    lowestKrw: match.lowestCountry?.krwPrice ?? null,
    savingsKrw: match.lowestCountry?.savingsKrw ?? null,
    discountPercent:
      match.lowestCountry?.discountPercent !== null && match.lowestCountry?.discountPercent !== undefined
        ? Number(match.lowestCountry.discountPercent.toFixed(1))
        : null,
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
      usdPrice: cp.usdPrice !== null ? Number(cp.usdPrice.toFixed(2)) : null,
      diffVsKrKrw: cp.diffVsKrKrw,
      discountPercent: cp.discountPercent !== null ? Number(cp.discountPercent.toFixed(1)) : null,
      dutyStatus: cp.dutyStatus,
      unlockedDutyFreeBySale: cp.unlockedDutyFreeBySale,
      dutyThresholdUsd: cp.dutyThresholdUsd,
      inStock: cp.inStock,
      url: cp.url,
      urlType: cp.urlType,
      isLowest: cp.isLowest,
      priceStatus: cp.priceStatus || (cp.localPrice !== null ? 'manual' : 'unavailable'),
      statusNote: cp.statusNote || null,
    })),
  };
}

export const GET: APIRoute = async ({ url }) => {
  const rawSku = (url.searchParams.get('sku') || '').trim();
  const brandId = (url.searchParams.get('brand') || '').trim();
  const forceRefresh = url.searchParams.get('refresh') === '1';

  if (!rawSku) {
    return new Response(
      JSON.stringify({
        error: 'sku query parameter is required',
        capabilities: getAllBrandCapabilities(),
      }),
      { status: 400, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  const snapshot = await getLiveCatalogSnapshot();
  const detected = detectAndParseSku(rawSku, brandId || undefined);
  const normQ = normalizeSkuKey(detected ? detected.parsed.canonicalSku : rawSku);
  const normRaw = normalizeSkuKey(rawSku);

  const rawMatch = snapshot.comparisons.find((c) => {
    if (brandId && c.brand.id !== brandId) return false;
    if (detected && c.brand.id === detected.parsed.brandId) {
      if (normalizeSkuKey(c.product.lookupCode) === normalizeSkuKey(detected.parsed.lookupCode)) {
        return true;
      }
      if (normalizeSkuKey(c.product.sku).endsWith(detected.parsed.canonicalSku)) {
        return true;
      }
    }
    const fields = [c.product.sku, c.product.lookupCode, c.product.name, c.product.nameKo];
    return fields.some((f) => {
      const nf = normalizeSkuKey(f);
      return nf === normRaw || nf === normQ || (normRaw.length >= 3 && nf.includes(normRaw));
    });
  });

  if (rawMatch) {
    const enriched = await enrichComparisonWithLive(
      rawMatch,
      snapshot.countries,
      snapshot.fx,
      { forceRefresh }
    );
    return new Response(
      JSON.stringify({
        found: true,
        fx: {
          source: snapshot.fx.source,
          isLive: snapshot.fx.isLive,
          updatedAt: snapshot.fx.updatedAt,
          ratesToKrw: snapshot.fx.ratesToKrw,
        },
        capabilities: getAllBrandCapabilities(),
        product: serializeComparison(enriched),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  // Generic brand-level live resolution for ANY unlisted SKU or pasted official URL
  const fxPayload = {
    source: snapshot.fx.source,
    isLive: snapshot.fx.isLive,
    updatedAt: snapshot.fx.updatedAt,
    ratesToKrw: snapshot.fx.ratesToKrw,
  };

  if (detected) {
    const liveResult = await resolveBrandSkuLive(
      detected.parsed.brandId,
      rawSku,
      snapshot.countries,
      { forceRefresh }
    );

    if (liveResult) {
      const brand = snapshot.brands.find((b) => b.id === liveResult.brandId)!;
      const usdRate = snapshot.fx.ratesToKrw.USD;
      const krEntry = liveResult.countries.KR;
      const krKrw =
        krEntry && krEntry.price !== null
          ? Math.round(krEntry.price * snapshot.fx.ratesToKrw[krEntry.currency])
          : null;

      const rows = snapshot.countries.map((c) => {
        const entry = liveResult.countries[c.code];
        const hasPrice = entry && entry.price !== null;
        const krwPrice = hasPrice
          ? Math.round((entry.price as number) * snapshot.fx.ratesToKrw[entry.currency])
          : null;
        const origLocal = entry?.originalPrice ?? entry?.price ?? null;
        const usdPrice = krwPrice !== null ? krwPrice / usdRate : null;
        const threshold = getDutyThresholdUsd(c.code as CountryCode, snapshot.fx);
        const dutyStatus =
          threshold === null
            ? 'baseline'
            : usdPrice === null
              ? 'unknown'
              : usdPrice <= threshold
                ? 'duty_free'
                : 'duty_exceeded';
        const diffVsKrKrw = krwPrice !== null && krKrw !== null ? krwPrice - krKrw : null;
        const discountPercent =
          diffVsKrKrw !== null && krKrw && krKrw > 0 ? ((-diffVsKrKrw / krKrw) * 100) : null;
        const salePercent =
          entry?.isOnSale && origLocal && entry.price && origLocal > entry.price
            ? Math.round(((origLocal - entry.price) / origLocal) * 100)
            : 0;
        const unlockedDutyFreeBySale = Boolean(
          threshold !== null &&
          entry?.isOnSale &&
          origLocal &&
          usdPrice !== null &&
          usdPrice <= threshold &&
          (origLocal * snapshot.fx.ratesToKrw[entry.currency]) / usdRate > threshold
        );

        return {
          code: c.code,
          nameKo: c.nameKo,
          currency: c.currency,
          status: entry.status,
          localFormatted: hasPrice ? formatLocalPrice(entry.price as number, entry.currency) : '-',
          originalLocalFormatted:
            origLocal !== null ? formatLocalPrice(origLocal, entry.currency) : '-',
          isOnSale: entry.isOnSale,
          saleLabel: entry.saleLabel,
          salePercent,
          inStock: entry.inStock,
          vatIncluded: entry.vatIncluded,
          krwPrice,
          usdPrice: usdPrice !== null ? Number(usdPrice.toFixed(2)) : null,
          diffVsKrKrw,
          discountPercent: discountPercent !== null ? Number(discountPercent.toFixed(1)) : null,
          dutyStatus,
          dutyThresholdUsd: threshold,
          unlockedDutyFreeBySale,
          url: entry.productUrl,
          searchUrl: entry.searchUrl,
          urlType: entry.urlType,
          note: entry.note || null,
          checkedAt: entry.checkedAt,
        };
      });

      const availablePriced = rows.filter(
        (r) => r.krwPrice !== null && r.inStock !== false
      );
      const pricedPool = availablePriced.length > 0
        ? availablePriced
        : rows.filter((r) => r.krwPrice !== null);
      const minKrw = pricedPool.length > 0 ? Math.min(...pricedPool.map((r) => r.krwPrice as number)) : null;

      return new Response(
        JSON.stringify({
          found: false,
          liveResolved: true,
          cacheHit: liveResult.cacheHit,
          fetchedAt: liveResult.fetchedAt,
          query: rawSku,
          ambiguousHmGroup:
            !brandId && /^\d{10}$/.test(rawSku.trim().replace(/[^0-9]/g, '')),
          fx: fxPayload,
          capabilities: getAllBrandCapabilities(),
          resolved: {
            brandId: brand.id,
            brandName: brand.name,
            brandNameKo: brand.nameKo,
            canonicalSku: liveResult.parsed.canonicalSku,
            lookupCode: liveResult.parsed.lookupCode,
            productName: liveResult.productName || null,
            colorName: liveResult.colorName || null,
            supportsServerLive: liveResult.supportsServerLive,
            liveCountries: liveResult.liveCountries,
            blockedCountries: liveResult.blockedCountries,
            lowestCode: minKrw !== null ? pricedPool.find((r) => r.krwPrice === minKrw)?.code || null : null,
            lowestKrw: minKrw,
            countries: rows.map((r) => ({
              ...r,
              isLowest: minKrw !== null && r.krwPrice === minKrw,
            })),
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }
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
      liveResolved: false,
      query: rawSku,
      fx: fxPayload,
      capabilities: getAllBrandCapabilities(),
      searchLinks,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
  );
};


export type CountryCode = 'KR' | 'US' | 'JP' | 'GB' | 'DE' | 'ES';
export type CurrencyCode = 'KRW' | 'USD' | 'JPY' | 'GBP' | 'EUR';
export type UrlType = 'product' | 'search';
export type ImageSourceType = 'none' | 'official_affiliate' | 'user_permitted';

export interface Category {
  id: string;
  name: string;
  nameKo: string;
}

export interface Brand {
  id: string;
  name: string;
  nameKo: string;
  originCountry: string;
  group: string;
  skuExample: string;
  summary: string;
  officialUrl: string;
  searchUrlTemplates: Record<CountryCode, string>;
  siteDomains: Record<CountryCode, string>;
}

export interface Product {
  sku: string;
  lookupCode: string;
  slug: string;
  brandId: string;
  brandName: string;
  brandNameKo: string;
  name: string;
  nameKo: string;
  category: string;
  categoryEn: string;
  categoryKo: string;
  gender: string;
  color: string;
  colorHex: string;
  season: string;
  description: string;
  priceVerified?: boolean;
  priceVerifiedAt?: string;
  imageUrl: string | null;
  imageSourceType: ImageSourceType;
  imageAttribution: string | null;
}

export interface CountryMeta {
  code: CountryCode;
  name: string;
  nameKo: string;
  currency: CurrencyCode;
  symbol: string;
  isBaseline: boolean;
  dutyThresholdUsd: number | null;
  shippingNote: string;
}

export interface RawPriceEntry {
  price: number | null;
  originalPrice: number | null;
  isOnSale: boolean;
  saleLabel: string | null;
  currency: CurrencyCode;
  url: string;
  searchUrl: string;
  urlType: UrlType;
  inStock: boolean | null;
  vatIncluded: boolean;
  checkedAt: string | null;
  verified?: boolean;
  priceSource?: 'live_api' | 'manual_verified' | null;
}

export interface ExchangeRateState {
  baseCurrency: 'KRW';
  updatedAt: string;
  updatedAtUtc: string;
  fetchedAtMs: number;
  source: string;
  isLive: boolean;
  ratesToKrw: Record<CurrencyCode, number>;
  dutyFreeRules: {
    US: { thresholdUsd: number; label: string; shortLabel: string };
    default: { thresholdUsd: number; label: string; shortLabel: string };
  };
}

export interface ComputedCountryPrice {
  country: CountryMeta;
  localPrice: number | null;
  originalLocalPrice: number | null;
  currency: CurrencyCode;
  localFormatted: string;
  originalLocalFormatted: string;
  isOnSale: boolean;
  saleLabel: string | null;
  salePercent: number;
  krwPrice: number | null;
  originalKrwPrice: number | null;
  usdPrice: number | null;
  originalUsdPrice: number | null;
  diffVsKrKrw: number | null;
  savingsKrw: number | null;
  discountPercent: number | null;
  dutyStatus: 'baseline' | 'duty_free' | 'duty_exceeded' | 'unknown';
  unlockedDutyFreeBySale: boolean;
  dutyThresholdUsd: number | null;
  dutyMarginUsd: number | null;
  url: string;
  searchUrl: string;
  urlType: UrlType;
  inStock: boolean | null;
  vatIncluded: boolean;
  checkedAt: string | null;
  isLowest: boolean;
  priceStatus?: string;
  statusNote?: string;
  verified?: boolean;
  priceSource?: 'live_api' | 'manual_verified' | null;
}

export interface ProductComparison {
  product: Product;
  brand: Brand;
  krPriceKrw: number | null;
  krOriginalPriceKrw: number | null;
  krIsOnSale: boolean;
  lowestCountry: ComputedCountryPrice | null;
  lowestDutyFreeCountry: ComputedCountryPrice | null;
  highestKrwPrice: number | null;
  hasAnySale: boolean;
  hasDirectProductUrl: boolean;
  hasVerifiedPrices: boolean;
  verifiedCountryCount: number;
  maxSalePercent: number;
  bestSaleCountry: ComputedCountryPrice | null;
  unlockedDutyFreeBySale: boolean;
  countryPrices: ComputedCountryPrice[];
  aeoSummary: string;
  updatedDateKo: string;
  updatedIso: string;
}

export function formatBrandLabel(brand: Pick<Brand, 'name' | 'nameKo'>): string {
  return brand.nameKo === brand.name ? brand.name : `${brand.nameKo} (${brand.name})`;
}

export function withBase(path: string): string {
  const cleanPath = path.replace(/^\/+/, '');
  return `/${cleanPath}`;
}

export function getAbsoluteUrl(path: string, originUrl: URL | string): string {
  const origin =
    typeof originUrl === 'string'
      ? originUrl.replace(/\/+$/, '')
      : originUrl.origin.replace(/\/+$/, '');
  return `${origin}${withBase(path)}`;
}

export function formatKrw(amount: number): string {
  return `₩${Math.round(amount).toLocaleString('ko-KR')}`;
}

export function formatSignedKrw(diffVsKr: number): string {
  const rounded = Math.round(diffVsKr);
  if (rounded === 0) return '기준가';
  return `${rounded < 0 ? '-' : '+'}₩${Math.abs(rounded).toLocaleString('ko-KR')}`;
}

export function formatLocalPrice(amount: number, currency: CurrencyCode): string {
  const symbolMap: Record<CurrencyCode, string> = {
    KRW: '₩',
    USD: '$',
    JPY: '¥',
    GBP: '£',
    EUR: '€',
  };
  const zeroDecimal = currency === 'KRW' || currency === 'JPY';
  const formatted = amount.toLocaleString(zeroDecimal ? 'ko-KR' : 'en-US', {
    minimumFractionDigits: zeroDecimal ? 0 : 2,
    maximumFractionDigits: zeroDecimal ? 0 : 2,
  });
  return `${symbolMap[currency]}${formatted}`;
}

export function formatUsd(amount: number): string {
  return `$${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatKstDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return `${y}년 ${m}월 ${d}일`;
}

export function formatKstDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function normalizeSkuKey(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function getDutyThresholdUsd(
  countryCode: CountryCode,
  fx: ExchangeRateState
): number | null {
  if (countryCode === 'KR') return null;
  if (countryCode === 'US') return fx.dutyFreeRules.US.thresholdUsd;
  return fx.dutyFreeRules.default.thresholdUsd;
}

export function computeComparison(
  product: Product,
  brand: Brand,
  skuEntries: Record<CountryCode, RawPriceEntry>,
  countries: CountryMeta[],
  fx: ExchangeRateState,
  updatedIso: string
): ProductComparison {
  const ratesToKrw = fx.ratesToKrw;
  const krEntry = skuEntries.KR;
  const krHasPrice =
    krEntry !== undefined &&
    typeof krEntry.price === 'number' &&
    Number.isFinite(krEntry.price) &&
    krEntry.price > 0;
  const krPriceKrw = krHasPrice
    ? Math.round((krEntry.price as number) * ratesToKrw[krEntry.currency])
    : null;
  const krOrigLocal = krHasPrice
    ? (krEntry.originalPrice ?? (krEntry.price as number))
    : null;
  const krOriginalPriceKrw =
    krHasPrice && krOrigLocal !== null
      ? Math.round(krOrigLocal * ratesToKrw[krEntry.currency])
      : null;
  const usdToKrw = ratesToKrw.USD;

  const rawComputed: ComputedCountryPrice[] = countries.map((country) => {
    const entry = skuEntries[country.code];
    const hasPrice =
      entry !== undefined &&
      typeof entry.price === 'number' &&
      Number.isFinite(entry.price) &&
      entry.price > 0;

    if (!hasPrice) {
      return {
        country,
        localPrice: null,
        originalLocalPrice: null,
        currency: entry?.currency ?? country.currency,
        localFormatted: '-',
        originalLocalFormatted: '-',
        isOnSale: false,
        saleLabel: null,
        salePercent: 0,
        krwPrice: null,
        originalKrwPrice: null,
        usdPrice: null,
        originalUsdPrice: null,
        diffVsKrKrw: null,
        savingsKrw: null,
        discountPercent: null,
        dutyStatus: country.isBaseline ? 'baseline' : 'unknown',
        unlockedDutyFreeBySale: false,
        dutyThresholdUsd: getDutyThresholdUsd(country.code, fx),
        dutyMarginUsd: null,
        url: entry?.url ?? brand.officialUrl,
        searchUrl: entry?.searchUrl || entry?.url || brand.officialUrl,
        urlType: entry?.urlType || 'search',
        inStock: entry?.inStock ?? null,
        vatIncluded: entry?.vatIncluded ?? country.code !== 'US',
        checkedAt: entry?.checkedAt ?? null,
        isLowest: false,
        verified: false,
        priceSource: null,
      };
    }

    const priceVal = entry.price as number;
    const rate = ratesToKrw[entry.currency];
    const origLocal =
      typeof entry.originalPrice === 'number' && entry.originalPrice >= priceVal
        ? entry.originalPrice
        : priceVal;
    const isPriceDrop = Boolean(entry.isOnSale && priceVal < origLocal);
    const isOnSale = Boolean(entry.isOnSale && (priceVal < origLocal || entry.saleLabel));
    const salePercent =
      isPriceDrop && origLocal > 0 ? ((origLocal - priceVal) / origLocal) * 100 : 0;

    const krwPrice = Math.round(priceVal * rate);
    const originalKrwPrice = Math.round(origLocal * rate);
    const usdPrice = krwPrice / usdToKrw;
    const originalUsdPrice = originalKrwPrice / usdToKrw;
    const diffVsKrKrw = krPriceKrw !== null ? krwPrice - krPriceKrw : null;
    const savingsKrw = krPriceKrw !== null ? krPriceKrw - krwPrice : null;
    const discountPercent =
      savingsKrw !== null && krPriceKrw !== null && krPriceKrw > 0
        ? (savingsKrw / krPriceKrw) * 100
        : null;

    const threshold = getDutyThresholdUsd(country.code, fx);
    let dutyStatus: ComputedCountryPrice['dutyStatus'] = 'baseline';
    let dutyMarginUsd: number | null = null;
    let unlockedDutyFreeBySale = false;
    if (threshold !== null) {
      dutyMarginUsd = threshold - usdPrice;
      dutyStatus = usdPrice <= threshold ? 'duty_free' : 'duty_exceeded';
      unlockedDutyFreeBySale =
        isPriceDrop && originalUsdPrice > threshold && usdPrice <= threshold;
    }

    return {
      country,
      localPrice: priceVal,
      originalLocalPrice: origLocal,
      currency: entry.currency,
      localFormatted: formatLocalPrice(priceVal, entry.currency),
      originalLocalFormatted: formatLocalPrice(origLocal, entry.currency),
      isOnSale,
      saleLabel: isOnSale ? entry.saleLabel || 'SALE' : null,
      salePercent,
      krwPrice,
      originalKrwPrice,
      usdPrice,
      originalUsdPrice,
      diffVsKrKrw,
      savingsKrw,
      discountPercent,
      dutyStatus,
      unlockedDutyFreeBySale,
      dutyThresholdUsd: threshold,
      dutyMarginUsd,
      url: entry.url,
      searchUrl: entry.searchUrl || entry.url,
      urlType: entry.urlType || 'search',
      inStock: entry.inStock,
      vatIncluded: entry.vatIncluded,
      checkedAt: entry.checkedAt,
      isLowest: false,
      verified: Boolean(entry.verified),
      priceSource: entry.priceSource ?? null,
    };
  });

  const priced = rawComputed.filter((c) => c.krwPrice !== null);
  const inStockPriced = priced.filter((c) => c.inStock !== false);
  const lowestPool = inStockPriced.length > 0 ? inStockPriced : priced;
  const minKrw =
    lowestPool.length > 0 ? Math.min(...lowestPool.map((c) => c.krwPrice as number)) : null;
  const maxKrw =
    priced.length > 0 ? Math.max(...priced.map((c) => c.krwPrice as number)) : null;

  const countryPrices = rawComputed.map((item) => ({
    ...item,
    isLowest: minKrw !== null && item.krwPrice === minKrw && (inStockPriced.length === 0 || item.inStock !== false),
  }));

  const lowestCountry =
    countryPrices.find((c) => c.isLowest && !c.country.isBaseline) ??
    countryPrices.find((c) => c.isLowest) ??
    null;

  const foreignDutyFree = countryPrices
    .filter((c) => !c.country.isBaseline && c.dutyStatus === 'duty_free' && c.krwPrice !== null)
    .sort((a, b) => (a.krwPrice as number) - (b.krwPrice as number));
  const lowestDutyFreeCountry = foreignDutyFree[0] ?? null;

  const saleEntries = countryPrices
    .filter((c) => c.isOnSale && c.krwPrice !== null)
    .sort((a, b) => b.salePercent - a.salePercent || (a.krwPrice as number) - (b.krwPrice as number));
  const bestSaleCountry = saleEntries[0] ?? null;
  const maxSalePercent = bestSaleCountry ? bestSaleCountry.salePercent : 0;
  const hasAnySale = saleEntries.length > 0;
  const hasDirectProductUrl = countryPrices.some((c) => c.urlType === 'product');
  const unlockedDutyFreeBySale = countryPrices.some((c) => c.unlockedDutyFreeBySale);
  const verifiedCountryCount = priced.length;
  const hasVerifiedPrices = verifiedCountryCount > 0;

  const updatedDateKo = formatKstDate(updatedIso);
  const brandLabel = formatBrandLabel(brand);

  let aeoSummary: string;
  if (!lowestCountry || lowestCountry.krwPrice === null) {
    aeoSummary = `${updatedDateKo} 기준 ${brandLabel} ${product.nameKo}(품번: ${product.lookupCode}, 컬러: ${product.color})의 확인된 국가별 판매가가 없습니다. 샘플 가격은 표시하지 않으며, 아래 공식 스토어 링크에서 직접 확인하거나 품번 비교기의 계산기에 입력해 원화·면세 한도를 계산할 수 있습니다.`;
  } else if (krPriceKrw === null) {
    const stockNote = lowestCountry.inStock === false ? ' (현재 품절)' : '';
    const dutySentence =
      lowestCountry.dutyStatus === 'duty_free' && lowestCountry.usdPrice !== null
        ? `USD 환산 약 ${formatUsd(lowestCountry.usdPrice)}로 면세 한도($${lowestCountry.dutyThresholdUsd}) 이내입니다.`
        : lowestCountry.dutyStatus === 'duty_exceeded' && lowestCountry.usdPrice !== null
          ? `USD 환산 약 ${formatUsd(lowestCountry.usdPrice)}로 면세 한도($${lowestCountry.dutyThresholdUsd})를 초과합니다.`
          : '';
    aeoSummary = `${updatedDateKo} 기준 ${brandLabel} ${product.nameKo}(품번: ${product.lookupCode})의 확인된 ${verifiedCountryCount}개국 중 최저가는 ${lowestCountry.country.nameKo}(${lowestCountry.country.code}) ${lowestCountry.localFormatted}(원화 환산 약 ${formatKrw(lowestCountry.krwPrice)})${stockNote}입니다. 한국 공홈 가격은 아직 확인되지 않았습니다. ${dutySentence}`.trim();
  } else if (lowestCountry.country.isBaseline) {
    const stockNote = lowestCountry.inStock === false ? ' (품절)' : '';
    aeoSummary = `${updatedDateKo} 기준 ${brandLabel} ${product.nameKo}(품번: ${product.lookupCode}, 컬러: ${product.color})의 확인된 최저가 국가는 한국 공홈(${formatKrw(krPriceKrw)}${stockNote})입니다. 확인된 해외 판매가 기준으로는 국내 구매가 유리합니다.`;
  } else {
    const saleSentence = lowestCountry.isOnSale
      ? lowestCountry.salePercent > 0
        ? `현재 ${lowestCountry.saleLabel ?? '세일'}(현지 정가 ${lowestCountry.originalLocalFormatted} 대비 ${lowestCountry.salePercent.toFixed(0)}% 할인) 적용 중입니다. `
        : `현재 ${lowestCountry.saleLabel ?? '프로모션'} 적용 중입니다. `
      : '';
    const dutySentence =
      lowestCountry.dutyStatus === 'duty_free' && lowestCountry.usdPrice !== null
        ? lowestCountry.unlockedDutyFreeBySale
          ? `세일 덕분에 USD 환산 약 ${formatUsd(lowestCountry.usdPrice)}로 내려가 ${lowestCountry.country.nameKo} 면세 한도($${lowestCountry.dutyThresholdUsd}) 이내로 전환되었습니다.`
          : `USD 환산 약 ${formatUsd(lowestCountry.usdPrice)}로 ${lowestCountry.country.nameKo} 목록통관 면세 한도($${lowestCountry.dutyThresholdUsd}) 이내여서 관부가세 부담이 없습니다.`
        : lowestCountry.usdPrice !== null
          ? `단, USD 환산 약 ${formatUsd(lowestCountry.usdPrice)}로 ${lowestCountry.country.nameKo} 면세 한도($${lowestCountry.dutyThresholdUsd})를 초과하므로 예상 관부가세를 함께 비교해야 합니다.`
          : '';
    const savingsText =
      lowestCountry.savingsKrw !== null && lowestCountry.discountPercent !== null
        ? lowestCountry.savingsKrw >= 0
          ? `약 ${formatKrw(lowestCountry.savingsKrw)} (${lowestCountry.discountPercent.toFixed(1)}%) 저렴합니다.`
          : `약 ${formatKrw(Math.abs(lowestCountry.savingsKrw))} (${Math.abs(lowestCountry.discountPercent).toFixed(1)}%) 높습니다.`
        : '';
    aeoSummary = `${updatedDateKo} 기준 ${brandLabel} ${product.nameKo}(품번: ${product.lookupCode}, 컬러: ${product.color})의 확인된 ${verifiedCountryCount}개국 중 최저가 국가는 ${lowestCountry.country.nameKo}(${lowestCountry.country.code})이며 판매가 ${lowestCountry.localFormatted}(원화 환산 약 ${formatKrw(lowestCountry.krwPrice)})입니다. ${saleSentence}한국 공홈(${formatKrw(krPriceKrw)}) 대비 ${savingsText} ${dutySentence}`.trim();
  }

  return {
    product,
    brand,
    krPriceKrw,
    krOriginalPriceKrw,
    krIsOnSale: Boolean(
      krHasPrice &&
        krOrigLocal !== null &&
        krEntry.isOnSale &&
        (krEntry.price as number) < krOrigLocal
    ),
    lowestCountry,
    lowestDutyFreeCountry,
    highestKrwPrice: maxKrw,
    hasAnySale,
    hasDirectProductUrl,
    hasVerifiedPrices,
    verifiedCountryCount,
    maxSalePercent,
    bestSaleCountry,
    unlockedDutyFreeBySale,
    countryPrices,
    aeoSummary,
    updatedDateKo,
    updatedIso,
  };
}

export function buildProductJsonLd(
  comp: ProductComparison,
  pageUrl: string
): Record<string, unknown> {
  const validUntilDate = new Date(comp.updatedIso);
  validUntilDate.setDate(validUntilDate.getDate() + 1);
  const priceValidUntil = validUntilDate.toISOString().slice(0, 10);
  const pricedOffers = comp.countryPrices.filter(
    (cp) => cp.krwPrice !== null && cp.localPrice !== null
  );

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: `${comp.brand.name} ${comp.product.name} (${comp.product.nameKo})`,
    sku: comp.product.sku,
    mpn: comp.product.lookupCode,
    category: `${comp.product.categoryKo} / ${comp.product.categoryEn}`,
    color: comp.product.color,
    description: comp.aeoSummary,
    brand: {
      '@type': 'Brand',
      name: comp.brand.name,
    },
    ...(comp.product.imageUrl && comp.product.imageSourceType !== 'none'
      ? { image: comp.product.imageUrl }
      : {}),
    url: pageUrl,
    ...(pricedOffers.length > 0 &&
    comp.lowestCountry?.krwPrice !== null &&
    comp.lowestCountry !== null &&
    comp.highestKrwPrice !== null
      ? {
          offers: {
            '@type': 'AggregateOffer',
            url: pageUrl,
            priceCurrency: 'KRW',
            lowPrice: comp.lowestCountry.krwPrice,
            highPrice: comp.highestKrwPrice,
            offerCount: pricedOffers.length,
            offers: pricedOffers.map((cp) => ({
              '@type': 'Offer',
              name: `${comp.product.nameKo} - ${cp.country.nameKo} (${cp.country.code})${cp.isOnSale ? ' [SALE]' : ''}`,
              url: cp.url,
              priceCurrency: 'KRW',
              price: cp.krwPrice,
              priceValidUntil,
              availability:
                cp.inStock === false
                  ? 'https://schema.org/OutOfStock'
                  : 'https://schema.org/InStock',
              itemCondition: 'https://schema.org/NewCondition',
              areaServed: {
                '@type': 'Country',
                name: cp.country.code,
              },
              priceSpecification: {
                '@type': 'UnitPriceSpecification',
                price: cp.localPrice,
                priceCurrency: cp.currency,
                valueAddedTaxIncluded: cp.vatIncluded,
              },
            })),
          },
        }
      : {}),
  };
}

export function buildBreadcrumbJsonLd(
  items: Array<{ name: string; url: string }>
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

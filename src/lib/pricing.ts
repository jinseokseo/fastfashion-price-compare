import productsData from '../../data/products.json';
import pricesData from '../../data/prices.json';
import fxData from '../../data/exchange_rates.json';

export type CountryCode = 'KR' | 'US' | 'JP' | 'GB' | 'DE' | 'ES';
export type CurrencyCode = 'KRW' | 'USD' | 'JPY' | 'GBP' | 'EUR';

export interface Brand {
  id: string;
  name: string;
  nameKo: string;
  originCountry: string;
  group: string;
  summary: string;
  officialUrl: string;
}

export interface Product {
  sku: string;
  slug: string;
  brandId: string;
  brandName: string;
  brandNameKo: string;
  name: string;
  nameKo: string;
  category: string;
  categoryKo: string;
  color: string;
  season: string;
  description: string;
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
  price: number;
  currency: CurrencyCode;
  url: string;
  inStock: boolean;
  vatIncluded: boolean;
  checkedAt: string;
}

export interface ComputedCountryPrice {
  country: CountryMeta;
  localPrice: number;
  currency: CurrencyCode;
  localFormatted: string;
  krwPrice: number;
  usdPrice: number;
  diffVsKrKrw: number; // negative = cheaper than KR
  savingsKrw: number; // positive = saved vs KR
  discountPercent: number; // positive = cheaper % than KR
  dutyStatus: 'baseline' | 'duty_free' | 'duty_exceeded';
  dutyThresholdUsd: number | null;
  dutyMarginUsd: number | null; // positive = headroom left
  url: string;
  inStock: boolean;
  vatIncluded: boolean;
  checkedAt: string;
  isLowest: boolean;
}

export interface ProductComparison {
  product: Product;
  brand: Brand;
  krPriceKrw: number;
  lowestCountry: ComputedCountryPrice;
  lowestDutyFreeCountry: ComputedCountryPrice | null;
  highestKrwPrice: number;
  countryPrices: ComputedCountryPrice[];
  aeoSummary: string;
  updatedDateKo: string;
  updatedIso: string;
}

export const brands = productsData.brands as Brand[];
export const products = productsData.products as Product[];
export const countries = pricesData.countries as CountryMeta[];
export const exchangeRates = fxData;
export const priceMeta = {
  updatedAt: pricesData.updatedAt,
  updatedAtUtc: pricesData.updatedAtUtc,
  source: pricesData.source,
  isMockData: pricesData.isMockData || fxData.isMockData,
  note: pricesData.note,
};

const brandMap = new Map<string, Brand>(brands.map((b) => [b.id, b]));
const itemsMap = pricesData.items as Record<string, Record<CountryCode, RawPriceEntry>>;
const ratesToKrw = fxData.ratesToKrw as Record<CurrencyCode, number>;

export function formatBrandLabel(brand: Brand): string {
  return brand.nameKo === brand.name ? brand.name : `${brand.nameKo} (${brand.name})`;
}

export function withBase(path: string): string {
  const rawBase = import.meta.env.BASE_URL || '/';
  const cleanBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const cleanPath = path.replace(/^\/+/, '');
  return `${cleanBase}${cleanPath}`;
}

export function getAbsoluteUrl(path: string, site?: URL): string {
  const origin = site ? site.toString().replace(/\/+$/, '') : 'https://jinseokseo.github.io';
  return `${origin}${withBase(path)}`;
}

export function formatKrw(amount: number): string {
  const rounded = Math.round(amount);
  return `₩${rounded.toLocaleString('ko-KR')}`;
}

export function formatSignedKrw(diffVsKr: number): string {
  const rounded = Math.round(diffVsKr);
  if (rounded === 0) return '기준가';
  const sign = rounded < 0 ? '-' : '+';
  return `${sign}₩${Math.abs(rounded).toLocaleString('ko-KR')}`;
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

export function getDutyThresholdUsd(countryCode: CountryCode): number | null {
  if (countryCode === 'KR') return null;
  if (countryCode === 'US') return fxData.dutyFreeRules.US.thresholdUsd;
  return fxData.dutyFreeRules.default.thresholdUsd;
}

export function buildProductComparison(product: Product): ProductComparison {
  const brand = brandMap.get(product.brandId);
  if (!brand) {
    throw new Error(`Brand not found for SKU ${product.sku}: ${product.brandId}`);
  }
  const skuEntries = itemsMap[product.sku];
  if (!skuEntries) {
    throw new Error(`Price entries missing for SKU ${product.sku}`);
  }

  const krEntry = skuEntries.KR;
  const krPriceKrw = Math.round(krEntry.price * ratesToKrw[krEntry.currency]);
  const usdToKrw = ratesToKrw.USD;

  const rawComputed: ComputedCountryPrice[] = countries.map((country) => {
    const entry = skuEntries[country.code];
    const rate = ratesToKrw[entry.currency];
    const krwPrice = Math.round(entry.price * rate);
    const usdPrice = krwPrice / usdToKrw;
    const diffVsKrKrw = krwPrice - krPriceKrw;
    const savingsKrw = krPriceKrw - krwPrice;
    const discountPercent = krPriceKrw > 0 ? (savingsKrw / krPriceKrw) * 100 : 0;

    const threshold = getDutyThresholdUsd(country.code);
    let dutyStatus: ComputedCountryPrice['dutyStatus'] = 'baseline';
    let dutyMarginUsd: number | null = null;
    if (threshold !== null) {
      dutyMarginUsd = threshold - usdPrice;
      dutyStatus = usdPrice <= threshold ? 'duty_free' : 'duty_exceeded';
    }

    return {
      country,
      localPrice: entry.price,
      currency: entry.currency,
      localFormatted: formatLocalPrice(entry.price, entry.currency),
      krwPrice,
      usdPrice,
      diffVsKrKrw,
      savingsKrw,
      discountPercent,
      dutyStatus,
      dutyThresholdUsd: threshold,
      dutyMarginUsd,
      url: entry.url,
      inStock: entry.inStock,
      vatIncluded: entry.vatIncluded,
      checkedAt: entry.checkedAt,
      isLowest: false,
    };
  });

  const minKrw = Math.min(...rawComputed.map((c) => c.krwPrice));
  const maxKrw = Math.max(...rawComputed.map((c) => c.krwPrice));

  const countryPrices = rawComputed.map((item) => ({
    ...item,
    isLowest: item.krwPrice === minKrw,
  }));

  const lowestCountry =
    countryPrices.find((c) => c.isLowest && !c.country.isBaseline) ??
    countryPrices.find((c) => c.isLowest)!;

  const foreignDutyFree = countryPrices
    .filter((c) => !c.country.isBaseline && c.dutyStatus === 'duty_free')
    .sort((a, b) => a.krwPrice - b.krwPrice);
  const lowestDutyFreeCountry = foreignDutyFree[0] ?? null;

  const updatedDateKo = formatKstDate(pricesData.updatedAt);
  const brandLabel = formatBrandLabel(brand);

  let aeoSummary: string;
  if (lowestCountry.country.isBaseline) {
    aeoSummary = `${updatedDateKo} 기준 ${brandLabel} ${product.nameKo}(SKU: ${product.sku}, 컬러: ${product.color})의 최저가 국가는 한국 공홈(${formatKrw(krPriceKrw)})입니다. 해외 직구 시 환율 및 관부가세를 고려하면 국내 구매가 유리합니다.`;
  } else {
    const dutySentence =
      lowestCountry.dutyStatus === 'duty_free'
        ? `USD 환산 약 ${formatUsd(lowestCountry.usdPrice)}로 ${lowestCountry.country.nameKo} 목록통관 면세 한도($${lowestCountry.dutyThresholdUsd}) 이내여서 관부가세 부담이 없습니다.`
        : `단, USD 환산 약 ${formatUsd(lowestCountry.usdPrice)}로 ${lowestCountry.country.nameKo} 면세 한도($${lowestCountry.dutyThresholdUsd})를 초과하므로 예상 관부가세를 함께 비교해야 합니다.`;
    const savedText = `${formatKrw(lowestCountry.savingsKrw)} (${lowestCountry.discountPercent.toFixed(1)}%)`;
    aeoSummary = `${updatedDateKo} 기준 ${brandLabel} ${product.nameKo}(SKU: ${product.sku}, 컬러: ${product.color})의 최저가 국가는 ${lowestCountry.country.nameKo}(${lowestCountry.country.code})이며 현지 정가 ${lowestCountry.localFormatted}(원화 환산 약 ${formatKrw(lowestCountry.krwPrice)})입니다. 한국 공홈 정가(${formatKrw(krPriceKrw)}) 대비 약 ${savedText} 저렴합니다. ${dutySentence}`;
  }

  return {
    product,
    brand,
    krPriceKrw,
    lowestCountry,
    lowestDutyFreeCountry,
    highestKrwPrice: maxKrw,
    countryPrices,
    aeoSummary,
    updatedDateKo,
    updatedIso: pricesData.updatedAt,
  };
}

export function getAllComparisons(): ProductComparison[] {
  return products.map(buildProductComparison);
}

export function getBrandById(brandId: string): Brand | undefined {
  return brandMap.get(brandId);
}

export function getComparisonsByBrand(brandId: string): ProductComparison[] {
  return products.filter((p) => p.brandId === brandId).map(buildProductComparison);
}

export function buildProductJsonLd(comp: ProductComparison, pageUrl: string): Record<string, unknown> {
  const validUntilDate = new Date(comp.updatedIso);
  validUntilDate.setDate(validUntilDate.getDate() + 1);
  const priceValidUntil = validUntilDate.toISOString().slice(0, 10);

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: `${comp.brand.name} ${comp.product.name} (${comp.product.nameKo})`,
    sku: comp.product.sku,
    mpn: comp.product.sku,
    category: `${comp.product.categoryKo} / ${comp.product.category}`,
    color: comp.product.color,
    description: comp.aeoSummary,
    brand: {
      '@type': 'Brand',
      name: comp.brand.name,
    },
    url: pageUrl,
    offers: {
      '@type': 'AggregateOffer',
      url: pageUrl,
      priceCurrency: 'KRW',
      lowPrice: comp.lowestCountry.krwPrice,
      highPrice: comp.highestKrwPrice,
      offerCount: comp.countryPrices.length,
      offers: comp.countryPrices.map((cp) => ({
        '@type': 'Offer',
        name: `${comp.product.nameKo} - ${cp.country.nameKo} (${cp.country.code})`,
        url: cp.url,
        priceCurrency: 'KRW',
        price: cp.krwPrice,
        priceValidUntil,
        availability: cp.inStock
          ? 'https://schema.org/InStock'
          : 'https://schema.org/OutOfStock',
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

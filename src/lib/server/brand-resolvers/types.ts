import type { CountryCode, CountryMeta, CurrencyCode, UrlType } from '../../pricing-shared';

export type BrandId = 'massimo-dutti' | 'cos' | 'arket' | 'uniqlo' | 'hm';

export type PriceStatus =
  | 'live'
  | 'cached'
  | 'manual'
  | 'sample'
  | 'upstream_blocked'
  | 'requires_auth'
  | 'unsupported_region'
  | 'not_found'
  | 'error';

export interface ParsedSku {
  brandId: BrandId;
  /** Normalized canonical key used for cache IDs (uppercase alphanumeric + hyphens only). */
  canonicalSku: string;
  /** Human-readable display code (e.g. "6420/759", "E450543-000", "1337707001"). */
  lookupCode: string;
  /** Optional product slug/path hint extracted when user pastes a full official URL. */
  slugHint?: string;
  /** Optional full category path extracted from COS URLs. */
  pathHint?: string;
  /** Optional locale code from pasted URL. */
  sourceLocale?: string;
  originalInput: string;
  inputUrl?: string;
}

export interface CountryLiveResult {
  countryCode: CountryCode;
  currency: CurrencyCode;
  status: PriceStatus;
  price: number | null;
  originalPrice: number | null;
  isOnSale: boolean;
  saleLabel: string | null;
  inStock: boolean | null;
  vatIncluded: boolean;
  productUrl: string;
  searchUrl: string;
  urlType: UrlType;
  productName?: string;
  colorName?: string;
  checkedAt: string;
  note?: string;
}

export interface BrandLookupResult {
  parsed: ParsedSku;
  brandId: BrandId;
  productName?: string;
  colorName?: string;
  liveCountries: number;
  blockedCountries: number;
  supportsServerLive: boolean;
  countries: Record<CountryCode, CountryLiveResult>;
  fetchedAt: string;
  fetchedAtMs: number;
  cacheHit: boolean;
}

export interface BrandCapability {
  brandId: BrandId;
  name: string;
  nameKo: string;
  supportsServerLive: boolean;
  liveRegions: CountryCode[];
  directUrlRegions: CountryCode[];
  summaryKo: string;
}

export interface BrandResolver {
  readonly capability: BrandCapability;
  parseInput(rawInput: string): ParsedSku | null;
  canAutoDetect(rawInput: string): boolean;
  buildCountryUrl(
    parsed: ParsedSku,
    countryCode: CountryCode
  ): { url: string; searchUrl: string; urlType: UrlType };
  resolveLive(parsed: ParsedSku, countries: CountryMeta[]): Promise<BrandLookupResult>;
}

/** Honest bot User-Agent identifying this app without spoofing browsers or bypassing checks. */
export const POLITE_USER_AGENT =
  'FastFashionPriceCompareBot/1.0 (+https://github.com/jinseokseo/fastfashion-price-compare)';

export function googleSiteSearch(domain: string, query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(`site:${domain} "${query}"`)}`;
}

export async function politeFetch(
  url: string,
  accept = 'application/json,text/html;q=0.8',
  timeoutMs = 5500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': POLITE_USER_AGENT,
        Accept: accept,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export function buildEmptyCountryResults(
  countries: CountryMeta[],
  resolver: Pick<BrandResolver, 'buildCountryUrl'>,
  parsed: ParsedSku,
  defaultStatus: PriceStatus,
  note: string,
  nowIso: string
): Record<CountryCode, CountryLiveResult> {
  const map = {} as Record<CountryCode, CountryLiveResult>;
  for (const c of countries) {
    const link = resolver.buildCountryUrl(parsed, c.code);
    map[c.code] = {
      countryCode: c.code,
      currency: c.currency,
      status: defaultStatus,
      price: null,
      originalPrice: null,
      isOnSale: false,
      saleLabel: null,
      inStock: null,
      vatIncluded: c.code !== 'US',
      productUrl: link.url,
      searchUrl: link.searchUrl,
      urlType: link.urlType,
      checkedAt: nowIso,
      note,
    };
  }
  return map;
}

export function safeParseUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}

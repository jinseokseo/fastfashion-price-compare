import type { CountryCode, CountryMeta, UrlType } from '../../pricing-shared';
import {
  googleSiteSearch,
  politeFetch,
  safeParseUrl,
  type BrandCapability,
  type BrandLookupResult,
  type BrandResolver,
  type CountryLiveResult,
  type ParsedSku,
} from './types';

interface UniqloLocaleConfig {
  region: string;
  lang: string;
  apiEnabled: boolean;
  siteDomain: string;
  vatIncluded: boolean;
}

const UNIQLO_LOCALES: Record<CountryCode, UniqloLocaleConfig> = {
  KR: { region: 'kr', lang: 'ko', apiEnabled: true, siteDomain: 'uniqlo.com/kr/ko', vatIncluded: true },
  US: { region: 'us', lang: 'en', apiEnabled: true, siteDomain: 'uniqlo.com/us/en', vatIncluded: false },
  JP: { region: 'jp', lang: 'ja', apiEnabled: true, siteDomain: 'uniqlo.com/jp/ja', vatIncluded: true },
  GB: { region: 'uk', lang: 'en', apiEnabled: false, siteDomain: 'uniqlo.com/uk/en', vatIncluded: true },
  DE: { region: 'de', lang: 'de', apiEnabled: false, siteDomain: 'uniqlo.com/de/de', vatIncluded: true },
  ES: { region: 'es', lang: 'en', apiEnabled: false, siteDomain: 'uniqlo.com/es/en', vatIncluded: true },
};

interface UniqloV5PriceBlock {
  base?: { currency?: { code?: string }; value?: number } | null;
  promo?: { currency?: { code?: string }; value?: number } | null;
  taxPolicy?: string;
}

interface UniqloV5DetailsResponse {
  status?: string;
  result?: {
    productId?: string;
    name?: string;
    prices?: UniqloV5PriceBlock;
    representative?: {
      color?: { name?: string };
      flags?: { priceFlags?: Array<{ name?: string }> };
    };
  };
}

interface UniqloV5L2Response {
  status?: string;
  result?: {
    l2s?: Array<{
      flags?: { priceFlags?: Array<{ name?: string; code?: string }> };
    }>;
  };
}

interface UniqloV5StockResponse {
  status?: string;
  result?: Record<string, { statusCode?: string }>;
}

interface UniqloV5SearchResponse {
  status?: string;
  result?: {
    items?: Array<{
      productId?: string;
      priceGroup?: string;
      name?: string;
    }>;
  };
}

function extractSixDigit(raw: string): { code6: string; productId: string; priceGroup: string } | null {
  const url = safeParseUrl(raw);
  if (url) {
    if (!/(^|\.)uniqlo\.com$/i.test(url.hostname)) return null;
    const m = url.pathname.match(/\/products\/(E(\d{6})(?:-\d{3})?)(?:\/(\d{2}))?/i);
    if (!m) return null;
    const code6 = m[2];
    const pid = m[1].toUpperCase().includes('-') ? m[1].toUpperCase() : `E${code6}-000`;
    return { code6, productId: pid, priceGroup: m[3] || '00' };
  }

  const trimmed = raw.trim().toUpperCase();
  // Match E450543-000/00, E450543-000, E450543, 450543, or 486074-01-002-000
  const mFull = trimmed.match(/^E?(\d{6})(?:-(\d{3}))?(?:\/(\d{2}))?$/);
  if (mFull) {
    const code6 = mFull[1];
    const ver = mFull[2] || '000';
    return { code6, productId: `E${code6}-${ver}`, priceGroup: mFull[3] || '00' };
  }
  const mComm = trimmed.match(/^(\d{6})-\d{2}-\d{3}-\d{3}$/);
  if (mComm) {
    return { code6: mComm[1], productId: `E${mComm[1]}-000`, priceGroup: '00' };
  }
  return null;
}

async function fetchJson<T>(
  url: string,
  timeoutMs = 10000
): Promise<{ httpStatus: number; data: T | null }> {
  const res = await politeFetch(url, 'application/json', timeoutMs);
  if (!res.ok) return { httpStatus: res.status, data: null };
  const data = (await res.json()) as T;
  return { httpStatus: res.status, data };
}

export class UniqloResolver implements BrandResolver {
  readonly capability: BrandCapability = {
    brandId: 'uniqlo',
    name: 'UNIQLO',
    nameKo: '유니클로',
    supportsServerLive: true,
    liveRegions: ['KR', 'US', 'JP'],
    directUrlRegions: ['KR', 'US', 'JP', 'GB', 'DE', 'ES'],
    summaryKo: '임의의 6자리 품번/URL 입력 시 KR·US·JP 실시간 가격·세일·재고 조회 + 6개국 상세 URL 자동 생성',
  };

  canAutoDetect(rawInput: string): boolean {
    const url = safeParseUrl(rawInput);
    if (url) return /(^|\.)uniqlo\.com$/i.test(url.hostname);
    return /^E\d{6}(-\d{3}(\/\d{2})?)?$/i.test(rawInput.trim()) || /^\d{6}$/.test(rawInput.trim());
  }

  parseInput(rawInput: string): ParsedSku | null {
    const parsed = extractSixDigit(rawInput);
    if (!parsed) return null;
    const url = safeParseUrl(rawInput);
    return {
      brandId: 'uniqlo',
      canonicalSku: parsed.code6,
      lookupCode: parsed.code6,
      slugHint: `${parsed.productId}/${parsed.priceGroup}`,
      originalInput: rawInput.trim(),
      inputUrl: url ? url.toString() : undefined,
    };
  }

  buildCountryUrl(
    parsed: ParsedSku,
    countryCode: CountryCode
  ): { url: string; searchUrl: string; urlType: UrlType } {
    const cfg = UNIQLO_LOCALES[countryCode];
    const pathTail =
      parsed.slugHint && /^E\d{6}-\d{3}\/\d{2}$/.test(parsed.slugHint)
        ? parsed.slugHint
        : `E${parsed.canonicalSku}-000/00`;
    return {
      url: `https://www.uniqlo.com/${cfg.region}/${cfg.lang}/products/${pathTail}`,
      searchUrl: googleSiteSearch(cfg.siteDomain, parsed.canonicalSku),
      urlType: 'product',
    };
  }

  private async resolveCountry(
    parsed: ParsedSku,
    country: CountryMeta,
    nowIso: string
  ): Promise<CountryLiveResult> {
    const cfg = UNIQLO_LOCALES[country.code];
    const baseLink = this.buildCountryUrl(parsed, country.code);

    if (!cfg.apiEnabled) {
      return {
        countryCode: country.code,
        currency: country.currency,
        status: 'requires_auth',
        price: null,
        originalPrice: null,
        isOnSale: false,
        saleLabel: null,
        inStock: null,
        vatIncluded: cfg.vatIncluded,
        productUrl: baseLink.url,
        searchUrl: baseLink.searchUrl,
        urlType: 'product',
        checkedAt: nowIso,
        note: 'EU/UK API는 스토어 클라이언트 ID가 필요해 실시간 조회 대신 공식 상품 링크를 제공합니다.',
      };
    }

    const baseApi = `https://www.uniqlo.com/${cfg.region}/api/commerce/v5/${cfg.lang}`;
    let [productId, priceGroup] = (parsed.slugHint || `E${parsed.canonicalSku}-000/00`).split('/');
    priceGroup = priceGroup || '00';
    const startedAt = Date.now();

    try {
      let detResp = await fetchJson<UniqloV5DetailsResponse>(
        `${baseApi}/products/${encodeURIComponent(productId)}/price-groups/${encodeURIComponent(priceGroup)}/details`,
        4500
      );

      // Fallback: search by 6-digit code to catch cross-season re-numbered IDs (e.g., 486074 -> E450543-000)
      if (detResp.httpStatus === 403) {
        return {
          countryCode: country.code,
          currency: country.currency,
          status: 'upstream_blocked',
          price: null,
          originalPrice: null,
          isOnSale: false,
          saleLabel: null,
          inStock: null,
          vatIncluded: cfg.vatIncluded,
          productUrl: baseLink.url,
          searchUrl: baseLink.searchUrl,
          urlType: 'product',
          checkedAt: nowIso,
          note: '공홈 자동 접근이 제한(HTTP 403)되었습니다.',
        };
      }

      if (!detResp.data || detResp.data.status !== 'ok' || !detResp.data.result) {
        const srResp = await fetchJson<UniqloV5SearchResponse>(
          `${baseApi}/products?q=${encodeURIComponent(parsed.canonicalSku)}&limit=3`,
          4000
        );
        const hit = srResp.data?.result?.items?.[0];
        if (hit?.productId) {
          productId = hit.productId;
          priceGroup = hit.priceGroup || '00';
          detResp = await fetchJson<UniqloV5DetailsResponse>(
            `${baseApi}/products/${encodeURIComponent(productId)}/price-groups/${encodeURIComponent(priceGroup)}/details`,
            4500
          );
        }
      }

      if (!detResp.data || detResp.data.status !== 'ok' || !detResp.data.result) {
        return {
          countryCode: country.code,
          currency: country.currency,
          status: 'not_found',
          price: null,
          originalPrice: null,
          isOnSale: false,
          saleLabel: null,
          inStock: false,
          vatIncluded: cfg.vatIncluded,
          productUrl: baseLink.url,
          searchUrl: baseLink.searchUrl,
          urlType: 'search',
          checkedAt: nowIso,
          note: '해당 국가 스토어에서 일치하는 품번을 찾지 못했습니다.',
        };
      }

      const det = detResp.data.result;
      const prices = det.prices || {};
      const baseVal =
        typeof prices.base?.value === 'number' && prices.base.value > 0
          ? prices.base.value
          : null;
      const promoVal =
        typeof prices.promo?.value === 'number' && prices.promo.value > 0
          ? prices.promo.value
          : null;

      const currentPrice = promoVal !== null && (baseVal === null || promoVal <= baseVal)
        ? promoVal
        : baseVal;
      const origPrice = baseVal !== null && currentPrice !== null && baseVal >= currentPrice
        ? baseVal
        : currentPrice;

      // Parallel fetch for promo flags & real stock status
      const [l2Resp, stockResp] = await Promise.all([
        fetchJson<UniqloV5L2Response>(
          `${baseApi}/products/${encodeURIComponent(productId)}/price-groups/${encodeURIComponent(priceGroup)}`,
          4000
        ).catch(() => ({ httpStatus: 0, data: null })),
        fetchJson<UniqloV5StockResponse>(
          `${baseApi}/products/${encodeURIComponent(productId)}/price-groups/${encodeURIComponent(priceGroup)}/stock`,
          4000
        ).catch(() => ({ httpStatus: 0, data: null })),
      ]);

      const flagNames: string[] = [];
      for (const f of det.representative?.flags?.priceFlags || []) {
        if (f.name && !flagNames.includes(f.name)) flagNames.push(f.name);
      }
      for (const l2 of (l2Resp.data?.result?.l2s || []).slice(0, 5)) {
        for (const f of l2.flags?.priceFlags || []) {
          if (f.name && !flagNames.includes(f.name)) flagNames.push(f.name);
        }
      }

      let inStock: boolean | null = null;
      if (stockResp.data?.status === 'ok' && stockResp.data.result) {
        const vals = Object.values(stockResp.data.result).filter(
          (v): v is { statusCode?: string } => Boolean(v && typeof v === 'object')
        );
        if (vals.length > 0) {
          inStock = vals.some((v) =>
            v.statusCode === 'IN_STOCK' ||
            v.statusCode === 'STOCK_AVAILABLE' ||
            v.statusCode === 'LOW_STOCK'
          );
        }
      }

      const saleLabel = flagNames[0] || (promoVal !== null && origPrice !== null && promoVal < origPrice ? 'SALE' : null);
      const isOnSale = Boolean(
        (origPrice !== null && currentPrice !== null && currentPrice < origPrice) ||
        flagNames.length > 0
      );

      const resolvedUrl = `https://www.uniqlo.com/${cfg.region}/${cfg.lang}/products/${productId}/${priceGroup}`;
      const vatIncluded = prices.taxPolicy ? prices.taxPolicy !== 'EXCLUSIVE' : cfg.vatIncluded;

      return {
        countryCode: country.code,
        currency: country.currency,
        status: currentPrice !== null ? 'live' : 'not_found',
        price: currentPrice,
        originalPrice: origPrice,
        isOnSale,
        saleLabel,
        inStock,
        vatIncluded,
        productUrl: resolvedUrl,
        searchUrl: googleSiteSearch(cfg.siteDomain, parsed.canonicalSku),
        urlType: 'product',
        productName: det.name || undefined,
        colorName: det.representative?.color?.name || undefined,
        checkedAt: nowIso,
        note:
          inStock === false
            ? '실시간 API 조회 완료 · 현재 온라인 전체 품절'
            : saleLabel
              ? `실시간 API 조회 완료 · ${saleLabel}`
              : '실시간 API 조회 완료',
      };
    } catch (err) {
      const elapsed = Date.now() - startedAt;
      const isTimeout = err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
      const causeStr =
        err instanceof Error && 'cause' in err && err.cause ? ` | cause=${String(err.cause)}` : '';
      console.warn(
        `[UNIQLO ${country.code}] ${productId}/${priceGroup} error after ${elapsed}ms: ${
          err instanceof Error ? `${err.name}: ${err.message}` : String(err)
        }${causeStr}`
      );
      return {
        countryCode: country.code,
        currency: country.currency,
        status: 'error',
        price: null,
        originalPrice: null,
        isOnSale: false,
        saleLabel: null,
        inStock: null,
        vatIncluded: cfg.vatIncluded,
        productUrl: baseLink.url,
        searchUrl: baseLink.searchUrl,
        urlType: 'product',
        checkedAt: nowIso,
        note: isTimeout
          ? '공홈 API 응답 지연/제한(타임아웃) — 우측 상품 링크에서 직접 확인하세요.'
          : err instanceof Error
            ? `조회 오류: ${err.message}`
            : '실시간 조회 실패',
      };
    }
  }

  async resolveLive(parsed: ParsedSku, countries: CountryMeta[]): Promise<BrandLookupResult> {
    const now = new Date();
    const nowIso = now.toISOString();

    const entries = await Promise.all(
      countries.map((c) => this.resolveCountry(parsed, c, nowIso))
    );

    const map = {} as Record<CountryCode, CountryLiveResult>;
    let liveCountries = 0;
    let blockedCountries = 0;
    let productName: string | undefined;
    let colorName: string | undefined;

    for (const entry of entries) {
      map[entry.countryCode] = entry;
      if (entry.status === 'live') liveCountries++;
      if (entry.status === 'upstream_blocked') blockedCountries++;
      if (!productName && entry.productName) {
        productName = entry.countryCode === 'KR' ? entry.productName : productName;
      }
    }
    productName = map.KR?.productName || map.US?.productName || map.JP?.productName;
    colorName = map.US?.colorName || map.KR?.colorName || map.JP?.colorName;

    return {
      parsed,
      brandId: 'uniqlo',
      productName,
      colorName,
      liveCountries,
      blockedCountries,
      supportsServerLive: true,
      countries: map,
      fetchedAt: nowIso,
      fetchedAtMs: now.getTime(),
      cacheHit: false,
    };
  }
}

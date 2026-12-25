import type { CountryCode, CountryMeta, UrlType } from '../../pricing-shared';
import {
  googleSiteSearch,
  politeFetch,
  safeParseUrl,
  type BrandCapability,
  type BrandId,
  type BrandLookupResult,
  type BrandResolver,
  type CountryLiveResult,
  type ParsedSku,
} from './types';

function extractTenDigitId(raw: string): string | null {
  const digits = raw.trim().replace(/[^0-9]/g, '');
  if (digits.length === 10) return digits;
  return null;
}

abstract class BaseHmGroupResolver implements BrandResolver {
  abstract readonly capability: BrandCapability;
  abstract readonly hostRegex: RegExp;
  abstract readonly siteDomains: Record<CountryCode, string>;
  abstract readonly probeCountry: CountryCode;

  canAutoDetect(rawInput: string): boolean {
    const url = safeParseUrl(rawInput);
    return Boolean(url && this.hostRegex.test(url.hostname));
  }

  abstract parseInput(rawInput: string): ParsedSku | null;
  abstract buildCountryUrl(
    parsed: ParsedSku,
    countryCode: CountryCode
  ): { url: string; searchUrl: string; urlType: UrlType };

  async resolveLive(parsed: ParsedSku, countries: CountryMeta[]): Promise<BrandLookupResult> {
    const now = new Date();
    const nowIso = now.toISOString();
    const probeUrl = this.buildCountryUrl(parsed, this.probeCountry).url;

    // Polite single probe only when the probe URL points to the official store (not Google search).
    let probeStatus = 403;
    if (!probeUrl.includes('google.com/search')) {
      try {
        const res = await politeFetch(probeUrl, 'text/html');
        probeStatus = res.status;
      } catch {
        probeStatus = 0;
      }
    }

    const map = {} as Record<CountryCode, CountryLiveResult>;
    let blockedCountries = 0;

    for (const c of countries) {
      const link = this.buildCountryUrl(parsed, c.code);
      blockedCountries++;
      map[c.code] = {
        countryCode: c.code,
        currency: c.currency,
        status: 'upstream_blocked',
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
        note:
          probeStatus === 403
            ? `${this.capability.name} 공홈 보안 차단(HTTP 403 Akamai)으로 서버 자동 조회가 불가합니다. 정식 제휴 피드 또는 직접 링크를 이용해 주세요.`
            : `${this.capability.name} 자동 조회 불가 (HTTP ${probeStatus || 'ERR'})`,
      };
    }

    return {
      parsed,
      brandId: this.capability.brandId,
      liveCountries: 0,
      blockedCountries,
      supportsServerLive: false,
      countries: map,
      fetchedAt: nowIso,
      fetchedAtMs: now.getTime(),
      cacheHit: false,
    };
  }
}

const HM_LOCALES: Record<CountryCode, string> = {
  KR: 'ko_kr',
  US: 'en_us',
  JP: 'ja_jp',
  GB: 'en_gb',
  DE: 'de_de',
  ES: 'es_es',
};

export class HmResolver extends BaseHmGroupResolver {
  readonly hostRegex = /(^|\.)hm\.com$/i;
  readonly probeCountry: CountryCode = 'KR';
  readonly siteDomains: Record<CountryCode, string> = {
    KR: 'www2.hm.com/ko_kr',
    US: 'www2.hm.com/en_us',
    JP: 'www2.hm.com/ja_jp',
    GB: 'www2.hm.com/en_gb',
    DE: 'www2.hm.com/de_de',
    ES: 'www2.hm.com/es_es',
  };
  readonly capability: BrandCapability = {
    brandId: 'hm',
    name: 'H&M',
    nameKo: 'H&M',
    supportsServerLive: false,
    liveRegions: [],
    directUrlRegions: ['KR', 'US', 'JP', 'GB', 'DE', 'ES'],
    summaryKo: '임의의 10자리 품번/URL 입력 시 6개국 상세 URL 즉시 생성 · 공홈 보안 차단(HTTP 403)',
  };

  parseInput(rawInput: string): ParsedSku | null {
    const url = safeParseUrl(rawInput);
    if (url) {
      if (!this.hostRegex.test(url.hostname)) return null;
      const m = url.pathname.match(/productpage\.(\d{10})\.html/i);
      if (!m) return null;
      return {
        brandId: 'hm',
        canonicalSku: m[1],
        lookupCode: m[1],
        originalInput: rawInput.trim(),
        inputUrl: url.toString(),
      };
    }
    const id = extractTenDigitId(rawInput);
    if (!id) return null;
    return { brandId: 'hm', canonicalSku: id, lookupCode: id, originalInput: rawInput.trim() };
  }

  buildCountryUrl(
    parsed: ParsedSku,
    countryCode: CountryCode
  ): { url: string; searchUrl: string; urlType: UrlType } {
    const loc = HM_LOCALES[countryCode];
    return {
      url: `https://www2.hm.com/${loc}/productpage.${parsed.canonicalSku}.html`,
      searchUrl: `https://www2.hm.com/${loc}/search-results.html?q=${encodeURIComponent(parsed.canonicalSku)}`,
      urlType: 'product',
    };
  }
}

const COS_GLOBAL_LOCALES: Partial<Record<CountryCode, string>> = {
  US: 'en-us',
  GB: 'en-gb',
  DE: 'en-de',
  ES: 'es-es',
};

export class CosResolver extends BaseHmGroupResolver {
  readonly hostRegex = /(^|\.)cos\.com$/i;
  readonly probeCountry: CountryCode = 'GB';
  readonly siteDomains: Record<CountryCode, string> = {
    KR: 'cos.com/ko-kr',
    US: 'cos.com/en-us',
    JP: 'cos.com/ja-jp',
    GB: 'cos.com/en-gb',
    DE: 'cos.com/en-de',
    ES: 'cos.com/es-es',
  };
  readonly capability: BrandCapability = {
    brandId: 'cos',
    name: 'COS',
    nameKo: '코스',
    supportsServerLive: false,
    liveRegions: [],
    directUrlRegions: [],
    summaryKo: 'URL 붙여넣기 시 US·GB·DE·ES 상세 경로 자동 변환, 품번만 입력 시 구글 site: 검색 · 보안 차단(HTTP 403)',
  };

  parseInput(rawInput: string): ParsedSku | null {
    const url = safeParseUrl(rawInput);
    if (url) {
      if (!this.hostRegex.test(url.hostname)) return null;
      // Global H&M path: /en-gb/{catPath}/product/{slug}-{10digit}
      const gm = url.pathname.match(/^\/(en-us|en-gb|en-de|es-es)\/(.+\/product\/([a-z0-9-]+-(\d{10})))\/?$/i);
      if (gm) {
        return {
          brandId: 'cos',
          canonicalSku: gm[4],
          lookupCode: gm[4],
          pathHint: gm[2],
          sourceLocale: gm[1].toLowerCase(),
          originalInput: rawInput.trim(),
          inputUrl: url.toString(),
        };
      }
      // KR Hyundai or JP dot format: .../product.{slug}.{10digit}(.html)
      const dm = url.pathname.match(/product\.[^/]+\.(\d{10})(?:\.html)?$/i);
      if (dm) {
        return {
          brandId: 'cos',
          canonicalSku: dm[1],
          lookupCode: dm[1],
          sourceLocale: url.pathname.includes('/ko-kr/') ? 'ko-kr' : 'ja-jp',
          originalInput: rawInput.trim(),
          inputUrl: url.toString(),
        };
      }
      return null;
    }
    const id = extractTenDigitId(rawInput);
    if (!id) return null;
    return { brandId: 'cos', canonicalSku: id, lookupCode: id, originalInput: rawInput.trim() };
  }

  buildCountryUrl(
    parsed: ParsedSku,
    countryCode: CountryCode
  ): { url: string; searchUrl: string; urlType: UrlType } {
    const searchUrl = googleSiteSearch(this.siteDomains[countryCode], parsed.canonicalSku);
    if (
      parsed.inputUrl &&
      ((countryCode === 'KR' && parsed.sourceLocale === 'ko-kr') ||
        (countryCode === 'JP' && parsed.sourceLocale === 'ja-jp'))
    ) {
      return { url: parsed.inputUrl, searchUrl, urlType: 'product' };
    }
    const globalLoc = COS_GLOBAL_LOCALES[countryCode];
    if (globalLoc && parsed.pathHint) {
      return {
        url: `https://www.cos.com/${globalLoc}/${parsed.pathHint}`,
        searchUrl,
        urlType: 'product',
      };
    }
    return { url: searchUrl, searchUrl, urlType: 'search' };
  }
}

const ARKET_GLOBAL_LOCALES: Partial<Record<CountryCode, string>> = {
  US: 'en-ww',
  JP: 'en-ww',
  GB: 'en-gb',
  DE: 'en-eu',
  ES: 'en-eu',
};

export class ArketResolver extends BaseHmGroupResolver {
  readonly hostRegex = /(^|\.)arket\.com$/i;
  readonly probeCountry: CountryCode = 'DE';
  readonly siteDomains: Record<CountryCode, string> = {
    KR: 'arket.com/ko-kr',
    US: 'arket.com/en-ww',
    JP: 'arket.com/en-ww',
    GB: 'arket.com/en-gb',
    DE: 'arket.com/en-eu',
    ES: 'arket.com/en-eu',
  };
  readonly capability: BrandCapability = {
    brandId: 'arket',
    name: 'ARKET',
    nameKo: '아르켓',
    supportsServerLive: false,
    liveRegions: [],
    directUrlRegions: [],
    summaryKo: 'URL 붙여넣기 시 EU·GB·WW 상세 경로 자동 변환, 품번만 입력 시 구글 site: 검색 · 보안 차단(HTTP 403)',
  };

  parseInput(rawInput: string): ParsedSku | null {
    const url = safeParseUrl(rawInput);
    if (url) {
      if (!this.hostRegex.test(url.hostname)) return null;
      const gm = url.pathname.match(/\/product\/([a-z0-9-]+-(\d{10}))\/?$/i);
      if (gm) {
        return {
          brandId: 'arket',
          canonicalSku: gm[2],
          lookupCode: gm[2],
          slugHint: gm[1],
          originalInput: rawInput.trim(),
          inputUrl: url.toString(),
        };
      }
      const km = url.pathname.match(/product\.[^/]+\.(\d{10})\.html$/i);
      if (km) {
        return {
          brandId: 'arket',
          canonicalSku: km[1],
          lookupCode: km[1],
          sourceLocale: 'ko-kr',
          originalInput: rawInput.trim(),
          inputUrl: url.toString(),
        };
      }
      return null;
    }
    const id = extractTenDigitId(rawInput);
    if (!id) return null;
    return { brandId: 'arket', canonicalSku: id, lookupCode: id, originalInput: rawInput.trim() };
  }

  buildCountryUrl(
    parsed: ParsedSku,
    countryCode: CountryCode
  ): { url: string; searchUrl: string; urlType: UrlType } {
    const searchUrl = googleSiteSearch(this.siteDomains[countryCode], parsed.canonicalSku);
    if (countryCode === 'KR' && parsed.sourceLocale === 'ko-kr' && parsed.inputUrl) {
      return { url: parsed.inputUrl, searchUrl, urlType: 'product' };
    }
    const globalLoc = ARKET_GLOBAL_LOCALES[countryCode];
    if (globalLoc && parsed.slugHint) {
      return {
        url: `https://www.arket.com/${globalLoc}/product/${parsed.slugHint}/`,
        searchUrl,
        urlType: 'product',
      };
    }
    return { url: searchUrl, searchUrl, urlType: 'search' };
  }
}

export const HM_GROUP_BRAND_IDS: BrandId[] = ['hm', 'cos', 'arket'];

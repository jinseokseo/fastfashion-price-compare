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

const MD_REGIONS: Record<CountryCode, { pathPrefix: string | null; siteDomain: string }> = {
  KR: { pathPrefix: 'kr', siteDomain: 'massimodutti.com/kr' },
  US: { pathPrefix: 'us', siteDomain: 'massimodutti.com/us' },
  JP: { pathPrefix: null, siteDomain: 'massimodutti.com' }, // Verified 404 on JP storefront
  GB: { pathPrefix: 'gb', siteDomain: 'massimodutti.com/gb' },
  DE: { pathPrefix: 'de', siteDomain: 'massimodutti.com/de' },
  ES: { pathPrefix: 'es/en', siteDomain: 'massimodutti.com/es' },
};

function formatRefCode(id8: string): string {
  // e.g. "06420759" -> "6420/759", "12430850" -> "2430/850"
  const tail7 = id8.slice(-7);
  return `${tail7.slice(0, 4)}/${tail7.slice(4)}`;
}

export class MassimoDuttiResolver implements BrandResolver {
  readonly capability: BrandCapability = {
    brandId: 'massimo-dutti',
    name: 'Massimo Dutti',
    nameKo: '마시모두띠',
    supportsServerLive: false,
    liveRegions: [],
    directUrlRegions: ['KR', 'US', 'GB', 'DE', 'ES'],
    summaryKo: '임의의 품번(6420/759 등) 입력 시 KR·US·GB·DE·ES 실제 상품 페이지 URL 즉시 생성 · 공홈 자동접근 제한(HTTP 403)',
  };

  canAutoDetect(rawInput: string): boolean {
    const url = safeParseUrl(rawInput);
    if (url) return /(^|\.)massimodutti\.com$/i.test(url.hostname);
    const trimmed = rawInput.trim();
    return /^\d{4}\/\d{3}$/.test(trimmed) || /^l\d{8}$/i.test(trimmed);
  }

  parseInput(rawInput: string): ParsedSku | null {
    const url = safeParseUrl(rawInput);
    if (url) {
      if (!/(^|\.)massimodutti\.com$/i.test(url.hostname)) return null;
      const m = url.pathname.match(/\/(?:[a-z0-9-]+-)?l(\d{8})(?:\/|$)/i);
      if (!m) return null;
      const id8 = m[1];
      const slugMatch = url.pathname.match(/\/([a-z0-9-]+)-l\d{8}/i);
      return {
        brandId: 'massimo-dutti',
        canonicalSku: id8,
        lookupCode: formatRefCode(id8),
        slugHint: slugMatch?.[1] || 'p',
        originalInput: rawInput.trim(),
        inputUrl: url.toString(),
      };
    }

    const trimmed = rawInput.trim();
    const lMatch = trimmed.match(/^l(\d{8})$/i);
    if (lMatch) {
      const id8 = lMatch[1];
      return {
        brandId: 'massimo-dutti',
        canonicalSku: id8,
        lookupCode: formatRefCode(id8),
        slugHint: 'p',
        originalInput: trimmed,
      };
    }

    const digits = trimmed.replace(/[^0-9]/g, '');
    if (digits.length === 7) {
      const id8 = `0${digits}`;
      return {
        brandId: 'massimo-dutti',
        canonicalSku: id8,
        lookupCode: formatRefCode(id8),
        slugHint: 'p',
        originalInput: trimmed,
      };
    }
    if (digits.length === 8) {
      return {
        brandId: 'massimo-dutti',
        canonicalSku: digits,
        lookupCode: formatRefCode(digits),
        slugHint: 'p',
        originalInput: trimmed,
      };
    }
    return null;
  }

  buildCountryUrl(
    parsed: ParsedSku,
    countryCode: CountryCode
  ): { url: string; searchUrl: string; urlType: UrlType } {
    const cfg = MD_REGIONS[countryCode];
    const searchUrl = googleSiteSearch(cfg.siteDomain, parsed.lookupCode);
    if (!cfg.pathPrefix) {
      return { url: searchUrl, searchUrl, urlType: 'search' };
    }
    const slug = parsed.slugHint && /^[a-z0-9-]+$/i.test(parsed.slugHint) ? parsed.slugHint : 'p';
    // Live-verified: Massimo Dutti routes purely by `-l{8-digit}` and redirects to the canonical localized slug.
    return {
      url: `https://www.massimodutti.com/${cfg.pathPrefix}/${slug}-l${parsed.canonicalSku}`,
      searchUrl,
      urlType: 'product',
    };
  }

  async resolveLive(parsed: ParsedSku, countries: CountryMeta[]): Promise<BrandLookupResult> {
    const now = new Date();
    const nowIso = now.toISOString();
    const probeLink = this.buildCountryUrl(parsed, 'ES');

    let probeStatus = 403;
    try {
      const res = await politeFetch(probeLink.url, 'text/html');
      probeStatus = res.status;
    } catch {
      probeStatus = 0;
    }

    const map = {} as Record<CountryCode, CountryLiveResult>;
    let blockedCountries = 0;

    for (const c of countries) {
      const link = this.buildCountryUrl(parsed, c.code);
      const isJp = c.code === 'JP';
      const status = isJp
        ? 'unsupported_region'
        : probeStatus === 404
          ? 'not_found'
          : 'upstream_blocked';
      if (status === 'upstream_blocked') blockedCountries++;

      map[c.code] = {
        countryCode: c.code,
        currency: c.currency,
        status,
        price: null,
        originalPrice: null,
        isOnSale: false,
        saleLabel: null,
        inStock: isJp ? false : null,
        vatIncluded: c.code !== 'US',
        productUrl: link.url,
        searchUrl: link.searchUrl,
        urlType: link.urlType,
        checkedAt: nowIso,
        note: isJp
          ? '일본 온라인 스토어 미지원/미입고(HTTP 404 확인)'
          : probeStatus === 403
            ? '마시모두띠 공홈 자동 접근 제한(HTTP 403) — 아래 상세 링크로 직접 확인하세요.'
            : `자동 조회 불가 (HTTP ${probeStatus || 'ERR'}) — 직접 링크로 확인하세요.`,
      };
    }

    return {
      parsed,
      brandId: 'massimo-dutti',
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

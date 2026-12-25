import type { CountryMeta } from '../../pricing-shared';
import { adminDb } from '../firebase-admin';
import { ArketResolver, CosResolver, HmResolver } from './hm-group';
import { MassimoDuttiResolver } from './massimo-dutti';
import { UniqloResolver } from './uniqlo';
import type {
  BrandCapability,
  BrandId,
  BrandLookupResult,
  BrandResolver,
  ParsedSku,
} from './types';

export const BRAND_RESOLVERS: Record<BrandId, BrandResolver> = {
  'massimo-dutti': new MassimoDuttiResolver(),
  cos: new CosResolver(),
  arket: new ArketResolver(),
  uniqlo: new UniqloResolver(),
  hm: new HmResolver(),
};

const LIVE_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour cache for live API responses
const BLOCKED_CACHE_TTL_MS = 15 * 60 * 1000; // 15 min cache for 403 probes so we stay polite

export function getAllBrandCapabilities(): BrandCapability[] {
  return Object.values(BRAND_RESOLVERS).map((r) => r.capability);
}

export function detectAndParseSku(
  rawInput: string,
  preferredBrandId?: string
): { parsed: ParsedSku; resolver: BrandResolver } | null {
  const input = rawInput.trim();
  if (!input) return null;

  if (preferredBrandId && preferredBrandId in BRAND_RESOLVERS) {
    const resolver = BRAND_RESOLVERS[preferredBrandId as BrandId];
    const parsed = resolver.parseInput(input);
    if (parsed) return { parsed, resolver };
  }

  // First pass: URL domain or unambiguous format match
  for (const resolver of Object.values(BRAND_RESOLVERS)) {
    if (resolver.canAutoDetect(input)) {
      const parsed = resolver.parseInput(input);
      if (parsed) return { parsed, resolver };
    }
  }

  // Second pass: generic fallback formats (7-8 digits -> Massimo Dutti, 10 digits -> H&M)
  for (const id of ['massimo-dutti', 'uniqlo', 'hm'] as BrandId[]) {
    const resolver = BRAND_RESOLVERS[id];
    const parsed = resolver.parseInput(input);
    if (parsed) return { parsed, resolver };
  }

  return null;
}

export async function resolveBrandSkuLive(
  brandId: BrandId,
  rawInput: string,
  countries: CountryMeta[],
  options: { forceRefresh?: boolean; skipCacheWrite?: boolean } = {}
): Promise<BrandLookupResult | null> {
  const resolver = BRAND_RESOLVERS[brandId];
  if (!resolver) return null;

  const parsed = resolver.parseInput(rawInput);
  if (!parsed) return null;

  const cacheId = `${brandId}__${parsed.canonicalSku}`;
  const cacheRef = adminDb.collection('livePriceCache').doc(cacheId);
  const nowMs = Date.now();

  if (!options.forceRefresh) {
    try {
      const snap = await cacheRef.get();
      if (snap.exists) {
        const stored = snap.data() as BrandLookupResult;
        const hasTransientError = Object.values(stored.countries || {}).some(
          (entry) => entry && entry.status === 'error'
        );
        const ttl = hasTransientError
          ? 60 * 1000
          : stored.liveCountries > 0
            ? LIVE_CACHE_TTL_MS
            : BLOCKED_CACHE_TTL_MS;
        if (nowMs - (stored.fetchedAtMs || 0) < ttl) {
          // Keep any richer slug/pathHint from current input while returning cached prices
          const countriesMerged = { ...stored.countries };
          for (const c of countries) {
            const cachedEntry = countriesMerged[c.code];
            if (!cachedEntry) continue;
            if (cachedEntry.urlType === 'search' && (parsed.slugHint || parsed.pathHint || parsed.inputUrl)) {
              const upgraded = resolver.buildCountryUrl(parsed, c.code);
              if (upgraded.urlType === 'product') {
                countriesMerged[c.code] = {
                  ...cachedEntry,
                  productUrl: upgraded.url,
                  urlType: upgraded.urlType,
                };
              }
            }
          }
          return {
            ...stored,
            parsed,
            countries: countriesMerged,
            cacheHit: true,
          };
        }
      }
    } catch (err) {
      console.warn('livePriceCache read failed:', err);
    }
  }

  const fresh = await resolver.resolveLive(parsed, countries);

  if (!options.skipCacheWrite) {
    const cleanPayload = JSON.parse(
      JSON.stringify({
        ...fresh,
        parsed: {
          brandId: parsed.brandId,
          canonicalSku: parsed.canonicalSku,
          lookupCode: parsed.lookupCode,
          originalInput: parsed.originalInput,
        },
      })
    );
    await cacheRef
      .set(cleanPayload, { merge: true })
      .catch((err) => console.warn('livePriceCache write failed:', err));
  }

  return fresh;
}

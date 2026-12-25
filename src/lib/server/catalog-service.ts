import seedProductsData from '../../../data/products.json';
import seedPricesData from '../../../data/prices.json';
import seedFxData from '../../../data/exchange_rates.json';
import { adminDb } from './firebase-admin';
import {
  BRAND_RESOLVERS,
  resolveBrandSkuLive,
  type BrandId,
} from './brand-resolvers';
import {
  computeComparison,
  type Brand,
  type Category,
  type CountryCode,
  type CountryMeta,
  type CurrencyCode,
  type ExchangeRateState,
  type Product,
  type ProductComparison,
  type RawPriceEntry,
} from '../pricing-shared';

const FX_TTL_MS = 60 * 60 * 1000; // 1 hour live FX cache
const FX_FORCE_COOLDOWN_MS = 60 * 1000; // 60s force-refresh guard
const CATALOG_CACHE_TTL_MS = 60 * 1000; // 60s in-memory catalog cache

export interface PriceHistoryRecord {
  id: string;
  sku: string;
  countryCode: CountryCode;
  price: number;
  originalPrice: number;
  currency: CurrencyCode;
  isOnSale: boolean;
  saleLabel: string | null;
  recordedAt: string;
  source: string;
}

export interface LiveSnapshot {
  categories: Category[];
  brands: Brand[];
  countries: CountryMeta[];
  products: Product[];
  pricesBySku: Record<string, Record<CountryCode, RawPriceEntry>>;
  fx: ExchangeRateState;
  comparisons: ProductComparison[];
  catalogUpdatedAt: string;
  hasLiveSeededDb: boolean;
}

let seedPromise: Promise<void> | null = null;
let cachedCatalog: {
  loadedAtMs: number;
  products: Product[];
  pricesBySku: Record<string, Record<CountryCode, RawPriceEntry>>;
  catalogUpdatedAt: string;
} | null = null;
let cachedFx: ExchangeRateState | null = null;

function formatKstIso(date: Date): string {
  const kstMs = date.getTime() + 9 * 60 * 60 * 1000;
  return new Date(kstMs).toISOString().replace('Z', '+09:00');
}

function getFallbackFxState(): ExchangeRateState {
  return {
    baseCurrency: 'KRW',
    updatedAt: seedFxData.updatedAt,
    updatedAtUtc: seedFxData.updatedAtUtc,
    fetchedAtMs: 0,
    source: 'cached-reference',
    isLive: false,
    ratesToKrw: seedFxData.ratesToKrw as Record<CurrencyCode, number>,
    dutyFreeRules: seedFxData.dutyFreeRules,
  };
}

const CATALOG_SCHEMA_VERSION = '4.1.0';

async function ensureDatabaseSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const metaRef = adminDb.collection('systemConfig').doc('catalogMeta');
    const metaSnap = await metaRef.get();
    const isInitialSeed = !metaSnap.exists || metaSnap.data()?.seeded !== true;
    if (!isInitialSeed && metaSnap.data()?.schemaVersion === CATALOG_SCHEMA_VERSION) {
      return;
    }

    const nowUtc = new Date().toISOString();
    const nowKst = formatKstIso(new Date());

    const products = seedProductsData.products as Product[];
    const items = seedPricesData.items as Record<string, Record<CountryCode, RawPriceEntry>>;
    const validSkuSet = new Set(products.map((p) => p.sku));

    // Delete stale SKU docs from older catalog versions (preserves savedItems, trackRequests, FX, priceHistory)
    const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
    if (!isInitialSeed) {
      const [existingProdSnap, existingPriceSnap] = await Promise.all([
        adminDb.collection('catalogProducts').select().get(),
        adminDb.collection('catalogPrices').select().get(),
      ]);
      for (const doc of existingProdSnap.docs) {
        if (!validSkuSet.has(doc.id)) {
          ops.push((b) => b.delete(doc.ref));
        }
      }
      for (const doc of existingPriceSnap.docs) {
        if (!validSkuSet.has(doc.id)) {
          ops.push((b) => b.delete(doc.ref));
        }
      }
    }

    for (const product of products) {
      ops.push((b) => b.set(adminDb.collection('catalogProducts').doc(product.sku), product));
    }
    for (const [sku, countryMap] of Object.entries(items)) {
      ops.push((b) =>
        b.set(adminDb.collection('catalogPrices').doc(sku), {
          sku,
          updatedAt: nowKst,
          updatedAtUtc: nowUtc,
          countries: countryMap,
        })
      );
    }
    ops.push((b) =>
      b.set(
        metaRef,
        {
          seeded: true,
          schemaVersion: CATALOG_SCHEMA_VERSION,
          updatedAt: nowKst,
          source: isInitialSeed ? 'initial-catalog-seed' : 'verified-url-catalog-migration',
          productCount: products.length,
        },
        { merge: true }
      )
    );

    // Commit in chunks <= 400 ops
    for (let i = 0; i < ops.length; i += 400) {
      const batch = adminDb.batch();
      for (const apply of ops.slice(i, i + 400)) {
        apply(batch);
      }
      await batch.commit();
    }

    // Seed initial history snapshots only on first-time DB initialization to minimize free-tier writes
    if (isInitialSeed) {
      const histBatch = adminDb.batch();
      let count = 0;
      for (const [sku, countryMap] of Object.entries(items)) {
        for (const [cc, entry] of Object.entries(countryMap)) {
          if (count >= 100) break;
          if (cc === 'KR' || entry.isOnSale) {
            const id = `${sku}_${cc}_init`;
            histBatch.set(adminDb.collection('priceHistory').doc(id), {
              sku,
              countryCode: cc,
              price: entry.price,
              originalPrice: entry.originalPrice ?? entry.price,
              currency: entry.currency,
              isOnSale: Boolean(entry.isOnSale),
              saleLabel: entry.saleLabel ?? null,
              recordedAt: nowUtc,
              source: 'initial-snapshot',
            });
            count++;
          }
        }
      }
      if (count > 0) await histBatch.commit();
    }

    cachedCatalog = null;
  })().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

async function fetchFrankfurterRates(
  fallbackRates: Record<CurrencyCode, number>
): Promise<Record<CurrencyCode, number>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      'https://api.frankfurter.app/latest?from=KRW&to=USD,JPY,GBP,EUR',
      {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      }
    );
    if (!res.ok) throw new Error(`FX API HTTP ${res.status}`);
    const payload = (await res.json()) as { rates?: Record<string, number> };
    const foreignPerKrw = payload.rates || {};
    const next: Record<CurrencyCode, number> = { KRW: 1.0, USD: 0, JPY: 0, GBP: 0, EUR: 0 };
    for (const code of ['USD', 'JPY', 'GBP', 'EUR'] as CurrencyCode[]) {
      const unit = foreignPerKrw[code];
      next[code] =
        typeof unit === 'number' && unit > 0
          ? Number((1 / unit).toFixed(2))
          : fallbackRates[code];
    }
    return next;
  } finally {
    clearTimeout(timer);
  }
}

export async function getLiveExchangeRates(forceRefresh = false): Promise<ExchangeRateState> {
  const nowMs = Date.now();
  if (
    !forceRefresh &&
    cachedFx &&
    nowMs - cachedFx.fetchedAtMs < FX_TTL_MS
  ) {
    return cachedFx;
  }

  const fxRef = adminDb.collection('systemConfig').doc('exchangeRates');
  let stored: ExchangeRateState | null = null;
  try {
    const snap = await fxRef.get();
    if (snap.exists) {
      stored = snap.data() as ExchangeRateState;
      const ageMs = nowMs - (stored.fetchedAtMs || 0);
      if (!forceRefresh && ageMs < FX_TTL_MS) {
        cachedFx = stored;
        return stored;
      }
      if (forceRefresh && ageMs < FX_FORCE_COOLDOWN_MS) {
        cachedFx = stored;
        return stored;
      }
    }
  } catch (err) {
    console.warn('Firestore FX read failed:', err);
  }

  const fallback = stored ?? getFallbackFxState();
  try {
    const liveRates = await fetchFrankfurterRates(fallback.ratesToKrw);
    const now = new Date();
    const fresh: ExchangeRateState = {
      baseCurrency: 'KRW',
      updatedAt: formatKstIso(now),
      updatedAtUtc: now.toISOString(),
      fetchedAtMs: nowMs,
      source: 'Frankfurter ECB Live FX',
      isLive: true,
      ratesToKrw: liveRates,
      dutyFreeRules: seedFxData.dutyFreeRules,
    };
    await fxRef.set(fresh).catch((e) => console.warn('Firestore FX write failed:', e));
    cachedFx = fresh;
    return fresh;
  } catch (err) {
    console.warn('Live FX fetch failed, preserving cached rates:', err);
    cachedFx = fallback;
    return fallback;
  }
}

export async function getLiveCatalogSnapshot(): Promise<LiveSnapshot> {
  const categories = seedProductsData.categories as Category[];
  const brands = seedProductsData.brands as Brand[];
  const countries = seedPricesData.countries as CountryMeta[];

  const fx = await getLiveExchangeRates(false);

  let products: Product[];
  let pricesBySku: Record<string, Record<CountryCode, RawPriceEntry>>;
  let catalogUpdatedAt: string;
  let hasLiveSeededDb = true;

  const nowMs = Date.now();
  if (cachedCatalog && nowMs - cachedCatalog.loadedAtMs < CATALOG_CACHE_TTL_MS) {
    products = cachedCatalog.products;
    pricesBySku = cachedCatalog.pricesBySku;
    catalogUpdatedAt = cachedCatalog.catalogUpdatedAt;
  } else {
    try {
      await ensureDatabaseSeeded();
      const [prodSnap, priceSnap, metaSnap] = await Promise.all([
        adminDb.collection('catalogProducts').get(),
        adminDb.collection('catalogPrices').get(),
        adminDb.collection('systemConfig').doc('catalogMeta').get(),
      ]);

      if (prodSnap.empty || priceSnap.empty) {
        throw new Error('Catalog collections empty after seed attempt');
      }

      products = prodSnap.docs.map((d) => d.data() as Product);
      pricesBySku = {};
      for (const d of priceSnap.docs) {
        const data = d.data() as {
          sku: string;
          countries: Record<CountryCode, RawPriceEntry>;
        };
        pricesBySku[data.sku] = data.countries;
      }
      catalogUpdatedAt =
        (metaSnap.data()?.updatedAt as string | undefined) || fx.updatedAt;

      cachedCatalog = {
        loadedAtMs: nowMs,
        products,
        pricesBySku,
        catalogUpdatedAt,
      };
    } catch (err) {
      console.warn('Falling back to bundled catalog seed:', err);
      hasLiveSeededDb = false;
      products = seedProductsData.products as Product[];
      pricesBySku = seedPricesData.items as Record<string, Record<CountryCode, RawPriceEntry>>;
      catalogUpdatedAt = seedPricesData.updatedAt;
    }
  }

  const brandMap = new Map<string, Brand>(brands.map((b) => [b.id, b]));
  const comparisons: ProductComparison[] = [];

  for (const product of products) {
    const brand = brandMap.get(product.brandId);
    const skuEntries = pricesBySku[product.sku];
    if (!brand || !skuEntries) continue;
    comparisons.push(
      computeComparison(
        product,
        brand,
        skuEntries,
        countries,
        fx,
        fx.isLive ? fx.updatedAt : catalogUpdatedAt
      )
    );
  }

  comparisons.sort((a, b) => {
    if (a.hasAnySale !== b.hasAnySale) return a.hasAnySale ? -1 : 1;
    return b.lowestCountry.discountPercent - a.lowestCountry.discountPercent;
  });

  return {
    categories,
    brands,
    countries,
    products,
    pricesBySku,
    fx,
    comparisons,
    catalogUpdatedAt: fx.isLive ? fx.updatedAt : catalogUpdatedAt,
    hasLiveSeededDb,
  };
}

export async function getProductHistory(sku: string): Promise<PriceHistoryRecord[]> {
  try {
    await ensureDatabaseSeeded();
    const snap = await adminDb
      .collection('priceHistory')
      .where('sku', '==', sku)
      .limit(30)
      .get();
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PriceHistoryRecord, 'id'>) }))
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  } catch (err) {
    console.warn('Failed to load price history:', err);
    return [];
  }
}

export interface UpdateSkuPriceInput {
  sku: string;
  countryCode: CountryCode;
  price: number;
  originalPrice?: number;
  saleLabel?: string | null;
  url?: string;
  urlType?: 'product' | 'search';
  inStock?: boolean;
  updatedBy: string;
}

export async function updateSkuPrice(input: UpdateSkuPriceInput): Promise<void> {
  await ensureDatabaseSeeded();
  const priceRef = adminDb.collection('catalogPrices').doc(input.sku);
  const snap = await priceRef.get();
  if (!snap.exists) {
    throw new Error(`SKU not found: ${input.sku}`);
  }
  const data = snap.data() as {
    sku: string;
    countries: Record<CountryCode, RawPriceEntry>;
  };
  const current = data.countries[input.countryCode];
  if (!current) {
    throw new Error(`Country not found: ${input.countryCode}`);
  }

  const now = new Date();
  const nowUtc = now.toISOString();
  const nowKst = formatKstIso(now);

  const origPrice =
    typeof input.originalPrice === 'number' && input.originalPrice >= input.price
      ? input.originalPrice
      : Math.max(current.originalPrice ?? input.price, input.price);
  const isOnSale = input.price < origPrice;

  const updatedEntry: RawPriceEntry = {
    ...current,
    price: input.price,
    originalPrice: origPrice,
    isOnSale,
    saleLabel: isOnSale ? input.saleLabel || current.saleLabel || 'SALE' : null,
    url: input.url && input.url.startsWith('https://') ? input.url : current.url,
    urlType: input.urlType ?? current.urlType,
    inStock: typeof input.inStock === 'boolean' ? input.inStock : current.inStock,
    checkedAt: nowUtc,
  };

  data.countries[input.countryCode] = updatedEntry;

  const batch = adminDb.batch();
  batch.set(priceRef, {
    sku: input.sku,
    updatedAt: nowKst,
    updatedAtUtc: nowUtc,
    countries: data.countries,
  });
  batch.set(
    adminDb.collection('priceHistory').doc(`${input.sku}_${input.countryCode}_${now.getTime()}`),
    {
      sku: input.sku,
      countryCode: input.countryCode,
      price: updatedEntry.price,
      originalPrice: updatedEntry.originalPrice,
      currency: updatedEntry.currency,
      isOnSale: updatedEntry.isOnSale,
      saleLabel: updatedEntry.saleLabel,
      recordedAt: nowUtc,
      source: `manual:${input.updatedBy}`,
    }
  );
  batch.set(
    adminDb.collection('systemConfig').doc('catalogMeta'),
    { updatedAt: nowKst, source: 'live-price-update' },
    { merge: true }
  );

  // Also clear brand-level live cache so manual overrides are immediately visible
  const prodSnap = await adminDb.collection('catalogProducts').doc(input.sku).get();
  if (prodSnap.exists) {
    const prodData = prodSnap.data() as Partial<Product>;
    const brandId = prodData.brandId as BrandId | undefined;
    const resolver = brandId ? BRAND_RESOLVERS[brandId] : undefined;
    const parsed = resolver && prodData.lookupCode ? resolver.parseInput(prodData.lookupCode) : null;
    if (brandId && parsed) {
      batch.delete(adminDb.collection('livePriceCache').doc(`${brandId}__${parsed.canonicalSku}`));
    }
  }
  await batch.commit();

  // Bust in-memory cache immediately so SSR reflects update on the very next request
  cachedCatalog = null;
}

export async function enrichComparisonWithLive(
  comp: ProductComparison,
  countries: CountryMeta[],
  fx: ExchangeRateState,
  options: { forceRefresh?: boolean } = {}
): Promise<ProductComparison> {
  const brandId = comp.brand.id as BrandId;
  const resolver = BRAND_RESOLVERS[brandId];
  const fallbackStatus = comp.product.priceVerified ? 'manual' : 'sample';

  if (!resolver?.capability.supportsServerLive) {
    return {
      ...comp,
      countryPrices: comp.countryPrices.map((cp) => ({
        ...cp,
        priceStatus: fallbackStatus,
      })),
    };
  }

  const liveResult = await resolveBrandSkuLive(brandId, comp.product.lookupCode, countries, {
    forceRefresh: options.forceRefresh,
  });

  if (!liveResult || liveResult.liveCountries === 0) {
    return {
      ...comp,
      countryPrices: comp.countryPrices.map((cp) => {
        const live = liveResult?.countries[cp.country.code];
        return {
          ...cp,
          priceStatus: fallbackStatus,
          statusNote: live?.note,
        };
      }),
    };
  }

  const rawEntries = {} as Record<CountryCode, RawPriceEntry>;
  for (const cp of comp.countryPrices) {
    const live = liveResult.countries[cp.country.code];
    if (live && live.status === 'live' && live.price !== null) {
      rawEntries[cp.country.code] = {
        price: live.price,
        originalPrice: live.originalPrice ?? live.price,
        isOnSale: live.isOnSale,
        saleLabel: live.saleLabel,
        currency: live.currency,
        url: live.productUrl,
        searchUrl: live.searchUrl,
        urlType: live.urlType,
        inStock: live.inStock !== false,
        vatIncluded: live.vatIncluded,
        checkedAt: live.checkedAt,
      };
    } else {
      rawEntries[cp.country.code] = {
        price: cp.localPrice,
        originalPrice: cp.originalLocalPrice,
        isOnSale: cp.isOnSale,
        saleLabel: cp.saleLabel,
        currency: cp.currency,
        url: cp.url,
        searchUrl: cp.searchUrl,
        urlType: cp.urlType,
        inStock: cp.inStock,
        vatIncluded: cp.vatIncluded,
        checkedAt: cp.checkedAt,
      };
    }
  }

  const nextProduct: Product = {
    ...comp.product,
    priceVerified: true,
    priceVerifiedAt: liveResult.fetchedAt.slice(0, 10),
  };

  const recomputed = computeComparison(
    nextProduct,
    comp.brand,
    rawEntries,
    countries,
    fx,
    liveResult.fetchedAt
  );

  // Preserve promo flags (e.g. UNIQLO Limited-Time Offer when base === promo) and attach per-country status
  const enrichedPrices = recomputed.countryPrices.map((cp) => {
    const live = liveResult.countries[cp.country.code];
    const isLive = Boolean(live && live.status === 'live' && live.price !== null);
    const keepFlagSale = Boolean(isLive && live?.isOnSale && live?.saleLabel && !cp.isOnSale);
    const priceStatus = isLive
      ? liveResult.cacheHit
        ? 'cached'
        : 'live'
      : fallbackStatus === 'manual'
        ? 'manual'
        : live?.status === 'requires_auth'
          ? 'requires_auth'
          : 'sample';
    const statusNote =
      !isLive && live?.note
        ? fallbackStatus === 'sample'
          ? `${live.note} (표시 가격은 참고용 샘플가)`
          : live.note
        : live?.note;

    return {
      ...cp,
      isOnSale: keepFlagSale ? true : cp.isOnSale,
      saleLabel: keepFlagSale ? live?.saleLabel || 'SALE' : cp.saleLabel,
      priceStatus,
      statusNote,
    };
  });

  const lowestCountry =
    enrichedPrices.find((c) => c.isLowest && !c.country.isBaseline) ??
    enrichedPrices.find((c) => c.isLowest) ??
    recomputed.lowestCountry;
  const saleEntries = enrichedPrices
    .filter((c) => c.isOnSale)
    .sort((a, b) => b.salePercent - a.salePercent || a.krwPrice - b.krwPrice);

  return {
    ...recomputed,
    countryPrices: enrichedPrices,
    lowestCountry,
    hasAnySale: saleEntries.length > 0,
    bestSaleCountry: saleEntries[0] ?? null,
    maxSalePercent: saleEntries[0]?.salePercent ?? 0,
  };
}

export function invalidateCatalogCache() {
  cachedCatalog = null;
}

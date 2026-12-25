import type { APIRoute } from 'astro';
import { verifyBearerUser } from '../../lib/server/firebase-admin';
import { getLiveExchangeRates, invalidateCatalogCache } from '../../lib/server/catalog-service';

export const POST: APIRoute = async ({ request }) => {
  const user = await verifyBearerUser(request);
  if (!user) {
    return new Response(
      JSON.stringify({ error: 'Authentication required to refresh live exchange rates.' }),
      { status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  const fx = await getLiveExchangeRates(true);
  invalidateCatalogCache();
  return new Response(
    JSON.stringify({
      ok: true,
      fx: {
        source: fx.source,
        isLive: fx.isLive,
        updatedAt: fx.updatedAt,
        ratesToKrw: fx.ratesToKrw,
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
  );
};

import type { APIRoute } from 'astro';
import { isAdminDecodedToken, verifyBearerUser } from '../../../lib/server/firebase-admin';
import { updateSkuPrice } from '../../../lib/server/catalog-service';
import type { CountryCode } from '../../../lib/pricing-shared';

const ALLOWED_COUNTRIES = new Set<CountryCode>(['KR', 'US', 'JP', 'GB', 'DE', 'ES']);

export const POST: APIRoute = async ({ request }) => {
  const user = await verifyBearerUser(request);
  if (!user) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  if (!isAdminDecodedToken(user)) {
    return new Response(JSON.stringify({ error: 'Admin permission required' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const sku = String(body.sku || '').trim();
  const countryCode = String(body.countryCode || '').trim().toUpperCase() as CountryCode;
  const price = Number(body.price);
  const originalPrice =
    body.originalPrice !== undefined && body.originalPrice !== null && body.originalPrice !== ''
      ? Number(body.originalPrice)
      : undefined;

  if (!sku || !ALLOWED_COUNTRIES.has(countryCode) || !Number.isFinite(price) || price <= 0) {
    return new Response(
      JSON.stringify({ error: 'Valid sku, countryCode, and positive price are required' }),
      { status: 400, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }
  if (originalPrice !== undefined && (!Number.isFinite(originalPrice) || originalPrice < price)) {
    return new Response(
      JSON.stringify({ error: 'originalPrice must be greater than or equal to price' }),
      { status: 400, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  try {
    await updateSkuPrice({
      sku,
      countryCode,
      price,
      originalPrice,
      saleLabel: typeof body.saleLabel === 'string' ? body.saleLabel.slice(0, 40) : null,
      url: typeof body.url === 'string' ? body.url.trim() : undefined,
      urlType: body.urlType === 'product' || body.urlType === 'search' ? body.urlType : undefined,
      inStock: typeof body.inStock === 'boolean' ? body.inStock : undefined,
      updatedBy: user.email || user.uid,
    });
    return new Response(JSON.stringify({ ok: true, sku, countryCode, price }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Update failed' }),
      { status: 404, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }
};

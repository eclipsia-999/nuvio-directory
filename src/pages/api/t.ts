import type { APIRoute } from 'astro';
import { checkCsrfOrigin, getClientIp, noStoreHeaders } from '../../lib/admin-auth';
import { AnalyticsPayloadSchema, extractCountry, isBotUserAgent, recordAnalyticsEvent } from '../../lib/analytics';
import { hasDatabase } from '../../lib/db';
import { knownSlugsSet } from '../../lib/entries-db';

export const prerender = false;

const SLUG_CACHE_MS = 30_000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 120;
let slugCache: { set: Set<string>; expiresAt: number } | undefined;
const ipHits = new Map<string, { count: number; resetAt: number }>();

function allowBeaconIp(ip: string): boolean {
  const now = Date.now();
  if (ipHits.size > 500) {
    for (const [k, v] of ipHits) if (v.resetAt <= now) ipHits.delete(k);
  }
  const cur = ipHits.get(ip);
  if (!cur || cur.resetAt <= now) {
    ipHits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  return ++cur.count <= RATE_LIMIT;
}

async function getCachedSlugs(): Promise<Set<string>> {
  const now = Date.now();
  if (slugCache && slugCache.expiresAt > now) return slugCache.set;
  const set = await knownSlugsSet();
  slugCache = { set, expiresAt: now + SLUG_CACHE_MS };
  return set;
}

export const POST: APIRoute = async ({ request }) => {
  const empty = () => new Response(null, { status: 204, headers: noStoreHeaders() });
  if (!hasDatabase() || isBotUserAgent(request.headers.get('user-agent'))) return empty();
  if (!checkCsrfOrigin(request) || !allowBeaconIp(getClientIp(request))) return empty();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return empty();
  }
  const parsed = AnalyticsPayloadSchema.safeParse(body);
  if (!parsed.success) return empty();
  let slug = '';
  if (parsed.data.slug) {
    try {
      const valid = await getCachedSlugs();
      if (valid.has(parsed.data.slug)) slug = parsed.data.slug;
      else if (parsed.data.event !== 'view') return empty();
    } catch {
      return empty();
    }
  }
  try {
    await recordAnalyticsEvent(parsed.data.event, slug, extractCountry(request.headers));
  } catch {}
  return empty();
};

import { z } from 'zod';
import { ensureSchema } from './db.ts';

const ANALYTICS_EVENTS = ['view', 'detail', 'copy', 'configure'] as const;
export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

const BOT_UA_RE = /bot|crawler|spider|headless|lighthouse|slurp|pingdom|uptime/i;
const COUNTRY_RE = /^[A-Z]{2}$/;

export const AnalyticsPayloadSchema = z.object({
  event: z.enum(ANALYTICS_EVENTS),
  slug: z.string().trim().regex(/^[a-z0-9-]{1,80}$/).optional(),
});

export const isBotUserAgent = (ua: string | null): boolean => Boolean(ua && BOT_UA_RE.test(ua));

export function extractCountry(headers: Headers): string {
  const raw = headers.get('x-vercel-ip-country')?.trim().toUpperCase() ?? '';
  return COUNTRY_RE.test(raw) ? raw : 'XX';
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
export function countryName(code: string): string {
  if (!code || code === 'XX') return 'Unknown';
  try {
    return regionNames.of(code.toUpperCase()) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

export async function recordAnalyticsEvent(event: AnalyticsEvent, slug: string, country: string): Promise<void> {
  const sql = await ensureSchema();
  const day = new Date().toISOString().slice(0, 10);
  await Promise.all([
    sql`
      INSERT INTO analytics_daily (day, event, slug, count)
      VALUES (${day}::date, ${event}, ${slug}, 1)
      ON CONFLICT (day, event, slug) DO UPDATE SET count = analytics_daily.count + 1
    `,
    sql`
      INSERT INTO analytics_country_daily (day, country, event, count)
      VALUES (${day}::date, ${country}, ${event}, 1)
      ON CONFLICT (day, country, event) DO UPDATE SET count = analytics_country_daily.count + 1
    `,
  ]);
}

export interface AnalyticsSummary {
  days: 7 | 30;
  totals: { views: number; details: number; copies: number; configures: number; copyRate: number };
  kindSplit: { plugin: number; addon: number };
  daily: Array<{ day: string; views: number; copies: number }>;
  countries: Array<{ code: string; name: string; views: number; copies: number; share: number }>;
  topEntries: Array<{ slug: string; name: string; kind: string; views: number; copies: number; total: number }>;
}

export async function getAnalyticsSummary(days: 7 | 30 = 7): Promise<AnalyticsSummary> {
  const sql = await ensureSchema();
  const start = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);

  const [evRows, dayRows, countryRows, topRows] = await Promise.all([
    sql`SELECT event, COALESCE(SUM(count), 0)::int AS total FROM analytics_daily WHERE day >= ${start}::date GROUP BY event`,
    sql`SELECT day::text AS day, event, COALESCE(SUM(count), 0)::int AS total FROM analytics_daily WHERE day >= ${start}::date GROUP BY day, event ORDER BY day ASC`,
    sql`SELECT country, event, COALESCE(SUM(count), 0)::int AS total FROM analytics_country_daily WHERE day >= ${start}::date GROUP BY country, event`,
    sql`
      SELECT a.slug, COALESCE(e.name, a.slug) AS name, COALESCE(e.kind, 'plugin') AS kind,
        COALESCE(SUM(CASE WHEN a.event = 'detail' THEN a.count ELSE 0 END), 0)::int AS views,
        COALESCE(SUM(CASE WHEN a.event IN ('copy', 'configure') THEN a.count ELSE 0 END), 0)::int AS copies
      FROM analytics_daily a
      LEFT JOIN entries e ON e.slug = a.slug
      WHERE a.day >= ${start}::date AND a.slug <> ''
      GROUP BY a.slug, e.name, e.kind
      ORDER BY (SUM(a.count)) DESC
      LIMIT 25
    `,
  ]);

  const byEvent = new Map(evRows.map((r) => [String(r.event), Number(r.total)]));
  const views = (byEvent.get('view') ?? 0) + (byEvent.get('detail') ?? 0);
  const details = byEvent.get('detail') ?? 0;
  const copies = byEvent.get('copy') ?? 0;
  const configures = byEvent.get('configure') ?? 0;
  const copyRate = views > 0 ? Math.round(((copies + configures) / views) * 1000) / 10 : 0;

  const dailyMap = new Map<string, { views: number; copies: number }>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    dailyMap.set(d, { views: 0, copies: 0 });
  }
  for (const r of dayRows) {
    const bucket = dailyMap.get(String(r.day).slice(0, 10));
    if (!bucket) continue;
    const ev = String(r.event);
    const n = Number(r.total);
    if (ev === 'view' || ev === 'detail') bucket.views += n;
    else bucket.copies += n;
  }

  const cMap = new Map<string, { code: string; views: number; copies: number }>();
  for (const r of countryRows) {
    const code = String(r.country).trim().toUpperCase() || 'XX';
    const cur = cMap.get(code) ?? { code, views: 0, copies: 0 };
    const n = Number(r.total);
    if (r.event === 'view' || r.event === 'detail') cur.views += n;
    else cur.copies += n;
    cMap.set(code, cur);
  }
  const sortedCountries = [...cMap.values()].sort((a, b) => (b.views + b.copies) - (a.views + a.copies));
  const totalActivity = sortedCountries.reduce((s, c) => s + c.views + c.copies, 0) || 1;
  const top15 = sortedCountries.slice(0, 15).map((c) => ({
    code: c.code, name: countryName(c.code), views: c.views, copies: c.copies,
    share: Math.round(((c.views + c.copies) / totalActivity) * 1000) / 10,
  }));
  const rest = sortedCountries.slice(15);
  if (rest.length > 0) {
    const rv = rest.reduce((s, c) => s + c.views, 0);
    const rc = rest.reduce((s, c) => s + c.copies, 0);
    top15.push({ code: 'OT', name: 'Others', views: rv, copies: rc, share: Math.round(((rv + rc) / totalActivity) * 1000) / 10 });
  }

  let plugin = 0;
  let addon = 0;
  for (const r of topRows) {
    const total = Number(r.views) + Number(r.copies);
    if (r.kind === 'addon') addon += total;
    else plugin += total;
  }

  return {
    days,
    totals: { views, details, copies, configures, copyRate },
    kindSplit: { plugin, addon },
    daily: [...dailyMap.entries()].map(([day, v]) => ({ day, ...v })),
    countries: top15,
    topEntries: topRows.slice(0, 10).map((r) => ({
      slug: String(r.slug), name: String(r.name), kind: String(r.kind),
      views: Number(r.views), copies: Number(r.copies), total: Number(r.views) + Number(r.copies),
    })),
  };
}

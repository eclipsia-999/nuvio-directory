import type { APIRoute } from 'astro';
import { getLanguageBuckets, loadPublicCatalog, sortEntries } from '../lib/catalog';
import { getIndexablePaths } from '../lib/seo';
import { EDGE_CACHE_CONTROL, siteBase } from '../lib/site';

export const prerender = false;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const GET: APIRoute = async ({ site }) => {
  const catalog = await loadPublicCatalog();
  const entries = sortEntries(catalog.entries);
  const urls = getIndexablePaths(entries, getLanguageBuckets(entries), siteBase(site), catalog.updatedAt);
  const body = urls.map((u) => `  <url><loc>${esc(u.loc)}</loc><lastmod>${u.lastmod}</lastmod></url>`).join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'CDN-Cache-Control': EDGE_CACHE_CONTROL,
      'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=600',
    },
  });
};

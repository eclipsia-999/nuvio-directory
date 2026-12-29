import { entryPath, type CatalogEntry, type LanguageBucket } from './catalog.ts';

const ld = (type: string, data: Record<string, unknown>) => ({ '@context': 'https://schema.org', '@type': type, ...data });

export const isIndexableLanguage = (count: number): boolean => count >= 3;

export function buildCanonical(pathname: string, site: string): string {
  const url = new URL(pathname.startsWith('/') ? pathname : `/${pathname}`, site);
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.toString();
}

export function getIndexablePaths(
  entries: CatalogEntry[],
  buckets: LanguageBucket[],
  site: string,
  updatedAt: string,
): Array<{ loc: string; lastmod: string }> {
  const pages = ['/', '/addons/', '/guide/', '/submit/'].map((p) => ({ loc: buildCanonical(p, site), lastmod: updatedAt }));
  const items = entries.map((e) => ({ loc: buildCanonical(entryPath(e), site), lastmod: e.lastVerifiedAt }));
  const langs = buckets
    .filter((b) => isIndexableLanguage(b.entries.length))
    .map((b) => ({
      loc: buildCanonical(`/languages/${b.slug}/`, site),
      lastmod: b.entries.map((e) => e.lastVerifiedAt).sort().at(-1) ?? updatedAt,
    }));
  return [...pages, ...items, ...langs];
}

export const safeJsonLd = (data: Record<string, unknown>): string =>
  JSON.stringify(data).replace(/</g, '\\u003c');

export const websiteJsonLd = (site: string, description: string) =>
  ld('WebSite', { name: 'Nuvio Community Directory', url: buildCanonical('/', site), description });

export const itemListJsonLd = (name: string, entries: CatalogEntry[], site: string) =>
  ld('ItemList', {
    name,
    numberOfItems: entries.length,
    itemListElement: entries.map((e, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: e.name,
      url: buildCanonical(entryPath(e), site),
    })),
  });

export const softwareAppJsonLd = (entry: CatalogEntry, site: string) =>
  ld('SoftwareApplication', {
    name: entry.name,
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'Android, Android TV, iOS, Desktop',
    url: buildCanonical(entryPath(entry), site),
    description: entry.description ?? (entry.kind === 'plugin'
      ? `${entry.name} JS plugin repository for Nuvio.`
      : `${entry.name} HTTP add-on for Nuvio and Stremio.`),
    author: { '@type': 'Person', name: entry.author },
    ...(entry.kind === 'addon' ? { softwareVersion: entry.version } : {}),
    dateModified: entry.lastVerifiedAt,
  });

export const breadcrumbJsonLd = (items: Array<{ name: string; path: string }>, site: string) =>
  ld('BreadcrumbList', {
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: buildCanonical(item.path, site),
    })),
  });

export const howToJsonLd = () =>
  ld('HowTo', {
    name: 'How to install plugins and HTTP add-ons in Nuvio',
    step: [
      ['Copy manifest URL', 'Copy the HTTPS manifest.json URL from any verified directory entry.'],
      ['Open Nuvio settings', 'Open Nuvio and go to Settings, then Add-ons (all platforms) or Plugins (direct builds with JS plugin support).'],
      ['Paste and refresh', 'Paste the manifest URL, save the entry, and refresh to load available scrapers or catalogs.'],
    ].map(([name, text]) => ({ '@type': 'HowToStep', name, text })),
  });

export const faqPageJsonLd = (items: Array<{ question: string; answer: string }>) =>
  ld('FAQPage', {
    mainEntity: items.map((i) => ({
      '@type': 'Question',
      name: i.question,
      acceptedAnswer: { '@type': 'Answer', text: i.answer },
    })),
  });

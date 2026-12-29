import { z } from 'zod';
import catalogRaw from '../../data/catalog.json' with { type: 'json' };
import taxonomyRaw from '../../data/taxonomy.json' with { type: 'json' };
import { languageSlug, presetLanguageRank } from './languages.ts';
import { isSafePublicHttpsUrl } from './url.ts';

const HttpsUrl = z.string().url().refine(isSafePublicHttpsUrl, 'Must be a public https:// URL.');
const ScraperSchema = z.object({
  name: z.string().min(1),
  meta: z.string().min(1).optional(),
  icon: HttpsUrl.optional(),
});
export const VisibilitySchema = z.enum(['live', 'paused', 'held']);

const BaseEntry = z.object({
  slug: z.string().min(1).regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  author: z.string().min(1),
  manifestUrl: HttpsUrl.optional(),
  requiresConfig: z.boolean().optional(),
  configureUrl: HttpsUrl.optional(),
  configNote: z.string().optional(),
  openSource: z.boolean().optional(),
  repoUrl: HttpsUrl.optional(),
  license: z.string().optional(),
  languages: z.array(z.string().min(1)).min(1),
  order: z.number().int().min(0).default(100),
  status: z.enum(['verified', 'stale', 'offline']),
  description: z.string().optional(),
  tags: z.array(z.string().min(1)).optional(),
  iconUrl: HttpsUrl.optional(),
  lastVerifiedAt: z.string().datetime(),
  lastProviderCommitAt: z.string().datetime().optional(),
  isStale: z.boolean().optional(),
  isObfuscated: z.boolean().optional(),
});

const PluginEntrySchema = BaseEntry.extend({ kind: z.literal('plugin'), scrapers: z.array(ScraperSchema) });
const AddonEntrySchema = BaseEntry.extend({
  kind: z.literal('addon'), addonId: z.string().min(1), version: z.string().min(1),
  types: z.array(z.string().min(1)), resources: z.array(z.string().min(1)), websiteUrl: HttpsUrl.optional(),
});

const CatalogEntrySchema = z.discriminatedUnion('kind', [PluginEntrySchema, AddonEntrySchema]).superRefine((e, ctx) => {
  if (e.requiresConfig && !e.configureUrl) ctx.addIssue({ code: 'custom', path: ['configureUrl'], message: 'Required when requiresConfig is true' });
  else if (!e.requiresConfig && !e.manifestUrl) ctx.addIssue({ code: 'custom', path: ['manifestUrl'], message: 'Required when requiresConfig is false' });
});

const CatalogSchema = z.object({
  updatedAt: z.string().datetime(),
  entries: z.array(CatalogEntrySchema),
});

const TaxonomySchema = z.object({
  languages: z.array(z.object({ slug: z.string().min(1), label: z.string().min(1), aliases: z.array(z.string().min(1)) })),
});

export type Visibility = z.infer<typeof VisibilitySchema>;
export type Scraper = z.infer<typeof ScraperSchema>;
export type PluginEntry = z.infer<typeof PluginEntrySchema>;
export type AddonEntry = z.infer<typeof AddonEntrySchema>;
export type CatalogEntry = PluginEntry | AddonEntry;
export type AdminEntry = CatalogEntry & {
  visibility: Visibility;
  adminNote?: string;
  notes?: string;
  contentTypes: string[];
  accessModel: string[];
  createdAt?: string;
  updatedAt?: string;
};
export type Catalog = z.infer<typeof CatalogSchema>;
export type Taxonomy = z.infer<typeof TaxonomySchema>;
export interface LanguageRef { slug: string; label: string; }
export interface LanguageBucket extends LanguageRef { entries: CatalogEntry[]; }

const STATUS_META = {
  verified: { rank: 0, label: 'Verified', dot: 'bg-[var(--status-ok)]', text: 'text-[var(--status-ok)]' },
  stale: { rank: 1, label: 'Stale', dot: 'bg-[var(--status-warn)]', text: 'text-[var(--status-warn)]' },
  offline: { rank: 2, label: 'Offline', dot: 'bg-[var(--status-off)]', text: 'text-[var(--status-off)]' },
} as const;

let cachedTaxonomy: Taxonomy | undefined;
let cachedCatalog: Catalog | undefined;

export const getTaxonomy = (): Taxonomy => (cachedTaxonomy ??= TaxonomySchema.parse(taxonomyRaw));
export const statusRank = (status: CatalogEntry['status']): number => STATUS_META[status].rank;
export const entryStatusMeta = (status: CatalogEntry['status']) => STATUS_META[status];
export const entryPath = (e: Pick<CatalogEntry, 'kind' | 'slug'>): string => `/${e.kind === 'plugin' ? 'plugins' : 'addons'}/${e.slug}/`;
export const entryInitials = (name: string): string => name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';
export const entrySummary = (e: CatalogEntry): string =>
  e.description ?? e.configNote ?? (e.kind === 'plugin' ? 'JS plugin pack for direct Nuvio builds.' : 'HTTP add-on that runs on all Nuvio builds.');
export const clampMetaDescription = (text: string, max = 158): string =>
  text.length > max ? `${text.slice(0, max - 3).replace(/\s+\S*$/, '')}…` : text;

const isLiveEntry = (e: CatalogEntry | AdminEntry): boolean => !('visibility' in e) || (e.visibility ?? 'live') === 'live';

export function stripAdminFields(entry: CatalogEntry | AdminEntry): CatalogEntry {
  const { visibility: _v, adminNote: _a, notes: _n, contentTypes: _c, accessModel: _m, createdAt: _ca, updatedAt: _ua, ...pub } = entry as AdminEntry;
  return pub as CatalogEntry;
}

export function filterLiveEntries(entries: Array<CatalogEntry | AdminEntry>): CatalogEntry[] {
  return sortEntries(entries.filter(isLiveEntry).map(stripAdminFields));
}

export function resolveLanguage(raw: string, taxonomy: Taxonomy = getTaxonomy()): LanguageRef {
  const key = raw.trim().replace(/\s+/g, ' ').toLowerCase();
  const hit = taxonomy.languages.find((l) => l.slug === key || l.label.toLowerCase() === key || l.aliases.some((a) => a.toLowerCase() === key));
  return hit ? { slug: hit.slug, label: hit.label } : { slug: languageSlug(raw), label: raw.trim().replace(/\s+/g, ' ') };
}

export function resolveLanguages(raws: string[], taxonomy: Taxonomy = getTaxonomy()): LanguageRef[] {
  return [...new Map(raws.filter((r) => r.trim()).map((r) => resolveLanguage(r, taxonomy)).map((ref) => [ref.slug, ref])).values()];
}

export function validateCatalog(raw: unknown, taxonomy: Taxonomy = getTaxonomy()): Catalog {
  const parsed = CatalogSchema.parse(raw);
  const presetSlugs = new Set(taxonomy.languages.map((l) => l.slug));
  return {
    updatedAt: parsed.updatedAt,
    entries: parsed.entries.map((e) => ({
      ...e,
      languages: resolveLanguages(e.languages, taxonomy).map((l) => (presetSlugs.has(l.slug) ? l.slug : l.label)),
    })),
  };
}

export function sortEntries(entries: CatalogEntry[]): CatalogEntry[] {
  return [...entries].sort((a, b) => statusRank(a.status) - statusRank(b.status) || a.order - b.order || a.name.localeCompare(b.name));
}

export const getCatalog = (): Catalog => (cachedCatalog ??= validateCatalog(catalogRaw, getTaxonomy()));
export const getEntries = (): CatalogEntry[] => sortEntries(getCatalog().entries);
export const countTotalScrapers = (entries: CatalogEntry[] = getEntries()): number =>
  entries.reduce((sum, e) => sum + (e.kind === 'plugin' ? e.scrapers.length : 0), 0);

export async function loadPublicCatalog(): Promise<Catalog> {
  if (!process.env.DATABASE_URL?.trim()) return getCatalog();
  const { getPublicCatalogFromDb } = await import('./entries-db.ts');
  return getPublicCatalogFromDb();
}

export async function loadPublicEntries(): Promise<CatalogEntry[]> {
  return sortEntries((await loadPublicCatalog()).entries);
}

export function getLanguageBuckets(entries: CatalogEntry[] = getEntries()): LanguageBucket[] {
  const taxonomy = getTaxonomy();
  const buckets = new Map<string, LanguageBucket>();
  for (const entry of entries) {
    for (const ref of resolveLanguages(entry.languages, taxonomy)) {
      const b = buckets.get(ref.slug);
      if (b) b.entries.push(entry);
      else buckets.set(ref.slug, { ...ref, entries: [entry] });
    }
  }
  return [...buckets.values()].sort(
    (a, b) => presetLanguageRank(a.slug) - presetLanguageRank(b.slug) || a.label.localeCompare(b.label),
  );
}

export function getRelatedEntries(target: CatalogEntry, limit = 3, pool: CatalogEntry[] = getEntries()): CatalogEntry[] {
  const langs = new Set(target.languages);
  return pool
    .filter((e) => e.kind !== target.kind || e.slug !== target.slug)
    .map((entry) => ({ entry, overlap: entry.languages.filter((l) => langs.has(l)).length }))
    .filter((x) => x.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap || statusRank(a.entry.status) - statusRank(b.entry.status) || a.entry.order - b.entry.order)
    .slice(0, limit)
    .map((x) => x.entry);
}

import { z } from 'zod';
import type { Scraper } from './catalog.ts';

const BLOCKED_ICON_HOSTS = ['via.placeholder.com', 'placehold.co', 'placeholder.com'];

function sanitizeIconUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return undefined;
    if (BLOCKED_ICON_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

function dedupe(values: string[]): string[] {
  const seen = new Set<string>();
  return values.map((v) => v.trim()).filter((v) => v && !seen.has(v.toLowerCase()) && Boolean(seen.add(v.toLowerCase())));
}

const RawScraper = z.object({
  name: z.string().min(1),
  icon: z.string().optional(),
  logo: z.string().optional(),
  enabled: z.boolean().optional(),
});

const PluginManifest = z.object({
  name: z.string().optional(),
  version: z.string().optional(),
  description: z.string().optional(),
  scrapers: z.array(RawScraper),
});

export interface ParsedPluginManifest {
  name?: string;
  version?: string;
  description?: string;
  scrapers: Scraper[];
}

export function parsePluginManifest(raw: unknown): ParsedPluginManifest {
  const data = Array.isArray(raw) ? { scrapers: z.array(RawScraper).parse(raw) } : PluginManifest.parse(raw);
  const seen = new Set<string>();
  const scrapers: Scraper[] = [];
  for (const item of data.scrapers) {
    const name = item.name.trim();
    const key = name.toLowerCase();
    if (item.enabled === false || !name || seen.has(key)) continue;
    seen.add(key);
    const icon = sanitizeIconUrl(item.icon ?? item.logo);
    scrapers.push(icon ? { name, icon } : { name });
  }
  return {
    name: data.name?.trim() || undefined,
    version: data.version?.trim() || undefined,
    description: data.description?.trim() || undefined,
    scrapers,
  };
}

const AddonManifest = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  description: z.string().optional(),
  types: z.array(z.string().min(1)).default([]),
  resources: z.array(z.union([z.string().min(1), z.object({ name: z.string().min(1) })])).default([]),
});

export interface ParsedAddonManifest {
  addonId: string;
  name: string;
  version: string;
  description?: string;
  types: string[];
  resources: string[];
}

export function parseAddonManifest(raw: unknown): ParsedAddonManifest {
  const data = AddonManifest.parse(raw);
  return {
    addonId: data.id.trim(),
    name: data.name.trim(),
    version: data.version.trim(),
    description: data.description?.replace(/\s+/g, ' ').trim() || undefined,
    types: dedupe(data.types),
    resources: dedupe(data.resources.map((r) => (typeof r === 'string' ? r : r.name))),
  };
}

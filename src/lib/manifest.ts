import { z } from 'zod';
import type { Scraper } from './catalog.ts';

const BLOCKED_ICON_HOSTS = ['via.placeholder.com', 'placehold.co', 'placeholder.com'];

function sanitizeIconUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const normalized = raw.trim().replace(/(%size%|\{size\}|%7bsize%7d)/gi, '64');
    const u = new URL(normalized);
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
  description: z.string().optional(),
  filename: z.string().optional(),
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

const GENERIC_TAG_RE = /^(bdix|ftp|http|https|direct|hls|mp4|mkv|m3u8|1080p|2160p|720p|4k|sd|hd|uhd)$/i;
const PLACEHOLDER_NAME_RE = /^(?:scraper|provider|source|plugin)\s*#?\d*$/i;
const NAME_PREFIX_RE = /^name\s*:\s*(.+)$/i;

export function extractScraperDisplayName(rawName: string, description?: string): string {
  const trimmed = rawName.trim();
  const prefixed = trimmed.match(NAME_PREFIX_RE);
  if (prefixed?.[1]?.trim()) return prefixed[1].trim().replace(/\.+$/, '');
  const isCodename = /\.$/.test(trimmed) && !/\bftp\b/i.test(trimmed);
  const isPlaceholder = PLACEHOLDER_NAME_RE.test(trimmed);
  if ((isCodename || isPlaceholder) && description?.trim()) {
    const desc = description.trim();
    const firstSeg = desc.split(/\s*[•·|]\s*/)[0]?.trim() ?? '';
    if (firstSeg.length >= 2 && firstSeg.length <= 40 && !GENERIC_TAG_RE.test(firstSeg)) {
      if (/[•·|]/.test(desc) || isPlaceholder) return firstSeg;
    }
  }
  return trimmed.replace(/\.+$/, '');
}

function escapeRe(v: string): string {
  return v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripNamePrefix(text: string, displayName: string): string {
  const re = new RegExp(`^${escapeRe(displayName)}\\s*(?:[-—–:]\\s*|\\s+)?`, 'i');
  const stripped = text.replace(re, '').trim();
  return stripped || '';
}

export function extractScraperMeta(rawName: string, displayName: string, description?: string): string | undefined {
  if (!description?.trim()) return undefined;
  const cleaned = description.replace(/\s+/g, ' ').trim();
  const hasSep = /[•·|]/.test(cleaned);
  if (hasSep) {
    const parts = cleaned.split(/\s*[•·|]\s*/).map((p) => p.replace(/\.+$/, '').trim()).filter(Boolean);
    if (parts.length === 0) return undefined;
    const isCodenameFirst = parts[0]!.length <= 40 && /\.$/.test(rawName.trim()) && !/\bftp\b/i.test(rawName) && parts.length > 1;
    let rest = isCodenameFirst || parts[0]!.toLowerCase() === displayName.toLowerCase()
      ? parts.slice(1)
      : [stripNamePrefix(parts[0]!, displayName), ...parts.slice(1)];
    rest = rest.filter((p) => p.length > 0 && p.length <= 28 && !/:/.test(p));
    if (rest.length === 0) return undefined;
    const picked: string[] = [];
    for (const seg of rest) {
      const candidate = [...picked, seg].join(' · ');
      if (candidate.length > 42) break;
      picked.push(seg);
      if (picked.length >= 2) break;
    }
    return picked.length > 0 ? picked.join(' · ') : undefined;
  }
  const single = cleaned.replace(/\.+$/, '').trim();
  const withoutName = stripNamePrefix(single, displayName);
  if (!withoutName || withoutName.length > 32) return undefined;
  if (/[.!?]\s/.test(withoutName) || /—/.test(withoutName)) return undefined;
  return withoutName.charAt(0).toUpperCase() + withoutName.slice(1);
}

export interface ParsedPluginManifest {
  name?: string;
  version?: string;
  description?: string;
  scrapers: Scraper[];
  providerJsUrls?: string[];
}

export function parsePluginManifest(raw: unknown): ParsedPluginManifest {
  const data = Array.isArray(raw) ? { scrapers: z.array(RawScraper).parse(raw) } : PluginManifest.parse(raw);
  const seen = new Set<string>();
  const scrapers: Scraper[] = [];
  const providerJsUrls: string[] = [];
  for (const item of data.scrapers) {
    const name = extractScraperDisplayName(item.name, item.description);
    const key = name.toLowerCase();
    if (item.enabled === false || !name || seen.has(key)) continue;
    seen.add(key);
    const icon = sanitizeIconUrl(item.icon ?? item.logo);
    const meta = extractScraperMeta(item.name, name, item.description);
    scrapers.push({
      name,
      ...(meta ? { meta } : {}),
      ...(icon ? { icon } : {}),
    });
    if (item.filename?.trim() && providerJsUrls.length < 6) providerJsUrls.push(item.filename.trim());
  }
  return {
    name: data.name?.trim() || undefined,
    version: data.version?.trim() || undefined,
    description: data.description?.trim() || undefined,
    scrapers,
    ...(providerJsUrls.length > 0 ? { providerJsUrls } : {}),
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

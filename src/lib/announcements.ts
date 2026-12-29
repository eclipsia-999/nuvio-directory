import { z } from 'zod';
import { ensureSchema, hasDatabase } from './db.ts';
import { SITE } from './site.ts';
import { isSafePublicHttpsUrl } from './url.ts';

const SafeHttpsSchema = z.string().trim().max(500).refine(isSafePublicHttpsUrl, 'Must be a public https:// URL.');

export const AnnouncementSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  message: z.string().trim().min(3).max(240),
  tone: z.enum(['info', 'update', 'warning']).default('info'),
  linkLabel: z.string().trim().max(40).optional(),
  linkUrl: z.union([z.literal(''), SafeHttpsSchema]).optional(),
  active: z.boolean().default(false),
  dismissible: z.boolean().default(true),
});

export const SiteSettingsSchema = z.object({
  submissions_open: z.boolean(),
  discord_url: SafeHttpsSchema,
  play_store_url: SafeHttpsSchema,
  github_releases_url: SafeHttpsSchema,
  github_tv_releases_url: SafeHttpsSchema,
  website_url: SafeHttpsSchema,
});

export interface AnnouncementRow {
  id: number;
  message: string;
  tone: 'info' | 'update' | 'warning';
  linkLabel?: string;
  linkUrl?: string;
  active: boolean;
  dismissible: boolean;
  updatedAt: string;
}

export type SiteSettings = z.infer<typeof SiteSettingsSchema>;

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  submissions_open: true,
  discord_url: SITE.discordUrl,
  play_store_url: SITE.playStoreUrl,
  github_releases_url: SITE.githubMobileReleasesUrl,
  github_tv_releases_url: SITE.githubTvReleasesUrl,
  website_url: SITE.websiteUrl,
};

const mapRow = (r: Record<string, unknown>): AnnouncementRow => ({
  id: Number(r.id),
  message: String(r.message),
  tone: r.tone === 'update' ? 'update' : r.tone === 'warning' ? 'warning' : 'info',
  linkLabel: r.link_label ? String(r.link_label) : undefined,
  linkUrl: r.link_url ? String(r.link_url) : undefined,
  active: Boolean(r.active),
  dismissible: Boolean(r.dismissible),
  updatedAt: new Date(String(r.updated_at)).toISOString(),
});

export async function listAnnouncements(): Promise<AnnouncementRow[]> {
  if (!hasDatabase()) return [];
  const sql = await ensureSchema();
  return (await sql`SELECT * FROM announcements ORDER BY active DESC, updated_at DESC`).map(mapRow);
}

async function getActiveAnnouncement(): Promise<AnnouncementRow | null> {
  if (!hasDatabase()) return null;
  const sql = await ensureSchema();
  const rows = await sql`SELECT * FROM announcements WHERE active = true ORDER BY updated_at DESC LIMIT 1`;
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function saveAnnouncement(input: z.infer<typeof AnnouncementSchema>): Promise<void> {
  const sql = await ensureSchema();
  const linkUrl = input.linkUrl ? input.linkUrl : null;
  const linkLabel = input.linkLabel ? input.linkLabel : null;
  if (input.id) {
    await sql`UPDATE announcements SET message=${input.message}, tone=${input.tone}, link_label=${linkLabel}, link_url=${linkUrl}, active=${input.active}, dismissible=${input.dismissible}, updated_at=now() WHERE id=${input.id}`;
  } else {
    await sql`INSERT INTO announcements (message, tone, link_label, link_url, active, dismissible) VALUES (${input.message}, ${input.tone}, ${linkLabel}, ${linkUrl}, ${input.active}, ${input.dismissible})`;
  }
}

export async function deleteAnnouncement(id: number): Promise<void> {
  const sql = await ensureSchema();
  await sql`DELETE FROM announcements WHERE id = ${id}`;
}

export async function getSiteSettings(): Promise<SiteSettings> {
  if (!hasDatabase()) return { ...DEFAULT_SITE_SETTINGS };
  const sql = await ensureSchema();
  const rows = await sql`SELECT key, value FROM site_settings`;
  const m = new Map(rows.map((r) => [String(r.key), String(r.value)]));
  return {
    submissions_open: (m.get('submissions_open') ?? 'true') === 'true',
    discord_url: m.get('discord_url') ?? DEFAULT_SITE_SETTINGS.discord_url,
    play_store_url: m.get('play_store_url') ?? DEFAULT_SITE_SETTINGS.play_store_url,
    github_releases_url: m.get('github_releases_url') ?? DEFAULT_SITE_SETTINGS.github_releases_url,
    github_tv_releases_url: m.get('github_tv_releases_url') ?? DEFAULT_SITE_SETTINGS.github_tv_releases_url,
    website_url: m.get('website_url') ?? DEFAULT_SITE_SETTINGS.website_url,
  };
}

export async function saveSiteSettings(s: SiteSettings): Promise<void> {
  const sql = await ensureSchema();
  await Promise.all(Object.entries(s).map(([k, v]) =>
    sql`INSERT INTO site_settings (key, value, updated_at) VALUES (${k}, ${String(v)}, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
  ));
}

export interface PublicChrome { banner: AnnouncementRow | null; settings: SiteSettings; }

export async function loadPublicChrome(): Promise<PublicChrome> {
  if (!hasDatabase()) return { banner: null, settings: { ...DEFAULT_SITE_SETTINGS } };
  try {
    const [banner, settings] = await Promise.all([getActiveAnnouncement(), getSiteSettings()]);
    return { banner, settings };
  } catch {
    return { banner: null, settings: { ...DEFAULT_SITE_SETTINGS } };
  }
}

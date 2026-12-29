import { z } from 'zod';
import { ensureSchema } from './db.ts';
import { normalizeLanguageList, toStoredLanguages } from './languages.ts';
import { validatePublicHttpsUrl } from './url.ts';

export { findSubmissionDuplicates, normalizeMatchUrl, type DuplicateMatch } from './duplicates.ts';

const safeHttps = (label: string, repoOnly = false) => z.string().trim().superRefine((val, ctx) => {
  if (!val) return;
  try {
    validatePublicHttpsUrl(val, { repoOnly });
  } catch (err) {
    ctx.addIssue({ code: 'custom', message: `${label}: ${err instanceof Error ? err.message : 'invalid URL'}` });
  }
});

export const SubmissionInputSchema = z.object({
  mode: z.enum(['new', 'update']).default('new'),
  targetSlug: z.string().trim().max(80).optional().default(''),
  kind: z.enum(['plugin', 'addon']),
  name: z.string().trim().min(1, 'Name required.').max(60),
  author: z.string().trim().min(1, 'Author required.').max(60),
  contactHandle: z.string().trim().min(1, 'Contact required.').max(80),
  description: z.string().trim().min(1, 'Summary required.').max(200),
  notes: z.string().trim().max(1000).optional().default(''),
  languages: z.array(z.string()).superRefine((arr, ctx) => {
    const res = normalizeLanguageList(arr);
    if (!res.ok) ctx.addIssue({ code: 'custom', message: res.error });
  }).transform((arr) => {
    const res = normalizeLanguageList(arr);
    return res.ok ? toStoredLanguages(res.value) : arr;
  }),
  contentTypes: z.array(z.string().trim().min(1)).max(12).optional().default([]),
  accessModel: z.array(z.string().trim().min(1)).max(8).optional().default([]),
  requiresConfig: z.boolean().optional().default(false),
  manifestUrl: safeHttps('Manifest URL').optional().default(''),
  configureUrl: safeHttps('Configuration URL').optional().default(''),
  configNote: z.string().trim().max(140).optional().default(''),
  websiteUrl: safeHttps('Website URL').optional().default(''),
  iconUrl: safeHttps('Icon URL').optional().default(''),
  openSource: z.boolean().optional().default(false),
  repoUrl: safeHttps('Repository URL', true).optional().default(''),
  license: z.string().trim().max(40).optional().default(''),
  rules: z.literal(true, { errorMap: () => ({ message: 'Rules confirmation required.' }) }),
  hp: z.string().optional().default(''),
}).superRefine((v, ctx) => {
  if (v.mode === 'update' && !v.targetSlug) {
    ctx.addIssue({ code: 'custom', path: ['targetSlug'], message: 'Existing entry required.' });
  }
  if (v.requiresConfig && !v.configureUrl) {
    ctx.addIssue({ code: 'custom', path: ['configureUrl'], message: 'Configuration URL required.' });
  } else if (!v.requiresConfig && !v.manifestUrl) {
    ctx.addIssue({ code: 'custom', path: ['manifestUrl'], message: 'Manifest URL required.' });
  }
  if (v.openSource && !v.repoUrl) {
    ctx.addIssue({ code: 'custom', path: ['repoUrl'], message: 'Repository URL required when open source is enabled.' });
  }
});

export type SubmissionInput = z.infer<typeof SubmissionInputSchema>;

export interface SubmissionRecord {
  id: number;
  mode: 'new' | 'update';
  targetSlug: string | null;
  kind: 'plugin' | 'addon';
  name: string;
  contactHandle: string;
  payload: Omit<SubmissionInput, 'hp' | 'rules'>;
  status: 'pending' | 'approved' | 'rejected';
  reviewNote: string | null;
  discordThreadId: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export const formatRequestId = (id: number): string =>
  `NUV-${String(id).padStart(4, '0')}`;

export function normalizeEndpoint(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.protocol}//${u.hostname.toLowerCase()}${path}${u.search}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '');
  }
}

export async function findPendingDuplicate(endpoint: string): Promise<number | null> {
  const norm = normalizeEndpoint(endpoint);
  if (!norm) return null;
  const sql = await ensureSchema();
  const rows = await sql`SELECT id, payload FROM submissions WHERE status = 'pending' ORDER BY id ASC LIMIT 200`;
  for (const r of rows) {
    const p = (r.payload ?? {}) as { requiresConfig?: boolean; manifestUrl?: string; configureUrl?: string };
    const existing = normalizeEndpoint(String(p.requiresConfig ? p.configureUrl ?? '' : p.manifestUrl ?? ''));
    if (existing && existing === norm) return Number(r.id);
  }
  return null;
}

export const slugify = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'entry';

export const isHoneypotTripped = (hp: unknown): boolean =>
  typeof hp === 'string' && hp.trim().length > 0;

function rowToSubmission(r: Record<string, any>): SubmissionRecord {
  return {
    id: Number(r.id),
    mode: r.mode === 'update' ? 'update' : 'new',
    targetSlug: r.target_slug ? String(r.target_slug) : null,
    kind: r.kind === 'addon' ? 'addon' : 'plugin',
    name: String(r.name),
    contactHandle: String(r.contact_handle),
    payload: (r.payload ?? {}) as SubmissionRecord['payload'],
    status: (r.status === 'approved' || r.status === 'rejected' ? r.status : 'pending'),
    reviewNote: r.review_note ? String(r.review_note) : null,
    discordThreadId: r.discord_thread_id ? String(r.discord_thread_id) : null,
    createdAt: new Date(r.created_at as string).toISOString(),
    reviewedAt: r.reviewed_at ? new Date(r.reviewed_at as string).toISOString() : null,
  };
}

export async function createSubmission(input: SubmissionInput): Promise<number> {
  const sql = await ensureSchema();
  const { hp: _hp, rules: _rules, ...clean } = input;
  const payload = { ...clean };
  const targetSlug = clean.mode === 'update' ? slugify(clean.targetSlug) : null;
  const rows = await sql`
    INSERT INTO submissions (mode, target_slug, kind, name, contact_handle, payload, status)
    VALUES (${clean.mode}, ${targetSlug}, ${clean.kind}, ${clean.name}, ${clean.contactHandle}, ${JSON.stringify(payload)}::jsonb, 'pending')
    RETURNING id
  `;
  return Number(rows[0].id);
}

export async function listSubmissions(status = 'pending'): Promise<SubmissionRecord[]> {
  const sql = await ensureSchema();
  const allowed = ['pending', 'approved', 'rejected'].includes(status) ? status : 'pending';
  const rows = await sql`
    SELECT * FROM submissions WHERE status = ${allowed} ORDER BY created_at DESC, id DESC LIMIT 100
  `;
  return rows.map(rowToSubmission);
}

export async function countPendingSubmissions(): Promise<number> {
  const sql = await ensureSchema();
  const rows = await sql`SELECT count(*)::int AS c FROM submissions WHERE status = 'pending'`;
  return Number(rows[0]?.c ?? 0);
}

export async function getSubmission(id: number): Promise<SubmissionRecord | null> {
  const sql = await ensureSchema();
  const rows = await sql`SELECT * FROM submissions WHERE id = ${id} LIMIT 1`;
  return rows[0] ? rowToSubmission(rows[0]) : null;
}

export async function setSubmissionThreadId(id: number, threadId: string): Promise<void> {
  if (!Number.isInteger(id) || id <= 0 || !/^\d{17,22}$/.test(threadId)) return;
  const sql = await ensureSchema();
  await sql`UPDATE submissions SET discord_thread_id = ${threadId} WHERE id = ${id}`;
}

export async function updateSubmissionStatus(
  id: number,
  status: 'approved' | 'rejected',
  reviewNote?: string,
): Promise<SubmissionRecord | null> {
  const sql = await ensureSchema();
  const rows = await sql`
    UPDATE submissions SET status = ${status}, review_note = ${reviewNote ?? null}, reviewed_at = now()
    WHERE id = ${id} AND status = 'pending' RETURNING *
  `;
  return rows[0] ? rowToSubmission(rows[0]) : null;
}

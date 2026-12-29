import { ensureSchema, logAudit } from './db.ts';

export function validateReorderIds(
  raw: unknown,
  existingIds: string[],
): { ok: true; ids: string[] } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid reorder payload.' };
  }
  const candidate = (raw as Record<string, unknown>).ids;
  if (!Array.isArray(candidate)) {
    return { ok: false, error: 'ids must be an array of entry slugs.' };
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of candidate) {
    if (typeof item !== 'string') return { ok: false, error: 'Each entry ID must be a string.' };
    const trimmed = item.trim();
    if (!trimmed) return { ok: false, error: 'Entry IDs cannot be empty.' };
    if (seen.has(trimmed)) return { ok: false, error: 'Duplicate entry ID in reorder payload.' };
    seen.add(trimmed);
    ids.push(trimmed);
  }
  if (ids.length !== existingIds.length) {
    return { ok: false, error: 'Entry list is out of date. Refresh and try again.' };
  }
  const known = new Set(existingIds);
  for (const id of ids) {
    if (!known.has(id)) {
      return { ok: false, error: 'Unknown entry ID in reorder payload. Refresh and try again.' };
    }
  }
  return { ok: true, ids };
}

export async function getNextSortOrder(): Promise<number> {
  const sql = await ensureSchema();
  const rows = await sql`SELECT COALESCE(MAX(sort_order), 0)::int + 1 AS next_order FROM entries`;
  return Math.max(1, Number(rows[0]?.next_order ?? 1));
}

export async function reorderEntries(
  rawBody: unknown,
): Promise<{ ok: true; count: number } | { ok: false; status: number; error: string }> {
  const sql = await ensureSchema();
  const currentRows = await sql`SELECT slug FROM entries ORDER BY sort_order ASC, name ASC`;
  const existingIds = currentRows.map((r) => String(r.slug));
  const checked = validateReorderIds(rawBody, existingIds);
  if (!checked.ok) return { ok: false, status: 400, error: checked.error };
  if (checked.ids.length === 0) return { ok: true, count: 0 };

  const updated = await sql`
    UPDATE entries AS e
    SET sort_order = v.pos, updated_at = now()
    FROM (
      SELECT slug, ord::int AS pos
      FROM unnest(${checked.ids}::text[]) WITH ORDINALITY AS t(slug, ord)
    ) AS v
    WHERE e.slug = v.slug
    RETURNING e.slug
  `;
  if (updated.length !== checked.ids.length) {
    return { ok: false, status: 409, error: 'Entry list changed during reorder. Refresh and try again.' };
  }
  await logAudit('entries.reorder', 'catalog', `${checked.ids.length} entries`);
  return { ok: true, count: checked.ids.length };
}

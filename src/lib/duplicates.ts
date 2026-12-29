export function normalizeMatchUrl(raw: string, opts: { ignoreRoot?: boolean } = {}): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.toLowerCase().replace(/\/+$/, '');
    if (opts.ignoreRoot && !path) return '';
    return `${u.protocol}//${host}${path}`;
  } catch {
    return '';
  }
}

export interface DuplicateMatch {
  slug: string;
  name: string;
  status: string;
  visibility: string;
}

export function findSubmissionDuplicates(
  sub: { mode: 'new' | 'update'; targetSlug: string | null; payload: { manifestUrl?: string; configureUrl?: string; repoUrl?: string } },
  entries: Array<{ slug: string; name: string; status: string; visibility?: string; manifestUrl?: string; configureUrl?: string; repoUrl?: string }>,
): DuplicateMatch[] {
  const keys = new Set<string>();
  const addKey = (val?: string, ignoreRoot = false) => {
    const k = val ? normalizeMatchUrl(val, { ignoreRoot }) : '';
    if (k) keys.add(k);
  };
  addKey(sub.payload.manifestUrl);
  addKey(sub.payload.configureUrl);
  addKey(sub.payload.repoUrl, true);
  if (!keys.size) return [];

  const exclude = sub.mode === 'update' && sub.targetSlug ? sub.targetSlug.toLowerCase() : '';
  const hits: DuplicateMatch[] = [];
  for (const e of entries) {
    if (exclude && e.slug.toLowerCase() === exclude) continue;
    const entryKeys = [
      normalizeMatchUrl(e.manifestUrl ?? ''),
      normalizeMatchUrl(e.configureUrl ?? ''),
      normalizeMatchUrl(e.repoUrl ?? '', { ignoreRoot: true }),
    ];
    if (entryKeys.some((k) => k && keys.has(k))) {
      hits.push({ slug: e.slug, name: e.name, status: e.status, visibility: e.visibility ?? 'live' });
    }
  }
  return hits;
}

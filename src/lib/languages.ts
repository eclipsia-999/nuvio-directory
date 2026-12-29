import taxonomyRaw from '../../data/taxonomy.json' with { type: 'json' };

export const MAX_LANGUAGES = 12;
export const PREDEFINED_LANGUAGES: readonly string[] = taxonomyRaw.languages.map((l) => l.label);

export interface PresetLanguage {
  slug: string;
  label: string;
  aliases: string[];
}

export const PRESET_LANGUAGE_ITEMS: readonly PresetLanguage[] = taxonomyRaw.languages;

const PRESET_ORDER = new Map<string, number>(
  PRESET_LANGUAGE_ITEMS.map((item, idx) => [item.slug, idx]),
);

const CONTROL_ZW_RE = /[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/;
const FORBIDDEN_RE = /[<>\[\]{}@/\\;]|(?:https?|ftp):|www\./i;
const DIGITS_ONLY_RE = /^\d+$/;
const LANGUAGE_PATTERN_RE = /^[\p{L}][\p{L}\p{M}\s'-]{0,24}(?:\s\([\p{L}-]{2,5}\))?$/u;

export function findPresetLanguage(raw: string): PresetLanguage | null {
  const key = raw.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!key) return null;
  return PRESET_LANGUAGE_ITEMS.find(
    (l) => l.slug === key || l.label.toLowerCase() === key || l.aliases.some((a) => a.toLowerCase() === key),
  ) ?? null;
}

export function presetLanguageRank(slug: string): number {
  return PRESET_ORDER.get(slug) ?? Number.MAX_SAFE_INTEGER;
}

export function languageSlug(raw: string): string {
  const preset = findPresetLanguage(raw);
  if (preset) return preset.slug;
  const ascii = raw.trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (ascii) return ascii;
  const uni = raw.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return uni || 'other';
}

export function normalizeLanguage(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  if (CONTROL_ZW_RE.test(raw)) return null;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 2 || cleaned.length > 32) return null;
  if (FORBIDDEN_RE.test(cleaned) || DIGITS_ONLY_RE.test(cleaned)) return null;
  if (!LANGUAGE_PATTERN_RE.test(cleaned)) return null;
  const preset = findPresetLanguage(cleaned);
  if (preset) return preset.label;
  return cleaned === cleaned.toLocaleLowerCase()
    ? cleaned.charAt(0).toLocaleUpperCase() + cleaned.slice(1)
    : cleaned;
}

export function normalizeLanguageList(
  raw: unknown,
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: 'Languages must be a list.' };
  const seen = new Set<string>();
  const value: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') return { ok: false, error: 'Each language must be text.' };
    const normalized = normalizeLanguage(item);
    if (!normalized) {
      const sample = item.trim().slice(0, 24);
      return {
        ok: false,
        error: sample
          ? `Invalid language "${sample}". Use 2-32 letters (e.g. Malayalam or Portuguese (PT)).`
          : 'Invalid language name. Use 2-32 letters.',
      };
    }
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      value.push(normalized);
    }
  }
  if (value.length < 1) return { ok: false, error: 'Select or add at least one language.' };
  if (value.length > MAX_LANGUAGES) {
    return { ok: false, error: `You can add up to ${MAX_LANGUAGES} languages per entry.` };
  }
  return { ok: true, value };
}

export function toStoredLanguages(labels: string[]): string[] {
  return labels.map((label) => findPresetLanguage(label)?.slug ?? label);
}

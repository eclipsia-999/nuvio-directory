import { describe, expect, it } from 'vitest';
import {
  getEntries,
  getLanguageBuckets,
  getTaxonomy,
  resolveLanguages,
  statusRank,
  validateCatalog,
  type AddonEntry,
  type PluginEntry,
} from '../src/lib/catalog.ts';
import {
  languageSlug,
  normalizeLanguage,
  normalizeLanguageList,
  PREDEFINED_LANGUAGES,
  toStoredLanguages,
} from '../src/lib/languages.ts';
import { parseAddonManifest, parsePluginManifest } from '../src/lib/manifest.ts';
import { validateReorderIds } from '../src/lib/reorder.ts';
import { buildCanonical, getIndexablePaths, isIndexableLanguage } from '../src/lib/seo.ts';
import { isPrivateIp, mergeWithLkg, sanitizeDescription, validateManifestUrl } from '../scripts/sync.ts';

const ISO = '2026-12-28T00:00:00.000Z';

describe('Schema validation & language alias collapse', () => {
  it('collapses aliases to unique canonical slugs and rejects http manifests', () => {
    const taxonomy = getTaxonomy();
    expect(resolveLanguages(['Brazilian portuguese', 'Portuguese (BR)', 'pt-br', 'PT_BR', 'English', 'en-us'], taxonomy))
      .toEqual([{ slug: 'pt-br', label: 'Portuguese (BR)' }, { slug: 'en', label: 'English' }]);

    const base = {
      kind: 'plugin' as const, slug: 'pack', name: 'Pack', author: 'Dev',
      languages: ['Brazilian portuguese', 'pt-br', 'English'], order: 1,
      status: 'verified' as const, lastVerifiedAt: ISO, scrapers: [{ name: 'Alpha' }],
    };
    const valid = validateCatalog({ updatedAt: ISO, entries: [{ ...base, manifestUrl: 'https://example.com/manifest.json' }] }, taxonomy);
    expect(valid.entries[0]?.languages).toEqual(['pt-br', 'en']);

    expect(() => validateCatalog({ updatedAt: ISO, entries: [{ ...base, manifestUrl: 'http://example.com/manifest.json' }] }, taxonomy)).toThrow();
    expect(() => validateCatalog({ updatedAt: ISO, entries: [base] }, taxonomy)).toThrow();

    const cfgAddon = validateCatalog({
      updatedAt: ISO,
      entries: [{
        kind: 'addon', slug: 'example-cfg', name: 'Example Config', author: 'Example Author',
        requiresConfig: true, configureUrl: 'https://config.example.com', configNote: 'Generates personal manifest on site',
        openSource: true, repoUrl: 'https://github.com/example/my-addon', license: 'MIT',
        languages: ['en'], order: 2, status: 'verified', addonId: 'com.example.cfg', version: '1.0.0',
        types: ['movie'], resources: ['stream'], lastVerifiedAt: ISO,
      }],
    }, taxonomy);
    expect(cfgAddon.entries[0]?.requiresConfig).toBe(true);
    expect(cfgAddon.entries[0]?.manifestUrl).toBeUndefined();
    expect(() => validateCatalog({
      updatedAt: ISO,
      entries: [{
        kind: 'addon', slug: 'example-cfg', name: 'Example Config', author: 'Example Author', requiresConfig: true,
        languages: ['en'], order: 2, status: 'verified', addonId: 'com.example.cfg', version: '1.0.0',
        types: ['movie'], resources: ['stream'], lastVerifiedAt: ISO,
      }],
    }, taxonomy)).toThrow();
  });
});

describe('Manifest parsing (Nuvio JS plugin vs HTTP add-on)', () => {
  it('normalizes plugin scrapers and filters disabled, duplicate, and placeholder icons', () => {
    const parsed = parsePluginManifest({
      name: 'Example Repo', version: '1.0.0',
      scrapers: [
        { name: 'SourceA', logo: 'https://source-a.example.com/favicon.ico', enabled: true },
        { name: 'sourcea', logo: 'https://source-a.example.com/other.ico' },
        { name: 'SourceB', logo: 'https://via.placeholder.com/150' },
        { name: 'Insecure', logo: 'http://insecure.example/icon.png' },
        { name: 'Disabled', enabled: false },
      ],
    });
    expect(parsed.scrapers).toEqual([
      { name: 'SourceA', icon: 'https://source-a.example.com/favicon.ico' },
      { name: 'SourceB' },
      { name: 'Insecure' },
    ]);
  });

  it('normalizes Stremio-protocol addon manifests with string and object resources', () => {
    expect(parseAddonManifest({
      id: 'com.example.addon', name: 'Example Add-on', version: '1.2.3',
      description: 'Direct HTTPS\nstreams.', types: ['series', 'movie', 'anime', 'Series'],
      resources: ['catalog', { name: 'meta', types: ['anime'] }, { name: 'stream', types: ['anime'] }, 'stream'],
    })).toEqual({
      addonId: 'com.example.addon', name: 'Example Add-on', version: '1.2.3',
      description: 'Direct HTTPS streams.', types: ['series', 'movie', 'anime'],
      resources: ['catalog', 'meta', 'stream'],
    });
  });
});

describe('Last-Known-Good (LKG) fallback & SSRF guards', () => {
  it('retains verified scrapers as stale on failure and marks never-verified entries offline', () => {
    const prev: PluginEntry = {
      kind: 'plugin', slug: 'example-pack', name: 'Example Pack', author: 'Example Author',
      manifestUrl: 'https://plugin.example.com/manifest.json', languages: ['multi'],
      order: 1, status: 'verified', lastVerifiedAt: '2026-12-01T00:00:00.000Z',
      scrapers: [{ name: 'StreamOne' }, { name: 'StreamTwo' }],
    };
    const raw = { kind: 'plugin' as const, slug: 'example-pack', name: 'Example Pack', author: 'Example Author', manifestUrl: prev.manifestUrl, languages: ['multi'] };
    const stale = mergeWithLkg(prev, raw, null, ISO);
    expect(stale.status).toBe('stale');
    expect(stale.lastVerifiedAt).toBe('2026-12-01T00:00:00.000Z');
    if (stale.kind === 'plugin') expect(stale.scrapers).toEqual([{ name: 'StreamOne' }, { name: 'StreamTwo' }]);

    expect(mergeWithLkg(undefined, { ...raw, slug: 'ghost' }, null, ISO).status).toBe('offline');
    const cfgRaw = { kind: 'addon' as const, slug: 'example-cfg', name: 'Example Config', author: 'Example Author', requiresConfig: true, configureUrl: 'https://config.example.com', languages: ['en'] };
    expect(mergeWithLkg(undefined, cfgRaw, null, ISO, true).status).toBe('verified');
    expect(mergeWithLkg(undefined, cfgRaw, null, ISO, false).status).toBe('offline');
    expect(sanitizeDescription('manifest returned fetch failed during the last sync.')).toBeUndefined();
    const cleaned = mergeWithLkg({ ...prev, description: 'manifest returned fetch failed during the last sync.' }, raw, null, ISO);
    expect(cleaned.description).toBeUndefined();

    const entries = getEntries();
    const ranks = entries.map((e) => statusRank(e.status));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('rejects non-HTTPS, localhost, IP literals, and private ranges', () => {
    for (const bad of ['http://a.com/m.json', 'https://localhost/m.json', 'https://localhost./m.json', 'https://127.0.0.1/m.json', 'https://[::1]/m.json', 'https://2130706433/m.json']) {
      expect(() => validateManifestUrl(bad)).toThrow();
    }
    expect(isPrivateIp('10.0.0.5')).toBe(true);
    expect(isPrivateIp('172.16.0.1')).toBe(true);
    expect(isPrivateIp('192.168.1.1')).toBe(true);
    expect(isPrivateIp('169.254.169.254')).toBe(true);
    expect(isPrivateIp('::ffff:172.16.0.1')).toBe(true);
    expect(isPrivateIp('::ffff:100.64.0.1')).toBe(true);
    expect(isPrivateIp('::ffff:0.0.0.1')).toBe(true);
    expect(isPrivateIp('1.1.1.1')).toBe(false);
    expect(isPrivateIp('::ffff:1.1.1.1')).toBe(false);
  });
});

describe('SEO thin-page noindex gate', () => {
  it('excludes language hubs with fewer than 3 entries from sitemap URLs', () => {
    const addon: AddonEntry = {
      kind: 'addon', slug: 'example-addon', name: 'Example Add-on', author: 'Example Author',
      manifestUrl: 'https://addon.example.com/manifest.json', languages: ['en'],
      order: 1, status: 'verified', addonId: 'com.example.addon', version: '1.2.3',
      types: ['anime'], resources: ['stream'], lastVerifiedAt: ISO,
    };
    const p1: PluginEntry = {
      kind: 'plugin', slug: 'p1', name: 'P1', author: 'A',
      manifestUrl: 'https://p1.example.org/manifest.json', languages: ['en', 'tr'],
      order: 2, status: 'verified', lastVerifiedAt: ISO, scrapers: [],
    };
    const p2: PluginEntry = { ...p1, slug: 'p2', name: 'P2', languages: ['en'] };

    expect(isIndexableLanguage(2)).toBe(false);
    expect(isIndexableLanguage(3)).toBe(true);

    const urls = getIndexablePaths(
      [addon, p1, p2],
      [{ slug: 'en', label: 'English', entries: [addon, p1, p2] }, { slug: 'tr', label: 'Turkish', entries: [p1] }],
      'https://nuvio-plugin-library.vercel.app', ISO,
    ).map((u) => u.loc);

    expect(urls).toContain('https://nuvio-plugin-library.vercel.app/submit/');
    expect(urls).toContain('https://nuvio-plugin-library.vercel.app/languages/en/');
    expect(urls).not.toContain('https://nuvio-plugin-library.vercel.app/languages/tr/');
    expect(buildCanonical('/?type=plugin', 'https://nuvio-plugin-library.vercel.app')).toBe('https://nuvio-plugin-library.vercel.app/?type=plugin');
    expect(buildCanonical('/plugins/example-pack', 'https://nuvio-plugin-library.vercel.app')).toBe('https://nuvio-plugin-library.vercel.app/plugins/example-pack/');
  });
});

describe('Custom languages & reorder validation', () => {
  it('normalizes preset and custom languages, rejects unsafe values, and enforces 1-12 bounds', () => {
    expect(PREDEFINED_LANGUAGES).toContain('English');
    expect(PREDEFINED_LANGUAGES).toContain('Portuguese (BR)');
    expect(normalizeLanguage('  hindi  ')).toBe('Hindi');
    expect(normalizeLanguage('english')).toBe('English');
    expect(normalizeLanguage('en')).toBe('English');
    expect(normalizeLanguage('malayalam')).toBe('Malayalam');
    expect(normalizeLanguage('Portuguese (PT)')).toBe('Portuguese (PT)');
    expect(normalizeLanguage('മലയാളം')).toBe('മലയാളം');
    expect(languageSlug('Portuguese (PT)')).toBe('portuguese-pt');
    expect(languageSlug('മലയാളം')).toBe('മലയാളം');

    for (const bad of ['', 'a', '12345', 'a'.repeat(33), '<script>', 'foo@bar', 'https://example.com', 'hi\u200bthere', 'a/b', 'a;b', 'a[b]']) {
      expect(normalizeLanguage(bad)).toBeNull();
    }

    const list = normalizeLanguageList(['hindi', 'Hindi', 'en', 'malayalam', 'Malayalam', 'Portuguese (PT)']);
    expect(list).toEqual({ ok: true, value: ['Hindi', 'English', 'Malayalam', 'Portuguese (PT)'] });
    if (list.ok) expect(toStoredLanguages(list.value)).toEqual(['hi', 'en', 'Malayalam', 'Portuguese (PT)']);

    expect(normalizeLanguageList([]).ok).toBe(false);
    expect(normalizeLanguageList(Array.from({ length: 13 }, (_, i) => `Lang${String.fromCharCode(65 + i)}`)).ok).toBe(false);

    const sample: PluginEntry = {
      kind: 'plugin', slug: 'p-custom', name: 'Custom Pack', author: 'Dev',
      manifestUrl: 'https://example.com/manifest.json', languages: ['Telugu', 'en', 'Malayalam'],
      order: 1, status: 'verified', lastVerifiedAt: ISO, scrapers: [],
    };
    expect(getLanguageBuckets([sample]).map((b) => b.label)).toEqual(['English', 'Malayalam', 'Telugu']);
  });

  it('accepts full unique ID permutations and rejects invalid reorder payloads', () => {
    const existing = ['alpha', 'beta', 'gamma'];
    expect(validateReorderIds({ ids: ['gamma', 'alpha', 'beta'] }, existing)).toEqual({
      ok: true,
      ids: ['gamma', 'alpha', 'beta'],
    });
    expect(validateReorderIds({ ids: ['alpha', 'alpha', 'beta'] }, existing).ok).toBe(false);
    expect(validateReorderIds({ ids: ['alpha', 'beta'] }, existing).ok).toBe(false);
    expect(validateReorderIds({ ids: ['alpha', 'beta', 'unknown'] }, existing).ok).toBe(false);
    expect(validateReorderIds(['alpha', 'beta', 'gamma'], existing).ok).toBe(false);
    expect(validateReorderIds({ ids: 'alpha' }, existing).ok).toBe(false);
    expect(validateReorderIds({ ids: ['', 'beta', 'gamma'] }, existing).ok).toBe(false);
  });
});

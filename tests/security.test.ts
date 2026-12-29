import { describe, expect, it } from 'vitest';
import {
  ADMIN_COOKIE_NAME,
  authorizeAdminPortal,
  buildSessionCookie,
  checkCsrfOrigin,
  deriveTokenVersion,
  getAdminEnv,
  getClientIp,
  isValidPortalSlug,
  readCookie,
  SESSION_TTL_SEC,
  verifyAdminToken,
  verifyDbSession,
  verifyPortalParam,
} from '../src/lib/admin-auth.ts';
import { AnnouncementSchema, SiteSettingsSchema } from '../src/lib/announcements.ts';
import { AnalyticsPayloadSchema, countryName, extractCountry, isBotUserAgent } from '../src/lib/analytics.ts';
import { filterLiveEntries, stripAdminFields, type AdminEntry } from '../src/lib/catalog.ts';
import { isPrivateIp } from '../src/lib/probe.ts';
import { getIndexablePaths } from '../src/lib/seo.ts';
import { formatRequestId, isHoneypotTripped, normalizeEndpoint, SubmissionInputSchema } from '../src/lib/submissions.ts';
import { isSafePublicHttpsUrl } from '../src/lib/url.ts';

const ISO = '2026-12-28T00:00:00.000Z';

describe('Portal stealth, timing-safe auth & token rotation', () => {
  it('validates portal slugs and rejects reserved paths', () => {
    expect(isValidPortalSlug('ops-k9m4x2')).toBe(true);
    expect(isValidPortalSlug('short')).toBe(false);
    expect(isValidPortalSlug('admin')).toBe(false);
    expect(isValidPortalSlug('login')).toBe(false);
    expect(isValidPortalSlug('plugins')).toBe(false);
    expect(isValidPortalSlug('languages')).toBe(false);
    expect(isValidPortalSlug('bad/slug')).toBe(false);
    expect(verifyPortalParam('ops-k9m4x2', 'ops-k9m4x2')).toBe(true);
    expect(verifyPortalParam('ops-k9m4x3', 'ops-k9m4x2')).toBe(false);
    expect(verifyAdminToken('super-secret-token', 'super-secret-token')).toBe(true);
    expect(verifyAdminToken('wrong-token', 'super-secret-token')).toBe(false);
    expect(verifyAdminToken('', 'super-secret-token')).toBe(false);
    expect(verifyAdminToken('short', 'short')).toBe(false);
  });

  it('derives distinct session versions on ADMIN_TOKEN rotation and sets strict cookies', () => {
    const v1 = deriveTokenVersion('token-alpha-12345678');
    const v2 = deriveTokenVersion('token-bravo-12345678');
    expect(v1).not.toBe(v2);
    expect(v1).toHaveLength(64);

    expect(SESSION_TTL_SEC).toBe(3600);
    const prod = buildSessionCookie('opaque-token', SESSION_TTL_SEC, 'https://nuvio-plugin-library.vercel.app/ops-k9m4x2/api/login');
    expect(prod).toContain('HttpOnly');
    expect(prod).toContain('Secure');
    expect(prod).toContain('SameSite=Lax');
    expect(prod).toContain('Max-Age=3600');

    const local = buildSessionCookie('opaque-token', SESSION_TTL_SEC, 'http://localhost:4321/ops-k9m4x2/api/login');
    expect(local).toContain('HttpOnly');
    expect(local).not.toContain('Secure');
    expect(readCookie(`foo=1; ${ADMIN_COOKIE_NAME}=abc123`, ADMIN_COOKIE_NAME)).toBe('abc123');
  });

  it('ignores spoofable x-forwarded-for and enforces CSRF Origin + Sec-Fetch-Site', async () => {
    const reqSpoof = new Request('https://nuvio.example/ops-123456/api/login', {
      headers: { 'x-forwarded-for': '203.0.113.99', 'x-vercel-forwarded-for': '198.51.100.42' },
    });
    expect(getClientIp(reqSpoof)).toBe('198.51.100.42');
    const reqFallback = new Request('https://nuvio.example/ops-123456/api/login', {
      headers: { 'x-forwarded-for': '203.0.113.99', 'x-real-ip': '192.0.2.7' },
    });
    expect(getClientIp(reqFallback)).toBe('192.0.2.7');

    const sameOrigin = new Request('https://nuvio.example/ops-123456/api/entry/', {
      method: 'POST', headers: { Origin: 'https://nuvio.example', Host: 'nuvio.example', 'Sec-Fetch-Site': 'same-origin' },
    });
    const crossSite = new Request('https://nuvio.example/ops-123456/api/entry/', {
      method: 'POST', headers: { Origin: 'https://nuvio.example', Host: 'nuvio.example', 'Sec-Fetch-Site': 'cross-site' },
    });
    const sameSite = new Request('https://nuvio.example/ops-123456/api/entry/', {
      method: 'POST', headers: { Origin: 'https://nuvio.example', Host: 'nuvio.example', 'Sec-Fetch-Site': 'same-site' },
    });
    const missingOrigin = new Request('https://nuvio.example/ops-123456/api/entry/', {
      method: 'POST', headers: { Host: 'nuvio.example' },
    });
    const evilOrigin = new Request('https://nuvio.example/ops-123456/api/entry/', {
      method: 'POST', headers: { Origin: 'https://evil.example', Host: 'nuvio.example' },
    });
    const proxyOrigin = new Request('http://internal.local/ops-123456/api/login', {
      method: 'POST', headers: { Origin: 'https://nuvio.example', 'X-Forwarded-Host': 'nuvio.example', 'Sec-Fetch-Site': 'same-origin' },
    });
    expect(checkCsrfOrigin(sameOrigin)).toBe(true);
    expect(checkCsrfOrigin(proxyOrigin)).toBe(true);
    expect(checkCsrfOrigin(crossSite)).toBe(false);
    expect(checkCsrfOrigin(sameSite)).toBe(false);
    expect(checkCsrfOrigin(missingOrigin)).toBe(false);
    expect(checkCsrfOrigin(evilOrigin)).toBe(false);

    const prevPath = process.env.ADMIN_PATH;
    const prevToken = process.env.ADMIN_TOKEN;
    process.env.ADMIN_PATH = 'ops-k9m4x2';
    process.env.ADMIN_TOKEN = 'short';
    try {
      expect(getAdminEnv()).toBeNull();
      expect(await verifyDbSession(sameOrigin, 'short')).toBe(false);
      delete process.env.ADMIN_PATH;
      delete process.env.ADMIN_TOKEN;
      expect((await authorizeAdminPortal('anything-123', sameOrigin)).ok).toBe(false);
    } finally {
      if (prevPath !== undefined) process.env.ADMIN_PATH = prevPath;
      else delete process.env.ADMIN_PATH;
      if (prevToken !== undefined) process.env.ADMIN_TOKEN = prevToken;
      else delete process.env.ADMIN_TOKEN;
    }
  });
});

describe('Announcements & site settings URL XSS rejection', () => {
  it('rejects javascript:, data:, http:, and IP literals in banners and settings', () => {
    expect(AnnouncementSchema.safeParse({ message: 'Valid notice', tone: 'info', linkUrl: 'https://nuvio.tv' }).success).toBe(true);
    expect(AnnouncementSchema.safeParse({ message: 'XSS', tone: 'warning', linkUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(AnnouncementSchema.safeParse({ message: 'Data', tone: 'info', linkUrl: 'data:text/html,hi' }).success).toBe(false);
    expect(isSafePublicHttpsUrl('https://nuvio.tv')).toBe(true);
    expect(isSafePublicHttpsUrl('https://user:pass@nuvio.tv')).toBe(false);
    expect(isSafePublicHttpsUrl('https://localhost./')).toBe(false);
    expect(isSafePublicHttpsUrl('https://127.0.0.1/')).toBe(false);
    expect(isPrivateIp('64:ff9b::127.0.0.1')).toBe(true);
    expect(isPrivateIp('2001:db8::1')).toBe(true);
    expect(isPrivateIp('::127.0.0.1')).toBe(true);
    expect(isPrivateIp('::ffff:7f00:1')).toBe(true);
    expect(isPrivateIp('::ffff:a9fe:a9fe')).toBe(true);
    expect(isPrivateIp('0:0:0:0:0:ffff:127.0.0.1')).toBe(true);
    expect(isPrivateIp('::ffff:0101:0101')).toBe(false);
    expect(SiteSettingsSchema.safeParse({
      submissions_open: true,
      discord_url: 'http://discord.gg/test',
      play_store_url: 'https://play.google.com/store',
      github_releases_url: 'https://github.com/a/b',
      github_tv_releases_url: 'https://github.com/a/c',
      website_url: 'https://nuvio.tv',
    }).success).toBe(false);
  });
});

describe('Visibility lifecycle, submissions SSRF & analytics guards', () => {
  it('excludes paused/held entries from public catalog & sitemap and strips adminNote', () => {
    const base = {
      kind: 'plugin' as const, author: 'Dev', manifestUrl: 'https://example.com/manifest.json',
      languages: ['en'], order: 1, status: 'verified' as const, lastVerifiedAt: ISO,
      scrapers: [{ name: 'One' }], contentTypes: ['Movies'], accessModel: ['Direct HTTPS'],
    };
    const items: AdminEntry[] = [
      { ...base, slug: 'live-one', name: 'Live One', visibility: 'live', adminNote: 'secret-note' },
      { ...base, slug: 'paused-one', name: 'Paused One', visibility: 'paused', adminNote: 'maint' },
      { ...base, slug: 'held-one', name: 'Held One', visibility: 'held', adminNote: 'dispute' },
    ];
    const pub = filterLiveEntries(items);
    expect(pub.map((e) => e.slug)).toEqual(['live-one']);
    expect(JSON.stringify(stripAdminFields(items[0]!))).not.toContain('secret-note');
    const locs = getIndexablePaths(pub, [], 'https://nuvio-plugin-library.vercel.app', ISO).map((u) => u.loc);
    expect(locs).toContain('https://nuvio-plugin-library.vercel.app/plugins/live-one/');
    expect(locs).not.toContain('https://nuvio-plugin-library.vercel.app/plugins/paused-one/');
    expect(locs).not.toContain('https://nuvio-plugin-library.vercel.app/plugins/held-one/');
  });

  it('validates submissions and analytics payloads safely', () => {
    const valid = {
      mode: 'new' as const, kind: 'plugin' as const, name: 'TestPack', author: 'Tester',
      contactHandle: '@tester', description: 'Clean test description.', languages: ['en'],
      requiresConfig: false, manifestUrl: 'https://example.com/manifest.json', rules: true as const,
    };
    expect(SubmissionInputSchema.safeParse(valid).success).toBe(true);
    expect(SubmissionInputSchema.safeParse({ ...valid, manifestUrl: 'http://example.com/m.json' }).success).toBe(false);
    expect(SubmissionInputSchema.safeParse({ ...valid, manifestUrl: 'https://127.0.0.1/m.json' }).success).toBe(false);
    expect(isHoneypotTripped('spam')).toBe(true);
    expect(formatRequestId(7)).toBe('NUV-0007');
    expect(normalizeEndpoint('HTTPS://Example.COM/manifest.json/')).toBe('https://example.com/manifest.json');
    expect(AnalyticsPayloadSchema.safeParse({ event: 'copy', slug: '../etc' }).success).toBe(false);
    expect(extractCountry(new Headers({ 'x-vercel-ip-country': 'us' }))).toBe('US');
    expect(countryName('US')).toBe('United States');
    expect(isBotUserAgent('Chrome-Lighthouse')).toBe(true);
  });
});

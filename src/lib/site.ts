export const SITE = {
  name: 'Nuvio Community Directory',
  version: '1.6.0',
  defaultUrl: 'https://nuvio-plugin-library.vercel.app',
  websiteUrl: 'https://nuvio.tv',
  playStoreUrl: 'https://play.google.com/store/apps/details?id=com.nuvio.app',
  githubMobileReleasesUrl: 'https://github.com/NuvioMedia/NuvioMobile/releases/latest',
  githubTvReleasesUrl: 'https://github.com/NuvioMedia/NuvioTV/releases/latest',
  discordUrl: 'https://discord.gg/Nps9Ye2HNs',
} as const;

export const EDGE_CACHE_CONTROL = 'public, s-maxage=60, stale-while-revalidate=600';

export const siteBase = (site?: URL | string): string =>
  (process.env.SITE_URL?.trim() || site?.toString() || SITE.defaultUrl).replace(/\/$/, '');

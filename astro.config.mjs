import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: process.env.SITE_URL || 'https://nuvio-plugin-library.vercel.app',
  output: 'static',
  adapter: vercel({ imageService: false }),
  trailingSlash: 'ignore',
  security: { checkOrigin: false },
  build: {
    format: 'directory',
    inlineStylesheets: 'never',
  },
  vite: {
    plugins: [tailwindcss()],
    build: {
      assetsInlineLimit: 0,
    },
  },
});

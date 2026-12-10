// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { liveTiers } from './src/data/support.js';

// /support asks not to be indexed until a tier has a checkout link, so it is
// left out of the sitemap for the same period.
const supportOpen = liveTiers().length > 0;

// https://astro.build/config
export default defineConfig({
  site: 'https://pixelport.gg',
  integrations: [
    mdx(),
    sitemap({ filter: (page) => supportOpen || new URL(page).pathname !== '/support/' }),
  ],
  vite: { plugins: [tailwindcss()] },
});

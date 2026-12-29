import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Keep only frequency-sliced `chinese-simplified` @font-face rules from
 * `@fontsource/noto-sans-sc/{400,500,700}.css`.
 * Drops `extra` (~7.6 MB across 3 weights, only 6 rare glyphs in our DB) and
 * redundant Latin/Cyrillic/Vietnamese subsets (Outfit covers Latin & numerals).
 */
function pruneNotoSansScSubsets(): Plugin {
  const TARGET_RE = /@fontsource\/noto-sans-sc\/(?:400|500|700)\.css$/;
  return {
    name: 'cinebox-prune-noto-sans-sc',
    enforce: 'pre',
    transform(code, id) {
      const cleanId = id.split('?')[0].replace(/\\/g, '/');
      if (!TARGET_RE.test(cleanId)) return null;
      const kept = code
        .split(/\n(?=@font-face)/)
        .filter((block) => block.includes('@font-face') && block.includes('chinese-simplified-'));
      return {
        code: kept.join('\n') + '\n',
        map: null,
      };
    },
  };
}

export default defineConfig({
  plugins: [pruneNotoSansScSubsets(), react(), tailwindcss()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3456',
        changeOrigin: true,
      },
      '/media': {
        target: 'http://127.0.0.1:3456',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/react-router') ||
            id.includes('/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (id.includes('@tanstack/react-query')) {
            return 'query-vendor';
          }
          if (id.includes('/motion/') || id.includes('framer-motion')) {
            return 'motion-vendor';
          }
          if (
            id.includes('lucide-react') ||
            id.includes('@radix-ui') ||
            id.includes('/vaul/') ||
            id.includes('embla-carousel') ||
            id.includes('/blurhash/')
          ) {
            return 'ui-vendor';
          }
        },
      },
    },
  },
});

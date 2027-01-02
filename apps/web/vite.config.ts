import { defineConfig, loadEnv, type Plugin } from 'vite';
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

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = (
    process.env.VITE_API_TARGET ||
    env.VITE_API_TARGET ||
    'http://127.0.0.1:3456'
  ).replace(/\/+$/, '');
  if (command === 'serve' && apiTarget !== 'http://127.0.0.1:3456') {
    console.log(`[Cinebox Web] Proxying /api and /media -> ${apiTarget}`);
  }

  return {
    plugins: [pruneNotoSansScSubsets(), react(), tailwindcss()],
    server: {
      port: 5173,
      host: true,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
        '/media': {
          target: apiTarget,
          changeOrigin: true,
          bypass(req) {
            if (req.url && /^\/media\/\d+(?:\/)?(?:\?.*)?$/.test(req.url)) {
              return '/index.html';
            }
            return undefined;
          },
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
  };
});

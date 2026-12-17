import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Identifiant de build affiché dans l'Aide : version du paquet et commit court, sans donnée personnelle.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
let commit = 'local';
try { commit = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* hors dépôt */ }
export default defineConfig({
  plugins: [react()],
  // Second serveur des parcours e2e (inscription ouverte) : cache de dépendances séparé.
  ...(process.env.FURRIX_VITE_CACHE ? { cacheDir: process.env.FURRIX_VITE_CACHE } : {}),
  define: { __FURRIX_WEB_VERSION__: JSON.stringify(pkg.version), __FURRIX_COMMIT__: JSON.stringify(commit) },
  build: {
    sourcemap: true,
    rollupOptions: {
      output: {
        // Bibliothèques stables à part : mises en cache par le navigateur d'une version à l'autre de l'application.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
          if (/node_modules[\\/](@supabase|iceberg-js)[\\/]/.test(id)) return 'supabase';
          return undefined;
        },
      },
    },
    // mapbox-gl (≈ 1,9 Mo) est indivisible et chargé seulement à l'ouverture d'une carte : seuil relevé pour lui seul.
    chunkSizeWarningLimit: 2000,
  },
  test: {
    environment: 'jsdom', include: ['src/**/*.test.ts', 'src/**/*.test.tsx'], restoreMocks: true,
    // Les tests ne dépendent pas du .env.local de la machine (bêta privée, Supabase réel).
    env: { VITE_PRIVATE_BETA: '', VITE_REGISTRATION_ENABLED: '', VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_MAPBOX_TOKEN_WEB: '', VITE_MAPBOX_TOKEN_APP: '' },
  },
});

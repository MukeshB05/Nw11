import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

function getLatestProjectUpdateIso(rootDir: string): string {
  let latestMs = 0;
  const visit = (target: string) => {
    try {
      const stat = fs.statSync(target);
      if (stat.isDirectory()) {
        for (const entry of fs.readdirSync(target)) {
          if (entry === 'node_modules' || entry === 'dist' || entry === '.git') continue;
          visit(path.join(target, entry));
        }
      } else if (stat.mtimeMs > latestMs) {
        latestMs = stat.mtimeMs;
      }
    } catch {
      // ignore missing paths
    }
  };

  visit(path.join(rootDir, 'src'));
  visit(path.join(rootDir, 'index.html'));
  visit(path.join(rootDir, 'package.json'));

  return latestMs > 0 ? new Date(latestMs).toISOString() : new Date().toISOString();
}

export default defineConfig(() => {
  const lastUpdatedIso = getLatestProjectUpdateIso(__dirname);
  return {
    define: {
      __APP_LAST_UPDATED__: JSON.stringify(lastUpdatedIso),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

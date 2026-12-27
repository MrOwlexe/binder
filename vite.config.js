import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Готова програма не завантажує нічого ззовні й не виконує сторонніх скриптів.
const contentSecurityPolicy = {
  name: 'binder-csp',
  apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta',
    attrs: {
      'http-equiv': 'Content-Security-Policy',
      content: "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'"
    },
    injectTo: 'head-prepend'
  }]
};

export default defineConfig({
  base: './',
  plugins: [react(), contentSecurityPolicy],
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0 }
});

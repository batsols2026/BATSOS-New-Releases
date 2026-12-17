import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// Dev needs inline/eval scripts for React refresh; the packaged app does not.
const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');

const strictCspInBuild = {
  name: 'strict-csp-in-build',
  apply: 'build',
  transformIndexHtml(html) {
    const out = html.replace(
      /(<meta http-equiv="Content-Security-Policy" content=")[^"]*(")/,
      `$1${PROD_CSP};$2`
    );
    if (out === html) throw new Error('CSP meta tag not found in index.html');
    return out;
  },
};

export default defineConfig({
  plugins: [react(), strictCspInBuild],
  root: '.',
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src/renderer'),
    },
  },
});

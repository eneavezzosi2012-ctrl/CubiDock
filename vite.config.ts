import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const devCsp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' ws://127.0.0.1:5173",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ');

const productionCsp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');

export default defineConfig(({ command }) => {
  const csp = command === 'serve' ? devCsp : productionCsp;
  return {
    root: 'src/renderer',
    base: './',
    plugins: [
      react(),
      {
        name: 'cubidock-csp',
        transformIndexHtml(html) {
          return html.replace('__CUBIDOCK_CSP__', csp);
        },
      },
    ],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
    },
    build: {
      outDir: '../../dist/renderer',
      emptyOutDir: true,
      target: 'es2022',
    },
  };
});

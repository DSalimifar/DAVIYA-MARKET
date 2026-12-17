import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite is started from apps/web, so envDir points at the repository root where .env lives.
// VITE_BASE_PATH is set explicitly by the GitHub Pages workflow for project pages.
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE_PATH || '/',
  envDir: '../../',
  // host 0.0.0.0 + allowedHosts lets a phone or tablet on the same Wi-Fi open the dev server
  // through the computer's IP address or .local name (e.g. http://192.168.1.20:5173).
  server: { port: 5173, host: '0.0.0.0', allowedHosts: true },
  preview: { port: 4173, host: '0.0.0.0', allowedHosts: true },
});

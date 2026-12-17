import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite is started from apps/web, so envDir points at the repository root where .env lives.
// VITE_BASE_PATH is set explicitly by the GitHub Pages workflow for project pages.
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE_PATH || '/',
  envDir: '../../',
  server: { port: 5173, host: '0.0.0.0' },
});

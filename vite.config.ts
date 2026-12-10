import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run demo` (mode "demo") gets its own port and cache so it can run next to `npm run dev`.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: { port: mode === 'demo' ? 5174 : 5173 },
  cacheDir: mode === 'demo' ? 'node_modules/.vite-demo' : 'node_modules/.vite',
}));

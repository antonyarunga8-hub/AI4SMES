import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The browser sees one address. Requests to /api are passed to the server.
const proxy = { '/api': process.env.API_URL ?? 'http://127.0.0.1:3001' };

export default defineConfig({
  plugins: [react()],
  server: { host: 'localhost', port: 3002, strictPort: true, proxy },
  preview: { proxy }
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Used only during development. Live, the server delivers the built screens itself.
export default defineConfig({
  plugins: [react()],
  server: { host: 'localhost', port: 3002, strictPort: true, proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:3001' } }
});

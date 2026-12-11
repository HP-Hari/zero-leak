import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Pre-bundle the 3D stack at startup so opening the 3D view never triggers a dev-server page reload.
  optimizeDeps: { include: ['three', '@react-three/fiber', '@react-three/drei'] },
  server: {
    port: 5173,
    proxy: { '/api': { target: `http://localhost:${process.env.API_PORT ?? 4000}`, changeOrigin: true } },
  },
});

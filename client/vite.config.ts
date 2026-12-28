import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:2567',
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/examples/jsm')) return 'vendor-three-addons';
          if (id.includes('node_modules/three')) return 'vendor-three-core';
          if (id.includes('node_modules/colyseus.js') || id.includes('node_modules/@colyseus')) return 'vendor-net';
          if (id.includes('node_modules/react') || id.includes('node_modules/zustand')) return 'vendor-ui';
          return undefined;
        },
      },
    },
  },
});

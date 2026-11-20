import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Arihant Inventory',
        short_name: 'Arihant',
        description: 'Arihant Saree & Blouse inventory and quick sale',
        theme_color: '#0b5c44',
        background_color: '#faf7f0',
        display: 'standalone',
        start_url: '/',
        // ponytail: SVG-only icon; add 192/512 PNGs if an older phone refuses to install
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: { navigateFallbackDenylist: [/^\/api/, /^\/uploads/] },
    }),
  ],
  server: {
    host: true,
    proxy: { '/api': 'http://localhost:4000', '/uploads': 'http://localhost:4000' },
  },
});

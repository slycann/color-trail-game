import { defineConfig } from 'vite';

// Relative base so the same build works on GitHub Pages (/color-trail-game/) and from any folder.
export default defineConfig({
  base: './',
  // Reachable from an iPhone/iPad on the same Wi-Fi (http://<mac>.local:5173) for playtesting.
  server: { host: true, port: 5174, allowedHosts: ['.local', '.ts.net'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});

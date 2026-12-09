import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Started by `npm run dev`: stop when it is gone (killed, window closed) instead of running on unseen. */
function stopWithDevParent() {
  return {
    name: 'm28-stop-with-npm-run-dev',
    configureServer() {
      const parent = Number(process.env.M28_DEV_PARENT_PID);
      if (!parent) return;
      setInterval(() => {
        try {
          process.kill(parent, 0);
        } catch (err) {
          if (err.code !== 'EPERM') process.exit(0);
        }
      }, 2000).unref();
    },
  };
}

export default defineConfig({
  plugins: [react(), stopWithDevParent()],
  server: {
    // `npm run dev` (scripts/dev.mjs) passes the ports it picked; alone, `vite` uses 5173 and the API on 4000.
    port: Number(process.env.M28_WEB_PORT) || 5173,
    strictPort: Boolean(process.env.M28_WEB_PORT),
    // IPv4 loopback, not "localhost": on Windows Node resolves localhost to ::1 first, so Vite would listen only
    // there and checks of 127.0.0.1 (npm run dev waits for the site that way) would never see it. Browsers
    // opening http://localhost:5173 fall back to 127.0.0.1.
    host: '127.0.0.1',
    proxy: Object.fromEntries(
      // The API, and robots.txt / sitemap.xml that the API writes from PUBLIC_ORIGIN (as in production).
      ['/api', '/robots.txt', '/sitemap.xml'].map((path) => [path, { target: process.env.M28_API_URL || 'http://127.0.0.1:4000', changeOrigin: false }]),
    ),
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // The only chunk above Vite's 500 kB default is `three` (~145 kB gzip). It is loaded lazily,
    // on the home page only, and only when WebGL is available and reduced motion is off.
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        // Keep the heavy 3D library out of the main bundle; it is only loaded on the home page.
        manualChunks(id) {
          // On Windows module ids may contain backslashes.
          const path = id.replace(/\\/g, '/');
          if (path.includes('/node_modules/three/')) return 'three';
          // Live video (LiveKit): one chunk shared by the room and the connection check, loaded only there.
          if (path.includes('/node_modules/livekit-client/')) return 'livekit';
          return undefined;
        },
      },
    },
  },
});

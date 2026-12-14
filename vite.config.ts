import { defineConfig } from "vite";

export default defineConfig({
  root: "src/client",
  publicDir: false,
  build: {
    outDir: "../../dist/client",
    emptyOutDir: true,
    target: "es2022",
    chunkSizeWarningLimit: 2000,
  },
  server: {
    port: 5173,
    // VITE_POLL=1: watch by polling, for a machine that has run out of inotify watches
    watch: process.env.VITE_POLL ? { usePolling: true, interval: 700 } : undefined,
    proxy: { "/api": `http://localhost:${process.env.VITE_SERVER_PORT || 2567}` },
  },
});

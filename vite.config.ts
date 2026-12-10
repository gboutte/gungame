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
    proxy: { "/api": `http://localhost:${process.env.VITE_SERVER_PORT || 2567}` },
  },
});

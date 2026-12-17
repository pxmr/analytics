import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // Country flags are tiny SVGs but there are hundreds of them; inlining
    // them would bloat the main JS chunk. Serve them as cacheable files and
    // request only the ones on screen.
    assetsInlineLimit: (filePath) =>
      filePath.includes("country-flag-icons") ? false : undefined,
  },
  server: {
    port: 5173,
    // oneport maps analytics.localhost:9023 here; Vite blocks unknown hosts.
    allowedHosts: [".localhost"],
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
});

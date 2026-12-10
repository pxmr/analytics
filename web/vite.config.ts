import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // oneport maps analytics.localhost:9023 here; Vite blocks unknown hosts.
    allowedHosts: [".localhost"],
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
});

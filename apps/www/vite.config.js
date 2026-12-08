import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  root: ".",
  publicDir: "public",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    assetsInlineLimit: 4096,
    rollupOptions: {
      input: {
        // India marketplace lives at /in/; US pages are static files from public/
        india: resolve(__dirname, "in/index.html"),
      },
    },
  },
  server: {
    // Serve /in/ during local dev for the India Vite entry
    open: "/in/",
  },
});

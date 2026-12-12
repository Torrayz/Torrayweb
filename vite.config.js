import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  base: "./",
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        home: resolve(import.meta.dirname, "home.html"),
        preview: resolve(import.meta.dirname, "preview.html"),
      },
    },
  },
});

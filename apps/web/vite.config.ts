import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  base: "/ai-executive-os/",
  resolve: {
    alias: {
      "@core/runtime": fileURLToPath(new URL("./src/runtime.ts", import.meta.url)),
    },
  },
  build: {
    outDir: "dist",
    target: "es2020",
  },
});

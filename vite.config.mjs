import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ command }) => ({
  // Run React with HMR separately from the Express API server.
  root: path.join(projectRoot, "admin-ui"),
  base: command === "serve" ? "/" : "/admin/",
  plugins: [react()],
  css: {
    postcss: {
      plugins: [
        tailwindcss({ config: path.join(projectRoot, "tailwind.config.cjs") }),
        autoprefixer()
      ]
    }
  },
  build: {
    outDir: path.join(projectRoot, "public", "admin"),
    emptyOutDir: true
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/admin/api": "http://localhost:3000",
      "/bulk": "http://localhost:3000"
    }
  }
}));

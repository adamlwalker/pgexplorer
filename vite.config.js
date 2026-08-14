import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    include: ["exceljs", "jspdf", "jspdf-autotable"],
  },
  resolve: {
    alias: {
      exceljs: "exceljs/dist/exceljs.min.js",
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:4782",
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});

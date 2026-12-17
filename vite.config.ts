import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Tauri expects a fixed port and does not want Vite to clear its output.
// The watcher skips the Rust side: src-tauri/target holds gigabytes that Cargo rewrites on
// every build, and watching it cost the dev server two CPU cores and over a gigabyte of RAM.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1430,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/dist/**", "**/scripts/**", "**/tests/**"] },
  },
  build: { target: "es2022", outDir: "dist" },
});

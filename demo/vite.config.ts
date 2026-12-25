import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { version } from "../package.json";

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'";

// The app's interface as a website, for the demo on deadlockstats.app. Relative paths, so it runs
// in any folder.
export default defineConfig({
  root: "demo",
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    {
      name: "content-policy",
      apply: "build",
      transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }],
    },
  ],
  clearScreen: false,
  server: { port: 1431, strictPort: true, host: "127.0.0.1" },
  build: { target: "es2022", outDir: "../dist-demo", emptyOutDir: true },
});

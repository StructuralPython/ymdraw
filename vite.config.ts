import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { thirdPartyNotices } from "./scripts/notices.ts";

// Excalidraw (the ymdraw fork, linked from ../excalidraw-ym) is compiled from its
// sources, as its own app does: the "excalidraw-source" condition in its exports.
export default defineConfig({
  plugins: [react(), thirdPartyNotices(new URL("../excalidraw-ym", import.meta.url).pathname)],
  // Loaded from a file in YmStudio's <iframe>, so every URL is relative.
  base: "./",
  resolve: {
    conditions: ["excalidraw-source"],
    dedupe: ["react", "react-dom"],
  },
  define: {
    "import.meta.env.PKG_NAME": JSON.stringify("@excalidraw/excalidraw"),
    "import.meta.env.PKG_VERSION": JSON.stringify("0.18.0-ymdraw"),
  },
  css: { preprocessorOptions: { scss: { api: "modern-compiler" } } },
  build: { outDir: "dist", sourcemap: true, assetsInlineLimit: 0 },
  server: { fs: { allow: ["..", "../excalidraw-ym"] } },
});

import { defineConfig } from "vite";
import path from "path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

// Required for SharedArrayBuffer (multi-threaded ffmpeg.wasm). Hosts must send these too.
const isolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// https://vite.dev/config/
export default defineConfig({
  base: process.env.BASE_PATH ?? "/", // set by the Pages deploy (sub-path)
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      strategies: "injectManifest", // our own worker (src/sw.ts) adds the isolation headers
      srcDir: "src",
      filename: "sw.ts",
      manifest: {
        name: "Origamify",
        short_name: "Origamify",
        description: "Compress images, video and audio locally in your browser",
        theme_color: "#000000",
        background_color: "#000000",
        display: "standalone",
        icons: [{ src: "Origami.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
      },
      injectManifest: {
        // Precache everything, including the ffmpeg + AVIF wasm, so it works fully offline.
        globPatterns: ["**/*.{js,css,html,svg,png,wasm,woff2}"],
        maximumFileSizeToCacheInBytes: 40 * 1024 * 1024,
      },
    }),
  ],
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  worker: { format: "es" }, // @jsquash/avif's threaded encoder spawns module workers
  optimizeDeps: {
    exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util", "@jsquash/avif"],
  },
});

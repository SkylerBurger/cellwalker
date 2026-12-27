import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig } from "vite";
import { VitePWA, type ManifestOptions } from "vite-plugin-pwa";

const manifest: Partial<ManifestOptions> = {
  name: "cellwalker editor",
  short_name: "cw editor",
  description: "Add guided walkthroughs to comics",
  display: "standalone",
  // Relative, so the editor can be served from any path.
  start_url: "./",
  scope: "./",
  theme_color: "#ffffff",
  background_color: "#ffffff",
  icons: [
    { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
    { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
    {
      src: "maskable-icon-512x512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
    { src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
  ],
};

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: "generateSW",
      // Not "autoUpdate": that reloads every open window, unsaved work or not.
      // A new version waits until someone updates or closes every window.
      registerType: "prompt",
      // src/update/register.ts registers it.
      injectRegister: false,
      manifest,
      workbox: {
        globPatterns: ["**/*.{html,js,css,svg,png,ico,webmanifest}"],
        navigateFallback: "index.html",
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    // Resolve workspace packages to their TypeScript source (no build needed).
    conditions: ["source", ...defaultClientConditions],
  },
  server: { port: 5173, strictPort: true },
  build: {
    outDir: "dist",
    // The licenses of everything bundled, including the Lucide icons.
    license: { fileName: "third-party-licenses.md" },
  },
});

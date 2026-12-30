import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig } from "vite";
import { VitePWA, type ManifestOptions } from "vite-plugin-pwa";

/** Manifest members the plugin's types do not know about yet. */
type Manifest = Partial<ManifestOptions> & {
  file_handlers: {
    action: string;
    accept: Record<string, string[]>;
  }[];
  launch_handler: { client_mode: string };
};

const manifest: Manifest = {
  name: "panelwalker editor",
  short_name: "pw editor",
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
  file_handlers: [
    {
      action: "./",
      accept: { "application/vnd.comicbook+zip": [".cbz"] },
    },
  ],
  launch_handler: { client_mode: "focus-existing" },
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
        // Links to files next to the app, such as the licenses, open the file.
        navigateFallbackDenylist: [/\.(txt|md|cbz)$/],
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    // Resolve workspace packages to their TypeScript source (no build needed).
    conditions: ["source", ...defaultClientConditions],
  },
  server: { port: 5173, strictPort: true },
  // Not Vite's default 4173, which the viewer uses. Browsers know an installed
  // app by its address, so on one port the two would pass for the same app.
  preview: { port: 4175, strictPort: true },
  build: {
    outDir: "dist",
    // The licenses of everything bundled, including the Lucide icons.
    license: { fileName: "third-party-licenses.md" },
  },
});

import { defaultClientConditions, defineConfig } from "vite";
import { VitePWA, type ManifestOptions } from "vite-plugin-pwa";

/** Manifest members the plugin's types do not know about yet. */
type Manifest = Partial<ManifestOptions> & {
  file_handlers: {
    action: string;
    accept: Record<string, string[]>;
  }[];
  launch_handler: { client_mode: string };
  share_target: {
    action: string;
    method: "POST";
    enctype: "multipart/form-data";
    params: { files: { name: string; accept: string[] }[] };
  };
};

const manifest: Manifest = {
  name: "panelwalker",
  short_name: "panelwalker",
  description: "Guided comic reader",
  display: "standalone",
  start_url: "./",
  scope: "./",
  theme_color: "#111111",
  background_color: "#111111",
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
  // Android's Share menu. It matches on the MIME type, and apps do not agree on
  // the one for a .cbz.
  share_target: {
    action: "./share-target",
    method: "POST",
    enctype: "multipart/form-data",
    params: {
      files: [
        {
          name: "comic",
          accept: [
            "application/vnd.comicbook+zip",
            "application/x-cbz",
            "application/zip",
            "application/octet-stream",
            ".cbz",
          ],
        },
      ],
    },
  },
};

export default defineConfig(({ mode }) => ({
  resolve: {
    // Resolve workspace packages to their TypeScript source (no build needed).
    conditions: ["source", ...defaultClientConditions],
  },
  server: { port: 5174, strictPort: true },
  build: {
    outDir: "dist",
    // The licenses of every bundled package. The Lucide icons are copied into
    // index.html by hand, so theirs is in public/lucide-license.txt.
    license: { fileName: "third-party-licenses.md" },
  },
  plugins: [
    VitePWA({
      // The Capacitor shell (`--mode mobile`) ships these files inside the app.
      // A service worker there could only serve stale copies after an update.
      disable: mode === "mobile",
      strategies: "generateSW",
      registerType: "autoUpdate",
      injectRegister: "inline",
      manifest,
      workbox: {
        globPatterns: ["**/*.{html,js,css,svg,png,ico,webmanifest}"],
        navigateFallback: "index.html",
        // Links to files next to the app, such as the licenses, open the file.
        navigateFallbackDenylist: [/\.(txt|md|cbz)$/],
        // Receives comics from the Share menu (`share_target` above).
        importScripts: ["share-target.js"],
        globIgnores: ["share-target.js"],
      },
      devOptions: { enabled: false },
    }),
  ],
}));

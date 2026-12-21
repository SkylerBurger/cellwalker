// Run with `pnpm pwa-assets` to regenerate the icons in public/ from icon.svg.
// The generator is fetched on demand (pnpm dlx), not installed as a dependency.
const white = { resizeOptions: { background: "#ffffff" } };

export default {
  headLinkOptions: { preset: "2023" },
  preset: {
    transparent: {
      sizes: [64, 192, 512],
      favicons: [[48, "favicon.ico"]],
      padding: 0,
    },
    // Android masks maskable icons (circle at worst): keep the art within ~70%.
    maskable: { sizes: [512], padding: 0.15, ...white },
    apple: { sizes: [180], padding: 0.05, ...white },
  },
  images: ["public/icon.svg"],
};

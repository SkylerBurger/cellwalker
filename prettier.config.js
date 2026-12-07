/** @type {import("prettier").Config} */
export default {
  overrides: [
    {
      // Format Markdown prose, but leave code blocks (e.g. the spec's
      // hand-aligned JSON examples) exactly as written.
      files: "*.md",
      options: { embeddedLanguageFormatting: "off" },
    },
  ],
};

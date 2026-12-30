// Generates schema/walkthrough-<FORMAT_VERSION>.schema.json from the Zod
// schema. Run with `pnpm --filter @panelwalker/format generate:schema`.
//
// Runs directly under Node's native type stripping, so relative imports use
// the `.ts` extension (src/ itself uses `.js`, which Node cannot resolve to a
// .ts file). Only constants.ts and schema.ts are imported; neither imports
// another local file.
//
// `--stdout` prints the file contents instead of writing them; the drift test
// uses it so the test and the command can never disagree.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as prettier from "prettier";
import * as z from "zod/mini";
import { FORMAT_VERSION } from "../src/constants.ts";
import { WalkthroughSchema } from "../src/schema.ts";

const outPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "schema",
  `walkthrough-${FORMAT_VERSION}.schema.json`,
);

const { $schema, ...rest } = z.toJSONSchema(WalkthroughSchema, {
  target: "draft-2020-12",
});
// A URN, not a URL: the repo is private and has no domain, so there is nothing
// to resolve. It is stable and carries the format version.
const jsonSchema = {
  $schema,
  $id: `urn:cellwalker:walkthrough:${FORMAT_VERSION}`,
  ...rest,
};

// Formatted with the repo's prettier config so `prettier --check` (part of
// `pnpm lint`) accepts the committed file byte for byte.
const options = await prettier.resolveConfig(outPath);
const text = await prettier.format(JSON.stringify(jsonSchema), {
  ...options,
  filepath: outPath,
});

if (process.argv.includes("--stdout")) {
  process.stdout.write(text);
} else {
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, text);
  console.log(`wrote ${outPath}`);
}

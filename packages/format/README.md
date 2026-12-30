# @panelwalker/format

Types, validation, lenient parsing and stable serialization for
`walkthrough.json`, following the spec in
[`docs/walkthrough-format.md`](../../docs/walkthrough-format.md).

The spec and `schema/` are under CC0 1.0, free for any use. The code in this
package is under AGPL-3.0-only, like the rest of panelwalker.

```ts
import { FORMAT_VERSION, FORMAT_ID } from "@panelwalker/format";

FORMAT_VERSION; // "0.1"
FORMAT_ID; // "comic-walkthrough"
```

## Parsing

`parseWalkthrough(input)` takes the file text or an already parsed JSON value
and never throws. The input is not modified.

```ts
import { parseWalkthrough } from "@panelwalker/format";

const result = parseWalkthrough(text);
if (!result.ok) {
  // Fatal (spec §9.2): nothing can be played.
  console.error(result.issues);
} else {
  play(result.walkthrough); // already cleaned; satisfies WalkthroughSchema
  for (const issue of result.issues) {
    console.warn(issue.severity, issue.code, issue.path.join("."), issue.message);
  }
}
```

### Issues

Each issue is `{ severity, code, path, message }`:

- `severity`: `"error"` or `"warning"`.
- `code`: an `IssueCode` (table below).
- `path`: absolute from the document root, e.g. `["views", 1, "cells", 0]`.
- `message`: human-readable text.

`ok: false` is fatal. `ok: true` can still carry `error` issues for things that
were dropped or skipped (a bad cell, an invalid setting, a BOM). The viewer
plays what was returned. An editor should treat any `error` as blocking a save.

| Code                                                 | Meaning                                                                                                                |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Fatal (`ok: false`)**                              |                                                                                                                        |
| `invalid_json`                                       | The text is not valid JSON.                                                                                            |
| `not_object`                                         | The top-level value is not a JSON object.                                                                              |
| `wrong_format`                                       | `format` is not `"comic-walkthrough"` or the legacy `"cellwalker-walkthrough"`, which is returned as the current name. |
| `missing_field`                                      | `version`, `pages` or `views` is missing.                                                                              |
| `invalid_type`                                       | `version` is not a string, or `pages`/`views` is not an array.                                                         |
| `invalid_version`                                    | `version` is not `"<major>.<minor>"`.                                                                                  |
| `unsupported_version`                                | The major version is newer than supported.                                                                             |
| `invalid_document`                                   | Internal safety net: the cleaned result failed the schema.                                                             |
| **Error, item dropped or ignored (`ok` stays true)** |                                                                                                                        |
| `bom`                                                | The text starts with a byte-order mark (still parsed).                                                                 |
| `page_skipped`                                       | An invalid page was dropped.                                                                                           |
| `view_skipped`                                       | An invalid view, or one using an unlisted page, was dropped.                                                           |
| `cell_skipped`                                       | An invalid cell was dropped.                                                                                           |
| `setting_dropped`                                    | An invalid setting was ignored, as if absent.                                                                          |
| `hash_dropped`                                       | An invalid page `sha256` was ignored.                                                                                  |
| `id_dropped`                                         | A non-string `id` was ignored.                                                                                         |
| `bounds_dropped`                                     | Invalid `bounds` on a known shape were ignored.                                                                        |
| **Warning (everything kept)**                        |                                                                                                                        |
| `duplicate_file`                                     | Two pages list the same file.                                                                                          |
| `duplicate_id`                                       | A view or cell id is already used (one namespace).                                                                     |
| `repeated_first_point`                               | A polygon's last point repeats its first.                                                                              |
| `unreferenced_page`                                  | No view uses the page.                                                                                                 |

`invalid_document` should never occur. It only fires if the cleaning passes
disagree with `WalkthroughSchema`.

Unknown fields and `x-` fields are kept at every level (spec §10).

## Serializing

```ts
import { serializeWalkthrough } from "@panelwalker/format";

const text = serializeWalkthrough(walkthrough);
```

The input is validated first with `WritableWalkthroughSchema`. An invalid value
throws a `TypeError` listing every problem with its path, so an editor cannot
write an invalid file. The input is not modified. Beyond `WalkthroughSchema`, it
requires that:

- every page a view uses is listed in `pages`,
- `pages[].file` is unique,
- `id` is unique across views and cells (one namespace).

A message looks like `views.2.pages.0: page "004.jpg" is not listed in pages`.

`parseWalkthrough` is more lenient: it drops views with unlisted pages
(`view_skipped`) and keeps duplicates with `duplicate_file` / `duplicate_id`
warnings. The strict writers (`serializeWalkthrough` and the `cbz` package's
`writeWalkthrough`) still refuse a walkthrough that has either kind of
duplicate, so an editor must repair them before saving. The reference editor
repairs duplicates when it opens a book, so its saves don't fail on them.

Output rules:

- Known keys in a fixed order; unknown and `x-` fields follow, in their
  original order.
- 2-space indent, one trailing newline, no BOM.
- Polygon points (`[x, y]`) and a view's `pages` are each on one line.
- The same data always gives the same text.

```json
{
  "format": "comic-walkthrough",
  "version": "0.1",
  "pages": [
    {
      "file": "001.jpg",
      "width": 1988,
      "height": 3056
    }
  ],
  "views": [
    {
      "id": "cover",
      "pages": ["001.jpg"],
      "cells": []
    }
  ]
}
```

## Schemas and types

Zod 4 is the single source of truth. Every schema is exported as `<Name>Schema`
with an inferred `type <Name>`: `WalkthroughSchema` / `Walkthrough`,
`ViewSchema` / `View`, `CellSchema` / `Cell`, `PageSchema` / `Page`, and so on
(see `src/schema.ts`). Use the schemas to validate a single item, for example
one cell in an editor form.

The schemas are built with `zod/mini` to keep the viewer small, so they have no
chainable methods such as `.optional()`: use `z.optional(schema)` and
`schema.check(...)` from `zod/mini`. Importing the package loads Zod's English
messages globally (`z.config`); without them every issue reads "Invalid input".

`FORMAT_ID` and `FORMAT_VERSION` are also exported from
`@panelwalker/format/constants`, which does not load the schemas.

`WalkthroughSchema` checks structure only, which is what the parser guarantees.
`WritableWalkthroughSchema` adds the write-side rules listed under Serializing;
use it to check a document before saving.

## JSON Schema file

`schema/walkthrough-0.1.schema.json` is generated from the Zod schema (draft
2020-12, `$id` `urn:comic-walkthrough:0.1`). It is exported as:

```ts
import schema from "@panelwalker/format/schema.json" with { type: "json" };
```

It is **strict and structural only**. It does not check:

- the major-version rule (a `"1.0"` file passes it),
- that a view's pages exist in `pages`, or that ids and files are unique (the
  write-side rules of `WritableWalkthroughSchema`),
- polygon simplicity.

An Ajv pass therefore does not mean a file is safe to play. Use
`parseWalkthrough` for that. Unknown fields appear in the schema as
`additionalProperties: {}`.

## Development

```sh
pnpm generate:schema   # regenerate the JSON Schema after changing schema.ts
pnpm test              # vitest
pnpm typecheck
pnpm build             # tsc -p tsconfig.build.json
```

Run these inside `packages/format`, or use `pnpm --filter @panelwalker/format`
from the repo root (where `pnpm generate:schema` also works as an alias).
After a change to `schema.ts` the drift test fails until the schema file is
regenerated and committed.

If `FORMAT_VERSION` changes, the hard-coded file name in the `./schema.json`
export in `package.json` must change too; a test checks this.

## Fixtures

```text
fixtures/
  valid/     *.json
  invalid/   <name>.json | <name>.bin  +  <name>.expected.json
```

- Valid fixtures must parse with no issues, validate with Ajv, and re-serialize
  byte for byte. They are written by `serializeWalkthrough`: do not hand-edit
  them, regenerate them with the serializer.
- `<name>.expected.json` holds `ok`, the `issues` (`severity`, `code`, `path`)
  and an optional `ajv` verdict (`"valid"` or `"invalid"`).
- Every `IssueCode` needs a fixture; a test enforces it (`invalid_document` is
  the one listed exception).
- `bom.bin` holds real BOM bytes. It is `.bin` on purpose so tools do not strip
  the BOM.
- Fixture bytes are protected by `-text` in the root `.gitattributes` and by
  `.prettierignore`.

## Out of scope

- Effective-setting resolution and step sequencing: the player package.
- Polygon geometry checks: the geometry package (CW-8).

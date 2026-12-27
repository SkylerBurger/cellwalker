import { useMemo } from "react";
import type { Cbz } from "@cellwalker/cbz";
import { pageReader, type PageReader } from "../book/page-source.js";
import { editorStore } from "../state/app-store.js";

/** The open book's page reader: the same one until another CBZ is open. */
export function usePageReader(cbz: Cbz): PageReader {
  return useMemo(
    () => pageReader(cbz, () => editorStore.getState().blankPages),
    [cbz],
  );
}

import {
  FileDown,
  FileUp,
  FolderOpen,
  Keyboard,
  Menu as MenuIcon,
  Settings,
} from "lucide-react";
import { useState } from "react";
import { BOOK_FILE_ACCEPT } from "../book/pick-file.js";
import { editorStore, requestImport, requestOpen } from "../state/app-store.js";
import { Menu, MenuItem, MenuSeparator } from "./Menu.js";
import { PreferencesDialog } from "./PreferencesDialog.js";
import { shortcutKeys } from "./shortcuts.js";
import { useFilePicker } from "./use-file-picker.js";

async function importFile(file: File) {
  let text: string;
  try {
    text = await file.text();
  } catch {
    editorStore.getState().showError("That file could not be read.");
    return;
  }
  requestImport(text);
}

/** The header's menu of rarely used actions. */
export function EditorMenu() {
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const book = useFilePicker(BOOK_FILE_ACCEPT, requestOpen);
  const json = useFilePicker(
    ".json,application/json",
    (file) => void importFile(file),
  );

  return (
    <>
      <Menu label="Menu" icon={MenuIcon}>
        <MenuItem
          label="Open CBZ"
          icon={FolderOpen}
          onSelect={book.openPicker}
        />
        <MenuItem
          label="Import JSON"
          icon={FileUp}
          onSelect={json.openPicker}
        />
        <MenuItem
          label="Export JSON"
          icon={FileDown}
          onSelect={() => editorStore.getState().exportJson()}
        />
        <MenuSeparator />
        <MenuItem
          label="Preferences"
          icon={Settings}
          opensDialog
          onSelect={() => setPreferencesOpen(true)}
        />
        <MenuItem
          label="Keyboard shortcuts"
          icon={Keyboard}
          keys={shortcutKeys("help")}
          opensDialog
          onSelect={() => editorStore.getState().openHelp()}
        />
      </Menu>
      {book.input}
      {json.input}
      {preferencesOpen && (
        <PreferencesDialog onClose={() => setPreferencesOpen(false)} />
      )}
    </>
  );
}

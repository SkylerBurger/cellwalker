/** True while reloading could lose edits or leave a half-written file. */
export function hasUnsavedWork(state: {
  edited: boolean;
  saving: boolean;
  writingFiles: number;
}): boolean {
  return state.edited || state.saving || state.writingFiles > 0;
}

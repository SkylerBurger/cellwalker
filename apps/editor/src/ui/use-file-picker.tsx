import { useRef, type ChangeEvent, type ReactNode } from "react";

/**
 * Lets a button or menu item open the browser's file picker. Render `input`
 * somewhere that stays on the page while the picker is open.
 */
export function useFilePicker(
  accept: string,
  onFile: (file: File) => void,
): { openPicker(): void; input: ReactNode } {
  const ref = useRef<HTMLInputElement>(null);

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    // Copy first: clearing the value also empties the live FileList.
    const file = Array.from(event.currentTarget.files ?? [])[0];
    // Clear it so choosing the same file again fires another change event.
    event.currentTarget.value = "";
    if (file) onFile(file);
  }

  return {
    openPicker: () => ref.current?.click(),
    input: (
      <input ref={ref} type="file" accept={accept} hidden onChange={onChange} />
    ),
  };
}

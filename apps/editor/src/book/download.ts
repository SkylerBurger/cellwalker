/** Saves a blob through the browser's download flow. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    // Some browsers start the download asynchronously after click(), so
    // revoking right away can cancel it. Release the URL a moment later.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

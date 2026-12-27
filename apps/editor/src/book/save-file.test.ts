import { describe, expect, it, vi } from "vitest";
import {
  CBZ_FILE_TYPE,
  copyBlob,
  pickSaveFile,
  supportsSaveWindow,
  writeToTarget,
  type SaveTarget,
  type SaveWindowHost,
} from "./save-file.js";

const target = { name: "new.cbz" } as SaveTarget;

const failing = (name: string, isActive?: boolean): SaveWindowHost => ({
  showSaveFilePicker: () => Promise.reject(new DOMException("no", name)),
  navigator: isActive === undefined ? {} : { userActivation: { isActive } },
});

describe("supportsSaveWindow", () => {
  it("is true only when the browser has the picker", () => {
    expect(supportsSaveWindow({})).toBe(false);
    expect(supportsSaveWindow(failing("AbortError"))).toBe(true);
  });

  it("is false on Android, even with the picker", () => {
    const { showSaveFilePicker } = failing("AbortError");
    const on = (userAgent: string) =>
      supportsSaveWindow({ showSaveFilePicker, navigator: { userAgent } });
    expect(on("Mozilla/5.0 (Linux; Android 10; K) Chrome/140.0")).toBe(false);
    expect(on("Mozilla/5.0 (Windows NT 10.0) Chrome/140.0")).toBe(true);
  });
});

describe("pickSaveFile", () => {
  it("suggests the name and file type, and returns the picked file", async () => {
    const showSaveFilePicker = vi.fn(() => Promise.resolve(target));
    const result = await pickSaveFile("book.cbz", CBZ_FILE_TYPE, {
      showSaveFilePicker,
    });
    expect(result).toEqual({ kind: "picked", target });
    expect(showSaveFilePicker).toHaveBeenCalledWith({
      suggestedName: "book.cbz",
      types: [CBZ_FILE_TYPE],
    });
  });

  it("reports a cancelled window", async () => {
    const result = await pickSaveFile(
      "a.cbz",
      CBZ_FILE_TYPE,
      failing("AbortError"),
    );
    expect(result).toEqual({ kind: "cancelled" });
  });

  it("asks for a click when the last one is too long ago", async () => {
    const result = await pickSaveFile(
      "a.cbz",
      CBZ_FILE_TYPE,
      failing("SecurityError", false),
    );
    expect(result).toEqual({ kind: "needs-click" });
  });

  it("rejects when another click would not help", async () => {
    for (const host of [
      failing("SecurityError", true),
      failing("SecurityError"),
      failing("NotAllowedError", false),
      {},
    ]) {
      await expect(
        pickSaveFile("a.cbz", CBZ_FILE_TYPE, host),
      ).rejects.toThrow();
    }
  });
});

describe("writeToTarget", () => {
  function fakeTarget(overrides: Record<string, unknown> = {}) {
    const calls: string[] = [];
    const step = (name: string) =>
      vi.fn(() => {
        calls.push(name);
        return Promise.resolve();
      });
    const writable = {
      write: step("write"),
      close: step("close"),
      abort: step("abort"),
      ...overrides,
    };
    const fake = {
      name: "a.cbz",
      createWritable: () => Promise.resolve(writable),
    } as unknown as SaveTarget;
    return { fake, writable, calls };
  }

  it("writes the blob, then closes", async () => {
    const { fake, writable, calls } = fakeTarget();
    const blob = new Blob(["x"]);
    await writeToTarget(fake, blob);
    expect(writable.write).toHaveBeenCalledWith(blob);
    expect(calls).toEqual(["write", "close"]);
  });

  it("does not resolve before the file is closed", async () => {
    let finish!: () => void;
    const { fake } = fakeTarget({
      close: () => new Promise<void>((r) => (finish = r)),
    });
    let done = false;
    const writing = writeToTarget(fake, new Blob()).then(() => (done = true));
    await new Promise((r) => setTimeout(r, 0));
    expect(done).toBe(false);
    finish();
    await writing;
    expect(done).toBe(true);
  });

  it("aborts and rejects with the first error when writing fails", async () => {
    const full = new Error("disk full");
    const abort = vi.fn(() => Promise.reject(new Error("abort failed")));
    const { fake, calls } = fakeTarget({
      write: () => Promise.reject(full),
      abort,
    });
    await expect(writeToTarget(fake, new Blob())).rejects.toBe(full);
    expect(abort).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);
  });
});

describe("copyBlob", () => {
  it("copies the bytes and type into a new blob", async () => {
    const blob = new Blob(["pages"], { type: "application/zip" });
    const copy = await copyBlob(blob);
    expect(copy).not.toBe(blob);
    expect(copy.type).toBe("application/zip");
    expect(await copy.text()).toBe("pages");
  });

  it("rejects when bytes are missing", async () => {
    const changed = {
      size: 9,
      type: "",
      stream: () => new Blob(["cut"]).stream(),
    } as unknown as Blob;
    await expect(copyBlob(changed)).rejects.toThrow("incomplete");
  });
});

import { describe, expect, it, vi } from "vitest";
import { listenForLaunchedFiles } from "./launch-queue.js";

type Consumer = (params: {
  files: { getFile(): Promise<File> }[];
}) => Promise<void>;

function fakeWindow(): { w: object; launch: Consumer } {
  let consumer: Consumer | undefined;
  const w = {
    launchQueue: { setConsumer: (c: Consumer) => (consumer = c) },
  };
  return {
    w,
    launch: (params) => {
      if (!consumer) throw new Error("no consumer registered");
      return consumer(params);
    },
  };
}

describe("listenForLaunchedFiles", () => {
  it("does nothing without launchQueue", () => {
    const open = vi.fn();
    expect(() => listenForLaunchedFiles(open, {})).not.toThrow();
    expect(open).not.toHaveBeenCalled();
  });

  it("opens the first launched file", async () => {
    const open = vi.fn();
    const { w, launch } = fakeWindow();
    listenForLaunchedFiles(open, w);
    const file = new File(["x"], "a.cbz");
    await launch({ files: [{ getFile: async () => file }] });
    expect(open).toHaveBeenCalledExactlyOnceWith(file);
  });

  it("ignores a launch with no files", async () => {
    const open = vi.fn();
    const { w, launch } = fakeWindow();
    listenForLaunchedFiles(open, w);
    await launch({ files: [] });
    expect(open).not.toHaveBeenCalled();
  });
});

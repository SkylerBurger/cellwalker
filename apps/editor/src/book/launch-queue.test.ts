import { describe, expect, it, vi } from "vitest";
import { listenForLaunchedFiles } from "./launch-queue.js";

type Consumer = (params: {
  files: { getFile(): Promise<File> }[];
}) => Promise<void>;

function setup() {
  let consumer: Consumer | undefined;
  const open = vi.fn();
  const onUnreadable = vi.fn();
  listenForLaunchedFiles(open, onUnreadable, {
    launchQueue: { setConsumer: (c: Consumer) => (consumer = c) },
  });
  return { open, onUnreadable, launch: consumer! };
}

describe("listenForLaunchedFiles", () => {
  it("does nothing without launchQueue", () => {
    expect(() => listenForLaunchedFiles(vi.fn(), vi.fn(), {})).not.toThrow();
  });

  it("opens the first launched file", async () => {
    const { open, onUnreadable, launch } = setup();
    const file = new File(["x"], "a.cbz");
    await launch({ files: [{ getFile: async () => file }] });
    expect(open).toHaveBeenCalledExactlyOnceWith(file);
    expect(onUnreadable).not.toHaveBeenCalled();
  });

  it("ignores a launch with no files", async () => {
    const { open, onUnreadable, launch } = setup();
    await launch({ files: [] });
    expect(open).not.toHaveBeenCalled();
    expect(onUnreadable).not.toHaveBeenCalled();
  });

  it("reports a file that can't be read", async () => {
    const { open, onUnreadable, launch } = setup();
    await launch({ files: [{ getFile: () => Promise.reject(new Error()) }] });
    expect(open).not.toHaveBeenCalled();
    expect(onUnreadable).toHaveBeenCalledTimes(1);
  });
});

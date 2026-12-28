import { describe, expect, it, vi } from "vitest";
import { listenForLaunches } from "./launch-queue.js";

type Consumer = (params: {
  files: { getFile(): Promise<File> }[];
  targetURL?: string | null;
}) => Promise<void>;

function setUp() {
  let consumer: Consumer | undefined;
  const w = {
    launchQueue: { setConsumer: (c: Consumer) => (consumer = c) },
  };
  const openFile = vi.fn();
  const openSample = vi.fn();
  listenForLaunches(openFile, openSample, w);
  if (!consumer) throw new Error("no consumer registered");
  return { launch: consumer, openFile, openSample };
}

describe("listenForLaunches", () => {
  it("does nothing without launchQueue", () => {
    const open = vi.fn();
    expect(() => listenForLaunches(open, open, {})).not.toThrow();
    expect(open).not.toHaveBeenCalled();
  });

  it("opens the first launched file", async () => {
    const { launch, openFile, openSample } = setUp();
    const file = new File(["x"], "a.cbz");
    await launch({
      files: [{ getFile: async () => file }],
      targetURL: "https://example.com/viewer/",
    });
    expect(openFile).toHaveBeenCalledExactlyOnceWith(file);
    expect(openSample).not.toHaveBeenCalled();
  });

  it("opens the sample for a link that asks for it", async () => {
    const { launch, openFile, openSample } = setUp();
    await launch({
      files: [],
      targetURL: "https://example.com/viewer/?sample",
    });
    expect(openSample).toHaveBeenCalledOnce();
    expect(openFile).not.toHaveBeenCalled();
  });

  it.each([undefined, null, "https://example.com/viewer/"])(
    "ignores a launch with no files and the address %s",
    async (targetURL) => {
      const { launch, openFile, openSample } = setUp();
      await launch({ files: [], targetURL });
      expect(openFile).not.toHaveBeenCalled();
      expect(openSample).not.toHaveBeenCalled();
    },
  );
});

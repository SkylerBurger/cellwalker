import { describe, expect, it } from "vitest";
import { fetchSampleComic } from "./sample-comic.js";

describe("fetchSampleComic", () => {
  it("gives the download as a file", async () => {
    const urls: string[] = [];
    const file = await fetchSampleComic(async (url) => {
      urls.push(url);
      return new Response("comic");
    });
    // Relative, so it is found wherever the viewer is hosted.
    expect(urls).toEqual(["sample.cbz"]);
    expect(file.name).toBe("The Fable of Daedalus & Icarus.cbz");
    expect(await file.text()).toBe("comic");
  });

  it("rejects when the server has no sample", async () => {
    const missing = async () => new Response("not found", { status: 404 });
    await expect(fetchSampleComic(missing)).rejects.toThrow("404");
  });

  it("rejects when offline", async () => {
    const offline = async () => {
      throw new TypeError("Failed to fetch");
    };
    await expect(fetchSampleComic(offline)).rejects.toThrow("Failed to fetch");
  });
});

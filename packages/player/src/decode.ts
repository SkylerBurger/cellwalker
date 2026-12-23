import type { PageRequest } from "./page-plan.js";

/** Turns a page's file into a bitmap of about the requested pixel size. */
export type DecodePage = (
  blob: Blob,
  request: PageRequest,
) => Promise<ImageBitmap>;

/** Resizes while decoding; retries without options if the browser lacks it. */
export const decodeWithResize: DecodePage = async (blob, request) => {
  try {
    return await createImageBitmap(blob, {
      resizeWidth: request.width,
      resizeHeight: request.height,
      resizeQuality: "high",
    });
  } catch {
    return createImageBitmap(blob);
  }
};

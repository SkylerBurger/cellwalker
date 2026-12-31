import { useRef, type CSSProperties } from "react";
import type { StripPage } from "../model/index.js";
import { useNearVisible, useThumbnail } from "./thumbnail-hooks.js";

/** Used for pages whose size is unknown. */
const FALLBACK_ASPECT = 2 / 3;

/** A page's thumbnail, loaded once it is near the visible area. */
export function Thumb({ page }: { page: StripPage }) {
  const ref = useRef<HTMLSpanElement>(null);
  const near = useNearVisible(ref);
  const state = useThumbnail(page.file, near && page.exists);
  const style = {
    "--aspect": page.aspect ?? FALLBACK_ASPECT,
  } as CSSProperties;

  let content;
  if (!page.exists) {
    content = <span className="thumb-note">Missing from the archive</span>;
  } else if (state?.status === "ready") {
    content = <img src={state.url} alt="" draggable={false} />;
  } else if (state?.status === "unreadable") {
    content = <span className="thumb-note">Can’t read this page</span>;
  }
  return (
    <span ref={ref} className="thumb" style={style}>
      {content}
    </span>
  );
}

/** Names a page in no view, which has no view number to go by. */
export const PageName = ({ page }: { page: StripPage }) => (
  <span className="strip-name">Page {page.number}</span>
);

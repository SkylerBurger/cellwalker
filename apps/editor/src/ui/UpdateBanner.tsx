import type { UpdateBlocker } from "../update/update-blocker.js";

export interface UpdateBannerProps {
  bookOpen: boolean;
  /** Why updating has to wait, or null if it can be done now. */
  blocker: UpdateBlocker | null;
  onUpdate(): void;
  onLater(): void;
}

function message(bookOpen: boolean, blocker: UpdateBlocker | null): string {
  if (blocker === "unsaved") {
    return "A new version of the editor is ready. Save your changes to update.";
  }
  if (blocker === "drawing") {
    return "A new version of the editor is ready. Finish or cancel the shape you are drawing to update.";
  }
  return bookOpen
    ? "A new version of the editor is ready. Updating closes this book."
    : "A new version of the editor is ready.";
}

export function UpdateBanner(props: UpdateBannerProps) {
  const { bookOpen, blocker, onUpdate, onLater } = props;
  return (
    <div className="banner banner-notice" role="status">
      <p>{message(bookOpen, blocker)}</p>
      <div className="banner-actions">
        <button
          type="button"
          className="button"
          disabled={blocker !== null}
          onClick={onUpdate}
        >
          Update
        </button>
        <button type="button" className="button" onClick={onLater}>
          Later
        </button>
      </div>
    </div>
  );
}

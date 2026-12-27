export interface UpdateBannerProps {
  bookOpen: boolean;
  unsaved: boolean;
  onUpdate(): void;
  onLater(): void;
}

function message(bookOpen: boolean, unsaved: boolean): string {
  if (unsaved) {
    return "A new version of the editor is ready. Save your changes to update.";
  }
  return bookOpen
    ? "A new version of the editor is ready. Updating closes this book."
    : "A new version of the editor is ready.";
}

export function UpdateBanner(props: UpdateBannerProps) {
  const { bookOpen, unsaved, onUpdate, onLater } = props;
  return (
    <div className="banner banner-notice" role="status">
      <p>{message(bookOpen, unsaved)}</p>
      <div className="banner-actions">
        <button
          type="button"
          className="button"
          disabled={unsaved}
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

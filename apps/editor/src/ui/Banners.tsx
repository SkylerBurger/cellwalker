import { useStore } from "zustand";
import { useEditor } from "../state/app-store.js";
import { appUpdate } from "../update/register.js";
import { updateBlocker } from "../update/update-blocker.js";
import { usePolygonDraft } from "./polygon-draft-state.js";
import { UpdateBanner } from "./UpdateBanner.js";

export function Banners() {
  const error = useEditor((s) => s.error);
  const notices = useEditor((s) => s.notices);
  const dismissError = useEditor((s) => s.dismissError);
  const dismissNotice = useEditor((s) => s.dismissNotice);
  const pendingDraft = useEditor((s) => s.pendingDraft);
  const restoreDraft = useEditor((s) => s.restoreDraft);
  const discardDraft = useEditor((s) => s.discardDraft);

  const bookOpen = useEditor((s) => s.book !== null);
  const drawing = usePolygonDraft() !== null;
  const blocker = useEditor((s) => updateBlocker(s, drawing));
  const update = useStore(appUpdate.store);

  return (
    <div className="banners">
      {error !== null && (
        <div className="banner banner-error" role="alert">
          <p>{error}</p>
          <button type="button" className="button" onClick={dismissError}>
            Dismiss
          </button>
        </div>
      )}
      {pendingDraft !== null && (
        <div className="banner banner-notice" role="status">
          <p>
            Unsaved work from {new Date(pendingDraft.savedAt).toLocaleString()}{" "}
            found
          </p>
          <div className="banner-actions">
            <button type="button" className="button" onClick={restoreDraft}>
              Restore
            </button>
            <button type="button" className="button" onClick={discardDraft}>
              Discard
            </button>
          </div>
        </div>
      )}
      {update.ready && (
        <UpdateBanner
          bookOpen={bookOpen}
          blocker={blocker}
          onUpdate={update.update}
          onLater={update.later}
        />
      )}
      {notices.map((notice) => (
        <div key={notice.id} className="banner banner-notice" role="status">
          <p>{notice.text}</p>
          <button
            type="button"
            className="button"
            onClick={() => dismissNotice(notice.id)}
          >
            Dismiss
          </button>
        </div>
      ))}
    </div>
  );
}

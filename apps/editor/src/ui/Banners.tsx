import { useEditor } from "../state/app-store.js";

export function Banners() {
  const error = useEditor((s) => s.error);
  const notices = useEditor((s) => s.notices);
  const dismissError = useEditor((s) => s.dismissError);
  const dismissNotice = useEditor((s) => s.dismissNotice);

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

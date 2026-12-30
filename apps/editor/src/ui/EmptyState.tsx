import { GUIDE_URL } from "./guide-url.js";
import { OpenButton } from "./OpenButton.js";

export function EmptyState() {
  return (
    <section className="empty">
      {/* Decorative: the heading already says the name. */}
      <img
        className="empty-icon"
        src={`${import.meta.env.BASE_URL}icon.svg`}
        alt=""
      />
      <h1>panelwalker editor</h1>
      <p>Open a comic book archive to add a walkthrough to it.</p>
      <OpenButton />
      <p className="hint">or drop a CBZ here</p>
      <p>
        <a href={GUIDE_URL} target="_blank" rel="noopener">
          User guide
        </a>
      </p>
    </section>
  );
}

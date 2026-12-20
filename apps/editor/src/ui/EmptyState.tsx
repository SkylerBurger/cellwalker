import { OpenButton } from "./OpenButton.js";

export function EmptyState() {
  return (
    <section className="empty">
      <h1>cellwalker editor</h1>
      <p>Open a comic book archive to add a walkthrough to it.</p>
      <OpenButton primary />
      <p className="hint">or drop a CBZ here</p>
    </section>
  );
}

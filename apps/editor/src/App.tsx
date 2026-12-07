import { FORMAT_VERSION } from "@cellwalker/format";
import { clamp } from "@cellwalker/geometry";
import { PLAYER_VERSION } from "@cellwalker/player";

export function App() {
  return (
    <main>
      <h1>cellwalker editor</h1>
      <p>
        format v{FORMAT_VERSION} · player v{PLAYER_VERSION} · clamp(15, 0, 10) ={" "}
        {clamp(15, 0, 10)}
      </p>
    </main>
  );
}

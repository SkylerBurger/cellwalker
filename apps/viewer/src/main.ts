import { FORMAT_VERSION } from "@cellwalker/format";
import { PLAYER_VERSION } from "@cellwalker/player";
import "./style.css";

const app = document.getElementById("app");
if (!app) throw new Error("Missing #app element");

const heading = document.createElement("h1");
heading.textContent = "cellwalker viewer";

const info = document.createElement("p");
info.textContent = `format v${FORMAT_VERSION} · player v${PLAYER_VERSION}`;

app.append(heading, info);

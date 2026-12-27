import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { listenForLaunchedFiles } from "./book/launch-queue.js";
import { LAUNCHED_FILE_ERROR } from "./book/messages.js";
import "./index.css";
import { installTheme } from "./state/app-preferences.js";
import { editorStore, requestOpen } from "./state/app-store.js";
import { registerServiceWorker } from "./update/register.js";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

installTheme();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

registerServiceWorker();
listenForLaunchedFiles(requestOpen, () =>
  editorStore.getState().showError(LAUNCHED_FILE_ERROR),
);

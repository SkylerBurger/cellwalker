import { Ellipsis, Save } from "lucide-react";
import { useEditor } from "../state/app-store.js";
import type { Tool } from "../state/editor-store.js";
import { BAR_MAIN_ID } from "./bar-size.js";
import { focusCanvas } from "./canvas-focus.js";
import { EditorMenu } from "./EditorMenu.js";
import { HistoryButtons } from "./HistoryButtons.js";
import { IconButton } from "./IconButton.js";
import { usePolygonDraft } from "./polygon-draft-state.js";
import { PolygonButtons } from "./PolygonButtons.js";
import { PreviewButton } from "./PreviewButton.js";
import { ToolButtons } from "./ToolButtons.js";
import { Tray } from "./Tray.js";
import { MORE_BUTTON_ID, TRAY_ID } from "./tray-ids.js";
import { getTray, secondRow, toggleTray, useTrayOpen } from "./tray-state.js";
import { ViewStatus } from "./ViewField.js";
import { ZoomAnnouncer } from "./ZoomButtons.js";
import { useZoomControls } from "./zoom-controls-state.js";

interface MainRowProps {
  tool: Tool;
  onTool(tool: Tool): void;
  toolsUnavailable: boolean;
  saving: boolean;
  onSave(): void;
  trayShown: boolean;
  /** The polygon buttons have the tray's place. */
  drawing: boolean;
  onMore(): void;
}

const Separator = () => <span className="bar-separator" aria-hidden="true" />;

/** The buttons that are always on the bar. */
export function MainRow({
  tool,
  onTool,
  toolsUnavailable,
  saving,
  onSave,
  trayShown,
  drawing,
  onMore,
}: MainRowProps) {
  return (
    <div id={BAR_MAIN_ID} className="bar-row">
      <EditorMenu />
      <Separator />
      <HistoryButtons />
      <Separator />
      <ToolButtons tool={tool} onTool={onTool} unavailable={toolsUnavailable} />
      <Separator />
      <PreviewButton />
      <button
        type="button"
        className="button button-labelled button-primary"
        disabled={saving}
        onClick={onSave}
      >
        <Save className="icon" aria-hidden="true" />
        {saving ? "Saving…" : "Save"}
      </button>
      <Separator />
      <IconButton
        id={MORE_BUTTON_ID}
        label="More buttons"
        icon={Ellipsis}
        aria-expanded={trayShown}
        aria-controls={TRAY_ID}
        unavailable={drawing}
        onClick={onMore}
      />
    </div>
  );
}

/**
 * The editor's buttons, on a card that hangs over the top of the workspace. It
 * is centred on the window, so its buttons stay put when a side panel changes.
 */
export function ButtonBar() {
  const book = useEditor((s) => s.book);
  const fileName = useEditor((s) => s.fileName);
  const walkthrough = useEditor((s) => s.walkthrough);
  const selectedView = useEditor((s) => s.selectedView);
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const saving = useEditor((s) => s.saving);
  const save = useEditor((s) => s.save);
  const loading = useEditor((s) => s.status === "loading");
  const polygonDraft = usePolygonDraft();
  const trayOpen = useTrayOpen();
  const zoom = useZoomControls();
  if (!book || !walkthrough) return null;

  const viewCount = walkthrough.views.length;
  const row = secondRow(polygonDraft !== null, trayOpen);
  return (
    <header
      className="button-bar"
      // While the tray is open for the view field, a click on the bar must not
      // take the focus from it, or the tray would close under the pointer.
      // Safari gives a clicked button no focus to tell where it went.
      onMouseDown={(event) => {
        if (getTray().forField && !(event.target instanceof HTMLInputElement)) {
          event.preventDefault();
        }
      }}
    >
      {/* Seen in the Book tab and the browser tab's title instead. */}
      <h1 className="visually-hidden">{fileName}</h1>
      <MainRow
        tool={tool}
        onTool={setTool}
        toolsUnavailable={loading || viewCount === 0}
        saving={saving}
        onSave={() => void save()}
        trayShown={row === "tray"}
        drawing={row === "polygon"}
        onMore={toggleTray}
      />
      <Tray
        shown={row === "tray"}
        drawing={row === "polygon"}
        loading={loading}
        selectedView={selectedView}
        viewCount={viewCount}
        zoom={zoom}
      />
      {polygonDraft && (
        <div className="bar-row bar-second-row">
          <PolygonButtons
            draft={polygonDraft}
            unavailable={loading}
            onReturnFocus={focusCanvas}
          />
        </div>
      )}
      {/* Out of the tray, so that they also speak while it is closed. */}
      <ViewStatus selected={selectedView} count={viewCount} />
      <ZoomAnnouncer percent={zoom.percent} />
    </header>
  );
}

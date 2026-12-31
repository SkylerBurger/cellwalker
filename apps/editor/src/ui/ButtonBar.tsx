import { Ellipsis } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useEditor } from "../state/app-store.js";
import { selectCanSaveAs, type Tool } from "../state/editor-store.js";
import { BAR_MAIN_ID, measureBarFits, STAGE_ID } from "./bar-size.js";
import { focusCanvas } from "./canvas-focus.js";
import { EditorMenu } from "./EditorMenu.js";
import { HistoryButtons } from "./HistoryButtons.js";
import { IconButton } from "./IconButton.js";
import { usePolygonDraft } from "./polygon-draft-state.js";
import { PolygonButtons } from "./PolygonButtons.js";
import { PreviewButton } from "./PreviewButton.js";
import { SaveButton } from "./SaveButton.js";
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
  edited: boolean;
  hasSaveWindow: boolean;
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
  edited,
  hasSaveWindow,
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
      <SaveButton
        saving={saving}
        edited={edited}
        hasSaveWindow={hasSaveWindow}
        onSave={onSave}
      />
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
 * Where it would cover a panel, it is a strip above the workspace instead.
 */
export function ButtonBar() {
  const book = useEditor((s) => s.book);
  const fileName = useEditor((s) => s.fileName);
  const walkthrough = useEditor((s) => s.walkthrough);
  const selectedView = useEditor((s) => s.selectedView);
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const saving = useEditor((s) => s.saving);
  const edited = useEditor((s) => s.edited);
  const hasSaveWindow = useEditor(selectCanSaveAs);
  const save = useEditor((s) => s.save);
  const loading = useEditor((s) => s.status === "loading");
  const polygonDraft = usePolygonDraft();
  const trayOpen = useTrayOpen();
  const zoom = useZoomControls();
  const ref = useRef<HTMLElement>(null);
  const [strip, setStrip] = useState(false);
  const shown = book !== null && walkthrough !== null;
  const drawing = polygonDraft !== null;

  // Again when a row comes or goes, which must not cover a panel even briefly.
  useLayoutEffect(() => {
    const bar = ref.current;
    const stage = document.getElementById(STAGE_ID);
    if (!shown || !bar || !stage) return;
    const measure = () => setStrip(!measureBarFits(bar));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [shown, drawing, trayOpen]);

  if (!book || !walkthrough) return null;

  const viewCount = walkthrough.views.length;
  const row = secondRow(drawing, trayOpen);
  return (
    <header
      ref={ref}
      className={strip ? "button-bar button-bar-strip" : "button-bar"}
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
        edited={edited}
        hasSaveWindow={hasSaveWindow}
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

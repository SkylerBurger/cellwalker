import {
  MousePointer2,
  SquareDashed,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import type { Tool } from "../state/editor-store.js";
import { IconButton } from "./IconButton.js";

const TOOLS: {
  tool: Tool;
  label: string;
  key: string;
  icon: LucideIcon;
}[] = [
  { tool: "select", label: "Select", key: "V", icon: MousePointer2 },
  { tool: "box", label: "Box", key: "B", icon: SquareDashed },
  { tool: "polygon", label: "Polygon", key: "P", icon: Waypoints },
];

interface ToolButtonsProps {
  tool: Tool;
  onTool: (tool: Tool) => void;
  /** Greys out every tool, while there is nothing to draw on. */
  unavailable?: boolean;
}

/** The drawing tools, of which one is active. */
export function ToolButtons({
  tool,
  onTool,
  unavailable = false,
}: ToolButtonsProps) {
  return (
    <div className="bar-group" role="toolbar" aria-label="Tools">
      {TOOLS.map((t) => (
        <IconButton
          key={t.tool}
          label={t.label}
          icon={t.icon}
          keys={t.key}
          aria-pressed={tool === t.tool}
          unavailable={unavailable}
          onClick={() => onTool(t.tool)}
        />
      ))}
    </div>
  );
}

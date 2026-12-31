import { createContext, useContext } from "react";

/**
 * Whether the panel around a component is laid out, so that it can scroll. It
 * differs from the preference during a drag of the panel's edge: a panel dragged
 * out counts before it is saved as open, and one dragged in still counts, as it
 * only looks collapsed until the drag ends.
 */
export const PanelShownContext = createContext(true);

export const usePanelShown = () => useContext(PanelShownContext);

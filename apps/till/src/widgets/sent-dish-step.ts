import type { StyleInfo } from "lit/directives/style-map.js";
import { orderSheetPlacement } from "../screens/table-action-panel-placement.js";

export interface SentDishStepState {
  /** Whether the step is still the one being shown. */
  showing: () => boolean;
  close: () => void;
  /** No Back while the box is answering. */
  busy: boolean;
}

export interface SentDishStep {
  style: StyleInfo;
  anchor: Element | null;
  /** The order's Pay and Send, which a tall step stays above. */
  floor: Element | null;
  /** The dish's row, passed to the step as `wt-step-sheet`'s `clear`. */
  clear: Element | null;
  back: () => void;
  dismiss: () => void;
}

/** A step raised from the ⋮ sheet of a table's sent dish `lineId` in `root`, opening where that
 * sheet was: Back reopens the sheet, and a dismissal hands focus back to the dish's ⋮. */
export function sentDishStep(
  root: ParentNode,
  lineId: string,
  step: SentDishStepState,
): SentDishStep {
  const screen = () => root.querySelector("till-table-order-screen");
  const more = () => screen()?.shadowRoot?.querySelector("till-sent-orders")?.openMore(lineId);
  const anchor = more() ?? null;
  return {
    style: orderSheetPlacement(screen()?.orderSheetInsets ?? { start: 0, end: 0 }),
    anchor,
    floor: screen()?.footBar ?? null,
    clear: anchor?.closest("li") ?? null,
    back: () => {
      if (!step.showing() || step.busy) return;
      step.close();
      more()?.show();
    },
    // Taken off the page rather than closed, the step cannot give focus back itself.
    dismiss: () => {
      if (!step.showing()) return;
      step.close();
      more()?.focus();
    },
  };
}

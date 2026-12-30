import type { WtRowActions } from "@waitron/ui";
import type { StyleInfo } from "lit/directives/style-map.js";
import { orderSheetPlacement } from "../screens/table-action-panel-placement.js";
import type { TillBasket } from "./basket.js";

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
  /** As `wt-step-sheet`'s. */
  clear: Element | null;
  /** None where the step has no Back. */
  back?: () => void;
  dismiss: () => void;
}

/** A step raised from a sent dish's sheet. Back reopens the sheet, and a dismissal returns focus
 * to the dish's row. */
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
    clear: anchor?.closest("li")?.querySelector(":scope > [data-row-clear]") ?? null,
    back: () => {
      if (!step.showing() || step.busy) return;
      step.close();
      more()?.show();
    },
    // Taken off the page rather than closed, the step cannot give focus back itself.
    dismiss: () => {
      if (!step.showing()) return;
      step.close();
      more()?.querySelector<HTMLElement>('[slot="opener"]')?.focus();
    },
  };
}

/** The same from a dish of a reopened bill's own screen, whose sheets all rise from the bottom. */
export function ownScreenStep(
  root: ParentNode,
  lineId: string,
  step: SentDishStepState,
): SentDishStep {
  const row = <T extends Element>(within: string) =>
    root
      .querySelector("till-reopened-bill-screen")
      ?.shadowRoot?.querySelector<T>(`[data-sent-lines~="${CSS.escape(lineId)}"] ${within}`);
  return {
    style: {},
    anchor: null,
    floor: null,
    clear: null,
    back: () => {
      if (!step.showing() || step.busy) return;
      step.close();
      row<WtRowActions>("[data-sent-more]")?.show();
    },
    dismiss: () => {
      if (!step.showing()) return;
      step.close();
      row<HTMLElement>("[data-sent-row]")?.focus();
    },
  };
}

/** A step the Counter raises for a dish or an extra in its basket, or for its bill, with no Back on its answers,
 * and `dismissed` handing focus back once a dismissal closes it. On a wide till it is drawn as a
 * table's is: beside the basket row holding the control `control` finds, kept clear of that row and above
 * Pay; with no such control, as a bottom sheet. */
export function counterStep(
  root: ParentNode,
  control: (basket: TillBasket) => HTMLElement | null,
  step: Omit<SentDishStepState, "busy">,
  dismissed: () => void,
): SentDishStep {
  const counter = root.querySelector("till-counter-screen");
  const screen = counter?.shadowRoot;
  const basket = screen?.querySelector("till-basket");
  const anchor = basket ? control(basket) : null;
  return {
    style: orderSheetPlacement(counter?.orderSheetInsets ?? { start: 0, end: 0 }),
    anchor,
    floor: screen?.querySelector(".payment-cell") ?? null,
    clear: anchor?.closest(".entry") ?? null,
    dismiss: () => {
      if (!step.showing()) return;
      step.close();
      dismissed();
    },
  };
}

/** A step a table raises from somewhere other than a sent dish's ⋮: a bottom sheet under the order
 * column, with no Back, and `dismissed` handing focus back once a dismissal closes it. */
export function orderStep(
  root: ParentNode,
  step: Omit<SentDishStepState, "busy">,
  dismissed: () => void,
): SentDishStep {
  const screen = root.querySelector("till-table-order-screen");
  return {
    style: orderSheetPlacement(screen?.orderSheetInsets ?? { start: 0, end: 0 }),
    anchor: null,
    floor: null,
    clear: null,
    dismiss: () => {
      if (!step.showing()) return;
      step.close();
      dismissed();
    },
  };
}

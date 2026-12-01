import type { WtDialog } from "@waitron/ui";
import { css, type LitElement } from "lit";
import { MediaQueryController } from "../state/media-query-controller.js";
import type { DeferredClosing } from "../state/deferred-close.js";
import type { PayingOrder } from "../state/table-pay-quote.js";
import { LANDSCAPE_PHONE } from "../widgets/chooser-styles.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

export const DRAFT_SIDE_BY_SIDE_MIN_WIDTH = 720;

export const orderSheetInsetStyles = css`
  .table-action-sheet {
    --wt-table-action-sheet-left: 0px;
  }
  .table-action-sheet::part(sheet) {
    margin-left: var(--wt-table-action-sheet-left);
  }
`;

export const dockedPayPanelStyles = css`
  wt-dialog[data-pay-docked][full-screen]::part(body) {
    border-inline-start: var(--wt-field-line-width) solid
      light-dark(transparent, var(--wt-color-border));
  }
`;

export function placeOrderSheet(sheet: HTMLElement | null, inset: number): void {
  sheet?.style.setProperty("--wt-table-action-sheet-left", `${inset}px`);
}

export function placeOrderPanels(
  root: HTMLElement | DocumentFragment,
  readInset: () => number,
): void {
  const sheet = root.querySelector<HTMLElement>(".table-action-sheet[data-open]");
  const panels = root.querySelectorAll<HTMLElement & { panelInset: number }>("[data-order-panel]");
  const actions = root.querySelectorAll<WtDialog>(
    "[data-table-action-dialog], [data-bill-print-panel]",
  );
  if (sheet === null && panels.length === 0 && actions.length === 0) return;
  const inset = readInset();
  for (const action of actions)
    action.style.setProperty("--wt-dialog-inset-inline-start", `${inset}px`);
  placeOrderSheet(sheet, inset);
  for (const panel of panels) panel.panelInset = inset;
}

type PaymentPane =
  | Pick<PayingOrder, "billId" | "surface">
  | Pick<DeferredClosing, "billId" | "from">
  | { billId: string };

export function payOrderPanePlacement(host: LitElement) {
  const landscapePhone = new MediaQueryController(host, LANDSCAPE_PHONE);
  return (payment: PaymentPane | null): number => {
    if (payment === null || landscapePhone.matches) return 0;
    const root = host.renderRoot;
    if (
      ("surface" in payment && payment.surface === "counter") ||
      ("from" in payment && payment.from === "counter")
    ) {
      const counter = root.querySelector<TillCounterScreen>("till-counter-screen");
      return counter?.store.id === payment.billId ? counter.orderPaneInset : 0;
    }
    const table = root.querySelector<TillTableOrderScreen>("till-table-order-screen");
    return table?.orderId === payment.billId ? table.orderPaneInset : 0;
  };
}

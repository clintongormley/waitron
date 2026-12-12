import type { WtDialog } from "@waitron/ui";
import { css, type LitElement, type ReactiveControllerHost } from "lit";
import { MediaQueryController } from "../state/media-query-controller.js";
import type { DeferredClosing } from "../state/deferred-close.js";
import type { PayingOrder } from "../state/table-pay-quote.js";
import { LANDSCAPE_PHONE } from "../widgets/chooser-styles.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

export const dockedPayPanelStyles = css`
  wt-dialog[data-pay-docked][full-screen]::part(body) {
    border-inline-start: var(--wt-field-line-width) solid
      light-dark(transparent, var(--wt-color-border));
  }
`;

export interface OrderSheetInsets {
  start: number;
  end: number;
  /** The order column's top, which a step's wide panel beside it stays below. */
  top?: number;
  /** From the screen's foot to the window's, such as the bar under the Counter. */
  bottom?: number;
}

export function orderSheetInsets(pane: Element | null): OrderSheetInsets {
  if (pane === null) return { start: 0, end: 0 };
  const { left, right, top } = pane.getBoundingClientRect();
  // The column's pane ends at the controls under it, which are the column's too.
  const { bottom } = (pane.getRootNode() as ShadowRoot).host.getBoundingClientRect();
  return {
    start: Math.max(0, left),
    end: Math.max(0, document.documentElement.clientWidth - right),
    top: Math.max(0, top),
    bottom: Math.max(0, document.documentElement.clientHeight - bottom),
  };
}

/** The inline style that puts a bottom sheet under the order column, keeps its frost inside
 * the column's own line and above what is under the screen, and keeps a step's wide panel below the column's top. */
export const orderSheetPlacement = ({ start, end, top, bottom = 0 }: OrderSheetInsets) => ({
  "--wt-row-actions-sheet-inline-inset": `${start}px ${end}px`,
  "--wt-step-sheet-veil-line": start > 0 ? "var(--wt-field-line-width)" : "0px",
  "--wt-step-sheet-veil-foot": `${bottom}px`,
  ...(top === undefined ? {} : { "--wt-step-sheet-panel-top": `${top}px` }),
});

export function placeOrderSheet(sheet: HTMLElement | null, insets: OrderSheetInsets): void {
  for (const [name, value] of Object.entries(orderSheetPlacement(insets)))
    sheet?.style.setProperty(name, value);
}

export function placeOrderPanels(
  root: HTMLElement | DocumentFragment,
  readInsets: () => OrderSheetInsets,
): void {
  const sheet =
    root.querySelector<HTMLElement>(".table-action-sheet[data-open]") ??
    root
      .querySelector("till-sent-orders")
      ?.shadowRoot?.querySelector<HTMLElement>("[data-sent-more][data-open]") ??
    null;
  const panels = root.querySelectorAll<HTMLElement & { panelInset: number }>("[data-order-panel]");
  const actions = root.querySelectorAll<WtDialog>(
    "[data-table-action-dialog], [data-bill-print-panel]",
  );
  if (sheet === null && panels.length === 0 && actions.length === 0) return;
  const insets = readInsets();
  for (const action of actions)
    action.style.setProperty("--wt-dialog-inset-inline-start", `${insets.start}px`);
  placeOrderSheet(sheet, insets);
  for (const panel of panels) panel.panelInset = insets.start;
}

type PaymentPane =
  | Pick<PayingOrder, "billId" | "surface">
  | Pick<DeferredClosing, "billId" | "from">
  | { billId: string };

/** The order column's insets, as `read` gives them, for a payment screen docked beside it: none on a
 * phone held sideways. */
export function payPaneInsets(host: ReactiveControllerHost) {
  const landscapePhone = new MediaQueryController(host, LANDSCAPE_PHONE);
  return (read: () => OrderSheetInsets): OrderSheetInsets =>
    landscapePhone.matches ? { start: 0, end: 0 } : read();
}

export function payOrderPanePlacement(host: LitElement) {
  const docked = payPaneInsets(host);
  return (payment: PaymentPane | null): OrderSheetInsets =>
    payment === null
      ? { start: 0, end: 0 }
      : docked(() => {
          const root = host.renderRoot;
          if (
            ("surface" in payment && payment.surface === "counter") ||
            ("from" in payment && payment.from === "counter")
          ) {
            const counter = root.querySelector<TillCounterScreen>("till-counter-screen");
            return counter?.store.id === payment.billId
              ? counter.orderSheetInsets
              : { start: 0, end: 0 };
          }
          const table = root.querySelector<TillTableOrderScreen>("till-table-order-screen");
          return table?.orderId === payment.billId ? table.orderSheetInsets : { start: 0, end: 0 };
        });
}

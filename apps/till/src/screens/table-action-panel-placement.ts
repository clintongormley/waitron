import type { WtDialog } from "@waitron/ui";
import { css, type LitElement, type ReactiveController, type ReactiveControllerHost } from "lit";
import type { StyleInfo } from "lit/directives/style-map.js";
import { MediaQueryController } from "@waitron/ui";
import type { DeferredClosing } from "../state/deferred-close.js";
import type { PayingOrder } from "../state/table-pay-quote.js";
import { LANDSCAPE_PHONE, POS_WIDE } from "../widgets/chooser-styles.js";
import { ORDER_COLUMN_WIDTH } from "./order-column-styles.js";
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
 * the column's own line and above what is under the screen and its shadow off what is beside the
 * column, and keeps a step's wide panel below the column's top. */
export const orderSheetPlacement = ({ start, end, top, bottom = 0 }: OrderSheetInsets) => ({
  "--wt-row-actions-sheet-inline-inset": `${start}px ${end}px`,
  "--wt-step-sheet-veil-line": start > 0 ? "var(--wt-field-line-width)" : "0px",
  "--wt-step-sheet-veil-foot": `var(--order-sheet-bar, ${bottom}px)`,
  // A sheet narrower than the column is centred in it, with half the difference on each side.
  "--wt-step-sheet-shadow-clip":
    start > 0
      ? `inset(-100vh calc((100% - ${document.documentElement.clientWidth - start - end}px) / 2))`
      : "none",
  ...(top === undefined ? {} : { "--wt-step-sheet-panel-top": `${top}px` }),
});

export function placeOrderSheet(sheet: HTMLElement | null, insets: OrderSheetInsets): void {
  if (sheet === null) return;
  for (const [name, value] of Object.entries(orderSheetPlacement(insets)))
    sheet.style.setProperty(name, value);
  if (sheet.hasAttribute("bottom-only")) {
    sheet.style.setProperty("--wt-menu-sheet-bottom-offset", `${insets.bottom ?? 0}px`);
    sheet.style.setProperty("--wt-step-sheet-veil-foot", "0px");
  }
}

export function placeOrderPanels(
  root: HTMLElement | DocumentFragment,
  readInsets: () => OrderSheetInsets,
): void {
  const sheet =
    root.querySelector<HTMLElement>(".table-action-sheet[data-open]") ??
    root
      .querySelector("till-sent-orders")
      ?.shadowRoot?.querySelector<HTMLElement>("[data-sent-dish-sheet][data-open]") ??
    null;
  const draftSelector = "[data-draft-dish-sheet][data-open]";
  const draftSheet =
    root.querySelector<HTMLElement>(draftSelector) ??
    [...root.querySelectorAll("till-basket")]
      .map((basket) => basket.renderRoot?.querySelector<HTMLElement>(draftSelector))
      .find((menu) => menu != null) ??
    null;
  const panels = root.querySelectorAll<HTMLElement & { panelInset: number }>("[data-order-panel]");
  const actions = root.querySelectorAll<WtDialog>(
    "[data-table-action-dialog], [data-bill-print-panel]",
  );
  if (sheet === null && draftSheet === null && panels.length === 0 && actions.length === 0) return;
  const insets = readInsets();
  for (const action of actions)
    action.style.setProperty("--wt-dialog-inset-inline-start", `${insets.start}px`);
  placeOrderSheet(sheet, insets);
  placeOrderSheet(draftSheet, insets);
  for (const panel of panels) panel.panelInset = insets.start;
}

/** `"find-bill"`: a step of Find a bill's window, with no order on show to sit over. */
type PaymentPane =
  | Pick<PayingOrder, "billId" | "surface">
  | Pick<DeferredClosing, "billId" | "from">
  | { billId: string }
  | "find-bill";

/** Where a wide till's order column would be, for a payment with no order on show; redraws `host`
 * as the till's screen changes size while the last read placed one. */
function noOrderInsets(host: ReactiveControllerHost) {
  const wide = new MediaQueryController(host, POS_WIDE);
  let placed = false;
  const resized = () => {
    if (placed) host.requestUpdate();
    placed = false;
  };
  host.addController({
    hostConnected: () => window.addEventListener("resize", resized),
    hostDisconnected: () => window.removeEventListener("resize", resized),
  });
  return (): OrderSheetInsets => {
    placed = wide.matches;
    if (!wide.matches) return { start: 0, end: 0 };
    const { clientWidth, clientHeight } = document.documentElement;
    const { upright, sideways } = ORDER_COLUMN_WIDTH;
    return { start: clientWidth - (clientHeight >= clientWidth ? upright : sideways), end: 0 };
  };
}

/** The order column's insets, as `read` gives them, for a payment screen docked beside it: none on a
 * phone held sideways. */
export function payPaneInsets(host: ReactiveControllerHost) {
  const landscapePhone = new MediaQueryController(host, LANDSCAPE_PHONE);
  return (read: () => OrderSheetInsets): OrderSheetInsets =>
    landscapePhone.matches ? { start: 0, end: 0 } : read();
}

export function payOrderPanePlacement(host: LitElement) {
  const docked = payPaneInsets(host);
  const withNoOrder = noOrderInsets(host);
  return (payment: PaymentPane | null): OrderSheetInsets =>
    payment === null
      ? { start: 0, end: 0 }
      : docked(() => {
          if (payment === "find-bill") return withNoOrder();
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

/** Keeps the sheet `host` draws to the order column of the order screen beside it, and follows that
 * column; across the whole screen where the order has no column of its own, as on a phone. */
export class OrderColumnPlace implements ReactiveController {
  readonly #host: LitElement;
  readonly #docked: ReturnType<typeof payPaneInsets>;
  #page?: ParentNode & Node;
  readonly #resized = () => this.#host.requestUpdate();

  constructor(host: LitElement) {
    this.#host = host;
    this.#docked = payPaneInsets(host);
    host.addController(this);
  }

  hostConnected(): void {
    const root = this.#host.getRootNode() as ParentNode & Node;
    // The changed-dish question draws its PIN step inside itself.
    const question = (root as Partial<ShadowRoot>).host?.closest("till-changed-dish-dialog");
    this.#page = (question?.getRootNode() as ShadowRoot | undefined) ?? root;
    this.#page.addEventListener("order-pane-resized", this.#resized);
  }

  hostDisconnected(): void {
    this.#page?.removeEventListener("order-pane-resized", this.#resized);
  }

  get insets(): OrderSheetInsets {
    const screen =
      this.#page?.querySelector("till-table-order-screen") ??
      this.#page?.querySelector("till-counter-screen");
    return this.#docked(() => screen?.orderSheetInsets ?? { start: 0, end: 0 });
  }

  get style(): StyleInfo {
    return orderSheetPlacement(this.insets);
  }
}

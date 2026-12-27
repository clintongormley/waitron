import { orderLabel } from "./order-label.js";
import { orderPreview, orderPreviewStyles } from "./order-preview.js";
import { LitElement, html, nothing, type TemplateResult, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles } from "@waitron/ui";
import { t } from "../i18n/t.js";
import {
  counterFloorRow,
  counterListPayButton,
  counterListRowStyles,
} from "./counter-floor-row.js";
import { orderNumberStyles } from "./order-number.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";

/** A `pay-waiting-order` event's detail: the order, and the mode its payment is taken in. */
export interface PayWaitingOrderDetail {
  id: string;
  serviceMode: CounterWaitingOrder["serviceMode"];
  openOnly?: true;
  ready?: true;
}

export function counterHandOverButton(
  scope: string,
  variant: "primary" | "secondary",
  activate: () => void,
) {
  const label = t("waiting.hand_over");
  return html`<wt-button
    data-waiting-hand-over
    variant=${variant}
    aria-label=${`${label} ${scope}`}
    @click=${activate}
    >${label}</wt-button
  >`;
}

export function waitingScope(order: CounterWaitingOrder): string {
  const label = orderLabel(order);
  return `#${order.orderNumber}${label ? ` ${label}` : ""}`;
}

/**
 * The counter orders still waiting on the counter: sent and not paid, or settled and not handed
 * over (service, ordering and billing design §5, "Counter service"). A pure view that renders
 * nothing when no order waits; the app turns its `hand-over-order` and `pay-waiting-order` events
 * into API calls, its `move-waiting-order` event into the move-to-station dialog.
 */
@customElement("till-counter-waiting")
export class TillCounterWaiting extends LitElement {
  static override styles = [
    baseStyles,
    orderPreviewStyles,
    orderNumberStyles,
    counterListRowStyles,
  ];

  @property({ type: Boolean, reflect: true }) ready = false;
  @property({ type: Number }) now = 0;
  @property({ attribute: false }) orders: CounterWaitingOrder[] = [];
  /** The device's profile allows `take-orders`, which the move route requires. */
  @property({ type: Boolean }) canMoveStation = false;

  @property({ type: Boolean }) canEditKitchenNote = false;

  @state() private expanded: string | null = null;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("orders") && !this.orders.some(({ id }) => id === this.expanded))
      this.expanded = null;
  }

  /** Closes the open order's preview; the floor calls it when an order in another list opens. */
  closePreview(): void {
    this.expanded = null;
  }

  openPreview(id: string): void {
    this.expanded = id;
    this.#emit("waiting-order-open", { id });
  }

  #togglePreview(id: string): void {
    if (this.expanded === id) this.closePreview();
    else this.openPreview(id);
  }

  #emit(type: string, detail: object): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #row(order: CounterWaitingOrder): TemplateResult {
    const scope = waitingScope(order);
    const label = orderLabel(order);
    const pay = order.status === "placed";
    const expanded = this.expanded === order.id;
    const payOrder = (openOnly?: true) =>
      this.#emit("pay-waiting-order", {
        id: order.id,
        serviceMode: order.serviceMode,
        ...(openOnly ? { openOnly } : {}),
        ...(this.ready ? { ready: true } : {}),
      } satisfies PayWaitingOrderDetail);
    const handOver = counterHandOverButton(scope, this.ready ? "secondary" : "primary", () =>
      this.#emit("hand-over-order", { id: order.id }),
    );
    const actions = html`<div class="controls">
      ${
        this.canEditKitchenNote && order.collectedAt === null
          ? html`<wt-button
              data-waiting-kitchen-note
              variant="secondary"
              aria-label=${`${t("waiting.note")} ${scope}`}
              @click=${() => this.#emit("edit-waiting-kitchen-note", { id: order.id })}
              >${t("waiting.note")}</wt-button
            >`
          : nothing
      }
      ${order.canHandOver && !this.ready ? handOver : nothing}
      ${
        this.canMoveStation && order.movableDishes.length > 0
          ? html`<wt-button
              data-waiting-move-station
              variant="secondary"
              aria-label=${`${t("waiting.move_station")} ${scope}`}
              @click=${() => this.#emit("move-waiting-order", { id: order.id })}
              >${t("waiting.move_station")}</wt-button
            >`
          : nothing
      }
    </div>`;
    return counterFloorRow(order, this.now, {
      label,
      collection: order.collection,
      ready: this.ready,
      open: pay
        ? () => payOrder(true)
        : order.closedDeferred
          ? () => this.#togglePreview(order.id)
          : () => this.#emit("open-paid-order", { id: order.id }),
      ...(this.ready
        ? {
            action: pay ? counterListPayButton(order.total, scope, () => payOrder()) : handOver,
          }
        : {
            amount: order.total,
            unpaid: pay || order.closedDeferred,
            unsent: order.collection?.releasedAt === null ? 0 : order.counts.unsent,
          }),
      ...(!order.closedDeferred
        ? {}
        : { preview: { expanded, content: html`${orderPreview(order.items)}${actions}` } }),
      preparationTiming: this.ready ? undefined : order.preparationTiming,
      minutesSince: this.ready ? (order.readyAt ?? order.sentAt ?? null) : (order.sentAt ?? null),
    });
  }

  override render() {
    if (this.orders.length === 0) return nothing;
    return html`
      ${repeat(
        this.orders,
        (order) => order.id,
        (order) => this.#row(order),
      )}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-counter-waiting": TillCounterWaiting;
  }
}

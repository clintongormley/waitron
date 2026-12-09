import { orderLabel } from "./order-label.js";
import { orderPreview, orderPreviewStyles } from "./order-preview.js";
import { LitElement, css, html, nothing, type TemplateResult, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles } from "@waitron/ui";
import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import {
  counterFloorRow,
  counterListPayButton,
  counterListRowStyles,
} from "./counter-floor-row.js";
import { orderNumber, orderNumberStyles } from "./order-number.js";
import { orderCountStyles, orderCounts } from "./order-counts.js";
import type { StringKey } from "../i18n/strings.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";

/** A `pay-waiting-order` event's detail: the order, and the mode its payment is taken in. */
export interface PayWaitingOrderDetail {
  id: string;
  serviceMode: CounterWaitingOrder["serviceMode"];
  openOnly?: true;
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
    orderCountStyles,
    css`
      :host {
        display: block;
      }

      .order {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
        padding: var(--wt-space-2) 0;
        border-bottom: 1px solid var(--wt-color-border);
      }

      .summary {
        display: flex;
        flex: 1 1 auto;
        flex-direction: column;
        gap: var(--wt-space-1);
        min-width: 0;
      }

      .controls {
        display: flex;
        flex: 0 1 auto;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--wt-space-2);
        margin-inline-start: auto;
      }

      .number,
      .state {
        font-weight: var(--wt-font-weight-bold);
      }

      .meta {
        color: var(--wt-color-text-muted);
        font-variant-numeric: tabular-nums;
      }
    `,
    counterListRowStyles,
  ];

  @property({ type: Boolean, reflect: true }) floor = false;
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

  #togglePreview(id: string): void {
    this.expanded = this.expanded === id ? null : id;
    if (this.expanded !== null) this.#emit("waiting-order-open", { id });
  }

  #emit(type: string, detail: object): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #state(order: CounterWaitingOrder): StringKey {
    if (order.closedDeferred) return "waiting.deferred_not_handed_over";
    if (order.status === "settled") return "waiting.paid_not_handed_over";
    return order.collectedAt === null ? "waiting.sent_not_paid" : "waiting.handed_over_not_paid";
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
      } satisfies PayWaitingOrderDetail);
    const handOver = counterHandOverButton(scope, this.ready || pay ? "secondary" : "primary", () =>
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
      ${
        pay
          ? html`<wt-button
              data-waiting-pay
              variant="primary"
              aria-label=${`${t("action.pay")} ${scope}`}
              @click=${() => payOrder()}
              >${t("action.pay")}</wt-button
            >`
          : nothing
      }
      ${order.canHandOver && !this.ready ? handOver : nothing}
      ${
        this.canMoveStation && !pay && order.movableDishes.length > 0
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
    if (this.floor)
      return counterFloorRow(order, this.now, {
        label,
        open: pay ? () => payOrder(true) : () => this.#togglePreview(order.id),
        ...(this.ready
          ? {
              action: pay ? counterListPayButton(order.total, scope, () => payOrder()) : handOver,
            }
          : { amount: order.total, unpaid: pay || order.closedDeferred }),
        ...(pay
          ? {}
          : { preview: { expanded, content: html`${orderPreview(order.items)}${actions}` } }),
        minutesSince: this.ready ? order.readyAt : (order.sentAt ?? null),
      });
    return html`
      <div
        class="order"
        data-waiting-order=${order.id}
        @click=${(event: Event) => {
          if (
            !event
              .composedPath()
              .some((target) => target instanceof Element && target.classList.contains("controls"))
          )
            this.#togglePreview(order.id);
        }}
      >
        <button
          type="button"
          class="summary"
          aria-expanded=${String(expanded)}
          aria-controls=${`preview-${order.id}`}
        >
          <span class="number">${orderNumber(order.orderNumber, order.formerNumbers)}</span>
          ${label ? html`<span class="label">${label}</span>` : nothing}
          <span class="state" data-waiting-state>${t(this.#state(order))}</span>
          <span class="meta">${formatMoney(order.total, currentLocale())}</span>
          ${orderCounts(order.counts)}
        </button>
        ${actions}
        <div class="order-preview" id=${`preview-${order.id}`} ?hidden=${!expanded}>
          ${expanded ? orderPreview(order.items) : nothing}
        </div>
      </div>
    `;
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

import { orderLabel } from "./order-label.js";
import { orderPreview, orderPreviewStyles } from "./order-preview.js";
import { LitElement, css, html, nothing, type TemplateResult, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles } from "@waitron/ui";
import { quantityText } from "./dish-format.js";
import { formatMoney } from "@waitron/shared";
import { countText, currentLocale, t } from "../i18n/t.js";
import { counterFloorRowStyles } from "./counter-floor-row-styles.js";
import { orderNumber, orderNumberStyles } from "./order-number.js";
import { orderCountStyles, orderCounts } from "./order-counts.js";
import type { StringKey } from "../i18n/strings.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";

/** A `pay-waiting-order` event's detail: the order, and the mode its payment is taken in. */
export interface PayWaitingOrderDetail {
  id: string;
  serviceMode: CounterWaitingOrder["serviceMode"];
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
    counterFloorRowStyles,
  ];

  @property({ type: Boolean, reflect: true }) floor = false;
  @property({ type: Boolean, reflect: true }) ready = false;
  @property({ type: Number }) now = 0;
  @property({ attribute: false }) orders: CounterWaitingOrder[] = [];
  /** The device's profile allows `take-orders`, which the move route requires. */
  @property({ type: Boolean }) canMoveStation = false;

  @property({ type: Boolean }) canEditKitchenNote = false;

  @state() private expanded = new Set<string>();

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("orders")) {
      const ids = new Set(this.orders.map((order) => order.id));
      this.expanded = new Set([...this.expanded].filter((id) => ids.has(id)));
    }
  }

  #togglePreview(event: Event, id: string): void {
    if (
      event
        .composedPath()
        .some((target) => target instanceof Element && target.classList.contains("controls"))
    )
      return;
    const next = new Set(this.expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.expanded = next;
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
    const expanded = this.expanded.has(order.id);
    const readyCount =
      this.floor && pay && order.counts.ready > 0
        ? ` · ${countText(order.counts.ready, "order_counts.ready", "order_counts.ready_one")}`
        : nothing;
    const minutes =
      order.readyAt === null
        ? null
        : Math.max(0, Math.floor((this.now - Date.parse(order.readyAt)) / 60_000));
    const handOver = counterHandOverButton(scope, this.ready || pay ? "secondary" : "primary", () =>
      this.#emit("hand-over-order", { id: order.id }),
    );
    const actions = html`<div class="controls">
      ${
        this.canEditKitchenNote && order.collectedAt === null
          ? html`<wt-button
              data-waiting-kitchen-note
              variant="secondary"
              aria-label=${`${t("kitchen_note.title")} ${scope}`}
              @click=${() => this.#emit("edit-waiting-kitchen-note", { id: order.id })}
              >${t("kitchen_note.title")}</wt-button
            >`
          : nothing
      }
      ${
        pay
          ? html`<wt-button
              data-waiting-pay
              variant="primary"
              aria-label=${`${t("action.pay")} ${scope}`}
              @click=${() =>
                this.#emit("pay-waiting-order", {
                  id: order.id,
                  serviceMode: order.serviceMode,
                } satisfies PayWaitingOrderDetail)}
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
              aria-label=${`${t("table.move_station")} ${scope}`}
              @click=${() => this.#emit("move-waiting-order", { id: order.id })}
              >${t("table.move_station")}</wt-button
            >`
          : nothing
      }
    </div>`;
    return html`
      <div
        class="order"
        data-waiting-order=${order.id}
        @click=${(event: Event) => {
          if (!this.floor) this.#togglePreview(event, order.id);
        }}
      >
        <button
          type="button"
          class="summary"
          aria-expanded=${String(expanded)}
          aria-controls=${`preview-${order.id}`}
          @click=${(event: Event) => {
            if (this.floor) this.#togglePreview(event, order.id);
          }}
        >
          <span class="number"
            >${orderNumber(order.orderNumber, order.formerNumbers, this.floor)}${this.floor && label ? ` · ${label}` : nothing}${
              this.ready && minutes !== null
                ? html` <span class="elapsed"
                    >${t("counter.floor_minutes").replace("{n}", String(minutes))}</span
                  >`
                : nothing
            }</span
          >
          ${!this.floor && label ? html`<span class="label">${label}</span>` : nothing}
          ${
            this.ready
              ? order.items.length === 0
                ? nothing
                : html`<span class="state"
                    >${order.items.map(({ quantity, name }) => `${quantityText(quantity)} ${name}`).join(" · ")}</span
                  >`
              : html` <span class="state" data-waiting-state
                    >${this.floor ? `${countText(order.counts.ordered, "order_counts.items", "order_counts.items_one")} · ` : nothing}${t(this.#state(order))}${readyCount}</span
                  >
                  <span class="meta">${formatMoney(order.total, currentLocale())}</span>
                  ${this.floor ? nothing : orderCounts(order.counts)}`
          }
        </button>
        ${this.ready ? html`<div class="controls">${handOver}</div>` : this.floor ? nothing : actions}
        <div class="order-preview" id=${`preview-${order.id}`} ?hidden=${!expanded}>
          ${expanded ? html`${orderPreview(order.items)}${this.floor ? actions : nothing}` : nothing}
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

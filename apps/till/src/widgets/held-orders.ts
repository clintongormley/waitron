import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { repeat } from "lit/directives/repeat.js";
import {
  counterFloorRow,
  counterListPayButton,
  counterListRowStyles,
} from "./counter-floor-row.js";
import { orderLabel } from "./order-label.js";
import { orderPreview, orderPreviewStyles } from "./order-preview.js";
import { LitElement, css, html, nothing, type TemplateResult, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, renderFloorChips } from "@waitron/ui";
import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import { trackDialog } from "./track-dialog.js";
import { seatedRead, type SeatedRead } from "./table-targets.js";
import { pickableTables, tablePicker, tablePickerStyles } from "./table-picker.js";
import { amountToPay, billName, paidInPart } from "../state/bill-state.js";
import { signalChipStyles, signalChips } from "./signal-chips.js";
import { orderNumber, orderNumberStyles } from "./order-number.js";
import { orderCountStyles, orderCounts } from "./order-counts.js";
import type { HeldOrderSummary } from "../api/orders-api.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

export interface MoveHeldOrderDetail {
  orderId: string;
  tableId: string;
  /** Who the picker showed at the table, which the move sends as read there. */
  seated: SeatedRead;
  prompt?: object;
}

export interface HeldRelocationOpenDetail {
  orderId: string;
  table: TableState;
  prompt: object;
  ready: () => void;
}

/** A table bill is named by its place in the table screen's bill wording ({@link billName}). */
function heldLabel(order: HeldOrderSummary): string | null {
  if (order.partyId === null) return orderLabel(order);
  return order.tableLabel === undefined ? order.billName : billName(order.tableLabel, order);
}

@customElement("till-held-orders")
export class TillHeldOrders extends LitElement {
  static override styles = [
    baseStyles,
    emptyReadMessageStyles,
    orderPreviewStyles,
    tablePickerStyles,
    signalChipStyles,
    orderNumberStyles,
    orderCountStyles,
    actionChoiceStyles,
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

      .number {
        font-weight: var(--wt-font-weight-bold);
      }

      .label {
        color: var(--wt-color-text);
      }

      .meta {
        color: var(--wt-color-text-muted);
        font-variant-numeric: tabular-nums;
      }

      .signals {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
    `,
    counterListRowStyles,
  ];

  @property({ type: Boolean, reflect: true }) floor = false;
  @property({ type: Boolean }) ready = false;
  @property({ type: Number }) now = 0;
  @property({ attribute: false }) orders: HeldOrderSummary[] = [];
  /** The floor, which the app reads again when a picker opens. */
  @property({ attribute: false }) tables: TableState[] = [];
  @property({ attribute: false }) zones: FloorZone[] = [];

  @state() private moving: HeldOrderSummary | null = null;

  focusMove(orderId: string): void {
    const button = [...this.renderRoot.querySelectorAll<HTMLElement>(".move")].find(
      (candidate) => candidate.dataset.orderId === orderId,
    );
    button?.shadowRoot?.querySelector<HTMLButtonElement>("button")?.focus();
  }

  chooseMoveTableAgain(orderId: string): void {
    const order = this.orders.find(({ id }) => id === orderId);
    if (this.isConnected && this.moving === null && order?.partyId === null)
      this.#openPicker(order);
  }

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

  #emit(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #relocationPrompt: object | null = null;

  #openPicker(order: HeldOrderSummary): void {
    this.#relocationPrompt = null;
    this.moving = order;
    this.#emit("move-held-order-open", undefined);
  }

  #closePicker(): void {
    this.#relocationPrompt = null;
    this.moving = null;
  }

  #pick(table: TableState): void {
    const order = this.moving;
    if (order === null) return;
    const prompt = {};
    this.#relocationPrompt = prompt;
    const ready = () => {
      if (!this.isConnected || this.moving !== order || this.#relocationPrompt !== prompt) return;
      this.#send(table);
    };
    const event = new CustomEvent<HeldRelocationOpenDetail>("held-relocation-open", {
      detail: { orderId: order.id, table, prompt, ready },
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    if (this.dispatchEvent(event)) {
      this.#relocationPrompt = null;
      this.#send(table);
    }
  }

  #send(table: TableState): void {
    const order = this.moving;
    if (order === null) return;
    const prompt = this.#relocationPrompt;
    this.#closePicker();
    this.#emit("move-held-order", {
      orderId: order.id,
      tableId: table.id,
      seated: seatedRead(table),
      ...(prompt === null ? {} : { prompt }),
    } satisfies MoveHeldOrderDetail);
  }

  #scope(order: HeldOrderSummary): string {
    const label = heldLabel(order);
    return `#${order.orderNumber}${label ? ` ${label}` : ""}`;
  }

  #meta(order: HeldOrderSummary): string {
    const parts = [formatMoney(order.total, currentLocale())];
    if (paidInPart(order))
      parts.push(
        t("table.bill_to_pay").replace("{amount}", () =>
          formatMoney(amountToPay(order.outstanding), currentLocale()),
        ),
      );
    return parts.join(" · ");
  }

  #signals(order: HeldOrderSummary): TemplateResult | typeof nothing {
    const chips = signalChips(order.signals.filter((signal) => signal.kind !== "ready"));
    return chips.length === 0
      ? nothing
      : html`<span class="signals">${renderFloorChips(chips)}</span>`;
  }

  #row(order: HeldOrderSummary): TemplateResult {
    const scope = this.#scope(order);
    const label = heldLabel(order);
    if (this.floor) {
      const parked = order.sentAt == null;
      const open = () => this.#emit("retrieve-order", { id: order.id });
      return counterFloorRow(order, this.now, {
        label,
        open,
        menu: this.#floorActions(order, scope, parked),
        ...(this.ready
          ? { action: counterListPayButton(amountToPay(order.outstanding), scope, open) }
          : {
              amount: order.total,
              ...(paidInPart(order) ? { amountDue: amountToPay(order.outstanding) } : {}),
            }),
        minutesSince: this.ready ? (order.readyAt ?? null) : (order.sentAt ?? null),
        unpaid: !parked && !this.ready,
      });
    }
    const expanded = this.expanded.has(order.id);
    return html`
      <div class="order" @click=${(event: Event) => this.#togglePreview(event, order.id)}>
        <button
          type="button"
          class="summary"
          aria-expanded=${String(expanded)}
          aria-controls=${`preview-${order.id}`}
        >
          <span class="number">${orderNumber(order.orderNumber, order.formerNumbers)}</span>
          ${label ? html`<span class="label">${label}</span>` : nothing}
          <span class="meta">${this.#meta(order)}</span>
          ${orderCounts(order.counts)} ${this.#signals(order)}
        </button>
        ${this.#actions(order, scope)}
        <div class="order-preview" id=${`preview-${order.id}`} ?hidden=${!expanded}>
          ${expanded ? orderPreview(order.items) : nothing}
        </div>
      </div>
    `;
  }

  #actions(order: HeldOrderSummary, scope: string): TemplateResult {
    return html`
      <div class="controls">
        <wt-button
          class="retrieve"
          variant="primary"
          aria-label=${`${t("held.retrieve")} ${scope}`}
          @click=${() => this.#emit("retrieve-order", { id: order.id })}
        >
          ${t("held.retrieve")}
        </wt-button>
        ${
          order.partyId === null
            ? html`<wt-button
                class="move"
                data-order-id=${order.id}
                variant="secondary"
                aria-label=${`${t("held.move_to_table")} ${scope}`}
                @click=${() => this.#openPicker(order)}
              >
                ${t("held.move_to_table")}
              </wt-button>`
            : nothing
        }
        <wt-button
          class="discard"
          variant="danger"
          aria-label=${`${t("held.discard")} ${scope}`}
          @click=${() => this.#emit("discard-order", { id: order.id })}
        >
          ${t("held.discard")}
        </wt-button>
      </div>
    `;
  }

  #floorActions(order: HeldOrderSummary, scope: string, parked: boolean): TemplateResult {
    return html`<wt-row-actions
      class="move"
      data-order-id=${order.id}
      label=${`${t("table.bill_actions")} ${scope}`}
      align="end"
    >
      <div role="menu">
        <button
          type="button"
          role="menuitem"
          data-row-choice
          @click=${() => this.#openPicker(order)}
        >
          ${t("held.move_to_table")}
        </button>
        ${
          parked
            ? html`<button
                type="button"
                role="menuitem"
                data-row-choice
                @click=${() => this.#emit("discard-order", { id: order.id })}
              >
                ${t("held.discard")}
              </button>`
            : nothing
        }
      </div>
    </wt-row-actions>`;
  }

  #picker(order: HeldOrderSummary): TemplateResult {
    return html`<wt-dialog
      ${trackDialog()}
      data-table-picker
      .open=${true}
      .heading=${t("table.move_bill_heading").replace("{bill}", () => this.#scope(order))}
      @wt-close=${() => this.#closePicker()}
    >
      ${tablePicker(pickableTables(this.tables, this.zones), (picked) => this.#pick(picked), {
        empty: t("held.no_tables"),
        zones: this.zones,
      })}
      <wt-button
        slot="footer"
        data-picker-cancel
        variant="secondary"
        @click=${() => this.#closePicker()}
      >
        ${t("action.cancel")}
      </wt-button>
    </wt-dialog>`;
  }

  override render() {
    const moving = this.moving;
    return html`
      ${
        this.orders.length === 0
          ? emptyReadMessage(t("held.empty"))
          : repeat(
              this.orders,
              (order) => order.id,
              (order) => this.#row(order),
            )
      }
      ${moving === null ? nothing : this.#picker(moving)}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-held-orders": TillHeldOrders;
  }
}

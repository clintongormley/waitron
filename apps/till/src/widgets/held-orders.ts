import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { repeat } from "lit/directives/repeat.js";
import {
  counterFloorRow,
  counterListPayButton,
  counterListRowStyles,
} from "./counter-floor-row.js";
import { orderLabelFor } from "../state/counter-paid-settlement.js";
import { orderLabel } from "./order-label.js";
import { orderPreviewStyles } from "./order-preview.js";
import { parkedRow, parkedRowStyles } from "./parked-row.js";
import { css, LitElement, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { trackDialog } from "./track-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { seatedRead, type SeatedRead } from "./table-targets.js";
import { pickableTables, tablePicker, tablePickerStyles } from "./table-picker.js";
import { amountToPay, paidInPart } from "../state/bill-state.js";
import { orderNumberStyles } from "./order-number.js";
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

@customElement("till-held-orders")
export class TillHeldOrders extends LitElement {
  static override styles = [
    baseStyles,
    orderPreviewStyles,
    tablePickerStyles,
    orderNumberStyles,
    actionChoiceStyles,
    counterListRowStyles,
    parkedRowStyles,
    css`
      .parked {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--wt-space-2);
        padding: var(--wt-space-1) var(--wt-space-3);
      }
    `,
  ];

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

  #label(order: HeldOrderSummary): string | null {
    return orderLabel(order.sentAt == null ? { ...order, label: null } : order);
  }

  #row(order: HeldOrderSummary): TemplateResult {
    const parked = order.sentAt == null;
    const label = this.#label(order);
    const scope = `#${order.orderNumber}${label ? ` ${label}` : ""}`;
    const open = (pay?: true) =>
      this.#emit("retrieve-order", {
        id: order.id,
        ...(this.ready ? { ready: true } : {}),
        ...(pay ? { pay } : {}),
      });
    if (parked && !this.ready)
      return html`<div class="parked">
        ${parkedRow(order, this.now, () => open())} ${this.#rowActions(order, scope, true)}
      </div>`;
    return counterFloorRow(order, this.now, {
      label,
      open: () => open(),
      menu: this.#rowActions(order, scope, parked),
      ...(this.ready
        ? { action: counterListPayButton(amountToPay(order.outstanding), scope, () => open(true)) }
        : {
            amount: order.total,
            ...(paidInPart(order) ? { outstanding: amountToPay(order.outstanding) } : {}),
          }),
      preparationTiming: this.ready ? undefined : order.preparationTiming,
      minutesSince: this.ready ? (order.readyAt ?? order.sentAt ?? null) : (order.sentAt ?? null),
      unpaid: !parked && !this.ready,
    });
  }

  #rowActions(order: HeldOrderSummary, scope: string, parked: boolean): TemplateResult {
    return html`<wt-row-actions
      class="move"
      data-order-id=${order.id}
      label=${`${t("table.bill_actions")} ${scope}`}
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
    const label = this.#label(order);
    const bill = `${orderLabelFor(order.orderNumber)}${label ? ` · ${label}` : ""}`;
    return html`<wt-dialog
      ${trackDialog()}
      data-table-picker
      .open=${true}
      .heading=${t("table.move_bill_heading").replace("{bill}", () => bill)}
      @wt-close=${() => this.#closePicker()}
    >
      ${tablePicker(pickableTables(this.tables, this.zones), (picked) => this.#pick(picked), {
        empty: t("held.no_tables"),
        zones: this.zones,
      })}
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          data-picker-cancel
          variant="secondary"
          @click=${() => this.#closePicker()}
        >
          ${t("action.cancel")}
        </wt-button>
      </wt-form-actions>
    </wt-dialog>`;
  }

  override render() {
    const moving = this.moving;
    return html`
      ${repeat(
        this.orders,
        (order) => order.id,
        (order) => this.#row(order),
      )}
      ${moving === null ? nothing : this.#picker(moving)}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-held-orders": TillHeldOrders;
  }
}

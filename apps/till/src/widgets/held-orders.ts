import { counterHandOverButton } from "./counter-waiting.js";
import { compareDecimal, decimal } from "@waitron/shared";
import { parkedDetail, parkedRowStyles } from "./parked-row.js";
import { repeat } from "lit/directives/repeat.js";
import {
  counterFloorRow,
  counterListPayButton,
  counterListRowStyles,
} from "./counter-floor-row.js";
import { orderLabelFor } from "../state/counter-paid-settlement.js";
import { heldOrderLabel } from "./order-label.js";
import { orderPreviewStyles } from "./order-preview.js";
import { LitElement, html, nothing, type TemplateResult } from "lit";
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

export function moveTitle(order: HeldOrderSummary) {
  const label = heldOrderLabel(order);
  return `${orderLabelFor(order.orderNumber)}${label ? ` · ${label}` : ""}`;
}

interface MovingOrder {
  id: string;
  bill: string;
  focus?: () => void;
}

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
    counterListRowStyles,
    parkedRowStyles,
  ];

  @property({ type: Boolean }) ready = false;
  @property({ type: Number }) now = 0;
  @property({ attribute: false }) orders: HeldOrderSummary[] = [];
  /** The floor, which the app reads again when a picker opens. */
  @property({ attribute: false }) tables: TableState[] = [];
  @property({ attribute: false }) zones: FloorZone[] = [];

  @state() private moving: MovingOrder | null = null;

  focusMove(orderId: string): void {
    if (this.lastMove?.id === orderId) this.lastMove.focus?.();
  }

  chooseMoveTableAgain(orderId: string): void {
    if (this.isConnected && this.moving === null && this.lastMove?.id === orderId)
      this.openPicker(this.lastMove);
  }

  #emit(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #relocationPrompt: object | null = null;

  private lastMove?: MovingOrder;

  openPicker(order: MovingOrder): void {
    this.lastMove = order;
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

  #row(order: HeldOrderSummary): TemplateResult {
    const parked = order.sentAt == null;
    const label = heldOrderLabel(order);
    const scope = `#${order.orderNumber}${label ? ` ${label}` : ""}`;
    const open = (pay?: true, handOver?: true) =>
      this.#emit("retrieve-order", {
        id: order.id,
        ...(this.ready ? { ready: true } : {}),
        ...(pay ? { pay } : {}),
        ...(handOver ? { handOver } : {}),
      });
    return counterFloorRow(order, this.now, {
      label,
      open: () => open(),
      ...(this.ready
        ? {
            action:
              compareDecimal(decimal(order.outstanding), decimal("0")) < 0
                ? counterHandOverButton(scope, "primary", () => open(undefined, true))
                : counterListPayButton(amountToPay(order.outstanding), scope, () => open(true)),
          }
        : {
            amount: order.total,
            ...(paidInPart(order)
              ? { outstanding: parked ? order.outstanding : amountToPay(order.outstanding) }
              : {}),
          }),
      ...(parked && !this.ready ? { detail: parkedDetail(order, this.now) } : {}),
      preparationTiming: this.ready ? undefined : order.preparationTiming,
      minutesSince: this.ready ? (order.readyAt ?? order.sentAt ?? null) : (order.sentAt ?? null),
      unpaid: !parked && !this.ready,
    });
  }

  #picker({ bill }: MovingOrder): TemplateResult {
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

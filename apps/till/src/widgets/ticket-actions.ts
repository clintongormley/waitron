import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-icon.js";
import { refundRow } from "../screens/till-receipt-screen.js";
import "../screens/till-receipt-full-invoice.js";
import { t } from "../i18n/t.js";
import { standsAsFullInvoice } from "../screens/ticket-delivery.js";
import type { TransactionReceipt } from "../api/payments-api.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import type { TillReceiptFullInvoice } from "../screens/till-receipt-full-invoice.js";
import type { CustomerChangeApi, CustomerChangeView } from "../api/customer-change-api.js";

export type CustomerChangeReadApi = Pick<CustomerChangeApi, "readCustomerChange">;

export interface CustomerChangeOpen {
  saleId: string;
  view: CustomerChangeView;
}

/** A past full invoice's Change customer, offered only where its read offers it. */
@customElement("till-receipt-customer-change")
export class TillReceiptCustomerChange extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) api?: CustomerChangeReadApi;
  @property() saleId = "";
  /** The receipt the ticket shows; a new one, even for the same sale, is read again. */
  @property({ attribute: false }) receipt?: object;
  @state() private view: CustomerChangeView | null = null;
  #reading = 0;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("saleId") || changed.has("api") || changed.has("receipt")) this.read();
  }

  read(): void {
    const reading = ++this.#reading;
    this.view = null;
    const { api, saleId } = this;
    if (api === undefined || saleId === "") return;
    api.readCustomerChange(saleId).then(
      (view) => {
        if (reading === this.#reading) this.view = view;
      },
      () => {
        if (reading === this.#reading) this.view = null;
      },
    );
  }

  #open(view: CustomerChangeView): void {
    this.dispatchEvent(
      new CustomEvent<CustomerChangeOpen>("customer-change-open", {
        detail: { saleId: this.saleId, view },
        bubbles: true,
        composed: true,
      }),
    );
  }

  protected override render() {
    const view = this.view;
    if (view === null || !view.offered) return nothing;
    return html`<wt-choice-tile
      size="row"
      check-position="none"
      data-customer-change
      .label=${t("customer_change.title")}
      @click=${() => this.#open(view)}
      ><wt-icon slot="leading" name="page"></wt-icon
    ></wt-choice-tile>`;
  }
}

export interface TicketActions {
  result: TransactionReceipt;
  /** The print actions row, holding Print again unless a printer is chosen. */
  printActions: unknown;
  /** Print again on its own row, when a printer is chosen. */
  printAgain: unknown;
  fullInvoiceApi?: TillReceiptFullInvoice["api"];
  customerChangeApi?: CustomerChangeReadApi;
  saleId: string;
  fullInvoiceMade: string;
  refundable: boolean;
  refundableTenders: RefundableTender[];
  /** Sends `give-back-open` from the Refund row. */
  host: EventTarget;
}

/** A past receipt's actions, under it in Find a bill. */
export function ticketActions(a: TicketActions) {
  const r = a.result;
  const giveBack = () =>
    a.host.dispatchEvent(new CustomEvent("give-back-open", { bubbles: true, composed: true }));
  return html`${a.printActions} ${a.printAgain}
  ${
    r.invoiceType === "F2" && r.credits === undefined
      ? html`<till-receipt-full-invoice
          .api=${a.fullInvoiceApi}
          .saleId=${a.saleId}
          .made=${a.fullInvoiceMade}
        ></till-receipt-full-invoice>`
      : nothing
  }
  ${
    standsAsFullInvoice(r)
      ? html`<till-receipt-customer-change
          .api=${a.customerChangeApi}
          .saleId=${a.saleId}
          .receipt=${r}
        ></till-receipt-customer-change>`
      : nothing
  }
  ${a.refundable ? refundRow(a.refundableTenders, giveBack) : nothing}`;
}

declare global {
  interface HTMLElementTagNameMap {
    "till-receipt-customer-change": TillReceiptCustomerChange;
  }
}

import { html, nothing } from "lit";
import type { closedBillHistory } from "./bill-payments-list.js";
import { refundRow } from "../screens/till-receipt-screen.js";
import "../screens/till-receipt-full-invoice.js";
import "../screens/till-receipt-customer-change.js";
import { standsAsFullInvoice } from "../screens/ticket-delivery.js";
import type { TransactionReceipt } from "../api/payments-api.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import type { TillReceiptFullInvoice } from "../screens/till-receipt-full-invoice.js";
import type { CustomerChangeReadApi } from "../screens/till-receipt-customer-change.js";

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
  /** Draws Pay on a finished bill that owes again. */
  history?: ReturnType<typeof closedBillHistory>;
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
  ${a.refundable ? refundRow(a.refundableTenders, giveBack) : nothing} ${a.history?.payButton()}`;
}

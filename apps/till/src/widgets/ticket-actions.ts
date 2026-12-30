import { html, nothing } from "lit";
import type { closedBillHistory } from "./bill-payments-list.js";
import { refundRow, reopenRow } from "../screens/till-receipt-screen.js";
import "../screens/till-receipt-full-invoice.js";
import "../screens/till-receipt-customer-change.js";
import { standsAsFullInvoice } from "../screens/ticket-delivery.js";
import type { TransactionReceipt } from "../api/payments-api.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import type { TillReceiptFullInvoice } from "../screens/till-receipt-full-invoice.js";
import type { CustomerChangeReadApi } from "../screens/till-receipt-customer-change.js";

/** The receipt the rows act on; it sends `give-back-open` from the Refund row. */
export interface TicketActions extends EventTarget {
  result: TransactionReceipt;
  fullInvoiceApi?: TillReceiptFullInvoice["api"];
  customerChangeApi?: CustomerChangeReadApi;
  saleId: string;
  fullInvoiceMade: string;
  refundable: boolean;
  refundableTenders: RefundableTender[];
  /** Draws Pay on a finished bill that owes again. */
  history?: ReturnType<typeof closedBillHistory>;
  /** Reopens its bill, which is then where its refund is; undefined unless the box says it may be
   * reopened here. */
  reopen?: (() => void) | undefined;
}

/** A past receipt's actions, under it in Find a bill. */
export function ticketActions(
  a: TicketActions,
  { printActions, printAgain }: { printActions: unknown; printAgain: unknown },
) {
  const r = a.result;
  const giveBack = () =>
    a.dispatchEvent(new CustomEvent("give-back-open", { bubbles: true, composed: true }));
  return html`${printActions} ${printAgain}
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
  ${a.reopen ? reopenRow(a.reopen) : nothing}
  ${a.refundable && !a.reopen ? refundRow(a.refundableTenders, giveBack) : nothing}
  ${a.history?.payButton()}`;
}

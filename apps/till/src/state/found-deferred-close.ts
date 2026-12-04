import type { BillLookupRow } from "../api/find-bill-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { TillSaleResult } from "../api/payments-api.js";
import type { CloseDeferredResult } from "../api/deferred-close-types.js";
import type { DeferredClosing } from "./deferred-close.js";
import type { DeferredSend } from "./till-app-types.js";

export interface FoundDeferredPorts {
  open(open: Pick<DeferredClosing, "from" | "bill" | "visit" | "label" | "expectedEdit">): void;
  session(): number;
  /** The closed bill's documents window. */
  show(ticket: TillSaleResult, open: DeferredClosing): Promise<void>;
  /** Reads the bill again into Find a bill's collection window. */
  reopen(billId: string): Promise<void>;
  say(error: "deferred_close.ticket_unread"): void;
}

/** A bill whose guests left without paying, closed as a deferred payment from Find a bill's
 * collection window. */
export class FoundDeferredClose {
  readonly #ports: FoundDeferredPorts;
  constructor(ports: FoundDeferredPorts) {
    this.#ports = ports;
  }

  /** Opens the pay-later window on the collection window's bill, named as that window names it. */
  open(bill: BillLookupRow | null, expectedEdit: BillEditExpected | null | undefined): void {
    if (bill?.deferred === undefined) return;
    this.#ports.open({
      from: "found",
      bill: bill.deferred,
      visit: this.#ports.session(),
      label: [bill.invoiceNumber ?? bill.orderNumber, bill.label].filter(Boolean).join(" "),
      expectedEdit: expectedEdit ?? null,
    });
  }

  async closed(open: DeferredClosing, send: DeferredSend): Promise<void> {
    let ticket;
    try {
      ticket = await send.api.getFiledTicket(open.billId);
    } catch {
      // The bill is closed: nothing is sent again.
      if (send.live()) this.#ports.say("deferred_close.ticket_unread");
      return;
    }
    if (send.same()) await this.#ports.show(ticket, open);
  }

  /** Back to the collection window. After a send with no answer the closure is read first, since
   * the single-bill read refuses a settled table bill: a close this window sent is its answer. */
  async cancel(open: DeferredClosing, send: DeferredSend): Promise<void> {
    if (!send.live()) return;
    if (open.reread) {
      let closure: CloseDeferredResult | null = null;
      try {
        ({ closure } = await send.api.getDeferredClosure(open.billId));
      } catch {
        // Read the bill instead.
      }
      if (!send.live()) return;
      if (closure !== null && open.sent.includes(closure.submissionId.toLowerCase()))
        return await this.closed(open, send);
    }
    await this.#ports.reopen(open.billId);
  }
}

import type { BillLookupRow } from "../api/find-bill-api.js";
import type { TillSaleResult } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { sentClosure, type DeferredClosing } from "./deferred-close.js";
import type { DeferredSend } from "./till-app-types.js";

export interface FoundDeferredPorts {
  open(
    open: Pick<DeferredClosing, "from" | "bill" | "visit" | "label" | "expectedEdit" | "selection">,
  ): void;
  session(): number;
  /** The closed bill's documents window, or its invoice's newest version. */
  show(ticket: TillSaleResult, open: DeferredClosing): Promise<void>;
  /** Reads the bill again into Find a bill's collection window. */
  reopen(billId: string, unanswered?: StringKey): Promise<void>;
  say(error: "deferred_close.ticket_unread"): void;
}

/** A bill closed as a deferred payment from Find a bill's collection window. */
export class FoundDeferredClose {
  readonly #ports: FoundDeferredPorts;
  #selection = 0;
  constructor(ports: FoundDeferredPorts) {
    this.#ports = ports;
  }

  /** A bill, transaction or correction was opened in Find a bill: a pay-later window opened
   * earlier no longer acts on screen. Leaving Find a bill does not count: as on the Counter and
   * table paths, a late answer still opens the documents window. */
  selected(): void {
    this.#selection++;
  }

  #current(open: DeferredClosing): boolean {
    return open.selection === this.#selection;
  }

  /** Opens the pay-later window on the collection window's bill, named as that window names it. */
  open(bill: BillLookupRow | null): void {
    if (bill?.deferred === undefined) return;
    this.#ports.open({
      from: "found",
      bill: bill.deferred.bill,
      visit: this.#ports.session(),
      label: [bill.invoiceNumber ?? bill.orderNumber, bill.label].filter(Boolean).join(" "),
      expectedEdit: bill.deferred.expectedEdit,
      selection: this.#selection,
    });
  }

  async closed(open: DeferredClosing, send: DeferredSend): Promise<void> {
    let ticket;
    try {
      ticket = await send.api.getFiledTicket(open.billId);
    } catch {
      // The bill is closed: nothing is sent again.
      if (send.live() && this.#current(open)) this.#ports.say("deferred_close.ticket_unread");
      return;
    }
    if (send.same() && this.#current(open)) await this.#ports.show(ticket, open);
  }

  async reopen(open: DeferredClosing, send: DeferredSend, unanswered: StringKey): Promise<void> {
    if (send.live() && this.#current(open)) await this.#ports.reopen(open.billId, unanswered);
  }

  /** Back to the collection window. After a send with no answer the closure is read first, since
   * the single-bill read refuses a settled table bill: a close this window sent is its answer. */
  async cancel(open: DeferredClosing, send: DeferredSend): Promise<void> {
    if (!send.live() || !this.#current(open)) return;
    if (open.reread) {
      const closure = await sentClosure(send.api, open.billId, () => open.sent);
      if (!send.live() || !this.#current(open)) return;
      if (closure !== null) return await this.closed(open, send);
    }
    await this.#ports.reopen(open.billId);
  }
}

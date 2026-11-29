import { isNetworkFailure } from "../api/client.js";
import { limited, pause } from "./draft-sync.js";
import type { BillPaying } from "./table-pay-quote.js";

/** The box answered with a refusal, so nothing was saved. No answer, or `server.internal`, may
 * follow a write the box made. */
export function definitelyRefused(error: unknown): boolean {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return !isNetworkFailure(error) && typeof code === "string" && code !== "server.internal";
}

/** `work`'s answer, or undefined once `ms` pass without one. */
export async function withinLimit<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  const limit = limited(ms);
  try {
    return await Promise.race([work, pause(limit.signal).then(() => undefined)]);
  } finally {
    limit.done();
  }
}

export function payBlocked(open: BillPaying): boolean {
  return open.busy || open.invoiceHold !== undefined;
}

/** A write keeps the dialog busy; a read again keeps its payments off. */
export function payHoldShown(open: BillPaying): {
  busy: boolean;
  reread: "reading" | "failed" | null;
} {
  const hold = open.invoiceHold;
  return {
    busy: open.busy || hold === "writing",
    reread: hold === "reading" || hold === "failed" ? hold : null,
  };
}

function withHold(open: BillPaying, hold: BillPaying["invoiceHold"]): BillPaying {
  const next = { ...open, invoiceHold: hold };
  if (hold === undefined) delete next.invoiceHold;
  return next;
}

/**
 * Pay takes no payment on a bill from the start of an invoice write made from Pay until the till
 * has read what the box holds for it: the box issues the type it holds, whatever Pay showed. The
 * hold belongs to the bill, so a Pay window opened on it meanwhile is held too. A bill whose read
 * again failed, or whose write ended with no Pay open, holds each Pay window this till opens on it
 * until a read again succeeds.
 */
export class PayInvoiceHold {
  #write?: { turn: object; billId: string };
  /** Each bill whose choice Pay has not shown: its latest read again, or null once it failed. */
  readonly #unread = new Map<string, object | null>();

  constructor(
    private readonly host: {
      current(): BillPaying | null;
      show(open: BillPaying): void;
      /** Reads the order of Pay `open` again into the screen; false when it could not be read. */
      read(open: BillPaying): Promise<boolean>;
    },
  ) {}

  #hold(billId: string): BillPaying["invoiceHold"] {
    if (this.#write?.billId === billId) return "writing";
    if (!this.#unread.has(billId)) return undefined;
    return this.#unread.get(billId) === null ? "failed" : "reading";
  }

  #showBill(billId: string): void {
    const now = this.host.current();
    if (now?.billId === billId) this.host.show(withHold(now, this.#hold(billId)));
  }

  /** A Pay window opening, held while its bill is. */
  opened(open: BillPaying): BillPaying {
    const hold = this.#hold(open.billId);
    return hold === undefined ? open : withHold(open, hold);
  }

  /** Holds the bill of Pay window `id`; answers the write's turn, for {@link end}. */
  start(id: number | undefined): object {
    const turn = {};
    const now = this.host.current();
    if (id === undefined || now?.id !== id) return turn;
    this.#write = { turn, billId: now.billId };
    this.#showBill(now.billId);
    return turn;
  }

  /** `reached`: the write may have reached the box, so what it holds is read before Pay goes. */
  async end(_id: number | undefined, turn: object, reached: boolean): Promise<void> {
    const write = this.#write;
    if (write?.turn !== turn) return;
    this.#write = undefined;
    if (!reached) return this.#showBill(write.billId);
    if (this.host.current()?.billId === write.billId) return this.reread(write.billId);
    this.#unread.set(write.billId, null);
  }

  /** Reads bill `billId` again through the Pay window open on it. */
  async reread(billId: string): Promise<void> {
    const open = this.host.current();
    if (open?.billId !== billId) return;
    const turn = {};
    this.#unread.set(billId, turn);
    this.#showBill(billId);
    const read = await this.host.read(open);
    if (this.#unread.get(billId) !== turn) return;
    if (read) this.#unread.delete(billId);
    else this.#unread.set(billId, null);
    this.#showBill(billId);
  }
}

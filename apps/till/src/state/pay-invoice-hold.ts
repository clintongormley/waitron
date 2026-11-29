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

/** A write's place in {@link PayInvoiceHold}; one made outside a Pay window holds nothing. */
export type HoldTurn = { billId?: string; window?: number; ended?: true };

/**
 * Pay takes no payment on a bill from the start of an invoice write made from Pay until the till
 * has read what the box holds for it: the box issues the type it holds, whatever Pay showed. Writes
 * on a bill that overlap hold it until the last of them ends; if any of them may have reached the
 * box, the bill is then read again through the Pay window open on it, or, with none open, marked
 * failed. Only the window that started a running write shows it as busy; any other window on the
 * bill shows it as reading, so it can close. A failed bill stays held until a read again succeeds.
 */
export class PayInvoiceHold {
  /** Each bill's running writes: the windows that started them, and whether any write that
   * overlapped them may have reached the box. */
  readonly #writes = new Map<string, { windows: number[]; reached: boolean }>();
  /** Each bill read again or to be read again: its latest read again, or null once that failed. */
  readonly #unread = new Map<string, object | null>();

  constructor(
    private readonly host: {
      current(): BillPaying | null;
      show(open: BillPaying): void;
      /** Reads bill `billId` again into the screen; false when it could not be read. */
      read(billId: string): Promise<boolean>;
    },
  ) {}

  #hold(billId: string, window: number): BillPaying["invoiceHold"] {
    const writes = this.#writes.get(billId);
    if (writes !== undefined) return writes.windows.includes(window) ? "writing" : "reading";
    if (!this.#unread.has(billId)) return undefined;
    return this.#unread.get(billId) === null ? "failed" : "reading";
  }

  #showBill(billId: string): void {
    const now = this.host.current();
    if (now?.billId === billId) this.host.show(withHold(now, this.#hold(billId, now.id)));
  }

  /** A Pay window opening, held while its bill is. */
  opened(open: BillPaying): BillPaying {
    const hold = this.#hold(open.billId, open.id);
    return hold === undefined ? open : withHold(open, hold);
  }

  /** How bill `billId` is held with no Pay window on it, as for a payment started elsewhere. */
  held(billId: string): BillPaying["invoiceHold"] {
    return this.#hold(billId, Number.NaN);
  }

  /** Holds the bill of Pay window `id`; answers the write's turn, for {@link end}. */
  start(id: number | undefined): HoldTurn {
    const now = this.host.current();
    if (id === undefined || now?.id !== id) return {};
    const writes = this.#writes.get(now.billId) ?? { windows: [], reached: false };
    writes.windows.push(id);
    this.#writes.set(now.billId, writes);
    this.#showBill(now.billId);
    return { billId: now.billId, window: id };
  }

  /** `reached`: the write may have reached the box, so what it holds is read before Pay goes. */
  async end(turn: HoldTurn, reached: boolean): Promise<void> {
    const { billId, window } = turn;
    const writes = billId === undefined ? undefined : this.#writes.get(billId);
    if (writes === undefined || turn.ended) return;
    turn.ended = true;
    writes.windows.splice(writes.windows.indexOf(window!), 1);
    writes.reached ||= reached;
    if (writes.windows.length > 0) return this.#showBill(billId!);
    this.#writes.delete(billId!);
    if (!writes.reached) return this.#showBill(billId!);
    if (this.host.current()?.billId === billId) return this.reread(billId!);
    this.#unread.set(billId!, null);
  }

  /** Reads bill `billId` again; only the latest read again settles it. */
  async reread(billId: string): Promise<void> {
    const turn = {};
    this.#unread.set(billId, turn);
    this.#showBill(billId);
    const read = await this.host.read(billId);
    if (this.#unread.get(billId) !== turn) return;
    if (read) this.#unread.delete(billId);
    else this.#unread.set(billId, null);
    this.#showBill(billId);
  }
}

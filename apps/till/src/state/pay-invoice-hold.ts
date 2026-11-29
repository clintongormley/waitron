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
 * Pay takes no payment from the start of an invoice write made from it until it shows what the box
 * holds: the box issues the type it holds, whatever Pay showed. When writes overlap only the
 * latest one's end lets Pay go, and when reads again of a bill overlap only the latest settles it.
 * A bill whose read again failed holds every Pay window this till opens on it until a read again
 * succeeds.
 */
export class PayInvoiceHold {
  #write?: object;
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

  /** The hold for bill `billId` with no write running. */
  #settled(billId: string): BillPaying["invoiceHold"] {
    if (!this.#unread.has(billId)) return undefined;
    return this.#unread.get(billId) === null ? "failed" : "reading";
  }

  #show(id: number | undefined, hold: (open: BillPaying) => BillPaying["invoiceHold"]): void {
    const now = this.host.current();
    if (id !== undefined && now?.id === id) this.host.show(withHold(now, hold(now)));
  }

  /** A Pay window opening, held while its bill is unread. */
  opened(open: BillPaying): BillPaying {
    const hold = this.#settled(open.billId);
    return hold === undefined ? open : withHold(open, hold);
  }

  /** Answers the write's turn, for {@link end}. */
  start(id: number | undefined): object {
    const turn = {};
    this.#write = turn;
    this.#show(id, () => "writing");
    return turn;
  }

  /** `reached`: the write may have reached the box, so what it holds is read before Pay goes. */
  async end(id: number | undefined, turn: object, reached: boolean): Promise<void> {
    if (this.#write !== turn) return;
    this.#write = undefined;
    if (reached) await this.reread(id);
    else this.#show(id, (open) => this.#settled(open.billId));
  }

  async reread(id: number | undefined): Promise<void> {
    const open = this.host.current();
    if (id === undefined || open?.id !== id) return;
    const { billId } = open;
    const turn = {};
    this.#unread.set(billId, turn);
    if (this.#write === undefined) this.#show(id, () => "reading");
    const read = await this.host.read(open);
    if (this.#unread.get(billId) !== turn) return;
    if (read) this.#unread.delete(billId);
    else this.#unread.set(billId, null);
    const now = this.host.current();
    if (this.#write === undefined && now?.billId === billId)
      this.host.show(withHold(now, this.#settled(billId)));
  }
}

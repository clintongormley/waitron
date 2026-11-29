import { isNetworkFailure } from "../api/client.js";
import type { BillPaying } from "./table-pay-quote.js";

/** The box answered with a refusal, so nothing was saved. No answer, or `server.internal`, may
 * follow a write the box made. */
export function definitelyRefused(error: unknown): boolean {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return !isNetworkFailure(error) && typeof code === "string" && code !== "server.internal";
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
 * holds: the box issues the type it holds, whatever Pay showed. Only the latest write's end lets
 * Pay go, and a read again applies only while Pay still waits for it.
 */
export class PayInvoiceHold {
  #write?: object;

  constructor(
    private readonly host: {
      now(id: number): BillPaying | null;
      show(open: BillPaying): void;
      /** Reads the order of Pay `open` again into the screen; false when it could not be read. */
      read(open: BillPaying): Promise<boolean>;
    },
  ) {}

  #set(id: number | undefined, hold: BillPaying["invoiceHold"]): void {
    const now = id === undefined ? null : this.host.now(id);
    if (now !== null) this.host.show(withHold(now, hold));
  }

  /** Answers the write's turn, for {@link end}. */
  start(id: number | undefined): object {
    const turn = {};
    this.#write = turn;
    this.#set(id, "writing");
    return turn;
  }

  /** `reached`: the write may have reached the box, so what it holds is read before Pay goes. */
  async end(id: number | undefined, turn: object, reached: boolean): Promise<void> {
    if (this.#write !== turn) return;
    this.#write = undefined;
    if (reached) await this.reread(id);
    else this.#set(id, undefined);
  }

  async reread(id: number | undefined): Promise<void> {
    const open = id === undefined ? null : this.host.now(id);
    if (open === null) return;
    this.#set(id, "reading");
    const read = await this.host.read(open);
    if (this.host.now(id!)?.invoiceHold === "reading") this.#set(id, read ? undefined : "failed");
  }
}

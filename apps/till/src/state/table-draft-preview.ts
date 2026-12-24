import type { TillApi } from "../api/client.js";
import type { PartyBill } from "../api/floor-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { DraftLineInput, DraftPreview, DraftPreviewOptions } from "../api/drafts-api.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-sync.js";

type Authority = {
  api: TillApi;
  visit: number;
  partyId: string;
  billId: string;
  billRevision: number;
  draftId: string;
  draftRevision: number;
  closedOrder?: DraftPreviewOptions["closedOrder"];
  held?: Held;
  ordered?: readonly DraftLineInput[];
};

/** A removal whose save is held: `key` tells one removal from the next; `lines` are what to price. */
export type Held = { key: number; lines: readonly DraftLineInput[] };

export function draftPreviewAuthority({
  api,
  bill,
  linesRevision,
  visit,
  draftCount,
  edit,
  routingRevision,
  others,
  held,
  closedOrder,
  ordered,
}: {
  api: TillApi | undefined;
  bill: PartyBill | undefined;
  linesRevision: number;
  visit: number;
  draftCount: number;
  edit: BillEditExpected | null;
  routingRevision: number | null;
  others: readonly { id: string; revision: number }[];
  closedOrder?: DraftPreviewOptions["closedOrder"];
  held?: Held;
  ordered?: readonly DraftLineInput[];
}): Authority | undefined {
  if (
    api === undefined ||
    bill?.status !== "open" ||
    bill.revision !== linesRevision ||
    draftCount === 0 ||
    edit?.billId !== bill.workingOrderId ||
    edit.draftId === null ||
    edit.draftRevision === null
  )
    return;
  const other = others[0];
  if (
    held !== undefined
      ? held.lines.some((line) => line.id === undefined)
      : other === undefined
        ? routingRevision !== edit.draftRevision
        : others.length !== 1 || other.id !== edit.draftId || other.revision !== edit.draftRevision
  )
    return;
  return {
    api,
    visit,
    closedOrder,
    partyId: bill.partyId,
    billId: bill.workingOrderId,
    billRevision: bill.revision,
    draftId: edit.draftId,
    draftRevision: edit.draftRevision,
    ...(ordered === undefined ? {} : { ordered }),
    ...(held === undefined ? {} : { held }),
  };
}

/** A refused read for the current revision is asked once more after this wait. */
export const DRAFT_PREVIEW_RETRY_MS = 3000;

export class TableDraftPreview {
  #current?: Authority;
  #reading?: AbortController;
  #timer?: ReturnType<typeof setTimeout>;
  #retried?: Authority;
  /**
   * The timed retry came due while a read was out: once that read settles without a quote and the
   * revision has not moved, it reads.
   */
  #owed = false;
  #unavailable = false;
  quote?: DraftPreview;

  constructor(private readonly changed: () => void) {}

  get unavailable(): boolean {
    return this.#unavailable;
  }

  follow(next?: Authority): void {
    const current = this.#current;
    if (
      next?.api === current?.api &&
      next?.visit === current?.visit &&
      next?.partyId === current?.partyId &&
      next?.billId === current?.billId &&
      next?.billRevision === current?.billRevision &&
      next?.draftId === current?.draftId &&
      next?.draftRevision === current?.draftRevision &&
      next?.closedOrder?.zoneId === current?.closedOrder?.zoneId &&
      next?.closedOrder?.occurrenceKey === current?.closedOrder?.occurrenceKey &&
      next?.held?.key === current?.held?.key &&
      next?.ordered?.length === current?.ordered?.length &&
      (next?.ordered === undefined ||
        next.ordered.every((line, index) => line.id === current?.ordered?.[index]?.id))
    )
      return;
    this.#current = next;
    this.quote = undefined;
    this.#unavailable = false;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#owed = false;
    this.#reading?.abort();
    if (next !== undefined && this.#reading === undefined) void this.#read(next);
  }

  /** Reads the current revision again when its read was refused and none is out. */
  askAgain(): void {
    const current = this.#current;
    if (current !== undefined && this.quote === undefined && this.#reading === undefined)
      void this.#read(current);
  }

  async #read(target: Authority): Promise<void> {
    const wasUnavailable = this.#unavailable;
    this.#unavailable = false;
    const abort = new AbortController();
    this.#reading = abort;
    if (wasUnavailable) this.changed();
    const limit = limited(TABLE_REQUEST_LIMIT_MS, abort.signal);
    try {
      const options = { signal: limit.signal, closedOrder: target.closedOrder };
      const lines = target.ordered ?? target.held?.lines;
      const quote =
        lines === undefined
          ? await target.api.getDraftPreview(target.partyId, target.billId, options)
          : await target.api.previewDraftLines(target.partyId, target.billId, lines, options);
      if (
        this.#current === target &&
        quote.billId === target.billId &&
        quote.billRevision === target.billRevision &&
        quote.draftId === target.draftId &&
        quote.draftRevision === target.draftRevision
      ) {
        this.quote = quote;
        this.changed();
      }
    } catch {
      if (this.#current === target && this.#retried !== target) {
        this.#retried = target;
        this.#timer = setTimeout(() => {
          this.#timer = undefined;
          this.#owed = true;
          this.#payOwed();
        }, DRAFT_PREVIEW_RETRY_MS);
      }
    } finally {
      limit.done();
      this.#reading = undefined;
      if (this.#current !== undefined && this.#current !== target) void this.#read(this.#current);
      else {
        this.#payOwed();
        if (
          this.#current === target &&
          this.quote === undefined &&
          this.#reading === undefined &&
          this.#timer === undefined
        ) {
          this.#unavailable = true;
          this.changed();
        }
      }
    }
  }

  #payOwed(): void {
    if (!this.#owed || this.#reading !== undefined) return;
    this.#owed = false;
    this.askAgain();
  }
}

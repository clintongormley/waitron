import type { TillApi } from "../api/client.js";
import type { PartyBill } from "../api/floor-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { DraftPreview } from "../api/drafts-api.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-sync.js";

type Authority = {
  api: TillApi;
  visit: number;
  partyId: string;
  billId: string;
  billRevision: number;
  draftId: string;
  draftRevision: number;
};

export function draftPreviewAuthority({
  api,
  bill,
  linesRevision,
  visit,
  draftCount,
  edit,
  routingRevision,
  others,
}: {
  api: TillApi | undefined;
  bill: PartyBill | undefined;
  linesRevision: number;
  visit: number;
  draftCount: number;
  edit: BillEditExpected | null;
  routingRevision: number | null;
  others: readonly { id: string; revision: number }[];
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
    other === undefined
      ? routingRevision !== edit.draftRevision
      : others.length !== 1 || other.id !== edit.draftId || other.revision !== edit.draftRevision
  )
    return;
  return {
    api,
    visit,
    partyId: bill.partyId,
    billId: bill.workingOrderId,
    billRevision: bill.revision,
    draftId: edit.draftId,
    draftRevision: edit.draftRevision,
  };
}

export class TableDraftPreview {
  #current?: Authority;
  #reading?: AbortController;
  quote?: DraftPreview;

  constructor(private readonly changed: () => void) {}

  follow(next?: Authority): void {
    const current = this.#current;
    if (
      next?.api === current?.api &&
      next?.visit === current?.visit &&
      next?.partyId === current?.partyId &&
      next?.billId === current?.billId &&
      next?.billRevision === current?.billRevision &&
      next?.draftId === current?.draftId &&
      next?.draftRevision === current?.draftRevision
    )
      return;
    this.#current = next;
    this.quote = undefined;
    this.#reading?.abort();
    if (next !== undefined && this.#reading === undefined) void this.#read(next);
  }

  async #read(target: Authority): Promise<void> {
    const abort = new AbortController();
    this.#reading = abort;
    const limit = limited(TABLE_REQUEST_LIMIT_MS, abort.signal);
    try {
      const quote = await target.api.getDraftPreview(target.partyId, target.billId, {
        signal: limit.signal,
      });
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
      // A refusal leaves no quote for this revision: the set-menu Bill view keeps the till's estimate,
      // and Pay and the figures beside it show no amount.
    } finally {
      limit.done();
      this.#reading = undefined;
      if (this.#current !== undefined && this.#current !== target) void this.#read(this.#current);
    }
  }
}

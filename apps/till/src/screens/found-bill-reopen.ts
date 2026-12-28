import { html, nothing, type LitElement, type TemplateResult } from "lit";
import type { TillApi } from "../api/client.js";
import type { BillLookupRow, FoundBillClose, FoundCancelRevision } from "../api/find-bill-api.js";
import type { BillRow } from "../api/find-bill-types.js";
import type { BillEditExpected, BillEditState } from "../api/order-types.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { CapabilityFlag } from "../layout.js";
import { expectedEditOf, foundBillEdit } from "../state/bill-edit.js";
import { refusalOf } from "../state/bill-payment.js";
import { foundDeferredOffer } from "../state/deferred-close.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "../state/draft-sync.js";
import { shownName } from "../state/floor-today.js";
import { t } from "../i18n/t.js";
import type { OpenTableDetail } from "../state/floor-job-actions.js";
import type { WholePayment } from "../state/till-app-types.js";
import {
  cancelCreditRefusalOf,
  splitWords,
  type CancelCreditContinue,
  type CancelCreditRefusal,
} from "../widgets/cancel-credit-dialog.js";
import "../widgets/cancel-credit-dialog.js";
import type { FindBillReopenPick, FindBillReopenView } from "../widgets/find-bill-dialog.js";
import { writeWithClosedZone, type LateSendPrompt } from "../widgets/late-send-prompts.js";
import { otherPartyRead, seatedRead } from "../widgets/table-targets.js";

type FoundRead = BillRow & {
  billNumber?: number;
  edit: BillEditState | null;
  close: FoundBillClose | null;
  partyClosed?: true;
  cancellable?: FoundCancelRevision;
  failedCountedCard?: string;
  latestCustomer?: string;
};

/** Find a bill's collection window for the bill `row` read: what it shows and offers. */
function foundCollectionBill(
  row: FoundRead,
  pending: WholePayment | undefined,
  device: {
    fullInvoices: boolean;
    capabilities: readonly CapabilityFlag[];
    permissions: readonly string[];
  },
): BillLookupRow {
  return (
    pending?.bill ?? {
      workingOrderId: row.workingOrderId,
      ...(row.partyId === null ? { counter: true } : {}),
      orderNumber: row.orderNumber,
      billNumber: row.billNumber,
      label: row.label,
      partyName: row.partyName,
      tables: row.tables,
      invoiceNumber: pending?.invoiced === false ? null : row.invoiceNumber,
      openedAt: row.openedAt,
      departedAt: row.departedAt,
      status: row.collectionStatus ?? "waiting_for_payment",
      ...(row.failedCountedCard && { failedCountedCard: row.failedCountedCard }),
      stillOwed: pending?.outstanding ?? row.stillOwed,
      receiptSaleId:
        device.fullInvoices && row.invoiceType === "F2" && !row.reissued ? row.saleId : undefined,
      deferred: foundDeferredOffer({
        row,
        edit: foundBillEdit(row),
        capabilities: device.capabilities,
        unanswered: pending !== undefined,
      }),
      // Reopen bill asks for Take payments, as on the bill menu; naming its place, the device's
      // take-orders, as Move bill does.
      reopenElsewhere:
        row.partyClosed === true &&
        row.cancellable === undefined &&
        pending === undefined &&
        device.permissions.includes("payment.take") &&
        device.capabilities.includes("take-orders")
          ? { customer: row.latestCustomer ?? row.recipient?.legalName ?? null }
          : undefined,
      cancels:
        row.cancellable !== undefined &&
        row.edit !== null &&
        pending === undefined &&
        device.capabilities.includes("take-orders")
          ? { edit: expectedEditOf(row.edit), revisions: row.cancellable }
          : undefined,
    }
  );
}

export interface FoundBillReopenHost {
  api(): TillApi;
  session(): unknown;
  /** The bill the collection window shows; null while it is closed. */
  shown(): BillLookupRow | null;
  /** Closes the collection window, by a step back in the till's history where it took one. */
  closeWindow(): void;
  /** Reads the floor and its zones again. */
  readFloor(): void;
  refreshTables(): Promise<boolean>;
  presentLateSend(prompt: LateSendPrompt): void;
  openTable(detail: OpenTableDetail): Promise<void>;
  /** The till's counter zone; "" on a till without a counter. */
  counterZone(): string;
  /** Opens the bill on the Counter, as Find a bill opens an unfinished Counter order; shows its
   * receipt instead when `paid`, the reopen having issued it and settled the bill. */
  openCounterBill(billId: string, paid: boolean): Promise<void>;
}

interface Asking {
  id: number;
  bill: BillLookupRow;
  /** The table tapped, or the counter of the zone the till serves. */
  place: TableState | { counterZone: string };
  busy: boolean;
  refusal: CancelCreditRefusal | null;
}

/** Reopen bill from Find a bill's collection window: the counter and the tables, then the bill
 * menu's question naming the place tapped, whose Reopen bill files at once. */
export class FoundBillReopen {
  #asking: Asking | null = null;
  #refusal: string | null = null;
  #asks = 0;
  #view: { view: FindBillReopenView; counterZone: string } | null = null;

  constructor(
    private readonly element: LitElement,
    private readonly host: FoundBillReopenHost,
  ) {}

  /** What the collection window draws for Reopen bill, from the floor as last read. The same
   * object while its inputs are unchanged, so an app render does not redraw the window. */
  view(tables: readonly TableState[], zones: readonly FloorZone[]): FindBillReopenView {
    const counterZone = this.host.counterZone();
    const last = this.#view;
    if (
      last?.view.tables === tables &&
      last.view.zones === zones &&
      last.view.refusal === this.#refusal &&
      last.counterZone === counterZone
    )
      return last.view;
    const view = {
      tables,
      zones,
      refusal: this.#refusal,
      ...(counterZone === ""
        ? {}
        : { counter: { closed: zones.some((zone) => zone.id === counterZone && zone.closed) } }),
    };
    this.#view = { view, counterZone };
    return view;
  }

  /** The collection window opening on the bill `row` read: nothing asked before carries over. */
  collection(...shown: Parameters<typeof foundCollectionBill>): BillLookupRow {
    this.reset();
    return foundCollectionBill(...shown);
  }

  /** The window closed: nothing asked carries over. */
  reset(): void {
    this.#asking = null;
    this.#refusal = null;
  }

  /** The collection window's Reopen bill tile was pressed, or a place tapped. */
  onWindow(event: CustomEvent<FindBillReopenPick | null>): void {
    event.stopPropagation();
    if (event.detail === null) {
      this.#refusal = null;
      this.host.readFloor();
    } else {
      const bill = this.host.shown();
      if (bill === null || this.#asking !== null) return;
      this.#asking = {
        id: ++this.#asks,
        bill,
        place:
          "table" in event.detail ? event.detail.table : { counterZone: this.host.counterZone() },
        busy: false,
        refusal: null,
      };
    }
    this.element.requestUpdate();
  }

  #close(): void {
    if (this.#asking?.busy) return;
    this.#asking = null;
    this.element.requestUpdate();
  }

  async #send(stopUnserved?: true): Promise<void> {
    const open = this.#asking;
    if (open === null || open.busy) return;
    this.#asking = { ...open, busy: true, refusal: null };
    this.element.requestUpdate();
    const [api, session] = [this.host.api(), this.host.session()];
    const live = () => api === this.host.api() && session === this.host.session();
    const current = () =>
      this.#asking?.id === open.id &&
      this.host.shown()?.workingOrderId === open.bill.workingOrderId &&
      live();
    try {
      const { place } = open;
      const expectedEdits = "id" in place ? await this.#destinationEdits(api, place) : [];
      if (!current()) return;
      const answer = await writeWithClosedZone(
        (closedZoneId) =>
          limitedRequest((signal) =>
            api.splitAfterPrint(open.bill.workingOrderId, {
              signal,
              ...(stopUnserved ? { stopUnserved } : {}),
              to:
                "id" in place ? { tableId: place.id } : { counter: { zoneId: place.counterZone } },
              revisions: {
                ...("id" in place ? otherPartyRead(seatedRead(place), null) : {}),
                expectedEdits,
                ...(closedZoneId === undefined ? {} : { closedZoneId }),
              },
            }),
          ),
        (prompt) => this.host.presentLateSend(prompt),
        current,
      );
      if (!current()) return;
      if (answer === undefined) {
        this.#asking = { ...open, busy: false };
        return;
      }
      if ("id" in place) await this.host.refreshTables();
      if (!current()) return;
      this.reset();
      this.element.requestUpdate();
      await this.#closeWindow();
      if (!live()) return;
      if ("id" in place)
        await this.host.openTable({ tableId: place.id, seated: true, billId: answer.billId });
      else await this.host.openCounterBill(answer.billId, answer.invoice !== undefined);
    } catch (error) {
      if (!current()) return;
      const refusal = refusalOf(error);
      const shown = cancelCreditRefusalOf(error, refusal, stopUnserved ? open.refusal : null);
      // Refusals the question words, and a stop's refusal keeping its dishes, stay in it; one about
      // the place sends the person back to the window, whose tiles read the floor afresh.
      if (splitWords(refusal.code) || shown.dishes !== undefined)
        this.#asking = { ...open, busy: false, refusal: shown };
      else {
        this.#asking = null;
        this.#refusal = refusal.code;
      }
    } finally {
      this.element.requestUpdate();
    }
  }

  /** Closes the collection window, waiting for its step back in the till's history. */
  async #closeWindow(): Promise<void> {
    this.host.closeWindow();
    // The confirmation's step can arrive before the collection window's.
    while (this.host.shown() !== null)
      await new Promise((done) => globalThis.addEventListener("popstate", done, { once: true }));
  }

  /** The edit state of the bills of the party seated at `table`, which the move sends as read. */
  async #destinationEdits(api: TillApi, table: TableState): Promise<BillEditExpected[]> {
    if (table.party === null) return [];
    const { billEdits } = await limitedRequest((signal) =>
      api.listDrafts(table.party!.id, { signal }),
    );
    return billEdits
      .map(expectedEditOf)
      .sort((a, b) => (a.billId < b.billId ? -1 : a.billId > b.billId ? 1 : 0));
  }

  render(): TemplateResult | typeof nothing {
    const open = this.#asking;
    if (open === null) return nothing;
    return html`<till-cancel-credit-dialog
      .invoiceNumber=${open.bill.invoiceNumber}
      .customer=${open.bill.reopenElsewhere?.customer ?? null}
      .placeName=${"id" in open.place ? shownName(open.place) : t("find_bill.reopen_counter")}
      .refusal=${open.refusal}
      .busy=${open.busy}
      @cancel-credit-continue=${(event: CustomEvent<CancelCreditContinue>) => {
        event.stopPropagation();
        void this.#send(event.detail.stopUnserved);
      }}
      @cancel-credit-close=${(event: Event) => {
        event.stopPropagation();
        this.#close();
      }}
    ></till-cancel-credit-dialog>`;
  }
}

async function limitedRequest<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const limit = limited(TABLE_REQUEST_LIMIT_MS);
  try {
    return await request(limit.signal);
  } finally {
    limit.done();
  }
}

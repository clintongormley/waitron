import type { BillReopening } from "../api/orders-api.js";
import type { BillLookupRow, FoundBillClose, FoundCancelRevision } from "../api/find-bill-api.js";
import type { BillRow } from "../api/find-bill-types.js";
import type { BillEditState } from "../api/order-types.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import type { CapabilityFlag } from "../layout.js";
import { expectedEditOf, foundBillEdit } from "../state/bill-edit.js";
import { refusalOf } from "../state/bill-payment.js";
import type { ShownBill } from "../state/copied-bill-question.js";
import { foundDeferredOffer } from "../state/deferred-close.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-request.js";
import type { WholePayment } from "../state/till-app-types.js";
import { withinLimit } from "../state/write-answer.js";
import type { FindBillReopenView } from "../widgets/find-bill-dialog.js";
import type { OverrideConfirmDetail } from "../widgets/supervisor-override-dialog.js";
import { openParty } from "./find-bill-open.js";
import type { FoundBillOpeningHost } from "./found-bill-opening-host.js";
import {
  notReopenedWords,
  reopenApproval,
  reopenApprovalWindow,
  type ReopenApproval,
} from "./reopen-approval.js";

type FoundRead = BillRow & {
  billNumber?: number;
  edit: BillEditState | null;
  close: FoundBillClose | null;
  cancellable?: FoundCancelRevision;
  onceLeftUnpaid?: true;
  failedCountedCard?: string;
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
  const cancels =
    row.cancellable !== undefined &&
    row.edit !== null &&
    pending === undefined &&
    device.capabilities.includes("take-orders")
      ? { edit: expectedEditOf(row.edit), revisions: row.cancellable }
      : undefined;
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
      cancels,
      reopens:
        row.onceLeftUnpaid === true &&
        row.collectionStatus !== null &&
        cancels === undefined &&
        pending === undefined &&
        device.permissions.includes("payment.take"),
    }
  );
}

/** Where the box has the reopened bill; `here` when this till reopened it. */
interface Reopened {
  here: boolean;
  atTable: boolean;
  partyId: string | null;
}

const reopenedElsewhere = ({ atTable, bill }: Extract<BillReopening, { reopened: true }>) => ({
  here: false,
  atTable,
  partyId: bill.partyId,
});

/** Reopen bill in Bills' collection window: the bill opens again as itself, at its table while that
 * still holds it, else on its own screen. */
export class FoundBillReopen {
  #approval: ReopenApproval | undefined;
  #row?: FoundRead;
  #revision: number | undefined;
  /** What the window shows; another object after every change, so it draws itself again. */
  view!: FindBillReopenView;

  constructor(private readonly host: FoundBillOpeningHost) {
    this.reset();
  }

  #show(busy: boolean, failure = ""): FindBillReopenView {
    this.view = { busy, failure, press: () => void this.#press() };
    this.host.update();
    return this.view;
  }

  /** The collection window opening on the bill `row` read: nothing asked before carries over. */
  collection(row: FoundRead): BillLookupRow {
    this.reset();
    this.#row = row;
    const h = this.host;
    return foundCollectionBill(row, h.unansweredWholePayments.get(row.workingOrderId), {
      fullInvoices: h.placement.fullInvoices(),
      capabilities: h.capabilities(),
      permissions: h.permissions(),
    });
  }

  /** The window closed: nothing asked carries over. */
  reset(): void {
    this.#approval = undefined;
    this.#show(false);
  }

  async #press(approver?: OverrideConfirmDetail): Promise<void> {
    const h = this.host;
    const billId = h.findingBill() ? h.collectionBill()?.workingOrderId : undefined;
    if (billId === undefined || this.view.busy) return;
    if (this.#approval) this.#approval = { ...this.#approval, error: null };
    const shown = this.#show(true);
    const [api, session] = [h.api(), h.operatorSession()];
    const live = () => h.isConnected() && api === h.api() && session === h.operatorSession();
    const current = () => this.view === shown && live();
    try {
      const at = await this.#reopen(billId, approver);
      if (current()) await this.#open(billId, at, live);
    } catch (error) {
      if (current()) await this.#refused(billId, error, live, current, approver);
    }
  }

  #read(billId: string): Promise<BillReopening | undefined> {
    const api = this.host.api();
    return withinLimit((signal) => api.getBillReopening(billId, { signal }), READ_LIMIT_MS);
  }

  async #reopen(billId: string, approver?: OverrideConfirmDetail): Promise<Reopened> {
    const api = this.host.api();
    const found = await this.#read(billId);
    if (found?.reopened) return reopenedElsewhere(found);
    this.#revision = found?.revision;
    const body = found && { expectedRevision: found.revision, ...(approver && { approver }) };
    const bill =
      body &&
      (await withinLimit(
        (signal) => api.reopenBill(billId, body, { signal }),
        TABLE_REQUEST_LIMIT_MS,
      ));
    if (!bill) throw new TypeError("no answer");
    return bill.atTable === false
      ? { here: true, atTable: false, partyId: null }
      : { here: true, atTable: true, partyId: bill.partyId };
  }

  async #open(billId: string, at: Reopened, live: () => boolean): Promise<void> {
    const h = this.host;
    this.reset();
    h.navigation().dismissPay("counter");
    // The PIN window's step back can arrive before the collection window's.
    while (h.findingBill())
      await new Promise((done) => globalThis.addEventListener("popstate", done, { once: true }));
    if (!live()) return;
    if (at.atTable) await openParty(h, at.partyId!, live, billId);
    else h.openReopenedBill(billId, at.here);
  }

  /** What "Has this table paid?" shows and sends of the bill: the box reads no closed bill by its id. */
  #copied(): Partial<ShownBill> {
    const row = this.#row!;
    return {
      order: row,
      label: row.label ?? String(row.orderNumber),
      sent: { revision: this.#revision!, expectedEdit: foundBillEdit(row) ?? null },
    };
  }

  async #refused(
    billId: string,
    error: unknown,
    live: () => boolean,
    current: () => boolean,
    approver?: OverrideConfirmDetail,
  ): Promise<void> {
    const h = this.host;
    if (h.copiedBills().refused(error, billId, "found", "refused", this.#copied()))
      return this.reset();
    const asked = await reopenApproval(h.api(), error, approver, this.#approval?.approvers);
    if (!current()) return;
    if (!("refused" in asked)) {
      this.#approval = asked;
      return void this.#show(false);
    }
    const { code } = refusalOf(asked.refused);
    let known = true;
    if (code === "network" || code === "bill.reopened") {
      const found = await this.#read(billId).catch(() => undefined);
      if (!current()) return;
      if (found?.reopened) return this.#open(billId, reopenedElsewhere(found), live);
      known = found !== undefined;
    }
    this.#approval = undefined;
    this.#show(false, notReopenedWords(code, known));
  }

  render() {
    return reopenApprovalWindow(
      this.#approval,
      this.view.busy,
      (approver) => void this.#press(approver),
      () => this.reset(),
    );
  }
}

import {
  calendarDateKey,
  formatRecentMinute,
  formatMoney,
  OLD_INVOICE_NUMBER_MAX,
} from "@waitron/shared";
import { isBoxUnreachable, type TillApi } from "../api/client.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import type { TillSaleResult } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import type { OrderSheetInsets } from "../screens/table-action-panel-placement.js";
import { askIfPaid, type CopiedBill } from "../widgets/copied-bill-dialog.js";
import type { BillRow } from "../api/find-bill-types.js";
import { orderLabelFor } from "./counter-paid-settlement.js";
import type { BillPaying } from "./table-pay-quote.js";
import { expectedEditOf } from "./bill-edit.js";
import { billLabel } from "./bill-state.js";
import type { ReopenedBillSession } from "./reopened-bill-session.js";

/** A bill from the copy this box started from, as the answer route expects it read. */
export interface CopiedBillTarget extends CopiedBill {
  order?: Pick<PartyBill, "orderNumber" | "total">;
  billId: string;
  revision: number;
  expectedEdit: BillEditExpected | null;
}

/** `normal` and `paid` once the box has the answer; `back` when staff went back with nothing sent,
 * or the sheet was closed for them; `stale` when the bill must be read again before anything else
 * is done with it. Only an out-of-date collection answer returns `collection_changed`. */
export type CopiedBillOutcome = "normal" | "paid" | "back" | "stale" | "collection_changed";

/** Where the bill was being worked on: a table's screen, the Counter, or Find bill. */
export type CopiedBillSurface = "table" | "counter" | "found";

/** What this till shows of a bill. */
export interface ShownBill {
  order?: CopiedBillTarget["order"];
  place?: string | undefined;
  /** Left out when only the surface says whether it is a Counter order. */
  counter?: boolean;
  /** This till's own read says the bill came from the copy and awaits its answer. */
  fromCopy: boolean;
  collection?: NonNullable<CopiedBill["collection"]> & { refresh(): void };
  label?: string;
  invoiceNumber?: string | null;
  reopened?: boolean;
  /** What an answer is sent with, when this till holds it; otherwise the box is read for it. */
  sent?: { revision: number; expectedEdit: BillEditExpected | null };
}

/** What the till has read of the bills it could be showing, for {@link shownBill}. */
export interface ShownBillReads {
  /** The Counter's held bill while it is the order loaded now, with that order's revision and label. */
  counter: {
    id: string;
    orderNumber: number;
    total: string;
    name?: string;
    fromCopy?: true;
    expectedEdit: BillEditExpected | null;
    revision: number;
    label?: string;
  } | null;
  waiting: readonly Pick<CounterWaitingOrder, "id" | "invoiceNumber">[];
  partyBills: readonly PartyBill[];
  paying: BillPaying | null;
  tableTitle(): string;
  found: Pick<BillLookupRow, "workingOrderId" | "invoiceNumber" | "counter" | "tables"> | null;
  knownBillEdit(billId: string): BillEditExpected | null;
  /** The reopened bill on its own screen. */
  own?: Pick<ReopenedBillSession, "billId" | "bill"> | undefined;
}

/** What this till shows of `billId` on `surface`, from its own reads. */
export function shownBill(
  billId: string,
  surface: CopiedBillSurface,
  reads: ShownBillReads,
): ShownBill {
  const held = reads.counter;
  const own = reads.own?.billId === billId ? reads.own.bill : undefined;
  if (own) {
    const { bill: row, place, edit } = own;
    const counter = row.partyId === null;
    return {
      order: row,
      fromCopy: row.fromCopy === true,
      reopened: true,
      label: counter ? t("station.counter") : place.join(", "),
      counter,
      sent: { revision: row.revision, expectedEdit: expectedEditOf(edit) },
    };
  }
  const waiting = reads.waiting.find((row) => row.id === billId);
  if (surface === "counter" && held?.id === billId) {
    const sent = { revision: held.revision, expectedEdit: held.expectedEdit };
    return {
      order: held,
      fromCopy: held.fromCopy === true,
      label: held.name || held.label || t("station.counter"),
      invoiceNumber: waiting?.invoiceNumber,
      ...(held.fromCopy === true ? { sent } : {}),
    };
  }
  const bill = reads.partyBills.find((row) => row.workingOrderId === billId);
  const found = reads.found?.workingOrderId === billId ? reads.found : undefined;
  const paying = reads.paying?.billId === billId ? reads.paying.found : undefined;
  const edit = surface === "table" && bill !== undefined ? reads.knownBillEdit(billId) : null;
  return {
    order: bill,
    place:
      surface === "table"
        ? reads.tableTitle()
        : (found?.tables ?? paying?.invoice?.tables)?.join(", "),
    ...(surface === "found" && (found?.counter || paying?.counter) ? { counter: true } : {}),
    fromCopy: surface === "table" && bill?.fromCopy === true,
    reopened: surface === "table" && bill?.reopened === true,
    label: bill && billLabel(bill),
    invoiceNumber: found?.invoiceNumber ?? bill?.invoiceNumber ?? waiting?.invoiceNumber,
    ...(edit === null ? {} : { sent: { revision: bill!.revision, expectedEdit: edit } }),
  };
}

export interface CopiedBillHost {
  api(): TillApi;
  session(): unknown;
  shown(billId: string, surface: CopiedBillSurface): ShownBill;
  orderSheetInsets?(billId: string, surface: "table" | "counter"): OrderSheetInsets;
  /** Reads the bill again once the box has an answer, or says it changed. */
  reread(billId: string, surface: CopiedBillSurface, outcome: CopiedBillOutcome): Promise<void>;
  /** Whether `billId` is still the bill on screen: the table's bill shown, or the Counter's order. */
  showing(billId: string, surface: "table" | "counter"): boolean;
  /** Shows a bill the answer settled as any bill just paid is shown. */
  settled(billId: string, surface: "table" | "counter", invoice: TillSaleResult): void;
  /** Says what went wrong where the screen says a refusal. */
  say(
    error:
      | { code: string }
      | "held.reread_failed"
      | "copied_bill.answered_elsewhere"
      | "copied_bill.answer_late",
  ): void;
}

/** The answer route's refusals (apps/server/src/copied-bill-answer.ts), worded for this question. */
const REFUSALS: Record<string, StringKey> = {
  "bill.payments_received": "copied_bill.refused_payments",
  "order.payment_in_flight": "copied_bill.refused_payment_in_flight",
  "bill.refund_in_progress": "copied_bill.refused_refund_in_progress",
  "bill.unsent_dishes": "copied_bill.refused_unsent",
};

/** The bill as the box holds it now, or null when it no longer needs asking. */
export async function readCopiedBill(
  api: TillApi,
  billId: string,
  shown: { label?: string; invoiceNumber?: string | null } = {},
): Promise<CopiedBillTarget | null> {
  const order = await api.retrieveWorkingOrder(billId);
  if (order.fromCopy !== true) return null;
  return {
    billId,
    order,
    revision: order.revision,
    expectedEdit: order.expectedEdit,
    label: shown.label ?? order.billName ?? order.label ?? String(order.orderNumber),
    ...(shown.invoiceNumber == null ? {} : { invoiceNumber: shown.invoiceNumber }),
  };
}

const max = String(OLD_INVOICE_NUMBER_MAX);

/** What the sheet shows again after `error` refused an answer: a refusal of the old invoice number
 * goes under its field, any other above the choices. */
function refusedOn(bill: CopiedBill, error: unknown): CopiedBill {
  const { code, field } = (error ?? {}) as { code?: unknown; field?: unknown };
  if (code === "management.request_invalid" && field === "oldInvoiceNumber")
    return { ...bill, numberError: fill(t("copied_bill.number_too_long"), { max }) };
  if (typeof code !== "string") {
    const refusal = isBoxUnreachable(error) ? t("offline.title") : codeMessage("server.internal");
    return { ...bill, refusal };
  }
  const key = REFUSALS[code];
  return { ...bill, refusal: key === undefined ? codeMessage(code) : t(key) };
}

/**
 * Asks about the copied bill over `host` and sends the answer. A refusal other than an out-of-date
 * bill asks again, on the step and with the number the refused answer was sent from, saying why.
 * Aborting `signal` takes the sheet away.
 */
export async function askCopiedBill(
  host: HTMLElement,
  api: TillApi,
  { billId, revision, expectedEdit, ...bill }: CopiedBillTarget,
  signal?: AbortSignal,
  readInsets?: () => OrderSheetInsets | undefined,
): Promise<CopiedBillOutcome> {
  delete bill.order;
  let shown: CopiedBill = bill;
  for (;;) {
    const reply = await askIfPaid(host, shown, signal, readInsets);
    if (reply === null) return shown === bill || signal?.aborted === true ? "back" : "stale";
    const { answer, number } = reply;
    try {
      await api.answerCopiedBill(billId, { expectedRevision: revision, expectedEdit, ...answer });
      return answer.answer === "normal" ? "normal" : "paid";
    } catch (error) {
      if ((error as { code?: unknown } | undefined)?.code === "working_order.out_of_date")
        return bill.collection ? "collection_changed" : "stale";
      const step = answer.answer === "normal" ? "question" : "number";
      shown = refusedOn({ ...bill, step, ...(number === undefined ? {} : { number }) }, error);
    }
  }
}

/** The question asked of one bill at a time, over `element`, for the till's screens. */
export class CopiedBillQuestion {
  #asking?: AbortController;

  constructor(
    private readonly element: HTMLElement,
    private readonly host: CopiedBillHost,
  ) {}

  /** Takes the question away, and stops what an answer still out would have gone on to do. */
  close(): void {
    this.#asking?.abort();
  }

  /**
   * Asks first when this till shows `billId` came from the copy. True when there was nothing to ask,
   * or staff chose to continue and, once the bill is read again, it still owes something, the same
   * person is signed in, nothing closed the question, and `current` still holds. Answers at once
   * when there is nothing to ask, so a caller's double press guard still holds.
   */
  goOn(
    billId: string,
    surface: "table" | "counter",
    current: () => boolean,
    action?: "refund",
  ): true | Promise<boolean> {
    const shown = this.host.shown(billId, surface);
    if (action === "refund" && !shown.reopened) return true;
    return !shown.fromCopy || this.#ask(billId, surface, shown, current, action);
  }

  /** A refusal for a copied bill nobody has answered asks the question of the bill it names, or
   * else of `billId`; the action is sent again only when pressed again. After Keep as tip
   * it asks whether the money was already refunded. `known` is what the caller has read of a bill
   * this till shows nowhere else. True when it was that refusal. */
  refused(
    error: unknown,
    billId?: string,
    surface: CopiedBillSurface = "table",
    action: "refused" | "tip" = "refused",
    known: Partial<ShownBill> = {},
  ): boolean {
    const { code, workingOrderId } = (error ?? {}) as { code?: unknown; workingOrderId?: unknown };
    if (code !== "copied_bill.unanswered") return false;
    const named = typeof workingOrderId === "string" ? workingOrderId : billId;
    if (named === undefined) return false;
    void this.#ask(
      named,
      surface,
      { ...this.host.shown(named, surface), ...known },
      () => true,
      action,
    );
    return true;
  }

  collection(row: BillRow, timeZone: string, refresh: () => void): boolean {
    if (!row.copiedCollection) return false;
    const { revision, items, name, wantedAt, payBy } = row.copiedCollection;
    void this.#ask(
      row.workingOrderId,
      "found",
      {
        fromCopy: true,
        label: [
          orderLabelFor(row.orderNumber),
          name,
          calendarDateKey(wantedAt, timeZone) === calendarDateKey(new Date(), timeZone)
            ? clockTime(Date.parse(wantedAt), timeZone)
            : formatRecentMinute(wantedAt, currentLocale(), { timeZone }),
          formatMoney(row.total, currentLocale()),
        ].join(" · "),
        sent: { revision, expectedEdit: null },
        collection: { items, refresh, payBy, timeZone },
      },
      () => true,
    );
    return true;
  }

  async #ask(
    billId: string,
    surface: CopiedBillSurface,
    { label, invoiceNumber, reopened, sent, collection, counter, order, place }: ShownBill,
    current: () => boolean,
    reason?: "refund" | "refused" | "tip",
  ): Promise<boolean> {
    this.#asking?.abort();
    const asking = (this.#asking = new AbortController());
    const api = this.host.api();
    const session = this.host.session();
    const still = () =>
      !asking.signal.aborted && this.host.api() === api && this.host.session() === session;
    let target: CopiedBillTarget | null;
    if (sent !== undefined)
      target = { billId, ...sent, label: label ?? "", ...(invoiceNumber ? { invoiceNumber } : {}) };
    else {
      try {
        target = await readCopiedBill(api, billId, { label, invoiceNumber });
      } catch {
        if (still()) this.host.say("held.reread_failed");
        return false;
      }
      if (!still()) return false;
      if (target === null && reason && reason !== "refund")
        this.host.say("copied_bill.answered_elsewhere");
      if (target === null) return false;
    }
    if (counter ?? surface === "counter") target.counter = true;
    const details = target.order ?? order;
    if (details?.orderNumber != null && details.total != null) {
      const where = target.counter ? t("station.counter") : place || target.label;
      const amount = formatMoney(details.total, currentLocale());
      target.info = [orderLabelFor(details.orderNumber), where, amount].join(" · ");
    }
    if (collection) target.collection = collection;
    if (reopened === true) target = { ...target, reopened };
    if (reason === "refund") target.refund = "copied_bill.go_to_refund";
    // The box refuses Keep as tip on a copied bill only when it is reopened.
    if (reason === "tip")
      target = { ...target, reopened: true, refund: "copied_bill.not_refunded" };
    const readInsets =
      surface === "found" ? undefined : () => this.host.orderSheetInsets?.(billId, surface);
    const outcome = await askCopiedBill(this.element, api, target, asking.signal, readInsets);
    if (outcome === "back" || !still()) return false;
    if (collection) {
      if (outcome === "collection_changed") this.host.say("copied_bill.answer_late");
      collection.refresh();
      return false;
    }
    await this.host.reread(billId, surface, outcome);
    if (outcome !== "normal" || surface === "found" || !still()) return false;
    return (await this.#owes(api, billId, surface, still)) && still() && current();
  }

  /** False once the box says the answer settled the bill, whose ticket is then shown while the
   * bill is still on screen. A balance that cannot be read goes on, to Pay's own read of it. */
  async #owes(
    api: TillApi,
    billId: string,
    surface: "table" | "counter",
    still: () => boolean,
  ): Promise<boolean> {
    const shown = () => still() && this.host.showing(billId, surface);
    try {
      if ((await api.getBillBalance(billId)).status !== "settled") return true;
    } catch {
      return true;
    }
    if (!shown()) return false;
    try {
      const invoice = await api.getFiledTicket(billId);
      if (shown()) this.host.settled(billId, surface, invoice);
    } catch {
      if (shown()) this.host.say("held.reread_failed");
    }
    return false;
  }
}

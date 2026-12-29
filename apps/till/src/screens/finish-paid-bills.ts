import { finishBalance } from "../state/bill-payment.js";
import { hasRemainingDish } from "../state/sent-panel.js";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { BillComposition } from "../state/bill-windows.js";
import type { PartyBill } from "../api/floor-api.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import {
  billNumberLabel,
  emptyOpenBill,
  finishBlocker,
  overpaidOf,
  tipOrFullyRefunded,
  mayHoldOnlyTip,
  owing,
  paidOpenBill,
  shownBills,
} from "../state/bill-state.js";
import {
  PaidBillClose,
  correctionOf,
  documentToPrinter,
  unsentOf,
} from "../state/close-paid-bill.js";
import { withinLimit } from "../state/write-answer.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import type { CounterError } from "../state/counter-error.js";
import type { TillApp } from "../till-app.js";
import { errorText } from "../widgets/counter-error-message.js";
import type { FinishTableHost } from "./finish-table.js";
import { finishWaitsOn } from "./finish-table-pricing.js";
import { readInvoiceDeliveryOptions } from "./invoice-details-view.js";
import { readRefundBalance } from "./till-bill-refund.js";
import { hasSentDishes } from "./table-order-foot-options.js";
import { tablePaidBillTill } from "./table-paid-bill.js";
import { deliversAsFullInvoice } from "./ticket-delivery.js";

type PaidBillsApp = TillApp["viewOptions"];
/** Each bill's balance, with what a reopened one is due when closed. */
type Balances = Map<
  string,
  (BillBalance & { delivery?: InvoiceDeliveryOptions; emptyAfterPayment?: true }) | undefined
>;

const hasDishes = (app: PaidBillsApp, bill: PartyBill) =>
  !emptyOpenBill(bill, hasSentDishes(app.currentOrders(), bill.workingOrderId) ? 1 : 0, 0);

function hasUnsent(app: PaidBillsApp, id: string): boolean {
  return (
    app.unsentOnScreen(id) ||
    (id === app.bill.activeTabId && app.draftSync?.candidate != null) ||
    !!app.draftSync?.partyDrafts.some((draft) => draft.billId === id && draft.lines.length > 0)
  );
}

export async function showChangedBill(
  host: FinishTableHost,
  asked: BillComposition,
  ids: string[],
) {
  const app = host.viewOptions;
  const orders = app.currentOrders();
  const changed = shownBills(host.partyBills).filter((bill) => ids.includes(bill.workingOrderId));
  const empty =
    orders &&
    !app.currentOrdersUnread() &&
    changed.find(
      (bill) =>
        overpaidOf(bill) !== null &&
        !hasRemainingDish(orders, bill.workingOrderId) &&
        !hasUnsent(app, bill.workingOrderId),
    );
  const id = (empty || changed[0])?.workingOrderId;
  if (!id) return;
  if (host.activeTabId !== id) await host.switchBill(id);
  if (
    host.activeTabId !== id ||
    host.orderVisit() !== asked.visit ||
    host.hasLeftParty(asked.partyId, asked.sent) ||
    !host.orderShowing()
  )
    return;
  if (empty) {
    const excess = overpaidOf(empty)!;
    await host.refund(excess, { finish: true, most: excess });
  } else
    await host.renderRoot
      .querySelector("till-table-order-screen")
      ?.revealFootNotice(".bill-order-totals");
}

/** The bills Finish table closes itself. */
export function paidOpenBills(
  app: PaidBillsApp,
  bills: readonly PartyBill[],
  balances?: Balances,
): PartyBill[] {
  return bills.filter((bill) => {
    const id = bill.workingOrderId;
    // A held tip and a payment still in flight look alike until the balance arrives.
    if (!balances && mayHoldOnlyTip(bill)) return true;
    return (
      paidOpenBill(bill, balances?.get(id), {
        dishes: hasDishes(app, bill),
        unsent: hasUnsent(app, id),
      }) &&
      !app.paymentChecks().billPaymentHeld(id) &&
      !app.bill.renderRoot.querySelector("till-table-order-screen")?.paidBill?.changing(id) &&
      app.found.unanswered.get(id) === undefined
    );
  });
}

export async function readBalances(api: TillApi, bills: readonly PartyBill[]): Promise<Balances> {
  const read = bills.map(async ({ workingOrderId: id, reopened }) => {
    const [balance, delivery] = await Promise.all([
      readRefundBalance(api, id),
      reopened ? readInvoiceDeliveryOptions(api, id) : null,
    ]);
    let emptyAfterPayment = false;
    if (!reopened && balance && tipOrFullyRefunded(balance)) {
      const tab = await withinLimit(
        (signal) => api.getTabLines(id, { signal }),
        READ_LIMIT_MS,
      ).catch(() => undefined);
      if (!tab || tab.revision !== balance.revision) return [id, undefined] as const;
      emptyAfterPayment = tab.lines.length === 0;
    }
    return [
      id,
      balance && {
        ...finishBalance(balance),
        ...(delivery && { delivery }),
        ...(emptyAfterPayment && { emptyAfterPayment: true as const }),
      },
    ] as const;
  });
  return new Map(await Promise.all(read));
}

/** Whether Finish table opens its window on `bills`: for one paid over its total, or for paid ones
 * it can close with no other bill left to stop it. */
export async function finishOpensOn(
  app: PaidBillsApp,
  bills: readonly PartyBill[],
  shownId: string | undefined,
): Promise<{ opens: boolean; balances: Balances }> {
  const candidates = paidOpenBills(app, bills);
  const balances = await readBalances(app.bill.api, candidates);
  const closing = paidOpenBills(app, candidates, balances);
  const others = bills.filter((bill) => !closing.includes(bill));
  const waits = (bill: PartyBill) =>
    finishWaitsOn(bill) || (owing(bill) && !bill.leftUnpaid && hasDishes(app, bill));
  const opens =
    [...balances.values()].some((balance) => overpaidOf(balance ?? null) !== null) ||
    overpaidOf(finishBlocker(others, shownId) ?? null) !== null ||
    (closing.length > 0 && !others.some(waits));
  return { opens, balances };
}

/** A document of a bill Finish closed that did not go, and why when the till knows. */
export interface Undelivered {
  session: number;
  /** What says so of a full invoice or its correction; false for a receipt. */
  full: StringKey | false;
  why?: StringKey | undefined;
}

/** Says which of the documents did not go, beside a refusal already on screen, never instead of it.
 * Someone who has signed in since is not told. */
export function sayUndelivered(
  host: Pick<FinishTableHost, "operatorSession" | "readError" | "errorKey">,
  documents: readonly Undelivered[],
): void {
  const theirs = documents.filter(({ session }) => session === host.operatorSession);
  const receipts = theirs.filter(({ full }) => !full);
  const invoice = theirs.find(({ full }) => full);
  const said: (StringKey | undefined)[] = [];
  if (receipts.length > 0)
    said.push(receipts.length > 1 ? "paid.receipts_failed" : "paid.receipt_failed");
  said.push(receipts[0]?.why);
  said.push(...theirs.map(({ full }) => full || undefined));
  if (receipts.length === 0) said.push(invoice?.why);
  const undelivered = [...new Set(said.filter((key) => key !== undefined))];
  if (undelivered.length > 0) host.errorKey = { undelivered, after: host.readError() };
}

export function paidBillRows(app: PaidBillsApp, bills: readonly PartyBill[], balances: Balances) {
  const till = tablePaidBillTill(app);
  return bills.map((bill) => {
    const id = bill.workingOrderId;
    if (balances.get(id)?.emptyAfterPayment)
      return { label: billNumberLabel(bill), total: bill.total, words: t("deferred_close.close") };
    const delivery = balances.get(id)?.delivery;
    const correction = correctionOf(till, id, delivery);
    const what =
      correction === "new" ? "invoice" : (correction ?? (till.invoice(id) ? "invoice" : "receipt"));
    const corrected = correction && correction !== "new" ? "corrected_" : "";
    const prints = correction
      ? till.mayPrint() && !delivery?.correctionDue?.emailedTo
      : documentToPrinter(till, id);
    const words: StringKey =
      what === "unchanged"
        ? "table.finish_no_changes"
        : `table.finish_${corrected}${what}_to_${prints ? "print" : "issue"}`;
    return { label: billNumberLabel(bill), total: bill.total, words: t(words) };
  });
}

/** Closes `bills` one at a time, each document going as its bill says, until one is refused or
 * `current` is false. `undelivered` gains each document that went nowhere, and `unanswered` each
 * bill the box may have closed without the till hearing of it. */
export async function closePaidBills(
  app: PaidBillsApp,
  bills: readonly PartyBill[],
  balances: Balances,
  current: () => boolean,
  undelivered: Undelivered[],
  unanswered: Set<string>,
): Promise<{ refusal?: ReturnType<typeof errorText>; unanswered?: boolean }> {
  const session = app.bill.operatorSession;
  for (const { workingOrderId: id, reopened } of bills) {
    let closed = false;
    let said: CounterError | undefined;
    let lost = false;
    unanswered.delete(id);
    const close = new PaidBillClose(
      { requestUpdate: () => {} },
      {
        ...tablePaidBillTill(app),
        emptyAfterPayment: () => !!balances.get(id)?.emptyAfterPayment,
        shows: () => true,
        say: (error) => (said = error),
        refused: async (billId, cause) => {
          lost = isNetworkFailure(cause);
          if (app.bill.copiedBills.refused(cause, billId)) said = undefined;
          const { bills: read } = await app.tableReads().loadPartyBills();
          return read?.find((bill) => bill.workingOrderId === billId)?.status === "settled";
        },
        closed: (_, ticket, failed) => {
          closed = true;
          if (!ticket) return;
          const full = ticket.correction?.fullInvoice ?? deliversAsFullInvoice(ticket);
          if (failed || said !== undefined)
            undelivered.push({ session, full: full && unsentOf(ticket), why: failed?.reason });
        },
      },
    );
    await close.closeAsSaved(id);
    // The box delivers a reopened bill's correction itself, so the till owes it nothing.
    if (lost && !closed && !reopened) unanswered.add(id);
    if (!current()) return {};
    if (!closed) {
      const refusal = said === undefined ? "" : errorText(said, [], app.tables());
      return { refusal, unanswered: lost };
    }
  }
  return {};
}

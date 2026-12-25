import type { TillApi } from "../api/client.js";
import type { PartyBill } from "../api/floor-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import {
  billNumberLabel,
  emptyOpenBill,
  finishBlocker,
  overpaidOf,
  owing,
  paidOpenBill,
} from "../state/bill-state.js";
import { PaidBillClose, documentToPrinter } from "../state/close-paid-bill.js";
import type { CounterError } from "../state/counter-error.js";
import type { TillApp } from "../till-app.js";
import { errorText } from "../widgets/counter-error-message.js";
import { finishWaitsOn } from "./finish-table-pricing.js";
import { readRefundBalance } from "./till-bill-refund.js";
import { hasSentDishes } from "./table-order-foot-options.js";
import { tablePaidBillTill } from "./table-paid-bill.js";

type PaidBillsApp = TillApp["viewOptions"];
type Balances = Map<string, BillBalance | undefined>;

const hasDishes = (app: PaidBillsApp, bill: PartyBill) =>
  !emptyOpenBill(bill, hasSentDishes(app.currentOrders(), bill.workingOrderId) ? 1 : 0, 0);

/** The bills Finish table closes itself, by the test the bill's own button uses. */
export function paidOpenBills(
  app: PaidBillsApp,
  bills: readonly PartyBill[],
  balances: Balances = new Map(),
): PartyBill[] {
  return bills.filter((bill) => {
    const id = bill.workingOrderId;
    const unsent =
      app.unsentOnScreen(id) ||
      (id === app.bill.activeTabId && app.draftSync?.candidate != null) ||
      app.draftSync?.partyDrafts.some((draft) => draft.billId === id && draft.lines.length > 0);
    return (
      paidOpenBill(bill, balances.get(id), { dishes: hasDishes(app, bill), unsent: !!unsent }) &&
      !app.paymentChecks().billPaymentHeld(id) &&
      app.found.unanswered.get(id) === undefined
    );
  });
}

export async function readBalances(api: TillApi, bills: readonly PartyBill[]): Promise<Balances> {
  const read = bills.map(
    async ({ workingOrderId: id }) => [id, await readRefundBalance(api, id)] as const,
  );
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
    overpaidOf(finishBlocker(others, shownId) ?? null) !== null ||
    (closing.length > 0 && !others.some(waits));
  return { opens, balances };
}

/** Why a receipt of a bill Finish closed did not print, until the person has been told. */
export class UnprintedReceipt {
  #held?: { session: number; reason: StringKey } | undefined;

  note(session: number, reason: StringKey): void {
    this.#held ??= { session, reason };
  }

  /** Says nothing until the function it answers is called. */
  hold(): () => void {
    const held = this.#held;
    this.#held = undefined;
    return () => (this.#held = held);
  }

  /** Beside a refusal already on screen, never instead of it. */
  say(host: {
    readonly operatorSession: number;
    readError(): CounterError | undefined;
    set errorKey(error: CounterError | undefined);
  }): void {
    const held = this.#held;
    if (held === undefined) return;
    this.#held = undefined;
    if (held.session !== host.operatorSession) return;
    host.errorKey = {
      unprintedReceipt: held.reason,
      orderGone: held.reason !== "invoice.not_delivered",
      after: host.readError(),
    };
  }
}

export function paidBillRows(app: PaidBillsApp, bills: readonly PartyBill[]) {
  const till = tablePaidBillTill(app);
  return bills.map((bill) => {
    const full = till.invoice(bill.workingOrderId) !== null;
    const words: StringKey = documentToPrinter(till, bill.workingOrderId)
      ? full
        ? "table.finish_invoice_to_print"
        : "table.finish_receipt_to_print"
      : full
        ? "table.finish_invoice_to_issue"
        : "table.finish_receipt_to_issue";
    return { label: billNumberLabel(bill), total: bill.total, words: t(words) };
  });
}

/** Closes `bills` one at a time, each document going as its bill says, until one is refused or
 * `current` is false. `undelivered` is told why each document that went nowhere did not go. */
export async function closePaidBills(
  app: PaidBillsApp,
  bills: readonly PartyBill[],
  current: () => boolean,
  undelivered: (why: StringKey) => void,
): Promise<{ refusal?: ReturnType<typeof errorText> }> {
  for (const { workingOrderId: id } of bills) {
    let closed = false;
    let said: CounterError | undefined;
    const close = new PaidBillClose(
      { requestUpdate: () => {} },
      {
        ...tablePaidBillTill(app),
        shows: () => true,
        say: (error) => (said = error),
        refused: async (billId, cause) => {
          if (app.bill.copiedBills.refused(cause, billId)) said = undefined;
          const { bills: read } = await app.tableReads().loadPartyBills();
          return read?.find((bill) => bill.workingOrderId === billId)?.status === "settled";
        },
        closed: (_, _ticket, failed) => {
          closed = true;
          if (failed) undelivered(failed.reason);
          else if (said !== undefined)
            undelivered(said === "invoice.not_delivered" ? said : "paid.receipt_failed");
        },
      },
    );
    await close.closeAsSaved(id);
    if (!current()) return {};
    if (!closed) return { refusal: said === undefined ? "" : errorText(said, [], app.tables()) };
  }
  return {};
}

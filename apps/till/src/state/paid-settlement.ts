import type { PaymentHost } from "./bill-payment-results.js";
import { noteCheckedCard } from "./settled-cards.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import type { PayNotice } from "../widgets/pay-equipment.js";
import type { LitElement } from "lit";
import type { PartyBill } from "../api/floor-api.js";
import type { BillBalance, BillPaymentView, TillSaleResult } from "../api/payments-api.js";
import type { ReadBills } from "../till-app-helpers.js";
import { billLabel, finishBlocker, shownBills, stillToPay } from "./bill-state.js";
import type { CounterError } from "./counter-error.js";
import { discountsMatch, type readItemsSource } from "./items-paid.js";
import { nextPaidBill, owesPayment, paidPayment } from "./paid-payment.js";
import { finishedBill } from "./bill-edit.js";
import { moneyPlus } from "./bill-payment.js";
import { moneyIn } from "./pending-card-watch.js";
import { billAfterDocument } from "./reopened-bill.js";
import type { BillPaying } from "./table-pay-quote.js";
import type { PaidTicketContext, SettlementDocument, SettlementNext } from "./till-app-types.js";

// After Back or a reload there is no local payment result to finish the reader's check.
export function checkedSettledBill(
  open: BillPaying | null,
  balance: BillBalance,
  payment: BillPaymentView,
  taken: BillPaying["taken"],
) {
  if (taken?.paymentId === payment.id || open?.balance !== balance) return null;
  return payment.state === "received" && moneyIn(balance) ? open : null;
}

/** A finished bill's Pay takes what the box offers now, and closes once it offers nothing. */
export function followOffer(app: PaymentHost, id: number, { payAgain }: BillBalance): void {
  const now = app.billPayingNow(id);
  if (!now?.found?.finished || now.busy) return;
  const found = payAgain && { ...now.found, ...finishedBill(payAgain) };
  if (found) return void (app.billPaying = { ...now, found });
  app.releasePaidBill(now);
  app.placement().say("bill_pay.cash_bill_changed");
}

export function countedReceipt(
  payment: BillPaymentView,
  source: import("./pending-card-watch.js").EarlierCards,
) {
  return {
    paid: {
      method: payment.method,
      amount: moneyPlus(payment.applied, payment.tip),
      tip: payment.tip,
      change: null,
    },
    earlierCards: { ...source, counted: payment.submissionId },
  };
}

export function settlementForTicket(
  surface: SettlementDocument["surface"],
  ticket: TillSaleResult,
  reader?: { name: string | undefined; printsSlip: boolean },
): SettlementDocument {
  return {
    surface,
    cashChange:
      reader === undefined && ticket.tender.method === "cash" ? ticket.tender.change : null,
    paid: ticket.payment && paidPayment(ticket.payment, reader?.name, ticket.settledBalance),
    slipPaymentId: reader?.printsSlip ? undefined : ticket.slipPaymentId,
  };
}

export function settlementForPaidBill(
  open: BillPaying,
  payment: BillPaymentView | null,
  {
    slipPaymentId,
    paidOn,
    returnTo = open.billId,
    reader,
    items,
    balance = open.balance ?? undefined,
  }: PaidTicketContext,
  counterPaid: boolean,
): SettlementDocument {
  return {
    surface: open.surface,
    ...(open.found ? { found: true, keepsBasket: true } : {}),
    cashChange: payment?.change ?? null,
    paid:
      payment !== null && (paidOn === undefined || items !== undefined)
        ? paidPayment(
            payment,
            reader,
            balance?.workingOrderId === (paidOn ?? open.billId) ? balance : undefined,
          )
        : undefined,
    slipPaymentId,
    ...(paidOn === undefined ? {} : { returnTo, items }),
    ...(payment !== null && counterPaid
      ? {
          cashTendered: payment.tendered ?? undefined,
          items: items ?? { amount: payment.applied, tip: payment.tip, dishes: open.lines },
          ...(paidOn === undefined ? {} : { keepsBasket: true }),
        }
      : {}),
  };
}

interface SettlementActions {
  startsOnMenu(): boolean;
  newTableSale(): void;
  shown(): SettlementDocument | null;
  ticketId(): string | undefined;
  billId(): string | undefined;
  visit(): number;
  bills(): PartyBill[];
  tableTitle(): string;
  followItemsSource(): boolean;
  readNumber(): number;
  invalidateAmountRead(): void;
  readBills(follow?: boolean, passive?: boolean, retain?: boolean): Promise<ReadBills>;
  readItemsSource(bill: string): ReturnType<typeof readItemsSource>;
  readLines(): Promise<boolean>;
  linesSettled(): boolean;
  readBalance(): Promise<boolean>;
  rereadAmounts(bill: string, visit: number, withLines?: boolean): Promise<void>;
  switchTo(bill: string): Promise<boolean>;
  showCredited(bill: string): void;
  error(): CounterError | undefined;
  setError(error: CounterError | undefined): void;
  hasOwnEditWaiting(): boolean;
  askForOwedReceipt(): void;
  clearDocument(): void;
  clearTicket(): void;
  newSale(): void;
  leaveFindBill(): void;
  payCounter(id: string, way: "items" | "whole"): Promise<unknown>;
  replaceBasket(proceed: () => void): void;
}

type BillsStatus = "loading" | "ready" | "failed" | "offline";

export interface PaidTable {
  newSale?: boolean;
  backLabel?: string;
  table: string;
  bill: string;
  next?: PartyBill;
  checking: boolean;
  offline?: boolean;
  retry?: () => void;
  items?: NonNullable<SettlementDocument["items"]> & {
    source?: PartyBill;
    remaining?: NonNullable<Awaited<ReturnType<typeof readItemsSource>>>;
  };
}

export function settlementFlow(host: LitElement, actions: SettlementActions) {
  let billsStatus: BillsStatus = "loading";
  let itemsRead:
    | {
        document: SettlementDocument;
        bill?: PartyBill;
        remaining: Awaited<ReturnType<typeof readItemsSource>>;
      }
    | undefined;

  function setBillsStatus(status: BillsStatus): void {
    if (billsStatus === status) return;
    billsStatus = status;
    host.requestUpdate();
  }

  async function readBills(): Promise<void> {
    actions.invalidateAmountRead();
    setBillsStatus("loading");
    const document = actions.shown();
    const visit = actions.visit();
    const source = document?.items === undefined ? undefined : document.returnTo;
    itemsRead = undefined;
    const [{ read, bills, setAside }, remaining] = await Promise.all([
      actions.readBills(source === undefined || actions.followItemsSource(), true),
      source === undefined ? undefined : actions.readItemsSource(source),
    ]);
    if (document !== actions.shown()) return;
    if (source !== undefined && document !== null && visit === actions.visit()) {
      const bill = bills?.find((b) => b.workingOrderId === source);
      const mismatch =
        remaining?.due != null && (!bill || !discountsMatch(remaining.expected, bill.discounts));
      itemsRead = { document, bill, remaining: mismatch ? null : (remaining ?? null) };
      host.requestUpdate();
    }
    if (setAside && billsStatus === "loading") setBillsStatus("failed");
    if (
      bills !== null &&
      read === actions.readNumber() &&
      actions.error() === "table.reread_failed"
    )
      actions.setError(undefined);
  }

  function offersNewSale(document: SettlementDocument | null) {
    if (
      document?.surface !== "table" ||
      !document.paid ||
      (document.items !== undefined &&
        (itemsRead?.document !== document || itemsRead.remaining?.due !== null)) ||
      billsStatus !== "ready"
    )
      return false;
    const bills = shownBills(actions.bills());
    return (
      bills.some(
        (bill) => bill.workingOrderId === actions.ticketId() && bill.status === "settled",
      ) &&
      finishBlocker(bills, actions.ticketId()) === undefined &&
      actions.startsOnMenu()
    );
  }

  async function backToTable(document: SettlementDocument): Promise<void> {
    actions.clearDocument();
    const bills = actions.bills();
    const paid = bills.find((bill) => bill.workingOrderId === actions.ticketId());
    const others =
      paid === undefined
        ? []
        : shownBills(bills).filter((bill) => bill !== paid && stillToPay(bill));
    const next = billAfterDocument(document.returnTo, actions.billId(), others);
    const visit = actions.visit();
    const error = actions.error();
    if (
      !actions.hasOwnEditWaiting() ||
      typeof error !== "object" ||
      !("code" in error) ||
      error.code !== "bill.paid"
    )
      actions.setError(undefined);
    const moved = next !== undefined && (await actions.switchTo(next));
    const bill = actions.billId();
    if (bill === undefined) await actions.readBills();
    else if (moved)
      await Promise.all([actions.readLines(), actions.rereadAmounts(bill, visit, false)]);
    else await actions.rereadAmounts(bill, visit);
    if (moved) actions.showCredited(next);
  }

  async function payNext(
    next: string,
    items?: { way: "items" | "whole"; document: SettlementDocument },
  ): Promise<void> {
    const visit = actions.visit();
    const current = () => visit === actions.visit();
    const stillOwes = async () => {
      const { bills, read } = await actions.readBills(false, false, true);
      if (!current()) return false;
      if (read !== actions.readNumber() || bills === null) {
        actions.setError("table.reread_failed");
        return false;
      }
      if (bills.some((bill) => bill.workingOrderId === next && owesPayment(bill))) return true;
      if (items !== undefined && actions.shown() === null) await backToTable(items.document);
      return false;
    };
    if (!(await stillOwes())) return;
    if (!(await actions.switchTo(next)) || actions.billId() !== next) return;
    const [lines, balance] = await Promise.all([actions.readLines(), actions.readBalance()]);
    if (!current() || actions.billId() !== next) return;
    if (lines && actions.linesSettled()) {
      await stillOwes();
      return;
    }
    if (!lines || !balance) {
      actions.setError("table.reread_failed");
      return;
    }
    await host.updateComplete;
    const order = host.renderRoot.querySelector("till-table-order-screen");
    await order?.updateComplete;
    if (current() && actions.billId() === next && order?.orderId === next)
      order.openPay(items?.way);
  }

  return {
    readBills,
    billsRead(document: SettlementDocument | null, status: "ready" | "failed" | "offline"): void {
      if (document?.paid != null && document === actions.shown()) setBillsStatus(status);
    },
    view(): PaidTable {
      const document = actions.shown();
      const table = document?.surface === "table";
      const bills = table ? actions.bills() : [];
      const id = actions.ticketId();
      const paid = bills.find((bill) => bill.workingOrderId === id);
      const items = document?.items;
      const remaining = itemsRead?.document === document ? itemsRead?.remaining : undefined;
      const nextBills =
        items === undefined
          ? bills
          : bills.filter((bill) => bill.workingOrderId !== document?.returnTo);
      return {
        newSale: offersNewSale(document),
        table: table ? actions.tableTitle() : "",
        bill: paid === undefined ? "" : billLabel(paid),
        next: table && billsStatus === "ready" ? nextPaidBill(nextBills, id) : undefined,
        checking:
          table && (billsStatus === "loading" || (items !== undefined && remaining === undefined)),
        offline: table && billsStatus === "offline",
        retry:
          table && (billsStatus === "offline" || billsStatus === "failed" || remaining === null)
            ? readBills
            : undefined,
        ...(items === undefined
          ? {}
          : {
              items: {
                ...items,
                source: itemsRead?.document === document ? itemsRead?.bill : undefined,
                remaining: remaining ?? undefined,
              },
            }),
      };
    },
    close(next: SettlementNext, done = false): void {
      const document = actions.shown();
      if (document === null) return;
      const close = () => {
        if (actions.shown() !== document) return;
        if (document.surface !== "counter" || !document.keepsBasket || document.items === undefined)
          actions.askForOwedReceipt();
        if (done && offersNewSale(document)) {
          actions.clearDocument();
          actions.newTableSale();
        } else if (document.surface === "table" && next === null) void backToTable(document);
        else {
          actions.clearDocument();
          if (next === null && !document.keepsBasket) actions.newSale();
          else if (next === null && document.found && !document.earlierCards?.counted)
            actions.leaveFindBill();
        }
        actions.clearTicket();
        if (typeof next === "string") void payNext(next);
        else if (next !== null && document.returnTo !== undefined) {
          if (document.surface === "counter") void actions.payCounter(document.returnTo, next.way);
          else void payNext(document.returnTo, { way: next.way, document });
        }
      };
      if (document.surface === "table" || document.keepsBasket) close();
      else actions.replaceBasket(close);
    },
  };
}

export function lateCardNotice(payment: BillPaymentView): PayNotice {
  const amount = formatMoney(payment.applied, currentLocale());
  const received = payment.state === "received";
  const key = received ? "bill_pay.late_received" : "bill_pay.late_not_charged";
  const message = t(key).replace("{amount}", () => amount);
  return received ? { message, tone: "info" } : { message, tone: "refusal", lateDecline: true };
}

export async function reportCheckedCard(
  app: PaymentHost,
  original: BillPaying,
  result: { payment: BillPaymentView; balance: BillBalance },
) {
  const { balance, payment } = result;
  if (payment.state === "pending") return;
  const { billId, visit } = original;
  const api = app.api();
  if (balance.status === "settled") void app.printOwedReceipt(billId);
  const sameBill = () => {
    const row = app.shadowRoot()?.querySelector("till-find-bill-dialog")?.bill;
    return (
      api === app.api() &&
      visit === app.placement().operatorSession() &&
      !app.billPaying &&
      (!row || row.workingOrderId === billId)
    );
  };
  if (!sameBill()) return;
  // Closing a settled bill with a mark would request the same receipt again.
  const settled = balance.status === "settled";
  if (settled) noteCheckedCard(app.unknownCardOutcome, billId, result);
  await app.rereadPayingOrder(original, balance);
  if (!sameBill()) return;
  if (!settled) noteCheckedCard(app.unknownCardOutcome, billId, result);
  app.sayLateCard(payment, billId);
}

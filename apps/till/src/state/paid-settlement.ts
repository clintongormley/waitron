import type { LitElement } from "lit";
import type { PartyBill } from "../api/floor-api.js";
import type { TillSaleResult } from "../api/payments-api.js";
import type { ReadBills } from "../till-app-helpers.js";
import { billLabel, shownBills, stillToPay } from "./bill-state.js";
import type { CounterError } from "./counter-error.js";
import { nextPaidBill, owesPayment, paidPayment } from "./paid-payment.js";
import { billAfterDocument } from "./reopened-bill.js";
import type { SettlementDocument } from "./till-app-types.js";

export function settlementForTicket(
  surface: SettlementDocument["surface"],
  ticket: TillSaleResult,
  reader?: { name: string | undefined; printsSlip: boolean },
): SettlementDocument {
  return {
    surface,
    cashChange:
      reader === undefined && ticket.tender.method === "cash" ? ticket.tender.change : null,
    paid: ticket.payment && paidPayment(ticket.payment, reader?.name),
    slipPaymentId: reader?.printsSlip ? undefined : ticket.slipPaymentId,
  };
}

interface SettlementActions {
  shown(): SettlementDocument | null;
  ticketId(): string | undefined;
  billId(): string | undefined;
  visit(): number;
  bills(): PartyBill[];
  tableTitle(): string;
  readNumber(): number;
  invalidateAmountRead(): void;
  readBills(follow?: boolean, passive?: boolean, retain?: boolean): Promise<ReadBills>;
  readLines(): Promise<boolean>;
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
  replaceBasket(proceed: () => void): void;
}

type BillsStatus = "loading" | "ready" | "failed";

export interface PaidTable {
  table: string;
  bill: string;
  next?: PartyBill;
  checking: boolean;
  retry?: () => void;
}

export function settlementFlow(host: LitElement, actions: SettlementActions) {
  let billsStatus: BillsStatus = "loading";

  function setBillsStatus(status: BillsStatus): void {
    if (billsStatus === status) return;
    billsStatus = status;
    host.requestUpdate();
  }

  async function readBills(): Promise<void> {
    actions.invalidateAmountRead();
    setBillsStatus("loading");
    const document = actions.shown();
    const { read, bills, setAside } = await actions.readBills(true, true);
    if (document !== actions.shown()) return;
    if (setAside && billsStatus === "loading") setBillsStatus("failed");
    if (
      bills !== null &&
      read === actions.readNumber() &&
      actions.error() === "table.reread_failed"
    )
      actions.setError(undefined);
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

  async function payNext(next: string): Promise<void> {
    const visit = actions.visit();
    const current = () => visit === actions.visit();
    const { bills, read } = await actions.readBills(false, false, true);
    if (!current()) return;
    if (read !== actions.readNumber() || bills === null) {
      actions.setError("table.reread_failed");
      return;
    }
    if (!bills.some((bill) => bill.workingOrderId === next && owesPayment(bill))) return;
    if (!(await actions.switchTo(next)) || actions.billId() !== next) return;
    const [lines, balance] = await Promise.all([actions.readLines(), actions.readBalance()]);
    if (!current() || actions.billId() !== next) return;
    if (!lines || !balance) {
      actions.setError("table.reread_failed");
      return;
    }
    await host.updateComplete;
    const order = host.renderRoot.querySelector("till-table-order-screen");
    await order?.updateComplete;
    if (current() && actions.billId() === next && order?.orderId === next) order.openPay();
  }

  return {
    readBills,
    billsRead(document: SettlementDocument | null, status: "ready" | "failed"): void {
      if (document?.paid != null && document === actions.shown()) setBillsStatus(status);
    },
    view(): PaidTable {
      const document = actions.shown();
      const table = document?.surface === "table";
      const bills = table ? actions.bills() : [];
      const id = actions.ticketId();
      const paid = bills.find((bill) => bill.workingOrderId === id);
      return {
        table: table ? actions.tableTitle() : "",
        bill: paid === undefined ? "" : billLabel(paid),
        next:
          table && billsStatus === "ready" ? nextPaidBill(bills, id, document.returnTo) : undefined,
        checking: table && billsStatus === "loading",
        retry: table && billsStatus === "failed" ? () => void readBills() : undefined,
      };
    },
    close(next: string | null): void {
      const document = actions.shown();
      if (document === null) return;
      const close = () => {
        if (actions.shown() !== document) return;
        actions.askForOwedReceipt();
        if (document.surface === "table" && next === null) void backToTable(document);
        else {
          actions.clearDocument();
          if (next === null && !document.keepsBasket) actions.newSale();
        }
        actions.clearTicket();
        if (next !== null) void payNext(next);
      };
      if (document.surface === "table" || document.keepsBasket) close();
      else actions.replaceBasket(close);
    },
  };
}

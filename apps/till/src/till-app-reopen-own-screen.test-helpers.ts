import { expect, vi, type Mock } from "vitest";
import {
  checkBill,
  emit,
  flush,
  mountApp,
  openPartyTable,
  seated,
  shell,
  tabBill,
  tabLine,
  table7,
  tableOrder,
  till,
  toFloor,
} from "../test/party-app-fixture.js";
import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import {
  billOptions,
  billOrderRows,
  billRow,
  openPage,
  settled,
} from "../test/find-bill-fixtures.js";
import type { BillRow } from "./api/find-bill-types.js";
import type { NewestReceipt } from "./api/orders-api.js";
import type { TabLine } from "./api/kitchen-api.js";
import type { PartyBill } from "./api/floor-api.js";
import type { BillBalance, BillPaymentView, ZeroCloseResult } from "./api/payments-api.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { saleResult } from "../test/party-app-fixture.js";
import type { TillApp } from "./till-app.js";

export const ID = "wo-check";
export const PAID_AT = "2026-10-15T20:41:00.000Z";
export const row: PartyBill = {
  ...checkBill,
  workingOrderId: ID,
  status: "open",
  revision: 6,
  total: "60.00",
  outstanding: "0.00",
  hasPayments: true,
  invoiceNumber: "S/1203",
  reopened: true,
};
export const card = {
  id: "pay-1",
  tender: "card",
  state: "received",
  applied: "60.00",
  tip: "0.00",
  amount: "60.00",
  createdAt: PAID_AT,
  receivedAt: PAID_AT,
  refunds: [],
} as unknown as BillPaymentView;
export const balance: BillBalance = {
  ...settled,
  workingOrderId: ID,
  status: "open",
  saleId: "sale-1203",
  total: "60.00",
  received: "60.00",
  payments: [card],
};
export const wine: TabLine = {
  ...tabLine,
  id: "wine",
  name: "Red wine",
  quantity: "1",
  unitPriceGross: "60.00",
};
export const reopenedRow = (patch: Partial<BillRow> = {}): BillRow =>
  billRow({
    workingOrderId: ID,
    partyId: "v1",
    label: null,
    openedAt: PAID_AT,
    tables: ["Table 12"],
    total: "60.00",
    paid: "60.00",
    stillOwed: "0.00",
    state: "paid-not-handed-over",
    offTable: { paidAt: PAID_AT },
    ...patch,
  });

export let box: {
  bill: Partial<PartyBill>;
  balance: Partial<BillBalance>;
  reopened: boolean;
  atTable: boolean;
  mayReopen: boolean;
  unchanged: boolean;
  listed: BillRow;
  closedAt?: string;
  correction?: ZeroCloseResult["correction"];
  receipt: NewestReceipt;
  lines: TabLine[];
  removable: string[];
};
interface CloseSent {
  how: "print" | "email" | "unchanged";
  recipient?: string;
}

/** A bill as it was paid, reopened and not changed. */
export function resetBox() {
  history.replaceState(null, "", "/app/");
  box = {
    bill: {},
    balance: {},
    reopened: true,
    atTable: false,
    mayReopen: true,
    unchanged: true,
    listed: reopenedRow(),
    receipt: { saleId: "sale-1203", workingOrderId: ID },
    lines: [wine],
    removable: [],
  };
}

const edit = {
  billId: ID,
  editorId: null,
  editorName: null,
  editorVersion: 2,
  draftId: null,
  draftRevision: null,
};

export const boxApi = (over: Record<string, unknown> = {}): Record<string, Mock> => ({
  getTill: vi
    .fn()
    .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
  findBillOptions: vi.fn().mockResolvedValue({ ...billOptions, timeZone: "Europe/Madrid" }),
  listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
  listTransactions: vi.fn(async () => openPage([box.listed])),
  getFindBill: vi.fn(async () => ({ ...box.listed, edit, close: null })),
  getBillReopening: vi.fn(async () =>
    box.reopened
      ? {
          reopened: true,
          bill: {
            ...row,
            partyId: box.listed.partyId,
            orderNumber: box.listed.orderNumber,
            ...box.bill,
          },
          place: box.listed.tables,
          paidAt: box.listed.offTable?.paidAt ?? PAID_AT,
          atTable: box.atTable,
          receipt: box.receipt,
          dishes: billOrderRows(ID, box.lines),
          edit,
          removable: box.removable,
        }
      : {
          reopened: false,
          ...(box.correction && { correction: box.correction }),
          ...(box.closedAt && { closedAt: box.closedAt }),
          revision: 7,
          mayReopen: box.mayReopen,
          receipt: box.receipt,
        },
  ),
  getTabLines: vi.fn(async () => ({
    lines: box.lines,
    revision: 6,
    receiptTradingName: null,
  })),
  getBillBalance: vi.fn(async () => ({ ...balance, ...box.balance })),
  getInvoiceDeliveryOptions: vi.fn(async () => ({
    emailAvailable: true,
    printers: [],
    ...(box.unchanged ? { nothingToCorrect: true } : { correctionDue: { fullInvoice: false } }),
  })),
  closeZeroBill: vi.fn(async (): Promise<ZeroCloseResult> => {
    box.reopened = false;
    box.balance = { status: "settled" };
    return box.unchanged
      ? saleResult
      : ({
          ...saleResult,
          correction: { saleId: "sale-r", way: "printed", fullInvoice: false },
        } as unknown as ZeroCloseResult);
  }),
  closeReopenedBill: vi.fn(async (_id: string, { how, recipient }: CloseSent) => {
    box.reopened = false;
    box.balance = { ...box.balance, status: "settled" };
    if (!box.unchanged) {
      box.receipt = { saleId: "sale-r", workingOrderId: null };
      const way =
        how === "email" ? { way: "emailed" as const, recipient } : { way: "printed" as const };
      box.correction ??= { saleId: "sale-r", fullInvoice: false, ...way };
    }
    return {
      ...row,
      status: "settled",
      reopened: false,
      ...(how === "print" && { invoice: saleResult, correction: box.correction }),
    };
  }),
  getTransactionReceipt: vi.fn().mockResolvedValue(saleResult),
  getRefundableTenders: vi.fn().mockResolvedValue([]),
  ...(over as Record<string, Mock>),
});

export const own = (el: TillApp) => el.shadowRoot!.querySelector("till-reopened-bill-screen");
export const inOwn = (el: TillApp, selector: string) =>
  own(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
export const bills = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-screen");
export const billsShown = (el: TillApp) => bills(el) !== null && !bills(el)!.hidden;
export const receipt = (el: TillApp) => el.shadowRoot!.querySelector("till-ticket-view");
/** What stands above the receipt. */
export const line = (el: TillApp) =>
  receipt(el)?.shadowRoot!.querySelector("[data-full-invoice-line]");
export const said = (el: TillApp) => line(el)?.textContent.trim();
export const foot = (el: TillApp) =>
  [...own(el)!.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("[data-foot]")].map(
    (button) => [button.textContent.trim().replace(/\s+/g, " "), button.variant],
  );
export const press = (el: TillApp, selector: string) => inOwn(el, selector)!.click();
export const pressClose = (el: TillApp) => press(el, '[data-foot="reopened-close"]');
export const CLOSE: [string, string][] = [["Close", "primary"]];
/** Refund among the bill's own actions, above the foot. */
export const refundOffered = (el: TillApp) =>
  inOwn(el, "[data-give-back]")?.textContent?.trim().replace(/\s+/g, " ");
/** Close's page over the bill. */
export const closePage = (el: TillApp) =>
  inOwn(el, "till-close-bill-dialog") as HTMLElementTagNameMap["till-close-bill-dialog"] | null;
export const inPage = (el: TillApp, selector: string) =>
  closePage(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
/** Presses Close unless its page is open, then Close on the page, emailing to `recipient` where one is given. */
export async function closeChanged(el: TillApp, recipient?: string) {
  if (!closePage(el)) pressClose(el);
  await expect.poll(() => closePage(el)?.step.waiting).toBe(false);
  if (recipient !== undefined) {
    const change = (selector: string, value: string) => {
      inPage(el, selector)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
      return closePage(el)!.updateComplete;
    };
    await closePage(el)!.updateComplete;
    // A till that may not print offers email alone.
    if (inPage(el, "wt-segmented-control")) await change("wt-segmented-control", "email");
    await change(".receipt-way wt-input", recipient);
  }
  pastEarlyPress();
  inPage(el, "[data-close-bill]")!.click();
}
export const back = (el: TillApp) =>
  inOwn(el, "wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back", { bubbles: true }));

export async function openBills(el: TillApp, permissions?: string[]) {
  await toFloor(el, permissions);
  emit(shell(el), "find-bill");
  await expect.poll(() => billRowOf(el)).not.toBeNull();
}
export const billRowOf = (el: TillApp) =>
  bills(el)?.shadowRoot!.querySelector<HTMLElement>(`[data-bill="${ID}"]`) ?? null;

/** The bill on its own screen, opened from its row in Bills. */
export async function openFromBills(over: Record<string, unknown> = {}, permissions?: string[]) {
  const api = boxApi(over);
  const { el } = await mountApp(api);
  await openBills(el, permissions);
  billRowOf(el)!.click();
  await expect.poll(() => own(el) && inOwn(el, "[data-title-reopened]")).toBeTruthy();
  await flush(el);
  return { el, api };
}

/** The bill reopened from its table's menu, which another till finished meanwhile. */
export async function reopenAfterFinish(over: Record<string, unknown> = {}) {
  let answered = false;
  const paid = {
    ...row,
    status: "settled" as const,
    revision: 5,
    receiptAvailable: true,
    reopened: false,
  };
  const api = boxApi({
    finishTable: vi.fn(),
    getPartyBills: vi.fn(async () => [tabBill, paid]),
    getTablesState: vi.fn(async () => (answered ? [table7] : [seated(), table7])),
    reopenBill: vi.fn(async () => {
      answered = true;
      return { ...row, atTable: false };
    }),
    ...over,
  });
  const { el } = await mountApp(api);
  await openPartyTable(el);
  await switchToBill(tableOrder(el)!, ID);
  await flush(el);
  api.getTablesState!.mockClear();
  tableOrder(el)!
    .shadowRoot!.querySelector<HTMLElement>("[data-table-menu] [data-split-after-print]")!
    .click();
  await expect.poll(() => own(el) && inOwn(el, "[data-foot]")).toBeTruthy();
  await flush(el);
  return { el, api };
}

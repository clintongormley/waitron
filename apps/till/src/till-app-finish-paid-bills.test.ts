import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PartyBill } from "./api/floor-api.js";
import type { BillBalance } from "./api/payments-api.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  balanceOf,
  billOf,
  cardPaymentOf,
  drafts,
  emit,
  floor,
  flush,
  invoiceOf,
  lock,
  openTable,
  resetBillPayDrafts,
  shell,
  stubApi,
  tableOrder,
  text,
  till,
} from "../test/bill-pay-app.js";
import { appRefusal, appRefusals } from "../test/order-refusal.js";
import { noPrinter, receiptPrinterEquipment } from "../test/pay-equipment-fixtures.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

type Row = Partial<PartyBill> & { empty?: true };
const first: Row = {
  workingOrderId: "wo-4",
  billNumber: 1,
  total: "40.50",
  outstanding: "0.00",
  hasPayments: true,
};
const second: Row = { ...first, workingOrderId: "wo-5", billNumber: 2, total: "24.00" };
const already: Row = { ...first, workingOrderId: "wo-9", billNumber: 3, status: "settled" };
const invoice: Row = {
  invoiceType: "F1",
  recipient: { legalName: "Acme SL", taxId: "B12345678", address: "Calle 1", countryCode: "ES" },
};
const onA4: Row = { ...invoice, invoiceDelivery: { medium: "a4", pagePrinterId: "a4-1" } };
const unserved = {
  billId: "wo-4",
  billRevision: 0,
  lineId: "line-1",
  name: "Flan",
  quantity: "1.000",
  context: { billStatus: "settled", stage: "not_started", components: [] },
};

/** A box holding the table's `rows`, which closes a bill when asked and, as the real one does,
 * finishes the table only once every bill with dishes is closed and every dish is served. */
async function openBox(
  rows: Row[],
  {
    prints = true,
    equipment = receiptPrinterEquipment(),
    dish = false,
    before,
    api: over = {},
  }: {
    prints?: boolean;
    equipment?: object;
    dish?: boolean;
    /** Runs with the table open, before Finish table is pressed. */
    before?: (el: TillApp) => void;
    api?: Record<string, unknown>;
  } = {},
) {
  const bills = rows.map((row) => billOf(row) as PartyBill & { empty?: true });
  const billFor = (id: string) => bills.find((bill) => bill.workingOrderId === id)!;
  const log: string[] = [];
  const box = { bills, billFor, log, dish };
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      deviceId: "dev-1",
      capabilities: ["take-cash", "take-orders", ...(prints ? ["print-receipt"] : [])],
    }),
    getDeviceEquipment: vi.fn(async () => equipment),
    getPartyBills: vi.fn(async () => structuredClone(bills)),
    getBillBalance: vi.fn(async (id: string) => {
      const { total, outstanding, status, overpaid = "0.00" } = billFor(id);
      return balanceOf({
        workingOrderId: id,
        total,
        outstanding,
        status: status as BillBalance["status"],
        overpaid,
        payments: [cardPaymentOf({ applied: total })],
      });
    }),
    closeZeroBill: vi.fn(async (id: string) => {
      log.push(`close ${id}`);
      const bill = billFor(id);
      bill.status = "settled";
      return { ...invoiceOf(bill.total), invoiceType: bill.invoiceType };
    }),
    printReceipt: vi.fn(async (id: string) => void log.push(`print ${id}`)),
    finishTable: vi.fn(async () => {
      if (
        bills.some((bill) => (bill.status === "open" && !bill.empty) || Number(bill.overpaid) > 0)
      )
        throw { code: "party.bill_outstanding", status: 409 };
      if (box.dish) throw { code: "party.unserved_dishes", partyId: "v1", dishes: [unserved] };
      log.push("finish");
      return { state: "closed" };
    }),
    getCancellation: vi.fn(async () => ({
      billId: "wo-4",
      billRevision: 0,
      revision: 3,
      context: structuredClone(unserved.context),
    })),
    readCurrentOrders: vi.fn().mockResolvedValue({
      revision: 3,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      reminder: null,
      groups: [],
      ungrouped: [],
    }),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  before?.(el);
  emit(tableOrder(el), "finish-table");
  await flush(el, 8);
  return { el, api, box, log };
}

const sheet = (el: TillApp) => el.shadowRoot!.querySelector("[data-finish-overpaid]");
const rowsOf = (el: TillApp) =>
  [...(sheet(el)?.querySelectorAll("wt-menu-row") ?? [])].map((row) => [
    row.label,
    row.value,
    row.check,
  ]);
const finishButton = (el: TillApp) =>
  sheet(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-finish-settled]");
const redLine = (el: TillApp) => sheet(el)?.querySelector("wt-form-actions")?.error;
const documentWindow = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-settlement-document-dialog");
const dishWindow = (el: TillApp) => el.shadowRoot!.querySelector("till-finish-table-dialog");
const finishRefusal = (el: TillApp) =>
  text(tableOrder(el).shadowRoot!.querySelector("[data-finish-refusal]"));
async function finish(el: TillApp) {
  await expect.poll(() => finishButton(el)?.disabled).toBe(false);
  finishButton(el)!.click();
}
const NO_PRINTER = "Receipt could not print. No receipt printer is assigned to this device.";
const STILL_UNPAID = "A bill for this table is still unpaid.";

it("closes and prints each paid bill in turn, then finishes the table", async () => {
  const { el, log } = await openBox([first, second, already]);
  await expect
    .poll(() => rowsOf(el))
    .toEqual([
      ["Bill 1 · €40.50", "Receipt to print", false],
      ["Bill 2 · €24.00", "Receipt to print", false],
      ["Bill 3 · €40.50", "Paid", true],
    ]);
  expect(log).toEqual([]);
  await finish(el);
  await expect.poll(() => log.at(-1)).toBe("finish");
  expect(log).toEqual(["close wo-4", "print wo-4", "close wo-5", "print wo-5", "finish"]);
  await expect.poll(() => floor(el)).not.toBeNull();
  await flush(el);
  expect(appRefusal(el)).toBeNull();
});

it("with no printer, closes every bill, finishes the table and says so once", async () => {
  const { el, api, log } = await openBox([first, second], { equipment: noPrinter });
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "close wo-5", "finish"]);
  await expect.poll(() => text(appRefusal(el))).toBe(NO_PRINTER);
  expect(floor(el)).not.toBeNull();
  expect(documentWindow(el)).toBeNull();
  expect(api.printReceipt).not.toHaveBeenCalled();
});

it("on a till that may not print, lists the receipt to issue and says it could not print", async () => {
  const { el, log } = await openBox([first], { prints: false });
  await expect.poll(() => rowsOf(el)).toEqual([["Bill 1 · €40.50", "Receipt to issue", false]]);
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "finish"]);
  await expect.poll(() => text(appRefusal(el))).toBe("Receipt could not print.");
  expect(documentWindow(el)).toBeNull();
});

it("prints an invoice for an A4 printer with no receipt printer, and says nothing", async () => {
  const { el, log } = await openBox([{ ...first, ...onA4 }], {
    prints: false,
    equipment: noPrinter,
  });
  await expect.poll(() => rowsOf(el)).toEqual([["Bill 1 · €40.50", "Invoice to print", false]]);
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "finish"]);
  await flush(el);
  expect(appRefusal(el)).toBeNull();
});

it("sends an invoice saved for email its own way", async () => {
  const delivery = { medium: "email" as const, recipient: "ana@example.com" };
  const { el, api, log } = await openBox([{ ...first, ...invoice, invoiceDelivery: delivery }], {
    api: { getInvoiceDeliveries: vi.fn().mockResolvedValue({ history: [] }) },
  });
  await expect.poll(() => rowsOf(el)).toEqual([["Bill 1 · €40.50", "Invoice to issue", false]]);
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "finish"]);
  expect(api.printReceipt).not.toHaveBeenCalled();
  await expect.poll(() => text(appRefusal(el))).toBe("Full invoice not delivered");
});

it("stops at a refused bill, says why, and shows the closed one as paid", async () => {
  const { el, api, box, log } = await openBox([first, second]);
  const close = vi.mocked(api.closeZeroBill).getMockImplementation()!;
  vi.mocked(api.closeZeroBill).mockImplementation(async (id, ...rest) => {
    if (id === "wo-5") throw { code: "clock.unconfirmed", status: 409 };
    return close(id, ...rest);
  });
  await finish(el);
  await expect.poll(() => redLine(el)).not.toBeFalsy();
  await expect
    .poll(() => rowsOf(el))
    .toEqual([
      ["Bill 2 · €24.00", "Receipt to print", false],
      ["Bill 1 · €40.50", "Paid", true],
    ]);
  expect(log).toEqual(["close wo-4", "print wo-4"]);
  expect(api.finishTable).toHaveBeenCalledOnce();
  expect(box.billFor("wo-5").status).toBe("open");
});

it("prints the receipt of a bill whose close got no answer, and carries on", async () => {
  const { el, api, box, log } = await openBox([first, second]);
  vi.mocked(api.closeZeroBill).mockImplementationOnce(async (id) => {
    box.billFor(id).status = "settled";
    throw new TypeError("Failed to fetch");
  });
  await finish(el);
  await expect
    .poll(() => log)
    .toEqual(["close wo-4", "print wo-4", "close wo-5", "print wo-5", "finish"]);
});

it("leaves an empty bill out, and does not close it", async () => {
  const empty: Row = {
    workingOrderId: "wo-5",
    billNumber: 2,
    total: "0.00",
    outstanding: "0.00",
    empty: true,
  };
  const { el, log } = await openBox([first, empty]);
  await expect.poll(() => rowsOf(el)).toHaveLength(1);
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "print wo-4", "finish"]);
});

describe("still refuses", () => {
  it.each<[string, Row[]]>([
    ["a paid bill beside one that owes", [first, { ...second, outstanding: "4.00" }]],
    ["a bill waiting for a card", [{ ...first, reserved: "5.00" }]],
    ["a reopened bill", [{ ...first, reopened: true }]],
  ])("%s", async (_, rows) => {
    const { el, log } = await openBox(rows);
    await expect.poll(() => finishRefusal(el)).toContain(STILL_UNPAID);
    expect(sheet(el)).toBeNull();
    expect(log).toEqual([]);
  });

  it("a bill with another person's unsent dishes", async () => {
    drafts.drafts.push({
      id: "draft-2",
      partyId: "v1",
      billId: "wo-5",
      ownerId: "p2",
      ownerName: "Beto",
      revision: 1,
      takenOverFrom: null,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          id: "draft-line-1",
          sourceLineId: null,
          source: null,
          menuItemId: "menu-item-flan",
          variantId: null,
          menuVersionId: null,
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          makeAt: null,
          noMerge: false,
          unavailable: false,
        },
      ],
    });
    const { el, log } = await openBox([first, second]);
    await expect.poll(() => finishRefusal(el)).toContain(STILL_UNPAID);
    expect(sheet(el)).toBeNull();
    expect(log).toEqual([]);
  });

  it("a bill with a payment that got no answer", async () => {
    const { el, log } = await openBox([first], {
      before: (app) => {
        const { viewOptions } = app as unknown as {
          viewOptions: { paymentChecks(): { billPaymentHeld(id: string): boolean } };
        };
        vi.spyOn(viewOptions.paymentChecks(), "billPaymentHeld").mockReturnValue(true);
      },
    });
    await expect.poll(() => finishRefusal(el)).toContain(STILL_UNPAID);
    expect(sheet(el)).toBeNull();
    expect(log).toEqual([]);
  });

  it("a bill whose refund is under way", async () => {
    const refund = {
      id: "refund-1",
      paymentId: "pay-1",
      submissionId: "s-1",
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Overpaid",
      state: "pending" as const,
      createdAt: "2026-09-30T20:02:00.000Z",
      completedAt: null,
    };
    const { el, log } = await openBox([first], {
      api: {
        getBillBalance: vi.fn().mockResolvedValue(
          balanceOf({
            total: "40.50",
            outstanding: "0.00",
            payments: [cardPaymentOf({ refunds: [refund] })],
          }),
        ),
      },
    });
    await expect.poll(() => finishRefusal(el)).toContain(STILL_UNPAID);
    expect(sheet(el)).toBeNull();
    expect(log).toEqual([]);
  });
});

it("settles an overpaid bill as before, and closes the paid one beside it on Finish", async () => {
  const over: Row = { ...second, overpaid: "5.00" };
  const { el, api, box, log } = await openBox([first, over]);
  vi.mocked(api.keepOverpaidAsTip).mockImplementation(async (id: string) => {
    Object.assign(box.billFor(id), { status: "settled", overpaid: "0.00", keptTip: "5.00" });
    return balanceOf({
      workingOrderId: id,
      status: "settled",
      total: "24.00",
      outstanding: "0.00",
    });
  });
  const keep = () =>
    sheet(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-keep-as-tip]");
  await expect.poll(() => keep()?.disabled).toBe(false);
  expect(rowsOf(el)).toEqual([["Bill 1 · €40.50", "Receipt to print", false]]);
  expect(finishButton(el)!.disabled).toBe(true);
  keep()!.click();
  await expect
    .poll(() => rowsOf(el))
    .toEqual([
      ["Bill 1 · €40.50", "Receipt to print", false],
      ["Bill 2 · €24.00", "€5.00 kept as tip", true],
    ]);
  await finish(el);
  await expect.poll(() => log).toEqual(["print wo-5", "close wo-4", "print wo-4", "finish"]);
});

it.each(["signed out", "left the table"])(
  "closes no more bills once the person has %s",
  async (how) => {
    const { el, api, box, log } = await openBox([first, second]);
    const close = vi.mocked(api.closeZeroBill).getMockImplementation()!;
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    vi.mocked(api.closeZeroBill).mockImplementation(async (...args) => {
      const ticket = await close(...args);
      await answered;
      return ticket;
    });
    await finish(el);
    await expect.poll(() => log).toEqual(["close wo-4"]);
    // The same person is back at the same table before the first bill's answer comes.
    if (how === "signed out") {
      emit(tableOrder(el), "logout");
      await expect.poll(() => lock(el)).not.toBeNull();
      await openTable(el);
    } else {
      emit(shell(el), "screen-select", { screen: "floor" });
      await expect.poll(() => floor(el)).not.toBeNull();
      await flush(el);
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
    }
    answer();
    await flush(el, 8);
    expect(log.filter((entry) => entry !== "print wo-4")).toEqual(["close wo-4"]);
    expect(box.billFor("wo-5").status).toBe("open");
    expect(api.finishTable).toHaveBeenCalledOnce();
  },
);

describe("with a dish not served", () => {
  it("closes and prints, then asks about the dish; Back leaves the bill paid and the table open", async () => {
    const { el, log } = await openBox([first], { dish: true });
    await finish(el);
    await expect.poll(() => dishWindow(el)).not.toBeNull();
    expect(log).toEqual(["close wo-4", "print wo-4"]);
    emit(dishWindow(el)!, "finish-table-close");
    await flush(el, 8);
    expect(dishWindow(el)).toBeNull();
    expect(tableOrder(el).bills[0]!.status).toBe("settled");
    expect(log).toEqual(["close wo-4", "print wo-4"]);
    expect(refusals(el)).toBe("");
  });

  it("with no printer, says so once the dish window is left", async () => {
    const { el } = await openBox([first], { dish: true, equipment: noPrinter });
    await finish(el);
    await expect.poll(() => dishWindow(el)).not.toBeNull();
    await flush(el, 8);
    expect(refusals(el)).toBe("");
    emit(dishWindow(el)!, "finish-table-close");
    await expect.poll(() => refusals(el)).toBe(NO_PRINTER);
  });
});

it("says a table changed under the dish window and the receipt that could not print together", async () => {
  const { el } = await openBox([first], { dish: true, equipment: noPrinter });
  await finish(el);
  await expect.poll(() => dishWindow(el)).not.toBeNull();
  await dishWindow(el)!.changedTable!({ code: "party.out_of_date", partyId: "v1" });
  await expect.poll(() => refusals(el)).toMatch(/^.+ Receipt could not print\. No receipt/);
  expect(dishWindow(el)).toBeNull();
});

it("does not tell the next person of a receipt the one before could not print", async () => {
  const { el } = await openBox([first], { dish: true, equipment: noPrinter });
  await finish(el);
  await expect.poll(() => dishWindow(el)).not.toBeNull();
  emit(tableOrder(el), "logout");
  await expect.poll(() => lock(el)).not.toBeNull();
  await flush(el, 8);
  expect(refusals(el)).toBe("");
  expect((el as unknown as { errorKey: unknown }).errorKey).toBeUndefined();
});

it("says a refused finish and the receipt that could not print together", async () => {
  const { el, api } = await openBox([first], { equipment: noPrinter });
  vi.mocked(api.finishTable).mockRejectedValue({ code: "draft.taken_over", status: 409 });
  await finish(el);
  await expect.poll(() => refusals(el)).toContain(NO_PRINTER);
  expect(refusals(el)).toMatch(/^.+ Receipt could not print\./);
});

/** Everything the till is refusing on screen, each sentence once. */
function refusals(el: TillApp): string {
  return appRefusals(el).map(text).join(" | ");
}

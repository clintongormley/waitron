import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TillApi } from "./api/client.js";
import type { Draft } from "./api/drafts-api.js";
import type { PartyBill } from "./api/floor-api.js";
import type { BillBalance } from "./api/payments-api.js";
import type { DraftSync } from "./state/draft-sync.js";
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
  heldTable,
  invoiceOf,
  lock,
  openTable,
  paymentOf,
  resetBillPayDrafts,
  shell,
  stubApi,
  tableOrder,
  text,
  till,
  OWED_PRINT,
} from "../test/bill-pay-app.js";
import { allergyView } from "../test/allergy-app-fixture.js";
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
const givenBack = paymentOf({
  applied: "40.50",
  refunds: [{ state: "completed", appliedAmount: "40.50", tipAmount: "0.00" }] as never,
});
const unserved = {
  billId: "wo-4",
  billRevision: 0,
  lineId: "line-1",
  name: "Flan",
  quantity: "1.000",
  context: { billStatus: "settled", stage: "not_started", components: [] },
};

/** Another person's dish, not sent, on Bill 2. */
const othersDraft: Draft = {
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
};
/** Another till takes Bill 1 and lets it go. */
function editElsewhere(): void {
  drafts.drafts.push({ ...othersDraft, billId: "wo-4" });
  drafts.edit("wo-4");
  drafts.drafts.pop();
  drafts.edit("wo-4");
}
const flan = { name: "Flan", unitPriceGross: "4.00", takeawayRateBp: null };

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
    before?: (el: TillApp, box: { api: TillApi; bills: PartyBill[] }) => void | Promise<void>;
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
    closeZeroBill: vi.fn(async (id: string, billRequest: { emptyAfterPayment?: true }) => {
      log.push(`close ${id}`);
      const bill = billFor(id);
      bill.status = "settled";
      if (billRequest.emptyAfterPayment) return undefined;
      return { ...invoiceOf(bill.total), invoiceType: bill.invoiceType };
    }),
    printReceipt: vi.fn(async (id: string) => void log.push(`print ${id}`)),
    finishTable: vi.fn(async () => {
      if (
        bills.some(
          (bill) => (bill.status !== "settled" && !bill.empty) || Number(bill.overpaid) > 0,
        )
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
  await before?.(el, { api, bills });
  emit(tableOrder(el), "finish-table");
  await flush(el, 8);
  return { el, api, box, log };
}

const draftOf = (el: TillApp) =>
  (el as unknown as { viewOptions: { draftSync: DraftSync } }).viewOptions.draftSync;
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
const NOT_DELIVERED = "Full invoice not delivered.";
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

it.each<[string, Row, Partial<BillBalance>]>([
  ["free", { total: "0.00", hasPayments: false }, { payments: [] }],
  ["paid", {}, {}],
  ["whose money was all given back", { total: "0.00" }, { payments: [givenBack] }],
])(
  "closes an order %s, sent from a Counter and moved to the table, once and finishes",
  async (_, over, balance) => {
    const { el, api, log } = await openBox([{ ...first, ...over, status: "placed" }], {
      api: {
        getBillBalance: vi.fn(async () =>
          balanceOf({
            total: over.total ?? first.total!,
            outstanding: "0.00",
            status: "placed",
            payments: [cardPaymentOf({ applied: first.total! })],
            ...balance,
          }),
        ),
      },
    });
    await expect.poll(() => rowsOf(el)).toHaveLength(1);
    await finish(el);
    await expect.poll(() => log).toEqual(["close wo-4", "print wo-4", "finish"]);
    expect(vi.mocked(api.closeZeroBill).mock.calls).toEqual([
      ["wo-4", expect.objectContaining({ sent: true })],
    ]);
  },
);

describe("a reopened bill with nothing owed", () => {
  const again: Row = { ...first, reopened: true };
  const due = (over: object = {}) => ({ correctionDue: { fullInvoice: false, ...over } });
  const options = (over: object) => ({
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], ...over }),
  });
  it.each<[string, Row, Record<string, unknown>, boolean, string]>([
    ["prints", {}, options(due()), true, "Corrected receipt to print"],
    ["emails", {}, options(due({ emailedTo: "a@b.es" })), true, "Corrected receipt to issue"],
    ["may not print", {}, options(due()), false, "Corrected receipt to issue"],
    ["prints", invoice, options(due({ fullInvoice: true })), true, "Corrected invoice to print"],
    ["may not print", {}, options(due({ fullInvoice: true })), false, "Corrected invoice to issue"],
    ["prints a new", {}, options(due({ files: "new" })), true, "Invoice to print"],
    ["may not print a new", {}, options(due({ files: "new" })), false, "Invoice to issue"],
    ["finds nothing to correct", {}, options({ nothingToCorrect: true }), true, "No changes"],
    [
      "cannot read what to correct",
      invoice,
      { getInvoiceDeliveryOptions: vi.fn().mockRejectedValue(new TypeError("lost")) },
      true,
      "Corrected invoice to print",
    ],
  ])("is listed by a till that %s (%o)", async (_, over, api, prints, words) => {
    const { el } = await openBox([{ ...again, ...over }, second], { api, prints });
    const other = prints ? "Receipt to print" : "Receipt to issue";
    await expect
      .poll(() => rowsOf(el))
      .toEqual([
        ["Bill 1 · €40.50", words, false],
        ["Bill 2 · €24.00", other, false],
      ]);
  });

  it.each<[string, Row]>([
    ["paid", {}],
    ["emptied, its money given back", { total: "0.00" }],
  ])("does not send staff to Pay (%s)", async (_, over) => {
    const { el, log, api } = await openBox([{ ...again, ...over }, second], {
      api: options(due()),
    });
    await finish(el);
    await expect.poll(() => log).toEqual(["close wo-4", "close wo-5", "print wo-5", "finish"]);
    expect(appRefusal(el)).toBeNull();
    expect(vi.mocked(api.closeZeroBill).mock.calls[0]![1]).not.toHaveProperty("receipt");
  });

  it("whose correction is refused stops before the table is freed", async () => {
    const { el, api, log } = await openBox([again, second], { api: options(due()) });
    vi.mocked(api.closeZeroBill).mockRejectedValue({ code: "clock.unconfirmed", status: 409 });
    await finish(el);
    await expect
      .poll(() => redLine(el))
      .toBe("Can't be recorded: the box is waiting for its time to be confirmed.");
    expect(api.closeZeroBill).toHaveBeenCalledOnce();
    expect(log).toEqual([]);
  });

  it.each([
    [false, noPrinter, true, NO_PRINTER],
    [true, undefined, true, "Invoice correction not delivered."],
    [true, undefined, false, "Invoice correction not delivered."],
    ["new", undefined, true, "Full invoice not delivered."],
  ])(
    "whose correction did not go is said on the floor (%s)",
    async (full, equipment, prints, words) => {
      const setup = { equipment, prints, api: options(due()) };
      const { el, api, box, log } = await openBox([again], setup);
      vi.mocked(api.closeZeroBill).mockImplementation(async (id) => {
        box.billFor(id).status = "settled";
        const correction = {
          saleId: "sale-2",
          fullInvoice: full !== false,
          way: "listed" as const,
          ...(full === "new" && { files: "new" as const }),
        };
        return { ...invoiceOf("40.50"), correction };
      });
      await finish(el);
      await expect.poll(() => log).toEqual(["finish"]);
      await expect.poll(() => text(appRefusal(el))).toBe(words);
      expect(api.printReceipt).not.toHaveBeenCalled();
    },
  );

  it("is printed by the box alone when its close is found done only later", async () => {
    const { el, api, box, log } = await openBox([again, second], { api: options(due()) });
    const read = vi.mocked(api.getPartyBills).getMockImplementation()!;
    vi.mocked(api.closeZeroBill).mockImplementationOnce(async (id) => {
      box.billFor(id).status = "settled";
      vi.mocked(api.getPartyBills).mockRejectedValue(new TypeError("Failed to fetch"));
      throw new TypeError("Failed to fetch");
    });
    const retry = () => sheet(el)!.querySelector<HTMLElement>("[data-finish-retry]");
    await finish(el);
    await expect.poll(retry).not.toBeNull();
    vi.mocked(api.getPartyBills).mockImplementation(read);
    retry()!.click();
    await finish(el);
    await expect.poll(() => log).toEqual(["close wo-5", "print wo-5", "finish"]);
  });
});

it("asks about allergies before closing a paid bill that still has a dish to send: cancelled, closes nothing; answered, goes on", async () => {
  const target = { kind: "lines" as const, orderId: "wo-4", lineNos: [] };
  const savePartyAllergy = vi.fn().mockResolvedValue(allergyView("none"));
  const { el, api, log } = await openBox([first], {
    api: {
      savePartyAllergy,
      previewPartyAllergy: vi.fn().mockResolvedValue(allergyView(null, target)),
    },
  });
  const unanswered = { code: "allergy.unanswered", status: 409, partyId: "v1" };
  vi.mocked(api.closeZeroBill).mockRejectedValueOnce(unanswered).mockRejectedValueOnce(unanswered);
  const question = () => el.shadowRoot!.querySelector("till-party-allergy-dialog");
  const answer = (button: string) =>
    userEvent.click(question()!.shadowRoot!.querySelector<HTMLElement>(button)!);
  await finish(el);
  await expect.poll(question).not.toBeNull();
  await answer("[data-cancel]");
  await expect.poll(() => finishButton(el)?.disabled).toBe(false);
  expect(question()).toBeNull();
  expect(redLine(el)).toBe("");
  expect(log).toEqual([]);

  await finish(el);
  await expect.poll(question).not.toBeNull();
  await answer("[data-none]");
  await expect.poll(() => log).toEqual(["close wo-4", "print wo-4", "finish"]);
  expect(savePartyAllergy).toHaveBeenCalledOnce();
});

it("with no printer, closes every bill, finishes the table and says so once", async () => {
  const { el, api, log } = await openBox([first, second], { equipment: noPrinter });
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "close wo-5", "finish"]);
  await expect
    .poll(() => text(appRefusal(el)))
    .toBe("Receipts could not print. No receipt printer is assigned to this device.");
  expect(floor(el)).not.toBeNull();
  expect(documentWindow(el)).toBeNull();
  expect(api.printReceipt).not.toHaveBeenCalled();
});

it("says once, on the floor, that the box refused the receipts of two bills it closed", async () => {
  const { el, api } = await openBox([first, second], {
    api: { printReceipt: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }) },
  });
  await finish(el);
  await expect.poll(() => vi.mocked(api.finishTable).mock.results.at(-1)?.type).toBe("return");
  await expect.poll(() => floor(el)?.checkVisibility()).toBe(true);
  await flush(el, 8);
  expect(appRefusals(el).map((box) => text(box))).toEqual(["4: Receipts could not print."]);
});

it("on a till that may not print, lists the receipt to issue and says it could not print", async () => {
  const { el, log } = await openBox([first], { prints: false });
  await expect.poll(() => rowsOf(el)).toEqual([["Bill 1 · €40.50", "Receipt to issue", false]]);
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "finish"]);
  await expect.poll(() => text(appRefusal(el))).toBe("Receipt could not print.");
  expect(documentWindow(el)).toBeNull();
});

it("closes an invoice for an A4 printer with no receipt printer, and says nothing", async () => {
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
  await expect.poll(() => text(appRefusal(el))).toBe(NOT_DELIVERED);
});

it("says a full invoice with no printer was not delivered, and why", async () => {
  const { el } = await openBox([{ ...first, ...invoice }], { equipment: noPrinter });
  await expect.poll(() => rowsOf(el)).toEqual([["Bill 1 · €40.50", "Invoice to print", false]]);
  await finish(el);
  await expect
    .poll(() => text(appRefusal(el)))
    .toBe(
      `${NOT_DELIVERED} No receipt printer is assigned to this device to print the invoice on.`,
    );
});

it.each([
  ["receipt first", [first, { ...second, ...invoice }]],
  ["invoice first", [{ ...first, ...invoice }, second]],
])("names a receipt and an invoice that both failed, the %s", async (_, rows) => {
  const { el } = await openBox(rows, { equipment: noPrinter });
  await finish(el);
  await expect.poll(() => text(appRefusal(el))).toBe(`${NO_PRINTER} ${NOT_DELIVERED}`);
});

it("keeps Finish table's colour and focus, with its spinner, while the bills close", async () => {
  const { el, api, log } = await openBox([first, second]);
  const close = vi.mocked(api.closeZeroBill).getMockImplementation()!;
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  vi.mocked(api.closeZeroBill).mockImplementation(async (...args) => {
    await answered;
    return close(...args);
  });
  await expect.poll(() => finishButton(el)?.disabled).toBe(false);
  expect(finishButton(el)!.loading).toBe(false);
  finishButton(el)!.focus();
  await userEvent.click(finishButton(el)!);
  await expect.poll(() => finishButton(el)!.loading).toBe(true);
  expect(finishButton(el)!.variant).toBe("primary");
  expect(finishButton(el)!.disabled).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(finishButton(el));
  await userEvent.click(finishButton(el)!, { force: true });
  await flush(el);
  expect(api.closeZeroBill).toHaveBeenCalledOnce();
  answer();
  await expect.poll(() => log.at(-1)).toBe("finish");
  expect(api.closeZeroBill).toHaveBeenCalledTimes(2);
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

it.each(["Try again", "Back"])(
  "asks for the receipt of a bill that %s then finds closed, its close and the reads after it unanswered",
  async (how) => {
    const { el, api, box, log } = await openBox([first, second]);
    const read = vi.mocked(api.getPartyBills).getMockImplementation()!;
    vi.mocked(api.closeZeroBill).mockImplementationOnce(async (id) => {
      box.billFor(id).status = "settled";
      vi.mocked(api.getPartyBills).mockRejectedValue(new TypeError("Failed to fetch"));
      throw new TypeError("Failed to fetch");
    });
    const button = (name: string) => sheet(el)!.querySelector<HTMLElement>(`[data-finish-${name}]`);
    await finish(el);
    await expect.poll(() => button("retry")).not.toBeNull();
    expect(redLine(el)).toBe("The box did not answer.");
    expect(log).toEqual([]);
    vi.mocked(api.getPartyBills).mockImplementation(read);
    if (how === "Try again") button("retry")!.click();
    else {
      button("back")!.click();
      await flush(el);
      emit(tableOrder(el), "finish-table");
    }
    await expect.poll(() => log).toEqual(["print wo-4"]);
    expect(api.printReceipt).toHaveBeenCalledWith("wo-4", OWED_PRINT);
    await finish(el);
    await expect.poll(() => log).toEqual(["print wo-4", "close wo-5", "print wo-5", "finish"]);
  },
);

/** Table 4 with `rows`, and table 5 whose one paid bill, wo-9, is open. */
async function openTwoTables(rows: Row[]) {
  const other = billOf({ ...already, status: "open", partyId: "v2" });
  const opened = await openBox(rows, {
    api: {
      getTablesState: vi
        .fn()
        .mockResolvedValue([
          heldTable(),
          { ...heldTable({ id: "v2" }), id: "t5", label: "5", shortName: "5" },
        ]),
    },
  });
  const { api, box } = opened;
  const bills = vi.mocked(api.getPartyBills).getMockImplementation()!;
  vi.mocked(api.getPartyBills).mockImplementation(async (id, ...rest) =>
    id === "v2" ? [structuredClone(other)] : bills(id, ...rest),
  );
  const balance = vi.mocked(api.getBillBalance).getMockImplementation()!;
  vi.mocked(api.getBillBalance).mockImplementation(async (id, ...rest) =>
    id === "wo-9"
      ? balanceOf({ workingOrderId: id, total: other.total, outstanding: "0.00" })
      : balance(id, ...rest),
  );
  const close = vi.mocked(api.closeZeroBill).getMockImplementation()!;
  vi.mocked(api.closeZeroBill).mockImplementation(async (id, ...rest) => {
    if (id !== "wo-9") return close(id, ...rest);
    other.status = "settled";
    return invoiceOf(other.total);
  });
  vi.mocked(api.finishTable).mockImplementation(async () => {
    if (other.status === "open") throw { code: "party.bill_outstanding", status: 409 };
    box.log.push("finish");
    return { state: "closed" };
  });
  return opened;
}

async function toFloor(el: TillApp): Promise<void> {
  emit(shell(el), "screen-select", { screen: "floor" });
  await expect.poll(() => tableOrder(el)?.checkVisibility() ?? false).toBe(false);
  await flush(el);
}

async function toTable(el: TillApp, tableId: string): Promise<void> {
  await toFloor(el);
  emit(floor(el), "open-table", { tableId, seated: true });
  await flush(el, 8);
}

const receiptsAsked = (api: TillApi, bill: string) =>
  vi.mocked(api.printReceipt).mock.calls.filter(([id]) => id === bill);

it("asks for the receipt of an unanswered close, later read as closed, after another table is finished", async () => {
  const { el, api, log } = await openTwoTables([first]);
  const read = vi.mocked(api.getPartyBills).getMockImplementation()!;
  const close = vi.mocked(api.closeZeroBill).getMockImplementation()!;
  vi.mocked(api.closeZeroBill).mockImplementationOnce(async (...args) => {
    await close(...args);
    vi.mocked(api.getPartyBills).mockRejectedValue(new TypeError("Failed to fetch"));
    throw new TypeError("Failed to fetch");
  });
  await finish(el);
  await expect.poll(() => sheet(el)?.querySelector("[data-finish-retry]")).toBeTruthy();
  vi.mocked(api.getPartyBills).mockImplementation(read);
  sheet(el)!.querySelector<HTMLElement>("[data-finish-back]")!.click();
  await flush(el);
  await toTable(el, "t5");
  emit(tableOrder(el), "finish-table");
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "print wo-9", "finish"]);
  await toTable(el, "t4");
  await expect.poll(() => receiptsAsked(api, "wo-4")).toHaveLength(1);
  await flush(el, 8);
  expect(receiptsAsked(api, "wo-4")).toEqual([["wo-4", OWED_PRINT]]);
});

it("asks for the receipt once when an unanswered close never reached the box and Finish closes it", async () => {
  const { el, api, log } = await openBox([first]);
  vi.mocked(api.closeZeroBill).mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await finish(el);
  await expect.poll(() => redLine(el)).toBe("The box did not answer.");
  expect(receiptsAsked(api, "wo-4")).toEqual([]);
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "print wo-4", "finish"]);
  await flush(el, 8);
  expect(receiptsAsked(api, "wo-4")).toEqual([["wo-4", OWED_PRINT]]);
});

it.each(["opened again", "left for the floor", "left for another table"])(
  "asks for the receipt once when a close goes unanswered with the table %s",
  async (where) => {
    const { el, api, log } = await openTwoTables([first, second]);
    const close = vi.mocked(api.closeZeroBill).getMockImplementation()!;
    let fail!: () => void;
    const failed = new Promise<void>((resolve) => (fail = resolve));
    vi.mocked(api.closeZeroBill).mockImplementationOnce(async (...args) => {
      await close(...args);
      await failed;
      throw new TypeError("Failed to fetch");
    });
    await finish(el);
    await expect.poll(() => log).toEqual(["close wo-4"]);
    await toFloor(el);
    if (where === "opened again") await toTable(el, "t4");
    if (where === "left for another table") await toTable(el, "t5");
    fail();
    await flush(el, 8);
    if (where !== "opened again") await toTable(el, "t4");
    await expect.poll(() => receiptsAsked(api, "wo-4")).toHaveLength(1);
    await flush(el, 8);
    expect(receiptsAsked(api, "wo-4")).toEqual([["wo-4", OWED_PRINT]]);
    expect(log).not.toContain("close wo-5");
  },
);

it("reads the edits again after a close is refused as out of date, for the next press", async () => {
  const { el, api, log } = await openBox([first]);
  vi.mocked(api.closeZeroBill).mockImplementationOnce(async () => {
    editElsewhere();
    throw { code: "draft.out_of_date", status: 409 };
  });
  await finish(el);
  await expect.poll(() => redLine(el)).toBe("This order has changed since you opened it.");
  await finish(el);
  await expect.poll(() => log.at(-1)).toBe("finish");
  const sent = vi.mocked(api.closeZeroBill).mock.calls.map(([, ask]) => ask.expectedEdit);
  expect(sent[1]!.editorVersion).toBe(drafts.edit("wo-4").editorVersion);
  expect(sent[1]).not.toEqual(sent[0]);
});

it("asks whether a bill from the copy was paid when its close is refused for that", async () => {
  const { el, api } = await openBox([first], {
    api: { retrieveWorkingOrder: vi.fn().mockResolvedValue({ id: "wo-4", fromCopy: true }) },
  });
  vi.mocked(api.closeZeroBill).mockRejectedValue({
    code: "copied_bill.unanswered",
    status: 409,
    workingOrderId: "wo-4",
  });
  await finish(el);
  await expect.poll(() => el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull();
  expect(redLine(el)).toBe("");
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
    ["a reopened bill that owes", [{ ...first, reopened: true, outstanding: "4.00" }]],
    ["a placed bill that has its receipt", [{ ...first, status: "placed", invoiceNumber: "A/1" }]],
  ])("%s", async (_, rows) => {
    const { el, log } = await openBox(rows);
    await expect.poll(() => finishRefusal(el)).toContain(STILL_UNPAID);
    expect(sheet(el)).toBeNull();
    expect(log).toEqual([]);
  });

  it("a bill listed as paid when its balance says it owes", async () => {
    const { el, log } = await openBox([first], {
      api: {
        getBillBalance: vi
          .fn()
          .mockResolvedValue(
            balanceOf({ workingOrderId: "wo-4", total: "40.50", outstanding: "5.00" }),
          ),
      },
    });
    await expect.poll(() => finishRefusal(el)).toContain(STILL_UNPAID);
    expect(sheet(el)).toBeNull();
    expect(log).toEqual([]);
  });

  it("a bill with another person's unsent dishes", async () => {
    drafts.drafts.push(othersDraft);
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

  it("a bill with a dish of your own saved and not sent", async () => {
    drafts.drafts.push({ ...othersDraft, billId: "wo-4", ownerId: "p1", ownerName: "Ana" });
    const { el, log } = await openBox([first, second], {
      before: (app) => expect(draftOf(app).store.lineCount).toBe(1),
    });
    await expect.poll(() => finishRefusal(el)).toContain(STILL_UNPAID);
    expect(sheet(el)).toBeNull();
    expect(log).toEqual([]);
  });

  it.each(["not sent or saved yet", "put aside as the bill changed elsewhere"])(
    "a bill with a dish of your own %s",
    async (how) => {
      const { el, log } = await openBox([first], {
        api: { saveDraft: vi.fn(() => new Promise(() => {})) },
        before: async (app) => {
          const sync = draftOf(app);
          sync.store.addCustomItem(flan, null);
          if (how !== "not sent or saved yet") {
            editElsewhere();
            await sync.load({ waitLimitMs: 1_000 });
          }
          expect(sync.store.lineCount).toBe(how === "not sent or saved yet" ? 1 : 0);
        },
      });
      await expect.poll(() => tableOrder(el).finishRefused).toBe(true);
      expect(finishRefusal(el)).toContain(STILL_UNPAID);
      expect(sheet(el)).toBeNull();
      expect(log).toEqual([]);
    },
  );

  it("a bill whose whole payment got no answer", async () => {
    const { el, api, log } = await openBox(
      [{ ...first, outstanding: "40.50", hasPayments: false }],
      {
        api: { recordSale: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) },
        before: async (app, { bills }) => {
          emit(tableOrder(app), "pay-tab", { method: "cash", tendered: "40.50", amount: "40.50" });
          await flush(app, 8);
          Object.assign(bills[0]!, { outstanding: "0.00", hasPayments: true });
        },
      },
    );
    expect(api.recordSale).toHaveBeenCalled();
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

it("Finish closes an empty refunded bill without printing", async () => {
  const refunded = balanceOf({ total: "0.00", outstanding: "0.00", payments: [givenBack] });
  const { el, log } = await openBox([{ ...first, total: "0.00" }], {
    api: {
      getBillBalance: vi.fn().mockResolvedValue(refunded),
      getTabLines: vi.fn(async () => ({ lines: [], revision: 0, receiptTradingName: null })),
    },
  });
  await expect.poll(() => rowsOf(el)).toEqual([["Bill 1 · €0.00", "Close bill", false]]);
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "finish"]);
});

it("Finish finds the free dish on another bill holding only a tip", async () => {
  const { el, log } = await openBox([already, { ...second, total: "0.00", holdsMoney: true }], {
    api: {
      getBillBalance: vi.fn(async (id: string) =>
        balanceOf({
          workingOrderId: id,
          total: "0.00",
          outstanding: "0.00",
          tips: "5.00",
          payments: [paymentOf({ applied: "0.00", tip: "5.00" })],
        }),
      ),
    },
  });
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-5", "print wo-5", "finish"]);
});

it.each([true, false])("Finish closes a bill after Keep as tip, empty %s", async (empty) => {
  const { el, api, box, log } = await openBox([
    { ...first, total: "0.00", overpaid: "5.00", holdsMoney: true },
  ]);
  vi.mocked(api.keepOverpaidAsTip).mockImplementation(async (id) => {
    Object.assign(box.billFor(id), { overpaid: "0.00" });
    const balance = balanceOf({
      workingOrderId: id,
      total: "0.00",
      outstanding: "0.00",
      tips: "5.00",
      payments: [paymentOf({ applied: "0.00", tip: "5.00" })],
    });
    vi.mocked(api.getBillBalance).mockResolvedValue(balance);
    return balance;
  });
  if (empty) {
    vi.mocked(api.getTabLines).mockResolvedValue({
      lines: [],
      revision: 0,
      receiptTradingName: null,
    });
  }
  const keep = () =>
    sheet(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-keep-as-tip]");
  await expect.poll(() => keep()?.disabled).toBe(false);
  keep()!.click();
  await expect
    .poll(() => rowsOf(el))
    .toEqual([["Bill 1 · €0.00", empty ? "Close bill" : "Receipt to print", false]]);
  expect(log).toEqual([]);
  await finish(el);
  await expect
    .poll(() => log)
    .toEqual(empty ? ["close wo-4", "finish"] : ["close wo-4", "print wo-4", "finish"]);
  expect(vi.mocked(api.closeZeroBill).mock.calls[0]![1].emptyAfterPayment).toBe(empty || undefined);
});

it("asks over Finish table whether a reopened copied bill was refunded, and keeps the tip only when pressed again", async () => {
  const answerCopiedBill = vi.fn(async () => {
    Object.assign(box.billFor("wo-4"), { fromCopy: undefined });
    return { revision: 1 };
  });
  const { el, api, box } = await openBox(
    [{ ...first, overpaid: "3.00", outstanding: "-3.00", fromCopy: true, reopened: true }],
    { api: { answerCopiedBill } },
  );
  const refusal = { code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" };
  vi.mocked(api.keepOverpaidAsTip).mockRejectedValueOnce(refusal);
  const keep = () =>
    sheet(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-keep-as-tip]");
  const question = () => el.shadowRoot!.querySelector("till-copied-bill-dialog");
  const inQuestion = (part: string) =>
    question()!.shadowRoot!.querySelector<HTMLElement>(`[data-copied-${part}]`);
  await expect.poll(() => keep()?.disabled).toBe(false);
  keep()!.click();
  await expect.poll(() => question()).not.toBeNull();
  await question()!.updateComplete;
  expect(text(inQuestion("heading"))).toBe("Already refunded?");
  expect(text(inQuestion("normal"))).toBe("Not refunded");
  expect(appRefusals(el)).toEqual([]);

  inQuestion("normal")!.click();
  await expect.poll(() => question()).toBeNull();
  await expect.poll(() => keep()?.disabled).toBe(false);
  expect(answerCopiedBill).toHaveBeenCalledOnce();
  expect(api.keepOverpaidAsTip).toHaveBeenCalledOnce();

  keep()!.click();
  await flush(el, 6);
  expect(api.keepOverpaidAsTip).toHaveBeenCalledTimes(2);
  expect(question()).toBeNull();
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
  expect(finishButton(el)!.loading).toBe(false);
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

it("keeps the eligible advance with ordinary money and leaves the protected part unticked", async () => {
  const over: Row = { ...already, total: "16.00", overpaid: "5.00", wholeOverpaid: "9.00" };
  const inAdvance: Row = { ...second, status: "settled", total: "3.00", wholeOverpaid: "17.00" };
  let kept = false;
  const { el, api, box, log } = await openBox([over, inAdvance], {
    api: {
      getBillBalance: vi.fn(async (id: string) =>
        balanceOf({
          workingOrderId: id,
          status: "settled",
          total: "16.00",
          received: "25.00",
          outstanding: "0.00",
          overpaid: kept ? "2.00" : "9.00",
          overpaidInAdvances: kept ? "2.00" : "4.00",
          keepAsTip: kept ? "0.00" : "7.00",
          payments: [cardPaymentOf({ applied: "25.00" })],
        }),
      ),
    },
  });
  vi.mocked(api.keepOverpaidAsTip).mockImplementation(async (id: string) => {
    kept = true;
    const left = { overpaid: undefined, wholeOverpaid: "2.00", keptTip: "7.00" };
    Object.assign(box.billFor(id), left);
    return api.getBillBalance(id);
  });
  const keep = () =>
    sheet(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-keep-as-tip]");
  await expect.poll(() => keep()?.disabled).toBe(false);
  const block = sheet(el)!.querySelector("[data-overpaid-bill]")!;
  expect(text(block.querySelector("p"))).toBe("Bill 3 is overpaid by €9.00.");
  expect([...block.querySelectorAll("wt-button")].map(text)).toEqual([
    "Refund €5.00",
    "Keep €7.00 as tip",
  ]);
  expect(rowsOf(el)).toEqual([["Bill 2 · €3.00", "€17.00 overpaid", false]]);

  keep()!.click();
  await expect
    .poll(() => rowsOf(el))
    .toEqual([
      ["Bill 2 · €3.00", "€17.00 overpaid", false],
      ["Bill 3 · €16.00", "€2.00 overpaid", false],
    ]);
  expect(api.keepOverpaidAsTip).toHaveBeenCalledWith(
    "wo-9",
    expect.any(String),
    { overpaid: "7.00" },
    expect.anything(),
  );
  await finish(el);
  await expect.poll(() => log).toEqual(["print wo-9", "finish"]);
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

it.each(["bill.payments_received", "party.bill_outstanding"])(
  "Finish offers the unused booking payment after %s and refunds from the fresh balance",
  async (code) => {
    const prepaid = (amount: string) =>
      balanceOf({
        total: "0.00",
        received: amount,
        outstanding: "-" + amount,
        payments: [
          paymentOf({
            method: "booking_advance",
            booking: true,
            hasTicket: true,
            applied: amount,
            refundable: { applied: amount, tip: "0.00" },
          }),
        ],
      });
    const read = vi.fn().mockResolvedValue(prepaid("10.00"));
    const { el } = await openBox([{ ...first, total: "0.00", holdsMoney: true }], {
      api: {
        finishTable: vi.fn().mockRejectedValue({ code, status: 409, workingOrderId: "wo-4" }),
        getBillBalance: read,
      },
    });
    const buttons = [...(sheet(el)?.querySelectorAll("[data-overpaid-bill] wt-button") ?? [])];
    expect(buttons.map(text)).toEqual(["Refund €10.00", "Keep €10.00 as tip"]);
    read.mockResolvedValue(prepaid("7.00"));
    (buttons[0] as HTMLElement).click();
    await flush(el, 8);
    const dialog = el.shadowRoot!.querySelector("till-bill-refund-dialog");
    expect(dialog?.payment.method).toBe("booking_advance");
    expect(dialog?.overpaid?.excess).toBe("7.00");
  },
);

it("can return to Finish after keeping the booking as a tip and leaving the empty bill open", async () => {
  const { el, log } = await openBox([{ ...first, total: "0.00", holdsMoney: true }], {
    before: (_, { api }) => {
      vi.mocked(api.finishTable).mockRejectedValueOnce({
        code: "bill.payments_received",
        status: 409,
      });
    },
    api: {
      getTabLines: vi.fn(async () => ({ lines: [], revision: 0, receiptTradingName: null })),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          total: "0.00",
          outstanding: "0.00",
          tips: "10.00",
          payments: [
            paymentOf({ method: "outside_waitron", booking: true, applied: "0.00", tip: "10.00" }),
          ],
        }),
      ),
    },
  });
  expect(rowsOf(el)).toEqual([["Bill 1 · €0.00", "Close bill", false]]);
  await finish(el);
  await expect.poll(() => log).toEqual(["close wo-4", "finish"]);
});

it.each([true, false])(
  "shows the booking as paid before any dishes, small screen %s",
  async (smallScreen) => {
    const total = "0.00";
    const api = stubApi({
      getTablesState: vi
        .fn()
        .mockResolvedValue([{ ...heldTable(), tabLineCount: 0, tabTotal: total }]),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ ...first, total, holdsMoney: true })]),
      getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          total,
          received: "10.00",
          outstanding: "-10.00",
          payments: [
            paymentOf({
              method: smallScreen ? "cash" : "outside_waitron",
              booking: true,
              hasTicket: true,
              applied: "10.00",
            }),
          ],
        }),
      ),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen });
    const order = await openTable(el);
    const root = order.shadowRoot!;
    await expect.poll(() => text(root.querySelector("[data-bill-totals]"))).toContain("€10.00");
    expect(text(root.querySelector("[data-bill-totals]"))).toContain("€0.00");
    expect(root.querySelector("[data-overpaid], [data-pay-rest], [data-pay-sheet]")).toBeNull();
    expect(root.querySelector('[data-foot="send"]')).not.toBeNull();
  },
);

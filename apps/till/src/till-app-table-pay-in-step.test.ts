import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PartyBill } from "./api/floor-api.js";
import type { TabLine } from "./api/kitchen-api.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  balanceOf,
  bill120,
  billOf,
  cash,
  closeBillPay,
  emit,
  flush,
  heldTable,
  inDialog,
  line,
  openDialog,
  openTable,
  orderTakingTill,
  resetBillPayDrafts,
  stubApi,
  tableOrder,
  text,
} from "../test/bill-pay-app.js";
import { holdNext } from "../test/clock-app.js";
import { SPANISH_CUSTOMER, payReceiptInstead } from "../test/invoice-choice-requests-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";

const locale = currentLocale();
usePressClock();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

const HALF = "60.00";
const customer = {
  invoiceType: "F1" as const,
  recipient: { ...SPANISH_CUSTOMER, countryCode: "ES" },
  invoiceDelivery: { medium: "receipt" as const },
};
const soup = line({ id: "soup", lineNo: 6, name: "Soup", unitPriceGross: "10.00" });
const coffee = line({ id: "coffee", lineNo: 1, name: "Coffee", unitPriceGross: "3.50" });

interface Stored {
  row: PartyBill;
  lines: TabLine[];
}
const bill = (over: Partial<PartyBill>, lines: TabLine[] = bill120): Stored => ({
  row: billOf(over),
  lines,
});
const two = (over: Partial<PartyBill> = {}) =>
  bill({ workingOrderId: "wo-5", billNumber: 2, total: "3.50", outstanding: "3.50", ...over }, [
    coffee,
  ]);

/** A table whose bill 1 holds €120.00 of dishes at half price, read by a till on live updates. */
async function table(first: Partial<PartyBill> = {}, ...others: Stored[]) {
  const box = [bill({ total: HALF, outstanding: HALF, ...first }), ...others];
  const stored = (id: string) => box.find(({ row }) => row.workingOrderId === id)!;
  const stream = liveReadFixture();
  const api = stubApi({
    readLiveEvents: stream.read,
    getTill: vi
      .fn()
      .mockResolvedValue({ ...orderTakingTill, deviceId: "dev-1", fullInvoices: true }),
    getTablesState: vi.fn(async () => [heldTable({ outstanding: HALF, billCount: box.length })]),
    getPartyBills: vi.fn(async () => box.map(({ row }) => ({ ...row }))),
    getTabLines: vi.fn(async (id: string) => ({
      lines: stored(id).lines,
      revision: stored(id).row.revision,
    })),
    getBillBalance: vi.fn(async (id: string) => {
      const { revision, status, total, outstanding } = stored(id).row;
      return balanceOf({
        workingOrderId: id,
        revision,
        status: status as "open" | "placed",
        total,
        outstanding,
      });
    }),
    previewBillPayment: vi.fn(async (id: string) => cash(stored(id).row.outstanding, "0.00")),
    setOrderInvoiceChoice: vi.fn(async (id: string) => {
      const { row } = stored(id);
      Object.assign(row, { invoiceType: "F2", recipient: null, revision: row.revision + 1 });
      return { revision: row.revision };
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  stream.event("ready");
  await flush(el, 6);
  return {
    el,
    api,
    box,
    /** Another till changes bill 1, and the box tells this one. */
    change: async (row: Partial<PartyBill>, ...dishes: TabLine[]) => {
      const one = box[0]!;
      Object.assign(one.row, { revision: one.row.revision + 1, ...row });
      one.lines = [...one.lines, ...dishes];
      stream.event("change", '[{"type":"working_orders"}]');
      await flush(el, 6);
    },
  };
}

const footButton = (el: TillApp, key: string) =>
  tableOrder(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `[data-order-foot-bar] [data-foot="${key}"]`,
  );
/** What Pay says: its word alone while its sum is held back; null with no Pay. */
const pay = (el: TillApp) => {
  const button = footButton(el, "pay");
  const label = button?.querySelector("[data-held-label] > span");
  return button ? text(label ?? button) : null;
};
const closing = (el: TillApp) => ["print", "email"].map((way) => footButton(el, `close-${way}`));
const tableOwes = (el: TillApp) =>
  text(tableOrder(el).shadowRoot!.querySelector("[data-party-outstanding]"));

const discount = (el: TillApp) =>
  text(
    tableOrder(el)
      .shadowRoot!.querySelector("[data-bill-discounts] till-bill-discount-row")!
      .shadowRoot!.querySelector("[data-discount-amount]"),
  );
const half = (takes: string) => ({
  discounts: [
    {
      id: "d1",
      lines: [],
      target: { kind: "bill" as const },
      action: "discount_percent" as const,
      percentBp: 5000,
      amount: null,
      takes,
      holds: "yes" as const,
      origin: "given" as const,
      reasonName: "Regular",
    },
  ],
});

const reads = { bills: "getPartyBills", dishes: "getTabLines" } as const;
const changes: [string, Partial<PartyBill>, TabLine[], string][] = [
  ["customer", customer, [], "€60.00"],
  ["dish", { total: "65.00", outstanding: "65.00" }, [soup], "€65.00"],
];

it.each(changes)(
  "gives the box's new total at once when another till changes the %s and the bills are read first",
  async (_, row, dishes, after) => {
    const { el, api, change } = await table();
    expect(pay(el)).toBe("Pay €60.00");
    const held = holdNext(api[reads.dishes]);
    await change(row, ...dishes);
    await held.asked;
    expect(pay(el)).toBe(`Pay ${after}`);
    held.release();
    await flush(el, 6);
    expect(pay(el)).toBe(`Pay ${after}`);
  },
);

it.each(["open", "placed"] as const)(
  "says Pay alone while another till's new dish is read before its %s bill's total",
  async (status) => {
    const { el, api, change } = await table({ status, ...half("60.00") });
    expect(discount(el)).toBe("−\u2060€60.00");
    const held = holdNext(api[reads.bills]);
    await change({ total: "65.00", outstanding: "65.00", ...half("65.00") }, soup);
    await held.asked;
    expect(tableOrder(el).lines).toHaveLength(6);
    expect(pay(el)).toBe("Pay");
    expect(discount(el)).toBe("");
    held.release();
    await flush(el, 6);
    expect(pay(el)).toBe("Pay €65.00");
    expect(discount(el)).toBe("−\u2060€65.00");
  },
);

it("says Pay alone while another till's customer is read with the dishes first, and still opens Pay at the bill's sum", async () => {
  const { el, api, change } = await table();
  const held = holdNext(api[reads.bills]);
  await change(customer);
  await held.asked;
  expect(pay(el)).toBe("Pay");
  await openDialog(el, "rest");
  await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe("€60.00");
  held.release();
  await flush(el, 6);
  await closeBillPay(el);
  expect(pay(el)).toBe("Pay €60.00");
});

it("keeps the box's total after Receipt instead in Pay while the dishes are still being read", async () => {
  const { el, api } = await table(customer);
  await openDialog(el, "rest");
  const held = holdNext(api[reads.dishes]);
  await payReceiptInstead(el);
  await held.asked;
  await closeBillPay(el);
  expect(pay(el)).toBe("Pay €60.00");
  held.release();
  await flush(el, 6);
  expect(pay(el)).toBe("Pay €60.00");
});

it.each([
  [0, 5],
  [5, 0],
])(
  "shows each bill its own sum on a switch from revision %i to %i and back",
  async (one, other) => {
    const { el, api } = await table({ revision: one }, two({ revision: other }));
    expect(tableOwes(el)).toBe("€63.50");
    for (const [id, sum] of [
      ["wo-5", "Pay €3.50"],
      ["wo-4", "Pay €60.00"],
    ] as const) {
      const held = holdNext(api[reads.dishes]);
      await switchToBill(tableOrder(el), id);
      await held.asked;
      await flush(el, 6);
      expect(pay(el)).toBe(sum);
      expect(tableOwes(el)).toBe("€63.50");
      held.release();
      await flush(el, 6);
      expect(pay(el)).toBe(sum);
    }
  },
);

it.each([
  [0, 5],
  [5, 0],
])(
  "keeps the sum of the bill switched to, revision %i to %i, when its dishes cannot be read",
  async (one, other) => {
    const { el, api } = await table({ revision: one }, two({ revision: other }));
    const held = holdNext(api[reads.dishes], new Error("offline"));
    await switchToBill(tableOrder(el), "wo-5");
    await held.asked;
    held.release();
    await flush(el, 6);
    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(pay(el)).toBe("Pay €3.50");
  },
);

it("says Pay alone when the bills cannot be read after another till's change, then the sum at the next read", async () => {
  const { el, api, change } = await table();
  const held = holdNext(api[reads.bills], new Error("offline"));
  await change(customer);
  await held.asked;
  held.release();
  await flush(el, 6);
  expect(pay(el)).toBe("Pay");
  await change({});
  expect(pay(el)).toBe("Pay €60.00");
});

it("never gives a new bill whose row cannot be read the sum of the bill before it", async () => {
  const { el, api, box } = await table({}, two());
  Object.assign(api, {
    createPartyBill: vi.fn(async () => {
      box.push(two({ workingOrderId: "wo-new", revision: 5, total: "0.00", outstanding: "0.00" }));
      box[2]!.lines = [];
      return { billId: "wo-new", revision: 5 };
    }),
  });
  vi.mocked(api.getPartyBills).mockRejectedValue(new Error("offline"));
  const held = holdNext(api[reads.dishes]);
  tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-new-bill]")!.click();
  await held.asked;
  await flush(el, 6);
  expect(tableOrder(el).orderId).toBe("wo-new");
  expect(pay(el)).toBe("Pay");
  held.release();
});

const free = { total: "0.00", outstanding: "0.00" };

/** A bill with nothing left to pay, its closing buttons drawn. */
async function closable(over: Partial<PartyBill> = {}) {
  const shown = await table({ ...free, ...over });
  await expect.poll(() => closing(shown.el).every(Boolean)).toBe(true);
  return shown;
}

it("keeps the closing buttons while another till's change is read with the bills first", async () => {
  const { el, api, change } = await closable();
  const held = holdNext(api[reads.dishes]);
  await change(customer);
  await held.asked;
  expect(closing(el).every(Boolean)).toBe(true);
  expect(pay(el)).toBeNull();
  held.release();
  await flush(el, 6);
  expect(closing(el).every(Boolean)).toBe(true);
});

it("says Pay alone in place of the closing buttons while another till's change is read with the dishes first", async () => {
  const { el, api, change } = await closable();
  const held = holdNext(api[reads.bills]);
  await change(customer);
  await held.asked;
  expect(closing(el)).toEqual([null, null]);
  expect(pay(el)).toBe("Pay");
  held.release();
  await flush(el, 6);
  expect(closing(el).every(Boolean)).toBe(true);
  expect(pay(el)).toBeNull();
});

it("drops the closing buttons when another till's dish makes the bill owe and the bills cannot be read", async () => {
  const { el, api, change } = await closable();
  const held = holdNext(api[reads.bills], new Error("offline"));
  await change({ total: "5.00", outstanding: "5.00" }, soup);
  await held.asked;
  held.release();
  await flush(el, 6);
  expect(closing(el)).toEqual([null, null]);
  expect(pay(el)).toBe("Pay");
  await openDialog(el, "rest");
  await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe("€5.00");
});

/** Receipt instead, pressed over the closing buttons, with the bill's row still to be read back. */
async function receiptInsteadOut() {
  const shown = await closable(customer);
  const { el, api } = shown;
  const held = holdNext(api[reads.bills]);
  emit(
    tableOrder(el).shadowRoot!.querySelector("[data-closing-invoice] till-pay-invoice-line")!,
    "pay-receipt-instead",
  );
  await held.asked;
  await flush(el, 6);
  expect(tableOrder(el).revision).toBe(1);
  return { ...shown, held };
}

it("keeps the closing buttons, greyed, while this till's own change is read back", async () => {
  const { el, held } = await receiptInsteadOut();
  expect(closing(el).map((button) => button?.disabled)).toEqual([true, true]);
  held.release();
  await flush(el, 6);
  expect(closing(el).map((button) => button?.disabled)).toEqual([false, false]);
});

it("offers Send for a dish added while this till's own change is read back", async () => {
  const { el, held } = await receiptInsteadOut();
  tableOrder(el).draftStore!.addProduct(
    {
      id: "tea",
      menuItemId: "offer-tea",
      menuId: "cat-default",
      name: "Tea",
      pricingUnit: "each",
      unitPrice: "2.00",
      category: null,
      allergens: null,
    },
    "1",
  );
  await flush(el, 6);
  expect(footButton(el, "send")).not.toBeNull();
  expect(closing(el)).toEqual([null, null]);
  held.release();
});

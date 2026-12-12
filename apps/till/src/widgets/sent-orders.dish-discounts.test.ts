import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import type { PendingDiscountView } from "@waitron/shared";
import type { CurrentOrders } from "../api/kitchen-api.js";
import type { BillDiscountsView, TillBillDiscountRow } from "./bill-discount-row.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { at, now, sentCurrent, sentDish } from "../../test/sent-row-fixtures.js";
import "./sent-orders.js";

type Panel = LitElement & {
  scope: string;
  billId: string;
  snapshot: { scope: string; billId: string; current: CurrentOrders } | null;
  busy: boolean;
  now: number;
  discounts: BillDiscountsView | null;
};

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const onLine = (id: string, lineId: string, over: Partial<PendingDiscountView> = {}) =>
  ({
    id,
    lines: [{ lineId, takes: "0.30" }],
    target: { kind: "line", lineId },
    action: "discount_percent",
    percentBp: 1000,
    amount: null,
    takes: "0.30",
    holds: "yes",
    origin: "given",
    reasonName: "Regular",
    ...over,
  }) satisfies PendingDiscountView;

const names: Record<string, string> = { burger: "Burger", bacon: "Bacon" };

async function mount(data: CurrentOrders, discounts: PendingDiscountView[]) {
  const { el } = await mountWidget<Panel>("till-sent-orders", {
    scope: "visit-1",
    billId: "b1",
    snapshot: { scope: "visit-1", billId: "b1", current: data },
    now,
    busy: false,
    discounts: { discounts, nameOf: (id) => names[id], removing: null, counter: false },
  });
  return el;
}

async function rowsIn(node: ParentNode) {
  const rows = [...node.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  return rows;
}
const label = (row: TillBillDiscountRow) =>
  row.shadowRoot!.querySelector("[data-discount-label]")!.textContent!.trim();
const removeOf = (row: TillBillDiscountRow) =>
  row.shadowRoot!.querySelector<HTMLElement>("[data-discount-remove]")!;

const burger = sentDish("burger", {
  name: "Burger",
  netAmount: "11.00",
  extras: [
    {
      lineId: "bacon",
      name: "Bacon",
      quantity: "1.000",
      netAmount: "1.50",
      unitPriceGross: "1.50",
      priceQuantity: "1.000",
    },
  ],
});

it("draws a sent dish's own discount under it by its value, and its Remove sends the discount's id", async () => {
  const el = await mount(sentCurrent([burger]), [onLine("d-burger", "burger")]);
  const removed: unknown[] = [];
  el.addEventListener("remove-discount", (event) => removed.push((event as CustomEvent).detail));

  const li = el.shadowRoot!.querySelector('li:has([data-sent-row="burger"])')!;
  const [row] = await rowsIn(li);
  expect(label(row!)).toBe("10%");
  removeOf(row!).click();
  expect(removed).toEqual([expect.objectContaining({ discountId: "d-burger" })]);
});

it("draws a discount on a sent dish's extra under the dish, naming the extra, whose row holds it", async () => {
  const el = await mount(sentCurrent([burger]), [
    onLine("d-bacon", "bacon", { action: "discount_amount", percentBp: null, amount: "0.50" }),
  ]);

  const li = el.shadowRoot!.querySelector('li:has([data-sent-row="burger"])')!;
  const rows = await rowsIn(li);
  expect(rows.map(label)).toEqual(["Discount €0.50 · Bacon"]);
  expect(removeOf(rows[0]!).getAttribute("aria-label")).toBe("Remove €0.50 off the Bacon");
});

it("puts a served dish's discount below the opened row's Served, which stays straight under the dish", async () => {
  const done = sentDish("burger", {
    name: "Burger",
    quantity: "2.000",
    servedQuantity: "2.000",
    servedAt: new Date(now - 1000).toISOString(),
  });
  const el = await mount(sentCurrent([done]), [onLine("d-burger", "burger")]);
  const button = el.shadowRoot!.querySelector<HTMLElement>('[data-sent-row="burger"]')!;
  await userEvent.click(page.elementLocator(button));
  await el.updateComplete;

  const li = el.shadowRoot!.querySelector<HTMLElement>("li[data-open]")!;
  const state = li.querySelector<HTMLElement>("[data-sent-open-state]")!;
  expect(state.textContent!.trim()).toBe("Served");
  const [row] = await rowsIn(li);
  expect(button.compareDocumentPosition(state) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(state.compareDocumentPosition(row!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(row!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    state.getBoundingClientRect().bottom - 0.5,
  );
});

it("draws a partly served and cancelled dish's discounts only under the portions still to serve", async () => {
  const split = {
    ...burger,
    quantity: "3.000",
    netAmount: "33.00",
    servedQuantity: "1.000",
    servedAt: at(59),
    cancelledQuantity: "1.000",
  };
  const el = await mount(sentCurrent([split]), [
    onLine("d-burger", "burger"),
    onLine("d-bacon", "bacon", { action: "discount_amount", percentBp: null, amount: "0.50" }),
  ]);

  const active = el.shadowRoot!.querySelector('li[data-fired-line="burger"]')!;
  expect(el.shadowRoot!.querySelectorAll('li[data-served-line="burger"]')).toHaveLength(2);
  expect((await rowsIn(active)).map(label)).toEqual(["10%", "Discount €0.50 · Bacon"]);
  expect((await rowsIn(el.shadowRoot!)).map((row) => row.discount.id)).toEqual([
    "d-burger",
    "d-bacon",
  ]);
});

it("draws a wholly cancelled but charged dish's discounts once, under its one row", async () => {
  const gone = { ...burger, cancelledQuantity: "1.000" };
  const el = await mount(sentCurrent([gone]), [
    onLine("d-burger", "burger"),
    onLine("d-bacon", "bacon", { action: "discount_amount", percentBp: null, amount: "0.50" }),
  ]);

  expect(el.shadowRoot!.querySelectorAll('[data-sent-row="burger"]')).toHaveLength(1);
  expect((await rowsIn(el.shadowRoot!)).map(label)).toEqual(["10%", "Discount €0.50 · Bacon"]);
});

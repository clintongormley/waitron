import { afterEach, beforeEach, expect, it } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, partyBillOf } from "../widgets/test-helpers.js";
import type { RemoveDiscountDetail, TillBillDiscountRow } from "../widgets/bill-discount-row.js";
import { mount } from "./till-table-order-screen.test-helpers.js";
import { burgerLine } from "../../test/sent-row-fixtures.js";

// Sent's recorded-dish fallback, drawn while the current orders are not to hand.

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const bacon = (id: string, parentLineNo: number, lineNo: number): TabLine => ({
  ...burgerLine(id, lineNo),
  name: "Bacon",
  productId: "bacon",
  listId: "extras",
  parentLineNo,
  menuItemId: null,
  portion: undefined,
  unitPriceGross: "1.50",
});
// Two identical burgers, each with bacon, drawn as one row of 2 with one Bacon row under it.
const lines: TabLine[] = [
  burgerLine("burger-1", 1),
  bacon("bacon-1", 1, 2),
  burgerLine("burger-2", 3),
  bacon("bacon-2", 3, 4),
];

const onLine = (id: string, lineId: string, over: Partial<PendingDiscountView> = {}) =>
  ({
    id,
    lines: [{ lineId, takes: "0.95" }],
    target: { kind: "line", lineId },
    action: "discount_percent",
    percentBp: 1000,
    amount: null,
    takes: "0.95",
    holds: "yes",
    origin: "given",
    reasonName: "Regular",
    ...over,
  }) satisfies PendingDiscountView;

async function fallbackWith(discounts: PendingDiscountView[]) {
  const { el } = await mount({
    lines,
    revision: 4,
    currentOrders: null,
    bills: [
      partyBillOf("v1", "wo-4", 1, {
        revision: 4,
        total: "20.00",
        outstanding: "20.00",
        discounts,
      }),
    ],
  });
  await el.updateComplete;
  const fallback = el.shadowRoot!.querySelector<HTMLElement>("[data-sent-fallback]")!;
  const rows = [...fallback.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  return { el, fallback };
}

const label = (row: Element) =>
  row.shadowRoot!.querySelector("[data-discount-label]")!.textContent!.trim();
/** The discount rows drawn straight under `node`, not those of the rows inside it. */
const under = (node: Element) =>
  [...node.querySelectorAll(":scope > till-bill-discount-row")].map(label);

it("draws a discount on either portion of a row of identical dishes under the dish, and one on either's extra under the extra's row", async () => {
  // Given on both portions together, so both hold the same discounts and stay one row; each names
  // the second portion as its target.
  const { el, fallback } = await fallbackWith([
    onLine("d-burger", "burger-2", {
      lines: [
        { lineId: "burger-1", takes: "0.47" },
        { lineId: "burger-2", takes: "0.48" },
      ],
    }),
    onLine("d-bacon", "bacon-2", {
      action: "comp",
      percentBp: null,
      takes: "1.50",
      lines: [
        { lineId: "bacon-1", takes: "0.75" },
        { lineId: "bacon-2", takes: "0.75" },
      ],
    }),
  ]);

  const dish = fallback.querySelector('[data-sent-fallback-line="burger-1"]')!;
  expect(fallback.querySelectorAll("[data-sent-fallback-line]")).toHaveLength(1);
  const extra = dish.querySelector('[data-sent-fallback-extra="bacon-1"]')!;
  expect(under(dish)).toEqual(["Discount"]);
  expect(under(extra)).toEqual(["Free"]);

  const heard: RemoveDiscountDetail[] = [];
  el.addEventListener("remove-discount", (event) =>
    heard.push((event as CustomEvent<RemoveDiscountDetail>).detail),
  );
  extra
    .querySelector("till-bill-discount-row")!
    .shadowRoot!.querySelector<HTMLElement>("[data-discount-remove]")!
    .click();
  expect(heard).toEqual([expect.objectContaining({ discountId: "d-bacon" })]);
});

it("draws two identical dishes as separate rows once only one holds discounts, each discount under its own portion and extra", async () => {
  const { el, fallback } = await fallbackWith([
    onLine("d-burger", "burger-2"),
    onLine("d-bacon", "bacon-2", { action: "comp", percentBp: null, takes: "1.50" }),
  ]);

  expect(
    [...fallback.querySelectorAll("[data-sent-fallback-line]")].map((row) =>
      row.getAttribute("data-sent-fallback-line"),
    ),
  ).toEqual(["burger-1", "burger-2"]);
  const plain = fallback.querySelector('[data-sent-fallback-line="burger-1"]')!;
  expect(under(plain)).toEqual([]);
  expect(under(plain.querySelector('[data-sent-fallback-extra="bacon-1"]')!)).toEqual([]);
  const dish = fallback.querySelector('[data-sent-fallback-line="burger-2"]')!;
  const extra = dish.querySelector('[data-sent-fallback-extra="bacon-2"]')!;
  expect(under(dish)).toEqual(["Discount"]);
  expect(under(extra)).toEqual(["Free"]);

  const heard: RemoveDiscountDetail[] = [];
  el.addEventListener("remove-discount", (event) =>
    heard.push((event as CustomEvent<RemoveDiscountDetail>).detail),
  );
  extra
    .querySelector("till-bill-discount-row")!
    .shadowRoot!.querySelector<HTMLElement>("[data-discount-remove]")!
    .click();
  expect(heard).toEqual([expect.objectContaining({ discountId: "d-bacon" })]);
});

it("draws a partly cancelled dish's and extra's discounts once each", async () => {
  const { el } = await mount({
    lines: lines.map((line) =>
      line.id === "burger-2" || line.id === "bacon-2"
        ? { ...line, quantity: "2.000", cancelledQuantity: "1.000" }
        : line,
    ),
    revision: 4,
    currentOrders: null,
    bills: [
      partyBillOf("v1", "wo-4", 1, {
        revision: 4,
        total: "20.00",
        outstanding: "20.00",
        discounts: [
          onLine("d-burger", "burger-2"),
          onLine("d-bacon", "bacon-2", { action: "comp", percentBp: null, takes: "1.50" }),
        ],
      }),
    ],
  });
  await el.updateComplete;
  const fallback = el.shadowRoot!.querySelector<HTMLElement>("[data-sent-fallback]")!;

  expect(
    [...fallback.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")].map(
      (row) => row.discount.id,
    ),
  ).toEqual(["d-burger", "d-bacon"]);
});

it("ends every price and every discount's amount in one column, the foot's too, each × beside it", async () => {
  const { el, fallback } = await fallbackWith([
    onLine("d-bill", "", { target: { kind: "bill" }, lines: [] }),
    onLine("d-burger", "burger-2"),
    onLine("d-bacon", "bacon-2", { action: "comp", percentBp: null, takes: "1.50" }),
  ]);
  const ends = (node: Element) => Math.round(node.getBoundingClientRect().right);

  const prices = [...fallback.querySelectorAll("[data-sent-fallback-price]")].map(ends);
  expect(prices).toHaveLength(4);
  expect(new Set(prices).size).toBe(1);
  const rows = [...el.shadowRoot!.querySelectorAll("till-bill-discount-row")];
  expect(rows).toHaveLength(3);
  for (const row of rows) {
    expect(ends(row.shadowRoot!.querySelector("[data-discount-amount]")!)).toBe(prices[0]);
    expect(ends(row.shadowRoot!.querySelector("[data-discount-remove]")!)).toBe(prices[0]! + 44);
  }
});

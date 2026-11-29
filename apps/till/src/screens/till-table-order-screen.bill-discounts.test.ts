import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, partyBillOf } from "../widgets/test-helpers.js";
import type { RemoveDiscountDetail, TillBillDiscountRow } from "../widgets/bill-discount-row.js";
import { mount } from "./till-table-order-screen.test-helpers.js";
import {
  current,
  currentGroup,
  now,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { storedServed } from "./till-table-order-screen.sent-fallback.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const dishes = [
  ["l-estrella", "Estrella", "6.40"],
  ["l-agua", "Agua con gas", "2.50"],
  ["l-burger", "Burger", "14.50"],
  ["l-hake", "Hake", "15.00"],
  ["l-flan", "Flan", "6.60"],
] as const;
const lines: TabLine[] = dishes.map(([id, name, price], at) => ({
  ...storedServed,
  id,
  name,
  lineNo: at + 1,
  unitPriceGross: price,
  servedAt: null,
}));
const sent = current({
  groups: [
    currentGroup(
      "g1",
      1,
      "fired",
      dishes.map(([id, name, price], at) =>
        row(id, name, "1.000", { lineNo: at + 1, netAmount: price }),
      ),
    ),
  ],
  ungrouped: [],
  reminder: null,
});

const tenPercent: PendingDiscountView = {
  id: "d-10",
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "4.50",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
};
const tenEuros: PendingDiscountView = {
  ...tenPercent,
  id: "d-eur",
  action: "discount_amount",
  percentBp: null,
  amount: "10.00",
  takes: "10.00",
};
const burgerShare: PendingDiscountView = {
  ...tenEuros,
  id: "d-share",
  target: { kind: "line", lineId: "l-burger" },
  amount: "1.20",
  takes: "1.20",
  origin: "bill_share",
};

async function screenWith(discounts: PendingDiscountView[], total: string) {
  const { el } = await mount({
    lines,
    revision: 4,
    bills: [partyBillOf("v1", "wo-4", 1, { revision: 4, total, outstanding: total, discounts })],
    groups: [orderGroup("g1", 1, "fired")],
    currentOrders: sent,
    now,
  });
  await el.updateComplete;
  const sentOrders = el.shadowRoot!.querySelector("till-sent-orders")!;
  await sentOrders.updateComplete;
  const rows = [
    ...el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
    ...sentOrders.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
  ];
  await Promise.all(rows.map((each) => each.updateComplete));
  return { el, sentOrders };
}

const inRow = (row: Element, selector: string) =>
  row.shadowRoot!.querySelector(selector)?.textContent?.trim();
const cents = (money: string) => Math.round(Number(money.replace(/[^\d.]/g, "")) * 100);

it("dt-a 1: the foot draws the 10% with what it takes, then the bill's Total", async () => {
  const { el } = await screenWith([tenPercent], "40.50");

  const foot = el.shadowRoot!.querySelector("[data-bill-discounts]")!;
  expect(foot.querySelector("wt-course-heading")!.textContent!.trim()).toBe("Discounts");
  const [ten] = foot.querySelectorAll("till-bill-discount-row");
  expect(inRow(ten!, "[data-discount-label]")).toBe("10%");
  expect(inRow(ten!, "[data-discount-amount]")).toBe("−€4.50");
  const total = el.shadowRoot!.querySelector("[data-order-summary]")!;
  expect(foot.compareDocumentPosition(total) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(total.querySelector("[data-order-total]")!.textContent!.trim()).toBe("€40.50");
});

it("dt-a 2: a moved dish's share sits under the Burger, the bill's own discount at the foot, and they come to the Total", async () => {
  const { el, sentOrders } = await screenWith([burgerShare, tenEuros], "33.80");

  const foot = [...el.shadowRoot!.querySelectorAll("[data-bill-discounts] till-bill-discount-row")];
  expect(foot.map((each) => inRow(each, "[data-discount-label]"))).toEqual(["Discount €10.00"]);
  const burger = sentOrders.shadowRoot!.querySelector('[data-fired-line="l-burger"]')!;
  const under = burger.querySelector("till-bill-discount-row")!;
  expect(inRow(under, "[data-discount-label]")).toBe("Discount");
  expect(inRow(under, "[data-discount-amount]")).toBe("−€1.20");
  expect(sentOrders.shadowRoot!.querySelectorAll("till-bill-discount-row")).toHaveLength(1);

  const dishCents = [...sentOrders.shadowRoot!.querySelectorAll(".row-price")].map((price) =>
    cents(price.textContent!),
  );
  const discountCents = [under, ...foot].map((each) =>
    cents(inRow(each, "[data-discount-amount]")!),
  );
  const totalCents = cents(el.shadowRoot!.querySelector("[data-order-total]")!.textContent!);
  expect(dishCents.reduce((a, b) => a + b, 0)).toBe(4500);
  expect(totalCents).toBe(3380);
  expect(dishCents.reduce((a, b) => a + b, 0) - discountCents.reduce((a, b) => a + b, 0)).toBe(
    totalCents,
  );

  const heard = vi.fn();
  el.addEventListener("remove-discount", (event) =>
    heard((event as CustomEvent<RemoveDiscountDetail>).detail),
  );
  under.shadowRoot!.querySelector<HTMLElement>("[data-discount-remove]")!.click();
  expect(heard).toHaveBeenCalledExactlyOnceWith({
    discountId: "d-share",
    removed: "The Burger's discount removed",
    counter: false,
  });
});

it("while a Remove is out, every Remove on the bill waits, the one under a dish included", async () => {
  const { el, sentOrders } = await screenWith([burgerShare, tenEuros], "33.80");

  el.discountRemoving = "d-eur";
  await el.updateComplete;
  await sentOrders.updateComplete;
  const under =
    sentOrders.shadowRoot!.querySelector<TillBillDiscountRow>("till-bill-discount-row")!;
  await under.updateComplete;

  const remove =
    under.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-discount-remove]")!;
  expect(remove.disabled).toBe(true);
});

it("a bill with no discounts draws no Discounts heading and nothing under its dishes", async () => {
  const { el, sentOrders } = await screenWith([], "45.00");

  expect(el.shadowRoot!.querySelector("[data-bill-discounts]")).toBeNull();
  expect(el.shadowRoot!.querySelector("till-bill-discount-row")).toBeNull();
  expect(sentOrders.shadowRoot!.querySelector("till-bill-discount-row")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-order-total]")!.textContent!.trim()).toBe("€45.00");
});

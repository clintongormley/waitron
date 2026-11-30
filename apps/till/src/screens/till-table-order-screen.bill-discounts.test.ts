import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { DraftPreview } from "../api/drafts-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, partyBillOf } from "../widgets/test-helpers.js";
import type { RemoveDiscountDetail, TillBillDiscountRow } from "../widgets/bill-discount-row.js";
import { switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { beer, leaveMenuSheet, mount, showView } from "./till-table-order-screen.test-helpers.js";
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
const payAmount = (el: HTMLElement) =>
  el.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount")!.textContent!.trim();
const cents = (money: string) => Math.round(Number(money.replace(/[^\d.]/g, "")) * 100);

it("dt-a 1: the order draws the 10% with what it takes, then Pay with the bill's amount", async () => {
  const { el } = await screenWith([tenPercent], "40.50");

  const foot = el.shadowRoot!.querySelector("[data-bill-discounts]")!;
  expect(foot.querySelector("wt-course-heading")!.textContent!.trim()).toBe("Discounts");
  const [ten] = foot.querySelectorAll("till-bill-discount-row");
  expect(inRow(ten!, "[data-discount-label]")).toBe("10%");
  expect(inRow(ten!, "[data-discount-amount]")).toBe("−€4.50");
  const pay = el.shadowRoot!.querySelector("[data-pay-sheet]")!;
  expect(foot.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(payAmount(el)).toBe("€40.50");
});

it("dt-a 2: a moved dish's share sits under the Burger, the bill's own discount at the foot, and they come to Pay's amount", async () => {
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
  const totalCents = cents(payAmount(el));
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
  expect(payAmount(el)).toBe("€45.00");
});

/** The bill as the box quotes it with one €3.00 Beer added: `total` is the quote's. */
async function screenWithNewBeer(discounts: PendingDiscountView[], total: string, quoted: string) {
  const getDraftPreview = vi.fn(async (): Promise<DraftPreview> => ({
    billId: "wo-4",
    billRevision: 4,
    draftId: "draft-1",
    draftRevision: 2,
    exact: true,
    total: quoted,
    menus: [],
    copies: [],
    lines: [],
  }));
  const { el } = await mount({
    lines,
    revision: 4,
    party: { ...switcherParty, openingBillId: "wo-4" },
    bills: [partyBillOf("v1", "wo-4", 1, { revision: 4, total, outstanding: total, discounts })],
    groups: [orderGroup("g1", 1, "fired")],
    currentOrders: sent,
    now,
    api: { getDraftPreview } as unknown as TillApi,
    billEdit: { billId: "wo-4", editorVersion: 0, draftId: "draft-1", draftRevision: 2 },
    routingRevision: 2,
  });
  await leaveMenuSheet(el);
  el.draftStore!.addProduct(beer, "1");
  await el.updateComplete;
  return { el, getDraftPreview };
}

const switcherAmount = (el: HTMLElement) =>
  el.shadowRoot!.querySelector("[data-bill-switcher] .bill-switcher-amount")!.textContent!.trim();
const billActionsHeading = (el: HTMLElement) =>
  el.shadowRoot!.querySelector("[data-table-menu]")!.getAttribute("sheet-heading");

it("counts a whole-bill 10% on a dish not sent yet, as the box will once it is sent, in Pay, the switcher and the ⋮ heading", async () => {
  const { el, getDraftPreview } = await screenWithNewBeer([tenPercent], "40.50", "43.20");

  await vi.waitFor(() => expect(payAmount(el)).toBe("€43.20"), { timeout: 2000 });
  expect(getDraftPreview).toHaveBeenCalledWith("v1", "wo-4", expect.anything());
  expect(switcherAmount(el)).toBe("€43.20");
  expect(billActionsHeading(el)).toBe("Bill 1 · €43.20");
  await showView(el, "menu", { scripted: true });
  expect(
    el.shadowRoot!.querySelector("[data-menu-foot]")!.textContent!.replace(/\s+/g, " ").trim(),
  ).toBe("Order 1 new · +€2.70");
});

it("adds a dish not sent yet at its own price beside a whole-bill fixed amount, as the box quotes it", async () => {
  const { el, getDraftPreview } = await screenWithNewBeer([tenEuros], "35.00", "38.00");

  await vi.waitFor(() => expect(getDraftPreview).toHaveBeenCalled(), { timeout: 2000 });
  await el.updateComplete;
  expect(payAmount(el)).toBe("€38.00");
  expect(switcherAmount(el)).toBe("€38.00");
});

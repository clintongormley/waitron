import { page } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { balanceOf } from "../../test/bill-pay-app.js";
import { takenDiscount, takenWine } from "../../test/taken-off-fixtures.js";
import type { PartyBill } from "../api/floor-api.js";
import type { CurrentOrderRow, CurrentOrders, TabLine } from "../api/kitchen-api.js";
import type { TakenOff } from "../api/take-offs-api.js";
import { setLocale } from "../i18n/t.js";
import type { TillBillDiscountRow } from "../widgets/bill-discount-row.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  partyBillOf,
} from "../widgets/test-helpers.js";
import {
  current,
  currentGroup,
  now,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";
import { storedServed } from "./till-table-order-screen.sent-fallback.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import "./till-table-order-screen.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const servedAt = "2026-09-28T20:10:00.000Z";
const dish = (id: string, name: string, lineNo: number, price: string): TabLine => ({
  ...storedServed,
  id,
  name,
  lineNo,
  unitPriceGross: price,
  servedAt: null,
});
const soup = dish("soup", "Soup", 1, "25.00");
const wine = dish("wine", "Red wine", 2, "20.00");
const steak = dish("steak", "Steak", 3, "15.00");
const ordered = ({ id, name, lineNo, unitPriceGross }: TabLine, served = true): CurrentOrderRow =>
  row(id, name!, "1.000", {
    lineNo,
    netAmount: unitPriceGross,
    ...(served ? { servedQuantity: "1.000", servedAt } : {}),
  });
const gone = (row: CurrentOrderRow): CurrentOrderRow => ({
  ...row,
  netAmount: "0.00",
  cancelledQuantity: row.quantity,
});
const orders = (...groups: CurrentOrderRow[][]): CurrentOrders =>
  current({
    groups: groups.map((rows, at) => currentGroup(`g${at + 1}`, at + 1, "fired", rows)),
    ungrouped: [],
    reminder: null,
  });
/** The soup waiting to be served, so that its course is open; the rest is served. */
const waiting = ordered(soup, false);

const bill = (takenOff?: TakenOff[], over: Partial<PartyBill> = {}): PartyBill => ({
  ...partyBillOf("v1", "wo-4", 1, {
    revision: 4,
    total: "40.00",
    outstanding: "0.00",
    overpaid: "20.00",
  }),
  reopened: true,
  ...(takenOff && { takenOff }),
  ...over,
});

async function table(over: Partial<TillTableOrderScreen>, theme?: "light" | "dark") {
  const { el, host } = await mountWidget<TillTableOrderScreen>(
    "till-table-order-screen",
    {
      takesOrders: true,
      products: [],
      menus: [],
      orderId: "wo-4",
      revision: 4,
      lines: [soup, wine, steak],
      bills: [bill([takenWine])],
      groups: [orderGroup("g1", 1, "fired")],
      currentOrders: orders([waiting, gone(ordered(wine)), ordered(steak)]),
      now,
      ...over,
    },
    theme,
  );
  await drawn(el);
  return { el, host };
}
const sent = (el: Element) => el.shadowRoot!.querySelector("till-sent-orders")!;
async function drawn(el: TillTableOrderScreen) {
  await el.updateComplete;
  await sent(el).updateComplete;
  await Promise.all(markers(el).map((each) => each.updateComplete));
}
const markers = (el: Element) =>
  [sent(el), el].flatMap((from) => [
    ...from.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
  ]);
const words = (at: Element) =>
  at
    .shadowRoot!.textContent.replace(/\u2060/g, "")
    .replace(/\s+/g, " ")
    .trim();
const x = (el: Element, recordId: string) =>
  markers(el)
    .map((row) => row.shadowRoot!.querySelector<HTMLElement>(`[data-put-back="${recordId}"]`))
    .find(Boolean);
const names = (el: Element) =>
  [...sent(el).shadowRoot!.querySelectorAll(".sent-row .row-name")].map((name) =>
    name.textContent.trim(),
  );
const struck = (at: Element | null) =>
  getComputedStyle(at!).textDecorationLine.includes("line-through");

it("shows a removed dish without Put back on a payment-only device", async () => {
  const { el } = await table({ takesOrders: false });
  expect(words(markers(el)[0]!)).toContain("Taken off · Entry error");
  expect(x(el, "record-wine")).toBeUndefined();
});

it("keeps a dish taken off among the served dishes, crossed out, with why and its ×", async () => {
  const { el } = await table({});
  expect(names(el)).toEqual(["Soup", "Red wine", "Steak"]);
  const off = sent(el).shadowRoot!.querySelector("[data-taken-off]")!;
  expect(struck(off.querySelector(".row-name"))).toBe(true);
  expect(off.querySelector<HTMLButtonElement>("[data-sent-row]")!.disabled).toBe(true);
  const [marker] = markers(el);
  expect(words(marker!)).toContain("Taken off · Entry error");
  expect(words(marker!)).toContain("−€20.00");

  const heard = vi.fn();
  el.addEventListener("put-back", (event) => heard((event as CustomEvent).detail));
  x(el, "record-wine")!.click();
  expect(heard).toHaveBeenCalledExactlyOnceWith({ recordId: "record-wine" });
});

it("keeps a course whose only dish was taken off, with nothing to serve", async () => {
  const { el } = await table({
    groups: [orderGroup("g1", 1, "fired"), orderGroup("g2", 2, "fired")],
    currentOrders: orders([waiting, ordered(steak)], [gone(ordered(wine))]),
  });
  const course = sent(el).shadowRoot!.querySelector('[data-sent-section="g2"]')!;
  expect(course.querySelectorAll("[data-taken-off]")).toHaveLength(1);
  expect(course.querySelector("[data-serve-all]")).toBeNull();
});

it.each([
  ["held, in a course", "held", "mains", "Mains"],
  ["held, in no course", "held", null, "Group 2"],
  ["fired, in a course", "fired", "mains", "Mains · Fired 25 min ago"],
] as const)(
  "heads a group %s, whose only dish was taken off, as fired only if it was",
  async (_name, state, courseId, heading) => {
    const { el } = await table({
      groups: [orderGroup("g1", 1, "fired"), orderGroup("g2", 2, state)],
      currentOrders: current({
        groups: [
          currentGroup("g1", 1, "fired", [waiting, ordered(steak)]),
          currentGroup("g2", 2, state, [{ ...gone(ordered(wine, false)), courseId }]),
        ],
        retainedCourses: [{ id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] }],
        ungrouped: [],
        reminder: null,
      }),
    });
    const course = sent(el).shadowRoot!.querySelector('[data-sent-section="g2"]')!;
    expect(course.querySelectorAll("[data-taken-off]")).toHaveLength(1);
    await expect
      .poll(() =>
        course.querySelector("[data-section-title]")!.textContent.replace(/\s+/g, " ").trim(),
      )
      .toBe(heading);
  },
);

it("heads a group never fired by its course alone while its cancelled dish stays listed as charged", async () => {
  const cancelled: CurrentOrderRow = {
    ...ordered(wine, false),
    courseId: "mains",
    cancelledQuantity: "1.000",
    released: false,
    firedAt: null,
    requestedAt: null,
    kitchen: null,
  };
  const { el } = await table({
    bills: [bill()],
    groups: [orderGroup("g1", 1, "fired"), orderGroup("g2", 2, "held")],
    currentOrders: current({
      groups: [
        currentGroup("g1", 1, "fired", [waiting, ordered(steak)]),
        currentGroup("g2", 2, "held", [cancelled]),
      ],
      retainedCourses: [{ id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] }],
      ungrouped: [],
      reminder: null,
    }),
  });
  const course = sent(el).shadowRoot!.querySelector('[data-sent-section="g2"]')!;
  expect(course.querySelector("[data-section-title]")!.textContent.trim()).toBe("Mains");
  expect(course.querySelector("[data-charged-cancellation]")!.textContent).toContain(
    "Cancelled, charged",
  );
});

it("draws nothing for a dish cancelled at no charge that the box does not list as taken off", async () => {
  const { el } = await table({ bills: [bill()] });
  expect(names(el)).toEqual(["Soup", "Steak"]);
  expect(markers(el)).toHaveLength(0);
});

it("has no × while a payment has no answer", async () => {
  const balance = balanceOf({ workingOrderId: "wo-4", total: "40.00" });
  const pending = { id: "p-1", state: "pending", refunds: [], amount: "10.00" };
  const { el } = await table({
    billBalance: { ...balance, payments: [pending as unknown as (typeof balance.payments)[0]] },
  });
  expect(names(el)).toContain("Red wine");
  expect(x(el, "record-wine")).toBeUndefined();
});

it.each([
  ["the bill", { kind: "bill" as const }],
  ["a dish", { kind: "line" as const, lineId: "steak" }],
])("keeps a discount taken off %s, crossed out, with its ×", async (_on, target) => {
  const { el } = await table({ bills: [bill([takenDiscount(target)])] });
  const [marker, ...others] = markers(el);
  expect(others).toEqual([]);
  expect(words(marker!)).toContain("Discount removed");
  expect(struck(marker!.shadowRoot!.querySelector("[data-discount-amount]"))).toBe(true);
  expect(x(el, "record-discount")).toBeDefined();
});

describe("the focus", () => {
  const before = { currentOrders: orders([waiting, ordered(wine), ordered(steak)]) };
  const said = (el: Element) =>
    el.shadowRoot!.querySelector("[data-totals-said]")!.textContent.trim();
  const focusHost = () => (deepActiveElement()?.getRootNode() as ShadowRoot | undefined)?.host;

  it("goes to the × of a dish this till took off, and says the new totals", async () => {
    const { el } = await table({ ...before, bills: [bill()] });
    expect(said(el)).toBe("");
    el.dispatchEvent(new CustomEvent("cancel-item", { detail: { lineId: "wine" } }));
    el.bills = [bill([takenWine])];
    await expect.poll(() => focusHost()?.getAttribute("data-put-back")).toBe("record-wine");
    el.currentOrders = orders([waiting, gone(ordered(wine)), ordered(steak)]);
    await drawn(el);
    expect(focusHost()?.getAttribute("data-put-back")).toBe("record-wine");
    expect(said(el)).toBe("Total €40.00. €20.00 overpaid");
  });

  it("goes back to the dish × put back", async () => {
    const { el } = await table({});
    x(el, "record-wine")!.focus();
    el.discountRemoving = "record-wine";
    await drawn(el);
    Object.assign(el, {
      ...before,
      bills: [bill(undefined, { total: "60.00", overpaid: "0.00" })],
    });
    await drawn(el);
    el.discountRemoving = null;
    await expect.poll(() => deepActiveElement()?.getAttribute("data-sent-row")).toBe("wine");
    expect(said(el)).toBe("Total €60.00");
  });

  it("goes back to the × of a put-back that was refused, and says no totals", async () => {
    const { el } = await table({});
    x(el, "record-wine")!.focus();
    el.discountRemoving = "record-wine";
    await expect.poll(() => deepActiveElement()).toBe(document.body);
    el.discountRemoving = null;
    await expect.poll(() => focusHost()?.getAttribute("data-put-back")).toBe("record-wine");
    expect(said(el)).toBe("");
  });

  it("stays where it is when another till takes a dish off", async () => {
    const { el } = await table({ ...before, bills: [bill()] });
    const soupRow = sent(el).shadowRoot!.querySelector<HTMLElement>('[data-sent-row="soup"]')!;
    soupRow.focus();
    el.bills = [bill([takenWine])];
    await drawn(el);
    expect(deepActiveElement()?.getAttribute("data-sent-row")).toBe("soup");
    expect(said(el)).toBe("");
  });
});

describe.each(["light", "dark"] as const)("a11y (%s)", (theme) => {
  it.each([390, 1280])("a dish and a discount taken off, %i px wide", async (width) => {
    await page.viewport(width, 844);
    const { el, host } = await table(
      { bills: [bill([takenWine, takenDiscount({ kind: "line", lineId: "steak" })])] },
      theme,
    );
    expect(x(el, "record-discount")).toBeDefined();
    await expectNoA11yViolations(host);
    const list = sent(el).getBoundingClientRect();
    for (const id of ["record-wine", "record-discount"]) {
      const box = x(el, id)!.getBoundingClientRect();
      expect(box.right).toBeLessThanOrEqual(list.right + 1);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
  });
});

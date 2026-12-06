import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale, t } from "../i18n/t.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets, resizeTestWindow } from "../widgets/test-helpers.js";
import { mount, resized } from "./till-table-order-screen.test-helpers.js";
import {
  current,
  currentGroup,
  orderGroup,
  row,
} from "./till-table-order-screen.current-orders.test-helpers.js";

import {
  storedDish,
  storedExtra,
  storedServed,
} from "./till-table-order-screen.sent-fallback.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

it.each([false, true])(
  "retains stored bill rows read-only when current orders are unavailable (unread=%s)",
  async (unread) => {
    const { el } = await mount({
      lines: [storedDish, storedExtra, storedServed],
      currentOrders: null,
      currentOrdersUnread: unread,
      groups: [
        {
          ...orderGroup("held", 1, "held"),
          lineIds: [storedDish.id],
          summary: "Another bill's secret summary",
        },
      ],
    });
    await resizeTestWindow(1280);
    el.style.width = "1280px";
    await resized(el);
    const fallback = el.shadowRoot!.querySelector<HTMLElement>("[data-sent-fallback]");
    expect(fallback, "stored bill details remain visible in Sent").not.toBeNull();
    expect(fallback!.checkVisibility()).toBe(true);
    expect(fallback!.querySelector("h2")!.textContent).toBe(t("table.sent_title"));
    expect(
      [...fallback!.querySelectorAll<HTMLElement>("[data-sent-fallback-line]")].map(
        (node) => node.dataset.sentFallbackLine,
      ),
    ).toEqual(["stored-dish", "stored-served"]);
    const dish = fallback!.querySelector('[data-sent-fallback-line="stored-dish"]')!;
    expect(dish.textContent!.replace(/\s+/g, " ")).toContain("Recorded dish ×2");
    expect(dish.textContent).toContain("No salt $& $'");
    const gluten = dish.querySelector('wt-icon[name="allergen-gluten"]');
    expect(gluten?.getAttribute("role")).toBe("img");
    expect(gluten?.getAttribute("aria-label") ?? "").toMatch(/rye|centeno/i);
    expect(dish.querySelector('wt-icon[name="diet-kosher"]')).not.toBeNull();
    expect(dish.querySelector("[data-sent-fallback-price]")!.textContent!.replace(/\s/g, "")).toBe(
      "Was€10.00€6.50",
    );
    const extra = dish.querySelector('[data-sent-fallback-extra="stored-extra"]')!;
    expect(extra.textContent!.replace(/\s+/g, " ")).toContain("Recorded extra ×2");
    expect(extra.querySelector("[data-sent-fallback-price]")!.textContent!.replace(/\s/g, "")).toBe(
      "€1.50",
    );
    expect(extra.querySelector('wt-icon[name="allergen-milk"]')).not.toBeNull();
    expect(
      [...fallback!.querySelectorAll<HTMLElement>("[data-sent-fallback-extra]")].map(
        (node) => node.dataset.sentFallbackExtra,
      ),
    ).toEqual(["stored-extra"]);
    expect(
      fallback!
        .querySelector('[data-sent-fallback-line="stored-served"]')!
        .textContent!.replace(/\s+/g, " "),
    ).toContain("Recorded served dish ×1");
    expect(fallback!.textContent).not.toContain("Another bill's secret summary");
    expect(fallback!.querySelector("wt-button, button, wt-row-actions, input")).toBeNull();
    const warning = el.shadowRoot!.querySelector("[data-sent-unread]");
    expect(warning?.textContent ?? null).toBe(unread ? t("table.current_orders_unread") : null);
  },
);

// Fails if the till prices an extra sold by its own measure as unit × amount without dividing by
// the measure the price is for, where the box bills €1.50 per 0.050 at 0.150 as €4.50.
it("prices a stored extra by the measure its price is for, as the box bills it", async () => {
  const ham: TabLine = {
    ...storedExtra,
    quantity: "0.150",
    priceQuantity: "0.050",
    unitPrecision: 3,
    unitPriceGross: "1.50",
    listUnitPriceGross: "2.00",
  };
  const { el } = await mount({
    lines: [{ ...storedDish, quantity: "1.000" }, ham],
    currentOrders: null,
  });
  el.style.width = "1280px";
  await resized(el);
  const extra = el.shadowRoot!.querySelector('[data-sent-fallback-extra="stored-extra"]')!;
  expect(extra.querySelector("[data-sent-fallback-price]")!.textContent!.replace(/\s/g, "")).toBe(
    "Was€6.00€4.50",
  );
});

it("only describes the pay-first fallback as saved while it has an unsent dish", async () => {
  const { el } = await mount({ tablePayFirst: true, lines: [storedServed], currentOrders: null });
  const heading = () => el.shadowRoot!.querySelector("[data-sent-fallback] h2")!.textContent;
  expect(heading()).toBe(t("table.sent_title"));
  el.lines = [...el.lines, { ...storedDish, groupId: null, state: null }];
  await el.updateComplete;
  expect(heading()).toBe(t("table.saved_dishes"));
});

it("replaces the incomplete read-only list with the authoritative Sent snapshot", async () => {
  const { el } = await mount({
    lines: [storedDish],
    currentOrders: null,
    currentOrdersUnread: true,
  });
  expect(el.shadowRoot!.querySelector("[data-sent-fallback]")).not.toBeNull();
  el.currentOrders = current({
    groups: [currentGroup("fired", 1, "fired", [row("fresh", "Latest dish", "1.000")])],
    ungrouped: [],
    reminder: null,
  });
  el.currentOrdersUnread = false;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-sent-fallback]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-sent-unread]")).toBeNull();
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  expect(panel.snapshot!.current.groups[0]!.rows[0]!.name).toBe("Latest dish");
});

it("does not draw a read-only Sent list for an empty bill or an orphaned extra", async () => {
  const { el } = await mount({ currentOrders: null });
  expect(el.shadowRoot!.querySelector("[data-sent-fallback]")).toBeNull();
  el.lines = [storedExtra];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-sent-fallback]")).toBeNull();
});

it.each([false, true])(
  "draws no buttons in read-only Sent on a part-paid bill when the service read is unavailable (unread=%s)",
  async (unread) => {
    const { el } = await mount({
      lines: [storedDish, storedExtra, { ...storedServed, quantity: "3.000" }],
      currentOrders: null,
      currentOrdersUnread: unread,
      billBalance: {
        workingOrderId: "wo-4",
        revision: 0,
        status: "open",
        total: "14.00",
        received: "10.00",
        reserved: "0.00",
        outstanding: "4.00",
        tips: "0.00",
        payments: [],
      },
    });
    expect(el.shadowRoot!.querySelectorAll("[data-sent-fallback] .sent-fallback-row")).toHaveLength(
      3,
    );
    expect(
      el.shadowRoot!.querySelector("[data-sent-fallback] button, [data-sent-fallback] wt-button"),
    ).toBeNull();
  },
);

const portion = (id: string, lineNo: number, over: Partial<TabLine> = {}): TabLine => ({
  ...storedServed,
  id,
  lineNo,
  name: "Burger",
  productId: "burger",
  quantity: "1.000",
  priceQuantity: "1.000",
  unitPriceGross: "9.50",
  servedAt: null,
  sentAt: "2026-09-28T19:50:00.000Z",
  firedAt: "2026-09-28T19:50:00.000Z",
  state: "queued",
  nutrition: undefined,
  portion: true,
  ...over,
});
const portionCheese = (id: string, parentLineNo: number): TabLine =>
  portion(id, parentLineNo + 10, {
    name: "Cheese",
    productId: "cheese",
    parentLineNo,
    unitPriceGross: "1.00",
    listId: "toppings",
    state: null,
    portion: false,
  });
const fallbackRows = (el: HTMLElement) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-sent-fallback-line]")].map((node) => [
    node.dataset.sentFallbackLine,
    node.textContent!.replace(/\s+/g, " ").trim(),
  ]);

it("A803 portion grouping: two identical sent portions show one ×2 row, each extra at its count per portion and its price for both", async () => {
  const { el } = await mount({
    lines: [
      portion("burger-1", 1),
      portionCheese("cheese-1", 1),
      portion("burger-2", 2),
      portionCheese("cheese-2", 2),
    ],
    currentOrders: null,
  });
  expect(fallbackRows(el)).toEqual([["burger-1", "Burger ×2 €19.00 Cheese ×1 €2.00"]]);
});

it("A803 portion grouping: two portions of two limes each show Lime ×2, priced for all four", async () => {
  const lime = (id: string, parentLineNo: number) => ({
    ...portionCheese(id, parentLineNo),
    name: "Lime",
    productId: "lime",
    quantity: "2.000",
    unitPriceGross: "0.50",
  });
  const { el } = await mount({
    lines: [portion("burger-1", 1), lime("lime-1", 1), portion("burger-2", 2), lime("lime-2", 2)],
    currentOrders: null,
  });
  expect(fallbackRows(el)).toEqual([["burger-1", "Burger ×2 €19.00 Lime ×2 €2.00"]]);
});

it("A803 portion grouping: a served portion and an unserved one show two rows", async () => {
  const { el } = await mount({
    lines: [
      portion("burger-1", 1),
      portion("burger-2", 2, { servedAt: "2026-09-28T20:00:00.000Z" }),
      portion("burger-3", 3),
    ],
    currentOrders: null,
  });
  expect(fallbackRows(el)).toEqual([
    ["burger-1", "Burger ×2 €19.00"],
    ["burger-2", "Burger ×1 €9.50"],
  ]);
});

it("A803 portion grouping: the sent rows show identical portions as one row", async () => {
  const lines = [portion("burger-1", 1), portion("burger-2", 2)];
  const { el } = await mount({
    lines,
    currentOrders: current({
      groups: [
        currentGroup("g1", 1, "fired", [
          row("burger-1", "Burger", "1.000", { lineNo: 1, netAmount: "9.50" }),
          row("burger-2", "Burger", "1.000", { lineNo: 2, netAmount: "9.50" }),
        ]),
      ],
      ungrouped: [],
      reminder: null,
    }),
  });
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  expect(panel.lines).toBe(el.lines);
  const words = (node: Element, part: string) =>
    node.querySelector(part)!.textContent!.replace(/\s+/g, " ").trim();
  expect(
    [...panel.shadowRoot!.querySelectorAll<HTMLElement>("[data-fired-line]")].map((node) => [
      node.dataset.firedLine,
      `${words(node, ".row-qty")} ${words(node, ".row-name")}`,
    ]),
  ).toEqual([["burger-1", "2 Burger"]]);
});

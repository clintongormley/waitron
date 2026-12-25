import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale, t } from "../i18n/t.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { bill as setMenus } from "../../test/set-menu-widgets.js";
import { cleanupWidgets, resizeTestWindow } from "../widgets/test-helpers.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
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
    expect(dish.textContent!.replace(/\s+/g, " ")).toContain("Recorded dish × 2");
    expect(dish.textContent).toContain("No salt $& $'");
    const gluten = dish.querySelector('wt-icon[name="allergen-gluten"]');
    expect(gluten?.getAttribute("role")).toBe("img");
    expect(gluten?.getAttribute("aria-label") ?? "").toMatch(/rye|centeno/i);
    expect(dish.querySelector('wt-icon[name="diet-kosher"]')).not.toBeNull();
    expect(dish.querySelector("[data-sent-fallback-price]")!.textContent!.replace(/\s/g, "")).toBe(
      "Was€10.00€6.50",
    );
    const extra = dish.querySelector('[data-sent-fallback-extra="stored-extra"]')!;
    expect(extra.querySelector(".sent-fallback-name")!.textContent!.trim()).toBe("Recorded extra");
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
        .textContent!.replace(/\s+/g, " ")
        .trim(),
    ).toMatch(/^Recorded served dish(?:\s|$)/);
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
    name: "Ham",
    quantity: "0.150",
    unitName: { en: "kg" },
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
  expect(extra.querySelector(".sent-fallback-name")!.textContent!.trim()).toBe(
    "Ham\u00a00.15\u00a0kg",
  );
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

it("A803 portion grouping: two identical sent portions show one counted row and price each extra for both portions", async () => {
  const { el } = await mount({
    lines: [
      portion("burger-1", 1),
      portionCheese("cheese-1", 1),
      portion("burger-2", 2),
      portionCheese("cheese-2", 2),
    ],
    currentOrders: null,
  });
  expect(fallbackRows(el)).toEqual([["burger-1", "Burger × 2 €19.00 Cheese €2.00"]]);
});

it("A803 portion grouping: two portions of two limes each show Lime × 2, priced for all four", async () => {
  const lime = (id: string, parentLineNo: number) => ({
    ...portionCheese(id, parentLineNo),
    name: "Lime",
    productId: "lime",
    quantity: "2.000",
    unitPriceGross: "0.50",
  });
  const { el } = await mount({
    lines: [
      portion("burger-1", 1),
      lime("lime-1", 1),
      portion("burger-2", 2),
      lime("lime-2", 2),
      portion("juice", 3, {
        name: "Juice",
        productId: "juice",
        quantity: "250.000",
        priceQuantity: "250.000",
        unitName: { en: "ml" },
        portion: false,
      }),
    ],
    currentOrders: null,
  });
  expect(fallbackRows(el)).toEqual([
    ["burger-1", "Burger × 2 €19.00 Lime × 2 €2.00"],
    ["juice", "Juice 250 ml €9.50"],
  ]);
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
    ["burger-1", "Burger × 2 €19.00"],
    ["burger-2", "Burger €9.50"],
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
      words(node, ".row-name"),
    ]),
  ).toEqual([["burger-1", "Burger × 2"]]);
});

it("prices dishes as Courses does on a bill whose set menus are known, and leaves the menus' charges to Bill", async () => {
  const placed = (lineId: string, setMenuLineId: string, place: number) => ({
    ...setMenus.dishes[0]!,
    lineId,
    setMenuLineId,
    place,
  });
  const charge = ({ lineId, lineNo }: (typeof setMenus.setMenus)[number]) =>
    portion(lineId, lineNo, {
      name: "Menu",
      productId: "menu",
      unitPriceGross: "14.00",
      sentAt: null,
      firedAt: null,
      state: null,
    });
  const { el } = await mount({
    tablePayFirst: true,
    party: switcherParty,
    bills: [
      partyBill("wo-4", 1, "60.50", {
        setMenus: {
          ...setMenus,
          dishes: [
            placed("soup", "daily-1", 0),
            placed("squid", "daily-2", 0),
            placed("sirloin-1", "daily-1", 1),
            placed("sirloin-2", "daily-2", 1),
          ],
        },
      }),
    ],
    lines: [
      ...setMenus.setMenus.map(charge),
      portion("soup", 4, { name: "Soup", productId: "soup", unitPriceGross: "0.00" }),
      portion("squid", 5, { name: "Squid", productId: "squid", unitPriceGross: "0.00" }),
      portionCheese("squid-cheese", 5),
      portion("sirloin-1", 6, { name: "Sirloin", productId: "sirloin", unitPriceGross: "5.00" }),
      portion("sirloin-2", 7, { name: "Sirloin", productId: "sirloin", unitPriceGross: "5.00" }),
      portion("burger-1", 8),
      portionCheese("burger-cheese", 8),
    ],
    linesRead: { billId: "wo-4" },
    currentOrders: null,
  });
  const included = el.shadowRoot!.querySelector(".sent-fallback-price:has([data-in-menu])")!;
  expect(getComputedStyle(included).maxInlineSize).not.toBe("none");
  expect(fallbackRows(el)).toEqual([
    ["soup", "Soup in Daily menu"],
    ["squid", "Squid +€1.00 Cheese"],
    ["sirloin-1", "Sirloin × 2 +€10.00"],
    ["burger-1", "Burger €10.50 Cheese"],
  ]);
  expect(el.shadowRoot!.querySelector("[data-sent-fallback] h2")!.textContent).toBe(
    t("table.sent_title"),
  );

  for (const none of [undefined, { ...setMenus, setMenus: [], dishes: [] }]) {
    el.bills = [{ ...el.bills[0]!, setMenus: none }];
    await el.updateComplete;
    expect(fallbackRows(el)).toEqual([
      ["daily-1", "Menu × 3 €42.00"],
      ["soup", "Soup €0.00"],
      ["squid", "Squid €0.00 Cheese €1.00"],
      ["sirloin-1", "Sirloin × 2 €10.00"],
      ["burger-1", "Burger €9.50 Cheese €1.00"],
    ]);
  }
});

it("leaves the cancelled part of a dish that charges nothing out of the stored rows, bar one its set menu or an extra charges for", async () => {
  const takenOff = { unitPriceGross: "0.00", cancelledQuantity: "1.000", state: null };
  const { el } = await mount({
    party: switcherParty,
    bills: [
      partyBill("wo-4", 1, "15.00", {
        setMenus: {
          ...setMenus,
          setMenus: [setMenus.setMenus[0]!],
          dishes: [{ ...setMenus.dishes[0]!, lineId: "soup", priceCents: 0 }],
        },
      }),
    ],
    lines: [
      portion("daily-1", 1, { name: "Menu", productId: "menu", unitPriceGross: "14.00" }),
      portion("cake", 2, { name: "Cake", ...takenOff }),
      portion("toast", 3, { name: "Toast", ...takenOff }),
      portionCheese("toast-cheese", 3),
      portion("soup", 4, { name: "Soup", ...takenOff }),
      portion("water", 5, { name: "Water", unitPriceGross: "0.00" }),
      portion("soup-off-menu", 6, { name: "Soup", ...takenOff }),
      portion("tea", 7, { name: "Tea", ...takenOff, quantity: "4.000" }),
      { ...portionCheese("lemon", 7), name: "Lemon", quantity: "8.000", unitPriceGross: "0.00" },
      portion("wine", 8, { name: "Wine", quantity: "4.000", cancelledQuantity: "1.000" }),
      portion("ham", 9, {
        ...{ name: "Ham", ...takenOff, quantity: "0.375", cancelledQuantity: "0.125" },
        ...{ unitName: { en: "kg" }, unitPrecision: 3, portion: false },
      }),
    ],
    linesRead: { billId: "wo-4" },
    currentOrders: null,
  });
  expect(fallbackRows(el)).toEqual([
    ["toast", "Toast €1.00 Cheese"],
    ["soup", "Soup in Daily menu"],
    ["water", "Water €0.00"],
    ["tea", "Tea × 3 €0.00 Lemon × 2"],
    ["wine", "Wine × 4 €38.00"],
    ["ham", "Ham 0.25 kg €0.00"],
  ]);
});

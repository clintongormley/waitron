import { html, nothing, render } from "lit";
import { applyTokens } from "@waitron/ui";
import { expect, it, onTestFinished, vi } from "vitest";
import { billOf, line, money, tarta, vino } from "../../test/bill-pay-app.js";
import { paidDishes } from "../state/items-paid.js";
import { counterItemsPaid, itemsPaid, itemsPaidStyles } from "./items-paid.js";

it("groups matching paid and remaining portions, with the combined price of those left", () => {
  const host = document.createElement("div");
  onTestFinished(() => {
    render(nothing, host);
  });
  const dish = line({ name: "Lunch", unitPriceGross: "0.10", unitPrecision: 0, portion: true });
  const picked = { name: "Lunch", quantity: "1", lineNo: 1, portionKey: "lunch" };
  const result = itemsPaid(
    {
      amount: "5.00",
      dishes: [picked, { ...picked, lineNo: 2 }],
      tip: "0.00",
      source: billOf(),
      remaining: {
        due: "2.30",
        lines: [
          { ...dish, lineNo: 1, id: "dish-1" },
          { ...dish, lineNo: 2, id: "dish-2" },
          { ...dish, lineNo: 3, id: "dish-3", note: "No sauce" },
          line({
            lineNo: 4,
            name: "Juice",
            quantity: "250.000",
            priceQuantity: "250.000",
            unitName: { en: "ml" },
            unitPriceGross: "2.00",
          }),
        ],
      },
    },
    "Bill 2",
  );
  render(html`${result.content}`, host);
  expect(host.querySelector("[data-items-paid-bill] p")?.textContent?.trim()).toBe(
    "Lunch\u00a0×\u00a02",
  );
  const rows = [...host.querySelectorAll("wt-dish-pick-row")];
  expect(rows.map(({ label, quantity, amount }) => [label, quantity, amount])).toEqual([
    ["Lunch\u00a0×\u00a02", "", money("0.20")],
    ["Lunch", "", money("0.10")],
    ["Juice\u00a0250\u00a0ml", "", money("2.00")],
  ]);
});

it("leaves out a remaining dish cancelled at no charge, but not one whose extra still charges", () => {
  const host = document.createElement("div");
  onTestFinished(() => {
    render(nothing, host);
  });
  const cancelled = { quantity: "1.000", cancelledQuantity: "1.000", unitPriceGross: "0.00" };
  const lines = [
    line({ id: "beer", lineNo: 1, name: "Beer", unitPriceGross: "3.00" }),
    line({ id: "water", lineNo: 2, name: "Water", ...cancelled }),
    line({ id: "burger", lineNo: 3, name: "Burger", ...cancelled }),
    line({ id: "bacon", lineNo: 4, parentLineNo: 3, name: "Bacon", unitPriceGross: "1.50" }),
  ];
  const paid = { amount: "5.00", dishes: [], tip: "0.00", source: billOf() };
  const result = itemsPaid({ ...paid, remaining: { due: "4.50", lines } }, "Bill 2");
  render(html`${result.content}`, host);
  const rows = [...host.querySelectorAll("wt-dish-pick-row")];
  expect(rows.map(({ label, amount }) => [label, amount])).toEqual([
    ["Beer", money("3.00")],
    ["Burger", money("1.50")],
  ]);
});

it("keeps the measure of the paid dish from the selected bill line", () => {
  const host = document.createElement("div");
  onTestFinished(() => {
    render(nothing, host);
  });
  const dishes = paidDishes(
    {
      choice: { kind: "items", picks: [{ lineNo: 1, lineId: "juice" }] },
      pay: { method: "cash", tendered: "5.00" },
    },
    [
      {
        lineId: "juice",
        lineNo: 1,
        name: "Juice",
        quantity: "250.000",
        unitName: { en: "ml" },
        total: "5.00",
        unitTotal: null,
      },
    ],
  );
  render(itemsPaid({ amount: "5.00", dishes, tip: "0.00" }, "Bill 2").content, host);
  expect(host.querySelector("[data-items-paid-bill] p")?.textContent?.trim()).toBe(
    "Juice\u00a0250\u00a0ml",
  );
});

it("says grams for a paid dish and one still to pay in Waitron's kilograms", () => {
  const host = document.createElement("div");
  onTestFinished(() => {
    render(nothing, host);
  });
  const unit = { unitName: { en: "kg" }, hardwareUnit: "kg" as const };
  const dishes = paidDishes(
    {
      choice: { kind: "items", picks: [{ lineNo: 1, lineId: "ham" }] },
      pay: { method: "cash", tendered: "18.00" },
    },
    [
      {
        lineId: "ham",
        lineNo: 1,
        name: "Ham",
        quantity: "0.2",
        ...unit,
        total: "18.00",
        unitTotal: null,
      },
    ],
  );
  const left = { ...line({ lineNo: 2, name: "Cheese", quantity: "0.050" }), ...unit };
  const remaining = { due: "2.00", lines: [left] };
  const paid = { amount: "18.00", dishes, tip: "0.00", source: billOf(), remaining };
  render(itemsPaid(paid, "Bill 2").content, host);
  expect(host.querySelector("[data-items-paid-bill] p")?.textContent?.trim()).toBe(
    "Ham\u00a0200\u00a0g",
  );
  expect(host.querySelector("wt-dish-pick-row")!.label).toBe("Cheese\u00a050\u00a0g");
});

it.each(["available", "handed over", "refused"] as const)(
  "shows the Counter's paid dishes and a %s hand-over row",
  (state) => {
    const host = document.createElement("div");
    onTestFinished(() => {
      render(nothing, host);
    });
    const paid = {
      amount: "30.00",
      dishes: [{ name: "Lunch", quantity: "1", lineNo: 1 }],
      tip: "0.00",
    };
    const beer = line({ id: "beer", lineNo: 2, name: "Beer", unitPriceGross: "5.00" });
    const handOver = vi.fn();
    const card = counterItemsPaid({
      items: paid,
      remaining: { due: "5.00", lines: [beer] },
      retry: vi.fn(),
      number: 8,
      sourceNumber: 7,
      collected: state === "handed over",
      waitingForHandOver: true,
      handOverError: state === "refused" ? "waiting.hand_over_error" : undefined,
      handOver,
    });
    render(html`${card}`, host);
    expect(host.querySelector("[data-items-paid-bill]")?.textContent).toContain(
      "No. 8 (was 7) · paid",
    );
    expect(host.querySelector("h2")?.textContent).toContain("Still on No. 7");
    expect(host.querySelector("wt-dish-pick-row")?.label).toBe("Beer");
    const row = host.querySelector("[data-paid-hand-over]");
    expect(row?.textContent).toContain(
      state === "handed over"
        ? "Handed over"
        : state === "refused"
          ? "Could not hand the order over"
          : "Not handed over",
    );
    if (state === "refused") expect(row?.querySelector(".form-message + wt-button")).toBeTruthy();
    const button = row?.querySelector("wt-button");
    if (state === "handed over") {
      expect(button).toBeNull();
      expect(row?.querySelector('wt-icon[name="check"]')?.getAttribute("size")).toBe("lg");
    } else {
      button?.click();
      expect(handOver).toHaveBeenCalledOnce();
    }
  },
);

it("A1913: draws a set menu still owed with no count of one, its name in the other dishes' column", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => {
    render(nothing, host);
    host.remove();
  });
  const setMenus = {
    copies: [],
    recorded: {},
    setMenus: [
      { lineId: "menu-1", copyId: "daily", lineNo: 1 },
      { lineId: "menu-2", copyId: "daily", lineNo: 2 },
    ],
    dishes: [],
    exact: true,
  };
  const result = itemsPaid(
    {
      amount: "5.00",
      dishes: [{ name: "Water", quantity: "1", lineNo: 9 }],
      tip: "0.00",
      source: billOf({ setMenus }),
      remaining: {
        due: "76.00",
        lines: [
          line({ lineNo: 1, id: "menu-1", name: "Daily menu", unitPriceGross: "20.00" }),
          line({
            lineNo: 2,
            id: "menu-2",
            name: "Lunch menu",
            quantity: "2.000",
            unitPriceGross: "10.00",
          }),
          line({
            lineNo: 3,
            id: "beer",
            name: "Beer",
            quantity: "12.000",
            unitPriceGross: "3.00",
          }),
        ],
      },
    },
    "Bill 2",
  );
  applyTokens(host);
  host.style.inlineSize = "390px";
  render(html`${result.content}`, host);
  const rows = [...host.querySelectorAll("wt-dish-pick-row")];
  expect(rows.map(({ label, quantity }) => [label, quantity])).toEqual([
    ["Daily menu", ""],
    ["Lunch menu\u00a0×\u00a02", ""],
    ["Beer\u00a0×\u00a012", ""],
  ]);
  await Promise.all(rows.map((row) => row.updateComplete));
  const [daily, , beer] = rows;
  const left = (row: Element) =>
    row.shadowRoot!.querySelector("#dish-label")!.getBoundingClientRect().left;
  expect(left(daily!)).toBeCloseTo(left(beer!), 1);
});

it("A1913: hides the count column when a set menu of one is all that is still owed", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => {
    render(nothing, host);
    host.remove();
  });
  const setMenus = {
    copies: [],
    recorded: {},
    setMenus: [{ lineId: "menu-1", copyId: "daily", lineNo: 1 }],
    dishes: [],
    exact: true,
  };
  const result = itemsPaid(
    {
      amount: "5.00",
      dishes: [{ name: "Water", quantity: "1", lineNo: 9 }],
      tip: "0.00",
      source: billOf({ setMenus }),
      remaining: {
        due: "20.00",
        lines: [line({ lineNo: 1, id: "menu-1", name: "Daily menu", unitPriceGross: "20.00" })],
      },
    },
    "Bill 2",
  );
  render(html`${result.content}`, host);
  const daily = host.querySelector(".items-paid-remaining")!.querySelector("wt-dish-pick-row")!;
  await daily.updateComplete;
  expect([daily.label, daily.quantity]).toEqual(["Daily menu", ""]);
  expect(daily.shadowRoot!.querySelector("#dish-quantity")!.hasAttribute("hidden")).toBe(true);
});

it("A2065: draws a set menu still owed as Items does, its dishes under it, covered with no amount and a supplement with +", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => {
    render(nothing, host);
    host.remove();
  });
  const setMenus = {
    copies: [],
    recorded: {},
    exact: true,
    setMenus: [{ lineId: "daily", copyId: "daily-copy", lineNo: 6 }],
    dishes: [
      { lineId: tarta.id, productId: "cake", place: 1 },
      { lineId: vino.id, productId: "wine", place: 2 },
    ].map((dish) => ({
      ...dish,
      setMenuLineId: "daily",
      variantId: null,
      priceCents: 0,
      countsAsCourseId: "dessert",
      movable: true,
    })),
  };
  const result = itemsPaid(
    {
      amount: "40.00",
      dishes: [{ name: "Paella", quantity: "1", lineNo: 1 }],
      tip: "0.00",
      source: billOf({ setMenus }),
      remaining: {
        due: "66.00",
        lines: [
          { ...tarta, name: "Cake", unitPriceGross: "0.00" },
          { ...vino, name: "Wine", unitPriceGross: "1.50" },
          line({
            id: "daily",
            lineNo: 6,
            productId: null,
            name: "Daily menu",
            unitPriceGross: "28.50",
          }),
          line({ id: "beer", lineNo: 7, name: "Beer", quantity: "12.000", unitPriceGross: "3.00" }),
        ],
      },
    },
    "Bill 2",
  );
  applyTokens(host);
  host.style.inlineSize = "390px";
  render(
    html`<style>
        ${itemsPaidStyles}</style
      >${result.content}`,
    host,
  );
  const rows = [...host.querySelectorAll("wt-dish-pick-row")];
  expect(rows.map(({ label, quantity, amount }) => [label, quantity, amount])).toEqual([
    ["Daily menu", "", money("28.50")],
    ["Cake", "", ""],
    ["Wine", "", `+${money("1.50")}`],
    ["Beer\u00a0×\u00a012", "", money("36.00")],
  ]);
  await Promise.all(rows.map((row) => row.updateComplete));
  const [menu, cake, wine, beer] = rows;
  const probe = document.createElement("div");
  probe.style.cssText =
    "inline-size: calc(var(--wt-space-5) - var(--wt-space-1) / 2); font-weight: var(--wt-font-weight-bold); background: var(--wt-color-bg);";
  host.append(probe);
  const token = getComputedStyle(probe);
  const step = probe.getBoundingClientRect().width;
  expect(step).toBeGreaterThan(0);
  const inner = (row: Element) => row.shadowRoot!.querySelector(".row")!;
  const left = (row: Element) =>
    row.shadowRoot!.querySelector("#dish-label")!.getBoundingClientRect().left;
  expect(getComputedStyle(inner(menu!)).fontWeight).toBe(token.fontWeight);
  expect(getComputedStyle(inner(beer!)).fontWeight).not.toBe(token.fontWeight);
  for (const dish of [cake!, wine!]) {
    expect(dish.hasAttribute("data-set-menu-dish")).toBe(true);
    expect(getComputedStyle(inner(dish)).backgroundColor).toBe(token.backgroundColor);
    expect(left(dish)).toBeCloseTo(left(menu!) + step, 1);
  }
  expect(left(menu!)).toBeCloseTo(left(beer!), 1);
  expect(menu!.hasAttribute("data-set-menu")).toBe(true);
  expect(getComputedStyle(inner(beer!)).backgroundColor).not.toBe(token.backgroundColor);
});

import { html, nothing, render } from "lit";
import { applyTokens } from "@waitron/ui";
import { expect, it, onTestFinished, vi } from "vitest";
import {
  balanceOf,
  billOf,
  cardPaymentOf,
  line,
  money,
  paymentOf,
  tarta,
  vino,
} from "../../test/bill-pay-app.js";
import { TillApi } from "../api/client.js";
import { heldMenu } from "../till-app-discounts.test-helpers.js";
import { paidDishes, readItemsSource } from "../state/items-paid.js";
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
      source: billOf({
        setMenus,
        discounts: [
          {
            ...heldMenu,
            holds: "yes",
            takes: "1.00",
            target: { kind: "set_menu", lineId: "daily" },
          },
        ],
      }),
      remaining: {
        due: "65.00",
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
  expect(host.querySelectorAll("till-bill-discount-row")).toHaveLength(1);
  expect(rows[0]!.nextElementSibling?.localName).toBe("till-bill-discount-row");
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

it.each([false, true])(
  "Still on Bill adds up after discounts, payments and a waiting card (Counter %s)",
  async (counter) => {
    const api = new TillApi();
    const lines = [
      line({ id: "a", name: "Lunch", lineNo: 1, unitPriceGross: "20.90" }),
      line({ id: "extra", name: "Cheese", lineNo: 4, parentLineNo: 1, unitPriceGross: "1.10" }),
      line({ id: "b", name: "Salad", lineNo: 2, unitPriceGross: "15.00" }),
    ];
    const dish = {
      ...heldMenu,
      id: "d1",
      holds: "cut_down" as const,
      percentBp: null,
      action: "discount_amount" as const,
      amount: "3.00",
      takes: "1.10",
      target: { kind: "line" as const, lineId: "extra" },
      lines: [{ lineId: "extra", takes: "1.10" }],
    };
    const discounts = [
      dish,
      {
        ...dish,
        id: "d2",
        holds: "yes" as const,
        target: { kind: "bill" as const },
        lines: [],
        amount: "0.90",
        takes: "0.90",
      },
    ];
    const balance = balanceOf({
      total: "35.00",
      received: "8.00",
      reserved: "4.00",
      outstanding: "23.00",
      payments: [
        paymentOf({
          id: "p1",
          method: counter ? "cash" : "outside_waitron",
          booking: true,
          applied: "5.00",
          tendered: null,
        }),
        cardPaymentOf({
          id: "p2",
          applied: "4.00",
          left: "3.00",
          givenBack: "0.00",
          tipLeft: "1.00",
          tip: "1.00",
        }),
        cardPaymentOf({ id: "p5", applied: "2.00", left: "0.00", tipLeft: "0.00" }),
        cardPaymentOf({ id: "p3", state: "pending", applied: "4.00", receivedAt: null }),
        cardPaymentOf({
          id: "old",
          state: "pending",
          readerChoice: "replace",
          applied: "35.00",
          receivedAt: null,
        }),
        cardPaymentOf({ id: "p4", state: "declined", applied: "9.00", receivedAt: null }),
      ],
    });
    vi.spyOn(api, "getBillBalance").mockResolvedValue(balance);
    vi.spyOn(api, "getTabLines").mockResolvedValue({
      lines,
      revision: 0,
      receiptTradingName: null,
    });
    vi.spyOn(api, "retrievePlacedOrder").mockResolvedValue({ revision: 0, discounts } as Awaited<
      ReturnType<TillApi["retrievePlacedOrder"]>
    >);
    const remaining = await readItemsSource(api, "wo-4", counter);
    const items = {
      amount: "6.50",
      tip: "0.00",
      dishes: [{ name: "Potatoes", quantity: "1", lineNo: 3 }],
    };
    const host = document.createElement("div");
    document.body.append(host);
    onTestFinished(() => host.remove());
    applyTokens(host);
    host.style.inlineSize = "390px";
    render(
      html`<style>
          ${itemsPaidStyles}</style
        >${
          counter
            ? counterItemsPaid({
                items,
                remaining,
                number: 8,
                sourceNumber: 7,
                retry: vi.fn(),
                collected: false,
                waitingForHandOver: false,
              })
            : itemsPaid(
                { ...items, source: billOf({ discounts }), remaining: remaining! },
                "Bill 2",
              ).content
        }`,
      host,
    );
    const discountsShown = [...host.querySelectorAll("till-bill-discount-row")];
    const dishes = [...host.querySelectorAll("wt-dish-pick-row")];
    await Promise.all([...dishes, ...discountsShown].map((row) => row.updateComplete));
    const rows = [...host.querySelectorAll("wt-dish-pick-row, till-bill-discount-row")];
    const amount = "#dish-amount, [data-discount-amount]";
    const amounts = rows.map((row) => row.shadowRoot!.querySelector(amount)!);
    const edges = amounts.map((node) => node.getBoundingClientRect().right);
    expect(Math.max(...edges) - Math.min(...edges)).toBeLessThan(1);
    const shown = amounts.map((node) => node.textContent!.trim());
    expect(shown).toEqual(
      ["22.00", "-1.10", "15.00", "-5.00", "-3.00", "-4.00", "-0.90"].map(money),
    );
    const cents = shown.reduce(
      (sum, value) => sum + (value.includes("−") ? -1 : 1) * Number(value.replace(/\D/g, "")),
      0,
    );
    expect(cents).toBe(Number(balance.outstanding) * 100);
    expect(dishes.map((row) => row.label)).toEqual([
      "Lunch",
      "Salad",
      "Booking payment",
      "Card",
      "Card",
    ]);
    const waiting = dishes.at(-1)!;
    expect(waiting.description).toBe("No answer yet");
    expect(getComputedStyle(amounts[3]!).fontWeight).toBe("400");
    const statusText = waiting.shadowRoot!.querySelector("#dish-description")!;
    expect(getComputedStyle(statusText).color).not.toBe(getComputedStyle(amounts[3]!).color);
    for (const row of discountsShown)
      expect(row.shadowRoot?.querySelector("[data-discount-remove]")).toBeNull();
  },
);

it("lists an earlier refund once as Discount on the reopened bill", async () => {
  const api = new TillApi();
  vi.spyOn(api, "getBillBalance").mockResolvedValue(
    balanceOf({
      total: "35.40",
      received: "30.90",
      alreadyRefunded: "25.90",
      outstanding: "4.50",
      payments: [
        paymentOf({ applied: "4.00", left: "3.00", tipLeft: "0.00", givenBack: "0.00" }),
        paymentOf({ id: "used", fromTip: true, applied: "2.00", tendered: null, change: null }),
      ],
    }),
  );
  vi.spyOn(api, "getTabLines").mockResolvedValue({
    lines: [line({ unitPriceGross: "35.40" })],
    revision: 2,
    receiptTradingName: null,
  });
  const remaining = await readItemsSource(api, "wo-4");
  const host = document.createElement("div");
  render(
    itemsPaid(
      { amount: "5.00", tip: "0.00", dishes: [], source: billOf(), remaining: remaining! },
      "Bill 2",
    ).content,
    host,
  );
  expect(
    [...host.querySelectorAll("wt-dish-pick-row")].map((row) => [row.label, row.amount]).slice(1),
  ).toEqual([
    ["Cash", money("-3.00")],
    ["Tip", money("-2.00")],
    ["Discount", money("-25.90")],
  ]);
});

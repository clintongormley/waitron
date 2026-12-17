import { expect, it, onTestFinished } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "lit";
import { cash, line } from "../../test/bill-pay-app.js";
import { formatMoney } from "@waitron/shared";
import { applyTokens } from "@waitron/ui";
import type { AllocationPreview } from "../api/payments-api.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { itemsChoiceOf } from "../state/pay-for-items.js";
import type { PayLine } from "./bill-pay-dialog.js";
import {
  itemsField,
  itemsPayStyles,
  pickedDishCount,
  reconcileItemPicks,
  reviewedPicks,
} from "./items-pay.js";
import { quantityButton } from "./test-helpers.js";

function picker(
  lines: PayLine[],
  review = false,
  picked = new Map<number, number>(),
  quote?: AllocationPreview,
) {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => host.remove());
  let picks = picked;
  const show = () =>
    render(
      itemsField({
        lines,
        picks,
        busy: false,
        wholeFirst: true,
        review,
        quote,
        change: (next) => {
          picks = next;
          show();
        },
      }),
      host,
    );
  show();
  return {
    host,
    choice: () => itemsChoiceOf(lines, picks),
    row: (lineNo: number) =>
      host.querySelector<HTMLElementTagNameMap["wt-dish-pick-row"]>(
        `wt-dish-pick-row[data-pay-line="${lineNo}"]`,
      )!,
  };
}

const money = (amount: string) => formatMoney(amount, currentLocale());

const ham = {
  lineNo: 4,
  lineId: "line-4",
  name: "Ham",
  quantity: "0.35",
  total: "7.00",
  unitTotal: null,
};

it("reviews only the two picked portions of a group and of a counted line", () => {
  const beer = { ...ham, name: "Beer", quantity: "3", unitTotal: "3.00", total: "9.00" };
  const burgers = [1, 2, 3].map((lineNo) => ({
    ...beer,
    lineNo,
    lineId: String(lineNo),
    name: "Burger",
    quantity: "1",
    total: "3.00",
    portionKey: "burger",
  }));
  const { row } = picker(
    [...burgers, beer],
    true,
    new Map([
      [1, 1],
      [2, 1],
      [4, 2],
    ]),
  );
  expect.soft(row(1).label).toBe("Burger\u00a0×\u00a02");
  expect(row(4).label).toBe("Beer\u00a0×\u00a02");
});

it("takes the whole group first and keeps the first two line IDs when one portion is removed", async () => {
  const burgers = [1, 2, 3].map((lineNo) => ({
    lineNo,
    lineId: `line-${lineNo}`,
    name: "Burger",
    quantity: "1",
    total: "9.00",
    unitTotal: "9.00",
    portionKey: "burger",
  }));
  const { row, choice } = picker([...burgers, ham]);
  const group = row(1);
  await group.updateComplete;
  await userEvent.click(group.shadowRoot!.querySelector("input")!);
  expect(choice()).toEqual({
    kind: "items",
    picks: [
      { lineNo: 1, lineId: "line-1" },
      { lineNo: 2, lineId: "line-2" },
      { lineNo: 3, lineId: "line-3" },
    ],
  });
  const step = group.querySelector("wt-stepper")!;
  await step.updateComplete;
  expect(quantityButton(step).disabled).toBe(true);
  quantityButton(step, -1).click();
  await group.updateComplete;
  expect(choice()).toEqual({
    kind: "items",
    picks: [
      { lineNo: 1, lineId: "line-1" },
      { lineNo: 2, lineId: "line-2" },
    ],
  });
  expect(group.indeterminate).toBe(true);
});

it("offers the weighed dish whole and uses the till's decimal mark", async () => {
  setLocale("es");
  try {
    const { row, choice } = picker([ham, { ...ham, lineNo: 5, lineId: "line-5", name: "Cheese" }]);
    const dish = row(4);
    await dish.updateComplete;
    expect(dish.label).toBe("Ham\u00a0×\u00a00,35");
    await userEvent.click(dish.shadowRoot!.querySelector("input")!);
    expect(choice()).toEqual({ kind: "items", picks: [{ lineNo: 4, lineId: "line-4" }] });
    expect(dish.querySelector("wt-stepper")).toBeNull();
  } finally {
    setLocale("en");
  }
});

it("shows the saved dish's measure in the priced review", async () => {
  const juice = line({
    lineNo: 4,
    name: "Juice",
    quantity: "250.000",
    unitName: { en: "ml" },
    priceQuantity: "250.000",
    unitPriceGross: "7.00",
  });
  const { host } = picker(
    [{ ...ham, name: "Juice", quantity: "250", unitName: juice.unitName }],
    true,
    new Map([[4, 1]]),
    {
      ...cash("7.00", "0.00"),
      total: "7.00",
      itemsBill: {
        lines: [juice],
        setMenus: { dishes: [], setMenus: [], copies: [], recorded: {}, exact: true },
        discounts: [],
      },
    },
  );
  applyTokens(host);
  host.style.width = "390px";
  const bill = host.querySelector("till-set-menu-bill-view")!;
  await bill.updateComplete;
  const quantity = bill.shadowRoot!.querySelector("[data-bill-dish] .name")!;
  expect(quantity.textContent).toBe("Juice\u00a0250\u00a0ml");
  const measure = document.createRange();
  measure.selectNodeContents(quantity);
  const lines = [...measure.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
  expect(new Set(lines.map((rect) => rect.top)).size).toBe(1);
});

it("lines up counted and measured dish names in Items", async () => {
  const styles = document.createElement("style");
  styles.textContent = itemsPayStyles.cssText;
  document.head.append(styles);
  onTestFinished(() => styles.remove());
  const { row } = picker([
    { ...ham, lineNo: 1, lineId: "burger", name: "Burger", quantity: "2", unitTotal: "3.50" },
    { ...ham, name: "Juice", quantity: "250", unitName: { en: "ml" } },
  ]);
  const burger = row(1);
  const juice = row(4);
  const field = burger.closest("fieldset")!;
  applyTokens(field);
  field.style.inlineSize = "390px";
  await Promise.all([burger.updateComplete, juice.updateComplete]);
  const left = (row: HTMLElement) =>
    row.shadowRoot!.querySelector("#dish-label")!.getBoundingClientRect().left;
  expect(left(burger)).toBeCloseTo(left(juice), 1);
});

it("A1913: gives a set-menu dish only its own options as its grey line, not its menu's name", async () => {
  const menu = { lineId: "menu-1", name: "Daily menu", total: "20.00", quantity: "1" };
  const { row } = picker([
    {
      ...ham,
      lineNo: 6,
      lineId: "line-6",
      name: "Wine",
      description: ["Red", "Ice"],
      setMenu: menu,
    },
    { ...ham, lineNo: 7, lineId: "line-7", name: "Cake", setMenu: menu },
    { ...ham, description: ["Sliced"] },
  ]);
  const wine = row(6);
  await wine.updateComplete;
  expect(wine.description).toBe("");
  const parts = [...wine.querySelectorAll('[slot="details"] > .dot-part')];
  expect(parts.map((part) => part.textContent)).toEqual(["Red ·", "Ice"]);
  expect(wine.querySelector('[slot="details"]')!.textContent).toBe("Red · Ice");
  expect(row(7).querySelector('[slot="details"]')).toBeNull();
  expect(row(7).description).toBe("");
  expect(row(4).description).toBe("");
  expect(row(4).querySelector('[slot="details"]')!.textContent).toBe("Sliced");
});

it("A1913: draws a set menu and its dishes without a count of one, and a supplement as +, as frame sm-ab 3 does", async () => {
  const menu = { lineId: "menu-1", name: "Daily menu", total: "20.00", quantity: "1" };
  const { host, row } = picker([
    {
      ...ham,
      lineNo: 6,
      lineId: "line-6",
      name: "Soup",
      quantity: "1",
      total: "0.00",
      setMenu: menu,
    },
    {
      ...ham,
      lineNo: 7,
      lineId: "line-7",
      name: "Wine",
      quantity: "1",
      total: "1.50",
      setMenu: menu,
    },
    {
      ...ham,
      lineNo: 8,
      lineId: "line-8",
      name: "Bread",
      quantity: "2",
      total: "0.00",
      setMenu: menu,
    },
    { ...ham, lineNo: 1, lineId: "line-1", name: "Croquettes", quantity: "1", total: "40.00" },
  ]);
  const menuRow = host.querySelector<HTMLElementTagNameMap["wt-dish-pick-row"]>(
    "wt-dish-pick-row[data-set-menu]",
  )!;
  expect([menuRow.quantity, menuRow.amount]).toEqual(["", money("20.00")]);
  expect([row(6).quantity, row(6).amount]).toEqual(["", ""]);
  expect([row(7).quantity, row(7).amount]).toEqual(["", "+" + money("1.50")]);
  expect(row(8).label).toBe("Bread\u00a0×\u00a02");
  expect([row(1).quantity, row(1).amount]).toEqual(["", money("40.00")]);
});

it("A1913: groups a set menu's dishes under its bold name, a step in on the page's grey", async () => {
  const styles = document.createElement("style");
  styles.textContent = itemsPayStyles.cssText;
  document.head.append(styles);
  onTestFinished(() => styles.remove());
  const menu = { lineId: "menu-1", name: "Daily menu", total: "20.00", quantity: "1" };
  const dish = { ...ham, quantity: "1", total: "0.00", setMenu: menu };
  const { host, row } = picker(
    [
      { ...dish, lineNo: 6, lineId: "line-6", name: "Soup" },
      { ...dish, lineNo: 7, lineId: "line-7", name: "Wine", total: "1.50" },
      { ...dish, lineNo: 8, lineId: "line-8", name: "Bread", quantity: "2", unitTotal: "0.50" },
      { ...ham, lineNo: 1, lineId: "line-1", name: "Beer", quantity: "12", total: "36.00" },
    ],
    false,
    new Map([
      [7, 1],
      [8, 1],
    ]),
  );
  const menuRow = host.querySelector<HTMLElementTagNameMap["wt-dish-pick-row"]>(
    "wt-dish-pick-row[data-set-menu]",
  )!;
  const field = menuRow.closest("fieldset")!;
  applyTokens(field);
  field.style.inlineSize = "390px";
  const probe = document.createElement("div");
  probe.style.cssText =
    "inline-size: calc(var(--wt-space-5) - var(--wt-space-1) / 2); background: var(--wt-color-bg); font-weight: var(--wt-font-weight-bold)";
  field.append(probe);
  const rows = [menuRow, row(6), row(7), row(8), row(1)];
  await Promise.all(rows.map((row) => row.updateComplete));
  expect(rows.map((shown) => shown.hasAttribute("data-set-menu-dish"))).toEqual([
    false,
    true,
    true,
    true,
    false,
  ]);
  const box = (row: HTMLElement, selector: string) =>
    row.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
  const step = probe.getBoundingClientRect().width;
  expect(step).toBeGreaterThan(0);
  expect(box(menuRow, "#dish-label").left).toBeCloseTo(box(row(1), "#dish-label").left, 1);
  for (const dish of [row(6), row(7), row(8)]) {
    expect(box(dish, "#dish-label").left).toBeCloseTo(box(row(1), "#dish-label").left + step, 1);
    expect(box(dish, '[part="mark"]').left).toBeCloseTo(box(row(1), '[part="mark"]').left, 1);
  }
  const background = (row: HTMLElement) =>
    getComputedStyle(row.shadowRoot!.querySelector(".row")!).backgroundColor;
  const grey = getComputedStyle(probe).backgroundColor;
  const white = background(row(1));
  expect(white).not.toBe(grey);
  expect(background(menuRow)).toBe(white);
  expect(background(row(6))).toBe(grey);
  const ticked = background(row(7));
  expect([white, grey]).not.toContain(ticked);
  expect(row(8).indeterminate).toBe(true);
  expect(background(row(8))).toBe(grey);
  const mark = getComputedStyle(row(8).shadowRoot!.querySelector('[part="mark"]')!);
  expect(mark.borderColor).toBe(
    getComputedStyle(row(7).shadowRoot!.querySelector('[part="mark"]')!).borderColor,
  );
  const weight = (row: HTMLElement) =>
    getComputedStyle(row.shadowRoot!.querySelector("#dish-label")!).fontWeight;
  expect(weight(menuRow)).toBe(getComputedStyle(probe).fontWeight);
  expect(weight(row(6))).not.toBe(weight(menuRow));
});

it("A1913: a list of only set menus with no count draws no empty count column", async () => {
  const menu = { lineId: "menu-1", name: "Daily menu", total: "20.00", quantity: "1" };
  const { host, row } = picker([
    { ...ham, lineNo: 6, lineId: "line-6", name: "Soup", quantity: "1", setMenu: menu },
  ]);
  const menuRow = host.querySelector<HTMLElementTagNameMap["wt-dish-pick-row"]>(
    "wt-dish-pick-row[data-set-menu]",
  )!;
  await Promise.all([menuRow.updateComplete, row(6).updateComplete]);
  for (const shown of [menuRow, row(6)]) {
    expect(shown.keepQuantityColumn).toBe(false);
    expect(shown.shadowRoot!.querySelector<HTMLElement>("#dish-quantity")!.hidden).toBe(true);
  }
});

it("A1913: keeps the count on a set menu folded above one", async () => {
  const menu = { lineId: "menu-1", name: "Daily menu", total: "40.00", quantity: "2" };
  const { host } = picker([
    {
      ...ham,
      lineNo: 6,
      lineId: "line-6",
      name: "Soup",
      quantity: "2",
      total: "0.00",
      setMenu: menu,
    },
  ]);
  const menuRow = host.querySelector<HTMLElementTagNameMap["wt-dish-pick-row"]>(
    "wt-dish-pick-row[data-set-menu]",
  )!;
  expect(menuRow.label).toBe("Daily menu\u00a0×\u00a02");
});

it("draws an ordinary dish's options as parts that each end in their dot, in the picker and its review", async () => {
  const steak = {
    ...ham,
    lineNo: 8,
    lineId: "line-8",
    name: "Steak",
    description: ["Green pepper sauce", "Baker's potatoes", "Fried green peppers"],
  };
  for (const review of [false, true]) {
    const { row } = picker([steak, ham], review, new Map([[8, 1]]));
    const dish = row(8);
    await dish.updateComplete;
    expect(dish.description).toBe("");
    const parts = [...dish.querySelectorAll('[slot="details"] > .dot-part')];
    expect(parts.map((part) => part.textContent)).toEqual([
      "Green pepper sauce ·",
      "Baker's potatoes ·",
      "Fried green peppers",
    ]);
  }
  const { row } = picker([steak, ham]);
  expect(row(4).querySelector('[slot="details"]')).toBeNull();
});

const croquette = (lineNo: number, owed?: string): PayLine => ({
  lineNo,
  lineId: `line-${lineNo}`,
  name: "Croquettes",
  quantity: "1",
  total: "3.33",
  unitTotal: null,
  ...(owed === undefined ? {} : { owed }),
});

it("A1762: shows a free portion as Free and not to tick, and the other at what is left on it", async () => {
  for (const locale of ["en", "es"] as const) {
    setLocale(locale);
    try {
      const { row, choice } = picker([croquette(1, "0.00"), croquette(2, "3.00"), croquette(3)]);
      const free = row(1);
      await free.updateComplete;
      expect(free.amount).toBe(t("comp.free"));
      expect(free.displayOnly).toBe(true);
      expect(free.shadowRoot!.querySelector("input")).toBeNull();
      expect(row(2).amount).toBe(money("3.00"));
      expect(row(3).amount).toBe(money("3.33"));
      await row(2).updateComplete;
      await userEvent.click(row(2).shadowRoot!.querySelector("input")!);
      expect(choice()).toEqual({ kind: "items", picks: [{ lineNo: 2, lineId: "line-2" }] });
    } finally {
      setLocale("en");
    }
  }
});

it("A1762: shows a dish paid a unit at a time at what is left on it, and no guessed share of a part pick", async () => {
  const wine: PayLine = {
    lineNo: 7,
    lineId: "line-7",
    name: "Wine",
    quantity: "2",
    total: "12.00",
    unitTotal: "6.00",
    owed: "10.53",
  };
  const { row } = picker([wine, ham]);
  const dish = row(7);
  await dish.updateComplete;
  expect(dish.amount).toBe(money("10.53"));
  await userEvent.click(dish.shadowRoot!.querySelector("input")!);
  await dish.updateComplete;
  expect(dish.portionAmount).toBe(money("10.53"));
  quantityButton(dish.querySelector("wt-stepper")!, -1).click();
  await dish.updateComplete;
  expect(dish.indeterminate).toBe(true);
  expect(dish.portionAmount).toBe("");
  expect(dish.amount).toBe(money("10.53"));
});

it("A1762: a refreshed bill drops a pick on a row now free and keeps the picks still to pay", () => {
  const before = [croquette(1), croquette(2), croquette(3)];
  const after = [croquette(1, "0.00"), croquette(2, "3.00"), croquette(3)];
  const held = new Map([
    [1, 1],
    [2, 1],
    [3, 1],
  ]);
  expect([...reconcileItemPicks(before, after, held)]).toEqual([
    [2, 1],
    [3, 1],
  ]);
});

it("A1762: ticking every row still to pay beside a free one pays the whole bill", async () => {
  const halfFree = picker([croquette(1, "0.00"), croquette(2)]);
  await halfFree.row(2).updateComplete;
  await userEvent.click(halfFree.row(2).shadowRoot!.querySelector("input")!);
  expect(halfFree.choice()).toEqual({ kind: "whole" });

  const twoPaying = picker([croquette(3), croquette(4)]);
  await twoPaying.row(4).updateComplete;
  await userEvent.click(twoPaying.row(4).shadowRoot!.querySelector("input")!);
  expect(twoPaying.choice()).toEqual({ kind: "items", picks: [{ lineNo: 4, lineId: "line-4" }] });

  expect(itemsChoiceOf([croquette(5, "0.00")], new Map())).toEqual({ kind: "items", picks: [] });
});

function review(lines: PayLine[], picks: Map<number, number>) {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => host.remove());
  render(
    itemsField({ lines, picks, busy: false, wholeFirst: true, review: true, change: () => {} }),
    host,
  );
  return [...host.querySelectorAll("wt-dish-pick-row")].map((row) => [row.label, row.amount]);
}

it("A1762: the review of the whole bill lists and counts a free dish as Free; a review of items does not", () => {
  const whole = [croquette(1, "0.00"), croquette(2)];
  const picks = new Map([[2, 1]]);
  expect(review(whole, picks)).toEqual([
    ["Croquettes", t("comp.free")],
    ["Croquettes", money("3.33")],
  ]);
  expect(pickedDishCount(reviewedPicks(whole, picks))).toBe(2);

  const items = [...whole, croquette(3)];
  expect(review(items, picks)).toEqual([["Croquettes", money("3.33")]]);
  expect(pickedDishCount(reviewedPicks(items, picks))).toBe(1);
});

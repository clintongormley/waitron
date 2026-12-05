import { expect, it, onTestFinished } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "lit";
import { setLocale } from "../i18n/t.js";
import { itemsChoiceOf } from "../state/pay-for-items.js";
import type { PayLine } from "./bill-pay-dialog.js";
import { itemsField, itemsPriceBreakdown } from "./items-pay.js";
import { quantityButton } from "./test-helpers.js";

function picker(lines: PayLine[]) {
  const host = document.createElement("div");
  document.body.append(host);
  onTestFinished(() => host.remove());
  let picks = new Map<number, number>();
  const show = () =>
    render(
      itemsField({
        lines,
        picks,
        busy: false,
        wholeFirst: true,
        change: (next) => {
          picks = next;
          show();
        },
      }),
      host,
    );
  show();
  return {
    choice: () => itemsChoiceOf(lines, picks),
    row: (lineNo: number) =>
      host.querySelector<HTMLElementTagNameMap["wt-dish-pick-row"]>(
        `wt-dish-pick-row[data-pay-line="${lineNo}"]`,
      )!,
  };
}

const ham = {
  lineNo: 4,
  lineId: "line-4",
  name: "Ham",
  quantity: "0.35",
  total: "7.00",
  unitTotal: null,
};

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
    expect(dish.quantity).toBe("0,35");
    await userEvent.click(dish.shadowRoot!.querySelector("input")!);
    expect(choice()).toEqual({ kind: "items", picks: [{ lineNo: 4, lineId: "line-4" }] });
    expect(dish.querySelector("wt-stepper")).toBeNull();
  } finally {
    setLocale("en");
  }
});

it.each([
  [
    "one dish from a menu",
    [1],
    "6.00",
    "€0.00 on Bill 1 as part of Daily menu. On its own it costs €6.00.",
  ],
  ["a whole menu and Water", [1, 2, 5], "16.00", "Daily menu €14.00 + dishes and extras €2.00"],
  [
    "two whole menus",
    [1, 2, 3, 4],
    "28.00",
    "Daily menu €14.00 + Daily menu €14.00 + dishes and extras €0.00",
  ],
  [
    "one whole menu and one dish of another",
    [1, 2, 3],
    "20.00",
    "€14.00 on the original bill. The box priced these dishes again on their own bill.",
  ],
] as const)("explains the price for %s", (_, chosen, quote, explanation) => {
  const first = { name: "Daily menu", total: "14.00", dishCount: 2 };
  const second = { ...first };
  const lines: PayLine[] = [first, first, second, second, undefined].map((setMenu, index) => ({
    lineNo: index + 1,
    lineId: `line-${index + 1}`,
    name: ["Soup", "Hake", "Soup", "Hake", "Water"][index]!,
    quantity: "1",
    total: setMenu === undefined ? "2.00" : "0.00",
    unitTotal: null,
    setMenu,
  }));
  const picks = new Map<number, number>(chosen.map((lineNo) => [lineNo, 1]));
  expect(
    itemsPriceBreakdown(
      lines.filter(({ lineNo }) => picks.has(lineNo)),
      picks,
      quote,
      "Bill 1",
    ),
  ).toBe(explanation);
});

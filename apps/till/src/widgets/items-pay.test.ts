import { expect, it, onTestFinished } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "lit";
import { setLocale } from "../i18n/t.js";
import { itemsChoiceOf } from "../state/pay-for-items.js";
import type { PayLine } from "./bill-pay-dialog.js";
import { itemsField } from "./items-pay.js";
import { quantityButton } from "./test-helpers.js";

function picker(lines: PayLine[], review = false, picked = new Map<number, number>()) {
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

it("starts a set-menu dish's one grey line with its menu's name, joined like Move dishes", async () => {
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
  expect(parts.map((part) => part.textContent)).toEqual(["Daily menu ·", "Red ·", "Ice"]);
  expect(wine.querySelector('[slot="details"]')!.textContent).toBe("Daily menu · Red · Ice");
  expect(row(7).querySelector('[slot="details"]')!.textContent).toBe("Daily menu");
  expect(row(7).description).toBe("");
  expect(row(4).description).toBe("");
  expect(row(4).querySelector('[slot="details"]')!.textContent).toBe("Sliced");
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

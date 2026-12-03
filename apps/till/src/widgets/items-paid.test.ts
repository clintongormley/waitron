import { html, nothing, render } from "lit";
import { expect, it, onTestFinished } from "vitest";
import { billOf, line, money } from "../../test/bill-pay-app.js";
import { itemsPaid } from "./items-paid.js";

it("groups only matching portions in the dishes left, with their combined price", () => {
  const host = document.createElement("div");
  onTestFinished(() => {
    render(nothing, host);
  });
  const dish = line({ name: "Lunch", unitPriceGross: "0.10", unitPrecision: 0, portion: true });
  const result = itemsPaid(
    {
      amount: "5.00",
      dishes: [],
      tip: "0.00",
      source: billOf(),
      remaining: {
        due: "0.30",
        lines: [
          { ...dish, lineNo: 1, id: "dish-1" },
          { ...dish, lineNo: 2, id: "dish-2" },
          { ...dish, lineNo: 3, id: "dish-3", note: "No sauce" },
        ],
      },
    },
    "Bill 2",
  );
  render(html`${result.content}`, host);
  const rows = [...host.querySelectorAll("wt-dish-pick-row")];
  expect(rows.map(({ label, quantity, amount }) => [label, quantity, amount])).toEqual([
    ["Lunch", "2", money("0.20")],
    ["Lunch", "1", money("0.10")],
  ]);
});

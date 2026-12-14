import { html, nothing, render } from "lit";
import { expect, it, onTestFinished, vi } from "vitest";
import { billOf, line, money } from "../../test/bill-pay-app.js";
import { counterItemsPaid, itemsPaid } from "./items-paid.js";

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
  expect(host.querySelector("[data-items-paid-bill] p")?.textContent?.trim()).toBe("2 Lunch");
  const rows = [...host.querySelectorAll("wt-dish-pick-row")];
  expect(rows.map(({ label, quantity, amount }) => [label, quantity, amount])).toEqual([
    ["Lunch", "2", money("0.20")],
    ["Lunch", "1", money("0.10")],
  ]);
});

it("shows the saved measure and per-dish extra on a remaining dish", () => {
  const host = document.createElement("div");
  onTestFinished(() => {
    render(nothing, host);
  });
  const result = itemsPaid(
    {
      amount: "5.00",
      dishes: [{ name: "Soup", quantity: "1", lineNo: 1 }],
      tip: "0.00",
      source: billOf(),
      remaining: {
        due: "5.00",
        lines: [
          line({
            lineNo: 2,
            name: "Juice",
            quantity: "250.000",
            priceQuantity: "250.000",
            unitName: { en: "ml" },
            unitPriceGross: "2.00",
          }),
          line({ lineNo: 3, name: "Burger", quantity: "2.000" }),
          line({
            lineNo: 4,
            parentLineNo: 3,
            name: "Water",
            quantity: "0.500",
            priceQuantity: "0.500",
            unitName: { en: "kg" },
          }),
        ],
      },
    },
    "Bill 2",
  );
  render(result.content, host);
  const [juice, burger] = host.querySelectorAll("wt-dish-pick-row");
  expect(juice!.quantity).toBe("250 ml");
  expect(burger!.description).toBe("0.25 kg Water");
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

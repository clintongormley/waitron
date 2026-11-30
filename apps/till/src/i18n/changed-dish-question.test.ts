import { afterEach, describe, expect, it, vi } from "vitest";
import { ChangedDishQuestion, type ChangedDish } from "../state/changed-dish-question.js";
import { setLocale } from "./t.js";

// The changed-dish question's Spanish: the English twin is state/changed-dish-question.test.ts.

afterEach(() => setLocale("en"));

const burger: ChangedDish = {
  discountId: "d-burger",
  amount: "2.00",
  from: { name: "Burger", variantName: null },
  to: { name: "Burger", variantName: "Large" },
};
const soup: ChangedDish = {
  discountId: "d-soup",
  amount: "3.00",
  from: { name: "Soup", variantName: null },
  to: { name: "Soup", variantName: null },
};
const refusal = (...discounts: ChangedDish[]) => ({
  code: "adjustment.amount_on_changed_dish",
  workingOrderId: "wo-1",
  discounts,
});

function askingQuestion() {
  const host = Object.assign(new EventTarget(), {
    addController: vi.fn(),
    removeController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
  });
  return new ChangedDishQuestion(host);
}

describe("the question about an amount off a dish whose price changed, in Spanish", () => {
  it("asks in Spanish", () => {
    setLocale("es");
    const question = askingQuestion();
    question.ask(refusal(burger, soup), {
      request: "change",
      resend: vi.fn(),
      current: () => true,
      held: () => [],
    });

    const view = question.view!;
    expect(view.heading).toBe("No se ha cambiado: revisa 2 descuentos");
    expect(view.items.map((item) => item.sentence)).toEqual([
      "Burger tenía un descuento de 2,00 €. Ahora es Burger (Large): ¿mantienes el descuento de 2,00 €, lo cambias o lo quitas?",
      "Ha cambiado el precio de Soup. Tiene un descuento de 3,00 €: ¿lo mantienes, lo cambias o lo quitas?",
    ]);
  });
});

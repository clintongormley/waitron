import { afterEach, describe, expect, it, vi } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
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

  const smallTreat: PendingDiscountView = {
    id: "d-half",
    target: { kind: "bill" },
    action: "discount_percent",
    percentBp: 5000,
    amount: null,
    takes: "7.00",
    holds: "yes",
    origin: "given",
    reasonName: "Small treat",
  };
  it.each([
    [
      "a reason's limit",
      { discounts: [{ discountId: "d-half", reasonId: "r-small", takes: "7.00", over: "1.00" }] },
      "Si lo quitas o lo cambias, los descuentos «Small treat» suman 7,00\u00a0€, 1,00\u00a0€ más de su límite. Pide a alguien que pueda aprobarlo, mantenlo para seguir o vuelve atrás.",
    ],
    [
      "the bill's limit",
      { billLimit: "6.00" },
      "Si lo quitas o lo cambias, los descuentos de la cuenta pasan de su límite de 6,00\u00a0€. Pide a alguien que pueda aprobarlo, mantenlo para seguir o vuelve atrás.",
    ],
    [
      "a limit it does not name",
      {},
      "Si lo quitas o lo cambias, los descuentos de la cuenta pasan de su límite. Pide a alguien que pueda aprobarlo, mantenlo para seguir o vuelve atrás.",
    ],
  ] as const)("says in Spanish that the answer takes discounts past %s", (_, past, words) => {
    setLocale("es");
    const host = Object.assign(new EventTarget(), {
      addController: vi.fn(),
      removeController: vi.fn(),
      requestUpdate: vi.fn(),
      updateComplete: Promise.resolve(true),
    });
    const question = new ChangedDishQuestion(host);
    const request = {
      request: "save" as const,
      resend: vi.fn(() => question.take()),
      current: () => true,
      held: () => [smallTreat],
    };
    const fire = (type: string, detail?: unknown) =>
      host.dispatchEvent(new CustomEvent(type, { detail }));
    question.ask(refusal(burger), request);
    fire("changed-dish-choose", { discountId: "d-burger", choice: "remove" });
    fire("changed-dish-confirm");

    expect(
      question.ask({ code: "adjustment.approval_required", approval: "limit", ...past }, request),
    ).toBe(true);
    expect(question.view!.refusal).toBe(words);
  });
});

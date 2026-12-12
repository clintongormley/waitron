import { afterEach, describe, expect, it } from "vitest";
import { checkWords, checkWording, type NoLongerApplies } from "../state/discount-check-words.js";
import { setLocale } from "./t.js";

// The Check the discount sheet's Spanish, as whole sentences: the English twin is
// state/discount-check-words.test.ts.

afterEach(() => setLocale("en"));

/** Intl writes a no-break space between a number and its % or €. */
const plain = (text: string) => text.replace(/\u00a0/g, " ");

const half: NoLongerApplies = {
  discountId: "d-50",
  why: "set_menu_gone",
  on: { kind: "set_menu", targetName: "Menú del día" },
  action: "discount_percent",
  percentBp: 5000,
  amount: null,
};

const KINDS = ["bill", "dish", "extra", "set_menu"] as const;
const ACTIONS = ["comp", "discount_percent", "discount_amount"] as const;
const named = { bill: null, dish: "Burger", extra: "Cheese", set_menu: "Menú del día" };
const askedOf = (
  why: NoLongerApplies["why"],
  kind: (typeof KINDS)[number],
  action: (typeof ACTIONS)[number],
): NoLongerApplies => ({
  discountId: "d",
  why,
  on: { kind, targetName: named[kind] },
  action,
  percentBp: action === "discount_percent" ? 1000 : null,
  amount: action === "discount_amount" ? "2.00" : null,
});

describe("checkWords: every reason, target and kind of discount, in Spanish", () => {
  const expected: Record<string, string> = {
    "set_menu_gone bill comp": "La cuenta gratis ya no se aplica: su menú ya no está en la cuenta.",
    "set_menu_gone bill discount_percent":
      "El descuento del 10 % en la cuenta ya no se aplica: su menú ya no está en la cuenta.",
    "set_menu_gone bill discount_amount":
      "El descuento de 2,00 € en la cuenta ya no se aplica: su menú ya no está en la cuenta.",
    "set_menu_gone dish comp": "Burger gratis ya no se aplica: su menú ya no está en la cuenta.",
    "set_menu_gone dish discount_percent":
      "El descuento del 10 % en Burger ya no se aplica: su menú ya no está en la cuenta.",
    "set_menu_gone dish discount_amount":
      "El descuento de 2,00 € en Burger ya no se aplica: su menú ya no está en la cuenta.",
    "set_menu_gone extra comp": "Cheese gratis ya no se aplica: su menú ya no está en la cuenta.",
    "set_menu_gone extra discount_percent":
      "El descuento del 10 % en Cheese ya no se aplica: su menú ya no está en la cuenta.",
    "set_menu_gone extra discount_amount":
      "El descuento de 2,00 € en Cheese ya no se aplica: su menú ya no está en la cuenta.",
    "set_menu_gone set_menu comp":
      "Menú del día gratis ya no se aplica: ese menú ya no está en la cuenta.",
    "set_menu_gone set_menu discount_percent":
      "El descuento del 10 % en Menú del día ya no se aplica: ese menú ya no está en la cuenta.",
    "set_menu_gone set_menu discount_amount":
      "El descuento de 2,00 € en Menú del día ya no se aplica: ese menú ya no está en la cuenta.",
    "cut_down bill comp": "La cuenta gratis es más de lo que cuestan sus platos (1,50 €).",
    "cut_down bill discount_percent":
      "El descuento del 10 % en la cuenta es más de lo que cuestan sus platos (1,50 €).",
    "cut_down bill discount_amount":
      "El descuento de 2,00 € en la cuenta es más de lo que cuestan sus platos (1,50 €).",
    "cut_down dish comp": "Burger gratis es más de lo que cuesta el plato (1,50 €).",
    "cut_down dish discount_percent":
      "El descuento del 10 % en Burger es más de lo que cuesta el plato (1,50 €).",
    "cut_down dish discount_amount":
      "El descuento de 2,00 € en Burger es más de lo que cuesta el plato (1,50 €).",
    "cut_down extra comp": "Cheese gratis es más de lo que cuesta el extra (1,50 €).",
    "cut_down extra discount_percent":
      "El descuento del 10 % en Cheese es más de lo que cuesta el extra (1,50 €).",
    "cut_down extra discount_amount":
      "El descuento de 2,00 € en Cheese es más de lo que cuesta el extra (1,50 €).",
    "cut_down set_menu comp": "Menú del día gratis es más de lo que cuesta el menú (1,50 €).",
    "cut_down set_menu discount_percent":
      "El descuento del 10 % en Menú del día es más de lo que cuesta el menú (1,50 €).",
    "cut_down set_menu discount_amount":
      "El descuento de 2,00 € en Menú del día es más de lo que cuesta el menú (1,50 €).",
  };
  for (const why of ["set_menu_gone", "cut_down"] as const)
    for (const kind of KINDS)
      for (const action of ACTIONS)
        it(`${why} on ${kind} for ${action}`, () => {
          setLocale("es");
          expect(plain(checkWords(askedOf(why, kind, action), "1.50", null).sentence)).toBe(
            expected[`${why} ${kind} ${action}`],
          );
        });

  it("names a target the refusal does not name by what it is", () => {
    setLocale("es");
    const unnamed = (kind: (typeof KINDS)[number], action: (typeof ACTIONS)[number]) =>
      checkWords(
        { ...askedOf("cut_down", kind, action), on: { kind, targetName: null } },
        null,
        null,
      );
    expect(unnamed("dish", "comp").sentence).toBe(
      "El plato gratis es más de lo que cuesta el plato.",
    );
    expect(unnamed("dish", "comp").label).toBe("Gratis");
    expect(unnamed("dish", "comp").removeName).toBe("Quitarlo: el plato gratis");
    expect(unnamed("dish", "comp").removed).toBe("Quitado: el plato gratis");
    expect(unnamed("extra", "comp").sentence).toBe(
      "El extra gratis es más de lo que cuesta el extra.",
    );
    expect(unnamed("set_menu", "comp").sentence).toBe(
      "El menú gratis es más de lo que cuesta el menú.",
    );
    expect(plain(unnamed("dish", "discount_percent").sentence)).toBe(
      "El descuento del 10 % en el plato es más de lo que cuesta el plato.",
    );
    expect(plain(unnamed("dish", "discount_amount").sentence)).toBe(
      "El descuento de 2,00 € en el plato es más de lo que cuesta el plato.",
    );
  });

  it("names the buttons and the bar after a Remove", () => {
    setLocale("es");
    const words = checkWords(half, null, null);
    expect(plain(words.label)).toBe("50 % · Menú del día");
    expect(plain(words.removeName)).toBe("Quitarlo: el descuento del 50 % en Menú del día");
    expect(plain(words.replaceName)).toBe(
      "Dar otro descuento en lugar de este: el descuento del 50 % en Menú del día",
    );
    expect(plain(words.removed)).toBe("Quitado: descuento del 50 % en Menú del día");
  });

  it("names the buttons and the bar after a Remove for a Free with no held amount", () => {
    setLocale("es");
    const words = checkWords(askedOf("set_menu_gone", "dish", "comp"), null, null);
    expect(words.label).toBe("Gratis · Burger");
    expect(words.removeName).toBe("Quitarlo: Burger gratis");
    expect(words.replaceName).toBe("Dar otro descuento en lugar de este: Burger gratis");
    expect(words.removed).toBe("Quitado: Burger gratis");
  });

  it("names a Free the bill held shows taking an amount as that amount off", () => {
    setLocale("es");
    const words = checkWords(askedOf("set_menu_gone", "dish", "comp"), null, "14.50");
    expect(plain(words.sentence)).toBe(
      "El descuento de 14,50 € en Burger ya no se aplica: su menú ya no está en la cuenta.",
    );
    expect(words.label).toBe("Gratis · Burger");
    expect(plain(words.removeName)).toBe("Quitarlo: el descuento de 14,50 € en Burger");
    expect(plain(words.replaceName)).toBe(
      "Dar otro descuento en lugar de este: el descuento de 14,50 € en Burger",
    );
    expect(plain(words.removed)).toBe("Quitado: descuento de 14,50 € en Burger");
  });

  it("names a Free the bill held shows taking nothing as gratis, never 0,00 €", () => {
    setLocale("es");
    const words = checkWords(askedOf("set_menu_gone", "dish", "comp"), null, "0.00");
    expect(words.sentence).toBe("Burger gratis ya no se aplica: su menú ya no está en la cuenta.");
    expect(words.removeName).toBe("Quitarlo: Burger gratis");
    expect(words.replaceName).toBe("Dar otro descuento en lugar de este: Burger gratis");
    expect(words.removed).toBe("Quitado: Burger gratis");
  });
});

it.each([
  ["ca-ES", "aquest menú ja no és al compte"],
  ["ca-ES-valencia", "este menú ja no està en el compte"],
])("describes a percentage and an amount for a named menu in %s", (locale, reason) => {
  setLocale(locale);
  const words = checkWords({ ...half, percentBp: 1100 }, null, null);
  expect(plain(words.sentence)).toBe(
    `El descompte en Menú del día (11 %) ja no s’aplica: ${reason}.`,
  );
  const amount = checkWords(
    { ...half, action: "discount_amount", percentBp: null, amount: "11.00" },
    null,
    null,
  );
  expect(plain(amount.sentence)).toBe(
    `El descompte en Menú del día (11,00 €) ja no s’aplica: ${reason}.`,
  );
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "names an unnamed free dish even after removal in %s",
  (locale) => {
    setLocale(locale);
    const free = {
      ...askedOf("cut_down", "dish", "comp"),
      on: { kind: "dish", targetName: null },
    } as const;
    const words = checkWords(free, "1.50", null);
    expect(plain(words.sentence)).toBe("El plat de franc supera el preu del plat (1,50 €).");
    expect(words.removed).toBe("S’ha tret: el plat de franc");
  },
);

describe("checkWording in Spanish", () => {
  it("says what was not done and where Back goes", () => {
    setLocale("es-ES");
    expect(checkWording("move").heading(1)).toBe("No se ha podido mover debido a un descuento");
    expect(checkWording("move").heading(2)).toBe("No se ha podido mover debido a 2 descuentos");
    expect(checkWording("move").back).toBe("Volver a Mover platos");
    expect(checkWording("cancel").heading(1)).toBe(
      "No se ha podido cancelar debido a un descuento",
    );
    expect(checkWording("give").heading(1)).toBe("Otro descuento ha impedido aplicar el nuevo");
    expect(checkWording("give").heading(2)).toBe("2 descuentos han impedido aplicar el nuevo");
    expect(checkWording("give").back).toBe("Volver a la cuenta");
    expect(checkWording("change").heading(1)).toBe("No se ha podido cambiar debido a un descuento");
    expect(checkWording("change").heading(2)).toBe("No se ha podido cambiar debido a 2 descuentos");
  });
});

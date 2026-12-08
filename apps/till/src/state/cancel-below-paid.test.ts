import { afterEach, describe, expect, it } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import { setLocale } from "../i18n/t.js";
import {
  cancelBelowPaidView,
  listedDiscountsOf,
  paidOn,
  type ListedDiscount,
} from "./cancel-below-paid.js";

afterEach(() => setLocale("en"));

/** Intl writes a no-break space between a number and its % or €. */
const plain = (text: string) => text.replace(/\u00a0/g, " ");

const fiveOff: ListedDiscount = {
  discountId: "d-5",
  on: { kind: "bill", targetName: null },
  action: "discount_amount",
  percentBp: null,
  amount: "5.00",
};
const tenPercent: ListedDiscount = {
  discountId: "d-10",
  on: { kind: "bill", targetName: null },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
};
const freeBurger: ListedDiscount = {
  discountId: "d-free",
  on: { kind: "dish", targetName: "Burger" },
  action: "comp",
  percentBp: null,
  amount: null,
};
const held = (...ids: string[]) => ids.map((id) => ({ id }) as unknown as PendingDiscountView);

describe("listedDiscountsOf", () => {
  it("reads the discounts a bill.received_exceeds_total refusal lists", () => {
    expect(
      listedDiscountsOf({
        code: "bill.received_exceeds_total",
        excess: "2.00",
        discounts: [fiveOff],
      }),
    ).toEqual([fiveOff]);
  });

  it.each([
    ["no list", { code: "bill.received_exceeds_total", excess: "2.00" }],
    ["an empty list", { code: "bill.received_exceeds_total", discounts: [] }],
    [
      "a list of nothing it can read",
      { code: "bill.received_exceeds_total", discounts: [7, null] },
    ],
    ["another code", { code: "adjustment.no_longer_applies", discounts: [fiveOff] }],
    ["no refusal", undefined],
  ])("is null for %s", (_case, error) => {
    expect(listedDiscountsOf(error)).toBeNull();
  });
});

describe("paidOn", () => {
  it("is the total less what is still owed", () => {
    expect(paidOn({ total: "15.00", outstanding: "10.00" })).toBe("5.00");
  });

  it.each([
    ["nothing paid", { total: "15.00", outstanding: "15.00" }],
    ["no bill", undefined],
  ])("is null for %s", (_case, bill) => {
    expect(paidOn(bill)).toBeNull();
  });
});

describe("cancelBelowPaidView: dt-e 1's words", () => {
  it("states the problem with what was paid and offers Remove the €5.00 off", () => {
    const view = cancelBelowPaidView([fiveOff], held("d-5"), "5.00", null)!;

    expect(view.sentence).toBe("Cancelling this leaves the bill below the €5.00 already paid.");
    expect(view.removals).toEqual([
      {
        discountId: "d-5",
        label: "Remove the €5.00 off",
        name: "Remove the €5.00 off the bill",
        removed: "€5.00 off the bill removed",
      },
    ]);
    expect(view.removing).toBeNull();
  });

  it("without a figure for what was paid, says so without one", () => {
    expect(cancelBelowPaidView([fiveOff], held("d-5"), null, null)!.sentence).toBe(
      "Cancelling this leaves the bill below what has already been paid.",
    );
  });

  it("one Remove per listed discount still held, each named by its discount; a comp taking nothing shows its whole name", () => {
    const view = cancelBelowPaidView(
      [fiveOff, tenPercent, freeBurger],
      [...held("d-10"), { id: "d-free", takes: "0.00" } as unknown as PendingDiscountView],
      "5.00",
      "d-10",
    )!;

    expect(view.removals.map(({ label, name }) => [label, name])).toEqual([
      ["Remove the 10% off", "Remove the 10% off the bill"],
      ["Remove Free on the Burger", "Remove Free on the Burger"],
    ]);
    expect(view.removing).toBe("d-10");
  });

  it("names a comp by what the bill holds it taking off, as a discount of that amount, in English and Spanish", () => {
    const takes = [{ id: "d-free", takes: "7.80" } as unknown as PendingDiscountView];
    const english = cancelBelowPaidView([freeBurger], takes, "5.00", null)!.removals[0]!;
    setLocale("es-ES");
    const spanish = cancelBelowPaidView([freeBurger], takes, "5.00", null)!.removals[0]!;

    expect([english.label, english.name, english.removed]).toEqual([
      "Remove the €7.80 off",
      "Remove the €7.80 off the Burger",
      "€7.80 off the Burger removed",
    ]);
    expect([spanish.label, spanish.name, spanish.removed].map(plain)).toEqual([
      "Quitar el descuento de 7,80 €",
      "Quitar el descuento de 7,80 € en Burger",
      "Quitado: descuento de 7,80 € en Burger",
    ]);
  });

  it("is null once no listed discount is held", () => {
    expect(cancelBelowPaidView([fiveOff], held("d-other"), "5.00", null)).toBeNull();
  });

  it("in Spanish", () => {
    setLocale("es-ES");
    const view = cancelBelowPaidView([fiveOff, tenPercent], held("d-5", "d-10"), "5.00", null)!;

    expect(plain(view.sentence)).toBe(
      "Si cancelas esto, la cuenta queda por debajo de los 5,00 € ya pagados.",
    );
    expect(view.removals.map(({ label, name }) => [plain(label), plain(name)])).toEqual([
      ["Quitar el descuento de 5,00 €", "Quitar el descuento de 5,00 € en la cuenta"],
      ["Quitar el descuento del 10 %", "Quitar el descuento del 10 % en la cuenta"],
    ]);
    expect(plain(cancelBelowPaidView([fiveOff], held("d-5"), null, null)!.sentence)).toBe(
      "Si cancelas esto, la cuenta queda por debajo de lo ya pagado.",
    );
  });
});

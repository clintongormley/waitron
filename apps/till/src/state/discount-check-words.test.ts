import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "../i18n/t.js";
import {
  checkWords,
  discountsOf,
  checkWording,
  type NoLongerApplies,
} from "./discount-check-words.js";

afterEach(() => setLocale("en"));

const half: NoLongerApplies = {
  discountId: "d-50",
  why: "set_menu_gone",
  on: { kind: "set_menu", targetName: "Set lunch" },
  action: "discount_percent",
  percentBp: 5000,
  amount: null,
};
const tenOff: NoLongerApplies = {
  discountId: "d-10",
  why: "cut_down",
  on: { kind: "bill", targetName: null },
  action: "discount_amount",
  percentBp: null,
  amount: "10.00",
};

describe("checkWords: dt-c's owner sentences", () => {
  it("a set menu that has gone, in the owner's words", () => {
    const words = checkWords(half, null, null);
    expect(words.sentence).toBe(
      "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
    );
    expect(words.label).toBe("50% · Set lunch");
    expect(words.removeName).toBe("Remove it: the 50% off the Set lunch");
    expect(words.replaceName).toBe(
      "Give a different discount instead of the 50% off the Set lunch",
    );
    expect(words.removed).toBe("50% off the Set lunch removed");
  });

  it("an amount bigger than its bill, with what the bill's dishes cost in brackets", () => {
    const words = checkWords(tenOff, "7.80", null);
    expect(words.sentence).toBe("The €10.00 off the bill is more than its dishes cost (€7.80).");
    expect(words.label).toBe("Discount €10.00");
    expect(words.removeName).toBe("Remove it: the €10.00 off the bill");
  });

  it("a Free with no held amount, named by the till's word Free", () => {
    const words = checkWords(askedOf("set_menu_gone", "dish", "comp"), null, null);
    expect(words.sentence).toBe(
      "Free on the Burger no longer applies: its set menu is no longer on the bill.",
    );
    expect(words.removeName).toBe("Remove it: Free on the Burger");
    expect(words.removed).toBe("Free on the Burger removed");
  });

  it("a Free the bill held shows taking an amount, named as that amount off", () => {
    const words = checkWords(askedOf("set_menu_gone", "dish", "comp"), null, "14.50");
    expect(words.sentence).toBe(
      "The €14.50 off the Burger no longer applies: its set menu is no longer on the bill.",
    );
    expect(words.label).toBe("Free · Burger");
    expect(words.removeName).toBe("Remove it: the €14.50 off the Burger");
    expect(words.replaceName).toBe(
      "Give a different discount instead of the €14.50 off the Burger",
    );
    expect(words.removed).toBe("€14.50 off the Burger removed");
  });

  it("a Free the bill held shows taking nothing, named Free rather than €0.00 off", () => {
    const words = checkWords(askedOf("set_menu_gone", "dish", "comp"), null, "0.00");
    expect(words.sentence).toBe(
      "Free on the Burger no longer applies: its set menu is no longer on the bill.",
    );
    expect(words.removeName).toBe("Remove it: Free on the Burger");
    expect(words.replaceName).toBe("Give a different discount instead of Free on the Burger");
    expect(words.removed).toBe("Free on the Burger removed");
  });

  it("leaves the bracket out when nothing gives the figure", () => {
    expect(checkWords(tenOff, null, null).sentence).toBe(
      "The €10.00 off the bill is more than its dishes cost.",
    );
  });
});

const KINDS = ["bill", "dish", "extra", "set_menu"] as const;
const ACTIONS = ["comp", "discount_percent", "discount_amount"] as const;
const named = { bill: null, dish: "Burger", extra: "Cheese", set_menu: "Set lunch" };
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

describe("checkWords: every reason, target and kind of discount, in English", () => {
  const expected: Record<string, string> = {
    "set_menu_gone bill comp":
      "Free on the bill no longer applies: its set menu is no longer on the bill.",
    "set_menu_gone bill discount_percent":
      "The 10% off the bill no longer applies: its set menu is no longer on the bill.",
    "set_menu_gone bill discount_amount":
      "The €2.00 off the bill no longer applies: its set menu is no longer on the bill.",
    "set_menu_gone dish comp":
      "Free on the Burger no longer applies: its set menu is no longer on the bill.",
    "set_menu_gone dish discount_percent":
      "The 10% off the Burger no longer applies: its set menu is no longer on the bill.",
    "set_menu_gone dish discount_amount":
      "The €2.00 off the Burger no longer applies: its set menu is no longer on the bill.",
    "set_menu_gone extra comp":
      "Free on the Cheese no longer applies: its set menu is no longer on the bill.",
    "set_menu_gone extra discount_percent":
      "The 10% off the Cheese no longer applies: its set menu is no longer on the bill.",
    "set_menu_gone extra discount_amount":
      "The €2.00 off the Cheese no longer applies: its set menu is no longer on the bill.",
    "set_menu_gone set_menu comp":
      "Free on the Set lunch no longer applies: that set menu is no longer on the bill.",
    "set_menu_gone set_menu discount_percent":
      "The 10% off the Set lunch no longer applies: that set menu is no longer on the bill.",
    "set_menu_gone set_menu discount_amount":
      "The €2.00 off the Set lunch no longer applies: that set menu is no longer on the bill.",
    "cut_down bill comp": "Free on the bill is more than its dishes cost (€1.50).",
    "cut_down bill discount_percent": "The 10% off the bill is more than its dishes cost (€1.50).",
    "cut_down bill discount_amount": "The €2.00 off the bill is more than its dishes cost (€1.50).",
    "cut_down dish comp": "Free on the Burger is more than the dish costs (€1.50).",
    "cut_down dish discount_percent": "The 10% off the Burger is more than the dish costs (€1.50).",
    "cut_down dish discount_amount":
      "The €2.00 off the Burger is more than the dish costs (€1.50).",
    "cut_down extra comp": "Free on the Cheese is more than the extra costs (€1.50).",
    "cut_down extra discount_percent":
      "The 10% off the Cheese is more than the extra costs (€1.50).",
    "cut_down extra discount_amount":
      "The €2.00 off the Cheese is more than the extra costs (€1.50).",
    "cut_down set_menu comp": "Free on the Set lunch is more than the set menu costs (€1.50).",
    "cut_down set_menu discount_percent":
      "The 10% off the Set lunch is more than the set menu costs (€1.50).",
    "cut_down set_menu discount_amount":
      "The €2.00 off the Set lunch is more than the set menu costs (€1.50).",
  };
  for (const why of ["set_menu_gone", "cut_down"] as const)
    for (const kind of KINDS)
      for (const action of ACTIONS)
        it(`${why} on ${kind} for ${action}`, () => {
          expect(checkWords(askedOf(why, kind, action), "1.50", null).sentence).toBe(
            expected[`${why} ${kind} ${action}`],
          );
        });

  it("names a target the refusal does not name by what it is", () => {
    const unnamed = (kind: (typeof KINDS)[number]) =>
      checkWords(
        { ...askedOf("cut_down", kind, "discount_amount"), on: { kind, targetName: null } },
        null,
        null,
      ).sentence;
    expect(unnamed("dish")).toBe("The €2.00 off the dish is more than the dish costs.");
    expect(unnamed("extra")).toBe("The €2.00 off the extra is more than the extra costs.");
    expect(unnamed("set_menu")).toBe("The €2.00 off the set menu is more than the set menu costs.");
  });

  it("labels a free target as Free, and a dish's discount with the dish", () => {
    expect(checkWords(askedOf("cut_down", "bill", "comp"), null, null).label).toBe("Free");
    expect(checkWords(askedOf("cut_down", "dish", "discount_amount"), null, null).label).toBe(
      "Discount €2.00 · Burger",
    );
    expect(checkWords(askedOf("cut_down", "set_menu", "comp"), null, null).label).toBe(
      "Free · Set lunch",
    );
  });
});

describe("checkWording: Pay's heading, and the others first say what was not done", () => {
  it.each([
    ["check", "Check the discount", "Check 2 discounts", "Back to the bill"],
    ["move", "Move blocked by a discount", "Move blocked by 2 discounts", "Back to Move dishes"],
    [
      "cancel",
      "Cancellation blocked by a discount",
      "Cancellation blocked by 3 discounts",
      "Back to the bill",
    ],
    [
      "give",
      "Discount blocked by an existing discount",
      "Discount blocked by 2 existing discounts",
      "Back to the bill",
    ],
    ["change", "Change blocked by a discount", "Change blocked by 2 discounts", "Back to the bill"],
  ] as const)("%s", (request, one, many, back) => {
    const wording = checkWording(request);
    expect(wording.heading(1)).toBe(one);
    expect(wording.heading(request === "cancel" ? 3 : 2)).toBe(many);
    expect(wording.back).toBe(back);
  });
});

describe("discountsOf", () => {
  it("keeps each listed discount that names itself, what it is on and what it does", () => {
    const listed = { ...half, why: undefined };
    delete listed.why;
    expect(
      discountsOf({
        code: "bill.received_exceeds_total",
        discounts: [
          half,
          listed,
          "d-1",
          null,
          { ...half, discountId: 7 },
          { ...half, on: null },
          { ...half, action: undefined },
        ],
      }),
    ).toEqual([half, listed]);
  });

  it.each([
    ["no list", { code: "adjustment.no_longer_applies" }],
    ["a list that is not an array", { code: "adjustment.no_longer_applies", discounts: "d-50" }],
    ["no refusal", undefined],
    ["a refusal that is not an object", "adjustment.no_longer_applies"],
  ])("is null for %s", (_case, error) => {
    expect(discountsOf(error)).toBeNull();
  });
});

// Layer: the pure rules behind the Discount sheet: which reasons and kinds it offers, the typed
// value's checks, the choice it sends, and the words around the box's preview.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatMoney } from "@waitron/shared";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { codeMessage } from "../i18n/codes.js";
import type { AdjustTarget } from "./adjust-target.js";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import {
  appliesAtOnce,
  approvalText,
  leavesNothingToPay,
  buttonParts,
  cancelStopLines,
  countError,
  coveredAmount,
  discountChoice,
  factLines,
  finishesOnTap,
  namedCount,
  offeredReasons,
  previewFacts,
  quickPercents,
  reasonKinds,
  reasonWords,
  refusalStep,
  valueError,
  type DiscountState,
} from "./discount-answers.js";

beforeEach(() => setLocale("en"));
afterEach(() => setLocale("en"));

const money = (amount: string) => formatMoney(amount, currentLocale());

const reason = (
  id: string,
  actions: AdjustmentReason["actions"],
  over: Partial<AdjustmentReason> = {},
): AdjustmentReason => ({
  id,
  name: id,
  kind: actions.includes("cancel") ? "void" : "comp",
  actions,
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
  ...over,
});

const free = reason("Free", ["comp"]);
const percent = reason("Percent", ["discount_percent"], { maxPercentBp: 1000 });
const amount = reason("Amount", ["discount_amount"]);
const mixed = reason("Mixed", ["comp", "discount_percent", "discount_amount"], {
  noteRequired: true,
});
const voiding = reason("Void", ["cancel"]);

const complaint = reason("Complaint", ["comp", "discount_percent"]);
const mistake = reason("Mistake", ["cancel"], { noteRequired: true });
const regular = reason("Regular", ["discount_percent", "discount_amount"]);
const staffMeal = reason("Staff meal", ["comp", "discount_amount"]);

const dish: AdjustTarget = {
  lineId: "dish",
  name: "Burger",
  quantity: "3",
  total: "36.00",
  unitTotal: "12.00",
};
const extra: AdjustTarget = {
  lineId: "cheese",
  name: "Cheese",
  quantity: "3",
  total: "6.00",
  unitTotal: null,
  extra: true,
};
const row: AdjustTarget = { ...dish, lineIds: ["dish", "dish-2", "dish-3"] };
const rowCheese: AdjustTarget = { ...extra, lineIds: ["cheese", "cheese-2", "cheese-3"] };
const burger: AdjustTarget = {
  lineId: "line-1",
  name: "Burger",
  quantity: "1",
  total: "12.00",
  unitTotal: null,
};
const bill = (total: string): AdjustTarget => ({
  lineId: null,
  name: "The whole bill",
  quantity: null,
  total,
  unitTotal: null,
});

/** Staff's choice, How many at the whole target unless `over` says otherwise. */
const state = (over: Partial<DiscountState> & Pick<DiscountState, "reason">): DiscountState => ({
  target: dish,
  kind: reasonKinds(over.reason, over.target ?? dish)[0]!,
  extraId: null,
  count: (over.target ?? dish).quantity,
  value: "",
  note: "",
  ...over,
});

const preview = (over: Partial<AdjustmentPreview> = {}): AdjustmentPreview => ({
  reduction: "12.00",
  nominalValue: "12.00",
  needsApproval: null,
  billTotal: { before: over.reduction ?? "12.00", after: "0.00" },
  lines: [],
  ...over,
});

/** The button's text as the sheet writes it: its words, then what comes off after a dot. */
const buttonText = (chosen: DiscountState, read: AdjustmentPreview | null): string => {
  const { words, off } = buttonParts(chosen, read);
  return off === null ? words : `${words} ·\u00a0${off}`;
};

describe("the reasons and kinds offered", () => {
  it("offers every non-cancel reason on a dish", () => {
    expect(offeredReasons([free, percent, amount, mixed, voiding], dish).map((r) => r.id)).toEqual([
      "Free",
      "Percent",
      "Amount",
      "Mixed",
    ]);
  });

  it("offers on the bill every reason allowing a percentage or an amount", () => {
    expect(
      offeredReasons([complaint, mistake, regular, staffMeal], bill("50.00")).map((r) => r.id),
    ).toEqual(["Complaint", "Regular", "Staff meal"]);
    expect(offeredReasons([free], bill("50.00"))).toEqual([]);
  });

  it("allows on a dish exactly the reason's kinds, Free before % before €", () => {
    expect(reasonKinds(free, dish)).toEqual(["free"]);
    expect(reasonKinds(percent, dish)).toEqual(["percent"]);
    expect(reasonKinds(amount, dish)).toEqual(["amount"]);
    expect(reasonKinds(mixed, dish)).toEqual(["free", "percent", "amount"]);
    expect(reasonKinds(voiding, dish)).toEqual([]);
  });

  it("allows Free on the bill only under a reason with a percentage too", () => {
    expect(reasonKinds(staffMeal, bill("40.00"))).toEqual(["amount"]);
    expect(reasonKinds(complaint, bill("40.00"))).toEqual(["free", "percent"]);
    expect(reasonKinds(free, bill("40.00"))).toEqual([]);
  });
});

describe("the choice sent", () => {
  it("covers two of three whole dishes", () => {
    expect(discountChoice(state({ reason: free, count: "2" }))).toEqual({
      action: "comp",
      reasonId: "Free",
      note: null,
      quantity: "2",
    });
  });

  it("sends a priced extra by its line and no quantity, whatever count was typed", () => {
    const target = { ...dish, extras: [extra] };
    expect(discountChoice(state({ reason: free, target, extraId: "cheese" }))).toEqual({
      action: "comp",
      reasonId: "Free",
      note: null,
      lineId: "cheese",
    });
  });

  it("sends a mixed reason's 10% with its trimmed note", () => {
    expect(
      discountChoice(state({ reason: mixed, kind: "percent", value: "10", note: "  delayed  " })),
    ).toEqual({ action: "discount_percent", reasonId: "Mixed", note: "delayed", percentBp: 1000 });
  });

  it.each([
    ["Percent", percent, { percentBp: 250 }],
    ["Amount", amount, { amount: "2.50" }],
  ] as const)("sends %s's 2,50 with a point", (_, chosen, sent) => {
    const choice = discountChoice(state({ reason: chosen, value: "2,50" }));
    expect(choice).toEqual({ action: choice.action, reasonId: chosen.id, note: null, ...sent });
  });

  it("sends 12.5 off two dishes as typed", () => {
    expect(discountChoice(state({ reason: amount, count: "2", value: "12.5" }))).toEqual({
      action: "discount_amount",
      reasonId: "Amount",
      note: null,
      quantity: "2",
      amount: "12.5",
    });
  });

  it("sends 10 under a mixed reason on a family whose shares do not add back", () => {
    const target = { ...dish, total: "10.00", unitTotal: "3.33" };
    expect(
      discountChoice(state({ reason: mixed, target, kind: "amount", value: "10", note: "cold" })),
    ).toEqual({ action: "discount_amount", reasonId: "Mixed", note: "cold", amount: "10" });
  });

  it("sends 23.99 off two dishes", () => {
    expect(discountChoice(state({ reason: amount, count: "2", value: "23.99" }))).toEqual({
      action: "discount_amount",
      reasonId: "Amount",
      note: null,
      quantity: "2",
      amount: "23.99",
    });
  });

  it("sends everything off under a reason that offers Free", () => {
    expect(
      discountChoice(state({ reason: mixed, kind: "percent", value: "100", note: "cold" })),
    ).toEqual({ action: "discount_percent", reasonId: "Mixed", note: "cold", percentBp: 10000 });
  });

  it("names a grouped row's lines, with a quantity only below the whole row", () => {
    expect(discountChoice(state({ reason: free, target: row }))).toEqual({
      action: "comp",
      reasonId: "Free",
      note: null,
      lineIds: ["dish", "dish-2", "dish-3"],
    });
    expect(discountChoice(state({ reason: free, target: row, count: "2" }))).toEqual({
      action: "comp",
      reasonId: "Free",
      note: null,
      lineIds: ["dish", "dish-2", "dish-3"],
      quantity: "2",
    });
    const withCheese = { ...row, extras: [rowCheese] };
    expect(discountChoice(state({ reason: free, target: withCheese, extraId: "cheese" }))).toEqual({
      action: "comp",
      reasonId: "Free",
      note: null,
      lineId: "cheese",
      lineIds: ["cheese", "cheese-2", "cheese-3"],
    });
  });

  it("starts at one portion, and a count raised to the whole sends none", () => {
    expect(discountChoice(state({ reason: free, target: dish, count: null }))).toEqual({
      action: "comp",
      reasonId: "Free",
      note: null,
      quantity: "1",
    });
    expect(discountChoice(state({ reason: free, target: row, count: null }))).toEqual({
      action: "comp",
      reasonId: "Free",
      note: null,
      lineIds: ["dish", "dish-2", "dish-3"],
      quantity: "1",
    });
    expect(buttonText(state({ reason: free, count: null }), null)).toBe("Make 1 Burger free");
    expect(coveredAmount(state({ reason: amount, count: null }))).toBe("12.00");
    expect(discountChoice(state({ reason: free, target: dish, count: "3" }))).toEqual({
      action: "comp",
      reasonId: "Free",
      note: null,
    });
  });

  it("sends the bill's Free as a 100% percentage", () => {
    expect(
      discountChoice(state({ reason: complaint, target: bill("40.00"), kind: "free" })),
    ).toEqual({ action: "discount_percent", reasonId: "Complaint", note: null, percentBp: 10000 });
  });

  it.each([
    ["2,5", "2.5"],
    ["05,50", "5.50"],
    ["05.50", "5.50"],
    ["000000005.50", "5.50"],
    ["00.01", "0.01"],
  ])("sends the bill's amount %s as %s", (typed, sent) => {
    expect(
      discountChoice(state({ reason: staffMeal, target: bill("50.00"), value: typed })),
    ).toEqual({ action: "discount_amount", reasonId: "Staff meal", note: null, amount: sent });
  });
});

describe("the typed value's own checks", () => {
  it("checks an amount against the two dishes covered, not the whole family", () => {
    const covered = state({ reason: amount, count: "2", value: "25" });
    expect(coveredAmount(covered)).toBe("24.00");
    expect(valueError(covered)).toBe(t("adjust.amount_too_large").replace("{total}", "€24.00"));
  });

  it("refuses everything off a family whose shares do not add back, without Free", () => {
    const target = { ...dish, total: "10.00", unitTotal: "3.33" };
    expect(valueError(state({ reason: amount, target, value: "10" }))).toBe(
      codeMessage("adjustment.free_not_allowed"),
    );
    expect(valueError(state({ reason: mixed, target, kind: "amount", value: "10" }))).toBeNull();
  });

  it("refuses everything off under a reason without Free", () => {
    expect(valueError(state({ reason: percent, value: "100" }))).toBe(
      codeMessage("adjustment.free_not_allowed"),
    );
    expect(valueError(state({ reason: percent, value: "90" }))).toBeNull();
    expect(valueError(state({ reason: amount, count: "2", value: "24" }))).toBe(
      codeMessage("adjustment.free_not_allowed"),
    );
    expect(valueError(state({ reason: amount, count: "2", value: "23.99" }))).toBeNull();
  });

  it("refuses everything off the €40.00 bill under a reason without Free", () => {
    const target = bill("40.00");
    expect(valueError(state({ reason: regular, target, value: "100" }))).toBe(
      codeMessage("adjustment.free_not_allowed"),
    );
    expect(valueError(state({ reason: regular, target, kind: "amount", value: "40.00" }))).toBe(
      codeMessage("adjustment.free_not_allowed"),
    );
  });

  it("refuses 101% and an amount above the €50.00 bill", () => {
    const target = bill("50.00");
    expect(valueError(state({ reason: regular, target, value: "101" }))).toBe(
      t("adjust.percent_invalid"),
    );
    expect(valueError(state({ reason: regular, target, kind: "amount", value: "50.01" }))).toBe(
      t("adjust.amount_too_large").replace("{total}", money("50.00")),
    );
    expect(valueError(state({ reason: regular, target, kind: "amount", value: "2.555" }))).toBe(
      t("adjust.amount_invalid"),
    );
  });

  it.each(["00.00", "0000000005.50", "05.555", "-05.50", "05,5.0"])(
    "refuses the leading-zero amount %s",
    (typed) => {
      expect(valueError(state({ reason: staffMeal, target: bill("25.00"), value: typed }))).toBe(
        t("adjust.amount_invalid"),
      );
    },
  );

  it("keeps the €25.00 bill's limit for a leading-zero amount", () => {
    const target = bill("25.00");
    expect(valueError(state({ reason: staffMeal, target, value: "025,01" }))).toBe(
      t("adjust.amount_too_large").replace("{total}", money("25.00")),
    );
    expect(valueError(state({ reason: staffMeal, target, value: "025.00" }))).toBeNull();
    expect(discountChoice(state({ reason: staffMeal, target, value: "025.00" }))).toEqual({
      action: "discount_amount",
      reasonId: "Staff meal",
      note: null,
      amount: "25.00",
    });
  });

  it("asks nothing of Free", () => {
    expect(valueError(state({ reason: free, value: "" }))).toBeNull();
    expect(
      valueError(state({ reason: complaint, target: bill("40.00"), kind: "free" })),
    ).toBeNull();
  });

  it.each(["0", "4", "1.5", ""])("refuses the count %s, and leaves the amount alone", (count) => {
    const chosen = state({ reason: amount, count, value: "99" });
    expect(countError(chosen)).toBe(codeMessage("adjustment.quantity_invalid"));
    expect(valueError(chosen)).toBeNull();
  });

  it("asks no count of a dish taken only whole", () => {
    expect(countError(state({ reason: free, target: burger, count: "7" }))).toBeNull();
  });
});

describe("the box's facts", () => {
  const comp = { action: "comp" as const, reasonId: "Complaint", note: null };

  it("says what the bill loses", () => {
    expect(previewFacts(comp, preview())).toEqual({
      billChange: t("adjust.takes_off").replace("{amount}", money("12.00")),
      replaces: null,
      nearest: null,
    });
  });

  it.each([
    [
      "en",
      { action: "discount_percent", percentBp: 1000, amount: "1.40" },
      "This replaces the set menu's 10% (−\u2060€1.40).",
    ],
    [
      "en",
      { action: "discount_amount", percentBp: null, amount: "2.00" },
      "This replaces the set menu's €2.00 discount.",
    ],
    [
      "en",
      { action: "comp", percentBp: null, amount: "14.00" },
      "This replaces the set menu being free (−\u2060€14.00).",
    ],
    [
      "es",
      { action: "discount_percent", percentBp: 1000, amount: "1.40" },
      es["adjust.replaces_percent"]
        .replace("{value}", "10\u00a0%")
        .replace("{amount}", "−1,40\u00a0€"),
    ],
    [
      "es",
      { action: "discount_amount", percentBp: null, amount: "2.00" },
      es["adjust.replaces_amount"].replace("{amount}", "2,00\u00a0€"),
    ],
    [
      "es",
      { action: "comp", percentBp: null, amount: "14.00" },
      es["adjust.replaces_free"].replace("{amount}", "−14,00\u00a0€"),
    ],
  ] as const)("says what it replaces in %s: %j", (locale, replaces, sentence) => {
    setLocale(locale);
    expect(previewFacts(comp, preview({ replaces })).replaces).toBe(sentence);
  });

  it("says when the prices allow a different amount than the one asked for", () => {
    const asked = { action: "discount_amount" as const, reasonId: "Staff meal", note: null };
    expect(previewFacts({ ...asked, amount: "3.27" }, preview({ reduction: "3.28" }))).toEqual({
      billChange: t("adjust.takes_off").replace("{amount}", money("3.28")),
      replaces: null,
      nearest: t("adjust.nearest")
        .replace("{amount}", money("3.28"))
        .replace("{asked}", money("3.27")),
    });
    expect(previewFacts({ ...asked, amount: "3.28" }, preview({ reduction: "3.28" })).nearest).toBe(
      null,
    );
  });

  it("says what the bill goes to when its change is not what the discount takes off", () => {
    const shown = (billTotal: AdjustmentPreview["billTotal"]) =>
      previewFacts(comp, preview({ reduction: "1.60", billTotal })).billChange;
    expect(shown({ before: "14.00", after: "20.40" })).toBe(
      `The bill goes from ${money("14.00")} to ${money("20.40")}`,
    );
    expect(shown({ before: "28.00", after: "26.40" })).toBe(
      t("adjust.takes_off").replace("{amount}", money("1.60")),
    );
    expect(shown({ before: "14.00", after: "14.00" })).toBe(`The bill stays at ${money("14.00")}`);
    setLocale("es-ES");
    expect(shown({ before: "14.00", after: "20.40" })).toBe(
      "La cuenta pasa de 14,00\u00a0€ a 20,40\u00a0€",
    );
    expect(shown({ before: "14.00", after: "14.00" })).toBe("La cuenta sigue en 14,00\u00a0€");
  });
});

describe("the approval words", () => {
  const byReason = {
    by: "limit",
    permission: "adjustment.approve",
    limit: { kind: "reason", amount: "30.00", percentBp: null },
  } as const;
  const byBill = {
    by: "limit",
    permission: "adjustment.approve",
    limit: { kind: "bill", amount: "50.00", percentBp: null },
  } as const;
  const byServed = { by: "served", permission: "adjustment.approve" } as const;

  it("names the reason past its limit", () => {
    expect(approvalText(byReason, complaint)).toBe("Complaint needs an approver's PIN.");
    setLocale("es");
    expect(approvalText(byReason, complaint)).toBe(
      es["adjust.approval_reason"].replace("{reason}", "Complaint"),
    );
  });

  it("names the bill's limit past it", () => {
    expect(approvalText(byBill, regular)).toBe(
      `This is past the bill's discount limit of ${money("50.00")}.`,
    );
    setLocale("es");
    expect(approvalText(byBill, complaint)).toBe(
      es["adjust.approval_bill_limit"].replace("{limit}", money("50.00")),
    );
  });

  it("names Approve discounts for a sent dish's cancel", () => {
    expect(approvalText(byServed, voiding)).toBe(
      "This needs the PIN of someone who can approve discounts.",
    );
    setLocale("es");
    expect(approvalText(byServed, voiding)).toBe(
      "Esto necesita el PIN de alguien que pueda aprobar descuentos.",
    );
  });

  it("names no reason it no longer holds", () => {
    expect(approvalText(byReason, undefined)).toBe(
      "This needs the PIN of someone who can approve it.",
    );
    setLocale("es");
    expect(approvalText(byReason, undefined)).toBe(
      "Esto necesita el PIN de alguien que pueda autorizarlo.",
    );
  });
});

describe("reasonWords", () => {
  it("lists the kinds offered for the target", () => {
    expect(reasonWords(free, dish)).toBe("Free");
    expect(reasonWords(complaint, dish)).toBe("Free or a percentage");
    expect(reasonWords(regular, dish)).toBe("A percentage or an amount");
    expect(reasonWords(reason("All", ["comp", "discount_percent", "discount_amount"]), dish)).toBe(
      "Free, a percentage, or an amount",
    );
  });

  it("reads a Free-and-amount reason as an amount on the bill", () => {
    expect(reasonWords(staffMeal, dish)).toBe("Free or an amount");
    expect(reasonWords(staffMeal, bill("40.00"))).toBe("An amount");
  });

  it("adds a percentage limit below 100%, and leaves 100% out", () => {
    expect(reasonWords(percent, dish)).toBe(`A percentage · up to 10%`);
    expect(reasonWords({ ...regular, maxPercentBp: 10000 }, dish)).toBe(
      "A percentage or an amount",
    );
  });

  it.each(["ca-ES", "ca-ES-valencia"])("words the approval thresholds in %s", (locale) => {
    setLocale(locale);
    const words = reasonWords({ ...regular, maxPercentBp: 1100, maxAmount: "11.00" }, dish);
    expect(words.replace(/\s/g, " ")).toBe(
      "Un percentatge o un import · fins a un 11 % · fins a 11,00 € per compte",
    );
  });

  it("adds the bill limit, and nothing for Always", () => {
    expect(reasonWords({ ...free, maxAmount: "30.00" }, dish)).toBe(
      `Free · up to ${money("30.00")}\u00a0a\u00a0bill`,
    );
    expect(reasonWords({ ...free, maxAmount: "0.00" }, dish)).toBe("Free");
    setLocale("es");
    expect(reasonWords({ ...free, maxAmount: "100.00" }, dish)).toBe(
      `Gratis · hasta ${money("100.00")}\u00a0por\u00a0cuenta`,
    );
  });

  it("speaks Spanish", () => {
    setLocale("es");
    expect(reasonWords({ ...regular, maxPercentBp: 2000, maxAmount: "30.00" }, dish)).toBe(
      [
        `U${es["discount.kind_percent"].slice(1)} o ${es["discount.kind_amount"]}`,
        es["discount.percent_up_to"].replace("{percent}", "20\u00a0%"),
        es["discount.bill_limit"].replace("{amount}", money("30.00")),
      ].join(" · "),
    );
    expect(reasonWords(complaint, dish)).toBe("Gratis o un porcentaje");
  });
});

describe("finishesOnTap", () => {
  it("is true only for a Free-only reason needing no note, on a dish with no extras to choose", () => {
    expect(finishesOnTap(free, dish)).toBe(true);
    expect(finishesOnTap(free, extra)).toBe(true);
    expect(finishesOnTap(free, { ...dish, extras: [] })).toBe(true);
    expect(finishesOnTap({ ...free, noteRequired: true }, dish)).toBe(false);
    expect(finishesOnTap(free, { ...dish, extras: [extra] })).toBe(false);
    expect(finishesOnTap(complaint, dish)).toBe(false);
    expect(finishesOnTap(percent, dish)).toBe(false);
  });

  it("is never true for the bill", () => {
    expect(finishesOnTap(free, bill("40.00"))).toBe(false);
    expect(finishesOnTap(complaint, bill("40.00"))).toBe(false);
  });
});

describe("quickPercents", () => {
  it.each([
    [null, [10, 20, 50]],
    [0, []],
    [1500, [10]],
    [2000, [10, 20]],
  ])("under a limit of %s bp offers %j", (maxPercentBp, offered) => {
    expect(quickPercents({ ...percent, maxPercentBp })).toEqual(offered);
  });
});

describe("buttonParts", () => {
  it("says what it does, and what the box says comes off once read", () => {
    const two = state({ reason: free, count: "2" });
    expect(buttonText(two, null)).toBe("Make 2 Burger free");
    expect(buttonText(two, preview({ reduction: "24.00" }))).toBe(
      `Make 2 Burger free ·\u00a0−\u2060${money("24.00")}`,
    );
    expect(buttonText(state({ reason: free, target: burger }), null)).toBe("Make 1 Burger free");
    expect(buttonText(state({ reason: amount, target: burger, value: "2,5" }), null)).toBe(
      `Take ${money("2.50")} off 1 Burger`,
    );
    expect(buttonText(state({ reason: percent, value: "10" }), null)).toBe("Take 10% off 3 Burger");
  });

  it("names how many of a dish of whole portions it acts on, even one, as the sent-dish frame does; a dish sold by weight or measure and an extra bare", () => {
    expect(buttonText(state({ reason: free, target: burger }), null)).toBe("Make 1 Burger free");
    expect(buttonText(state({ reason: percent, target: burger, value: "10" }), null)).toBe(
      "Take 10% off 1 Burger",
    );
    const weighed = { ...burger, quantity: "0.35", weighed: true };
    expect(buttonText(state({ reason: free, target: weighed }), null)).toBe("Make Burger free");
    const measured = { ...burger, quantity: "250", weighed: true };
    expect(buttonText(state({ reason: free, target: measured }), null)).toBe("Make Burger free");
    expect(buttonText(state({ reason: free, target: extra }), null)).toBe("Make Cheese free");
  });

  it("names a set menu bare, without its count", () => {
    const menu: AdjustTarget = { ...burger, name: "Menu of the day", setMenu: true };
    expect(namedCount({ target: menu, extraId: null, count: null })).toBeNull();
    expect(buttonText(state({ reason: free, target: menu }), null)).toBe(
      "Make Menu of the day free",
    );
    expect(buttonText(state({ reason: percent, target: menu, value: "10" }), null)).toBe(
      "Take 10% off Menu of the day",
    );
  });

  it("names the bill", () => {
    const target = bill("40.00");
    expect(buttonText(state({ reason: complaint, target, kind: "free" }), null)).toBe(
      "Make the bill free",
    );
    expect(
      buttonText(state({ reason: regular, target, value: "12.5" }), preview({ reduction: "5.00" })),
    ).toBe(`Take 12.5% off the bill ·\u00a0−\u2060${money("5.00")}`);
  });

  it("says a typed € amount once when the box takes off exactly that, and shows a nearest amount", () => {
    const typed = state({ reason: amount, target: burger, value: "5" });
    expect(buttonText(typed, preview({ reduction: "5.00" }))).toBe(
      `Take ${money("5.00")} off 1 Burger`,
    );
    expect(buttonParts(typed, preview({ reduction: "5.00" }))).toEqual({
      words: `Take ${money("5.00")} off 1 Burger`,
      off: null,
    });
    expect(buttonText(typed, preview({ reduction: "4.98" }))).toBe(
      `Take ${money("5.00")} off 1 Burger ·\u00a0−\u2060${money("4.98")}`,
    );
    const onTwo = state({ reason: amount, count: "2", value: "5,50" });
    expect(buttonText(onTwo, preview({ reduction: "5.50" }))).toBe(
      `Take ${money("5.50")} off 2 Burger`,
    );
    const onBill = state({ reason: regular, target: bill("40.00"), kind: "amount", value: "12" });
    expect(buttonText(onBill, preview({ reduction: "12.00" }))).toBe(
      `Take ${money("12.00")} off the bill`,
    );
    expect(
      buttonParts(state({ reason: percent, value: "10" }), preview({ reduction: "10.00" })),
    ).toEqual({
      words: "Take 10% off 3 Burger",
      off: `−\u2060${money("10.00")}`,
    });
    expect(
      buttonParts(state({ reason: free, count: "2" }), preview({ reduction: "24.00" })),
    ).toEqual({
      words: "Make 2 Burger free",
      off: `−\u2060${money("24.00")}`,
    });
    expect(buttonParts(typed, null)).toEqual({
      words: `Take ${money("5.00")} off 1 Burger`,
      off: null,
    });
    setLocale("es");
    expect(buttonText(typed, preview({ reduction: "5.00" }))).toBe(
      `Descontar ${money("5.00")} de 1 Burger`,
    );
  });

  it("names a chosen extra by its own name, as Back already names its dish", () => {
    const peppers: AdjustTarget = {
      ...extra,
      lineId: "peppers",
      name: "Peppers (with Roast chicken)",
      ownName: "Peppers",
      quantity: "1",
    };
    const target = { ...burger, name: "Roast chicken", extras: [peppers] };
    const chosen = state({ reason: staffMeal, target, extraId: "peppers", kind: "free" });
    expect(buttonText(chosen, null)).toBe("Make Peppers free");
    expect(buttonParts(chosen, preview({ reduction: "2.00" })).words).toBe("Make Peppers free");
    const typed = state({ reason: staffMeal, target, extraId: "peppers", kind: "amount" });
    expect(buttonText({ ...typed, value: "1" }, null)).toBe(`Take ${money("1.00")} off Peppers`);
    setLocale("es");
    expect(buttonText(chosen, null)).toBe("Dejar Peppers gratis");
    expect(buttonText({ ...typed, value: "1" }, null)).toBe(
      `Descontar ${money("1.00")} de Peppers`,
    );
  });

  it("speaks Spanish", () => {
    setLocale("es");
    expect(buttonText(state({ reason: free, count: "2" }), preview({ reduction: "24.00" }))).toBe(
      `Dejar 2 Burger gratis ·\u00a0−24,00\u00a0€`,
    );
    expect(
      buttonText(state({ reason: complaint, target: bill("40.00"), kind: "free" }), null),
    ).toBe("Dejar la cuenta gratis");
  });
});

describe("appliesAtOnce", () => {
  const comp = { action: "comp" as const, reasonId: "Free", note: null };
  const plain = preview({ reduction: "7.80", billTotal: { before: "30.00", after: "22.20" } });

  it("applies when the preview adds no fact and the bill still owes after it", () => {
    expect(appliesAtOnce(comp, plain, "0.00")).toBe(true);
    expect(appliesAtOnce(comp, plain, "22.19")).toBe(true);
  });

  it("stops when the bill would reach zero", () => {
    const zero = preview({ reduction: "7.80", billTotal: { before: "7.80", after: "0.00" } });
    expect(appliesAtOnce(comp, zero, "0.00")).toBe(false);
  });

  it("stops when the bill would be fully paid", () => {
    expect(appliesAtOnce(comp, plain, "22.20")).toBe(false);
    expect(appliesAtOnce(comp, plain, "25.00")).toBe(false);
  });

  it("stops when what the bill has taken is unknown", () => {
    expect(appliesAtOnce(comp, plain, undefined)).toBe(false);
    expect(appliesAtOnce(comp, plain, null)).toBe(false);
  });

  it("stops when the preview adds a fact", () => {
    expect(
      appliesAtOnce(
        comp,
        { ...plain, replaces: { action: "comp", percentBp: null, amount: "14.00" } },
        "0.00",
      ),
    ).toBe(false);
    expect(
      appliesAtOnce(
        comp,
        preview({ reduction: "1.60", billTotal: { before: "14.00", after: "20.40" } }),
        "0.00",
      ),
    ).toBe(false);
    const asked = { action: "discount_amount" as const, reasonId: "A", note: null, amount: "3.27" };
    const nearest = preview({ reduction: "3.28", billTotal: { before: "30.00", after: "26.72" } });
    expect(appliesAtOnce(asked, nearest, "0.00")).toBe(false);
    expect(appliesAtOnce({ ...asked, amount: "3.28" }, nearest, "0.00")).toBe(true);
  });
});

describe("leavesNothingToPay", () => {
  const leaves = (after: string) =>
    preview({ reduction: "1.00", billTotal: { before: "9.50", after } });

  it("is true when the new total reaches zero or what the bill has taken", () => {
    expect(leavesNothingToPay(leaves("0.00"), undefined)).toBe(true);
    expect(leavesNothingToPay(leaves("8.50"), "8.50")).toBe(true);
    expect(leavesNothingToPay(leaves("8.50"), "9.00")).toBe(true);
  });

  it("is false while the new total stays above zero and above what the bill has taken", () => {
    expect(leavesNothingToPay(leaves("8.50"), "8.49")).toBe(false);
    expect(leavesNothingToPay(leaves("8.50"), "0.00")).toBe(false);
    expect(leavesNothingToPay(leaves("8.50"), undefined)).toBe(false);
    expect(leavesNothingToPay(leaves("8.50"), null)).toBe(false);
  });
});

describe("cancelStopLines", () => {
  const cancel = { action: "cancel" as const, reasonId: "Void", note: null };
  const goes = (before: string, after: string) =>
    `The bill goes from ${money(before)} to ${money(after)}`;

  it("says the bill's before and after once when the cancel would close it", () => {
    const leaves = preview({ reduction: "1.00", billTotal: { before: "9.50", after: "8.50" } });
    expect(cancelStopLines(cancel, leaves, "8.50")).toEqual([goes("9.50", "8.50")]);
  });

  it("says the bill's before and after when what the bill has taken is unknown", () => {
    const leaves = preview({ reduction: "1.00", billTotal: { before: "9.50", after: "8.50" } });
    expect(cancelStopLines(cancel, leaves, undefined)).toEqual([goes("9.50", "8.50")]);
    expect(cancelStopLines(cancel, leaves, "0.00")).toEqual([goes("9.50", "8.50")]);
  });

  it("says the bill's change once when it differs from what the cancel takes off", () => {
    const held = preview({ reduction: "1.50", billTotal: { before: "9.45", after: "8.10" } });
    expect(cancelStopLines(cancel, held, undefined)).toEqual([goes("9.45", "8.10")]);
  });
});

describe("refusalStep", () => {
  const at = (code: string, over: { target?: AdjustTarget; oneTap?: boolean } = {}) =>
    refusalStep(code, { target: dish, reason: free, oneTap: false, ...over });

  it("sends each refusal to the step that can answer it", () => {
    expect(at("adjustment.note_required").step).toBe("few_words");
    expect(at("adjustment.action_not_allowed").step).toBe("reasons");
    expect(at("adjustment_reason.not_found").step).toBe("reasons");
    expect(at("adjustment.exceeds_amount").step).toBe("how_much");
    expect(at("adjustment.no_reduction").step).toBe("how_much");
    expect(at("adjustment.free_not_allowed").step).toBe("how_much");
    expect(at("adjustment.quantity_invalid").step).toBe("how_many");
    expect(at("adjustment.weighed_partial").step).toBe("how_many");
    expect(at("adjustment.over_limit").step).toBeNull();
  });

  it("keeps a one-tap Free's refusals of the value on the reasons", () => {
    expect(at("adjustment.no_reduction", { oneTap: true }).step).toBe("reasons");
    expect(at("adjustment.exceeds_amount", { oneTap: true }).step).toBe("reasons");
    expect(at("sale.total_exceeds_simplified_limit", { oneTap: true }).step).toBe("reasons");
  });

  it("keeps a count's refusal on the step of a dish taken only whole", () => {
    expect(at("adjustment.quantity_invalid", { target: burger }).step).toBeNull();
    expect(at("adjustment.weighed_partial", { target: burger }).step).toBeNull();
  });

  it("words each refusal by its code, and the simplified-invoice limit as the window did", () => {
    expect(at("adjustment.no_reduction").message).toBe(codeMessage("adjustment.no_reduction"));
    expect(at("sale.total_exceeds_simplified_limit")).toEqual({
      step: "how_much",
      message: t("adjust.over_simplified_limit"),
    });
    expect(at("made.up").message).toBe("Request unsuccessful, please try again.");
  });

  it("words a refused request as a failure with no known cause, in English and Spanish", () => {
    expect(at("management.request_invalid")).toEqual({
      step: null,
      message: "Request unsuccessful, please try again.",
    });
    setLocale("es");
    expect(at("management.request_invalid").message).toBe(codeMessage("server.internal"));
    expect(at("management.request_invalid").message).not.toBe(
      codeMessage("management.request_invalid"),
    );
  });
});

describe("factLines", () => {
  const comp = { action: "comp" as const, reasonId: "Free", note: null };
  const plain = preview({ reduction: "7.80", billTotal: { before: "30.00", after: "22.20" } });

  it("says nothing when the button's amount is all there is to say", () => {
    expect(factLines(comp, plain, "0.00")).toEqual([]);
    expect(factLines(comp, plain, undefined)).toEqual([]);
  });

  it("gives the bill's before and after when it would reach zero or be fully paid", () => {
    const zero = preview({ reduction: "7.80", billTotal: { before: "7.80", after: "0.00" } });
    expect(factLines(comp, zero, undefined)).toEqual(["The bill goes from €7.80 to €0.00"]);
    expect(factLines(comp, plain, "22.20")).toEqual(["The bill goes from €30.00 to €22.20"]);
  });

  it("gives the box's facts: the set menu's change, what it replaces, the nearest amount", () => {
    expect(
      factLines(
        comp,
        preview({ reduction: "1.60", billTotal: { before: "14.00", after: "20.40" } }),
        "0.00",
      ),
    ).toEqual(["The bill goes from €14.00 to €20.40"]);
    const replaces = { action: "comp" as const, percentBp: null, amount: "14.00" };
    expect(factLines(comp, { ...plain, replaces }, "0.00")).toEqual([
      previewFacts(comp, { ...plain, replaces }).replaces,
    ]);
    const asked = { action: "discount_amount" as const, reasonId: "A", note: null, amount: "3.27" };
    const nearest = preview({ reduction: "3.28", billTotal: { before: "30.00", after: "26.72" } });
    expect(factLines(asked, nearest, "0.00")).toEqual([previewFacts(asked, nearest).nearest]);
  });
});

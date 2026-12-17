import * as rules from "./cancel-answers.js";
// Layer: the pure rules behind Cancel…: which answers a sent dish offers, what each does to the
// bill and its amount, and the quantity and refund checks.
import { describe, expect, it } from "vitest";
import { formatMoney, type Decimal, type PendingDiscountView } from "@waitron/shared";
import type { CancellationRead } from "../api/line-cancel-types.js";
import {
  cancelAnswers,
  cancelAsksPreparation,
  cancelCanRefund,
  cancelFreeBack,
  cancelFreeServed,
  cancelOptions,
  cancelQuantityValid,
  cancelQuantityValue,
  cancelRemaining,
  cancelRefundTotal,
  cancelRowPortions,
  cancelStarted,
  cancelTakesAll,
  type CancelAnswerFacts,
  type CancelFacts,
} from "./cancel-answers.js";

const read = (
  status: CancellationRead["context"]["billStatus"] = "open",
  stage: CancellationRead["context"]["stage"] = "not_started",
): CancellationRead => ({
  billId: "bill-1",
  ...(status === "settled" ? { refundValue: { quantity: "3.000", gross: "10.00" } } : {}),
  revision: 4,
  billRevision: 2,
  context: {
    billStatus: status,
    stage,
    components: [
      {
        id: "ticket-1",
        lineId: "dish-1",
        state: stage === "started" ? "preparing" : "queued",
        firedAt: stage === "started" ? "2026-10-17T10:00:00Z" : null,
        requestedAt: null,
        stationId: "station-1",
        quantity: "3.000",
        kitchenQuantity: "3.000",
        servedQuantity: "0.000",
        cancelledQuantity: "0.000",
      },
    ],
  },
});
const facts = (over: Partial<CancelFacts> = {}): CancelFacts => ({
  lineId: "dish-1",
  lineIds: undefined,
  wholeLine: false,
  consent: read(),
  refundAvailable: false,
  ...over,
});
const money = (value: Decimal | undefined) =>
  value === undefined ? undefined : formatMoney(value, "en");
const refund = (over: Partial<CancelFacts>, quantity: string) =>
  money(cancelRefundTotal(facts(over), { quantity, outcome: "refund" }));
const options = (over: Partial<CancelFacts>, preparationStarted: boolean | null = null) =>
  cancelOptions(facts(over), { quantity: cancelRemaining(facts(over)), preparationStarted });
const fired = (consent: CancellationRead) => {
  consent.context.components[0]!.firedAt = "2026-10-19T10:00:00Z";
  return consent;
};

/** A paid row of three portions filed as one €10.00 row, each quantity 1, `cancelled` of each
 * already cancelled; `rowRefunds` is what the server reads for the portions still on the row. */
const paidRow = (
  cancelled: Record<string, string> = {},
  rowRefunds = ["3.33", "3.33", "3.34"],
  gross = "10.00",
): CancellationRead => {
  const base = read("settled");
  return {
    ...base,
    refundValue: { quantity: "3.000", gross },
    rowRefunds,
    context: {
      ...base.context,
      components: ["dish-1", "dish-2", "dish-3"].map((lineId, i) => ({
        ...base.context.components[0]!,
        id: `ticket-${i + 1}`,
        lineId,
        quantity: "1.000",
        kitchenQuantity: "1.000",
        cancelledQuantity: cancelled[lineId] ?? "0.000",
      })),
    },
  };
};
const rowIds = ["dish-1", "dish-2", "dish-3"];
const withWater = (): CancellationRead => ({
  ...read("settled"),
  saleId: "sale",
  withFree: [{ lineId: "water-1", name: "Water", quantity: "1.000", refundAmount: "1.67" }],
});

describe("cancelRowPortions, the count the dish's ⋮ sheet heads its row with", () => {
  it("counts a row's portions not yet cancelled, served ones included on a settled bill", () => {
    expect(cancelRowPortions(facts())).toBe("3");
    const served = read("settled");
    served.context.components[0]!.servedQuantity = "3.000";
    expect(cancelRowPortions(facts({ consent: served }))).toBe("3");
    expect(
      cancelRowPortions(facts({ lineIds: rowIds, consent: paidRow({ "dish-2": "1.000" }) })),
    ).toBe("2");
  });

  it("names no count for a dish sold by weight or measure", () => {
    const weighed = read();
    weighed.context.components[0]!.quantity = "0.500";
    expect(cancelRowPortions(facts({ wholeLine: true, consent: weighed }))).toBeNull();
    expect(cancelRowPortions(facts({ wholeLine: true }))).toBeNull();
  });
});

describe("the window's options, moved unchanged", () => {
  it("offers only off-bill cancellation before preparation", () => {
    expect(options({})).toEqual(["remove_charge"]);
  });
  it("offers both money choices for started work", () => {
    expect(options({ consent: read("open", "started") })).toEqual(["keep_charge", "remove_charge"]);
    expect(
      cancelStarted(facts({ consent: read("open", "started") }), { preparationStarted: null }),
    ).toBe(true);
  });
  it.each(["not_started", "started"] as const)(
    "paid %s work offers refund only when its public handoff is available",
    (stage) => {
      expect(options({ consent: read("settled", stage) })).toEqual(["keep_charge"]);
      expect(options({ consent: read("settled", stage), refundAvailable: true })).toEqual([
        "keep_charge",
        "refund",
      ]);
    },
  );
  it.each(["", "0", "-1", "1.5", "4", "abc", "1e0"])(
    "refuses invalid whole-dish quantity %j",
    (value) => {
      expect(cancelQuantityValid(facts(), { quantity: value })).toBe(false);
      expect(cancelQuantityValid(facts(), { quantity: "2" })).toBe(true);
    },
  );
  it("normalises a whole quantity with leading zeros", () => {
    expect(cancelQuantityValue("002")).toBe("2");
    expect(cancelQuantityValid(facts(), { quantity: "002" })).toBe(true);
  });
  it("offers only the active quantity after a charged cancellation", () => {
    const consent = read();
    consent.context.components[0]!.cancelledQuantity = "2.000";
    expect(Number(cancelRemaining(facts({ consent })))).toBe(1);
    expect(cancelQuantityValid(facts({ consent }), { quantity: "2" })).toBe(false);
    expect(cancelQuantityValid(facts({ consent }), { quantity: "1" })).toBe(true);
  });
  it("takes a weighed dish's whole active quantity", () => {
    const consent = read();
    Object.assign(consent.context.components[0]!, {
      quantity: "1.250",
      cancelledQuantity: "0.500",
    });
    expect(cancelRemaining(facts({ consent, wholeLine: true }))).toBe("0.750");
    expect(cancelQuantityValid(facts({ consent, wholeLine: true }), { quantity: "0.750" })).toBe(
      true,
    );
  });
  it.each(["exhausted", "missing", "abandoned"])("offers nothing for an %s subject", (why) => {
    const consent = read();
    if (why === "exhausted") consent.context.components[0]!.cancelledQuantity = "3.000";
    if (why === "missing") consent.context.components[0]!.lineId = "another-dish";
    if (why === "abandoned") consent.context.billStatus = "abandoned";
    expect(options({ consent })).toEqual([]);
  });
  it("offers no refund without the public handoff", () => {
    expect(cancelCanRefund(facts({ consent: read("settled") }))).toBe(false);
  });
  it("shows no refund amount for an invalid quantity", () => {
    const over = { consent: read("settled"), refundAvailable: true };
    expect(refund(over, "3")).toBe("€10.00");
    expect(refund(over, "0")).toBeUndefined();
    expect(refund(over, "2")).toBe("€6.67");
  });
  it("allocates the last cent after earlier cancellations", () => {
    const consent = { ...read("settled"), saleId: "sale" };
    consent.context.components[0]!.cancelledQuantity = "2.000";
    expect(refund({ consent, refundAvailable: true }, "1")).toBe("€3.33");
  });
  it("asks preparation of a fired paid dish before offering its choices", () => {
    const over = { consent: fired(read("settled")), refundAvailable: true };
    expect(cancelAsksPreparation(facts(over))).toBe(true);
    expect(options(over, null)).toEqual([]);
    expect(options(over, false)).toEqual(["keep_charge", "refund"]);
    expect(options(over, true)).toEqual(["keep_charge", "refund"]);
  });
  it("takes a started answer as started", () => {
    const consent = fired(read());
    expect(cancelStarted(facts({ consent }), { preparationStarted: true })).toBe(true);
    expect(options({ consent }, true)).toEqual(["keep_charge", "remove_charge"]);
  });
  it("offers the unserved 2 of a partly served paid line", () => {
    const consent = {
      ...read("settled", "started"),
      saleId: "sale",
      refundValue: { quantity: "3.000", gross: "10.00" },
    };
    consent.context.components[0]!.servedQuantity = "1.000";
    expect(Number(cancelRemaining(facts({ consent })))).toBe(2);
    expect(options({ consent, refundAvailable: true })).toEqual(["keep_charge", "refund"]);
    expect(refund({ consent, refundAvailable: true }, "2")).toBe("€6.67");
  });
  it("offers no paid cancellation for a wholly served dish", () => {
    const consent = read("settled", "started");
    consent.context.components[0]!.servedQuantity = "3.000";
    expect(options({ consent, refundAvailable: true })).toEqual([]);
  });
  it("offers no paid refund without a filed value", () => {
    const missing = read("settled");
    delete missing.refundValue;
    expect(cancelCanRefund(facts({ consent: missing, refundAvailable: true }))).toBe(false);
    expect(options({ consent: missing, refundAvailable: true })).toEqual(["keep_charge"]);
  });
  it("recomputes a partial refund amount with exact cent allocation", () => {
    const consent = read("settled");
    expect(refund({ consent, refundAvailable: true }, "1")).toBe("€3.33");
    expect(refund({ consent, refundAvailable: true }, "2")).toBe("€6.67");
    const next = structuredClone(consent);
    next.context.components[0]!.cancelledQuantity = "1.000";
    expect(refund({ consent: next, refundAvailable: true }, "1")).toBe("€3.34");
  });
  it("a grouped row counts up to its three portions", () => {
    expect(Number(cancelRemaining(facts({ consent: paidRow(), lineIds: rowIds })))).toBe(3);
  });
  it.each([
    ["1", {}, undefined, "€3.33"],
    ["2", {}, undefined, "€6.66"],
    ["1", { "dish-3": "1.000" }, ["3.33", "3.34"], "€3.33"],
  ] as const)(
    "refunds %s of a paid row of three (cancelled before: %o) by its portions' own refunds",
    (count, cancelled, refunds, amount) => {
      const consent = paidRow(cancelled, refunds && [...refunds]);
      expect(refund({ consent, lineIds: rowIds, refundAvailable: true }, count)).toBe(amount);
    },
  );
  it("refunds one salad of an uneven row what the server records, not a third of the row", () => {
    const consent = paidRow({}, ["9.37", "9.38", "9.38"], "28.13");
    expect(refund({ consent, lineIds: rowIds, refundAvailable: true }, "1")).toBe("€9.37");
  });
  it("offers no row refund without its portions' refunds", () => {
    const consent = paidRow();
    delete consent.rowRefunds;
    expect(cancelCanRefund(facts({ consent, lineIds: rowIds, refundAvailable: true }))).toBe(false);
  });
  it("brings the free items back with the last paid dish and counts them in the amount", () => {
    const over = { consent: withWater(), refundAvailable: true };
    expect(cancelFreeBack(facts(over), { quantity: "3", outcome: "refund" })).toEqual(
      withWater().withFree,
    );
    expect(refund(over, "3")).toBe("€11.67");
  });
  it("leaves the free items on the bill when the cancel takes only some portions", () => {
    const over = { consent: withWater(), refundAvailable: true };
    expect(cancelTakesAll(facts(over), { quantity: "2" })).toBe(false);
    expect(cancelFreeBack(facts(over), { quantity: "2", outcome: "refund" })).toEqual([]);
    expect(refund(over, "2")).toBe("€6.67");
  });
  it("brings no free items back without a refund", () => {
    const over = { consent: withWater(), refundAvailable: true };
    expect(cancelFreeBack(facts(over), { quantity: "3", outcome: "keep_charge" })).toEqual([]);
  });
  it("offers a refund for a last paid dish worth €0.00 when the free item is worth more", () => {
    const consent: CancellationRead = {
      ...withWater(),
      refundValue: { quantity: "3.000", gross: "0.00" },
      withFree: [{ lineId: "water-1", name: "Water", quantity: "1.000", refundAmount: "0.01" }],
    };
    expect(cancelCanRefund(facts({ consent, refundAvailable: true }))).toBe(true);
    expect(refund({ consent, refundAvailable: true }, "3")).toBe("€0.01");
  });
  it("offers no refund for a dish worth €0.00 with no free item coming back", () => {
    const consent: CancellationRead = {
      ...read("settled"),
      saleId: "sale",
      refundValue: { quantity: "3.000", gross: "0.00" },
    };
    expect(cancelCanRefund(facts({ consent, refundAvailable: true }))).toBe(false);
  });
  it("offers no refund for a dish given free", () => {
    const consent: CancellationRead = { ...read("settled"), saleId: "sale", givenFree: true };
    expect(cancelCanRefund(facts({ consent, refundAvailable: true }))).toBe(false);
  });
  it("offers no refund for every portion while a free item is served, and does for fewer", () => {
    const consent: CancellationRead = {
      ...withWater(),
      withFree: [
        { lineId: "water-1", name: "Water", quantity: "1.000", refundAmount: "1.67", served: true },
      ],
    };
    const over = { consent, refundAvailable: true };
    expect(cancelFreeServed(facts(over), { quantity: "3" })).toBe(true);
    expect(cancelOptions(facts(over), { quantity: "3", preparationStarted: null })).toEqual([
      "keep_charge",
    ]);
    expect(cancelFreeServed(facts(over), { quantity: "2" })).toBe(false);
    expect(cancelOptions(facts(over), { quantity: "2", preparationStarted: null })).toEqual([
      "keep_charge",
      "refund",
    ]);
    expect(refund(over, "2")).toBe("€6.67");
  });
  it.each(["held", "started"])("does not ask about preparation for %s food", (stage) => {
    const consent = fired(read());
    if (stage === "held") consent.context.components[0]!.firedAt = null;
    else consent.context.stage = "started";
    expect(cancelAsksPreparation(facts({ consent }))).toBe(false);
  });
  it("asks when an extra has fired even if its parent is held", () => {
    const consent = fired(read());
    consent.context.components.push({
      ...consent.context.components[0]!,
      lineId: "extra",
      id: "extra-ticket",
    });
    consent.context.components[0]!.firedAt = null;
    expect(cancelAsksPreparation(facts({ consent }))).toBe(true);
    expect(options({ consent }, null)).toEqual([]);
  });
  it("a yes needs a started money choice, a no only takes it off", () => {
    const consent = fired(read());
    expect(options({ consent }, true)).toEqual(["keep_charge", "remove_charge"]);
    expect(options({ consent }, false)).toEqual(["remove_charge"]);
  });
});

const answerFacts = (over: Partial<CancelAnswerFacts> = {}): CancelAnswerFacts => ({
  ...facts(),
  preparationStarted: false,
  price: { totals: { "dish-1": "10.00" }, quantity: "3" },
  discounts: [],
  setMenuDishes: new Map(),
  ...over,
});
const summary = (
  over: Partial<CancelAnswerFacts>,
  quantity = "3",
  started: boolean | null = null,
) => {
  const result = cancelAnswers(answerFacts(over), { quantity, preparationStarted: started });
  return {
    asksStarted: result.asksStarted,
    answers: result.answers.map((answer) => [
      answer.words,
      answer.does,
      money(answer.amount),
      answer.reason,
      answer.choice.outcome,
      answer.choice.preparationStarted,
    ]),
  };
};

describe("cancelAnswers", () => {
  it("never fired: takes it off the bill", () => {
    expect(summary({})).toEqual({
      asksStarted: false,
      answers: [["cancel.off_bill", null, "€10.00", "none", "remove_charge", undefined]],
    });
  });
  it("fired and not started, unpaid: the three answers carry the kitchen's answer", () => {
    expect(summary({ consent: fired(read()) })).toEqual({
      asksStarted: true,
      answers: [
        ["table.sent_not_started", "cancel.off_bill", "€10.00", "none", "remove_charge", false],
        [
          "cancel.started_charge",
          "cancel.started_charge_says",
          "€0.00",
          "optional",
          "keep_charge",
          true,
        ],
        [
          "cancel.started_no_charge",
          "cancel.off_bill",
          "€10.00",
          "required",
          "remove_charge",
          true,
        ],
      ],
    });
  });
  it("box says started: the two Started answers only, with no answer to send", () => {
    expect(summary({ consent: read("open", "started") })).toEqual({
      asksStarted: false,
      answers: [
        [
          "cancel.started_charge",
          "cancel.started_charge_says",
          "€0.00",
          "optional",
          "keep_charge",
          undefined,
        ],
        [
          "cancel.started_no_charge",
          "cancel.off_bill",
          "€10.00",
          "required",
          "remove_charge",
          undefined,
        ],
      ],
    });
  });
  it("staff said Started in Change…: no question, the two Started answers", () => {
    expect(summary({ consent: fired(read()), preparationStarted: true })).toEqual({
      asksStarted: false,
      answers: [
        [
          "cancel.started_charge",
          "cancel.started_charge_says",
          "€0.00",
          "optional",
          "keep_charge",
          true,
        ],
        [
          "cancel.started_no_charge",
          "cancel.off_bill",
          "€10.00",
          "required",
          "remove_charge",
          true,
        ],
      ],
    });
  });
  it("paid without a refund: Cancel, still charge only, not refund first", () => {
    expect(summary({ consent: read("settled") })).toEqual({
      asksStarted: false,
      answers: [
        ["cancel.paid_still_charge", null, undefined, "optional", "keep_charge", undefined],
      ],
    });
  });
  it("paid with a refund: still charge first, then the refund with its amount", () => {
    expect(summary({ consent: read("settled"), refundAvailable: true }, "2")).toEqual({
      asksStarted: false,
      answers: [
        ["cancel.paid_still_charge", null, undefined, "optional", "keep_charge", undefined],
        ["cancel_item.refund", null, "€6.67", "optional", "refund", undefined],
      ],
    });
  });
  it("a paid refund taking all sends and lists the free items coming back", () => {
    const [, back] = cancelAnswers(answerFacts({ consent: withWater(), refundAvailable: true }), {
      quantity: "3",
      preparationStarted: null,
    }).answers;
    expect(money(back!.amount)).toBe("€11.67");
    expect(back!.free).toEqual(withWater().withFree);
    expect(back!.choice).toEqual({
      lineId: "dish-1",
      quantity: "3",
      outcome: "refund",
      consent: withWater(),
      withFree: ["water-1"],
    });
  });
  it("paid, fired and not started: the started question first, then the paid answers", () => {
    const over = { consent: fired(read("settled")), refundAvailable: true };
    expect(summary(over)).toEqual({ asksStarted: true, answers: [] });
    expect(summary(over, "3", false)).toEqual({
      asksStarted: false,
      answers: [
        ["cancel.paid_still_charge", null, undefined, "optional", "keep_charge", false],
        ["cancel_item.refund", null, "€10.00", "optional", "refund", false],
      ],
    });
  });
  it("offers no answers for a dish with nothing left", () => {
    const consent = read();
    consent.context.components[0]!.cancelledQuantity = "3.000";
    expect(summary({ consent })).toEqual({ asksStarted: false, answers: [] });
  });
  it("carries the line, the quantity sent and the read in each choice", () => {
    const consent = read();
    const [answer] = cancelAnswers(answerFacts({ consent }), {
      quantity: "02",
      preparationStarted: null,
    }).answers;
    expect(answer!.choice).toEqual({
      lineId: "dish-1",
      quantity: "2",
      outcome: "remove_charge",
      consent,
    });
  });
});

describe("what the bill loses", () => {
  const unpaidRow = (cancelled: Record<string, string> = {}) => {
    const base = read();
    return {
      ...base,
      context: {
        ...base.context,
        components: rowIds.map((lineId, i) => ({
          ...base.context.components[0]!,
          id: `ticket-${i + 1}`,
          lineId,
          quantity: "1.000",
          kitchenQuantity: "1.000",
          cancelledQuantity: cancelled[lineId] ?? "0.000",
        })),
      },
    };
  };
  const amount = (over: Partial<CancelAnswerFacts>, quantity: string) =>
    money(
      cancelAnswers(answerFacts(over), { quantity, preparationStarted: null }).answers[0]!.amount,
    );
  const rowPrice = {
    totals: { "dish-1": "10.00", "dish-2": "10.00", "dish-3": "11.50" },
    quantity: "3",
  };

  it("a row gives up its last portions, as the box does", () => {
    expect(amount({ consent: unpaidRow(), lineIds: rowIds, price: rowPrice }, "1")).toBe("€11.50");
    expect(amount({ consent: unpaidRow(), lineIds: rowIds, price: rowPrice }, "2")).toBe("€21.50");
  });
  it("a row skips a portion already cancelled with its charge kept", () => {
    const consent = unpaidRow({ "dish-3": "1.000" });
    expect(amount({ consent, lineIds: rowIds, price: rowPrice }, "1")).toBe("€10.00");
  });
  it("a single line taken whole loses its total", () => {
    expect(amount({ price: { totals: { "dish-1": "10.00" }, quantity: "3" } }, "3")).toBe("€10.00");
  });
  it("a single line's share shows when it comes out in whole cents", () => {
    expect(amount({ price: { totals: { "dish-1": "9.00" }, quantity: "3" } }, "1")).toBe("€3.00");
  });
  it("an inexact share has no amount", () => {
    expect(
      amount({ price: { totals: { "dish-1": "10.00" }, quantity: "3" } }, "1"),
    ).toBeUndefined();
  });
  it("a dish holding a held discount has no amount", () => {
    const discounts: Pick<PendingDiscountView, "lines" | "target" | "percentBp">[] = [
      {
        lines: [{ lineId: "dish-1", takes: "1.00" }],
        target: { kind: "line", lineId: "dish-1" },
        percentBp: null,
      },
    ];
    expect(amount({ discounts }, "3")).toBeUndefined();
  });
  it("a dish holding a discount given on it and another line together, named by the other, has no amount", () => {
    const discounts: Pick<PendingDiscountView, "lines" | "target">[] = [
      {
        lines: [
          { lineId: "dish-0", takes: "1.00" },
          { lineId: "dish-1", takes: "1.00" },
        ],
        target: { kind: "line", lineId: "dish-0" },
      },
    ];
    expect(amount({}, "3")).toBe("€10.00");
    expect(amount({ discounts }, "3")).toBeUndefined();
  });
  it("a set-menu dish has no amount", () => {
    expect(amount({ setMenuDishes: new Map([["dish-1", {}]]) }, "3")).toBeUndefined();
  });
  it("a bill with a whole-bill percentage discount has no amount", () => {
    const discounts: Pick<PendingDiscountView, "lines" | "target" | "percentBp">[] = [
      { lines: [], target: { kind: "bill" }, percentBp: 1000 },
    ];
    expect(amount({ discounts }, "3")).toBeUndefined();
  });
  it("a bill with a whole-bill fixed-amount discount has no amount", () => {
    const discounts: Pick<PendingDiscountView, "lines" | "target" | "percentBp">[] = [
      { lines: [], target: { kind: "bill" }, percentBp: null },
    ];
    expect(amount({ discounts }, "3")).toBeUndefined();
  });
  it("no price known, no amount", () => {
    expect(amount({ price: undefined }, "3")).toBeUndefined();
  });
});

it("offers only answers valid for every selected row and omits uncertain reductions", () => {
  const queued = answerFacts({ consent: fired(read()) });
  const started = answerFacts({ consent: read("open", "started") });
  const held = answerFacts({ consent: read(), price: undefined });
  const choices = (...rows: CancelAnswerFacts[]) =>
    rules
      .selectedAnswers(rows)
      .answers.map((a) => [
        a.words,
        a.reason,
        a.amount === undefined ? undefined : Number(a.amount),
        a.choice.preparationStarted,
      ]);
  expect(choices(queued, queued)).toEqual([
    ["table.sent_not_started", "none", 20, false],
    ["cancel.started_charge", "optional", 0, true],
    ["cancel.started_no_charge", "required", 20, true],
  ]);
  expect(choices(started, queued)).toEqual([
    ["cancel.started_charge", "optional", 0, true],
    ["cancel.started_no_charge", "required", 20, true],
  ]);
  expect(choices(held, started)).toEqual([
    ["cancel.started_no_charge", "required", undefined, true],
  ]);
  expect(choices(held)).toEqual([["cancel.off_bill", "none", undefined, undefined]]);
});

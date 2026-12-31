import * as rules from "./cancel-answers.js";
import { describe, expect, it } from "vitest";
import type { CancellationRead } from "../api/line-cancel-types.js";
import {
  cancelAnswers,
  cancelAsksPreparation,
  cancelQuantityValid,
  cancelQuantityValue,
  cancelRemaining,
  cancelRowPortions,
  cancelStarted,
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
  ...over,
});
const options = (over: Partial<CancelFacts>, preparationStarted: boolean | null = null) =>
  cancelAnswers(
    { ...facts(over), preparationStarted: false },
    { quantity: cancelRemaining(facts(over)), preparationStarted },
  ).answers.map((a) => a.choice.outcome);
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
describe("cancelRowPortions, the count the dish's ⋮ sheet heads its row with", () => {
  it("counts a row's portions not yet cancelled, excluding served ones", () => {
    expect(cancelRowPortions(facts())).toBe("3");
    const served = read("settled");
    served.context.components[0]!.servedQuantity = "3.000";
    expect(cancelRowPortions(facts({ consent: served }))).toBeNull();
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

describe("cancellation choices", () => {
  it("offers only off-bill cancellation before preparation", () => {
    expect(options({})).toEqual(["remove_charge"]);
  });
  it("offers both money choices for started work", () => {
    expect(options({ consent: read("open", "started") })).toEqual(["keep_charge", "remove_charge"]);
    expect(
      cancelStarted(facts({ consent: read("open", "started") }), { preparationStarted: null }),
    ).toBe(true);
  });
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
  it("takes a started answer as started", () => {
    const consent = fired(read());
    expect(cancelStarted(facts({ consent }), { preparationStarted: true })).toBe(true);
    expect(options({ consent }, true)).toEqual(["keep_charge", "remove_charge"]);
  });
  it.each(["open", "settled"] as const)(
    "offers the unserved 2 on a partly served %s line",
    (status) => {
      const consent = {
        ...read(status, "started"),
        saleId: "sale",
        refundValue: { quantity: "3.000", gross: "10.00" },
      };
      consent.context.components[0]!.servedQuantity = "1.000";
      expect(Number(cancelRemaining(facts({ consent })))).toBe(2);
      expect(options({ consent })).toEqual(["keep_charge", "remove_charge"]);
    },
  );
  it("offers no paid cancellation for a wholly served dish", () => {
    const consent = read("settled", "started");
    consent.context.components[0]!.servedQuantity = "3.000";
    expect(options({ consent })).toEqual([]);
  });
  it("counts the uncancelled portions of a paid row", () => {
    expect(Number(cancelRemaining(facts({ consent: paidRow(), lineIds: rowIds })))).toBe(3);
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
    expect(options({ consent }, null)).toEqual(["remove_charge", "keep_charge", "remove_charge"]);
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
      "amount" in answer,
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
      answers: [["cancel.off_bill", false, "optional", "remove_charge", undefined]],
    });
  });
  it("fired and not started, unpaid: the three answers carry the kitchen's answer", () => {
    expect(summary({ consent: fired(read()) })).toEqual({
      asksStarted: true,
      answers: [
        ["table.sent_not_started", false, "optional", "remove_charge", false],
        ["cancel.started_charge", false, "optional", "keep_charge", true],
        ["cancel.started_no_charge", false, "required", "remove_charge", true],
      ],
    });
  });
  it("box says started: the two Started answers only, with no answer to send", () => {
    expect(summary({ consent: read("open", "started") })).toEqual({
      asksStarted: false,
      answers: [
        ["cancel.started_charge", false, "optional", "keep_charge", undefined],
        ["cancel.started_no_charge", false, "required", "remove_charge", undefined],
      ],
    });
  });
  it("staff said Started in Change…: no question, the two Started answers", () => {
    expect(summary({ consent: fired(read()), preparationStarted: true })).toEqual({
      asksStarted: false,
      answers: [
        ["cancel.started_charge", false, "optional", "keep_charge", true],
        ["cancel.started_no_charge", false, "required", "remove_charge", true],
      ],
    });
  });
  it("offers the same unpriced choices for unsent and started paid dishes", () => {
    for (const stage of ["not_started", "started"] as const) {
      expect(summary({ consent: read("settled", stage) }, "2")).toEqual(
        summary({ consent: read("open", stage) }, "2"),
      );
    }
  });
  it("uses the same kitchen answers on a fired paid dish", () => {
    const paid = { consent: fired(read("settled")) };
    const open = { consent: fired(read()) };
    expect(summary(paid)).toEqual(summary(open));
    expect(summary({ ...paid, preparationStarted: true })).toEqual(
      summary({ ...open, preparationStarted: true }),
    );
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

it("offers only answers valid for every selected row without prices", () => {
  const queued = answerFacts({ consent: fired(read()) });
  const started = answerFacts({ consent: read("open", "started") });
  const held = answerFacts({ consent: read() });
  const choices = (...rows: CancelAnswerFacts[]) =>
    rules
      .selectedAnswers(rows)
      .answers.map((a) => [a.words, a.reason, "amount" in a, a.choice.preparationStarted]);
  expect(choices(queued, queued)).toEqual([
    ["table.sent_not_started", "optional", false, false],
    ["cancel.started_charge", "optional", false, true],
    ["cancel.started_no_charge", "required", false, true],
  ]);
  expect(choices(started, queued)).toEqual([
    ["cancel.started_charge", "optional", false, true],
    ["cancel.started_no_charge", "required", false, true],
  ]);
  expect(choices(held, started)).toEqual([["cancel.started_no_charge", "required", false, true]]);
  expect(choices(held)).toEqual([["cancel.off_bill", "optional", false, undefined]]);
});

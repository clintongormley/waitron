import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "../i18n/t.js";
import type { GiveBackOutcome } from "../api/give-back-types.js";
import { GiveBackSession } from "../state/give-back.js";
import { afterCheck, givenSoFar, panelResult, savedStep, type Step } from "./give-back-steps.js";
import { CARD, SCOPE, fakeGiveBackApi } from "./give-back-dialog.test-helpers.js";

type Done = Extract<Step, { kind: "done" }>;

beforeEach(() => setLocale("en"));
afterEach(() => {
  setLocale("en");
  localStorage.clear();
});

const done = (outcome: GiveBackOutcome): Done => ({
  kind: "done",
  outcome,
  way: CARD.way,
  notice: null,
});
const answer = (parts: GiveBackOutcome["parts"], refusal: GiveBackOutcome["refusal"] = null) => ({
  parts,
  refusal,
  underWay: null,
  rest: null,
  replayed: false,
});
const said = (step: Done) => ({
  back: givenSoFar(step),
  title: panelResult(step, false, undefined),
});

// What the server answers an extra of €11.50 on a card that carried a €2.00 tip and was overpaid
// €9.50: the tip and the overpayment go back as two card refunds, the tip first.
describe("Give money back's ending for a tipped card's extra sent as two refunds", () => {
  it("tells €2.00 back and the rest not when the card company declined the overpayment's refund", () => {
    const step = done(
      answer(
        [
          { kind: "extra", amount: "2.00", state: "completed", refundId: "tip" },
          { kind: "extra", amount: "9.50", state: "failed", refundId: "overpayment" },
        ],
        { code: "give_back.refund_failed", params: {} },
      ),
    );

    expect(said(step)).toEqual({ back: "2.00", title: "give_back.result_partial" });
  });

  it("tells €2.00 back and the rest not once Check again finds the tip's refund made, the overpayment's never sent", () => {
    const step = done(
      answer([{ kind: "extra", amount: "2.00", state: "pending", refundId: "tip", left: "9.50" }]),
    );
    expect(said(step)).toEqual({ back: "0.00", title: "give_back.result_waiting" });

    const after = afterCheck(step, { state: "completed", preview: null });

    expect(said(after)).toEqual({ back: "2.00", title: "give_back.result_partial" });
  });

  it("tells €2.00 back while the overpayment's refund waits, then all of it or only the tip as the card company answers", () => {
    const step = done(
      answer([
        { kind: "extra", amount: "2.00", state: "completed", refundId: "tip" },
        { kind: "extra", amount: "9.50", state: "pending", refundId: "overpayment" },
      ]),
    );
    expect(said(step)).toEqual({ back: "2.00", title: "give_back.result_waiting" });

    expect(said(afterCheck(step, { state: "completed", preview: null }))).toEqual({
      back: "11.50",
      title: "give_back.refunded",
    });
    expect(said(afterCheck(step, { state: "failed" }))).toEqual({
      back: "2.00",
      title: "give_back.result_partial",
    });
  });

  it("keeps the overpayment never sent with the waiting tip, so the window opened again tells it too", async () => {
    const api = fakeGiveBackApi();
    api.giveBack.mockResolvedValueOnce(
      answer([{ kind: "extra", amount: "2.00", state: "pending", refundId: "tip", left: "9.50" }]),
    );
    const session = new GiveBackSession(SCOPE, api);
    await session.submit("sale-1", {
      request: { purpose: "extra", amount: "11.50", extra: "0.00", way: CARD.way },
      reasonId: "complaint",
      note: null,
      refundsSeen: [],
      expected: [{ kind: "extra", amount: "11.50", way: CARD.way }],
    });
    const reopened = savedStep(session.read("sale-1")) as Done;

    const after = afterCheck(reopened, { state: "completed", preview: null });

    expect(said(after)).toEqual({ back: "2.00", title: "give_back.result_partial" });
  });
});

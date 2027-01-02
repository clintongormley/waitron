import { counterError, tableWriteError } from "./refusal-errors.js";
import { errorText } from "../widgets/counter-error-message.js";
import { codeMessage } from "../i18n/codes.js";
import { formatMoney } from "@waitron/shared";
import type { PendingDiscountView } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import { balanceOf, line, paymentOf } from "../../test/bill-pay-app.js";
import type { BillPaymentView } from "../api/payments-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { NO_BOX_ANSWERING } from "../api/server-router.js";
import { pickedDishNames, pickLabel } from "../widgets/items-pay.js";
import {
  afterCheckAgain,
  chargedRefusal,
  confirmationOf,
  finishBalance,
  isLatestSend,
  itemsPayLines,
  payLines,
  paymentAsk,
  paymentNotRecorded,
  payWindowRows,
  refundOffered,
  refundSubmissionFor,
  refundableOf,
  refusalOf,
  submissionFor,
  unansweredAfter,
  type Confirmation,
  type PayMethod,
  type Submission,
} from "./bill-payment.js";
import { payPortionGroups } from "./items-paid.js";

describe("afterCheckAgain", () => {
  it.each([{ code: "network" }, { code: "sale.charged_not_recorded", reason: "partial_refund" }])(
    "notes that Check again came back with no outcome for %j",
    (refusal) => {
      expect(afterCheckAgain(refusal)).toEqual({ ...refusal, checkedAgain: true });
    },
  );

  it.each([
    { code: "sale.charged_not_recorded", reason: "disk_full" },
    { code: "sale.charged_not_recorded", reason: "clock_unusable" },
    { code: "sale.charged_not_recorded", reason: "clock_unconfirmed" },
    { code: "sale.charged_not_recorded", recoveryUrl: "/recovery/fiscal-conflict" },
  ])("leaves %j, which says what the payment waits for, as it is", (refusal) => {
    expect(afterCheckAgain(refusal)).toBe(refusal);
  });
});

describe("chargedRefusal", () => {
  const charged = (reason: string) => ({ code: "sale.charged_not_recorded", reason });

  it("keeps a first refusal as it is", () => {
    expect(chargedRefusal(undefined, charged("partial_refund"))).toEqual(charged("partial_refund"));
  });

  it("keeps a known charge over a refusal that says nothing of it", () => {
    const earlier = charged("disk_full");
    expect(chargedRefusal(earlier, { code: "storage.disk_full" })).toBe(earlier);
  });

  it("takes a later cause for the known charge, as a Check again that settled nothing", () => {
    expect(chargedRefusal(charged("disk_full"), charged("issuance_refused"))).toEqual({
      ...charged("issuance_refused"),
      checkedAgain: true,
    });
    expect(chargedRefusal(charged("partial_refund"), charged("disk_full"))).toEqual(
      charged("disk_full"),
    );
  });
});

describe("isLatestSend", () => {
  it("is true for the bill's current turn", () => {
    expect(isLatestSend(new Map([["wo-4", 2]]), "wo-4", 2)).toBe(true);
  });

  it("is false for an older turn of the bill", () => {
    expect(isLatestSend(new Map([["wo-4", 2]]), "wo-4", 1)).toBe(false);
  });

  it("does not count another bill's turn", () => {
    expect(isLatestSend(new Map([["wo-9", 1]]), "wo-4", 1)).toBe(false);
  });
});

describe("paymentAsk", () => {
  it("asks for the whole current bill as one share without an opening amount", () => {
    expect(paymentAsk({ kind: "whole" }, { method: "card", addedTip: "0" })).toEqual({
      expectedEdit: null,
      kind: "share",
      shareOf: 1,
      method: "card",
      addedTip: "0",
    });
  });
  it("chosen items are asked for as the whole of their own bill", () => {
    const pay = { method: "card", addedTip: "10.00" } as const;

    expect(
      paymentAsk(
        {
          kind: "items",
          picks: [
            { lineNo: 1, lineId: "l-1" },
            { lineNo: 3, lineId: "l-3", units: 2 },
          ],
        },
        pay,
      ),
    ).toEqual(paymentAsk({ kind: "whole" }, pay));
  });

  it("asks for a contribution with the cash handed over", () => {
    expect(
      paymentAsk({ kind: "contribution", amount: "25.00" }, { method: "cash", tendered: "50.00" }),
    ).toEqual({
      expectedEdit: null,
      kind: "contribution",
      amount: "25.00",
      method: "cash",
      tendered: "50.00",
    });
  });

  it("asks for an equal share by how many people are still to pay, leaving the share to the server", () => {
    expect(paymentAsk({ kind: "share", shareOf: 3 }, { method: "card" })).toEqual({
      expectedEdit: null,
      kind: "share",
      shareOf: 3,
      method: "card",
    });
  });

  it("takes no tip on cash", () => {
    // @ts-expect-error Cash carries no tip: the guest's tip goes in the tip jar, outside Waitron.
    const pay: PayMethod = { method: "cash", tendered: "50.00", addedTip: "10.00" };

    expect(paymentAsk({ kind: "contribution", amount: "40.00" }, pay)).toEqual({
      expectedEdit: null,
      kind: "contribution",
      amount: "40.00",
      method: "cash",
      tendered: "50.00",
    });
  });

  it("carries a tip the payer adds on a card", () => {
    expect(
      paymentAsk({ kind: "contribution", amount: "40.00" }, { method: "card", addedTip: "10.00" }),
    ).toEqual({
      expectedEdit: null,
      kind: "contribution",
      amount: "40.00",
      method: "card",
      addedTip: "10.00",
    });
    expect(
      paymentAsk(
        { kind: "items", picks: [{ lineNo: 2, lineId: "l-2" }] },
        { method: "card", addedTip: "10.00" },
      ),
    ).toEqual({
      expectedEdit: null,
      kind: "share",
      shareOf: 1,
      method: "card",
      addedTip: "10.00",
    });
  });
});

describe("confirmationOf", () => {
  const ask = paymentAsk(
    { kind: "items", picks: [{ lineNo: 1, lineId: "l-1" }] },
    { method: "card" },
  );

  it("sends the applied amount and tip the operator was shown", () => {
    expect(
      confirmationOf(
        ask,
        {
          kind: "allocated",
          applied: "40.00",
          tip: "0.00",
          change: null,
          charged: "40.00",
        },
        { entry: "manual" },
      ),
    ).toEqual({ ...ask, applied: "40.00", tip: "0.00", entry: "manual" });
  });

  it("sends cash with no card entry", () => {
    const cash = paymentAsk({ kind: "share", shareOf: 2 }, { method: "cash", tendered: "20.00" });

    expect(
      confirmationOf(cash, {
        kind: "allocated",
        applied: "15.00",
        tip: "0.00",
        change: "5.00",
        charged: null,
      }),
    ).toEqual({ ...cash, applied: "15.00", tip: "0.00" });
  });
});

describe("the submission id of a confirmation", () => {
  const tenEuros = confirmationOf(
    paymentAsk({ kind: "contribution", amount: "10.00" }, { method: "cash", tendered: "10.00" }),
    {
      kind: "allocated",
      applied: "10.00",
      tip: "0.00",
      change: "0.00",
      charged: null,
    },
  );
  const ids = (...values: string[]) => {
    const queue = [...values];
    return () => queue.shift()!;
  };
  const noAnswer = new TypeError("Failed to fetch");

  it.each([
    { code: "server.internal", status: 502 },
    { code: "server.internal", status: 404 },
    { status: 500 },
    {},
  ])("holds a first uncertain server answer %j before another identical payment", (error) => {
    const first = submissionFor("wo-1", tenEuros, null, ids("sub-1"));
    const unanswered = unansweredAfter(first, error);

    expect(submissionFor("wo-1", tenEuros, unanswered, ids("sub-2")).request.submissionId).toBe(
      "sub-1",
    );
    expect(unanswered?.unconfirmed).toBe(true);
  });

  it("keeps an ordinary coded refusal editable, and holds a refund after a server error", () => {
    const sent = submissionFor("wo-1", tenEuros, null, ids("sub-1"));
    expect(unansweredAfter(sent, { code: "bill.tip_not_allowed", status: 409 })).toEqual(sent);
    expect(unansweredAfter(sent, { code: "bill.tip_not_allowed", status: "502" })).toEqual(sent);
    expect(unansweredAfter(sent, { code: "menu.reset_required", status: 500 })).toEqual(sent);
    expect(unansweredAfter(sent, { code: "menu.reset_required", status: 500 }, true)).toEqual(sent);
    const refund = refundSubmissionFor(
      "wo-1",
      "payment-1",
      { appliedAmount: "10.00", tipAmount: "0.00", reason: "Wrong bill" },
      null,
      () => "refund-1",
    );
    expect(unansweredAfter(refund, { code: "server.internal", status: 502 })).toEqual({
      ...refund,
      unconfirmed: true,
    });
  });

  it("is fresh for a first confirmation, and travels with it", () => {
    const sent = submissionFor("wo-1", tenEuros, null, ids("sub-1"));

    expect(sent.request).toEqual({ ...tenEuros, submissionId: "sub-1" });
    expect(sent.key).toBe(JSON.stringify(["wo-1", { ...tenEuros, expectedEdit: undefined }]));
  });

  it("is reused when the same confirmation is sent again after it got no answer", () => {
    const first = submissionFor("wo-1", tenEuros, null, ids("sub-1", "sub-2"));
    const unanswered = unansweredAfter(first, noAnswer);

    expect(submissionFor("wo-1", tenEuros, unanswered, ids("sub-2")).request.submissionId).toBe(
      "sub-1",
    );
  });

  // The bottle: three people each hand over €10.00 for the same bill, and each is its own payment.
  it("is fresh for each of three identical payments that were answered", () => {
    const mint = ids("sub-1", "sub-2", "sub-3");
    let unanswered: Submission | null = null;
    const sentIds: string[] = [];
    for (let payer = 0; payer < 3; payer += 1) {
      const sent: Submission = submissionFor("wo-1", tenEuros, unanswered, mint);
      sentIds.push(sent.request.submissionId);
      unanswered = unansweredAfter(sent);
    }

    expect(sentIds).toEqual(["sub-1", "sub-2", "sub-3"]);
  });

  it("lets a payment that got no answer go once a send of it is refused for its removed card machine", () => {
    const first = submissionFor("wo-1", tenEuros, null, ids("sub-1"));
    const unanswered = unansweredAfter(first, noAnswer)!;
    expect(unanswered.unconfirmed).toBe(true);
    expect(
      unansweredAfter(
        unanswered,
        { code: "management.request_invalid", field: "otherCardMachineId", status: 400 },
        true,
      ),
    ).toBeNull();
  });

  it("is kept after a refusal, which does not say what became of the send that got no answer", () => {
    const first = submissionFor("wo-1", tenEuros, null, ids("sub-1"));
    const kept = unansweredAfter(first, { code: "server.internal", status: 503 });

    expect(submissionFor("wo-1", tenEuros, kept, ids("sub-2")).request.submissionId).toBe("sub-1");
  });

  it("is not held as unconfirmed after a handover refusal, which the box answers before any route runs", () => {
    const first = submissionFor("wo-1", tenEuros, null, ids("sub-1"));

    expect(unansweredAfter(first, { code: "handover.stepping_down", status: 503 })).toEqual(first);
  });

  it("stays unconfirmed after a handover refusal when an earlier send got no answer", () => {
    const first = submissionFor("wo-1", tenEuros, null, ids("sub-1"));
    const unanswered = unansweredAfter(first, noAnswer)!;

    expect(
      unansweredAfter(unanswered, { code: "handover.stepping_down", status: 503 })?.unconfirmed,
    ).toBe(true);
  });

  it("stays unconfirmed after a handover refusal when an earlier attempt of the same send got no answer", () => {
    const first = submissionFor("wo-1", tenEuros, null, ids("sub-1"));

    expect(unansweredAfter(first, { code: "handover.stepping_down", status: 503 }, true)).toEqual({
      ...first,
      unconfirmed: true,
    });
  });

  const tillsOwnRefusal = { code: NO_BOX_ANSWERING, status: 503 };
  const refundOf = () =>
    refundSubmissionFor(
      "wo-1",
      "payment-1",
      { appliedAmount: "10.00", tipAmount: "0.00", reason: "Wrong bill" },
      null,
      () => "refund-1",
    );

  it.each([
    ["payment", () => submissionFor("wo-1", tenEuros, null, ids("sub-1"))],
    ["refund", refundOf],
  ] as const)(
    "keeps a %s the till refused itself while no box answered, which reached no box, without holding it as unconfirmed",
    (_kind, first) => {
      const sent = first();
      expect(unansweredAfter(sent, tillsOwnRefusal)).toEqual(sent);
    },
  );

  it.each([
    ["payment", () => submissionFor("wo-1", tenEuros, null, ids("sub-1"))],
    ["refund", refundOf],
  ] as const)(
    "holds a %s as unconfirmed when the till refused it itself after an earlier attempt of the same send got no answer",
    (_kind, first) => {
      const sent = first();
      expect(unansweredAfter(sent, tillsOwnRefusal, true)).toEqual({ ...sent, unconfirmed: true });
    },
  );

  it("is fresh after the device changed profile, whose refusal fails the payment recorded under the id", () => {
    const first = submissionFor("wo-1", tenEuros, null, ids("sub-1"));
    const unanswered = unansweredAfter(first, { code: "device.profile_changed", status: 409 });

    expect(unanswered).toBeNull();
    expect(submissionFor("wo-1", tenEuros, unanswered, ids("sub-2")).request.submissionId).toBe(
      "sub-2",
    );
    const forbidden = unansweredAfter(first, { code: "device.forbidden_action", status: 403 });
    expect(submissionFor("wo-1", tenEuros, forbidden, ids("sub-3")).request.submissionId).toBe(
      "sub-1",
    );
  });

  it.each(["reader.not_held", "reader.payment_in_progress"])(
    "is fresh after %s, whose refusal at the payment's start fails the payment recorded under the id",
    (code) => {
      const first = submissionFor("wo-1", tenEuros, null, ids("sub-1"));
      const unanswered = unansweredAfter(first, { code, status: 409 });

      expect(unanswered).toBeNull();
      expect(submissionFor("wo-1", tenEuros, unanswered, ids("sub-2")).request.submissionId).toBe(
        "sub-2",
      );
    },
  );

  it("is fresh once the server says the id is taken by another request", () => {
    const first = submissionFor("wo-1", tenEuros, null, ids("sub-1"));
    const unanswered = unansweredAfter(first, { code: "submission.id_reused", status: 409 });

    expect(unanswered).toBeNull();
    expect(submissionFor("wo-1", tenEuros, unanswered, ids("sub-2")).request.submissionId).toBe(
      "sub-2",
    );
  });

  it("reconciles the original unknown payment before using a different confirmation", () => {
    const unanswered = unansweredAfter(
      submissionFor("wo-1", tenEuros, null, ids("sub-1")),
      noAnswer,
    );
    const moreCash = { ...tenEuros, tendered: "20.00" };

    expect(submissionFor("wo-1", moreCash, unanswered, ids("sub-2")).request).toEqual({
      ...tenEuros,
      submissionId: "sub-1",
    });
  });

  it("retains the complete unknown payment across an ownership refresh", () => {
    const original = {
      ...tenEuros,
      expectedEdit: { billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null },
    };
    const first = submissionFor("wo-1", original, null, ids("sub-1"));
    const unanswered = unansweredAfter(first, noAnswer);
    const refreshed = {
      ...original,
      expectedEdit: { billId: "wo-1", editorVersion: 4, draftId: null, draftRevision: null },
      amount: "30.00",
      applied: "30.00",
    };

    expect(submissionFor("wo-1", refreshed, unanswered, ids("sub-2")).request).toEqual({
      ...original,
      submissionId: "sub-1",
    });
    expect(submissionFor("wo-1", refreshed, null, ids("sub-2")).request).toEqual({
      ...refreshed,
      submissionId: "sub-2",
    });
  });

  it("retains the original complete body when ownership changes after an authorization refusal", () => {
    const original = {
      ...tenEuros,
      expectedEdit: { billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null },
    };
    const first = submissionFor("wo-1", original, null, ids("sub-1"));
    const refused = unansweredAfter(first, { code: "session.expired", status: 401 });
    const refreshed = {
      ...original,
      expectedEdit: { billId: "wo-1", editorVersion: 4, draftId: null, draftRevision: null },
    };

    expect(submissionFor("wo-1", refreshed, refused, ids("sub-2")).request).toEqual({
      ...original,
      submissionId: "sub-1",
    });
  });

  it("is fresh for the same confirmation on another bill", () => {
    const unanswered = unansweredAfter(
      submissionFor("wo-1", tenEuros, null, ids("sub-1")),
      noAnswer,
    );

    expect(submissionFor("wo-2", tenEuros, unanswered, ids("sub-2")).request.submissionId).toBe(
      "sub-2",
    );
  });

  it.each([
    "draft.out_of_date",
    "draft.taken_over",
    "bill.unsent_dishes",
    "bill.allocation_changed",
    "invoice.choice_changed",
  ])(
    "uses a fresh explicit payment after an initial %s refusal or a confirmed refusal of its unknown retry",
    (code) => {
      const original = {
        ...tenEuros,
        expectedEdit: {
          billId: "wo-1",
          editorVersion: 2,
          draftId: null,
          draftRevision: null,
        },
      };
      const first = submissionFor("wo-1", original, null, ids("sub-1"));
      const refused = unansweredAfter(first, { code, status: 409 });
      expect(refused).toBeNull();
      const refreshed = {
        ...original,
        expectedEdit: {
          billId: "wo-1",
          editorVersion: 4,
          draftId: null,
          draftRevision: null,
        },
      };
      expect(submissionFor("wo-1", refreshed, refused, ids("sub-2")).request).toEqual({
        ...refreshed,
        submissionId: "sub-2",
      });

      const unknown = unansweredAfter(first, noAnswer)!;
      const refusedRetry = unansweredAfter(unknown, { code, status: 409 });
      expect(refusedRetry).toBeNull();
      expect(submissionFor("wo-1", refreshed, refusedRetry, ids("sub-2")).request).toEqual({
        ...refreshed,
        submissionId: "sub-2",
      });
    },
  );

  it("is a new random id each time when no minting is given", () => {
    const first = submissionFor("wo-1", tenEuros, null).request.submissionId;
    const second = submissionFor("wo-1", tenEuros, null).request.submissionId;

    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
  });
});

it.each(["draft.out_of_date", "draft.taken_over", "bill.unsent_dishes"])(
  "retains a refund submission after an unrelated ownership refusal %s",
  (code) => {
    const sent = refundSubmissionFor(
      "wo-1",
      "payment-1",
      {
        appliedAmount: "10.00",
        tipAmount: "0.00",
        reason: "Wrong bill",
      },
      null,
      () => "refund-sub-1",
    );
    expect(unansweredAfter(sent, { code, status: 409 })).toEqual(sent);
  },
);

describe("refusalOf", () => {
  it("keeps the discounts a no-longer-applies refusal names, for the Check the discount sheet", () => {
    const discount = {
      discountId: "d-50",
      why: "set_menu_gone",
      on: { kind: "set_menu", targetName: "Set lunch" },
      action: "discount_percent",
      percentBp: 5000,
      amount: null,
    };
    expect(
      refusalOf({
        code: "adjustment.no_longer_applies",
        status: 409,
        workingOrderId: "wo-4",
        discounts: [discount, "not a discount"],
      }),
    ).toEqual({
      code: "adjustment.no_longer_applies",
      workingOrderId: "wo-4",
      discounts: [discount],
    });
    expect(refusalOf({ code: "adjustment.no_longer_applies", discounts: "d-50" })).toEqual({
      code: "adjustment.no_longer_applies",
    });
  });

  it("keeps the code, and the field and most chargeable when the refusal names them as text", () => {
    expect(
      refusalOf({
        code: "bill.tip_not_allowed",
        status: 409,
        field: "addedTip",
        chargeable: "40.00",
      }),
    ).toEqual({ code: "bill.tip_not_allowed", field: "addedTip", chargeable: "40.00" });
    expect(refusalOf({ code: "management.request_invalid", field: 3, chargeable: 40 })).toEqual({
      code: "management.request_invalid",
    });
  });

  it("keeps the ticket number a payment on account's refusal names, as text only", () => {
    expect(
      refusalOf({ code: "bill.refund_of_advance", status: 409, invoiceNumber: "A/12" }),
    ).toEqual({ code: "bill.refund_of_advance", invoiceNumber: "A/12" });
    expect(refusalOf({ code: "bill.refund_of_advance", invoiceNumber: 12 })).toEqual({
      code: "bill.refund_of_advance",
    });
  });

  it("keeps the table's receipt number and whether its bill is still being paid or will be reopened", () => {
    expect(
      refusalOf({
        code: "advance.taken_off_final_invoice",
        status: 409,
        invoiceNumber: "A/45",
        finalMoneyLeft: "0.00",
      }),
    ).toEqual({
      code: "advance.taken_off_final_invoice",
      invoiceNumber: "A/45",
    });
    expect(
      refusalOf({
        code: "advance.taken_off_final_invoice",
        finalMoneyLeft: "50.00",
        finalNotFullyPaid: true,
      }),
    ).toEqual({
      code: "advance.taken_off_final_invoice",
      finalNotFullyPaid: true,
    });
    expect(
      refusalOf({
        code: "advance.taken_off_final_invoice",
        finalMoneyLeft: "0.00",
        reopenBill: true,
      }),
    ).toEqual({
      code: "advance.taken_off_final_invoice",
      reopenBill: true,
    });
    expect(refusalOf({ code: "advance.taken_off_final_invoice", reopenBill: "yes" })).toEqual({
      code: "advance.taken_off_final_invoice",
    });
    expect(
      refusalOf({
        code: "advance.taken_off_final_invoice",
        finalNotFullyPaid: "yes",
        moneyLeft: 0,
      }),
    ).toEqual({ code: "advance.taken_off_final_invoice" });
  });

  it("keeps the money a refund that must wait names, and the payment on account holding it, as text only", () => {
    expect(
      refusalOf({ code: "invoice_correction.own_money_left", status: 409, money: "39.50" }),
    ).toEqual({ code: "invoice_correction.own_money_left", money: "39.50" });
    expect(
      refusalOf({
        code: "invoice_correction.advance_money_left",
        status: 409,
        money: "22.00",
        invoiceNumber: "A/90",
      }),
    ).toEqual({
      code: "invoice_correction.advance_money_left",
      money: "22.00",
      invoiceNumber: "A/90",
    });
    expect(refusalOf({ code: "invoice_correction.own_money_left", money: 39.5 })).toEqual({
      code: "invoice_correction.own_money_left",
    });
  });

  it("keeps the permission a refusal names as text", () => {
    expect(
      refusalOf({ code: "authorization.not_permitted", status: 403, permission: "sale.refund" }),
    ).toEqual({ code: "authorization.not_permitted", permission: "sale.refund" });
    expect(refusalOf({ code: "authorization.not_permitted", permission: 7 })).toEqual({
      code: "authorization.not_permitted",
    });
  });

  it("keeps the clock reading and the cause a refusal names, only when each has its own type", () => {
    expect(
      refusalOf({
        code: "clock.unusable",
        status: 409,
        clockAt: "2001-01-01T11:00:00.000Z",
        offsetMinutes: 60,
      }),
    ).toEqual({ code: "clock.unusable", clockAt: "2001-01-01T11:00:00.000Z", offsetMinutes: 60 });
    expect(
      refusalOf({ code: "sale.charged_not_recorded", status: 507, reason: "disk_full" }),
    ).toEqual({ code: "sale.charged_not_recorded", reason: "disk_full" });
    expect(
      refusalOf({ code: "clock.unusable", clockAt: 978346800000, offsetMinutes: "60", reason: 1 }),
    ).toEqual({ code: "clock.unusable" });
  });

  it("reads a refusal with no code of its own as the server's internal error", () => {
    expect(refusalOf({ status: 500 })).toEqual({ code: "server.internal" });
    expect(refusalOf({ code: 20 })).toEqual({ code: "server.internal" });
  });

  it("says a request that changes the bill and got no answer may have been made", () => {
    expect(refusalOf(new TypeError("Failed to fetch"))).toEqual({ code: "network" });
    expect(refusalOf(new DOMException("aborted", "AbortError"))).toEqual({ code: "network" });
  });

  it("reads no answer to a request that changes nothing as the server's internal error", () => {
    expect(refusalOf(new TypeError("Failed to fetch"), false)).toEqual({
      code: "server.internal",
    });
  });
});

describe("payLines", () => {
  const row = (over: Partial<TabLine>): TabLine => ({
    customerName: "Customer name",
    changesAfterSending: null,
    stationId: null,
    movable: false,
    id: `line-${over.lineNo}`,
    lineNo: 1,
    productId: "p",
    quantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "1.00",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: null,
    groupId: null,
    note: null,
    listId: null,
    menuItemId: null,
    parentProductId: null,
    ...over,
  });

  it("offers a dish with a measured extra at the box's price", () => {
    const lines = [
      row({ lineNo: 1, name: "Burger", unitPriceGross: "10.00" }),
      row({
        lineNo: 2,
        name: "Cheese",
        quantity: "50.000",
        priceQuantity: "50.000",
        unitPriceGross: "1.20",
        parentLineNo: 1,
      }),
    ];

    expect(payLines(lines, (line) => line.name!, undefined)[0]!.total).toBe("11.20");
  });

  it("offers each dish with its extras, a unit at a time only when sold by the unit, in several units, with no extras", () => {
    const lines = [
      row({ lineNo: 1, name: "Beer", quantity: "3.000", unitPriceGross: "3.00" }),
      row({ lineNo: 2, name: "Burger", quantity: "2.000", unitPriceGross: "10.00" }),
      row({
        lineNo: 3,
        name: "Cheese",
        quantity: "4.000",
        unitPriceGross: "0.75",
        parentLineNo: 2,
      }),
      row({ lineNo: 4, name: "Ham", quantity: "0.250", unitPrecision: 3, unitPriceGross: "40.00" }),
      row({
        lineNo: 6,
        name: "Juice",
        quantity: "250.000",
        priceQuantity: "100.000",
        unitPriceGross: "1.20",
        countsWholePortions: false,
        unitName: { en: "ml" },
      }),
      row({ lineNo: 5, name: "Tiramisu", unitPriceGross: "6.00" }),
    ];

    const pay = payLines(lines, (line) => line.name!, undefined);
    const juice = pay.find((line) => line.name === "Juice")!;
    expect(pickedDishNames([juice], new Map([[6, 1]]))).toBe("Juice\u00a0250\u00a0ml");
    expect(pickLabel(juice, 1)).toBe("Juice\u00a0250\u00a0ml");
    expect(pay).toEqual([
      {
        lineNo: 1,
        lineId: "line-1",
        name: "Beer",
        quantity: "3",
        total: "9.00",
        unitTotal: "3.00",
      },
      {
        lineNo: 2,
        lineId: "line-2",
        name: "Burger",
        description: ["Cheese\u00a0×\u00a02"],
        quantity: "2",
        total: "23.00",
        unitTotal: null,
      },
      {
        lineNo: 4,
        lineId: "line-4",
        name: "Ham",
        quantity: "0.25",
        total: "10.00",
        unitTotal: null,
      },
      {
        lineNo: 6,
        lineId: "line-6",
        name: "Juice",
        quantity: "250",
        unitName: { en: "ml" },
        total: "3.00",
        unitTotal: null,
      },
      {
        lineNo: 5,
        lineId: "line-5",
        name: "Tiramisu",
        quantity: "1",
        total: "6.00",
        unitTotal: null,
      },
    ]);
  });
});

it("keeps the code of Waitron's own unit on a dish to pay for", () => {
  const ham = {
    ...line({ name: "Ham", quantity: "0.200", unitPrecision: 3, unitPriceGross: "90.00" }),
    unitName: { en: "kg" },
    hardwareUnit: "kg" as const,
  };
  const [pay] = payLines([ham], ({ name }) => name!, undefined);
  expect(pay).toMatchObject({ quantity: "0.2", total: "18.00", hardwareUnit: "kg" });
  expect(pickLabel(pay!, 1)).toBe("Ham\u00a0200\u00a0g");
});

describe("A1762 Pay for items: two Croquettes, one made free", () => {
  const croquette = (lineNo: number): TabLine => ({
    customerName: "Croquettes",
    changesAfterSending: null,
    stationId: "kitchen",
    movable: true,
    id: `line-${lineNo}`,
    lineNo,
    productId: "croquettes",
    name: "Croquettes",
    quantity: "1.000",
    priceQuantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "3.33",
    servedAt: null,
    courseId: null,
    sentAt: "2026-12-07T12:00:00.000Z",
    firedAt: null,
    state: null,
    groupId: null,
    note: null,
    listId: null,
    menuItemId: "offer-croquettes",
    parentProductId: null,
    portion: true,
  });
  const free = (lineIds: string[]): PendingDiscountView => ({
    id: "d1",
    lines: lineIds.map((lineId) => ({ lineId, takes: "3.33" })),
    target: { kind: "line", lineId: lineIds[0]! },
    action: "comp",
    percentBp: null,
    amount: null,
    takes: "3.33",
    holds: "yes",
    origin: "given",
    reasonName: "Free",
  });
  const lines = [croquette(1), croquette(2)];
  const noSetMenus = { copies: [], recorded: {}, setMenus: [], dishes: [], exact: true };
  const rows = (discounts: PendingDiscountView[], setMenus?: typeof noSetMenus) =>
    payPortionGroups(itemsPayLines(lines, (line) => line.name!, setMenus, discounts)).map((group) =>
      group.map(({ lineId }) => lineId),
    );

  it("offers the free portion and the charged one as two rows, with or without set menus", () => {
    expect(rows([free(["line-1"])])).toEqual([["line-1"], ["line-2"]]);
    expect(rows([free(["line-1"])], noSetMenus)).toEqual([["line-1"], ["line-2"]]);
  });

  it("offers two portions both made free as one row", () => {
    expect(rows([free(["line-1", "line-2"])])).toEqual([["line-1", "line-2"]]);
    expect(rows([free(["line-1", "line-2"])], noSetMenus)).toEqual([["line-1", "line-2"]]);
  });

  it("the Pay window offers them as two rows to pay for, and as one row to refund", () => {
    const shown = (refunding: boolean) =>
      payPortionGroups(payWindowRows(refunding, lines, undefined, [free(["line-1"])])).map(
        (group) => group.map(({ lineId }) => lineId),
      );
    expect(shown(false)).toEqual([["line-1"], ["line-2"]]);
    expect(shown(true)).toEqual([["line-1", "line-2"]]);
  });

  const owed = (discounts: PendingDiscountView[], refunding = false) =>
    payWindowRows(refunding, lines, undefined, discounts).map(({ total, owed }) => [total, owed]);

  it("gives each row to pay for what is left on it once its held line discounts are taken off", () => {
    expect(owed([free(["line-1"])])).toEqual([
      ["3.33", "0.00"],
      ["3.33", undefined],
    ]);
    const tenPercent = { ...free(["line-2"]), lines: [{ lineId: "line-2", takes: "0.33" }] };
    expect(owed([tenPercent])).toEqual([
      ["3.33", undefined],
      ["3.33", "3.00"],
    ]);
    expect(owed([])).toEqual([
      ["3.33", undefined],
      ["3.33", undefined],
    ]);
    const overTaken = { ...free(["line-1"]), lines: [{ lineId: "line-1", takes: "5.00" }] };
    expect(owed([overTaken])[0]).toEqual(["3.33", "0.00"]);
  });

  it("leaves a row's own amount at its price for whole-bill discounts and refunds", () => {
    const wholeBill: PendingDiscountView = { ...free(["line-1"]), target: { kind: "bill" } };
    expect(owed([wholeBill])).toEqual([
      ["3.33", undefined],
      ["3.33", undefined],
    ]);
    expect(owed([free(["line-1"])], true)).toEqual([
      ["3.33", undefined],
      ["3.33", undefined],
    ]);
  });

  it("keeps a portion a shared fixed discount takes whole apart from one it leaves owing", () => {
    const burgers = [1, 2].map((lineNo) => ({
      ...croquette(lineNo),
      name: "Burger",
      unitPriceGross: "12.00",
    }));
    const fixed: PendingDiscountView = {
      ...free(["line-1", "line-2"]),
      action: "discount_amount",
      amount: "23.99",
      takes: "23.99",
      lines: [
        { lineId: "line-1", takes: "12.00" },
        { lineId: "line-2", takes: "11.99" },
      ],
    };
    const shown = itemsPayLines(burgers, (line) => line.name!, undefined, [fixed]);
    expect(
      payPortionGroups(shown).map((group) => group.map(({ lineId, owed }) => [lineId, owed])),
    ).toEqual([[["line-1", "0.00"]], [["line-2", "0.01"]]]);
  });
});

describe("a payment's refunds", () => {
  const payment = (over: Partial<BillPaymentView> = {}): BillPaymentView => ({
    id: "pay-1",
    submissionId: "sub-1",
    kind: "contribution",
    shareOf: null,
    method: "card",
    entry: "reader",
    applied: "40.00",
    tip: "5.00",
    tendered: null,
    change: null,
    state: "received",
    createdAt: "2026-09-30T20:00:00.000Z",
    receivedAt: "2026-09-30T20:00:00.000Z",
    refunds: [],
    ...over,
  });
  const refund = (
    appliedAmount: string,
    tipAmount: string,
    state: "pending" | "completed" | "failed",
  ) => ({
    id: `r-${appliedAmount}-${state}`,
    paymentId: "pay-1",
    submissionId: `s-${appliedAmount}-${state}`,
    appliedAmount,
    tipAmount,
    reason: "Mal cobrado",
    state,
    createdAt: "2026-09-30T20:10:00.000Z",
    completedAt: null,
  });

  it("leaves to give back what the payment took less its completed refunds, a failed one given back nothing", () => {
    const refunded = payment({
      refunds: [refund("10.00", "0.00", "completed"), refund("5.00", "0.00", "failed")],
    });

    expect(refundableOf(payment())).toEqual({ applied: "40.00", tip: "5.00" });
    expect(refundableOf(refunded)).toEqual({ applied: "30.00", tip: "5.00" });
  });

  it("leaves to give back of a payment on account what is left of it less what a plain refund gave back", () => {
    const advance = payment({
      hasTicket: true,
      saleId: "advance-sale",
      left: "30.00",
      tipLeft: "2.00",
    });
    expect(refundableOf({ ...advance, givenBack: "20.00" })).toEqual({
      applied: "10.00",
      tip: "2.00",
    });
    expect(refundableOf({ ...advance, givenBack: "0.00" })).toEqual({
      applied: "30.00",
      tip: "2.00",
    });
    expect(refundOffered({ ...advance, tipLeft: "0.00", givenBack: "30.00" }, "placed")).toBe(
      false,
    );
  });

  it("offers a refund of a received payment on a sent or presented bill, as on an open one, and none on an abandoned bill", () => {
    expect(refundOffered(payment(), "placed")).toBe(true);
    expect(refundOffered(payment({ state: "pending" }), "placed")).toBe(false);
    expect(
      refundOffered(payment({ refunds: [refund("10.00", "0.00", "pending")] }), "placed"),
    ).toBe(false);
    expect(refundOffered(payment(), "abandoned")).toBe(false);
  });

  it("offers a refund only of a received payment on an open bill with money left on it and no refund waiting, and none on a settled bill", () => {
    expect(refundOffered(payment(), "open")).toBe(true);
    expect(refundOffered(payment({ state: "pending" }), "open")).toBe(false);
    expect(refundOffered(payment({ state: "declined" }), "open")).toBe(false);
    expect(refundOffered(payment(), "settled")).toBe(false);
    expect(
      refundOffered(payment({ refunds: [refund("40.00", "5.00", "completed")] }), "open"),
    ).toBe(false);
    expect(refundOffered(payment({ refunds: [refund("10.00", "0.00", "pending")] }), "open")).toBe(
      false,
    );
  });

  it("offers a refund of a received payment on a settled bill when asked for a closed one, and still none on an abandoned bill", () => {
    expect(refundOffered(payment(), "settled", { closed: true })).toBe(true);
    expect(refundOffered(payment(), "open", { closed: true })).toBe(true);
    expect(refundOffered(payment(), "abandoned", { closed: true })).toBe(false);
    expect(refundOffered(payment({ state: "pending" }), "settled", { closed: true })).toBe(false);
    expect(
      refundOffered(payment({ refunds: [refund("10.00", "0.00", "pending")] }), "settled", {
        closed: true,
      }),
    ).toBe(false);
  });

  it("sends a refund that got no answer again under its submission id, and a new one under a fresh id", () => {
    const ask = { appliedAmount: "10.00", tipAmount: "0.00", reason: "Mal cobrado" };
    const mint = (() => {
      const queue = ["sub-1", "sub-2", "sub-3"];
      return () => queue.shift()!;
    })();

    const first = refundSubmissionFor("wo-1", "pay-1", ask, null, mint);
    const again = refundSubmissionFor(
      "wo-1",
      "pay-1",
      ask,
      unansweredAfter(first, new TypeError("Failed to fetch")),
      mint,
    );
    const confirmed = refundSubmissionFor(
      "wo-1",
      "pay-1",
      { ...ask, manualConfirmed: true },
      unansweredAfter(again, new TypeError("Failed to fetch")),
      mint,
    );
    const otherPayment = refundSubmissionFor(
      "wo-1",
      "pay-2",
      ask,
      unansweredAfter(first, new TypeError("Failed to fetch")),
      mint,
    );

    expect(first.request).toEqual({ ...ask, submissionId: "sub-1" });
    expect(first.key).toBe(JSON.stringify(["wo-1", "pay-1", ask]));
    expect(again.request.submissionId).toBe("sub-1");
    expect(confirmed.request).toEqual({ ...ask, manualConfirmed: true, submissionId: "sub-2" });
    expect(otherPayment.request.submissionId).toBe("sub-3");
  });

  it("holds a refund as unconfirmed after a handover refusal only when an earlier attempt of the same send got no answer", () => {
    const refund = refundSubmissionFor(
      "wo-1",
      "pay-1",
      { appliedAmount: "10.00", tipAmount: "0.00", reason: "Wrong bill" },
      null,
      () => "sub-1",
    );
    const steppingDown = { code: "handover.stepping_down", status: 503 };

    const lost = { ...refund, unconfirmed: true };
    expect(unansweredAfter(lost, { code: "drawer.assignment_changed" })).toBeNull();
    expect(unansweredAfter(refund, steppingDown)).toEqual(refund);
    expect(unansweredAfter(refund, steppingDown, true)).toEqual({ ...refund, unconfirmed: true });
  });
});

describe("Pay for items in the bill payment state", () => {
  const row = (lineNo: number, name: string): TabLine => ({
    customerName: "Customer name",
    changesAfterSending: null,
    stationId: null,
    movable: false,
    id: `id-${name}`,
    lineNo,
    name,
    productId: "p",
    quantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "4.00",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: null,
    groupId: null,
    note: null,
    listId: null,
    menuItemId: null,
    parentProductId: null,
  });

  it("payLines names each line's id", () => {
    expect(
      payLines([row(1, "Flan"), row(2, "Coffee")], (line) => line.name!, undefined).map((line) => [
        line.lineNo,
        line.lineId,
      ]),
    ).toEqual([
      [1, "id-Flan"],
      [2, "id-Coffee"],
    ]);
  });

  it("the same items payment confirmed again after a reread keeps its submission id", () => {
    const edit = (editorVersion: number) => ({
      billId: "wo-1",
      editorVersion,
      draftId: null,
      draftRevision: null,
    });
    const confirmed = (editorVersion: number, partyRevision: number): Confirmation => ({
      ...confirmationOf(
        paymentAsk(
          { kind: "items", picks: [{ lineNo: 1, lineId: "id-Flan" }] },
          { method: "card" },
          edit(editorVersion),
        ),
        {
          kind: "allocated",
          applied: "4.00",
          tip: "0.00",
          change: null,
          charged: "4.00",
        },
      ),
      items: {
        picks: [{ lineId: "id-Flan" }],
        expectedEdits: [edit(editorVersion)],
        expectedPartyRevision: partyRevision,
        partyId: "v1",
      },
    });
    const first = submissionFor("wo-1", confirmed(2, 3), null, () => "sub-1");
    const unanswered = unansweredAfter(first, { code: "bill.tip_not_allowed", status: 409 });
    expect(unanswered?.unconfirmed).toBeUndefined();

    const again = submissionFor("wo-1", confirmed(5, 4), unanswered, () => "sub-2");
    expect(again.request.submissionId).toBe("sub-1");
    expect(again.request.items?.expectedPartyRevision).toBe(3);
    const otherDish: Confirmation = {
      ...confirmed(2, 3),
      items: { ...confirmed(2, 3).items!, picks: [{ lineId: "id-Coffee" }] },
    };
    expect(submissionFor("wo-1", otherDish, first, () => "sub-3").request.submissionId).toBe(
      "sub-3",
    );
  });

  it("a stale revision, closed order or fully paid bill refuses the payment", () => {
    expect(paymentNotRecorded({ code: "party.out_of_date" })).toBe(true);
    expect(paymentNotRecorded({ code: "working_order.not_open" })).toBe(true);
    expect(paymentNotRecorded({ code: "bill.nothing_outstanding" })).toBe(true);
  });

  it("a refusal naming the card machine is not recorded; one naming another field may be", () => {
    const machine = {
      code: "management.request_invalid",
      field: "otherCardMachineId",
      status: 400,
    };
    expect(paymentNotRecorded(machine)).toBe(true);
    expect(paymentNotRecorded({ ...machine, field: "externalRef" })).toBe(false);
    expect(paymentNotRecorded({ ...machine, code: "server.internal" })).toBe(false);
  });

  it("refusalOf keeps advances and dishName", () => {
    expect(refusalOf({ code: "bill.below_advances", advances: "15.00", dishName: "Flan" })).toEqual(
      { code: "bill.below_advances", advances: "15.00", dishName: "Flan" },
    );
    expect(refusalOf({ code: "bill.below_advances", advances: 15, dishName: 3 })).toEqual({
      code: "bill.below_advances",
    });
  });
});

it("names the confirmed refund at the table, counter and in Refund", () => {
  const error = { code: "bill.refund_confirmed", provider: "sumup", money: "8.50" };
  const expected = `SumUp confirmed the refund of ${formatMoney("8.50", "en")}.`;
  expect(errorText(tableWriteError(error), [], [])).toBe(expected);
  expect(errorText(counterError(error, "sale.error"), [], [])).toBe(expected);
  const refusal = refusalOf(error);
  expect(codeMessage(refusal.code, "en", refusal)).toBe(expected);
});
it("names a pending card refund at the counter", () => {
  const refusal = counterError({ code: "bill.refund_in_progress" }, "sale.error");
  expect(errorText(refusal, [], [])).toBe(codeMessage("bill.refund_in_progress", "en"));
});
it("distinguishes no answer from a pending refund", () => {
  const refusal = refusalOf({ code: "bill.refund_not_sent", provider: "sumup" });
  expect(codeMessage(refusal.code, "en", refusal)).toBe(
    "SumUp did not answer, so the card refund was not sent.",
  );
});

it.each(["cash", "outside_waitron"] as const)(
  "gives back at Finish what the box says is left of a booking's payment paid by %s",
  (method) => {
    const refundable = { applied: "7.00", tip: "0.00" };
    const booked = paymentOf({ id: "b", method, booking: true, applied: "10.00", refundable });
    expect(refundableOf(booked)).toEqual(refundable);
    expect(refundableOf({ ...booked, refundable: undefined }).applied).toBe("0.00");
    const unused = { total: "0.00", received: "7.00", outstanding: "-7.00", payments: [booked] };
    expect(finishBalance(balanceOf(unused))).toMatchObject({
      overpaid: "7.00",
      refundDestinations: {
        overpaid: ["cash", "outside_waitron"].map((way) => ({
          method: way,
          shares: [{ paymentId: "b", amount: "7.00" }],
        })),
      },
    });
  },
);

import { balanceOf, cardPaymentOf } from "../../test/bill-pay-app.js";
import { codeMessage } from "../i18n/codes.js";
import { refusalText } from "../widgets/pay-refusal.js";
import { describe, expect, it, vi } from "vitest";
import type { BillBalance, TillSaleResult } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import {
  answerReader,
  type CardOutcomeMark,
  type MarkedPay,
  markWindow,
  noteCardOutcome,
  type PresentedReaderHost,
  type ReaderAnswer,
  settleCardMark,
  unansweredCard,
} from "./presented-reader.js";
import { noteCheckedCard } from "./settled-cards.js";

const balance = { workingOrderId: "wo-1", outstanding: "32.00" } as BillBalance;
const ticket = { saleId: "s-1" } as unknown as TillSaleResult;
/** Pay's bill, which Pay showed as owing 52.00. */
const onBill = { billId: "wo-1", owed: "52.00" };

/** A Pay still showing, whose sends end with their outcome known unless `unknown`. */
function hostOf(over: Partial<PresentedReaderHost> = {}) {
  return {
    here: vi.fn(() => true),
    sendEnded: vi.fn(() => false),
    cardOutcome: vi.fn(),
    copiedRefused: vi.fn(() => false),
    closePay: vi.fn(),
    showRefusal: vi.fn(),
    refuse: vi.fn(),
    setCaptureWarning: vi.fn(),
    ...over,
  } satisfies PresentedReaderHost;
}

/** Sends under submission `sub-1`, answered `answer` (or refused with it, when `refused`). */
const sending =
  (answer: ReaderAnswer | unknown, refused = false) =>
  async (onSubmission: (id: string) => void) => {
    onSubmission("sub-1");
    if (refused) throw answer;
    return answer as ReaderAnswer;
  };

describe("answerReader", () => {
  it("a capture closes Pay and is paid, and marks the submission answered", async () => {
    const host = hostOf();

    const ended = await answerReader(host, onBill, false, sending({ outcome: "captured", ticket }));

    expect(ended).toEqual({ end: "paid", ticket, warning: undefined });
    expect(host.closePay).toHaveBeenCalledOnce();
    expect(host.cardOutcome).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-1", false);
    expect(host.setCaptureWarning).not.toHaveBeenCalled();
  });

  it.each([
    [false, { slipPaymentId: "part" }],
    [true, {}],
  ])(
    "a payment for less closes Pay; the slip is Waitron's to print unless the reader prints it (%s)",
    async (readerMakesSlip, slip) => {
      const host = hostOf();

      const ended = await answerReader(
        host,
        onBill,
        readerMakesSlip,
        sending({ outcome: "partial", balance, slipPaymentId: "part", captureWarning: "x" }),
      );

      expect(ended).toEqual({ end: "partial", balance, ...slip });
      expect(host.closePay).toHaveBeenCalledOnce();
      expect(host.setCaptureWarning).not.toHaveBeenCalled();
    },
  );

  it("a timeout marks the submission's outcome unknown and says so on Pay", async () => {
    const host = hostOf();

    const ended = await answerReader(host, onBill, false, sending({ outcome: "timeout" }));

    expect(ended).toBeNull();
    expect(host.cardOutcome).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-1", "reader");
    expect(host.showRefusal).toHaveBeenCalledExactlyOnceWith({ code: "card_timeout" });
  });

  it("a pending answer marks the outcome unknown as pending, not as the reader's silence, and leaves Pay no refusal of its own", async () => {
    const host = hostOf();

    const ended = await answerReader(
      host,
      onBill,
      false,
      sending({ outcome: "timeout", pending: true }),
    );

    expect(ended).toBeNull();
    expect(host.cardOutcome).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-1", "pending");
    expect(host.showRefusal).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("a decline after Cancel payment says no payment was taken", async () => {
    const host = hostOf();

    await answerReader(host, onBill, false, sending({ outcome: "declined", noPaymentTaken: true }));

    expect(host.showRefusal).toHaveBeenCalledExactlyOnceWith({
      code: "payment_failed",
      text: t("bill_pay.no_payment_taken"),
    });
  });

  it("a decline after Cancel payment on a bill that owes another amount says no payment was taken, and that the bill changed once Pay shows another amount", async () => {
    const host = hostOf();

    await answerReader(
      host,
      onBill,
      false,
      sending({ outcome: "declined", noPaymentTaken: true, owedChanged: true }),
    );

    const refusal = vi.mocked(host.showRefusal).mock.calls[0]![0]!;
    expect(refusalText(refusal, { owed: "52.00" })).toBe(t("bill_pay.no_payment_taken"));
    expect(refusalText(refusal, { owed: "32.00" })).toBe(
      `${t("bill_pay.no_payment_taken")} ${codeMessage("bill.allocation_changed")}`,
    );
  });

  it.each(["declined", "network_unavailable"] as const)(
    "a card answered as %s on a bill that owes another amount now says so and has the bill read again",
    async (outcome) => {
      const host = hostOf();
      const ended = await answerReader(
        host,
        onBill,
        false,
        sending({ outcome, owedChanged: true }),
      );
      expect(ended).toEqual({ end: "reread" });
      expect(host.showRefusal).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ owedWas: "52.00" }),
      );
      expect(host.closePay).not.toHaveBeenCalled();
    },
  );

  it("an answer once Pay was left shows nothing, though the outcome is still noted", async () => {
    const host = hostOf({ here: vi.fn(() => false) });

    const ended = await answerReader(host, onBill, false, sending({ outcome: "captured", ticket }));

    expect(ended).toBeNull();
    expect(host.cardOutcome).toHaveBeenCalledOnce();
    expect(host.closePay).not.toHaveBeenCalled();
  });

  it("a send with no answer marks the outcome unknown and refuses as unconfirmed", async () => {
    const host = hostOf({ sendEnded: vi.fn(() => true) });

    const ended = await answerReader(
      host,
      onBill,
      false,
      sending(new TypeError("Failed to fetch"), true),
    );

    expect(ended).toBeNull();
    expect(host.cardOutcome).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-1", "box");
    expect(host.refuse).toHaveBeenCalledExactlyOnceWith("sale.unconfirmed");
  });

  it.each([
    ["disk_full", "recorded_later"],
    ["clock_unusable", "recorded_later"],
    ["clock_unconfirmed", "recorded_later"],
    ["partial_refund", "charged"],
    [undefined, "charged"],
  ])("a card charged but not recorded for %s marks the outcome %s", async (reason, unanswered) => {
    const host = hostOf();

    await answerReader(
      host,
      onBill,
      false,
      sending({ code: "sale.charged_not_recorded", reason, status: 507 }, true),
    );

    expect(host.cardOutcome).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-1", unanswered);
  });

  it("a send that failed before any submission went out marks nothing", async () => {
    const host = hostOf({ sendEnded: vi.fn(() => true) });

    const ended = await answerReader(host, onBill, false, async () => {
      throw new TypeError("Failed to fetch");
    });

    expect(ended).toBeNull();
    expect(host.cardOutcome).not.toHaveBeenCalled();
  });

  it.each([
    ["with no code", "box", { status: 500 }, "sale.unconfirmed"],
    ["server.internal", "box", { code: "server.internal", status: 500 }, "sale.unconfirmed"],
    [
      "sale.charged_not_recorded",
      "charged",
      { code: "sale.charged_not_recorded", status: 507 },
      "bill_pay.charged_not_recorded",
    ],
  ])(
    "a box error %s once the card was sent marks the outcome unknown (%s), and Pay says why",
    async (_, unanswered, refusal, said) => {
      const host = hostOf();

      const ended = await answerReader(host, onBill, false, sending(refusal, true));

      expect(ended).toBeNull();
      expect(host.cardOutcome).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-1", unanswered);
      expect(host.refuse).toHaveBeenCalledExactlyOnceWith(said);
    },
  );

  it.each([
    ["handover.stepping_down", { code: "handover.stepping_down", status: 503 }],
    ["server.waiting_sales", { code: "server.waiting_sales", status: 503 }],
  ])(
    "a %s refusal, given before any payment route ran, leaves the outcome known and keeps its words",
    async (code, refusal) => {
      const host = hostOf();

      await answerReader(host, onBill, false, sending(refusal, true));

      expect(host.cardOutcome).not.toHaveBeenCalled();
      expect(host.refuse).toHaveBeenCalledExactlyOnceWith({ code });
    },
  );

  it("menu.reset_required, which records nothing, leaves the outcome known", async () => {
    const host = hostOf();
    const refusal = { code: "menu.reset_required", status: 500 };

    await answerReader(host, onBill, false, sending(refusal, true));

    expect(host.cardOutcome).not.toHaveBeenCalled();
    expect(host.refuse).not.toHaveBeenCalledWith("sale.unconfirmed");
  });

  it("a box error before any submission went out marks nothing and says the request failed", async () => {
    const host = hostOf();

    await answerReader(host, onBill, false, async () => {
      throw { code: "server.internal", status: 500 };
    });

    expect(host.cardOutcome).not.toHaveBeenCalled();
    expect(host.refuse).toHaveBeenCalledExactlyOnceWith("sale.error");
  });

  it.each([
    [
      "bill.allocation_changed",
      { code: "bill.allocation_changed" },
      { end: "reread", uncharged: true },
    ],
    ["invoice.choice_changed", { code: "invoice.choice_changed" }, { end: "reread" }],
    ["bill.payments_received", "bill.pay_with_bill_payments", { end: "reread" }],
    ["device.forbidden_action", "card_reader.not_set_up", null],
  ])("a refusal %s is said on Pay as %j and ends %j", async (code, said, ended) => {
    const host = hostOf();
    const refusal = code === "device.forbidden_action" ? { code, action: "pay" } : { code };

    expect(await answerReader(host, onBill, false, sending(refusal, true))).toEqual(ended);
    expect(host.refuse).toHaveBeenCalledExactlyOnceWith(said);
    expect(host.cardOutcome).not.toHaveBeenCalled();
  });

  it("a refusal that the bill changed is not said to have charged no card while a send's outcome is unknown", async () => {
    const host = hostOf({ sendEnded: vi.fn(() => true) });
    const refusal = { code: "bill.allocation_changed" };

    const ended = await answerReader(host, onBill, false, sending(refusal, true));

    expect(ended).toEqual({ end: "reread" });
    expect(host.refuse).toHaveBeenCalledExactlyOnceWith("sale.unconfirmed");
  });

  it("a reader the device no longer holds ends Pay's send saying nothing", async () => {
    const host = hostOf();

    const ended = await answerReader(
      host,
      onBill,
      false,
      sending({ code: "reader.not_held" }, true),
    );

    expect(ended).toEqual({ end: "reader_lost" });
    expect(host.refuse).not.toHaveBeenCalled();
  });

  it("a copied bill's refusal closes Pay for its question", async () => {
    const host = hostOf({ copiedRefused: vi.fn(() => true) });

    const ended = await answerReader(host, onBill, false, sending({ code: "copied" }, true));

    expect(ended).toBeNull();
    expect(host.closePay).toHaveBeenCalledOnce();
    expect(host.refuse).not.toHaveBeenCalled();
  });

  it("a refusal once Pay was left shows nothing", async () => {
    const host = hostOf({ here: vi.fn(() => false) });

    const ended = await answerReader(host, onBill, false, sending({ code: "x" }, true));

    expect(ended).toBeNull();
    expect(host.refuse).not.toHaveBeenCalled();
  });
});

describe("noteCardOutcome", () => {
  it("an answer to any submission clears a bill's unknown mark that carries a submission id", () => {
    const marks = new Map<string, CardOutcomeMark>([
      ["wo-2", { windowCards: [{ id: "sub-window" }] }],
    ]);
    noteCardOutcome(marks, "wo-1", "sub-1", "box");
    noteCardOutcome(marks, "wo-3", "sub-3", "box");

    noteCardOutcome(marks, "wo-2", "sub-2", false);
    expect([...marks]).toEqual([
      ["wo-2", { windowCards: [{ id: "sub-window" }] }],
      ["wo-1", { submissionId: "sub-1" }],
      ["wo-3", { submissionId: "sub-3" }],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-2", false);
    noteCardOutcome(marks, "wo-3", undefined, false);
    expect([...marks]).toEqual([["wo-2", { windowCards: [{ id: "sub-window" }] }]]);
  });

  it("an answer to the submission the mark carries, on a bill whose window card is also unknown, ends only Pay's part", () => {
    const marks = new Map<string, CardOutcomeMark>([
      ["wo-1", { submissionId: "sub-1", windowCards: [{ id: "sub-window" }] }],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-1", false);

    expect([...marks]).toEqual([["wo-1", { windowCards: [{ id: "sub-window" }] }]]);
  });

  it("an answer to a new submission ends Pay's part of the mark and keeps the window's", () => {
    const marks = new Map<string, CardOutcomeMark>([
      ["wo-1", { submissionId: "sub-1", windowCards: [{ id: "sub-window" }] }],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-2", false);

    expect([...marks]).toEqual([["wo-1", { windowCards: [{ id: "sub-window" }] }]]);
  });

  it("a pending answer to Pay's card says only that it is pending, whatever left it unknown before", () => {
    const marks = new Map<string, CardOutcomeMark>([
      [
        "wo-1",
        {
          submissionId: "sub-1",
          cause: "reader",
          windowCards: [{ id: "sub-window", cause: "reader" }],
        },
      ],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-1", "pending");

    expect(marks.get("wo-1")).toEqual({
      submissionId: "sub-1",
      cause: "pending",
      checkedAgain: true,
      windowCards: [{ id: "sub-window", cause: "reader" }],
    });
  });

  it.each(["reader", "box", "pending"] as const)(
    "a first answer of %s is no Check again",
    (unanswered) => {
      const marks = new Map<string, CardOutcomeMark>();

      noteCardOutcome(marks, "wo-1", "sub-1", unanswered);

      expect(marks.get("wo-1")!.checkedAgain).toBeUndefined();
    },
  );

  it("a resend the box answers as still pending notes Check again came back with no outcome, until another submission", () => {
    const marks = new Map<string, CardOutcomeMark>();
    noteCardOutcome(marks, "wo-1", "sub-1", "reader");
    noteCardOutcome(marks, "wo-1", "sub-1", "box");
    expect(marks.get("wo-1")!.checkedAgain).toBeUndefined();

    noteCardOutcome(marks, "wo-1", "sub-1", "pending");
    expect(marks.get("wo-1")!.checkedAgain).toBe(true);
    noteCardOutcome(marks, "wo-1", "sub-1", "box");
    expect(marks.get("wo-1")!.checkedAgain).toBe(true);

    noteCardOutcome(marks, "wo-1", "sub-2", "pending");
    expect(marks.get("wo-1")!.checkedAgain).toBeUndefined();
  });

  it("a card the box records once its disk or clock is right keeps that note through later answers, until another submission", () => {
    const marks = new Map<string, CardOutcomeMark>();
    noteCardOutcome(marks, "wo-1", "sub-1", "recorded_later");
    expect(marks.get("wo-1")).toEqual({
      submissionId: "sub-1",
      cause: "pending",
      recordedLater: true,
    });

    noteCardOutcome(marks, "wo-1", "sub-1", "pending");
    noteCardOutcome(marks, "wo-1", "sub-1", "box");
    expect(marks.get("wo-1")!.recordedLater).toBe(true);

    noteCardOutcome(marks, "wo-1", "sub-2", "box");
    expect(marks.get("wo-1")!.recordedLater).toBeUndefined();
  });

  it("a later answer that the charged card is held up by something else replaces that note, and is a Check again that settled nothing", () => {
    const marks = new Map<string, CardOutcomeMark>();
    noteCardOutcome(marks, "wo-1", "sub-1", "recorded_later");
    noteCardOutcome(marks, "wo-1", "sub-1", "charged");

    expect(marks.get("wo-1")).toEqual({
      submissionId: "sub-1",
      cause: "pending",
      checkedAgain: true,
    });
  });

  it("Pay's card answered on a bill whose window card is unknown drops Pay's Check again", () => {
    const marks = new Map<string, CardOutcomeMark>([
      ["wo-1", { submissionId: "sub-1", checkedAgain: true, windowCards: [{ id: "sub-window" }] }],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-1", false);

    expect([...marks]).toEqual([["wo-1", { windowCards: [{ id: "sub-window" }] }]]);
  });

  it("Pay's card left unknown on a bill whose window card is unknown keeps the window's part", () => {
    const marks = new Map<string, CardOutcomeMark>([
      ["wo-1", { windowCards: [{ id: "sub-window" }] }],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-1", "box");

    expect([...marks]).toEqual([
      ["wo-1", { submissionId: "sub-1", windowCards: [{ id: "sub-window" }] }],
    ]);
  });
});

describe("unansweredCard", () => {
  it("replaces a missing box reply when Check again confirms the payment is pending", () => {
    const marks = new Map([["wo-4", markWindow(undefined, "sub-1")]]);
    const payment = cardPaymentOf({ state: "pending", receivedAt: null });
    const held = balanceOf({ reserved: "50.00", outstanding: "70.00", payments: [payment] });
    expect(unansweredCard(marks.get("wo-4")!)).toBe("sale.unconfirmed");

    noteCheckedCard(marks, "wo-4", { payment, balance: held });

    expect(unansweredCard(marks.get("wo-4")!)).toBe("deferred_close.payment_unconfirmed");
  });

  it.each([
    [{ submissionId: "sub-1", cause: "reader" }, "find_bill.reader_unanswered"],
    [{ submissionId: "sub-1" }, "sale.unconfirmed"],
    [
      { submissionId: "sub-1", windowCards: [{ id: "sub-window", cause: "reader" }] },
      "sale.unconfirmed",
    ],
    [
      { submissionId: "sub-1", cause: "reader", windowCards: [{ id: "sub-window" }] },
      "find_bill.reader_unanswered",
    ],
    [{ windowCards: [{ id: "sub-window", cause: "reader" }] }, "find_bill.reader_unanswered"],
    [{ windowCards: [{ id: "sub-window" }] }, "sale.unconfirmed"],
    [{ submissionId: "sub-1", cause: "pending" }, "deferred_close.payment_unconfirmed"],
    [
      {
        submissionId: "sub-1",
        cause: "pending",
        windowCards: [{ id: "sub-window", cause: "reader" }],
      },
      "deferred_close.payment_unconfirmed",
    ],
    [
      { windowCards: [{ id: "sub-window", cause: "pending" }] },
      "deferred_close.payment_unconfirmed",
    ],
  ] satisfies [CardOutcomeMark, string][])("says for %j: %s", (mark, said) => {
    expect(unansweredCard(mark)).toBe(said);
  });

  it("follows each part of the mark as Pay's card is left unanswered by the reader, then by the box, then answered", () => {
    const marks = new Map<string, CardOutcomeMark>([
      ["wo-1", { windowCards: [{ id: "sub-window", cause: "reader" }] }],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-1", "reader");
    expect(marks.get("wo-1")).toEqual({
      submissionId: "sub-1",
      cause: "reader",
      windowCards: [{ id: "sub-window", cause: "reader" }],
    });
    noteCardOutcome(marks, "wo-1", "sub-1", "box");
    expect(marks.get("wo-1")).toEqual({
      submissionId: "sub-1",
      windowCards: [{ id: "sub-window", cause: "reader" }],
    });
    noteCardOutcome(marks, "wo-1", "sub-1", false);
    expect(marks.get("wo-1")).toEqual({ windowCards: [{ id: "sub-window", cause: "reader" }] });
  });
});

describe("Check again refused because a payment is in progress on the bill", () => {
  const inFlight = async (marks: Map<string, CardOutcomeMark>) => {
    const host = hostOf({
      cardOutcome: vi.fn((...args: Parameters<PresentedReaderHost["cardOutcome"]>) =>
        noteCardOutcome(marks, ...args),
      ),
    });
    await answerReader(host, onBill, false, async () => {
      throw { code: "order.payment_in_flight", status: 409 };
    });
    return marks.get("wo-1");
  };

  it("counts as Check again answered without settling the card, sent on another reader or not", async () => {
    const marks = new Map<string, CardOutcomeMark>([["wo-1", { submissionId: "sub-1" }]]);
    expect(await inFlight(marks)).toEqual({
      submissionId: "sub-1",
      cause: "pending",
      checkedAgain: true,
    });
  });

  it("marks no bill whose card Pay did not leave unconfirmed", async () => {
    expect(await inFlight(new Map())).toBeUndefined();
    const window: CardOutcomeMark = { windowCards: [{ id: "sub-window" }] };
    expect(await inFlight(new Map([["wo-1", window]]))).toEqual(window);
  });
});

describe("settleCardMark", () => {
  const balanceWith = (state: string | undefined, status = "placed") =>
    vi.fn().mockResolvedValue({
      status,
      payments: state === undefined ? [] : [{ submissionId: "sub-1", state }],
    });
  const marked = () =>
    new Map<string, CardOutcomeMark>([["wo-1", { submissionId: "sub-1", checkedAgain: true }]]);
  async function settle(
    marks: Map<string, CardOutcomeMark>,
    getBillBalance: ReturnType<typeof vi.fn>,
    over: Partial<MarkedPay> = {},
  ) {
    const dropWholeBill = vi.fn();
    const pay = {
      idle: () => true,
      reread: vi.fn().mockResolvedValue(true),
      redraw: vi.fn(),
      ...over,
    };
    const api = { getBillBalance, dropWholeBill } as unknown as Parameters<
      typeof settleCardMark
    >[1];
    await settleCardMark(marks, api, "wo-1", pay);
    return { dropWholeBill, pay };
  }

  it("asks nothing for a bill on which Pay's card is not unconfirmed", async () => {
    const read = balanceWith("received");
    await settle(new Map([["wo-1", { windowCards: [{ id: "sub-window" }] }]]), read);
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ["failed", "placed"],
    ["declined", "placed"],
    ["failed", "settled"],
    ["received", "placed"],
    ["received", "settled"],
  ])(
    "a card ended as %s on a %s bill frees it only after Pay takes in what it owes",
    async (...is) => {
      const [state, status] = is;
      const marks = marked();
      const reread = vi.fn(async () => {
        expect(marks.size).toBe(1);
        return true;
      });
      const { dropWholeBill, pay } = await settle(marks, balanceWith(state, status), { reread });
      expect(reread).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status }));
      expect(marks.size).toBe(0);
      expect(dropWholeBill).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-1");
      expect(pay.redraw).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["is still pending", balanceWith("pending"), {}],
    ["is not known to the box", balanceWith(undefined), {}],
    ["could not be asked about", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")), {}],
    ["ended, while Pay is sending it again", balanceWith("failed"), { idle: () => false }],
    [
      "was received, on a bill that could not be read again",
      balanceWith("received"),
      { reread: async () => false },
    ],
    [
      "was not taken, on a bill that could not be read again",
      balanceWith("failed"),
      { reread: async () => false },
    ],
  ] as [string, ReturnType<typeof vi.fn>, Partial<MarkedPay>][])(
    "a card that %s keeps its mark and its request",
    async (_, read, over) => {
      const marks = marked();
      const { dropWholeBill } = await settle(marks, read, over);
      expect(marks).toEqual(marked());
      expect(dropWholeBill).not.toHaveBeenCalled();
    },
  );

  it("leaves a newer card's mark alone", async () => {
    const marks = marked();
    const newer = { submissionId: "sub-2" };
    const read = vi.fn(async () => {
      marks.set("wo-1", newer);
      return { status: "placed", payments: [{ submissionId: "sub-1", state: "failed" }] };
    });
    const { dropWholeBill } = await settle(marks, read);
    expect(marks.get("wo-1")).toBe(newer);
    expect(dropWholeBill).not.toHaveBeenCalled();
  });
});

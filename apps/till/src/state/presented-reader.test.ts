import { codeMessage } from "../i18n/codes.js";
import { refusalText } from "../widgets/pay-refusal.js";
import { describe, expect, it, vi } from "vitest";
import type { BillBalance, TillSaleResult } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import {
  answerReader,
  type CardOutcomeMark,
  markWindowCard,
  type MarkedPay,
  noteCardOutcome,
  type PresentedReaderHost,
  type ReaderAnswer,
  noteListedPayments,
  readerUnansweredOn,
  settleCardMark,
  unansweredCard,
} from "./presented-reader.js";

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

    expect(ended).toEqual({ end: "paid", ticket });
    expect(host.closePay).toHaveBeenCalledOnce();
    expect(host.cardOutcome).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-1", false);
    expect(host.setCaptureWarning).toHaveBeenCalledExactlyOnceWith(null);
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

/** The bill-payment window's card, sent to the reader, which did not answer. */
const windowCard = { submissionId: "win-1", reader: true, cause: "reader" } as const;

describe("noteCardOutcome", () => {
  it.each([
    ["its own answer", "sub-1"],
    ["an answer to a later card from Pay", "sub-2"],
    ["a bill found settled before a card was sent", undefined],
  ])("%s ends Pay's unanswered card, and no other bill's", (_, answered) => {
    const marks = new Map<string, CardOutcomeMark>();
    noteCardOutcome(marks, "wo-1", "sub-1", "box");
    noteCardOutcome(marks, "wo-2", "sub-3", "box");

    noteCardOutcome(marks, "wo-1", answered, false);

    expect([...marks]).toEqual([["wo-2", { submissionId: "sub-3" }]]);
  });

  it("an answer to the submission the mark carries, on a bill whose window card is also unknown, ends only Pay's part", () => {
    const marks = new Map<string, CardOutcomeMark>([
      ["wo-1", { submissionId: "sub-1", checkedAgain: true, window: [windowCard] }],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-1", false);

    expect([...marks]).toEqual([["wo-1", { window: [windowCard] }]]);
  });

  it.each([
    ["answered", false, undefined],
    ["left unanswered", "box", { submissionId: "sub-2" }],
  ] as const)(
    "a new card from Pay, %s, ends every earlier card, which the box no longer lists as pending",
    (_, unanswered, left) => {
      const marks = new Map<string, CardOutcomeMark>([
        ["wo-1", { submissionId: "sub-1", window: [windowCard] }],
      ]);

      noteCardOutcome(marks, "wo-1", "sub-2", unanswered);

      expect(marks.get("wo-1")).toEqual(left);
    },
  );

  it("a pending answer to Pay's card says only that it is pending, whatever left it unknown before", () => {
    const marks = new Map<string, CardOutcomeMark>([
      ["wo-1", { submissionId: "sub-1", cause: "reader", window: [windowCard] }],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-1", "pending");

    expect(marks.get("wo-1")).toEqual({
      submissionId: "sub-1",
      cause: "pending",
      checkedAgain: true,
      window: [windowCard],
    });
  });

  it("no answer from the box to Pay's card sent again says no more that the reader did not answer, and leaves the window's card marked", () => {
    const marks = new Map<string, CardOutcomeMark>([
      ["wo-1", { submissionId: "sub-1", cause: "reader", window: [windowCard] }],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-1", "box");

    expect(marks.get("wo-1")).toEqual({ submissionId: "sub-1", window: [windowCard] });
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
});

describe("unansweredCard", () => {
  const keyed = { submissionId: "win-2", reader: false };
  it.each([
    [{ submissionId: "sub-1", cause: "reader" }, "find_bill.reader_unanswered"],
    [{ submissionId: "sub-1" }, "sale.unconfirmed"],
    [{ submissionId: "sub-1", window: [windowCard] }, "sale.unconfirmed"],
    [{ submissionId: "sub-1", cause: "reader", window: [keyed] }, "find_bill.reader_unanswered"],
    [{ window: [windowCard] }, "find_bill.reader_unanswered"],
    [{ window: [keyed] }, "sale.unconfirmed"],
    [{ window: [windowCard, keyed] }, "sale.unconfirmed"],
    [{ submissionId: "sub-1", cause: "pending" }, "deferred_close.payment_unconfirmed"],
    [
      { submissionId: "sub-1", cause: "pending", window: [windowCard] },
      "deferred_close.payment_unconfirmed",
    ],
    [{ window: [{ ...windowCard, cause: "pending" }] }, "deferred_close.payment_unconfirmed"],
  ] satisfies [CardOutcomeMark, string][])("says for %j: %s", (mark, said) => {
    expect(unansweredCard(mark)).toBe(said);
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
    const window = { window: [windowCard] };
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

  it("asks nothing for a bill with no card unconfirmed", async () => {
    const read = balanceWith("received");
    await settle(new Map(), read);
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

  const windowPart = { window: [windowCard] };
  const listing = (...payments: [string, string][]) =>
    vi.fn().mockResolvedValue({
      status: "placed",
      payments: payments.map(([submissionId, state]) => ({ submissionId, state })),
    });

  it.each([
    ["the window's card, the only one", windowPart, [["win-1", "failed"]], undefined, []],
    [
      "the window's card, keyed by hand",
      { window: [{ submissionId: "win-1", reader: false }] },
      [["win-1", "received"]],
      undefined,
      [],
    ],
    [
      "the window's card, with Pay's pending",
      { ...windowPart, submissionId: "sub-1" },
      [
        ["win-1", "declined"],
        ["sub-1", "pending"],
      ],
      { submissionId: "sub-1" },
      [],
    ],
    [
      "Pay's card, with the window's pending",
      { ...windowPart, submissionId: "sub-1" },
      [
        ["win-1", "pending"],
        ["sub-1", "failed"],
      ],
      { window: [{ ...windowCard, listed: true }] },
      [["wo-1", "sub-1"]],
    ],
    [
      "both cards",
      { ...windowPart, submissionId: "sub-1" },
      [
        ["win-1", "failed"],
        ["sub-1", "failed"],
      ],
      undefined,
      [["wo-1", "sub-1"]],
    ],
  ] as [string, CardOutcomeMark, [string, string][], CardOutcomeMark | undefined, string[][]][])(
    "a box that ended %s frees that card and keeps the other",
    async (_, mark, payments, left, dropped) => {
      const marks = new Map([["wo-1", mark]]);
      const { dropWholeBill, pay } = await settle(marks, listing(...payments));
      expect(marks.get("wo-1")).toEqual(left);
      expect(dropWholeBill.mock.calls).toEqual(dropped);
      expect(pay.redraw).toHaveBeenCalledOnce();
    },
  );

  it("keeps a window's card still pending, as one the box has listed, and does not read the bill again", async () => {
    const marks = new Map<string, CardOutcomeMark>([["wo-1", windowPart]]);
    const { pay } = await settle(marks, listing(["win-1", "pending"]));
    expect(marks.get("wo-1")).toEqual({ window: [{ ...windowCard, listed: true }] });
    expect(pay.reread).not.toHaveBeenCalled();
  });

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

describe("readerUnansweredOn", () => {
  const second = { ...windowCard, submissionId: "win-2" };
  const keyed = { submissionId: "win-3", reader: false };
  const listed = { ...windowCard, listed: true } as const;

  it.each([
    ["no card unanswered", undefined, false, false],
    ["Pay's reader card unanswered", { submissionId: "pay-1" }, true, true],
    ["the window's reader card unanswered", { window: [windowCard] }, true, true],
    ["the window's hand-keyed card unanswered", { window: [keyed] }, false, false],
    [
      "the window's reader card unanswered but listed by the box",
      { window: [listed] },
      true,
      false,
    ],
    ["two window cards on two readers, one listed", { window: [listed, second] }, true, true],
    [
      "the window's card listed, with Pay's unanswered",
      { submissionId: "pay-1", window: [listed] },
      true,
      true,
    ],
  ])("with %s", (_, mark, onPay, inWindow) => {
    expect(readerUnansweredOn(mark, "pay")).toBe(onPay);
    expect(readerUnansweredOn(mark, "window")).toBe(inWindow);
  });
});

describe("the bill-payment window's cards", () => {
  const ended = (submissionId: string) => [{ submissionId, state: "failed" as const }];
  const api = { dropWholeBill: vi.fn() };

  it.each([
    ["a card keyed by hand that the box does not answer", false],
    ["a card on another reader that it does not answer either", true],
  ])("an unanswered reader card still limits Pay after %s, until its own end", (_, reader) => {
    const marks = new Map<string, CardOutcomeMark>();
    markWindowCard(marks, "wo-1", windowCard);
    markWindowCard(marks, "wo-1", { submissionId: "win-2", reader });

    noteListedPayments(marks, api, "wo-1", ended("win-2"));
    expect(marks.get("wo-1")).toEqual({ window: [windowCard] });
    expect(readerUnansweredOn(marks.get("wo-1"), "pay")).toBe(true);

    noteListedPayments(marks, api, "wo-1", ended("win-1"));
    expect(marks.has("wo-1")).toBe(false);
    expect(api.dropWholeBill).not.toHaveBeenCalled();
  });

  it("a card the box has listed stays listed, its place among the window's kept, when a later list lacks it and when it is left unanswered again", () => {
    const keyed = { submissionId: "win-2", reader: false };
    const marks = new Map<string, CardOutcomeMark>([["wo-1", { window: [windowCard, keyed] }]]);
    const pending = [{ submissionId: "win-1", state: "pending" as const }];

    expect(noteListedPayments(marks, api, "wo-1", pending)).toBe(true);
    expect(marks.get("wo-1")).toEqual({ window: [{ ...windowCard, listed: true }, keyed] });
    expect(noteListedPayments(marks, api, "wo-1", pending)).toBe(false);
    expect(noteListedPayments(marks, api, "wo-1", [])).toBe(false);

    markWindowCard(marks, "wo-1", { ...windowCard, cause: "pending" });
    expect(marks.get("wo-1")).toEqual({
      window: [keyed, { ...windowCard, cause: "pending", listed: true }],
    });
  });

  it("the same card left unanswered again keeps only what the box last said of it, beside Pay's", () => {
    const marks = new Map<string, CardOutcomeMark>([["wo-1", { submissionId: "pay-1" }]]);
    markWindowCard(marks, "wo-1", windowCard);
    markWindowCard(marks, "wo-1", { ...windowCard, cause: "pending" });

    expect(marks.get("wo-1")).toEqual({
      submissionId: "pay-1",
      window: [{ ...windowCard, cause: "pending" }],
    });
  });
});

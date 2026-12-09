import { describe, expect, it, vi } from "vitest";
import type { BillBalance, TillSaleResult } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import {
  answerReader,
  noteCardOutcome,
  type PresentedReaderHost,
  type ReaderAnswer,
} from "./presented-reader.js";

const balance = { workingOrderId: "wo-1", outstanding: "32.00" } as BillBalance;
const ticket = { saleId: "s-1" } as unknown as TillSaleResult;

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

    const ended = await answerReader(host, "wo-1", false, sending({ outcome: "captured", ticket }));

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
        "wo-1",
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

    const ended = await answerReader(host, "wo-1", false, sending({ outcome: "timeout" }));

    expect(ended).toBeNull();
    expect(host.cardOutcome).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-1", true);
    expect(host.showRefusal).toHaveBeenCalledExactlyOnceWith({ code: "card_timeout" });
  });

  it("a decline after Cancel payment says no payment was taken", async () => {
    const host = hostOf();

    await answerReader(host, "wo-1", false, sending({ outcome: "declined", noPaymentTaken: true }));

    expect(host.showRefusal).toHaveBeenCalledExactlyOnceWith({
      code: "payment_failed",
      text: t("bill_pay.no_payment_taken"),
    });
  });

  it("an answer once Pay was left shows nothing, though the outcome is still noted", async () => {
    const host = hostOf({ here: vi.fn(() => false) });

    const ended = await answerReader(host, "wo-1", false, sending({ outcome: "captured", ticket }));

    expect(ended).toBeNull();
    expect(host.cardOutcome).toHaveBeenCalledOnce();
    expect(host.closePay).not.toHaveBeenCalled();
  });

  it("a send with no answer marks the outcome unknown and refuses as unconfirmed", async () => {
    const host = hostOf({ sendEnded: vi.fn(() => true) });

    const ended = await answerReader(
      host,
      "wo-1",
      false,
      sending(new TypeError("Failed to fetch"), true),
    );

    expect(ended).toBeNull();
    expect(host.cardOutcome).toHaveBeenCalledExactlyOnceWith("wo-1", "sub-1", true);
    expect(host.refuse).toHaveBeenCalledExactlyOnceWith("sale.unconfirmed");
  });

  it("a send that failed before any submission went out marks nothing", async () => {
    const host = hostOf({ sendEnded: vi.fn(() => true) });

    const ended = await answerReader(host, "wo-1", false, async () => {
      throw new TypeError("Failed to fetch");
    });

    expect(ended).toBeNull();
    expect(host.cardOutcome).not.toHaveBeenCalled();
  });

  it.each([
    ["bill.allocation_changed", { code: "bill.allocation_changed" }, { end: "reread" }],
    ["invoice.choice_changed", { code: "invoice.choice_changed" }, { end: "reread" }],
    ["bill.payments_received", "bill.pay_with_bill_payments", { end: "reread" }],
    ["device.forbidden_action", "card_reader.not_set_up", null],
  ])("a refusal %s is said on Pay as %j and ends %j", async (code, said, ended) => {
    const host = hostOf();
    const refusal = code === "device.forbidden_action" ? { code, action: "pay" } : { code };

    expect(await answerReader(host, "wo-1", false, sending(refusal, true))).toEqual(ended);
    expect(host.refuse).toHaveBeenCalledExactlyOnceWith(said);
    expect(host.cardOutcome).not.toHaveBeenCalled();
  });

  it("a reader the device no longer holds ends Pay's send saying nothing", async () => {
    const host = hostOf();

    const ended = await answerReader(
      host,
      "wo-1",
      false,
      sending({ code: "reader.not_held" }, true),
    );

    expect(ended).toEqual({ end: "reader_lost" });
    expect(host.refuse).not.toHaveBeenCalled();
  });

  it("a copied bill's refusal closes Pay for its question", async () => {
    const host = hostOf({ copiedRefused: vi.fn(() => true) });

    const ended = await answerReader(host, "wo-1", false, sending({ code: "copied" }, true));

    expect(ended).toBeNull();
    expect(host.closePay).toHaveBeenCalledOnce();
    expect(host.refuse).not.toHaveBeenCalled();
  });

  it("a refusal once Pay was left shows nothing", async () => {
    const host = hostOf({ here: vi.fn(() => false) });

    const ended = await answerReader(host, "wo-1", false, sending({ code: "x" }, true));

    expect(ended).toBeNull();
    expect(host.refuse).not.toHaveBeenCalled();
  });
});

describe("noteCardOutcome", () => {
  it("an answer to any submission clears a bill's unknown mark that carries a submission id", () => {
    const marks = new Map<string, string | undefined>([["wo-2", undefined]]);
    noteCardOutcome(marks, "wo-1", "sub-1", true);
    noteCardOutcome(marks, "wo-3", "sub-3", true);

    noteCardOutcome(marks, "wo-2", "sub-2", false);
    expect([...marks]).toEqual([
      ["wo-2", undefined],
      ["wo-1", "sub-1"],
      ["wo-3", "sub-3"],
    ]);

    noteCardOutcome(marks, "wo-1", "sub-2", false);
    noteCardOutcome(marks, "wo-3", undefined, false);
    expect([...marks]).toEqual([["wo-2", undefined]]);
  });
});

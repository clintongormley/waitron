import { describe, expect, it, vi } from "vitest";
import type { PartyBill } from "../api/floor-api.js";
import type { ConfirmPaymentDetail } from "../widgets/tender-pay.js";
import { PresentedTender } from "./presented-tender.js";
import type { PresentedPaying } from "./till-app-types.js";

const sheet: PresentedPaying = { id: 1, billId: "wo-1", visit: 1, session: 1, refusal: null };
const bill = { workingOrderId: "wo-1", outstanding: "42.00" } as PartyBill;
const unanswered: ConfirmPaymentDetail = { method: "cash", amount: "50.00" };

type Answer = { error: unknown; earlierUnanswered?: boolean } | "paid";

/** A host whose open sheet holds an unanswered payment, and whose payment gets `answer`. */
function hostFor(answer: Answer) {
  const handled: boolean[] = [];
  const host = {
    current: () => sheet,
    submitting: () => false,
    bill: () => bill,
    held: () => false,
    show: vi.fn(),
    start: vi.fn(),
    payOnReader: vi.fn(async () => {}),
    payWhole: vi.fn(
      async (
        _tender: ConfirmPaymentDetail,
        refused: (error: unknown, earlierUnanswered: boolean) => boolean,
      ) => {
        if (answer === "paid") return true;
        handled.push(refused(answer.error, answer.earlierUnanswered ?? false));
        return false;
      },
    ),
    copiedRefusal: () => false,
    refuse: vi.fn(),
    unanswered: vi.fn((billId: string) => (billId === "wo-1" ? unanswered : undefined)),
    close: vi.fn(),
    showRefusal: vi.fn(),
    rereadSetup: vi.fn(),
    rememberMachine: vi.fn(),
  };
  return { host, handled };
}

describe("sending the presented bill's unanswered payment again", () => {
  it("sends the payment first sent and closes the sheet once it is taken", async () => {
    const { host } = hostFor("paid");
    await new PresentedTender(host).resend();
    expect(host.payWhole).toHaveBeenCalledExactlyOnceWith(unanswered, expect.any(Function));
    expect(host.close).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("keeps the sheet locked, saying nothing, when it gets no answer again", async () => {
    const { host, handled } = hostFor({ error: new TypeError("Failed to fetch") });
    await new PresentedTender(host).resend();
    expect(handled).toEqual([true]);
    expect(host.refuse).not.toHaveBeenCalled();
    expect(host.close).not.toHaveBeenCalled();
  });

  it("shows the refusal on the sheet, in the no-cause words for a refusal it does not word", async () => {
    const { host } = hostFor({
      error: { workingOrderId: "wo-1", code: "working_order.not_open", status: 409 },
    });
    await new PresentedTender(host).resend();
    expect(host.refuse).toHaveBeenCalledExactlyOnceWith(1, "sale.error");
    expect(host.close).not.toHaveBeenCalled();
  });
});

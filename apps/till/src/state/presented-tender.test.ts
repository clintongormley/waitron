import { describe, expect, it, vi } from "vitest";
import type { PartyBill } from "../api/floor-api.js";
import type { ConfirmPaymentDetail } from "../widgets/tender-pay.js";
import { PresentedTender } from "./presented-tender.js";
import type { PresentedPaying } from "./till-app-types.js";

const sheet: PresentedPaying = { id: 1, billId: "wo-1", visit: 1, session: 1, refusal: null };
const bill = { workingOrderId: "wo-1", outstanding: "42.00" } as PartyBill;
const unanswered: ConfirmPaymentDetail = { method: "cash", amount: "50.00" };

type Answer = { error: unknown; earlierUnanswered?: boolean } | "paid";

/** A host whose payment gets `answer`; `open` is the sheet on show until something closes it. */
function hostFor(
  answer: Answer,
  over: { bills?: PartyBill[]; open?: PresentedPaying | null } = {},
) {
  let open = over.open === undefined ? sheet : over.open;
  const handled: boolean[] = [];
  const host = {
    current: vi.fn((id?: number) =>
      open !== null && (id === undefined || id === open.id) ? open : null,
    ),
    submitting: () => false,
    bill: (billId: string) => (over.bills ?? [bill]).find((each) => each.workingOrderId === billId),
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
    close: vi.fn(() => {
      open = null;
    }),
  };
  return { host, handled, closeSheet: () => (open = null) };
}

describe("the presented bill's whole payment", () => {
  it("sends nothing when the bill has left the table", async () => {
    const { host } = hostFor("paid", { bills: [] });
    await new PresentedTender(host).pay({ method: "cash", tendered: "50.00" });
    expect(host.payWhole).not.toHaveBeenCalled();
    expect(host.show).not.toHaveBeenCalled();
  });

  it("sends nothing with no sheet open", async () => {
    const { host } = hostFor("paid", { open: null });
    await new PresentedTender(host).pay({ method: "cash", tendered: "50.00" });
    expect(host.payWhole).not.toHaveBeenCalled();
  });

  it("shows no refusal that arrives after its sheet closed", async () => {
    const { host, handled, closeSheet } = hostFor({ error: { code: "bill.not_open" } });
    host.payWhole.mockImplementationOnce(async (_tender, refused) => {
      closeSheet();
      handled.push(refused({ code: "bill.not_open" }, false));
      return false;
    });
    await new PresentedTender(host).pay({ method: "cash", tendered: "50.00" });
    expect(host.payWhole).toHaveBeenCalledExactlyOnceWith(
      { method: "cash", amount: "50.00" },
      expect.any(Function),
    );
    expect(handled).toEqual([false]);
    expect(host.refuse).not.toHaveBeenCalled();
  });
});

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

  it("shows the refusal on the sheet, in the no-cause words for a code it does not name", async () => {
    const { host } = hostFor({ error: { code: "bill.not_open" } });
    await new PresentedTender(host).resend();
    expect(host.refuse).toHaveBeenCalledExactlyOnceWith(1, "sale.error");
    expect(host.close).not.toHaveBeenCalled();
  });

  it("shows no refusal that arrives after its sheet closed", async () => {
    const { host, handled, closeSheet } = hostFor("paid");
    host.payWhole.mockImplementationOnce(async (_tender, refused) => {
      closeSheet();
      handled.push(refused({ code: "bill.not_open" }, false));
      return false;
    });
    await new PresentedTender(host).resend();
    expect(handled).toEqual([false]);
    expect(host.refuse).not.toHaveBeenCalled();
  });

  it("sends nothing with no sheet open or no payment left unanswered", async () => {
    const closed = hostFor("paid", { open: null });
    await new PresentedTender(closed.host).resend();
    const other = hostFor("paid", { open: { ...sheet, billId: "wo-2" }, bills: [] });
    await new PresentedTender(other.host).resend();
    expect(closed.host.payWhole).not.toHaveBeenCalled();
    expect(other.host.payWhole).not.toHaveBeenCalled();
  });
});

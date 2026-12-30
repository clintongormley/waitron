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
    payOnReader: vi.fn(async () => false),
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
    rereadBills: vi.fn(async () => true),
    notRecorded: vi.fn(),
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

  it("a refusal naming the removed machine shows on the picker and reads setup again", async () => {
    const { host, handled } = hostFor({
      error: { code: "management.request_invalid", field: "otherCardMachineId", status: 400 },
      earlierUnanswered: true,
    });
    host.unanswered.mockReturnValue({
      method: "card",
      amount: "42.00",
      otherCardMachineId: "bbva",
    });
    await new PresentedTender(host).resend();
    expect(handled).toEqual([true]);
    expect(host.showRefusal).toHaveBeenCalledExactlyOnceWith(1, {
      code: "management.request_invalid",
      field: "otherCardMachineId",
    });
    expect(host.rereadSetup).toHaveBeenCalledOnce();
    expect(host.refuse).not.toHaveBeenCalled();
    expect(host.close).not.toHaveBeenCalled();
  });

  it("shows the refusal on the sheet, in the no-cause words for a refusal it does not word", async () => {
    const { host } = hostFor({
      error: { workingOrderId: "wo-1", code: "working_order.not_open", status: 409 },
    });
    await new PresentedTender(host).resend();
    expect(host.refuse).toHaveBeenCalledExactlyOnceWith(1, "sale.error", false);
    expect(host.close).not.toHaveBeenCalled();
  });
});

describe("paying the presented bill on a listed card machine", () => {
  const onMachine = { method: "manual", externalRef: "OP-7", otherCardMachineId: "bbva" } as const;

  it("a refusal naming the machine shows on the picker and reads setup again", async () => {
    const { host, handled } = hostFor({
      error: { code: "management.request_invalid", field: "otherCardMachineId", status: 400 },
    });
    await new PresentedTender(host).pay(onMachine);
    expect(handled).toEqual([true]);
    expect(host.showRefusal).toHaveBeenCalledExactlyOnceWith(1, {
      code: "management.request_invalid",
      field: "otherCardMachineId",
    });
    expect(host.rereadSetup).toHaveBeenCalledOnce();
    expect(host.refuse).not.toHaveBeenCalled();
  });

  it("a recorded payment sends the machine and closes the sheet", async () => {
    const { host } = hostFor("paid");
    await new PresentedTender(host).pay(onMachine);
    expect(host.payWhole.mock.calls[0]![0]).toEqual({
      method: "card",
      amount: "42.00",
      externalRef: "OP-7",
      otherCardMachineId: "bbva",
      owed: "42.00",
    });
    expect(host.close).toHaveBeenCalledExactlyOnceWith(1);
  });
});

describe("a payment refused because the bill owes another amount", () => {
  const changed = { error: { code: "bill.allocation_changed", workingOrderId: "wo-1" } };
  const placed = { ...bill, status: "placed" } as PartyBill;

  it("leaves the sheet open on a bill read again as still owing", async () => {
    const { host } = hostFor(changed);
    await new PresentedTender({ ...host, bill: () => placed }).pay({ method: "manual" });
    expect(host.showRefusal).toHaveBeenCalledExactlyOnceWith(1, {
      code: "bill.allocation_changed",
      manualCard: true,
    });
    expect(host.close).not.toHaveBeenCalled();
    expect(host.notRecorded).not.toHaveBeenCalled();
  });

  it("closes the sheet, saying so, when the bill cannot be read again", async () => {
    const { host } = hostFor(changed);
    host.rereadBills.mockResolvedValue(false);
    await new PresentedTender({ ...host, bill: () => placed }).pay({
      method: "cash",
      tendered: "50.00",
    });
    expect(host.showRefusal).toHaveBeenCalledExactlyOnceWith(1, {
      code: "bill.allocation_changed",
    });
    expect(host.close).toHaveBeenCalledExactlyOnceWith(1);
    expect(host.notRecorded).toHaveBeenCalledOnce();
  });

  it.each([
    { refused: true, owing: false, closes: true },
    { refused: true, owing: true, closes: false },
    { refused: false, owing: false, closes: false },
  ])(
    "a reader card closes the sheet, saying so, only when refused for that on a bill owing nothing now: %j",
    async ({ refused, owing, closes }) => {
      const { host } = hostFor("paid");
      host.payOnReader.mockResolvedValue(refused);
      const shown = { ...placed, ...(owing ? {} : { status: "settled", outstanding: "0.00" }) };
      const reader = { method: "card" } as const;
      await new PresentedTender({ ...host, bill: () => shown as PartyBill }).pay(reader);
      expect(host.rereadBills).toHaveBeenCalledTimes(refused ? 1 : 0);
      expect(host.close.mock.calls).toEqual(closes ? [[1]] : []);
      expect(host.notRecorded.mock.calls).toEqual(
        closes ? [[expect.objectContaining({ id: 1 }), "tender.owed_changed"]] : [],
      );
    },
  );
});

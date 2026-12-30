import type { LitElement } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { balanceOf, invoiceOf, OWED_PRINT } from "../../test/bill-pay-app.js";
import { deferred } from "../../test/clock-app.js";
import {
  BAR_PRINTER,
  equipmentItem,
  noPrinter,
  receiptPrinterEquipment,
  roleOf,
} from "../../test/pay-equipment-fixtures.js";
import { TillApi } from "../api/client.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { InvoiceDeliveryChoice } from "../api/invoice-delivery-api.js";
import { setLocale } from "../i18n/t.js";
import { errorText } from "../widgets/counter-error-message.js";
import { TillDocumentDelivery } from "../screens/till-document-delivery.js";
import { PaidBillClose, type PaidBillCloseTill } from "./close-paid-bill.js";
import type { HeldInvoice } from "./held-invoice.js";

const BILL = "wo-4";
const ANA = "ana@example.com";
const receipt = { ...invoiceOf("40.50"), invoiceType: "F2" as const };
const fullInvoice = { ...receipt, invoiceType: "F1" as const };
const office = equipmentItem("a4", "Office", { kind: "a4" });
const officeOnly: DeviceEquipment = {
  roles: [roleOf("receipt", null, [BAR_PRINTER]), roleOf("invoice", office, [office])],
};
const switchedOff: DeviceEquipment = {
  roles: [roleOf("receipt", { ...BAR_PRINTER, available: false }, [])],
};
const toOffice: InvoiceDeliveryChoice = { medium: "a4", pagePrinterId: "a4" };
const officeChoice = { id: "a4", name: "Office", kind: "a4" as const };
const acme = (delivery?: InvoiceDeliveryChoice): HeldInvoice => ({
  recipient: { legalName: "Acme SL", taxId: "B12345678" },
  delivery,
});
const emailAttempt = (status: "queued" | "failed") => ({
  id: "d-1",
  medium: "email" as const,
  designation: "original" as const,
  status,
});

beforeEach(() => setLocale("en"));
afterEach(() => setLocale("en"));

interface Setup {
  mayPrint?: boolean;
  equipment?: DeviceEquipment | null;
  email?: boolean;
  invoice?: HeldInvoice | null;
  printers?: object[];
  /** The bill's revision, when it is reopened. */
  reopened?: number;
  options?: object;
  api?: Record<string, unknown>;
  save?: (id: string, delivery: InvoiceDeliveryChoice) => Promise<void>;
}

function setUp({
  mayPrint = true,
  equipment = receiptPrinterEquipment(),
  email = true,
  invoice = null,
  printers = [],
  reopened,
  options,
  api: over = {},
  save = async () => {},
}: Setup = {}) {
  let session = 1;
  let shown: string | undefined = BILL;
  const api = {
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
      printers,
      emailAvailable: email,
      emailNeedsReceiptContact: false,
      ...options,
    }),
    closeZeroBill: vi.fn().mockResolvedValue(invoice === null ? receipt : fullInvoice),
    printReceipt: vi.fn().mockResolvedValue(undefined),
    requestEmailDelivery: vi.fn().mockResolvedValue({ status: "queued" }),
    getInvoiceDeliveries: vi.fn().mockResolvedValue({ history: [emailAttempt("queued")] }),
    reprintTransaction: vi.fn().mockResolvedValue(undefined),
    getBillBalance: vi.fn().mockResolvedValue(balanceOf({ outstanding: "0.00" })),
    ...over,
  };
  const host = { addController() {}, requestUpdate: vi.fn() };
  const documents = new TillDocumentDelivery(
    host as unknown as LitElement,
    {
      api: () => api,
      operatorSession: () => session,
      signedIn: () => true,
      billPlace: () => ({}),
      mayPrintReceipt: () => mayPrint,
    } as unknown as ConstructorParameters<typeof TillDocumentDelivery>[1],
  );
  const request = {
    method: "cash",
    expectedEdit: null,
    dining: "eat_in",
    shownInvoice: null,
  } as const;
  const till = {
    api: () => api as unknown as TillApi,
    operatorSession: () => session,
    allergy: () => ({}) as ReturnType<PaidBillCloseTill["allergy"]>,
    mayPrint: () => mayPrint,
    takesOrders: () => true,
    fullInvoices: () => true,
    receiptLimit: () => null,
    equipment: () => equipment,
    invoice: () => invoice,
    reopened: () => reopened?.toString(),
    printDelivery: vi.fn(() => toOffice),
    saveDelivery: vi.fn(save),
    request: () => request,
    documentDelivery: () => documents,
    shows: (id: string) => id === shown,
    say: vi.fn(),
    refused: vi.fn<PaidBillCloseTill["refused"]>(async () => false),
    closed: vi.fn(),
  } satisfies PaidBillCloseTill;
  const flow = new PaidBillClose(host, till);
  return {
    api,
    till,
    flow,
    request,
    signOut: () => session++,
    leave: () => (shown = undefined),
    revise: () => reopened!++,
    async ready() {
      flow.buttons(BILL);
      await expect.poll(() => flow.buttons(BILL).waiting).toBe(false);
      return flow.buttons(BILL);
    },
  };
}
type Till = ReturnType<typeof setUp>;

async function email({ flow, ready }: Till, address = ANA) {
  await ready();
  await flow.press(BILL, "email");
  await flow.emailStep(BILL)!.send(address);
}
async function press({ flow, ready }: Till, way: "print" | "close" = "print") {
  await ready();
  await flow.press(BILL, way);
}
const undelivered = ({ till }: Till) => till.closed.mock.calls[0]?.[2];

describe("which buttons a paid bill has", () => {
  it.each<[string, Setup, { print: boolean; email: boolean }]>([
    ["a till that prints", {}, { print: true, email: true }],
    ["a switched-off printer", { equipment: switchedOff }, { print: true, email: true }],
    ["no printer assigned", { equipment: noPrinter }, { print: true, email: true }],
    ["no email", { email: false }, { print: true, email: false }],
    ["a till that may not print", { mayPrint: false }, { print: false, email: true }],
    ["neither way", { mayPrint: false, email: false }, { print: false, email: false }],
    [
      "an invoice for this device's A4 printer on a till that may not print receipts",
      { mayPrint: false, equipment: officeOnly, invoice: acme(toOffice) },
      { print: true, email: true },
    ],
    [
      "an invoice to email, with an A4 printer offered, on a till that may not print receipts",
      {
        mayPrint: false,
        invoice: acme({ medium: "email", recipient: ANA }),
        printers: [officeChoice],
      },
      { print: true, email: true },
    ],
    [
      "an invoice with no A4 printer on a till that may not print receipts",
      { mayPrint: false, invoice: acme() },
      { print: false, email: true },
    ],
  ])("%s", async (_, setup, buttons) => {
    expect(await setUp(setup).ready()).toEqual({ ...buttons, waiting: false });
  });

  it("waits while it reads whether the bill can be emailed, once", async () => {
    const till = setUp();
    expect(till.flow.buttons(BILL)).toEqual({ print: true, email: true, waiting: true });
    await till.ready();
    expect(till.api.getInvoiceDeliveryOptions).toHaveBeenCalledOnce();
  });

  it("offers email when that read fails", async () => {
    const getInvoiceDeliveryOptions = vi.fn().mockRejectedValue({ code: "server.internal" });
    const till = setUp({ mayPrint: false, api: { getInvoiceDeliveryOptions } });
    expect(await till.ready()).toEqual({ print: false, email: true, waiting: false });
  });
});

describe("Print receipt", () => {
  it("closes the bill with the till's request, then prints the receipt it owes", async () => {
    const till = setUp();
    await press(till);
    expect(till.api.closeZeroBill.mock.calls).toEqual([[BILL, till.request]]);
    expect(till.api.printReceipt.mock.calls).toEqual([[BILL, OWED_PRINT]]);
    expect(till.till.closed.mock.calls).toEqual([[BILL, receipt, undefined]]);
  });

  it("sends one close for two quick presses, greyed meanwhile", async () => {
    const answer = deferred<typeof receipt>();
    const till = setUp({ api: { closeZeroBill: vi.fn(() => answer.promise) } });
    await till.ready();
    const presses = [till.flow.press(BILL, "print"), till.flow.press(BILL, "print")];
    expect(till.flow.buttons(BILL).waiting).toBe(true);
    answer.resolve(receipt);
    await Promise.all(presses);
    expect(till.api.closeZeroBill).toHaveBeenCalledOnce();
    expect(till.api.printReceipt).toHaveBeenCalledOnce();
    expect(till.flow.buttons(BILL).waiting).toBe(false);
  });

  it("with no printer assigned, closes the bill and hands over what the window says and prints", async () => {
    const till = setUp({ equipment: noPrinter });
    await press(till);
    expect(till.api.closeZeroBill).toHaveBeenCalledOnce();
    expect(till.api.printReceipt).not.toHaveBeenCalled();
    expect(undelivered(till)).toMatchObject({
      refunded: "Bill closed.",
      why: "No receipt printer is assigned to this device.",
      closed: "unassigned",
    });
    await undelivered(till)!.print!.send();
    expect(till.api.printReceipt.mock.calls).toEqual([[BILL]]);
  });

  it("prints an invoice on its A4 printer with no receipt printer, and opens no window", async () => {
    const till = setUp({ equipment: officeOnly, invoice: acme(toOffice) });
    await press(till);
    expect(till.till.saveDelivery).not.toHaveBeenCalled();
    expect(till.api.printReceipt).toHaveBeenCalledOnce();
    expect(till.till.closed.mock.calls).toEqual([[BILL, fullInvoice, undefined]]);
  });

  it("opens the window for an invoice no printer here takes", async () => {
    const till = setUp({ equipment: noPrinter, invoice: acme() });
    await press(till);
    expect(undelivered(till)).toMatchObject({
      why: "No receipt printer is assigned to this device to print the invoice on.",
      closed: "unassigned",
    });
  });

  it("first saves an invoice due by email for the printer, then closes", async () => {
    const order: string[] = [];
    const till = setUp({
      equipment: officeOnly,
      invoice: acme({ medium: "email", recipient: ANA }),
      printers: [officeChoice],
      save: async () => void order.push("save"),
      api: { closeZeroBill: vi.fn(async () => (order.push("close"), fullInvoice)) },
    });
    await press(till);
    expect(till.till.saveDelivery.mock.calls).toEqual([[BILL, toOffice]]);
    expect(order).toEqual(["save", "close"]);
    expect(undelivered(till)).toBeUndefined();
  });

  it("closes nothing when that save is refused, and says why", async () => {
    const cause = { code: "invoice_delivery.printer_invalid" };
    const till = setUp({
      invoice: acme({ medium: "email", recipient: ANA }),
      save: () => Promise.reject(cause),
    });
    await press(till);
    expect(till.api.closeZeroBill).not.toHaveBeenCalled();
    expect(till.till.say).toHaveBeenLastCalledWith("invoice.delivery_printer_changed");
    expect(till.till.refused.mock.calls).toEqual([[BILL, cause]]);
  });
});

describe("a close the box refuses or does not answer", () => {
  it.each([
    [{ code: "order.payment_in_flight" }, { code: "order.payment_in_flight" }],
    [{ code: "working_order.out_of_date" }, { code: "working_order.out_of_date" }],
    [{ code: "management.request_invalid", field: "amount" }, { code: "bill.allocation_changed" }],
    [new TypeError("Failed to fetch"), "deferred_close.unanswered"],
  ])("leaves the bill open and says why: %o", async (cause, said) => {
    const till = setUp({ api: { closeZeroBill: vi.fn().mockRejectedValue(cause) } });
    await press(till);
    expect(till.till.say.mock.calls).toEqual([[undefined], [said]]);
    expect(till.till.refused.mock.calls).toEqual([[BILL, cause]]);
    expect(till.till.closed).not.toHaveBeenCalled();
    expect(till.api.getBillBalance).not.toHaveBeenCalled();
    expect(till.api.printReceipt).not.toHaveBeenCalled();
    expect(till.flow.buttons(BILL).waiting).toBe(false);
  });

  it.each([true, false])(
    "requires a receipt after retrying Close with a kept tip unless empty (%s)",
    async (empty) => {
      const posted: unknown[] = [];
      const balance = balanceOf({ total: "0.00", outstanding: "0.00", tips: "1.00" });
      const client = new TillApi("", async (_, init) => {
        if (init?.method !== "POST") return Response.json(balance);
        posted.push(JSON.parse(init.body as string));
        if (posted.length === 1) throw new TypeError("Failed to fetch");
        return Response.json({ outcome: "settled", balance: { ...balance, status: "settled" } });
      });
      const till = setUp({ api: { closeZeroBill: client.closeZeroBill.bind(client) } });
      if (empty) Object.assign(till.request, { emptyAfterPayment: true });
      till.till.refused.mockResolvedValue(true);
      await press(till, empty ? "close" : "print");
      expect(posted).toHaveLength(2);
      expect(posted[1]).toEqual(posted[0]);
      expect(posted[0]).not.toHaveProperty("emptyAfterPayment");
      expect(till.till.closed.mock.calls).toEqual(empty ? [[BILL, undefined, undefined]] : []);
      expect(till.api.printReceipt).not.toHaveBeenCalled();
    },
  );

  it("sends the same request again after an answer that never came", async () => {
    const posted: unknown[] = [];
    const balance = balanceOf({ outstanding: "0.00", received: "120.00" });
    const client = new TillApi("", async (_, init) => {
      if (init?.method !== "POST") return Response.json(balance);
      posted.push(JSON.parse(init.body as string));
      if (posted.length === 1) throw new TypeError("Failed to fetch");
      return Response.json({ outcome: "settled", balance, invoice: receipt });
    });
    const till = setUp({ api: { closeZeroBill: client.closeZeroBill.bind(client) } });
    await press(till);
    await press(till);
    expect(posted[0]).toMatchObject({ kind: "contribution", amount: "0.00", applied: "0.00" });
    expect(posted).toEqual([posted[0], posted[0]]);
    expect(till.till.closed).toHaveBeenCalledOnce();
  });

  it.each(["print", "email"] as const)(
    "goes on by %s when the bill read again after no answer is closed",
    async (way) => {
      const closeZeroBill = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(receipt);
      const till = setUp({ api: { closeZeroBill } });
      till.till.refused.mockResolvedValue(true);
      await (way === "print" ? press(till) : email(till));
      expect(closeZeroBill).toHaveBeenCalledTimes(2);
      expect(closeZeroBill.mock.calls[1]).toEqual(closeZeroBill.mock.calls[0]);
      expect(till.api.printReceipt).toHaveBeenCalledTimes(way === "print" ? 1 : 0);
      expect(till.api.requestEmailDelivery).toHaveBeenCalledTimes(way === "email" ? 1 : 0);
      expect(till.till.closed.mock.calls).toEqual([[BILL, receipt, undefined]]);
      expect(till.till.say.mock.lastCall).toEqual([undefined]);
      expect(till.flow.emailStep(BILL)).toBeNull();
    },
  );

  it("asks no more after a second answer that never came, or for the next person", async () => {
    for (const signsOut of [false, true]) {
      const closeZeroBill = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const till = setUp({ api: { closeZeroBill } });
      till.till.refused.mockImplementation(async () => {
        if (signsOut) till.signOut();
        return true;
      });
      await press(till);
      expect(closeZeroBill).toHaveBeenCalledTimes(signsOut ? 1 : 2);
      expect(till.till.say.mock.lastCall).toEqual(["deferred_close.unanswered"]);
      expect(till.till.closed).not.toHaveBeenCalled();
    }
  });

  it.each<[string, Partial<ReturnType<typeof balanceOf>>, number]>([
    ["closed", { status: "settled", saleId: "sale-1" }, 1],
    ["still open", { status: "open" }, 0],
    ["reopened since", { status: "open", saleId: "sale-1" }, 0],
  ])(
    "emails the receipt of a bill left before its lost answer only if it is closed: %s",
    async (_, balance, emails) => {
      const lost = deferred<never>();
      const closeZeroBill = vi
        .fn()
        .mockImplementationOnce(() => lost.promise)
        .mockResolvedValue(receipt);
      const getBillBalance = vi.fn().mockResolvedValue(balanceOf(balance));
      const till = setUp({ api: { closeZeroBill, getBillBalance } });
      const sent = email(till);
      await expect.poll(() => closeZeroBill).toHaveBeenCalledOnce();
      till.leave();
      till.flow.leave();
      lost.reject(new TypeError("Failed to fetch"));
      await sent;
      expect(getBillBalance.mock.calls).toEqual([[BILL, { signal: expect.any(AbortSignal) }]]);
      expect(closeZeroBill).toHaveBeenCalledTimes(1 + emails);
      expect(till.api.requestEmailDelivery).toHaveBeenCalledTimes(emails);
      expect(till.api.printReceipt).not.toHaveBeenCalled();
      expect(till.till.say.mock.calls).toEqual([[undefined]]);
      expect(till.till.closed.mock.calls).toEqual(emails ? [[BILL, receipt, undefined]] : []);
    },
  );

  it.each([
    ["settled", 1],
    ["open", 0],
  ] as const)(
    "prints the receipt of a bill left before its lost answer only if it is closed: %s",
    async (status, prints) => {
      const closeZeroBill = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(receipt);
      const getBillBalance = vi.fn().mockResolvedValue(balanceOf({ status }));
      const till = setUp({ api: { closeZeroBill, getBillBalance } });
      till.leave();
      await press(till);
      expect(closeZeroBill).toHaveBeenCalledTimes(1 + prints);
      expect(till.api.printReceipt.mock.calls).toEqual(prints ? [[BILL, OWED_PRINT]] : []);
    },
  );

  it("does not send a left bill's close again when it cannot be read, or for the next person", async () => {
    for (const signsOut of [false, true]) {
      const closeZeroBill = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const getBillBalance = vi.fn(async () => {
        if (!signsOut) throw new TypeError("Failed to fetch");
        till.signOut();
        return balanceOf({ status: "settled" });
      });
      const till = setUp({ api: { closeZeroBill, getBillBalance } });
      till.leave();
      await press(till);
      expect(getBillBalance).toHaveBeenCalledOnce();
      expect(closeZeroBill).toHaveBeenCalledOnce();
    }
  });

  it("does not ask again for a bill the box refused to close", async () => {
    const cause = { code: "working_order.not_open" };
    const till = setUp({ api: { closeZeroBill: vi.fn().mockRejectedValue(cause) } });
    till.till.refused.mockResolvedValue(true);
    await press(till);
    expect(till.api.closeZeroBill).toHaveBeenCalledOnce();
  });

  it("gives the next person buttons that an earlier person's close neither greys nor frees", async () => {
    const answers = [deferred<typeof receipt>(), deferred<typeof receipt>()];
    let sent = 0;
    const till = setUp({ api: { closeZeroBill: vi.fn(() => answers[sent++]!.promise) } });
    await till.ready();
    const first = till.flow.press(BILL, "print");
    till.signOut();
    await till.ready();
    const second = till.flow.press(BILL, "print");
    answers[0]!.resolve(receipt);
    await first;
    expect(till.flow.buttons(BILL).waiting).toBe(true);
    answers[1]!.resolve(receipt);
    await second;
    expect(till.flow.buttons(BILL).waiting).toBe(false);
  });

  it("says nothing over another order once the person has left the bill", async () => {
    const answer = deferred<never>();
    const till = setUp({ api: { closeZeroBill: vi.fn(() => answer.promise) } });
    await till.ready();
    const pressed = till.flow.press(BILL, "print");
    till.leave();
    answer.reject({ code: "order.payment_in_flight" });
    await pressed;
    expect(till.till.say.mock.calls).toEqual([[undefined]]);
    expect(till.till.refused).toHaveBeenCalledOnce();
  });
});

describe("Email receipt", () => {
  it("asks for the address before it closes, and Cancel closes nothing", async () => {
    const till = setUp();
    await till.ready();
    await till.flow.press(BILL, "email");
    till.flow.emailStep(BILL)!.cancel();
    expect(till.flow.emailStep(BILL)).toBeNull();
    expect(till.api.closeZeroBill).not.toHaveBeenCalled();
  });

  it("closes the bill, then emails its receipt and prints nothing", async () => {
    const till = setUp();
    await email(till);
    expect(till.api.requestEmailDelivery.mock.calls).toEqual([[BILL, ANA, expect.any(String)]]);
    expect(till.api.closeZeroBill.mock.invocationCallOrder[0]).toBeLessThan(
      till.api.requestEmailDelivery.mock.invocationCallOrder[0]!,
    );
    expect(till.api.printReceipt).not.toHaveBeenCalled();
    expect(till.till.closed.mock.calls).toEqual([[BILL, receipt, undefined]]);
    expect(till.flow.emailStep(BILL)).toBeNull();
  });

  it("sends one close for two quick sends, and opens no window while a close is under way", async () => {
    const answer = deferred<typeof receipt>();
    const till = setUp({ api: { closeZeroBill: vi.fn(() => answer.promise) } });
    await till.ready();
    await till.flow.press(BILL, "email");
    const { send, cancel } = till.flow.emailStep(BILL)!;
    const sends = [send(ANA), send(ANA)];
    cancel();
    await till.flow.press(BILL, "email");
    expect(till.flow.emailStep(BILL)).toBeNull();
    answer.resolve(receipt);
    await Promise.all(sends);
    expect(till.api.closeZeroBill).toHaveBeenCalledOnce();
  });

  it("opens no window over another order", async () => {
    const till = setUp({
      api: { requestEmailDelivery: vi.fn().mockRejectedValue({ code: "x" }) },
    });
    till.leave();
    await email(till);
    expect(till.till.closed.mock.calls).toEqual([[BILL, receipt, undefined]]);
  });

  it("is not open again when the person comes back to the bill, and a close under way still holds its buttons", async () => {
    const till = setUp({ api: { closeZeroBill: vi.fn(() => new Promise(() => {})) } });
    await till.ready();
    await till.flow.press(BILL, "email");
    till.flow.leave();
    expect(till.flow.emailStep(BILL)).toBeNull();
    await till.ready();
    void till.flow.press(BILL, "print");
    till.flow.leave();
    expect(till.flow.buttons(BILL).waiting).toBe(true);
    expect(till.api.getInvoiceDeliveryOptions).toHaveBeenCalledTimes(2);
  });

  it("keeps the window, with the refusal in it, when the close is refused", async () => {
    const closeZeroBill = vi.fn().mockRejectedValue({ code: "order.payment_in_flight" });
    const till = setUp({ api: { closeZeroBill } });
    await email(till);
    expect(till.flow.emailStep(BILL)).toMatchObject({
      busy: false,
      refusal: { text: "This order already has a card payment in progress." },
    });
    expect(till.till.say.mock.calls).toEqual([[undefined]]);
    expect(till.till.refused).toHaveBeenCalledOnce();
    expect(till.api.requestEmailDelivery).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, unknown>]>([
    ["refused", { requestEmailDelivery: vi.fn().mockRejectedValue({ code: "x" }) }],
    ["failed", { requestEmailDelivery: vi.fn().mockResolvedValue({ status: "failed" }) }],
  ])("opens the window for a receipt whose email is %s", async (_, api) => {
    const till = setUp({ api });
    await email(till);
    expect(undelivered(till)).toMatchObject({ why: "Receipt not sent", closed: "unsent" });
    expect(till.flow.emailStep(BILL)).toBeNull();
  });

  it("says so on the order instead on a till that may not print", async () => {
    const requestEmailDelivery = vi.fn().mockRejectedValue({ code: "x" });
    const till = setUp({ mayPrint: false, api: { requestEmailDelivery } });
    await email(till);
    expect(till.till.closed.mock.calls).toEqual([[BILL, receipt, undefined]]);
    expect(till.till.say).toHaveBeenLastCalledWith("paid.receipt_not_sent");
  });

  it("saves an invoice's new address, closes, and leaves the box to email it", async () => {
    const till = setUp({ invoice: acme(toOffice) });
    await email(till);
    expect(till.till.saveDelivery.mock.calls).toEqual([
      [BILL, { medium: "email", recipient: ANA }],
    ]);
    expect(till.api.requestEmailDelivery).not.toHaveBeenCalled();
    expect(undelivered(till)).toBeUndefined();
  });

  it("saves nothing for an invoice already going to that address", async () => {
    const till = setUp({ invoice: acme({ medium: "email", recipient: ANA }) });
    await email(till);
    expect(till.till.saveDelivery).not.toHaveBeenCalled();
    expect(till.api.closeZeroBill).toHaveBeenCalledOnce();
  });

  it.each([
    ["the box could not queue", []],
    ["failed", [emailAttempt("failed")]],
    ["went to paper instead", [{ ...emailAttempt("queued"), medium: "receipt" }]],
    [
      "went to another address",
      [{ ...emailAttempt("queued"), invoiceRecipientEmail: "bob@example.com" }],
    ],
  ])("opens the window for an invoice's email that %s", async (_, history) => {
    const getInvoiceDeliveries = vi.fn().mockResolvedValue({ history });
    const till = setUp({ invoice: acme(), api: { getInvoiceDeliveries } });
    await email(till);
    expect(undelivered(till)).toMatchObject({
      why: "Full invoice not delivered",
      closed: "unsent",
    });
  });

  it.each([
    ["this address", { invoiceRecipientEmail: ANA }],
    ["this address in other capitals", { invoiceRecipientEmail: "Ana@Example.com" }],
    ["an address this device is not shown", {}],
  ])("opens no window for an invoice emailed to %s", async (_, address) => {
    const history = [{ ...emailAttempt("queued"), ...address }];
    const getInvoiceDeliveries = vi.fn().mockResolvedValue({ history });
    const till = setUp({ invoice: acme(), api: { getInvoiceDeliveries } });
    await email(till);
    expect(till.till.closed.mock.calls).toEqual([[BILL, fullInvoice, undefined]]);
  });

  it("puts a refused address beside its field, and closes nothing", async () => {
    const cause = { code: "management.request_invalid", field: "delivery.recipient" };
    const till = setUp({ invoice: acme(), save: () => Promise.reject(cause) });
    await email(till);
    expect(till.flow.emailStep(BILL)!.refusal).toMatchObject({ field: "recipient" });
    expect(till.api.closeZeroBill).not.toHaveBeenCalled();
  });
});

it("closes a bill that can go neither way, and prints and says nothing", async () => {
  const till = setUp({ mayPrint: false, email: false });
  await press(till, "close");
  expect(till.till.closed.mock.calls).toEqual([[BILL, receipt, undefined]]);
  expect(till.till.say.mock.calls).toEqual([[undefined]]);
  expect(till.api.printReceipt).not.toHaveBeenCalled();
});

it("leaves an invoice's saved email address alone when only closing", async () => {
  const till = setUp({
    mayPrint: false,
    email: false,
    invoice: acme({ medium: "email", recipient: ANA }),
  });
  await press(till, "close");
  expect(till.till.saveDelivery).not.toHaveBeenCalled();
  expect(till.api.closeZeroBill).toHaveBeenCalledOnce();
});

describe("a person who signs out while it runs", () => {
  it("still gets the closed bill's receipt printed, and the next person sees nothing of it", async () => {
    const answer = deferred<typeof receipt>();
    const till = setUp({ api: { closeZeroBill: vi.fn(() => answer.promise) } });
    await till.ready();
    const pressed = till.flow.press(BILL, "print");
    till.signOut();
    answer.resolve(receipt);
    await pressed;
    expect(till.api.printReceipt).toHaveBeenCalledOnce();
    expect(till.till.closed).not.toHaveBeenCalled();
    expect(till.till.say.mock.calls).toEqual([[undefined]]);
  });

  it.each([
    [true, 1],
    [false, 0],
  ])(
    "gets no email of the closed bill's receipt, which a till that may print prints (prints: %s)",
    async (mayPrint, prints) => {
      const answer = deferred<typeof receipt>();
      const till = setUp({ mayPrint, api: { closeZeroBill: vi.fn(() => answer.promise) } });
      const sent = email(till);
      await expect.poll(() => till.api.closeZeroBill).toHaveBeenCalledOnce();
      till.signOut();
      answer.resolve(receipt);
      await sent;
      expect(till.api.requestEmailDelivery).not.toHaveBeenCalled();
      expect(till.api.printReceipt).toHaveBeenCalledTimes(prints);
      expect(till.till.closed).not.toHaveBeenCalled();
      expect(till.till.say.mock.calls).toEqual([[undefined]]);
    },
  );

  it("is not followed by a refusal the next person would read", async () => {
    const answer = deferred<typeof receipt>();
    const till = setUp({ api: { closeZeroBill: vi.fn(() => answer.promise) } });
    await till.ready();
    const pressed = till.flow.press(BILL, "print");
    till.signOut();
    answer.reject({ code: "order.payment_in_flight" });
    await pressed;
    expect(till.till.say.mock.calls).toEqual([[undefined]]);
    expect(till.till.refused).not.toHaveBeenCalled();
  });

  it("is not followed by a close the next person would see, once its email has gone", async () => {
    const queued = deferred<{ status: string }>();
    const till = setUp({ api: { requestEmailDelivery: vi.fn(() => queued.promise) } });
    const sent = email(till);
    await expect.poll(() => till.api.requestEmailDelivery).toHaveBeenCalledOnce();
    till.signOut();
    queued.resolve({ status: "queued" });
    await sent;
    expect(till.till.closed).not.toHaveBeenCalled();
  });

  it("closes nothing when only the invoice's choice was saved", async () => {
    const saved = deferred<void>();
    const till = setUp({
      invoice: acme({ medium: "email", recipient: ANA }),
      save: () => saved.promise,
    });
    await till.ready();
    const pressed = till.flow.press(BILL, "print");
    till.signOut();
    saved.resolve();
    await pressed;
    expect(till.api.closeZeroBill).not.toHaveBeenCalled();
  });

  it("leaves no email window for the next person, whose buttons are not held", async () => {
    const till = setUp({ api: { closeZeroBill: vi.fn(() => new Promise(() => {})) } });
    await till.ready();
    await till.flow.press(BILL, "email");
    void till.flow.emailStep(BILL)!.send(ANA);
    till.signOut();
    expect(till.flow.emailStep(BILL)).toBeNull();
    expect((await till.ready()).waiting).toBe(false);
  });
});

describe("another change to the bill", () => {
  const refusal = { code: "invoice.choice_locked" };

  it("greys the buttons, and a second one is not made meanwhile", async () => {
    const made = deferred<void>();
    const { flow, ready } = setUp();
    await ready();
    const change = vi.fn(() => made.promise);
    const first = flow.save(BILL, change, true);
    expect(flow.buttons(BILL).waiting).toBe(true);
    await flow.save(BILL, change, true);
    expect(change).toHaveBeenCalledOnce();
    made.resolve();
    await first;
    expect(flow.buttons(BILL).waiting).toBe(false);
  });

  it("says why it failed before the bill is read again, when it is to be", async () => {
    const { flow, till, ready } = setUp();
    await ready();
    till.refused.mockImplementationOnce(async () => {
      expect(till.say.mock.calls).toEqual([[undefined], [refusal]]);
      return false;
    });
    await flow.save(BILL, () => Promise.reject(refusal), true);
    expect(till.refused).toHaveBeenCalledExactlyOnceWith(BILL, refusal);
    await flow.save(BILL, () => Promise.reject(refusal), false);
    expect(till.refused).toHaveBeenCalledOnce();
  });

  it("says and does nothing once the person has signed out", async () => {
    const made = deferred<void>();
    const { flow, till, ready, signOut } = setUp();
    await ready();
    const change = flow.save(BILL, () => made.promise, true);
    till.say.mockClear();
    signOut();
    made.reject(refusal);
    await change;
    expect(till.say).not.toHaveBeenCalled();
    expect(till.refused).not.toHaveBeenCalled();
  });
});

describe("a reopened bill", () => {
  const due = { correctionDue: { fullInvoice: false } };
  const same = { nothingToCorrect: true };
  /** What the box answers a close that filed `correction`, beside the earlier receipt. */
  const filed = (correction?: object) => ({
    closeZeroBill: vi.fn().mockResolvedValue({ ...receipt, ...(correction && { correction }) }),
  });
  const corrected = (over: object) => ({ saleId: "sale-2", fullInvoice: false, ...over });
  const sentReceipt = ({ api }: Till) =>
    api.closeZeroBill.mock.calls.map(([, bill]) => (bill as { receipt?: object }).receipt);
  /** The till sent no document of its own. */
  const sentNothing = ({ api, till }: Till) => {
    expect(api.printReceipt).not.toHaveBeenCalled();
    expect(api.requestEmailDelivery).not.toHaveBeenCalled();
    expect(till.saveDelivery).not.toHaveBeenCalled();
  };

  it.each<[string, Setup, object]>([
    ["a receipt", { options: due }, { print: true, email: true, correction: "receipt" }],
    [
      "a full invoice, on a till that may not print",
      { options: { correctionDue: { fullInvoice: true } }, mayPrint: false },
      { print: false, email: true, correction: "invoice" },
    ],
    [
      "a receipt whose new customer waits",
      { options: { correctionDue: { fullInvoice: false, files: "new" } } },
      { print: true, email: true, correction: "new" },
    ],
    [
      "an invoice whose fixed details wait",
      { options: { correctionDue: { fullInvoice: true, files: "corrected" } } },
      { print: true, email: true, correction: "invoice" },
    ],
    ["nothing", { options: same }, { print: false, email: false, correction: "unchanged" }],
    [
      "what the box could not work out",
      { invoice: acme(toOffice) },
      { print: true, email: true, correction: "invoice" },
    ],
  ])("offers the buttons to correct %s, with no invoice line", async (_, setup, buttons) => {
    const till = setUp({ reopened: 1, ...setup });
    expect(await till.ready()).toEqual({ ...buttons, waiting: false });
    const choices = { onChange() {}, onReceipt() {} };
    expect(till.flow.closes(BILL, null, choices)).toMatchObject({ ...buttons, invoice: null });
  });

  it("a second change re-reads the button", async () => {
    const till = setUp({ reopened: 1, options: same });
    await till.ready();
    till.api.getInvoiceDeliveryOptions.mockResolvedValue({ emailAvailable: true, ...due });
    till.revise();
    expect(till.flow.buttons(BILL).waiting).toBe(true);
    expect(await till.ready()).toMatchObject({ print: true, correction: "receipt" });
    expect(till.api.getInvoiceDeliveryOptions).toHaveBeenCalledTimes(2);
  });

  it("does not show an answer read before the last change", async () => {
    const early = deferred<object>();
    const till = setUp({ reopened: 1, options: due });
    till.api.getInvoiceDeliveryOptions.mockReturnValueOnce(early.promise);
    till.flow.buttons(BILL);
    till.revise();
    await till.ready();
    early.resolve({ emailAvailable: true, ...same });
    await expect.poll(() => till.flow.buttons(BILL).correction).toBe("receipt");
  });

  it.each(["print", "email"] as const)(
    "one %s press sends one close, and the till sends no document",
    async (way) => {
      const answer =
        way === "print" ? { way: "printed" } : { way: "emailed", recipient: "Ana@Example.com" };
      const till = setUp({ reopened: 1, options: due, api: filed(corrected(answer)) });
      await (way === "print" ? press(till) : email(till));
      expect(sentReceipt(till)).toEqual([
        way === "print" ? { medium: "print" } : { medium: "email", recipient: ANA },
      ]);
      sentNothing(till);
      expect(till.till.closed).toHaveBeenCalledOnce();
      expect(undelivered(till)).toBeUndefined();
      expect(till.till.say.mock.calls).toEqual([[undefined]]);
    },
  );

  it("fills in the address the last receipt went to", async () => {
    const options = { correctionDue: { fullInvoice: false, emailedTo: ANA } };
    const till = setUp({ reopened: 1, options });
    await till.ready();
    await till.flow.press(BILL, "email");
    expect(till.flow.emailStep(BILL)).toMatchObject({ address: ANA, correction: "receipt" });
  });

  it("emails a waiting customer's new document as a full invoice", async () => {
    const till = setUp({
      reopened: 1,
      options: { correctionDue: { fullInvoice: false, files: "new" } },
    });
    await till.ready();
    await till.flow.press(BILL, "email");
    expect(till.flow.emailStep(BILL)).toMatchObject({ full: true, correction: "new" });
  });

  it("closes with no receipt chosen when nothing changed, and says nothing", async () => {
    const till = setUp({ reopened: 1, options: same, api: filed() });
    await press(till, "close");
    expect(sentReceipt(till)).toEqual([undefined]);
    sentNothing(till);
    expect(undelivered(till)).toBeUndefined();
  });

  it.each<[string, Setup, object, object]>([
    [
      "no printer took",
      { equipment: noPrinter },
      {},
      { why: "No receipt printer is assigned to this device.", closed: "unassigned" },
    ],
    ["the box only listed", {}, {}, { why: "Receipt not sent", closed: "unsent" }],
    [
      "the box only listed, a full invoice's,",
      {},
      { fullInvoice: true },
      { why: "Invoice correction not delivered", closed: "unsent" },
    ],
    [
      "the box only listed, a new invoice,",
      {},
      { fullInvoice: true, files: "new" },
      { why: "Full invoice not delivered", closed: "unsent" },
    ],
    ["another till emailed", {}, { way: "emailed" }, { why: "Not printed", closed: "unsent" }],
  ])("says so of a correction %s, and prints it by its sale", async (_, setup, over, said) => {
    const api = filed(corrected({ way: "listed", ...over }));
    const till = setUp({ reopened: 1, options: due, ...setup, api });
    await press(till);
    expect(undelivered(till)).toMatchObject({
      refunded: "Bill closed.",
      correction: true,
      ...said,
    });
    sentNothing(till);
    await undelivered(till)!.print!.send("printer-9");
    expect(till.api.reprintTransaction.mock.calls).toEqual([["sale-2", undefined, "printer-9"]]);
  });

  it.each([
    [false, "paid.receipt_not_sent"],
    [true, "invoice.corrective_not_delivered"],
    ["new", "invoice.not_delivered"],
  ])("only says so on a till that may not print (full invoice: %s)", async (full, said) => {
    const files = full === "new" ? full : undefined;
    const api = filed(corrected({ way: "listed", fullInvoice: full !== false, files }));
    const till = setUp({ reopened: 1, options: due, mayPrint: false, api });
    await email(till);
    expect(till.till.say.mock.calls.at(-1)).toEqual([said]);
    expect(till.till.closed.mock.calls[0]![2]).toBeUndefined();
  });

  it.each([
    [false, "Receipt not sent", { way: "printed" }],
    [true, "Invoice correction not delivered", { way: "printed" }],
    [false, "Receipt not sent", { way: "emailed", recipient: "bea@example.com" }],
  ])(
    "says an email did not go to its address, and offers no print (full invoice: %s, %s, %j)",
    async (fullInvoice, why, went) => {
      const api = filed(corrected({ ...went, fullInvoice }));
      const till = setUp({ reopened: 1, options: due, api });
      await email(till);
      expect(undelivered(till)).toMatchObject({ refunded: "Bill closed.", correction: true, why });
      expect(undelivered(till)).not.toHaveProperty("print");
      sentNothing(till);
    },
  );

  it.each([true, false])(
    "says nothing when the paper the box names went to the address (full invoice: %s)",
    async (fullInvoice) => {
      const went = { way: "emailed", recipient: ANA };
      const till = setUp({
        reopened: 1,
        options: due,
        api: filed(corrected({ ...went, fullInvoice })),
      });
      await email(till);
      expect(undelivered(till)).toBeUndefined();
      expect(till.till.say.mock.calls).toEqual([[undefined]]);
      sentNothing(till);
    },
  );

  it("a lost answer files once, and says what became of the correction", async () => {
    const till = setUp({
      reopened: 1,
      options: due,
      equipment: noPrinter,
      api: filed(corrected({ way: "listed" })),
    });
    till.api.closeZeroBill.mockRejectedValueOnce(new TypeError("lost"));
    till.till.refused.mockResolvedValue(true);
    await press(till);
    const [first, again, ...more] = till.api.closeZeroBill.mock.calls;
    expect(again).toEqual(first);
    expect(more).toEqual([]);
    expect(undelivered(till)).toMatchObject({ correction: true });
  });

  it.each<[string, object | undefined, number]>([
    ["listed", corrected({ way: "listed" }), 1],
    ["printed", corrected({ way: "printed" }), 0],
    ["not needed", undefined, 0],
  ])(
    "closed by Finish table with its correction %s, sends no choice",
    async (_, correction, said) => {
      const till = setUp({ reopened: 1, equipment: noPrinter, api: filed(correction) });
      await till.flow.closeAsSaved(BILL);
      expect(sentReceipt(till)).toEqual([undefined]);
      sentNothing(till);
      expect(undelivered(till) ? 1 : 0).toBe(said);
    },
  );

  it.each([
    ["bill.nothing_outstanding", "Nothing is left to pay on this bill."],
    [
      "bill.refund_in_progress",
      "A card refund on this bill is still waiting for the card provider.",
    ],
    ["bill.unsent_dishes", "This bill still has unsent dishes."],
    ["clock.unconfirmed", "Can't be recorded: the box is waiting for its time to be confirmed."],
    ["order.payment_in_flight", "This order already has a card payment in progress."],
  ])("says the box's reason (%s)", async (code, words) => {
    const closeZeroBill = vi.fn().mockRejectedValue({ code, status: 409 });
    const till = setUp({ reopened: 1, options: due, api: { closeZeroBill } });
    await press(till);
    const [said] = till.till.say.mock.calls.at(-1)!;
    expect(errorText(said, [], [])).toBe(words);
    expect(till.till.refused).toHaveBeenCalledOnce();
    expect(till.till.closed).not.toHaveBeenCalled();
  });
});

it("reads the bill again when the question about allergies is cancelled, after another way was saved", async () => {
  const unanswered = { code: "allergy.unanswered", status: 409, partyId: "v1" };
  const till = setUp({
    invoice: acme({ medium: "email", recipient: ANA }),
    api: { closeZeroBill: vi.fn().mockRejectedValue(unanswered) },
  });
  till.till.allergy = () =>
    ({ prepare: async () => null }) as unknown as ReturnType<PaidBillCloseTill["allergy"]>;
  await press(till);
  expect(till.till.saveDelivery).toHaveBeenCalledOnce();
  expect(till.till.refused).toHaveBeenCalledOnce();
  expect(till.till.say.mock.calls).toEqual([[undefined]]);
  expect(till.till.closed).not.toHaveBeenCalled();
});

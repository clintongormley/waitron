import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { TillApi } from "../api/client.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { diag } from "../diagnostics.js";
import { setLocale } from "../i18n/t.js";
import { SUBMIT_RETRY_PAUSE_MS } from "../state/draft-request.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { deferred } from "../../test/clock-app.js";
import { TillDocumentDelivery } from "./till-document-delivery.js";

class OwedPrintHost extends LitElement {}
customElements.define("test-owed-print-host", OwedPrintHost);

beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanupWidgets();
});

const refused = { code: "storage.disk_full", status: 507 };
const no = (): Promise<void> => Promise.reject(refused);
const lost = () => new TypeError("Failed to fetch");
const RECEIPT = "Receipt could not print.";
const INVOICE = "Full invoice not delivered.";

async function till(over: Partial<Record<keyof TillApi, unknown>>) {
  const { el: host } = await mountWidget<OwedPrintHost>("test-owed-print-host", {});
  const api = (
    over instanceof TillApi ? over : { getInvoiceDeliveries: vi.fn(async () => null), ...over }
  ) as TillApi;
  const shift = { session: 1, signedIn: true, ticket: { invoiceType: "F2" } as object };
  const billPlace = vi.fn((): { table?: string; bill?: string } => ({}));
  const delivery = new TillDocumentDelivery(host, {
    api: () => api,
    operatorSession: () => shift.session,
    signedIn: () => shift.signedIn,
    mayPrintReceipt: () => true,
    orderId: () => "bill-1",
    historicalReceipt: () => ({ kind: "invoice", saleId: "sale-1", workingOrderId: "bill-1" }),
    result: () => shift.ticket,
    receiptLanguages: () => ["en"],
    live: () => undefined,
    settlementOpen: () => true,
    billPlace,
    reportError: vi.fn(),
  } as unknown as ConstructorParameters<typeof TillDocumentDelivery>[1]);
  const said = () => delivery.unprinted.refusal()?.said;
  const settle = () => vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
  const print = async (billId = "bill-1", signedIn?: boolean) => {
    const printed = delivery.printOwedReceipt(billId, signedIn);
    await settle();
    return printed;
  };
  return { api, billPlace, delivery, host, shift, said, settle, print };
}

const attempt = (over: object) => ({ medium: "email", designation: "original", ...over });
const invoice = (...history: object[]) => ({
  getInvoiceDeliveries: vi.fn(async () => ({ originalCompleted: false, history })),
});

it("says a refused receipt could not print, asks once, and settles with nothing", async () => {
  const record = vi.spyOn(diag, "record");
  const printReceipt = vi.fn(no);
  const { said, print } = await till({ printReceipt });
  expect(await print()).toBeUndefined();
  expect(said()).toBe(RECEIPT);
  expect(printReceipt.mock.calls).toEqual([
    ["bill-1", { ifOwed: true, signal: expect.any(AbortSignal) }],
  ]);
  expect(record.mock.calls).toEqual([
    ["warn", "receipt.owed_request_failed", { code: refused.code }],
  ]);
});

it("sends the print once more after a lost answer, and says nothing once it is accepted", async () => {
  const printReceipt = vi.fn().mockRejectedValueOnce(lost()).mockResolvedValue(undefined);
  const { api, said, print } = await till({ printReceipt });
  expect(await print()).toBeUndefined();
  expect(printReceipt).toHaveBeenCalledTimes(2);
  expect(api.getInvoiceDeliveries).not.toHaveBeenCalled();
  expect(said()).toBeUndefined();
});

it("says so once the print has been sent three times without an answer, and logs each", async () => {
  const record = vi.spyOn(diag, "record");
  const printReceipt = vi.fn().mockRejectedValue(lost());
  const { said, settle, print } = await till({ printReceipt });
  const printed = print();
  await settle();
  await printed;
  await vi.waitFor(() => expect(said()).toBe(RECEIPT));
  const logged = ["warn", "receipt.owed_request_failed", { errorType: "TypeError" }];
  expect(printReceipt).toHaveBeenCalledTimes(3);
  expect(record.mock.calls).toEqual([logged, logged, logged]);
});

it("does not send the print again once the operator has changed", async () => {
  const printReceipt = vi.fn().mockRejectedValue(lost());
  const { api, delivery, shift, settle } = await till({ printReceipt });
  const printed = delivery.printOwedReceipt("bill-1");
  shift.session++;
  await settle();
  await settle();
  await printed;
  expect(printReceipt).toHaveBeenCalledTimes(1);
  expect(api.getInvoiceDeliveries).not.toHaveBeenCalled();
});

it("says so in one time limit and three seconds when the box answers nothing at all", async () => {
  const sent: string[] = [];
  const fetchStub = vi.fn((url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url}`);
    return new Promise<Response>((_, reject) =>
      init.signal?.addEventListener("abort", () => reject(init.signal!.reason)),
    );
  });
  const { delivery, said } = await till(new TillApi("", fetchStub as never));
  const printed = delivery.printOwedReceipt("bill-1");
  await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
  expect(await printed).toBeUndefined();
  await vi.advanceTimersByTimeAsync(2_999);
  expect(said()).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  expect(said()).toBe(RECEIPT);
  expect(sent).toEqual(["POST /api/sales/bill-1/receipt", "GET /api/sales/bill-1/deliveries"]);
});

it("drops a bill whose later print the box accepts, and closes with the last", async () => {
  const printReceipt = vi.fn(no);
  const { delivery, host, said, print } = await till({ printReceipt });
  for (const id of ["bill-1", "bill-2"]) await print(id);
  expect(said()).toBe("Receipts could not print.");
  printReceipt.mockResolvedValue(undefined);
  await print("bill-1");
  expect(said()).toBe(RECEIPT);

  const { value } = delivery.unprinted.refusal()!;
  const drawn = vi.spyOn(host, "requestUpdate");
  await print("bill-3");
  expect(drawn).not.toHaveBeenCalled();
  expect(delivery.unprinted.refusal()!.value).toBe(value);

  await print("bill-2");
  expect(drawn).toHaveBeenCalledOnce();
  expect(said()).toBeUndefined();
});

it("leaves out a bill printed while an earlier failure still asks about its invoice", async () => {
  const question = deferred<null>();
  const { said, settle, print } = await till({
    printReceipt: vi.fn().mockRejectedValueOnce(refused).mockResolvedValue(undefined),
    getInvoiceDeliveries: () => question.promise,
  });
  await print();
  await print();
  question.resolve(null);
  await settle();
  expect(said()).toBeUndefined();
});

const hangs = (_: string, { signal }: { signal: AbortSignal }) =>
  new Promise<void>((_, reject) => signal.addEventListener("abort", () => reject(lost())));

it.each([
  ["that got no answer", "the till asks again", "owed", hangs],
  ["that got no answer", "staff press Print", "pressed", hangs],
  ["the box refused", "staff press Print", "pressed", () => Promise.reject(refused)],
])("says nothing of a print %s once %s and it is accepted", async (_, __, then, first) => {
  const printReceipt = vi.fn().mockImplementationOnce(first).mockResolvedValue(undefined);
  const { delivery, said, settle } = await till({ printReceipt });
  const printed = delivery.printOwedReceipt("bill-1");
  await settle();
  if (then === "owed") await delivery.printOwedReceipt("bill-1");
  else await delivery.onPrintReceipt();
  await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
  await printed;
  await settle();
  expect(printReceipt).toHaveBeenCalledTimes(2);
  expect(said()).toBeUndefined();
});

const printed = { getInvoiceDeliveries: async () => ({ originalCompleted: true, history: [] }) };
it.each([
  ["an emailed original", invoice(attempt({ status: "sent" })), undefined],
  ["one queued to an A4 printer", invoice(attempt({ medium: "a4", status: "queued" })), undefined],
  ["a printed one", printed, undefined],
  ["no attempt", invoice(), INVOICE],
  ["a failed original", invoice(attempt({ status: "failed" })), INVOICE],
  ["an original nobody knows went", invoice(attempt({ status: "unknown" })), INVOICE],
  ["only a copy", invoice(attempt({ designation: "duplicate", status: "sent" })), INVOICE],
  ["no readable history", { getInvoiceDeliveries: vi.fn().mockRejectedValue(lost()) }, RECEIPT],
])("says what did not go for a bill with %s", async (_, read, words) => {
  const { said, print } = await till({ printReceipt: vi.fn(no), ...read });
  await print();
  expect(said()).toBe(words);
});

const at = (table: string, n: number) => ({ table, bill: `${table} · Bill ${n}` });

it.each([
  [[at("4", 2)], `4 · Bill 2: ${RECEIPT}`],
  [[at("4", 1), at("4", 2)], "4: Receipts could not print."],
  [[at("4", 1), at("7", 1)], `4 · Bill 1: ${RECEIPT} 7 · Bill 1: ${RECEIPT}`],
  [[{ bill: "Ana" }, {}], `Ana: ${RECEIPT} ${RECEIPT}`],
])("names the bills %j as they were when each print was asked for", async (places, words) => {
  const { billPlace, said, print } = await till({ printReceipt: vi.fn(no) });
  for (const [id, place] of places.entries()) {
    billPlace.mockReturnValueOnce(place);
    await print(`${id}`);
  }
  expect(said()).toBe(words);
});

type Send = (delivery: TillDocumentDelivery) => Promise<unknown>;
const again = (whole: boolean) => (d: TillDocumentDelivery) =>
  d.printAgain({ printerId: "bar", whole }, false);
const email = new CustomEvent("send", { detail: { recipient: "ana@example.org" } });

it.each<[string, Send, () => Promise<unknown>]>([
  ["reprintTransaction", again(false), no],
  ["requestPrintDelivery", again(true), no],
  ["reprint", (d) => d.reprint("bill-1", "en"), no],
  ["requestEmailDelivery", (d) => d.onSendEmail(email), async () => ({ status: "failed" })],
])("drops the bill once %s delivers its document, not when it fails", async (call, send, fails) => {
  const answer = vi.fn(async () => ({ status: "queued" }) as unknown).mockImplementationOnce(fails);
  const { delivery, said, print } = await till({ printReceipt: vi.fn(no), [call]: answer });
  await print();
  await send(delivery);
  expect([answer.mock.calls.length, said()]).toEqual([1, RECEIPT]);
  await send(delivery);
  expect(said()).toBeUndefined();
});

it("rechecks delivery without sending the email waiting from Pay", async () => {
  const requestEmailDelivery = vi.fn(async () => ({ status: "queued" }));
  const getReceiptEmailDeliveries = vi.fn(async () => null);
  const { delivery } = await till({ requestEmailDelivery, getReceiptEmailDeliveries });
  delivery.payEmail.set("bill-1", "ana@example.org", 1);
  await delivery.refreshReceiptPrint(new CustomEvent("refresh-receipt", { detail: "read-only" }));
  expect(getReceiptEmailDeliveries).toHaveBeenCalledExactlyOnceWith("bill-1");
  expect(requestEmailDelivery).not.toHaveBeenCalled();
  await delivery.refreshReceiptPrint();
  expect(requestEmailDelivery).toHaveBeenCalledOnce();
});

it.each<[string, Send]>([
  ["printOwedReceipt", async (d) => d.printOwedReceipt("bill-1")],
  ["refreshReceiptPrint", (d) => d.refreshReceiptPrint()],
])(
  "drops the bill once %s sends the email asked for at Pay, not when it fails",
  async (_, send) => {
    const requestEmailDelivery = vi
      .fn(async () => ({ status: "queued" }))
      .mockResolvedValueOnce({ status: "failed" })
      .mockRejectedValueOnce(refused);
    const { delivery, said, print } = await till({ printReceipt: vi.fn(no), requestEmailDelivery });
    await print();
    for (const words of [RECEIPT, RECEIPT, undefined]) {
      delivery.payEmail.set("bill-1", "ana@example.org", 1);
      await send(delivery);
      expect(said()).toBe(words);
    }
    expect(requestEmailDelivery).toHaveBeenCalledTimes(3);
  },
);

it("keeps the bill when what prints is an advance's own receipt", async () => {
  const reprintTransaction = vi.fn(async () => {});
  const { delivery, said, print, shift } = await till({
    printReceipt: vi.fn(no),
    reprintTransaction,
  });
  await print();
  shift.ticket = { invoiceType: "F2", restoredCard: { advanceSaleId: "sale-9" } };
  await delivery.reprint("bill-1", "en");
  expect(reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-9", undefined);
  expect(said()).toBe(RECEIPT);
});

it("counts each bill once, and names receipts before an invoice", async () => {
  const getInvoiceDeliveries = vi.fn(async (id: string) =>
    id === "invoice" ? { originalCompleted: false, history: [] } : null,
  );
  const { said, print } = await till({ printReceipt: vi.fn(no), getInvoiceDeliveries });
  for (const id of ["invoice", "bill-1", "bill-1"]) await print(id);
  expect(said()).toBe(`${RECEIPT} ${INVOICE}`);
  await print("bill-2");
  expect(said()).toBe(`Receipts could not print. ${INVOICE}`);
});

it("tells nobody who has signed in since the print was asked for", async () => {
  const { delivery, said, settle, shift } = await till({ printReceipt: vi.fn(no) });
  const printed = delivery.printOwedReceipt("bill-1");
  shift.session++;
  await settle();
  await printed;
  expect(said()).toBeUndefined();
});

it.each([
  ["by a caller that knows nobody is signed in", false, true],
  ["with nobody signed in", true, false],
])("says nothing of a print asked for %s, nor of its retry", async (_, caller, signedIn) => {
  const printReceipt = vi.fn(no);
  const { delivery, said, settle, print, shift } = await till({ printReceipt });
  shift.signedIn = signedIn;
  await print("bill-1", caller);
  expect(said()).toBeUndefined();
  shift.signedIn = true;
  delivery.retryOwedReceipts();
  await settle();
  expect(printReceipt).toHaveBeenCalledTimes(caller ? 1 : 2);
  expect(said()).toBeUndefined();
});

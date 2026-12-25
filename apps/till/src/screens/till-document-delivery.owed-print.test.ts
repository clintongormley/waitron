import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { TillApi } from "../api/client.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { diag } from "../diagnostics.js";
import { setLocale } from "../i18n/t.js";
import { SUBMIT_RETRY_PAUSE_MS } from "../state/draft-request.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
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
const lost = () => new TypeError("Failed to fetch");
const RECEIPT = "Receipt could not print.";
const INVOICE = "Full invoice not delivered.";

async function till(over: Partial<Record<keyof TillApi, unknown>>) {
  const { el: host } = await mountWidget<OwedPrintHost>("test-owed-print-host", {});
  const api = (
    over instanceof TillApi ? over : { getInvoiceDeliveries: vi.fn(async () => null), ...over }
  ) as TillApi;
  const shift = { session: 1, signedIn: true };
  const delivery = new TillDocumentDelivery(host, {
    api: () => api,
    operatorSession: () => shift.session,
    signedIn: () => shift.signedIn,
    mayPrintReceipt: () => true,
  } as unknown as ConstructorParameters<typeof TillDocumentDelivery>[1]);
  const said = () => delivery.unprinted.refusal()?.said;
  const settle = () => vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
  const print = async (billId = "bill-1", signedIn?: boolean) => {
    const printed = delivery.printOwedReceipt(billId, signedIn);
    await settle();
    return printed;
  };
  return { api, delivery, shift, said, settle, print };
}

const attempt = (over: object) => ({ medium: "email", designation: "original", ...over });
const invoice = (...history: object[]) => ({
  getInvoiceDeliveries: vi.fn(async () => ({ originalCompleted: false, history })),
});

it("says a refused receipt could not print, asks once, and settles with nothing", async () => {
  const record = vi.spyOn(diag, "record");
  const printReceipt = vi.fn().mockRejectedValue(refused);
  const { said, print } = await till({ printReceipt });
  expect(await print()).toBeUndefined();
  expect(said()).toBe(RECEIPT);
  expect(printReceipt.mock.calls).toEqual([["bill-1", { ifOwed: true }]]);
  expect(record).toHaveBeenCalledExactlyOnceWith("warn", "receipt.owed_request_failed", {
    code: refused.code,
  });
});

it("sends the print once more after a lost answer, and says nothing once it is accepted", async () => {
  const printReceipt = vi.fn().mockRejectedValueOnce(lost()).mockResolvedValue(undefined);
  const { api, said, print } = await till({ printReceipt });
  expect(await print()).toBeUndefined();
  expect(printReceipt).toHaveBeenCalledTimes(2);
  expect(api.getInvoiceDeliveries).not.toHaveBeenCalled();
  expect(said()).toBeUndefined();
});

it("says so after two prints that each got no answer in the till's time limit", async () => {
  const sent: string[] = [];
  const fetchStub = vi.fn((url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url}`);
    if (init.method === "GET") return Promise.resolve(new Response("null"));
    return new Promise<Response>((_, reject) =>
      init.signal?.addEventListener("abort", () => reject(init.signal!.reason)),
    );
  });
  const { delivery, said } = await till(new TillApi("", fetchStub as never));
  const printed = delivery.printOwedReceipt("bill-1");
  await vi.advanceTimersByTimeAsync(READ_LIMIT_MS + SUBMIT_RETRY_PAUSE_MS);
  expect([sent.length, said()]).toEqual([2, undefined]);
  await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
  await printed;
  await vi.waitFor(() => expect(said()).toBe(RECEIPT));
  const print = "POST /api/sales/bill-1/receipt";
  expect(sent).toEqual([print, print, "GET /api/sales/bill-1/deliveries"]);
});

it.each([
  ["emailed", invoice(attempt({ status: "sent" }))],
  ["queued to an office printer", invoice(attempt({ medium: "a4", status: "queued" }))],
  [
    "already printed",
    { getInvoiceDeliveries: async () => ({ originalCompleted: true, history: [] }) },
  ],
])("says nothing of a full invoice whose original is %s", async (_, read) => {
  const { said, print } = await till({
    printReceipt: vi.fn().mockRejectedValue(refused),
    ...read,
  });
  await print();
  expect(said()).toBeUndefined();
});

it.each([
  ["no attempt", invoice(), INVOICE],
  ["a failed original", invoice(attempt({ status: "failed" })), INVOICE],
  ["an original nobody knows went", invoice(attempt({ status: "unknown" })), INVOICE],
  ["only a copy", invoice(attempt({ designation: "duplicate", status: "sent" })), INVOICE],
  ["no readable history", { getInvoiceDeliveries: vi.fn().mockRejectedValue(lost()) }, RECEIPT],
])("says what did not go for a bill with %s", async (_, read, words) => {
  const { said, print } = await till({
    printReceipt: vi.fn().mockRejectedValue(refused),
    ...read,
  });
  await print();
  expect(said()).toBe(words);
});

it("counts each bill once, and names receipts before an invoice", async () => {
  const getInvoiceDeliveries = vi.fn(async (id: string) =>
    id === "invoice" ? { originalCompleted: false, history: [] } : null,
  );
  const { said, print } = await till({
    printReceipt: vi.fn().mockRejectedValue(refused),
    getInvoiceDeliveries,
  });
  for (const id of ["invoice", "bill-1", "bill-1"]) await print(id);
  expect(said()).toBe(`${RECEIPT} ${INVOICE}`);
  await print("bill-2");
  expect(said()).toBe(`Receipts could not print. ${INVOICE}`);
});

it("tells nobody who has signed in since the print was asked for", async () => {
  const { delivery, said, settle, shift } = await till({
    printReceipt: vi.fn().mockRejectedValue(refused),
  });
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
  const printReceipt = vi.fn().mockRejectedValue(refused);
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

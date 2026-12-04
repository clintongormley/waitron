import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  emit,
  flush,
  invoiceOf,
  openTable,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import { billOptions, billRow, listPage } from "../test/find-bill-fixtures.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApp } from "./till-app.js";
import type { CapabilityFlag } from "./layout.js";
import type { CloseDeferredResult } from "./api/deferred-close-types.js";
import type { TillDeferredCloseDialog } from "./widgets/deferred-close-dialog.js";
import "./till-app.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const edit = {
  billId: "wo-9",
  editorId: null,
  editorName: null,
  editorVersion: 4,
  draftId: null,
  draftRevision: null,
};
const left = {
  ...billRow({
    workingOrderId: "wo-9",
    partyId: "party-9",
    orderStatus: "placed",
    collectionStatus: "left_without_paying",
    invoiceNumber: "FS/160",
    saleId: "s-160",
    state: "unpaid",
    paid: "0.00",
    stillOwed: "120.00",
    total: "120.00",
  }),
  edit,
  close: {
    revision: 8,
    total: "120.00",
    invoiceType: "F2" as const,
    recipient: null,
    receiptLanguage: "ca",
  },
};
const closed: CloseDeferredResult = {
  submissionId: "s",
  workingOrderId: "wo-9",
  saleId: "s-160",
  invoiceNumber: "FS/160",
  classification: "deferred_payment",
  closedAt: "2026-12-04T20:30:00.000Z",
  businessDay: "2026-12-04",
  total: "120.00",
  currency: "EUR",
  party: { state: "closed", blockers: [] },
};

const collection = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-find-bill-dialog")?.shadowRoot ?? null;
const closing = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillDeferredCloseDialog>("till-deferred-close-dialog");

/** Opens the bill in Find a bill's collection window and presses Close as deferred payment there,
 * waiting until the collection window has closed and Pay's history step has gone back. */
async function closeFromFindBill(over: Record<string, unknown> = {}) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: [...till.capabilities, "close-deferred"] as CapabilityFlag[],
    }),
    getFindBill: vi.fn().mockResolvedValue(left),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listBills: vi.fn().mockResolvedValue(listPage([left])),
    closeDeferred: vi.fn().mockResolvedValue(closed),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("120.00")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: left });
  await vi.waitFor(() =>
    expect(collection(el)?.querySelector("[data-close-deferred]")).toBeTruthy(),
  );
  const dialog = el.shadowRoot!.querySelector("till-find-bill-dialog")!;
  const closedWindow = new Promise((done) =>
    dialog.addEventListener("find-bill-close", done, { once: true }),
  );
  const stepped = new Promise((done) => window.addEventListener("popstate", done, { once: true }));
  collection(el)!.querySelector<HTMLElement>("[data-close-deferred]")!.click();
  await closedWindow;
  await stepped;
  await flush(el, 4);
  expect(closing(el)?.open).toBe(true);
  return { el, api };
}

async function confirm(el: TillApp): Promise<void> {
  closing(el)!.shadowRoot!.querySelector<HTMLElement>("[data-deferred-close-confirm]")!.click();
  await flush(el, 8);
}

const sent = {
  expectedRevision: 8,
  expectedTotal: "120.00",
  expectedEdit: { billId: "wo-9", editorVersion: 4, draftId: null, draftRevision: null },
  invoiceType: "F2",
  recipient: null,
  receiptLanguage: "ca",
  delivery: null,
  partyFinish: null,
};

it("a confirm sends the close as the read gave it, then the documents window opens", async () => {
  const { el, api } = await closeFromFindBill();
  await confirm(el);
  await vi.waitFor(() => expect(api.getFiledTicket).toHaveBeenCalledWith("wo-9"));
  expect(api.closeDeferred).toHaveBeenCalledWith("wo-9", {
    submissionId: expect.any(String),
    ...sent,
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull(),
  );
  expect(closing(el)).toBeNull();
});

it("a refusal closes the window and the screen says why", async () => {
  const refusal = { code: "deferred_close.ineligible", reason: "prior_payment" };
  const { el, api } = await closeFromFindBill({
    closeDeferred: vi.fn().mockRejectedValue(refusal),
  });
  const partyReads = vi.mocked(api.getPartyBills).mock.calls.length;
  await confirm(el);
  await vi.waitFor(() => expect(closing(el)).toBeNull());
  expect(el.shadowRoot!.textContent).toContain(
    codeMessage("deferred_close.ineligible", undefined, { reason: "prior_payment" }),
  );
  await flush(el, 4);
  expect(api.getPartyBills).toHaveBeenCalledTimes(partyReads);
});

it("after no answer, the next confirm sends again and the documents window opens", async () => {
  const closeDeferred = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue(closed);
  const { el, api } = await closeFromFindBill({ closeDeferred });
  await confirm(el);
  await vi.waitFor(() => expect(closing(el)?.busy).toBe(false));
  expect(closing(el)?.open).toBe(true);
  await confirm(el);
  await vi.waitFor(() => expect(api.getFiledTicket).toHaveBeenCalledWith("wo-9"));
  expect(closeDeferred).toHaveBeenCalledTimes(2);
  const [first, second] = closeDeferred.mock.calls.map((call) => call[1].submissionId);
  expect(second).not.toBe(first);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull(),
  );
});

it("Cancel after no answer takes the close this window sent as its answer", async () => {
  const closeDeferred = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const getDeferredClosure = vi.fn(async () => ({
    closure: { ...closed, submissionId: closeDeferred.mock.calls[0]![1].submissionId },
  }));
  const { el, api } = await closeFromFindBill({ closeDeferred, getDeferredClosure });
  await confirm(el);
  await vi.waitFor(() => expect(closing(el)?.busy).toBe(false));
  const window = closing(el)!;
  const cancelled = new Promise((done) =>
    window.addEventListener("deferred-close-cancel", done, { once: true }),
  );
  window.shadowRoot!.querySelector<HTMLElement>("[data-deferred-close-cancel]")!.click();
  await cancelled;
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull(),
  );
  expect(getDeferredClosure).toHaveBeenCalledWith("wo-9");
  expect(api.getFiledTicket).toHaveBeenCalledWith("wo-9");
  expect(api.getFindBill).toHaveBeenCalledTimes(1);
  expect(closeDeferred).toHaveBeenCalledTimes(1);
});

it("Cancel returns to the collection window on the same bill", async () => {
  const { el, api } = await closeFromFindBill();
  const window = closing(el)!;
  const cancelled = new Promise((done) =>
    window.addEventListener("deferred-close-cancel", done, { once: true }),
  );
  window.shadowRoot!.querySelector<HTMLElement>("[data-deferred-close-cancel]")!.click();
  await cancelled;
  await vi.waitFor(() =>
    expect(collection(el)?.querySelector("[data-close-deferred]")).toBeTruthy(),
  );
  expect(api.getFindBill).toHaveBeenCalledTimes(2);
  expect(vi.mocked(api.getFindBill).mock.calls[1]![0]).toBe("wo-9");
  expect(closing(el)).toBeNull();
  expect(api.closeDeferred).not.toHaveBeenCalled();
});

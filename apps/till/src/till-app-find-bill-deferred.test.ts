import { modalOpen } from "@waitron/ui/src/modal-layer.js";
import { userEvent } from "vitest/browser";
import { SPANISH_CUSTOMER } from "../test/invoice-choice-requests-app.js";
import type { FoundBillClose } from "./api/find-bill-api.js";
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
import { billOptions, billRow, listPage, transactionRow } from "../test/find-bill-fixtures.js";
import { appRefusals, expectRefusal } from "../test/order-refusal.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { cleanupWidgets, mountWidget, segmentedButton } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { catalanCorrections } from "./i18n/strings/corrections.js";
import type { TillApp } from "./till-app.js";
import type { StringKey } from "./i18n/strings.js";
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
const other = {
  ...billRow({
    workingOrderId: "wo-10",
    orderStatus: "placed",
    collectionStatus: "waiting_for_payment",
    invoiceNumber: "FS/161",
    saleId: "s-161",
    state: "unpaid",
    paid: "0.00",
    stillOwed: "30.00",
    total: "30.00",
  }),
  edit: null,
  close: null,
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

/** Opens the bill in Find a bill's collection window and presses Defer payment there,
 * waiting until the collection window has closed and Pay's history step has gone back. */
type FoundRow = Omit<typeof left, "edit" | "close"> & {
  close: FoundBillClose;
  edit: typeof edit | null;
};

async function closeFromFindBill(over: Record<string, unknown> = {}, row: FoundRow = left) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: [...till.capabilities, "close-deferred"] as CapabilityFlag[],
    }),
    getFindBill: vi.fn().mockResolvedValue(row),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listBills: vi.fn().mockResolvedValue(listPage([row])),
    closeDeferred: vi.fn().mockResolvedValue(closed),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("120.00")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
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

const documents = (el: TillApp) => el.shadowRoot!.querySelector("till-settlement-document-dialog");

/** Opens the other bill in Find a bill, waiting until its collection window shows it. */
async function openOther(el: TillApp): Promise<void> {
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: other });
  await vi.waitFor(() => expect(collection(el)?.textContent).toContain("FS/161"));
}

/** Presses the pay-later window's Cancel, waiting for its event. */
async function cancel(el: TillApp): Promise<void> {
  const window = closing(el)!;
  const cancelled = new Promise((done) =>
    window.addEventListener("deferred-close-cancel", done, { once: true }),
  );
  window.shadowRoot!.querySelector<HTMLElement>("[data-deferred-close-cancel]")!.click();
  await cancelled;
}

const eitherBill = (id: string) => Promise.resolve(id === "wo-10" ? other : left);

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

it.each(["ca-ES", "ca-ES-valencia"])(
  "opens the customer document in %s after deferring a bill",
  async (locale) => {
    const { el } = await closeFromFindBill();
    setLocale(locale);
    await confirm(el);
    await vi.waitFor(() => {
      const dialog = documents(el)?.shadowRoot;
      expect(dialog?.querySelector("wt-dialog")?.heading).toBe(
        catalanCorrections["settlement.document"],
      );
      expect(dialog?.querySelector("[data-settlement-done]")?.textContent?.trim()).toBe(
        catalanCorrections["settlement.done"],
      );
    });
  },
);

/** A placed bill not yet invoiced, as a device without the Counter finds it. */
const placedCounter: FoundRow = {
  ...left,
  ...billRow({
    workingOrderId: "wo-9",
    partyId: null,
    orderStatus: "placed",
    collectionStatus: null,
    invoiceNumber: null,
    saleId: undefined,
    state: "unpaid",
    paid: "0.00",
    stillOwed: "120.00",
    total: "120.00",
  }),
  edit: null,
};

it("offers the close on a placed Counter bill not yet invoiced that a device without the Counter collects", async () => {
  const { el, api } = await closeFromFindBill(
    {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        receiptLanguages: ["es", "ca"],
        capabilities: [...till.capabilities, "close-deferred"] as CapabilityFlag[],
      }),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
    },
    placedCounter,
  );
  expect(closing(el)!.bill).toMatchObject({ total: "120.00", issued: false });
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith("wo-9", {
    submissionId: expect.any(String),
    ...sent,
    expectedEdit: null,
  });
});

const toInvoice: FoundRow = {
  ...placedCounter,
  close: {
    ...left.close,
    invoiceType: "F1",
    recipient: { ...SPANISH_CUSTOMER, countryCode: "ES" },
  },
};
const byEmail = { medium: "email" as const, recipient: "ana@example.org" };

async function confirmByEmail(el: TillApp): Promise<void> {
  const root = closing(el)!.shadowRoot!;
  await userEvent.click(segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email")!);
  await userEvent.fill(
    root.querySelector('wt-input[name="email"]')!.shadowRoot!.querySelector("input")!,
    byEmail.recipient,
  );
  await confirm(el);
}

it.each(["changed", "refused", "not offered"])(
  "Find a bill changes delivery only with order taking: %s",
  async (outcome) => {
    const orders = outcome !== "not offered";
    const { recipient } = toInvoice.close;
    const { el, api } = await closeFromFindBill(
      {
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: [
            ...till.capabilities,
            "close-deferred",
            ...(orders ? ["take-orders"] : []),
          ],
        }),
        getInvoiceDeliveryOptions: vi
          .fn()
          .mockResolvedValue({ printers: [], emailAvailable: true }),
        getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
        setOrderInvoiceChoice:
          outcome === "refused"
            ? vi.fn().mockRejectedValue({ code: "invoice_delivery.email_unavailable" })
            : vi.fn().mockResolvedValue({ revision: 9 }),
      },
      toInvoice,
    );
    const root = closing(el)!.shadowRoot!;
    const email = segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email");
    if (!orders) {
      expect(email).toBeNull();
      await confirm(el);
      expect(api.closeDeferred).toHaveBeenCalledWith(
        "wo-9",
        expect.objectContaining({ expectedRevision: 8, recipient }),
      );
      return;
    }
    expect(root.querySelector("wt-form-actions")).toHaveProperty("error", "");
    await confirmByEmail(el);
    if (outcome === "refused") {
      expect(root.querySelector("wt-form-actions")).toHaveProperty(
        "error",
        codeMessage("invoice_delivery.email_unavailable"),
      );
      expect(closing(el)!.busy).toBe(false);
      expect(api.closeDeferred).not.toHaveBeenCalled();
      return;
    }
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledBefore(vi.mocked(api.closeDeferred));
    expect(api.closeDeferred).toHaveBeenCalledWith(
      "wo-9",
      expect.objectContaining({
        expectedRevision: 9,
        recipient,
        delivery: byEmail,
      }),
    );
  },
);

const windowSays = (el: TillApp) =>
  collection(el)
    ?.querySelector("wt-form-actions")
    ?.shadowRoot!.querySelector(".form-message")
    ?.textContent?.trim();
const pageSays = (el: TillApp) => appRefusals(el).map((line) => line.textContent!.trim());

/** Confirms the close with the invoice to go by email, the box not answering that change; the
 * bill's next read answers `reread`. */
async function emailUnanswered(
  reread: (id: string) => Promise<unknown>,
  setOrderInvoiceChoice = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue({ revision: 9 }),
) {
  const opened = await closeFromFindBill(
    {
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
      getFindBill: vi.fn(reread).mockResolvedValueOnce(toInvoice),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [...till.capabilities, "close-deferred", "take-orders"],
      }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
      setOrderInvoiceChoice,
    },
    toInvoice,
  );
  await confirmByEmail(opened.el);
  return opened;
}

it.each([true, false])(
  "the bill's window says the invoice change got no answer and defers it as read again (changed: %s)",
  async (changed) => {
    const close = { ...toInvoice.close, revision: 9, invoiceDelivery: byEmail };
    const { el, api } = await emailUnanswered(() =>
      Promise.resolve(changed ? { ...toInvoice, close } : toInvoice),
    );
    await vi.waitFor(() => expect(windowSays(el)).toBe(t("bill_pay.invoice_unanswered")));
    expect(api.getFindBill).toHaveBeenCalledTimes(2);
    collection(el)!.querySelector<HTMLElement>("[data-close-deferred]")!.click();
    await vi.waitFor(() => expect(closing(el)?.open).toBe(true));
    await flush(el, 4);
    await (changed ? confirm(el) : confirmByEmail(el));
    const choices = vi.mocked(api.setOrderInvoiceChoice).mock.calls.map((call) => call[1].revision);
    expect(choices).toEqual(changed ? [8] : [8, 8]);
    expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith(
      "wo-9",
      expect.objectContaining({ expectedRevision: 9, delivery: byEmail }),
    );
  },
);

const paid = {
  ...toInvoice,
  orderStatus: "settled",
  state: "paid-not-handed-over",
  paid: "120.00",
  stillOwed: "0.00",
  close: null,
};
const findBill = "till-find-bill-screen:not([hidden])";

/** Leaves Find a bill, comes back and opens the other bill. */
async function leaveForOther(el: TillApp): Promise<void> {
  emit(shell(el), "screen-select", { screen: "floor", allZones: true });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector(findBill)).toBeNull());
  await flush(el);
  emit(shell(el), "find-bill");
  await flush(el);
  await openOther(el);
}

it.each<{
  when: string;
  meanwhile?: (el: TillApp) => Promise<void>;
  answer?: () => Promise<unknown>;
  shows?: string;
  inWindow?: StringKey;
  onPage?: StringKey;
}>([
  { when: "finds it still unpaid", inWindow: "bill_pay.invoice_unanswered" },
  {
    when: "gets no answer",
    answer: () => Promise.reject(new TypeError("Failed to fetch")),
    onPage: "bill_pay.invoice_unanswered",
  },
  {
    when: "is aborted as the person leaves for another bill",
    meanwhile: leaveForOther,
    answer: () => Promise.reject(new DOMException("Aborted", "AbortError")),
  },
  { when: "finds it paid", answer: () => Promise.resolve(paid), shows: "till-ticket-view" },
  {
    when: "finds it gone",
    answer: () => Promise.reject({ code: "working_order.not_found" }),
    onPage: "held.stale",
  },
])(
  "after an unanswered invoice change, the bill's next read $when",
  async ({
    meanwhile,
    answer = () => Promise.resolve(toInvoice),
    shows = findBill,
    inWindow,
    onPage,
  }) => {
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    const { el } = await emailUnanswered((id) =>
      id === "wo-10" ? Promise.resolve(other) : held.then(answer),
    );
    await meanwhile?.(el);
    release();
    await flush(el, 8);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(shows)).not.toBeNull());
    expect(windowSays(el)).toBe(inWindow && t(inWindow));
    // The page holds its refusals back while a window covers it.
    collection(el)?.querySelector<HTMLElement>('wt-form-actions > [slot="cancel"]')!.click();
    await vi.waitFor(() => expect(modalOpen()).toBe(false));
    await flush(el);
    expect(pageSays(el)).toEqual(onPage ? [t(onPage)] : []);
  },
);

it("an invoice change that fails after the person has opened another bill leaves that bill's window", async () => {
  let fail!: (error: unknown) => void;
  const { el, api } = await emailUnanswered(
    () => Promise.resolve(other),
    vi.fn(() => new Promise((_, reject) => (fail = reject))),
  );
  await leaveForOther(el);
  fail(new TypeError("Failed to fetch"));
  await flush(el, 8);
  expect(vi.mocked(api.getFindBill).mock.calls.map(([id]) => id)).toEqual(["wo-9", "wo-10"]);
  expect(windowSays(el)).toBeUndefined();
});

it("the page says an invoice change got no answer when the bill's next read opens Pay on its reader", async () => {
  const { el } = await emailUnanswered(() =>
    Promise.resolve({ ...toInvoice, pendingReader: true, close: null }),
  );
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull(),
  );
  await expectRefusal(el, t("bill_pay.invoice_unanswered"));
});

it("a confirm on a bill whose invoice has a newer version opens that version, not the bill's documents", async () => {
  const { el, api } = await closeFromFindBill({
    getFiledTicket: vi.fn().mockResolvedValue({
      ...invoiceOf("120.00"),
      newestVersion: { saleId: "s-fr", number: "FR/3" },
    }),
    getTransactionReceipt: vi
      .fn()
      .mockResolvedValue({ ...invoiceOf("120.00"), invoiceType: "R4", invoiceNumber: "FR/3" }),
  });
  await confirm(el);
  const ticket = () => el.shadowRoot!.querySelector("till-ticket-view");
  await vi.waitFor(() => expect(ticket()?.saleId).toBe("s-fr"));
  expect(api.getTransactionReceipt).toHaveBeenCalledWith("s-fr", expect.anything());
  expect(documents(el)).toBeNull();
  expect(closing(el)).toBeNull();
});

it("a refusal closes the window and the screen says why", async () => {
  const refusal = { code: "deferred_close.ineligible", reason: "prior_tender" };
  const { el, api } = await closeFromFindBill({
    closeDeferred: vi.fn().mockRejectedValue(refusal),
  });
  const partyReads = vi.mocked(api.getPartyBills).mock.calls.length;
  await confirm(el);
  await vi.waitFor(() => expect(closing(el)).toBeNull());
  await expectRefusal(
    el,
    codeMessage("deferred_close.ineligible", undefined, { reason: "prior_tender" }),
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

it("a documents read that fails says so on the screen", async () => {
  const { el, api } = await closeFromFindBill({
    getFiledTicket: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  await confirm(el);
  await vi.waitFor(() => expect(api.getFiledTicket).toHaveBeenCalledWith("wo-9"));
  await expectRefusal(el, t("deferred_close.ticket_unread"));
  expect(documents(el)).toBeNull();
  expect(closing(el)).toBeNull();
});

it("Cancel after no answer, with the bill not closed, reads the bill back into the collection window", async () => {
  const getDeferredClosure = vi.fn().mockResolvedValue({ closure: null });
  const { el, api } = await closeFromFindBill({
    closeDeferred: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    getDeferredClosure,
  });
  await confirm(el);
  await vi.waitFor(() => expect(closing(el)?.busy).toBe(false));
  await cancel(el);
  await vi.waitFor(() =>
    expect(collection(el)?.querySelector("[data-close-deferred]")).toBeTruthy(),
  );
  expect(getDeferredClosure).toHaveBeenCalledWith("wo-9");
  expect(api.getFindBill).toHaveBeenCalledTimes(2);
  expect(vi.mocked(api.getFindBill).mock.calls[1]![0]).toBe("wo-9");
  expect(api.getFiledTicket).not.toHaveBeenCalled();
});

it("a documents read answering after another bill was opened leaves that bill's window alone", async () => {
  for (const answer of ["ticket", "failure"] as const) {
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    const getFiledTicket = vi.fn(async () => {
      await held;
      if (answer === "failure") throw new TypeError("Failed to fetch");
      return invoiceOf("120.00");
    });
    const { el } = await closeFromFindBill({
      getFiledTicket,
      getFindBill: vi.fn(eitherBill),
    });
    await confirm(el);
    await vi.waitFor(() => expect(getFiledTicket).toHaveBeenCalledWith("wo-9"));
    await openOther(el);
    release();
    await flush(el, 8);
    expect(documents(el), answer).toBeNull();
    expect(el.shadowRoot!.textContent, answer).not.toContain(t("deferred_close.ticket_unread"));
    expect(collection(el)?.textContent, answer).toContain("FS/161");
    cleanupWidgets();
  }
});

it("Cancel's closure read answering after another bill was opened leaves that bill's window alone", async () => {
  let release!: (answer: { closure: null }) => void;
  const getDeferredClosure = vi.fn(
    () => new Promise<{ closure: null }>((done) => (release = done)),
  );
  const getFindBill = vi.fn(eitherBill);
  const { el } = await closeFromFindBill({
    closeDeferred: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    getDeferredClosure,
    getFindBill,
  });
  await confirm(el);
  await vi.waitFor(() => expect(closing(el)?.busy).toBe(false));
  await cancel(el);
  await vi.waitFor(() => expect(getDeferredClosure).toHaveBeenCalledWith("wo-9"));
  await openOther(el);
  release({ closure: null });
  await flush(el, 8);
  expect(getFindBill.mock.calls.map(([id]) => id)).toEqual(["wo-9", "wo-10"]);
  expect(collection(el)?.textContent).toContain("FS/161");
});

it("a documents read answering after a transaction or correction was opened leaves it alone", async () => {
  for (const opened of ["transaction", "correction"] as const) {
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    const getFiledTicket = vi.fn(async () => {
      await held;
      return invoiceOf("120.00");
    });
    const { el } = await closeFromFindBill({
      getFiledTicket,
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("30.00")),
    });
    await confirm(el);
    await vi.waitFor(() => expect(getFiledTicket).toHaveBeenCalledWith("wo-9"));
    const find = el.shadowRoot!.querySelector("till-find-bill-screen")!;
    if (opened === "transaction")
      emit(find, "find-transaction-open", { row: transactionRow({ workingOrderId: "wo-4" }) });
    else emit(find, "find-refund-open", { saleId: "s-200" });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-ticket-view"), opened).not.toBeNull(),
    );
    release();
    await flush(el, 8);
    expect(documents(el), opened).toBeNull();
    cleanupWidgets();
  }
});

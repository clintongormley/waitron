import { BAR_PRINTER, receiptPrinterEquipment, roleOf } from "../test/pay-equipment-fixtures.js";
import { BillPaymentChecks } from "./state/bill-payment-checks.js";
import { invoiceScreen } from "../test/invoice-screen.js";
import { appRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { TillApp } from "./till-app.js";
import {
  segmentedButton,
  cleanupWidgets,
  expectActionsSideBySide,
  expectActionsStacked,
  mountWidget,
  pageAt,
  panelBackButton,
  resetPage,
  usePhoneFont,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { es } from "./i18n/strings.js";
import { codeMessage } from "./i18n/codes.js";
import {
  balanceOf,
  billOf,
  emit,
  expectReaderChecks,
  flush,
  floor,
  invoiceOf,
  line,
  lock,
  money,
  openDialog,
  openTable,
  paymentOf,
  press,
  resetBillPayDrafts,
  shell,
  stubApi,
  takeBillPaymentFromDialog,
  tableOrder,
  text,
  till,
} from "../test/bill-pay-app.js";
import { holdNext } from "../test/clock-app.js";
import type { CounterWaitingOrder } from "./api/orders-api.js";
import type { PartyBill } from "./api/floor-api.js";
import type { TillSaleResult } from "./api/payments-api.js";
import type { CurrentOrders } from "./api/kitchen-api.js";
import type { StaffNotice } from "./api/device-session-api.js";
import type { CloseDeferredResult } from "./api/deferred-close-types.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillDeferredCloseDialog } from "./widgets/deferred-close-dialog.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const CLOCK_WAITING: StaffNotice = {
  owner: "box-clock",
  key: "clock.unconfirmed",
  code: "clock.unconfirmed",
  severity: "error",
  params: { agreed: 1, cause: "start" },
};

const noOrders: CurrentOrders = {
  revision: 3,
  hasGroups: false,
  nextDisplayNumber: 1,
  retainedCourses: [],
  reminder: null,
  groups: [],
  ungrouped: [],
};

function closedAs(party: CloseDeferredResult["party"]["state"]): CloseDeferredResult {
  return {
    submissionId: "s",
    workingOrderId: "wo-4",
    saleId: "sale-1",
    invoiceNumber: "F-0007",
    classification: "deferred_payment",
    closedAt: "2026-11-12T20:30:00.000Z",
    businessDay: "2026-11-12",
    total: "120.00",
    currency: "EUR",
    party: { state: party, blockers: party === "open" ? ["other_bills"] : [] },
  };
}

function deferredApi(over: Record<string, unknown> = {}) {
  return stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      receiptLanguages: ["es", "en"],
      capabilities: [...till.capabilities, "close-deferred"] as CapabilityFlag[],
    }),
    readCurrentOrders: vi.fn().mockResolvedValue(noOrders),
    closeDeferred: vi.fn().mockResolvedValue(closedAs("open")),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("120.00")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    ...over,
  });
}

const closing = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillDeferredCloseDialog>("till-deferred-close-dialog");

async function openClosing(el: TillApp): Promise<TillDeferredCloseDialog> {
  await openTable(el);
  await openDialog(el, "rest");
  await press(el, "[data-pay-deferred]");
  const window = closing(el);
  expect(window?.open).toBe(true);
  return window!;
}

async function confirm(el: TillApp): Promise<void> {
  closing(el)!.shadowRoot!.querySelector<HTMLElement>("[data-deferred-close-confirm]")!.click();
  await flush(el, 8);
}

/** Cancel reaches the app on the dialog's close report, a task after the click, which a fixed number
 * of flushes can run ahead of. */
async function cancel(el: TillApp): Promise<void> {
  const window = closing(el)!;
  const cancelled = new Promise((done) =>
    window.addEventListener("deferred-close-cancel", done, { once: true }),
  );
  window.shadowRoot!.querySelector<HTMLElement>("[data-deferred-close-cancel]")!.click();
  await cancelled;
  await flush(el, 8);
}

const documents = (el: TillApp) => el.shadowRoot!.querySelector("till-settlement-document-dialog");

const unedited = { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null };

/** Puts one unsent dish on the bill on screen. */
function addWater(el: TillApp): void {
  tableOrder(el).draftStore!.addProduct(
    {
      id: "water",
      menuId: "cat-default",
      menuItemId: "menu-item-water",
      name: "Water",
      pricingUnit: "each",
      unitPrice: "1.50",
      category: null,
      allergens: null,
    },
    "1",
  );
}

it.each([
  [390, "stacked, Cancel above", expectActionsStacked],
  [1024, "side by side", expectActionsSideBySide],
] as const)(
  "at %i px the closing question's buttons are %s, in Spanish",
  async (width, _look, expectActions) => {
    onTestFinished(resetPage);
    await usePhoneFont();
    const { el } = await mountWidget<TillApp>("till-app", { api: deferredApi() });
    const window = await openClosing(el);
    setLocale("es");
    await pageAt(width, 844);
    const row = window.shadowRoot!.querySelector("wt-form-actions")!;
    await vi.waitFor(
      () => expectActions(row, [es["action.cancel"], es["deferred_close.issue_receipt"]]),
      5_000,
    );
  },
);

it("selects a receipt printer from the Defer payment title before closing", async () => {
  const api = deferredApi({
    getDeviceEquipment: vi
      .fn()
      .mockResolvedValue({ roles: [roleOf("receipt", null, [BAR_PRINTER])] }),
    setDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const root = (await openClosing(el)).shadowRoot!;
  const sheet = root.querySelector("till-device-sheet")?.shadowRoot;
  expect(sheet?.querySelector("[data-printer-off]")).toBeTruthy();
  const trigger = sheet!
    .querySelector("wt-row-actions")!
    .shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!;
  await userEvent.click(trigger);
  const printer = sheet!.querySelector('[data-device-sheet-row="receipt"] wt-combobox')!;
  printer.dispatchEvent(new CustomEvent("wt-change", { detail: { value: BAR_PRINTER.id } }));
  await expect.poll(() => sheet!.querySelector("[data-printer-off]")).toBeNull();
  expect(closing(el)?.open).toBe(true);
});

it("closes the bill and opens the documents window for its receipt", async () => {
  const api = deferredApi();
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const window = await openClosing(el);
  expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
  expect(window.bill).toEqual({
    label: "4 · Bill 1",
    total: "120.00",
    customer: null,
    issued: false,
  });
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith("wo-4", {
    submissionId: expect.any(String),
    expectedRevision: 0,
    expectedEdit: unedited,
    expectedTotal: "120.00",
    invoiceType: "F2",
    recipient: null,
    receiptLanguage: "es",
    delivery: null,
    partyFinish: {
      partyId: "v1",
      expectedPartyRevision: 3,
      expectedEdits: [unedited],
    },
  });
  expect(api.getFiledTicket).toHaveBeenCalledExactlyOnceWith("wo-4");
  expect(closing(el)).toBeNull();
  expect(documents(el)).not.toBeNull();
});

it.each([
  ["finished", "closed", floor],
  ["left open", "open", tableOrder],
] as const)(
  "opens the full invoice the receipt was made, on a party the close %s, and Back returns there",
  async (_, party, returned) => {
    const api = deferredApi({
      closeDeferred: vi.fn().mockResolvedValue(closedAs(party)),
      getFiledTicket: vi.fn().mockResolvedValue({
        ...invoiceOf("120.00"),
        newestVersion: { saleId: "s-ff", number: "F/15" },
      }),
      getTransactionReceipt: vi
        .fn()
        .mockResolvedValue({ ...invoiceOf("120.00"), invoiceType: "F1", invoiceNumber: "F/15" }),
      getRefundableTenders: vi.fn().mockResolvedValue([
        {
          tenderId: "11111111-1111-4111-8111-111111111111",
          method: "cash",
          last4: null,
          appliedRemaining: "30.00",
          tipRemaining: "0.00",
          pendingRefundId: null,
          manual: false,
        },
      ]),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openClosing(el);
    await confirm(el);

    const ticket = () => el.shadowRoot!.querySelector("till-ticket-view");
    await vi.waitFor(() => expect(ticket()?.saleId).toBe("s-ff"));
    expect(location.pathname).not.toContain("/document/");
    await flush(el, 8);
    expect(ticket()?.saleId).toBe("s-ff");
    expect(documents(el)).toBeNull();
    expect(api.getRefundableTenders).toHaveBeenCalledWith("s-ff", expect.anything());
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")).toBeNull();
    const back = panelBackButton(
      ticket()!.shadowRoot!.querySelector<HTMLElement>("[data-back-to-find-bill]")!,
    );
    expect(
      ticket()!.shadowRoot!.querySelector<HTMLElement & { backLabel: string }>(
        "[data-back-to-find-bill]",
      )!.backLabel,
    ).toBe(t("action.back"));
    back.click();
    await vi.waitFor(() => expect(returned(el)).not.toBeNull());
    expect(el.shadowRoot!.querySelector("till-find-bill-screen:not([hidden])")).toBeNull();
  },
);

it("on a bill holding a part payment, shows what is still owed and sends the bill's total", async () => {
  const api = deferredApi({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ hasPayments: true, holdsMoney: true, total: "120.00", outstanding: "70.00" }),
      ]),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const window = await openClosing(el);
  expect(text(window.shadowRoot!.querySelector("[data-deferred-close-total]"))).toBe(
    money("70.00"),
  );
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith(
    "wo-4",
    expect.objectContaining({ expectedTotal: "120.00" }),
  );
});

it("on a Counter bill holding a part payment, shows what is still owed and sends the bill's total", async () => {
  const { api, el, id } = await counterOrder({
    getBillBalance: vi.fn(async (billId: string) =>
      balanceOf({
        workingOrderId: billId,
        total: "30.00",
        received: "5.00",
        outstanding: "25.00",
        payments: [paymentOf({ applied: "5.00", state: "received" })],
      }),
    ),
  });
  deferredButton(el)!.click();
  await flush(el);
  expect(text(closing(el)!.shadowRoot!.querySelector("[data-deferred-close-total]"))).toBe(
    money("25.00"),
  );
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith(
    id(),
    expect.objectContaining({ expectedTotal: "30.00" }),
  );
});

it("refuses unsent dishes before sending anything", async () => {
  const api = deferredApi();
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  addWater(el);
  await flush(el);
  await confirm(el);
  expect(api.closeDeferred).not.toHaveBeenCalled();
  expect(closing(el)!.refusal).toBe(t("bill_pay.unsent"));
});

it("sends once the unsent dishes are removed, however often the refusal came", async () => {
  const api = deferredApi();
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  addWater(el);
  await flush(el);
  await confirm(el);
  await confirm(el);
  expect(api.closeDeferred).not.toHaveBeenCalled();
  tableOrder(el).draftStore!.removeLine(0);
  await flush(el);
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(documents(el)).not.toBeNull();
});

it("keeps Close open while saving the removed draft dishes fails", async () => {
  const api = deferredApi();
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  addWater(el);
  const save = vi.mocked(api.saveDraft);
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  const saveDraft = save.getMockImplementation()!;
  save.mockRejectedValue({ code: "storage.disk_full", status: 507 });
  tableOrder(el).draftStore!.removeLine(0);
  await flush(el);

  await confirm(el);

  expect(save).toHaveBeenLastCalledWith(
    "v1",
    expect.objectContaining({ lines: [] }),
    expect.anything(),
  );
  expect(api.closeDeferred).not.toHaveBeenCalled();
  expect(closing(el)?.open).toBe(true);
  expect(closing(el)?.busy).toBe(false);
  expect(closing(el)?.refusal).toBe(codeMessage("storage.disk_full"));
  save.mockImplementation(saveDraft);
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(documents(el)).not.toBeNull();
});

it("reads the bill again before retrying Close after its re-read failed", async () => {
  const api = deferredApi({
    closeDeferred: vi
      .fn()
      .mockRejectedValueOnce({ code: "deferred_close.conflict", status: 409 })
      .mockResolvedValue(closedAs("open")),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  const readBills = vi.mocked(api.getPartyBills);
  readBills.mockRejectedValue(new TypeError("Failed to fetch"));
  await confirm(el);
  expect(closing(el)?.open).toBe(true);
  expect(closing(el)?.busy).toBe(false);
  expect(closing(el)?.refusal).toBe(codeMessage("deferred_close.conflict"));
  const reads = readBills.mock.calls.length;
  await confirm(el);
  expect(readBills).toHaveBeenCalledTimes(reads + 1);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(closing(el)?.refusal).toBe(t("deferred_close.unanswered"));

  readBills.mockResolvedValue([billOf()]);
  await confirm(el);
  expect(closing(el)).toBeNull();
  expect(api.closeDeferred).toHaveBeenCalledTimes(2);
  expect(documents(el)).not.toBeNull();
});

it("after a refusal, the next confirm carries a new id and the re-read revision and total", async () => {
  const api = deferredApi({
    closeDeferred: vi
      .fn()
      .mockRejectedValueOnce({ code: "deferred_close.conflict", status: 409 })
      .mockResolvedValueOnce(closedAs("open")),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  vi.mocked(api.getPartyBills).mockResolvedValue([
    billOf({ revision: 1, total: "130.00", outstanding: "130.00" }),
  ]);
  await confirm(el);
  const window = closing(el)!;
  expect(window.open).toBe(true);
  expect(window.busy).toBe(false);
  expect(window.refusal).toBe(codeMessage("deferred_close.conflict"));
  expect(window.bill?.total).toBe("130.00");
  expect(text(window.shadowRoot!.querySelector("[data-deferred-close-total]"))).toBe(
    money("130.00"),
  );
  await confirm(el);
  const [first, second] = vi.mocked(api.closeDeferred).mock.calls.map(([, body]) => body);
  expect(second!.submissionId).not.toBe(first!.submissionId);
  expect(first).toMatchObject({ expectedRevision: 0, expectedTotal: "120.00" });
  expect(second).toMatchObject({ expectedRevision: 1, expectedTotal: "130.00" });
  expect(documents(el)).not.toBeNull();
});

it("closes the window and shows the refusal when the re-read bill can no longer be closed this way", async () => {
  const api = deferredApi({
    closeDeferred: vi.fn().mockRejectedValue({
      code: "deferred_close.ineligible",
      reason: "final_without_deferral",
      workingOrderId: "wo-4",
      status: 409,
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  const paid: PartyBill = billOf({ hasPayments: true, outstanding: "0.00", status: "settled" });
  vi.mocked(api.getPartyBills).mockResolvedValue([paid]);
  await confirm(el);
  expect(closing(el)).toBeNull();
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(text(appRefusal(el))).toContain(
    codeMessage("deferred_close.ineligible", "en", { reason: "final_without_deferral" }),
  );
});

const SOLD_BY_OLD_BOX = {
  code: "deferred_close.ineligible",
  reason: "sold_by_old_box",
  workingOrderId: "wo-4",
  invoiceNumber: "OLD/7",
  issuedOn: "2026-10-15",
  status: 409,
};
const SOLD_BY_OLD_BOX_SAID =
  "The old main box already invoiced a card payment for this bill (OLD/7, 15 Oct 2026) before it returned its records here.";

it("keeps the window open naming the old main box's invoice when the re-read bill still looks closeable", async () => {
  const api = deferredApi({ closeDeferred: vi.fn().mockRejectedValue(SOLD_BY_OLD_BOX) });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(closing(el)!.refusal).toBe(SOLD_BY_OLD_BOX_SAID);
});

it("a failed receipt read after the close is a load failure; nothing is sent again", async () => {
  const api = deferredApi({
    getFiledTicket: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  await confirm(el);
  await flush(el, 8);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(closing(el)).toBeNull();
  expect(documents(el)).toBeNull();
  expect(text(appRefusal(el))).toContain(t("deferred_close.ticket_unread"));
});

it("a failed receipt read after a close that finished the party still says so on the floor", async () => {
  const api = deferredApi({
    closeDeferred: vi.fn().mockResolvedValue(closedAs("closed")),
    getFiledTicket: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  await confirm(el);
  await flush(el, 8);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(floor(el)).not.toBeNull();
  expect(tableOrder(el)).toBeNull();
  expect(documents(el)).toBeNull();
  expect(text(appRefusal(el))).toContain(t("deferred_close.ticket_unread"));
});

it("returns to the floor when the close finished the party; stays on the table when it did not", async () => {
  const finished = deferredApi({ closeDeferred: vi.fn().mockResolvedValue(closedAs("closed")) });
  const { el } = await mountWidget<TillApp>("till-app", { api: finished });
  await openClosing(el);
  await confirm(el);
  expect(floor(el)).not.toBeNull();
  expect(tableOrder(el)).toBeNull();
  cleanupWidgets();
  resetBillPayDrafts();

  const open = deferredApi({ closeDeferred: vi.fn().mockResolvedValue(closedAs("open")) });
  const { el: other } = await mountWidget<TillApp>("till-app", { api: open });
  await openClosing(other);
  await confirm(other);
  expect(tableOrder(other)).not.toBeNull();
});

/** A close request held open until the test answers it. */
function heldClose() {
  const answer: { ok?: (result: CloseDeferredResult) => void; fail?: (error: unknown) => void } =
    {};
  const closeDeferred = vi.fn(
    () =>
      new Promise<CloseDeferredResult>((ok, fail) => {
        answer.ok = ok;
        answer.fail = fail;
      }),
  );
  return { closeDeferred, answer };
}

const moveTo = (el: TillApp, billId: string) => {
  (el as unknown as { activeTabId: string }).activeTabId = billId;
};

it.each([
  ["no answer", new TypeError("Failed to fetch"), () => t("deferred_close.unanswered")],
  [
    "a refusal",
    { code: "deferred_close.conflict", status: 409 },
    () => codeMessage("deferred_close.conflict"),
  ],
])(
  "%s after the till moved to another bill leaves the window open and not busy, saying so; confirming then closes it, sending nothing",
  async (_case, failure, said) => {
    const { closeDeferred, answer } = heldClose();
    const api = deferredApi({ closeDeferred });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openClosing(el);
    await confirm(el);
    expect(closing(el)!.busy).toBe(true);
    moveTo(el, "wo-9");
    answer.fail!(failure);
    await flush(el, 8);
    const window = closing(el)!;
    expect(window.open).toBe(true);
    expect(window.busy).toBe(false);
    expect(window.refusal).toBe(said());
    await confirm(el);
    expect(closing(el)).toBeNull();
    expect(api.closeDeferred).toHaveBeenCalledOnce();
  },
);

it("a close answered after the till moved to another bill closes the window and opens the documents window", async () => {
  const { closeDeferred, answer } = heldClose();
  const api = deferredApi({ closeDeferred });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  await confirm(el);
  moveTo(el, "wo-9");
  answer.ok!(closedAs("closed"));
  await flush(el, 8);
  expect(closing(el)).toBeNull();
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(api.getFiledTicket).toHaveBeenCalledExactlyOnceWith("wo-4");
  expect(documents(el)).not.toBeNull();
});

const closedBill = (): PartyBill =>
  billOf({
    deferred: true,
    status: "settled",
    outstanding: "0.00",
    invoiceNumber: "F-0007",
    revision: 1,
  });

/** The window after a send that got no answer, with the bill re-read as `bill` from then on. */
async function afterLostAnswer(over: Record<string, unknown>, bill: PartyBill) {
  const api = deferredApi({
    closeDeferred: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  await confirm(el);
  expect(closing(el)!.refusal).toBe(t("deferred_close.unanswered"));
  vi.mocked(api.getPartyBills).mockResolvedValue([bill]);
  return { api, el };
}

const firstSent = (api: ReturnType<typeof deferredApi>) =>
  vi.mocked(api.closeDeferred).mock.calls[0]![1].submissionId;

it("a lost answer whose close the server made opens the documents window without sending again", async () => {
  const getDeferredClosure = vi.fn();
  const { api, el } = await afterLostAnswer({ getDeferredClosure }, closedBill());
  getDeferredClosure.mockResolvedValue({
    closure: { ...closedAs("open"), submissionId: firstSent(api) },
  });
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(getDeferredClosure).toHaveBeenCalledWith("wo-4");
  expect(api.getFiledTicket).toHaveBeenCalledExactlyOnceWith("wo-4");
  expect(closing(el)).toBeNull();
  expect(documents(el)).not.toBeNull();
});

it.each([
  ["names another close", vi.fn().mockResolvedValue({ closure: closedAs("open") })],
  ["cannot be read", vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))],
])(
  "a lost answer on a bill re-read as closed this way, whose closure %s, says the bill is already closed and sends nothing",
  async (_case, getDeferredClosure) => {
    const { api, el } = await afterLostAnswer({ getDeferredClosure }, closedBill());
    await confirm(el);
    expect(api.closeDeferred).toHaveBeenCalledOnce();
    expect(getDeferredClosure).toHaveBeenCalledWith("wo-4");
    expect(closing(el)).toBeNull();
    expect(documents(el)).toBeNull();
    expect(text(appRefusal(el))).toContain(t("deferred_close.already_closed"));
  },
);

it("a conflict on a bill another device closed this way says the bill is already closed", async () => {
  const getDeferredClosure = vi.fn().mockResolvedValue({ closure: closedAs("open") });
  const api = deferredApi({
    closeDeferred: vi.fn().mockRejectedValue({ code: "deferred_close.conflict", status: 409 }),
    getDeferredClosure,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  vi.mocked(api.getPartyBills).mockResolvedValue([closedBill()]);
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(closing(el)).toBeNull();
  const shown = text(appRefusal(el));
  expect(shown).toContain(t("deferred_close.already_closed"));
  expect(shown).not.toContain(codeMessage("deferred_close.conflict"));
});

it("a lost answer on a bill whose total changed shows the new total and the conflict, sending nothing", async () => {
  const { api, el } = await afterLostAnswer(
    {},
    billOf({ revision: 1, total: "130.00", outstanding: "130.00" }),
  );
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  const window = closing(el)!;
  expect(window.busy).toBe(false);
  expect(window.refusal).toBe(codeMessage("deferred_close.conflict"));
  expect(text(window.shadowRoot!.querySelector("[data-deferred-close-total]"))).toBe(
    money("130.00"),
  );
});

it("a lost answer on a bill another payment settled closes the window saying so, sending nothing", async () => {
  const { api, el } = await afterLostAnswer(
    {},
    billOf({ hasPayments: true, status: "settled", outstanding: "0.00" }),
  );
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(closing(el)).toBeNull();
  expect(documents(el)).toBeNull();
  expect(text(appRefusal(el))).toContain(
    codeMessage("deferred_close.ineligible", "en", { reason: "final_without_deferral" }),
  );
});

const unservedOrders: CurrentOrders = {
  ...noOrders,
  ungrouped: [
    {
      billStatus: "open",
      netAmount: "12.00",
      readyAt: null,
      requestedAt: null,
      firedAt: "2026-11-12T20:00:00.000Z",
      lineId: "line-1",
      workingOrderId: "wo-4",
      lineNo: 1,
      courseId: null,
      name: "Squid",
      quantity: "1.000",
      unitPrecision: 0,
      servedQuantity: "0.000",
      servedAt: null,
      released: true,
      kitchen: null,
      note: null,
      extras: [],
    },
  ],
};

const showOrders = (el: TillApp, orders: CurrentOrders) => {
  (el as unknown as { currentOrders: CurrentOrders }).currentOrders = orders;
};

it("a lost answer on a bill with a dish unserved sends the close again once the re-read bill is unchanged", async () => {
  const { api, el } = await afterLostAnswer(
    {
      closeDeferred: vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(closedAs("open")),
    },
    billOf(),
  );
  vi.mocked(api.readCurrentOrders).mockResolvedValue(unservedOrders);
  showOrders(el, unservedOrders);
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledTimes(2);
  expect(closing(el)).toBeNull();
  expect(documents(el)).not.toBeNull();
});

const payDialog = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-pay-dialog");
const deferredReason = (el: TillApp) =>
  text(payDialog(el)?.shadowRoot!.querySelector("[data-pay-deferred-reason]"));

it("Cancel closes the window and returns to Pay", async () => {
  const api = deferredApi();
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openClosing(el);
  await cancel(el);
  expect(closing(el)).toBeNull();
  expect(payDialog(el)).not.toBeNull();
  expect(api.closeDeferred).not.toHaveBeenCalled();
});

it("Cancel after a lost answer reads the bill again instead of returning to Pay", async () => {
  const { api, el } = await afterLostAnswer({}, closedBill());
  const reads = vi.mocked(api.getPartyBills).mock.calls.length;
  await cancel(el);
  expect(closing(el)).toBeNull();
  expect(payDialog(el)).toBeNull();
  expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
});

it("keeps Check again and hides Defer when the box refuses to check a card payment", async () => {
  const api = deferredApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "simulator",
      capabilities: [...till.capabilities, "close-deferred", "integrated-card-payment"],
    }),
    previewBillPayment: vi.fn().mockResolvedValue({
      kind: "allocated",
      applied: "120.00",
      tip: "0.00",
      change: null,
      charged: "120.00",
    }),
    takeBillPayment: vi.fn().mockRejectedValueOnce({ code: "server.internal", status: 502 }),
    checkBillReaderPayment: vi
      .fn()
      .mockRejectedValueOnce({ code: "device.profile_changed", status: 409 }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  expect(deferredReason(el)).toBe("");
  await takeBillPaymentFromDialog(el);
  await press(el, "[data-demo-reader-captured]");
  await press(el, "[data-pay-confirm]");
  expectReaderChecks(api, 1);
  const root = payDialog(el)!.shadowRoot!;
  expect(root.querySelector("[data-pay-deferred]")).toBeNull();
  expect(text(root.querySelector("[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
  expect(payDialog(el)!.confirmationLocked).toBe(true);
});

it("offers the close when Current orders could not be read", async () => {
  const api = deferredApi({
    readCurrentOrders: vi.fn().mockRejectedValue({ code: "server.internal" }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  expect(deferredReason(el)).toBe("");
  expect(
    payDialog(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-pay-deferred]",
    )!.disabled,
  ).toBe(false);
});

const presentedPay = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("till-presented-pay-dialog");

async function openPresentedClosing(el: TillApp): Promise<void> {
  await openTable(el);
  tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  const pay = presentedPay(el);
  expect(pay).not.toBeNull();
  pay!.shadowRoot!.querySelector<HTMLElement>("[data-pay-deferred]")!.click();
  await flush(el);
  expect(presentedPay(el)).toBeNull();
  expect(closing(el)?.open).toBe(true);
}

it("passes the wide order edge to presented Pay and its deferred close", async () => {
  const viewport = { width: innerWidth, height: innerHeight };
  onTestFinished(() => page.viewport(viewport.width, viewport.height));
  await page.viewport(1180, 820);
  const api = deferredApi({
    getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);
  await vi.waitFor(() => expect(order.wide).toBe(true));
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  const edge = order.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect().left;
  expect(edge).toBeGreaterThan(0);
  const pay = presentedPay(el)!;
  expect.soft(pay.shadowRoot!.querySelector("wt-dialog")!.panelInset).toBeCloseTo(edge, 0);
  pay.shadowRoot!.querySelector<HTMLElement>("[data-pay-deferred]")!.click();
  await flush(el);
  expect(closing(el)!.shadowRoot!.querySelector("wt-dialog")!.panelInset).toBeCloseTo(edge, 0);
});

it("closes a presented bill from its Pay window, sending the same close", async () => {
  const api = deferredApi({
    getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openPresentedClosing(el);
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith(
    "wo-4",
    expect.objectContaining({ expectedRevision: 0, expectedTotal: "120.00", invoiceType: "F2" }),
  );
  expect(closing(el)).toBeNull();
  expect(documents(el)).not.toBeNull();
});

it("Cancel on a presented bill's close returns to the presented bill's Pay window", async () => {
  const api = deferredApi({
    getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openPresentedClosing(el);
  await cancel(el);
  expect(closing(el)).toBeNull();
  expect(presentedPay(el)).not.toBeNull();
  expect(payDialog(el)).toBeNull();
  expect(api.closeDeferred).not.toHaveBeenCalled();
});

it("Cancel on a presented bill's close shows that payments are paused, not the Pay window, once they wait for the time", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [] });
    const api = deferredApi({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
      getDeviceEquipment,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openPresentedClosing(el);
    getDeviceEquipment.mockResolvedValue({ roles: [], notices: [CLOCK_WAITING] });
    vi.advanceTimersByTime(15_000);
    await flush(el, 8);
    await cancel(el);
    expect(closing(el)).toBeNull();
    expect(presentedPay(el)).toBeNull();
    expect(payDialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

const lunch = {
  id: "meal",
  menuItemId: "offer-meal",
  menuId: "cat-default",
  name: "Lunch",
  pricingUnit: "each" as const,
  unitPrice: "30.00",
  category: null,
  allergens: null,
};

async function counterOrder(
  over: Record<string, unknown> = {},
  beforePay?: (el: TillApp) => Promise<void>,
) {
  let id = "";
  const api = deferredApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      fullInvoices: true,
      receiptLanguages: ["es", "en"],
      capabilities: [...till.capabilities, "close-deferred"] as CapabilityFlag[],
    }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [] }),
    setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 1 }),
    parkOrder: vi.fn(async (request: { id: string }) => {
      id = request.id;
      return { id, orderNumber: 7 };
    }),
    retrieveWorkingOrder: vi.fn(async () => ({
      zoneId: null,
      id,
      orderNumber: 7,
      revision: 0,
      label: null,
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      discounts: [],
      lines: [
        {
          workingOrderLineId: "dish-1",
          menuItemId: "offer-meal",
          quantity: "1.000",
          product: lunch,
        },
      ],
    })),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    }),
    getBillBalance: vi.fn(async () =>
      balanceOf({ workingOrderId: id, total: "30.00", outstanding: "30.00" }),
    ),
    closeDeferred: vi.fn(async () => ({
      ...closedAs("not_applicable"),
      workingOrderId: id,
      total: "30.00",
    })),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("30.00")),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  counter.store.addProduct(lunch, "1");
  await flush(el);
  await beforePay?.(el);
  expect(payDialog(el)).toBeNull();
  return { api, el, id: () => id };
}

const deferredButton = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-counter-screen")!
    .shadowRoot!.querySelector("till-basket")!
    .shadowRoot!.querySelector<HTMLButtonElement>('.bill-menu [data-action="defer"]');

it("offers Defer payment on the order only with permission and never in Counter Pay", async () => {
  const { el } = await counterOrder();
  expect(deferredButton(el)?.querySelector("wt-menu-row")?.label).toBe(t("deferred_close.title"));
  emit(el.shadowRoot!.querySelector("till-counter-screen")!, "counter-bill-pay", {});
  await flush(el, 6);
  expect(payDialog(el)!.shadowRoot!.querySelector("[data-pay-deferred]")).toBeNull();
});

it("disables Defer payment and explains an unconfirmed payment in the Counter menu", async () => {
  const payment = vi.spyOn(BillPaymentChecks.prototype, "billPaymentHeld").mockReturnValue(true);
  onTestFinished(() => payment.mockRestore());
  const { el } = await storedCounterOrder("F2");
  const button = deferredButton(el)!;
  expect(button.disabled).toBe(true);
  expect(button.querySelector("wt-menu-row")!.shadowRoot!.querySelector("small")?.textContent).toBe(
    t("deferred_close.payment_unconfirmed"),
  );
});

it("hides Defer payment without the capability", async () => {
  const other = await counterOrder({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: till.capabilities.filter((c) => c !== "close-deferred"),
    }),
  });
  expect(deferredButton(other.el)).toBeNull();
  emit(other.el.shadowRoot!.querySelector("till-counter-screen")!, "counter-bill-pay", {
    defer: true,
  });
  await flush(other.el);
  expect(other.api.parkOrder).not.toHaveBeenCalled();
});

it.each([
  ["0.00", false, "tender.nothing_owed"],
  ["30.00", true, "deferred_close.payment_unconfirmed"],
] as const)(
  "refuses Defer payment for %s outstanding with a held payment %s",
  async (outstanding, held, reason) => {
    const { el, api } = await counterOrder({
      getBillBalance: vi.fn(async (workingOrderId: string) =>
        balanceOf({ workingOrderId, total: "30.00", outstanding }),
      ),
    });
    const payment = vi.spyOn(BillPaymentChecks.prototype, "billPaymentHeld").mockReturnValue(held);
    try {
      deferredButton(el)!.click();
      await flush(el, 6);
      expect(text(appRefusal(el))).toContain(t(reason));
      expect(closing(el)).toBeNull();
      expect(api.closeDeferred).not.toHaveBeenCalled();
    } finally {
      payment.mockRestore();
    }
  },
);

it("keeps the order when the balance cannot be checked", async () => {
  const { el, api } = await counterOrder({
    getBillBalance: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  deferredButton(el)!.click();
  await flush(el, 6);
  expect(text(appRefusal(el))).toContain(t("tender.owed_read_failed"));
  expect(basket(el).lines).toHaveLength(1);
  expect(closing(el)).toBeNull();
  expect(api.closeDeferred).not.toHaveBeenCalled();
});

it("closes a Counter bill as a deferred payment, sending a simplified invoice with no recipient", async () => {
  const { api, el, id } = await counterOrder();
  expect(deferredButton(el)!.disabled).toBe(false);
  deferredButton(el)!.click();
  await flush(el);
  expect(payDialog(el)).toBeNull();
  expect(closing(el)!.bill).toMatchObject({ total: "30.00", customer: null, issued: false });
  const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith(id(), {
    submissionId: expect.any(String),
    expectedRevision: 0,
    expectedEdit: null,
    expectedTotal: "30.00",
    invoiceType: "F2",
    recipient: null,
    receiptLanguage: "es",
    delivery: null,
    partyFinish: null,
  });
  expect(api.getFiledTicket).toHaveBeenCalledExactlyOnceWith(id());
  expect(closing(el)).toBeNull();
  expect(documents(el)).not.toBeNull();
  expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(heldReads);
});

it("a failed receipt read after a Counter close lets the order go and reads the held list again", async () => {
  const { api, el } = await counterOrder({
    getFiledTicket: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  deferredButton(el)!.click();
  await flush(el);
  const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(documents(el)).toBeNull();
  expect(text(appRefusal(el))).toContain(t("deferred_close.ticket_unread"));
  expect(
    el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!.store.lines,
  ).toEqual([]);
  expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(heldReads);
});

it.each(["declined", "failed"] as const)(
  "offers the Counter close on a bill whose only card payment %s",
  async (state) => {
    const { el } = await counterOrder({
      getBillBalance: vi.fn(async (billId: string) =>
        balanceOf({
          workingOrderId: billId,
          total: "30.00",
          outstanding: "30.00",
          payments: [paymentOf({ method: "card", entry: "reader", applied: "30.00", state })],
        }),
      ),
    });
    expect(deferredButton(el)!.disabled).toBe(false);
    deferredButton(el)!.click();
    await flush(el);
    expect(closing(el)).not.toBeNull();
  },
);

it.each([
  ["offers", "given back in full", "10.00", "0.00", "30.00"],
  ["offers", "given back in part", "5.00", "5.00", "25.00"],
] as const)(
  "%s the Counter close on a bill whose only payment was %s",
  async (_offers, _case, given, received, outstanding) => {
    const { el } = await counterOrder({
      getBillBalance: vi.fn(async (billId: string) =>
        balanceOf({
          workingOrderId: billId,
          total: "30.00",
          received,
          outstanding,
          payments: [
            paymentOf({
              applied: "10.00",
              state: "received",
              refunds: [
                {
                  id: "refund-1",
                  paymentId: "pay-1",
                  submissionId: "refund-sub-1",
                  appliedAmount: given,
                  tipAmount: "0.00",
                  reason: "error",
                  state: "completed",
                  createdAt: "2026-09-30T20:05:00.000Z",
                  completedAt: "2026-09-30T20:05:00.000Z",
                },
              ],
            }),
          ],
        }),
      ),
    });
    expect(deferredButton(el)!.disabled).toBe(false);
    deferredButton(el)!.click();
    await flush(el);
    expect(closing(el)).not.toBeNull();
  },
);

const TALLERES = {
  taxId: "B12345678",
  legalName: "Talleres Mar SL",
  address: "Carrer Major 1, Valencia",
  countryCode: "ES",
};

async function storedCounterOrder(
  invoiceType: "F1" | "F2",
  over: Record<string, unknown> = {},
  placed = false,
  order: Record<string, unknown> = {},
) {
  const api = deferredApi({
    [placed ? "retrievePlacedOrder" : "retrieveWorkingOrder"]: vi.fn().mockResolvedValue({
      zoneId: null,
      id: "wo-9",
      orderNumber: 9,
      revision: 2,
      label: null,
      expectedEdit: null,
      invoiceType,
      ...(invoiceType === "F1" ? { recipient: TALLERES } : {}),
      ...order,
      kitchenNote: { scope: { workingOrderId: "wo-9" }, note: null, revision: 0, ownerRevision: 0 },
      discounts: [],
      lines: [
        {
          workingOrderLineId: "dish-1",
          menuItemId: "offer-meal",
          quantity: "1.000",
          product: lunch,
        },
      ],
    }),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 2,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    }),
    getBillBalance: vi
      .fn()
      .mockResolvedValue(
        balanceOf({ workingOrderId: "wo-9", total: "30.00", outstanding: "30.00" }),
      ),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  emit(counter, placed ? "pay-waiting-order" : "retrieve-order", { id: "wo-9" });
  await flush(el);
  expect(payDialog(el)).toBeNull();
  return { api, el };
}

it("closes a held Counter order stored for a full invoice this till never chose, sending its recipient and delivery", async () => {
  const delivery = { medium: "a4", pagePrinterId: "a4-1" } as const;
  const { api, el } = await storedCounterOrder(
    "F1",
    {
      closeDeferred: vi.fn(async () => ({
        ...closedAs("not_applicable"),
        workingOrderId: "wo-9",
        total: "30.00",
      })),
    },
    false,
    { invoiceDelivery: delivery },
  );
  expect(deferredButton(el)!.disabled).toBe(false);
  deferredButton(el)!.click();
  await flush(el);
  expect(closing(el)!.bill).toMatchObject({
    total: "30.00",
    customer: { legalName: TALLERES.legalName, taxId: TALLERES.taxId },
  });
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith(
    "wo-9",
    expect.objectContaining({
      invoiceType: "F1",
      recipient: TALLERES,
      delivery,
      expectedTotal: "30.00",
    }),
  );
  expect(documents(el)).not.toBeNull();
});

it("offers the Counter close for a held order stored for a simplified invoice", async () => {
  const { el } = await storedCounterOrder("F2");
  expect(deferredButton(el)!.disabled).toBe(false);
});

it("closes a Counter bill set for a full invoice, sending the invoice to its recipient by the delivery chosen", async () => {
  const delivery = { medium: "email", recipient: "customer@example.com" } as const;
  const { api, el, id } = await counterOrder({}, async (app) => {
    emit(app.shadowRoot!.querySelector("till-counter-screen")!, "choose-invoice");
    await flush(app);
    emit(invoiceScreen(app)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: TALLERES,
      delivery,
    });
    await flush(app);
  });
  expect(deferredButton(el)!.disabled).toBe(false);
  deferredButton(el)!.click();
  await flush(el);
  expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
  expect(closing(el)!.bill).toMatchObject({
    total: "30.00",
    customer: { legalName: TALLERES.legalName, taxId: TALLERES.taxId },
  });
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith(
    id(),
    expect.objectContaining({
      invoiceType: "F1",
      recipient: TALLERES,
      delivery,
      expectedTotal: "30.00",
    }),
  );
  expect(documents(el)).not.toBeNull();
});

it("after a Counter close with no answer, confirm sends the same close under a new id", async () => {
  const { api, el } = await counterOrder();
  vi.mocked(api.closeDeferred).mockRejectedValueOnce(new TypeError("Failed to fetch"));
  deferredButton(el)!.click();
  await flush(el);
  await confirm(el);
  expect(closing(el)!.refusal).toBe(t("deferred_close.unanswered"));
  expect(documents(el)).toBeNull();
  await confirm(el);
  const [[, first], [, second]] = vi.mocked(api.closeDeferred).mock.calls as [
    unknown,
    { submissionId: string },
  ][];
  expect(second.submissionId).not.toBe(first.submissionId);
  expect({ ...second, submissionId: "" }).toEqual({ ...first, submissionId: "" });
  expect(documents(el)).not.toBeNull();
});

it("a refused Counter close closes the window and says why on the screen", async () => {
  const { api, el } = await counterOrder({
    closeDeferred: vi.fn().mockRejectedValue({
      code: "deferred_close.ineligible",
      reason: "non_positive",
      status: 409,
    }),
  });
  deferredButton(el)!.click();
  await flush(el);
  const reads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
  await confirm(el);
  expect(closing(el)).toBeNull();
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(text(appRefusal(el))).toContain(
    codeMessage("deferred_close.ineligible", "en", { reason: "non_positive" }),
  );
  expect(vi.mocked(api.retrieveWorkingOrder).mock.calls.length).toBeGreaterThan(reads);
  expect(api.getPartyBills).not.toHaveBeenCalled();
});

it("a Counter close refused because the old main box invoiced the bill names that invoice on the screen", async () => {
  const { el } = await counterOrder({
    closeDeferred: vi.fn().mockRejectedValue(SOLD_BY_OLD_BOX),
  });
  deferredButton(el)!.click();
  await flush(el);
  await confirm(el);
  expect(closing(el)).toBeNull();
  expect(text(appRefusal(el))).toContain(SOLD_BY_OLD_BOX_SAID);
});

it("Cancel returns to the same Counter order without opening Pay", async () => {
  const { api, el } = await counterOrder();
  deferredButton(el)!.click();
  await flush(el);
  await cancel(el);
  expect(closing(el)).toBeNull();
  expect(deferredButton(el)).not.toBeNull();
  expect(payDialog(el)).toBeNull();
  expect(basket(el).id).toBe(vi.mocked(api.parkOrder).mock.calls[0]![0].id);
  expect(basket(el).lines).toHaveLength(1);
  expect(api.takeBillPayment).not.toHaveBeenCalled();
  expect(api.closeDeferred).not.toHaveBeenCalled();
});

it("Cancel after a Counter close with no answer reads the order again instead of returning to Pay", async () => {
  const { api, el } = await counterOrder({
    closeDeferred: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  deferredButton(el)!.click();
  await flush(el);
  await confirm(el);
  const reads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
  await cancel(el);
  expect(closing(el)).toBeNull();
  expect(payDialog(el)).toBeNull();
  expect(vi.mocked(api.retrieveWorkingOrder).mock.calls.length).toBeGreaterThan(reads);
});

const basket = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!.store;
const orderGone = (api: ReturnType<typeof deferredApi>) =>
  vi
    .mocked(api.retrieveWorkingOrder)
    .mockRejectedValue({ code: "working_order.not_found", status: 404 });
/** The Counter order's closure as the server reads it back, made under `submissionId`. */
const counterClosure = (submissionId: string) =>
  vi.fn(async (billId: string) => ({
    closure: {
      ...closedAs("not_applicable"),
      submissionId,
      workingOrderId: billId,
      total: "30.00",
    },
  }));

it("a refused Counter close of an order another till closed lets the order go and reads the held list again", async () => {
  const { api, el, id } = await counterOrder({
    closeDeferred: vi.fn().mockRejectedValue({ code: "deferred_close.conflict", status: 409 }),
    getDeferredClosure: counterClosure("another-till"),
  });
  deferredButton(el)!.click();
  await flush(el);
  orderGone(api);
  const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
  await confirm(el);
  expect(closing(el)).toBeNull();
  expect(documents(el)).toBeNull();
  expect(basket(el).id).not.toBe(id());
  expect(basket(el).lines).toEqual([]);
  expect(text(appRefusal(el))).toContain(t("held.stale"));
  expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(heldReads);
});

it("Cancel after an unanswered Counter close, on an order gone with no closure of this window, lets the order go", async () => {
  const { api, el, id } = await counterOrder({
    closeDeferred: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    getDeferredClosure: vi.fn().mockResolvedValue({ closure: null }),
  });
  deferredButton(el)!.click();
  await flush(el);
  await confirm(el);
  orderGone(api);
  const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
  await cancel(el);
  expect(closing(el)).toBeNull();
  expect(documents(el)).toBeNull();
  expect(basket(el).id).not.toBe(id());
  expect(basket(el).lines).toEqual([]);
  expect(text(appRefusal(el))).toContain(t("held.stale"));
  expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(heldReads);
});

it("Cancel after an unanswered Counter close that went through opens the documents window, sending nothing again", async () => {
  let made = "";
  const { api, el, id } = await counterOrder({
    closeDeferred: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    getDeferredClosure: vi.fn((billId: string) => counterClosure(made)(billId)),
  });
  deferredButton(el)!.click();
  await flush(el);
  await confirm(el);
  made = firstSent(api).toUpperCase();
  orderGone(api);
  await cancel(el);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(api.getDeferredClosure).toHaveBeenCalledWith(id());
  expect(api.getFiledTicket).toHaveBeenCalledExactlyOnceWith(id());
  expect(closing(el)).toBeNull();
  expect(documents(el)).not.toBeNull();
  expect(text(appRefusal(el))).not.toContain(t("held.stale"));
});

it.each([
  ["offers", "all given back in full", {}],
  ["offers", "still holding money", { holdsMoney: true as const }],
] as const)("%s a table bill's close when its payments are %s", async (_offers, _case, holds) => {
  const api = deferredApi({
    getPartyBills: vi.fn().mockResolvedValue([billOf({ hasPayments: true, ...holds })]),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  const button = payDialog(el)!.shadowRoot!.querySelector("[data-pay-deferred]");
  expect(button).not.toBeNull();
});

it.each(["bill", "presented"] as const)(
  "opens the close from the %s Pay window's deferred-close event while a dish is unserved",
  async (surface) => {
    const api = deferredApi({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf({ status: surface === "bill" ? "open" : "placed" })]),
      readCurrentOrders: vi.fn().mockResolvedValue(unservedOrders),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    if (surface === "bill") await openDialog(el, "rest");
    else {
      tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
      await flush(el);
    }
    const pay = surface === "bill" ? payDialog(el)! : presentedPay(el)!;
    expect(text(pay.shadowRoot!.querySelector("[data-pay-deferred-reason]"))).toBe("");
    emit(pay, `${surface}-pay-deferred`);
    await flush(el);
    expect(closing(el)?.open).toBe(true);
    await confirm(el);
    expect(api.closeDeferred).toHaveBeenCalledOnce();
  },
);

/** The Counter's waiting row of placed order wo-9 (30.00). */
const placedWaiting = (over: Partial<CounterWaitingOrder> = {}): CounterWaitingOrder => ({
  id: "wo-9",
  orderNumber: 9,
  label: null,
  status: "placed",
  openedAt: "2026-11-12T20:00:00.000Z",
  settledAt: null,
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "30.00",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
  canHandOver: false,
  serviceMode: "ticket_then_pay",
  items: [],
  movableDishes: [],
  ...over,
});

const placedBalance = () =>
  vi
    .fn()
    .mockResolvedValue(
      balanceOf({ workingOrderId: "wo-9", status: "placed", total: "30.00", outstanding: "30.00" }),
    );

it.each([false, true])(
  "recognizes whether this Counter invoice is already issued (issued=%s)",
  async (issued) => {
    const waiting = placedWaiting(issued ? { invoiceNumber: "F-0007", invoiceLanguage: "es" } : {});
    const { api, el } = await storedCounterOrder(
      "F2",
      {
        retrieveWorkingOrder: vi
          .fn()
          .mockRejectedValue({ code: "working_order.not_found", status: 404 }),
        getBillBalance: placedBalance(),
        listCounterWaiting: vi
          .fn()
          .mockResolvedValue([
            { ...waiting, id: "wo-other", orderNumber: 8, invoiceNumber: "F-0006" },
            waiting,
          ]),
      },
      true,
    );
    expect(api.retrievePlacedOrder).toHaveBeenCalledWith("wo-9", expect.any(Object));
    deferredButton(el)!.click();
    await flush(el);
    expect(closing(el)!.bill).toMatchObject({ total: "30.00", issued });
    expect(text(closing(el)!.shadowRoot!.querySelector("[data-deferred-close-confirm]"))).toBe(
      t(issued ? "deferred_close.close" : "deferred_close.issue_receipt"),
    );
  },
);

it("closes an issued Counter bill in the language it was issued in, which the venue no longer offers", async () => {
  const waiting = placedWaiting({ invoiceNumber: "F-0007", invoiceLanguage: "ca" });
  const { api, el } = await storedCounterOrder(
    "F2",
    {
      retrieveWorkingOrder: vi
        .fn()
        .mockRejectedValue({ code: "working_order.not_found", status: 404 }),
      getBillBalance: placedBalance(),
      listCounterWaiting: vi.fn().mockResolvedValue([waiting]),
      closeDeferred: vi.fn(async () => ({
        ...closedAs("not_applicable"),
        workingOrderId: "wo-9",
        total: "30.00",
      })),
    },
    true,
  );
  deferredButton(el)!.click();
  await flush(el);
  expect(closing(el)!.bill).toMatchObject({ issued: true });
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith(
    "wo-9",
    expect.objectContaining({ invoiceType: "F2", receiptLanguage: "ca" }),
  );
});

it.each(["received", "refused"] as const)(
  "keeps a Counter deferred-close receipt %s after sign-out off the lock screen",
  async (outcome) => {
    let answer!: (ticket: TillSaleResult) => void;
    let refuse!: (error: unknown) => void;
    const receipt = new Promise<TillSaleResult>((resolve, reject) => {
      answer = resolve;
      refuse = reject;
    });
    const { api, el, id } = await counterOrder({ getFiledTicket: vi.fn(() => receipt) });
    deferredButton(el)!.click();
    await flush(el);
    await confirm(el);
    expect(api.getFiledTicket).toHaveBeenCalledExactlyOnceWith(id());
    emit(shell(el), "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    const heldReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    if (outcome === "received") answer(invoiceOf("30.00"));
    else refuse(new TypeError("Failed to fetch"));
    await receipt.catch(() => {});
    await flush(el, 8);
    expect(lock(el)).not.toBeNull();
    expect(documents(el)).toBeNull();
    expect(text(appRefusal(el))).toBe("");
    expect(api.listWorkingOrders).toHaveBeenCalledTimes(heldReads);
    expect(api.closeDeferred).toHaveBeenCalledOnce();
  },
);

it("keeps an unanswered Counter close's recovered closure off the screen after sign-out", async () => {
  let answer!: (result: { closure: CloseDeferredResult }) => void;
  const recovery = new Promise<{ closure: CloseDeferredResult }>((resolve) => (answer = resolve));
  const { api, el, id } = await counterOrder({
    closeDeferred: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    getDeferredClosure: vi.fn(() => recovery),
  });
  deferredButton(el)!.click();
  await flush(el);
  await confirm(el);
  orderGone(api);
  await cancel(el);
  expect(api.getDeferredClosure).toHaveBeenCalledExactlyOnceWith(id());
  emit(shell(el), "logout");
  await flush(el);
  expect(lock(el)).not.toBeNull();
  answer({ closure: { ...closedAs("not_applicable"), submissionId: firstSent(api) } });
  await recovery;
  await flush(el, 8);
  expect(lock(el)).not.toBeNull();
  expect(documents(el)).toBeNull();
  expect(api.getFiledTicket).not.toHaveBeenCalled();
  expect(api.closeDeferred).toHaveBeenCalledOnce();
});

it.each(["the bill read again after a lost answer", "the save of a removed dish"])(
  "sends no close and shuts the window when the till moves to another bill before %s answers",
  async (held) => {
    const api = deferredApi({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-9", billNumber: 2 })]),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openClosing(el);
    let read: ReturnType<typeof holdNext>;
    let sent = 0;
    if (held === "the save of a removed dish") {
      addWater(el);
      await vi.waitFor(() => expect(api.saveDraft).toHaveBeenCalledOnce());
      read = holdNext(api.saveDraft);
      tableOrder(el).draftStore!.removeLine(0);
    } else {
      vi.mocked(api.closeDeferred).mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await confirm(el);
      sent = 1;
      read = holdNext(api.getPartyBills);
    }
    await flush(el);
    await confirm(el);
    await read.asked;
    expect(closing(el)!.busy).toBe(true);
    moveTo(el, "wo-9");
    read.release();
    await flush(el, 8);
    expect(api.closeDeferred).toHaveBeenCalledTimes(sent);
    expect(closing(el)).toBeNull();
  },
);

it("sends nothing and says the order changed when another device added a bill the till holds no edit of", async () => {
  const api = deferredApi({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const drafts = vi.mocked(api.listDrafts);
  const read = drafts.getMockImplementation()!;
  drafts.mockImplementation(async (...args) => {
    const answer = await read(...args);
    return { ...answer, billEdits: answer.billEdits.filter((edit) => edit.billId === "wo-4") };
  });
  await openClosing(el);
  await confirm(el);
  expect(api.closeDeferred).not.toHaveBeenCalled();
  expect(closing(el)!.busy).toBe(false);
  expect(closing(el)!.refusal).toBe(codeMessage("draft.out_of_date"));
});

it("does not open Pay on another bill when Cancel follows a move to it", async () => {
  const { el } = await mountWidget<TillApp>("till-app", { api: deferredApi() });
  await openClosing(el);
  moveTo(el, "wo-9");
  await cancel(el);
  expect(closing(el)).toBeNull();
  expect(payDialog(el)).toBeNull();
});

it("opens nothing for the next person when the Counter balance answers after sign-out", async () => {
  const { api, el } = await counterOrder();
  const balance = holdNext(api.getBillBalance);
  deferredButton(el)!.click();
  await balance.asked;
  emit(shell(el), "logout");
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
  await flush(el);
  balance.release();
  await flush(el, 8);
  expect(closing(el)).toBeNull();
  expect(text(appRefusal(el))).toBe("");
});

it.each([
  ["close", "closeDeferred"],
  ["bill read after a lost answer", "getPartyBills"],
  ["closure read after a lost answer", "getDeferredClosure"],
] as const)(
  "leaves the next person's window alone when the earlier person's %s answers after sign-out",
  async (_, method) => {
    const getDeferredClosure = vi.fn().mockResolvedValue({ closure: null });
    const api = deferredApi({ getDeferredClosure });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openClosing(el);
    if (method !== "closeDeferred") {
      vi.mocked(api.closeDeferred).mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await confirm(el);
    }
    if (method === "getDeferredClosure")
      vi.mocked(api.getPartyBills).mockResolvedValueOnce([closedBill()]);
    const held = holdNext(
      api[method],
      method === "getPartyBills" ? new TypeError("Failed to fetch") : undefined,
    );
    await confirm(el);
    await held.asked;
    expect(closing(el)!.busy).toBe(true);
    emit(shell(el), "logout");
    await flush(el);
    const next = await openClosing(el);
    held.release();
    await flush(el, 8);
    expect(closing(el)).toBe(next);
    expect(next).toMatchObject({ busy: false, refusal: "", bill: { total: "120.00" } });
    expect(documents(el)).toBeNull();
  },
);

it("says payments are paused, opening no Counter close, when they start to wait for the time meanwhile", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [] });
  const { api, el } = await counterOrder({ getDeviceEquipment });
  const parking = holdNext(api.parkOrder);
  deferredButton(el)!.click();
  await parking.asked;
  getDeviceEquipment.mockResolvedValue({ roles: [], notices: [CLOCK_WAITING] });
  vi.advanceTimersByTime(15_000);
  await flush(el, 8);
  parking.release();
  await flush(el, 8);
  expect(closing(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).not.toBeNull();
});

it("reads nothing for the left order when Cancel follows a new Counter sale", async () => {
  const { api, el } = await counterOrder({
    closeDeferred: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  deferredButton(el)!.click();
  await flush(el);
  await confirm(el);
  basket(el).clear();
  await flush(el);
  const reads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
  await cancel(el);
  expect(closing(el)).toBeNull();
  expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(reads);
  expect(basket(el).lines).toEqual([]);
});

it("emails the receipt only after Defer payment from Pay succeeds", async () => {
  const requestEmailDelivery = vi.fn().mockResolvedValue({});
  const api = deferredApi({
    requestEmailDelivery,
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  const root = payDialog(el)!.shadowRoot!;
  const email = () => segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email");
  await expect.poll(email).toBeTruthy();
  await userEvent.click(email()!);
  await userEvent.fill(
    root.querySelector('wt-input[name="email"]')!.shadowRoot!.querySelector("input")!,
    "ana@example.org",
  );
  await press(el, "[data-pay-deferred]");
  await confirm(el);
  await expect.poll(() => documents(el)).toBeTruthy();
  expect(requestEmailDelivery).toHaveBeenCalledExactlyOnceWith(
    "wo-4",
    "ana@example.org",
    expect.any(String),
  );
  expect(api.closeDeferred).toHaveBeenCalledBefore(requestEmailDelivery);
});

it.each(["receipt", "invoice", "lost save"])(
  "chooses email in Counter Defer for a new %s",
  async (kind) => {
    const full = kind !== "receipt";
    const requestEmailDelivery = vi.fn().mockResolvedValue({});
    const { api, el, id } = await counterOrder(
      {
        requestEmailDelivery,
        getTill: vi.fn().mockResolvedValue({
          ...till,
          fullInvoices: true,
          receiptLanguages: ["es", "en"],
          capabilities: [...till.capabilities, "take-orders", "close-deferred"],
        }),
        getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
        getInvoiceDeliveryOptions: vi
          .fn()
          .mockResolvedValue({ printers: [], emailAvailable: true }),
        setOrderInvoiceChoice: vi
          .fn()
          .mockResolvedValueOnce({ revision: 1 })
          .mockResolvedValue({ revision: 2 }),
      },
      full
        ? async (app) => {
            emit(app.shadowRoot!.querySelector("till-counter-screen")!, "choose-invoice");
            await flush(app);
            expect(invoiceScreen(app)!.shadowRoot!.querySelector("[name=delivery]")).toBeNull();
            emit(invoiceScreen(app)!, "invoice-recipient-confirm", {
              invoiceType: "F1",
              recipient: TALLERES,
            });
            await flush(app);
          }
        : undefined,
    );
    deferredButton(el)!.click();
    await flush(el);
    const root = closing(el)!.shadowRoot!;
    const email = segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email");
    expect(email).toBeTruthy();
    await userEvent.click(email!);
    await confirm(el);
    expect(api.closeDeferred).not.toHaveBeenCalled();
    const input = root.querySelector('wt-input[name="email"]')!;
    const submit = root.querySelector("[data-deferred-close-confirm]");
    expect(submit).toHaveProperty("disabled", true);
    await userEvent.fill(input.shadowRoot!.querySelector("input")!, "ana");
    expect(input).toHaveProperty("error", t("invoice.email_invalid"));
    expect(submit).toHaveProperty("disabled", true);
    await userEvent.fill(input.shadowRoot!.querySelector("input")!, "ana@example.org");
    expect(submit).toHaveProperty("disabled", false);
    if (kind === "lost save") {
      const reads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
      vi.mocked(api.setOrderInvoiceChoice).mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await confirm(el);
      await expect
        .poll(() => vi.mocked(api.retrieveWorkingOrder).mock.calls.length)
        .toBeGreaterThan(reads);
      expect(api.closeDeferred).not.toHaveBeenCalled();
      expect(closing(el)).toBeNull();
      return;
    }
    await confirm(el);
    await expect.poll(() => documents(el)).toBeTruthy();
    if (full) {
      const delivery = { medium: "email", recipient: "ana@example.org" };
      expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls.at(-1)?.[1]).toMatchObject({
        delivery,
        revision: 1,
      });
      expect(api.closeDeferred).toHaveBeenCalledExactlyOnceWith(
        id(),
        expect.objectContaining({ delivery, expectedRevision: 2 }),
      );
    } else {
      expect(requestEmailDelivery).toHaveBeenCalledExactlyOnceWith(
        id(),
        "ana@example.org",
        expect.any(String),
      );
      expect(api.closeDeferred).toHaveBeenCalledBefore(requestEmailDelivery);
    }
  },
);

it("prints a deferred invoice on the office printer when staff switch from email", async () => {
  const { el, api } = await storedCounterOrder(
    "F1",
    {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [...till.capabilities, "take-orders", "close-deferred"],
      }),
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
        printers: [{ kind: "a4", id: "a4-1", name: "Office", own: "invoice" }],
        emailAvailable: true,
      }),
      setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 3 }),
    },
    false,
    { invoiceDelivery: { medium: "email", recipient: "ana@example.org" } },
  );
  deferredButton(el)!.click();
  await flush(el);
  const root = closing(el)!.shadowRoot!;
  expect(root.querySelector('wt-input[name="email"]')).toHaveProperty("value", "ana@example.org");
  await userEvent.click(segmentedButton(root, 'wt-segmented-control[name="delivery"]', "print")!);
  expect.soft(root.querySelector("wt-form-actions")).toHaveProperty("error", "");
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledWith(
    "wo-9",
    expect.objectContaining({
      delivery: { medium: "a4", pagePrinterId: "a4-1" },
      expectedRevision: 3,
    }),
  );
  expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls[0]?.[2]?.signal).toBeInstanceOf(
    AbortSignal,
  );
});

it("waits for receipt options then allows closing without a printer or email", async () => {
  let answer!: (options: { printers: never[]; emailAvailable: boolean }) => void;
  const { api, el } = await counterOrder({
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
    getInvoiceDeliveryOptions: vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    ),
  });
  deferredButton(el)!.click();
  await flush(el);
  const root = closing(el)!.shadowRoot!;
  const submit = root.querySelector("[data-deferred-close-confirm]");
  expect(submit).toHaveProperty("disabled", true);
  await confirm(el);
  expect(api.closeDeferred).not.toHaveBeenCalled();
  answer({ printers: [], emailAvailable: false });
  await flush(el);
  expect(root.textContent).toContain(t("payment.receipt_no_way"));
  expect(submit).toHaveProperty("disabled", false);
  await confirm(el);
  expect(api.closeDeferred).toHaveBeenCalledOnce();
});

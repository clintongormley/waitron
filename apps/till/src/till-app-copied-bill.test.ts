import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApi } from "./api/client.js";
import type { TillCopiedBillDialog } from "./widgets/copied-bill-dialog.js";
import type { TillFindBillDialog } from "./widgets/find-bill-dialog.js";
import {
  billOf,
  dialog,
  emit,
  flush,
  heldTable,
  offers,
  openDialog,
  press,
  openTable,
  resetBillPayDrafts,
  shell,
  stubApi,
  tableOrder,
  text,
  till,
  type,
} from "../test/bill-pay-app.js";
import { billOptions, billRow, listPage } from "../test/find-bill-fixtures.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());

let api: TillApi;

const marked = billOf({ fromCopy: true, revision: 5 });

async function openMarked(overrides: Record<string, unknown> = {}) {
  api = stubApi({
    getPartyBills: vi.fn().mockResolvedValue([marked]),
    answerCopiedBill: vi.fn().mockResolvedValue({ revision: 6 }),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el, ["payment.take"]);
  return { el, order };
}

const sheet = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCopiedBillDialog>("till-copied-bill-dialog");

async function pressPay(el: TillApp): Promise<void> {
  tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
}

async function inSheet(el: TillApp, selector: string): Promise<void> {
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  const open = sheet(el)!;
  await open.updateComplete;
  open.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await flush(el, 5);
}

const answers = () => vi.mocked(api.answerCopiedBill).mock.calls;

it("asks before Pay on a bill from the copy, and opens nothing to pay until it is answered", async () => {
  const { el } = await openMarked();
  await pressPay(el);
  expect(sheet(el)).not.toBeNull();
  expect(sheet(el)!.bill.label).toBe("Bill 1");
  expect(dialog(el)).toBeNull();
  expect(api.previewBillPayment).not.toHaveBeenCalled();
  expect(api.takeBillPayment).not.toHaveBeenCalled();
});

it("Not paid sends the answer with the bill's revision, then opens the payment", async () => {
  const { el } = await openMarked();
  await pressPay(el);
  vi.mocked(api.getPartyBills).mockResolvedValue([billOf({ revision: 6 })]);
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([
    [
      "wo-4",
      {
        expectedRevision: 5,
        expectedEdit: expect.objectContaining({ billId: "wo-4" }),
        answer: "normal",
      },
    ],
  ]);
  expect(sheet(el)).toBeNull();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
});

it("Paid on the old box sends the typed number, and the bill leaves the screen", async () => {
  const { el } = await openMarked();
  await pressPay(el);
  await inSheet(el, "[data-copied-paid]");
  const open = sheet(el)!;
  const field = open.shadowRoot!.querySelector<HTMLElement & { value: string }>("wt-input")!;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "T1-000415" } }));
  await open.updateComplete;
  const reads = vi.mocked(api.getPartyBills).mock.calls.length;
  vi.mocked(api.getPartyBills).mockResolvedValue([
    billOf({ status: "abandoned", outstanding: "0.00" }),
    billOf({ workingOrderId: "wo-9", billNumber: 2 }),
  ]);
  await inSheet(el, "[data-copied-close]");
  expect(answers()).toEqual([
    ["wo-4", expect.objectContaining({ answer: "paid_on_old_box", oldInvoiceNumber: "T1-000415" })],
  ]);
  expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  expect(dialog(el)).toBeNull();
  await vi.waitFor(() => expect(tableOrder(el).billGone).not.toBeNull());
});

it("Back to the bill sends nothing and opens nothing to pay", async () => {
  const { el } = await openMarked();
  await pressPay(el);
  await inSheet(el, "[data-copied-back]");
  await vi.waitFor(() => expect(sheet(el)).toBeNull());
  expect(api.answerCopiedBill).not.toHaveBeenCalled();
  expect(dialog(el)).toBeNull();
});

it("opens the payment on an unmarked bill with no question", async () => {
  const { el } = await openMarked({ getPartyBills: vi.fn().mockResolvedValue([billOf()]) });
  await pressPay(el);
  expect(sheet(el)).toBeNull();
  expect(dialog(el)).not.toBeNull();
});

it("asks nothing before a refund on a marked bill", async () => {
  const { el, order } = await openMarked();
  emit(order, "refund-excess", { excess: "20.00" });
  await flush(el, 5);
  expect(sheet(el)).toBeNull();
  expect(dialog(el)).not.toBeNull();
});

it("asks when Print bill is refused for an unanswered copied bill, and prints only when pressed again", async () => {
  const endMeal = vi.fn().mockRejectedValue({ code: "copied_bill.unanswered", status: 409 });
  const { el, order } = await openMarked({
    endMeal,
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt"] }),
  });
  emit(order, "end-meal", { workingOrderId: "wo-4" });
  await flush(el, 6);
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([["wo-4", expect.objectContaining({ answer: "normal" })]]);
  expect(endMeal).toHaveBeenCalledOnce();
});

it("an out-of-date answer reads the bill again and closes the question", async () => {
  const { el } = await openMarked({
    answerCopiedBill: vi
      .fn()
      .mockRejectedValue({ code: "working_order.out_of_date", status: 409, revision: 7 }),
  });
  await pressPay(el);
  const reads = vi.mocked(api.getPartyBills).mock.calls.length;
  await inSheet(el, "[data-copied-normal]");
  expect(sheet(el)).toBeNull();
  expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  expect(dialog(el)).toBeNull();
});

it("shows another refusal of the answer in the question, in its code's words", async () => {
  const { el } = await openMarked({
    answerCopiedBill: vi.fn().mockRejectedValue({ code: "order.payment_in_flight", status: 409 }),
  });
  await pressPay(el);
  await inSheet(el, "[data-copied-normal]");
  const open = sheet(el)!;
  await open.updateComplete;
  expect(text(open.shadowRoot!.querySelector('[role="alert"]'))).toBe(
    codeMessage("order.payment_in_flight"),
  );
  await inSheet(el, "[data-copied-back]");
  await vi.waitFor(() => expect(sheet(el)).toBeNull());
  expect(dialog(el)).toBeNull();
});

it("says the answer got no reply in the question when the box cannot be reached", async () => {
  const { el } = await openMarked({
    answerCopiedBill: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  await pressPay(el);
  await inSheet(el, "[data-copied-normal]");
  expect(text(sheet(el)!.shadowRoot!.querySelector('[role="alert"]'))).toBe(t("offline.title"));
});

it("asks when Find bill's Pay is refused for an unanswered copied bill, reading the bill first", async () => {
  const selected = {
    ...billRow({
      workingOrderId: "wo-4",
      partyId: "v1",
      total: "120.00",
      stillOwed: "120.00",
      collectionStatus: "waiting_for_payment",
      invoiceNumber: "T1-000415",
    }),
    edit: {
      billId: "wo-4",
      editorVersion: 7,
      editorId: null,
      editorName: null,
      draftId: null,
      draftRevision: null,
    },
  };
  const collectOrder = vi
    .fn()
    .mockRejectedValue({ code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" });
  const expectedEdit = { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null };
  const retrieveWorkingOrder = vi.fn().mockResolvedValue({
    id: "wo-4",
    label: null,
    orderNumber: 12,
    revision: 9,
    expectedEdit,
    fromCopy: true,
  });
  const { el } = await openMarked({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
    collectOrder,
    retrieveWorkingOrder,
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listInvoiceCorrections: vi.fn().mockResolvedValue([]),
    listBills: vi.fn().mockResolvedValue(listPage([selected])),
    getFindBill: vi.fn().mockResolvedValue(selected),
    getTill: vi.fn().mockResolvedValue({ ...till }),
    listZoneOffers: vi.fn().mockResolvedValue({ ...offers, context: { ...offers.context } }),
    getTablesState: vi.fn().mockResolvedValue([{ ...heldTable(), zonePolicy: {} }]),
  });
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
    row: selected,
  });
  await flush(el);
  const recovery = el.shadowRoot!.querySelector<TillFindBillDialog>("till-find-bill-dialog")!;
  emit(recovery, "find-bill-pay", {
    workingOrderId: "wo-4",
    tender: { method: "cash", amount: "120.00" },
    invoiced: true,
  });
  await flush(el, 5);
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  expect(sheet(el)!.bill).toEqual({ label: "Bill 1", invoiceNumber: "T1-000415" });
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([["wo-4", { expectedRevision: 9, expectedEdit, answer: "normal" }]]);
  expect(collectOrder).toHaveBeenCalledOnce();
  expect(recovery.error).toBeUndefined();
});

it("asks when Pay's preview is refused for a bill read before it was copied, and closes Pay", async () => {
  const { el } = await openMarked({
    getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 5 })]),
    previewBillPayment: vi
      .fn()
      .mockRejectedValue({ code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" }),
  });
  await openDialog(el, "contribution");
  await type(el, "amount", "40.00");
  await type(el, "tendered", "40.00");
  await press(el, "[data-pay-continue]");
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  expect(dialog(el)).toBeNull();
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([["wo-4", expect.objectContaining({ expectedRevision: 5 })]]);
  expect(dialog(el)).toBeNull();
});

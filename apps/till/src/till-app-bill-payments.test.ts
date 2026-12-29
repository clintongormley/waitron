import { changeView } from "../test/customer-change-screen.js";
import { pressBack, pressForward } from "../test/window-back.js";
import { attempt, made } from "../test/full-invoice-app.js";
import {
  fill as fillCustomer,
  SPANISH_CUSTOMER,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { sheetRefusal } from "./widgets/test-helpers.js";
import { liveReadFixture } from "../test/live-connection.js";
import { openPayInvoice, payInvoiceLine } from "../test/invoice-choice-requests-app.js";
import { appRefusal, appRefusals, pressOrder, appText } from "../test/order-refusal.js";
import { waitForTableExit } from "../test/open-test-table.js";
import { orderBackButton } from "./screens/till-table-order-screen.test-helpers.js";
import {
  INVOICE_SCREEN,
  invoiceBack,
  invoiceDeliveryShown,
  invoiceMessage,
  invoiceScreen,
  type InvoiceScreen,
} from "../test/invoice-screen.js";
import { deferred } from "../test/clock-app.js";
import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import type { WtShareList } from "@waitron/ui";
import { TillApi as RealTillApi } from "./api/client.js";
import { ServerRouter, withServerTarget } from "./api/server-router.js";
import {
  billChoiceText,
  chooseInvoiceFromTableMenu,
  openTableMenu,
} from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { directBillRefund } from "./screens/till-bill-refund.js";
import { billOptions, billRow, listPage } from "../test/find-bill-fixtures.js";
import type { TillFindBillDialog } from "./widgets/find-bill-dialog.js";
import {
  cashError,
  discardUnsavedLeave,
  heldTable,
  billOf,
  line,
  paella,
  chuleton,
  ensalada,
  bill120,
  balanceOf,
  paymentOf,
  cardPaymentOf,
  takenOf,
  cash,
  wholeCard,
  invoiceOf,
  orderTakingTill,
  till,
  offers,
  drafts,
  stubApi,
  flush,
  emit,
  expectRefundRows,
  text,
  money,
  lock,
  shell,
  floor,
  tableOrder,
  dialog,
  closeBillPay,
  inDialog,
  choosePayWay,
  choosePayMethod,
  paymentStart,
  shownBalance,
  paidScreen,
  balanceShows,
  openTable,
  openDialog,
  skipGuestBill,
  showBillFooter,
  type,
  press,
  takeBillPaymentFromDialog,
  readyBillCharge,
  answerOwnReceipt,
  resetBillPayDrafts,
  reviewItems,
  reviewAmount,
  deviceSheet,
  equipmentItem,
  equipmentWith,
  diskFullNotice,
  pollDiskNotice,
  roleOf,
  BAR_PRINTER,
  splitAmong,
  pressPayDish,
  typeCash,
  expectReaderChecks,
  readerReplies,
  OWED_PRINT,
} from "../test/bill-pay-app.js";
import { openSharedFoundPay, openHeldPayment, takeCash } from "../test/cash-pay.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import {
  adjustmentStubs,
  cancelReason,
  cancellationStubs,
  cleanupWidgets,
  expectNoA11yViolations,
  expectSlidesAway,
  mountWidget,
  pageAt,
  panelBackButton,
  resetPage,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { SUBMIT_RETRY_PAUSE_MS, TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { clockTime, invalidFieldsMessage, currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import type { TillBillRefundDialog } from "./widgets/bill-refund-dialog.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { HeldOrderSummary } from "./api/orders-api.js";
import type { PartyBill, TableState } from "./api/floor-api.js";
import type { InvoiceDeliveryOptions } from "./api/invoice-delivery-api.js";
import type { Draft } from "./api/drafts-api.js";
import type {
  AllocationPreview,
  BillBalance,
  BillPaymentAsk,
  BillPaymentRequest,
  BillPaymentResult,
  BillPaymentView,
  ZeroCloseResult,
  BillRefundRequest,
  BillRefundResult,
  BillRefundView,
  TillSaleResult,
} from "./api/payments-api.js";
import type { TillProduct } from "./api/menu-api.js";
import type { ItemPaymentRequest } from "./api/item-payment-types.js";
import type { PayRequest } from "./widgets/bill-pay-dialog.js";
import { payUnsent } from "./widgets/refusal-box.test-helpers.js";
import { chooseApprover, shownRefusal } from "./widgets/approval-step.test-helpers.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

// A table's bill paid in parts through the bill payment dialog (service, ordering and billing plan
// Task 15; bill payments design §12): the dialog asks the server for each allocation, shows it,
// takes it, and the bill's balance follows.

let api: TillApi;

/** The refusal the app reads out as an alert: the red line in an order's foot, or its box. */
const alertShown = (el: Element) =>
  appRefusals(el).find((refusal) => refusal.matches('[role="alert"]')) ?? null;
const billLanguageLine = (el: TillApp) =>
  payInvoiceLine(el)?.shadowRoot?.querySelector("[data-pay-receipt-language]") ?? null;

async function openBillLanguage(el: TillApp): Promise<void> {
  if (dialog(el) === null) await openDialog(el, "rest");
  await skipGuestBill(el);
  await vi.waitFor(() => expect(billLanguageLine(el)).not.toBeNull());
  billLanguageLine(el)!.querySelector<HTMLElement>("[data-change-receipt-language]")!.click();
  await flush(el);
}

const fullInvoicesOn = () => ({
  getTill: vi.fn().mockResolvedValue({ ...orderTakingTill, fullInvoices: true }),
});

async function mountApp(overrides: Record<string, unknown> = {}, theme?: "light" | "dark") {
  const { smallScreen = false, ...apiOverrides } = overrides;
  api = stubApi(apiOverrides);
  return mountWidget<TillApp>("till-app", { api, smallScreen: smallScreen === true }, theme);
}

const sent = (): BillPaymentRequest[] =>
  vi.mocked(api.takeBillPayment).mock.calls.map(([, request]) => request);

/** The confirmation's red line, as a person reads it: the dialog draws it above its footer. */
const confirmationLine = (el: TillApp) =>
  text(
    dialog(el)!
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector<HTMLElement>("[data-error]"),
  );

/** The confirmation offers Check again, with no link. */
function expectCheckAgainWithoutLink(el: TillApp): void {
  expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
  expect(inDialog(el, "[data-recovery]")).toBeNull();
}

/** A card figure for the whole bill asks nothing on Pay; the cash pays a share, so the
 * confirmation opens to ask about the payer's own receipt. */
const cashShareOfWholeCard = () =>
  vi.fn(async (_id: string, ask: BillPaymentAsk) =>
    ask.method === "cash" ? cash("40.00", "10.00") : wholeCard,
  );

/** Pay for items' preview of `applied` in cash, with `change`. */
const itemsPreview = (applied: string, change: string) => ({
  total: applied,
  applied,
  tip: "0.00",
  change,
});

const itemsSent = (): ItemPaymentRequest[] =>
  vi.mocked(api.payForItems).mock.calls.map(([, request]) => request);

async function typeRecipient(form: InvoiceScreen, fields: [string, string][]) {
  for (const [name, value] of fields) {
    const input = form
      .shadowRoot!.querySelector(`:is(wt-input,wt-address-lookup)[name=${name}]`)!
      .shadowRoot!.querySelector<HTMLInputElement>("input")!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await form.updateComplete;
  }
}

const annWalker: [string, string][] = [
  ["taxId", "12345678Z"],
  ["legalName", "Ann Walker"],
  ["address", "1 Main Street"],
  ["postalCode", "28013"],
  ["locality", "Madrid"],
  ["province", "Madrid"],
];

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

describe("stored station-choice ownership", () => {
  const answer = {
    sends: true,
    revision: 2,
    deadEnds: [
      {
        key: "line-1",
        name: "Paella",
        quantity: "1",
        stationId: "bar",
        stationName: "Bar",
        why: "closed",
      },
    ],
    stations: [{ id: "kitchen", name: "Kitchen", open: true }],
  };
  const expectedEdit = {
    billId: "wo-4",
    editorVersion: 0,
    draftId: null,
    draftRevision: null,
  };
  const preview = (el: TillApp) =>
    emit(dialog(el)!, "bill-pay-preview", {
      choice: { kind: "contribution", amount: "40" },
      pay: { method: "cash", tendered: "50" },
    });
  const contributionPreviews = () =>
    vi.mocked(api.previewBillPayment).mock.calls.filter(([, ask]) => ask.kind === "contribution");
  async function choose(el: TillApp) {
    const question = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(question).not.toBeNull();
    question
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(
        new CustomEvent("make-at", { detail: { key: "line-1", stationId: "kitchen" } }),
      );
    await (question as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
  }

  it("retains the original bill observation when a selected station becomes inactive", async () => {
    const askOrderDeadEnds = vi.fn().mockResolvedValue(answer);
    const setMakeAt = vi
      .fn()
      .mockRejectedValueOnce({ code: "route.station_inactive" })
      .mockResolvedValue({ revision: 3 });
    const { el } = await mountApp({ askOrderDeadEnds, setMakeAt });
    await openTable(el);
    await openDialog(el, "contribution");
    preview(el);
    await flush(el);
    await choose(el);
    expect(askOrderDeadEnds).toHaveBeenCalledTimes(2);
    expect(contributionPreviews()).toEqual([]);
    expect(sent()).toEqual([]);
    await choose(el);
    expect(setMakeAt.mock.calls).toEqual([
      ["wo-4", 2, { "line-1": "kitchen" }, expectedEdit],
      ["wo-4", 2, { "line-1": "kitchen" }, expectedEdit],
    ]);
    expect(contributionPreviews()).toEqual([
      [
        "wo-4",
        expect.objectContaining({ expectedEdit, method: "cash", tendered: "50" }),
        { signal: expect.any(AbortSignal) },
      ],
    ]);
  });

  it.each(["logout", "api", "ownership"] as const)(
    "drops a held station read after %s changes",
    async (change) => {
      let release!: (value: typeof answer) => void;
      const askOrderDeadEnds = vi.fn(() => new Promise((resolve) => (release = resolve)));
      const setMakeAt = vi.fn().mockResolvedValue({ revision: 3 });
      const { el } = await mountApp({ askOrderDeadEnds, setMakeAt });
      await openTable(el);
      await openDialog(el, "contribution");
      await type(el, "amount", "40");
      preview(el);
      await flush(el);
      expect(askOrderDeadEnds).toHaveBeenCalledOnce();
      if (change === "logout") {
        emit(tableOrder(el), "logout");
        await discardUnsavedLeave(el);
      } else if (change === "api") el.api = { ...api } as TillApi;
      else {
        const priorEdit = drafts.edit;
        drafts.edit = (billId) => ({ ...priorEdit(billId), editorVersion: 2 });
        window.dispatchEvent(new Event("focus"));
        await expect.poll(() => tableOrder(el).billEdit?.editorVersion).toBe(2);
      }
      await flush(el);
      release(answer);
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-dead-ends-dialog")).toBeNull();
      expect(setMakeAt).not.toHaveBeenCalled();
      expect(contributionPreviews()).toEqual([]);
      expect(sent()).toEqual([]);
    },
  );

  it("does not save station choices from an ownership-stale question", async () => {
    const setMakeAt = vi.fn().mockResolvedValue({ revision: 3 });
    const { el } = await mountApp({
      askOrderDeadEnds: vi.fn().mockResolvedValue(answer),
      setMakeAt,
    });
    await openTable(el);
    await openDialog(el, "contribution");
    preview(el);
    await flush(el);
    const priorEdit = drafts.edit;
    drafts.edit = (billId) => ({ ...priorEdit(billId), editorVersion: 2 });
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => tableOrder(el).billEdit?.editorVersion).toBe(2);
    await choose(el);
    expect(setMakeAt).not.toHaveBeenCalled();
    expect(contributionPreviews()).toEqual([]);
    expect(sent()).toEqual([]);
  });

  it("does not retry a station choice after its bill observation changed", async () => {
    let refuse!: (error: unknown) => void;
    const setMakeAt = vi.fn(() => new Promise((_resolve, reject) => (refuse = reject)));
    const askOrderDeadEnds = vi.fn().mockResolvedValue(answer);
    const { el } = await mountApp({ askOrderDeadEnds, setMakeAt });
    await openTable(el);
    await openDialog(el, "contribution");
    preview(el);
    await flush(el);
    await choose(el);
    expect(setMakeAt).toHaveBeenCalledOnce();
    const priorEdit = drafts.edit;
    drafts.edit = (billId) => ({ ...priorEdit(billId), editorVersion: 2 });
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => tableOrder(el).billEdit?.editorVersion).toBe(2);
    refuse({ code: "route.station_inactive" });
    await flush(el);
    expect(askOrderDeadEnds).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("till-dead-ends-dialog")).toBeNull();
    expect(contributionPreviews()).toEqual([]);
    expect(sent()).toEqual([]);
  });

  it("does not use a refreshed observation to pay after its station read", async () => {
    let release!: (value: { sends: boolean; deadEnds: [] }) => void;
    const askOrderDeadEnds = vi.fn(() => new Promise((resolve) => (release = resolve)));
    const { el } = await mountApp({ askOrderDeadEnds });
    await openTable(el);
    await openDialog(el, "contribution");
    preview(el);
    await flush(el);
    expect(askOrderDeadEnds).toHaveBeenCalledOnce();
    const priorEdit = drafts.edit;
    drafts.edit = (billId) => ({ ...priorEdit(billId), editorVersion: 2 });
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => tableOrder(el).billEdit?.editorVersion).toBe(2);
    release({ sends: false, deadEnds: [] });
    await flush(el);
    expect(contributionPreviews()).toEqual([]);
    expect(sent()).toEqual([]);
  });
});

describe("A773 bill document choices retain their editing observation", () => {
  const recipient = {
    taxId: "12345678Z",
    legalName: "Ann Walker",
    address: "1 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };

  async function opening(kind: "invoice" | "language", targetId = "wo-4", chooseLanguage = true) {
    const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 8 });
    const setOrderReceiptLanguage = vi.fn().mockResolvedValue({ revision: 8 });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...orderTakingTill,
        fullInvoices: true,
        receiptLanguages: ["es-ES", "en-GB"],
      }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ revision: 7 }),
          ...(targetId === "wo-4"
            ? []
            : [billOf({ workingOrderId: targetId, billNumber: 2, revision: 7 })]),
        ]),
      setOrderInvoiceChoice,
      setOrderReceiptLanguage,
    });
    const order = await openTable(el);
    if (kind === "invoice") {
      emit(order, "choose-bill-invoice", { workingOrderId: targetId, revision: 7 });
    } else {
      if (targetId !== "wo-4") {
        emit(order, "take-payment", { workingOrderId: targetId });
        await vi.waitFor(() => expect(tableOrder(el).orderId).toBe(targetId));
      }
      pastEarlyPress();
      tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
      await flush(el);
      if (chooseLanguage) await openBillLanguage(el);
    }
    await flush(el);
    const form = el.shadowRoot!.querySelector(
      kind === "invoice" ? INVOICE_SCREEN : "till-reprint-language-dialog",
    );
    return {
      el,
      order,
      form,
      write: kind === "invoice" ? setOrderInvoiceChoice : setOrderReceiptLanguage,
    };
  }
  function confirm(kind: "invoice" | "language", form: Element) {
    emit(
      form,
      kind === "invoice" ? "invoice-recipient-confirm" : "reprint-language-confirm",
      kind === "invoice" ? { invoiceType: "F1", recipient } : { language: "en-GB" },
    );
  }

  it.each(["invoice", "language"] as const)(
    "sends the shown bill observation with its %s choice",
    async (kind) => {
      const { el, form, write } = await opening(kind);
      expect(form).not.toBeNull();
      confirm(kind, form!);
      await flush(el);
      expect(write).toHaveBeenCalledExactlyOnceWith("wo-4", {
        revision: 7,
        ...(kind === "invoice" ? { invoiceType: "F1", recipient } : { language: "en-GB" }),
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      });
    },
  );

  it.each(["invoice", "language"] as const)(
    "invalidates an open %s choice after bill responsibility changes",
    async (kind) => {
      const { el, form, write } = await opening(kind);
      expect(form).not.toBeNull();
      const edit = drafts.edit;
      drafts.edit = (id) => ({ ...edit(id), editorVersion: 2 });
      const reads = drafts.listDrafts.mock.calls.length;
      window.dispatchEvent(new Event("focus"));
      await vi.waitFor(() => expect(drafts.listDrafts.mock.calls.length).toBeGreaterThan(reads));
      await flush(el);
      confirm(kind, form!);
      await flush(el);
      expect(write).not.toHaveBeenCalled();
      const message = kind === "invoice" ? invoiceMessage(form!) : appText(el);
      expect(message).toContain(codeMessage("draft.out_of_date"));
    },
  );

  it.each(["invoice", "language"] as const)(
    "does not send an old %s choice through a replacement API",
    async (kind) => {
      const { el, form, write } = await opening(kind);
      const replacementInvoice = vi.fn().mockResolvedValue({ revision: 8 });
      const replacementLanguage = vi.fn().mockResolvedValue({ revision: 8 });
      el.api = stubApi({
        setOrderInvoiceChoice: replacementInvoice,
        setOrderReceiptLanguage: replacementLanguage,
      });
      await flush(el);
      confirm(kind, form!);
      await flush(el);
      expect(write).not.toHaveBeenCalled();
      expect(replacementInvoice).not.toHaveBeenCalled();
      expect(replacementLanguage).not.toHaveBeenCalled();
    },
  );

  it.each(["invoice", "language"] as const)(
    "ignores an old %s answer after API replacement",
    async (kind) => {
      const { el, order, form, write } = await opening(kind);
      let answer!: (value: { revision: number }) => void;
      write.mockImplementationOnce(
        () =>
          new Promise<{ revision: number }>((resolve) => {
            answer = resolve;
          }),
      );
      const shownLanguage = order.bills.find(
        (bill) => bill.workingOrderId === "wo-4",
      )?.receiptLanguage;
      confirm(kind, form!);
      await flush(el);
      expect(write).toHaveBeenCalledOnce();
      el.api = stubApi();
      await flush(el);
      answer({ revision: 8 });
      await flush(el);
      if (kind === "invoice") expect(form!.isConnected).toBe(true);
      else
        expect(order.bills.find((bill) => bill.workingOrderId === "wo-4")?.receiptLanguage).toBe(
          shownLanguage,
        );
    },
  );

  for (const change of ["newer", "missing"] as const)
    for (const outcome of ["success", "refusal"] as const)
      it.each(["invoice", "language"] as const)(
        `ignores a late %s ${outcome} after a ${change} bill editing observation`,
        async (kind) => {
          const targetId = change === "missing" ? "wo-5" : "wo-4";
          const { el, order, form, write } = await opening(kind, targetId);
          let resolve!: (value: { revision: number }) => void;
          let reject!: (error: unknown) => void;
          write.mockImplementationOnce(
            () =>
              new Promise<{ revision: number }>((yes, no) => {
                resolve = yes;
                reject = no;
              }),
          );
          confirm(kind, form!);
          await flush(el);
          expect(write).toHaveBeenCalledOnce();
          if (kind === "language" && change === "missing") {
            await closeBillPay(el);
            emit(order, "take-payment", { workingOrderId: "wo-4" });
            await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-4"));
          }
          const edit = drafts.edit;
          if (change === "missing") drafts.bills.delete(targetId);
          else
            drafts.edit = (id) => ({
              ...edit(id),
              editorVersion: id === targetId ? 2 : edit(id).editorVersion,
            });
          const reads = drafts.listDrafts.mock.calls.length;
          window.dispatchEvent(new Event("focus"));
          await vi.waitFor(() =>
            expect(drafts.listDrafts.mock.calls.length).toBeGreaterThan(reads),
          );
          await flush(el);
          const shownLanguage = order.bills.find(
            (row) => row.workingOrderId === targetId,
          )!.receiptLanguage;
          const shownRevision = order.bills.find(
            (row) => row.workingOrderId === targetId,
          )!.revision;
          const readsBeforeAnswer = vi.mocked(el.api.getPartyBills).mock.calls.length;
          const errorBeforeAnswer = text(appRefusal(el));
          if (outcome === "success") resolve({ revision: 8 });
          else reject({ code: "working_order.out_of_date" });
          await flush(el);
          expect(order.bills.find((row) => row.workingOrderId === targetId)!.revision).toBe(
            shownRevision,
          );
          expect(vi.mocked(el.api.getPartyBills).mock.calls.length).toBe(readsBeforeAnswer);
          expect(text(appRefusal(el))).toBe(errorBeforeAnswer);
          if (kind === "invoice") {
            expect(form!.isConnected).toBe(true);
            expect((form as HTMLElement & { refusal: string }).refusal).toBe("");
          } else
            expect(
              order.bills.find((row) => row.workingOrderId === targetId)!.receiptLanguage,
            ).toBe(shownLanguage);
        },
      );

  it.each(["invoice", "language"] as const)(
    "accepts its pending %s answer when another bill's editing state changes",
    async (kind) => {
      const { el, order, form, write } = await opening(kind);
      let answer!: (value: { revision: number }) => void;
      write.mockImplementationOnce(
        () =>
          new Promise<{ revision: number }>((resolve) => {
            answer = resolve;
          }),
      );
      confirm(kind, form!);
      await flush(el);
      expect(write).toHaveBeenCalledOnce();
      const edit = drafts.edit;
      drafts.edit = (id) => ({
        ...edit(id),
        editorVersion: id === "wo-5" ? 2 : edit(id).editorVersion,
      });
      const reads = drafts.listDrafts.mock.calls.length;
      window.dispatchEvent(new Event("focus"));
      await vi.waitFor(() => expect(drafts.listDrafts.mock.calls.length).toBeGreaterThan(reads));
      await flush(el);
      const readsBeforeAnswer = vi.mocked(el.api.getPartyBills).mock.calls.length;
      answer({ revision: 8 });
      await flush(el);
      if (kind === "invoice") {
        expect(form!.isConnected).toBe(false);
        expect(vi.mocked(el.api.getPartyBills).mock.calls.length).toBe(readsBeforeAnswer + 1);
      } else {
        expect(order.bills.find((row) => row.workingOrderId === "wo-4")!.revision).toBe(8);
        expect(order.bills.find((bill) => bill.workingOrderId === "wo-4")?.receiptLanguage).toBe(
          "en-GB",
        );
      }
      expect(appRefusal(el)).toBeNull();
    },
  );

  it.each(["invoice", "language"] as const)(
    "retains a previously released bill's version in its %s choice",
    async (kind) => {
      const edit = drafts.edit;
      drafts.edit = (id) => ({ ...edit(id), editorVersion: 7 });
      const { el, form, write } = await opening(kind);
      confirm(kind, form!);
      await flush(el);
      expect(write).toHaveBeenCalledExactlyOnceWith("wo-4", {
        revision: 7,
        ...(kind === "invoice" ? { invoiceType: "F1", recipient } : { language: "en-GB" }),
        expectedEdit: { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null },
      });
    },
  );

  it("does not open an invoice editor without an authoritative bill observation", async () => {
    drafts.bills.delete("wo-4");
    const { el, form, write } = await opening("invoice");
    expect(form).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(appText(el)).toContain(codeMessage("draft.out_of_date"));
  });

  it("refuses Change in Pay after the bill's editing observation disappears", async () => {
    const { el, order, write } = await opening("language", "wo-5", false);
    expect(dialog(el)).not.toBeNull();
    drafts.bills.delete("wo-5");
    emit(order, "take-payment", { workingOrderId: "wo-4" });
    await vi.waitFor(() => expect(tableOrder(el).billEdit?.billId).toBe("wo-4"));
    expect(dialog(el)).not.toBeNull();

    await openBillLanguage(el);

    expect(el.shadowRoot!.querySelector("till-reprint-language-dialog")).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(appText(el)).toContain(codeMessage("draft.out_of_date"));
  });
});

describe("till-app: the three ways to pay part of a bill", () => {
  it("a bill's Full invoice choice opens no dialog while full invoices are off", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([billOf({ revision: 7 })]);
    const { el } = await mountApp({ getPartyBills });
    const order = await openTable(el);

    emit(order, "choose-bill-invoice", { workingOrderId: "wo-4", revision: 7 });
    await flush(el);

    expect(invoiceScreen(el)).toBeNull();
    expect(api.getInvoiceDeliveryOptions).not.toHaveBeenCalled();
  });

  it("opens the invoice fields while the box checks for address suggestions", async () => {
    let answer!: (reply: { available: boolean }) => void;
    const availability = new Promise<{ available: boolean }>((resolve) => {
      answer = resolve;
    });
    const addressLookup = vi.fn(() => availability);
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 7 })]),
      addressLookup,
    });
    const order = await openTable(el);
    emit(order, "choose-bill-invoice", { workingOrderId: "wo-4", revision: 7 });
    await flush(el);

    const form = invoiceScreen(el)!;
    const search = form.shadowRoot!.querySelector("wt-address-lookup")!;
    expect(form.shadowRoot!.querySelector('wt-address-lookup[name="address"]')).not.toBeNull();
    expect(search.provider).toBeUndefined();
    expect(addressLookup).toHaveBeenCalledExactlyOnceWith(
      { kind: "available" },
      expect.any(AbortSignal),
    );
    answer({ available: true });
    await vi.waitFor(() => expect(search.provider).toBeDefined());
  });

  it("saves a full-invoice recipient on a partly paid bill and shows the saved choice", async () => {
    const recipient = {
      taxId: "12345678Z",
      legalName: "Ann Walker",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    };
    let chosen = false;
    const getPartyBills = vi.fn().mockImplementation(async () => [
      billOf({
        revision: chosen ? 8 : 7,
        outstanding: "80.00",
        hasPayments: true,
        invoiceType: chosen ? "F1" : "F2",
        recipient: chosen ? recipient : null,
      }),
    ]);
    const setOrderInvoiceChoice = vi.fn().mockImplementation(async () => {
      chosen = true;
      return { revision: 8 };
    });
    const { el } = await mountApp({ ...fullInvoicesOn(), getPartyBills, setOrderInvoiceChoice });
    const order = await openTable(el);

    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    const dialog = invoiceScreen(el);
    expect(dialog).not.toBeNull();
    emit(dialog!, "invoice-recipient-confirm", { invoiceType: "F1", recipient });
    await flush(el);

    expect(setOrderInvoiceChoice).toHaveBeenCalledWith("wo-4", {
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      revision: 7,
      invoiceType: "F1",
      recipient,
    });
    expect(
      order.bills.find((bill) => bill.workingOrderId === order.orderId)?.recipient?.legalName,
    ).toContain("Ann Walker");
  });

  it("reports a bill refresh failure after saving a full-invoice recipient", async () => {
    const getPartyBills = vi
      .fn()
      .mockResolvedValueOnce([billOf({ revision: 7, outstanding: "80.00", hasPayments: true })])
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 8 });
    const { el } = await mountApp({ ...fullInvoicesOn(), getPartyBills, setOrderInvoiceChoice });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);

    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ann Walker",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await flush(el);

    expect(setOrderInvoiceChoice).toHaveBeenCalledTimes(1);
    expect(getPartyBills).toHaveBeenCalledTimes(2);
    expect(invoiceScreen(el)).toBeNull();
    expect(text(appRefusal(el))).toContain(t("table.reread_failed"));
  });

  it("keeps the bill's full invoice screen retryable after a save refusal", async () => {
    const setOrderInvoiceChoice = vi
      .fn()
      .mockRejectedValueOnce(new Error("network unavailable"))
      .mockResolvedValueOnce({ revision: 1 });
    const { el } = await mountApp({ ...fullInvoicesOn(), setOrderInvoiceChoice });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    const form = invoiceScreen(el)!;
    await typeRecipient(form, annWalker);
    const recipient = {
      taxId: "12345678Z",
      legalName: "Ann Walker",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    };
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient,
    });
    await flush(el);

    const dialog = invoiceScreen(el)!;
    expect(dialog).not.toBeNull();
    expect(invoiceMessage(dialog)).toBe(codeMessage("server.internal"));
    expect(
      dialog.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-invoice-save]")!
        .disabled,
    ).toBe(false);
    emit(dialog, "invoice-recipient-confirm", { invoiceType: "F1", recipient });
    await flush(el);
    expect(setOrderInvoiceChoice).toHaveBeenCalledTimes(2);
    expect(invoiceScreen(el)).toBeNull();
  });

  it("marks the recipient field named by a server refusal and clears it after correction", async () => {
    const setOrderInvoiceChoice = vi.fn().mockRejectedValueOnce({
      code: "invoice.recipient_invalid",
      field: "address",
    });
    const { el } = await mountApp({ ...fullInvoicesOn(), setOrderInvoiceChoice });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);

    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ann Walker",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await flush(el);

    const dialog = invoiceScreen(el)!;
    expect(
      dialog.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "wt-address-lookup[name=address]",
      )!.error,
    ).toBe(codeMessage("invoice.recipient_invalid"));
    expect(invoiceMessage(dialog)).toBe(invalidFieldsMessage(1));

    const street = dialog.shadowRoot!.querySelector<HTMLElement>(
      "wt-address-lookup[name=address]",
    )!;
    emit(street, "wt-change", { value: "New Street 3" });
    await flush(el);
    expect(
      dialog.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "wt-address-lookup[name=address]",
      )!.error,
    ).toBe("");
    expect(invoiceMessage(dialog)).toBe("");
  });

  it("recipient write completion retains newer edits and retries with the accepted revision", async () => {
    let accept!: (value: { revision: number }) => void;
    const setOrderInvoiceChoice = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<{ revision: number }>((resolve) => {
            accept = resolve;
          }),
      )
      .mockResolvedValue({ revision: 9 });
    const { el } = await mountApp({ ...fullInvoicesOn(), setOrderInvoiceChoice });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    const form = invoiceScreen(el)!;
    await typeRecipient(form, annWalker);
    form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await flush(el);
    const name = form
      .shadowRoot!.querySelector("wt-input[name=legalName]")!
      .shadowRoot!.querySelector<HTMLInputElement>("input")!;
    name.value = "Newer name";
    name.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await form.updateComplete;
    accept({ revision: 8 });
    await flush(el);
    expect(invoiceScreen(el)).toBe(form);
    expect(name.value).toBe("Newer name");
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await flush(el);
    expect(setOrderInvoiceChoice).toHaveBeenLastCalledWith("wo-4", {
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      revision: 8,
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Newer name",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    expect(invoiceScreen(el)).toBeNull();
  });

  it.each(["accepted", "refused"])(
    "a disconnected recipient save's %s reply leaves the reconnected draft alone",
    async (outcome) => {
      let accept!: (value: { revision: number }) => void;
      let refuse!: (error: unknown) => void;
      const setOrderInvoiceChoice = vi.fn().mockImplementation(
        () =>
          new Promise<{ revision: number }>((resolve, reject) => {
            accept = resolve;
            refuse = reject;
          }),
      );
      const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
      const { el, host } = await mountApp({
        ...fullInvoicesOn(),
        setOrderInvoiceChoice,
        getPartyBills,
      });
      const order = await openTable(el);
      await chooseInvoiceFromTableMenu(order);
      await flush(el);
      const form = invoiceScreen(el)!;
      const name = form.shadowRoot!.querySelector("wt-input[name=legalName]")!;
      emit(name, "wt-change", { value: "Retained draft" });
      await flush(el);
      emit(form, "invoice-recipient-confirm", {
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Retained draft",
          address: "1 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      await flush(el);
      el.remove();
      host.appendChild(el);
      await flush(el);
      const reads = getPartyBills.mock.calls.length;
      if (outcome === "accepted") accept({ revision: 8 });
      else refuse({ code: "invoice.recipient_invalid", field: "legalName" });
      await flush(el);
      expect(getPartyBills).toHaveBeenCalledTimes(reads);
      expect(invoiceScreen(el)).toBe(form);
      expect(form.refusal).toBe("");
      expect(
        form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
          "wt-input[name=legalName]",
        )!.value,
      ).toBe("Retained draft");
      const unload = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(true);
    },
  );

  describe("a bill saved as a full invoice goes back to a simplified one", () => {
    const recipient = {
      taxId: "12345678Z",
      legalName: "Ann Walker",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    };

    async function openFullBill(setOrderInvoiceChoice: ReturnType<typeof vi.fn>) {
      let full = true;
      setOrderInvoiceChoice.mockImplementation(async (_id: string, request: unknown) => {
        if ((request as { invoiceType: string }).invoiceType === "F2") full = false;
        return { revision: 8 };
      });
      const getPartyBills = vi.fn().mockImplementation(async () => [
        billOf({
          revision: full ? 7 : 8,
          outstanding: "80.00",
          invoiceType: full ? "F1" : "F2",
          recipient: full ? recipient : null,
        }),
      ]);
      const { el } = await mountApp({ ...fullInvoicesOn(), getPartyBills, setOrderInvoiceChoice });
      const order = await openTable(el);
      expect(
        order.bills.find((bill) => bill.workingOrderId === order.orderId)?.recipient?.legalName,
      ).toContain("Ann Walker");
      await chooseInvoiceFromTableMenu(order);
      await flush(el);
      const form = invoiceScreen(el)!;
      return { el, order, form };
    }

    it("sends a simplified invoice with no customer, once, and the bill no longer shows one", async () => {
      const setOrderInvoiceChoice = vi.fn();
      const { el, order, form } = await openFullBill(setOrderInvoiceChoice);
      const action = form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-simplified]")!;

      action.click();
      action.click();
      await flush(el);

      expect(setOrderInvoiceChoice.mock.calls).toEqual([
        [
          "wo-4",
          {
            expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
            revision: 7,
            invoiceType: "F2",
            recipient: null,
          },
        ],
      ]);
      expect(invoiceScreen(el)).toBeNull();
      expect(
        order.bills.find((bill) => bill.workingOrderId === order.orderId)?.recipient,
      ).toBeNull();
    });

    it("keeps the window open with the server's wording once a payment has been received", async () => {
      const setOrderInvoiceChoice = vi.fn();
      const { el, form } = await openFullBill(setOrderInvoiceChoice);
      setOrderInvoiceChoice.mockRejectedValueOnce({ code: "invoice.choice_locked" });

      form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-simplified]")!.click();
      await flush(el);

      const dialog = invoiceScreen(el)!;
      expect(dialog).not.toBeNull();
      expect(invoiceMessage(dialog)).toBe(codeMessage("invoice.choice_locked"));
      for (const field of dialog.shadowRoot!.querySelectorAll<HTMLElement & { error: string }>(
        "wt-input, wt-combobox, wt-address-lookup",
      ))
        expect(field.error ?? "").toBe("");
    });

    it("offers no way back on a bill that is already simplified", async () => {
      const { el } = await mountApp({
        ...fullInvoicesOn(),
        getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 7 })]),
      });
      const order = await openTable(el);
      await chooseInvoiceFromTableMenu(order);
      await flush(el);

      const form = invoiceScreen(el)!;
      expect(form).not.toBeNull();
      expect(form.shadowRoot!.querySelector("[data-invoice-simplified]")).toBeNull();
    });

    async function openSimplifiedBill(
      setOrderInvoiceChoice: ReturnType<typeof vi.fn>,
      answer: (request: { invoiceType: "F1" | "F2" }) => Promise<{ revision: number }>,
    ) {
      let invoiceType: "F1" | "F2" = "F2";
      let saved: PartyBill["recipient"] = null;
      let revision = 7;
      setOrderInvoiceChoice.mockImplementation(
        async (
          _id: string,
          request: { invoiceType: "F1" | "F2"; recipient: PartyBill["recipient"] },
        ) => {
          const answered = await answer(request);
          invoiceType = request.invoiceType;
          saved = request.recipient;
          revision = answered.revision;
          return answered;
        },
      );
      const getPartyBills = vi
        .fn()
        .mockImplementation(async () => [
          billOf({ revision, outstanding: "80.00", invoiceType, recipient: saved }),
        ]);
      const { el } = await mountApp({ ...fullInvoicesOn(), getPartyBills, setOrderInvoiceChoice });
      const order = await openTable(el);
      const open = async () => {
        await chooseInvoiceFromTableMenu(order);
        await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
        await flush(el);
        return invoiceScreen(el)!;
      };
      return { el, order, open };
    }

    it("offers the way back in a window still open after its full invoice was saved", async () => {
      let accept!: (value: { revision: number }) => void;
      const setOrderInvoiceChoice = vi.fn();
      const { el, open } = await openSimplifiedBill(
        setOrderInvoiceChoice,
        () => new Promise((resolve) => (accept = resolve)),
      );
      const form = await open();
      expect(form.shadowRoot!.querySelector("[data-invoice-simplified]")).toBeNull();
      await typeRecipient(form, annWalker);
      form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
      await flush(el);
      await typeRecipient(form, [["legalName", "Newer name"]]);

      accept({ revision: 8 });
      await flush(el);

      expect(setOrderInvoiceChoice.mock.calls[0]![1].invoiceType).toBe("F1");
      expect(invoiceScreen(el)).toBe(form);
      expect(form.shadowRoot!.querySelector("[data-invoice-simplified]")).not.toBeNull();

      form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-simplified]")!.click();
      await flush(el);
      accept({ revision: 9 });
      await flush(el);
      expect(setOrderInvoiceChoice.mock.calls[1]).toEqual([
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 8,
          invoiceType: "F2",
          recipient: null,
        },
      ]);
      expect(invoiceScreen(el)).toBeNull();
    });

    it("saves a full invoice, then goes back to a simplified one", async () => {
      const setOrderInvoiceChoice = vi.fn();
      const { el, order, open } = await openSimplifiedBill(setOrderInvoiceChoice, async () => ({
        revision: 7 + setOrderInvoiceChoice.mock.calls.length,
      }));
      const form = await open();
      await typeRecipient(form, annWalker);
      form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
      await flush(el);
      expect(setOrderInvoiceChoice.mock.calls[0]![1].invoiceType).toBe("F1");
      expect(
        order.bills.find((bill) => bill.workingOrderId === order.orderId)?.recipient?.legalName,
      ).toContain("Ann Walker");

      (await open()).shadowRoot!.querySelector<HTMLElement>("[data-invoice-simplified]")!.click();
      await flush(el);

      expect(setOrderInvoiceChoice.mock.calls[1]).toEqual([
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 8,
          invoiceType: "F2",
          recipient: null,
        },
      ]);
      expect(
        order.bills.find((bill) => bill.workingOrderId === order.orderId)?.recipient,
      ).toBeNull();
    });
  });

  it("asks where to make a bill dish before previewing a payment", async () => {
    const askOrderDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      revision: 2,
      deadEnds: [
        {
          key: "line-1",
          name: "Paella",
          quantity: "1",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const setMakeAt = vi.fn().mockResolvedValue({ revision: 3 });
    const previewBillPayment = vi
      .fn<TillApi["previewBillPayment"]>()
      .mockResolvedValue(cash("40.00", "10.00"));
    const { el } = await mountApp({ askOrderDeadEnds, setMakeAt, previewBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    emit(dialog(el)!, "bill-pay-preview", {
      choice: { kind: "contribution", amount: "40" },
      pay: { method: "cash", tendered: "50" },
    });
    await flush(el);
    expect(askOrderDeadEnds).toHaveBeenCalledWith("wo-4", undefined);
    const contributionPreviewOrders = () =>
      previewBillPayment.mock.invocationCallOrder.filter(
        (_, index) => previewBillPayment.mock.calls[index]![1].kind === "contribution",
      );
    expect(contributionPreviewOrders()).toEqual([]);
    expect(sent()).toEqual([]);
    const question = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(question).not.toBeNull();
    question
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(
        new CustomEvent("make-at", { detail: { key: "line-1", stationId: "kitchen" } }),
      );
    await (question as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(setMakeAt).toHaveBeenCalledWith(
      "wo-4",
      2,
      { "line-1": "kitchen" },
      { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
    );
    expect(contributionPreviewOrders()).toHaveLength(1);
    expect(setMakeAt.mock.invocationCallOrder[0]!).toBeLessThan(contributionPreviewOrders()[0]!);
  });
  it("accepted bill payment retires dirty entry before the following table read", async () => {
    let accepted = false;
    const dirtyAtRead: boolean[] = [];
    const { el } = await mountApp({
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview("40.00", "10.00")),
      payForItems: vi.fn(async () => {
        accepted = true;
        return {
          billId: "wo-9",
          payment: takenOf(
            { applied: "40.00", change: "10.00" },
            {
              workingOrderId: "wo-9",
              status: "settled",
              total: "40.00",
              received: "40.00",
              outstanding: "0.00",
            },
            invoiceOf("40.00"),
          ),
        };
      }),
      getTablesState: vi.fn(async () => {
        if (accepted) {
          const event = new Event("beforeunload", { cancelable: true });
          window.dispatchEvent(event);
          dirtyAtRead.push(event.defaultPrevented);
        }
        return [heldTable()];
      }),
    });
    await openTable(el);
    await openDialog(el, "items");
    await pressPayDish(el, 1);
    await takeCash(el, { tendered: "50" });
    emit(el.shadowRoot!.querySelector("till-settlement-document-dialog")!, "settlement-close");
    await expect.poll(() => dirtyAtRead.length).toBeGreaterThan(0);
    expect(dirtyAtRead).toEqual([false]);
    expect(itemsSent()).toEqual([
      {
        expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
        expectedPartyRevision: 3,
        partyId: "v1",
        picks: [{ lineId: "line-1" }],
        method: "cash",
        tendered: "50",
        applied: "40.00",
        tip: "0.00",
        submissionId: expect.any(String),
        shownInvoice: null,
      },
    ]);
  });

  it("takes the whole bill in cash on one press with one check and one take", async () => {
    const previewBillPayment = vi.fn(async () => cash("120.00", "30.00"));
    const taken = deferred<unknown>();
    const takeBillPayment = vi.fn(() => taken.promise);
    const { el } = await mountApp({
      previewBillPayment,
      takeBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await typeCash(el, "150");
    const checks = previewBillPayment.mock.calls.length;
    await press(el, "[data-pay-continue]");

    await expect.poll(() => sent().length).toBe(1);
    expect(inDialog(el, "[data-cash-pay]")).not.toBeNull();
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    taken.resolve(
      takenOf(
        { applied: "120.00", tendered: "150.00", change: "30.00" },
        { received: "120.00", outstanding: "0.00", status: "settled" },
        invoiceOf("120.00"),
      ),
    );
    await flush(el);
    expect(previewBillPayment.mock.calls.slice(checks)).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: "150",
        },
        { signal: expect.any(AbortSignal) },
      ],
    ]);
    expect(sent()).toEqual([
      {
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "150",
        applied: "120.00",
        tip: "0.00",
        submissionId: expect.any(String),
        shownInvoice: null,
      },
    ]);
  });

  it.each(["declined", "received", "two"] as const)(
    "checks the original card after replacement cash (%s)",
    async (state) => {
      const earlier = cardPaymentOf({
        id: "original",
        submissionId: "original-send",
        applied: "120.00",
        tip: "5.00",
        readerChoice: "replace",
        state: "pending",
        receivedAt: null,
        readerCheckedAt: "2026-12-16T19:14:00.000Z",
      });
      const paid = paymentOf({
        id: "cash",
        kind: "share",
        applied: "120.00",
        tendered: "150.00",
        change: "30.00",
      });
      const other = { ...earlier, id: "other", submissionId: "other-send" };
      const balance = balanceOf({
        received: "120.00",
        outstanding: "0.00",
        status: "settled",
        payments: state === "two" ? [earlier, other, paid] : [earlier, paid],
      });
      const takeBillPayment = vi
        .fn()
        .mockResolvedValue(takenOf(paid, balance, invoiceOf("120.00")));
      const answer = { ...earlier, state, readerChoice: undefined };
      const final = {
        ...balance,
        payments: [answer, paid],
        ...(state === "received"
          ? { received: "240.00", outstanding: "-120.00", overpaid: "120.00" }
          : {}),
      };
      const checkBillReaderPayment = vi
        .fn()
        .mockResolvedValue({ payment: answer, balance: final, outcome: state });
      const stream = liveReadFixture();
      const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
      const { el } = await mountApp({
        previewBillPayment: vi.fn(async () => cash("120.00", "30.00")),
        takeBillPayment,
        checkBillReaderPayment,
        getBillBalance,
        readLiveEvents: stream.read,
      });
      await openTable(el);
      await openDialog(el, "rest");
      await typeCash(el, "150");
      getBillBalance.mockResolvedValue(balance);
      await press(el, "[data-pay-continue]");
      const result = () =>
        el
          .shadowRoot!.querySelector("till-settlement-document-dialog")
          ?.shadowRoot?.querySelector("till-paid-screen");
      await expect.poll(result).toBeTruthy();
      const check = () => result()?.shadowRoot!.querySelector<HTMLElement>("[data-pay-rest]");
      if (state === "two") {
        const buttons = result()!.querySelectorAll<HTMLElement>("[data-check-pending]");
        const reply = deferred<unknown>();
        checkBillReaderPayment.mockReturnValueOnce(reply.promise);
        buttons[1]!.focus();
        buttons[1]!.click();
        await flush(el);
        expect.soft(buttons[0]).toHaveProperty("loading", false);
        expect.soft(buttons[1]).toHaveProperty("loading", true);
        const declined = { ...other, state: "declined", readerChoice: undefined };
        reply.resolve({
          payment: declined,
          balance: { ...balance, payments: [earlier, declined, paid] },
        });
        await expect.poll(check).toBeTruthy();
        await flush(el);
        expect(result()!.matches(":focus-within")).toBe(true);
        return;
      }
      expect(check()).toBeTruthy();
      expect(text(result()!)).toContain("The earlier card payment of €125.00 has no answer yet.");
      const warning = result()!.querySelector(".counted-pending")!;
      const style = getComputedStyle(warning);
      const sample = document.createElement("span");
      sample.style.color = "var(--wt-color-warning)";
      warning.append(sample);
      expect(style.color).toBe(getComputedStyle(sample).color);
      sample.style.color = "var(--wt-color-text-muted)";
      expect(getComputedStyle(warning.querySelectorAll("p")[1]!).color).toBe(
        getComputedStyle(sample).color,
      );
      sample.remove();
      if (state === "declined") {
        checkBillReaderPayment.mockResolvedValueOnce(undefined);
        check()!.click();
        await flush(el);
        expect(
          text(result()!.shadowRoot!.querySelector('[slot="footer"] [slot="message"]')),
        ).toContain(t("first_read.failed"));
        const later = "2026-12-16T19:19:00.000Z";
        getBillBalance.mockResolvedValue({
          ...balance,
          payments: [{ ...earlier, readerCheckedAt: later }, paid],
        });
        stream.event("ready");
        await expect.poll(() => text(warning)).toContain(clockTime(Date.parse(later)));
        expect(result()!.shadowRoot!.textContent).toContain(t("first_read.failed"));
        check()!.click();
        await flush(el);
        expect(checkBillReaderPayment).toHaveBeenCalledWith(
          "wo-4",
          "original-send",
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      } else {
        getBillBalance.mockResolvedValue(final);
        stream.event("ready");
        await expect
          .poll(() => text(result()!.querySelector("[data-pay-overpaid]")))
          .toContain(money("120.00"));
      }
      await expect.poll(check).toBeNull();
      expect(result()!.shadowRoot!.textContent).not.toContain(t("first_read.failed"));
      if (state === "received") {
        expect(getComputedStyle(result()!.querySelector('[role="status"]')!).textAlign).toBe(
          "center",
        );
        expect(text(result()!.querySelector('[role="status"]'))).toContain(
          "The earlier card payment of €125.00 was successful.",
        );
        expect(text(result()!.querySelector('[role="status"]'))).toContain("tip €5.00");
      }
      const dialog = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
      await flush(el);
      getBillBalance.mockClear();
      dialog.requestUpdate();
      await dialog.updateComplete;
      await flush(el);
      expect(getBillBalance).not.toHaveBeenCalled();
      expect(takeBillPayment).toHaveBeenCalledOnce();
    },
  );

  it("on a wide till, reads the table's bills once the cash is taken, while the Paid screen is still open", async () => {
    let paid = false;
    const getPartyBills = vi.fn(async () => [
      billOf(paid ? { status: "settled", outstanding: "0.00", hasPayments: true } : {}),
    ]);
    const { el } = await mountApp({
      previewBillPayment: vi.fn(async () => cash("120.00", "30.00")),
      takeBillPayment: vi.fn(async () => {
        paid = true;
        return takenOf(
          { kind: "share", applied: "120.00", tendered: "150.00", change: "30.00" },
          { received: "120.00", outstanding: "0.00", status: "settled" },
          invoiceOf("120.00"),
        );
      }),
      getPartyBills,
    });
    await pageAt(1024, 768);
    try {
      await openTable(el);
      await openDialog(el, "rest");
      await typeCash(el, "150");
      const before = getPartyBills.mock.calls.length;
      await press(el, "[data-pay-continue]");

      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull(),
      );
      await vi.waitFor(() => expect(getPartyBills.mock.calls.length).toBeGreaterThan(before));
      await flush(el);
      const settlement = el.shadowRoot!.querySelector("till-settlement-document-dialog");
      expect(settlement?.shadowRoot?.querySelector("till-paid-screen")).not.toBeNull();
      expect(tableOrder(el).bills[0]!.status).toBe("settled");
      await document.fonts.ready;
      setLocale("es");
      el.requestUpdate();
      await flush(el, 5);
      await expect.poll(() => tableOrder(el).orderPaneInset).toBeGreaterThan(0);
      await expect.poll(() => settlement!.panelInset).toBe(tableOrder(el).orderPaneInset);
    } finally {
      setLocale("en");
      await resetPage();
    }
  });

  it("on a wide till, shows the table's bill at its new amount behind the receipt Pay for items opens", async () => {
    let paid = false;
    const { el } = await mountApp({
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview("40.00", "10.00")),
      payForItems: vi.fn(async () => {
        paid = true;
        return {
          billId: "wo-9",
          payment: takenOf(
            { applied: "40.00", tendered: "50.00", change: "10.00" },
            {
              workingOrderId: "wo-9",
              status: "settled",
              total: "40.00",
              received: "40.00",
              outstanding: "0.00",
            },
            invoiceOf("40.00"),
          ),
        };
      }),
      getBillBalance: vi.fn(async () =>
        balanceOf(paid ? { total: "80.00", outstanding: "80.00" } : {}),
      ),
      getPartyBills: vi.fn(async () => [
        billOf(paid ? { total: "80.00", outstanding: "80.00" } : {}),
      ]),
    });
    await pageAt(1024, 768);
    try {
      await openTable(el);
      await openDialog(el, "items");
      await pressPayDish(el, 1);
      await takeCash(el, { tendered: "50" });

      const settlement = el.shadowRoot!.querySelector("till-settlement-document-dialog");
      expect(settlement).not.toBeNull();
      const billAmount = () =>
        tableOrder(el)
          .shadowRoot!.querySelector("[data-table-menu]")
          ?.getAttribute("sheet-heading");
      await vi.waitFor(() => expect(billAmount()).toBe(`Bill 1 · ${money("80.00")}`));
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBe(settlement);
    } finally {
      await resetPage();
    }
  });

  it("pays for chosen items, then a contribution, then an equal share, showing the balance after each", async () => {
    const contribution = paymentOf({ applied: "20.00", tendered: "25.00", change: "5.00" });
    const share = paymentOf({
      id: "pay-share",
      kind: "share",
      shareOf: 3,
      applied: "20.00",
      tendered: "20.00",
    });
    const answers = [
      takenOf(contribution, {
        total: "80.00",
        received: "20.00",
        outstanding: "60.00",
        payments: [contribution],
      }),
      takenOf(share, {
        total: "80.00",
        received: "40.00",
        outstanding: "40.00",
        payments: [contribution, share],
      }),
    ];
    // The server's side: each payment taken is what the bill and its balance read afterwards.
    let latest = balanceOf();
    const payForItems = vi.fn(async () => {
      latest = balanceOf({ total: "80.00", outstanding: "80.00" });
      return {
        billId: "wo-9",
        payment: takenOf(
          { applied: "40.00", tendered: "50.00", change: "10.00" },
          {
            workingOrderId: "wo-9",
            status: "settled",
            total: "40.00",
            received: "40.00",
            outstanding: "0.00",
          },
          invoiceOf("40.00"),
        ),
      };
    });
    const takeBillPayment = vi.fn(async () => {
      const answer = answers.shift()!;
      latest = answer.balance;
      return answer;
    });
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      const applied = ask.shareOf === 1 ? latest.outstanding : "20.00";
      return ask.method === "card"
        ? { ...cash(applied, "0.00"), charged: applied, change: null }
        : cash(applied, ask.tendered === "25" ? "5.00" : "0.00");
    });
    const getBillBalance = vi.fn(async () => latest);
    const getPartyBills = vi.fn(async () => [
      billOf({ outstanding: latest.outstanding, hasPayments: latest.received !== "0.00" }),
    ]);
    const { el } = await mountApp({
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview("40.00", "10.00")),
      payForItems,
      takeBillPayment,
      previewBillPayment,
      getBillBalance,
      getPartyBills,
    });
    await openTable(el);

    await openDialog(el, "items");
    expect(api.getBillBalance).toHaveBeenCalledWith("wo-4");
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "0.00", "120.00"));
    await pressPayDish(el, 1);
    await takeCash(el, { tendered: "50" });
    // The items are paid on a bill of their own, whose receipt shows; the table's bill is read again.
    expect(dialog(el)).toBeNull();
    const receipt = () => el.shadowRoot!.querySelector("till-settlement-document-dialog");
    emit(receipt()!, "settlement-close");
    await expect.poll(receipt).toBeNull();

    await openDialog(el, "contribution");
    await type(el, "amount", "20");
    await reviewAmount(el);
    expect(shownBalance(el)).toEqual(balanceShows("80.00", "0.00", "80.00"));
    await takeCash(el, { tendered: "25" });
    expect(paidScreen(el)?.subtitle).toBe(`Bill 1 · ${money("60.00")} left`);
    expect(dialog(el)!.balance).toMatchObject({
      total: "80.00",
      received: "20.00",
      outstanding: "60.00",
    });

    await press(el, "[data-pay-next]");
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await takeCash(el, { tendered: "20" });
    expect(paidScreen(el)!.subtitle).toBe(`Bill 1 · ${money("40.00")} left`);
    expect(dialog(el)!.balance).toMatchObject({
      total: "80.00",
      received: "40.00",
      outstanding: "40.00",
    });
    const guestOne = paidScreen(el)!.querySelector<WtShareList>("wt-share-list")!.shares[0]!;
    expect([guestOne.name, guestOne.detail, guestOne.amount, guestOne.state]).toEqual([
      "Guest 1",
      "cash · no tip",
      money("20.00"),
      "paid",
    ]);

    expect(
      vi
        .mocked(api.previewItemPayment)
        .mock.calls.filter(([, ask]) => ask.method === "cash" && ask.tendered !== "5"),
    ).toEqual(
      ["the Cash screen's read", "the press's check"].map(() => [
        "wo-4",
        { picks: [{ lineId: "line-1" }], method: "cash", tendered: "50" },
        { signal: expect.any(AbortSignal) },
      ]),
    );
    expect(itemsSent()).toEqual([
      {
        expectedEdits: [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }],
        expectedPartyRevision: 3,
        partyId: "v1",
        picks: [{ lineId: "line-1" }],
        method: "cash",
        tendered: "50",
        applied: "40.00",
        tip: "0.00",
        submissionId: expect.any(String),
        shownInvoice: null,
      },
    ]);
    expect(
      previewBillPayment.mock.calls
        .filter(
          ([, ask]) =>
            ask.method === "cash" &&
            (ask.tendered === "25" || (ask.kind === "share" && ask.tendered === "20")),
        )
        .map(([billId, ask]) => [billId, ask]),
    ).toEqual([
      ...["the Cash screen's read", "the press's check"].map(() => [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          kind: "contribution",
          amount: "20",
          method: "cash",
          tendered: "25",
        },
      ]),
      ...["the next Cash screen's read", "Continue"].map(() => [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          kind: "share",
          shareOf: 3,
          method: "cash",
          tendered: "20",
        },
      ]),
    ]);
    expect(sent()).toEqual([
      {
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        kind: "contribution",
        amount: "20",
        method: "cash",
        tendered: "25",
        applied: "20.00",
        tip: "0.00",
        submissionId: expect.any(String),
        shownInvoice: null,
      },
      {
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        kind: "share",
        shareOf: 3,
        method: "cash",
        tendered: "20",
        applied: "20.00",
        tip: "0.00",
        submissionId: expect.any(String),
        shownInvoice: null,
      },
    ]);
    expect(new Set([...itemsSent(), ...sent()].map((request) => request.submissionId)).size).toBe(
      3,
    );
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it("prints the confirmed part payer's slip before the next payment", async () => {
    const payment = paymentOf({ id: "cash-part", applied: "40.00", change: "10.00" });
    const printer = equipmentItem("slips", "Slips");
    const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
    const { el } = await mountApp({
      takeBillPayment: vi.fn().mockResolvedValue(
        takenOf(payment, {
          received: "40.00",
          outstanding: "80.00",
          payments: [payment],
        }),
      ),
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("payment_slip", printer, [printer])],
      }),
      printPaymentSlip,
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
    await takeCash(el, { tendered: "50" });
    expect(paidScreen(el)?.heading).toBe(t("paid.title"));
    expect(printPaymentSlip).not.toHaveBeenCalled();
    await press(el, "[data-print-payment-slip]");
    expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "cash-part");
    expect(paidScreen(el)!.shadowRoot!.querySelector("[data-payment-slip-queued]")).not.toBeNull();
    await press(el, "[data-pay-next]");
    await choosePayWay(el, "contribution");
    await type(el, "amount", "20");
    expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
  });

  it("takes cash with change on an equal share with tips on, offering no tip from the change and sending none", async () => {
    const previewTender = vi
      .fn<TillApi["previewBillPayment"]>()
      .mockResolvedValue(cash("40.00", "10.00"));
    const takeBillPayment = vi.fn(() => new Promise(() => {}));
    const previewBillPayment = vi.fn(
      (id: string, ask: BillPaymentAsk, options: { signal?: AbortSignal }) =>
        ask.tendered === "50" || ask.tendered === "50.00"
          ? previewTender(id, ask, options)
          : Promise.resolve(wholeCard),
    );
    const { el } = await mountApp({ previewBillPayment, takeBillPayment });
    await openTable(el);
    await openDialog(el, "share");
    await splitAmong(el, 3);
    await expect
      .poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled, { timeout: 10_000 })
      .toBe(false);
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");

    await expect.poll(() => inDialog(el, "[data-pay-confirm]"), { timeout: 10_000 }).not.toBeNull();
    expect(text(inDialog(el, "[data-pay-change] dd"))).toBe(money("10.00"));
    expect(inDialog(el, "[data-pay-tip]")).toBeNull();
    expect(sent()).toEqual([]);
    await answerOwnReceipt(el, "no");
    await press(el, "[data-pay-confirm]");

    await expect.poll(() => sent().length).toBe(1);
    expect(sent()).toEqual([
      {
        expectedEdit: { billId: "wo-4", draftId: null, draftRevision: null, editorVersion: 0 },
        kind: "share",
        shareOf: 3,
        method: "cash",
        tendered: "50",
        applied: "40.00",
        tip: "0.00",
        submissionId: expect.any(String),
        shownInvoice: null,
      },
    ]);
    expect(previewTender.mock.calls.map(([, ask]) => ask)).not.toContainEqual(
      expect.objectContaining({ addedTip: expect.anything() }),
    );
  }, 60_000);

  it("shows a hand-keyed card's tip and charge before it is taken, and records it as a hand-keyed card", async () => {
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      const tipped = ask.method === "card" && ask.addedTip !== undefined;
      return {
        kind: "allocated",
        applied: "40.00",
        tip: tipped ? "10.00" : "0.00",
        change: null,
        charged: tipped ? "50.00" : "40.00",
      };
    });
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { method: "card", applied: "40.00", tip: "10.00", tendered: null, change: null },
          { received: "40.00", outstanding: "80.00" },
        ),
      );
    const { el } = await mountApp({ previewBillPayment, takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await type(el, "cardTip", "10");
    await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
    await choosePayMethod(el, "manual");
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);

    expect(takeBillPayment).not.toHaveBeenCalled();
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("50.00"));
    expect(text(inDialog(el, '[slot="breakdown"]'))).toBe(
      t("bill_pay.quiet_breakdown")
        .replace("{amount}", money("40.00"))
        .replace("{tip}", money("10.00")),
    );
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    await press(el, "[data-pay-continue]");
    await expect.poll(() => sent().length).toBe(1);

    expect(previewBillPayment).toHaveBeenCalledWith(
      "wo-4",
      {
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        kind: "contribution",
        amount: "40",
        method: "card",
        addedTip: "10",
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(sent()[0]).toEqual({
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      kind: "contribution",
      amount: "40",
      method: "card",
      addedTip: "10",
      applied: "40.00",
      tip: "10.00",
      entry: "manual",
      externalProvider: "other",
      submissionId: expect.any(String),
      shownInvoice: null,
    });
  });
});

describe("A803 invoice entry: the ⋮ and the payment step open one Full invoice editor", () => {
  const recipient = {
    taxId: "12345678Z",
    legalName: "Ann Walker",
    address: "1 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };

  /** Opens the table, taps the Full invoice `selector` names, confirms a recipient, and answers
   * what was sent. */
  async function chooseFrom(from: "menu" | "pay"): Promise<unknown[][]> {
    const getPartyBills = vi.fn().mockResolvedValue([billOf({ revision: 7 })]);
    const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 8 });
    const { el } = await mountApp({ ...fullInvoicesOn(), getPartyBills, setOrderInvoiceChoice });
    const order = await openTable(el);

    if (from === "menu") await chooseInvoiceFromTableMenu(order);
    else {
      await openDialog(el, "rest");
      await openPayInvoice(el);
    }
    await flush(el);
    const dialog = invoiceScreen(el);
    expect(dialog).not.toBeNull();
    emit(dialog!, "invoice-recipient-confirm", { invoiceType: "F1", recipient });
    await flush(el);
    cleanupWidgets();
    return setOrderInvoiceChoice.mock.calls;
  }

  it("the ⋮'s Full invoice and the payment step's write the same bill at the same revision", async () => {
    const fromMenu = await chooseFrom("menu");
    const fromPayStep = await chooseFrom("pay");

    expect(fromMenu).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 7,
          invoiceType: "F1",
          recipient,
        },
      ],
    ]);
    expect(fromPayStep).toEqual(fromMenu);
  });

  async function paidReceipt(over: Record<string, unknown> = {}) {
    const paid = billOf({
      revision: 7,
      status: "settled",
      outstanding: "0.00",
      receiptAvailable: true,
      invoiceNumber: "T-0007",
    });
    const getPartyBills = vi.fn().mockResolvedValue([paid]);
    const getBillBalance = vi
      .fn()
      .mockResolvedValue(
        balanceOf({ status: "settled", outstanding: "0.00", saleId: "receipt-1" }),
      );
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getPartyBills,
      getBillBalance,
      setOrderInvoiceChoice: vi.fn(),
      getTransactionReceipt: vi.fn(async (id: string) => ({
        ...invoiceOf("120.00"),
        invoiceType: id === "receipt-1" ? "F2" : "F1",
        invoiceNumber: id === "receipt-1" ? "T-0007" : "FF-0012",
      })),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      getReceiptEmailDeliveries: vi.fn().mockResolvedValue(null),
      getRefundableTenders: vi.fn().mockResolvedValue([]),
      previewFullInvoice: vi.fn().mockResolvedValue({
        number: "T-0007",
        total: "120.00",
        lines: [],
        operationDay: "2026-10-15",
      }),
      makeFullInvoice: vi.fn().mockResolvedValue(made(attempt({}))),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
        printers: [],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      }),
      ...over,
    });
    const order = await openTable(el);
    const ticket = () => el.shadowRoot!.querySelector("till-ticket-view");
    return { el, order, ticket, getPartyBills, paid };
  }

  it.each([
    { ...till, fullInvoices: true },
    { ...orderTakingTill, fullInvoices: false },
  ])("keeps the paid receipt action off without both capabilities %o", async (configuration) => {
    const { order } = await paidReceipt({ getTill: vi.fn().mockResolvedValue(configuration) });
    expect(order.shadowRoot!.querySelector("[data-bill-receipt]")).not.toBeNull();
    expect(order.shadowRoot!.querySelector("[data-choose-bill-invoice]")).toBeNull();
  });

  const twoPaid = () =>
    ["wo-4", "wo-5"].map((workingOrderId, i) =>
      billOf({
        workingOrderId,
        billNumber: i + 1,
        status: "settled",
        receiptAvailable: true,
        outstanding: "0.00",
      }),
    );

  it.each([true, false])(
    "Back from a paid receipt restores the selected bill, small screen %s",
    async (smallScreen) => {
      const bills = twoPaid();
      const getPartyBills = vi.fn().mockResolvedValue(bills);
      const { el, order, ticket } = await paidReceipt({
        smallScreen,
        getPartyBills,
        getBillBalance: vi.fn(async (workingOrderId: string) =>
          balanceOf({ workingOrderId, status: "settled", saleId: "sale-" + workingOrderId }),
        ),
      });
      const id = order.orderId === "wo-4" ? "wo-5" : "wo-4";
      emit(order, "switch-bill", { workingOrderId: id });
      await expect.poll(() => tableOrder(el).orderId).toBe(id);
      await flush(el);
      const address = location.pathname;
      await chooseInvoiceFromTableMenu(tableOrder(el));
      await expect.poll(() => ticket()?.saleId).toBe("sale-" + id);
      getPartyBills.mockResolvedValue(
        bills.map((b) => (b.workingOrderId === id ? { ...b, latestCustomer: "Guest" } : b)),
      );
      emit(ticket()!, "back-to-find-bill");
      await expect.poll(() => ticket()).toBeNull();
      await expect.poll(() => location.pathname).toBe(address);
      await expect.poll(() => tableOrder(el)?.orderId).toBe(id);
      await expect
        .poll(() => tableOrder(el).bills.find((b) => b.workingOrderId === id)?.latestCustomer)
        .toBe("Guest");
    },
  );

  it("a fresh load of a paid receipt’s bill address still returns to Tables", async () => {
    const previous = location.href;
    history.replaceState(null, "", "/app/tabs/floor/table/t4/bill/wo-4");
    onTestFinished(() => history.replaceState(null, "", previous));
    const getPartyBills = vi.fn().mockResolvedValue(twoPaid());
    const { el } = await mountApp({ ...fullInvoicesOn(), getPartyBills });
    await flush(el);
    emit(lock(el), "logged-in", {
      personId: "p1",
      displayName: "Ana",
      permissions: ["payment.take"],
    });
    await expect.poll(() => getPartyBills.mock.calls.length).toBeGreaterThan(0);
    await expect.poll(() => location.pathname).toBe("/app/tabs/floor");
    expect(tableOrder(el)).toBeNull();
  });

  it.each([true, false])(
    "Back then Forward from a paid receipt keeps the bill, phone %s",
    async (smallScreen) => {
      const { el, order, ticket } = await paidReceipt({ smallScreen });
      const address = location.pathname;
      await chooseInvoiceFromTableMenu(order);
      await expect.poll(() => ticket()?.saleId).toBe("receipt-1");
      await expect.poll(() => location.pathname).toContain("/document/open");
      await pressBack(el);
      await expect.poll(() => ticket()).toBeNull();
      expect(location.pathname).toBe(address);
      await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-4");
      await pressForward(el);
      await expect.poll(() => location.pathname).toBe(address);
      expect(ticket()).toBeNull();
      expect(tableOrder(el)?.orderId).toBe("wo-4");
    },
  );

  it.each([true, false])(
    "signing out on a paid receipt clears the table address, phone %s",
    async (smallScreen) => {
      const { el, order } = await paidReceipt({ smallScreen });
      await chooseInvoiceFromTableMenu(order);
      await expect.poll(() => location.pathname).toContain("/document/open");
      await pressBack(el, () => emit(shell(el), "logout"));
      await expect.poll(() => lock(el)).toBeTruthy();
      await expect.poll(() => location.pathname).not.toContain("/table/");
      expect(location.pathname).not.toContain("/bill/");
    },
  );

  it.each([
    [false, false],
    [false, true],
    [true, true],
  ])(
    "keeps a bill paid if the paid receipt refresh fails, replaced elsewhere %s phone %s",
    async (elsewhere, smallScreen) => {
      const { el, order, ticket, getPartyBills, paid } = await paidReceipt({ smallScreen });
      if (elsewhere)
        vi.mocked(api.getBillBalance).mockResolvedValue(
          balanceOf({ saleId: "old", reissued: true }),
        );
      getPartyBills.mockClear().mockRejectedValue(new Error("offline"));
      await chooseInvoiceFromTableMenu(order);
      if (!elsewhere) {
        await expect.poll(() => ticket()?.saleId).toBe("receipt-1");
        emit(ticket()!, "back-to-find-bill");
      }
      await expect.poll(() => getPartyBills.mock.calls.length).toBeGreaterThan(0);
      await flush(el);
      if (elsewhere) expect(appText(el)).toContain("This receipt is no longer available.");
      await expect.poll(() => tableOrder(el)?.bills).toEqual([paid]);
      expect(tableOrder(el).shadowRoot!.querySelector("[data-pay-sheet]")).toBeNull();
    },
  );

  it("keeps the paid receipt return when a customer correction reopens its full invoice", async () => {
    const { el, order, ticket } = await paidReceipt();
    await chooseInvoiceFromTableMenu(order);
    await expect.poll(() => ticket()?.saleId).toBe("receipt-1");
    emit(ticket()!, "full-invoice-show", { saleId: "invoice-9" });
    await expect.poll(() => ticket()?.saleId).toBe("invoice-9");
    emit(ticket()!, "customer-change-open", { saleId: "invoice-9", view: changeView() });
    await flush(el);
    const change = el.shadowRoot!.querySelector("till-customer-change-screen")!;
    emit(change, "customer-change-done", {
      kind: "details",
      corrective: { number: "R/1", customer: "Guest", sent: null },
    });
    await expect.poll(() => vi.mocked(api.getTransactionReceipt).mock.calls.length).toBe(3);
    await flush(el);
    expect(ticket()!.backKey).toBe("action.back");
    emit(ticket()!, "back-to-find-bill");
    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-4");
  });

  it("drops a late paid receipt after staff select a different bill", async () => {
    const read = deferred<BillBalance>();
    const { el, order } = await paidReceipt({
      getPartyBills: vi.fn().mockResolvedValue(twoPaid()),
      getBillBalance: vi.fn(() => read.promise),
    });
    const id = order.orderId === "wo-4" ? "wo-5" : "wo-4";
    await chooseInvoiceFromTableMenu(order);
    expect(api.getBillBalance).toHaveBeenCalledOnce();
    emit(order, "switch-bill", { workingOrderId: id });
    await expect.poll(() => tableOrder(el).orderId).toBe(id);
    read.resolve(balanceOf({ saleId: "old-sale" }));
    await flush(el);
    expect(api.getTransactionReceipt).not.toHaveBeenCalled();
  });

  it("reports a failed paid receipt read on the order", async () => {
    const { el, order } = await paidReceipt({
      getBillBalance: vi.fn().mockRejectedValue(new Error("offline")),
    });
    await chooseInvoiceFromTableMenu(order);
    await expect.poll(() => appText(el)).toContain(t("find_bill.invoice_load_failed"));
  });

  it.each([{ saleId: "old", reissued: true as const }, {}])(
    "refreshes a paid receipt without opening a stale sale %o",
    async (over) => {
      const read = deferred<BillBalance>();
      const { el, order, getPartyBills, paid } = await paidReceipt({
        getBillBalance: vi.fn(() => read.promise),
      });
      await chooseInvoiceFromTableMenu(order);
      expect(api.getBillBalance).toHaveBeenCalledOnce();
      getPartyBills.mockResolvedValue([{ ...paid, latestCustomer: "Guest" }]);
      read.resolve(balanceOf(over));
      await expect.poll(() => tableOrder(el).bills[0]?.latestCustomer).toBe("Guest");
      expect(appText(el)).toContain("This receipt is no longer available.");
      expect(api.getTransactionReceipt).not.toHaveBeenCalled();
    },
  );

  it("replaces a paid receipt without editing the paid order", async () => {
    const { el, order, ticket, getPartyBills, paid } = await paidReceipt();
    vi.mocked(api.getRefundableTenders).mockResolvedValue([
      {
        tenderId: "11111111-1111-4111-8111-111111111111",
        method: "cash",
        last4: null,
        appliedRemaining: "120.00",
        tipRemaining: "0.00",
        pendingRefundId: null,
        manual: false,
      },
    ]);
    expect(order.shadowRoot!.querySelector("[data-table-menu] [data-bill-receipt]")).not.toBeNull();
    expect(api.getBillBalance).not.toHaveBeenCalled();
    expect(order.shadowRoot!.querySelector("[data-choose-bill-invoice]")).not.toBeNull();
    await chooseInvoiceFromTableMenu(order);
    await expect.poll(() => ticket()?.saleId).toBe("receipt-1");
    await expect.poll(() => vi.mocked(api.getRefundableTenders).mock.calls.length).toBe(1);
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")).toBeNull();
    expect(api.previewFullInvoice).toHaveBeenCalledWith("receipt-1");
    expect(invoiceScreen(el)).toBeNull();
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
    expect(api.getInvoiceDeliveryOptions).not.toHaveBeenCalled();
    const make = () =>
      ticket()
        ?.shadowRoot!.querySelector("till-receipt-full-invoice")
        ?.shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-make]");
    await expect.poll(make).toBeTruthy();
    make()!.click();
    await flush(el);
    expect(api.getInvoiceDeliveryOptions).toHaveBeenCalledWith("wo-4", expect.anything());
    const form = invoiceScreen(el)!;
    await fillCustomer(form, SPANISH_CUSTOMER);
    getPartyBills.mockResolvedValue([{ ...paid, latestCustomer: "Example Guest" }]);
    await useFullInvoice(el, form);
    await expect.poll(() => ticket()?.saleId).toBe("invoice-9");
    emit(ticket()!, "back-to-find-bill");
    await expect.poll(() => ticket()).toBeNull();
    await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-4");
    await expect
      .poll(() => tableOrder(el).shadowRoot!.querySelector("[data-choose-bill-invoice]"))
      .toBeNull();
  });
});

describe("A803 LOOK F2: the foot of a bill that is not open", () => {
  it("shows a presented bill's amount on Pay from the bills read, not the sum of the dishes its lines read answers", async () => {
    // The lines read answers bill120's dishes, which sum to 120.00.
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf({ status: "placed", total: "7.80", outstanding: "7.80" })]),
    });
    const order = await openTable(el);
    await showBillFooter(order);

    expect(api.getTabLines).toHaveBeenCalledWith("wo-4");
    expect(text(order.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount"))).toBe(
      money("7.80"),
    );
  });

  it("offers no Pay on a paid bill whose lines cannot be read", async () => {
    const getTabLines = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf({ status: "settled", total: "7.80", outstanding: "0.00" })]),
      getTabLines,
    });
    const order = await openTable(el);
    await showBillFooter(order);

    expect(getTabLines).toHaveBeenCalledWith("wo-4");
    expect(order.shadowRoot!.querySelector("[data-pay-sheet]")).toBeNull();
  });
});

describe("Pay on the table's order screen needs Take payments", () => {
  it.each([
    [["payment.take"], true, "standalone"],
    [[], false, "standalone"],
    [["payment.take"], true, "embedded"],
    [[], false, "embedded"],
  ] as const)("with permissions %j, offers Pay: %s, %s", async (permissions, offered, layout) => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf({ status: "placed", total: "7.80", outstanding: "7.80" })]),
      ...(layout === "embedded"
        ? {
            getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
            getDeviceIdentity: vi
              .fn()
              .mockResolvedValue({ deviceId: "h1", name: "Handheld", formFactor: "pos" }),
            smallScreen: true,
          }
        : {}),
    });
    const order = await openTable(el, [...permissions]);
    expect(order.embedded).toBe(layout === "embedded");
    await showBillFooter(order);

    expect(order.shadowRoot!.querySelector("[data-pay-sheet]") !== null).toBe(offered);
  });
});

describe("A803 LOOK F7: focus goes back to what opened Full invoice", () => {
  const recipient = {
    taxId: "12345678Z",
    legalName: "Ann Walker",
    address: "1 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };
  const MENU = "[data-table-menu]";

  /** Focus is on `host` or inside it: `host` is on the chain of focused elements that runs
   * through every shadow root. */
  function focusedOn(host: Element): boolean {
    for (let at = document.activeElement; at !== null; at = at.shadowRoot?.activeElement ?? null)
      if (at === host) return true;
    return false;
  }

  /** Opens the table and taps Full invoice from the ⋮ or the pay area, as a waiter would. The
   * delivery read answers a task later, as over a network, so the screen is busy meanwhile. */
  async function openFrom(from: "menu" | "pay") {
    const getPartyBills = vi.fn().mockResolvedValue([billOf({ revision: 7 })]);
    const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 8 });
    const getInvoiceDeliveryOptions = vi.fn(
      () => new Promise((resolve) => setTimeout(() => resolve({ printers: [] }), 50)),
    );
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getPartyBills,
      setOrderInvoiceChoice,
      getInvoiceDeliveryOptions,
    });
    const order = await openTable(el);
    await showBillFooter(order);
    if (from === "menu") await chooseInvoiceFromTableMenu(order);
    else {
      await openDialog(el, "rest");
      await openPayInvoice(el);
    }
    await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
    await flush(el);
    const dialog = invoiceScreen(el)!;
    expect(dialog).not.toBeNull();
    expect(focusedOn(dialog)).toBe(true);
    return { el, order, dialog, setOrderInvoiceChoice };
  }

  async function save(el: TillApp, dialog: Element): Promise<void> {
    emit(dialog, "invoice-recipient-confirm", { invoiceType: "F1", recipient });
    await flush(el);
  }

  async function back(el: TillApp, dialog: Element): Promise<void> {
    await userEvent.click(invoiceBack(dialog));
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    await flush(el);
  }

  it.each([
    ["saving", save],
    ["Back", back],
  ] as const)("after %s from the ⋮, focus is on the ⋮", async (_, close) => {
    const { el, order, dialog } = await openFrom("menu");

    await close(el, dialog);

    expect(invoiceScreen(el)).toBeNull();
    expect(focusedOn(order.shadowRoot!.querySelector(MENU)!)).toBe(true);
  });

  it.each([
    ["saving", save],
    ["Back", back],
  ] as const)("after %s from Pay, focus is on its invoice choice", async (_, close) => {
    const { el, dialog } = await openFrom("pay");

    await close(el, dialog);

    expect(invoiceScreen(el)).toBeNull();
    await expect.poll(() => focusedOn(payInvoiceLine(el)!)).toBe(true);
  });
});

describe("till-app: a device that does not take cash", () => {
  it.each([
    [["print-receipt"], ["manual"]],
    [
      ["print-receipt", "take-cash"],
      ["cash", "manual"],
    ],
  ] as [CapabilityFlag[], string[]][])(
    "with the capabilities %j, offers the bill payment dialog %j",
    async (capabilities, methods) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, capabilities }),
      });
      await openTable(el);
      await openDialog(el, "contribution");

      await type(el, "amount", "40");
      await reviewAmount(el);
      const offered = ["card", "cash", "manual"].filter(
        (method) => inDialog(el, `[data-quiet-pay-${method}]`) !== null,
      );
      expect(offered).toEqual(methods);
      expect(text(inDialog(el, ".cash-at-till"))).toBe(
        methods.includes("cash") ? "" : t("tender.cash_at_till"),
      );
    },
  );
});

describe("till-app: a bill payment's refusals and retries", () => {
  it("an unanswered preview lets the Cash screen's button be pressed again once it reaches its time limit", async () => {
    let previews = 0;
    // The press's check, after the Cash screen's read, answers only its abort; with no signal it
    // never answers.
    const previewTender = vi.fn(
      (_billId: string, _ask: BillPaymentAsk, options?: { signal?: AbortSignal }) =>
        new Promise<AllocationPreview>((resolve, reject) => {
          if (previews++ === 1) {
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
            return;
          }
          resolve(cash("40.00", "10.00"));
        }),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const previewBillPayment = vi.fn(
      (id: string, ask: BillPaymentAsk, options: { signal?: AbortSignal }) =>
        ask.tendered === "50" || ask.tendered === "50.00"
          ? previewTender(id, ask, options)
          : Promise.resolve({ ...cash("40.00", "0.00"), charged: "40.00", change: null }),
    );
    const { el } = await mountApp({ previewBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40.00");
    await type(el, "tendered", "50.00");
    await press(el, "[data-pay-continue]");

    await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1_000);
    await flush(el, 4);
    expect(dialog(el)!.busy).toBe(true);

    await vi.advanceTimersByTimeAsync(1_000);
    await flush(el, 4);
    expect(dialog(el)!.busy).toBe(false);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("server.internal"));
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();

    await press(el, "[data-pay-continue]");
    await flush(el);
    expect(previewTender).toHaveBeenCalledTimes(3);
    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
  });

  it.each([
    ["open", false],
    ["placed", false],
    ["open", true],
    ["placed", true],
  ] as const)(
    "A773 reopens the original %s whole payment in Find a bill after a settled=%s read",
    async (status, settled) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(invoiceOf("120.00"));
      const selected = {
        ...billRow({
          workingOrderId: "wo-4",
          partyId: "v1",
          total: "120.00",
          stillOwed: settled ? "0.00" : "30.00",
          state: settled ? "paid-not-handed-over" : "unpaid",
          orderStatus: settled ? "settled" : "placed",
          collectionStatus: settled ? null : "waiting_for_payment",
          invoiceNumber: "NEW/99",
        }),
        edit: {
          billId: "wo-4",
          editorVersion: 9,
          editorId: null,
          editorName: null,
          draftId: null,
          draftRevision: null,
        },
      };
      const { el } = await mountApp({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([billOf({ status, receiptAvailable: status === "placed" })]),
        getTill: vi.fn().mockResolvedValue({ ...till }),
        listZoneOffers: vi.fn().mockResolvedValue({
          ...offers,
          context: { ...offers.context },
        }),
        listDefaultZoneOffers: vi.fn().mockResolvedValue({
          ...offers,
          context: { ...offers.context },
        }),
        getTablesState: vi.fn().mockResolvedValue([{ ...heldTable(), zonePolicy: {} }]),
        ...(status === "open" ? { recordSale: send } : { collectOrder: send }),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage([selected])),
        getFindBill: vi.fn().mockResolvedValue(selected),
      });
      const order = await openTable(el);
      emit(order, "pay-tab", { method: "cash", amount: "150.00" });
      await flush(el);
      expect(send).toHaveBeenCalledOnce();
      const original = structuredClone(send.mock.calls[0]);
      emit(shell(el), "find-bill");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: selected,
      });
      await flush(el);
      const recovery = el.shadowRoot!.querySelector<TillFindBillDialog>("till-find-bill-dialog");
      expect(recovery).not.toBeNull();
      expect(recovery!.unconfirmed).toBe(true);
      expect(recovery!.error).toBe("sale.unconfirmed");
      expect(recovery!.bill!.stillOwed).toBe("120.00");
      emit(recovery!, "find-bill-open-pay", { workingOrderId: "wo-4" });
      await flush(el);
      const locked = el.shadowRoot!.querySelector("till-presented-pay-dialog")!;
      expect((locked.confirmation as { tender?: unknown } | undefined)?.tender).toEqual({
        method: "cash",
        amount: "150.00",
      });
      expect(send).toHaveBeenCalledOnce();
      emit(locked, "presented-pay-resend");
      await flush(el);
      expect(send.mock.calls).toEqual([original, original]);
      expect(status === "open" ? api.collectOrder : api.recordSale).not.toHaveBeenCalled();
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        )!.originalReceiptAvailable,
      ).toBe(status === "open");
    },
  );
  it.each([false, true])(
    "A773 table Pay replays Find collection after partial=%s refresh",
    async (partial) => {
      const send = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const selected = {
        ...billRow({
          workingOrderId: "wo-4",
          partyId: "v1",
          total: "120.00",
          stillOwed: "120.00",
          collectionStatus: "waiting_for_payment",
          invoiceNumber: "OLD/7",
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
      const bills = vi
        .fn()
        .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]);
      const { el } = await mountApp({
        getPartyBills: bills,
        takeBillPayment: send,
        previewBillPayment: vi.fn().mockResolvedValue(keyedCard("120.00")),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage([selected])),
        getFindBill: vi.fn().mockResolvedValue(selected),
        getTill: vi.fn().mockResolvedValue({ ...till }),
        listZoneOffers: vi.fn().mockResolvedValue({
          ...offers,
          context: { ...offers.context },
        }),
        listDefaultZoneOffers: vi.fn().mockResolvedValue({
          ...offers,
          context: { ...offers.context },
        }),
        getTablesState: vi.fn().mockResolvedValue([{ ...heldTable(), zonePolicy: {} }]),
      });
      await openTable(el);
      emit(shell(el), "find-bill");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: selected,
      });
      await flush(el);
      const recovery = el.shadowRoot!.querySelector<TillFindBillDialog>("till-find-bill-dialog")!;
      const pay = await openSharedFoundPay(recovery);
      await type(el, "externalRef", "original");
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      await takeBillPaymentFromDialog(el);
      await expect.poll(() => pay.confirmationLocked, { timeout: 10000 }).toBe(true);
      const original = structuredClone(sent()[0]);
      expect(original).toMatchObject({
        method: "card",
        entry: "manual",
        applied: "120.00",
        tip: "0.00",
        externalRef: "original",
        submissionId: expect.any(String),
        expectedEdit: { billId: "wo-4", editorVersion: 7, draftId: null, draftRevision: null },
        shownInvoice: null,
      });
      await press(el, "[data-pay-back]");
      await expect.poll(() => dialog(el)).toBeNull();
      bills.mockResolvedValue([
        billOf({ status: "open", hasPayments: partial, outstanding: "30.00" }),
      ]);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "40.00" });
      await flush(el);
      expect(send).toHaveBeenCalledTimes(3);
      send.mockResolvedValue(
        takenOf(
          { method: "card", entry: "manual", applied: "120.00", tendered: null, change: null },
          { status: "settled", outstanding: "0.00", received: "120.00" },
          invoiceOf("120.00"),
        ),
      );
      await openDialog(el, "rest");
      expect(dialog(el)!.confirmationLocked).toBe(true);
      await press(el, "[data-pay-confirm]");
      expect(send.mock.calls.map((call) => call.slice(0, 2))).toEqual(
        Array(4).fill(["wo-4", original]),
      );
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        )!.originalReceiptAvailable,
      ).toBe(false);
    },
  );

  it("A773 an unknown whole payment blocks a second partial payment", async () => {
    const send = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ recordSale: send });
    const order = await openTable(el);
    emit(order, "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    const reads = vi.mocked(api.getBillBalance).mock.calls.length;
    emit(order, "bill-pay", { way: "contribution", lines: [], amount: "30.00" });
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(api.getBillBalance).toHaveBeenCalledTimes(reads);
    expect(api.previewBillPayment).not.toHaveBeenCalled();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
    expect(appText(el)).toContain(t("sale.unconfirmed"));
  });

  it.each(["pay-tab", "Find a bill's Pay"])(
    "A773 an unknown partial payment blocks a second whole payment through %s",
    async (event) => {
      const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({ takeBillPayment });
      await openTable(el);
      await openDialog(el, "contribution");
      await type(el, "amount", "40");
      await takeCash(el, { tendered: "50" });
      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
        .toBe(t("bill_pay.unconfirmed"));
      const original = structuredClone(sent());
      if (event === "pay-tab") emit(tableOrder(el), event, { method: "cash", amount: "120.00" });
      else {
        emit(shell(el), "find-bill");
        await flush(el);
        await discardUnsavedLeave(el);
        await flush(el);
        await openHeldPayment(el, api);
      }
      await flush(el);
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(sent()).toEqual(original);
      expect(dialog(el)!.confirmationLocked).toBe(true);
    },
  );

  it.each(["open", "placed"] as const)(
    "A773 an unanswered %s whole payment survives an operator change",
    async (status) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(invoiceOf("120.00"));
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status })]),
        ...(status === "open" ? { recordSale: send } : { collectOrder: send }),
      });
      const order = await openTable(el);
      emit(order, "pay-tab", {
        method: "card",
        amount: "120.00",
        externalRef: "original",
      });
      await flush(el);
      const original = structuredClone(send.mock.calls[0]);
      expect(send).toHaveBeenCalledOnce();
      emit(shell(el), "logout");
      await flush(el);
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
      if (question?.open) await discardUnsavedLeave(el);
      emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
      await flush(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "150.00" });
      await flush(el);
      expect(send.mock.calls).toEqual([original, original]);
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).not.toBeNull();
    },
  );

  it("A773 an unanswered partial payment remains the only request across operator changes", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const recordSale = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment, recordSale });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const original = structuredClone(sent()[0]);
    const signIn = async (personId: string, displayName: string) => {
      emit(shell(el), "logout");
      await flush(el);
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
      if (question?.open) await discardUnsavedLeave(el);
      emit(lock(el), "logged-in", { personId, displayName, permissions: [] });
      await flush(el);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
    };
    await signIn("p2", "Luis");
    emit(tableOrder(el), "pay-tab", { method: "cash", amount: "140.00" });
    await flush(el);
    expect(recordSale).not.toHaveBeenCalled();
    const before = structuredClone(sent());
    await signIn("p1", "Ana");
    emit(tableOrder(el), "bill-pay", { way: "contribution", lines: [], amount: "90.00" });
    await flush(el);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    await press(el, "[data-pay-confirm]");
    expect(sent().length).toBeGreaterThan(before.length);
    for (const request of sent().slice(before.length)) expect(request).toEqual(original);
    expect(recordSale).not.toHaveBeenCalled();
  });

  it("allows a new confirmed allocation after replaying an unknown payment is refused", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const original = structuredClone(sent()[0]);
    const before = sent().length;
    takeBillPayment.mockRejectedValueOnce({
      code: "bill.allocation_changed",
      status: 409,
      preview: cash("30.00", "20.00"),
    });
    await press(el, "[data-pay-confirm]");
    expect(sent()).toHaveLength(before + 1);
    expect(sent().at(-1)).toEqual(original);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("30.00"));
    expect(text(inDialog(el, "[data-cash-change]"))).toContain(money("20.00"));
    vi.mocked(api.previewBillPayment).mockResolvedValue(cash("30.00", "20.00"));
    takeBillPayment.mockResolvedValueOnce(takenOf({ applied: "30.00", change: "20.00" }, {}));
    await takeBillPaymentFromDialog(el);
    expect(sent().at(-1)).toMatchObject({ applied: "30.00", tip: "0.00" });
    expect(sent().at(-1)!.submissionId).not.toBe(original!.submissionId);
  });

  it.each(["open", "placed"] as const)(
    "releases a %s bill's unknown whole-payment request after its authenticated editing refusal",
    async (status) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValueOnce({ code: "draft.out_of_date", status: 409 })
        .mockResolvedValueOnce(invoiceOf("120.00"));
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status })]),
        ...(status === "open" ? { recordSale: send } : { collectOrder: send }),
      });
      const order = await openTable(el);
      emit(order, "pay-tab", { method: "cash", amount: "120.00" });
      await flush(el);
      const original = structuredClone(send.mock.calls[0]);
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "130.00" });
      await flush(el);
      expect(send.mock.calls[1]).toEqual(original);
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "140.00" });
      await flush(el);
      expect(send.mock.calls[2]![1]).toEqual({
        method: "cash",
        amount: "140.00",
      });
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).not.toBeNull();
    },
  );

  it("keeps the original confirmation visible when Edit is pressed on an unknown payment", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));

    expect(inDialog(el, "[data-pay-back]")!.shadowRoot!.querySelector("button")!.disabled).toBe(
      true,
    );
    await press(el, "[data-pay-back]");
    emit(dialog(el)!, "bill-pay-edit");
    await flush(el);

    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
    expect(
      vi.mocked(api.previewBillPayment).mock.calls.filter(([, ask]) => ask.tendered === "50"),
    ).toHaveLength(2);
    takeBillPayment.mockResolvedValueOnce(takenOf({}, {}));
    await press(el, "[data-pay-confirm]");
    expect(sent().at(-1)).toEqual(sent()[0]);
  });

  it("retains one bill's unknown request while another bill's payment is answered", async () => {
    const takeBillPayment = vi.fn().mockImplementation(async (billId: string) => {
      if (billId === "wo-4") throw new TypeError("Failed to fetch");
      return takenOf({}, { workingOrderId: billId });
    });
    const { el } = await mountApp({
      takeBillPayment,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-check", billNumber: 2 })]),
    });
    await openTable(el);
    const contribute = async () => {
      await openDialog(el, "contribution");
      await type(el, "amount", "40");
      await takeCash(el, { tendered: "50" });
    };
    await contribute();
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const original = structuredClone(sent()[0]);
    await closeBillPay(el);
    emit(tableOrder(el), "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    await contribute();
    expect(sent().at(-1)).toMatchObject({ expectedEdit: { billId: "wo-check" } });
    expect(sent().at(-1)!.submissionId).not.toBe(original!.submissionId);
    await closeBillPay(el);
    emit(tableOrder(el), "take-payment", { workingOrderId: "wo-4" });
    await flush(el);
    takeBillPayment.mockResolvedValueOnce(takenOf({}, {}));
    await openDialog(el, "contribution");
    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    expect(text(inDialog(el, "[data-pay-applied] dd"))).toBe(money("40.00"));
    await press(el, "[data-pay-confirm]");

    expect(sent().at(-1)).toEqual(original);
  });

  it("pays a takeaway table bill in full as takeaway (A1522)", async () => {
    const recordSale = vi.fn().mockResolvedValue(invoiceOf("120.00"));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ dining: "takeaway" })]),
      recordSale,
    });
    const order = await openTable(el);
    emit(order, "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    expect(recordSale.mock.calls[0]![8]).toBe("takeaway");
  });

  it("uses eat-in for an unlisted table bill even when room baskets start takeaway", async () => {
    const recordSale = vi.fn().mockResolvedValue(invoiceOf("120.00"));
    const takeawayZone = {
      ...offers,
      context: { ...offers.context, dining: { policy: "takeaway", startsAs: "takeaway" } },
    };
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const { el } = await mountApp({
      getPartyBills,
      listDefaultZoneOffers: vi.fn().mockResolvedValue(takeawayZone),
      listZoneOffers: vi.fn().mockResolvedValue(takeawayZone),
      recordSale,
    });
    const order = await openTable(el);
    getPartyBills.mockResolvedValue([]);
    (el as unknown as { partyBills: unknown[] }).partyBills = [];
    emit(order, "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    expect(recordSale.mock.calls[0]![8]).toBe("eat_in");
  });

  it.each(["open", "placed"] as const)(
    "retains the original full-payment body for a %s bill after an unknown answer and ownership refresh",
    async (status) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValueOnce({ code: "session.expired", status: 401 })
        .mockResolvedValueOnce(invoiceOf("120.00"));
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status })]),
        ...(status === "open" ? { recordSale: send } : { collectOrder: send }),
      });
      const order = await openTable(el);
      emit(order, "pay-tab", { method: "cash", amount: "120.00" });
      await flush(el);
      expect(send).toHaveBeenCalledOnce();
      const original = structuredClone(send.mock.calls[0]);
      const expectedEdit = { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null };
      expect(original).toEqual(
        status === "open"
          ? [
              [],
              { method: "cash", amount: "120.00" },
              "wo-4",
              undefined,
              undefined,
              undefined,
              undefined,
              expectedEdit,
              "eat_in",
              null,
            ]
          : ["wo-4", { method: "cash", amount: "120.00" }, undefined, expectedEdit, null],
      );

      const priorEdit = drafts.edit;
      drafts.edit = (billId) => ({ ...priorEdit(billId), editorVersion: 2 });
      window.dispatchEvent(new Event("focus"));
      await flush(el);
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "130.00" });
      await flush(el);

      expect(send.mock.calls[1]).toEqual(original);
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).toBeNull();
      emit(tableOrder(el), "pay-tab", { method: "cash", amount: "140.00" });
      await flush(el);
      expect(send.mock.calls[2]).toEqual(original);
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).not.toBeNull();
    },
  );

  it.each([
    ["open", "cash", "settled"],
    ["open", "card", "settled"],
    ["placed", "cash", "settled"],
    ["placed", "card", "settled"],
    ["open", "cash", "part-paid"],
    ["open", "card", "part-paid"],
    ["placed", "cash", "part-paid"],
    ["placed", "card", "part-paid"],
  ] as const)(
    "A773 shows the original %s bill's %s confirmation after reopening a %s bill as another operator, with Confirm payment only for one who may take payments",
    async (status, method, refreshed) => {
      const send = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status })]),
        ...(status === "open" ? { recordSale: send } : { collectOrder: send }),
      });
      await openTable(el);
      const tender =
        method === "cash"
          ? { method, amount: "150" }
          : { method, amount: "120.00", externalRef: "operation-17" };
      await showBillFooter(tableOrder(el));
      emit(tableOrder(el), "pay-tab", { ...tender });
      await expect.poll(() => send.mock.calls.length, { timeout: 10_000 }).toBe(1);
      await flush(el);
      const original = structuredClone(send.mock.calls[0]);
      const expectedEdit = { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null };
      expect(original).toEqual(
        status === "open"
          ? [
              [],
              tender,
              "wo-4",
              undefined,
              undefined,
              undefined,
              undefined,
              expectedEdit,
              "eat_in",
              null,
            ]
          : ["wo-4", tender, undefined, expectedEdit, null],
      );
      const confirmation = () => tableOrder(el).shadowRoot!.querySelector("till-tender-pay")!;
      await expect
        .poll(() => confirmation()?.shadowRoot?.querySelector(".confirm") ?? null)
        .not.toBeNull();
      expect(text(confirmation().shadowRoot!.querySelector(".total"))).toBe(money("120.00"));
      expect(confirmation().shadowRoot!.querySelector(".pay")).toBeNull();
      expect(confirmation().shadowRoot!.querySelector(".pay-card")).toBeNull();
      expect(confirmation().shadowRoot!.querySelector(".cancel")).toBeNull();
      expect(confirmation().shadowRoot!.querySelector("till-numeric-pad")).toBeNull();
      if (method === "cash") {
        expect(text(confirmation().shadowRoot!.querySelector(".tendered"))).toBe(money("150.00"));
        expect(text(confirmation().shadowRoot!.querySelector(".change .amount"))).toBe(
          money("30.00"),
        );
      } else {
        const ref =
          confirmation().shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
            '[name="externalRef"]',
          )!;
        await ref.updateComplete;
        expect(ref.shadowRoot!.querySelector("input")!.value).toBe("operation-17");
        expect(ref.shadowRoot!.querySelector("input")!.disabled).toBe(true);
      }

      const reopenAs = async (personId: string, displayName: string, permissions: string[]) => {
        emit(shell(el), "logout");
        await flush(el);
        const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
        if (question?.open) await discardUnsavedLeave(el);
        emit(lock(el), "logged-in", { personId, displayName, permissions });
        await flush(el);
        emit(shell(el), "screen-select", { screen: "floor" });
        await flush(el);
        emit(floor(el), "open-table", { tableId: "t4", seated: true });
        await flush(el);
        await showBillFooter(tableOrder(el));
      };
      vi.mocked(api.getTablesState).mockResolvedValue([
        heldTable({ guestCount: 9, outstanding: "0.00" }),
      ]);
      vi.mocked(api.getPartyBills).mockResolvedValue([
        billOf({
          status: refreshed === "settled" ? "settled" : "open",
          outstanding: refreshed === "settled" ? "0.00" : "70.00",
          receiptAvailable: true,
          hasPayments: true,
        }),
      ]);
      vi.mocked(api.getTabLines).mockResolvedValue({
        lines: [],
        revision: 1,
        receiptTradingName: null,
      });
      await reopenAs("p2", "Luis", []);
      await expect
        .poll(() => confirmation()?.shadowRoot?.querySelector('[role="status"]') ?? null)
        .not.toBeNull();
      expect(text(confirmation().shadowRoot!.querySelector(".total"))).toBe(money("120.00"));
      expect(text(confirmation().shadowRoot!.querySelector('[role="status"]'))).toBe(
        t("sale.unconfirmed"),
      );
      expect(confirmation().shadowRoot!.querySelector(".confirm")).toBeNull();
      expect(tableOrder(el).shadowRoot!.querySelector("[data-pay-sheet]")).toBeNull();
      expect(tableOrder(el).shadowRoot!.querySelector("[data-order-summary]")).toBeNull();
      expect(send).toHaveBeenCalledOnce();

      await reopenAs("p3", "Ana", ["payment.take"]);
      await expect
        .poll(() => confirmation()?.shadowRoot?.querySelector(".confirm") ?? null)
        .not.toBeNull();
      expect(text(confirmation().shadowRoot!.querySelector(".total"))).toBe(money("120.00"));
      expect(send).toHaveBeenCalledOnce();
      send.mockResolvedValueOnce(invoiceOf("120.00"));
      const confirm = confirmation().shadowRoot!.querySelector(".confirm")!;
      await userEvent.click(confirm);
      await flush(el);
      expect(send.mock.calls[1]).toEqual(original);
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).not.toBeNull();
    },
  );

  it.each(["cash", "card"] as const)(
    "A773 retains a %s payment in the handheld's embedded table card",
    async (method) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(invoiceOf("120.00"));
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: "h1", name: "Handheld", formFactor: "pos" }),
        recordSale: send,
        smallScreen: true,
      });
      const order = await openTable(el);
      expect(order.embedded).toBe(true);
      const tender =
        method === "cash"
          ? { method, amount: "150.00" }
          : { method, amount: "120.00", externalRef: "operation-17" };
      emit(order, "pay-tab", { ...tender });
      await flush(el);
      expect(send).toHaveBeenCalledOnce();
      await showBillFooter(order);
      const recovery = order.shadowRoot!.querySelector("till-tender-pay")!;
      const confirm = recovery.shadowRoot!.querySelector(".confirm");
      expect(confirm).not.toBeNull();
      expect(text(recovery.shadowRoot!.querySelector(".total"))).toBe(money("120.00"));
      expect(appRefusal(el)).not.toBeNull();
      await pressOrder(el);
      await flush(el);
      expect(appRefusal(el)).toBeNull();
      await userEvent.click(confirm!);
      await flush(el);
      expect(send.mock.calls).toEqual([
        [
          [],
          tender,
          "wo-4",
          undefined,
          undefined,
          undefined,
          undefined,
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          "eat_in",
          null,
        ],
        [
          [],
          tender,
          "wo-4",
          undefined,
          undefined,
          undefined,
          undefined,
          { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          "eat_in",
          null,
        ],
      ]);
    },
  );

  it("carries the observed bill editor in the payment preview and accepted request", async () => {
    const { el } = await mountApp({
      takeBillPayment: vi.fn().mockResolvedValue(takenOf({}, {})),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    const expectedEdit = {
      billId: "wo-4",
      editorVersion: 0,
      draftId: null,
      draftRevision: null,
    };
    expect(api.previewBillPayment).toHaveBeenCalledWith(
      "wo-4",
      {
        kind: "contribution",
        amount: "40",
        method: "cash",
        tendered: "50",
        expectedEdit,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(sent()[0]).toMatchObject({ expectedEdit, applied: "40.00", tip: "0.00" });
  });

  it("resends the original payment body after ownership refreshes while its answer is unknown", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");
    emit(dialog(el)!, "bill-pay-confirm", {});
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const original = structuredClone(sent()[0]);
    expect(original).toMatchObject({
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
    });

    const priorEdit = drafts.edit;
    drafts.edit = (billId) => ({ ...priorEdit(billId), editorVersion: 2 });
    window.dispatchEvent(new Event("focus"));
    await flush(el);
    takeBillPayment.mockResolvedValueOnce(takenOf({}, {}));
    emit(dialog(el)!, "bill-pay-confirm", {});
    await flush(el);

    expect(sent().at(-1)).toEqual(original);
    expect(text(inDialog(el, "[data-pay-taken]"))).not.toBe("");
  });

  it("shows the new cash figures when the bill changed, and waits before sending again", async () => {
    const changed = cash("30.00", "20.00");
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(async () => {
        vi.mocked(api.previewBillPayment).mockResolvedValue(changed);
        throw { code: "bill.allocation_changed", status: 409, preview: changed };
      })
      .mockResolvedValueOnce(
        takenOf({ applied: "30.00", change: "20.00" }, { received: "120.00", outstanding: "0.00" }),
      );
    const getBillBalance = vi
      .fn()
      .mockResolvedValueOnce(balanceOf())
      .mockResolvedValue(balanceOf({ received: "90.00", outstanding: "30.00" }));
    const { el } = await mountApp({ takeBillPayment, getBillBalance });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(takeBillPayment).toHaveBeenCalledOnce();
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("30.00"));
    expect(text(inDialog(el, "[data-cash-change]"))).toContain(money("20.00"));
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.cash_bill_changed"));
    expect(dialog(el)?.balance).toMatchObject({
      total: "120.00",
      received: "90.00",
      outstanding: "30.00",
    });

    await takeBillPaymentFromDialog(el);
    expect(sent()[1]).toMatchObject({ applied: "30.00", tip: "0.00" });
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
  });

  it("takes nothing when the check of one press answers other amounts, and shows them on the Cash screen", async () => {
    let moved = false;
    const previewBillPayment = vi.fn(async () =>
      moved ? cash("100.00", "20.00") : cash("120.00", "0.00"),
    );
    const takeBillPayment = vi.fn();
    const { el } = await mountApp({
      previewBillPayment,
      takeBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await typeCash(el, "120");
    const checks = previewBillPayment.mock.calls.length;
    moved = true;
    await press(el, "[data-pay-continue]");

    await expect
      .poll(() => inDialog(el, "[data-cash-pay] wt-form-actions")?.error)
      .toBe(t("bill_pay.cash_bill_changed"));
    expect(previewBillPayment.mock.calls.length).toBe(checks + 1);
    expect(takeBillPayment).not.toHaveBeenCalled();
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("100.00"));
    expect(text(inDialog(el, "[data-pay-continue]"))).toBe(
      `Took ${money("120.00")} · give ${money("20.00")}`,
    );
  });

  it("keeps the Cash screen with the new amounts when the take of one press is refused for a changed bill, and takes them on the next press", async () => {
    let moved = false;
    const previewBillPayment = vi.fn(async () =>
      moved ? cash("100.00", "20.00") : cash("120.00", "0.00"),
    );
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(async () => {
        moved = true;
        throw { code: "bill.allocation_changed", status: 409, preview: cash("100.00", "20.00") };
      })
      .mockResolvedValueOnce(
        takenOf(
          { applied: "100.00", change: "20.00" },
          { received: "120.00", outstanding: "0.00", status: "settled" },
          invoiceOf("100.00"),
        ),
      );
    const { el } = await mountApp({
      previewBillPayment,
      takeBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await typeCash(el, "120");
    await press(el, "[data-pay-continue]");

    await expect
      .poll(() => inDialog(el, "[data-cash-pay] wt-form-actions")?.error)
      .toBe(t("bill_pay.cash_bill_changed"));
    expect(takeBillPayment).toHaveBeenCalledOnce();
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("100.00"));
    expect(text(inDialog(el, "[data-pay-continue]"))).toBe(
      `Took ${money("120.00")} · give ${money("20.00")}`,
    );

    await press(el, "[data-pay-continue]");
    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(2);
    expect(sent()[1]).toMatchObject({ applied: "100.00", tip: "0.00", tendered: "120" });
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
  });

  const keyedCard = (charged: string) => ({
    kind: "allocated",
    applied: charged,
    tip: "0.00",
    change: null,
    charged,
  });
  const changedTo80 = () => ({
    code: "bill.allocation_changed",
    status: 409,
    preview: keyedCard("80.00"),
  });

  it.each([
    { when: "by the box's check of the press", taken: false },
    { when: "by the box taking it" },
    { when: "when sent again after no answer", unanswered: true },
    { when: "when sent again from Pay opened again", unanswered: true, reopened: true },
  ])(
    "Other card machine refused because the bill changed, $when, returns to Pay saying a charge on the terminal still stands, and forgets the operation number",
    async ({ unanswered = false, reopened = false, taken = true }) => {
      let owed = "120.00";
      let lost = unanswered;
      const previewBillPayment = vi.fn(async () => keyedCard(owed));
      const getBillBalance = vi.fn(async () =>
        owed === "120.00" ? balanceOf() : balanceOf({ received: "40.00", outstanding: owed }),
      );
      const takeBillPayment = vi.fn(async () => {
        if (lost) throw new TypeError("Failed to fetch");
        owed = "80.00";
        throw changedTo80();
      });
      const { el } = await mountApp({ previewBillPayment, getBillBalance, takeBillPayment });
      await openTable(el);
      await openDialog(el, "rest");
      await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
      await press(el, "[data-quiet-pay-manual]");
      await type(el, "externalRef", "op-7");
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      if (!taken) owed = "80.00";
      await press(el, "[data-pay-continue]");
      if (unanswered) {
        await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
        if (reopened) {
          await closeBillPay(el);
          await openDialog(el, "rest");
          expect(dialog(el)!.confirmationLocked).toBe(true);
        }
        lost = false;
        await press(el, "[data-pay-confirm]");
      }

      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error)
        .toBe(t("tender.owed_changed_manual_card"));
      expect(takeBillPayment.mock.calls.length > 0).toBe(taken);
      expect(inDialog(el, "[name=externalRef]")).toBeNull();
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
      const manual = inDialog(el, "[data-quiet-pay-manual]")!;
      if (!reopened)
        await expect.poll(() => manual.shadowRoot!.activeElement?.localName).toBe("button");

      await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
      await press(el, "[data-quiet-pay-manual]");
      await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("80.00"));
      expect(inDialog(el, "[name=externalRef]")).toHaveProperty("value", "");
    },
  );

  it("shows a refusal above the action and reads the balance again", async () => {
    let leftElsewhere = false;
    const payForItems = vi.fn(async () => {
      leftElsewhere = true;
      throw { code: "bill.received_exceeds_total" };
    });
    const getBillBalance = vi.fn(async () =>
      balanceOf(leftElsewhere ? { total: "80.00", outstanding: "80.00" } : {}),
    );
    const getTabLines = vi.fn(async () => ({
      lines: leftElsewhere ? bill120.slice(1) : bill120,
      revision: 0,
    }));
    const { el } = await mountApp({
      previewItemPayment: vi.fn().mockResolvedValue(itemsPreview("40.00", "10.00")),
      payForItems,
      getBillBalance,
      getTabLines,
    });
    await openTable(el);
    await openDialog(el, "items");
    await pressPayDish(el, 1);
    await takeCash(el, { tendered: "50" });

    expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("bill.received_exceeds_total"));
    expect(paymentStart(el)).toBeNull();
    await press(el, "[data-items-continue]");
    expect(inDialog(el, "[data-pay-lines]")?.getAttribute("aria-invalid")).toBe("true");
    expect(inDialog(el, "[data-items-continue]")?.disabled).toBe(true);
    expect(shownBalance(el)).toEqual(balanceShows("80.00", "0.00", "80.00"));
    expect(dialog(el)!.shadowRoot!.querySelector('[data-pay-line="1"]')).toBeNull();
  });

  it("a cash contribution refused for a full disk says the sale was not recorded", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 });
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.disk_full"));
  });

  it("names the clock date when a cash contribution is refused and Check the time is available", async () => {
    setLocale("en-GB");
    const takeBillPayment = vi.fn().mockRejectedValue({
      code: "clock.unusable",
      clockAt: "2001-01-01T11:00:00.000Z",
      offsetMinutes: 60,
      status: 409,
    });
    const marker = {
      owner: "box-clock",
      key: "clock.check_time",
      code: "clock.check_time",
      severity: "error",
      params: {},
    };
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValue({ ...equipmentWith(null), notices: [marker] });
    const { el } = await mountApp({ takeBillPayment, getDeviceEquipment });
    await openTable(el);
    await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalled());
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(inDialog(el, "wt-form-actions")!.error).toBe(
      t("sale.clock_unusable_check").replace("{date}", "1 Jan 2001"),
    );
  });

  it("says the operator may not take payments when the server refuses them the payment permission", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue({
      code: "authorization.not_permitted",
      status: 403,
      permission: "payment.take",
    });
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("take_payment.not_permitted"));
  });

  it("reads the balance again after a refused preview", async () => {
    let paidElsewhere = false;
    const previewBillPayment = vi.fn(async (_billId: string, ask: { method: string }) => {
      paidElsewhere ||= ask.method === "cash";
      throw { code: "bill.nothing_outstanding" };
    });
    const getBillBalance = vi.fn(async () =>
      paidElsewhere ? balanceOf({ received: "120.00", outstanding: "0.00" }) : balanceOf(),
    );
    const { el } = await mountApp({ previewBillPayment, getBillBalance });
    await openTable(el);
    await openDialog(el, "share");
    await splitAmong(el, 2);
    await type(el, "tendered", "60");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => dialog(el)!.balance?.outstanding).toBe("0.00");

    expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("bill.nothing_outstanding"));
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "120.00", "0.00"));
  });

  it("sends a payment that got no answer again with the same submission id", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
      );
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    await expect.poll(() => takeBillPayment.mock.calls.length, { timeout: 5_000 }).toBe(2);
    await expect.poll(() => text(inDialog(el, "[data-pay-taken]"))).not.toBe("");
    expect(sent()[1]).toEqual(sent()[0]);
  });

  it("offers to take a payment that never got an answer again, under the same submission id", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const first = takeBillPayment.mock.calls.length;
    takeBillPayment.mockResolvedValueOnce(
      takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
    );
    await press(el, "[data-pay-confirm]");

    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(first + 1);
    expect(new Set(sent().map((request) => request.submissionId)).size).toBe(1);
  });
});

describe("till-app: a bill payment still out holds the bill (A796 default 7)", () => {
  async function contribute(el: TillApp): Promise<void> {
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
  }

  async function reopen(el: TillApp): Promise<void> {
    await closeBillPay(el);
    expect(dialog(el)).toBeNull();
    await openDialog(el, "contribution");
  }

  it("a dialog reopened while a payment is out shows that payment, held, and sends nothing", async () => {
    const takeBillPayment = vi.fn(() => new Promise<BillPaymentResult>(() => {}));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await contribute(el);
    expect(takeBillPayment).toHaveBeenCalledOnce();

    await reopen(el);

    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(dialog(el)!.busy).toBe(true);
    expect(paymentStart(el)).toBeNull();
    expect(text(inDialog(el, "[data-pay-applied] dd"))).toBe(money("40.00"));
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
    await press(el, "[data-pay-confirm]");
    expect(takeBillPayment).toHaveBeenCalledOnce();
  });

  it("when the out payment is answered, the reopened dialog shows the form and reads the balance", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(() => new Promise<BillPaymentResult>((resolve) => (answer = resolve)))
      .mockResolvedValue(
        takenOf({ applied: "40.00", change: "10.00" }, { received: "80.00", outstanding: "40.00" }),
      );
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await contribute(el);
    const first = sent()[0]!.submissionId;
    await reopen(el);
    const reads = vi.mocked(api.getBillBalance).mock.calls.length;

    answer(
      takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
    );
    await flush(el);

    expect(dialog(el)!.busy).toBe(false);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error ?? "").toBe("");
    expect(vi.mocked(api.getBillBalance).mock.calls.length).toBeGreaterThan(reads);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).toBeNull();

    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(takeBillPayment).toHaveBeenCalledTimes(2);
    expect(sent()[1]!.submissionId).not.toBe(first);
  });

  it("when the out payment gets no answer, the reopened dialog becomes the locked confirmation and resends it", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await contribute(el);
    const original = structuredClone(sent()[0]!);
    await reopen(el);
    expect(dialog(el)!.busy).toBe(true);

    await expect.poll(() => dialog(el)!.busy, { timeout: 10_000 }).toBe(false);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    const confirm = inDialog(el, "[data-pay-confirm]")!;
    expect(confirm.disabled).toBe(false);
    expect(text(confirm)).toBe(t("bill_pay.recheck"));
    const before = sent().length;
    takeBillPayment.mockResolvedValueOnce(
      takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
    );
    await press(el, "[data-pay-confirm]");

    expect(sent().length).toBe(before + 1);
    expect(sent().at(-1)).toEqual(original);
  });

  it.each(["pay-tab", "Find a bill's Pay"])(
    "a whole payment through %s is refused while a part payment is out",
    async (event) => {
      const takeBillPayment = vi.fn(() => new Promise<BillPaymentResult>(() => {}));
      const { el } = await mountApp({ takeBillPayment });
      await openTable(el);
      await contribute(el);
      await closeBillPay(el);

      const found =
        event === "pay-tab"
          ? (emit(tableOrder(el), event, { method: "cash", amount: "120.00" }), null)
          : await openHeldPayment(el, api);
      await flush(el);

      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(takeBillPayment).toHaveBeenCalledOnce();
      if (event === "pay-tab") expect(appText(el)).toContain(t("bill_pay.sending"));
      else {
        expect(found!.busy).toBe(true);
        expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.sending"));
      }
    },
  );

  it.each(["pay-tab", "Find a bill's Pay"])(
    "a whole payment through %s stays blocked after an unanswered part payment is closed",
    async (event) => {
      const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const { el } = await mountApp({ takeBillPayment });
      await openTable(el);
      await contribute(el);
      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
        .toBe(t("bill_pay.unconfirmed"));
      await closeBillPay(el);
      expect(dialog(el)).toBeNull();

      const before = structuredClone(sent());
      const found =
        event === "pay-tab"
          ? (emit(tableOrder(el), event, { method: "cash", amount: "120.00" }), null)
          : await openHeldPayment(el, api);
      await flush(el);

      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.collectOrder).not.toHaveBeenCalled();
      if (event === "pay-tab") expect(appText(el)).toContain(t("bill_pay.unconfirmed_elsewhere"));
      else {
        expect(found!.confirmationLocked).toBe(true);
        expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
        expect(sent()).toEqual(before);
        await closeBillPay(el);
      }
      if (found !== null) {
        emit(shell(el), "screen-select", { screen: "floor" });
        await flush(el);
        emit(floor(el), "open-table", { tableId: "t4", seated: true });
        await flush(el);
      }
      await openDialog(el, "items");
      await expect.poll(() => dialog(el)!.confirmationLocked, { timeout: 10_000 }).toBe(true);
      expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    },
  );

  it("a payment started while the one before it is still reading the bill keeps the bill held", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValueOnce(
        takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
      )
      .mockImplementation(() => new Promise<BillPaymentResult>(() => {}));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(api.getTablesState).mockImplementation(async () => {
      await held;
      return [heldTable()];
    });
    await contribute(el);
    expect(dialog(el)!.busy).toBe(false);
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    expect(takeBillPayment).toHaveBeenCalledTimes(2);

    release();
    await flush(el);
    await reopen(el);

    expect(dialog(el)!.busy).toBe(true);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
  });

  it("an answered payment holds the bill no longer, even while the reads after its answer never finish", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
      );
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    vi.mocked(api.getTablesState).mockImplementation(() => new Promise<TableState[]>(() => {}));
    await contribute(el);
    expect(takeBillPayment).toHaveBeenCalledOnce();

    await reopen(el);

    expect(dialog(el)!.busy).toBe(false);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
    await closeBillPay(el);
    emit(tableOrder(el), "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    expect(appText(el)).not.toContain(t("bill_pay.sending"));
    expect(api.recordSale).toHaveBeenCalledOnce();
  });

  it("a payment out on one bill holds no other bill", async () => {
    const takeBillPayment = vi.fn(async (billId: string) => {
      if (billId === "wo-4") return new Promise<BillPaymentResult>(() => {});
      return takenOf({}, { workingOrderId: billId });
    });
    const { el } = await mountApp({
      takeBillPayment,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-check", billNumber: 2 })]),
    });
    await openTable(el);
    await contribute(el);
    await closeBillPay(el);
    emit(tableOrder(el), "take-payment", { workingOrderId: "wo-check" });
    await flush(el);

    await openDialog(el, "contribution");
    expect(dialog(el)!.busy).toBe(false);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    expect(takeBillPayment).toHaveBeenCalledTimes(2);
    expect(sent()[1]).toMatchObject({ expectedEdit: { billId: "wo-check" } });
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
  });
});

describe("till-app: A803 quiet Pay follows the dishes on the screen and leaves a sent payment reachable", () => {
  /** A saved draft of the bill on screen, one dish, owned by `ownerId`. */
  function savedDraft(ownerId: string, ownerName: string): Draft {
    return {
      id: `draft-${ownerId}`,
      partyId: "v1",
      billId: "wo-4",
      ownerId,
      ownerName,
      revision: 3,
      takenOverFrom: null,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          id: `draft-line-${ownerId}`,
          sourceLineId: null,
          source: null,
          menuItemId: "menu-item-cafe-0",
          variantId: null,
          menuVersionId: null,
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          makeAt: "switched-off",
          noMerge: false,
          unavailable: false,
        },
      ],
    };
  }
  const unsentEntry = (ownerId: string, ownerName: string) => ({
    billId: "wo-4",
    billNumber: 1,
    ownerId,
    ownerName,
    lineCount: 1,
    savedAt: "2026-10-31T10:00:00.000Z",
  });

  async function payButton(order: TillTableOrderScreen): Promise<HTMLElement> {
    return order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!;
  }

  async function reopenTable(el: TillApp): Promise<TillTableOrderScreen> {
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const order = tableOrder(el);
    await showBillFooter(order);
    return order;
  }

  it("Pay reopens a part payment that got no answer while another person's unsent dish is on the bill", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    await closeBillPay(el);
    expect(dialog(el)).toBeNull();
    drafts.drafts.push(savedDraft("p2", "Luis"));
    vi.mocked(api.getTablesState).mockResolvedValue([
      heldTable({ unsentDrafts: [unsentEntry("p2", "Luis")] }),
    ]);

    const order = await reopenTable(el);
    expect(order.shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
    const sends = takeBillPayment.mock.calls.length;
    await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
    await flush(el);
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    expect(await payUnsent(el)).toBeNull();
    expect(takeBillPayment).toHaveBeenCalledTimes(sends);
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it("is not quiet once the waiter removes their own unsent dish, with no floor read", async () => {
    drafts.drafts.push(savedDraft("p1", "Ana"));
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([heldTable({ unsentDrafts: [unsentEntry("p1", "Ana")] })]),
    });
    const order = await openTable(el);
    await showBillFooter(order);
    expect(order.draftStore!.lineCount).toBe(1);
    expect((await payButton(order)).getAttribute("variant")).toBe("secondary");
    expect((await payButton(order)).hasAttribute("unavailable")).toBe(true);
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

    order.draftStore!.removeLine(0);
    await flush(el);

    expect(order.party!.unsentDrafts).toHaveLength(1);
    expect((await payButton(order)).getAttribute("variant")).toBe("primary");
    expect((await payButton(order)).hasAttribute("unavailable")).toBe(false);
    await openDialog(el, "items");
    expect(dialog(el)).not.toBeNull();
    expect(await payUnsent(el)).toBeNull();
    expect(vi.mocked(api.getTablesState).mock.calls.length).toBe(floorReads);
  });

  it("leaves the Cash screen's button enabled when the Cash screen's read could not save the New order first", async () => {
    drafts.drafts.push(savedDraft("p1", "Ana"));
    let failing = false;
    const saveDraft = vi.fn(async (...args: Parameters<typeof drafts.saveDraft>) => {
      if (failing) throw new TypeError("Failed to fetch");
      return drafts.saveDraft(...args);
    });
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) =>
      ask.method === "cash" ? cash("120.00", "10.00") : cash("120.00", "0.00"),
    );
    const { el } = await mountApp({
      saveDraft,
      previewBillPayment,
      getTablesState: vi
        .fn()
        .mockResolvedValue([heldTable({ unsentDrafts: [unsentEntry("p1", "Ana")] })]),
    });
    const order = await openTable(el);
    await showBillFooter(order);
    order.draftStore!.removeLine(0);
    await flush(el);
    await openDialog(el, "rest");
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await press(el, "[data-quiet-pay-cash]");
    failing = true;
    // An edit still to save that leaves no dish unsent: the read saves it first.
    order.draftStore!.addProduct(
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
    order.draftStore!.removeLine(0);
    const cashReads = () =>
      previewBillPayment.mock.calls.filter(([, ask]) => ask.method === "cash").length;

    const tile = [
      ...dialog(el)!.shadowRoot!.querySelectorAll<HTMLElement & { label: string }>(
        "[data-cash-tile]",
      ),
    ].find((each) => each.label === "€130")!;
    tile.click();
    await expect
      .poll(() => inDialog(el, "[data-cash-pay] wt-form-actions")?.error ?? "")
      .toBe(t("table.draft_save_failed"));
    expect(cashReads()).toBe(0);
    expect(paymentStart(el)!.disabled).toBe(false);

    const asked: PayRequest[] = [];
    dialog(el)!.addEventListener("bill-pay-preview", (event) =>
      asked.push((event as CustomEvent<PayRequest>).detail),
    );
    await press(el, "[data-pay-continue]");
    await flush(el);
    expect(asked.map((each) => each.pay)).toEqual([{ method: "cash", tendered: "130.00" }]);
    expect(dialog(el)!.busy).toBe(false);
    expect(inDialog(el, "[data-cash-pay] wt-form-actions")!.error).toBe(
      t("table.draft_save_failed"),
    );
    expect(cashReads()).toBe(0);
  });

  it("is not quiet after the fifteen-second draft read finds another device's dishes gone", async () => {
    drafts.drafts.push(savedDraft("p2", "Luis"));
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([heldTable({ unsentDrafts: [unsentEntry("p2", "Luis")] })]),
    });
    const order = await openTable(el);
    await showBillFooter(order);
    expect(order.shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
    expect((await payButton(order)).getAttribute("variant")).toBe("secondary");
    expect((await payButton(order)).hasAttribute("unavailable")).toBe(true);
    const floorReads = vi.mocked(api.getTablesState).mock.calls.length;

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      el.api = { ...api } as unknown as TillApi;
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      drafts.drafts.splice(0);
      await vi.advanceTimersByTimeAsync(15_000);
      await el.updateComplete;
    } finally {
      vi.useRealTimers();
    }
    await flush(el);

    expect(tableOrder(el).shadowRoot!.querySelector("[data-take-over]")).toBeNull();
    expect((await payButton(tableOrder(el))).getAttribute("variant")).toBe("primary");
    expect((await payButton(tableOrder(el))).hasAttribute("unavailable")).toBe(false);
    expect(vi.mocked(api.getTablesState).mock.calls.length).toBe(floorReads);
    await userEvent.click(await payButton(tableOrder(el)));
    await flush(el);
    expect(await payUnsent(el)).toBeNull();
  });

  /** A 40.00 cash contribution sent with no answer on Bill 1 and its dialog closed, then the table
   * opened again with `owner`'s saved one-dish draft of `billId`. */
  async function heldWithUnsent(
    overrides: Record<string, unknown> = {},
    owner: [string, string] = ["p2", "Luis"],
    billId = "wo-4",
  ) {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ takeBillPayment, ...overrides });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    await closeBillPay(el);
    drafts.drafts.push({ ...savedDraft(...owner), billId });
    vi.mocked(api.getTablesState).mockResolvedValue([
      heldTable({
        unsentDrafts: [{ ...unsentEntry(...owner), billId, billNumber: billId === "wo-4" ? 1 : 2 }],
      }),
    ]);
    const order = await reopenTable(el);
    return { el, order, takeBillPayment };
  }

  /** The held payment shown by a balance read as `state` on another device. */
  const answeredElsewhere = (state: BillPaymentView["state"]) =>
    balanceOf({
      payments: [
        paymentOf({
          submissionId: sent()[0]!.submissionId,
          applied: "40.00",
          tendered: "50.00",
          change: "10.00",
          state,
        }),
      ],
    });

  it("takes no new payment from a reopened payment that Check again finds declined while the bill has unsent dishes", async () => {
    const { el, order, takeBillPayment } = await heldWithUnsent();
    await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
    await flush(el);
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
    takeBillPayment.mockResolvedValueOnce({
      ...takenOf({ applied: "40.00" }, {}),
      outcome: "declined",
    });
    await press(el, "[data-pay-confirm]");
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(false);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.take"));
    const original = sent()[0]!.submissionId;
    const sends = sent().length;
    expect(sent().every((request) => request.submissionId === original)).toBe(true);

    await press(el, "[data-pay-confirm]");

    expect(sent().length).toBe(sends);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
      .toBe(t("bill_pay.unsent"));
    expect(api.recordSale).not.toHaveBeenCalled();
  });

  it.each(["declined", "received"] as const)(
    "starts no new preview from a reopened payment another device answered %s while the bill has unsent dishes",
    async (state) => {
      let answered = false;
      const { el, order } = await heldWithUnsent({
        getBillBalance: vi.fn(async () => (answered ? answeredElsewhere(state) : balanceOf())),
      });
      expect(order.billPaymentHeld).toBe(true);
      answered = true;
      await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
      await flush(el);
      await expect.poll(() => paymentStart(el) !== null, { timeout: 10_000 }).toBe(true);
      expect(dialog(el)!.confirmationLocked).toBe(false);
      const previews = vi.mocked(api.previewBillPayment).mock.calls.length;
      await choosePayWay(el, "contribution");
      await type(el, "amount", "10");
      await type(el, "tendered", "10");

      await press(el, "[data-pay-continue]");

      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
        .toBe(t("bill_pay.unsent"));
      expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBe(previews);
    },
  );

  it("saves the waiter's own removal before a new preview from a reopened payment", async () => {
    let answered = false;
    let savedAtPreview: number | undefined;
    const { el, order } = await heldWithUnsent(
      {
        getBillBalance: vi.fn(async () => (answered ? answeredElsewhere("declined") : balanceOf())),
        previewBillPayment: vi.fn(async () => {
          savedAtPreview = drafts.drafts
            .filter((draft) => draft.billId === "wo-4")
            .flatMap((draft) => draft.lines).length;
          return cash("10.00", "0.00");
        }),
      },
      ["p1", "Ana"],
    );
    expect(order.draftStore!.lineCount).toBe(1);
    answered = true;
    await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
    await flush(el);
    await expect.poll(() => paymentStart(el) !== null, { timeout: 10_000 }).toBe(true);
    await choosePayWay(el, "contribution");
    await type(el, "amount", "10");
    await type(el, "tendered", "10");
    order.draftStore!.removeLine(0);

    await press(el, "[data-pay-continue]");

    await expect.poll(() => savedAtPreview, { timeout: 10_000 }).toBeDefined();
    expect(savedAtPreview).toBe(0);
  });

  it("says in the dialog that the waiter's removal was not saved, and asks for no preview", async () => {
    let answered = false;
    const { el, order } = await heldWithUnsent(
      {
        getBillBalance: vi.fn(async () => (answered ? answeredElsewhere("declined") : balanceOf())),
      },
      ["p1", "Ana"],
    );
    answered = true;
    await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
    await flush(el);
    await expect.poll(() => paymentStart(el) !== null, { timeout: 10_000 }).toBe(true);
    await choosePayWay(el, "contribution");
    await type(el, "amount", "10");
    await type(el, "tendered", "10");
    const previews = vi.mocked(api.previewBillPayment).mock.calls.length;
    vi.mocked(api.saveDraft).mockRejectedValue(new TypeError("Failed to fetch"));
    order.draftStore!.removeLine(0);

    await press(el, "[data-pay-continue]");

    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("table.draft_save_failed"));
    expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBe(previews);
  });

  it.each(["before choosing", "on Other card machine", "after the box refused"] as const)(
    "late unsent dishes warn only after choosing Other card machine (%s)",
    async (stage) => {
      const manual = stage !== "before choosing";
      const sent = stage === "after the box refused";
      const warning =
        "This bill cannot be paid while it has unsent dishes. Any charge made on the card terminal still stands.";
      const { el } = await mountApp({
        previewBillPayment: vi.fn().mockResolvedValue(wholeCard),
        takeBillPayment: vi.fn().mockRejectedValue({ code: "bill.unsent_dishes", billId: "wo-4" }),
      });
      await openTable(el);
      await openDialog(el, "rest");
      await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
      if (manual) {
        await press(el, "[data-quiet-pay-manual]");
        await type(el, "externalRef", "op-7");
      }
      const message = () => inDialog(el, "wt-form-actions")?.error;
      if (sent) {
        await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
        await press(el, "[data-pay-continue]");
        await expect.poll(message).toBe(warning);
      }
      const before = dialog(el)!.refusal;
      drafts.drafts.push(savedDraft("p2", "Luis"));
      window.dispatchEvent(new Event("focus"));
      await expect.poll(() => dialog(el)?.refusal, { timeout: 10_000 }).not.toBe(before);
      await expect
        .poll(message)
        .toBe(manual ? warning : "This bill cannot be paid while it has unsent dishes.");
      expect(api.takeBillPayment).toHaveBeenCalledTimes(sent ? 1 : 0);
    },
  );

  it.each(["continue", "take"] as const)(
    "starts no payment from a dialog opened before another person's dishes were read (%s)",
    async (step) => {
      const { el } = await mountApp(
        step === "take" ? { previewBillPayment: cashShareOfWholeCard() } : {},
      );
      const order = await openTable(el);
      await showBillFooter(order);
      await openDialog(el, "share");
      await splitAmong(el, 3);
      await expect
        .poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled, { timeout: 10_000 })
        .toBe(false);
      await type(el, "tendered", "50");
      if (step === "take") {
        await press(el, "[data-pay-continue]");
        await expect
          .poll(() => text(inDialog(el, "[data-pay-confirm]")), { timeout: 10_000 })
          .toBe(t("bill_pay.take"));
        await answerOwnReceipt(el, "no");
        await expect
          .poll(() => inDialog(el, "[data-pay-confirm]")?.disabled, { timeout: 10_000 })
          .toBe(false);
      }
      expect(api.takeBillPayment).not.toHaveBeenCalled();
      const previews = vi.mocked(api.previewBillPayment).mock.calls.length;
      drafts.drafts.push(savedDraft("p2", "Luis"));
      window.dispatchEvent(new Event("focus"));
      await expect
        .poll(() => tableOrder(el).shadowRoot!.querySelector('[data-take-over="draft-p2"]'), {
          timeout: 10_000,
        })
        .not.toBeNull();
      expect(dialog(el)).not.toBeNull();

      if (step === "take") await press(el, "[data-pay-confirm]");

      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
        .toBe(t("bill_pay.unsent"));
      if (step === "continue") expect(inDialog(el, "[data-pay-continue]")!.disabled).toBe(true);
      expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBe(previews);
      expect(api.takeBillPayment).not.toHaveBeenCalled();
    },
    60_000,
  );

  /** The dialog open on Bill 1 with a 40.00 cash contribution typed, then `owner`'s saved one-dish
   * draft read in by the window's focus read. */
  async function dialogThenDraft(owner: [string, string]) {
    const { el } = await mountApp();
    const order = await openTable(el);
    await showBillFooter(order);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await type(el, "tendered", "50");
    drafts.drafts.push(savedDraft(...owner));
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => tableOrder(el).draftStore?.lineCount, { timeout: 10_000 }).toBe(1);
    expect(dialog(el)).not.toBeNull();
    return el;
  }

  it("starts no preview when the waiter's own dish arrives while the dialog is open", async () => {
    const el = await dialogThenDraft(["p1", "Ana"]);
    expect(tableOrder(el).shadowRoot!.querySelector("[data-take-over]")).toBeNull();
    const previews = vi.mocked(api.previewBillPayment).mock.calls.length;

    await press(el, "[data-pay-continue]");

    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
      .toBe(t("bill_pay.unsent"));
    expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBe(previews);
  });

  it("starts no preview while only another person's draft holds dishes", async () => {
    const el = await dialogThenDraft(["p2", "Luis"]);
    const store = tableOrder(el).draftStore!;
    // The sync draws another person's draft into the store as well; emptying the store leaves
    // their draft as the only unsent dishes the dialog can read.
    store.loadFrom(store.id, []);
    await flush(el);
    expect(store.lineCount).toBe(0);
    expect(tableOrder(el).shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
    const previews = vi.mocked(api.previewBillPayment).mock.calls.length;

    await press(el, "[data-pay-continue]");

    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
      .toBe(t("bill_pay.unsent"));
    expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBe(previews);
  });

  it("takes down the dialog's unsent sentence once another person's dishes are read away", async () => {
    const el = await dialogThenDraft(["p2", "Luis"]);
    await press(el, "[data-pay-continue]");
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
      .toBe(t("bill_pay.unsent"));

    drafts.drafts.splice(0);
    window.dispatchEvent(new Event("focus"));
    await expect
      .poll(() => tableOrder(el).shadowRoot!.querySelector("[data-take-over]"), {
        timeout: 10_000,
      })
      .toBeNull();
    await flush(el);

    expect(inDialog(el, "wt-form-actions")!.error).toBe("");
  });

  it("leaves another bill's Pay quiet while a payment on Bill 1 has no answer", async () => {
    const { el, order } = await heldWithUnsent(
      {
        getPartyBills: vi
          .fn()
          .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
      },
      ["p2", "Luis"],
      "wo-5",
    );
    expect(order.billPaymentHeld).toBe(true);

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);

    const shown = tableOrder(el);
    await showBillFooter(shown);
    expect(shown.orderId).toBe("wo-5");
    expect(shown.billPaymentHeld).toBe(false);
    expect((await payButton(shown)).getAttribute("variant")).toBe("secondary");
    expect((await payButton(shown)).hasAttribute("unavailable")).toBe(true);
    expect((await payButton(shown)).hasAttribute("disabled")).toBe(false);
    await userEvent.click(shown.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(text(await payUnsent(el))).toBe(t("bill_pay.unsent"));
  });

  const banner = (el: TillApp) => appRefusal(el);

  it.each(["back", "floor"] as const)(
    "says no take-over and saves nothing after only viewing another person's draft and tapping the quiet Cash (leaving by %s)",
    async (way) => {
      drafts.drafts.push(savedDraft("p2", "Luis"));
      const otherTable: TableState = {
        ...heldTable({ id: "v2", openingBillId: "wo-9", tableIds: ["t5"] }),
        id: "t5",
        label: "5",
        shortName: "5",
      };
      const { el } = await mountApp({
        getTablesState: vi
          .fn()
          .mockResolvedValue([
            heldTable({ unsentDrafts: [unsentEntry("p2", "Luis")] }),
            otherTable,
          ]),
        getPartyBills: vi.fn(async (partyId: string) => [
          partyId === "v2" ? billOf({ workingOrderId: "wo-9", partyId }) : billOf(),
        ]),
      });
      const order = await openTable(el);
      await showBillFooter(order);
      expect(order.shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
      const saves = vi.mocked(api.saveDraft).mock.calls.length;
      await userEvent.click(await payButton(order));
      await order.updateComplete;
      expect(text(await payUnsent(el))).toBe(t("bill_pay.unsent"));

      if (way === "back") orderBackButton(order).click();
      else emit(shell(el), "screen-select", { screen: "floor" });
      await waitForTableExit(el);
      await flush(el);

      expect(text(banner(el))).toBe("");
      emit(floor(el), "open-table", { tableId: "t5", seated: true });
      await flush(el);
      expect(tableOrder(el).party?.id).toBe("v2");
      expect(text(banner(el))).toBe("");
      expect(vi.mocked(api.saveDraft).mock.calls.length).toBe(saves);
    },
  );

  it("opens the party's other table from another person's draft with no take-over said and nothing saved", async () => {
    drafts.drafts.push(savedDraft("p2", "Luis"));
    const joined = { unsentDrafts: [unsentEntry("p2", "Luis")], tableIds: ["t4", "t5"] };
    const { el } = await mountApp({
      getTablesState: vi
        .fn()
        .mockResolvedValue([
          heldTable(joined),
          { ...heldTable(joined), id: "t5", label: "5", shortName: "5" },
        ]),
    });
    const order = await openTable(el);
    expect(order.shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
    const saves = vi.mocked(api.saveDraft).mock.calls.length;

    orderBackButton(order).click();
    await waitForTableExit(el);
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t5", seated: true });
    await flush(el);

    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/table/t5/bill/wo-4");
    expect(tableOrder(el).party?.id).toBe("v1");
    expect(text(banner(el))).toBe("");
    expect(vi.mocked(api.saveDraft).mock.calls.length).toBe(saves);
  });

  it("leaves another person's draft for another bill with no take-over said and nothing saved", async () => {
    drafts.drafts.push(savedDraft("p2", "Luis"));
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
    });
    const order = await openTable(el);
    expect(order.shadowRoot!.querySelector('[data-take-over="draft-p2"]')).not.toBeNull();
    const saves = vi.mocked(api.saveDraft).mock.calls.length;

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(text(banner(el))).toBe("");
    expect(vi.mocked(api.saveDraft).mock.calls.length).toBe(saves);
  });
});

describe("till-app: a balance read that shows the held payment (A796 default 7)", () => {
  // The read that does not show the payment changes nothing: A773's "A773 an unanswered partial
  // payment remains the only request across operator changes" pins it.
  let shows: Partial<BillPaymentView> | null;
  let showsBill: Partial<BillBalance>;

  function shown(): BillBalance {
    if (shows === null) return balanceOf();
    return balanceOf({
      received: "40.00",
      outstanding: "80.00",
      ...showsBill,
      payments: [
        paymentOf({
          submissionId: sent()[0]!.submissionId,
          applied: "40.00",
          tendered: "50.00",
          change: "10.00",
          ...shows,
        }),
      ],
    });
  }

  async function mountUnanswered(): Promise<{ el: TillApp; original: BillPaymentRequest }> {
    shows = null;
    showsBill = {};
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      takeBillPayment,
      getBillBalance: vi.fn(async () => shown()),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    return { el, original: structuredClone(sent()[0]!) };
  }

  async function reopen(el: TillApp): Promise<void> {
    await closeBillPay(el);
    expect(dialog(el)).toBeNull();
    await openDialog(el, "contribution");
    await flush(el);
  }

  it.each(["received", "pending", "declined", "failed"] as const)(
    "frees the bill and shows the payment %s",
    async (state) => {
      const { el, original } = await mountUnanswered();
      expect(dialog(el)!.confirmationLocked).toBe(true);
      shows = { state };

      await reopen(el);

      expect(dialog(el)!.confirmationLocked).toBe(false);
      expect(dialog(el)!.asked).toBeNull();
      expect(dialog(el)!.preview).toBeNull();
      expect(paymentStart(el)).not.toBeNull();
      if (state === "received") {
        expect(dialog(el)!.taken).toEqual({ change: "10.00", paymentId: "pay-1" });
        expect(dialog(el)!.refusal).toBeNull();
      } else if (state === "pending") {
        expect(dialog(el)!.taken).toEqual({ change: null, paymentId: "pay-1", pending: "40.00" });
        expect(dialog(el)!.refusal).toBeNull();
      } else {
        expect(dialog(el)!.taken).toBeNull();
        expect(inDialog(el, "wt-form-actions")!.error).toBe(
          t(state === "declined" ? "bill_pay.card_declined" : "bill_pay.payment_failed"),
        );
      }

      const before = sent().length;
      vi.mocked(api.takeBillPayment).mockResolvedValueOnce(
        takenOf({ applied: "40.00", change: "10.00" }, { received: "80.00", outstanding: "40.00" }),
      );
      await type(el, "amount", "40");
      await takeCash(el, { tendered: "50" });
      expect(sent().length).toBe(before + 1);
      expect(sent().at(-1)!.submissionId).not.toBe(original.submissionId);
    },
  );

  it("reads the bill's amounts again when the dialog's opening read frees it", async () => {
    const { el } = await mountUnanswered();
    vi.mocked(api.getPartyBills).mockImplementation(async () => [
      billOf(shows === null ? {} : { outstanding: "80.00", hasPayments: true }),
    ]);
    shows = { state: "received" };

    await reopen(el);
    expect(dialog(el)!.taken).toEqual({ change: "10.00", paymentId: "pay-1" });
    await closeBillPay(el);

    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-totals] [data-last]"))).toBe(
      `${t("bill_pay.outstanding")} ${money("80.00")}`,
    );
  });

  it("frees the bill when the dialog closed before the read that shows the payment answered", async () => {
    const { el } = await mountUnanswered();
    await closeBillPay(el);
    let answer: () => void = () => {};
    vi.mocked(api.getBillBalance).mockImplementationOnce(
      () => new Promise<BillBalance>((resolve) => (answer = () => resolve(shown()))),
    );
    await openDialog(el, "contribution");
    expect(dialog(el)!.confirmationLocked).toBe(true);
    await closeBillPay(el);
    shows = { state: "pending" };

    answer();
    await flush(el);

    expect(dialog(el)).toBeNull();
    emit(tableOrder(el), "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);
    expect(api.recordSale).toHaveBeenCalledOnce();
  });

  it("the read straight after a send that got no answer counts, and frees the bill when it shows the payment", async () => {
    shows = null;
    showsBill = {};
    const takeBillPayment = vi.fn(async () => {
      shows = { state: "pending" };
      throw new TypeError("Failed to fetch");
    });
    const { el } = await mountApp({ takeBillPayment, getBillBalance: vi.fn(async () => shown()) });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    await expect
      .poll(() => dialog(el)!.taken, { timeout: 10_000 })
      .toEqual({
        change: null,
        paymentId: "pay-1",
        pending: "40.00",
      });
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
  });

  it("reads a recorded settled payment's receipt without a card resend", async () => {
    const { el, original } = await mountUnanswered();
    shows = { state: "received" };
    showsBill = { status: "settled", received: "120.00", outstanding: "0.00" };
    const before = sent().length;
    api.getFiledTicket = vi.fn().mockResolvedValueOnce(invoiceOf("120.00"));

    await reopen(el);

    expect(sent().at(-1)).toEqual(original);
    expect(sent()).toHaveLength(before);
    expect(api.getFiledTicket).toHaveBeenCalledWith("wo-4");
    expect(dialog(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).not.toBeNull();
  });

  it("changes nothing while a resend of it is still out", async () => {
    const { el, original } = await mountUnanswered();
    vi.mocked(api.takeBillPayment).mockImplementation(
      () => new Promise<BillPaymentResult>(() => {}),
    );
    await press(el, "[data-pay-confirm]");
    expect(sent().at(-1)).toEqual(original);
    shows = { state: "pending" };

    await reopen(el);

    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(dialog(el)!.busy).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
    expect(dialog(el)!.taken).toBeNull();
  });

  it("a read sent before the send ended changes nothing, even when it answers after and shows the payment", async () => {
    shows = null;
    showsBill = {};
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    let answer: () => void = () => {};
    const getBillBalance = vi.fn(async () => shown());
    const { el } = await mountApp({
      takeBillPayment,
      getBillBalance,
      getPartyBills: vi.fn().mockResolvedValue([billOf({ hasPayments: true })]),
    });
    await openTable(el);
    await expect.poll(() => getBillBalance.mock.calls.length).toBeGreaterThan(0);
    await flush(el);
    getBillBalance.mockImplementationOnce(
      () => new Promise<BillBalance>((resolve) => (answer = () => resolve(shown()))),
    );
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const reads = getBillBalance.mock.calls.length;
    shows = { state: "pending" };

    answer();
    await flush(el);

    expect(getBillBalance.mock.calls.length).toBe(reads);
    expect(dialog(el)!.balance!.payments).toHaveLength(1);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(dialog(el)!.taken).toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
  });

  it("a read sent while the send was out, answering during the re-read after it, changes nothing", async () => {
    shows = null;
    showsBill = {};
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const getBillBalance = vi.fn(async () => shown());
    const { el } = await mountApp({
      takeBillPayment,
      getBillBalance,
      getPartyBills: vi.fn().mockResolvedValue([billOf({ hasPayments: true })]),
    });
    await openTable(el);
    await expect.poll(() => getBillBalance.mock.calls.length).toBeGreaterThan(0);
    await flush(el);
    const held: (() => void)[] = [];
    getBillBalance.mockImplementation(
      () => new Promise<BillBalance>((resolve) => held.push(() => resolve(shown()))),
    );
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    await expect.poll(() => held.length).toBe(2);
    const [opening, reread] = held;
    shows = { state: "pending" };

    opening!();
    await flush(el);

    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(dialog(el)!.taken).toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));

    reread!();
    await expect.poll(() => dialog(el)!.confirmationLocked).toBe(false);
    expect(dialog(el)!.taken).toEqual({ change: null, paymentId: "pay-1", pending: "40.00" });
  });
});

describe("till-app: the bill's balance is read once for each answer", () => {
  const partly = billOf({ outstanding: "70.00", hasPayments: true });
  const heldMoney = balanceOf({ received: "50.00", outstanding: "70.00", payments: [paymentOf()] });
  const twenty = paymentOf({ id: "pay-2", applied: "20.00", tendered: "20.00" });
  const after = balanceOf({
    received: "70.00",
    outstanding: "50.00",
    payments: [paymentOf(), twenty],
  });
  const readCounts = () => ({
    balance: vi.mocked(api.getBillBalance).mock.calls.length,
    bills: vi.mocked(api.getPartyBills).mock.calls.length,
    lines: vi.mocked(api.getTabLines).mock.calls.length,
  });

  /** The bill holding €50.00, its dialog asking for €20.00 in cash; `answer` is the server's
   * answer to the payment, and the read counts are taken as it is sent. */
  async function payTwenty(answer: () => Promise<BillPaymentResult>) {
    let latest = heldMoney;
    let atSend = { balance: 0, bills: 0, lines: 0 };
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn(async () => latest),
      previewBillPayment: vi.fn().mockResolvedValue(cash("20.00", "0.00")),
      takeBillPayment: vi.fn(async () => {
        atSend = readCounts();
        latest = after;
        return answer();
      }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "20");
    await takeCash(el, { tendered: "20" });
    await expect.poll(() => readCounts().bills).toBeGreaterThan(atSend.bills);
    await flush(el);
    return { el, atSend };
  }

  it("takes the bill's new balance from a payment's answer, and reads its lines and bills again but not its balance", async () => {
    const { el, atSend } = await payTwenty(async () => ({
      outcome: "received",
      payment: twenty,
      balance: after,
    }));

    expect(paidScreen(el)?.subtitle).toBe(`Bill 1 · ${money("50.00")} left`);
    expect(dialog(el)!.balance).toMatchObject({
      total: "120.00",
      received: "70.00",
      outstanding: "50.00",
    });
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-received]"))).toContain(
      money("70.00"),
    );
    expect(readCounts()).toEqual({
      balance: atSend.balance,
      bills: atSend.bills + 1,
      lines: atSend.lines + 1,
    });
  });

  it("reads the balance once after a refused payment, for the dialog and the table alike", async () => {
    const { el, atSend } = await payTwenty(() =>
      Promise.reject({ code: "bill.nothing_outstanding", status: 409 }),
    );

    expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("bill.nothing_outstanding"));
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "70.00", "50.00"));
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-received]"))).toContain(
      money("70.00"),
    );
    expect(readCounts()).toEqual({
      balance: atSend.balance + 1,
      bills: atSend.bills + 1,
      lines: atSend.lines + 1,
    });
  });

  it("reads nothing again after a preview refused for a field, which changed nothing on the bill", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(heldMoney),
      previewBillPayment: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", field: "tendered" }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "20");
    await type(el, "tendered", "10");
    const before = readCounts();
    await press(el, "[data-pay-continue]");
    await flush(el);

    expect(cashError(el)).toBe(t("bill_pay.tendered_short"));
    expect(readCounts()).toEqual(before);
  });

  it("reads the bill again after a preview refused for its lines, which another device may have changed", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(heldMoney),
      previewItemPayment: vi.fn(async (_id, ask) => {
        if (ask.method === "cash") throw { code: "management.request_invalid", field: "lines" };
        return { total: "40.00", applied: "40.00", tip: "0.00", change: null };
      }),
    });
    await openTable(el);
    await openDialog(el, "items");
    await pressPayDish(el, 1);
    await reviewItems(el);
    const once = (before: ReturnType<typeof readCounts>) => ({
      balance: before.balance + 1,
      bills: before.bills + 1,
      lines: before.lines + 1,
    });
    const before = readCounts();
    await type(el, "tendered", "50");
    await expect.poll(() => readCounts().bills).toBeGreaterThan(before.bills);
    await flush(el);
    expect(readCounts()).toEqual(once(before));

    const read = readCounts();
    await press(el, "[data-pay-continue]");
    await expect.poll(() => readCounts().bills).toBeGreaterThan(read.bills);
    await flush(el);
    expect(readCounts()).toEqual(once(read));
  });
});

describe("till-app: the bill payment dialog's own steps", () => {
  it("goes back from the confirmation to the form and asks again", async () => {
    const { el } = await mountApp({ previewBillPayment: cashShareOfWholeCard() });
    const confirmation = () => text(inDialog(el, "[data-pay-confirm]"));
    await openTable(el);
    await openDialog(el, "share");
    await splitAmong(el, 3);
    await expect
      .poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled, { timeout: 10_000 })
      .toBe(false);
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");
    await expect.poll(confirmation, { timeout: 10_000 }).toBe(t("bill_pay.take"));
    await press(el, "[data-pay-back]");

    await expect.poll(() => inDialog(el, "[data-pay-confirm]"), { timeout: 10_000 }).toBeNull();
    await press(el, "[data-pay-continue]");
    await expect.poll(confirmation, { timeout: 10_000 }).toBe(t("bill_pay.take"));
    expect(
      vi.mocked(api.previewBillPayment).mock.calls.filter(([, ask]) => ask.tendered === "50"),
    ).toHaveLength(3);
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  }, 60_000);

  it("opens one dialog for two presses, and asks once for two presses of Continue", async () => {
    let answer: (preview: AllocationPreview) => void = () => {};
    const previewBillPayment = vi.fn(
      () => new Promise<AllocationPreview>((resolve) => (answer = resolve)),
    );
    const { el } = await mountApp({ previewBillPayment });
    const order = await openTable(el);
    emit(order, "bill-pay", { way: "contribution", lines: [] });
    emit(order, "bill-pay", { way: "share", lines: [] });
    await flush(el);
    const asked = {
      choice: { kind: "contribution", amount: "40" },
      pay: { method: "cash", tendered: "50" },
    };

    emit(dialog(el)!, "bill-pay-preview", asked);
    emit(dialog(el)!, "bill-pay-preview", asked);
    await flush(el);
    answer(cash("40.00", "10.00"));
    await flush(el);

    expect(el.shadowRoot!.querySelectorAll("till-bill-pay-dialog")).toHaveLength(1);
    expect(api.getBillBalance).toHaveBeenCalledOnce();
    expect(previewBillPayment).toHaveBeenCalledOnce();
    emit(dialog(el)!, "bill-pay-confirm");
    emit(dialog(el)!, "bill-pay-confirm");
    await flush(el);
    expect(api.takeBillPayment).toHaveBeenCalledOnce();
  });

  it.each([
    ["an allocation", "resolve"],
    ["a refusal", "reject"],
  ] as const)(
    "changes nothing when %s arrives after the operator has logged out",
    async (_case, settle) => {
      let answer: { resolve: (value: unknown) => void; reject: (error: unknown) => void } = {
        resolve: () => {},
        reject: () => {},
      };
      const previewBillPayment = vi.fn(
        () => new Promise((resolve, reject) => (answer = { resolve, reject })),
      );
      const { el } = await mountApp({ previewBillPayment });
      await openTable(el);
      await openDialog(el, "contribution");
      await type(el, "amount", "40");
      await typeCash(el, "50", false);
      await expect
        .poll(() => (previewBillPayment.mock.calls.at(-1) as unknown[] | undefined)?.[1])
        .toMatchObject({ method: "cash" });
      await press(el, "[data-pay-continue]");
      const balanceReads = vi.mocked(api.getBillBalance).mock.calls.length;

      emit(tableOrder(el), "logout");
      await discardUnsavedLeave(el);
      await flush(el);
      if (settle === "resolve") answer.resolve(cash("40.00", "10.00"));
      else answer.reject({ code: "bill.nothing_outstanding" });
      await flush(el);

      expect(dialog(el)).toBeNull();
      expect(api.getBillBalance).toHaveBeenCalledTimes(balanceReads);
    },
  );

  it("shows a payment answered after the waiter went back to the floor, and reads nothing of the table left", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((resolve) => (answer = resolve)),
    );
    const { el } = await mountApp({
      takeBillPayment,
      previewBillPayment: vi.fn().mockResolvedValue(cash("40.00", "10.00")),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });

    emit(tableOrder(el), "back-to-floor");
    await discardUnsavedLeave(el);
    await waitForTableExit(el);
    await flush(el);
    const lineReads = vi.mocked(api.getTabLines).mock.calls.length;
    const billReads = vi.mocked(api.getPartyBills).mock.calls.length;
    answer(
      takenOf({ applied: "40.00", change: "10.00" }, { received: "40.00", outstanding: "80.00" }),
    );
    await flush(el);

    expect(shownBalance(el)).toEqual(balanceShows("120.00", "40.00", "80.00"));
    expect(api.getTabLines).toHaveBeenCalledTimes(lineReads);
    expect(api.getPartyBills).toHaveBeenCalledTimes(billReads);
  });

  it("retries the balance without taking payment", async () => {
    const { el } = await mountApp({
      getBillBalance: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await openTable(el);
    await openDialog(el, "items");

    expect(inDialog(el, "[data-first-read-failed]")?.textContent).toContain(
      t("server.none_answering"),
    );
    expect(inDialog(el, "[data-pay-balance]")).toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error).toBe("");
    vi.mocked(api.getBillBalance).mockClear().mockResolvedValue(balanceOf());
    inDialog(el, "[data-first-read-retry]")!.click();
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("120.00");
    expect(api.getBillBalance).toHaveBeenCalledOnce();
    expect(inDialog(el, "[data-first-read-retry]")).toBeNull();
    expect(sent()).toEqual([]);
  });

  it("puts a refusal of the cash handed over under that field", async () => {
    const { el } = await mountApp({
      previewBillPayment: vi
        .fn()
        .mockRejectedValue({ code: "management.request_invalid", field: "tendered" }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await type(el, "tendered", "30");
    await press(el, "[data-pay-continue]");

    expect(cashError(el)).toBe(t("bill_pay.tendered_short"));
  });
});

describe("till-app: a bill that already holds money", () => {
  const partly = billOf({ outstanding: "70.00", hasPayments: true });
  const heldMoney = balanceOf({
    received: "50.00",
    outstanding: "70.00",
    payments: [paymentOf()],
  });

  it("takes the rest through the bill's payments from the sentence, and never as a single sale", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { applied: "70.00", tendered: "70.00" },
          { received: "120.00", outstanding: "0.00", status: "settled" },
          invoiceOf("120.00"),
        ),
      );
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(heldMoney),
      previewBillPayment: vi.fn().mockResolvedValue(cash("70.00", "0.00")),
      takeBillPayment,
    });
    await openTable(el);
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-received]"))).toContain(
      money("50.00"),
    );

    await openDialog(el, "rest");
    expect(
      inDialog(el, '[data-quiet-pay-way="whole"]')
        ?.shadowRoot?.querySelector("button")
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("70.00"));
    await takeCash(el, { tendered: "70" });

    expect(api.recordSale).not.toHaveBeenCalled();
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(api.pay).not.toHaveBeenCalled();
    expect(takeBillPayment).toHaveBeenCalledOnce();
    expect(dialog(el)).toBeNull();
    const ticket = el.shadowRoot!.querySelector<HTMLElement & { result: TillSaleResult }>(
      "till-settlement-document-dialog",
    )!;
    expect(ticket.result.invoiceNumber).toBe("F-0007");
  });

  const nextBillStates = [
    "still owing",
    "already paid",
    "read failed",
    "loading",
    "presented",
    "unreadable after Next",
    "missing its balance after Next",
  ] as const;
  it.each(nextBillStates)(
    "shows the last payment on Paid when the next bill is %s",
    async (state) => {
      const next = billOf({
        workingOrderId: "wo-9",
        billNumber: 2,
        billName: "Ana",
        total: state === "missing its balance after Next" ? "31.90" : "21.90",
        outstanding: "21.90",
        hasPayments: state === "missing its balance after Next",
        status: state === "presented" ? "placed" : "open",
      });
      const takeBillPayment = vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "70.00", tendered: "80.00", change: "10.00" },
            { received: "120.00", outstanding: "0.00", status: "settled" },
            invoiceOf("120.00"),
          ),
        );
      const printReceipt = vi.fn().mockResolvedValue(undefined);
      let releaseBills = () => {};
      const billsReady = new Promise<void>((resolve) => (releaseBills = resolve));
      let afterPaid = false;
      const getPartyBills = vi.fn(async () => {
        if (state === "loading" && takeBillPayment.mock.calls.length > 0) await billsReady;
        if (state === "read failed" && takeBillPayment.mock.calls.length > 0 && !afterPaid)
          throw new Error("offline");
        if (state === "unreadable after Next" && afterPaid) throw new Error("offline");
        return [
          takeBillPayment.mock.calls.length === 0
            ? partly
            : { ...partly, status: "placed", outstanding: "0.00" },
          state === "already paid" && afterPaid ? { ...next, outstanding: "0.00" } : next,
        ];
      });
      const { el } = await mountApp({
        getPartyBills,
        getBillBalance: vi.fn(async (id: string) => {
          if (state === "missing its balance after Next" && id === "wo-9")
            throw new Error("offline");
          return id === "wo-9"
            ? balanceOf({ workingOrderId: id, total: "21.90", outstanding: "21.90" })
            : heldMoney;
        }),
        previewBillPayment: vi.fn(async (id: string) =>
          id === "wo-9" ? cash("21.90", "0.00") : cash("70.00", "10.00"),
        ),
        takeBillPayment,
        printReceipt,
      });
      await openTable(el);
      await openDialog(el, "rest");
      await takeCash(el, { tendered: "80" });

      const settlement = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
      expect(settlement.shadowRoot!.querySelector("wt-dialog")?.hasAttribute("full-screen")).toBe(
        true,
      );
      await expect
        .element(page.getByText(`${money("70.00")} in cash`), { timeout: 2000 })
        .toBeVisible();
      expect(printReceipt).not.toHaveBeenCalled();
      if (state === "loading") {
        try {
          await expect
            .poll(() =>
              settlement.shadowRoot!.querySelector(
                '[slot="message"] [role="status"] wt-placeholder',
              ),
            )
            .not.toBeNull();
          expect(page.getByRole("button", { name: "Pay Bill 2 · Ana" }).query()).toBeNull();
          const paid = settlement.shadowRoot!.querySelector("till-paid-screen")!;
          expect(paid.shadowRoot!.querySelector("[data-pay-next]")).toBeNull();
          expect(text(paid.shadowRoot!.querySelector("[data-pay-close]"))).toBe("Back to 4");
        } finally {
          releaseBills();
        }
      }
      if (state === "read failed") {
        expect(page.getByRole("button", { name: "Pay Bill 2 · Ana" }).query()).toBeNull();
        expect(text(settlement.shadowRoot!.querySelector('[slot="message"] [role="alert"]'))).toBe(
          "The balance for 4 could not be loaded.",
        );
        expect(
          settlement
            .shadowRoot!.querySelector('[slot="message"] wt-button')
            ?.getAttribute("variant"),
        ).toBe("secondary");
        afterPaid = true;
        await page
          .elementLocator(settlement.shadowRoot!.querySelector('[slot="message"]')!)
          .getByRole("button", { name: "Try again" })
          .click({ timeout: 2000 });
      }
      afterPaid = true;
      await page.getByRole("button", { name: "Pay Bill 2 · Ana" }).click({ timeout: 2000 });
      await flush(el);
      await skipGuestBill(el);

      expect(printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
      if (state === "already paid") {
        expect(tableOrder(el).orderId).toBe("wo-4");
        expect(dialog(el)).toBeNull();
        expect(text(appRefusal(el))).toBe("");
      } else if (state === "unreadable after Next" || state === "missing its balance after Next") {
        expect(text(appRefusal(el))).toBe(t("table.reread_failed"));
        expect(tableOrder(el).orderId).toBe(state === "unreadable after Next" ? "wo-4" : "wo-9");
        expect(dialog(el)).toBeNull();
        expect(el.shadowRoot!.querySelector("till-presented-pay-dialog")).toBeNull();
      } else if (state === "presented") {
        expect(tableOrder(el).orderId).toBe("wo-9");
        expect(el.shadowRoot!.querySelector("till-presented-pay-dialog")?.amount).toBe("21.90");
      } else {
        expect(tableOrder(el).orderId).toBe("wo-9");
        expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("21.90"));
      }
    },
  );

  it.each([
    ["printed before it", true],
    ["not printed before it", false],
  ])(
    "the payment that settles a bill %s shows the change, offering the receipt as original only when it issued it",
    async (_, printed) => {
      const bill = billOf({
        outstanding: "70.00",
        hasPayments: true,
        holdsMoney: true,
        ...(printed
          ? {
              status: "placed" as const,
              receiptAvailable: true,
              invoiceNumber: "F-0007",
              correctives: [],
              amountDue: "120.00",
              stillOwed: "70.00",
            }
          : {}),
      });
      const takeBillPayment = vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "70.00", tendered: "80.00", change: "10.00" },
            { received: "120.00", outstanding: "0.00", status: "settled" },
            invoiceOf("120.00"),
          ),
        );
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([bill]),
        getBillBalance: vi
          .fn()
          .mockResolvedValue({ ...heldMoney, status: printed ? "placed" : "open" }),
        previewBillPayment: vi.fn().mockResolvedValue(cash("70.00", "10.00")),
        takeBillPayment,
      });
      await openTable(el);

      await openDialog(el, "rest");
      await takeCash(el, { tendered: "80" });

      expect(takeBillPayment).toHaveBeenCalledOnce();
      expect(api.collectOrder).not.toHaveBeenCalled();
      const settlement = el.shadowRoot!.querySelector<
        HTMLElementTagNameMap["till-settlement-document-dialog"]
      >("till-settlement-document-dialog")!;
      expect(text(settlement.shadowRoot!.querySelector("[data-settlement-change]"))).toContain(
        money("10.00"),
      );
      expect(settlement.originalReceiptAvailable).toBe(!printed);
    },
  );

  it("marks nothing paid and says nothing received when the bill's payments cannot be read", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const order = await openTable(el);
    expect(order.shadowRoot!.querySelector("[data-bill-received]")).toBeNull();
    expect(order.shadowRoot!.querySelector("[data-bill-payments]")).not.toBeNull();
  });

  it("does not offer a plain charge for such a bill", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(heldMoney),
    });
    const order = await openTable(el);
    expect(order.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
  });
});

describe("till-app: Find bill collects the rest of a printed bill", () => {
  const edit = {
    billId: "wo-4",
    editorVersion: 9,
    editorId: null,
    editorName: null,
    draftId: null,
    draftRevision: null,
  };
  const printedRow = (partyId: string) => ({
    ...billRow({
      workingOrderId: "wo-4",
      partyId,
      total: "30.00",
      paid: "5.00",
      stillOwed: "25.00",
      state: "part-paid",
      orderStatus: "placed",
      collectionStatus: null,
      invoiceNumber: "A/7",
      ...(partyId === "v-departed" ? { label: null } : {}),
    }),
    edit,
  });

  async function findAndOpen(partyId: string, overrides: Record<string, unknown> = {}) {
    const selected = printedRow(partyId);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till }),
      getTablesState: vi.fn().mockResolvedValue([{ ...heldTable(), zonePolicy: {} }]),
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([selected])),
      getFindBill: vi.fn().mockResolvedValue(selected),
      ...overrides,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
      row: selected,
    });
    await flush(el);
    return el;
  }

  it.each([
    ["finished", "v-departed"],
    ["still seated", "v1"],
  ])(
    "Find bill opens the Pay window for the rest of a printed bill holding a payment, its table %s",
    async (_, partyId) => {
      const viewport = { width: innerWidth, height: innerHeight };
      onTestFinished(() => page.viewport(viewport.width, viewport.height));
      await page.viewport(1180, 820);
      const takeBillPayment = vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "25.00", tendered: "30.00", change: "5.00" },
            { total: "30.00", received: "30.00", outstanding: "0.00", status: "settled" },
            invoiceOf("30.00"),
          ),
        );
      const el = await findAndOpen(partyId, {
        getBillBalance: vi.fn().mockResolvedValue(
          balanceOf({
            status: "placed",
            total: "30.00",
            received: "5.00",
            outstanding: "25.00",
            payments: [paymentOf({ applied: "5.00", tendered: "5.00" })],
          }),
        ),
        previewBillPayment: vi.fn().mockResolvedValue(cash("25.00", "5.00")),
        takeBillPayment,
      });

      expect(appText(el)).not.toContain(t("held.stale"));
      expect(tableOrder(el)).toBeNull();
      expect(dialog(el)!.shadowRoot!.querySelector("wt-dialog")!.panelInset).toBe(1180 - 420);
      expect(inDialog(el, "[data-amount-pay] wt-top-bar")).toHaveProperty(
        "subtitle",
        `${printedRow(partyId).label ?? "A/7"} · ${money("25.00")} to pay`,
      );
      expect(inDialog(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "25.00");
      const field = inDialog(el, 'wt-price-input[name="amount"]')!.getBoundingClientRect();
      const keys = inDialog(el, "[data-amount-pay] till-numeric-pad")!.getBoundingClientRect();
      expect(keys.left).toBeCloseTo(field.left, 0);
      expect(keys.right).toBeCloseTo(field.right, 0);
      emit(inDialog(el, "[data-amount-pay] wt-top-bar")!, "wt-back");
      await expect.poll(() => inDialog(el, '[data-quiet-pay-way="items"]')?.disabled).toBe(true);
      expect(text(inDialog(el, "[data-pay-items-reason]"))).toBe(t("bill_pay.items_barred_found"));
      await choosePayWay(el, "contribution");
      await type(el, "amount", "25.00");
      await takeCash(el, { tendered: "30" });

      expect(takeBillPayment).toHaveBeenCalledOnce();
      expect(sent()[0]).toMatchObject({
        kind: "contribution",
        amount: "25.00",
        expectedEdit: { billId: "wo-4", editorVersion: 9, draftId: null, draftRevision: null },
      });
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(dialog(el)).toBeNull();
      const settlement = el.shadowRoot!.querySelector<
        HTMLElementTagNameMap["till-settlement-document-dialog"]
      >("till-settlement-document-dialog")!;
      expect(settlement.result.invoiceNumber).toBe("F-0007");
      expect(text(settlement.shadowRoot!.querySelector("[data-settlement-change]"))).toContain(
        money("5.00"),
      );
      expect(settlement.originalReceiptAvailable).toBe(false);
    },
  );

  it("Find bill shows the ticket when a read again finds its unanswered payment settled the bill", async () => {
    const placed = balanceOf({
      status: "placed",
      total: "30.00",
      received: "5.00",
      outstanding: "25.00",
      payments: [paymentOf({ applied: "5.00", tendered: "5.00" })],
    });
    let shows = placed;
    const getBillBalance = vi.fn(async () => shows);
    const el = await findAndOpen("v-departed", {
      getBillBalance,
      previewBillPayment: vi.fn().mockResolvedValue(cash("25.00", "0.00")),
      takeBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("30.00")),
    });
    await takeCash(el, { tendered: "25" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    shows = balanceOf({
      status: "settled",
      total: "30.00",
      received: "30.00",
      outstanding: "0.00",
      payments: [
        paymentOf({ applied: "5.00", tendered: "5.00" }),
        paymentOf({
          id: "pay-2",
          submissionId: sent()[0]!.submissionId,
          applied: "25.00",
          tendered: "25.00",
        }),
      ],
    });
    await closeBillPay(el);

    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
      row: printedRow("v-departed"),
    });
    await flush(el);

    expect(api.getFiledTicket).toHaveBeenCalledWith("wo-4");
    expect(dialog(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-settlement-document-dialog"]>(
        "till-settlement-document-dialog",
      )?.originalReceiptAvailable,
    ).toBe(false);
  });

  it("keeps the Spanish Back label on one line after a part payment from Find a bill on a phone", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    onTestFinished(() => page.viewport(viewport.width, viewport.height));
    await page.viewport(390, 844);
    const first = paymentOf({ id: "first", applied: "5.00", tendered: "5.00" });
    const part = paymentOf({
      id: "part",
      kind: "contribution",
      applied: "12.50",
      tendered: "12.50",
    });
    const balance = balanceOf({
      status: "placed",
      total: "30.00",
      received: "5.00",
      outstanding: "25.00",
      payments: [first],
    });
    const el = await findAndOpen("v-departed", {
      smallScreen: true,
      getBillBalance: vi.fn().mockResolvedValue(balance),
      previewBillPayment: vi.fn().mockResolvedValue(cash("12.50", "0.00")),
      takeBillPayment: vi.fn().mockResolvedValue(
        takenOf(part, {
          ...balance,
          received: "17.50",
          outstanding: "12.50",
          payments: [first, part],
        }),
      ),
    });
    setLocale("es");
    await type(el, "amount", "12.50");
    await takeCash(el, { tendered: "12.50" });

    expect(currentLocale()).toBe("es");
    const bar = paidScreen(el)!.shadowRoot!.querySelector("wt-top-bar");
    const label = bar!.shadowRoot!.querySelector<HTMLElement>('[part="back-label"]')!;
    expect(label.textContent).toBe(t("floor.bills"));
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    const words = document.createRange();
    words.selectNodeContents(label);
    expect(words.getClientRects()).toHaveLength(1);
  });

  it("Find bill refuses to pay a printed table bill whose row carried no edit state", async () => {
    const selected = { ...printedRow("v-departed"), edit: null };
    const el = await findAndOpen("v-departed", {
      getFindBill: vi.fn().mockResolvedValue(selected),
      listBills: vi.fn().mockResolvedValue(listPage([selected])),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(
          balanceOf({ status: "placed", total: "30.00", received: "5.00", outstanding: "25.00" }),
        ),
    });
    expect(inDialog(el, "[data-amount-pay]")).not.toBeNull();
    await reviewAmount(el);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error)
      .toBe(codeMessage("draft.out_of_date"));
    expect(inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(true);
    await press(el, "[data-quiet-pay-cash]");

    expect(api.previewBillPayment).not.toHaveBeenCalled();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });
});

describe("till-app: a change refused on a bill that holds money", () => {
  const partly = billOf({ outstanding: "70.00", hasPayments: true });
  const other = billOf({
    workingOrderId: "wo-9",
    billNumber: 2,
    label: "B",
    total: "12.00",
    outstanding: "12.00",
  });
  const heldMoney = balanceOf({ received: "50.00", outstanding: "70.00", payments: [paymentOf()] });
  const banner = (el: TillApp) => appRefusal(el);
  /** The bill switcher's rows: each bill, and what it owes. */
  const listed = (order: TillTableOrderScreen) =>
    [
      ...order.shadowRoot!.querySelectorAll<HTMLElement>("[data-bill-switcher] [data-switch-bill]"),
    ].map((row) => ({
      bill: row.dataset.switchBill,
      owes: billChoiceText(row, "value"),
    }));

  /** The table open on the partly paid bill, with how often each read had run by then. */
  async function openHolding(overrides: Record<string, unknown>) {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly, other]),
      getBillBalance: vi.fn().mockResolvedValue(heldMoney),
      ...overrides,
    });
    const order = await openTable(el);
    const reads = {
      bills: vi.mocked(api.getPartyBills).mock.calls.length,
      balance: vi.mocked(api.getBillBalance).mock.calls.length,
      lines: vi.mocked(api.getTabLines).mock.calls.length,
    };
    return { el, order, reads };
  }

  function expectReadAgain(reads: { bills: number; balance: number; lines?: number }): void {
    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads.bills);
    expect(vi.mocked(api.getBillBalance).mock.calls.length).toBeGreaterThan(reads.balance);
    if (reads.lines !== undefined)
      expect(vi.mocked(api.getTabLines).mock.calls.length).toBeGreaterThan(reads.lines);
  }

  it("says a line change refused for the money on the bill in its own words, and reads the bill, its lines and its payments again", async () => {
    const updateOrderLine = vi.fn().mockRejectedValue({ code: "bill.received_exceeds_total" });
    const { el, order, reads } = await openHolding({ updateOrderLine });

    emit(order, "change-line", {
      lineNo: 1,
      lineName: "Paella",
      patch: { quantity: "2" },
      revision: 0,
    });
    await flush(el);

    expect(updateOrderLine).toHaveBeenCalledWith(
      "wo-4",
      1,
      { quantity: "2" },
      0,
      order.billEdit,
      undefined,
    );
    expect(text(banner(el))).toBe(codeMessage("bill.received_exceeds_total"));
    expectReadAgain(reads);
  });

  it("shows a Cancel refused because issuing the invoice finds a sold-out dish above the Cancel, and reads the bill again", async () => {
    const { el, order } = await openHolding({
      ...adjustmentStubs(),
      ...cancellationStubs(),
      cancelItem: vi
        .fn()
        .mockRejectedValue({ code: "product.unavailable", status: 409, productId: "p" }),
    });

    emit(order, "cancel-item", { lineId: "line-5" });
    await flush(el);
    const adjust = el.shadowRoot!.querySelector("till-cancel-sheet")!;
    const reads = {
      bills: vi.mocked(api.getPartyBills).mock.calls.length,
      balance: vi.mocked(api.getBillBalance).mock.calls.length,
      lines: vi.mocked(api.getTabLines).mock.calls.length,
    };
    emit(adjust, "cancel-item-choice", {
      lineId: "line-5",
      quantity: "1",
      outcome: "remove_charge",
      consent: adjust.consent,
      reasonId: cancelReason.id,
    });
    await flush(el);
    expect(sheetRefusal(adjust.shadowRoot!.querySelector("wt-step-sheet")!)).toBe(
      codeMessage("product.unavailable"),
    );
    expectReadAgain(reads);
    expect(listed(tableOrder(el))).toEqual([
      { bill: "wo-4", owes: money("70.00") },
      { bill: "wo-9", owes: money("12.00") },
    ]);
  });

  it("says why a merge of a bill holding money was refused, lists both bills as they were, and reads them again", async () => {
    const mergeBills = vi
      .fn()
      .mockRejectedValue({ code: "bill.payments_received", status: 409, workingOrderId: "wo-9" });
    const { el, order, reads } = await openHolding({ mergeBills });
    const before = listed(order);

    emit(order, "merge-bills", { fromBillId: "wo-9" });
    await flush(el);

    expect(mergeBills).toHaveBeenCalledOnce();
    expect(text(banner(el))).toBe(`Bill 2: ${codeMessage("bill.payments_received")}`);
    expect(before).toEqual([
      { bill: "wo-4", owes: money("70.00") },
      { bill: "wo-9", owes: money("12.00") },
    ]);
    expect(listed(tableOrder(el))).toEqual(before);
    expectReadAgain({ bills: reads.bills, balance: reads.balance });
  });

  it.each(["bill.refund_in_progress", "working_order.not_open"])(
    "says a move to a new bill refused %s in that code's own words, and reads the bill again",
    async (code) => {
      const { el, order, reads } = await openHolding({
        moveDishes: vi.fn().mockRejectedValue({ code, status: 409 }),
      });

      emit(order, "move-dishes", { lineIds: ["line-4"], toBillId: null });
      await flush(el);

      expect(text(banner(el))).toBe(codeMessage(code));
      expect(text(banner(el))).not.toContain(t("table.error"));
      expectReadAgain({ bills: reads.bills, balance: reads.balance });
    },
  );

  it.each(["Back", "Cancel", "Escape"] as const)(
    "%s from Refund after a refused dish move returns to Pay on the same bill",
    async (close) => {
      const moveDishes = vi.fn().mockRejectedValue({
        code: "bill.received_exceeds_total",
        status: 409,
        workingOrderId: "wo-4",
        excess: "20.00",
      });
      const { el, order, reads } = await openHolding({ moveDishes });

      emit(order, "move-dishes", { lineIds: ["line-1", "line-2"], toBillId: null });
      await flush(el);

      expect(text(banner(el))).toContain(
        t("bill.received_exceeds_total_excess").replaceAll("{amount}", money("20.00")),
      );
      const refund = banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!;
      expect(text(refund)).toBe(`Refund ${money("20.00")}`);
      expect(text(refund)).toBe(t("bill.refund_excess").replace("{amount}", money("20.00")));
      expectReadAgain({ bills: reads.bills, balance: reads.balance });
      expect(tableOrder(el).orderId).toBe("wo-4");

      const orderPath = location.pathname;
      const push = vi.spyOn(history, "pushState");
      const replace = vi.spyOn(history, "replaceState");
      onTestFinished(() => {
        push.mockRestore();
        replace.mockRestore();
      });
      refund.click();
      await flush(el);

      expect(location.pathname).toBe(`${orderPath}/payment/refund`);
      expect(
        push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
      ).toEqual([`${orderPath}/payment/pay`, `${orderPath}/payment/refund`]);
      expect(replace).not.toHaveBeenCalled();
      const pay = dialog(el);
      expect(pay).not.toBeNull();
      const giving = el.shadowRoot!.querySelector<TillBillRefundDialog>("till-bill-refund-dialog")!;
      expect(giving.payment.id).toBe("pay-1");
      expect(
        giving.shadowRoot!.querySelector<HTMLElement & { value: string }>(
          'wt-price-input[name="amount"]',
        )!.value,
      ).toBe("20.00");
      if (close === "Back") history.back();
      else if (close === "Cancel")
        await userEvent.click(giving.shadowRoot!.querySelector("[data-refund-close]")!);
      else await userEvent.keyboard("{Escape}");
      await expect.poll(() => el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
      await expect.poll(() => location.pathname).toBe(`${orderPath}/payment/pay`);
      expect(dialog(el)).toBe(pay);

      history.back();
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(orderPath);
      expect(tableOrder(el).orderId).toBe("wo-4");
      expect(push).toHaveBeenCalledTimes(2);
    },
  );

  it("keeps the disk warning above a refund opened after reading another bill", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
    const { el, order } = await openHolding({ getDeviceEquipment });
    const lines = vi.mocked(api.getTabLines);
    const last = await lines.mock.results.at(-1)!.value;
    const { promise, resolve } = deferred<typeof last>();
    lines.mockReturnValueOnce(promise);
    emit(order, "refund-excess", { billId: "wo-9", excess: "20.00" });
    await vi.waitFor(() => expect(lines).toHaveBeenLastCalledWith("wo-9"));
    getDeviceEquipment.mockResolvedValue({ roles: [], notices: [diskFullNotice] });
    await pollDiskNotice(el);
    const warning = el.shadowRoot!.querySelector("wt-stop-screen")!;
    expect(warning.shadowRoot?.querySelector("dialog:modal")).toBeTruthy();
    resolve(last);
    await flush(el);
    const refund = el.shadowRoot!.querySelector("till-bill-refund-dialog");
    await vi.waitFor(() => expect(refund?.shadowRoot?.querySelector("wt-dialog")?.open).toBe(true));
    expect(el.shadowRoot!.elementFromPoint(innerWidth / 2, innerHeight / 2)).toBe(warning);
  });

  it("sends Refund {excess} on a payment that has its own ticket to Give money back on that ticket", async () => {
    const { el, order } = await openHolding({
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          received: "50.00",
          outstanding: "70.00",
          payments: [
            paymentOf({ hasTicket: true, saleId: "advance-sale", left: "50.00", tipLeft: "0.00" }),
          ],
        }),
      ),
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("50.00")),
      getRefundableTenders: vi.fn().mockResolvedValue([
        {
          tenderId: "11111111-1111-4111-8111-111111111111",
          method: "cash",
          last4: null,
          appliedRemaining: "50.00",
          tipRemaining: "0.00",
          pendingRefundId: null,
          manual: false,
        },
      ]),
      readGiveBack: vi.fn(() => new Promise(() => {})),
      moveDishes: vi.fn().mockRejectedValue({
        code: "bill.received_exceeds_total",
        status: 409,
        workingOrderId: "wo-4",
        excess: "20.00",
      }),
    });
    emit(order, "move-dishes", { lineIds: ["line-1", "line-2"], toBillId: null });
    await flush(el);

    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!.click();
    await flush(el);

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    expect(api.getTransactionReceipt).toHaveBeenCalledWith("advance-sale", expect.anything());
    expect(api.readGiveBack).toHaveBeenCalledWith("advance-sale", {});
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")!.saleId).toBe("advance-sale");
    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
    expect(push.mock.calls.map(([, , url]) => String(url)).join(" ")).not.toContain("/payment/");
  });

  it("names the excess of a line change that would leave the bill owing less than it received", async () => {
    const { el, order } = await openHolding({
      updateOrderLine: vi
        .fn()
        .mockRejectedValue({ code: "bill.received_exceeds_total", status: 409, excess: "5.00" }),
    });

    emit(order, "change-line", {
      lineNo: 5,
      lineName: "Wine",
      patch: { quantity: "0.5" },
      revision: 0,
    });
    await flush(el);

    expect(text(banner(el))).toContain(
      t("bill.received_exceeds_total_line_excess").replaceAll("{amount}", money("5.00")),
    );
    expect(banner(el)!.querySelector("[data-refund-excess]")).not.toBeNull();
  });

  it.each(["Browser Back", "Pay's Back"] as const)(
    "%s from Pay after a failed refund balance read returns to the refused bill, its refusal ended by the press on Refund",
    async (close) => {
      const getBillBalance = vi.fn().mockResolvedValue(heldMoney);
      const { el, order } = await openHolding({
        getBillBalance,
        moveDishes: vi
          .fn()
          .mockRejectedValue({ code: "bill.received_exceeds_total", status: 409, excess: "20.00" }),
      });
      emit(order, "move-dishes", { lineIds: ["line-1", "line-2"], toBillId: null });
      await flush(el);
      getBillBalance.mockRejectedValue(new TypeError("Failed to fetch"));

      const orderPath = "/app/tabs/floor/table/t4/bill/wo-4";
      const payPath = `${orderPath}/payment/pay`;
      const refusal = t("bill.received_exceeds_total_excess").replaceAll(
        "{amount}",
        money("20.00"),
      );
      expect(location.pathname).toBe(orderPath);
      expect(text(banner(el))).toContain(refusal);
      const push = vi.spyOn(history, "pushState");
      const replace = vi.spyOn(history, "replaceState");
      onTestFinished(() => {
        push.mockRestore();
        replace.mockRestore();
      });
      await userEvent.click(banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!);
      await flush(el);

      expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.read_failed"));
      expect(location.pathname).toBe(payPath);
      expect(
        push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
      ).toEqual([payPath]);
      expect(replace).not.toHaveBeenCalled();

      if (close === "Browser Back") history.back();
      else
        await userEvent.click(
          inDialog(el, "[data-quiet-pay] wt-top-bar")!.shadowRoot!.querySelector("wt-button")!,
        );
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(orderPath);
      expect(tableOrder(el).orderId).toBe("wo-4");
      expect(banner(el)).toBeNull();
      expect(push).toHaveBeenCalledTimes(1);
    },
  );

  it("lets staff choose who gets the excess and fills only that amount", async () => {
    const two = balanceOf({
      received: "50.00",
      outstanding: "0.00",
      overpaid: "20.00",
      payments: [paymentOf({ applied: "25.00" }), paymentOf({ id: "pay-2", applied: "25.00" })],
    });
    const { el, order } = await openHolding({
      getBillBalance: vi.fn().mockResolvedValue(two),
      moveDishes: vi.fn().mockRejectedValue({
        code: "bill.received_exceeds_total",
        status: 409,
        excess: "20.00",
      }),
    });
    emit(order, "move-dishes", { lineIds: ["line-1", "line-2"], toBillId: null });
    await flush(el);

    const orderPath = location.pathname;
    const payPath = `${orderPath}/payment/pay`;
    const refundPath = `${orderPath}/payment/refund`;
    banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!.click();
    await flush(el);

    expect(location.pathname).toBe(payPath);
    const chooser = dialog(el);
    expect(chooser).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
    expect(inDialog(el, '[data-payment-refund="pay-2"]')).not.toBeNull();
    expect(inDialog(el, "[data-pay-payments]")!.textContent).not.toContain(
      "Ask the guests who gets it.",
    );
    expect(text(inDialog(el, '[data-payment="pay-2"] [data-refund-limit]'))).toBe("up to €20.00");
    inDialog(el, '[data-payment-refund="pay-2"]')!.click();
    await flush(el);
    const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    const amount = () =>
      refund()?.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        "wt-price-input[name=amount]",
      )?.value;
    expect(location.pathname).toBe(refundPath);
    expect(refund()?.payment.id).toBe("pay-2");
    expect(amount()).toBe("20.00");

    history.back();
    await expect.poll(refund).toBeNull();
    expect(location.pathname).toBe(payPath);
    expect(dialog(el)).toBe(chooser);
    expect(inDialog(el, "[data-pay-payments]")!.textContent).not.toContain(
      "Ask the guests who gets it.",
    );
    expect(text(inDialog(el, '[data-payment="pay-2"] [data-refund-limit]'))).toBe("up to €20.00");
    await userEvent.click(inDialog(el, '[data-payment-refund="pay-2"]')!);
    await expect.poll(amount).toBe("20.00");
    expect(location.pathname).toBe(refundPath);

    history.back();
    await expect.poll(refund).toBeNull();
    expect(location.pathname).toBe(payPath);
    history.back();
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).toBe(orderPath);
    expect(tableOrder(el).orderId).toBe("wo-4");
  });
});

describe.each(["light", "dark"] as const)(
  "till-app: a move refused for the money on the bill, a11y (%s theme)",
  (theme) => {
    it("has no violations naming the excess with the offer to give it back", async () => {
      setLocale("es-ES");
      const { el, host } = await mountApp(
        {
          getPartyBills: vi
            .fn()
            .mockResolvedValue([billOf({ outstanding: "70.00", hasPayments: true })]),
          getBillBalance: vi
            .fn()
            .mockResolvedValue(
              balanceOf({ received: "50.00", outstanding: "70.00", payments: [paymentOf()] }),
            ),
          moveDishes: vi.fn().mockRejectedValue({
            code: "bill.received_exceeds_total",
            status: 409,
            excess: "20.00",
          }),
        },
        theme,
      );
      const order = await openTable(el);
      emit(order, "move-dishes", { lineIds: ["line-1", "line-2"], toBillId: null });
      await flush(el);
      expect(appRefusal(el)?.querySelector("[data-refund-excess]") ?? null).not.toBeNull();

      await expectNoA11yViolations(host);
    });
  },
);

describe("till-app: a single payment refused because money is already on the bill", () => {
  it("says so and offers to take the rest as a bill payment, once the bill is read again", async () => {
    const getPartyBills = vi
      .fn()
      .mockResolvedValueOnce([billOf()])
      .mockResolvedValue([billOf({ outstanding: "70.00", hasPayments: true })]);
    const { el } = await mountApp({
      getPartyBills,
      getBillBalance: vi
        .fn()
        .mockResolvedValue(
          balanceOf({ received: "50.00", outstanding: "70.00", payments: [paymentOf()] }),
        ),
    });
    const order = await openTable(el);
    expect(order.shadowRoot!.querySelector("[data-pay-sheet]")).not.toBeNull();

    emit(order, "pay-tab", { method: "cash", amount: "120.00" });
    await flush(el);

    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(text(appRefusal(el))).toContain(t("bill.pay_with_bill_payments"));
    const rest = tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!;
    rest.click();
    await flush(el);
    expect(dialog(el)).not.toBeNull();
  });
});

describe("till-app: a partly paid order at the counter", () => {
  it("clears an inactive Make at choice before retrying the bill edit", async () => {
    const updateWorkingOrder = vi.fn(
      async (_id: string, request: { lines: { makeAt: string | null }[] }) => {
        if (request.lines[0]?.makeAt === "retired") throw { code: "route.station_inactive" };
        return { revision: 4 };
      },
    );
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const el = await retrieved({ updateWorkingOrder, askSaleDeadEnds });
    const c = counter(el);
    c.store.addProduct(
      {
        id: "beer",
        menuItemId: "offer-beer",
        menuId: "cat-default",
        name: "Beer",
        pricingUnit: "each",
        unitPrice: "5.00",
        category: null,
        allergens: null,
      },
      "2",
    );
    c.store.splitLine(0);
    c.store.setLineMakeAt(0, "retired");
    c.store.setLineMakeAt(1, "kitchen");
    emit(c, "counter-bill-pay", {});
    await flush(el);
    expect(updateWorkingOrder).toHaveBeenCalledTimes(2);
    expect(updateWorkingOrder.mock.calls[1]![1].lines.map((line) => line.makeAt)).toEqual([
      null,
      "kitchen",
    ]);
    expect(dialog(el)).not.toBeNull();
  });

  it("rechecks a saved bill edit refused for a dead-end dish before opening payment", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue({ revision: 4 });
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Beer",
          quantity: "1",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const el = await retrieved({ updateWorkingOrder, askSaleDeadEnds });
    const c = counter(el);
    c.store.addProduct(
      {
        id: "beer",
        menuItemId: "offer-beer",
        menuId: "cat-default",
        name: "Beer",
        pricingUnit: "each",
        unitPrice: "5.00",
        category: null,
        allergens: null,
      },
      "1",
    );
    expect(c.store.persisted).toBe(true);
    expect(c.store.dirty).toBe(true);
    expect(c.store.id).toBe("wo-1");
    expect((el as unknown as { billPaying: unknown }).billPaying).toBeNull();
    expect((el as unknown as { heldOrders: HeldOrderSummary[] }).heldOrders).toEqual([held()]);
    expect(payRest(el)).not.toBeNull();
    emit(c, "counter-bill-pay", {});
    await flush(el);
    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    const question = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(question).not.toBeNull();
    question
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
    await (question as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(updateWorkingOrder).toHaveBeenCalledTimes(2);
    expect(dialog(el)).not.toBeNull();
  });
  const counterFormFactor = "pos" as const;
  const held = (over: Partial<HeldOrderSummary> = {}): HeldOrderSummary => ({
    zoneId: null,
    items: [],
    id: "wo-1",
    orderNumber: 5,
    label: "Ana",
    counts: { ordered: 5, unsent: 0, held: 0, waiting: 0, ready: 0 },
    total: "120.00",
    outstanding: "70.00",
    hasPayments: true,
    partyId: null,
    billNumber: null,
    billName: null,
    openedAt: "2026-09-30T19:00:00.000Z",
    signals: [],
    ...over,
  });
  const counterBalance = balanceOf({
    workingOrderId: "wo-1",
    received: "50.00",
    outstanding: "70.00",
    payments: [paymentOf()],
  });
  const counter = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  const grid = (el: TillApp) => counter(el);
  const payRest = (el: TillApp) =>
    grid(el).payRest === null
      ? null
      : grid(el)
          .shadowRoot!.querySelector("till-tender-pay")!
          .shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]");

  /** Signed in at the counter with the held order `wo-1` retrieved into the basket. */
  async function retrieved(overrides: Record<string, unknown>): Promise<TillApp> {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: counterFormFactor }),
      listWorkingOrders: vi.fn().mockResolvedValue([held()]),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 3,
        },
        id: "wo-1",
        orderNumber: 5,
        label: "Ana",
        revision: 3,
        discounts: [],
        lines: [
          {
            workingOrderLineId: "counter-dish",
            menuItemId: "offer-meal",
            quantity: "1.000",
            product: {
              id: "meal",
              menuItemId: "offer-meal",
              menuId: "cat-default",
              name: "Meal",
              pricingUnit: "each",
              unitPrice: "120.00",
              category: null,
              allergens: null,
            },
          },
        ],
      }),
      getBillBalance: vi.fn().mockResolvedValue(counterBalance),
      previewBillPayment: vi.fn().mockResolvedValue(cash("70.00", "0.00")),
      ...overrides,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
    return el;
  }

  async function payTheRest(el: TillApp): Promise<void> {
    payRest(el)!.click();
    await flush(el);
    if (inDialog(el, "[data-pay-confirm]") === null) return takeCash(el, { tendered: "70" });
    await press(el, "[data-pay-confirm]");
  }

  async function foundCounterBill(overrides: Record<string, unknown>): Promise<TillApp> {
    const row = billRow({
      workingOrderId: "wo-1",
      orderNumber: 5,
      label: "Ana",
      tables: [],
      total: "120.00",
      paid: "50.00",
      stillOwed: "70.00",
    });
    const el = await retrieved({
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listBills: vi.fn().mockResolvedValue(listPage([row])),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      getFindBill: vi.fn().mockResolvedValue(row),
      ...overrides,
    });
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
    await flush(el);
    expect(dialog(el)?.quiet).toBe(false);
    return el;
  }

  it("lists the dish a saved raise added among the items Pay offers (A1208)", async () => {
    const draughtBeer = {
      id: "cana",
      menuItemId: "offer-cana",
      menuId: "cat-default",
      name: "Beer",
      pricingUnit: "each" as const,
      unitPrice: "2.50",
      category: null,
      allergens: null,
    };
    const stored = (ids: string[]) => ({
      zoneId: null,
      kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 3 },
      id: "wo-1",
      orderNumber: 5,
      label: "Ana",
      revision: ids.length,
      discounts: [],
      lines: ids.map((id) => ({
        workingOrderLineId: id,
        menuItemId: "offer-cana",
        quantity: "1.000",
        product: draughtBeer,
      })),
    });
    const listed = (ids: string[]) => ({
      revision: ids.length,
      lines: ids.map((id, index) =>
        line({ id, lineNo: index + 1, name: "Beer", unitPriceGross: "2.50", portion: true }),
      ),
    });
    const el = await retrieved({
      retrieveWorkingOrder: vi
        .fn()
        .mockResolvedValueOnce(stored(["l1", "l2", "l3"]))
        .mockResolvedValue(stored(["l1", "l2", "l3", "l4"])),
      getTabLines: vi
        .fn()
        .mockResolvedValueOnce(listed(["l1", "l2", "l3"]))
        .mockResolvedValue(listed(["l1", "l2", "l3", "l4"])),
      updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 4 }),
    });
    const c = counter(el);
    // The bill holds money, so each portion is its own row.
    expect(c.store.lines.map((row) => row.quantity)).toEqual(["1", "1", "1"]);
    c.store.setLineQuantity(2, "2");
    emit(c, "counter-bill-pay", {});
    await flush(el);
    expect(dialog(el)!.lines.map((row) => row.lineNo)).toEqual([1, 2, 3, 4]);
  });

  it("offers to take the rest as a bill payment in place of the single payment, and files the invoice when it is paid", async () => {
    const takeBillPayment = vi.fn().mockResolvedValue(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        {
          workingOrderId: "wo-1",
          received: "120.00",
          outstanding: "0.00",
          status: "settled",
          captureWarning: { requestedAmount: "120.00", reportedAmount: "50.00" },
        },
        invoiceOf("120.00"),
      ),
    );
    const el = await retrieved({ takeBillPayment });
    expect(
      grid(el).shadowRoot!.querySelector<HTMLElement & { busy: boolean }>("till-tender-pay")!.busy,
    ).toBe(false);
    expect(text(payRest(el))).toBe(`${t("action.pay")} ${money("70.00")}`);
    const listReads = vi.mocked(api.listWorkingOrders).mock.calls.length;

    payRest(el)!.click();
    await flush(el);
    expect(api.getBillBalance).toHaveBeenCalledWith("wo-1");
    expect(dialog(el)!.way).toBe("whole");
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "50.00", "70.00"));
    await takeCash(el, { tendered: "70" });

    expect(takeBillPayment).toHaveBeenCalledWith("wo-1", expect.anything(), expect.anything());
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(api.pay).not.toHaveBeenCalled();
    expect(dialog(el)).toBeNull();
    const ticket = el.shadowRoot!.querySelector<HTMLElement & { result: TillSaleResult }>(
      "till-settlement-document-dialog",
    )!;
    expect(ticket.result.invoiceNumber).toBe("F-0007");
    const warning = ticket
      .shadowRoot!.querySelector("till-paid-screen")!
      .querySelector("[slot=message].form-message");
    expect(text(warning)).toContain(money("120.00"));
    expect(text(warning)).toContain(money("50.00"));
    expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(listReads);
  });

  it("reads the order and the held orders again after a payment that leaves some to pay", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { applied: "70.00", tendered: "70.00" },
          { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
        ),
      );
    const el = await retrieved({ takeBillPayment });
    const orderReads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
    const listReads = vi.mocked(api.listWorkingOrders).mock.calls.length;

    await payTheRest(el);

    expect(dialog(el)).not.toBeNull();
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "100.00", "20.00"));
    expect(vi.mocked(api.retrieveWorkingOrder).mock.calls.length).toBeGreaterThan(orderReads);
    expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(listReads);
  });

  it("reads nothing of the counter order when a payment is answered after the operator logged out", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((resolve) => (answer = resolve)),
    );
    const el = await retrieved({ takeBillPayment });
    await payTheRest(el);
    expect(takeBillPayment).toHaveBeenCalledOnce();

    emit(counter(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    const orderReads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
    answer(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
      ),
    );
    await flush(el);

    expect(dialog(el)).toBeNull();
    expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(orderReads);
  });

  it("shows no ticket and reads nothing when the payment that issues the invoice is answered after the next operator signed in", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((resolve) => (answer = resolve)),
    );
    const el = await retrieved({ takeBillPayment });
    await payTheRest(el);
    emit(counter(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    const listReads = vi.mocked(api.listWorkingOrders).mock.calls.length;

    answer(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "120.00", outstanding: "0.00", status: "settled" },
        invoiceOf("120.00"),
      ),
    );
    await flush(el);

    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).toBeNull();
    expect(el.shadowRoot!.querySelector("till-counter-screen")).not.toBeNull();
    expect(api.listWorkingOrders).toHaveBeenCalledTimes(listReads);
  });

  it("holds the next operator's payment until an earlier operator's payment is answered late", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(() => new Promise<BillPaymentResult>((resolve) => (answer = resolve)))
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await retrieved({ takeBillPayment });
    await payTheRest(el);
    const earlier = sent()[0]!.submissionId;
    emit(counter(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
    await payTheRest(el);
    expect(dialog(el)!.busy).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
    expect(takeBillPayment).toHaveBeenCalledOnce();

    answer(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
      ),
    );
    await flush(el);
    expect(dialog(el)!.busy).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
    takeBillPayment.mockResolvedValueOnce(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
      ),
    );
    await payTheRest(el);

    expect(takeBillPayment).toHaveBeenCalledTimes(2);
    expect(sent().at(-1)!.submissionId).not.toBe(earlier);
  });

  it("holds the next operator's payment until an earlier operator's payment is refused", async () => {
    let refuseEarlier: (error: unknown) => void = () => {};
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<BillPaymentResult>((_resolve, reject) => (refuseEarlier = reject)),
      )
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await retrieved({ takeBillPayment });
    await payTheRest(el);
    const earlier = sent()[0]!.submissionId;
    emit(counter(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
    await payTheRest(el);
    expect(dialog(el)!.busy).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
    expect(takeBillPayment).toHaveBeenCalledOnce();

    refuseEarlier({ code: "session.expired", status: 401 });
    await flush(el);
    expect(dialog(el)!.busy).toBe(false);
    expect(paymentStart(el)).not.toBeNull();
    takeBillPayment.mockResolvedValueOnce(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
      ),
    );
    await payTheRest(el);

    expect(takeBillPayment).toHaveBeenCalledTimes(2);
    expect(sent().at(-1)!.submissionId).toBe(earlier);
  });

  it("sends the next operator's same payment under the id of one that got no answer after its operator logged out", async () => {
    let failEarlier: (error: unknown) => void = () => {};
    const takeBillPayment = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<BillPaymentResult>((_resolve, reject) => (failEarlier = reject)),
      )
      .mockResolvedValue(
        takenOf(
          { applied: "70.00", tendered: "70.00" },
          { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
        ),
      );
    const el = await retrieved({ takeBillPayment });
    await payTheRest(el);
    emit(counter(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      failEarlier(new TypeError("Failed to fetch"));
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
    await flush(el);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
    await payTheRest(el);

    const [earlier, next] = sent().map((request) => request.submissionId);
    expect(next).toBe(earlier);
  });

  it("keeps the unexpected extra visible after showing the paid ticket", async () => {
    const el = await retrieved({
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: invoiceOf("120.00"),
        captureWarning: { requestedAmount: "120.00", reportedAmount: "125.00" },
      }),
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([held({ outstanding: "120.00", hasPayments: false })]),
    });
    emit(counter(el), "collect-card", {});
    await flush(el);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).not.toBeNull();
    const receipt = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
    const warning = receipt.shadowRoot!.querySelector("[slot=footer] .form-message");
    expect(text(warning)).toContain(money("120.00"));
    expect(text(warning)).toContain(money("125.00"));
    expect(el.shadowRoot!.querySelector("wt-toast[data-capture-warning]")).toBeNull();
  });

  it("pays a retrieved Counter bill on a reader and starts a new sale from Paid", async () => {
    const el = await retrieved({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue([held({ hasPayments: false, outstanding: "120.00" })]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          workingOrderId: "wo-1",
          received: "0.00",
          payments: [],
          outstanding: "120.00",
        }),
      ),
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: {
          ...invoiceOf("120.00"),
          payment: paymentOf({
            applied: "120.00",
            method: "card",
            entry: "reader",
            tendered: null,
            change: null,
          }),
        },
      }),
    });
    emit(counter(el), "collect-card", {});
    await flush(el);
    expect(api.pay).toHaveBeenCalledOnce();
    expect(api.pay).toHaveBeenCalledWith(expect.objectContaining({ id: "wo-1" }));
    expect(api.takeBillPayment).not.toHaveBeenCalled();
    await page.getByRole("button", { name: "New sale", exact: true }).click({ timeout: 2000 });
    await flush(el);
    expect(counter(el).store.id).not.toBe("wo-1");
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
  });

  it("shows actual reader money and opens payment of the remainder after a short capture", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    onTestFinished(() => page.viewport(viewport.width, viewport.height));
    await page.viewport(1180, 820);
    const warning = {
      provider: "stripe",
      paymentRef: "card-1",
      workingOrderId: "wo-1",
      externalRef: "pi_1",
      requestedAmount: "120.00",
      reportedAmount: "50.00",
    };
    const balance = { ...counterBalance, captureWarning: warning };
    const el = await retrieved({
      pay: vi.fn().mockResolvedValue({ outcome: "partial", balance, captureWarning: warning }),
      getBillBalance: vi.fn().mockResolvedValue(balance),
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValue([held()]),
    });
    emit(counter(el), "collect-card", {});
    await flush(el);
    expect(api.pay).toHaveBeenCalledOnce();
    expect(dialog(el)).not.toBeNull();
    expect(inDialog(el, "[data-amount-pay] wt-top-bar")).toHaveProperty(
      "subtitle",
      `Ana · ${money("70.00")} to pay`,
    );
    expect(text(inDialog(el, "[data-capture-warning]"))).toContain(money("120.00"));
    expect(text(inDialog(el, "[data-capture-warning]"))).toContain(money("50.00"));
    expect(getComputedStyle(inDialog(el, "[data-capture-warning]")!).textAlign).toBe("center");
    expect(payRest(el)).not.toBeNull();
    const edge = counter(el)
      .shadowRoot!.querySelector(".basket-cell")!
      .getBoundingClientRect().left;
    expect(edge).toBeGreaterThan(0);
    expect(dialog(el)!.shadowRoot!.querySelector("wt-dialog")!.panelInset).toBeCloseTo(edge, 0);
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });

  it("says the parked orders could not refresh, not that the sale failed, when they cannot be read after a short capture", async () => {
    const el = await retrieved({
      pay: vi.fn().mockResolvedValue({ outcome: "partial", balance: counterBalance }),
      getBillBalance: vi.fn().mockResolvedValue(counterBalance),
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });

    emit(counter(el), "collect-card", {});
    await flush(el);

    expect(api.pay).toHaveBeenCalledOnce();
    const alertText = text(appRefusal(el));
    expect(alertText).not.toContain(t("sale.unconfirmed"));
    expect(alertText).not.toContain(t("sale.error"));
    expect(
      text(el.shadowRoot!.querySelector('[data-refresh-notice="held"] .refresh-message')),
    ).toBe(t("refresh.held"));
    expect(dialog(el)).not.toBeNull();
  });

  it("offers the bill payment once a card at the reader is refused because another till took a payment first", async () => {
    const el = await retrieved({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValue([held()]),
    });

    emit(counter(el), "collect-card", {});
    await flush(el);

    expect(api.pay).toHaveBeenCalledOnce();
    expect(payRest(el)).not.toBeNull();
  });

  it("keeps the message and the held list as they were when the held list cannot be read after such a refusal", async () => {
    const el = await retrieved({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockRejectedValue(new TypeError("Failed to fetch")),
    });

    emit(counter(el), "confirm-payment", { method: "cash", amount: "120.00" });
    await flush(el);

    expect(text(alertShown(el))).toContain(t("bill.pay_with_bill_payments"));
    expect(payRest(el)).toBeNull();
  });

  it("opens one dialog for two presses, with no items to pick when the order's lines could not be read", async () => {
    const el = await retrieved({
      getTabLines: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });

    expect(api.getBillBalance).toHaveBeenCalledOnce();
    payRest(el)!.click();
    payRest(el)!.click();
    await flush(el);

    expect(el.shadowRoot!.querySelectorAll("till-bill-pay-dialog")).toHaveLength(1);
    expect(dialog(el)!.lines).toEqual([]);
    expect(api.getBillBalance).toHaveBeenCalledTimes(2);
  });

  describe("an edit made to the order in the basket", () => {
    const flan: TillProduct = {
      id: "flan",
      menuItemId: "offer-flan",
      name: "Flan",
      customerName: { es: "Flan casero" },
      pricingUnit: "each",
      unitPrice: "5.00",
      category: null,
      allergens: null,
      menuId: "cat-default",
      menuName: "Carta",
    };

    async function edited(overrides: Record<string, unknown>): Promise<TillApp> {
      const el = await retrieved(overrides);
      counter(el).store.addProduct(flan, "1");
      await flush(el);
      return el;
    }

    it("is saved and refreshes the Counter balance before the dialog opens", async () => {
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
      const el = await edited({ updateWorkingOrder });
      const counterReads = () =>
        vi.mocked(api.getBillBalance).mock.calls.filter(([, options]) => options?.signal);
      expect(counterReads()).toHaveLength(1);

      payRest(el)!.click();
      await flush(el);

      expect(counterReads()).toHaveLength(2);
      expect(updateWorkingOrder).toHaveBeenCalledWith(
        "wo-1",
        expect.objectContaining({ revision: 3 }),
      );
      expect(dialog(el)).not.toBeNull();
    });

    it("that is refused opens no dialog and says so", async () => {
      const el = await edited({
        updateWorkingOrder: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
      });

      payRest(el)!.click();
      await flush(el);

      expect(dialog(el)).toBeNull();
      expect(text(alertShown(el))).toBe(t("sale.error"));
    });

    it("refused because this is no longer the main server says so, in that refusal's words", async () => {
      const el = await edited({
        updateWorkingOrder: vi
          .fn()
          .mockRejectedValue({ code: "fiscal.chain_handed_over", status: 409, nodeId: "this-box" }),
      });

      payRest(el)!.click();
      await flush(el);

      expect(dialog(el)).toBeNull();
      const shown = text(alertShown(el));
      expect(shown).toBe(codeMessage("fiscal.chain_handed_over"));
      expect(shown).not.toBe(t("sale.error"));
    });

    it.each<[string, (el: TillApp) => void]>([
      ["Save", (el) => emit(counter(el), "park-order", {})],
      ["Pay", (el) => payRest(el)!.click()],
    ])(
      "refused at %s because the reopened order's receipt is from an earlier day says so",
      async (_, press) => {
        const updateWorkingOrder = vi
          .fn()
          .mockRejectedValue({ code: "bill.reopened_away", status: 409, workingOrderId: "wo-1" });
        const el = await edited({ updateWorkingOrder });

        press(el);
        await flush(el);

        expect(updateWorkingOrder).toHaveBeenCalledOnce();
        expect(text(alertShown(el))).toBe(codeMessage("bill.reopened_away"));
      },
    );

    it("saved from a copy another till changed opens no dialog", async () => {
      const el = await edited({
        updateWorkingOrder: vi
          .fn()
          .mockRejectedValue({ code: "working_order.out_of_date", status: 409 }),
      });

      payRest(el)!.click();
      await flush(el);

      expect(dialog(el)).toBeNull();
      expect(text(alertShown(el))).toBe(t("held.changed_elsewhere"));
    });

    it("answered after the operator logged out opens no dialog and says nothing", async () => {
      for (const outcome of ["saved", "refused"] as const) {
        let answer: { resolve: (value: unknown) => void; reject: (error: unknown) => void } = {
          resolve: () => {},
          reject: () => {},
        };
        const el = await edited({
          updateWorkingOrder: vi.fn(
            () => new Promise((resolve, reject) => (answer = { resolve, reject })),
          ),
        });
        payRest(el)!.click();
        await flush(el);

        emit(counter(el), "logout");
        await flush(el);
        if (outcome === "saved") answer.resolve({ revision: 4 });
        else answer.reject({ code: "server.internal", status: 500 });
        await flush(el);

        expect(dialog(el)).toBeNull();
        expect(appRefusal(el)).toBeNull();
        cleanupWidgets();
      }
    });
  });

  it("offers the bill payment once the single payment is refused because another till took a payment first", async () => {
    const el = await retrieved({
      listWorkingOrders: vi
        .fn()
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValueOnce([held({ outstanding: "120.00", hasPayments: false })])
        .mockResolvedValue([held()]),
    });
    expect(payRest(el)).toBeNull();

    emit(counter(el), "confirm-payment", { method: "cash", amount: "120.00" });
    await flush(el);

    expect(api.recordSale).toHaveBeenCalledOnce();
    expect(text(alertShown(el))).toContain(t("bill.pay_with_bill_payments"));
    pastEarlyPress();
    payRest(el)!.click();
    await flush(el);
    expect(dialog(el)).not.toBeNull();
  });

  it("lets a Counter order go and reads the held list again when the payment it got no answer for settled it but its receipt cannot be read", async () => {
    let settled = false;
    const getBillBalance = vi.fn(async () =>
      settled
        ? balanceOf({
            workingOrderId: "wo-1",
            status: "settled",
            received: "120.00",
            outstanding: "0.00",
            payments: [
              paymentOf(),
              paymentOf({
                id: "pay-2",
                submissionId: sent()[0]!.submissionId,
                applied: "70.00",
                tendered: "70.00",
              }),
            ],
          })
        : counterBalance,
    );
    const el = await retrieved({
      takeBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      getBillBalance,
      getFiledTicket: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
    });
    await payTheRest(el);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    settled = true;
    await closeBillPay(el);
    const listReads = vi.mocked(api.listWorkingOrders).mock.calls.length;
    payRest(el)!.click();
    await flush(el, 6);

    expect(api.getFiledTicket).toHaveBeenCalledWith("wo-1");
    expect(dialog(el)).toBeNull();
    expect(appRefusal(el)?.textContent).toContain(t("bill_pay.ticket_unread"));
    expect(counter(el).store.id).not.toBe("wo-1");
    expect(counter(el).store.lines).toEqual([]);
    expect(vi.mocked(api.listWorkingOrders).mock.calls.length).toBeGreaterThan(listReads);
  });

  it("retries the same Counter payment from Find bill, drawing no guests field and sending no guests", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await foundCounterBill({ takeBillPayment });
    await type(el, "amount", "70");
    await takeCash(el, { tendered: "70" });
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const first = takeBillPayment.mock.calls.length;

    expect(inDialog(el, '[name="guests"]')).toBeNull();
    takeBillPayment.mockResolvedValueOnce(
      takenOf(
        { applied: "70.00", tendered: "70.00" },
        { workingOrderId: "wo-1", received: "120.00", outstanding: "0.00", status: "settled" },
        invoiceOf("120.00"),
      ),
    );
    await press(el, "[data-pay-confirm]");

    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(first + 1);
    expect(new Set(sent().map((request) => request.submissionId)).size).toBe(1);
    for (const request of sent()) expect(request).not.toHaveProperty("guestCount");
    expect(sent()[first]).toEqual(sent()[0]);
  });

  it("saves a counter order's full invoice choice and sends one payment", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { applied: "70.00", tendered: "70.00" },
          { workingOrderId: "wo-1", received: "120.00", outstanding: "0.00", status: "settled" },
          invoiceOf("120.00"),
        ),
      );
    const el = await retrieved({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, formFactor: counterFormFactor, fullInvoices: true }),
      takeBillPayment,
      setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 4 }),
    });
    emit(counter(el), "choose-invoice");
    await flush(el);
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ann Walker",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await flush(el);
    payRest(el)!.click();
    await flush(el);
    await takeCash(el, { tendered: "70" });

    expect(api.setOrderInvoiceChoice).toHaveBeenCalledWith(
      "wo-1",
      expect.objectContaining({
        invoiceType: "F1",
        recipient: expect.objectContaining({ taxId: "12345678Z", legalName: "Ann Walker" }),
      }),
    );
    expect(sent()).toHaveLength(1);
  });

  it.each([
    ["the rest", null],
    ["an amount", "30"],
  ] as const)(
    "takes %s in cash at the Counter on one press with one check and one take",
    async (_, amount) => {
      const taken = deferred<unknown>();
      const el = await retrieved({
        previewBillPayment: vi.fn().mockResolvedValue(cash(amount ?? "70.00", "0.00")),
        takeBillPayment: vi.fn(() => taken.promise),
      });
      payRest(el)!.click();
      await flush(el);
      if (amount !== null) {
        await choosePayWay(el, "contribution");
        await type(el, "amount", amount);
        // The payer’s receipt is chosen on the amount screen, before Cash.
        await expect
          .poll(() => inDialog(el, "[data-amount-receipt] wt-segmented-control"))
          .not.toBeNull();
        await answerOwnReceipt(el, "no");
      }
      const tendered = amount ?? "70";
      await typeCash(el, tendered);
      const checks = vi.mocked(api.previewBillPayment).mock.calls.length;
      await press(el, "[data-pay-continue]");

      await expect.poll(() => sent().length).toBe(1);
      expect(inDialog(el, "[data-cash-pay]")).not.toBeNull();
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
      taken.resolve(
        takenOf(
          { applied: amount ?? "70.00", tendered: amount ?? "70.00" },
          { workingOrderId: "wo-1", received: "100.00", outstanding: "20.00" },
        ),
      );
      await flush(el);
      const expectedEdit = null;
      const way =
        amount === null ? { kind: "share", shareOf: 1 } : { kind: "contribution", amount };
      expect(vi.mocked(api.previewBillPayment).mock.calls.slice(checks)).toEqual([
        [
          "wo-1",
          { expectedEdit, ...way, method: "cash", tendered },
          { signal: expect.any(AbortSignal) },
        ],
      ]);
      expect(sent()).toEqual([
        {
          expectedEdit,
          ...way,
          method: "cash",
          tendered,
          applied: amount ?? "70.00",
          tip: "0.00",
          submissionId: expect.any(String),
          shownInvoice: null,
        },
      ]);
    },
  );

  it("keeps a retrieved table bill's editing observation when paying it at the Counter", async () => {
    const el = await retrieved({});
    const expectedEdit = { billId: "wo-1", editorVersion: 7, draftId: null, draftRevision: null };
    const stored = await api.retrieveWorkingOrder("wo-1");
    vi.mocked(api.retrieveWorkingOrder).mockResolvedValue({ ...stored, expectedEdit });
    vi.mocked(api.listWorkingOrders).mockResolvedValue([held({ partyId: "v1" })]);
    emit(counter(el), "retrieve-order", { id: "wo-1" });
    await flush(el);
    payRest(el)!.click();
    await flush(el);
    await type(el, "tendered", "70");
    await press(el, "[data-pay-continue]");
    expect(api.previewBillPayment).toHaveBeenCalledWith(
      "wo-1",
      expect.objectContaining({ expectedEdit }),
      { signal: expect.any(AbortSignal) },
    );
  });
});

describe("till-app: paying a bill in parts", () => {
  function twoContributions() {
    let latest = balanceOf();
    const first = paymentOf({ applied: "50.00", tendered: "50.00" });
    const second = paymentOf({ id: "pay-2", applied: "70.00", tendered: "70.00" });
    const answers = [
      takenOf(first, { received: "50.00", outstanding: "70.00", payments: [first] }),
      takenOf(
        second,
        { received: "120.00", outstanding: "0.00", status: "settled", payments: [first, second] },
        invoiceOf("120.00"),
      ),
    ];
    return {
      takeBillPayment: vi.fn(async () => {
        const answer = answers.shift()!;
        latest = answer.balance;
        return answer;
      }),
      previewBillPayment: vi.fn(async (_id: string, ask: BillPaymentAsk) => {
        const applied =
          ask.amount === undefined ? latest.outstanding : Number(ask.amount).toFixed(2);
        return ask.method === "card"
          ? { ...cash(applied, "0.00"), charged: applied, change: null }
          : cash(applied, "0.00");
      }),
      getBillBalance: vi.fn(async () => latest),
      getPartyBills: vi.fn(async () => [
        billOf({
          outstanding: latest.outstanding,
          hasPayments: latest.received !== "0.00",
        }),
      ]),
    };
  }

  async function contribute(el: TillApp, amount: string): Promise<void> {
    await type(el, "amount", amount);
    await type(el, "tendered", amount);
    await press(el, "[data-pay-continue]");
  }

  const guestsField = (el: TillApp) =>
    inDialog(el, '[name="guests"]') as unknown as { value: string } | null;

  it("the contribution that completes the bill draws no guests field and sends no guestCount key", async () => {
    const { el } = await mountApp(twoContributions());
    await openTable(el);
    await openDialog(el, "contribution");

    await contribute(el, "50");
    await press(el, "[data-pay-rest]");
    await type(el, "amount", "70");
    await type(el, "tendered", "70");
    expect(guestsField(el)).toBeNull();
    expect(sent()).toHaveLength(1);
    await press(el, "[data-pay-continue]");

    expect(sent()).toHaveLength(2);
    expect(sent()[1]).not.toHaveProperty("guestCount");
  });
});

describe("till-app: the owner's split after a contribution", () => {
  it("moves two items to a bill of their own, pays it with its invoice at once, and leaves the original owing €40.00 with €50.00 still applied", async () => {
    const contribution = paymentOf({ applied: "50.00" });
    const original = { tabLines: [paella, chuleton, ensalada] };
    const moved = [
      line({ lineNo: 1, name: "Cake", unitPriceGross: "12.00", id: "line-t" }),
      line({ lineNo: 2, name: "Wine", unitPriceGross: "18.00", id: "line-v" }),
    ];
    let split = false;
    const newBill = billOf({
      workingOrderId: "wo-check",
      billNumber: 2,
      total: "30.00",
      outstanding: "30.00",
    });
    const getPartyBills = vi.fn(async () =>
      split
        ? [billOf({ total: "90.00", outstanding: "40.00", hasPayments: true }), newBill]
        : [billOf({ outstanding: "70.00", hasPayments: true })],
    );
    const getTabLines = vi.fn(async (billId: string) => ({
      lines: billId === "wo-check" ? moved : split ? original.tabLines : bill120,
      revision: 0,
    }));
    const getBillBalance = vi.fn(async (billId: string) =>
      billId === "wo-check"
        ? balanceOf({ workingOrderId: "wo-check", total: "30.00", outstanding: "30.00" })
        : balanceOf({
            total: split ? "90.00" : "120.00",
            received: "50.00",
            outstanding: split ? "40.00" : "70.00",
            payments: [contribution],
          }),
    );
    const moveDishes = vi.fn(async () => {
      split = true;
      return { billId: "wo-check" };
    });
    const takeBillPayment = vi.fn().mockResolvedValue(
      takenOf(
        { kind: "share", applied: "30.00", tendered: "30.00" },
        {
          workingOrderId: "wo-check",
          total: "30.00",
          received: "30.00",
          outstanding: "0.00",
          status: "settled",
        },
        invoiceOf("30.00"),
      ),
    );
    const { el } = await mountApp({
      getPartyBills,
      getTabLines,
      getBillBalance,
      moveDishes,
      previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
      takeBillPayment,
      getTablesState: vi
        .fn()
        .mockResolvedValue([heldTable({ billCount: 2, outstanding: "70.00" })]),
    });
    const order = await openTable(el);

    emit(order, "move-dishes", { lineIds: ["line-4", "line-5"], toBillId: null });
    await flush(el);
    expect(tableOrder(el).orderId).toBe("wo-check");
    await openDialog(el, "items");
    await pressPayDish(el, 1);
    await pressPayDish(el, 2);
    await takeCash(el, { tendered: "30" });

    expect(takeBillPayment.mock.calls[0]![0]).toBe("wo-check");
    const ticket = el.shadowRoot!.querySelector<HTMLElement & { result: TillSaleResult }>(
      "till-settlement-document-dialog",
    )!;
    expect(ticket.result.total).toBe("30.00");

    emit(ticket, "settlement-close");
    await flush(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    const back = await (async () => {
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
      const screen = tableOrder(el);
      return screen;
    })();
    expect(back.orderId).toBe("wo-4");
    expect(text(back.shadowRoot!.querySelector("[data-bill-totals] [data-last]"))).toBe(
      `${t("bill_pay.outstanding")} ${money("40.00")}`,
    );
    await openDialog(el, "rest");
    expect(shownBalance(el)).toEqual(balanceShows("90.00", "50.00", "40.00"));
  });
});

describe("till-app: a venue that takes no tips", () => {
  const noTips = { getTill: vi.fn().mockResolvedValue({ ...till, tipsEnabled: false }) };

  it("asks for no tip on a card and shows the most the other card machine can charge", async () => {
    const previewBillPayment = vi
      .fn()
      .mockRejectedValue({ code: "bill.tip_not_allowed", status: 422, chargeable: "30.00" });
    const { el } = await mountApp({ ...noTips, previewBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "150");
    await reviewAmount(el);
    expect(inDialog(el, "[data-quiet-pay-tip]")).toBeNull();
    await choosePayMethod(el, "manual");
    expect(inDialog(el, '[name="cardTip"]')).toBeNull();

    expect(previewBillPayment).toHaveBeenCalledWith(
      "wo-4",
      {
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        kind: "contribution",
        amount: "150",
        method: "card",
      },
      { signal: expect.any(AbortSignal) },
    );
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error)
      .toBe(t("bill_pay.chargeable").replace("{amount}", money("30.00")));
    expect(inDialog(el, '.quiet-pay-controls > p[role="status"]')).toBeNull();
    expect(inDialog(el, "[data-pay-continue]")!.disabled).toBe(true);
    expect(sent()).toEqual([]);
  });

  it("gives all the change back in a venue that takes no tips", async () => {
    const { el } = await mountApp({
      ...noTips,
      takeBillPayment: vi.fn(() => new Promise(() => {})),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await answerOwnReceipt(el, "no");
    await type(el, "tendered", "50");
    await expect
      .poll(() => text(inDialog(el, "[data-pay-continue]")))
      .toBe(
        t("bill_pay.cash_took")
          .replace("{tendered}", money("50"))
          .replace("{change}", money("10.00")),
      );
    await press(el, "[data-pay-continue]");

    await expect.poll(() => sent().length).toBe(1);
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(sent()[0]).toMatchObject({ method: "cash", tendered: "50", tip: "0.00" });
    expect(sent()[0]).not.toHaveProperty("addedTip");
  });
});

describe("till-app: a bill payment on the card reader", () => {
  const readers = [
    { id: "5b1c3a52-0000-4000-8000-000000000001", name: "Bar", provider: "stripe_terminal" },
    { id: "5b1c3a52-0000-4000-8000-000000000002", name: "Terrace", provider: "stripe_terminal" },
  ];
  const withReader = {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "stripe_terminal",
      capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
      activeReaders: readers,
      defaultReaderId: readers[0]!.id,
    }),
    // Pay's device sheet shows the till holding Terrace, and Charge names it.
    getDeviceEquipment: vi
      .fn()
      .mockResolvedValue(
        equipmentWith(equipmentItem(readers[1]!.id, readers[1]!.name, { provider: "stripe" })),
      ),
  };
  const cardPreview: AllocationPreview = {
    kind: "allocated",
    applied: "40.00",
    tip: "0.00",
    change: null,
    charged: "40.00",
  };
  const onReader = (
    outcome: BillPaymentResult["outcome"],
    state: BillPaymentView["state"],
    balance: Partial<BillBalance>,
  ): BillPaymentResult => ({
    ...takenOf({ method: "card", applied: "40.00", tendered: null, change: null, state }, balance),
    outcome,
  });

  it("a lost Charge releases the amount on automatic check", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const checkBillReaderPayment = vi.fn().mockRejectedValue({ code: "not_received" });
    const { el } = await mountApp({
      ...withReader,
      takeBillPayment,
      checkBillReaderPayment,
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await readyBillCharge(el);
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => inDialog(el, "wt-form-actions")?.error).toBe("Payment request failed.");
    expect(checkBillReaderPayment).toHaveBeenCalledWith(
      "wo-4",
      takeBillPayment.mock.calls[0]![1].submissionId,
      expect.objectContaining({ closeIfMissing: true }),
    );
    expect(inDialog(el, "[data-quiet-pay-card]")?.textContent).toContain(money("40.00"));
    expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
  });

  describe("refused by the till itself while no box answers", () => {
    /** A real client behind the router's refusal. The box goes silent before the confirm, or, with
     * `earlierUnanswered`, during the first attempt, which then gets no answer. */
    async function payWhileSilent(method: "cash" | "card", earlierUnanswered: boolean) {
      let answering = true;
      const router = new ServerRouter({
        origin: "https://deli.test",
        fetchImpl: async () => {
          if (!answering) throw new TypeError("Failed to fetch");
          return Response.json({ acceptingSales: true, term: 1 });
        },
      });
      await router.probeNow();
      const checking = earlierUnanswered && method === "card";
      const wire = vi.fn<typeof fetch>(async (url, init) => {
        if (earlierUnanswered && wire.mock.calls.length === 1) {
          answering = false;
          await router.probeNow();
          throw new TypeError("Failed to fetch");
        }
        if (checking) {
          if (String(url).endsWith("/check")) return Response.json({ billId: "wo-4" });
          if (init?.method === "GET")
            return Response.json(
              balanceOf({
                received: "40.00",
                outstanding: "80.00",
                payments: [
                  cardPaymentOf({ applied: "40.00", submissionId: sent()[0]!.submissionId }),
                ],
              }),
            );
        }
        return Response.json(
          method === "cash"
            ? takenOf(
                { applied: "40.00", change: "10.00" },
                { received: "40.00", outstanding: "80.00" },
              )
            : onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        );
      });
      const client = new RealTillApi("", withServerTarget(wire, router));
      const takeBillPayment = vi.fn(client.takeBillPayment.bind(client));
      const checkBillReaderPayment = vi.fn(client.checkBillReaderPayment.bind(client));
      const { el } = await mountApp({
        takeBillPayment,
        checkBillReaderPayment,
        ...(method === "card"
          ? { ...withReader, previewBillPayment: vi.fn().mockResolvedValue(cardPreview) }
          : {}),
      });
      await openTable(el);
      await openDialog(el, "contribution");
      await type(el, "amount", "40");
      if (method === "cash") await type(el, "tendered", "50");
      else await choosePayMethod(el, "card");
      if (method === "card") await readyBillCharge(el);
      if (!earlierUnanswered) {
        answering = false;
        await router.probeNow();
      }
      await takeBillPaymentFromDialog(el);
      const last = checking ? checkBillReaderPayment : takeBillPayment;
      const attempts = earlierUnanswered && !checking ? 2 : 1;
      await expect.poll(() => last.mock.calls.length, { timeout: 5_000 }).toBe(attempts);
      await expect(last.mock.results[attempts - 1]!.value).rejects.toEqual({
        code: "server.waiting_sales",
        status: 503,
      });
      await expect.poll(() => inDialog(el, "wt-form-actions")?.error ?? "").not.toBe("");
      const said = inDialog(el, "wt-form-actions")!.error;
      const reachedBox = wire.mock.calls.length;

      answering = true;
      await router.probeNow();
      if (earlierUnanswered) await press(el, "[data-pay-confirm]");
      else await takeBillPaymentFromDialog(el);
      await expect.poll(() => last.mock.calls.length).toBe(attempts + 1);
      if (checking) {
        await expect.poll(() => paidScreen(el)?.sentence).toBe("€40.00 by card");
        expect(paidScreen(el)?.subtitle).toBe(`Bill 1 · ${money("80.00")} left`);
      } else await expect.poll(() => text(inDialog(el, "[data-pay-taken]"))).not.toBe("");
      const ids = sent().map((request) => request.submissionId);
      if (checking) {
        expectReaderChecks(api, 2);
        expect(wire.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
          ["https://deli.test/api/working-orders/wo-4/payments", "POST"],
          [`https://deli.test/api/working-orders/wo-4/payments/${ids[0]}/check`, "POST"],
          ["https://deli.test/api/working-orders/wo-4/payments", "GET"],
        ]);
      } else expect(checkBillReaderPayment).not.toHaveBeenCalled();
      return { said, reachedBox, ids, wire };
    }

    it.each(["cash", "card"] as const)(
      "says no box is taking sales for a first %s attempt, which never left the till, and sends it with the same id once one answers",
      async (method) => {
        const { said, reachedBox, ids, wire } = await payWhileSilent(method, false);
        expect(reachedBox).toBe(0);
        expect(said).toBe(codeMessage("server.waiting_sales"));
        expect(said).not.toBe(t("bill_pay.unconfirmed"));
        expect(new Set(ids).size).toBe(1);
        expect(wire).toHaveBeenCalledTimes(1);
      },
    );

    it.each(["cash", "card"] as const)(
      "keeps a %s payment unconfirmed when an earlier attempt got no answer, and checks it under the same id",
      async (method) => {
        const { said, reachedBox, ids, wire } = await payWhileSilent(method, true);
        expect(reachedBox).toBe(1);
        expect(said).toBe(t("bill_pay.unconfirmed"));
        expect(new Set(ids).size).toBe(1);
        expect(wire).toHaveBeenCalledTimes(method === "card" ? 3 : 2);
      },
    );
  });

  /** The box's card quote: the amount asked for, or, for the whole bill, what `outstanding` says. */
  const cardQuote = (outstanding: () => string) =>
    vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      const applied = ask.amount === undefined ? outstanding() : Number(ask.amount).toFixed(2);
      return { ...cardPreview, applied, charged: applied };
    });

  async function takeOnReader(
    reply: () => Promise<unknown>,
    overrides: Record<string, unknown> = {},
  ) {
    const { el } = await mountApp({
      ...withReader,
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      ...readerReplies(reply),
      ...overrides,
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    return el;
  }

  it.each([
    { code: "server.internal", status: 502 },
    { code: "server.internal", status: 404 },
    { status: 500 },
    {},
  ])(
    "A1399: keeps the same complete card confirmation after an uncertain server answer %j",
    async (error) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce(error)
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        )
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "80.00", outstanding: "40.00" }),
        );
      const el = await takeOnReader(takeBillPayment);

      expect(dialog(el)!.confirmationLocked).toBe(true);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      expect(inDialog(el, "[data-pay-confirm]")!.textContent).toContain(t("bill_pay.recheck"));
      expect(sent()).toHaveLength(1);

      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 1);
      expect(dialog(el)!.confirmationLocked).toBe(true);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));

      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 2);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));

      await type(el, "amount", "40");
      await takeBillPaymentFromDialog(el);
      expect(sent()).toHaveLength(2);
      expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
      expect(sent()[1]!.amount).toBe(sent()[0]!.amount);
    },
  );

  it.each(["lost request", "server error"])(
    "keeps checking the original reader submission when the box has no record after a %s",
    async (failure) => {
      const lost = failure === "lost request";
      const el = await takeOnReader(
        vi
          .fn()
          .mockRejectedValueOnce(
            lost ? new TypeError("Failed to fetch") : { code: "server.internal", status: 502 },
          )
          .mockResolvedValueOnce(undefined)
          .mockResolvedValueOnce(
            onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
          ),
      );
      if (lost) await expect.poll(() => dialog(el)?.busy, { timeout: 10_000 }).toBe(false);
      else await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 1);
      expect(dialog(el)!.confirmationLocked).toBe(true);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 2);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    },
  );

  it("A1399: checks a cash payment under its original id after a server error", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal", status: 502 })
      .mockResolvedValueOnce(takenOf({}, { received: "40.00", outstanding: "80.00" }));
    const { el } = await mountApp({ takeBillPayment });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "40" });
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));

    await press(el, "[data-pay-confirm]");
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toEqual(sent()[0]);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it("keeps the reader Stop and charged-card advice usable before covering the till", async () => {
    let refuse!: (error: unknown) => void;
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((_, reject) => (refuse = reject)),
    );
    const cancelBillReaderPayment = vi.fn().mockResolvedValue({ outcome: "requested" });
    const equipment = equipmentWith(
      equipmentItem(readers[0]!.id, readers[0]!.name, { provider: "sumup" }),
    );
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipment);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const el = await takeOnReader(takeBillPayment, {
      getDeviceEquipment,
      cancelBillReaderPayment,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "sumup_cloud",
        capabilities: ["print-receipt", "integrated-card-payment"],
        activeReaders: readers.map((reader) => ({ ...reader, provider: "sumup_cloud" })),
        defaultReaderId: readers[0]!.id,
      }),
    });
    const diskWindow = () => el.shadowRoot!.querySelector("wt-stop-screen");
    getDeviceEquipment.mockResolvedValue({
      ...equipment,
      notices: [diskFullNotice],
    });
    await pollDiskNotice(el);
    expect(diskWindow()).toBeNull();
    const stop = inDialog(el, "[data-pay-cancel-reader]")!;
    await userEvent.click(stop.shadowRoot!.querySelector("button")!);
    expect(cancelBillReaderPayment).toHaveBeenCalledOnce();
    refuse({ code: "sale.charged_not_recorded", reason: "disk_full", status: 507 });
    await vi.waitFor(() =>
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full")),
    );
    expectCheckAgainWithoutLink(el);
    expect(diskWindow()).toBeNull();
    await closeBillPay(el);
    await vi.waitFor(() =>
      expect(diskWindow()?.shadowRoot?.querySelector("dialog:modal")).toBeTruthy(),
    );
  });

  it("keeps Open recovery beside Check again when a charged card's refusal names a recovery page", async () => {
    const el = await takeOnReader(
      vi.fn().mockRejectedValue({
        code: "sale.charged_not_recorded",
        reason: "issuance_refused",
        recoveryUrl: "/recovery/fiscal-conflict",
        status: 409,
      }),
    );

    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    expect(inDialog(el, "a[data-recovery]")?.getAttribute("href")).toBe(
      "/recovery/fiscal-conflict",
    );
  });

  it("A1399: keeps known-charge advice while checking the same payment after a full disk", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "sale.charged_not_recorded",
        reason: "disk_full",
        status: 507,
      })
      .mockResolvedValueOnce(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const el = await takeOnReader(takeBillPayment);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(sent()).toHaveLength(1);
    expectCheckAgainWithoutLink(el);

    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 1);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it("A1399: a pending balance row does not erase known-charge advice", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "sale.charged_not_recorded",
        reason: "disk_full",
        status: 507,
      })
      .mockResolvedValueOnce(
        onReader("pending", "pending", { reserved: "40.00", outstanding: "80.00" }),
      )
      .mockResolvedValueOnce(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const getBillBalance = vi.fn(async () => {
      const original = sent().at(-1);
      return original === undefined
        ? balanceOf()
        : balanceOf({
            reserved: "40.00",
            outstanding: "80.00",
            payments: [
              paymentOf({
                submissionId: original.submissionId,
                method: "card",
                entry: "reader",
                state: "pending",
                applied: "40.00",
                tip: "0.00",
                tendered: null,
                change: null,
              }),
            ],
          });
    });
    const el = await takeOnReader(takeBillPayment, { getBillBalance });

    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
    expect(dialog(el)!.confirmationLocked).toBe(true);
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 1);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 2);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it.each([
    { code: "payment.provider_credential_rejected", status: 400 },
    { code: "clock.unusable", status: 409 },
  ])("A1399: a coded refusal with a pending row holds that submission %j", async (error) => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(
        onReader("pending", "pending", { reserved: "40.00", outstanding: "80.00" }),
      )
      .mockResolvedValueOnce(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      )
      .mockResolvedValueOnce(
        onReader("received", "received", { received: "80.00", outstanding: "40.00" }),
      );
    const getBillBalance = vi.fn(async () => {
      const original = sent().at(-1);
      return original === undefined
        ? balanceOf()
        : balanceOf({
            reserved: "40.00",
            outstanding: "80.00",
            payments: [
              paymentOf({
                submissionId: original.submissionId,
                method: "card",
                entry: "reader",
                state: "pending",
                applied: "40.00",
                tip: "0.00",
                tendered: null,
                change: null,
              }),
            ],
          });
    });
    const el = await takeOnReader(takeBillPayment, { getBillBalance });
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
    expectCheckAgainWithoutLink(el);
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 1);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(confirmationLine(el)).toBe(
      `${t("card.payment_unconfirmed")} ${t("bill_pay.recheck_or_manager")}`,
    );
    expectCheckAgainWithoutLink(el);
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 2);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    await type(el, "amount", "40");
    await takeBillPaymentFromDialog(el);
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
  });

  it.each([
    ["phone", "a table's card"],
    ["wide till", "a table's card"],
    ["phone", "the card for a dish added to a reopened bill whose new customer waits"],
  ])(
    "on a %s, opens Paid and asks for one print when Check again finds %s approved after Back",
    async (device, card) => {
      const waits = card !== "a table's card";
      const [applied, before] = waits ? ["20.00", "100.00"] : ["120.00", "0.00"];
      const earlier = waits ? [paymentOf({ applied: before, tendered: before })] : [];
      const issued = { ...invoiceOf("120.00"), invoiceType: waits ? "F1" : "F2" } as const;
      // Holds the till's own recheck, so that only the press asks.
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => void vi.useRealTimers());
      if (device === "wide till") {
        await pageAt(1024, 768);
        onTestFinished(resetPage);
      }
      const answer = (state: "pending" | "received") => {
        const { submissionId } = sent()[0]!;
        const payment = cardPaymentOf({ id: "late", submissionId, applied, tip: "0.00", state });
        const held =
          state === "pending"
            ? ({ received: before, reserved: applied } as const)
            : ({ received: "120.00", status: "settled" } as const);
        const balance = balanceOf({
          outstanding: "0.00",
          ...held,
          payments: [...earlier, payment],
        });
        return { outcome: state === "pending" ? "timeout" : state, payment, balance };
      };
      const printReceipt = vi.fn().mockResolvedValue(undefined);
      const { el } = await mountApp({
        ...withReader,
        smallScreen: device === "phone",
        previewBillPayment: vi.fn().mockResolvedValue({ ...wholeCard, applied, charged: applied }),
        takeBillPayment: vi.fn(async () => answer("pending")),
        checkBillReaderPayment: vi.fn(async () => answer("received")),
        getBillBalance: vi.fn(async () =>
          sent().length === 0
            ? balanceOf({ received: before, outstanding: applied, payments: earlier })
            : answer("pending").balance,
        ),
        ...(waits && {
          getPartyBills: vi
            .fn()
            .mockResolvedValue([
              billOf({ outstanding: applied, hasPayments: true, reopened: true }),
            ]),
        }),
        getFiledTicket: vi.fn().mockResolvedValue(issued),
        printReceipt,
      });
      await openTable(el);
      await openDialog(el, "rest");
      await takeBillPaymentFromDialog(el);
      await expect.poll(() => dialog(el)?.busy).toBe(false);
      await closeBillPay(el);
      await openDialog(el, "rest");
      expect(printReceipt).not.toHaveBeenCalled();

      const check = inDialog(el, "[data-quiet-pay-card]")!;
      expect(text(check)).toBe("Check again");
      check.click();

      const paid = () => el.shadowRoot!.querySelector("till-settlement-document-dialog");
      await expect.poll(() => paid()?.shadowRoot!.querySelector("till-paid-screen")).toBeTruthy();
      expect(dialog(el)).toBeNull();
      emit(paid()!, "settlement-close");
      await flush(el);
      expect(printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
      expect(sent()).toHaveLength(1);
    },
  );

  it("a payment Check again left pending still offers a manager once Pay is opened again", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "sale.charged_not_recorded", reason: "partial_refund" })
      .mockResolvedValueOnce(
        onReader("pending", "pending", { reserved: "40.00", outstanding: "80.00" }),
      );
    const el = await takeOnReader(takeBillPayment);
    const charged = t("bill_pay.charged_not_recorded");
    expect(confirmationLine(el)).toBe(charged);
    await press(el, "[data-pay-confirm]");
    expect(confirmationLine(el)).toBe(`${charged} ${t("bill_pay.recheck_or_manager")}`);

    await closeBillPay(el);
    await openDialog(el, "share");

    expect(confirmationLine(el)).toBe(`${charged} ${t("bill_pay.recheck_or_manager")}`);
    expectCheckAgainWithoutLink(el);
  });

  it("a later answer that the charged card cannot be recorded for another cause replaces the full disk, and offers a manager", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "sale.charged_not_recorded", reason: "disk_full" })
      .mockRejectedValue({ code: "sale.charged_not_recorded", reason: "issuance_refused" });
    const el = await takeOnReader(takeBillPayment);
    expect(confirmationLine(el)).toBe(t("sale.charged_disk_full"));

    await press(el, "[data-pay-confirm]");

    expect(confirmationLine(el)).toBe(
      `${t("bill_pay.charged_not_recorded")} ${t("bill_pay.recheck_or_manager")}`,
    );
  });

  it("A1399: a cash full-disk refusal without a row keeps the form unlocked", async () => {
    const { el } = await mountApp({
      takeBillPayment: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "40" });
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.disk_full"));
    expect(paymentStart(el)).not.toBeNull();
  });

  it("A1399: reopening a held payment keeps its known-charge advice", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue({
      code: "sale.charged_not_recorded",
      reason: "disk_full",
      status: 507,
    });
    const el = await takeOnReader(takeBillPayment);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));

    await closeBillPay(el);
    expect(dialog(el)).toBeNull();
    await openDialog(el, "share");

    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
    expect(sent()).toHaveLength(1);
  });

  it.each([
    { code: "server.internal", status: 500 },
    { code: "storage.disk_full", status: 507 },
  ])("A1399: a failed recheck cannot replace an earlier known-charge warning %j", async (error) => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "sale.charged_not_recorded",
        reason: "disk_full",
        status: 507,
      })
      .mockRejectedValueOnce(error);
    const el = await takeOnReader(takeBillPayment);
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 1);
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
  });

  it.each([
    ["clock_unusable", "bill_pay.charged_clock_unusable"],
    ["clock_unconfirmed", "bill_pay.charged_clock_unconfirmed"],
  ] as const)(
    "A1399: a charged clock stop retains its cause through a recheck: %s",
    async (reason, key) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({ code: "sale.charged_not_recorded", reason, status: 409 })
        .mockRejectedValueOnce({ code: "server.internal", status: 500 });
      const el = await takeOnReader(takeBillPayment);
      const expected = t(key);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(expected);
      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 1);
      expect(dialog(el)!.confirmationLocked).toBe(true);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(expected);
      expectCheckAgainWithoutLink(el);
    },
  );

  it.each(["reader.not_held", "reader.payment_in_progress", "device.profile_changed"])(
    "A1399: a known charge keeps its pending hold after a recheck refused %s",
    async (code) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({
          code: "sale.charged_not_recorded",
          reason: "disk_full",
          status: 507,
        })
        .mockRejectedValueOnce({ code, status: 409 })
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        );
      const getBillBalance = vi.fn(async () => {
        const original = sent()[0];
        return original === undefined
          ? balanceOf()
          : balanceOf({
              reserved: "40.00",
              outstanding: "80.00",
              payments: [
                paymentOf({
                  submissionId: original.submissionId,
                  method: "card",
                  entry: "reader",
                  state: "pending",
                  applied: "40.00",
                  tip: "0.00",
                  tendered: null,
                  change: null,
                }),
              ],
            });
      });
      const el = await takeOnReader(takeBillPayment, { getBillBalance });
      await press(el, "[data-pay-confirm]");
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.charged_disk_full"));
      expect(dialog(el)!.confirmationLocked).toBe(true);
      expectReaderChecks(api, 1);
      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 2);
      expect(dialog(el)!.confirmationLocked).toBe(false);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    },
  );

  it("A1399: a received balance row ends a known-charge hold without another send", async () => {
    let received = false;
    const getBillBalance = vi.fn(async () => {
      const original = sent()[0];
      return original === undefined
        ? balanceOf()
        : balanceOf({
            received: received ? "40.00" : "0.00",
            reserved: received ? "0.00" : "40.00",
            outstanding: "80.00",
            payments: [
              paymentOf({
                submissionId: original.submissionId,
                method: "card",
                entry: "reader",
                state: received ? "received" : "pending",
                applied: "40.00",
                tip: "0.00",
                tendered: null,
                change: null,
              }),
            ],
          });
    });
    const el = await takeOnReader(
      vi
        .fn()
        .mockRejectedValue({ code: "sale.charged_not_recorded", reason: "disk_full", status: 507 }),
      { getBillBalance },
    );
    expect(dialog(el)!.confirmationLocked).toBe(true);
    received = true;
    await closeBillPay(el);
    await openDialog(el, "contribution");
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(inDialog(el, "wt-form-actions")!.error).toBe("");
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    expect(sent()).toHaveLength(1);
  });

  async function knownChargeCompleted(
    getFiledTicket: unknown,
    overrides: Record<string, unknown> = {},
  ) {
    let received = false;
    const older = paymentOf({
      id: "older-payment",
      submissionId: "older-submission",
      applied: "80.00",
    });
    const getBillBalance = vi.fn(async () => {
      const original = sent()[0];
      return balanceOf({
        status: received ? "settled" : "open",
        received: received ? "120.00" : "80.00",
        reserved: original !== undefined && !received ? "40.00" : "0.00",
        outstanding: original === undefined ? "40.00" : "0.00",
        payments:
          original === undefined
            ? [older]
            : [
                older,
                paymentOf({
                  id: "original-payment",
                  submissionId: original.submissionId,
                  method: "card",
                  entry: "reader",
                  state: received ? "received" : "pending",
                  applied: "40.00",
                  tip: "0.00",
                  tendered: null,
                  change: null,
                }),
              ],
      });
    });
    const el = await takeOnReader(
      vi
        .fn()
        .mockRejectedValue({ code: "sale.charged_not_recorded", reason: "disk_full", status: 507 }),
      { getBillBalance, getFiledTicket, ...overrides },
    );
    expect(dialog(el)!.confirmationLocked).toBe(true);
    return {
      el,
      async finish() {
        received = true;
        await closeBillPay(el);
        await openDialog(el, "share", "settling");
      },
    };
  }

  it("A1399: a fully settled known charge reads its ticket without a card resend", async () => {
    const getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("120.00"));
    const equipmentAt = (reader: (typeof readers)[number]) => {
      const equipment = equipmentWith(
        equipmentItem(reader.id, reader.name, { provider: "stripe" }),
      );
      return {
        ...equipment,
        roles: [...equipment.roles, roleOf("payment_slip", equipmentItem("slips", "Slips"), [])],
      };
    };
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentAt(readers[1]!));
    const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
    const { el, finish } = await knownChargeCompleted(getFiledTicket, {
      getDeviceEquipment,
      printPaymentSlip,
    });
    getDeviceEquipment.mockResolvedValue(equipmentAt(readers[0]!));
    await finish();
    expect(dialog(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).not.toBeNull();
    await expect
      .element(page.getByText(`${money("40.00")} by card`), { timeout: 2000 })
      .toBeVisible();
    await expect.element(page.getByText("Card · Terrace"), { timeout: 2000 }).toBeVisible();
    await page.getByRole("button", { name: "Print payment slip" }).click({ timeout: 2000 });
    await expect
      .element(page.getByText("Slip sent to the printer"), { timeout: 2000 })
      .toBeVisible();
    expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "original-payment");
    expect(getFiledTicket).toHaveBeenCalledWith("wo-4");
    expect(sent()).toHaveLength(1);
  });

  it("A1399: a settled known charge stays recorded when reading its receipt fails", async () => {
    const { el, finish } = await knownChargeCompleted(
      vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
    );
    await finish();
    expect(dialog(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
        "till-settlement-document-dialog",
      ),
    ).toBeNull();
    expect(appRefusal(el)?.textContent).toContain(t("bill_pay.ticket_unread"));
    expect(sent()).toHaveLength(1);
  });

  it.each(["received", "refused"] as const)(
    "A1399: a receipt read answered %s after another sign-in stays off that screen",
    async (outcome) => {
      let answer: (value: TillSaleResult) => void = () => {};
      let refuse: (error: unknown) => void = () => {};
      const getFiledTicket = vi.fn(
        () =>
          new Promise<TillSaleResult>((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      const { el, finish } = await knownChargeCompleted(getFiledTicket);
      await finish();
      expect(getFiledTicket).toHaveBeenCalledOnce();
      emit(shell(el), "logout");
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions: [] });
      await flush(el);
      if (outcome === "received") answer(invoiceOf("120.00"));
      else refuse({ code: "server.internal", status: 500 });
      await flush(el);
      expect(dialog(el)).toBeNull();
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-ticket-view"]>(
          "till-settlement-document-dialog",
        ),
      ).toBeNull();
      expect(appRefusal(el)?.textContent ?? "").not.toContain(t("bill_pay.ticket_unread"));
      expect(sent()).toHaveLength(1);
    },
  );

  it("A532 leaves cash payment waits subject to the ordinary idle sign-out", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 30 }),
      takeBillPayment: vi.fn(() => new Promise(() => {})),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    expect(api.takeBillPayment).toHaveBeenCalledOnce();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      emit(el, "pointerdown");
      await vi.advanceTimersByTimeAsync(30_000);
      expect((el as unknown as { operatorName: string }).operatorName).toBe("");
      expect(dialog(el)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("A532 leaves hand-keyed card waits subject to the ordinary idle sign-out", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 30 }),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment: vi.fn(() => new Promise(() => {})),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "manual");
    await takeBillPaymentFromDialog(el);
    expect(api.takeBillPayment).toHaveBeenCalledOnce();
    expect(sent()[0]).toMatchObject({ entry: "manual", method: "card" });
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      emit(el, "pointerdown");
      await vi.advanceTimersByTimeAsync(30_000);
      expect((el as unknown as { operatorName: string }).operatorName).toBe("");
      expect(dialog(el)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("A532 keeps its own reader payment signed in beyond the idle time, then restarts the full idle period", async () => {
    let answer!: (value: BillPaymentResult) => void;
    const take = vi.fn(
      () =>
        new Promise<BillPaymentResult>((resolve) => {
          answer = resolve;
        }),
    );
    const el = await takeOnReader(take, {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "stripe_terminal",
        capabilities: ["print-receipt", "integrated-card-payment"],
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
        inactivityTimeoutSeconds: 30,
      }),
    });
    expect(take).toHaveBeenCalledOnce();
    const operator = (el as unknown as { operatorName: string }).operatorName;
    expect(operator).not.toBe("");
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      emit(el, "pointerdown");
      await vi.advanceTimersByTimeAsync(30_001);
      expect((el as unknown as { operatorName: string }).operatorName).toBe(operator);
      answer(onReader("received", "received", { received: "40.00", outstanding: "80.00" }));
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
      await vi.advanceTimersByTimeAsync(29_999);
      expect((el as unknown as { operatorName: string }).operatorName).toBe(operator);
      await vi.advanceTimersByTimeAsync(1);
      expect((el as unknown as { operatorName: string }).operatorName).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["en-GB", "es-ES"])(
    "replays the same reader payment after a fingerprint refusal in %s",
    async (locale) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValue({ code: "fiscal.fingerprint_mismatch", status: 409 });
      const el = await takeOnReader(takeBillPayment);
      setLocale(locale);
      try {
        await flush(el);
        expect(inDialog(el, "wt-form-actions")!.error).toBe(
          codeMessage("fiscal.fingerprint_mismatch"),
        );
        expect(sent()).toHaveLength(1);
        const original = structuredClone(sent()[0]);
        expect(original).toMatchObject({
          method: "card",
          entry: "reader",
          readerId: readers[1]!.id,
          submissionId: expect.any(String),
        });
        expect(paymentStart(el)!.disabled).toBe(false);
        await takeBillPaymentFromDialog(el);
        expect(sent()).toEqual([original, original]);
        expect(
          el.shadowRoot!.querySelector("till-ticket-view, till-settlement-document-dialog"),
        ).toBeNull();
      } finally {
        setLocale("en-GB");
      }
    },
  );

  it("charges the card on the reader the till holds, and shows the bill's new balance", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const el = await takeOnReader(takeBillPayment);

    expect(sent()).toEqual([
      {
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        kind: "contribution",
        amount: "40",
        method: "card",
        applied: "40.00",
        tip: "0.00",
        entry: "reader",
        readerId: readers[1]!.id,
        submissionId: expect.any(String),
        shownInvoice: null,
      },
    ]);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "40.00", "80.00"));
  });

  const stopErrors: Partial<Record<string, unknown>> = {
    "profile-refusal": { code: "device.forbidden_action", action: "pay", status: 403 },
    "request-timeout": { code: "server.internal", status: 408 },
    "server-error": { code: "server.internal", status: 500 },
    disconnected: new TypeError("Failed to fetch"),
  };
  it.each([
    ["requested", "declined", "No payment was taken.", "stripe"],
    ["unknown", "declined", "No payment was taken.", "stripe"],
    ["unknown", "declined", null, "stripe", "expired_card"],
    ["requested", "declined", "No payment was taken."],
    ["requested", "received", null],
    ["refused", "declined", null],
    ["unavailable", "declined", null],
    ["profile-refusal", "declined", null],
    ["request-timeout", "declined", null],
    ["server-error", "declined", null],
    ["disconnected", "declined", null],
  ] as const)(
    "keeps waiting after a %s stop and uses the original %s payment answer (case %#)",
    async (
      stopOutcome,
      finalOutcome,
      message,
      provider: "sumup" | "stripe" = "sumup",
      failureReason?: string,
    ) => {
      let settle!: (result: BillPaymentResult) => void;
      const takeBillPayment = vi.fn(
        () =>
          new Promise<BillPaymentResult>((resolve) => {
            settle = resolve;
          }),
      );
      const cancelBillReaderPayment = vi.fn().mockResolvedValue({ outcome: stopOutcome });
      const stopError = stopErrors[stopOutcome];
      if (stopError !== undefined) cancelBillReaderPayment.mockRejectedValueOnce(stopError);
      const sumUp = {
        getDeviceEquipment: vi
          .fn()
          .mockResolvedValue(
            equipmentWith(equipmentItem(readers[1]!.id, readers[1]!.name, { provider: "sumup" })),
          ),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "sumup_cloud",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
          activeReaders: readers.map((reader) => ({ ...reader, provider: "sumup_cloud" })),
          defaultReaderId: readers[0]!.id,
        }),
      };
      const el = await takeOnReader(takeBillPayment, {
        cancelBillReaderPayment,
        ...(provider === "sumup" ? sumUp : withReader),
      });
      try {
        expect(text(inDialog(el, "[data-pay-cancel-reader]"))).toBe("Cancel payment");
        await press(el, "[data-pay-cancel-reader]");
        expect(cancelBillReaderPayment).toHaveBeenCalledWith(
          "wo-4",
          sent()[0]!.submissionId,
          expect.anything(),
        );
        expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
        const retry = stopOutcome === "refused";
        expect(inDialog(el, "[data-pay-cancel-reader]") !== null).toBe(retry);
        const status = inDialog(el, "[data-pay-stop-status]")!.textContent;
        if (stopOutcome === "profile-refusal") {
          expect(status).toContain(t("card_reader.not_set_up"));
        } else if (stopError !== undefined || stopOutcome === "unknown") {
          expect(status).toContain(t("bill_pay.stop_unknown"));
        } else if (stopOutcome === "unavailable") {
          expect(status?.trim()).toBe("The card reader is not ready to cancel the payment.");
        } else {
          expect(status).toContain(
            stopOutcome === "requested" ? "Stop requested" : "Could not stop the reader",
          );
        }
        if (stopOutcome === "refused") {
          await press(el, "[data-pay-cancel-reader]");
          expect(cancelBillReaderPayment).toHaveBeenCalledTimes(2);
          expect(cancelBillReaderPayment.mock.calls[1]!.slice(0, 2)).toEqual([
            "wo-4",
            sent()[0]!.submissionId,
          ]);
          expect(takeBillPayment).toHaveBeenCalledOnce();
        }
        const waiting = inDialog(el, "till-card-waiting")!;
        const prompt = waiting.shadowRoot!.querySelector("[data-pay-collecting]");
        expect(prompt !== null).toBe(
          stopOutcome === "refused" ||
            stopOutcome === "unavailable" ||
            stopOutcome === "profile-refusal",
        );
        expect(inDialog(el, "[data-pay-taken]")).toBeNull();
      } finally {
        settle(
          finalOutcome === "received"
            ? onReader("received", "received", { received: "40.00", outstanding: "80.00" })
            : { ...onReader("declined", "failed", {}), failureReason },
        );
        await flush(el);
      }
      if (finalOutcome === "received") {
        expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
      } else {
        expect(inDialog(el, "wt-form-actions")!.error).toBe(message ?? t("bill_pay.card_declined"));
        await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
      }
      expect(inDialog(el, "[data-pay-cancel-reader]")).toBeNull();
    },
  );

  it("says a declined card took nothing, above the action, and tries it again as a new payment", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValueOnce(onReader("declined", "failed", {}))
      .mockResolvedValueOnce(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const el = await takeOnReader(takeBillPayment);

    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.card_declined"));
    expect(inDialog(el, "[data-pay-taken]")).toBeNull();
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "0.00", "120.00"));
    await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
    expect(text(inDialog(el, "[data-quiet-pay-card]"))).toBe("Try again");

    await takeBillPaymentFromDialog(el);
    expect(sent()).toHaveLength(2);
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it.each(["en-GB", "es-ES"])(
    "A1399: a replay recorded as failed does not claim the bank declined it in %s",
    async (locale) => {
      const takeBillPayment = vi
        .fn()
        .mockResolvedValueOnce(onReader("failed", "failed", {}))
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        );
      const el = await takeOnReader(takeBillPayment);
      try {
        setLocale(locale);
        await flush(el);

        expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.payment_failed"));
        expect(inDialog(el, "[data-pay-taken]")).toBeNull();
        await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);

        await takeBillPaymentFromDialog(el);
        expect(sent()).toHaveLength(2);
        expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
        expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
      } finally {
        setLocale("en");
      }
    },
  );

  it("keeps the same card confirmation after a network failure followed by a server error", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await takeOnReader(takeBillPayment);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));

    takeBillPayment.mockRejectedValueOnce({ code: "server.internal", status: 503 });
    await press(el, "[data-pay-confirm]");
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
    expect(inDialog(el, "[data-pay-confirm]")!.textContent).toContain(t("bill_pay.recheck"));
    takeBillPayment.mockResolvedValueOnce(
      onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
    );
    await press(el, "[data-pay-confirm]");

    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    expect(new Set(sent().map((request) => request.submissionId)).size).toBe(1);
  });

  it.each([409, 500])(
    "tries the card again as a new payment after a definitive profile-change refusal with status %s",
    async (status) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({ code: "device.profile_changed", status })
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        );
      const el = await takeOnReader(takeBillPayment);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("device.profile_changed"));

      await takeBillPaymentFromDialog(el);

      expect(sent()).toHaveLength(2);
      expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    },
  );

  it.each(["reader.not_held", "reader.payment_in_progress"])(
    "tries the card again as a new payment after the reader refused to start it with %s",
    async (code) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({ code, status: 409 })
        .mockResolvedValueOnce(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        );
      const el = await takeOnReader(takeBillPayment);
      if (code === "reader.not_held") {
        // Shown under Card reader in the device sheet, which opens; Charge is behind it.
        expect(dialog(el)!.equipmentErrors.card_terminal).toBe(t("bill_pay.reader_not_held"));
        expect(inDialog(el, "wt-form-actions")!.error).toBe("");
        deviceSheet(el)!.hide();
        await flush(el);
      } else expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage(code));

      await takeBillPaymentFromDialog(el);

      expect(sent()).toHaveLength(2);
      expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    },
  );

  it("says a reader that could not reach the card network took nothing", async () => {
    const el = await takeOnReader(
      vi.fn().mockResolvedValue(onReader("network_unavailable", "failed", {})),
    );
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.card_unreachable"));
  });

  async function lateContribution(allMethods = false) {
    const stream = liveReadFixture();
    let latest = balanceOf();
    const getBillBalance = vi.fn(async () => latest);
    const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
    const payment = cardPaymentOf({ applied: "40.00" });
    const pending = { ...payment, state: "pending" as const, receivedAt: null };
    const held = takenOf(pending, {
      reserved: "40.00",
      outstanding: "80.00",
      payments: [pending],
    });
    const terminal = equipmentItem(readers[1]!.id, readers[1]!.name, { provider: "stripe" });
    const el = await takeOnReader(
      vi.fn(async () => {
        const { submissionId } = sent()[0]!;
        for (const row of [payment, pending, held.payment]) row.submissionId = submissionId;
        latest = held.balance;
        return { ...held, outcome: "timeout" };
      }),
      {
        getTill: allMethods
          ? vi.fn().mockResolvedValue({
              ...(await withReader.getTill()),
              capabilities: [
                "print-receipt",
                "take-cash",
                "integrated-card-payment",
                "hand-keyed-card-payment",
              ],
            })
          : withReader.getTill,
        getBillBalance,
        printPaymentSlip,
        previewBillPayment: cardQuote(() => latest.outstanding),
        readLiveEvents: stream.read,
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [
            roleOf("card_terminal", terminal, [terminal]),
            roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]),
          ],
        }),
      },
    );
    stream.event("ready");
    await flush(el);
    expect(dialog(el)!.taken?.pending).toBe("40.00");
    expect(paidScreen(el)).toBeNull();
    async function update(balance: BillBalance) {
      latest = balance;
      stream.event("change", '[{"type":"bill_payments"}]');
      await expect.poll(() => dialog(el)?.balance?.revision).toBe(balance.revision);
      await flush(el);
    }
    const confirm = (revision: number) =>
      update(balanceOf({ revision, received: "40.00", outstanding: "80.00", payments: [payment] }));
    const declined = { ...pending, state: "declined" as const };
    const decline = () => update(balanceOf({ revision: 1, payments: [declined] }));
    const checkDeclined = async () => {
      const result = takenOf(declined, { payments: [declined] });
      latest = result.balance;
      return result;
    };
    return {
      el,
      update,
      confirm,
      decline,
      checkDeclined,
      stream,
      printPaymentSlip,
      getBillBalance,
      payment,
      held,
    };
  }

  it("retries the balance on Paid without repeating the card payment", async () => {
    const { el, getBillBalance, confirm } = await lateContribution();
    await confirm(1);
    expect(paidScreen(el)).not.toBeNull();
    getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await dialog(el)!.keep!.reread();
    await expect.poll(() => dialog(el)?.refusal?.code).toBe("unread");
    expect(paidScreen(el)?.querySelector("[data-first-read-failed]")?.textContent).toContain(
      t("server.none_answering"),
    );
    const router = new ServerRouter({ origin: location.origin, fetchImpl: vi.fn() });
    vi.spyOn(router, "waiting", "get").mockReturnValue(true);
    vi.spyOn(router, "noBoxAnswering", "get").mockReturnValue(true);
    el.router = router;
    await flush(el);
    expect(inDialog(el, "wt-banner[data-no-box]")).toBeNull();
    getBillBalance.mockClear();
    inDialog(el, "[data-first-read-retry]")!.click();
    await expect.poll(() => dialog(el)?.refusal).toBeNull();
    expect(getBillBalance).toHaveBeenCalledOnce();
    expect(paidScreen(el)).not.toBeNull();
    expect(sent()).toHaveLength(1);
  });

  it("clears a failed balance read when Check again returns the balance", async () => {
    const { el, getBillBalance, held } = await lateContribution();
    getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await dialog(el)!.keep!.reread();
    await flush(el);
    expect(dialog(el)?.refusal?.code).toBe("unread");
    api.checkBillReaderPayment = vi.fn().mockResolvedValue(held);
    await press(el, '[data-payment="pay-1"] [data-check-pending]');
    expect(dialog(el)?.refusal).toBeNull();
  });

  it("distinguishes a refused pending row check from an unknown payment and clears it on a reply", async () => {
    const { el, held } = await lateContribution();
    api.checkBillReaderPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        status: 403,
        permission: "payment.take",
      })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(held);
    const check = () => press(el, '[data-payment="pay-1"] [data-check-pending]');
    const line = () => inDialog(el, "[data-quiet-pay] wt-form-actions")!.error;
    await check();
    expect(line()).toBe(t("take_payment.not_permitted"));
    await check();
    expect(line()).toBe(t("bill_pay.unconfirmed"));
    await check();
    expect(line()).toBeFalsy();
    expect(sent()).toHaveLength(1);
  });

  it.each([
    ["replace", "cash"],
    ["replace", "card"],
    ["replace", "card", "10"],
    ["replace", "manual"],
    ["count-paid", "cash"],
  ] as const)(
    "replaces a fully held table card only on confirmation (%s, %s) #%#",
    async (decision, method, tip?: string) => {
      const { el, held, update } = await lateContribution(true);
      const waiting: BillPaymentView = { ...held.payment, canChoose: true, tip: "5.00" };
      const balance = {
        ...held.balance,
        revision: 2,
        received: "80.00",
        outstanding: "0.00",
        payments: [waiting],
      };
      await update(balance);
      expect(inDialog(el, '[data-quiet-pay-way="whole"]')).toHaveProperty("hint", money("40.00"));
      const line = () => inDialog(el, "[data-quiet-pay] wt-form-actions")!.error;
      expect(line()).toContain(money("45.00"));
      if (decision === "count-paid") {
        api.checkBillReaderPayment = vi
          .fn()
          .mockRejectedValue({ code: "clock.unconfirmed", status: 409 });
        await press(el, "[data-count-paid]");
        expect(line()).toContain("waiting for its time");
      }
      if (decision === "count-paid") {
        await pageAt(390, 844);
        setLocale("es");
        el.requestUpdate();
        await flush(el, 5);
        await document.fonts.ready;
        const check = inDialog(el, "[data-check-pending]")!;
        const count = inDialog(el, "[data-count-paid]")!;
        expect(text(check)).toBe(t("bill_pay.recheck"));
        const box = check.closest("li")!.getBoundingClientRect();
        expect(check.getBoundingClientRect().left - box.left).toBeGreaterThanOrEqual(8);
        expect(box.right - count.getBoundingClientRect().right).toBeGreaterThanOrEqual(8);
        expect(box.bottom - count.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(8);
        expect(check.getBoundingClientRect().top).toBe(count.getBoundingClientRect().top);
        for (const loading of [false, true]) {
          check.toggleAttribute("loading", loading);
          await flush(el);
          for (const label of [check, count]) {
            const range = document.createRange();
            range.selectNodeContents(label);
            expect
              .soft(range.getClientRects(), `${text(label)} (loading=${loading})`)
              .toHaveLength(1);
          }
        }
        check.removeAttribute("loading");
        await flush(el);
        check.style.fontSize = "150%";
        const height = (label: HTMLElement) =>
          label.shadowRoot!.querySelector("button")!.getBoundingClientRect().height;
        expect(height(check)).toBe(height(count));
      }
      const cashButton = () => inDialog(el, "[data-quiet-pay-cash]");
      expect(cashButton()?.disabled).toBe(false);
      expect(inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
      expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
      const payment = { ...held.payment, readerChoice: decision };
      const outstanding = decision === "replace" ? "40.00" : "0.00";
      api.previewBillPayment = tip
        ? vi.fn().mockResolvedValue({
            ...cardPreview,
            applied: outstanding,
            charged: "50.00",
            tip: "10.00",
          })
        : cardQuote(() => outstanding);
      if (tip) {
        await type(el, "cardTip", tip);
        expect.soft(text(inDialog(el, "[data-quiet-pay-card]"))).toContain(money("50.00"));
      }
      api.checkBillReaderPayment = vi.fn().mockResolvedValue({
        ...held,
        payment,
        balance: {
          ...balance,
          revision: 3,
          outstanding,
          reserved: decision === "replace" ? "0.00" : "40.00",
          payments: [payment],
        },
      });
      await press(el, "[data-quiet-pay-" + method + "]");
      expect(api.checkBillReaderPayment).toHaveBeenCalledWith(
        "wo-4",
        waiting.submissionId,
        expect.objectContaining({ choice: "replace" }),
      );
      if (method === "card") {
        expect(inDialog(el, "[data-pay-card-ask-take]")).toBeNull();
        await expect.poll(() => sent().length).toBe(2);
        expect(sent()[1]).toMatchObject({ applied: "40.00", entry: "reader" });
        if (tip) expect(sent()[1]).toMatchObject({ addedTip: tip });
        return;
      }
      if (decision === "count-paid") {
        const paid = paidScreen(el);
        expect(paid?.heading).toBe(t("paid.title"));
        expect(paid!.querySelector('[slot="result"] [data-check-pending]')).not.toBeNull();
        expect(
          paid!.shadowRoot!.querySelector(".large-success-mark")!.getClientRects(),
        ).toHaveLength(0);
      }
      if (method === "manual") await type(el, "externalRef", "op-7");
      else expect(!!inDialog(el, "[data-cash-pay]")).toBe(decision === "replace");
      expect(sent()).toHaveLength(1);
    },
  );

  it("offers a reader choice when time passes without a live payment event", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const { el, held, getBillBalance, update } = await lateContribution();
    const covered = { ...held.balance, revision: 2, received: "80.00", outstanding: "0.00" };
    await update(covered);
    expect(inDialog(el, "[data-count-paid]")).toBeNull();
    getBillBalance.mockResolvedValue({
      ...covered,
      payments: [{ ...held.payment, canChoose: true }],
    });
    await vi.advanceTimersByTimeAsync(60_000);
    await flush(el);
    expect(inDialog(el, "[data-count-paid]")).not.toBeNull();
    expect(sent()).toHaveLength(1);
  });

  it.each(["declined", "received", "short", "covered", "tip", "two", "two-charged"] as const)(
    "follows a counted card on its receipt until the reader answers %s",
    async (state) => {
      const { el, held, update, getBillBalance, stream, printPaymentSlip } =
        await lateContribution();
      const waiting: BillPaymentView = { ...held.payment, canChoose: true };
      const full = {
        ...held.balance,
        revision: 2,
        outstanding: "0.00",
        received: "80.00",
        payments: [waiting],
      };
      await update(full);
      const at = "2026-12-16T19:14:00.000Z";
      const payment = {
        ...held.payment,
        tip: state === "tip" ? "5.00" : "0.00",
        readerChoice: "count-paid" as const,
        readerCheckedAt: at,
      };
      const other = { ...payment, id: "second", submissionId: "second-send", applied: "80.00" };
      const balance = {
        ...full,
        ...(state.startsWith("two") ? { received: "0.00", reserved: "120.00" } : {}),
        revision: 3,
        saleId: "sale",
        payments: state.startsWith("two") ? [payment, other] : [payment],
      };
      getBillBalance.mockResolvedValue(balance);
      api.getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("120.00"));
      api.getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "done", printerName: "Bar" });
      const check = vi.fn().mockResolvedValue({ ...held, payment, balance });
      api.checkBillReaderPayment = check;
      await press(el, "[data-count-paid]");
      const result = () =>
        el
          .shadowRoot!.querySelector("till-settlement-document-dialog")
          ?.shadowRoot?.querySelector("till-paid-screen");
      await expect.poll(result).toBeTruthy();
      const screen = result()!;
      expect(text(screen)).toContain(state === "tip" ? "€45.00 by card" : "€40.00 by card");
      expect(text(screen)).toContain(t("bill_pay.counted_pending"));
      expect(text(screen)).toContain(`Last checked ${clockTime(Date.parse(at))}.`);
      await expect
        .poll(() => text(screen.querySelector(".receipt-status")))
        .toBe("Receipt printed on Bar");
      const tick = () =>
        screen.shadowRoot!.querySelector(".large-success-mark")!.getClientRects().length;
      expect(tick()).toBe(0);
      expect(screen.shadowRoot!.querySelector("[data-print-payment-slip]")).toBeNull();
      const amountSize = (root: ParentNode) =>
        getComputedStyle(
          root.querySelector("wt-amount-block")!.shadowRoot!.querySelector('[part="amount"]')!,
        ).fontSize;
      expect(amountSize(screen)).toBe(amountSize(screen.shadowRoot!));
      if (state === "tip") expect(text(screen.querySelector(".paid-facts"))).toContain("€5.00");
      const two = state.startsWith("two");
      const charged = state === "received" || state === "two-charged";
      const settled = !two && (charged || state === "covered");
      const applied = state === "short" ? "30.00" : payment.applied;
      const answer: BillPaymentView = {
        ...payment,
        readerChoice: undefined,
        applied,
        state: charged || state === "short" ? "received" : "declined",
      };
      const received = state === "short" ? "110.00" : settled ? "120.00" : "80.00";
      const final: BillBalance = {
        ...balance,
        reserved: two ? "80.00" : "0.00",
        payments: two ? [answer, other] : [answer],
        received: two ? (charged ? "40.00" : "0.00") : received,
        outstanding: charged || settled ? "0.00" : state === "short" ? "10.00" : "40.00",
        status: settled ? "settled" : "placed",
      };
      getBillBalance.mockResolvedValue(final);
      const again = screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-rest]")!;
      expect(text(again)).toBe(t("bill_pay.recheck"));
      if (two) {
        check.mockResolvedValueOnce({ payment: answer, balance: final });
        again.click();
        await expect.poll(() => text(screen)).toContain("€80.00 by card");
        if (!charged) {
          expect(screen.heading).toBe(t("bill_pay.balance"));
          expect(text(screen.querySelector("[data-pay-outstanding]"))).toContain("€40.00");
          expect(screen.shadowRoot!.textContent).toContain("was declined.");
        }
        expect(tick()).toBe(0);
        expect(text(screen)).toContain("€80.00 by card");
        expect(screen.payRest).toBe(t("bill_pay.recheck"));
        screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
        await expect.poll(() => screen.isConnected).toBe(false);
        getBillBalance.mockClear();
        const orderReads = vi.mocked(api.getTabLines).mockClear();
        stream.event("change", '[{"type":"bill_payments"}]');
        await expect.poll(() => orderReads.mock.calls.length).toBeGreaterThan(0);
        await flush(el, 10);
        expect(getBillBalance).not.toHaveBeenCalled();
        return;
      }
      const reading = deferred<unknown>();
      check.mockReturnValueOnce(reading.promise);
      again.focus();
      again.click();
      await flush(el);
      expect.soft(again).toHaveProperty("loading", true);
      reading.resolve({ payment: answer, balance: final, outcome: answer.state });
      await expect.poll(() => screen.payRest).toBeNull();
      expect(check).toHaveBeenLastCalledWith(
        "wo-4",
        payment.submissionId,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(text(screen)).not.toContain(t("bill_pay.counted_pending"));
      expect.soft(screen.matches(":focus-within")).toBe(true);
      expect.soft(screen.querySelector('[slot="result"] [role="alert"]')).toBeNull();
      if (state === "covered") expect(screen.querySelector("[data-pay-outstanding]")).toBeNull();
      else if (!charged)
        expect
          .soft(getComputedStyle(screen.querySelector("[data-pay-outstanding] dd")!).marginLeft)
          .toBe("0px");
      expect(tick()).toBe(charged ? 1 : 0);
      const slip = screen.shadowRoot!.querySelector<HTMLElement>("[data-print-payment-slip]");
      if (charged) {
        expect(screen.shadowRoot!.textContent).toContain("€40.00 by card");
        expect.soft(text(screen.querySelector(".paid-facts"))).toContain("Paid by");
        expect(slip).toBeTruthy();
        slip!.click();
        await vi.waitFor(() => expect(printPaymentSlip).toHaveBeenCalledWith("wo-4", payment.id));
      } else if (state === "short") {
        expect(text(screen)).toContain("The earlier card payment of €30.00 was successful.");
        const line = screen.querySelector('[slot="result"]')!;
        expect(getComputedStyle(line).textAlign).toBe("center");
        expect(getComputedStyle(line).marginTop).toBe("16px");
        expect(getComputedStyle(line).color).toBe(
          getComputedStyle(screen.querySelector(".receipt-status")!).color,
        );
        expect(text(screen.querySelector("[data-pay-outstanding]"))).toContain("€10.00");
      } else if (state === "covered") expect(text(screen)).not.toContain("still owed");
      else if (state === "tip") {
        expect(screen.shadowRoot!.textContent).toContain(
          "The earlier card payment of €45.00 was declined. €40.00 is still owed.",
        );
        expect(text(screen.querySelector("[data-pay-outstanding]"))).toContain("€40.00");
      } else
        expect(
          text(screen.shadowRoot!.querySelector('[slot="footer"] [slot="message"]')),
        ).toContain("The earlier card payment of €40.00 was declined.");
      expect(sent()).toHaveLength(1);
    },
  );

  it("counts the original pending card only when offered and keeps Check again", async () => {
    const { el, held } = await lateContribution();
    const row = '[data-payment="pay-1"] ';
    const count = row + "[data-count-paid]";
    expect(inDialog(el, count)).toBeNull();
    const reply = (payment: BillPaymentView) => ({
      ...held,
      payment,
      balance: { ...held.balance, payments: [payment] },
    });
    const check = vi
      .fn()
      .mockResolvedValueOnce(reply({ ...held.payment, canChoose: true }))
      .mockRejectedValueOnce({ code: "clock.unconfirmed", status: 409 })
      .mockResolvedValueOnce(reply({ ...held.payment, readerChoice: "count-paid" }));
    api.checkBillReaderPayment = check;
    await press(el, row + "[data-check-pending]");
    expect(text(inDialog(el, count))).toContain("Count as paid");
    await press(el, count);
    expect(inDialog(el, "[data-quiet-pay] wt-form-actions")!.error).toBe(
      "Payment not recorded: the box is waiting for its time to be confirmed. The order stays open.",
    );
    expect(inDialog(el, row + "[data-check-pending]")).not.toBeNull();
    await press(el, count);
    expect(check).toHaveBeenLastCalledWith(
      "wo-4",
      held.payment.submissionId,
      expect.objectContaining({ choice: "count-paid" }),
    );
    expect(inDialog(el, count)).toBeNull();
    expect(inDialog(el, row + "[data-check-pending]")).not.toBeNull();
    expect(text(inDialog(el, "[data-payment]"))).toContain("Pending: no answer yet");
    expect(sent()).toHaveLength(1);
  });

  it("shows the last check and a decision made on another till without charging again", async () => {
    const { el, held } = await lateContribution();
    const row = () => text(inDialog(el, '[data-payment="pay-1"]'));
    expect(row()).not.toContain("Last checked");
    const at = "2026-12-16T19:14:00.000Z";
    const payment = { ...held.payment, readerCheckedAt: at, readerChoice: "count-paid" };
    api.checkBillReaderPayment = vi.fn().mockResolvedValue({
      ...held,
      payment,
      balance: { ...held.balance, payments: [payment] },
    });
    await press(el, '[data-payment="pay-1"] [data-check-pending]');
    expect(row()).toContain(`Last checked ${clockTime(Date.parse(at))}.`);
    expect(row()).toContain("Pending: no answer yet");
    expect(inDialog(el, '[data-payment="pay-1"] [data-check-pending]')).not.toBeNull();
    expect(sent()).toHaveLength(1);
  });

  it("checks the pending row without charging again and releases a declined amount", async () => {
    const { el, payment, checkDeclined } = await lateContribution();
    const check = vi.fn(checkDeclined);
    api.checkBillReaderPayment = check;
    const selector = '[data-payment="pay-1"] [data-check-pending]';
    expect(inDialog(el, selector)).not.toBeNull();
    await press(el, selector);
    await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("120.00"));
    expect(check).toHaveBeenCalledWith("wo-4", payment.submissionId, expect.anything());
    expect(sent()).toHaveLength(1);
    expect(inDialog(el, selector)).toBeNull();
    expect(inDialog(el, "[data-pay-uncertain]")).toBeNull();
  });

  it("asks on Pay before taking another card and keeps the amount on Back", async () => {
    const { el } = await lateContribution(true);
    await readyBillCharge(el);
    expect(inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    expect(inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("80.00"));
    expect(inDialog(el, "[data-pay-uncertain], [data-pay-reserved]")).toBeNull();
    expect(inDialog(el, "[data-payment]")!.querySelector("wt-menu-row")!.label).toBe(
      "Card · " + money("40.00"),
    );
    expect(text(inDialog(el, "[data-payment]"))).toContain(t("bill_pay.refund_waiting"));
    const pending = inDialog(el, "[data-check-pending]")!;
    expect(pending.getBoundingClientRect().bottom).toBeLessThan(
      inDialog(el, "[data-quiet-pay-way]")!.getBoundingClientRect().top,
    );
    await choosePayWay(el, "contribution");
    await type(el, "amount", "25");
    await userEvent.click(await readyBillCharge(el));
    await expect.poll(() => inDialog(el, "[data-quiet-pay] [data-pay-card-ask]")).not.toBeNull();
    expect(inDialog(el, 'input[name="way"]')).toBeNull();
    expect(inDialog(el, "[data-quiet-pay] wt-top-bar till-device-sheet")).not.toBeNull();
    const question = inDialog(el, "[data-pay-card-ask]")!;
    const warning = question.previousElementSibling;
    expect(warning).toHaveProperty("error", t("deferred_close.payment_unconfirmed"));
    expect(warning!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      question.getBoundingClientRect().top,
    );
    await press(el, "[data-pay-card-ask-back]");
    expect(sent()).toHaveLength(1);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("25.00"));
    await userEvent.click(await readyBillCharge(el));
    await press(el, "[data-pay-card-ask-take]");
    await expect.poll(() => sent().length).toBe(2);
    expect(sent()[1]).toMatchObject({ kind: "contribution", amount: "25", entry: "reader" });
  });

  it("keeps Pay open and shows the amount still owed after a late decline", async () => {
    const { el, decline } = await lateContribution();
    await decline();
    await readyBillCharge(el);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("120.00"));
    expect(text(inDialog(el, '[data-payment="pay-1"]'))).toContain(t("bill_pay.state_declined"));
    expect(paidScreen(el)).toBeNull();
    expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
    expect(inDialog(el, "[data-quiet-pay] wt-form-actions")?.error).toBeTruthy();
    expect(inDialog(el, "[data-pay-taken]")).toBeNull();
  });

  it("keeps the next guest's amount focused after a late decline", async () => {
    const { el, decline } = await lateContribution();
    await choosePayWay(el, "contribution");
    expect(inDialog(el, "[data-amount-pay]")).not.toBeNull();
    await type(el, "amount", "25");
    const amount = inDialog(el, 'wt-price-input[name="amount"]')!;
    const field = amount.shadowRoot!.querySelector("input")!;
    field.focus();
    await decline();
    expect(paidScreen(el)).toBeNull();
    expect(field.matches(":focus")).toBe(true);
    expect(amount).toHaveProperty("value", "25");
    const refusal = () => inDialog(el, ".amount-pay-figures .form-message")?.textContent ?? "";
    expect(refusal()).toBeTruthy();
    await type(el, "amount", "26");
    await expect.poll(refusal).toBe("");
    expect(inDialog(el, "[data-pay-taken]")).toBeNull();
  });

  it("does not open Paid for an older reader contribution reply after settlement", async () => {
    const { el, getBillBalance, payment } = await lateContribution();
    const earlier = deferred<BillBalance>();
    getBillBalance.mockReturnValueOnce(earlier.promise);
    const read = dialog(el)!.keep!.reread();
    getBillBalance.mockResolvedValue(
      balanceOf({
        status: "settled",
        received: "120.00",
        outstanding: "0.00",
        payments: [
          payment,
          cardPaymentOf({ id: "pay-2", submissionId: "sub-2", applied: "80.00" }),
        ],
      }),
    );
    await dialog(el)!.keep!.reread();
    await flush(el);
    expect(paidScreen(el)).toBeNull();
    expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
    earlier.resolve(balanceOf({ received: "40.00", outstanding: "80.00", payments: [payment] }));
    await read;
    await flush(el);
    expect(paidScreen(el)).toBeNull();
  });

  it("shows Paid on a wide till when a live update confirms a reader contribution after timeout", async () => {
    const { el, confirm, printPaymentSlip } = await lateContribution();
    await confirm(1);
    expect(paidScreen(el)?.sentence).toBe("€40.00 by card");
    expect(paidScreen(el)?.next).toContain("€80.00");
    await confirm(2);
    expect(paidScreen(el)?.next).toContain("€80.00");
    await press(el, "[data-print-payment-slip]");
    expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "pay-1");
  });

  it("keeps an empty amount open if the previous guest’s card confirms before the first key", async () => {
    const { el, confirm } = await lateContribution();
    await choosePayWay(el, "contribution");
    await confirm(1);
    expect(paidScreen(el)).toBeNull();
    expect(inDialog(el, '[data-amount-pay] wt-price-input[name="amount"]')).toHaveProperty(
      "value",
      "",
    );
    emit(inDialog(el, "[data-amount-pay] wt-top-bar")!, "wt-back");
    await expect.poll(() => inDialog(el, "[data-amount-pay]")).toBeNull();
    expect(paidScreen(el)).not.toBeNull();
    expect(inDialog(el, "[data-print-payment-slip]")).not.toBeNull();
  });

  it("offers the slip if the reader replies after Back from an empty amount", async () => {
    const { el, confirm } = await lateContribution();
    await choosePayWay(el, "contribution");
    emit(inDialog(el, "[data-amount-pay] wt-top-bar")!, "wt-back");
    await expect.poll(() => inDialog(el, "[data-amount-pay]")).toBeNull();
    await confirm(1);
    expect(paidScreen(el)).not.toBeNull();
    expect(inDialog(el, "[data-print-payment-slip]")).not.toBeNull();
  });

  it("keeps the next guest's amount when the last guest's reader contribution confirms late", async () => {
    const { el, confirm } = await lateContribution();
    await choosePayWay(el, "contribution");
    expect(inDialog(el, "[data-amount-pay]")).not.toBeNull();
    await type(el, "amount", "25");
    await answerOwnReceipt(el, "yes");
    const amount = inDialog(el, 'wt-price-input[name="amount"]')!;
    const field = amount.shadowRoot!.querySelector("input")!;
    field.focus();
    await confirm(1);
    expect(paidScreen(el)).toBeNull();
    expect(field.matches(":focus")).toBe(true);
    expect(amount).toHaveProperty("value", "25");
    expect(inDialog(el, "[data-amount-pay] [data-pay-taken]")).not.toBeNull();
    expect(inDialog(el, 'wt-segmented-control[name="ownReceipt"]')).toHaveProperty(
      "value",
      "separate",
    );
    expect(sent()).toHaveLength(1);
  });

  it("does not jump to Paid on a later update after the next guest clears their amount", async () => {
    const { el, confirm } = await lateContribution();
    await choosePayWay(el, "contribution");
    await type(el, "amount", "25");
    await confirm(1);
    await type(el, "amount", "");
    await confirm(2);
    expect(paidScreen(el)).toBeNull();
    expect(inDialog(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "");
  });

  it("shows a card still at the reader as in progress with its amount held on the bill, prints no slip, and reads the bill again", async () => {
    const getTabLines = vi.fn().mockResolvedValue({ lines: bill120, revision: 0 });
    const readsAtTake: number[] = [];
    let outstanding = "120.00";
    const takeBillPayment = vi.fn(async () => {
      readsAtTake.push(getTabLines.mock.calls.length);
      outstanding = "80.00";
      return onReader("timeout", "pending", { reserved: "40.00", outstanding });
    });
    const printer = equipmentItem("slips", "Slips");
    const terminal = equipmentItem(readers[1]!.id, readers[1]!.name, {
      provider: "stripe",
    });
    const el = await takeOnReader(takeBillPayment, {
      getTabLines,
      previewBillPayment: cardQuote(() => outstanding),
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [
          roleOf("card_terminal", terminal, [terminal]),
          roleOf("payment_slip", printer, [printer]),
        ],
      }),
    });

    expect(takeBillPayment.mock.calls).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ method: "card", entry: "reader" });
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "0.00", "80.00", "40.00"));
    expect(text(inDialog(el, "[data-pay-uncertain]"))).toContain(money("40.00"));
    expect(text(inDialog(el, "[data-pay-reserved]"))).toContain(money("40.00"));
    await readyBillCharge(el);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("80.00"));
    expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
    expect(paymentStart(el)).not.toBeNull();
    expect(getTabLines.mock.calls.length).toBeGreaterThan(readsAtTake[0]!);
  });

  it("offers no reader to a handheld whose profile lacks integrated card payment: its card is keyed on a separate terminal", async () => {
    const phoneFormFactor = "pos" as const;
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        formFactor: phoneFormFactor,
        capabilities: ["print-receipt", "hand-keyed-card-payment"] as CapabilityFlag[],
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "d1",
        name: "Mobile",
        formFactor: "pos",
      }),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment,
      smallScreen: true,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const grid = el;
    emit(grid.shadowRoot!.querySelector("till-table-order-screen")!, "bill-pay", {
      way: "contribution",
      lines: [],
    });
    await flush(el);
    await type(el, "amount", "40");
    await expect.poll(() => inDialog(el, "[data-pay-own-receipt]")).not.toBeNull();
    await answerOwnReceipt(el, "no");
    await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
    await choosePayMethod(el, "manual");

    expect(inDialog(el, 'wt-input[name="externalRef"]')).not.toBeNull();
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => sent().map(({ entry }) => entry)).toEqual(["manual"]);
  });

  it("offers no reader to a till whose profile lacks integrated card payment: its card is keyed on a separate terminal", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["print-receipt"] as CapabilityFlag[],
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
      }),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment: vi
        .fn()
        .mockResolvedValue(
          onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
        ),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "manual");

    expect(inDialog(el, 'wt-input[name="externalRef"]')).not.toBeNull();
    await takeBillPaymentFromDialog(el);
    expect(sent()[0]!.entry).toBe("manual");
  });

  it("a contribution on a terminal the box does not talk to, refused for a full disk, adds the card advice", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["print-receipt"] as CapabilityFlag[],
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
      }),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "manual");
    await takeBillPaymentFromDialog(el);

    expect(sent()[0]!.entry).toBe("manual");
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.disk_full_manual_card"));
    expect(dialog(el)!.confirmationLocked).toBe(false);
  });

  it("a contribution on a terminal the box does not talk to, refused because this is no longer the main server, adds the card advice", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["print-receipt"] as CapabilityFlag[],
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
      }),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment: vi
        .fn()
        .mockRejectedValue({ code: "fiscal.chain_handed_over", status: 409, nodeId: "this-box" }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "manual");
    await takeBillPaymentFromDialog(el);

    expect(sent()[0]!.entry).toBe("manual");
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("sale.chain_handed_over_manual_card"));
  });

  /** A handheld whose profile declares the integrated reader, taking a card on the second reader. */
  async function takeOnHandheldReader(takeBillPayment: unknown): Promise<TillApp> {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        formFactor: "pos",
        capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        cardProvider: "stripe_terminal",
        activeReaders: readers,
        defaultReaderId: readers[0]!.id,
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "d1",
        name: "Mobile",
        formFactor: "pos",
      }),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue(
          equipmentWith(equipmentItem(readers[1]!.id, readers[1]!.name, { provider: "stripe" })),
        ),
      previewBillPayment: vi.fn().mockResolvedValue(cardPreview),
      takeBillPayment,
      smallScreen: true,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const grid = el;
    emit(grid.shadowRoot!.querySelector("till-table-order-screen")!, "bill-pay", {
      way: "contribution",
      lines: [],
    });
    await flush(el);
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    return el;
  }

  it("charges the card on the reader named in a handheld's equipment when its profile has the reader", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        onReader("received", "received", { received: "40.00", outstanding: "80.00" }),
      );
    const el = await takeOnHandheldReader(takeBillPayment);

    expect(sent()).toEqual([
      {
        expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
        kind: "contribution",
        amount: "40",
        method: "card",
        applied: "40.00",
        tip: "0.00",
        entry: "reader",
        readerId: readers[1]!.id,
        submissionId: expect.any(String),
        shownInvoice: null,
      },
    ]);
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
  });

  it("tells a handheld the same as a till when the server refuses the device the reader", async () => {
    const refused = { code: "device.forbidden_action", status: 403, action: "pay" };
    const says = t("card_reader.not_set_up");
    const onTill = await takeOnReader(vi.fn().mockRejectedValue(refused));
    expect(inDialog(onTill, "wt-form-actions")!.error).toBe(says);
    cleanupWidgets();

    const onHandheld = await takeOnHandheldReader(vi.fn().mockRejectedValue(refused));
    expect(inDialog(onHandheld, "wt-form-actions")!.error).toBe(says);
  });

  it("says the profile does not allow it, not that the reader is not set up, for another refused action", async () => {
    const refused = {
      code: "device.forbidden_action",
      status: 403,
      action: "hand-keyed-card-payment",
    };
    const el = await takeOnReader(vi.fn().mockRejectedValue(refused));
    expect(inDialog(el, "wt-form-actions")!.error).toBe(codeMessage("device.forbidden_action"));
    expect(inDialog(el, "wt-form-actions")!.error).not.toBe(t("card_reader.not_set_up"));
  });

  it("stops saying to tap or insert the card once the reader payment is refused", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    const el = await takeOnReader(
      vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    );
    const prompt = () =>
      inDialog(el, "till-card-waiting")?.shadowRoot?.querySelector("[data-pay-collecting]") ?? null;
    expect(text(prompt())).toBe("Tap or insert the card");

    refuse({ code: "device.forbidden_action", status: 403, action: "pay" });
    await flush(el);
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("card_reader.not_set_up"));
    expect(prompt()).toBeNull();
  });

  describe("till-app: the charge names the reader the handheld's row shows", () => {
    /** A handheld with a checked 40.00 card quote or a 40.00 cash confirmation. */
    async function handheldConfirming(
      takeBillPayment: unknown,
      method: "card" | "cash",
    ): Promise<TillApp> {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: "pos",
          capabilities: [
            "print-receipt",
            "integrated-card-payment",
            "take-cash",
          ] as CapabilityFlag[],
          cardProvider: "stripe_terminal",
          activeReaders: readers,
          defaultReaderId: readers[0]!.id,
        }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "d1",
          name: "Mobile",
          formFactor: "pos",
        }),
        getDeviceEquipment: vi
          .fn()
          .mockResolvedValue(
            equipmentWith(equipmentItem(readers[1]!.id, readers[1]!.name, { provider: "stripe" })),
          ),
        ...(method === "card"
          ? { previewBillPayment: vi.fn().mockResolvedValue(cardPreview) }
          : {}),
        takeBillPayment,
        smallScreen: true,
      });
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      emit(floor(el), "open-table", { tableId: "t4", seated: true });
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-table-order-screen")!, "bill-pay", {
        way: "contribution",
        lines: [],
      });
      await flush(el);
      await type(el, "amount", "40");
      await choosePayMethod(el, method);
      if (method === "cash") {
        await type(el, "tendered", "50");
        await press(el, "[data-pay-continue]");
      } else await readyBillCharge(el);
      return el;
    }

    async function confirm(el: TillApp, detail?: Record<string, unknown>): Promise<void> {
      const pay = dialog(el)!;
      const quote = pay.asked === null ? pay.checkedQuote : null;
      emit(pay, "bill-pay-confirm", quote === null ? detail : { ...detail, quote });
      await flush(el);
    }

    const received = () =>
      onReader("received", "received", { received: "40.00", outstanding: "80.00" });

    it("a confirm carrying the row's reader charges that reader", async () => {
      const el = await handheldConfirming(vi.fn().mockResolvedValue(received()), "card");
      await confirm(el, { readerId: readers[1]!.id });

      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({
        method: "card",
        entry: "reader",
        readerId: readers[1]!.id,
      });
    });

    it("a confirm carrying no reader sends the card entry as asked", async () => {
      const el = await handheldConfirming(vi.fn().mockResolvedValue(received()), "card");
      await confirm(el);

      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({ method: "card", entry: "reader" });
      expect(sent()[0]).not.toHaveProperty("readerId");
    });

    it("a cash payment sends no reader even when the confirm names one", async () => {
      const el = await handheldConfirming(
        vi
          .fn()
          .mockResolvedValue(
            takenOf(
              { method: "cash", applied: "40.00", tendered: "50.00", change: "10.00" },
              { received: "40.00", outstanding: "80.00" },
            ),
          ),
        "cash",
      );
      await confirm(el, { readerId: readers[1]!.id });

      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({ method: "cash" });
      expect(sent()[0]).not.toHaveProperty("readerId");
      expect(sent()[0]).not.toHaveProperty("entry");
    });

    it.each([
      ["names another reader", { readerId: readers[0]!.id }],
      ["names no reader", undefined],
    ])(
      "a locked card whose confirm %s checks only the first submission",
      async (_label, resendDetail) => {
        const answers: ((error: unknown) => void)[] = [];
        const takeBillPayment = vi.fn(
          () => new Promise<BillPaymentResult>((_resolve, reject) => answers.push(reject)),
        );
        const el = await handheldConfirming(takeBillPayment, "card");
        const check = vi.fn(
          () => new Promise<BillPaymentResult>((_resolve, reject) => answers.push(reject)),
        );
        api.checkBillReaderPayment = check;
        await confirm(el, { readerId: readers[1]!.id });
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            answers[attempt]!(new TypeError("Failed to fetch"));
            await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
          }
        } finally {
          vi.useRealTimers();
        }
        answers[2]!(new TypeError("Failed to fetch"));
        await flush(el);
        expect(dialog(el)!.confirmationLocked).toBe(true);
        expectReaderChecks(api, 2);
        expect(sent()[0]!.readerId).toBe(readers[1]!.id);

        await confirm(el, resendDetail);
        expectReaderChecks(api, 3);
      },
    );
  });

  describe("till-app: a reader refusal that cannot speak for an earlier attempt (A796 default 7)", () => {
    const received = () =>
      onReader("received", "received", { received: "40.00", outstanding: "80.00" });
    const shownText = (root: ParentNode): string =>
      [...root.querySelectorAll("*")]
        .map((node) => (node.shadowRoot === null ? "" : shownText(node.shadowRoot)))
        .join(" ") + ` ${root.textContent ?? ""}`;

    // Each send waits to be answered, so only the retry pauses run on fake timers.
    function heldSends() {
      const answers: ((error: unknown) => void)[] = [];
      const takeBillPayment = vi.fn(
        () => new Promise<BillPaymentResult>((_resolve, reject) => answers.push(reject)),
      );
      return { takeBillPayment, answers };
    }

    async function unansweredBefore(answers: ((error: unknown) => void)[], sends: number) {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        for (let attempt = 0; attempt < sends - 1; attempt++) {
          answers[attempt]!(new TypeError("Failed to fetch"));
          await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
        }
      } finally {
        vi.useRealTimers();
      }
      expect(answers).toHaveLength(sends);
    }

    async function lockedConfirmation() {
      const { takeBillPayment, answers } = heldSends();
      const el = await takeOnReader(takeBillPayment);
      await unansweredBefore(answers, 3);
      answers[2]!(new TypeError("Failed to fetch"));
      await flush(el);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      return { el, takeBillPayment };
    }

    async function takenOnlyAfterClosure(el: TillApp, takeBillPayment: ReturnType<typeof vi.fn>) {
      expect(dialog(el)!.confirmationLocked).toBe(true);
      const checks = vi.mocked(api.checkBillReaderPayment).mock.calls.length;
      takeBillPayment.mockRejectedValueOnce({ code: "not_received" });
      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, checks + 1);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.not_received"));
      takeBillPayment.mockResolvedValueOnce(received());
      await takeBillPaymentFromDialog(el);
      expect(sent().at(-1)!.submissionId).not.toBe(sent()[0]!.submissionId);
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(t("bill_pay.taken"));
    }

    it.each(["reader.not_held", "reader.payment_in_progress"])(
      "a card whose first attempt got no answer and whose retry was refused %s keeps the first card unconfirmed",
      async (code) => {
        const { takeBillPayment, answers } = heldSends();
        const el = await takeOnReader(takeBillPayment);
        await unansweredBefore(answers, 2);
        answers[1]!({ code, status: 409 });
        await flush(el);
        expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
        expectReaderChecks(api, 1);
        expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(codeMessage(code));

        await takenOnlyAfterClosure(el, takeBillPayment);
      },
    );

    it("a locked resend refused reader.not_held keeps the first card unconfirmed", async () => {
      const { el, takeBillPayment } = await lockedConfirmation();

      takeBillPayment.mockRejectedValueOnce({ code: "reader.not_held", status: 409 });
      await press(el, "[data-pay-confirm]");
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(codeMessage("reader.not_held"));

      await takenOnlyAfterClosure(el, takeBillPayment);
    });

    it("an uncertain server answer checked again, then refused reader.not_held, keeps the first card unconfirmed", async () => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal", status: 502 })
        .mockRejectedValueOnce({ code: "reader.not_held", status: 409 });
      const el = await takeOnReader(takeBillPayment);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      expect(dialog(el)!.confirmationLocked).toBe(true);

      await press(el, "[data-pay-confirm]");
      expectReaderChecks(api, 1);
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(codeMessage("reader.not_held"));

      await takenOnlyAfterClosure(el, takeBillPayment);
    });

    it("a locked resend refused device.profile_changed never claims the first card was not charged", async () => {
      const { el, takeBillPayment } = await lockedConfirmation();

      takeBillPayment.mockRejectedValueOnce({ code: "device.profile_changed", status: 409 });
      await press(el, "[data-pay-confirm]");
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.unconfirmed"));
      expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(
        codeMessage("device.profile_changed"),
      );

      await takenOnlyAfterClosure(el, takeBillPayment);
    });
  });
});

it("shows Retry for an overpaid table bill only after the balance read fails", async () => {
  const pending = deferred<BillBalance>();
  const balance = balanceOf({
    received: "125.00",
    outstanding: "-5.00",
    overpaid: "5.00",
    payments: [paymentOf({ applied: "125.00", tendered: "125.00" })],
  });
  const getBillBalance = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(balance);
  const { el } = await mountApp({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ hasPayments: true, outstanding: "-5.00", overpaid: "5.00" })]),
    getBillBalance,
  });
  const order = await openTable(el, ["payment.take"]);
  const root = order.shadowRoot!;
  const retry = () => root.querySelector<HTMLElement>(".bill-order-totals [data-first-read-retry]");
  const pay = () => root.querySelector("[data-pay-sheet], [data-pay-rest], till-tender-pay");

  expect(getBillBalance).toHaveBeenCalledWith("wo-4");
  expect(retry()).toBeNull();
  expect(pay()).toBeNull();
  expect(root.textContent).toContain(t("bill_pay.reading"));

  pending.reject(new Error("balance read failed"));
  await flush(el);
  expect(retry()).not.toBeNull();
  expect(pay()).toBeNull();
  retry()!.click();
  await flush(el);
  expect(getBillBalance).toHaveBeenCalledTimes(2);
  expect(retry()).toBeNull();
  expect(root.querySelector("[data-give-back]")).not.toBeNull();
});

describe("till-app: giving back a bill payment", () => {
  const partly = billOf({ outstanding: "70.00", hasPayments: true });
  const cashPaid = paymentOf();
  const keyedCard = paymentOf({
    method: "card",
    entry: "manual",
    applied: "50.00",
    tendered: null,
    change: null,
    refundNeeds: { toCard: "sale.refund", inCash: "sale.refund" },
  });
  const readerCard = paymentOf({
    ...keyedCard,
    entry: "reader",
    refundNeeds: { toCard: "payment.take", inCash: "sale.refund" },
  });
  const refundOf = (over: Partial<BillRefundView> = {}): BillRefundView => ({
    id: "r-1",
    paymentId: "pay-1",
    submissionId: "rs-1",
    appliedAmount: "50.00",
    tipAmount: "0.00",
    reason: "Charged twice",
    state: "completed",
    createdAt: "2026-09-30T20:10:00.000Z",
    completedAt: "2026-09-30T20:10:00.000Z",
    ...over,
  });
  const holding = (payment: BillPaymentView) =>
    balanceOf({ received: "50.00", outstanding: "70.00", payments: [payment] });
  const givenBack = (payment: BillPaymentView, refund: BillRefundView): BillRefundResult => ({
    replayed: false,
    refund,
    balance: balanceOf({ payments: [{ ...payment, refunds: [refund] }] }),
  });
  const manager = [{ personId: "m-1", displayName: "Marta" }];
  const chargedTwice = { ...cancelReason, id: "Charged twice", name: "Charged twice" };
  const refundReasons = () => ({
    listAdjustmentReasons: vi.fn().mockResolvedValue([cancelReason, chargedTwice]),
  });

  const refundDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillBillRefundDialog>("till-bill-refund-dialog");
  const inRefund = (el: TillApp, selector: string) =>
    refundDialog(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(selector);
  const approval = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog[data-refund-approval]",
    );
  const refunds = () =>
    vi
      .mocked(api.refundBillPayment)
      .mock.calls.map(([billId, paymentId, request]) => ({ billId, paymentId, request }));
  const notPermitted = {
    code: "authorization.not_permitted",
    status: 403,
    permission: "sale.refund",
  };
  /** The server as it answers an operator who cannot give refunds: refused without a PIN, and a
   * refund carrying one answered by `withPin`. */
  const needsApproval =
    (withPin: (request: BillRefundRequest) => Promise<unknown>) =>
    (_billId: string, _paymentId: string, request: BillRefundRequest) =>
      request.override === undefined ? Promise.reject(notPermitted) : withPin(request);

  /** The bill holding `payment`, its dialog open, and a refund of it asked with `reason`. */
  async function askRefund(
    overrides: Record<string, unknown>,
    payment: BillPaymentView,
    reason = "Charged twice",
  ): Promise<TillApp> {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(holding(payment)),
      listApprovers: vi.fn().mockResolvedValue(manager),
      ...refundReasons(),
      ...overrides,
    });
    await signInAndAskRefund(el, payment, reason);
    return el;
  }

  async function signInAndAskRefund(
    el: TillApp,
    payment: BillPaymentView,
    reason = "Charged twice",
    way = payment.method === "card" && payment.id,
  ): Promise<void> {
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, `[data-payment-refund="${payment.id}"]`);
    await chooseRefundReason(el, reason, () => {
      if (way) inRefund(el, `[data-way="${way}"]`)!.click();
    });
  }

  async function typeRefund(el: TillApp, amount: string): Promise<void> {
    const field = inRefund(el, 'wt-price-input[name="amount"]')!;
    const input = field.shadowRoot!.querySelector("input")!;
    input.value = amount;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await refundDialog(el)!.updateComplete;
  }

  async function chooseRefundReason(
    el: TillApp,
    reason: string,
    beforeSubmit?: () => void,
  ): Promise<void> {
    const combo = inRefund(
      el,
      'wt-combobox[name="reason"]',
    ) as HTMLElementTagNameMap["wt-combobox"];
    await expect
      .poll(() => combo.options.find((option) => option.label === reason)?.value)
      .toBeDefined();
    combo.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: combo.options.find((option) => option.label === reason)!.value },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    beforeSubmit?.();
    await flush(el);
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
  }

  async function pinPad(el: TillApp, digits: string): Promise<void> {
    const override = approval(el)!;
    await chooseApprover(override, "m-1");
    for (const digit of digits) {
      override
        .shadowRoot!.querySelector("till-numeric-pad")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!
        .click();
      await override.updateComplete;
    }
    override.shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
    await flush(el);
  }

  it("passes the wide table's order edge to a refund opened from Pay", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    onTestFinished(() => page.viewport(viewport.width, viewport.height));
    await page.viewport(1180, 820);
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(holding(cashPaid)),
      ...refundReasons(),
    });
    const order = await openTable(el);
    await openDialog(el, "rest");
    await press(el, `[data-payment-refund="${cashPaid.id}"]`);
    const edge = order.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect().left;
    expect(edge).toBeGreaterThan(0);
    expect(refundDialog(el)!.shadowRoot!.querySelector("wt-dialog")!.panelInset).toBeCloseTo(
      edge,
      0,
    );
  });

  it("an accepted refund clears dirty input before the following bill read starts", async () => {
    const refunded = givenBack(cashPaid, refundOf());
    let accepted = false;
    const dirtyAtRead: boolean[] = [];
    const getTablesState = vi.fn(async () => {
      if (accepted) {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        dirtyAtRead.push(event.defaultPrevented);
      }
      return [heldTable()];
    });
    const el = await askRefund(
      {
        getTablesState,
        refundBillPayment: vi.fn(async () => {
          accepted = true;
          return refunded;
        }),
      },
      cashPaid,
    );
    await expect.poll(() => dirtyAtRead.length).toBeGreaterThan(0);
    expect(dirtyAtRead).toEqual([false]);
    expect(refundDialog(el)).toBeNull();
    expect(refunds()).toEqual([
      {
        billId: "wo-4",
        paymentId: "pay-1",
        request: {
          submissionId: expect.any(String),
          appliedAmount: "50.00",
          tipAmount: "0.00",
          reason: "Charged twice",
        },
      },
    ]);
  });

  it("gives back the cash payment of an operator who can give refunds with no PIN, and asks for none", async () => {
    const refundBillPayment = vi.fn().mockResolvedValue(givenBack(cashPaid, refundOf()));
    const el = await askRefund({ refundBillPayment }, cashPaid);

    expect(refunds()).toEqual([
      {
        billId: "wo-4",
        paymentId: "pay-1",
        request: {
          submissionId: expect.any(String),
          appliedAmount: "50.00",
          tipAmount: "0.00",
          reason: "Charged twice",
        },
      },
    ]);
    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(approval(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
    expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
    expect(inDialog(el, "[data-payment-refunded] wt-menu-row")).toMatchObject({
      label: "Refunded in cash",
      value: "−€50.00",
    });
  });

  const earlierCard = {
    ...readerCard,
    id: "reader",
    applied: "12.00",
    receivedAt: "2026-09-30T20:01:00.000Z",
  };
  const laterCash = {
    ...cashPaid,
    id: "later",
    applied: "3.00",
    tendered: "3.00",
    receivedAt: "2026-09-30T20:06:00.000Z",
  };
  it.each(["success", "second refused", "card only", "switch", "lost", "chosen drawer"])(
    "splits one Cash refund with one PIN or selects the card (%s)",
    async (outcome) => {
      const chosen = outcome === "chosen drawer";
      const drawerKey = "waitron-dashboard-document-printer:drawer";
      if (chosen) onTestFinished(() => localStorage.removeItem(drawerKey));
      let offline = outcome === "lost";
      const switched = outcome === "switch";
      const takesCash = outcome !== "card only";
      const card = { ...earlierCard, applied: "1.00", held: "7.00" };
      const cash = {
        ...laterCash,
        refundNeeds: { inCash: "payment.take" as const },
        applied: "0.00",
        held: "3.00",
      };
      const paid = refundOf({ paymentId: cash.id, appliedAmount: "3.00" });
      const back: BillRefundView[] = [];
      const fromCard = (refund: BillRefundView) => {
        back.push(refund);
        return givenBack(card, refund);
      };
      const balance = (partial: boolean) =>
        balanceOf({
          total: "1.00",
          received: "1.00",
          outstanding: partial ? "-7.00" : "-10.00",
          overpaid: partial ? "7.00" : "10.00",
          payments: [{ ...card, refunds: back }, partial ? { ...cash, refunds: [paid] } : cash],
          refundDestinations: {
            keptTip: [],
            overpaid: [
              {
                method: "cash",
                ...(partial
                  ? { paymentId: card.id }
                  : {
                      shares: [
                        { paymentId: card.id, amount: "7.00" },
                        { paymentId: cash.id, amount: "3.00" },
                      ],
                    }),
                maximum: partial ? "7.00" : "10.00",
                available: true,
                reason: null,
              },
              {
                method: "card",
                paymentId: card.id,
                maximum: "7.00",
                available: true,
                reason: null,
              },
            ],
          },
        });
      let partial = false;
      const { el } = await mountApp({
        refundDrawers: async () => (chosen ? [{ id: "bar", name: "Bar" }] : null),
        listApprovers: vi.fn().mockResolvedValue(manager),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: takesCash
            ? [...till.capabilities, "take-cash"]
            : ["integrated-card-payment"],
        }),
        getPartyBills: vi.fn(async () => [
          billOf({
            hasPayments: true,
            outstanding: partial ? "-7.00" : "-10.00",
            overpaid: partial ? "7.00" : "10.00",
          }),
        ]),
        getBillBalance: vi.fn(async () => balance(partial)),
        refundBillPayment: vi
          .fn()
          .mockImplementationOnce(async () => {
            if (chosen)
              return fromCard(
                refundOf({ paymentId: card.id, appliedAmount: "7.00", method: "cash" }),
              );
            if (!takesCash)
              return givenBack(card, refundOf({ paymentId: card.id, appliedAmount: "2.00" }));
            partial = true;
            return { refund: paid, balance: balance(true) };
          })
          .mockImplementation(async () => {
            if (offline) throw new TypeError("Failed to fetch");
            if (outcome !== "success" && refunds().length === 2)
              throw { code: "drawer.no_printer", status: 409 };
            return fromCard(
              refundOf({
                id: "r-2",
                paymentId: card.id,
                appliedAmount: "2.00",
                ...(!switched && { method: "cash" }),
              }),
            );
          }),
      });
      const order = await openTable(el, takesCash ? [] : ["payment.take"]);
      const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
      await expect.poll(button).not.toBeNull();
      button()!.click();
      await expect.poll(() => refundDialog(el)).not.toBeNull();
      const submit = () => inRefund(el, "[data-refund-continue]")!;
      expect(text(submit())).toBe(takesCash ? "Refund €10.00" : "Refund €7.00");
      const input = inRefund(el, 'wt-price-input[name="amount"]')!.shadowRoot!.querySelector(
        "input",
      )!;
      if (chosen) {
        const drawer = () => inRefund(el, "wt-combobox[name=drawer]");
        await expect.poll(drawer).not.toBeNull();
        drawer()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "bar" } }));
        submit().click();
        await expect.poll(() => approval(el)).not.toBeNull();
        await pinPad(el, "1234");
        await expect.poll(() => refunds().length).toBeGreaterThan(0);
        expect(refunds()).toMatchObject([
          {
            paymentId: card.id,
            request: {
              appliedAmount: "10.00",
              drawer: "bar",
              split: true,
              cashInstead: true,
              overpaid: true,
              override: { personId: "m-1", pin: "1234" },
            },
          },
        ]);
        await expectRefundRows(el, [["Refunded in cash", "−€7.00"]]);
        expect(localStorage.getItem(drawerKey)).toBe("bar");
        return;
      }
      input.value = takesCash ? "5.00" : "2.00";
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await refundDialog(el)!.updateComplete;
      if (!takesCash) {
        expect(text(submit())).toBe("Refund €2.00");
        submit().click();
        await expect
          .poll(refunds)
          .toMatchObject([{ paymentId: card.id, request: { appliedAmount: "2.00" } }]);
        expect(refunds()[0]!.request).not.toHaveProperty("cashInstead");
        return;
      }
      expect(text(submit())).toBe("Refund €5.00");
      submit().click();
      await expect.poll(() => approval(el)).not.toBeNull();
      expect(vi.mocked(api.listApprovers).mock.calls[0]![0]).toBe("sale.refund");
      expect(refunds()).toEqual([]);
      await pinPad(el, "1234");
      const override = { personId: "m-1", pin: "1234" };
      await expect
        .poll(() => (offline ? refunds().slice(0, 2) : refunds()))
        .toMatchObject([
          { paymentId: cash.id, request: { appliedAmount: "3.00", overpaid: true, override } },
          {
            paymentId: card.id,
            request: { appliedAmount: "2.00", cashInstead: true, overpaid: true, override },
          },
        ]);
      expect(refunds()[0]!.request).not.toHaveProperty("cashInstead");
      const both: [string, string][] = [
        ["Refunded in cash", "−€2.00"],
        ["Refunded in cash", "−€3.00"],
      ];
      if (outcome === "success") {
        await expectRefundRows(el, both);
        return;
      }
      await expect
        .poll(() => text(inRefund(el, "[slot=footer] [data-pay-refunded]")), { timeout: 3000 })
        .toBe("Refunded €3.00 in cash.");
      const error = inRefund(el, "wt-form-actions")!.shadowRoot!.querySelector("[data-error]");
      const gap = submit().getBoundingClientRect().top - error!.getBoundingClientRect().bottom;
      expect(gap).toBeGreaterThanOrEqual(11.9);
      expect(gap).toBeLessThanOrEqual(12.1);
      offline = false;
      if (switched) inRefund(el, '[data-way="reader"]')!.click();
      await expect.poll(() => text(submit())).toBe("Refund €2.00");
      submit().click();
      await expect.poll(() => approval(el)).not.toBeNull();
      await pinPad(el, "1234");
      if (switched) {
        await expectRefundRows(el, [["Refunded to the card", "−€2.00"], both[1]!]);
        expect(refunds().at(-1)!.request).not.toHaveProperty("cashInstead");
        return;
      }
      await expectRefundRows(el, both);
      expect(refunds().at(-1)).toMatchObject({
        paymentId: card.id,
        request: { appliedAmount: "2.00", cashInstead: true, override },
      });
      expect(refunds().at(-1)!.request.submissionId).toBe(refunds()[1]!.request.submissionId);
      expect(refunds()[1]!.request.submissionId).not.toBe(refunds()[0]!.request.submissionId);
    },
  );

  it("refunds the box's single €5 share in cash from the card despite €3 later cash", async () => {
    const card = earlierCard;
    const cash = laterCash;
    const due = { total: "10.00", outstanding: "-5.00", overpaid: "5.00" };
    const { el } = await mountApp({
      listApprovers: vi.fn().mockResolvedValue(manager),
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ ...due, hasPayments: true })]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          ...due,
          received: "15.00",
          payments: [card, cash],
          refundDestinations: {
            keptTip: [],
            overpaid: [
              {
                method: "cash",
                paymentId: card.id,
                maximum: "5.00",
                available: true,
                reason: null,
              },
              {
                method: "card",
                paymentId: card.id,
                maximum: "5.00",
                available: true,
                reason: null,
              },
            ],
          },
        }),
      ),
      refundBillPayment: vi
        .fn()
        .mockResolvedValue(
          givenBack(card, refundOf({ paymentId: card.id, method: "cash", appliedAmount: "5.00" })),
        ),
    });
    const order = await openTable(el);
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    button()!.click();
    await expect.poll(() => refundDialog(el)).not.toBeNull();
    expect(text(inRefund(el, "[data-refund-continue]"))).toBe("Refund €5.00");
    expect(inRefund(el, "[data-refund-payment-choice]")).toBeNull();
    inRefund(el, "[data-refund-continue]")!.click();
    await expect
      .poll(() => approval(el)?.reason)
      .toBe("Enter a PIN with Give cash refunds permission");
    expect(refunds()).toEqual([]);
    await pinPad(el, "1234");
    expect(refunds()).toEqual([
      {
        billId: "wo-4",
        paymentId: card.id,
        request: {
          submissionId: expect.any(String),
          appliedAmount: "5.00",
          tipAmount: "0.00",
          reason: "Overpaid",
          overpaid: true,
          cashInstead: true,
          override: { personId: "m-1", pin: "1234" },
        },
      },
    ]);
  });

  it("opens Refund directly from the overpaid Table bill and picks the newest cash payment", async () => {
    const newestCash = { ...cashPaid, id: "cash-new", receivedAt: "2026-09-30T20:06:00.000Z" };
    const oldCash = { ...cashPaid, id: "cash-old", createdAt: "2026-09-30T20:01:00.000Z" };
    const card = { ...readerCard, id: "card", createdAt: "2026-09-30T20:08:00.000Z" };
    const withPin = vi.fn().mockResolvedValue(givenBack(newestCash, refundOf()));
    const { el } = await mountApp({
      listApprovers: vi.fn().mockResolvedValue(manager),
      refundBillPayment: needsApproval(withPin),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          received: "150.00",
          outstanding: "-30.00",
          overpaid: "30.00",
          payments: [card, oldCash, newestCash],
        }),
      ),
      ...refundReasons(),
    });
    const order = await openTable(el);
    const orderPath = location.pathname;
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    button()!.click();
    await flush(el);

    expect(dialog(el) !== null).toBe(false);
    expect(refundDialog(el)?.payment.id).toBe("cash-new");
    const refund = refundDialog(el);
    const refundPath = location.pathname;
    inRefund(el, "[data-refund-continue]")!.click();
    await expect.poll(() => approval(el)).not.toBeNull();
    history.back();
    await expect.poll(() => approval(el)).toBeNull();
    expect(location.pathname).toBe(refundPath);
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => replace.mockRestore());
    history.forward();
    await expect.poll(() => replace.mock.calls.length).toBeGreaterThan(0);
    expect(refundDialog(el)).toBe(refund);
    expect(approval(el)).toBeNull();
    expect(location.pathname).toBe(refundPath);
    inRefund(el, "[data-refund-continue]")!.click();
    await expect.poll(() => approval(el)).not.toBeNull();
    replace.mockClear();
    await pinPad(el, "1234");
    await expect.poll(() => location.pathname).toBe(orderPath);
    expect(dialog(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
    expect(
      replace.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
    ).not.toContain(orderPath + "/payment/pay");
  });

  it("Escape on the overpaid Table bill's Refund closes it at once, and it slides away", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          received: "150.00",
          outstanding: "-30.00",
          overpaid: "30.00",
          payments: [cashPaid],
        }),
      ),
      ...refundReasons(),
    });
    el.style.setProperty("--wt-duration-move", "9s");
    const order = await openTable(el);
    const orderPath = location.pathname;
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    button()!.click();
    await flush(el);
    const refund = refundDialog(el)!;
    expect(refund.overpaid).toBeTruthy();
    await endSlideOf(refund);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => location.pathname).toBe(orderPath);
    await vi.waitFor(() => expect(refund.inert || !refund.isConnected).toBe(true));
    await expectSlidesAway(refund);
  });

  it.each([
    ["the box cannot read the payments", t("bill_pay.balance_unavailable")],
    ["another till has already settled the excess", codeMessage("bill.not_overpaid", "en")],
    ["a card refund is already pending", codeMessage("bill.refund_in_progress", "en")],
  ])("Refund stays on the bill and says why when %s", async (reason, wording) => {
    const getBillBalance = vi.fn().mockResolvedValue(
      balanceOf({
        received: "150.00",
        outstanding: "-30.00",
        overpaid: "30.00",
        payments: [cashPaid],
      }),
    );
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
      getBillBalance,
    });
    const order = await openTable(el);
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    if (reason === "the box cannot read the payments")
      getBillBalance.mockRejectedValue(new Error("unread"));
    else if (reason === "another till has already settled the excess")
      getBillBalance.mockResolvedValue(
        balanceOf({ status: "settled", outstanding: "0.00", payments: [cashPaid] }),
      );
    else
      getBillBalance.mockResolvedValue(
        balanceOf({
          received: "150.00",
          outstanding: "-30.00",
          overpaid: "30.00",
          payments: [
            {
              ...readerCard,
              applied: "150.00",
              refunds: [refundOf({ state: "pending", completedAt: null })],
            },
          ],
        }),
      );

    button()!.click();
    await expect.poll(() => text(appRefusal(el))).toBe(wording);
    expect(dialog(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
  });

  it.each(["Refund", "View payments"])(
    "refunds day-close excess from %s without opening the receipt",
    async (entry) => {
      const balance = balanceOf({
        status: "placed",
        dayClosed: true,
        saleId: "day-close-sale",
        received: "150.00",
        outstanding: "-30.00",
        overpaid: "30.00",
        payments: [
          paymentOf({
            applied: "152.00",
            tip: "3.00",
            tendered: "155.00",
            refunds: [refundOf({ appliedAmount: "2.00" })],
          }),
        ],
      });
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([
          billOf({
            status: balance.status,
            invoiceNumber: "A/45",
            receiptAvailable: true,
            hasPayments: true,
            outstanding: balance.outstanding,
            overpaid: balance.overpaid,
          }),
        ]),
        getBillBalance: vi.fn().mockResolvedValue(balance),
        refundBillPayment: vi
          .fn()
          .mockResolvedValue(givenBack(balance.payments[0]!, refundOf({ appliedAmount: "30.00" }))),
        ...refundReasons(),
      });
      const order = await openTable(el);
      const direct = entry === "Refund";
      const button = () =>
        order.shadowRoot!.querySelector<HTMLElement>(
          direct ? "[data-give-back]" : "[data-view-payments]",
        );
      await expect.poll(button).not.toBeNull();
      button()!.click();
      if (!direct) {
        await expect.poll(() => dialog(el)).not.toBeNull();
        await expect.poll(() => inDialog(el, '[data-payment-refund="pay-1"]')).not.toBeNull();
        await press(el, '[data-payment-refund="pay-1"]');
      }

      await expect.poll(() => refundDialog(el)?.suggested).toBe("30.00");
      expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
      expect(dialog(el) === null).toBe(direct);
      const amount = () =>
        refundDialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
          'wt-price-input[name="amount"]',
        )!;
      const changeAmount = async (value: string) => {
        const input = amount().shadowRoot!.querySelector("input")!;
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        await refundDialog(el)!.updateComplete;
      };
      await changeAmount("31.00");
      inRefund(el, "[data-refund-continue]")!.click();
      await refundDialog(el)!.updateComplete;
      expect(amount().error).toBe(
        t("bill_refund.amount_invalid").replace("{amount}", money("30.00")),
      );
      await changeAmount("30.00");
      inRefund(el, "[data-refund-continue]")!.click();
      await expect
        .poll(() => vi.mocked(api.refundBillPayment).mock.calls[0]?.slice(0, 3))
        .toEqual([
          "wo-4",
          "pay-1",
          expect.objectContaining({ appliedAmount: "30.00", tipAmount: "0.00", overpaid: true }),
        ]);
    },
  );

  it("shows the lower amount after the box refuses a stale direct refund", async () => {
    const cash = { method: "cash", paymentId: "pay-1", available: true, reason: null } as const;
    const due = { overpaid: "9.00", outstanding: "-9.00", hasPayments: true };
    const balance = (maximum: string, refunds: BillRefundView[] = []) =>
      balanceOf({
        overpaid: maximum,
        outstanding: `-${maximum}`,
        payments: [paymentOf({ applied: "129.00", refunds })],
        refundDestinations: { keptTip: [], overpaid: [{ ...cash, maximum }] },
      });
    const getBillBalance = vi.fn().mockResolvedValue(balance("9.00"));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf(due)]),
      getBillBalance,
      ...refundReasons(),
      refundBillPayment: vi.fn(async () => {
        getBillBalance.mockResolvedValue(balance("5.00", [refundOf({ appliedAmount: "4.00" })]));
        throw { code: "bill.overpaid_changed", status: 409, params: { overpaid: "5.00" } };
      }),
    });
    emit(await openTable(el), "table-give-back", { excess: "9.00" });
    await expect.poll(() => refundDialog(el)).not.toBeNull();
    expect(inRefund(el, '[name="amount"]')).toMatchObject({ value: "9.00" });
    inRefund(el, "[data-refund-continue]")!.click();
    await expect.poll(() => inRefund(el, '[name="amount"]')).toMatchObject({ value: "5.00" });
    expect(inRefund(el, "wt-form-actions")!.error).toBe(codeMessage("bill.overpaid_changed"));
    expect(refunds().map(({ request }) => request)).toMatchObject([
      { appliedAmount: "9.00", overpaid: true },
    ]);
  });

  it("offers nothing again from the order's Refund once another till has refunded all of the excess", async () => {
    const paid = paymentOf({ applied: "150.00" });
    const over = balanceOf({
      received: "150.00",
      outstanding: "-30.00",
      overpaid: "30.00",
      payments: [paid],
    });
    const refund = refundOf({ appliedAmount: "30.00" });
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
      getBillBalance: vi.fn().mockResolvedValue(over),
      ...refundReasons(),
      refundBillPayment: vi.fn(async () => {
        const settled = { received: "120.00", outstanding: "0.00" };
        vi.mocked(api.getBillBalance).mockResolvedValue(
          balanceOf({ ...settled, payments: [{ ...paid, refunds: [refund] }] }),
        );
        throw { code: "bill.not_overpaid", status: 409 };
      }),
    });
    const order = await openTable(el);
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    button()!.click();
    await expect.poll(() => refundDialog(el)).not.toBeNull();
    const amount = () => inRefund(el, '[name="amount"]');
    expect(amount()).toMatchObject({ value: "30.00" });
    inRefund(el, "[data-refund-continue]")!.click();
    await expect.poll(() => refundDialog(el)?.overpaid?.excess).toBe("0.00");
    await flush(el);
    expect.soft(amount()).toMatchObject({ value: "" });
    await chooseRefundReason(el, "Charged twice");
    expect(refundDialog(el)).not.toBeNull();
    expect(refunds()).toHaveLength(1);
  });

  it("drops a direct card refund's waiting notice once the bill read shows it complete", async () => {
    const payment = { ...readerCard, applied: "150.00" };
    const before = balanceOf({
      received: "150.00",
      outstanding: "-30.00",
      overpaid: "30.00",
      payments: [payment],
    });
    const pending = refundOf({ state: "pending", completedAt: null, appliedAmount: "30.00" });
    const completed = refundOf({ appliedAmount: "30.00" });
    const getBillBalance = vi.fn().mockResolvedValue(before);
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
        ]),
      getBillBalance,
      refundBillPayment: vi.fn().mockResolvedValue({
        refund: pending,
        balance: { ...before, payments: [{ ...payment, refunds: [pending] }] },
      }),
    });
    const order = await openTable(el);
    const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
    await expect.poll(button).not.toBeNull();
    button()!.click();
    await expect.poll(() => refundDialog(el)).not.toBeNull();
    inRefund(el, `[data-way="${payment.id}"]`)!.click();
    inRefund(el, "[data-refund-continue]")!.click();
    const outcome = () => text(order.shadowRoot!.querySelector("[data-refund-outcome]"));
    await expect.poll(outcome).toBe(t("bill_refund.pending").replace("{amount}", money("30.00")));

    getBillBalance.mockResolvedValue(givenBack(payment, completed).balance);
    emit(order, "bill-balance-retry");
    await expect.poll(outcome).toBe("");
    await expectRefundRows(el, [["Refunded to the card", "−€30.00"]]);
  });

  it("closes after a full refund of the last payment on a zero-total bill", async () => {
    const bill = billOf({ total: "0.00", outstanding: "0.00", hasPayments: true, reopened: true });
    const holding = balanceOf({
      total: "0.00",
      received: "50.00",
      outstanding: "-50.00",
      overpaid: "50.00",
      payments: [cashPaid],
    });
    const refund = refundOf();
    const refunded = balanceOf({
      total: "0.00",
      outstanding: "0.00",
      payments: [{ ...cashPaid, left: "0.00", refunds: [refund] }],
    });
    const ticket = { ...invoiceOf("0.00"), payments: [] };
    const reply = deferred<ZeroCloseResult>();
    const recordSale = vi.fn();
    const closeZeroBill = vi.fn().mockReturnValue(reply.promise);
    const printReceipt = vi.fn();
    const requestEmailDelivery = vi.fn();
    const getPartyBills = vi
      .fn()
      .mockResolvedValue([{ ...bill, holdsMoney: true, overpaid: "50.00" }]);
    const getBillBalance = vi.fn().mockResolvedValue(holding);
    const { el } = await mountApp({
      ...refundReasons(),
      getPartyBills,
      getBillBalance,
      getTabLines: vi
        .fn()
        .mockResolvedValue({ lines: [line({ unitPriceGross: "0.00" })], revision: 0 }),
      refundBillPayment: vi.fn(async () => {
        getPartyBills.mockResolvedValue([bill]);
        getBillBalance.mockResolvedValue(refunded);
        return { refund, balance: refunded };
      }),
      ...{ recordSale, closeZeroBill, printReceipt, requestEmailDelivery },
    });
    const order = await openTable(el);
    await expect.poll(() => order.shadowRoot!.querySelector("[data-give-back]")).not.toBeNull();
    order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
    await flush(el);
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    await expectRefundRows(el, [["Refunded in cash", "−€50.00"]]);
    await closeBillPay(el);
    expect(refundDialog(el)).toBeNull();
    expect(dialog(el)).toBeNull();

    const foot = () => [
      ...order.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
        "[data-order-foot-bar] [data-foot]",
      ),
    ];
    const off = () => foot().map(({ disabled }) => disabled);
    await expect.poll(off).toEqual([false, false]);
    expect(foot().map(text)).toEqual(["Print corrected receipt", "Email corrected receipt"]);
    pastEarlyPress();
    foot()[0]!.click();
    foot()[0]!.click();
    await expect.poll(off).toEqual([true, true]);
    const correction = { saleId: "sale-2", fullInvoice: false, way: "printed" as const };
    reply.resolve({ ...ticket, correction });
    await flush(el);
    expect(closeZeroBill.mock.calls).toEqual([
      ["wo-4", expect.objectContaining({ receipt: { medium: "print" } })],
    ]);
    for (const other of [recordSale, printReceipt, requestEmailDelivery])
      expect(other).not.toHaveBeenCalled();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });

  it.each([
    ["0.00", false],
    ["0.00", true],
    ["5.00", false],
  ] as const)(
    "prints a handheld's correction with one payment of zero, starting no reader, after reading %s (takes cash: %s)",
    async (latestTotal, takesCash) => {
      const balance = balanceOf({
        total: "0.00",
        outstanding: "0.00",
        payments: [{ ...cashPaid, left: "0.00", refunds: [refundOf()] }],
      });
      const ticket = { ...invoiceOf("0.00"), payments: [] };
      const wire = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method !== "POST")
          return Response.json({ ...balance, total: latestTotal, outstanding: latestTotal });
        return latestTotal === "0.00"
          ? Response.json({ outcome: "settled", balance, invoice: ticket })
          : Response.json(
              { error: { code: "management.request_invalid", params: { field: "amount" } } },
              { status: 400 },
            );
      });
      const client = new RealTillApi("", wire);
      const { el } = await mountApp({
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          formFactor: "pos",
          capabilities: [
            "take-orders",
            "print-receipt",
            "integrated-card-payment",
            ...(takesCash ? ["take-cash"] : []),
          ],
        }),
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            billOf({ total: "0.00", outstanding: "0.00", hasPayments: true, reopened: true }),
          ]),
        getBillBalance: vi.fn().mockResolvedValue(balance),
        getTabLines: vi.fn().mockResolvedValue({
          lines: [line({ unitPriceGross: "0.00" })],
          revision: 0,
        }),
        closeZeroBill: client.closeZeroBill.bind(client),
        smallScreen: true,
      });
      const order = await openTable(el);
      expect(order.handheld).toBe(true);
      expect(order.takesCash).toBe(takesCash);
      const print = () => order.shadowRoot!.querySelector<HTMLElement>('[data-foot="close-print"]');
      await expect.poll(() => text(print())).toBe("Print corrected receipt");
      pastEarlyPress();
      print()!.click();
      await flush(el);

      const writes = wire.mock.calls.filter(([, request]) => request?.method === "POST");
      expect(writes).toHaveLength(1);
      expect(api.takeBillPayment).not.toHaveBeenCalled();
      expect(writes[0]![0]).toBe("/api/working-orders/wo-4/payments");
      expect(JSON.parse(String(writes[0]![1]!.body))).toEqual({
        kind: "contribution",
        ...(takesCash ? { method: "cash", tendered: "0.00" } : { method: "card", entry: "reader" }),
        ...{ receipt: { medium: "print" }, revision: 0 },
        amount: "0.00",
        applied: "0.00",
        tip: "0.00",
        dining: "eat_in",
        expectedEdit: expect.any(Object),
        submissionId: expect.any(String),
        shownInvoice: null,
      });
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      if (latestTotal !== "0.00")
        await expect
          .poll(() => text(order.shadowRoot!.querySelector("[data-order-foot-bar]")))
          .toContain(codeMessage("bill.allocation_changed"));
    },
  );

  it("offers Print and Email for a free dish with a kept tip once the balance is known", async () => {
    const bill = billOf({
      total: "0.00",
      outstanding: "0.00",
      hasPayments: true,
      holdsMoney: true,
    });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([bill]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          total: "0.00",
          outstanding: "0.00",
          tips: "2.00",
          payments: [{ ...cashPaid, tip: "2.00", tendered: "52.00", refunds: [refundOf()] }],
        }),
      ),
      getTabLines: vi
        .fn()
        .mockResolvedValue({ lines: [line({ unitPriceGross: "0.00" })], revision: 0 }),
    });
    const order = await openTable(el);
    await showBillFooter(order);
    expect(order.shadowRoot!.querySelector('[data-foot="close-print"]')).not.toBeNull();
    expect(order.shadowRoot!.querySelector('[data-foot="close-email"]')).not.toBeNull();
    expect(order.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
    order.billBalance = null;
    await order.updateComplete;
    expect(order.shadowRoot!.querySelector("[data-bill-payments]")).not.toBeNull();
    expect(order.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
  });

  const acknowledgmentOf = (refund: BillRefundView, workingOrderId = "wo-4") => ({
    parent: "bill" as const,
    workingOrderId,
    paymentReference: refund.paymentId,
    refund,
    printQueued: false,
    issuer: { venueName: "Venue", nif: "61000002T" },
    customerName: null,
    method: "cash" as const,
    last4: null,
  });

  it("retries a refused acknowledgment print without refunding twice", async () => {
    const refund = refundOf();
    const refundBillPayment = vi.fn().mockResolvedValue(givenBack(cashPaid, refund));
    const reprintTenderRefund = vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue(undefined);
    const el = await askRefund(
      {
        refundBillPayment,
        getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgmentOf(refund)),
        reprintTenderRefund,
      },
      cashPaid,
    );
    await press(el, '[data-payment-refund-ack="r-1"]');
    const root = () => el.shadowRoot!.querySelector("till-refund-acknowledgment")?.shadowRoot;
    const print = () => root()?.querySelector<HTMLElement>("[data-refund-reprint]");
    await expect.poll(print).toBeTruthy();
    print()!.click();
    await expect
      .poll(() => root()?.querySelector(".form-message")?.textContent)
      .toContain(t("refund_ack.print_failed"));
    print()!.click();
    await expect.poll(print).toBeNull();
    expect(root()!.querySelector(".form-message")).toBeNull();
    expect(reprintTenderRefund).toHaveBeenCalledTimes(2);
    expect(refundBillPayment).toHaveBeenCalledOnce();
  });

  it("opens the completed payment refund's acknowledgment and prints it once on request", async () => {
    const refund = refundOf();
    const refundBillPayment = vi.fn().mockResolvedValue(givenBack(cashPaid, refund));
    const getTenderRefundAcknowledgment = vi.fn().mockResolvedValue(acknowledgmentOf(refund));
    const reprintTenderRefund = vi.fn().mockResolvedValue(undefined);
    const el = await askRefund(
      {
        refundBillPayment,
        getTenderRefundAcknowledgment,
        reprintTenderRefund,
      },
      cashPaid,
    );
    expect(reprintTenderRefund).not.toHaveBeenCalled();
    await press(el, '[data-payment-refund-ack="r-1"]');
    const receipt = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    await expect.poll(() => receipt()).not.toBeNull();
    expect(getTenderRefundAcknowledgment).toHaveBeenCalledWith(refund.id);
    expect(receipt()!.shadowRoot!.textContent).not.toContain(t("tender_refund.completed"));
    expect(reprintTenderRefund).not.toHaveBeenCalled();
    receipt()!.shadowRoot!.querySelector<HTMLElement>("[data-refund-reprint]")!.click();
    await expect
      .poll(() => receipt()!.shadowRoot!.querySelector("[data-refund-reprint]"))
      .toBeNull();
    expect(reprintTenderRefund).toHaveBeenCalledExactlyOnceWith(refund.id, undefined);
    expect(refundBillPayment).toHaveBeenCalledOnce();
    receipt()!.shadowRoot!.querySelector<HTMLElement>("[data-back-to-find-bill]")!.click();
    await expect.poll(() => receipt()).toBeNull();
    expect(dialog(el)).not.toBeNull();
    expect(inDialog(el, "[data-payment-refunded]")).not.toBeNull();
  });

  it("Back from a refund acknowledgment keeps the Pay form", async () => {
    const refund = refundOf();
    const acknowledgment = acknowledgmentOf(refund);
    const reply = deferred<typeof acknowledgment>();
    const getTenderRefundAcknowledgment = vi.fn().mockReturnValue(reply.promise);
    const el = await askRefund(
      {
        refundBillPayment: vi.fn().mockResolvedValue(givenBack(cashPaid, refund)),
        getTenderRefundAcknowledgment,
      },
      cashPaid,
    );
    await choosePayWay(el, "contribution");
    await type(el, "amount", "3.50");
    await reviewAmount(el);
    const payPath = location.pathname;
    expect(payPath).toMatch(/^\/app\/.*\/payment\/amount-review$/);
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      push.mockRestore();
      replace.mockRestore();
    });
    const receipt = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    const link = '[data-payment-refund-ack="r-1"]';

    const closeMethods = [
      () => history.back(),
      () => userEvent.keyboard("{Escape}"),
      () => receipt()!.shadowRoot!.querySelector<HTMLElement>("[data-back-to-find-bill]")!.click(),
    ];
    for (const [index, close] of closeMethods.entries()) {
      push.mockClear();
      await press(el, link);
      if (index === 0) {
        expect(getTenderRefundAcknowledgment).toHaveBeenCalledOnce();
        expect(receipt()).toBeNull();
        expect(push).not.toHaveBeenCalled();
        expect(location.pathname).toBe(payPath);
        reply.resolve(acknowledgment);
      }
      await expect.poll(receipt).not.toBeNull();
      expect(push).toHaveBeenCalledOnce();
      expect(location.pathname).toBe(payPath.replace(/amount-review$/, "refund-acknowledgment"));

      await close();
      await expect.poll(receipt).toBeNull();
      expect(location.pathname).toBe(payPath);
      expect(dialog(el)?.checkedQuote?.request.asked.choice).toEqual({
        kind: "contribution",
        amount: "3.50",
      });
      await expect.poll(() => dialog(el)?.shadowRoot?.activeElement).toBe(inDialog(el, link));
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    }

    replace.mockClear();
    history.forward();
    await expect.poll(() => replace.mock.calls.length).toBe(1);
    expect(location.pathname).toBe(payPath);
    expect(receipt()).toBeNull();
    expect(getTenderRefundAcknowledgment).toHaveBeenCalledTimes(3);
  });

  it("Back from a refund acknowledgment returns to the share form", async () => {
    const refund = refundOf({ appliedAmount: "20.00" });
    const el = await askRefund(
      {
        refundBillPayment: vi.fn().mockResolvedValue({
          refund,
          balance: balanceOf({
            received: "30.00",
            outstanding: "90.00",
            payments: [{ ...cashPaid, refunds: [refund] }],
          }),
        }),
        getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgmentOf(refund)),
      },
      cashPaid,
    );
    await splitAmong(el, 3);
    const sharePath = location.pathname;
    const guest = () =>
      dialog(el)
        ?.shadowRoot?.querySelector("wt-share-list")
        ?.shares.find((share) => share.state === "current")?.name;
    expect(sharePath).toMatch(/\/payment\/share$/);
    expect(guest()).toBe("Guest 1");

    await press(el, '[data-payment-refund-ack="r-1"]');
    const receipt = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    await expect.poll(receipt).not.toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "refund-acknowledgment"));

    history.back();
    await expect.poll(receipt).toBeNull();
    expect(location.pathname).toBe(sharePath);
    expect(guest()).toBe("Guest 1");
  });

  it("replaces the acknowledgment's address when the API changes", async () => {
    const refund = refundOf();
    const el = await askRefund(
      {
        refundBillPayment: vi.fn().mockResolvedValue(givenBack(cashPaid, refund)),
        getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgmentOf(refund)),
      },
      cashPaid,
    );
    const payPath = location.pathname;
    await press(el, '[data-payment-refund-ack="r-1"]');
    expect(location.pathname).toBe(payPath.replace(/pay$/, "refund-acknowledgment"));
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => replace.mockRestore());

    el.api = { ...api } as TillApi;
    await expect.poll(() => location.pathname).toBe(payPath);
    expect(el.shadowRoot!.querySelector("till-refund-acknowledgment")).toBeNull();
    expect(replace).toHaveBeenCalledOnce();
  });

  it("refuses a refund acknowledgment that answers for another bill and says it could not be opened", async () => {
    const refund = refundOf();
    const getTenderRefundAcknowledgment = vi
      .fn()
      .mockResolvedValue(acknowledgmentOf(refund, "wo-other"));
    const el = await askRefund(
      {
        refundBillPayment: vi.fn().mockResolvedValue(givenBack(cashPaid, refund)),
        getTenderRefundAcknowledgment,
      },
      cashPaid,
    );
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    await press(el, '[data-payment-refund-ack="r-1"]');
    await expect
      .poll(() =>
        [
          ...dialog(el)!.shadowRoot!.querySelectorAll<HTMLElement & { error: string }>(
            "wt-form-actions",
          ),
        ].map((actions) => actions.error),
      )
      .toContain(t("refund_ack.load_failed"));
    expect(push).not.toHaveBeenCalled();
    expect(getTenderRefundAcknowledgment).toHaveBeenCalledWith(refund.id);
    expect(el.shadowRoot!.querySelector("till-refund-acknowledgment")).toBeNull();
  });

  it("gives back a cash payment with a manager's PIN when the operator cannot, under the same submission id, opens no drawer from the till, and shows the bill after it", async () => {
    const refunded = givenBack(cashPaid, refundOf());
    let latest = holding(cashPaid);
    const refundBillPayment = vi.fn(
      needsApproval(async () => {
        latest = refunded.balance;
        return refunded;
      }),
    );
    const getTabLines = vi.fn().mockResolvedValue({ lines: bill120, revision: 0 });
    const openDrawer = vi.fn();
    const el = await askRefund(
      { refundBillPayment, getBillBalance: vi.fn(async () => latest), getTabLines, openDrawer },
      cashPaid,
    );

    expect(api.listApprovers).toHaveBeenCalledOnce();
    expect(approval(el)!.authorizers).toEqual(manager);
    const readsBefore = getTabLines.mock.calls.length;
    await pinPad(el, "1234");

    const ask = { appliedAmount: "50.00", tipAmount: "0.00", reason: "Charged twice" };
    expect(refunds()).toEqual([
      {
        billId: "wo-4",
        paymentId: "pay-1",
        request: { submissionId: expect.any(String), ...ask },
      },
      {
        billId: "wo-4",
        paymentId: "pay-1",
        request: {
          submissionId: refunds()[0]!.request.submissionId,
          ...ask,
          override: { personId: "m-1", pin: "1234" },
        },
      },
    ]);
    expect(approval(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
    expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
    expect(shownBalance(el)).toEqual(balanceShows("120.00", "0.00", "120.00"));
    expect(inDialog(el, '[data-payment-refunded="pay-1"] wt-menu-row')).toMatchObject({
      label: t("find_page.history_cash"),
      value: "−" + money("50.00"),
    });
    expect(inDialog(el, "[data-payment-refund]")).toBeNull();
    expect(getTabLines.mock.calls.length).toBeGreaterThan(readsBefore);
    expect(openDrawer).not.toHaveBeenCalled();
  });

  it("keeps the temporary balance explanation when closing the refund editor", async () => {
    const refundBillPayment = vi
      .fn()
      .mockResolvedValue(
        givenBack(
          readerCard,
          refundOf({ state: "failed", refusalReason: "provider_balance_unavailable" }),
        ),
      );
    const el = await askRefund({ refundBillPayment }, readerCard);
    expect(refundDialog(el)).toBeNull();
    expect(text(inDialog(el, "[data-pay-refunded]"))).toBe(
      `${t("bill_refund.failed").replace("{amount}", money("50.00"))} The card provider cannot refund this yet.`,
    );
  });

  it("asks for a PIN before recording a terminal refund from a day-closed excess", async () => {
    const refundBillPayment = vi.fn();
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      listApprovers: vi.fn().mockResolvedValue(manager),
      ...refundReasons(),
      getBillBalance: vi.fn().mockResolvedValue({
        ...holding(keyedCard),
        status: "placed",
        dayClosed: true,
        overpaid: "50.00",
        outstanding: "0.00",
      }),
      refundBillPayment,
    });
    const order = await openTable(el);
    emit(order, "refund-excess", { excess: "50.00" });
    await flush(el);
    expect(text(inRefund(el, ".body"))).not.toContain("Reason");
    expect(inRefund(el, '[name="reason"]')).toBeNull();
    inRefund(el, `[data-way="${keyedCard.id}"]`)!.click();
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    inRefund(el, "[data-refund-terminal-done]")!.click();
    await flush(el);
    expect(approval(el)).not.toBeNull();
    expect(refundBillPayment).not.toHaveBeenCalled();
    await pinPad(el, "1234");
    expect(refunds()[0]!.request).toMatchObject({ reason: "Overpaid", overpaid: true });
  });

  it("opens on the whole payment in the regular Pay window", async () => {
    const getBillBalance = vi.fn().mockResolvedValue(holding(keyedCard));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance,
      ...refundReasons(),
    });
    await openTable(el);
    getBillBalance.mockResolvedValue({ ...holding(keyedCard), overpaid: "20.00" });
    await openDialog(el, "rest");
    await press(el, '[data-payment-refund="pay-1"]');
    expect(inRefund(el, '[name="amount"]')).toMatchObject({ value: "50.00" });
  });

  it.each(["cash", "typed", "terminal"])(
    "updates the limit when another till refunds while open (%s)",
    async (mode) => {
      const typed = mode === "typed";
      const payment = mode === "terminal" ? keyedCard : cashPaid;
      const stream = liveReadFixture();
      const getBillBalance = vi.fn().mockResolvedValue(holding(payment));
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([partly]),
        getBillBalance,
        listApprovers: vi.fn().mockResolvedValue(manager),
        refundBillPayment: vi
          .fn()
          .mockResolvedValue(givenBack(payment, refundOf({ appliedAmount: "40.00" }))),
        ...refundReasons(),
        readLiveEvents: stream.read,
      });
      await openTable(el);
      stream.event("ready");
      await flush(el);
      await openDialog(el, "rest");
      await press(el, '[data-payment-refund="pay-1"]');
      if (typed) await typeRefund(el, "45.00");
      getBillBalance.mockResolvedValue(
        holding({ ...payment, refunds: [refundOf({ appliedAmount: "10.00" })] }),
      );
      stream.event("change", '[{"type":"bill_payments"}]');
      await expect
        .poll(() => inRefund(el, "[data-refunded]")?.textContent)
        .toContain("€10.00 refunded");
      expect(inRefund(el, '[name="amount"]')).toMatchObject({
        value: typed ? "45.00" : "40.00",
        error: typed ? "The amount must be over 0 and up to €40.00." : "",
      });
      expect(inRefund(el, '[data-way="cash"]')).toMatchObject({ hint: "up to €40.00" });
      if (mode === "terminal") {
        await chooseRefundReason(el, "Charged twice", () =>
          inRefund(el, '[data-way="pay-1"]')!.click(),
        );
        expect(text(inRefund(el, "[data-refund-terminal]"))).toContain(money("40.00"));
        inRefund(el, "[data-refund-terminal-done]")!.click();
        await flush(el);
        await pinPad(el, "1234");
        expect(refunds()[0]!.request).toMatchObject({
          appliedAmount: "40.00",
          manualConfirmed: true,
        });
      }
      if (typed) {
        expect(inRefund(el, "[data-refund-continue]")).toMatchObject({ disabled: true });
        await typeRefund(el, "35.00");
        expect(inRefund(el, '[name="amount"]')!.error).toBe("");
      }
    },
  );

  it("keeps the venue clock when the refund reply omits it", async () => {
    const refund = refundOf({ appliedAmount: "10.00" });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue({ ...holding(cashPaid), timeZone: "Pacific/Auckland" }),
      ...refundReasons(),
      refundBillPayment: vi.fn(async () => givenBack(cashPaid, refund)),
    });
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, '[data-payment-refund="pay-1"]');
    await typeRefund(el, "10.00");
    await chooseRefundReason(el, "Charged twice");
    await expect.poll(() => refundDialog(el)).toBeNull();
    expect(dialog(el)!.balance!.timeZone).toBe("Pacific/Auckland");
    await press(el, '[data-payment-refund="pay-1"]');
    expect(inRefund(el, "[data-refunded]")?.textContent).toContain("09:10");
  });

  it("offers what is left once the box refuses an amount another till has partly refunded", async () => {
    const elsewhere = { ...cashPaid, refunds: [refundOf({ appliedAmount: "10.00" })] };
    const getBillBalance = vi.fn().mockResolvedValue(holding(cashPaid));
    const refundBillPayment = vi.fn(async () => {
      getBillBalance.mockResolvedValue(holding(elsewhere));
      throw { code: "bill.refund_exceeds_payment", status: 409 };
    });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance,
      ...refundReasons(),
      refundBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, '[data-payment-refund="pay-1"]');
    await chooseRefundReason(el, "Charged twice");
    expect(refunds()).toMatchObject([{ request: { appliedAmount: "50.00" } }]);
    expect(inRefund(el, '[name="amount"]')).toMatchObject({
      value: "40.00",
      error: codeMessage("bill.refund_exceeds_payment"),
    });
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    expect(refunds()[1]).toMatchObject({ request: { appliedAmount: "40.00" } });
  });

  it.each([
    ["all of it", { applied: "57.00", tip: "3.00" }, "30.00", "30.00", "0.00", "27.00"],
    ["part of it", { applied: "150.00", tip: "3.00" }, "30.00", "20.00", "10.00", "10.00"],
    ["more than the payment", { applied: "30.00", tip: "3.00" }, "40.00", null, "0.00", "30.00"],
  ])(
    "never offers more of an issued bill's excess, or a tip, once another till refunds %s",
    async (_, paid, excess, fromOwn, left, most) => {
      const own = paymentOf({ id: "own", ...paid });
      const reduced = {
        ...own,
        refunds: fromOwn ? [refundOf({ paymentId: "own", appliedAmount: fromOwn })] : [],
      };
      const issued = (overpaid: string, payment = own) =>
        balanceOf({
          status: overpaid === "0.00" ? "settled" : "placed",
          saleId: "sale-1",
          outstanding: `-${overpaid}`,
          ...(overpaid !== "0.00" && { overpaid }),
          payments: [payment, paymentOf({ id: "other", applied: "130.00" })],
        });
      const getBillBalance = vi.fn().mockResolvedValue(issued(excess));
      const { el } = await mountApp({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([billOf({ status: "placed", hasPayments: true, overpaid: excess })]),
        getBillBalance,
        ...refundReasons(),
        refundBillPayment: vi.fn(async () => {
          getBillBalance.mockResolvedValue(issued(left, reduced));
          throw { code: "bill.overpaid_changed", status: 409 };
        }),
      });
      emit(await openTable(el), "table-give-back", { excess: null });
      await expect
        .poll(() => dialog(el) && inDialog(el, '[data-payment-refund="own"]'))
        .toBeTruthy();
      await press(el, '[data-payment-refund="own"]');
      const amount = () => inRefund(el, '[name="amount"]');
      expect(amount()).toMatchObject({ value: "30.00" });
      inRefund(el, "[data-refund-continue]")!.click();
      await expect.poll(() => refundDialog(el)!.refusal?.code).toBe("bill.overpaid_changed");
      await flush(el);
      const gone = left === "0.00";
      expect(amount()).toMatchObject({ value: gone ? "" : most });
      if (gone) {
        await chooseRefundReason(el, "Charged twice");
        expect(amount()).toMatchObject({
          value: "",
          error: t("bill_refund.amount_invalid").replace("{amount}", money(most)),
        });
        expect(refunds()).toHaveLength(1);
        await typeRefund(el, most);
      }
      inRefund(el, "[data-refund-continue]")!.click();
      await expect.poll(() => refunds().length).toBe(2);
      expect(refunds()[1]!.request).toMatchObject({ appliedAmount: most, tipAmount: "0.00" });
    },
  );

  it.each(["no answer", "a separate terminal", "a newer press"])(
    "keeps the amount already sent after a refusal: %s",
    async (why) => {
      const paid =
        why === "a separate terminal"
          ? { ...keyedCard, refundNeeds: readerCard.refundNeeds }
          : cashPaid;
      const elsewhere = holding({ ...paid, refunds: [refundOf({ appliedAmount: "10.00" })] });
      const read = deferred<BillBalance>();
      const getBillBalance = vi.fn().mockResolvedValue(holding(paid));
      const refundBillPayment = vi.fn(async () => {
        if (refundBillPayment.mock.calls.length > 1 && why === "a newer press")
          return new Promise<never>(() => {});
        if (why === "a newer press") getBillBalance.mockReturnValue(read.promise);
        else getBillBalance.mockResolvedValue(elsewhere);
        throw why === "no answer"
          ? new TypeError("Failed to fetch")
          : { code: "bill.refund_exceeds_payment", status: 409 };
      });
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([partly]),
        getBillBalance,
        ...refundReasons(),
        refundBillPayment,
      });
      await openTable(el);
      await openDialog(el, "rest");
      await press(el, '[data-payment-refund="pay-1"]');
      await chooseRefundReason(el, "Charged twice", () =>
        inRefund(el, '[data-way="pay-1"]')?.click(),
      );
      inRefund(el, "[data-refund-terminal-done]")?.click();
      await expect
        .poll(() => refundDialog(el)?.refusal?.code, { timeout: 10_000 })
        .toBe(why === "no answer" ? "network" : "bill.refund_exceeds_payment");
      if (why === "a newer press") inRefund(el, "[data-refund-continue]")!.click();
      read.resolve(elsewhere);
      await flush(el, 5);
      expect(refundDialog(el)!.payment).toEqual(paid);
    },
  );

  it("asks for a fresh PIN before sending cash for a keyed card and shows the drawer refusal", async () => {
    const refundBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "drawer.no_printer", status: 409 })
      .mockResolvedValueOnce(givenBack(keyedCard, refundOf({ method: "cash" })));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(holding(keyedCard)),
      listApprovers: vi.fn().mockResolvedValue(manager),
      ...refundReasons(),
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
      refundBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, '[data-payment-refund="pay-1"]');
    await chooseRefundReason(el, "Charged twice", () => {
      const cash = inRefund(el, '[data-way="cash"]');
      expect(cash).not.toBeNull();
      cash!.click();
    });
    expect(approval(el)?.reason).toBe("Enter a PIN with Give cash refunds permission");
    expect(inRefund(el, "[data-refund-terminal]")).toBeNull();
    expect(refunds()).toEqual([]);
    await pinPad(el, "1234");
    expect(approval(el)).toBeNull();
    expect(location.pathname).toMatch(/\/payment\/refund$/);
    expect(inRefund(el, "wt-form-actions")!.error).toBe("This device has no cash drawer assigned.");
    expect(refunds()[0]).toEqual({
      billId: "wo-4",
      paymentId: "pay-1",
      request: {
        submissionId: expect.any(String),
        appliedAmount: "50.00",
        tipAmount: "0.00",
        reason: "Charged twice",
        cashInstead: true,
        override: { personId: "m-1", pin: "1234" },
      },
    });

    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    expect(refunds()).toHaveLength(1);
    await pinPad(el, "1234");
    expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
    expect(inDialog(el, "[data-payment-refunded] wt-menu-row")).toMatchObject({
      label: "Refunded in cash",
      value: "−€50.00",
    });
  });

  describe("asks for a PIN only when the operator lacks the right the box names", () => {
    const supervisor = ["payment.take", "sale.refund"];
    const card = readerCard;

    async function askAs(
      permissions: string[],
      payment: BillPaymentView,
      refundBillPayment: ReturnType<typeof vi.fn>,
      cash = false,
    ): Promise<TillApp> {
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([partly]),
        getBillBalance: vi.fn().mockResolvedValue(holding(payment)),
        listApprovers: vi.fn().mockResolvedValue(manager),
        ...refundReasons(),
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
        refundBillPayment,
      });
      await openTable(el, permissions);
      await openDialog(el, "rest");
      await press(el, `[data-payment-refund="${payment.id}"]`);
      await chooseRefundReason(el, "Charged twice", () => {
        inRefund(el, `[data-way="${cash ? "cash" : payment.id}"]`)!.click();
      });
      return el;
    }

    it("a supervisor gives cash back for a card payment with no PIN step and no override", async () => {
      const refundBillPayment = vi
        .fn()
        .mockResolvedValue(givenBack(card, refundOf({ method: "cash" })));
      const el = await askAs(supervisor, card, refundBillPayment, true);
      expect(approval(el)).toBeNull();
      expect(api.listApprovers).not.toHaveBeenCalled();
      expect(refunds()).toHaveLength(1);
      expect(refunds()[0]!.request).toMatchObject({ cashInstead: true });
      expect(refunds()[0]!.request).not.toHaveProperty("override");
    });

    it("staff giving cash back for the same card payment see the PIN step before anything is sent", async () => {
      const refundBillPayment = vi.fn();
      const el = await askAs(["payment.take"], card, refundBillPayment, true);
      expect(approval(el)).not.toBeNull();
      expect(refundBillPayment).not.toHaveBeenCalled();
    });

    // The Pay window is not offered without payment.take; an overpaid bill's Give back is.
    it("a person lacking payment.take giving an overpaid card payment back to the card is offered its holders to approve", async () => {
      const payment = { ...card, applied: "150.00" };
      const refundBillPayment = vi.fn();
      const { el } = await mountApp({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            billOf({ hasPayments: true, outstanding: "-30.00", overpaid: "30.00" }),
          ]),
        getBillBalance: vi.fn().mockResolvedValue(
          balanceOf({
            received: "150.00",
            outstanding: "-30.00",
            overpaid: "30.00",
            payments: [payment],
          }),
        ),
        listApprovers: vi.fn().mockResolvedValue(manager),
        refundBillPayment,
      });
      const order = await openTable(el, ["sale.refund"]);
      const button = () => order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]");
      await expect.poll(button).not.toBeNull();
      button()!.click();
      await expect.poll(() => refundDialog(el)).not.toBeNull();
      inRefund(el, `[data-way="${payment.id}"]`)!.click();
      inRefund(el, "[data-refund-continue]")!.click();
      await expect.poll(() => approval(el)).not.toBeNull();
      expect(refundBillPayment).not.toHaveBeenCalled();
      expect(api.listApprovers).toHaveBeenCalledWith("payment.take", expect.anything());
    });

    it("staff giving cash back for a card payment are offered holders of sale.refund to approve", async () => {
      const el = await askAs(["payment.take"], card, vi.fn(), true);
      expect(approval(el)).not.toBeNull();
      expect(api.listApprovers).toHaveBeenCalledWith("sale.refund", expect.anything());
    });

    it("offers the holders of the right a refusal names, when the box named none ahead", async () => {
      const unnamed: BillPaymentView = { ...card, refundNeeds: undefined };
      const el = await askRefund(
        {
          refundBillPayment: vi
            .fn()
            .mockRejectedValue({ ...notPermitted, permission: "payment.take" }),
        },
        unnamed,
      );
      await expect.poll(() => approval(el)).not.toBeNull();
      expect(api.listApprovers).toHaveBeenCalledWith("payment.take", expect.anything());
    });

    it("staff refunding a card payment in full to the card see no PIN step", async () => {
      const refundBillPayment = vi.fn().mockResolvedValue(givenBack(card, refundOf()));
      const el = await askAs(["payment.take"], card, refundBillPayment);
      expect(approval(el)).toBeNull();
      expect(refunds()).toHaveLength(1);
      expect(refunds()[0]!.request).not.toHaveProperty("override");
      expect(refunds()[0]!.request).not.toHaveProperty("cashInstead");
    });

    it("a supervisor records a hand-keyed card's terminal refund with no PIN step", async () => {
      const keyed: BillPaymentView = {
        ...keyedCard,
        refundNeeds: { toCard: "sale.refund", inCash: "sale.refund" },
      };
      const refundBillPayment = vi.fn().mockResolvedValue(givenBack(keyed, refundOf()));
      const el = await askAs(supervisor, keyed, refundBillPayment);
      expect(text(inRefund(el, "[data-refund-terminal]"))).toBe(
        t("bill_refund.terminal_no_pin").replace("{amount}", money("50.00")),
      );
      inRefund(el, "[data-refund-terminal-done]")!.click();
      await flush(el);
      expect(approval(el)).toBeNull();
      expect(refunds()).toHaveLength(1);
      expect(refunds()[0]!.request).toMatchObject({ manualConfirmed: true });
      expect(refunds()[0]!.request).not.toHaveProperty("override");
    });
  });

  it("gives back a hand-keyed card on its terminal first, then records it with one manager's PIN", async () => {
    const refundBillPayment = vi.fn().mockResolvedValue(givenBack(keyedCard, refundOf()));
    const el = await askRefund({ refundBillPayment }, keyedCard);

    expect(approval(el)).toBeNull();
    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(refundBillPayment).not.toHaveBeenCalled();
    expect(text(inRefund(el, "[data-refund-terminal]"))).toBe(
      t("bill_refund.terminal").replace("{amount}", money("50.00")),
    );
    inRefund(el, "[data-refund-terminal-done]")!.click();
    await flush(el);
    expect(approval(el)).not.toBeNull();
    await pinPad(el, "1234");

    expect(refunds()).toEqual([
      {
        billId: "wo-4",
        paymentId: "pay-1",
        request: {
          submissionId: expect.any(String),
          appliedAmount: "50.00",
          tipAmount: "0.00",
          reason: "Charged twice",
          manualConfirmed: true,
          override: { personId: "m-1", pin: "1234" },
        },
      },
    ]);
    expect(api.listApprovers).toHaveBeenCalledOnce();
    expect(refundDialog(el)).toBeNull();
    expect(inDialog(el, "[data-pay-refunded]")).toBeNull();
    expect(inDialog(el, '[data-payment-refunded="pay-1"] wt-menu-row')).toMatchObject({
      value: "−€50.00",
    });
  });

  it("shows above the action a card taken at a reader that the server cannot give back, and asks for no terminal", async () => {
    const refundBillPayment = vi
      .fn()
      .mockRejectedValue({ code: "bill.refund_unsupported", status: 422, paymentId: "pay-1" });
    const el = await askRefund({ refundBillPayment }, readerCard);

    expect(refunds()).toHaveLength(1);
    expect(refunds()[0]!.request).not.toHaveProperty("manualConfirmed");
    expect(approval(el)).toBeNull();
    expect(inRefund(el, "[data-refund-terminal]")).toBeNull();
    expect(inRefund(el, "wt-form-actions")!.error).toBe(codeMessage("bill.refund_unsupported"));
  });

  it("names the refused approver on Refund", async () => {
    const el = await askRefund(
      { refundBillPayment: needsApproval(() => Promise.reject(notPermitted)) },
      cashPaid,
    );
    await pinPad(el, "7777");
    expect(inRefund(el, "wt-form-actions")!.error).toBe(
      "This person does not have permission to grant approval.",
    );
  });

  it("keeps the PIN prompt open after a wrong PIN, saying so, and reads the bill again", async () => {
    const getBillBalance = vi.fn().mockResolvedValue(holding(cashPaid));
    const el = await askRefund(
      {
        getBillBalance,
        refundBillPayment: needsApproval(() =>
          Promise.reject({ code: "pin.invalid", status: 401 }),
        ),
      },
      cashPaid,
    );
    const readsBefore = getBillBalance.mock.calls.length;
    await pinPad(el, "0000");

    expect(approval(el)!.error?.code).toBe("pin.invalid");
    expect(shownRefusal(approval(el)!)).toBe(t("override.pin_invalid"));
    expect(refundDialog(el)).not.toBeNull();
    expect(getBillBalance.mock.calls.length).toBeGreaterThan(readsBefore);
  });

  it.each([
    [
      "takes the bill's new balance from a refund's answer, reading",
      0,
      () => givenBack(cashPaid, refundOf()),
    ],
    [
      "reads the balance once after a refused refund, and reads",
      1,
      () => Promise.reject({ code: "bill.refund_in_progress", status: 409 }),
    ],
  ] as const)("%s the bill's lines and bills again", async (_case, balanceReads, answer) => {
    const readCounts = () => ({
      balance: vi.mocked(api.getBillBalance).mock.calls.length,
      bills: vi.mocked(api.getPartyBills).mock.calls.length,
      lines: vi.mocked(api.getTabLines).mock.calls.length,
    });
    let atSend = { balance: 0, bills: 0, lines: 0 };
    const refundBillPayment = vi.fn(async () => {
      atSend = readCounts();
      return answer();
    });
    const el = await askRefund({ refundBillPayment }, cashPaid);
    await expect.poll(() => readCounts().bills).toBeGreaterThan(atSend.bills);
    await flush(el);

    expect(refundBillPayment).toHaveBeenCalledOnce();
    expect(readCounts()).toEqual({
      balance: atSend.balance + balanceReads,
      bills: atSend.bills + 1,
      lines: atSend.lines + 1,
    });
  });

  it("counts the approver's wait down in the refund's PIN prompt after too many wrong PINs", async () => {
    const el = await askRefund(
      {
        refundBillPayment: needsApproval(() =>
          Promise.reject({ code: "pin.throttled", retryAfterSeconds: 2, status: 429 }),
        ),
      },
      cashPaid,
    );
    await pinPad(el, "7777");

    expect(approval(el)!.error?.code).toBe("pin.throttled");
    expect(shownRefusal(approval(el)!)).toBe(
      `${t("override.pin_throttled")} ${t("login.throttled").replace("{n}", "2")}`,
    );
    expect(refundDialog(el)).not.toBeNull();
    expect(refundDialog(el)!.busy).toBe(false);
  });

  it("shows a refund the server refused above the refund's action, and reads the bill and its lines again", async () => {
    const getBillBalance = vi.fn().mockResolvedValue(holding(cashPaid));
    const getTabLines = vi.fn().mockResolvedValue({ lines: bill120, revision: 0 });
    const el = await askRefund(
      {
        getBillBalance,
        getTabLines,
        refundBillPayment: needsApproval(() =>
          Promise.reject({ code: "bill.refund_in_progress", status: 409 }),
        ),
      },
      cashPaid,
    );
    const reads = [getBillBalance.mock.calls.length, getTabLines.mock.calls.length];
    await pinPad(el, "1234");

    expect(approval(el)).toBeNull();
    expect(inRefund(el, "wt-form-actions")!.error).toBe(codeMessage("bill.refund_in_progress"));
    expect(getBillBalance.mock.calls.length).toBeGreaterThan(reads[0]!);
    expect(getTabLines.mock.calls.length).toBeGreaterThan(reads[1]!);
  });

  it("says a card refund is waiting for the card provider", async () => {
    const el = await askRefund(
      {
        refundBillPayment: vi
          .fn()
          .mockResolvedValue(
            givenBack(readerCard, refundOf({ state: "pending", completedAt: null })),
          ),
      },
      readerCard,
    );

    expect(text(inDialog(el, "[data-pay-refunded]"))).toBe(
      t("bill_refund.pending").replace("{amount}", money("50.00")),
    );
  });

  it.each([true, false])(
    "opens an overpaid bill on the card its unanswered refund went to (unanswered %s)",
    (unconfirmed) => {
      const cards = ["pay-1", "pay-2"].map((id) => ({ ...readerCard, id }));
      const pay = {
        balance: { ...holding(cards[0]!), overpaid: "20.00", payments: cards },
        refusal: null,
      } as unknown as Parameters<typeof directBillRefund>[1];
      const order = { surface: "table", billId: "wo-1", visit: 1 } as const;
      const key = '["wo-1","pay-2"]';
      const sent = { submissionId: "s", key, request: {} as never, unconfirmed };
      expect(directBillRefund(1, pay, order, () => true, undefined, sent)).toMatchObject({
        payment: { id: unconfirmed ? "pay-2" : "pay-1" },
      });
    },
  );

  it("opens an overpaid bill on the unanswered refund's card only until the box refuses it", async () => {
    const payments = ["pay-1", "pay-2"].map((id) => ({ ...readerCard, id }));
    const way = { maximum: "30.00", available: true, reason: null };
    const overpaid = payments.map(({ id }) => ({ ...way, method: "card" as const, paymentId: id }));
    const refundDestinations = { keptTip: [], overpaid };
    const over = { received: "150.00", outstanding: "-30.00", overpaid: "30.00" };
    const refundBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ ...over, hasPayments: true })]),
      getBillBalance: vi.fn(async () => balanceOf({ ...over, payments, refundDestinations })),
      refundBillPayment,
      ...refundReasons(),
    });
    const order = await openTable(el);
    const opensOn = async (id: string) => {
      order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
      await expect.poll(() => refundDialog(el)).not.toBeNull();
      await expect.poll(() => inRefund(el, `[data-way="${id}"]`)).toHaveProperty("selected", true);
    };
    const sendAndClose = async (error: string) => {
      inRefund(el, "[data-refund-continue]")!.click();
      const said = () => inRefund(el, "wt-form-actions")!.error;
      await expect.poll(said, { timeout: 5_000 }).toBe(error);
      inRefund(el, "[data-refund-close]")!.click();
      await expect.poll(() => refundDialog(el)).toBeNull();
    };
    await opensOn("pay-1");
    inRefund(el, '[data-way="pay-2"]')!.click();
    await sendAndClose(t("bill_refund.unconfirmed"));
    await opensOn("pay-2");
    refundBillPayment.mockRejectedValue({ code: "bill.refund_in_progress", status: 409 });
    await sendAndClose(codeMessage("bill.refund_in_progress"));
    await opensOn("pay-1");
  });

  it("sends a refund that got no answer again under the same submission id", async () => {
    const refundBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(givenBack(cashPaid, refundOf()));
    const el = await askRefund({ refundBillPayment }, cashPaid);

    await expect.poll(() => refundBillPayment.mock.calls.length, { timeout: 5_000 }).toBe(2);
    await expect.poll(() => refundDialog(el)).toBeNull();
    const [first, again] = refunds();
    expect(again!.request.submissionId).toBe(first!.request.submissionId);
  });

  it("allows Cash from after an unanswered card refund", async () => {
    const refundBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const refundDrawers = async () => [{ id: "bar", name: "Bar" }];
    const el = await askRefund({ refundBillPayment, refundDrawers }, readerCard);
    await expect
      .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5000 })
      .toBe(t("bill_refund.unconfirmed"));
    inRefund(el, '[data-way="cash"]')!.click();
    await expect
      .poll(() => inRefund(el, "wt-combobox[name=drawer]")?.hasAttribute("disabled"))
      .toBe(false);
  });

  it.each([true, false])(
    "says a refund that never got an answer may have succeeded, and gives the same id to the same refund again (chosen drawer %s)",
    async (chosen) => {
      const refundBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const key = "waitron-dashboard-document-printer:drawer";
      if (chosen) {
        localStorage.setItem(key, "bar");
        onTestFinished(() => localStorage.removeItem(key));
      }
      const el = await askRefund(
        {
          refundBillPayment,
          refundDrawers: async () => (chosen ? [{ id: "bar", name: "Bar" }] : null),
        },
        cashPaid,
      );

      await expect
        .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
        .toBe(t("bill_refund.unconfirmed"));
      if (chosen)
        expect(inRefund(el, "wt-combobox[name=drawer]")?.hasAttribute("disabled")).toBe(true);
      inRefund(el, "[data-refund-continue]")!.click();
      await flush(el);
      await expect.poll(() => refundBillPayment.mock.calls.length, { timeout: 5_000 }).toBe(6);

      const ids = new Set(refunds().map(({ request }) => request.submissionId));
      expect(ids.size).toBe(1);
      if (!chosen) return;
      inRefund(el, "[data-refund-close]")!.click();
      await expect.poll(() => refundDialog(el)).toBeNull();
      await press(el, '[data-payment-refund="pay-1"]');
      await expect
        .poll(() => inRefund(el, "wt-combobox[name=drawer]")?.hasAttribute("disabled"))
        .toBe(false);
    },
  );

  it.each([
    ["", "a payment"],
    ["TX1", "a payment"],
    ["", "an overpaid bill"],
    ["TX1", "an overpaid bill"],
  ])(
    "sends the note %j through the PIN, and locks it while that refund of %s has no answer, also reopened",
    async (typed, of) => {
      const shares = ["pay-1", "pay-2"].map((paymentId) => ({ paymentId, amount: "15.00" }));
      const payments = shares.map(({ paymentId: id }) => ({ ...cashPaid, id }));
      const way = { method: "outside_waitron" as const, shares, available: true, reason: null };
      const cash = { ...way, method: "cash" as const, maximum: "30.00" };
      const refundDestinations = { keptTip: [], overpaid: [cash, { ...way, maximum: "30.00" }] };
      const excess = { received: "150.00", outstanding: "-30.00", overpaid: "30.00" };
      const over = of === "an overpaid bill" && { ...excess, refundDestinations };
      const owed = { received: "100.00", outstanding: "20.00", ...over };
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue([billOf({ ...owed, hasPayments: true })]),
        getBillBalance: vi.fn(async () => balanceOf({ ...owed, payments })),
        listApprovers: vi.fn().mockResolvedValue(manager),
        refundBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
        ...refundReasons(),
      });
      const order = await openTable(el);
      if (!over) await openDialog(el, "rest");
      const note = () => inRefund(el, "[name=outside-note]");
      const said = () => inRefund(el, "wt-form-actions")!.error;
      const unsure = "The refund got no answer, so it may have succeeded.";
      const opened = () => [!!note(), said()];
      const open = async (doubt = false, id = "pay-1") => {
        if (over) order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
        else await press(el, `[data-payment-refund="${id}"]`);
        await expect.poll(() => refundDialog(el)).not.toBeNull();
        await expect.poll(opened).toEqual(doubt ? [true, unsure] : [false, ""]);
        inRefund(el, '[data-way="cash"]')!.click();
        await expect.poll(opened).toEqual([false, doubt ? unsure : ""]);
        inRefund(el, '[data-way="outside_waitron"]')!.click();
        await expect.poll(note).not.toBeNull();
      };
      const close = async () => {
        inRefund(el, "[data-refund-close]")!.click();
        await expect.poll(() => refundDialog(el)).toBeNull();
      };
      const send = async (calls: number, disabled = true) => {
        if (over) inRefund(el, "[data-refund-continue]")!.click();
        else await chooseRefundReason(el, "Charged twice");
        await expect.poll(() => approval(el)).not.toBeNull();
        emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "1234" });
        await expect.poll(() => refunds().length, { timeout: 5_000 }).toBe(calls);
        await expect.poll(() => approval(el), { timeout: 5_000 }).toBeNull();
        await expect.poll(note).toMatchObject({ disabled, value: typed });
      };
      await open();
      expect(note()).toMatchObject({ disabled: false, value: "" });
      emit(note()!, "wt-change", { value: typed });
      await send(3);
      await send(6);
      await close();
      if (!over) {
        await open(false, "pay-2");
        expect(note()).toMatchObject({ disabled: false, value: "" });
        await close();
      }
      await open(true);
      expect(note()).toMatchObject({ disabled: true, value: typed });
      await send(9);
      const refused = { code: "bill.refund_in_progress", status: 409 };
      vi.mocked(api.refundBillPayment).mockRejectedValueOnce(refused);
      await send(10, false);
      expect(said()).toBe(codeMessage("bill.refund_in_progress"));
      inRefund(el, '[data-way="cash"]')!.click();
      await expect.poll(opened).toEqual([false, ""]);
      inRefund(el, '[data-way="outside_waitron"]')!.click();
      await send(13);
      const { outsideNote, submissionId } = refunds()[0]!.request;
      expect(outsideNote).toBe(typed || undefined);
      for (const { request } of refunds()) expect(request).toEqual(refunds()[0]!.request);
      payments[0]!.refunds = [refundOf({ submissionId, appliedAmount: "15.00" })];
      await close();
      if (!over) await closeBillPay(el).then(() => openDialog(el, "rest"));
      await open();
      expect(note()).toMatchObject({ disabled: false, value: "" });
    },
  );

  it.each([
    ["a new number once the bill lists the first", true, true],
    ["the first one's number while the bill does not list it", false, true],
    ["the first one's number when the bill lists it only behind the open window", true, false],
    ["the first one's number when the bill lists it behind the window that sent it", true, null],
  ])("after a lost answer, sends the same part refund with %s", async (_, saved, payClosed) => {
    const stream = liveReadFixture();
    let again = false;
    let offline = false;
    const back: BillRefundView[] = [];
    const paid = () => ({ ...cashPaid, refunds: [...back] });
    const refundBillPayment = vi.fn(
      async (_bill: string, _payment: string, { submissionId }: BillRefundRequest) => {
        offline = !again;
        let refund = back.find((each) => each.submissionId === submissionId);
        if (!refund && (saved || !offline)) {
          refund = refundOf({ id: submissionId, submissionId, appliedAmount: "10.00" });
          back.push(refund);
        }
        if (offline) throw new TypeError("Failed to fetch");
        return { replayed: false, refund, balance: holding(paid()) };
      },
    );
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn(async () => {
        if (offline) throw new TypeError("Failed to fetch");
        return { ...holding(paid()), timeZone: "Pacific/Auckland" };
      }),
      ...refundReasons(),
      refundBillPayment,
      readLiveEvents: stream.read,
    });
    await openTable(el);
    stream.event("ready");
    await flush(el);
    const refundTen = async () => {
      await typeRefund(el, "10.00");
      await chooseRefundReason(el, "Charged twice");
    };
    await openDialog(el, "rest");
    await press(el, '[data-payment-refund="pay-1"]');
    await refundTen();
    await expect
      .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
      .toBe(t("bill_refund.unconfirmed"));
    if (payClosed) offline = false;
    again = true;
    if (payClosed !== null) {
      inRefund(el, "[data-refund-close]")!.click();
      await expect.poll(() => refundDialog(el)).toBeNull();
      if (payClosed) {
        await closeBillPay(el);
        await openDialog(el, "rest");
      }
      await press(el, '[data-payment-refund="pay-1"]');
    }
    if (!payClosed) {
      expect(inRefund(el, "wt-form-actions")!.error).toBe(t("bill_refund.unconfirmed"));
      offline = false;
      stream.event("change", '[{"type":"bill_payments"}]');
      await expect.poll(() => dialog(el)!.balance!.payments[0]!.refunds).toHaveLength(1);
      await expect
        .poll(() => inRefund(el, "[data-refunded]")?.textContent)
        .toMatch(/€10.00 refunded.*09:10/);
      expect(inRefund(el, "wt-form-actions")!.error).toBe("");
      const value = payClosed === null ? "10.00" : "50.00";
      expect(inRefund(el, '[name="amount"]')).toMatchObject({ value });
    }
    await refundTen();
    await expect.poll(() => refundDialog(el)).toBeNull();
    const ids = new Set(refunds().map(({ request }) => request.submissionId));
    expect([ids.size, back.length]).toEqual(saved && payClosed ? [2, 2] : [1, 1]);
  });

  // The server checks the approver's PIN before it looks the submission id up, so a wrong PIN says
  // nothing of whether the refund that got no answer was made.
  it("gives a refund that got no answer the same submission id after a wrong PIN, and again with the right one", async () => {
    const withPin = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await askRefund({ refundBillPayment: vi.fn(needsApproval(withPin)) }, cashPaid);
    await pinPad(el, "1234");
    await expect
      .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
      .toBe(t("bill_refund.unconfirmed"));

    withPin
      .mockRejectedValueOnce({ code: "pin.invalid", status: 401 })
      .mockResolvedValueOnce(givenBack(cashPaid, refundOf()));
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    await pinPad(el, "0000");
    expect(approval(el)!.error?.code).toBe("pin.invalid");
    emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "1234" });
    await flush(el);

    expect(refundDialog(el)).toBeNull();
    const ids = refunds().map(({ request }) => request.submissionId);
    expect(new Set(ids).size).toBe(1);
    expect(refunds().at(-1)!.request.override).toEqual({ personId: "m-1", pin: "1234" });
  });

  it("says who can approve could not be read, above the refund's action", async () => {
    const el = await askRefund(
      {
        refundBillPayment: needsApproval(vi.fn()),
        listApprovers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      },
      cashPaid,
    );

    expect(approval(el)).toBeNull();
    expect(inRefund(el, "wt-form-actions")!.error).toBe(t("bill_refund.approvers_failed"));
  });

  it("gives up reading who can approve at the time limit, and says it could not be read", async () => {
    let refuse: (error: unknown) => void = () => {};
    const refundBillPayment = vi.fn(
      () => new Promise<BillRefundResult>((_resolve, reject) => (refuse = reject)),
    );
    const listApprovers = vi.fn(
      (_permission: unknown, options?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        ),
    );
    const el = await askRefund({ refundBillPayment, listApprovers }, cashPaid);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      refuse(notPermitted);
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await el.updateComplete;
      expect(listApprovers).toHaveBeenCalledOnce();
      expect(refundDialog(el)!.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;
      await refundDialog(el)!.updateComplete;

      expect(refundDialog(el)!.busy).toBe(false);
      expect(approval(el)).toBeNull();
      expect(inRefund(el, "wt-form-actions")!.error).toBe(t("bill_refund.approvers_failed"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers the Void reasons read for Give back, and reads them again after a failed read", async () => {
    const charged = { ...cancelReason, id: "r-charged", name: "Charged twice" };
    const reread = deferred<(typeof charged)[]>();
    const listAdjustmentReasons = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockReturnValueOnce(reread.promise)
      .mockResolvedValue([charged]);
    const refundBillPayment = vi.fn().mockResolvedValue(givenBack(cashPaid, refundOf()));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(holding(cashPaid)),
      listAdjustmentReasons,
      refundBillPayment,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await press(el, `[data-payment-refund="${cashPaid.id}"]`);
    await expect.poll(() => refundDialog(el)!.reasons).toBeNull();
    await expect.poll(() => refundDialog(el)!.reasonsLoading).toBe(false);

    inRefund(el, "[data-reasons-retry] [data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await flush(el);
    await new Promise((resolve) => setTimeout(resolve, 50));
    reread.resolve([charged]);
    await expect.poll(() => refundDialog(el)!.reasons).toEqual([charged]);
    expect(listAdjustmentReasons).toHaveBeenCalledTimes(2);
    expect(inRefund(el, "[data-reasons-retry]")).toBeNull();
    const heading = inRefund(el, "wt-dialog")!.shadowRoot!.querySelector("h2");
    await vi.waitFor(() =>
      expect(deepActiveElement(), "focus on the window's heading").toBe(heading),
    );

    inRefund(el, "wt-combobox[name=reason]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "r-charged" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);
    expect(refunds().map(({ request }) => request.reason)).toEqual(["Charged twice"]);
  });

  it("shows the refusal naming the bill, not Give money back on the advance, when its payment is refunded after that bill took it off", async () => {
    const advancePaid = paymentOf({ hasTicket: true, saleId: "advance-sale" });
    const refundBillPayment = vi.fn().mockRejectedValue({
      code: "advance.taken_off_final_invoice",
      status: 409,
      saleId: "advance-sale",
      finalSaleId: "final-sale",
      invoiceNumber: "A/45",
      finalMoneyLeft: "20.00",
    });
    const el = await askRefund(
      {
        getPartyBills: vi
          .fn()
          .mockResolvedValue([{ ...partly, invoiceNumber: "A/45", status: "placed" }]),
        refundBillPayment,
        getTransactionReceipt: vi.fn(),
      },
      advancePaid,
    );

    expect(refundBillPayment).toHaveBeenCalledOnce();
    expect(inRefund(el, "wt-form-actions")!.error).toBe(
      "This advance payment was taken off the bill A/45, so dishes or goodwill cannot be refunded from this ticket or invoice.",
    );
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")).toBeNull();
    expect(api.getTransactionReceipt).not.toHaveBeenCalledWith("advance-sale", expect.anything());
  });

  it("puts a refusal of the reason under the reason", async () => {
    const el = await askRefund(
      {
        refundBillPayment: vi.fn().mockRejectedValue({
          code: "management.request_invalid",
          status: 400,
          field: "reason",
        }),
      },
      cashPaid,
    );

    expect(inRefund(el, 'wt-combobox[name="reason"]')!.error).toBe(
      codeMessage("management.request_invalid"),
    );
  });

  it.each([
    ["wo-5", "Bill 2: This order already has a card payment in progress."],
    ["wo-unlisted", "Another bill: This order already has a card payment in progress."],
    ["wo-4", "This order already has a card payment in progress."],
  ])(
    "names the bill a refund waits for when it is another one: %s",
    async (workingOrderId, said) => {
      const el = await askRefund(
        {
          getPartyBills: vi
            .fn()
            .mockResolvedValue([partly, billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
          refundBillPayment: vi
            .fn()
            .mockRejectedValue({ code: "order.payment_in_flight", status: 409, workingOrderId }),
        },
        cashPaid,
      );

      expect(inRefund(el, "wt-form-actions")!.error).toBe(said);
    },
  );

  it.each(["en-GB", "es-ES"])(
    "says a refund was refused by a box handing over, in %s",
    async (locale) => {
      const refundBillPayment = vi
        .fn()
        .mockRejectedValue({ code: "handover.stepping_down", status: 503 });
      const el = await askRefund(
        { getTill: vi.fn().mockResolvedValue({ ...till, locale }), refundBillPayment },
        cashPaid,
      );

      expect(refundBillPayment).toHaveBeenCalledOnce();
      const error = inRefund(el, "wt-form-actions")!.error;
      expect(error).toBe(codeMessage("handover.stepping_down"));
      expect(error).toMatch(locale === "es-ES" ? /traspasando el local/ : /handing over/);
    },
  );

  const refundUnconfirmedWords = (locale: string) =>
    locale === "es-ES" ? /puede que se haya completado/ : /may have succeeded/;

  it.each(["en-GB", "es-ES"])(
    "says a refund may have succeeded when its resend after no answer is refused by a box handing over, in %s",
    async (locale) => {
      const refundBillPayment = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValue({ code: "handover.stepping_down", status: 503 });
      const el = await askRefund(
        { getTill: vi.fn().mockResolvedValue({ ...till, locale }), refundBillPayment },
        cashPaid,
      );

      await expect.poll(() => refundBillPayment.mock.calls.length, { timeout: 5_000 }).toBe(2);
      await flush(el);
      const error = inRefund(el, "wt-form-actions")!.error;
      expect(error).not.toBe(codeMessage("handover.stepping_down"));
      expect(error).not.toMatch(locale === "es-ES" ? /traspasando el local/ : /handing over/);
      expect(error).toBe(t("bill_refund.unconfirmed"));
      expect(error).toMatch(refundUnconfirmedWords(locale));
      const ids = new Set(refunds().map(({ request }) => request.submissionId));
      expect(ids.size).toBe(1);
    },
  );

  it.each(["en-GB", "es-ES"])(
    "says a refund that got no answer may have succeeded through a wrong PIN and a box handing over, in %s",
    async (locale) => {
      const withPin = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      const el = await askRefund(
        {
          getTill: vi.fn().mockResolvedValue({ ...till, locale }),
          refundBillPayment: vi.fn(needsApproval(withPin)),
        },
        cashPaid,
      );
      await pinPad(el, "1234");
      await expect
        .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
        .toBe(t("bill_refund.unconfirmed"));

      withPin
        .mockRejectedValueOnce({ code: "pin.invalid", status: 401 })
        .mockRejectedValue({ code: "handover.stepping_down", status: 503 });
      inRefund(el, "[data-refund-continue]")!.click();
      await flush(el);
      await pinPad(el, "0000");
      expect(approval(el)!.error?.code).toBe("pin.invalid");
      emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "1234" });
      await flush(el);

      const error = inRefund(el, "wt-form-actions")!.error;
      expect(error).not.toBe(codeMessage("handover.stepping_down"));
      expect(error).not.toMatch(locale === "es-ES" ? /traspasando el local/ : /handing over/);
      expect(error).toBe(t("bill_refund.unconfirmed"));
      expect(error).toMatch(refundUnconfirmedWords(locale));
      const ids = new Set(refunds().map(({ request }) => request.submissionId));
      expect(ids.size).toBe(1);
    },
  );

  it("asks once who can approve for two presses, and sends once for two approvals", async () => {
    let approvers: (list: typeof manager) => void = () => {};
    const listApprovers = vi.fn(
      () => new Promise<typeof manager>((resolve) => (approvers = resolve)),
    );
    let refunded: (result: BillRefundResult) => void = () => {};
    const withPin = vi.fn(() => new Promise<BillRefundResult>((resolve) => (refunded = resolve)));
    const refundBillPayment = vi.fn(needsApproval(withPin));
    const el = await askRefund({ listApprovers, refundBillPayment }, cashPaid);
    const ask = { appliedAmount: "50.00", tipAmount: "0.00", reason: "Charged twice" };
    emit(refundDialog(el)!, "bill-refund-continue", ask);
    approvers(manager);
    await flush(el);
    expect(refundBillPayment).toHaveBeenCalledOnce();
    expect(listApprovers).toHaveBeenCalledOnce();

    const approve = () => emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "1234" });
    approve();
    approve();
    await flush(el);
    expect(refundDialog(el)?.busy).toBe(true);
    const go = vi.spyOn(history, "go");
    onTestFinished(() => go.mockRestore());
    history.back();
    await expect.poll(() => go.mock.calls.some(([distance]) => distance === 1)).toBe(true);
    await expect.poll(() => location.pathname).toMatch(/\/payment\/refund-approval$/);
    expect(approval(el)).not.toBeNull();
    refunded(givenBack(cashPaid, refundOf()));
    await flush(el);
    expect(withPin).toHaveBeenCalledOnce();
    expect(approval(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
    expect(location.pathname).toMatch(/\/payment\/pay$/);
  });

  it.each([
    ["who can approve", "approvers", "resolve"],
    ["a failed read of who can approve", "approvers", "reject"],
    ["a refund", "refund", "resolve"],
    ["a refusal", "refund", "reject"],
  ] as const)(
    "changes nothing when %s arrives after the operator has logged out",
    async (_case, request, settle) => {
      let answer: { resolve: (value: unknown) => void; reject: (error: unknown) => void } = {
        resolve: () => {},
        reject: () => {},
      };
      const later = () => new Promise((resolve, reject) => (answer = { resolve, reject }));
      const getBillBalance = vi.fn().mockResolvedValue(holding(cashPaid));
      const el = await askRefund(
        request === "approvers"
          ? {
              getBillBalance,
              refundBillPayment: needsApproval(vi.fn()),
              listApprovers: vi.fn(later),
            }
          : { getBillBalance, refundBillPayment: needsApproval(vi.fn(later)) },
        cashPaid,
      );
      if (request === "refund") {
        const override = approval(el)!;
        emit(override, "override-confirm", { personId: "m-1", pin: "1234" });
        await flush(el);
      }
      const reads = getBillBalance.mock.calls.length;

      emit(tableOrder(el), "logout");
      await discardUnsavedLeave(el);
      await flush(el);
      if (settle === "resolve")
        answer.resolve(request === "approvers" ? manager : givenBack(cashPaid, refundOf()));
      else answer.reject({ code: "bill.refund_in_progress" });
      await flush(el);

      expect(refundDialog(el)).toBeNull();
      expect(approval(el)).toBeNull();
      expect(dialog(el)).toBeNull();
      expect(getBillBalance).toHaveBeenCalledTimes(reads);
    },
  );

  it("keeps the next operator's refund that got no answer when an earlier operator's refund is answered late", async () => {
    let answer: (value: BillRefundResult) => void = () => {};
    const refundBillPayment = vi
      .fn()
      .mockImplementationOnce(() => new Promise<BillRefundResult>((resolve) => (answer = resolve)))
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await askRefund({ refundBillPayment }, cashPaid);
    emit(tableOrder(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    await signInAndAskRefund(el, cashPaid);
    await expect
      .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
      .toBe(t("bill_refund.unconfirmed"));
    const unanswered = refunds().at(-1)!.request.submissionId;

    answer(givenBack(cashPaid, refundOf()));
    await flush(el);
    refundBillPayment.mockResolvedValueOnce(givenBack(cashPaid, refundOf()));
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);

    expect(refunds().at(-1)!.request.submissionId).toBe(unanswered);
  });

  it("resends the next operator's unanswered refund under its own id when an earlier operator's refund is refused while it is out", async () => {
    let refuseEarlier: (error: unknown) => void = () => {};
    let failNext: (error: unknown) => void = () => {};
    const refundBillPayment = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<BillRefundResult>((_resolve, reject) => (refuseEarlier = reject)),
      )
      .mockImplementationOnce(
        () => new Promise<BillRefundResult>((_resolve, reject) => (failNext = reject)),
      )
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await askRefund({ refundBillPayment }, cashPaid);
    emit(tableOrder(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    await signInAndAskRefund(el, cashPaid);
    const [earlier, next] = refunds().map(({ request }) => request.submissionId);
    expect(next).not.toBe(earlier);

    refuseEarlier({ code: "session.expired", status: 401 });
    await flush(el);
    failNext(new TypeError("Failed to fetch"));
    await expect
      .poll(() => inRefund(el, "wt-form-actions")?.error, { timeout: 5_000 })
      .toBe(t("bill_refund.unconfirmed"));
    refundBillPayment.mockResolvedValueOnce(givenBack(cashPaid, refundOf()));
    inRefund(el, "[data-refund-continue]")!.click();
    await flush(el);

    expect(refunds().at(-1)!.request.submissionId).toBe(next);
  });

  it("sends the next operator's same refund under the id of one that got no answer after its operator logged out", async () => {
    let failEarlier: (error: unknown) => void = () => {};
    const refundBillPayment = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<BillRefundResult>((_resolve, reject) => (failEarlier = reject)),
      )
      .mockResolvedValue(givenBack(cashPaid, refundOf()));
    const el = await askRefund({ refundBillPayment }, cashPaid);
    emit(tableOrder(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      failEarlier(new TypeError("Failed to fetch"));
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    await signInAndAskRefund(el, cashPaid);

    const [earlier, next] = refunds().map(({ request }) => request.submissionId);
    expect(next).toBe(earlier);
  });

  it("asks for no approver when the operator's own refund is refused after they logged out", async () => {
    let refuse: (error: unknown) => void = () => {};
    const refundBillPayment = vi.fn(
      () => new Promise<BillRefundResult>((_resolve, reject) => (refuse = reject)),
    );
    const el = await askRefund({ refundBillPayment }, cashPaid);

    emit(tableOrder(el), "logout");
    await discardUnsavedLeave(el);
    await flush(el);
    refuse(notPermitted);
    await flush(el);

    expect(api.listApprovers).not.toHaveBeenCalled();
    expect(approval(el)).toBeNull();
    expect(refundDialog(el)).toBeNull();
  });

  it.each(["browser Back", "Cancel", "Escape"])(
    "%s closes only the refund approval PIN prompt",
    async (close) => {
      const withPin = vi.fn();
      const push = vi.spyOn(history, "pushState");
      onTestFinished(() => push.mockRestore());
      const el = await askRefund({ refundBillPayment: needsApproval(withPin) }, cashPaid);
      const refund = refundDialog(el);
      expect(refund).not.toBeNull();
      expect(approval(el)).not.toBeNull();
      expect(
        push.mock.calls.filter(([, , url]) =>
          new URL(String(url), location.href).pathname.endsWith("/payment/refund-approval"),
        ),
      ).toHaveLength(1);

      if (close === "browser Back") history.back();
      else if (close === "Escape") await userEvent.keyboard("{Escape}");
      else approval(el)!.shadowRoot!.querySelector<HTMLElement>(".cancel")!.click();

      await expect.poll(() => approval(el) === null).toBe(true);
      expect(location.pathname).toMatch(/^\/app\/.*\/payment\/refund$/);
      expect(refundDialog(el)).toBe(refund);
      expect(inRefund(el, '[name="reason"]')).toHaveProperty("value", "Charged twice");
      await expect
        .poll(() => refund?.shadowRoot?.activeElement)
        .toBe(inRefund(el, "[data-refund-continue]"));
      expect(withPin).not.toHaveBeenCalled();
    },
  );

  it("can reopen approval if Escape dismissed it before the box refused a PIN", async () => {
    const reply = deferred<BillRefundResult>();
    const el = await askRefund(
      { refundBillPayment: needsApproval(vi.fn(() => reply.promise)) },
      cashPaid,
    );
    await pinPad(el, "1234");
    expect(refundDialog(el)?.busy).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => approval(el) === null).toBe(true);
    expect(location.pathname).toMatch(/\/payment\/refund$/);
    expect(refundDialog(el)?.busy).toBe(true);
    reply.reject({ code: "pin.invalid", status: 401 });
    await expect.poll(() => refundDialog(el)?.busy).toBe(false);
    inRefund(el, "[data-refund-continue]")!.click();
    await expect.poll(() => approval(el)?.shadowRoot?.querySelector("wt-dialog")?.open).toBe(true);
    expect(location.pathname).toMatch(/\/payment\/refund-approval$/);
  });

  it("Back asks about a typed approval PIN and keeps the separate Refund draft", async () => {
    const el = await askRefund({ refundBillPayment: needsApproval(vi.fn()) }, cashPaid);
    const prompt = approval(el)!;
    await chooseApprover(prompt, "m-1");
    const pad = prompt.shadowRoot!.querySelector("till-numeric-pad")!;
    pad.shadowRoot!.querySelector<HTMLElement>('[data-key="1"]')!.click();
    await prompt.updateComplete;
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    history.back();
    await expect.poll(() => question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => question.open).toBe(false);
    expect(approval(el)).toBe(prompt);
    expect(pad.value).toBe("1");
    history.back();
    await discardUnsavedLeave(el);
    await expect.poll(() => approval(el)).toBeNull();
    expect(refundDialog(el)).not.toBeNull();
    expect(inRefund(el, '[name="reason"]')).toHaveProperty("value", "Charged twice");
  });

  it("goes back to the refund when the PIN prompt is cancelled, and retains it until Discard", async () => {
    const withPin = vi.fn();
    const el = await askRefund({ refundBillPayment: needsApproval(withPin) }, cashPaid);
    approval(el)!.shadowRoot!.querySelector<HTMLElement>(".cancel")!.click();
    await flush(el);

    await expect.poll(() => approval(el)).toBeNull();
    expect(refundDialog(el)).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await question.updateComplete;
    expect(question.open).toBe(true);
    expect(refundDialog(el)).not.toBeNull();
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => question.open).toBe(false);
    expect(
      refundDialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        '[name="reason"]',
      )!.value,
    ).toBe("Charged twice");
    await userEvent.keyboard("{Escape}");
    await flush(el);
    expect(question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => refundDialog(el)).toBeNull();
    expect(dialog(el)).not.toBeNull();
    expect(withPin).not.toHaveBeenCalled();
  });

  it("shows the box-update bar instead of reloading while a refund still waits for the server after an idle sign-out, and locks its note once the answer is lost", async () => {
    const reload = vi.fn();
    let lose!: (error: unknown) => void;
    const activity = idleActivity();
    api = stubApi({
      getPartyBills: vi.fn().mockResolvedValue([partly]),
      getBillBalance: vi.fn().mockResolvedValue(holding(cashPaid)),
      listApprovers: vi.fn().mockResolvedValue(manager),
      ...refundReasons(),
      refundBillPayment: vi.fn(() => new Promise((_, reject) => (lose = reject))),
    });
    const { el } = await mountWidget<TillApp>("till-app", {
      api,
      sessionActivity: activity as never,
      reload,
    });
    const asked = [cashPaid, "Charged twice", "outside_waitron"] as const;
    await signInAndAskRefund(el, ...asked);
    emit(approval(el)!, "override-confirm", { personId: "m-1", pin: "1234" });
    await expect.poll(refunds).toHaveLength(1);

    await signOutIdle(el, activity);
    expect(refundDialog(el)).toBeNull();
    expect(unloadGuarded()).toBe(false);
    buildChanged();
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
    lose(new TypeError("Failed to fetch"));
    await signInAndAskRefund(el, ...asked);
    await expect.poll(() => inRefund(el, "[name=outside-note]")).toHaveProperty("disabled", true);
    expect(refunds()).toHaveLength(1);
  });
});

describe("till-app: a party bill's receipt language", () => {
  const offered = ["es-ES", "ca-ES", "gl-ES"];
  const withLanguages = () => ({
    getTill: vi.fn().mockResolvedValue({ ...orderTakingTill, receiptLanguages: offered }),
  });
  const languageDialog = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement & { purpose: string }>("till-reprint-language-dialog");
  const radio = (el: TillApp, language: string) =>
    languageDialog(el)!.shadowRoot!.querySelector<HTMLInputElement>(`input[value="${language}"]`)!;

  async function choose(el: TillApp, language: string) {
    await openBillLanguage(el);
    radio(el, language).click();
    languageDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-reprint-confirm]")!.click();
    await flush(el);
  }

  it("saves a bill's chosen language at once with the bill's revision, and adopts the revision that answers", async () => {
    const setOrderReceiptLanguage = vi
      .fn()
      .mockResolvedValueOnce({ revision: 8 })
      .mockResolvedValueOnce({ revision: 9 });
    const { el } = await mountApp({
      ...withLanguages(),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 7 })]),
      getTabLines: vi.fn().mockResolvedValue({ lines: bill120, revision: 7 }),
      setOrderReceiptLanguage,
    });
    const order = await openTable(el);
    await openDialog(el, "rest");
    await vi.waitFor(() => expect(billLanguageLine(el)).not.toBeNull());
    expect(text(billLanguageLine(el))).toBe("Receipt in Spanish · Change");

    await openBillLanguage(el);
    expect(languageDialog(el)!.purpose).toBe("receipt");
    expect(radio(el, "es-ES").checked).toBe(true);
    radio(el, "ca-ES").click();
    languageDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-reprint-confirm]")!.click();
    await flush(el);

    expect(setOrderReceiptLanguage).toHaveBeenCalledWith("wo-4", {
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      revision: 7,
      language: "ca-ES",
    });
    expect(languageDialog(el)).toBeNull();
    expect(text(billLanguageLine(el))).toBe("Receipt in Catalan · Change");
    expect(order.revision).toBe(8);

    await choose(el, "gl-ES");
    expect(setOrderReceiptLanguage).toHaveBeenLastCalledWith("wo-4", {
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      revision: 8,
      language: "gl-ES",
    });
    expect(text(billLanguageLine(el))).toBe("Receipt in Galician · Change");
    expect(order.revision).toBe(9);
  });

  it("starts the question on the bill's stored language, and saves nothing when staff confirm it", async () => {
    const setOrderReceiptLanguage = vi.fn();
    const { el } = await mountApp({
      ...withLanguages(),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 7, receiptLanguage: "ca-ES" })]),
      setOrderReceiptLanguage,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await vi.waitFor(() => expect(billLanguageLine(el)).not.toBeNull());
    expect(text(billLanguageLine(el))).toBe("Receipt in Catalan · Change");

    await openBillLanguage(el);
    expect(radio(el, "ca-ES").checked).toBe(true);
    languageDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-reprint-confirm]")!.click();
    await flush(el);

    expect(setOrderReceiptLanguage).not.toHaveBeenCalled();
    expect(languageDialog(el)).toBeNull();
  });

  it("says so, keeping the language shown and the bill's revision, when the choice could not be saved", async () => {
    const setOrderReceiptLanguage = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValueOnce({ revision: 8 });
    const { el } = await mountApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...orderTakingTill, locale: "es-ES", receiptLanguages: offered }),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 7 })]),
      setOrderReceiptLanguage,
    });
    await openTable(el);
    await openDialog(el, "rest");
    await vi.waitFor(() => expect(billLanguageLine(el)).not.toBeNull());
    expect(text(billLanguageLine(el))).toBe("Ticket en español · Cambiar");

    await choose(el, "ca-ES");

    expect(text(appRefusal(el))).toContain("No se ha podido guardar el idioma del ticket.");
    expect(text(billLanguageLine(el))).toBe("Ticket en español · Cambiar");

    await choose(el, "ca-ES");
    expect(setOrderReceiptLanguage.mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 7,
          language: "ca-ES",
        },
      ],
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 7,
          language: "ca-ES",
        },
      ],
    ]);
    expect(text(billLanguageLine(el))).toBe("Ticket en catalán · Cambiar");
  });

  it("reads the party's bills again when the choice was refused as out of date, and chooses from what it reads", async () => {
    let changedElsewhere = false;
    const getPartyBills = vi
      .fn()
      .mockImplementation(async () => [
        changedElsewhere
          ? billOf({ revision: 9, receiptLanguage: "gl-ES" })
          : billOf({ revision: 7 }),
      ]);
    const setOrderReceiptLanguage = vi
      .fn()
      .mockImplementationOnce(async () => {
        changedElsewhere = true;
        throw { code: "working_order.out_of_date" };
      })
      .mockResolvedValueOnce({ revision: 10 });
    const { el } = await mountApp({ ...withLanguages(), getPartyBills, setOrderReceiptLanguage });
    await openTable(el);

    await choose(el, "ca-ES");

    expect(text(appRefusal(el))).toBe(
      "This order was changed on another device. It has been reloaded.",
    );
    expect(text(billLanguageLine(el))).toBe("Receipt in Galician · Change");

    await choose(el, "ca-ES");
    expect(setOrderReceiptLanguage).toHaveBeenLastCalledWith("wo-4", {
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      revision: 9,
      language: "ca-ES",
    });
    expect(text(billLanguageLine(el))).toBe("Receipt in Catalan · Change");
  });

  it("keeps each bill of the party on its own language", async () => {
    const stored = new Map<string, string>([["wo-5", "gl-ES"]]);
    const revisions = new Map<string, number>([
      ["wo-4", 7],
      ["wo-5", 2],
    ]);
    const getPartyBills = vi.fn().mockImplementation(async () =>
      ["wo-4", "wo-5"].map((id, index) =>
        billOf({
          workingOrderId: id,
          billNumber: index + 1,
          revision: revisions.get(id)!,
          ...(stored.has(id) ? { receiptLanguage: stored.get(id)! } : {}),
        }),
      ),
    );
    const setOrderReceiptLanguage = vi
      .fn()
      .mockImplementation(async (id: string, choice: { revision: number; language: string }) => {
        stored.set(id, choice.language);
        revisions.set(id, choice.revision + 1);
        return { revision: choice.revision + 1 };
      });
    const { el } = await mountApp({ ...withLanguages(), getPartyBills, setOrderReceiptLanguage });
    const order = await openTable(el);

    await choose(el, "ca-ES");
    expect(text(billLanguageLine(el))).toBe("Receipt in Catalan · Change");

    await closeBillPay(el);
    emit(order, "take-payment", { workingOrderId: "wo-5" });
    await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-5"));
    await openDialog(el, "rest");
    await vi.waitFor(() => expect(billLanguageLine(el)).not.toBeNull());
    expect(text(billLanguageLine(el))).toBe("Receipt in Galician · Change");

    await closeBillPay(el);
    emit(order, "take-payment", { workingOrderId: "wo-4" });
    await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-4"));
    await openDialog(el, "rest");
    await vi.waitFor(() => expect(billLanguageLine(el)).not.toBeNull());
    expect(text(billLanguageLine(el))).toBe("Receipt in Catalan · Change");
    expect(setOrderReceiptLanguage.mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 7,
          language: "ca-ES",
        },
      ],
    ]);
  });

  it("says nothing when a refusal answers after the waiter has logged out", async () => {
    let refuse!: (error: unknown) => void;
    const setOrderReceiptLanguage = vi.fn().mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    );
    const { el } = await mountApp({
      ...withLanguages(),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 7 })]),
      setOrderReceiptLanguage,
    });
    const order = await openTable(el);
    await choose(el, "ca-ES");
    emit(order, "logout");
    await flush(el);

    refuse({ code: "server.internal" });
    await flush(el);

    expect(text(appRefusal(el))).toBe("");
  });
});

describe("till-app: a box update while a bill payment still waits for the server", () => {
  it("shows the bar instead of reloading after an idle sign-out closed the payment dialog", async () => {
    const reload = vi.fn();
    const activity = idleActivity();
    api = stubApi({ takeBillPayment: vi.fn(() => new Promise(() => {})) });
    const { el } = await mountWidget<TillApp>("till-app", {
      api,
      sessionActivity: activity as never,
      reload,
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await takeCash(el, { tendered: "50" });
    expect(api.takeBillPayment).toHaveBeenCalledOnce();

    await signOutIdle(el, activity);
    expect(dialog(el)).toBeNull();
    expect(unloadGuarded()).toBe(false);
    buildChanged();
    await flush(el);

    expect(reload).not.toHaveBeenCalled();
    expect(updateBar(el)).not.toBeNull();
  });
});

function idleActivity() {
  return {
    configure: vi.fn(),
    noteInteraction: vi.fn(),
    reacquire: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

async function signOutIdle(el: TillApp, activity: ReturnType<typeof idleActivity>): Promise<void> {
  const config = activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void };
  config.onIdle();
  await flush(el);
  expect(lock(el)).not.toBeNull();
}

function buildChanged(): void {
  window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
}

function unloadGuarded(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function updateBar(el: TillApp): HTMLElement | null {
  return el.shadowRoot!.querySelector("wt-banner[data-test=update-bar]");
}

describe("till-app: a bill's full invoice offers A4 on the device's invoice printer", () => {
  const officePrinter = {
    id: "pp-office",
    name: "Office HP",
    kind: "a4" as const,
    own: "invoice" as const,
  };
  const recipient = {
    taxId: "12345678Z",
    legalName: "Ann Walker",
    address: "1 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };
  const recipientDialog = (el: TillApp) => invoiceScreen(el);

  it("reads the delivery options before opening, and sends the chosen A4 with the choice", async () => {
    const getInvoiceDeliveryOptions = vi.fn().mockResolvedValue({ printers: [officePrinter] });
    const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 8 });
    const getPartyBills = vi.fn().mockResolvedValue([billOf({ revision: 7 })]);
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getInvoiceDeliveryOptions,
      setOrderInvoiceChoice,
      getPartyBills,
    });
    const order = await openTable(el);

    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    const dialog = recipientDialog(el)!;
    expect(getInvoiceDeliveryOptions).toHaveBeenCalledOnce();
    expect(dialog.deliveryOptions).toEqual({ printers: [officePrinter] });
    expect(dialog.savedDelivery).toBeUndefined();

    emit(dialog, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient,
      delivery: { medium: "a4", pagePrinterId: "pp-office" },
    });
    await flush(el);
    expect(setOrderInvoiceChoice).toHaveBeenCalledWith("wo-4", {
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      revision: 7,
      invoiceType: "F1",
      recipient,
      delivery: { medium: "a4", pagePrinterId: "pp-office" },
    });
    expect(recipientDialog(el)).toBeNull();
  });

  it.each([
    ["a saved A4", { medium: "a4", pagePrinterId: "pp-office" }, "a4"],
    ["no saved delivery", undefined, "receipt"],
  ] as const)("reopens a staged table invoice with %s", async (_, invoiceDelivery, expected) => {
    const getInvoiceDeliveryOptions = vi.fn().mockResolvedValue({ printers: [officePrinter] });
    const getPartyBills = vi.fn().mockResolvedValue([
      billOf({
        invoiceType: "F1",
        recipient,
        invoiceDelivery,
      }),
    ]);
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getInvoiceDeliveryOptions,
      getPartyBills,
    });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    const dialog = recipientDialog(el)!;
    expect(dialog.savedDelivery).toEqual(invoiceDelivery);
    expect(invoiceDeliveryShown(dialog)).toBe(expected);
  });

  it("puts a refused email address under the dialog's email field, and unavailable email at the bottom", async () => {
    const getInvoiceDeliveryOptions = vi.fn().mockResolvedValue({
      printers: [],
      emailAvailable: true,
      emailNeedsReceiptContact: false,
    });
    const setOrderInvoiceChoice = vi
      .fn()
      .mockRejectedValueOnce({ code: "management.request_invalid", field: "delivery.recipient" })
      .mockRejectedValueOnce({ code: "invoice_delivery.email_unavailable" });
    const getPartyBills = vi.fn().mockResolvedValue([
      billOf({
        invoiceType: "F1",
        recipient,
        invoiceDelivery: { medium: "email", recipient: "ana@example.com" },
      }),
    ]);
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getInvoiceDeliveryOptions,
      setOrderInvoiceChoice,
      getPartyBills,
    });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    const dialog = recipientDialog(el)!;
    const email = () =>
      dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=email]")!;
    expect(email().value).toBe("ana@example.com");

    const choice = {
      invoiceType: "F1",
      recipient,
      delivery: { medium: "email", recipient: "ana@example.com" },
    };
    emit(dialog, "invoice-recipient-confirm", choice);
    await flush(el);
    expect(email().error).toBe(t("invoice.email_invalid"));
    expect(invoiceMessage(dialog)).toBe(invalidFieldsMessage(1));
    emit(email(), "wt-change", { value: "ana@example.org" });
    await flush(el);
    expect(email().error).toBe("");
    expect(invoiceMessage(dialog)).toBe("");

    emit(dialog, "invoice-recipient-confirm", choice);
    await flush(el);
    expect(email().error).toBe("");
    expect(invoiceMessage(dialog)).toBe(codeMessage("invoice_delivery.email_unavailable"));
    expect(setOrderInvoiceChoice).toHaveBeenCalledTimes(2);
  });

  it("offers paper only when the delivery options cannot be read", async () => {
    const getInvoiceDeliveryOptions = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp({ ...fullInvoicesOn(), getInvoiceDeliveryOptions });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    const dialog = recipientDialog(el)!;
    expect(dialog.deliveryOptions).toBeNull();
    expect(dialog.shadowRoot!.querySelector("[name=delivery], [name=printer]")).toBeNull();
  });

  it("shows a refused invoice printer under Printer and keeps the A4 choice retryable", async () => {
    const getInvoiceDeliveryOptions = vi.fn().mockResolvedValue({ printers: [officePrinter] });
    const setOrderInvoiceChoice = vi
      .fn()
      .mockRejectedValueOnce({ code: "invoice_delivery.printer_invalid" })
      .mockResolvedValueOnce({ revision: 8 });
    const getPartyBills = vi.fn().mockResolvedValue([billOf({ revision: 7 })]);
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getInvoiceDeliveryOptions,
      setOrderInvoiceChoice,
      getPartyBills,
    });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    const choice = {
      invoiceType: "F1",
      recipient,
      delivery: { medium: "a4", pagePrinterId: "pp-office" },
    };
    emit(recipientDialog(el)!, "invoice-recipient-confirm", choice);
    await flush(el);

    const dialog = recipientDialog(el)!;
    expect(dialog).not.toBeNull();
    expect(dialog.refusal).toBe(t("invoice.delivery_printer_changed"));
    expect(dialog.refusalField).toBe("printer");
    expect(
      dialog.shadowRoot!.querySelector<HTMLElement & { error: string }>("[name=printer]")!.error,
    ).toBe(t("invoice.delivery_printer_changed"));
    expect(invoiceMessage(dialog)).toBe(invalidFieldsMessage(1));
    emit(dialog, "invoice-recipient-confirm", choice);
    await flush(el);
    expect(setOrderInvoiceChoice.mock.calls).toEqual([
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 7,
          ...choice,
        },
      ],
      [
        "wo-4",
        {
          expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
          revision: 7,
          ...choice,
        },
      ],
    ]);
    expect(recipientDialog(el)).toBeNull();
  });

  it("does not open a dialog whose options arrive after the operator signed out", async () => {
    let answer!: (value: unknown) => void;
    const getInvoiceDeliveryOptions = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountApp({ ...fullInvoicesOn(), getInvoiceDeliveryOptions });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    expect(recipientDialog(el)).toBeNull();
    emit(order, "logout");
    await flush(el);
    answer({ printers: [officePrinter] });
    await flush(el);
    expect(recipientDialog(el)).toBeNull();
  });
});

describe("till-app: a bill's full invoice keeps its saved delivery and re-reads its printer", () => {
  const officePrinter = {
    id: "pp-office",
    name: "Office HP",
    kind: "a4" as const,
    own: "invoice" as const,
  };
  const recipient = {
    taxId: "12345678Z",
    legalName: "Ann Walker",
    address: "1 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };
  const recipientDialog = (el: TillApp) => invoiceScreen(el);
  async function fillAndSave(el: TillApp, legalName = "Ann Walker") {
    const form = recipientDialog(el)!;
    for (const [name, value] of [
      ["taxId", "12345678Z"],
      ["legalName", legalName],
      ["address", "1 Main Street"],
      ["postalCode", "28013"],
      ["locality", "Madrid"],
      ["province", "Madrid"],
    ]) {
      const input = form
        .shadowRoot!.querySelector(`:is(wt-input,wt-address-lookup)[name=${name}]`)!
        .shadowRoot!.querySelector<HTMLInputElement>("input")!;
      input.value = value!;
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await form.updateComplete;
    }
    form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await flush(el);
  }

  it("sends the bill's saved A4 back unchanged when the options read fails", async () => {
    const getInvoiceDeliveryOptions = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 8 });
    const getPartyBills = vi.fn().mockResolvedValue([
      billOf({
        revision: 7,
        invoiceType: "F1",
        recipient,
        invoiceDelivery: { medium: "a4", pagePrinterId: "pp-office" },
      }),
    ]);
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getInvoiceDeliveryOptions,
      setOrderInvoiceChoice,
      getPartyBills,
    });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    await fillAndSave(el, "Ann Walker Jones");
    expect(setOrderInvoiceChoice).toHaveBeenCalledWith("wo-4", {
      expectedEdit: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      revision: 7,
      invoiceType: "F1",
      recipient: { ...recipient, legalName: "Ann Walker Jones" },
      delivery: { medium: "a4", pagePrinterId: "pp-office" },
    });
  });

  it("names the bill in each options read, so Email is offered only where the bill can be emailed", async () => {
    const getInvoiceDeliveryOptions = vi.fn().mockResolvedValue({ printers: [officePrinter] });
    const setOrderInvoiceChoice = vi
      .fn()
      .mockRejectedValueOnce({ code: "invoice_delivery.printer_invalid" });
    const getPartyBills = vi.fn().mockResolvedValue([billOf({ revision: 7 })]);
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getInvoiceDeliveryOptions,
      setOrderInvoiceChoice,
      getPartyBills,
    });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    emit(recipientDialog(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient,
      delivery: { medium: "a4", pagePrinterId: "pp-office" },
    });
    await flush(el);

    expect(getInvoiceDeliveryOptions.mock.calls.map(([orderId]) => orderId)).toEqual([
      "wo-4",
      "wo-4",
    ]);
  });

  it("re-reads the options after a refused invoice printer, so the retry names the current one", async () => {
    const getInvoiceDeliveryOptions = vi
      .fn()
      .mockResolvedValueOnce({ printers: [officePrinter] })
      .mockResolvedValueOnce({
        printers: [{ id: "pp-new", name: "New HP", kind: "a4", own: "invoice" }],
      });
    const setOrderInvoiceChoice = vi
      .fn()
      .mockRejectedValueOnce({ code: "invoice_delivery.printer_invalid" })
      .mockResolvedValueOnce({ revision: 8 });
    const getPartyBills = vi.fn().mockResolvedValue([billOf({ revision: 7 })]);
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getInvoiceDeliveryOptions,
      setOrderInvoiceChoice,
      getPartyBills,
    });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    const form = recipientDialog(el)!;
    const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "wt-combobox[name=printer]",
    )!;
    field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
    await field.updateComplete;
    const label = field.options.find((option) => option.value === "a4")!.label;
    [...field.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")]
      .find((option) => option.querySelector(".option-label")!.textContent!.trim() === label)!
      .click();
    await form.updateComplete;
    await fillAndSave(el);

    expect(getInvoiceDeliveryOptions).toHaveBeenCalledTimes(2);
    expect(recipientDialog(el)).toBe(form);
    expect(form.deliveryOptions).toEqual({
      printers: [{ id: "pp-new", name: "New HP", kind: "a4", own: "invoice" }],
    });
    expect(form.refusal).toBe(t("invoice.delivery_printer_changed"));
    form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await flush(el);
    expect(setOrderInvoiceChoice.mock.calls.map(([, choice]) => choice.delivery)).toEqual([
      { medium: "a4", pagePrinterId: "pp-office" },
      { medium: "a4", pagePrinterId: "pp-new" },
    ]);
  });

  it("keeps the dialog's options when the re-read after a refused printer fails", async () => {
    const getInvoiceDeliveryOptions = vi
      .fn()
      .mockResolvedValueOnce({ printers: [officePrinter] })
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const setOrderInvoiceChoice = vi
      .fn()
      .mockRejectedValueOnce({ code: "invoice_delivery.printer_invalid" });
    const getPartyBills = vi.fn().mockResolvedValue([billOf({ revision: 7 })]);
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getInvoiceDeliveryOptions,
      setOrderInvoiceChoice,
      getPartyBills,
    });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    await fillAndSave(el);
    const form = recipientDialog(el)!;
    expect(getInvoiceDeliveryOptions).toHaveBeenCalledTimes(2);
    expect(form.refusal).toBe(t("invoice.delivery_printer_changed"));
    expect(form.deliveryOptions).toEqual({ printers: [officePrinter] });
  });

  it("holds Full invoice quiet while the options are read, and opens as after a failed read when the read outlasts its limit", async () => {
    const getInvoiceDeliveryOptions = vi.fn().mockImplementation(() => new Promise(() => {}));
    const getPartyBills = vi
      .fn()
      .mockResolvedValue([
        billOf({ invoiceDelivery: { medium: "a4", pagePrinterId: "pp-office" } }),
      ]);
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      getInvoiceDeliveryOptions,
      getPartyBills,
    });
    const order = await openTable(el);
    await openTableMenu(order);
    const button = () =>
      order.shadowRoot!.querySelector<HTMLButtonElement>(
        "[data-table-menu] [data-choose-bill-invoice]",
      )!;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      button().click();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      await order.updateComplete;
      expect(button().disabled).toBe(true);
      expect(recipientDialog(el)).toBeNull();
      await vi.advanceTimersByTimeAsync(4_999);
      expect(recipientDialog(el)).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      await el.updateComplete;
      await order.updateComplete;
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    const dialog = recipientDialog(el)!;
    expect(dialog.deliveryOptions).toBeNull();
    expect(dialog.savedDelivery).toEqual({ medium: "a4", pagePrinterId: "pp-office" });
    expect(button().disabled).toBe(false);
  });

  it("opens no Full invoice for the table left while its options were being read", async () => {
    let answer: (options: InvoiceDeliveryOptions) => void = () => {};
    const getInvoiceDeliveryOptions = vi.fn(
      () => new Promise<InvoiceDeliveryOptions>((resolve) => (answer = resolve)),
    );
    const { el } = await mountApp({ ...fullInvoicesOn(), getInvoiceDeliveryOptions });
    const order = await openTable(el);
    await chooseInvoiceFromTableMenu(order);
    await flush(el);
    expect(getInvoiceDeliveryOptions).toHaveBeenCalledOnce();

    emit(tableOrder(el), "back-to-floor");
    await waitForTableExit(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-table-order-screen")).toBeNull();
    answer({
      printers: [officePrinter],
      emailAvailable: true,
      emailNeedsReceiptContact: false,
    });
    await flush(el);

    expect(recipientDialog(el)).toBeNull();
  });
});

const refusingCash = (refusal: object) =>
  vi.fn(async (_id: string, ask: BillPaymentAsk) => {
    if (ask.method === "cash") throw refusal;
    return wholeCard;
  });

describe("A773 unsent-dish payment refusal", () => {
  const refused = {
    code: "bill.unsent_dishes",
    status: 409,
    billId: "wo-4",
    owners: [
      { personId: "p2", name: "Alex", quantity: "2.500" },
      { personId: "p3", name: "Bea <chef>", quantity: "1.000" },
    ],
  };

  it("names the other bill when its dishes prevent payment", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
      previewBillPayment: refusingCash({ ...refused, billId: "wo-5" }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40.00");
    await type(el, "tendered", "40.00");
    await press(el, "[data-pay-continue]");
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
      .toBe(`4 · Bill 2. ${t("bill_pay.unsent")}`);
  });

  it.each(["preview", "take"])(
    "keeps the shown bill and approved simple refusal after %s refuses",
    async (stage) => {
      const { el } = await mountApp(
        stage === "preview"
          ? { previewBillPayment: refusingCash(refused) }
          : { takeBillPayment: vi.fn().mockRejectedValue(refused) },
      );
      const order = await openTable(el);
      await openDialog(el, "contribution");
      await type(el, "amount", "40.00");
      await type(el, "tendered", "40.00");
      await press(el, "[data-pay-continue]");
      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 })
        .toBe("This bill cannot be paid while it has unsent dishes.");
      expect(api.takeBillPayment).toHaveBeenCalledTimes(stage === "take" ? 1 : 0);
      expect(dialog(el)!.shadowRoot!.querySelector("chef")).toBeNull();
      expect(tableOrder(el)).toBe(order);
      expect(order.orderId).toBe("wo-4");
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(paymentStart(el)!.disabled).toBe(false);
      expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    },
  );
});

describe("a payment refused over another bill its dishes came from", () => {
  const overpaid = "This bill has been paid more than it comes to.";
  it.each([
    ["preview", "bill.overpaid", "wo-5", `Bill 2: ${overpaid}`],
    ["take", "bill.overpaid", "wo-5", `Bill 2: ${overpaid}`],
    [
      "take",
      "sale.correction_exceeds_total",
      "wo-5",
      "Bill 2: That is more than is left of this receipt after the money already refunded.",
    ],
    ["take", "bill.overpaid", "wo-4", overpaid],
    ["preview", "bill.overpaid", "wo-unlisted", `Another bill: ${overpaid}`],
    ["take", "bill.overpaid", "wo-unlisted", `Another bill: ${overpaid}`],
  ])("at the %s, %s naming %s says so", async (stage, code, workingOrderId, said) => {
    const refusal = { code, status: 409, workingOrderId };
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
      ...(stage === "preview"
        ? { previewBillPayment: refusingCash(refusal) }
        : { takeBillPayment: vi.fn().mockRejectedValue(refusal) }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40.00");
    await type(el, "tendered", "40.00");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "wt-form-actions")?.error, { timeout: 10_000 }).toBe(said);
  });
});

it("a payment that may have succeeded is said of the bill being paid, though its resend was refused over another", async () => {
  const { el } = await mountApp({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf(), billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
    takeBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  await openTable(el);
  await openDialog(el, "contribution");
  await type(el, "amount", "40.00");
  await type(el, "tendered", "40.00");
  await press(el, "[data-pay-continue]");
  const said = () => inDialog(el, "wt-form-actions")?.error;
  await expect.poll(said, { timeout: 10_000 }).toBe(t("bill_pay.unconfirmed"));

  const take = vi.mocked(api.takeBillPayment);
  take.mockClear();
  take.mockRejectedValue({ code: "bill.overpaid", status: 409, workingOrderId: "wo-5" });
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => take.mock.calls.length).toBe(1);
  await flush(el, 6);

  expect(said()).toBe(t("bill_pay.unconfirmed"));
});

it("A773 keeps the approved refusal when the refused payment's follow-up balance read fails", async () => {
  const { el } = await mountApp({
    getBillBalance: vi
      .fn()
      .mockResolvedValueOnce(balanceOf())
      .mockResolvedValueOnce(balanceOf())
      .mockRejectedValue(new TypeError("offline")),
    previewBillPayment: refusingCash({
      code: "bill.unsent_dishes",
      billId: "wo-4",
      owners: [{ personId: "alex", name: "Alex", quantity: "2.000" }],
    }),
  });
  await openTable(el);
  await openDialog(el, "contribution");
  await type(el, "amount", "40.00");
  await type(el, "tendered", "40.00");
  await press(el, "[data-pay-continue]");
  await expect
    .poll(() => inDialog(el, "wt-form-actions")?.error)
    .toBe("This bill cannot be paid while it has unsent dishes.");
});

describe("till-app: switching bills reads the balance of the bill now shown", () => {
  const partPaid = (workingOrderId: string, billNumber: number) =>
    billOf({ workingOrderId, billNumber, outstanding: "70.00", hasPayments: true });
  const holding = (workingOrderId: string, received: string) =>
    balanceOf({
      workingOrderId,
      received,
      outstanding: "70.00",
      payments: [paymentOf({ applied: received, tendered: received })],
    });
  const receivedLine = (el: TillApp) =>
    tableOrder(el).shadowRoot!.querySelector("[data-bill-received]");
  const balanceReads = () => vi.mocked(api.getBillBalance).mock.calls.map(([id]) => id);

  /** A balance read per bill that answers only when `answer` is called with that bill's id. */
  function heldBalances(received: Record<string, string>) {
    const waiting = new Map<string, () => void>();
    return {
      answer: (id: string) => waiting.get(id)!(),
      getBillBalance: vi.fn(
        (id: string) =>
          new Promise<BillBalance>((resolve) => {
            waiting.set(id, () => resolve(holding(id, received[id]!)));
          }),
      ),
    };
  }

  it("reads the balance of a part-paid bill it switches to and shows what it has taken", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([billOf(), partPaid("wo-5", 2)]),
      getBillBalance: vi.fn(async (id: string) => holding(id, "30.00")),
    });
    const order = await openTable(el);
    expect(balanceReads()).toEqual([]);

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(balanceReads()).toEqual(["wo-5"]);
    expect(text(receivedLine(el))).toContain(money("30.00"));
  });

  it("reads nothing for a bill with no payments, and drops the last bill's balance", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          partPaid("wo-4", 1),
          billOf({ workingOrderId: "wo-5", billNumber: 2, outstanding: "20.00" }),
        ]),
      getBillBalance: vi.fn(async (id: string) => holding(id, "50.00")),
    });
    const order = await openTable(el);
    expect(balanceReads()).toEqual(["wo-4"]);

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(balanceReads()).toEqual(["wo-4"]);
    expect(tableOrder(el).billBalance).toBeNull();
    expect(receivedLine(el)).toBeNull();
  });

  it("draws none of the last bill's money while the next bill's balance has no answer", async () => {
    const reads = heldBalances({ "wo-4": "50.00", "wo-5": "30.00" });
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([partPaid("wo-4", 1), partPaid("wo-5", 2)]),
      getBillBalance: reads.getBillBalance,
    });
    const order = await openTable(el);
    reads.answer("wo-4");
    await flush(el);
    expect(text(receivedLine(el))).toContain(money("50.00"));

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(tableOrder(el).billBalance?.workingOrderId).toBe("wo-4");
    expect(receivedLine(el)).toBeNull();
    expect(balanceReads()).toEqual(["wo-4", "wo-5"]);

    reads.answer("wo-5");
    await flush(el);
    expect(text(receivedLine(el))).toContain(money("30.00"));
  });

  it("ends on the last bill's balance when the first switch's read answers after it", async () => {
    const reads = heldBalances({ "wo-5": "30.00", "wo-9": "40.00" });
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), partPaid("wo-5", 2), partPaid("wo-9", 3)]),
      getBillBalance: reads.getBillBalance,
    });
    const order = await openTable(el);

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    await flush(el);
    emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-9" });
    await flush(el);
    expect(balanceReads()).toEqual(["wo-5", "wo-9"]);

    reads.answer("wo-9");
    await flush(el);
    reads.answer("wo-5");
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-9");
    expect(tableOrder(el).billBalance?.workingOrderId).toBe("wo-9");
    expect(text(receivedLine(el))).toContain(money("40.00"));
  });

  it("reads only the last bill's balance when two switches are asked for at once", async () => {
    const { el } = await mountApp({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf(), partPaid("wo-5", 2), partPaid("wo-9", 3)]),
      getBillBalance: vi.fn(async (id: string) => holding(id, id === "wo-9" ? "40.00" : "30.00")),
    });
    const order = await openTable(el);

    emit(order, "switch-bill", { workingOrderId: "wo-5" });
    emit(order, "switch-bill", { workingOrderId: "wo-9" });
    await flush(el);

    expect(tableOrder(el).orderId).toBe("wo-9");
    expect(balanceReads()).toEqual(["wo-9"]);
    expect(text(receivedLine(el))).toContain(money("40.00"));
  });
});

it("takes a first cash contribution on a presented bill before its invoice is issued", async () => {
  const takeBillPayment = vi
    .fn()
    .mockResolvedValue(
      takenOf(
        { applied: "30.00", tendered: "30.00", change: "0.00" },
        { status: "placed", received: "30.00", outstanding: "90.00" },
      ),
    );
  const { el } = await mountApp({
    getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
    getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed" })),
    previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
    takeBillPayment,
  });
  const order = await openTable(el);
  await showBillFooter(order);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);

  const whole = el.shadowRoot!.querySelector("till-presented-pay-dialog");
  const split = whole?.shadowRoot?.querySelector<HTMLElement>("[data-presented-pay-parts]");
  expect(split).toBeDefined();
  split!.click();
  await flush(el);
  expect(dialog(el)).not.toBeNull();
  const part = inDialog(el, '[data-quiet-pay-way="contribution"]');
  expect(part).not.toBeNull();
  part!.click();
  await flush(el);
  await type(el, "amount", "30.00");
  await takeCash(el, { tendered: "30.00" });
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
  expect(takeBillPayment).toHaveBeenCalledWith(
    "wo-4",
    expect.objectContaining({ kind: "contribution", applied: "30.00", tendered: "30.00" }),
    expect.anything(),
  );
  await flush(el);
  expect(shownBalance(el)).toEqual(balanceShows("120.00", "30.00", "90.00"));
});

it("offers whole payment on a presented bill that already has an invoice", async () => {
  const { el } = await mountApp({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
  });
  const order = await openTable(el);
  await showBillFooter(order);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  const whole = el.shadowRoot!.querySelector("till-presented-pay-dialog")!.shadowRoot!;
  expect(whole.querySelector("[data-quiet-pay-cash]")).not.toBeNull();
  expect(whole.querySelector("[data-presented-pay-parts]")).toBeNull();
});

it("a handheld opens the remaining bill payment after a short presented-bill capture", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const balance = balanceOf({
    status: "placed",
    received: "110.00",
    outstanding: "10.00",
    captureWarning: { requestedAmount: "120.00", reportedAmount: "110.00" },
  });
  const equipment = equipmentWith(equipmentItem("r2", "Reader 2", { provider: "sumup" }));
  const getDeviceEquipment = vi.fn().mockResolvedValue(equipment);
  const { promise, resolve } = deferred<{
    outcome: "partial";
    balance: BillBalance;
  }>();
  const { el } = await mountApp({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      formFactor: "pos",
      capabilities: ["integrated-card-payment", "take-cash", "hand-keyed-card-payment"],
      cardProvider: "sumup_cloud",
      activeReaders: [{ id: "r2", name: "Reader 2", provider: "sumup_cloud" }],
      defaultReaderId: "r2",
    }),
    getDeviceIdentity: vi
      .fn()
      .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
    getDeviceEquipment,
    getBillBalance: vi.fn().mockResolvedValue(balance),
    pay: vi.fn(() => promise),
    smallScreen: true,
  });
  const order = await openTable(el);
  await showBillFooter(order);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  const presented = el.shadowRoot!.querySelector<HTMLElement>("till-presented-pay-dialog")!;
  expect(presented).not.toBeNull();
  emit(presented, "presented-pay", { method: "card", readerId: "r2" });
  await vi.waitFor(() => expect(api.pay).toHaveBeenCalledOnce());
  getDeviceEquipment.mockResolvedValue({ ...equipment, notices: [diskFullNotice] });
  await pollDiskNotice(el);
  expect(el.shadowRoot!.querySelector("wt-stop-screen")).toBeNull();
  getDeviceEquipment.mockResolvedValue(equipment);
  vi.advanceTimersByTime(15_000);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-notice-strip")?.notices).toEqual([]),
  );
  resolve({ outcome: "partial", balance });
  await flush(el);
  expect(api.pay).toHaveBeenCalledOnce();
  expect(el.shadowRoot!.querySelector("till-presented-pay-dialog")).toBeNull();
  expect(dialog(el)).not.toBeNull();
  expect(text(inDialog(el, "[data-capture-warning]"))).toContain(money("110.00"));
  expect(shownBalance(el)).toEqual(balanceShows("120.00", "110.00", "10.00"));
  expect(api.takeBillPayment).not.toHaveBeenCalled();
});

const acme = {
  taxId: "B12345678",
  legalName: "Acme SL",
  address: "1 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};

describe("till-app: a part payer's own receipt", () => {
  function partPaid(bill: Partial<PartyBill> = {}) {
    return {
      previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
      takeBillPayment: vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "30.00", tendered: "30.00" },
            { received: "30.00", outstanding: "90.00" },
          ),
        ),
      getPartyBills: vi.fn(async () => [billOf(bill)]),
    };
  }

  async function toTake(el: TillApp, answer?: "yes" | "no"): Promise<void> {
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "30");
    if (answer === undefined)
      expect(inDialog(el, "[data-amount-receipt] wt-segmented-control")).toBeNull();
    else await answerOwnReceipt(el, answer);
    await takeCash(el, { tendered: "30" });
  }

  it.each([
    ["yes", { ownReceipt: true }],
    ["no", {}],
  ] as const)("answered %s, sends the payment so", async (answer, extra) => {
    const { el } = await mountApp(partPaid());
    await toTake(el, answer);

    expect(sent()).toHaveLength(1);
    if (answer === "yes") expect(sent()[0]).toMatchObject(extra);
    else expect(sent()[0]).not.toHaveProperty("ownReceipt");
  });

  it("asks nothing on a bill that has an invoice", async () => {
    const { el } = await mountApp(partPaid({ invoiceNumber: "F-0007" }));
    await toTake(el);

    expect(inDialog(el, "[data-pay-own-receipt]")).toBeNull();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).not.toHaveProperty("ownReceipt");
  });

  it("offers a separate invoice on a bill set for one and sends the choice", async () => {
    const own = paymentOf({ applied: "30.00", tendered: "30.00", hasTicket: true });
    const { el } = await mountApp({
      ...partPaid({ invoiceType: "F1", recipient: acme }),
      takeBillPayment: vi
        .fn()
        .mockResolvedValue(
          takenOf(own, { received: "30.00", outstanding: "90.00", payments: [own] }),
        ),
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("receipt", BAR_PRINTER, [BAR_PRINTER])],
      }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "30");
    const invoiceChoice = inDialog(el, "[data-amount-receipt] wt-segmented-control");
    expect(invoiceChoice).toHaveProperty("label", "Receipt for this amount");
    expect(invoiceChoice).toHaveProperty("value", "part");
    expect(inDialog(el, "[data-amount-receipt]")!.textContent!.trim()).toBe("");
    await answerOwnReceipt(el, "yes");
    await takeCash(el, { tendered: "30" });

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ ownReceipt: true });
    expect(paidScreen(el)?.receiptLine).toBe("Separate invoice sent to Barra");
  });
});

describe("till-app: Refund on a payment that has its own ticket", () => {
  const advanceTender = {
    tenderId: "11111111-1111-4111-8111-111111111111",
    method: "cash",
    last4: null,
    appliedRemaining: "30.00",
    tipRemaining: "0.00",
    pendingRefundId: null,
    manual: false,
  };

  function withAdvance(bill: Partial<PartyBill> = {}) {
    return {
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-cash"] }),
      getPartyBills: vi.fn(async () => [billOf(bill)]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          received: "30.00",
          outstanding: "90.00",
          payments: [paymentOf({ applied: "30.00", hasTicket: true, saleId: "advance-sale" })],
        }),
      ),
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("30.00")),
      getRefundableTenders: vi.fn().mockResolvedValue([advanceTender]),
      readGiveBack: vi.fn(() => new Promise(() => {})),
      refundBillPayment: vi.fn(),
    };
  }

  it("offers Keep alone when only advances hold the excess and no refund is available", async () => {
    const advance = withAdvance({
      total: "55.00",
      outstanding: "0.00",
      overpaid: "5.00",
      hasPayments: true,
    });
    advance.getBillBalance = vi.fn().mockResolvedValue(
      balanceOf({
        total: "55.00",
        received: "60.00",
        outstanding: "-5.00",
        overpaid: "5.00",
        payments: [
          paymentOf({ applied: "30.00", hasTicket: true, saleId: "older-sale" }),
          paymentOf({
            id: "pay-2",
            applied: "30.00",
            hasTicket: true,
            saleId: "advance-sale",
            receivedAt: "2026-09-30T21:00:00.000Z",
          }),
        ],
      }),
    );
    const { el } = await mountApp(advance);
    const order = await openTable(el);
    await expect
      .poll(() => text(order.shadowRoot!.querySelector("[data-overpaid] [data-keep-as-tip]")))
      .toBe("Keep €5.00 as tip");
    expect(order.shadowRoot!.querySelector("[data-overpaid] [role=status]")).toBeNull();
    expect(order.shadowRoot!.querySelector("[data-give-back]")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("opens Give money back on that ticket, no bill refund, and the receipt's Back returns to that bill, not the floor", async () => {
    const { el } = await mountApp(withAdvance());
    await openTable(el);
    const billPath = location.pathname;
    expect(billPath).toMatch(/\/table\/[^/]+\/bill\/[^/]+$/);
    await openDialog(el, "rest");

    await press(el, '[data-payment-refund="pay-1"]');

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    expect(api.getTransactionReceipt).toHaveBeenCalledWith("advance-sale", expect.anything());
    expect(api.getRefundableTenders).toHaveBeenCalledWith("advance-sale", {});
    expect(api.readGiveBack).toHaveBeenCalledWith("advance-sale", {});
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")!.saleId).toBe("advance-sale");
    expect(dialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
    expect(api.refundBillPayment).not.toHaveBeenCalled();
    const ticket = () => el.shadowRoot!.querySelector("till-ticket-view");
    const back = panelBackButton(
      ticket()!.shadowRoot!.querySelector<HTMLElement>("[data-back-to-find-bill]")!,
    );
    expect(
      ticket()!.shadowRoot!.querySelector<HTMLElement & { backLabel: string }>(
        "[data-back-to-find-bill]",
      )!.backLabel,
    ).toBe(t("action.back"));
    back.click();
    await vi.waitFor(() => expect(ticket()).toBeNull());
    await expect.poll(() => location.pathname).toBe(billPath);
    expect(el.shadowRoot!.querySelector("till-find-bill-screen:not([hidden])")).toBeNull();
    expect(tableOrder(el)).not.toBeNull();
  });

  it("opens Give money back on that ticket, and no bill refund, once the table's receipt took it off", async () => {
    const takenOff = withAdvance({ invoiceNumber: "A/45", status: "placed" });
    takenOff.getBillBalance = vi.fn().mockResolvedValue(
      balanceOf({
        received: "30.00",
        outstanding: "90.00",
        payments: [
          paymentOf({
            applied: "30.00",
            hasTicket: true,
            saleId: "advance-sale",
            takenOffBy: { saleId: "table-sale", invoiceNumber: "A/45" },
            left: "30.00",
            tipLeft: "0.00",
            givenBack: "0.00",
          }),
        ],
      }),
    );
    const { el } = await mountApp(takenOff);
    await openTable(el);
    await openDialog(el, "rest");

    await press(el, '[data-payment-refund="pay-1"]');

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    expect(api.getTransactionReceipt).toHaveBeenCalledWith("advance-sale", expect.anything());
    expect(api.getRefundableTenders).toHaveBeenCalledWith("advance-sale", {});
    expect(api.readGiveBack).toHaveBeenCalledWith("advance-sale", {});
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")!.saleId).toBe("advance-sale");
    expect(dialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("opens Give money back on the full invoice the ticket was made into, not on the receipt it replaced", async () => {
    const swapped = withAdvance();
    swapped.getBillBalance = vi.fn().mockResolvedValue(
      balanceOf({
        received: "30.00",
        outstanding: "90.00",
        payments: [
          paymentOf({
            applied: "30.00",
            hasTicket: true,
            saleId: "advance-sale",
            fullInvoiceSaleId: "full-invoice-sale",
            ticket: {
              invoiceNumber: "F/13",
              kind: "full",
              issuedOn: "2026-11-25",
              total: "30.00",
              vatBreakdown: [{ rate: "10.00", base: "27.27", tax: "2.73" }],
            },
          }),
        ],
      }),
    );
    swapped.getTransactionReceipt = vi.fn(async (saleId: string) =>
      saleId === "full-invoice-sale"
        ? { ...invoiceOf("30.00"), invoiceNumber: "F/13", invoiceType: "F1" as const }
        : { ...invoiceOf("30.00"), invoiceNumber: "S/90", invoiceType: "F2" as const },
    );
    const { el } = await mountApp(swapped);
    await openTable(el);
    await openDialog(el, "rest");

    await press(el, '[data-payment-refund="pay-1"]');

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    const giveBack = el.shadowRoot!.querySelector("till-give-back-dialog")!;
    expect([giveBack.saleId, giveBack.invoiceNumber, giveBack.fullInvoice]).toEqual([
      "full-invoice-sale",
      "F/13",
      true,
    ]);
    expect(api.getTransactionReceipt).not.toHaveBeenCalledWith("advance-sale", expect.anything());
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("opens Give money back on the full invoice of an advance on a full-invoice bill", async () => {
    const invoiced = withAdvance({ invoiceType: "F1", recipient: acme });
    invoiced.getTransactionReceipt = vi
      .fn()
      .mockResolvedValue({ ...invoiceOf("30.00"), invoiceNumber: "F/14", invoiceType: "F1" });
    const { el } = await mountApp(invoiced);
    await openTable(el);
    await openDialog(el, "rest");

    await press(el, '[data-payment-refund="pay-1"]');

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-give-back-dialog")).not.toBeNull(),
    );
    const giveBack = el.shadowRoot!.querySelector("till-give-back-dialog")!;
    expect([giveBack.saleId, giveBack.invoiceNumber, giveBack.fullInvoice]).toEqual([
      "advance-sale",
      "F/14",
      true,
    ]);
    expect(api.refundBillPayment).not.toHaveBeenCalled();
  });

  it("keeps the bill refund once the table's invoice exists", async () => {
    const { el } = await mountApp(withAdvance({ invoiceNumber: "F-0007", status: "placed" }));
    await openTable(el);
    await openDialog(el, "rest");

    await press(el, '[data-payment-refund="pay-1"]');

    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).not.toBeNull();
    expect(api.getTransactionReceipt).not.toHaveBeenCalledWith("advance-sale", expect.anything());
  });
});

describe("till-app: the Cash screen's read of the cash chosen", () => {
  const cardFigure: AllocationPreview = {
    kind: "allocated",
    applied: "120.00",
    tip: "0.00",
    change: null,
    charged: "120.00",
  };
  const cashAsks = (preview: { mock: { calls: unknown[][] } }) =>
    preview.mock.calls
      .map(([, ask]) => ask as BillPaymentAsk)
      .filter((ask) => ask.method === "cash")
      .map((ask) => ask.tendered);
  const shownChange = (el: TillApp) => text(inDialog(el, "[data-cash-change] strong"));
  const bottom = (el: TillApp) => inDialog(el, "[data-cash-pay] wt-form-actions")!.error;

  async function openCash(el: TillApp) {
    await openTable(el);
    await openDialog(el, "rest");
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await press(el, "[data-quiet-pay-cash]");
  }

  async function tap(el: TillApp, label: string) {
    const tile = [
      ...dialog(el)!.shadowRoot!.querySelectorAll<HTMLElement & { label: string }>(
        "[data-cash-tile]",
      ),
    ].find((each) => each.label === label)!;
    tile.click();
    await flush(el);
  }

  it("reads the same cash again when Exact is tapped after its read was lost", async () => {
    let lost = false;
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      if (ask.method !== "cash") return cardFigure;
      if (!lost) {
        lost = true;
        throw new TypeError("Failed to fetch");
      }
      return cash("120.00", "0.00");
    });
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);

    await tap(el, t("bill_pay.cash_exact"));
    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["120.00"]);
    await flush(el);
    await tap(el, t("bill_pay.cash_exact"));

    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["120.00", "120.00"]);
    await expect.poll(() => shownChange(el)).toBe(money("0.00"));
    expect(paymentStart(el)!.disabled).toBe(false);
  });

  it("does not read the same cash again while its read is still out", async () => {
    const out = deferred<AllocationPreview>();
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) =>
      ask.method === "cash" ? out.promise : cardFigure,
    );
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);

    await tap(el, t("bill_pay.cash_exact"));
    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["120.00"]);
    await tap(el, t("bill_pay.cash_exact"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(cashAsks(previewBillPayment)).toEqual(["120.00"]);
    expect(paymentStart(el)!.disabled).toBe(true);
    out.resolve(cash("120.00", "0.00"));
    await expect.poll(() => paymentStart(el)!.disabled).toBe(false);
  });

  it("after a refused read, Continue asks the box itself and opens the confirmation", async () => {
    let refused = false;
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      if (ask.method !== "cash") return cardFigure;
      if (!refused) {
        refused = true;
        throw { code: "server.internal", status: 500 };
      }
      return cash("120.00", "10.00");
    });
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);

    await tap(el, "€130");
    await expect.poll(() => bottom(el)).toBe(codeMessage("server.internal"));
    expect(shownChange(el)).toBe("–");
    expect(paymentStart(el)!.disabled).toBe(false);
    expect(text(paymentStart(el))).toBe(t("bill_pay.continue"));

    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    expect(cashAsks(previewBillPayment)).toEqual(["130.00", "130.00"]);
    expect(text(inDialog(el, "[data-pay-change] dd"))).toBe(money("10.00"));
  });

  it("reads the cash again when the press's check finds it short after the bill grew, and holds the button", async () => {
    let grown = false;
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      if (ask.method !== "cash") return grown ? { ...cardFigure, applied: "140.00" } : cardFigure;
      if (grown) throw { code: "management.request_invalid", field: "tendered" };
      return cash("120.00", "10.00");
    });
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);
    await tap(el, "€130");
    await expect.poll(() => shownChange(el)).toBe(money("10.00"));
    expect(paymentStart(el)!.disabled).toBe(false);

    grown = true;
    await press(el, "[data-pay-continue]");
    await flush(el);

    expect(cashAsks(previewBillPayment)).toEqual(["130.00", "130.00", "130.00"]);
    await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("140.00"));
    expect(shownChange(el)).toBe("–");
    expect(paymentStart(el)!.disabled).toBe(true);
    expect(cashError(el)).toBe(t("bill_pay.tendered_short"));
    expect(bottom(el)).toBe("");
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
  });

  async function keys(el: TillApp, pressed: string[]) {
    const pad = inDialog(el, "till-numeric-pad")!.shadowRoot!;
    for (const key of pressed) {
      pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
      await el.updateComplete;
    }
  }

  async function back(el: TillApp) {
    inDialog(el, "[data-cash-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await el.updateComplete;
  }

  it("keeps the read of a typed amount when its tile is then tapped for the same cash", async () => {
    const out = deferred<AllocationPreview>();
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) =>
      ask.method === "cash" ? out.promise : cardFigure,
    );
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);
    await keys(el, ["1", "2", "0", ".", "0", "0"]);
    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["120.00"]);

    await tap(el, t("bill_pay.cash_exact"));
    out.resolve(cash("120.00", "0.00"));

    await expect.poll(() => shownChange(el)).toBe(money("0.00"));
    expect(paymentStart(el)!.disabled).toBe(false);
  });

  it("forgets the cash read still out when Cash is discarded, and Cash then opens clean", async () => {
    const out = deferred<AllocationPreview>();
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) =>
      ask.method === "cash" ? out.promise : cardFigure,
    );
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);
    await tap(el, "€130");
    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["130.00"]);

    await back(el);
    await expect.poll(() => inDialog(el, "[data-cash-pay]")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false).toBe(false);
    out.reject({ code: "server.internal", status: 500 });
    await flush(el);

    expect(dialog(el)!.refusal).toBeNull();
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await press(el, "[data-quiet-pay-cash]");
    expect(bottom(el)).toBe("");
    expect(shownChange(el)).toBe("–");
  });

  it("drops a refusal of the cash chosen before, once other cash is typed", async () => {
    const first = deferred<AllocationPreview>();
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) => {
      if (ask.method !== "cash") return cardFigure;
      return ask.tendered === "125.00" ? first.promise : cash("120.00", "80.00");
    });
    const { el } = await mountApp({ previewBillPayment });
    await openCash(el);
    await tap(el, "€125");
    await expect.poll(() => cashAsks(previewBillPayment)).toEqual(["125.00"]);
    const balanceReads = vi.mocked(api.getBillBalance).mock.calls.length;

    const pad = inDialog(el, "till-numeric-pad")!.shadowRoot!;
    for (const key of ["2", "0", "0"]) {
      pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
      await el.updateComplete;
    }
    first.reject({ code: "server.internal", status: 500 });
    await flush(el);

    expect(dialog(el)!.refusal).toBeNull();
    expect(bottom(el)).toBe("");
    expect(vi.mocked(api.getBillBalance).mock.calls.length).toBe(balanceReads);
    await expect.poll(() => shownChange(el)).toBe(money("80.00"));
    expect(bottom(el)).toBe("");
    expect(cashAsks(previewBillPayment)).toEqual(["125.00", "200"]);
  });
});

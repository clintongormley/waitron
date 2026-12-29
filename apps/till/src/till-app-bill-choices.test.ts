import { changeView } from "../test/customer-change-screen.js";
import { pressBack, pressForward } from "../test/window-back.js";
import { attempt, made } from "../test/full-invoice-app.js";
import {
  fill as fillCustomer,
  SPANISH_CUSTOMER,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { openPayInvoice, payInvoiceLine } from "../test/invoice-choice-requests-app.js";
import { appRefusal, appText } from "../test/order-refusal.js";
import { waitForTableExit } from "../test/open-test-table.js";
import {
  INVOICE_SCREEN,
  invoiceBack,
  invoiceDeliveryShown,
  invoiceMessage,
  invoiceScreen,
  type InvoiceScreen,
} from "../test/invoice-screen.js";
import { deferred } from "../test/clock-app.js";
import type { WtShareList } from "@waitron/ui";
import {
  chooseInvoiceFromTableMenu,
  openTableMenu,
} from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import {
  cashError,
  discardUnsavedLeave,
  heldTable,
  billOf,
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
  drafts,
  stubApi,
  flush,
  emit,
  text,
  money,
  lock,
  shell,
  tableOrder,
  dialog,
  closeBillPay,
  inDialog,
  choosePayWay,
  choosePayMethod,
  shownBalance,
  paidScreen,
  balanceShows,
  openTable,
  openDialog,
  skipGuestBill,
  showBillFooter,
  type,
  press,
  answerOwnReceipt,
  reviewAmount,
  equipmentItem,
  roleOf,
  splitAmong,
  pressPayDish,
  typeCash,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, pageAt, resetPage } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { clockTime, invalidFieldsMessage, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApi } from "./api/client.js";
import type { PartyBill } from "./api/floor-api.js";
import type { InvoiceDeliveryOptions } from "./api/invoice-delivery-api.js";
import type {
  AllocationPreview,
  BillBalance,
  BillPaymentAsk,
  BillPaymentResult,
} from "./api/payments-api.js";
import type { ItemPaymentRequest } from "./api/item-payment-types.js";
import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import {
  api,
  mountApp,
  sent,
  cashShareOfWholeCard,
  itemsPreview,
} from "../test/bill-payment-app-fixture.js";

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

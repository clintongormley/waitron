import { navigationGuardFor, type WtDialog } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  balanceOf,
  billOf,
  cash,
  choosePayMethod,
  choosePayWay,
  completedBillRefund,
  deviceSheetOpen,
  dialog,
  emit,
  equipmentWith,
  flush,
  inDialog,
  invoiceOf,
  lock,
  openDeviceSheet,
  openDialog,
  openTable,
  orderTakingTill,
  paymentOf,
  press,
  resetBillPayDrafts,
  SECOND_READER,
  shell,
  showBillFooter,
  splitAmong,
  stubApi,
  tableOrder,
  takeBillPaymentFromDialog,
  takenOf,
  type,
} from "../test/bill-pay-app.js";
import {
  openDialogs,
  pageEntry,
  pressBack,
  pressForward,
  pushedPaths,
  settledAt,
  trackHistory,
  whileUndoingBack,
  type Entry,
} from "../test/window-back.js";
import {
  fill,
  openCounterPay,
  openPayInvoice,
  payInvoiceLine,
  retrievedCounterOrder,
} from "../test/invoice-choice-requests-app.js";
import type { BillPaymentResult } from "./api/payments-api.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

type Pay = { el: TillApp; pay: Entry };
const guard = () => navigationGuardFor(window)!;
const chooser = (el: TillApp) => el.shadowRoot!.querySelector("till-reprint-language-dialog");
const receipt = (el: TillApp) => el.shadowRoot!.querySelector("till-settlement-document-dialog");
const unsaved = (el: TillApp) => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
const at = (pay: Pay["pay"], phase: string) => pay.pathname.replace(/pay$/, phase);
const orderOf = (pay: Pay["pay"]) => pay.pathname.replace(/\/payment\/pay$/, "");

const wholeCard = {
  kind: "allocated",
  applied: "120.00",
  tip: "0.00",
  change: null,
  charged: "120.00",
};
const settledByCard = takenOf(
  { method: "card", entry: "reader", applied: "120.00", tendered: null, change: null },
  { received: "120.00", outstanding: "0.00", status: "settled" },
  { ...invoiceOf("120.00"), invoiceType: "F2" },
);

/** A table opened on a phone, or on a till at `width`. */
async function openedTable(overrides: Record<string, unknown>, width = 390, height = 844) {
  await pageAt(width, height);
  onTestFinished(resetPage);
  const api = stubApi(overrides);
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: width < 600 });
  return { el, order: await openTable(el) };
}

/** A table's Pay on a phone, or on a till at `width`, for a venue offering two receipt languages,
 * a card reader, cash and Close without paying: `pay` is Pay's own entry. */
async function tablePay(overrides: Record<string, unknown> = {}, width = 390, height = 844) {
  const { el, order } = await openedTable(
    {
      getTill: vi.fn().mockResolvedValue({
        ...orderTakingTill,
        fullInvoices: true,
        receiptLanguages: ["es-ES", "ca-ES"],
        formFactor: "pos",
        capabilities: [
          ...orderTakingTill.capabilities,
          "integrated-card-payment",
          "hand-keyed-card-payment",
          "close-deferred",
        ],
        cardProvider: "sumup_cloud",
        activeReaders: [{ id: "r2", name: "Lector 2", provider: "sumup_cloud" }],
        defaultReaderId: "r2",
      }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
      getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(SECOND_READER)),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 8 })]),
      setOrderReceiptLanguage: vi.fn().mockResolvedValue({ revision: 9 }),
      previewBillPayment: vi.fn().mockResolvedValue(wholeCard),
      takeBillPayment: vi.fn().mockResolvedValue(settledByCard),
      ...overrides,
    },
    width,
    height,
  );
  if (width < 600) await showBillFooter(order);
  await openDialog(el, "rest");
  await expect.poll(() => dialog(el)).not.toBeNull();
  return settledOnPay(el);
}

/** The Counter's Pay window for a venue offering two receipt languages. */
async function counterPay(): Promise<Pay> {
  const { el } = await retrievedCounterOrder(null, {
    getTill: vi.fn().mockResolvedValue({
      ...orderTakingTill,
      fullInvoices: true,
      receiptLanguages: ["es-ES", "ca-ES"],
    }),
    previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
    setOrderReceiptLanguage: vi.fn().mockResolvedValue({ revision: 4 }),
  });
  await openCounterPay(el);
  return settledOnPay(el);
}

async function settledOnPay(el: TillApp): Promise<Pay> {
  return { el, pay: await pageEntry(/\/payment\/pay$/) };
}

/** Presses Change on Pay's receipt language and waits for its window. */
async function openReceiptLanguage(el: TillApp): Promise<void> {
  const change = () =>
    payInvoiceLine(el)?.shadowRoot!.querySelector<HTMLElement>("[data-change-receipt-language]");
  await vi.waitFor(() => expect(change()).not.toBeNull());
  await userEvent.click(change()!);
  await expect.poll(() => chooser(el)).not.toBeNull();
  await flush(el, 6);
}

/** Opens a stand-in window over whatever is open. */
function standIn(): WtDialog {
  const over: WtDialog = document.createElement("wt-dialog");
  document.body.append(over);
  onTestFinished(() => over.remove());
  over.open = true;
  return over;
}

/** The table's Pay with a card payment taken and its answer held until `answer`. */
async function cardOut() {
  let answer!: (result: BillPaymentResult) => void;
  const takeBillPayment = vi.fn(
    () => new Promise<BillPaymentResult>((resolve) => (answer = resolve)),
  );
  const { el, pay } = await tablePay({ takeBillPayment });
  await choosePayMethod(el, "card");
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => takeBillPayment.mock.calls.length).toBe(1);
  return { el, pay, answer: () => answer(settledByCard) };
}

describe("till-app: a window over Pay", () => {
  it.each([
    ["the receipt language over a table's Pay on a phone", () => tablePay(), openReceiptLanguage],
    ["the receipt language on a wide till", () => tablePay({}, 1280, 800), openReceiptLanguage],
    ["the device sheet in Pay", () => tablePay(), openDeviceSheet],
    ["the receipt language over the Counter's Pay", counterPay, openReceiptLanguage],
  ] as const)(
    "%s takes one step; Back closes it and keeps Pay at its address, and the next Back leaves Pay",
    async (_, start, open) => {
      const { el, pay } = await start();
      const { push } = trackHistory();

      await open(el);
      await settledAt(pay.index + 1, `${pay.pathname}/window/1`);
      expect(pushedPaths(push)).toEqual([`${pay.pathname}/window/1`]);

      await pressBack(el);
      await expect.poll(() => [chooser(el), deviceSheetOpen(el)]).toEqual([null, false]);
      await settledAt(pay.index, pay.pathname);
      expect(dialog(el)).not.toBeNull();
      expect(pushedPaths(push)).toHaveLength(1);

      await pressBack(el);
      await expect.poll(() => dialog(el)).toBeNull();
      await settledAt(pay.index - 1, orderOf(pay));
      expect(openDialogs()).toEqual([]);
    },
  );

  it.each(["Cancel", "Escape"])(
    "closed by %s: one step added, one step back, and no other history call",
    async (close) => {
      const { el, pay } = await tablePay();
      const { push, replace, go } = trackHistory();

      await openReceiptLanguage(el);
      await settledAt(pay.index + 1, `${pay.pathname}/window/1`);
      if (close === "Cancel")
        await userEvent.click(
          chooser(el)!.shadowRoot!.querySelector<HTMLElement>("[data-reprint-cancel]")!,
        );
      else await userEvent.keyboard("{Escape}");

      await expect.poll(() => chooser(el)).toBeNull();
      await settledAt(pay.index, pay.pathname);
      expect(dialog(el)).not.toBeNull();
      expect(pushedPaths(push)).toEqual([`${pay.pathname}/window/1`]);
      expect(go.mock.calls).toEqual([[-1]]);
      expect(replace).not.toHaveBeenCalled();
    },
  );

  it.each(["browser", "screen"])(
    "%s Back from Tip restores the card tip and focuses Tip",
    async (back) => {
      const bill = balanceOf({ tips: "5.00", tipAvailable: "5.00", tipToUse: "5.00" });
      const { el, pay } = await tablePay({ getBillBalance: async () => bill });
      await type(el, "cardTip", "1.25");
      const button = "[data-quiet-pay-use-tip]";
      await press(el, button);
      await settledAt(pay.index + 1, at(pay, "use-tip"));
      expect(inDialog(el, "wt-price-input")).toHaveProperty("value", "5.00");
      if (back === "browser") await pressBack(el);
      else inDialog(el, "wt-top-bar")!.dispatchEvent(new CustomEvent("wt-back"));
      await settledAt(pay.index, pay.pathname);
      expect(inDialog(el, '[name="cardTip"]')).toHaveProperty("value", "1.25");
      await expect.poll(() => dialog(el)!.shadowRoot!.activeElement).toBe(inDialog(el, button));
    },
  );

  it("Split, a guest's share and Cash take no window step; a window over a share takes its step there, and the next Back returns to Split", async () => {
    const { el, pay } = await tablePay();
    const { push } = trackHistory();
    await splitAmong(el, 3);
    await press(el, "[data-quiet-pay-cash]");
    await settledAt(pay.index + 3, at(pay, "cash"));
    expect(pushedPaths(push)).toEqual([at(pay, "split"), at(pay, "share"), at(pay, "cash")]);
    await pressBack(el);
    await settledAt(pay.index + 2, at(pay, "share"));

    await openDeviceSheet(el);
    await settledAt(pay.index + 3, `${at(pay, "share")}/window/1`);
    await pressBack(el);
    await expect.poll(() => deviceSheetOpen(el)).toBe(false);
    await settledAt(pay.index + 2, at(pay, "share"));

    await pressBack(el);
    await settledAt(pay.index + 1, at(pay, "split"));
    expect(dialog(el)).not.toBeNull();
  });

  it("Back asks only the window's question: Keep keeps it, Discard closes it, and Pay's amount and question are as before", async () => {
    const { el, pay } = await tablePay();
    await choosePayWay(el, "contribution");
    await type(el, "amount", "27.50");
    await press(el, "[data-amount-continue]");
    await settledAt(pay.index + 2, at(pay, "amount-review"));
    const form = await openPayInvoice(el);
    await settledAt(pay.index + 3, `${at(pay, "amount-review")}/window/1`);
    await fill(form, { legalName: "Example Guest" });
    const legalName = () =>
      form.shadowRoot!.querySelector("[name=legalName]")!.shadowRoot!.querySelector("input")!.value;

    history.back();
    await expect.poll(() => unsaved(el).open).toBe(true);
    unsaved(el).shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => unsaved(el).open).toBe(false);
    await settledAt(pay.index + 3, `${at(pay, "amount-review")}/window/1`);
    expect(form.isConnected).toBe(true);
    expect(legalName()).toBe("Example Guest");

    history.back();
    await expect.poll(() => unsaved(el).open).toBe(true);
    unsaved(el).shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => form.isConnected).toBe(false);
    await settledAt(pay.index + 2, at(pay, "amount-review"));
    expect(unsaved(el).open).toBe(false);

    await pressBack(el);
    await settledAt(pay.index + 1, at(pay, "amount"));
    expect(unsaved(el).open).toBe(false);
    expect(inDialog(el, '[name="amount"]')).toHaveProperty("value", "27.50");
    history.back();
    await expect.poll(() => unsaved(el).open).toBe(true);
    expect(dialog(el)).not.toBeNull();
  });

  it.each([false, true])(
    "a payment answer, with a window open over Pay %s: the receipt replaces Pay's own entry",
    async (over) => {
      const { el, pay, answer } = await cardOut();
      const { push } = trackHistory();
      const window = over ? standIn() : undefined;
      if (window) await settledAt(pay.index + 1, `${pay.pathname}/window/1`);

      answer();

      await expect.poll(() => receipt(el)).not.toBeNull();
      await settledAt(pay.index, at(pay, "receipt"));
      if (window) window.open = false;
      await flush(el, 6);
      await settledAt(pay.index, at(pay, "receipt"));
      expect(pushedPaths(push)).toEqual(over ? [`${pay.pathname}/window/1`] : []);
    },
  );

  it("a payment answer while the browser undoes a Back over a window: the receipt replaces Pay's own entry once that Back is decided", async () => {
    const { el, pay, answer } = await cardOut();
    const window = standIn();
    await settledAt(pay.index + 1, `${pay.pathname}/window/1`);

    const moves = await whileUndoingBack(async () => {
      answer();
      await expect.poll(() => receipt(el)).not.toBeNull();
    });

    await settledAt(pay.index, at(pay, "receipt"));
    expect(window.open).toBe(false);
    expect(moves.mock.calls).toEqual([[1], [-1]]);
  });

  it("taken off the page and put back with a window open over the Counter's Pay, it keeps the window and its step, and Back closes it and keeps Pay at its own entry", async () => {
    const { el, pay } = await counterPay();
    await openReceiptLanguage(el);
    await settledAt(pay.index + 1, `${pay.pathname}/window/1`);
    const windowEntry = navigation.currentEntry!.index;

    const parent = el.parentElement!;
    el.remove();
    parent.append(el);
    await flush(el, 6);

    await settledAt(guard().position.index, `${pay.pathname}/window/1`);
    expect(navigation.currentEntry!.index).toBe(windowEntry);
    expect(chooser(el)).not.toBeNull();
    expect(openDialogs()).toHaveLength(2);

    await pressBack(el);
    await expect.poll(() => chooser(el)).toBeNull();
    await settledAt(guard().position.index, pay.pathname);
    expect(navigation.currentEntry!.index).toBe(windowEntry - 1);
    expect(dialog(el)).not.toBeNull();
    expect(openDialogs()).toHaveLength(1);

    await pressBack(el);
    await expect.poll(() => dialog(el)).toBeNull();
    await settledAt(guard().position.index, orderOf(pay));
  });
});

describe("till-app: Pay's own windows and windows beneath Pay take no step", () => {
  it("Pay opened over a window on the order pushes only Pay's step, and its Back returns to that window's step", async () => {
    const { el, order } = await openedTable({
      getTill: vi.fn().mockResolvedValue(orderTakingTill),
    });
    const orderPath = location.pathname;
    emit(shell(el), "open-problem-report", { opener: shell(el) });
    await settledAt(guard().position.index + 1, `${orderPath}/window/1`);
    const windowStep = guard().position.index;
    const { push } = trackHistory();

    emit(order, "bill-pay", { way: "whole", lines: [] });
    await expect.poll(() => dialog(el)).not.toBeNull();
    await settledAt(windowStep + 1, `${orderPath}/payment/pay`);
    expect(pushedPaths(push)).toEqual([`${orderPath}/payment/pay`]);

    await pressBack(el);
    await expect.poll(() => dialog(el)).toBeNull();
    await settledAt(windowStep, `${orderPath}/window/1`);
    expect(openDialogs()).toHaveLength(1);
    expect(tableOrder(el)).toBe(order);
  });

  it("Refund from View payments reads its own address, with no window step", async () => {
    const { getBillBalance } = completedBillRefund({ received: "55.00", outstanding: "65.00" });
    const balance = await getBillBalance("wo-4");
    const { el, order } = await openedTable({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ hasPayments: true })]),
      getBillBalance: vi.fn().mockResolvedValue({
        ...balance,
        payments: [...balance.payments, paymentOf({ id: "pay-2", applied: "5.00" })],
      }),
    });
    await showBillFooter(order);
    const orderPath = location.pathname;
    const { push } = trackHistory();
    await userEvent.click(order.shadowRoot!.querySelector("[data-view-payments]")!);
    const refund = '[data-payment-refund="pay-2"]';
    await expect.poll(() => inDialog(el, refund)).not.toBeNull();
    await userEvent.click(inDialog(el, refund)!);
    await expect.poll(() => el.shadowRoot!.querySelector("till-bill-refund-dialog")).not.toBeNull();
    await flush(el, 6);

    await expect.poll(() => location.pathname).toBe(`${orderPath}/payment/refund`);
    await expect.poll(() => guard().hasPendingNavigation).toBe(false);
    await flush(el, 6);
    expect(location.pathname).toBe(`${orderPath}/payment/refund`);
    expect(pushedPaths(push)).toEqual([
      `${orderPath}/payment/payments`,
      `${orderPath}/payment/refund`,
    ]);
  });

  it("Close without paying closes Pay before its window opens, so that window's step is the order's, and the receipt and Back are as before", async () => {
    const { el, pay } = await tablePay({
      closeDeferred: vi.fn().mockResolvedValue({
        submissionId: "s",
        workingOrderId: "wo-4",
        saleId: "sale-1",
        invoiceNumber: "F-0007",
        classification: "deferred_payment",
        closedAt: "2026-11-12T20:30:00.000Z",
        businessDay: "2026-11-12",
        total: "120.00",
        currency: "EUR",
        party: { state: "open", blockers: ["other_bills"] },
      }),
      getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("120.00")),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    });
    const { push, replace } = trackHistory();
    await press(el, "[data-pay-deferred]");
    await settledAt(pay.index + 1, `${orderOf(pay)}/window/1`);
    expect(dialog(el)).toBeNull();
    expect(pushedPaths(push)).toEqual([`${orderOf(pay)}/window/1`]);
    expect(pushedPaths(replace)).toEqual([orderOf(pay)]);

    el.shadowRoot!.querySelector("till-deferred-close-dialog")!
      .shadowRoot!.querySelector<HTMLElement>("[data-deferred-close-confirm]")!
      .click();
    await expect.poll(() => receipt(el)).not.toBeNull();
    await settledAt(pay.index + 1, `${orderOf(pay)}/window/1`);
    await pressBack(el);
    await expect.poll(() => receipt(el)).toBeNull();
    await settledAt(pay.index, orderOf(pay));
    expect(openDialogs()).toEqual([]);
  });
});

describe("till-app: arriving on a window's step over Pay", () => {
  it.each([
    ["Pay there as a copy: Split takes its own step, and Back from the copy leaves Pay", false],
    ["the receipt there, after the bill was paid, and does not reopen Pay", true],
  ])("Forward onto a closed window's step keeps %s", async (_, paid) => {
    const { el, pay } = await tablePay();
    await (paid ? openDeviceSheet(el) : openReceiptLanguage(el));
    await settledAt(pay.index + 1, `${pay.pathname}/window/1`);
    await pressBack(el);
    await settledAt(pay.index, pay.pathname);
    if (paid) {
      await choosePayMethod(el, "card");
      await takeBillPaymentFromDialog(el);
    }
    const shown = paid ? at(pay, "receipt") : pay.pathname;
    await settledAt(pay.index, shown);
    const { push, replace, go } = trackHistory();

    await pressForward(el);
    await settledAt(pay.index + 1, shown);
    expect([dialog(el) === null, receipt(el) === null]).toEqual([paid, !paid]);
    expect(go).not.toHaveBeenCalled();
    expect(pushedPaths(replace)).toEqual([shown]);

    if (!paid) {
      await choosePayWay(el, "share");
      await settledAt(pay.index + 2, at(pay, "split"));
      expect(pushedPaths(push)).toEqual([at(pay, "split")]);
      await pressBack(el);
      await settledAt(pay.index + 1, pay.pathname);
      expect(dialog(el)).not.toBeNull();
    }
    await pressBack(el);
    await expect.poll(() => [dialog(el), receipt(el)]).toEqual([null, null]);
    await settledAt(pay.index - 1, orderOf(pay));
  });

  it.each([
    ["Pay", false],
    ["the receipt, paid after", true],
  ])(
    "a question inside invoice details takes the next step and Back closes only it; Forward over both closed steps keeps %s, and Back from there leaves it",
    async (_, paid) => {
      const { el, pay } = await tablePay();
      const form = await openPayInvoice(el);
      await settledAt(pay.index + 1, `${pay.pathname}/window/1`);
      await fill(form, { legalName: "Example Guest" });
      form
        .shadowRoot!.querySelector("wt-top-bar")!
        .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
      await expect.poll(() => unsaved(el).open).toBe(true);
      await settledAt(pay.index + 2, `${pay.pathname}/window/2`);

      await pressBack(el);
      await expect.poll(() => unsaved(el).open).toBe(false);
      await settledAt(pay.index + 1, `${pay.pathname}/window/1`);
      expect(form.isConnected).toBe(true);
      history.back();
      await expect.poll(() => unsaved(el).open).toBe(true);
      await userEvent.click(unsaved(el).shadowRoot!.querySelector("[data-choice=discard]")!);
      await expect.poll(() => form.isConnected).toBe(false);
      await settledAt(pay.index, pay.pathname);
      if (paid) {
        await choosePayMethod(el, "card");
        await takeBillPaymentFromDialog(el);
      }
      const shown = paid ? at(pay, "receipt") : pay.pathname;
      const open = () => (paid ? receipt(el) : dialog(el));
      await settledAt(pay.index, shown);

      for (const step of [1, 2]) {
        await pressForward(el);
        await settledAt(pay.index + step, shown);
        expect(open()).not.toBeNull();
      }
      await pressBack(el);
      await expect.poll(open).toBeNull();
      await settledAt(pay.index - 1, orderOf(pay));
    },
  );

  it("a Back that reaches Pay's entry from a window's step, other than by removing it, keeps Pay", async () => {
    const { el, pay } = await tablePay();
    await openReceiptLanguage(el);
    await settledAt(pay.index + 1, `${pay.pathname}/window/1`);

    const { go } = trackHistory();
    // Held so this Back comes before the till removes the step; a Vitest poll would run held timers.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    chooser(el)!.shadowRoot!.querySelector<HTMLElement>("[data-reprint-cancel]")!.click();
    for (let at = 0; chooser(el) && at < 60; at += 1) await new Promise(requestAnimationFrame);
    expect(chooser(el)).toBeNull();
    const popped = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
    history.back();
    await popped;
    await vi.advanceTimersByTimeAsync(0);
    expect(go).not.toHaveBeenCalled();
    vi.useRealTimers();

    await expect.poll(() => chooser(el)).toBeNull();
    await settledAt(pay.index, pay.pathname);
    await flush(el, 6);
    expect(dialog(el)).not.toBeNull();
    expect(location.pathname).toBe(pay.pathname);
  });

  it("a reload at a window's step over Pay shows the order, as a reload at Pay's own address does", async () => {
    const orderPath = "/app/tabs/floor/table/t4/bill/wo-4";
    history.replaceState(null, "", `${orderPath}/payment/pay/window/1`);
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { push, replace } = trackHistory();
    const { el } = await mountWidget<TillApp>("till-app", { api: stubApi(), smallScreen: true });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await expect.poll(() => el.shadowRoot!.querySelector("till-table-order-screen")).not.toBeNull();

    await settledAt(guard().position.index, orderPath);
    expect(dialog(el)).toBeNull();
    expect(pushedPaths(push)).toEqual([]);
    expect(pushedPaths(replace)).toEqual([`${orderPath}/payment/pay/window/1`, orderPath]);
  });
});

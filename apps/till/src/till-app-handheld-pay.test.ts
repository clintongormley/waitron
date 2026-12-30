import { ServerRouter } from "./api/server-router.js";
import { pressBack, openDialogs } from "../test/window-back.js";
import { appRefusal } from "../test/order-refusal.js";
import { moneyPlus } from "./state/bill-payment.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatEquipmentCode } from "@waitron/shared";
import type { WtTopBar } from "@waitron/ui";
import { navigationGuardFor } from "@waitron/ui";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { deferred } from "../test/clock-app.js";
import { segmentedButton } from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type {
  AllocationPreview,
  BillPaymentAsk,
  BillPaymentRequest,
  BillPaymentResult,
  BillPaymentView,
  BillRefundView,
  TillSaleResult,
} from "./api/payments-api.js";
import { READER_ID } from "../test/equipment-nfc.js";
import { billOptions, billRow, listPage } from "../test/find-bill-fixtures.js";
import { cameraShowing } from "@waitron/ui/test/qr-camera.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import type { BillRow } from "./api/find-bill-types.js";
import { SUBMIT_RETRY_PAUSE_MS } from "./state/draft-sync.js";
import {
  cashError,
  balanceOf,
  BAR_PRINTER,
  billOf,
  cash,
  dialog,
  closeBillPay,
  completedBillRefund,
  discardUnsavedLeave,
  drafts,
  floor,
  emit,
  equipmentWith,
  SECOND_READER,
  lock,
  heldTable,
  money,
  paymentOf,
  roleOf,
  shell,
  tableOrder,
  flush,
  inDialog,
  paymentStart,
  deviceSheet,
  choosePayMethod,
  choosePayWay,
  invoiceOf as saleOf,
  line,
  answerOwnReceipt,
  openTable,
  press,
  takeBillPaymentFromDialog,
  readyBillCharge,
  reviewAmount,
  takenOf,
  text,
  type,
  skipGuestShare,
  splitAmong,
  paidScreen,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import {
  openPartyMenu,
  openTableMenu,
} from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { resized, shownView } from "./screens/till-table-order-screen.test-helpers.js";
import {
  paidSentence,
  invoiceOf,
  wholeCard,
  phoneCapabilities,
  onPhone,
  openPhoneTable,
  nextGuestLabel,
  inOrder,
  pressPaySheet,
  THIRD_READER,
  documentChoice,
  rowSummary,
  payScanner,
  openPayQr,
  checkQrReturnToPay,
  onFloorWithCounter,
  api,
  mountApp,
  sent,
} from "../test/handheld-pay-app.js";
import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import { spanishGuestName, spanishBeer } from "../test/i18n/till-app-text.js";

describe("till-app: paying a table from a handheld", () => {
  it("browser Back leaves Pay on the same table bill", async () => {
    const { el } = await mountApp(onPhone());
    const order = await openPhoneTable(el);
    const orderPath = location.pathname;
    const push = vi.spyOn(history, "pushState");
    try {
      await pressPaySheet(el, order);

      expect(dialog(el)).not.toBeNull();
      expect(location.pathname).toBe(`${orderPath}/payment/pay`);
      expect(push).toHaveBeenCalledTimes(1);

      history.back();

      await expect.poll(() => location.pathname).toBe(orderPath);
      await expect.poll(() => dialog(el)).toBeNull();
      expect(tableOrder(el).orderId).toBe("wo-4");
      expect(push).toHaveBeenCalledTimes(1);
    } finally {
      push.mockRestore();
    }
  });

  it("browser Back keeps table Pay open while its reader answers", async () => {
    let answer!: (result: BillPaymentResult) => void;
    const tender = new Promise<BillPaymentResult>((resolve) => (answer = resolve));
    const takeBillPayment = vi.fn(() => tender);
    const { el } = await mountApp(onPhone({ takeBillPayment }));
    await pressPaySheet(el, await openPhoneTable(el));
    const payPath = location.pathname;
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(1);

    const go = vi.spyOn(history, "go");
    try {
      history.back();
      await expect.poll(() => go.mock.calls).toEqual([[1]]);
      await expect.poll(() => location.pathname).toBe(payPath);
      expect(dialog(el)?.busy).toBe(true);
    } finally {
      go.mockRestore();
      answer({ ...takenOf({}, {}), outcome: "declined" });
      await flush(el);
    }
    await expect.poll(() => dialog(el)?.busy).toBe(false);
  });

  it("Pay's own Back returns through browser history to the bill", async () => {
    const { el } = await mountApp(onPhone());
    const order = await openPhoneTable(el);
    const orderPath = location.pathname;
    await pressPaySheet(el, order);

    const go = vi.spyOn(history, "go");
    try {
      const topBar = inDialog(el, "[data-quiet-pay] wt-top-bar")!;
      emit(topBar, "wt-back");

      await expect.poll(() => dialog(el)).toBeNull();
      await expect.poll(() => location.pathname).toBe(orderPath);
      expect(go).toHaveBeenCalledExactlyOnceWith(-1);
      expect(tableOrder(el).orderId).toBe("wo-4");
    } finally {
      go.mockRestore();
    }
  });

  it("browser Forward past a closed Pay step returns to the bill", async () => {
    const { el } = await mountApp(onPhone());
    const order = await openPhoneTable(el);
    const billPath = location.pathname;
    await pressPaySheet(el, order);
    history.back();
    await expect.poll(() => dialog(el)).toBeNull();

    const replace = vi.spyOn(history, "replaceState");
    try {
      history.forward();
      await expect.poll(() => replace.mock.calls.length).toBe(1);
      expect(location.pathname).toBe(billPath);
      expect(dialog(el)).toBeNull();
    } finally {
      replace.mockRestore();
    }
  });

  it("browser Back returns from a guest's share to Split, then to Pay", async () => {
    const { el } = await mountApp(onPhone());
    const order = await openPhoneTable(el);
    const billPath = location.pathname;
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    expect(location.pathname).toBe(`${billPath}/payment/split`);

    await splitAmong(el, 3);
    expect(location.pathname).toBe(`${billPath}/payment/share`);

    history.back();
    await expect.poll(() => inDialog(el, "till-split-equally")).not.toBeNull();
    expect(location.pathname).toBe(`${billPath}/payment/split`);

    history.back();
    await expect.poll(() => inDialog(el, "[data-quiet-pay]")).not.toBeNull();
    expect(location.pathname).toBe(`${billPath}/payment/pay`);
    expect(inDialog(el, "till-split-equally")).toBeNull();
  });

  it.each(["share", "split"] as const)(
    "browser Forward past a left %s stays put, and Back still leads out of Pay",
    async (left) => {
      const { el } = await mountApp(onPhone());
      const order = await openPhoneTable(el);
      const billPath = location.pathname;
      await pressPaySheet(el, order);
      await choosePayWay(el, "share");
      if (left === "share") await splitAmong(el, 3);
      const here = left === "share" ? "split" : "pay";
      const shown = () => inDialog(el, "till-split-equally") !== null;
      history.back();
      await expect.poll(() => location.pathname).toBe(`${billPath}/payment/${here}`);
      await expect.poll(shown).toBe(left === "share");

      const arrived = new Promise((resolve) =>
        window.addEventListener("popstate", resolve, { once: true }),
      );
      history.forward();
      await arrived;
      await flush(el);
      await expect.poll(() => location.pathname).toBe(`${billPath}/payment/${here}`);
      expect(shown()).toBe(left === "share");

      if (left === "share") {
        history.back();
        await expect.poll(() => location.pathname).toBe(`${billPath}/payment/pay`);
        await expect.poll(shown).toBe(false);
      }
      history.back();
      // The number of guests chosen in Split equally is asked about.
      if (left === "share") await discardUnsavedLeave(el);
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(billPath);
    },
  );

  it.each(["share", "items"] as const)(
    "browser Back over the receipt's email form, after leaving a %s, asks before dropping a typed email address",
    async (way) => {
      const { el } = await mountApp(
        onPhone({
          takeBillPayment: vi.fn().mockResolvedValue(
            takenOf(
              {
                method: "card",
                entry: "reader",
                applied: "120.00",
                tendered: null,
                change: null,
              },
              { received: "120.00", outstanding: "0.00", status: "settled" },
              invoiceOf("120.00", "F2"),
            ),
          ),
          getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
          getReceiptEmailDeliveries: vi.fn().mockResolvedValue({
            current: null,
            originalCompleted: false,
            originalPrinterId: null,
            history: [],
            actions: {
              print: null,
              retryOriginal: null,
              receiptInstead: null,
              email: { designation: "original" },
            },
          }),
        }),
      );
      const order = await openPhoneTable(el);
      const billPath = location.pathname;
      await pressPaySheet(el, order);
      await choosePayWay(el, way);
      await flush(el);
      history.back();
      await expect.poll(() => location.pathname).toBe(`${billPath}/payment/pay`);
      await choosePayMethod(el, "card");
      await takeBillPaymentFromDialog(el);
      await expect.poll(() => location.pathname).toBe(`${billPath}/payment/receipt`);
      const receipt = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
      const press = async (selector: string) => {
        await expect.poll(() => receipt.shadowRoot!.querySelector(selector)).not.toBeNull();
        receipt.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
        await flush(el);
      };
      await press("[data-paid-delivery]");
      await expect.poll(() => location.pathname).toBe(`${billPath}/payment/receipt/window/1`);
      await press("[data-test=email-invoice]");
      const form = () => receipt.shadowRoot!.querySelector("wt-invoice-email-dialog");
      emit(form()!.shadowRoot!.querySelector("wt-input")!, "wt-change", {
        value: "guest@example.com",
      });
      await flush(el);
      const emailStep = `${billPath}/payment/receipt/window/2`;
      await expect.poll(() => location.pathname).toBe(emailStep);

      history.back();
      const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
      await expect.poll(() => question.open).toBe(true);
      expect(receipt.isConnected).toBe(true);
      expect(form()).not.toBeNull();
      question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
      await expect
        .poll(() => [navigationGuardFor(window)!.hasPendingNavigation, location.pathname])
        .toEqual([false, emailStep]);
      expect(receipt.isConnected).toBe(true);
      expect(form()).not.toBeNull();
    },
  );

  it("browser Back returns from Cash to the same guest's share", async () => {
    const { el } = await mountApp(onPhone());
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    const sharePath = location.pathname;
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await press(el, "[data-quiet-pay-cash]");
    expect(location.pathname).toBe(sharePath.replace(/share$/, "cash"));

    history.back();

    await expect.poll(() => inDialog(el, "[data-cash-pay]")).toBeNull();
    expect(location.pathname).toBe(sharePath);
    expect(inDialog(el, "[data-quiet-pay-cash]")).not.toBeNull();
    expect(inDialog(el, "till-split-equally")).toBeNull();
  });

  it.each(["browser", "top bar", "another amount"] as const)(
    "returns to the same bill after paying an amount (%s)",
    async (leave) => {
      const readBalance = vi.fn().mockResolvedValue(balanceOf());
      const paid = paymentOf({ method: "card", entry: "reader", applied: "20.00" });
      const after = balanceOf({ received: "20.00", outstanding: "100.00", payments: [paid] });
      const { el } = await mountApp(
        onPhone({
          getBillBalance: readBalance,
          previewBillPayment: vi.fn(async (_id, ask: BillPaymentAsk) =>
            ask.kind === "contribution"
              ? { ...wholeCard, applied: "20.00", charged: "20.00" }
              : wholeCard,
          ),
          takeBillPayment: vi.fn(async () => {
            readBalance.mockResolvedValue(after);
            return takenOf(paid, after);
          }),
        }),
      );
      const order = await openPhoneTable(el);
      const tablePath = location.pathname;
      await pressPaySheet(el, order);
      const path = location.pathname;
      const step = (phase: string) => path.replace(/pay$/, phase);
      await choosePayWay(el, "contribution");
      await type(el, "amount", "20");
      await reviewAmount(el);
      expect(location.pathname).toBe(step("amount-review"));
      emit(inDialog(el, "[data-quiet-pay] wt-top-bar")!, "wt-back");
      await expect
        .poll(() => inDialog(el, 'wt-price-input[name="amount"]'))
        .toHaveProperty("value", "20");
      expect(location.pathname).toBe(step("amount"));
      await reviewAmount(el);
      await takeBillPaymentFromDialog(el);
      await expect.poll(() => paidScreen(el)?.heading).toBe("Paid");
      expect(location.pathname).toBe(step("paid"));

      if (leave === "browser") history.back();
      else if (leave === "top bar") {
        expect.soft(paidScreen(el)?.backLabel).toBe("4");
        emit(paidScreen(el)!.shadowRoot!.querySelector("wt-top-bar")!, "wt-back");
      } else {
        paidScreen(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-rest]")!.click();
        await expect.poll(() => location.pathname).toBe(step("amount"));
        expect(inDialog(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "");
        history.back();
      }
      const expectedPath = leave === "top bar" ? tablePath : path;
      await expect.poll(() => location.pathname).toBe(expectedPath);
      expect(paidScreen(el)).toBeNull();
      if (leave === "top bar") expect(dialog(el)).toBeNull();
      else expect(inDialog(el, '[data-quiet-pay-way="whole"]')).toHaveProperty("selected", true);
      const replace = vi.spyOn(history, "replaceState");
      try {
        history.forward();
        await expect.poll(() => replace.mock.calls.length).toBeGreaterThan(0);
        expect(location.pathname).toBe(expectedPath);
        expect(paidScreen(el)).toBeNull();
        if (leave === "top bar") expect(dialog(el)).toBeNull();
        else expect(dialog(el)?.balance?.workingOrderId).toBe("wo-4");
        expect(sent()).toHaveLength(1);
      } finally {
        replace.mockRestore();
      }
    },
  );

  it("browser Back from Cash with cash typed returns to Pay without asking or paying", async () => {
    const { el } = await mountApp(onPhone());
    const order = await openPhoneTable(el);
    const billPath = location.pathname;
    await pressPaySheet(el, order);
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await press(el, "[data-quiet-pay-cash]");
    await type(el, "tendered", "150");
    expect(location.pathname).toBe(`${billPath}/payment/cash`);

    history.back();

    await expect.poll(() => location.pathname).toBe(`${billPath}/payment/pay`);
    await expect.poll(() => inDialog(el, "[data-cash-pay]")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(inDialog(el, "[data-quiet-pay-cash]")).not.toBeNull();
    expect(sent()).toEqual([]);
  });

  it("browser Back from confirmation returns through Cash to the same share", async () => {
    // A card figure for the whole bill asks nothing on Pay; the cash pays a share, so the
    // confirmation opens to ask about the payer's own receipt.
    const previewBillPayment = vi.fn(async (_id: string, request: BillPaymentAsk) =>
      request.method === "cash" ? cash("40.00", "10.00") : wholeCard,
    );
    const { el } = await mountApp(onPhone({ previewBillPayment }, { tipsEnabled: true }));
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    const sharePath = location.pathname;
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await type(el, "tendered", "50");
    const cashPath = location.pathname;
    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    const confirmPath = cashPath.replace(/cash$/, "confirm");
    expect(location.pathname).toBe(confirmPath);
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    await answerOwnReceipt(el, "no");
    await expect.poll(() => inDialog(el, "[data-pay-confirm]")?.disabled).toBe(false);
    expect(push).not.toHaveBeenCalled();
    const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;

    history.back();
    await expect.poll(() => inDialog(el, "[data-cash-pay]")).not.toBeNull();
    expect(question().open).toBe(false);
    expect(location.pathname).toBe(cashPath);
    expect(inDialog(el, 'wt-price-input[name="tendered"]')).toHaveProperty("value", "50");
    history.back();
    await expect.poll(() => location.pathname).toBe(sharePath);
    expect(question().open).toBe(false);
    expect(inDialog(el, "[data-quiet-pay-cash]")).not.toBeNull();
  });

  async function shareTenderConfirmation(overrides: Record<string, unknown> = {}) {
    // For cash, a card figure for the whole bill asks nothing on Pay, and the confirmation opens
    // to ask about the payer's own receipt for the share the cash pays.
    const previewBillPayment = vi.fn(async (_id: string, request: BillPaymentAsk) =>
      request.method === "cash" ? cash("40.00", "10.00") : wholeCard,
    );
    const { el } = await mountApp(
      onPhone({ previewBillPayment, ...overrides }, { tipsEnabled: true }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    const confirmPath = location.pathname;
    expect(confirmPath).toMatch(/^\/app\/.*\/payment\/confirm$/);
    await answerOwnReceipt(el, "no");
    await expect.poll(() => inDialog(el, "[data-pay-confirm]")?.disabled).toBe(false);

    return { el, confirmPath, openQr: () => openPayQr(el), scanner: () => payScanner(el) };
  }

  it("keeps the cash and change but hides the old share balance for unconfirmed cash", async () => {
    const { el } = await shareTenderConfirmation();
    dialog(el)!.confirmationLocked = true;
    await flush(el);
    expect(text(inDialog(el, "[data-pay-tendered] dd"))).toBe(money("50.00"));
    expect(text(inDialog(el, "[data-pay-change] dd"))).toBe(money("10.00"));
    expect.soft(inDialog(el, "[data-pay-balance]")).toBeNull();
    expect(inDialog(el, "[data-pay-scope]")).toBeNull();
  });

  it("hides the old whole bill until Check again confirms the same cash payment", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await mountApp(
      onPhone({
        getBillBalance: vi
          .fn()
          .mockResolvedValue(balanceOf({ total: "1.80", outstanding: "1.80" })),
        previewBillPayment: vi.fn().mockResolvedValue(cash("1.80", "0.00")),
        takeBillPayment,
      }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayMethod(el, "cash");
    await takeCash(el, { tendered: "1.80" });
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10000 }).toBe(true);
    expect.soft(inDialog(el, "[data-pay-balance]")).toBeNull();
    expect.soft(inDialog(el, "[data-pay-scope]")).toBeNull();
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    const offline = await disconnect(el);
    expect(inDialog(el, "[data-pay-confirm]")?.disabled).toBe(false);
    const warning = inDialog(el, "wt-banner[data-no-box]")!;
    expect
      .soft(warning.getBoundingClientRect().left)
      .toBe(inDialog(el, "[data-pay-applied]")!.getBoundingClientRect().left);
    expect.soft(warning.shadowRoot!.querySelector("wt-button[part=action]")).toBeNull();
    expect(inDialog(el, "[data-pay-applied]")!.getBoundingClientRect().top).toBeGreaterThan(
      warning.getBoundingClientRect().bottom,
    );
    offline.mockReturnValue(false);
    el.requestUpdate();
    await flush(el);
    expect(
      inDialog(el, "wt-banner[data-server-notice]")!.shadowRoot!.querySelector(
        "wt-button[part=action]",
      ),
    ).toBeNull();
    takeBillPayment.mockResolvedValue(
      takenOf(
        { method: "cash", applied: "1.80", tendered: "1.80", change: "0.00" },
        { total: "1.80", received: "1.80", outstanding: "0.00", status: "settled" },
        invoiceOf("1.80", "F2"),
      ),
    );
    await press(el, "[data-pay-confirm]");
    await expect.element(page.getByText(`${money("1.80")} in cash`)).toBeVisible();
    expect(takeBillPayment.mock.calls.length).toBeGreaterThan(1);
    for (const call of takeBillPayment.mock.calls)
      expect(call[1]).toEqual(takeBillPayment.mock.calls[0]![1]);
  });

  it("blocks confirmation while disconnected and restores it when the box answers", async () => {
    const { el } = await shareTenderConfirmation();
    await disconnect(el);
    const confirm = () => inDialog(el, "[data-pay-confirm]")?.disabled;
    expect(confirm()).toBe(true);
    await el.router!.checkNow();
    await expect.poll(confirm).toBe(false);
  });

  it.each(["cash", "manual"])("blocks an open %s form until the box answers", async (method) => {
    const { el } = await mountApp(onPhone());
    await pressPaySheet(el, await openPhoneTable(el));
    await press(el, `[data-quiet-pay-${method}]`);
    if (method === "cash") await type(el, "tendered", "120");
    const disabled = () => inDialog(el, "[data-pay-continue]")?.disabled;
    await expect.poll(disabled).toBe(false);
    await disconnect(el);
    expect(disabled()).toBe(true);
    await el.router!.checkNow();
    await expect.poll(disabled).toBe(false);
  });

  async function disconnect(el: TillApp) {
    const router = new ServerRouter({ origin: location.origin, fetchImpl: vi.fn() });
    const waiting = vi.spyOn(router, "waiting", "get").mockReturnValue(true);
    const offline = vi.spyOn(router, "noBoxAnswering", "get").mockReturnValue(true);
    vi.spyOn(router, "checkNow").mockImplementation(async () => {
      waiting.mockReturnValue(false);
      offline.mockReturnValue(false);
      el.requestUpdate();
    });
    el.router = router;
    await flush(el);
    return offline;
  }

  it.each([false, true])(
    "shows the box notice inside Pay and keeps Cash visible (presented %s)",
    async (presented) => {
      await page.viewport(390, 844);
      const { el } = await mountApp(
        onPhone(
          presented
            ? {
                getPartyBills: vi
                  .fn()
                  .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
              }
            : {},
        ),
      );
      await pressPaySheet(el, await openPhoneTable(el));
      const pay = presented
        ? el.shadowRoot!.querySelector("till-presented-pay-dialog")
        : dialog(el);
      expect(pay).not.toBeNull();
      const methods = () =>
        ["card", "cash", "manual"].map(
          (method) =>
            pay!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
              `[data-quiet-pay-${method}]`,
            )?.disabled,
        );
      await expect.poll(methods).toEqual([false, false, false]);
      await disconnect(el);
      expect.soft(methods()).toEqual([true, true, true]);
      const notice = () => pay!.shadowRoot!.querySelector("wt-banner[data-no-box]");
      expect(notice()).not.toBeNull();
      expect.soft(notice()!.getBoundingClientRect().left).toBe(12);
      const body = pay!
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector('[part="body"]')!;
      expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight);
      expect(el.shadowRoot!.querySelector("wt-banner[data-no-box]")).toBeNull();
      const cashButton = pay!.shadowRoot!.querySelector("[data-quiet-pay-cash]")!;
      expect(cashButton.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
      expect(cashButton.getBoundingClientRect().top).toBeGreaterThan(
        notice()!.getBoundingClientRect().bottom,
      );
      notice()!.shadowRoot!.querySelector<HTMLElement>("wt-button[part=action]")!.click();
      await expect.poll(notice).toBeNull();
      expect(methods()).toEqual([false, false, false]);
      expect(sent()).toEqual([]);
    },
  );

  it("keeps the staff box notice off the guest screen", async () => {
    const { el } = await mountApp(onPhone({}, { tipsEnabled: true }));
    inOrder(await openPhoneTable(el), "[data-pay-sheet]")!.click();
    await flush(el);
    await disconnect(el);
    const guest = inDialog(el, "till-guest-bill");
    expect(guest).not.toBeNull();
    expect(inDialog(el, "wt-banner[data-no-box]")).toBeNull();
    guest!.shadowRoot!.querySelector<HTMLElement>("[data-guest-skip]")!.click();
    await expect.poll(() => inDialog(el, "wt-banner[data-no-box]")).not.toBeNull();
    await closeBillPay(el);
    expect(el.shadowRoot!.querySelector("wt-banner[data-no-box]")).not.toBeNull();
  });

  it("keeps the box notice when Cash opens before the first balance fails", async () => {
    const read = deferred<ReturnType<typeof balanceOf>>();
    const { el } = await mountApp(
      onPhone({ getBillBalance: vi.fn().mockReturnValue(read.promise) }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await press(el, "[data-quiet-pay-cash]");
    read.reject(new TypeError("Failed to fetch"));
    await expect.poll(() => dialog(el)?.retryBalance).toBeDefined();
    await disconnect(el);
    expect(inDialog(el, "[data-cash-pay]")).not.toBeNull();
    expect(inDialog(el, "wt-banner[data-no-box]")).not.toBeNull();
  });

  it.each(["getBillBalance", "previewBillPayment"])(
    "keeps one retry without another box notice on failed %s",
    async (read) => {
      const { el } = await mountApp(
        onPhone({ [read]: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) }),
      );
      await pressPaySheet(el, await openPhoneTable(el));
      await expect.poll(() => inDialog(el, "[data-floor-retry]")).not.toBeNull();
      expect.soft(inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(true);
      await disconnect(el);
      await expect.poll(() => inDialog(el, "[data-floor-retry]")).not.toBeNull();
      expect(inDialog(el, "wt-banner[data-no-box]")).toBeNull();
      if (read === "getBillBalance") {
        await choosePayWay(el, "share");
        expect(inDialog(el, "till-split-equally")).not.toBeNull();
        expect(inDialog(el, "wt-banner[data-no-box]")).not.toBeNull();
      }
    },
  );

  async function shareConfirmationWithRefund() {
    const refund: BillRefundView = {
      id: "refund-1",
      paymentId: "pay-1",
      submissionId: "refund-submission",
      appliedAmount: "1.00",
      tipAmount: "0.00",
      reason: "Charged twice",
      state: "completed",
      createdAt: "2026-09-30T20:10:00.000Z",
      completedAt: "2026-09-30T20:10:00.000Z",
    };
    const { el, confirmPath } = await shareTenderConfirmation({
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          payments: [paymentOf({ applied: "1.00", tendered: "1.00", refunds: [refund] })],
        }),
      ),
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue({
        parent: "bill",
        workingOrderId: "wo-4",
        paymentReference: refund.paymentId,
        refund,
        printQueued: false,
        issuer: { venueName: "Venue", nif: "61000002T" },
        customerName: null,
        method: "cash",
        last4: null,
      }),
    });
    const acknowledgment = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    const open = async () => {
      await press(el, '[data-payment-refund-ack="refund-1"]');
      await expect.poll(acknowledgment).not.toBeNull();
    };
    return { el, confirmPath, acknowledgment, open };
  }

  it("Back from an acknowledgment keeps the addressed Cash confirmation", async () => {
    const { el, confirmPath, acknowledgment, open } = await shareConfirmationWithRefund();
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      push.mockRestore();
      replace.mockRestore();
    });
    for (const back of [
      () => history.back(),
      () => userEvent.keyboard("{Escape}"),
      () =>
        userEvent.click(acknowledgment()!.shadowRoot!.querySelector("[data-back-to-find-bill]")!),
    ]) {
      push.mockClear();
      await open();
      expect(push).toHaveBeenCalledOnce();
      expect(location.pathname).toBe(confirmPath.replace(/confirm$/, "refund-acknowledgment"));
      await back();
      await expect.poll(acknowledgment).toBeNull();
      expect(location.pathname).toBe(confirmPath);
      expect(text(inDialog(el, "[data-pay-applied] dd"))).toBe(money("40.00"));
      expect(
        segmentedButton(
          dialog(el)!.shadowRoot!,
          "[data-pay-own-receipt] wt-segmented-control",
          "part",
        )?.getAttribute("aria-checked"),
      ).toBe("true");
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      await expect
        .poll(() => dialog(el)?.shadowRoot?.activeElement?.getAttribute("data-payment-refund-ack"))
        .toBe("refund-1");
    }

    replace.mockClear();
    history.forward();
    await expect.poll(() => replace.mock.calls.length).toBe(1);
    expect(location.pathname).toBe(confirmPath);
    expect(acknowledgment()).toBeNull();
  });

  it("an acknowledgment closes when its addressed Cash confirmation goes away", async () => {
    const { el, confirmPath, acknowledgment, open } = await shareConfirmationWithRefund();
    await open();
    emit(dialog(el)!, "bill-pay-edit");

    await expect.poll(acknowledgment).toBeNull();
    expect(location.pathname).toBe(confirmPath.replace(/confirm$/, "cash"));
    await expect
      .poll(() => dialog(el)?.shadowRoot?.activeElement?.getAttribute("name"))
      .toBe("tendered");
    history.back();
    await expect.poll(() => location.pathname).toBe(confirmPath.replace(/confirm$/, "share"));
    expect(inDialog(el, "[data-quiet-pay-cash]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(sent()).toEqual([]);
  });

  it("an acknowledgment closes in place when its addressed confirmation locks", async () => {
    const { el, confirmPath, acknowledgment, open } = await shareConfirmationWithRefund();
    await open();
    dialog(el)!.confirmationLocked = true;

    await expect.poll(acknowledgment).toBeNull();
    expect(location.pathname).toBe(confirmPath);
    expect(dialog(el)?.confirmationLocked).toBe(true);
    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
  });

  it.each([false, true])(
    "withdrawing Cash leaves the guest's share with a working Back (acknowledgment open: %s)",
    async (acknowledgmentOpen) => {
      const { el, confirmPath, acknowledgment, open } = await shareConfirmationWithRefund();
      if (acknowledgmentOpen) await open();
      dialog(el)!.takesCash = false;

      await expect.poll(() => location.pathname).toBe(confirmPath.replace(/confirm$/, "share"));
      await expect.poll(acknowledgment).toBeNull();
      await expect.poll(() => inDialog(el, "[data-pay-confirm]")).toBeNull();
      expect(inDialog(el, "[data-quiet-pay-card]")).not.toBeNull();

      history.back();
      await expect.poll(() => location.pathname).toBe(confirmPath.replace(/confirm$/, "split"));
      await expect.poll(() => inDialog(el, "till-split-equally")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    },
  );

  it("Back from QR keeps the full Pay form for an overpaid table bill", async () => {
    const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
    const { el } = await mountApp(onPhone({ getBillBalance }));
    const order = await openPhoneTable(el);
    getBillBalance.mockResolvedValue(
      balanceOf({ received: "125.00", outstanding: "0.00", overpaid: "5.00" }),
    );
    await pressPaySheet(el, order);
    await expect.poll(() => dialog(el)?.balance?.overpaid).toBe("5.00");
    await choosePayWay(el, "contribution");
    await type(el, "amount", "3.50");

    await checkQrReturnToPay(el);
  });

  it("Back closes only the QR camera above Cash confirmation", async () => {
    const media = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockReturnValue(new Promise(() => {}));
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      media.mockRestore();
      push.mockRestore();
      replace.mockRestore();
    });
    const { el, confirmPath, openQr, scanner } = await shareTenderConfirmation();

    for (const close of [
      () => history.back(),
      () => userEvent.keyboard("{Escape}"),
      () => press(el, "[data-pay-scan-back]"),
    ]) {
      push.mockClear();
      await openQr();
      expect(push).toHaveBeenCalledOnce();
      expect(location.pathname).toBe(confirmPath.replace(/confirm$/, "qr"));
      await close();
      await expect.poll(scanner).toBeNull();
      expect(location.pathname).toBe(confirmPath);
      expect(
        segmentedButton(
          dialog(el)!.shadowRoot!,
          "[data-pay-own-receipt] wt-segmented-control",
          "part",
        )?.getAttribute("aria-checked"),
      ).toBe("true");
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    }
    replace.mockClear();
    history.forward();
    await expect.poll(() => replace.mock.calls.length).toBe(1);
    expect(location.pathname).toBe(confirmPath);
    expect(scanner()).toBeNull();
  });

  it("a scan removes the QR step before Back from confirmation", async () => {
    const camera = cameraShowing(null);
    onTestFinished(camera.stop);
    const media = vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      media.mockRestore();
      replace.mockRestore();
    });
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentWith(THIRD_READER));
    const { el, confirmPath, openQr, scanner } = await shareTenderConfirmation({
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [
          roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
          roleOf("card_terminal", SECOND_READER, [SECOND_READER, THIRD_READER]),
        ],
      }),
      setDeviceEquipment,
    });

    await openQr();
    let stickerPath = "";
    dialog(el)!.addEventListener("pay-equipment-sticker", () => (stickerPath = location.pathname), {
      once: true,
      capture: true,
    });
    replace.mockClear();
    camera.show(formatEquipmentCode("reader", READER_ID));
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    await expect.poll(scanner).toBeNull();
    expect(
      replace.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
    ).toContain(confirmPath);
    expect(stickerPath).toBe(confirmPath);
    expect(setDeviceEquipment.mock.calls[0]?.[0]).toEqual({
      kind: "reader",
      selection: { id: READER_ID },
      via: "scan",
    });

    history.back();
    await expect.poll(() => inDialog(el, "[data-cash-pay]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(location.pathname).toBe(confirmPath.replace(/confirm$/, "cash"));
    expect(setDeviceEquipment).toHaveBeenCalledOnce();
  });

  it("the camera closes when its confirmation goes away", async () => {
    const media = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockReturnValue(new Promise(() => {}));
    onTestFinished(() => media.mockRestore());
    const { el, confirmPath, openQr, scanner } = await shareTenderConfirmation();
    await openQr();

    dialog(el)!.preview = null;

    await expect.poll(scanner).toBeNull();
    expect(inDialog(el, "[data-cash-pay]")).not.toBeNull();
    expect(location.pathname).toBe(confirmPath.replace(/confirm$/, "cash"));
  });

  it("records the configured other card machine and operation number with one press", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue({ code: "device.forbidden_action" });
    const { el } = await mountApp(
      onPhone(
        { takeBillPayment },
        {
          otherCardMachines: [{ id: "terrace", name: "Terrace terminal", paysInto: "other" }],
        },
      ),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await press(el, "[data-quiet-pay-manual]");
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("120.00"));
    expect(text(inDialog(el, ".other-card-fields"))).toContain("Terrace terminal");
    await type(el, "externalRef", " OP-17 ");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(1);
    expect(takeBillPayment.mock.calls[0]?.[1]).toMatchObject({
      entry: "manual",
      otherCardMachineId: "terrace",
      externalRef: "OP-17",
    });
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
  });

  it("a card machine payment that got no answer, then refused for its removed machine, is let go and setup read again", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const stubs = onPhone(
      { takeBillPayment },
      {
        otherCardMachines: [
          { id: "terrace", name: "Terrace terminal", paysInto: "other" },
          { id: "bar", name: "Bar terminal", paysInto: "other" },
        ],
      },
    );
    const { el } = await mountApp(stubs);
    await pressPaySheet(el, await openPhoneTable(el));
    await press(el, "[data-quiet-pay-manual]");
    emit(inDialog(el, "wt-combobox")!, "wt-change", { value: "terrace" });
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    await press(el, "[data-pay-continue]");
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);

    const reads = stubs.getTill.mock.calls.length;
    const sends = takeBillPayment.mock.calls.length;
    takeBillPayment.mockRejectedValueOnce({
      code: "management.request_invalid",
      field: "otherCardMachineId",
      status: 400,
    });
    await press(el, "[data-pay-confirm]");
    await expect.poll(() => stubs.getTill.mock.calls.length).toBe(reads + 1);
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(takeBillPayment).toHaveBeenCalledTimes(sends + 1);
    const [first, ...again] = takeBillPayment.mock.calls.map((call) => call[1]);
    for (const resent of again) expect(resent).toEqual(first);
    expect(first).toMatchObject({ entry: "manual", otherCardMachineId: "terrace" });
  });

  it("Confirm payment names the listed card machine, and still names it once setup drops it, without sending the name", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const bar = { id: "bar", name: "Bar terminal", paysInto: "other" };
    const { el } = await mountApp(
      onPhone(
        { takeBillPayment },
        {
          otherCardMachines: [{ id: "terrace", name: "Terrace terminal", paysInto: "other" }, bar],
        },
      ),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await press(el, "[data-quiet-pay-manual]");
    emit(inDialog(el, "wt-combobox")!, "wt-change", { value: "terrace" });
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    await press(el, "[data-pay-continue]");
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    expect(text(inDialog(el, "[data-outside-card-details]"))).toBe("Terrace terminal");

    (el as unknown as { otherCardMachines: unknown[] }).otherCardMachines = [bar];
    await flush(el);
    expect(text(inDialog(el, "[data-outside-card-details]"))).toBe("Terrace terminal");

    const sends = takeBillPayment.mock.calls.length;
    await press(el, "[data-pay-confirm]");
    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(sends + 1);
    const [first, ...again] = takeBillPayment.mock.calls.map((call) => call[1]);
    for (const resent of again) expect(resent).toEqual(first);
    expect(first).toMatchObject({ entry: "manual", otherCardMachineId: "terrace" });
    expect(JSON.stringify(takeBillPayment.mock.calls)).not.toContain("Terrace terminal");
  });

  it("a refused card machine send does not name its machine on a later cash confirmation", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue({ code: "probe.refused", status: 409 });
    const previewBillPayment = vi.fn(async (_id: string, request: BillPaymentAsk) =>
      request.method === "cash" ? cash("40.00", "10.00") : wholeCard,
    );
    const { el } = await mountApp(
      onPhone(
        { takeBillPayment, previewBillPayment },
        {
          otherCardMachines: [
            { id: "terrace", name: "Terrace terminal", paysInto: "other" },
            { id: "bar", name: "Bar terminal", paysInto: "other" },
          ],
        },
      ),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await press(el, "[data-quiet-pay-manual]");
    emit(inDialog(el, "wt-combobox")!, "wt-change", { value: "terrace" });
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    await press(el, "[data-pay-continue]");
    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(1);
    await expect.poll(() => dialog(el)?.busy).toBe(false);
    await press(el, "[data-other-card-declined]");
    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="share"]')).not.toBeNull();
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await type(el, "tendered", "50");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    expect(dialog(el)!.confirmationLocked).toBe(false);
    expect(inDialog(el, "[data-outside-card-details]")).toBeNull();
  });

  it("browser Back from Other card machine returns to the same share", async () => {
    const { el } = await mountApp(
      onPhone({
        previewBillPayment: vi
          .fn()
          .mockResolvedValue({ ...wholeCard, applied: "40.00", charged: "40.00" }),
      }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    const sharePath = location.pathname;
    await expect.poll(() => inDialog(el, "[data-pay-own-receipt]")).not.toBeNull();
    await answerOwnReceipt(el, "no");
    await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
    await press(el, "[data-quiet-pay-manual]");
    expect(location.pathname).toBe(sharePath.replace(/share$/, "other-card"));
    history.back();
    await expect.poll(() => location.pathname).toBe(sharePath);
    expect(inDialog(el, "[data-quiet-pay-manual]")).not.toBeNull();
  });

  it.each([false, true])("receipt Back skips Cash and its share (confirmation: %s)", receiptBack);

  async function receiptBack(confirmation: boolean) {
    let answer!: (result: BillPaymentResult) => void;
    const sent = new Promise<BillPaymentResult>((resolve) => (answer = resolve));
    const takeBillPayment = vi.fn(() => sent);
    const change = confirmation ? "10.00" : "0.00";
    // With confirmation, a card figure for the whole bill asks nothing on Pay, so the window
    // opens to ask about the payer's own receipt for the share the cash pays.
    const { el } = await mountApp(
      onPhone({
        takeBillPayment,
        previewBillPayment: vi.fn(async (_id, request: BillPaymentAsk) =>
          request.method === "cash"
            ? cash("40.00", change)
            : confirmation
              ? wholeCard
              : { ...wholeCard, applied: "40.00", charged: "40.00" },
        ),
      }),
    );
    const order = await openPhoneTable(el);
    const billPath = location.pathname;
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    if (!confirmation) {
      await expect.poll(() => inDialog(el, "[data-pay-own-receipt]") !== null).toBe(true);
      await answerOwnReceipt(el, "yes");
    }
    await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
    await type(el, "tendered", confirmation ? "50" : "40");
    await press(el, "[data-pay-continue]");
    if (confirmation) {
      await expect.poll(() => location.pathname).toBe(`${billPath}/payment/confirm`);
      expect(takeBillPayment).not.toHaveBeenCalled();
      await answerOwnReceipt(el, "yes");
      await expect.poll(() => inDialog(el, "[data-pay-confirm]")?.disabled).toBe(false);
      await press(el, "[data-pay-confirm]");
    }
    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(1);
    const go = vi.spyOn(history, "go");
    try {
      history.back();
      await expect.poll(() => go.mock.calls).toEqual([[1]]);
      await expect
        .poll(() => location.pathname)
        .toBe(`${billPath}/payment/${confirmation ? "confirm" : "cash"}`);
    } finally {
      go.mockRestore();
      answer(
        takenOf(
          {
            method: "cash",
            applied: "40.00",
            tendered: confirmation ? "50.00" : "40.00",
            change,
          },
          { received: "40.00", outstanding: "80.00" },
          invoiceOf("40.00", "F2"),
        ),
      );
      await flush(el);
    }
    await expect.poll(() => location.pathname).toBe(`${billPath}/payment/receipt`);

    history.back();

    await expect.poll(() => location.pathname).toBe(billPath);
    expect(dialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();

    history.back();

    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/z1");
    expect(tableOrder(el)).toBeNull();
  }

  it("Split's Back returns focus to the Split choice in Pay", async () => {
    const { el } = await mountApp(onPhone());
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    const split = inDialog(el, "till-split-equally")!;
    const topBar = split.shadowRoot!.querySelector("wt-top-bar")!;
    await userEvent.click(topBar.shadowRoot!.querySelector("wt-button")!);

    await expect.poll(() => inDialog(el, "till-split-equally")).toBeNull();
    await expect
      .poll(() => dialog(el)?.shadowRoot?.activeElement?.getAttribute("data-quiet-pay-way"))
      .toBe("share");
  });

  it("Keep editing after browser Back preserves the Pay address and amount", async () => {
    const { el } = await mountApp(onPhone());
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "contribution");
    await type(el, "amount", "27.50");
    const payPath = location.pathname;

    history.back();

    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => question.open).toBe(false);
    expect(location.pathname).toBe(payPath);
    expect(inDialog(el, '[name="amount"]')).toHaveProperty("value", "27.50");
  });

  it("Pay opens the sheet on the whole bill, naming the phone's reader, and reads the equipment again", async () => {
    const overrides = onPhone();
    const { el } = await mountApp(overrides);
    const order = await openPhoneTable(el);
    const readsBefore = overrides.getDeviceEquipment.mock.calls.length;

    await pressPaySheet(el, order);

    expect(dialog(el)).not.toBeNull();
    expect(dialog(el)!.handheld).toBe(true);
    expect(dialog(el)!.tableName).toBe("4");
    expect(
      inDialog(el, '[data-quiet-pay-way="whole"]')
        ?.shadowRoot?.querySelector("button")
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(await rowSummary(el)).toContain("Lector 2");
    expect(overrides.getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
  });

  it("opens the till payment sheet on a large POS screen", async () => {
    const { el } = await mountApp(
      onPhone(
        {
          getDeviceIdentity: vi.fn().mockResolvedValue({
            deviceId: "d1",
            name: "Counter",
            formFactor: "pos",
          }),
        },
        { formFactor: "pos" },
      ),
      false,
    );
    const order = await openTable(el);

    await pressPaySheet(el, order);

    expect(dialog(el)?.handheld).toBe(false);
  });

  it("Charge sends the checked amount on Pay directly to the phone's reader", async () => {
    const checked = { ...wholeCard, applied: "117.00", charged: "117.00" };
    const { el } = await mountApp(
      onPhone({ previewBillPayment: vi.fn().mockResolvedValue(checked) }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    const charge = () => inDialog(el, "[data-quiet-pay-card]");
    await expect.poll(() => text(charge())).toBe(`Charge ${money("117.00")}`);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("117.00"));
    expect(sent()).toEqual([]);
    await userEvent.click(charge()!);

    await expect
      .poll(sent)
      .toMatchObject([
        { method: "card", entry: "reader", readerId: "r2", applied: "117.00", tip: "0.00" },
      ]);
  });

  it("shows a changed amount from the Charge check before sending a payment", async () => {
    const before = { ...wholeCard, applied: "117.00", charged: "117.00" };
    const now = { ...wholeCard, applied: "100.00", charged: "100.00" };
    let finishCheck!: (preview: typeof now) => void;
    const checking = new Promise<typeof now>((resolve) => (finishCheck = resolve));
    const previewBillPayment = vi
      .fn()
      .mockResolvedValueOnce(before)
      .mockReturnValueOnce(checking)
      .mockResolvedValue(now);
    const { el } = await mountApp(onPhone({ previewBillPayment }));
    await pressPaySheet(el, await openPhoneTable(el));

    const charge = () => inDialog(el, "[data-quiet-pay-card]");
    await expect.poll(() => text(charge())).toBe(`Charge ${money("117.00")}`);
    await userEvent.click(charge()!);
    try {
      await expect.poll(() => dialog(el)?.busy).toBe(true);
      expect(inDialog(el, "till-card-waiting")).toBeNull();
      expect(sent()).toEqual([]);
    } finally {
      finishCheck(now);
      await flush(el);
    }
    await expect.poll(() => text(charge())).toBe(`Charge ${money("100.00")}`);
    expect(inDialog(el, "wt-form-actions")?.error).toBe(codeMessage("bill.allocation_changed"));
    expect(sent()).toEqual([]);

    await userEvent.click(charge()!);
    expect(sent()).toMatchObject([{ method: "card", applied: "100.00" }]);
  });

  it("offers Cash for a contribution above the bill when card tips are refused", async () => {
    const previewBillPayment = vi.fn(async (_id, ask: BillPaymentAsk) => {
      if (ask.kind === "share") return wholeCard;
      if (ask.method === "card")
        throw { code: "bill.tip_not_allowed", status: 409, chargeable: "120.00" };
      return cash("120.00", "30.00");
    });
    const { el } = await mountApp(onPhone({ previewBillPayment }, { tipsEnabled: false }));
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "contribution");
    await type(el, "amount", "150");
    await reviewAmount(el);

    const cashButton = () => inDialog(el, "[data-quiet-pay-cash]");
    await expect.poll(() => cashButton()?.disabled).toBe(false);
    expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(true);
    expect(previewBillPayment).toHaveBeenCalledWith(
      "wo-4",
      expect.objectContaining({
        kind: "contribution",
        method: "cash",
        amount: "150",
        tendered: "150",
      }),
      { signal: expect.any(AbortSignal) },
    );
    await userEvent.click(cashButton()!);
    expect(inDialog(el, "[data-cash-pay]")).not.toBeNull();
    expect(sent()).toEqual([]);
  });

  it("keeps the receipt choice through a rejected cash tender and takes only the corrected cash", async () => {
    const previewBillPayment = vi.fn().mockImplementation((_id, request) => {
      if (request.method === "card")
        return Promise.resolve({ ...wholeCard, applied: "30.00", charged: "30.00" });
      if (request.tendered === "20")
        return Promise.reject({ code: "management.request_invalid", field: "tendered" });
      return Promise.resolve(cash("30.00", "10.00"));
    });
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { method: "cash", applied: "30.00", tendered: "40.00", change: "10.00" },
          { received: "30.00", outstanding: "90.00" },
        ),
      );
    const { el } = await mountApp(onPhone({ previewBillPayment, takeBillPayment }));
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "contribution");
    await type(el, "amount", "30");
    const cashButton = () =>
      dialog(el)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-quiet-pay-cash]",
      );
    await answerOwnReceipt(el, "yes");
    await reviewAmount(el);
    await expect.poll(() => cashButton()?.disabled).toBe(false);
    await userEvent.click(cashButton()!);
    expect(sent()).toEqual([]);

    await type(el, "tendered", "20");
    await press(el, "[data-pay-continue]");
    expect(cashError(el)).toBe(t("bill_pay.tendered_short"));
    expect(sent()).toEqual([]);
    await type(el, "tendered", "40");
    expect(sent()).toEqual([]);
    await press(el, "[data-pay-continue]");
    await expect.poll(sent).toMatchObject([{ method: "cash", applied: "30.00", ownReceipt: true }]);
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
  });

  it("keeps Separate receipt chosen while staff change the contribution", async () => {
    const previewBillPayment = vi.fn(async (_id, ask: BillPaymentAsk) => {
      if (ask.kind === "share") return wholeCard;
      const applied = ask.amount === "30" ? "30.00" : "40.00";
      return { ...wholeCard, applied, charged: applied };
    });
    const { el } = await mountApp(onPhone({ previewBillPayment }));
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "contribution");
    await type(el, "amount", "30");
    await answerOwnReceipt(el, "yes");

    await type(el, "amount", "40");
    expect(inDialog(el, "[data-amount-receipt] wt-segmented-control")).toHaveProperty(
      "value",
      "separate",
    );
    await reviewAmount(el);
    const charge = () => inDialog(el, "[data-quiet-pay-card]");
    await expect.poll(() => text(charge())).toBe(`Charge ${money("40.00")}`);
    await expect
      .poll(() => inDialog(el, "[data-pay-own-receipt] wt-segmented-control"))
      .toHaveProperty("value", "separate");
    expect(charge()?.disabled).toBe(false);
    expect(sent()).toEqual([]);
  });

  it("returns to Pay with the changed allocation after a refused Charge", async () => {
    const checked = { ...wholeCard, applied: "117.00", charged: "117.00" };
    const overrides = onPhone();
    const takeBillPayment = overrides.takeBillPayment.mockRejectedValueOnce({
      status: 409,
      code: "bill.allocation_changed",
      preview: checked,
    });
    const { el } = await mountApp({ ...overrides, takeBillPayment });
    await pressPaySheet(el, await openPhoneTable(el));
    const charge = () =>
      inDialog(el, "[data-quiet-pay-card]") as HTMLElementTagNameMap["wt-button"] | null;
    await expect.poll(() => charge()?.disabled).toBe(false);
    await userEvent.click(charge()!);
    await expect.poll(() => text(charge())).toBe(`Charge ${money("117.00")}`);
    expect(sent()).toHaveLength(1);
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
  });

  it.each([
    [{ code: "server.internal", status: 503 }, "bill_pay.read_failed"],
    [new TypeError("Failed to fetch"), "server.none_answering"],
  ] as const)(
    "retries a failed balance refresh with the amount and Charge available (%s)",
    async (failure, message) => {
      const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
      const { el } = await mountApp(onPhone({ getBillBalance }));
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("120.00");
      getBillBalance.mockRejectedValueOnce(failure);
      await dialog(el)!.rereadBalance!();
      await expect.poll(() => dialog(el)?.refusal?.code).toBe("unread");
      expect(dialog(el)?.balance?.outstanding).toBe("120.00");
      await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
      expect(inDialog(el, "[data-first-read-failed]")?.textContent).toContain(t(message));
      const refresh = deferred<ReturnType<typeof balanceOf>>();
      getBillBalance.mockClear().mockReturnValueOnce(refresh.promise);
      inDialog(el, "[data-first-read-retry]")!.click();
      await dialog(el)!.updateComplete;
      await el.updateComplete;
      expect(inDialog(el, "[data-first-read-retry]")?.hasAttribute("loading")).toBe(true);
      refresh.resolve(balanceOf());
      await expect.poll(() => dialog(el)?.refusal).toBeNull();
      expect(getBillBalance).toHaveBeenCalledOnce();
      expect(sent()).toEqual([]);
    },
  );

  it("retries the checked amount without charging", async () => {
    const second = deferred<AllocationPreview>();
    const previewBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal", status: 503 })
      .mockReturnValueOnce(second.promise)
      .mockResolvedValue(wholeCard);
    const { el } = await mountApp(onPhone({ previewBillPayment }));
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);

    await expect
      .poll(() => inDialog(el, "[data-first-read-failed]")?.textContent)
      .toContain(t("bill_pay.balance_unavailable"));
    expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(true);
    expect(inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(true);
    expect(sent()).toEqual([]);

    const retry = () => inDialog(el, "[data-first-read-retry]")!;
    retry().focus();
    retry().click();
    await expect.poll(() => previewBillPayment.mock.calls.length).toBe(2);
    expect(retry()?.hasAttribute("loading")).toBe(true);
    second.reject(new TypeError("Failed to fetch"));
    await expect.poll(() => retry()?.hasAttribute("loading")).toBe(false);
    expect(inDialog(el, "[data-first-read-failed]")?.textContent).toContain(
      t("server.none_answering"),
    );
    expect(dialog(el)?.shadowRoot?.activeElement).toBe(retry());
    retry().click();
    await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
    await expect.poll(() => dialog(el)?.shadowRoot?.activeElement?.localName).toBe("wt-top-bar");
    expect(previewBillPayment).toHaveBeenCalledTimes(3);
    expect(sent()).toEqual([]);
  });

  it("ignores a late quote for the previous choice and leaves draft and kitchen work to Charge", async () => {
    let answerWhole!: (value: AllocationPreview) => void;
    const whole = new Promise<AllocationPreview>((resolve) => (answerWhole = resolve));
    const contribution = { ...wholeCard, applied: "30.00", charged: "30.00" };
    const previewBillPayment = vi
      .fn()
      .mockImplementation((_id, request) =>
        request.kind === "contribution" ? Promise.resolve(contribution) : whole,
      );
    const askOrderDeadEnds = vi.fn().mockResolvedValue({ sends: false });
    const { el } = await mountApp(onPhone({ previewBillPayment, askOrderDeadEnds }));
    const order = await openPhoneTable(el);
    const saves = drafts.saveDraft.mock.calls.length;
    await pressPaySheet(el, order);
    await expect.poll(() => previewBillPayment.mock.calls.length).toBe(1);
    await choosePayWay(el, "contribution");
    await type(el, "amount", "30");
    const charge = () => inDialog(el, "[data-quiet-pay-card]");
    await reviewAmount(el);
    await expect.poll(() => charge()?.disabled).toBe(false);

    answerWhole(wholeCard);
    await whole;
    await flush(el);
    expect(charge()?.disabled).toBe(false);
    expect(text(charge())).toBe(`Charge ${money("30.00")}`);
    expect(drafts.saveDraft).toHaveBeenCalledTimes(saves);
    expect(askOrderDeadEnds).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
  });

  it("Whole bill on a partly paid bill sends what the bill still owes", async () => {
    const owed: AllocationPreview = { ...wholeCard, applied: "70.00", charged: "70.00" };
    const { el } = await mountApp(
      onPhone({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([billOf({ outstanding: "70.00", hasPayments: true })]),
        getBillBalance: vi
          .fn()
          .mockResolvedValue(balanceOf({ received: "50.00", outstanding: "70.00" })),
        previewBillPayment: vi.fn().mockResolvedValue(owed),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    expect(
      inDialog(el, '[data-quiet-pay-way="whole"]')
        ?.shadowRoot?.querySelector("button")
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ kind: "share", shareOf: 1, applied: "70.00" });
  });

  it("a practice phone sends the chosen result at the demo reader without seeded hardware", async () => {
    const payment = paymentOf({
      method: "card",
      entry: "reader",
      applied: "40.00",
      tendered: null,
      change: null,
    });
    const { el } = await mountApp(
      onPhone(
        {
          getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(null)),
          previewBillPayment: vi
            .fn()
            .mockResolvedValue({ ...wholeCard, applied: "40.00", charged: "40.00" }),
          takeBillPayment: vi.fn().mockResolvedValue(
            takenOf(payment, {
              received: "40.00",
              outstanding: "80.00",
              payments: [payment],
            }),
          ),
        },
        {
          cardProvider: "simulator",
          activeReaders: [],
        },
      ),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    expect(dialog(el)!.fixedReader).toEqual({ name: t("card.instant_simulator") });
    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);

    expect(sent()).toEqual([]);
    await press(el, "[data-demo-reader-captured]");
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({
      method: "card",
      entry: "reader",
      simulationOutcome: "captured",
    });
    expect(sent()[0]).not.toHaveProperty("readerId");
    await expect
      .poll(() => paidSentence(el))
      .toBe(
        t("bill_pay.taken_on_reader")
          .replace("{amount}", money("40.00"))
          .replace("{reader}", "Instant\u00a0simulator"),
      );
  });

  it("a partly paid bill keeps its amount lines and bill choices beside one Pay button", async () => {
    const partly = billOf({ outstanding: "70.00", hasPayments: true });
    const { el } = await mountApp(
      onPhone(
        {
          getPartyBills: vi.fn().mockResolvedValue([partly]),
          getBillBalance: vi
            .fn()
            .mockResolvedValue(balanceOf({ received: "50.00", outstanding: "70.00" })),
        },
        { fullInvoices: true },
      ),
    );
    const order = await openPhoneTable(el);

    expect(inOrder(order, "[data-bill-totals] [data-last] dt")?.textContent).toBe(
      t("bill_pay.outstanding"),
    );
    expect(inOrder(order, "[data-bill-totals] [data-last] dd")?.textContent).toBe(money("70.00"));
    expect(inOrder(order, "[data-table-menu] [data-choose-bill-invoice]")).not.toBeNull();
    expect(order.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
    expect(inOrder(order, "[data-pay-rest]")).toBeNull();
    expect(inOrder(order, "[data-open-bill-pay]")).toBeNull();
  });

  it("a presented bill draws one Pay button in place of today's pay card", async () => {
    const { el } = await mountApp(
      onPhone({ getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]) }),
    );
    const order = await openPhoneTable(el);

    expect(inOrder(order, "till-tender-pay")).toBeNull();
    expect(order.shadowRoot!.querySelectorAll("[data-pay-sheet]")).toHaveLength(1);
  });
});

describe("payment choices on an issued table bill", () => {
  const printed = billOf({ status: "placed", receiptAvailable: true, invoiceNumber: "A/7" });
  const successor = billOf({ workingOrderId: "wo-5", reopenedFrom: "wo-4" });
  const fullInvoice = {
    invoiceType: "F1" as const,
    recipient: {
      taxId: "B12345674",
      legalName: "Example Trading SL",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    },
  };
  const cancelled = { ...printed, status: "abandoned" as const, outstanding: "0.00" };
  const orderCapabilities = [...phoneCapabilities, "take-orders"];
  const reopenDialog = (el: TillApp) => el.shadowRoot!.querySelector("till-cancel-credit-dialog");

  async function openPrintedPay(
    lostReply = false,
    takesOrders = true,
    tipsEnabled = false,
    printedFull = false,
    shown = printed,
  ) {
    const invoice = printedFull ? fullInvoice : {};
    let bills = [{ ...shown, ...invoice }];
    const splitAfterPrint = vi.fn(async () => {
      bills = [
        { ...cancelled, ...invoice },
        billOf({ workingOrderId: "unrelated", billNumber: 2 }),
        { ...successor, ...invoice },
      ];
      if (lostReply) throw new TypeError("Failed to fetch");
      return { billId: "wo-5", correctiveNumber: "R/3" };
    });
    const { el } = await mountApp(
      onPhone(
        {
          getPartyBills: vi.fn(async () => bills),
          getBillBalance: vi.fn(async (id: string) =>
            id === "wo-5"
              ? balanceOf({ workingOrderId: id })
              : balanceOf({ status: shown.status, saleId: "printed-sale" }),
          ),
          getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("120.00", "F2")),
          previewBillPayment: vi.fn(async (_id: string, ask: BillPaymentAsk) => {
            const applied = ask.kind === "contribution" ? "30.00" : "120.00";
            const tip = ask.method === "card" ? (ask.addedTip ?? "0.00") : "0.00";
            return { ...wholeCard, applied, tip, charged: moneyPlus(applied, tip) };
          }),
          takeBillPayment: vi.fn(async (billId: string, ask: BillPaymentRequest) => {
            const part = ask.kind === "contribution";
            return takenOf(
              { method: "card", entry: "reader", applied: ask.applied },
              {
                workingOrderId: billId,
                received: ask.applied,
                outstanding: part ? "90.00" : "0.00",
                status: part ? "open" : "settled",
              },
            );
          }),
          previewFullInvoice: vi.fn().mockResolvedValue({}),
          splitAfterPrint,
        },
        {
          capabilities: takesOrders ? orderCapabilities : phoneCapabilities,
          receiptLanguages: ["es-ES", "ca-ES"],
          fullInvoices: true,
          tipsEnabled,
        },
      ),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    return { el, splitAfterPrint };
  }

  it("charges Whole bill on the printed bill without reopening it", async () => {
    const { el, splitAfterPrint } = await openPrintedPay();
    const charge = () => inDialog(el, "[data-quiet-pay-card]");
    await expect.poll(() => charge()?.disabled).toBe(false);
    await userEvent.click(charge()!);
    await expect
      .poll(() => vi.mocked(api.takeBillPayment).mock.calls)
      .toEqual([
        [
          "wo-4",
          expect.objectContaining({ kind: "share", shareOf: 1, applied: "120.00" }),
          expect.anything(),
        ],
      ]);
    expect(splitAfterPrint).not.toHaveBeenCalled();
  });

  it("keeps a typed tip when Reopen bill from Split equally is cancelled with Keep editing, and charges it", async () => {
    const { el, splitAfterPrint } = await openPrintedPay(false, true, true);
    await type(el, "cardTip", "5");
    const charge = () => inDialog(el, "[data-quiet-pay-card]");
    await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("125.00"));
    await choosePayWay(el, "share");
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>('[data-choice="keep"]')!.click();
    await flush(el);
    await expect.poll(() => question.open).toBe(false);

    expect(reopenDialog(el)).toBeNull();
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("125.00"));
    await expect.poll(() => charge()?.disabled).toBe(false);
    await userEvent.click(charge()!);
    await expect.poll(() => sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ kind: "share", shareOf: 1, addedTip: "5" });
    expect(splitAfterPrint).not.toHaveBeenCalled();
  });

  it("offers four ways to pay and charges Whole bill as printed on a payments-only till", async () => {
    const { el, splitAfterPrint } = await openPrintedPay(false, false);
    expect(
      Array.from(dialog(el)!.shadowRoot!.querySelectorAll("[data-quiet-pay-way]"), (choice) =>
        choice.getAttribute("data-quiet-pay-way"),
      ),
    ).toEqual(["whole", "share", "items", "contribution"]);
    expect(inDialog(el, "[data-pay-invoice]")).toBeNull();
    const charge = () => inDialog(el, "[data-quiet-pay-card]");
    await expect.poll(() => charge()?.disabled).toBe(false);
    await userEvent.click(charge()!);
    await expect
      .poll(() => api.takeBillPayment)
      .toHaveBeenCalledExactlyOnceWith(
        "wo-4",
        expect.objectContaining({ kind: "share", shareOf: 1, applied: "120.00" }),
        expect.anything(),
      );
    expect(splitAfterPrint).not.toHaveBeenCalled();
  });

  it("opens the original receipt to make it a full invoice", async () => {
    const { el, splitAfterPrint } = await openPrintedPay();
    const invoice = () => inDialog(el, "[data-pay-invoice]");
    await expect.poll(invoice).not.toBeNull();
    const control = invoice()!.shadowRoot!.querySelector<HTMLElement>(
      "[data-full-invoice-instead]",
    )!;
    await userEvent.click(control);
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-ticket-view")?.saleId)
      .toBe("printed-sale");
    expect(api.getTransactionReceipt).toHaveBeenCalledExactlyOnceWith("printed-sale", {
      signal: expect.any(AbortSignal),
    });
    expect(splitAfterPrint).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
  });

  it.each([true, false])("Back cancels and Split reopens (orders: %s)", async (takesOrders) => {
    const { el, splitAfterPrint } = await openPrintedPay(false, takesOrders);
    await choosePayWay(el, "share");
    const reopen = reopenDialog(el);
    expect(reopen?.invoiceNumber).toBe("A/7");
    await reopen!.updateComplete;
    expect(text(reopen!.shadowRoot!.querySelector("[data-cancel-credit-scope]"))).toBe(
      "This cancels receipt A/7 and reopens the bill.",
    );
    const back = reopen!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-close]")!;
    expect(text(back)).toBe(t("action.back"));
    back.click();
    await expect.poll(() => reopenDialog(el)).toBeNull();
    expect(splitAfterPrint).not.toHaveBeenCalled();
    expect(tableOrder(el).orderId).toBe("wo-4");
    await choosePayWay(el, "share");
    await expect.poll(() => reopenDialog(el)).not.toBeNull();
    await reopenDialog(el)!.updateComplete;
    reopenDialog(el)!
      .shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!
      .click();
    await expect.poll(() => inDialog(el, "till-split-equally")).not.toBeNull();
    expect(splitAfterPrint.mock.calls).toEqual([
      ["wo-4", { signal: expect.any(AbortSignal), expectedRevision: printed.revision }],
    ]);
    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(sent()).toEqual([]);
  });

  it.each(["share", "contribution"] as const)(
    "never turns the whole bill to the guest once a printed bill is reopened for %s",
    async (way) => {
      const { el } = await openPrintedPay(false, true, true);
      const guest = () => dialog(el)?.shadowRoot?.querySelector("till-guest-bill") ?? null;
      await choosePayWay(el, way);
      await expect.poll(() => reopenDialog(el)).not.toBeNull();
      await reopenDialog(el)!.updateComplete;
      reopenDialog(el)!
        .shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!
        .click();
      if (way === "share") {
        await expect.poll(() => inDialog(el, "till-split-equally")).not.toBeNull();
        await splitAmong(el, 2, { guestAsked: true });
        await expect.poll(() => guest()?.share).toMatchObject({ guest: 1, guests: 2 });
        await skipGuestShare(el);
      } else {
        await expect.poll(() => dialog(el)?.balance?.workingOrderId).toBe("wo-5");
        await expect.poll(() => inDialog(el, "[data-amount-pay]")).not.toBeNull();
        await type(el, "amount", "30");
        await reviewAmount(el);
      }
      await flush(el);
      expect(guest()).toBeNull();
      await userEvent.click(await readyBillCharge(el));
      await expect.poll(() => sent()).toHaveLength(1);
      expect(sent()[0]).not.toHaveProperty("addedTip");
    },
  );

  it.each(["dishes", "bill", "balance"] as const)(
    "closes Pay on the cancelled bill when it cannot read the reopened %s",
    async (missing) => {
      const { el, splitAfterPrint } = await openPrintedPay();
      if (missing === "dishes") {
        const readLines = vi.mocked(api.getTabLines).getMockImplementation()!;
        vi.mocked(api.getTabLines).mockImplementation((id, options) =>
          id === "wo-5" ? Promise.reject(new TypeError("Failed to fetch")) : readLines(id, options),
        );
      }
      await choosePayWay(el, "share");
      await expect.poll(() => reopenDialog(el)).not.toBeNull();
      await reopenDialog(el)!.updateComplete;
      if (missing === "bill") vi.mocked(api.getPartyBills).mockResolvedValue([cancelled]);
      if (missing === "balance") {
        vi.mocked(api.getPartyBills).mockResolvedValue([
          cancelled,
          { ...successor, hasPayments: true, outstanding: "90.00" },
        ]);
        const readBalance = vi.mocked(api.getBillBalance).getMockImplementation()!;
        vi.mocked(api.getBillBalance).mockImplementation((id, options) =>
          id === "wo-5"
            ? Promise.reject(new TypeError("Failed to fetch"))
            : readBalance(id, options),
        );
      }
      reopenDialog(el)!
        .shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!
        .click();
      await expect.poll(() => reopenDialog(el)).toBeNull();
      expect(tableOrder(el).orderId).not.toBe("wo-4");
      expect(dialog(el)).toBeNull();
      expect(text(appRefusal(el))).toBe(t("table.reread_failed"));
      expect(splitAfterPrint).toHaveBeenCalledOnce();
      expect(sent()).toEqual([]);
    },
  );

  it.each([
    ["Split equally on a bill already reopened sends no reopen", "share", "till-split-equally"],
    [
      "An amount on a bill already reopened sends no reopen and offers no Separate receipt",
      "contribution",
      "[data-amount-pay]",
    ],
  ] as const)("%s", async (_, way, step) => {
    const again = { ...printed, status: "open" as const, reopened: true };
    const { el, splitAfterPrint } = await openPrintedPay(false, true, false, false, again);
    await choosePayWay(el, way);
    await expect.poll(() => inDialog(el, step)).not.toBeNull();
    expect(inDialog(el, "[data-amount-receipt] wt-segmented-control")).toBeNull();
    expect(reopenDialog(el)).toBeNull();
    expect(splitAfterPrint).not.toHaveBeenCalled();
    expect(tableOrder(el).orderId).toBe("wo-4");
  });

  it("shows the reopened bill paid, with no Pay, when another till pays it as its dishes are read", async () => {
    const { el, splitAfterPrint } = await openPrintedPay();
    const readLines = vi.mocked(api.getTabLines).getMockImplementation()!;
    const paidElsewhere = {
      ...successor,
      status: "settled" as const,
      outstanding: "0.00",
      hasPayments: true,
    };
    vi.mocked(api.getTabLines).mockImplementation(async (id, options) => {
      const listed = await readLines(id, options);
      if (id !== "wo-5") return listed;
      vi.mocked(api.getPartyBills).mockResolvedValue([cancelled, paidElsewhere]);
      return { ...listed, settled: true };
    });
    await choosePayWay(el, "share");
    await expect.poll(() => reopenDialog(el)).not.toBeNull();
    await reopenDialog(el)!.updateComplete;
    reopenDialog(el)!
      .shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!
      .click();
    await expect.poll(() => reopenDialog(el)).toBeNull();
    await flush(el, 20);

    expect(dialog(el)).toBeNull();
    expect(tableOrder(el).orderId).toBe("wo-5");
    expect(tableOrder(el).bills).toEqual([cancelled, paidElsewhere]);
    expect(appRefusal(el)).toBeNull();
    expect(splitAfterPrint).toHaveBeenCalledOnce();
    expect(sent()).toEqual([]);
  });

  it.each([
    [false, true],
    [true, true],
    [false, false],
  ])(
    "takes An amount on the reopened bill (lost reply: %s, takes orders: %s)",
    async (lostReply, takesOrders) => {
      const { el, splitAfterPrint } = await openPrintedPay(lostReply, takesOrders, false, true);
      await choosePayWay(el, "contribution");
      await expect.poll(() => reopenDialog(el)).not.toBeNull();
      await reopenDialog(el)!.updateComplete;
      reopenDialog(el)!
        .shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!
        .click();
      const receiptChoice = () => inDialog(el, "[data-amount-receipt] wt-segmented-control");
      await expect.poll(receiptChoice).toHaveProperty("value", "part");
      expect(tableOrder(el).orderId).toBe("wo-5");
      expect(splitAfterPrint).toHaveBeenCalledExactlyOnceWith("wo-4", {
        signal: expect.any(AbortSignal),
        expectedRevision: printed.revision,
      });

      await type(el, "amount", "30");
      await reviewAmount(el);
      const invoiceLine = inDialog(el, "[data-pay-invoice]");
      expect(text(invoiceLine?.shadowRoot?.querySelector("[data-pay-invoice-text]"))).toContain(
        "Example Trading SL",
      );
      expect(text(invoiceLine?.shadowRoot?.querySelector("[data-pay-receipt-language]"))).toContain(
        "Invoice in Spanish",
      );
      expect(invoiceLine?.shadowRoot?.querySelector("[data-change-invoice]") != null).toBe(
        takesOrders,
      );
      expect(invoiceLine?.shadowRoot?.querySelector("[data-change-receipt-language]") != null).toBe(
        takesOrders,
      );
      await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
      pastEarlyPress();
      await userEvent.click(inDialog(el, "[data-quiet-pay-card]")!);
      await expect
        .poll(() => vi.mocked(api.takeBillPayment).mock.calls)
        .toEqual([
          [
            "wo-5",
            expect.objectContaining({ kind: "contribution", amount: "30" }),
            expect.anything(),
          ],
        ]);
      expect(sent()[0]).not.toHaveProperty("ownReceipt");
    },
  );

  it("says another till changed the bill since Pay asked, and shows what it is now", async () => {
    const { el, splitAfterPrint } = await openPrintedPay();
    splitAfterPrint.mockImplementationOnce(async () => {
      vi.mocked(api.getPartyBills).mockResolvedValue([
        { ...printed, revision: 9, total: "110.00", outstanding: "110.00" },
      ]);
      vi.mocked(api.getBillBalance).mockResolvedValue(
        balanceOf({ status: "placed", total: "110.00", outstanding: "110.00" }),
      );
      throw { code: "working_order.out_of_date", status: 409 };
    });
    await choosePayWay(el, "share");
    const root = reopenDialog(el)!.shadowRoot!;
    await reopenDialog(el)!.updateComplete;
    await userEvent.click(root.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!);
    await expect
      .poll(() => root.querySelector("wt-form-actions")?.error)
      .toBe(codeMessage("working_order.out_of_date"));
    expect(splitAfterPrint).toHaveBeenCalledExactlyOnceWith("wo-4", {
      signal: expect.any(AbortSignal),
      expectedRevision: printed.revision,
    });
    await userEvent.click(root.querySelector<HTMLElement>("[data-cancel-credit-close]")!);
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("110.00");
  });

  it("keeps the printed bill when the reopen is refused for unserved dishes on a payments-only till", async () => {
    const { el, splitAfterPrint } = await openPrintedPay(false, false);
    splitAfterPrint.mockRejectedValueOnce({
      code: "bill.unserved_dishes",
      status: 409,
      dishes: [{ lineId: "l-1", dishName: "Steak", quantity: "1", released: true }],
      canStop: false,
    });
    await choosePayWay(el, "share");
    const root = reopenDialog(el)!.shadowRoot!;
    await reopenDialog(el)!.updateComplete;
    await userEvent.click(root.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!);
    await expect
      .poll(() => root.querySelector("wt-form-actions")?.error)
      .toBe("This bill cannot be reopened because this dish is not marked served: Steak.");
    expect(root.querySelector("[data-split-unserved]")).toBeNull();
    expect(root.querySelector("[data-split-stop-unserved]")).toBeNull();
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-cancel-credit-confirm]")
        ?.disabled,
    ).toBe(true);
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-cancel-credit-close]")
        ?.disabled,
    ).toBe(false);
    expect(tableOrder(el).orderId).toBe("wo-4");
    expect(splitAfterPrint).toHaveBeenCalledExactlyOnceWith("wo-4", {
      signal: expect.any(AbortSignal),
      expectedRevision: printed.revision,
    });
    expect(sent()).toEqual([]);
  });
});

describe("till-app: the next guest on a handheld", () => {
  const share: AllocationPreview = { ...wholeCard, applied: "40.00", charged: "40.00" };

  async function firstCashPayment(way: "share" | "contribution") {
    const paid = paymentOf({
      id: "first-cash",
      method: "cash",
      applied: "40.00",
      tendered: "40.00",
      change: "0.00",
      kind: way,
      shareOf: way === "share" ? 3 : null,
    });
    const balance = balanceOf({
      received: "40.00",
      outstanding: "80.00",
      payments: [paid],
    });
    const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
    const { el } = await mountApp(
      onPhone({
        getBillBalance,
        previewBillPayment: vi.fn().mockResolvedValue(cash("40.00", "0.00")),
        takeBillPayment: vi.fn().mockResolvedValue({ ...takenOf(paid, balance), balance }),
      }),
    );
    const order = await openPhoneTable(el);
    const billPath = location.pathname;
    await pressPaySheet(el, order);
    await choosePayWay(el, way);
    if (way === "share") await splitAmong(el, 3);
    else await type(el, "amount", "40");
    await choosePayMethod(el, "cash");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    getBillBalance.mockResolvedValue(balance);
    await takeCash(el, { tendered: "40" });
    await expect.poll(() => paidScreen(el)?.heading).toBe(t("paid.title"));
    expect(
      push.mock.calls
        .map(([, , url]) => new URL(String(url), location.origin).pathname)
        .filter((path) => path.endsWith("/paid")),
    ).toEqual([`${billPath}/payment/paid`]);
    expect(location.pathname).toBe(`${billPath}/payment/paid`);
    return { el, billPath };
  }

  it.each(["Browser Back", "Top Back", "Next"] as const)(
    "%s from Paid opens the next guest's share and leaves the cash payment recorded",
    async (back) => {
      const { el, billPath } = await firstCashPayment("share");
      if (back === "Browser Back") history.back();
      else if (back === "Top Back") {
        expect(paidScreen(el)?.backLabel).toBe(t("action.pay"));
        emit(paidScreen(el)!.shadowRoot!.querySelector("wt-top-bar")!, "wt-back");
      } else await press(el, "[data-pay-next]");
      const sharePath = `${billPath}/payment/share`;
      await expect.poll(() => location.pathname).toBe(sharePath);
      await flush(el);
      await skipGuestShare(el);
      await expect
        .poll(
          () =>
            dialog(el)?.shadowRoot?.querySelector<WtTopBar>("[data-quiet-pay] wt-top-bar")?.heading,
        )
        .toBe("Guest 2 of 3");
      expect(dialog(el)?.balance?.outstanding).toBe("80.00");
      expect(dialog(el)?.balance?.payments.map(({ id }) => id)).toEqual(["first-cash"]);
      expect(api.takeBillPayment).toHaveBeenCalledOnce();

      if (back === "Browser Back") {
        const replace = vi.spyOn(history, "replaceState");
        onTestFinished(() => replace.mockRestore());
        history.forward();
        await expect.poll(() => replace.mock.calls.length).toBe(1);
        expect(location.pathname).toBe(sharePath);
        expect(paidScreen(el)).toBeNull();
      }
      history.back();
      await expect.poll(() => location.pathname).toBe(`${billPath}/payment/split`);
      expect(inDialog(el, "till-split-equally")).not.toBeNull();
    },
  );

  async function paidShareWithRefund() {
    const { getBillBalance: refundBalance, getTenderRefundAcknowledgment } = completedBillRefund();
    const [refundedPayment] = (await refundBalance("wo-4")).payments;
    const earlierPayment = { ...refundedPayment!, applied: "4.00", tendered: "4.00", left: "3.00" };
    const getBillBalance = vi
      .fn()
      .mockResolvedValue(
        balanceOf({ received: "3.00", outstanding: "117.00", payments: [earlierPayment] }),
      );
    const paid = paymentOf({
      id: "first-cash",
      applied: "39.00",
      tendered: "39.00",
      kind: "share",
      shareOf: 3,
    });
    const balance = balanceOf({
      received: "42.00",
      outstanding: "78.00",
      payments: [earlierPayment, paid],
    });
    const { el } = await mountApp(
      onPhone({
        getBillBalance,
        getTenderRefundAcknowledgment,
        refundBillPayment: vi.fn(),
        previewBillPayment: vi.fn().mockResolvedValue(cash("39.00", "0.00")),
        takeBillPayment: vi.fn(async () => {
          getBillBalance.mockResolvedValue(balance);
          return takenOf(paid, balance);
        }),
      }),
    );
    const order = await openPhoneTable(el);
    const billPath = location.pathname;
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "cash");
    await takeCash(el, { tendered: "39" });
    const paidPath = billPath + "/payment/paid";
    await expect.poll(() => location.pathname).toBe(paidPath);
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    const back = page.elementLocator(paidScreen(el)!).getByRole("button", {
      name: t("action.pay"),
      exact: true,
    });
    await expect.poll(() => back.element().matches(":focus")).toBe(true);
    return { el, billPath, paidPath, earlierPayment, balance, getBillBalance };
  }

  it("browser Back and Escape return from an acknowledgment to the same guest's Paid screen", async () => {
    const { el, billPath, paidPath } = await paidShareWithRefund();
    const link = () => paidScreen(el)?.querySelector('[data-payment-refund-ack="refund-1"]');
    const acknowledgment = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    for (const close of [() => history.back(), () => userEvent.keyboard("{Escape}")]) {
      await expect.poll(() => link()).toBeVisible();
      push.mockClear();
      await userEvent.click(link()!);
      await expect.poll(acknowledgment).not.toBeNull();
      expect(push).toHaveBeenCalledOnce();
      expect(location.pathname).toBe(billPath + "/payment/refund-acknowledgment");
      await close();
      await expect.poll(() => location.pathname).toBe(paidPath);
      await expect.poll(acknowledgment).toBeNull();
      expect(paidScreen(el)?.heading).toBe(t("paid.title"));
      expect(paidScreen(el)?.subtitle).toContain(money("78.00"));
      await paidScreen(el)?.updateComplete;
      await expect.poll(() => link()?.matches(":focus-within")).toBe(true);
    }

    await press(el, "[data-pay-next]");
    await expect.poll(() => location.pathname).toBe(billPath + "/payment/share");
    await expect
      .poll(
        () =>
          dialog(el)?.shadowRoot?.querySelector<WtTopBar>("[data-quiet-pay] wt-top-bar")?.heading,
      )
      .toBe("Guest 2 of 3");
    expect(api.takeBillPayment).toHaveBeenCalledOnce();
  });

  it.each([false, true])("Refund retires Paid (reply during Back: %s)", async (duringBack) => {
    const { el, billPath, paidPath, earlierPayment, balance, getBillBalance } =
      await paidShareWithRefund();
    const recorded = {
      ...earlierPayment.refunds[0]!,
      id: "refund-2",
      submissionId: "refund-submission-2",
      appliedAmount: "3.00",
    };
    const after = {
      ...balance,
      received: "39.00",
      outstanding: "81.00",
      payments: [
        { ...earlierPayment, left: "0.00", refunds: [...earlierPayment.refunds, recorded] },
        balance.payments[1]!,
      ],
    };
    const recording = deferred<void>();
    vi.mocked(api.refundBillPayment).mockImplementationOnce(async () => {
      await recording.promise;
      getBillBalance.mockResolvedValue(after);
      return { replayed: false, refund: recorded, balance: after };
    });
    const action = () => paidScreen(el)!.querySelector('[data-payment-refund="pay-1"]')!;
    const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    if (!duringBack) {
      await userEvent.click(action());
      await expect.poll(refund).not.toBeNull();
      history.back();
      await expect.poll(refund).toBeNull();
      expect(location.pathname).toBe(paidPath);
      expect(paidScreen(el)?.heading).toBe(t("paid.title"));
    }
    await userEvent.click(action());
    await expect.poll(refund).not.toBeNull();
    expect(location.pathname).toBe(billPath + "/payment/refund");
    emit(refund()!, "bill-refund-continue", {
      appliedAmount: "3.00",
      tipAmount: "0.00",
      reason: "Charged twice",
    });
    if (duringBack) {
      await expect.poll(() => refund()?.busy).toBe(true);
      const go = vi.spyOn(history, "go").mockImplementationOnce(() => {});
      onTestFinished(() => go.mockRestore());
      history.back();
      await expect.poll(() => go.mock.calls[0]?.[0]).toBe(1);
    }
    recording.resolve();
    await expect.poll(refund).toBeNull();
    if (duringBack) history.go(1);
    expect(paidScreen(el)).toBeNull();
    await expect.poll(() => location.pathname).toBe(billPath + "/payment/share");
    history.back();
    await expect.poll(() => location.pathname).toBe(billPath + "/payment/split");
  });

  it("Back to Table leaves Pay from Paid", async () => {
    const { el, billPath } = await firstCashPayment("share");
    await userEvent.click(paidScreen(el)!.shadowRoot!.querySelector("[data-pay-close]")!);
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).toBe(billPath);
  });

  it("changing the guest count from Paid leaves Pay directly under Split", async () => {
    const { el, billPath } = await firstCashPayment("share");
    const go = vi.spyOn(history, "go");
    onTestFinished(() => go.mockRestore());
    await press(el, "[data-paid-change-count]");
    await expect.poll(() => location.pathname).toBe(`${billPath}/payment/split`);
    expect(go).not.toHaveBeenCalled();
    history.back();
    await expect.poll(() => location.pathname).toBe(`${billPath}/payment/pay`);
    expect(inDialog(el, "till-split-equally")).toBeNull();
    expect(paidScreen(el)).toBeNull();
  });

  it.each(["Escape", "Pay the rest"] as const)(
    "%s from a paid contribution opens Whole bill for the remainder",
    async (exit) => {
      const { el, billPath } = await firstCashPayment("contribution");
      if (exit === "Escape") await userEvent.keyboard("{Escape}");
      else await press(el, "[data-pay-next]");
      await expect.poll(() => location.pathname).toBe(`${billPath}/payment/pay`);
      await expect.poll(() => paidScreen(el)).toBeNull();
      expect(inDialog(el, '[data-quiet-pay-way="whole"]')).toHaveProperty("selected", true);
      expect(dialog(el)?.balance?.outstanding).toBe("80.00");
      expect(api.takeBillPayment).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["received", "card"],
    ["pending", "card"],
    ["received", "cash"],
  ] as const)(
    "after a share paid %s by %s, the next guest's Pay hides the bill's payments while they are the split's own",
    async (state, method) => {
      const paid = paymentOf({
        method,
        entry: method === "card" ? "reader" : null,
        applied: "40.00",
        tendered: method === "card" ? null : "40.00",
        change: method === "card" ? null : "0.00",
        kind: "share",
        shareOf: 3,
        state,
      });
      const held =
        state === "pending"
          ? { reserved: "40.00", outstanding: "80.00" }
          : { received: "40.00", outstanding: "80.00" };
      const after = balanceOf({ ...held, payments: [paid] });
      const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
      const { el } = await mountApp(
        onPhone({
          getBillBalance,
          previewBillPayment: vi
            .fn()
            .mockResolvedValue(method === "card" ? share : cash("40.00", "0.00")),
          takeBillPayment: vi.fn().mockResolvedValue({
            ...takenOf(paid, held),
            balance: after,
            ...(state === "pending" ? { outcome: "timeout" } : {}),
          }),
        }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await choosePayWay(el, "share");
      await splitAmong(el, 3);
      getBillBalance.mockResolvedValue(after);
      if (method === "card") {
        await choosePayMethod(el, "card");
        await takeBillPaymentFromDialog(el);
      } else {
        await takeCash(el, { tendered: "40" });
      }
      await vi.waitFor(() => expect(inDialog(el, "[data-pay-next]")).not.toBeNull());

      await press(el, "[data-pay-next]");

      expect(
        dialog(el)!.shadowRoot!.querySelector<WtTopBar>("[data-quiet-pay] wt-top-bar")!.heading,
      ).toBe("Guest 2 of 3");
      expect(inDialog(el, "[data-pay-payments]")).toBeNull();
    },
  );

  it("after the first of three shares, Paid offers the second, which previews a share among two", async () => {
    const { el } = await mountApp(
      onPhone({
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi
          .fn()
          .mockResolvedValue(
            takenOf(
              { method: "card", entry: "reader", applied: "40.00", tip: "0.00", change: null },
              { received: "40.00", outstanding: "80.00" },
            ),
          ),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);

    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-next]"))).toBe(nextGuestLabel("Guest 2", money("40.00"))),
    );
    expect(paidScreen(el)!.sentence).toBe(t("paid.by_card").replace("{amount}", money("40.00")));
    expect(inDialog(el, "till-pay-equipment")).toBeNull();

    await press(el, "[data-pay-next]");
    expect(
      dialog(el)!.shadowRoot!.querySelector<WtTopBar>("[data-quiet-pay] wt-top-bar")!.heading,
    ).toBe("Guest 2 of 3");
    expect(await rowSummary(el)).toContain("Lector 2");
    await expect
      .poll(() => vi.mocked(api.previewBillPayment).mock.calls.at(-1)![1])
      .toMatchObject({
        kind: "share",
        shareOf: 2,
      });
  });

  it("a card still at the reader warns, and the screen between guests offers the next guest by name and share", async () => {
    const { el } = await mountApp(
      onPhone({
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockResolvedValue({
          ...takenOf(
            { method: "card", entry: "reader", applied: "40.00", state: "pending", change: null },
            { reserved: "40.00", outstanding: "80.00" },
          ),
          outcome: "timeout",
        }),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);

    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-taken]"))).toBe(
        t("bill_pay.uncertain").replace("{amount}", money("40.00")),
      ),
    );
    expect(text(inDialog(el, "[data-pay-next]"))).toBe(nextGuestLabel("Guest 2", money("40.00")));
    expect(inDialog(el, "[data-pay-taken-reader]")).toBeNull();
    expect(paymentStart(el)).toBeNull();
  });

  it("three equal shares paid in turn offer the second, then the third, of three", async () => {
    const shareOf = (applied: string, outstanding: string) =>
      takenOf(
        { method: "card", entry: "reader", applied, tip: "0.00", change: null },
        { total: "120.00", received: (120 - Number(outstanding)).toFixed(2), outstanding },
      );
    const { el } = await mountApp(
      onPhone({
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi
          .fn()
          .mockResolvedValueOnce(shareOf("40.00", "80.00"))
          .mockResolvedValueOnce(shareOf("40.00", "40.00"))
          .mockResolvedValueOnce(shareOf("40.00", "0.00")),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-next]"))).toBe(nextGuestLabel("Guest 2", money("40.00"))),
    );

    await press(el, "[data-pay-next]");
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-next]"))).toBe(nextGuestLabel("Guest 3", money("40.00"))),
    );

    await press(el, "[data-pay-next]");
    await expect
      .poll(() => vi.mocked(api.previewBillPayment).mock.calls.at(-1)![1])
      .toMatchObject({
        kind: "share",
        shareOf: 1,
      });
  });

  it.each([
    ["a phone", true],
    ["a till", false],
  ])(
    "on %s, Paid prints the share's slip once, and the last guest still opens the receipt",
    async (_, phone) => {
      const paidCash = (id: string, outstanding: string, invoice?: TillSaleResult) =>
        takenOf(
          { id, method: "cash", entry: null, applied: "40.00", tendered: "40.00", change: "0.00" },
          { total: "120.00", received: (120 - Number(outstanding)).toFixed(2), outstanding },
          invoice,
        );
      const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
      const stubs = {
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [
            roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]),
            roleOf("card_terminal", SECOND_READER, [SECOND_READER]),
          ],
        }),
        previewBillPayment: vi.fn().mockResolvedValue(cash("40.00", "0.00")),
        takeBillPayment: vi
          .fn()
          .mockResolvedValueOnce(paidCash("share-1", "80.00"))
          .mockResolvedValueOnce(paidCash("share-2", "40.00"))
          .mockResolvedValueOnce(paidCash("share-3", "0.00", saleOf("120.00"))),
        printPaymentSlip,
      };
      const { el } = await mountApp(phone ? onPhone(stubs) : stubs);
      const order = phone ? await openPhoneTable(el) : await openTable(el);
      await pressPaySheet(el, order);
      await choosePayWay(el, "share");
      await splitAmong(el, 3);
      const payCash = async () => {
        await choosePayMethod(el, "cash");
        await takeCash(el, { tendered: "40" });
      };
      await payCash();
      await vi.waitFor(() => expect(paidScreen(el)?.label).toBe("Guest 1 paid"));

      await press(el, "[data-print-payment-slip]");
      await vi.waitFor(() =>
        expect(text(paidScreen(el)?.shadowRoot?.querySelector("[data-payment-slip-queued]"))).toBe(
          t("payment_slip.queued"),
        ),
      );
      expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
      expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "share-1");

      await press(el, "[data-pay-next]");
      await payCash();
      await vi.waitFor(() => expect(paidScreen(el)?.label).toBe("Guest 2 paid"));
      await press(el, "[data-pay-next]");
      await payCash();
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(dialog(el)).toBeNull();
      expect(sent().map(({ kind, shareOf }) => ({ kind, shareOf }))).toEqual([
        { kind: "share", shareOf: 3 },
        { kind: "share", shareOf: 2 },
        { kind: "share", shareOf: 1 },
      ]);
    },
  );
});

describe("till-app: Finish table refused from the ⋮ on a handheld opened from the floor", () => {
  it("shows the refusal, Take payment and the separate Bill action in the window at 390x844", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 844);
    try {
      const { el } = await mountApp(
        onPhone({
          getTablesState: vi
            .fn()
            .mockResolvedValue([heldTable({ outstanding: "148.50", billCount: 2 })]),
          getPartyBills: vi.fn().mockResolvedValue([
            billOf(),
            billOf({
              workingOrderId: "wo-5",
              billNumber: 2,
              total: "28.50",
              outstanding: "28.50",
            }),
          ]),
          finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
        }),
      );
      const order = await openTable(el);
      await resized(order);
      expect(order.shadowRoot!.querySelector("[data-draft-pane]")!.checkVisibility()).toBe(true);
      expect(shownView(order)).toBe("order");

      await openPartyMenu(order);
      await userEvent.click(inOrder(order, "[data-party-menu] [data-finish-table]")!);
      await flush(el);

      expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(1);
      const refusal = inOrder(order, "[data-finish-refusal]")!;
      expect(refusal).not.toBeNull();
      expect(refusal.checkVisibility()).toBe(true);
      expect(text(refusal.querySelector("span"))).toBe(codeMessage("party.bill_outstanding"));
      expect(inOrder(order, "[data-finish-refusal] [data-take-payment]")!.checkVisibility()).toBe(
        true,
      );
      expect(refusal.querySelector(".finish-refusal-actions span")).toBeNull();
      await expect
        .poll(() => {
          const box = refusal.getBoundingClientRect();
          // scrollIntoView leaves the box's fractional offset, under a pixel past the edge.
          return box.top >= 0 && Math.round(box.bottom) <= innerHeight;
        })
        .toBe(true);
      await openTableMenu(order);
      const record = inOrder(order, '[data-table-menu] [data-action="close-without-paying"]')!;
      await slidIn(actionSheetPart(inOrder(order, "[data-table-menu]")!.shadowRoot!));
      expect(record.checkVisibility()).toBe(true);
      const box = record.getBoundingClientRect();
      expect(box.top >= 0 && Math.round(box.bottom) <= innerHeight).toBe(true);
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });
});

describe("a parked counter bill from Find a bill", () => {
  const draughtBeer = {
    id: "cana",
    menuItemId: "offer-cana",
    menuId: "cat-default",
    name: spanishBeer,
    pricingUnit: "each" as const,
    unitPrice: "9.90",
    category: null,
    allergens: null,
  };
  const parked = billRow({
    workingOrderId: "wo-parked",
    orderStatus: "open",
    partyId: null,
    collectionStatus: null,
    state: "unpaid",
    total: "9.90",
    paid: "0.00",
    stillOwed: "9.90",
  });
  const partPaid = billRow({
    workingOrderId: "wo-parked",
    orderStatus: "open",
    partyId: null,
    collectionStatus: null,
    state: "part-paid",
    total: "9.90",
    paid: "5.00",
    stillOwed: "4.90",
  });
  const stage = (el: TillApp) => (el as unknown as { stage: string }).stage;
  const counterLines = (el: TillApp) => (el as unknown as { counterLines: unknown }).counterLines;
  const noCounterTill = {
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
  };
  const counterScreen = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement & { store: { id: string; lines: unknown[] } }>(
      "till-counter-screen",
    );

  async function openRow(
    row: BillRow,
    device: Record<string, unknown>,
    payments: BillPaymentView[] = [],
    order: Record<string, unknown> = {},
    over: Record<string, unknown> = {},
  ) {
    const { el } = await mountApp({
      ...device,
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([row])),
      getFindBill: vi.fn().mockResolvedValue(row),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-parked" },
          note: null,
          revision: 0,
          ownerRevision: 1,
        },
        id: "wo-parked",
        orderNumber: 42,
        label: spanishGuestName,
        revision: 1,
        discounts: [],
        lines: [
          {
            workingOrderLineId: "l1",
            menuItemId: "offer-cana",
            quantity: "1.000",
            product: draughtBeer,
          },
        ],
        ...order,
      }),
      getTabLines: vi.fn().mockResolvedValue({
        revision: 1,
        lines: [line({ id: "l1", lineNo: 1, name: spanishBeer, unitPriceGross: "9.90" })],
      }),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          workingOrderId: "wo-parked",
          total: "9.90",
          received: row.paid,
          outstanding: row.stillOwed,
          payments,
        }),
      ),
      previewBillPayment: vi.fn().mockResolvedValue(cash(row.stillOwed, "0.00")),
      takeBillPayment: vi.fn().mockResolvedValue(
        takenOf(
          { method: "cash", applied: row.stillOwed, tendered: row.stillOwed, change: "0.00" },
          {
            workingOrderId: "wo-parked",
            total: "9.90",
            received: "9.90",
            outstanding: "0.00",
            status: "settled",
          },
          { ...saleOf("9.90"), invoiceNumber: "F-PARKED" },
        ),
      ),
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValue({ status: "done", jobId: "job-1", canRetry: false }),
      getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
      ...over,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
    await flush(el);
    return el;
  }

  /** Cash for what the bill owes: a handheld picks it, a till types what was handed over. */
  async function payCash(el: TillApp, owed: string) {
    if (inDialog(el, 'input[name="method"][value="cash"]') !== null)
      await choosePayMethod(el, "cash");
    if (inDialog(el, '.pay-amount-entry wt-price-input[name="tendered"]') !== null)
      await type(el, "tendered", owed);
    await takeBillPaymentFromDialog(el);
  }

  /** Signs out and in again; the basket is empty when the sign-in reads the default zone's offers. */
  async function signInAgain(el: TillApp) {
    emit(shell(el), "logout");
    await flush(el);
    vi.mocked(api.listDefaultZoneOffers).mockClear();
    vi.mocked(api.listZoneOffers).mockClear();
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
  }

  function expectEmptied(el: TillApp) {
    expect(stage(el)).toBe("order");
    expect(counterLines(el)).toBeNull();
    expect(floor(el).checkVisibility()).toBe(true);
  }

  const devices = [
    ["a handheld", onPhone()],
    ["a till with no counter zones", noCounterTill],
  ] as const;

  it.each([
    ["a handheld on Floor with a permitted Counter", onFloorWithCounter(), "whole", ""],
    // A till's pay window offers no whole-bill way; a contribution of what is owed sends the same.
    ["a till with no counter zones", noCounterTill, "contribution", "9.90"],
  ] as const)(
    "on %s, a parked bill opens the pay window on paying all of it, and cash pays it once and shows the ticket",
    async (_, device, way, amount) => {
      const el = await openRow(parked, device);
      await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
      expect(inDialog(el, 'input[name="way"]:checked')).toHaveProperty("value", way);
      expect(dialog(el)!.amount).toBe(amount);
      await payCash(el, "9.90");
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(api.takeBillPayment).toHaveBeenCalledTimes(1);
      expect(vi.mocked(api.takeBillPayment).mock.calls[0]![0]).toBe("wo-parked");
      expect(sent()[0]).toMatchObject({ method: "cash" });
      expect(documentChoice(el)!.result.invoiceNumber).toBe("F-PARKED");
    },
  );

  it.each(devices)(
    "on %s, the parked amount keypad returns the chosen amount to Pay",
    async (_, device) => {
      const el = await openRow(parked, device);
      await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("9.90");
      await choosePayWay(el, "contribution");
      expect(inDialog(el, "[data-amount-pay] till-numeric-pad")).not.toBeNull();
      expect(inDialog(el, "[data-amount-pay] wt-top-bar")).toHaveProperty(
        "subtitle",
        `${spanishGuestName} · ${money("9.90")} to pay`,
      );
      await type(el, "amount", "3.50");
      const receipt = () => inDialog(el, "[data-amount-receipt] wt-segmented-control")!;
      emit(receipt(), "wt-change", { value: "separate" });
      await reviewAmount(el);
      expect(text(inDialog(el, "[data-pay-scope]"))).toContain(money("3.50"));
      expect(inDialog(el, '[name="amount"]')).toBeNull();
      await choosePayWay(el, "contribution");
      expect(inDialog(el, '[data-amount-pay] [name="amount"]')).toHaveProperty("value", "3.50");
      expect(receipt()).toHaveProperty("value", "separate");
      emit(receipt(), "wt-change", { value: "part" });
      await type(el, "amount", "5.00");
      await pressBack(el);
      await discardUnsavedLeave(el);
      await expect.poll(() => inDialog(el, "[data-pay-way]")).not.toBeNull();
      expect(inDialog(el, 'input[name="way"]:checked')).toHaveProperty("value", "contribution");
      expect(dialog(el)?.shadowRoot?.activeElement).toBe(
        inDialog(el, 'input[value="contribution"]'),
      );
      await choosePayWay(el, "contribution");
      expect(inDialog(el, '[data-amount-pay] [name="amount"]')).toHaveProperty("value", "3.50");
      expect(receipt()).toHaveProperty("value", "separate");
      expect(api.takeBillPayment).not.toHaveBeenCalled();
    },
  );

  it.each(devices)(
    "on %s, one Back after accepting the parked keypad amount leaves Pay",
    async (_, device) => {
      const el = await openRow(parked, device);
      await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("9.90");
      await choosePayWay(el, "contribution");
      await type(el, "amount", "3.50");
      await reviewAmount(el);
      await expect.poll(() => inDialog(el, "[data-pay-way]")).not.toBeNull();
      const payPath = location.pathname;
      expect(payPath).toMatch(/\/payment\/pay$/);
      await pressBack(el);
      await expect.poll(() => dialog(el)).toBeNull();
      await expect.poll(() => location.pathname).toBe(payPath.replace("/payment/pay", ""));
    },
  );

  it.each(devices)(
    "on %s, a double press on the parked keypad's Pay keeps the amount and leaves Pay open",
    async (_, device) => {
      const el = await openRow(parked, device);
      await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("9.90");
      await choosePayWay(el, "contribution");
      await type(el, "amount", "3.50");
      const go = history.go.bind(history);
      const held = vi.spyOn(history, "go").mockImplementation(() => {});
      onTestFinished(() => held.mockRestore());

      await userEvent.dblClick(inDialog(el, "[data-amount-continue]")!);
      await flush(el);
      const moves = [...held.mock.calls];
      held.mockRestore();
      for (const [delta] of moves) go(delta);

      await expect.poll(() => location.pathname).not.toMatch(/\/amount$/);
      await flush(el, 6);
      expect(location.pathname).toMatch(/\/payment\/pay$/);
      expect(text(inDialog(el, "[data-pay-scope]"))).toContain(money("3.50"));
      const errors = [
        ...dialog(el)!.shadowRoot!.querySelectorAll<HTMLElement & { error?: string }>("[name]"),
      ]
        .map((field) => field.error)
        .filter(Boolean);
      expect(errors).toEqual([]);
      expect(api.previewBillPayment).not.toHaveBeenCalled();
      expect(api.takeBillPayment).not.toHaveBeenCalled();
    },
  );

  it("Back from the parked amount keypad keeps Whole bill selected on a handheld", async () => {
    const el = await openRow(parked, onPhone());
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("9.90");
    await choosePayWay(el, "contribution");
    await type(el, "amount", "3.50");
    emit(inDialog(el, "[data-amount-pay] wt-top-bar")!, "wt-back");
    await expect
      .poll(() => inDialog(el, 'input[name="way"]:checked'))
      .toHaveProperty("value", "whole");
    await choosePayWay(el, "contribution");
    expect(inDialog(el, '[data-amount-pay] [name="amount"]')).toHaveProperty("value", "");
  });

  it("keeps Defer payment in handheld Pay from Find a bill and returns there on Cancel", async () => {
    const el = await openRow(
      parked,
      onPhone({}, { capabilities: [...phoneCapabilities, "close-deferred"] }),
    );
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("9.90");
    expect(inDialog(el, "[data-pay-deferred]")).not.toBeNull();
    inDialog(el, "[data-pay-deferred]")!.click();
    await flush(el);
    expect(dialog(el)).toBeNull();
    const close = el.shadowRoot!.querySelector("till-deferred-close-dialog")!;
    expect(close.bill).toMatchObject({ total: "9.90" });
    emit(close, "deferred-close-cancel");
    await expect.poll(() => dialog(el)?.balance?.workingOrderId).toBe("wo-parked");
    expect(inDialog(el, "[data-pay-deferred]")).not.toBeNull();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  });

  it("retries a failed equipment read without picking the free reader", async () => {
    const getDeviceEquipment = vi.fn().mockRejectedValue({ status: 500 });
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentWith(SECOND_READER));
    const el = await openRow(parked, onPhone({ getDeviceEquipment, setDeviceEquipment }));
    await expect.poll(() => dialog(el)).toBeTruthy();
    await choosePayMethod(el, "card");
    const row = inDialog(el, "till-pay-equipment")!.shadowRoot!;
    const retry = () => row.querySelector<HTMLElement>("[data-first-read-retry]");
    await expect.poll(retry).toBeTruthy();
    getDeviceEquipment.mockResolvedValue(equipmentWith(null));
    retry()!.click();
    await expect
      .poll(() => row.querySelector('wt-combobox[name="receiptPrinterId"]'))
      .toHaveProperty("value", BAR_PRINTER.id);
    expect(retry()).toBeNull();
    expect(setDeviceEquipment).not.toHaveBeenCalled();
  });

  it("on a handheld, a counter bill's pay window keeps the folded row and draws no device sheet", async () => {
    const el = await openRow(parked, onPhone());
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await choosePayMethod(el, "card");

    expect(inDialog(el, "[data-quiet-pay]")).toBeNull();
    expect(deviceSheet(el)).toBeNull();
    expect(inDialog(el, "till-pay-equipment")).not.toBeNull();
  });

  it("a window over full Pay from Find a bill closes before Pay", async () => {
    const el = await openRow(partPaid, onPhone());
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("4.90");
    const parent = location.pathname;
    emit(shell(el), "open-problem-report", { opener: shell(el) });
    const reportRoot = el.shadowRoot!.querySelector("till-problem-report")!.shadowRoot!;
    await expect.poll(() => openDialogs(reportRoot)).toHaveLength(1);
    await flush(el, 6);
    await expect.poll(() => location.pathname).toBe(parent + "/window/1");
    await pressBack(el);
    await expect.poll(() => location.pathname).toBe(parent);
    await expect.poll(() => openDialogs(reportRoot)).toHaveLength(0);
    expect(dialog(el)).not.toBeNull();
  });
  it("Back from QR keeps the full Pay form opened from Find a bill", async () => {
    const el = await openRow(partPaid, onPhone());
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("4.90");
    await type(el, "amount", "3.50");

    await checkQrReturnToPay(el);
  });

  it("Escape from Take the next returns to separate phone Counter Pay", async () => {
    const el = await openRow(partPaid, onPhone());
    const payPath = location.pathname;
    expect(payPath).toMatch(/^\/app\/.*\/payment\/pay$/);
    const paid = paymentOf({
      id: "counter-cash",
      method: "cash",
      kind: "contribution",
      applied: "2.00",
      tendered: "2.00",
      change: "0.00",
    });
    const balance = balanceOf({
      workingOrderId: "wo-parked",
      total: "9.90",
      received: "7.00",
      outstanding: "2.90",
      payments: [paid],
    });
    vi.mocked(api.previewBillPayment).mockResolvedValue(cash("2.00", "0.00"));
    vi.mocked(api.takeBillPayment).mockResolvedValue({ ...takenOf(paid, balance), balance });
    await choosePayWay(el, "contribution");
    await type(el, "amount", "2");
    await choosePayMethod(el, "cash");
    vi.mocked(api.getBillBalance).mockResolvedValue(balance);
    await takeCash(el, { tendered: "2" });
    await expect.poll(() => inDialog(el, "[data-pay-next]")).not.toBeNull();
    expect(location.pathname).toBe(payPath.replace(/pay$/, "paid"));

    await userEvent.keyboard("{Escape}");
    await expect.poll(() => location.pathname).toBe(payPath);
    expect(inDialog(el, "[data-pay-next]")).toBeNull();
    expect(dialog(el)?.balance?.outstanding).toBe("2.90");
    expect(api.takeBillPayment).toHaveBeenCalledOnce();
  });

  const acknowledgment = (el: TillApp) =>
    el.shadowRoot!.querySelector("till-refund-acknowledgment");
  const refundLink = '[data-payment-refund-ack="counter-refund"]';

  async function openPartPaidWithRefund(overrides: Record<string, unknown> = {}) {
    const refund: BillRefundView = {
      id: "counter-refund",
      paymentId: "pay-1",
      submissionId: "refund-submission",
      appliedAmount: "1.00",
      tipAmount: "0.00",
      reason: "Charged twice",
      state: "completed",
      createdAt: "2026-09-30T20:10:00.000Z",
      completedAt: "2026-09-30T20:10:00.000Z",
    };
    const getTenderRefundAcknowledgment = vi.fn().mockResolvedValue({
      parent: "bill",
      workingOrderId: "wo-parked",
      paymentReference: refund.paymentId,
      refund,
      printQueued: false,
      issuer: { venueName: "Venue", nif: "61000002T" },
      customerName: null,
      method: "cash",
      last4: null,
    });
    const el = await openRow(partPaid, onPhone({ getTenderRefundAcknowledgment, ...overrides }), [
      paymentOf({ applied: "6.00", tendered: "6.00", left: "5.00", refunds: [refund] }),
    ]);
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("4.90");
    return el;
  }

  it("Back and Cancel from Counter Refund leave the Pay amount alone", async () => {
    const el = await openPartPaidWithRefund();
    await type(el, "amount", "3.50");
    const payPath = location.pathname;
    const action = '[data-payment-refund="pay-1"]';
    const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    const refundAmount = () =>
      refund()!
        .shadowRoot!.querySelector("wt-price-input[name=amount]")!
        .shadowRoot!.querySelector("input")!;
    const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    const open = async () => {
      await press(el, action);
      await expect.poll(refund).not.toBeNull();
      expect(location.pathname).toBe(payPath.replace(/pay$/, "refund"));
    };
    const answer = async (choice: "keep" | "discard") => {
      await expect.poll(() => question().open).toBe(true);
      await userEvent.click(question().shadowRoot!.querySelector(`[data-choice=${choice}]`)!);
    };
    const expectPay = async () => {
      await expect.poll(refund).toBeNull();
      expect(question().open).toBe(false);
      expect(location.pathname).toBe(payPath);
      expect(inDialog(el, '[name="amount"]')).toHaveProperty("value", "3.50");
    };

    await open();
    history.back();
    await expectPay();
    await open();
    await userEvent.fill(page.elementLocator(refundAmount()), "2.50");
    history.back();
    await answer("keep");
    await expect.poll(() => question().open).toBe(false);
    expect(location.pathname).toBe(payPath.replace(/pay$/, "refund"));
    expect(refundAmount().value).toBe("2.50");
    await userEvent.click(refund()!.shadowRoot!.querySelector("[data-refund-close]")!);
    await expectPay();

    await open();
    await userEvent.fill(page.elementLocator(refundAmount()), "2.50");
    history.back();
    await answer("discard");
    await expectPay();
  });

  it("a Counter refund reply during Back keeps the Pay draft for its own discard choice", async () => {
    const recording = deferred<void>();
    const refundBillPayment = vi.fn(async () => {
      await recording.promise;
      const before = await api.getBillBalance("wo-parked");
      const payment = before.payments[0]!;
      const refund = { ...payment.refunds[0]!, id: "refund-2", appliedAmount: "5.00" };
      const balance = {
        ...before,
        received: "0.00",
        outstanding: "9.90",
        payments: [{ ...payment, left: "0.00", refunds: [...payment.refunds, refund] }],
      };
      vi.mocked(api.getBillBalance).mockResolvedValue(balance);
      return { refund, balance };
    });
    const el = await openPartPaidWithRefund({ refundBillPayment });
    await type(el, "amount", "3.50");
    const payPath = location.pathname;
    await press(el, '[data-payment-refund="pay-1"]');
    const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    await expect.poll(refund).not.toBeNull();
    expect(location.pathname).toBe(payPath.replace(/pay$/, "refund"));
    emit(refund()!, "bill-refund-continue", {
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Charged twice",
    });
    await expect.poll(() => refund()?.busy).toBe(true);
    const go = vi.spyOn(history, "go").mockImplementationOnce(() => {});
    onTestFinished(() => go.mockRestore());
    history.back();
    await expect.poll(() => go.mock.calls[0]?.[0]).toBe(1);
    recording.resolve();
    await expect.poll(refund).toBeNull();
    history.go(1);
    await expect.poll(() => new URL(navigationGuardFor(window)!.href).pathname).toBe(payPath);
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("9.90");
    expect(location.pathname).toBe(payPath);
    expect(refundBillPayment).toHaveBeenCalledOnce();

    expect(inDialog(el, '[name="amount"]')).toHaveProperty("value", "3.50");
    history.back();
    const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question().open).toBe(true);
    await userEvent.click(question().shadowRoot!.querySelector("[data-choice=discard]")!);
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).toBe(payPath.replace(/\/payment\/pay$/, ""));
    expect(question().open).toBe(false);
  });

  it("Back and Escape from a refund acknowledgment return to separate Counter Pay", async () => {
    const el = await openPartPaidWithRefund();
    await type(el, "amount", "3.50");
    const payPath = location.pathname;
    expect(payPath).toMatch(/^\/app\/.*\/payment\/pay$/);
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    const acknowledgmentPath = payPath.replace(/pay$/, "refund-acknowledgment");

    await press(el, refundLink);
    await expect.poll(() => acknowledgment(el)).not.toBeNull();
    expect(push).toHaveBeenCalledOnce();
    expect(location.pathname).toBe(acknowledgmentPath);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => acknowledgment(el)).toBeNull();
    expect(location.pathname).toBe(payPath);
    expect(inDialog(el, '[name="amount"]')).toHaveProperty("value", "3.50");

    vi.mocked(api.previewBillPayment).mockResolvedValueOnce(cash("3.50", "0.00"));
    await choosePayMethod(el, "cash");
    await type(el, "tendered", "3.50");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();

    const backWays = [
      () => history.back(),
      () => userEvent.keyboard("{Escape}"),
      () =>
        userEvent.click(acknowledgment(el)!.shadowRoot!.querySelector("[data-back-to-find-bill]")!),
    ];
    for (const back of backWays) {
      push.mockClear();
      await press(el, refundLink);
      await expect.poll(() => acknowledgment(el)).not.toBeNull();
      expect(push).toHaveBeenCalledOnce();
      expect(location.pathname).toBe(acknowledgmentPath);
      await back();
      await expect.poll(() => acknowledgment(el)).toBeNull();
      expect(location.pathname).toBe(payPath);
      expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
      expect(text(inDialog(el, "[data-pay-applied] dd"))).toBe(money("3.50"));
      await expect
        .poll(() => dialog(el)?.shadowRoot?.activeElement?.getAttribute("data-payment-refund-ack"))
        .toBe("counter-refund");
    }
  });

  it("a refund acknowledgment over a locked Counter confirmation closes in place", async () => {
    const el = await openPartPaidWithRefund({
      refundBillPayment: vi
        .fn()
        .mockRejectedValue({ code: "authorization.not_permitted", status: 403 }),
      listRefundAuthorizers: vi.fn().mockResolvedValue([{ personId: "m-1", displayName: "Marta" }]),
    });
    const payPath = location.pathname;
    await type(el, "amount", "4.90");
    await choosePayMethod(el, "cash");
    await type(el, "tendered", "4.90");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    vi.mocked(api.takeBillPayment).mockRejectedValue(new TypeError("Failed to fetch"));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      inDialog(el, "[data-pay-confirm]")!.click();
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS * 3);
    } finally {
      vi.useRealTimers();
    }
    await expect.poll(() => text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));

    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    await press(el, refundLink);
    await expect.poll(() => acknowledgment(el)).not.toBeNull();
    expect(push).not.toHaveBeenCalled();
    await userEvent.click(
      acknowledgment(el)!.shadowRoot!.querySelector("[data-back-to-find-bill]")!,
    );
    await expect.poll(() => acknowledgment(el)).toBeNull();
    expect(location.pathname).toBe(payPath);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));

    await press(el, '[data-payment-refund="pay-1"]');
    const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    await expect.poll(refund).not.toBeNull();
    expect(push).not.toHaveBeenCalled();
    emit(refund()!, "bill-refund-continue", {
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Charged twice",
    });
    const approval = () => el.shadowRoot!.querySelector("[data-refund-approval]");
    await expect.poll(approval).not.toBeNull();
    expect(push).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await expect.poll(approval).toBeNull();
    expect(refund()).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect.poll(refund).toBeNull();
    expect(location.pathname).toBe(payPath);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
  });

  it("scanning from the full Pay form retires the camera before the equipment pick", async () => {
    const camera = cameraShowing(null);
    const media = vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => {
      camera.stop();
      media.mockRestore();
      push.mockRestore();
      replace.mockRestore();
    });
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentWith(THIRD_READER));
    const el = await openRow(
      partPaid,
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [
            roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
            roleOf("card_terminal", SECOND_READER, [SECOND_READER, THIRD_READER]),
          ],
        }),
        setDeviceEquipment,
      }),
    );
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("4.90");
    await type(el, "amount", "3.50");
    const payPath = location.pathname;
    push.mockClear();
    await openPayQr(el);
    expect(push).toHaveBeenCalledOnce();
    expect(location.pathname).toBe(payPath.replace(/pay$/, "qr"));
    let stickerPath = "";
    dialog(el)!.addEventListener("pay-equipment-sticker", () => (stickerPath = location.pathname), {
      once: true,
      capture: true,
    });
    replace.mockClear();
    camera.show(formatEquipmentCode("reader", READER_ID));
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    expect(
      replace.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
    ).toEqual([payPath]);
    expect(stickerPath).toBe(payPath);

    history.back();
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => question.open).toBe(false);
    expect(location.pathname).toBe(payPath);
    expect(inDialog(el, '[name="amount"]')).toHaveProperty("value", "3.50");

    await press(el, "[data-pay-close]");
    await discardUnsavedLeave(el);
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).toBe(payPath.replace(/\/payment\/pay$/, ""));
    expectEmptied(el);
  });

  it("retires the camera when the full Pay confirmation is withdrawn", async () => {
    const media = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockReturnValue(new Promise(() => {}));
    onTestFinished(() => media.mockRestore());
    const el = await openRow(partPaid, onPhone());
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("4.90");
    const payPath = location.pathname;
    await type(el, "amount", "4.90");
    await choosePayMethod(el, "cash");
    await type(el, "tendered", "4.90");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    await openPayQr(el);
    expect(location.pathname).toBe(payPath.replace(/pay$/, "qr"));

    dialog(el)!.preview = null;

    await expect.poll(() => payScanner(el)).toBeNull();
    expect(location.pathname).toBe(payPath);
    expect(inDialog(el, "[data-pay-way]")).not.toBeNull();
  });

  it("docks the part-paid Counter order loaded from Find a bill on a wide till", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    try {
      await page.viewport(1180, 820);
      const el = await openRow(partPaid, {
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(["z1"], ["room"])),
      });
      await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
      const basket = counterScreen(el)!.shadowRoot!.querySelector(".basket-cell")!;
      const edge = basket.getBoundingClientRect().left;
      expect(edge).toBeGreaterThan(0);
      expect(dialog(el)!.shadowRoot!.querySelector("wt-dialog")!.panelInset).toBeCloseTo(edge, 0);
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("on a till, offers a separate invoice alongside the selected Part payment on a full-invoice bill", async () => {
    const el = await openRow(
      partPaid,
      noCounterTill,
      [],
      {
        invoiceType: "F1",
        recipient: { taxId: "B12345678", legalName: "Acme SL" },
        invoiceDelivery: { medium: "email", recipient: "acme@example.es" },
      },
      {
        previewBillPayment: vi.fn().mockResolvedValue(cash("2.00", "0.00")),
        takeBillPayment: vi.fn().mockResolvedValue(
          takenOf(
            { applied: "2.00", tendered: "2.00", hasTicket: true },
            {
              workingOrderId: "wo-parked",
              total: "9.90",
              received: "7.00",
              outstanding: "2.90",
              payments: [
                paymentOf({ id: "pay-0", applied: "5.00", tendered: "5.00" }),
                paymentOf({ applied: "2.00", tendered: "2.00", hasTicket: true }),
              ],
            },
          ),
        ),
      },
    );
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await type(el, "amount", "2");
    await type(el, "tendered", "2");
    await press(el, "[data-pay-continue]");

    const choice = "[data-pay-own-receipt] wt-segmented-control";
    expect(inDialog(el, choice)).toHaveProperty("value", "part");
    expect(text(segmentedButton(dialog(el)!.shadowRoot!, choice, "separate"))).toBe(
      t("bill_pay.amount_separate_invoice"),
    );
    await answerOwnReceipt(el, "yes");
    await press(el, "[data-pay-confirm]");

    expect(sent()[0]).toMatchObject({ ownReceipt: true });
    await flush(el);
    expect(paidScreen(el)).toBeNull();
    expect(text(dialog(el)!.shadowRoot!.querySelector("[data-pay-taken]"))).toBe(
      t("bill_pay.taken"),
    );
  });

  it.each(devices)("on %s, a part-paid bill still opens on a contribution", async (_, device) => {
    const el = await openRow(partPaid, device);
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    expect(inDialog(el, 'input[name="way"]:checked')).toHaveProperty("value", "contribution");
  });

  it.each([
    ["a handheld", "parked", onPhone(), parked],
    ["a handheld on Floor with a permitted Counter", "part-paid", onFloorWithCounter(), partPaid],
    ["a till with no counter zones", "parked", noCounterTill, parked],
    ["a till with no counter zones", "part-paid", noCounterTill, partPaid],
  ] as const)(
    "on %s, Close on a %s bill's pay window empties the basket and leaves the Floor showing",
    async (_, __, device, row) => {
      const el = await openRow(row, device);
      await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
      await closeBillPay(el);
      expect(dialog(el)).toBeNull();
      expectEmptied(el);

      await signInAgain(el);
      expect(api.listZoneOffers).not.toHaveBeenCalled();
    },
  );

  it.each(devices)(
    "on %s, paying the bill empties the basket, without waiting for New sale",
    async (_, device) => {
      const el = await openRow(parked, device);
      await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
      await payCash(el, "9.90");
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(stage(el)).toBe("order");
      expect(counterLines(el)).toBeNull();

      await signInAgain(el);
      expect(api.listZoneOffers).not.toHaveBeenCalled();
    },
  );

  it("on a till with counter zones, a parked bill loads into the counter with no pay window", async () => {
    const el = await openRow(parked, {});
    await vi.waitFor(() => expect(counterScreen(el)?.store.id).toBe("wo-parked"));
    await flush(el);
    expect(dialog(el)).toBeNull();
    expect(counterScreen(el)!.store.lines).toHaveLength(1);
  });

  it("on a till with counter zones, Close on a part-paid bill's pay window keeps it in the basket", async () => {
    const el = await openRow(partPaid, {});
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    expect(inDialog(el, 'input[name="way"]:checked')).toHaveProperty("value", "contribution");
    await closeBillPay(el);
    expect(dialog(el)).toBeNull();
    expect(counterScreen(el)!.store.id).toBe("wo-parked");
    expect(counterScreen(el)!.store.lines).toHaveLength(1);
  });

  it("on a till with counter zones, signing out clears a parked bill paid off in full", async () => {
    const el = await openRow(partPaid, {});
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await type(el, "amount", "4.90");
    await payCash(el, "4.90");
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(api.takeBillPayment).toHaveBeenCalledTimes(1);
    const store = counterScreen(el)!.store;
    expect(store.id).toBe("wo-parked");
    expect(store.lines).toHaveLength(1);
    await signInAgain(el);
    expect(store.lines).toHaveLength(0);
    expect(api.listZoneOffers).not.toHaveBeenCalled();
  });
});

import { pressBack, openDialogs, pageEntry, settledAt } from "../test/window-back.js";
import { receiptLine, appRefusal, appText, expectRefusal } from "../test/order-refusal.js";
import { moneyPlus } from "./state/bill-payment.js";
import { refusalText } from "./widgets/pay-refusal.js";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { formatEquipmentCode, formatMoney } from "@waitron/shared";
import type { WtCombobox, WtShareList, WtTopBar } from "@waitron/ui";
import { navigationGuardFor } from "@waitron/ui";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { deferred } from "../test/clock-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { cleanupWidgets, drawnText, mountWidget, segmentedButton } from "./widgets/test-helpers.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { TillApi as RealTillApi } from "./api/client.js";
import { ServerRouter, withServerTarget } from "./api/server-router.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { PartyBill } from "./api/floor-api.js";
import type {
  AllocationPreview,
  BillBalance,
  BillPaymentAsk,
  BillPaymentRequest,
  BillPaymentResult,
  BillPaymentView,
  BillRefundView,
  PayOutcome,
  TillSaleResult,
} from "./api/payments-api.js";
import type {
  DeviceEquipment,
  EquipmentChange,
  EquipmentItem,
  RoleEquipment,
  StaffNotice,
} from "./api/device-session-api.js";
import type { TillProduct } from "./api/menu-api.js";
import type { TillDeviceSheet } from "./widgets/device-sheet.js";
import type { PresentedPayDetail, TillPresentedPayDialog } from "./widgets/presented-pay-dialog.js";
import type { TillTenderPay } from "./widgets/tender-pay.js";
import type { TillSplitEqually } from "./widgets/split-equally.js";
import { FakeNdefReader, installNfc, PRINTER_ID, READER_ID } from "../test/equipment-nfc.js";
import {
  billOptions,
  billRow,
  json,
  listPage,
  transactionRow,
} from "../test/find-bill-fixtures.js";
import { cameraFilming, cameraShowing } from "@waitron/ui/test/qr-camera.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import type { BillRow } from "./api/find-bill-types.js";
import { SUBMIT_RETRY_PAUSE_MS, TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import {
  cashError,
  balanceOf,
  BAR_PRINTER,
  bill120,
  billOf,
  cash,
  dialog,
  closeBillPay,
  completedBillRefund,
  discardUnsavedLeave,
  drafts,
  floor,
  emit,
  equipmentItem,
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
  deviceSheetOpen,
  openDeviceSheet,
  choosePayMethod,
  choosePayWay,
  invoiceOf as saleOf,
  line,
  answerOwnReceipt,
  openDialog,
  openTable,
  skipGuestBill,
  press,
  takeBillPaymentFromDialog,
  readyBillCharge,
  reviewAmount,
  resetBillPayDrafts,
  showBillFooter,
  stubApi,
  takenOf,
  text,
  till,
  type,
  guestsStillToPay,
  skipGuestShare,
  splitAmong,
  splitStart,
  paidScreen,
  expectReaderChecks,
  readerReplies,
} from "../test/bill-pay-app.js";
import {
  cashFoot,
  cashScreen,
  chooseCash,
  collectFindBillCashExact,
  payFoundTableBill,
  pressCashFoot,
  takeCash,
} from "../test/cash-pay.js";
import {
  openPartyMenu,
  openTableMenu,
} from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { resized, shownView } from "./screens/till-table-order-screen.test-helpers.js";

let api: TillApi;

async function mountApp(
  {
    smallScreen: fixtureSize = false,
    ...overrides
  }: Record<string, unknown> & { smallScreen?: boolean } = {},
  smallScreen = fixtureSize,
) {
  api = stubApi(overrides);
  return mountWidget<TillApp>("till-app", { api, smallScreen });
}

/** The Paid screen's sentence as drawn, or null before the screen draws one. */
const paidSentence = (el: TillApp) => {
  const block = paidScreen(el)?.shadowRoot?.querySelector("wt-amount-block");
  return block ? drawnText(block) : null;
};

const sent = (): BillPaymentRequest[] =>
  vi.mocked(api.takeBillPayment).mock.calls.map(([, request]) => request);

/** The server always names an invoice's type (`readReceiptIssuer`). */
const invoiceOf = (total: string, invoiceType: "F1" | "F2"): TillSaleResult => ({
  ...saleOf(total),
  invoiceType,
});

const wholeCard: AllocationPreview = {
  kind: "allocated",
  applied: "120.00",
  tip: "0.00",
  change: null,
  charged: "120.00",
};

const CLOCK_WAITING: StaffNotice = {
  owner: "box-clock",
  key: "clock.unconfirmed",
  code: "clock.unconfirmed",
  severity: "error",
  params: { agreed: 1, cause: "start" },
};
const phoneCapabilities = [
  "print-receipt",
  "integrated-card-payment",
  "take-cash",
  "hand-keyed-card-payment",
] as CapabilityFlag[];

/** The phone's equipment when its drawer printer may open a drawer. */
const drawerEquipment = { ...equipmentWith(SECOND_READER), opensDrawer: true };

function onPhone(overrides: Record<string, unknown> = {}, tillOver: Record<string, unknown> = {}) {
  return {
    smallScreen: true,
    getTill: vi.fn().mockResolvedValue({
      ...till,
      formFactor: "pos",
      capabilities: phoneCapabilities,
      cardProvider: "sumup_cloud",
      activeReaders: [{ id: "r2", name: "Lector 2", provider: "sumup_cloud" }],
      defaultReaderId: "r2",
      ...tillOver,
    }),
    getDeviceIdentity: vi
      .fn()
      .mockResolvedValue({ deviceId: "d1", name: "Móvil", formFactor: "pos" }),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(SECOND_READER)),
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1"], null)),
    previewBillPayment: vi.fn().mockResolvedValue(wholeCard),
    takeBillPayment: vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { method: "card", entry: "reader", applied: "120.00", tendered: null, change: null },
          { received: "120.00", outstanding: "0.00", status: "settled" },
        ),
      ),
    ...overrides,
  };
}

async function openPhoneTable(el: TillApp) {
  const order = await openTable(el);
  await showBillFooter(order);
  return order;
}

/** The next guest's button label as `text` reads it, its no-break space read as a space. */
const nextGuestLabel = (guest: string, amount: string) =>
  t("split_equally.next_guest")
    .replace("{guest}", guest)
    .replace("{amount}", amount)
    .replace(/\s+/g, " ");
const inOrder = (order: Element, selector: string) =>
  order.shadowRoot!.querySelector<HTMLElement>(selector);

async function pressPaySheet(el: TillApp, order: Element): Promise<void> {
  inOrder(order, "[data-pay-sheet]")!.click();
  await flush(el);
  await skipGuestBill(el);
}

const THIRD_READER = equipmentItem(READER_ID, "Lector 3", { portable: true, provider: "sumup" });
const FOURTH_READER = equipmentItem("c45f83b1-3333-4333-8333-333333333333", "Lector 4", {
  portable: true,
  provider: "sumup",
});
const MARC = { deviceId: "d2", deviceName: "Móvil 2", personName: "Marc" };
const presented = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillPresentedPayDialog>("till-presented-pay-dialog");
async function closePresentedPay(el: TillApp): Promise<void> {
  emit(presented(el)!, "presented-pay-close");
  await expect.poll(() => presented(el)).toBeNull();
  await flush(el);
}

const inPresented = (el: TillApp, selector: string) =>
  presented(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
const devicesOf = (el: TillApp) => deviceSheet(el)!;
const devicesOpen = deviceSheetOpen;
const continueButton = (el: TillApp) => paymentStart(el)!;
const ticketView = (el: TillApp) => el.shadowRoot!.querySelector("till-ticket-view");
const documentChoice = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-settlement-document-dialog");

function documentsBack(el: TillApp): HTMLElementTagNameMap["wt-button"] {
  const choice = documentChoice(el)!.shadowRoot!;
  const paid = choice.querySelector("till-paid-screen")?.shadowRoot;
  return (
    paid?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-pay-close]") ??
    paid?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-pay-next]") ??
    choice.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-settlement-done]")!
  );
}

async function closeDocuments(el: TillApp): Promise<void> {
  documentsBack(el).click();
  await flush(el);
}

async function finishFromTable(el: TillApp): Promise<void> {
  await closeDocuments(el);
  await expect.poll(() => documentChoice(el) === null).toBe(true);
  const order = tableOrder(el);
  await openPartyMenu(order);
  await userEvent.click(inOrder(order, "[data-party-menu] [data-finish-table]")!);
  await flush(el);
}

/** The devices named by the equipment dropdowns. */
async function rowSummary(el: TillApp): Promise<string> {
  await (dialog(el) ?? presented(el))!.updateComplete;
  const devices = devicesOf(el);
  await devices.updateComplete;
  return (
    text(devices.shadowRoot!.querySelector("[data-pay-equipment-summary]")) ||
    [...devices.shadowRoot!.querySelectorAll<WtCombobox>("wt-combobox")]
      .map((box) => text(box.shadowRoot!.querySelector(".trigger")))
      .join(" · ")
  );
}

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const payScanner = (el: TillApp) => inDialog(el, "till-equipment-scanner");

async function openPayQr(el: TillApp): Promise<void> {
  const row = dialog(el)!.shadowRoot!.querySelector("till-pay-equipment")!;
  await row.updateComplete;
  await userEvent.click(row.shadowRoot!.querySelector<HTMLElement>("[data-pay-qr]")!);
  await expect.poll(() => payScanner(el)).not.toBeNull();
}

async function checkQrReturnToPay(el: TillApp): Promise<void> {
  const payPath = location.pathname;
  expect(payPath).toMatch(/^\/app\/.*\/payment\/pay$/);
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
  for (const close of [
    () => history.back(),
    () => userEvent.keyboard("{Escape}"),
    () => press(el, "[data-pay-scan-back]"),
  ]) {
    push.mockClear();
    await openPayQr(el);
    expect(push).toHaveBeenCalledOnce();
    expect(location.pathname).toBe(payPath.replace(/pay$/, "qr"));
    await close();
    await expect.poll(() => payScanner(el)).toBeNull();
    expect(location.pathname).toBe(payPath);
    expect(inDialog(el, '[name="amount"]')).toHaveProperty("value", "3.50");
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  }
  replace.mockClear();
  history.forward();
  await expect.poll(() => replace.mock.calls.length).toBe(1);
  expect(location.pathname).toBe(payPath);
  expect(payScanner(el)).toBeNull();
}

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
    expect(inDialog(el, "[data-pay-own-receipt]")).toBeNull();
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

  it("says to reopen Pay when the checked amount could not be read", async () => {
    const previewBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal", status: 503 })
      .mockResolvedValue(wholeCard);
    const { el } = await mountApp(onPhone({ previewBillPayment }));
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);

    await expect.poll(() => inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.read_failed"));
    expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(true);
    expect(inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(true);
    expect(sent()).toEqual([]);

    await closeBillPay(el);
    await pressPaySheet(el, order);
    await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
    expect(previewBillPayment).toHaveBeenCalledTimes(2);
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
  ) {
    const invoice = printedFull ? fullInvoice : {};
    let bills = [{ ...printed, ...invoice }];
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
              : balanceOf({ status: "placed", saleId: "printed-sale" }),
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
    expect(splitAfterPrint.mock.calls).toEqual([["wo-4", { signal: expect.any(AbortSignal) }]]);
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
    });
    expect(sent()).toEqual([]);
  });
});

describe("a presented bill on a handheld", () => {
  const placedBill = billOf({ status: "placed", receiptAvailable: true });
  const ticket = () => invoiceOf("120.00", "F2");
  const editOfBill = expect.objectContaining({ billId: "wo-4" });

  async function openPresented(overrides: Record<string, unknown> = {}, tillOver = {}) {
    const stubs = onPhone(
      {
        getPartyBills: vi.fn().mockResolvedValue([placedBill]),
        pay: vi.fn().mockResolvedValue({ outcome: "captured", ticket: ticket() }),
        collectOrder: vi.fn().mockResolvedValue(ticket()),
        ...overrides,
      },
      tillOver,
    );
    const { el } = await mountApp(stubs);
    const order = await openPhoneTable(el);
    const readsBefore = stubs.getDeviceEquipment.mock.calls.length;
    await pressPaySheet(el, order);
    await presented(el)?.updateComplete;
    return { el, order, stubs, readsBefore };
  }

  async function sheetMessage(el: TillApp): Promise<string> {
    await presented(el)!.updateComplete;
    return presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
      "wt-form-actions",
    )!.error;
  }

  async function takeOnReader(el: TillApp): Promise<void> {
    inPresented(el, "[data-quiet-pay-card]")!.click();
    await flush(el);
  }

  async function payFromSheet(el: TillApp, detail: PresentedPayDetail): Promise<void> {
    emit(presented(el)!, "presented-pay", detail);
    await flush(el);
  }

  it("refreshes the presented Pay amount from the bill family on a live payment change", async () => {
    const stream = liveReadFixture();
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const { el } = await openPresented({ readLiveEvents: stream.read, getPartyBills });
    expect(stream.reads.at(-1)?.types).toContain("bill_payments");
    stream.event("ready");
    await flush(el);
    expect(presented(el)?.amount).toBe("120.00");
    const reads = getPartyBills.mock.calls.length;
    getPartyBills.mockResolvedValue([{ ...placedBill, outstanding: "80.00", hasPayments: true }]);

    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);

    expect(getPartyBills.mock.calls).toHaveLength(reads + 1);
    expect(presented(el)?.amount).toBe("80.00");
    expect(text(inPresented(el, "[data-quiet-pay] [data-quiet-pay-amount]"))).toBe(money("80.00"));
  });

  it("browser Back closes presented Pay and returns to the bill", async () => {
    const { el } = await openPresented();
    expect(location.pathname).toMatch(/\/bill\/wo-4\/payment\/pay$/);

    history.back();

    await expect.poll(() => presented(el)).toBeNull();
    expect(location.pathname).toMatch(/\/bill\/wo-4$/);
  });

  it("browser Back keeps presented Pay open while the reader answers", async () => {
    let answer!: (result: PayOutcome) => void;
    const tender = new Promise<PayOutcome>((resolve) => (answer = resolve));
    const pay = vi.fn(() => tender);
    const { el } = await openPresented({ pay });
    const payPath = location.pathname;
    await takeOnReader(el);
    await expect.poll(() => pay.mock.calls.length).toBe(1);

    const go = vi.spyOn(history, "go");
    try {
      history.back();
      await expect.poll(() => go.mock.calls).toEqual([[1]]);
      await expect.poll(() => location.pathname).toBe(payPath);
      expect(presented(el)?.busy).toBe(true);
    } finally {
      go.mockRestore();
      answer({ outcome: "declined" });
      await flush(el);
    }
    await expect.poll(() => presented(el)?.busy).toBe(false);
    expect(location.pathname).toBe(payPath);
  });

  it("a sheet opened before another person's dish was read collects nothing", async () => {
    const { el } = await openPresented();
    drafts.drafts.push({
      id: "draft-luis",
      partyId: "v1",
      billId: "wo-4",
      ownerId: "p2",
      ownerName: "Luis",
      revision: 3,
      takenOverFrom: null,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          id: "draft-line-1",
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
    });
    window.dispatchEvent(new Event("focus"));
    await expect
      .poll(() => tableOrder(el).shadowRoot!.querySelector('[data-take-over="draft-luis"]'), {
        timeout: 10_000,
      })
      .not.toBeNull();
    expect(presented(el)).not.toBeNull();

    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(vi.mocked(api.collectOrder)).not.toHaveBeenCalled();
    expect(text(appRefusal(el))).toContain("Luis has taken over this order.");
  });

  it("Pay opens the presented bill's sheet on its whole amount and reads the equipment again", async () => {
    const { el, stubs, readsBefore } = await openPresented();

    const sheet = presented(el);
    expect(sheet).not.toBeNull();
    expect(sheet!.open).toBe(true);
    expect(sheet!.amount).toBe("120.00");
    expect(sheet!.tableName).toBe("4");
    expect(text(inPresented(el, "[data-quiet-pay] [data-quiet-pay-amount]"))).toBe(money("120.00"));
    expect(inPresented(el, "[data-pay-way]")).toBeNull();
    expect(inPresented(el, "wt-dialog")).toHaveProperty("fullScreen", true);
    expect(sheet!.takesReaderCard).toBe(true);
    expect(sheet!.takesCash).toBe(true);
    expect(sheet!.takesManualCard).toBe(true);
    expect(dialog(el)).toBeNull();
    expect(stubs.getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
  });

  it("does not offer Stop while checking an earlier card submission", async () => {
    const pay = vi.fn((_req, options: { onSubmission(id: string, checking: boolean): void }) => {
      options.onSubmission("table-submission", true);
      return new Promise<PayOutcome>(() => {});
    });
    const { el } = await openPresented({ pay });
    await takeOnReader(el);
    expect(pay).toHaveBeenCalledOnce();
    expect(inPresented(el, "till-card-waiting")).toBeNull();
    expect(inPresented(el, "[data-pay-collecting]")).toBeNull();
    expect(inPresented(el, "[data-quiet-pay-card]")).toHaveProperty("loading", true);
    expect(cardLabel(el)).toBe(t("bill_pay.recheck"));
    expect(inPresented(el, "[data-pay-cancel-reader]")).toBeNull();
  });

  it.each([
    ["requested", "declined", "stripe"],
    ["unknown", "declined", "stripe"],
    ["unknown", "declined", "stripe", "bill_pay.card_declined", "expired_card"],
    ["unknown", "declined", "sumup", "bill_pay.card_declined"],
    ["requested", "declined"],
    ["requested", "captured"],
    ["refused", "declined"],
    ["sending", "declined"],
  ] as const)(
    "keeps presented Pay open for the result after stop %s, then shows %s (case %#)",
    async (
      stopOutcome,
      outcome,
      provider: "sumup" | "stripe" = "sumup",
      message?: "bill_pay.card_declined",
      failureReason?: string,
    ) => {
      let resolve!: (outcome: PayOutcome) => void;
      const promise = new Promise<PayOutcome>((settle) => {
        resolve = settle;
      });
      const pay = vi.fn((_req, options?: { onSubmission(id: string): void }) => {
        options?.onSubmission("table-submission");
        return promise;
      });
      const cancel = vi.fn().mockResolvedValue({
        outcome: stopOutcome === "unknown" ? "unknown" : "requested",
      });
      if (stopOutcome === "refused")
        cancel.mockRejectedValueOnce({ code: "reader.not_held", status: 409 });
      if (stopOutcome === "sending") cancel.mockReturnValueOnce(new Promise(() => {}));
      const { el } = await openPresented({
        pay,
        cancelBillReaderPayment: cancel,
        ...(provider === "stripe"
          ? {
              getDeviceEquipment: vi
                .fn()
                .mockResolvedValue(
                  equipmentWith(equipmentItem("r2", "Lector 2", { provider: "stripe" })),
                ),
            }
          : {}),
      });
      await takeOnReader(el);
      const stop = () => inPresented(el, "[data-pay-cancel-reader]");
      try {
        await expect.poll(stop).not.toBeNull();
        const button = stop()!.shadowRoot!.querySelector("button")!;
        const status = inPresented(el, "[data-pay-stop-status]")!;
        expect(status.textContent).toBe("");
        if (stopOutcome === "sending") {
          expect(button.getBoundingClientRect().height).toBe(44);
          button.focus();
          await userEvent.keyboard("{Enter}");
        } else {
          await userEvent.click(button);
        }
        await expect
          .poll(() => cancel.mock.calls[0]?.slice(0, 2))
          .toEqual(["wo-4", "table-submission"]);
        await expect
          .poll(() => text(inPresented(el, "[data-pay-stop-status]")))
          .toContain(
            stopOutcome === "refused"
              ? codeMessage("reader.not_held")
              : t(stopOutcome === "unknown" ? "bill_pay.stop_unknown" : "bill_pay.stop_requested"),
          );
        expect(stop()).toBeNull();
        expect(inPresented(el, "[data-pay-stop-status]")).toBe(status);
        expect(presented(el)!.shadowRoot!.activeElement).toBe(status);
        expect(presented(el)!.busy).toBe(true);
      } finally {
        resolve(
          outcome === "captured" ? { outcome, ticket: ticket() } : { outcome, failureReason },
        );
        await flush(el);
      }
      if (outcome === "captured") {
        expect(presented(el)).toBeNull();
        expect(documentChoice(el)).not.toBeNull();
      } else {
        expect(presented(el)!.busy).toBe(false);
        expect(stop()).toBeNull();
        expect(await sheetMessage(el)).toBe(
          t(
            message ??
              (stopOutcome === "refused" ? "bill_pay.card_declined" : "bill_pay.no_payment_taken"),
          ),
        );
        expect(inPresented(el, "[data-quiet-pay-card]")).toHaveProperty("disabled", false);
      }
      expect(pay).toHaveBeenCalledOnce();
    },
  );

  it.each([false, true])(
    "offers a slip after a confirmed reader payment only if the reader leaves printing to Waitron (own slip: %s)",
    async (printsOwnSlipAutomatically) => {
      const printer = roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]);
      const reader = roleOf("card_terminal", SECOND_READER, [SECOND_READER]);
      reader.resolved = { ...reader.resolved!, printsOwnSlipAutomatically };
      const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
      const { el } = await openPresented({
        getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [printer, reader] }),
        pay: vi.fn().mockResolvedValue({
          outcome: "captured",
          ticket: { ...saleOf("120.00"), slipPaymentId: "reader-payment" },
        }),
        printPaymentSlip,
      });
      await payFromSheet(el, { method: "card", readerId: "r2" });
      expect(printPaymentSlip).not.toHaveBeenCalled();
      const button = documentChoice(el)!.shadowRoot!.querySelector<HTMLElement>(
        "[data-print-payment-slip]",
      );
      expect(button === null).toBe(printsOwnSlipAutomatically);
      if (button === null) return;
      button.click();
      await flush(el);
      expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "reader-payment");
    },
  );

  it.each([true, false])(
    "offers the confirmed reader payer a slip when a printer is available: %s",
    async (printer) => {
      const balance = balanceOf({ status: "placed", received: "110.00", outstanding: "10.00" });
      const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
      const { el } = await openPresented({
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [
            ...(printer ? [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])] : []),
            roleOf("card_terminal", SECOND_READER, [SECOND_READER]),
          ],
        }),
        getBillBalance: vi.fn().mockResolvedValue(balance),
        pay: vi.fn().mockResolvedValue({ outcome: "partial", balance, slipPaymentId: "part" }),
        printPaymentSlip,
      });
      await payFromSheet(el, { method: "card", readerId: "r2" });
      expect(printPaymentSlip).not.toHaveBeenCalled();
      expect(inDialog(el, "[data-pay-taken]") !== null).toBe(printer);
      if (!printer) return;
      await press(el, "[data-print-payment-slip]");
      expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-4", "part");
    },
  );

  it("says the reader prints the slip on the receipt choice when the box answers that the reader is set to print its own", async () => {
    const reader = roleOf("card_terminal", SECOND_READER, [SECOND_READER]);
    reader.resolved = { ...reader.resolved!, printsOwnSlipAutomatically: false };
    const { el } = await openPresented({
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]), reader],
      }),
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: { ...saleOf("120.00"), slipPaymentId: "reader-payment" },
      }),
      printPaymentSlip: vi.fn().mockResolvedValue({ slip: "reader" }),
    });
    await payFromSheet(el, { method: "card", readerId: "r2" });
    documentChoice(el)!
      .shadowRoot!.querySelector<HTMLElement>("[data-print-payment-slip]")!
      .click();
    await flush(el);
    const choice = documentChoice(el)!.shadowRoot!;
    expect(text(choice.querySelector("[data-payment-slip-reader]"))).toBe(
      t("payment_slip.reader_prints"),
    );
    expect(choice.querySelector("[data-payment-slip-queued]")).toBeNull();
    expect(choice.querySelector("[data-print-payment-slip]")).toBeNull();
  });

  it("says the reader prints the slip in the Pay window's payment-taken block when the box answers that the reader is set to print its own", async () => {
    const balance = balanceOf({ status: "placed", received: "110.00", outstanding: "10.00" });
    const { el } = await openPresented({
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [
          roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]),
          roleOf("card_terminal", SECOND_READER, [SECOND_READER]),
        ],
      }),
      getBillBalance: vi.fn().mockResolvedValue(balance),
      pay: vi.fn().mockResolvedValue({ outcome: "partial", balance, slipPaymentId: "part" }),
      printPaymentSlip: vi.fn().mockResolvedValue({ slip: "reader" }),
    });
    await payFromSheet(el, { method: "card", readerId: "r2" });
    await press(el, "[data-print-payment-slip]");
    await vi.waitFor(() =>
      expect(
        text(dialog(el)!.shadowRoot!.querySelector(".taken-block [data-payment-slip-reader]")),
      ).toBe(t("payment_slip.reader_prints")),
    );
    expect(inDialog(el, "[data-payment-slip-queued]")).toBeNull();
    expect(inDialog(el, "[data-print-payment-slip]")).toBeNull();
  });

  it("keeps a failed balance read in the Pay window after a short presented capture", async () => {
    const balance = balanceOf({ status: "placed", received: "110.00", outstanding: "10.00" });
    const getBillBalance = vi.fn().mockResolvedValue(balance);
    const { el } = await openPresented({
      getBillBalance,
      pay: vi.fn().mockResolvedValue({ outcome: "partial", balance }),
    });
    getBillBalance.mockRejectedValue(new Error("offline"));
    await payFromSheet(el, { method: "card", readerId: "r2" });
    expect(dialog(el)).not.toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.read_failed"));
  });

  it("a takeaway presented bill is charged on the reader as takeaway (A1522)", async () => {
    const { el } = await openPresented({
      getPartyBills: vi.fn().mockResolvedValue([{ ...placedBill, dining: "takeaway" }]),
    });
    await takeOnReader(el);
    expect(vi.mocked(api.pay).mock.calls[0]![0].dining).toBe("takeaway");
  });

  it("Paid shows the presented reader payment after an earlier cash payment", async () => {
    const { el } = await openPresented({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([{ ...placedBill, outstanding: "45.00", hasPayments: true }]),
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: {
          ...ticket(),
          payment: paymentOf({
            applied: "45.00",
            tip: "3.00",
            method: "card",
            entry: "reader",
            tendered: null,
            change: null,
          }),
        },
      }),
    });
    await takeOnReader(el);
    await expect
      .element(page.getByText(`${money("48.00")} by card`), { timeout: 2000 })
      .toBeVisible();
  });

  it("a full invoice's presented bill paid on the reader names the invoice's customer", async () => {
    const recipient = {
      taxId: "P1234567",
      identifierType: "passport" as const,
      identifierCountryCode: "FR",
      legalName: "Example Guest",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    };
    const { el } = await openPresented({
      getPartyBills: vi.fn().mockResolvedValue([{ ...placedBill, invoiceType: "F1", recipient }]),
    });
    await takeOnReader(el);
    expect(vi.mocked(api.pay).mock.calls[0]![0].shownInvoice).toEqual({
      taxId: "P1234567",
      identifierType: "passport",
      identifierCountryCode: "FR",
    });
  });

  it("a reader refused for a changed invoice reads the bill again before the next payment", async () => {
    const receipt = { ...placedBill, invoiceType: "F2" };
    const fullInvoice = {
      ...placedBill,
      invoiceType: "F1",
      recipient: { taxId: "B12345674", legalName: "Example Trading SL" },
    };
    const getPartyBills = vi.fn().mockResolvedValue([fullInvoice]);
    let answerRead: (bills: unknown[]) => void = () => {};
    const pay = vi.fn().mockImplementation(async (request) => {
      if (request.shownInvoice !== null) {
        getPartyBills.mockImplementation(() => new Promise((resolve) => (answerRead = resolve)));
        throw { code: "invoice.choice_changed" };
      }
      return { outcome: "captured", ticket: ticket() };
    });
    const { el } = await openPresented({ getPartyBills, pay });
    await payFromSheet(el, { method: "card", readerId: "r2" });
    expect(pay.mock.calls[0]![0].shownInvoice).toEqual({ taxId: "B12345674" });
    expect(await sheetMessage(el)).toBe(codeMessage("invoice.choice_changed"));
    expect(presented(el)!.busy).toBe(true);
    answerRead([receipt]);
    await flush(el);
    expect(presented(el)!.busy).toBe(false);
    await payFromSheet(el, { method: "card", readerId: "r2" });
    expect(pay.mock.calls[1]![0].shownInvoice).toBeNull();
    expect(presented(el)).toBeNull();
  });

  it("another card machine with no operation number sends none", async () => {
    const { el } = await openPresented();
    await payFromSheet(el, { method: "manual" });

    expect(vi.mocked(api.collectOrder).mock.calls[0]).toEqual([
      "wo-4",
      { method: "card", amount: "120.00", owed: "120.00" },
      undefined,
      editOfBill,
      null,
    ]);
  });

  it("a practice phone pays a presented bill without seeded hardware", async () => {
    const practice = onPhone(
      { getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(null)) },
      { cardProvider: "simulator", activeReaders: [] },
    );
    const pay = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ outcome: "captured", ticket: ticket() });
    const pendingSimulationOutcome = vi.fn(() =>
      pay.mock.calls.length === 1 ? "captured" : undefined,
    );
    const { el } = await openPresented({
      getTill: practice.getTill,
      getDeviceEquipment: practice.getDeviceEquipment,
      pendingSimulationOutcome,
      pay,
    });
    expect(inPresented(el, "[data-quiet-pay-card]")).toHaveProperty("disabled", false);
    await takeOnReader(el);
    expect(api.pay).not.toHaveBeenCalled();
    await userEvent.click(inPresented(el, "[data-demo-reader-captured]")!);
    await flush(el);
    expect(vi.mocked(api.pay)).toHaveBeenCalledOnce();
    expect(vi.mocked(api.pay).mock.calls[0]![0]).toEqual({
      dining: "eat_in",
      expectedEdit: editOfBill,
      id: "wo-4",
      lines: [],
      shownInvoice: null,
      simulationOutcome: "captured",
    });
    expect(await sheetMessage(el)).toBe(t("sale.unconfirmed"));
    expect(pendingSimulationOutcome).toHaveBeenLastCalledWith("wo-4");
    await takeOnReader(el);
    expect(pay).toHaveBeenCalledTimes(2);
    expect(pay.mock.calls[1]![0]).toEqual(pay.mock.calls[0]![0]);
    expect(pay.mock.calls.map(([, options]) => options)).toEqual(
      Array(2).fill({ owed: "120.00", onSubmission: expect.any(Function) }),
    );
    expect(presented(el)).toBeNull();
    expect(documentChoice(el)).not.toBeNull();
  });

  it("Charge sends the whole presented bill to the chosen reader, then shows the document choice", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockResolvedValue({
        outcome: "captured",
        ticket: ticket(),
        captureWarning: { requestedAmount: "120.00", reportedAmount: "125.00" },
      }),
    });
    const charge = inPresented(el, "[data-quiet-pay-card]");
    expect(text(charge)).toContain(money("120.00"));
    await userEvent.click(charge!);
    await flush(el);

    expect(vi.mocked(api.pay)).toHaveBeenCalledOnce();
    expect(vi.mocked(api.pay).mock.calls[0]![0]).toEqual({
      dining: "eat_in",
      expectedEdit: editOfBill,
      id: "wo-4",
      lines: [],
      readerId: "r2",
      shownInvoice: null,
    });
    expect(vi.mocked(api.takeBillPayment)).not.toHaveBeenCalled();
    expect(vi.mocked(api.collectOrder)).not.toHaveBeenCalled();
    expect(presented(el)).toBeNull();
    expect(documentChoice(el)).not.toBeNull();
    expect(documentChoice(el)!.captureMessage).toContain(money("125.00"));
  });

  it.each([
    ["empty Cash", "browser Back"],
    ["typed Cash", "browser Back"],
    ["Other card machine", "browser Back"],
    ["the demo reader", "browser Back"],
    ["typed Cash", "the Back arrow"],
    ["Other card machine", "the Back arrow"],
  ])("%s on a presented table bill returns to Pay with %s", async (step, back) => {
    const demo = step === "the demo reader";
    const manual = step === "Other card machine";
    const { el } = await openPresented(
      demo ? { getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(null)) } : {},
      demo ? { cardProvider: "simulator", activeReaders: [] } : {},
    );
    const pay = await pageEntry(/\/payment\/pay$/);
    const choice = demo ? "card" : manual ? "manual" : "cash";
    const field = manual ? 'wt-input[name="externalRef"]' : 'wt-price-input[name="tendered"]';
    await userEvent.click(inPresented(el, `[data-quiet-pay-${choice}]`)!);
    const child = demo ? "[data-demo-reader-captured]" : field;
    await expect.poll(() => inPresented(el, child)).not.toBeNull();
    if (step === "typed Cash" || manual) {
      emit(inPresented(el, field)!, "wt-change", { value: manual ? "OP-7" : "150" });
      await presented(el)!.updateComplete;
    }
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await settledAt(pay.index + 1, `${pay.pathname}/window/1`);

    if (back === "browser Back") await pressBack(el);
    else
      await userEvent.click(inPresented(el, "wt-top-bar")!.shadowRoot!.querySelector("wt-button")!);
    if (manual) {
      await expect.poll(() => question.open).toBe(true);
      await userEvent.click(question.shadowRoot!.querySelector("[data-choice=discard]")!);
    }
    await expect
      .poll(() => presented(el)?.shadowRoot!.querySelector(`[data-quiet-pay-${choice}]`))
      .toBeTruthy();
    expect(question.open).toBe(false);
    await settledAt(pay.index, pay.pathname);
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(api.pay).not.toHaveBeenCalled();

    await pressBack(el);
    await expect.poll(() => presented(el)).toBeNull();
    await settledAt(pay.index - 1, pay.pathname.replace(/\/payment\/pay$/, ""));
  });

  it("the presented Cash screen sends €90 once for an €80.52 bill", async () => {
    const { el } = await openPresented({
      getPartyBills: vi.fn().mockResolvedValue([{ ...placedBill, outstanding: "80.52" }]),
    });
    const cash = inPresented(el, "[data-quiet-pay-cash]");
    expect(text(cash)).toBe(t("tender.cash"));
    await userEvent.click(cash!);
    await presented(el)!.updateComplete;
    [
      ...presented(el)!.shadowRoot!.querySelectorAll<HTMLElement & { label: string }>(
        "[data-cash-tile]",
      ),
    ]
      .find((tile) => tile.label === "€90")!
      .click();
    await presented(el)!.updateComplete;
    inPresented(el, "[data-cash-pay] [data-pay-continue]")!.click();
    await flush(el);

    expect(vi.mocked(api.collectOrder).mock.calls).toEqual([
      ["wo-4", { method: "cash", amount: "90.00", owed: "80.52" }, undefined, editOfBill, null],
    ]);
    expect(presented(el)).toBeNull();
  });

  it("wide presented Pay and Cash fill the order column at the bill's balance", async () => {
    const viewport = { width: innerWidth, height: innerHeight };
    await page.viewport(1280, 900);
    try {
      const { el, order } = await openPresented({ smallScreen: false });
      await expect.poll(() => order.wide).toBe(true);
      const edge = inOrder(order, "[data-draft-pane]")!.getBoundingClientRect().left;
      expect(edge).toBeGreaterThan(0);
      const panel = presented(el)!.shadowRoot!.querySelector("wt-dialog")!;
      expect(panel.fullScreen).toBe(true);
      expect(panel.panelInset).toBeCloseTo(edge, 0);
      await userEvent.click(inPresented(el, "[data-quiet-pay-cash]")!);
      await presented(el)!.updateComplete;

      expect(text(inPresented(el, "[data-cash-pay] [data-quiet-pay-amount]"))).toBe(
        money("120.00"),
      );
      expect(panel.panelInset).toBeCloseTo(edge, 0);
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("the Cash screen stays up while its payment is sent", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn(() => new Promise<TillSaleResult>(() => {})),
    });
    await userEvent.click(inPresented(el, "[data-quiet-pay-cash]")!);
    const sheet = presented(el)!;
    await sheet.updateComplete;
    await chooseCash(sheet, t("bill_pay.cash_exact"));
    await pressCashFoot(sheet);
    await flush(el);
    el.requestUpdate();
    await flush(el);

    expect(api.collectOrder).toHaveBeenCalledOnce();
    expect(sheet.busy).toBe(true);
    expect(sheet.confirmation).not.toBeUndefined();
    expect(cashScreen(sheet)).not.toBeNull();
    expect(cashFoot(sheet).loading).toBe(true);
  });

  it("another card machine's form stays up while its payment is sent", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn(() => new Promise<TillSaleResult>(() => {})),
    });
    await userEvent.click(inPresented(el, "[data-quiet-pay-manual]")!);
    await payFromSheet(el, { method: "manual", externalRef: "OP-7" });
    el.requestUpdate();
    await flush(el);

    expect(api.collectOrder).toHaveBeenCalledOnce();
    expect(presented(el)!.busy).toBe(true);
    expect(presented(el)!.confirmation).not.toBeUndefined();
    expect(inPresented(el, "[data-presented-pay-resend]")).toBeNull();
    expect(inPresented(el, "[data-pay-continue]")).toHaveProperty("loading", true);
  });

  it.each([
    ["wo-4", ""],
    ["wo-5", "4 · Bill 2. "],
  ])(
    "names only another bill when unsent dishes on %s block presented Cash",
    async (billId, prefix) => {
      const { el } = await openPresented({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([placedBill, billOf({ workingOrderId: "wo-5", billNumber: 2 })]),
        collectOrder: vi
          .fn()
          .mockRejectedValue({ code: "bill.unsent_dishes", status: 409, billId }),
      });
      await payFromSheet(el, { method: "cash", tendered: "120.00" });
      expect(presented(el)!.refusal?.text).toBe(prefix + t("bill_pay.unsent"));
    },
  );

  it("cash is collected with what was handed over, then the document choice shows", async () => {
    const { el } = await openPresented();
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(vi.mocked(api.collectOrder)).toHaveBeenCalledOnce();
    expect(vi.mocked(api.collectOrder).mock.calls[0]).toEqual([
      "wo-4",
      { method: "cash", amount: "150.00", owed: "120.00" },
      undefined,
      editOfBill,
      null,
    ]);
    expect(vi.mocked(api.pay)).not.toHaveBeenCalled();
    expect(presented(el)).toBeNull();
    expect(documentChoice(el)).not.toBeNull();
  });

  it("Done replaces the receipt address with the bill, and one Back leaves it", async () => {
    const { el } = await openPresented();
    await payFromSheet(el, { method: "cash", tendered: "120.00" });
    expect(location.pathname).toMatch(/\/bill\/wo-4\/payment\/receipt$/);
    const replace = vi.spyOn(history, "replaceState");
    try {
      const done =
        documentChoice(el)!.shadowRoot!.querySelector<HTMLElement>("[data-settlement-done]")!;
      done.click();
      await expect.poll(() => documentChoice(el)).toBeNull();
      expect(location.pathname).toMatch(/\/bill\/wo-4$/);
      expect(replace).toHaveBeenCalledTimes(1);
    } finally {
      replace.mockRestore();
    }
    history.back();
    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/z1");
    expect(floor(el)).not.toBeNull();
  });

  it("cash handed over beyond the bill shows the change to give back on the document choice", async () => {
    const { el } = await openPresented({
      collectOrder: vi
        .fn()
        .mockResolvedValue({ ...ticket(), tender: { method: "cash", change: "30.00" } }),
    });
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    const paid = documentChoice(el)!;
    await paid.updateComplete;
    expect(text(paid.shadowRoot!.querySelector("[data-settlement-change]"))).toBe(
      `${t("label.change")} ${money("30.00")}`,
    );
  });

  it("a card on another machine shows no change on the document choice", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn().mockResolvedValue({
        ...ticket(),
        tender: { method: "card", charged: "120.00", tip: "0.00", reference: "op-1" },
      }),
    });
    await payFromSheet(el, { method: "manual", externalRef: "op-1" });

    const paid = documentChoice(el)!;
    await paid.updateComplete;
    expect(paid.shadowRoot!.querySelector("[data-settlement-change]")).toBeNull();
  });

  it("another card machine is collected as a card of the whole amount with its operation number", async () => {
    const { el } = await openPresented();
    const manual = inPresented(el, "[data-quiet-pay-manual]");
    expect(text(manual)).toBe(t("bill_pay.method_other_terminal"));
    await userEvent.click(manual!);
    await presented(el)!.updateComplete;
    emit(inPresented(el, 'wt-input[name="externalRef"]')!, "wt-change", { value: "OP-7" });
    await presented(el)!.updateComplete;
    await userEvent.click(inPresented(el, "[data-pay-continue]")!);
    await flush(el);

    expect(vi.mocked(api.collectOrder).mock.calls[0]).toEqual([
      "wo-4",
      {
        method: "card",
        amount: "120.00",
        owed: "120.00",
        externalRef: "OP-7",
        externalProvider: "other",
      },
      undefined,
      editOfBill,
      null,
    ]);
    expect(vi.mocked(api.pay)).not.toHaveBeenCalled();
  });

  it("pays on the venue's listed machine and remembers it; a refusal naming it rereads setup", async () => {
    const key = `waitron.otherCardMachine.${till.nif}`;
    localStorage.setItem(key, "terrace");
    onTestFinished(() => localStorage.removeItem(key));
    const collectOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "management.request_invalid", field: "otherCardMachineId" })
      .mockResolvedValue(ticket());
    const { el, stubs } = await openPresented(
      { collectOrder },
      {
        otherCardMachines: [
          { id: "bar", name: "Bar terminal", paysInto: "other" },
          { id: "terrace", name: "Terrace terminal", paysInto: "other" },
        ],
      },
    );
    const record = async () => {
      await userEvent.click(inPresented(el, "[data-pay-continue]")!);
      await flush(el);
    };
    await userEvent.click(inPresented(el, "[data-quiet-pay-manual]")!);
    await presented(el)!.updateComplete;
    const reads = stubs.getTill.mock.calls.length;
    await record();
    await expect.poll(() => stubs.getTill.mock.calls.length).toBe(reads + 1);
    expect(inPresented(el, "wt-combobox")).toHaveProperty("error", t("other_card.removed"));
    emit(inPresented(el, "wt-combobox")!, "wt-change", { value: "bar" });
    await presented(el)!.updateComplete;
    await record();
    const on = (otherCardMachineId: string) => ({
      method: "card",
      amount: "120.00",
      owed: "120.00",
      otherCardMachineId,
    });
    expect(collectOrder.mock.calls.map((call) => call[1])).toEqual([on("terrace"), on("bar")]);
    expect(localStorage.getItem(key)).toBe("bar");
  });

  describe("a payment on a listed machine that got no answer", () => {
    const key = `waitron.otherCardMachine.${till.nif}`;
    const bar = { id: "bar", name: "Bar terminal", paysInto: "other" } as const;
    const terrace = { id: "terrace", name: "Terrace terminal", paysInto: "other" } as const;
    const onTerrace = {
      method: "card",
      amount: "120.00",
      owed: "120.00",
      externalRef: "OP-7",
      otherCardMachineId: "terrace",
    };

    /** Terrace terminal chosen and recorded with OP-7, no answer, and the sheet opened again on it. */
    async function lockedOnTerrace(collectOrder: Mock) {
      localStorage.removeItem(key);
      onTestFinished(() => localStorage.removeItem(key));
      const opened = await openPresented({ collectOrder }, { otherCardMachines: [bar, terrace] });
      const { el, order } = opened;
      await userEvent.click(inPresented(el, "[data-quiet-pay-manual]")!);
      await presented(el)!.updateComplete;
      emit(inPresented(el, "wt-combobox")!, "wt-change", { value: "terrace" });
      emit(inPresented(el, 'wt-input[name="externalRef"]')!, "wt-change", { value: "OP-7" });
      await presented(el)!.updateComplete;
      await userEvent.click(inPresented(el, "[data-pay-continue]")!);
      await flush(el);
      expect(presented(el)).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
      await pressPaySheet(el, order);
      await presented(el)!.updateComplete;
      expect(inPresented(el, "[data-presented-pay-resend]")).not.toBeNull();
      return opened;
    }

    it("still names the machine once setup drops it; refused for it, the payment is let go and the picker says so", async () => {
      const collectOrder = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValueOnce({
          code: "management.request_invalid",
          field: "otherCardMachineId",
          status: 400,
        })
        .mockResolvedValue(ticket());
      const { el, stubs } = await lockedOnTerrace(collectOrder);
      (el as unknown as { otherCardMachines: unknown[] }).otherCardMachines = [bar];
      await flush(el);
      expect(text(inPresented(el, "[data-outside-card-details]"))).toBe("Terrace terminal");

      const reads = stubs.getTill.mock.calls.length;
      inPresented(el, "[data-presented-pay-resend]")!.click();
      await flush(el);
      await expect.poll(() => stubs.getTill.mock.calls.length).toBe(reads + 1);
      expect(presented(el)!.confirmation).toBeUndefined();
      expect(inPresented(el, "[data-presented-pay-resend]")).toBeNull();
      expect(inPresented(el, "wt-combobox")).toHaveProperty("value", "");
      expect(inPresented(el, "wt-combobox")).toHaveProperty("error", t("other_card.removed"));
      expect(inPresented(el, 'wt-input[name="externalRef"]')).toHaveProperty("value", "OP-7");
      expect(localStorage.getItem(key)).toBeNull();

      emit(inPresented(el, "wt-combobox")!, "wt-change", { value: "bar" });
      await presented(el)!.updateComplete;
      await userEvent.click(inPresented(el, "[data-pay-continue]")!);
      await flush(el);
      expect(collectOrder.mock.calls.map((call) => call[1])).toEqual([
        onTerrace,
        onTerrace,
        { ...onTerrace, otherCardMachineId: "bar" },
      ]);
      expect(collectOrder.mock.calls[2]![2]).toBeUndefined();
      expect(localStorage.getItem(key)).toBe("bar");
    });

    it("Confirm payment, answered, remembers the machine", async () => {
      const collectOrder = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(ticket());
      const { el } = await lockedOnTerrace(collectOrder);
      inPresented(el, "[data-presented-pay-resend]")!.click();
      await flush(el);
      expect(collectOrder.mock.calls.map((call) => call[1])).toEqual([onTerrace, onTerrace]);
      expect(localStorage.getItem(key)).toBe("terrace");
    });
  });

  it.each(["card", "cash"] as const)(
    "the party's kitchen note is saved before a %s payment is sent",
    async (method) => {
      let saved!: (value: unknown) => void;
      const { el, order } = await openPresented({
        setKitchenNote: vi.fn(() => new Promise((resolve) => (saved = resolve))),
      });
      await closePresentedPay(el);
      const note = order.shadowRoot!.querySelector<HTMLElement>("till-order-kitchen-note")!;
      emit(note, "save-kitchen-note", {
        ...(note as unknown as { opening: object }).opening,
        scopeKey: (note as unknown as { scopeKey: string }).scopeKey,
        visit: (note as unknown as { visit: number }).visit,
        revision: 0,
        note: "Together",
      });
      await flush(el);
      expect(vi.mocked(api.setKitchenNote)).toHaveBeenCalledOnce();
      await pressPaySheet(el, order);
      if (method === "card") await takeOnReader(el);
      else await payFromSheet(el, { method: "cash", tendered: "150.00" });
      expect(vi.mocked(api.pay)).not.toHaveBeenCalled();
      expect(vi.mocked(api.collectOrder)).not.toHaveBeenCalled();

      saved({
        scope: { partyId: "v1" },
        note: "Together",
        revision: 1,
        ownerRevision: 4,
      });
      await flush(el);
      expect(
        method === "card" ? vi.mocked(api.pay) : vi.mocked(api.collectOrder),
      ).toHaveBeenCalledOnce();
    },
  );

  it("a declined card keeps the sheet open, saying so in today's words", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockResolvedValue({ outcome: "declined", failureReason: "generic_decline" }),
    });
    await takeOnReader(el);

    expect(presented(el)!.open).toBe(true);
    expect(presented(el)!.busy).toBe(false);
    expect(presented(el)!.refusal).toEqual({ code: "declined" });
    expect(
      presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
        .error,
    ).toBe(t("bill_pay.card_declined"));
    expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
  });

  it.each([
    ["network_unavailable", "card_network"],
    ["timeout", "card_timeout"],
  ] as const)("a card the reader answered %s keeps the sheet open as %s", async (outcome, code) => {
    const { el } = await openPresented({ pay: vi.fn().mockResolvedValue({ outcome }) });
    await takeOnReader(el);

    expect(presented(el)!.refusal).toEqual({ code });
  });

  /** Card, Cash and Other card machine on Pay: offered, greyed out, or not shown. */
  const tenders = (el: TillApp) =>
    ["card", "cash", "manual"].map((way) => {
      const button = inPresented(el, `[data-quiet-pay-${way}]`) as
        HTMLElementTagNameMap["wt-button"] | null;
      return button === null ? "none" : button.unavailable ? "greyed" : "on";
    });
  const cardLabel = (el: TillApp) =>
    inPresented(el, "[data-quiet-pay-card]")!.textContent!.replace(/\s+/g, " ").trim();
  /** A reader send under submission `sub-1` that the box answers with `outcome`. */
  const readerSend = (outcome: "timeout" | "declined") =>
    vi.fn(async (_req: unknown, options?: { onSubmission?: (id: string) => void }) => {
      options?.onSubmission?.("sub-1");
      return { outcome };
    });

  it("Charge sends the amount the presented Pay shows, and a bill that changed at the box is refused, says so and is read again", async () => {
    const pay = vi
      .fn()
      .mockRejectedValue({ code: "bill.allocation_changed", workingOrderId: "wo-4" });
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const { el } = await openPresented({ pay, getPartyBills });
    const reads = getPartyBills.mock.calls.length;

    await takeOnReader(el);

    expect(pay).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "wo-4" }),
      expect.objectContaining({ owed: "120.00" }),
    );
    expect(presented(el)!.refusal?.code).toBe("bill.allocation_changed");
    expect(await sheetMessage(el)).toBe(codeMessage("bill.allocation_changed"));
    await expect.poll(() => getPartyBills.mock.calls.length).toBe(reads + 1);
  });

  it.each([
    ["is settled", async () => [{ ...placedBill, status: "settled", outstanding: "0.00" }]],
    [
      "cannot be read",
      async () => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ] as const)(
    "Charge refused because the bill changed closes Pay and says the payment was not recorded when the bill read again %s",
    async (_how, bills) => {
      const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
      const pay = vi.fn(async () => {
        getPartyBills.mockImplementation(bills);
        throw { code: "bill.allocation_changed", workingOrderId: "wo-4" };
      });
      const { el } = await openPresented({ pay, getPartyBills });

      await takeOnReader(el);

      await expectRefusal(el, t("tender.owed_changed"));
      expect(presented(el)).toBeNull();
    },
  );

  it("Check again after a reader timeout, refused because the bill changed, never says the payment was not recorded on a bill read again as settled", async () => {
    const pay = readerSend("timeout");
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const { el } = await openPresented({ pay, getPartyBills });
    await takeOnReader(el);
    getPartyBills.mockResolvedValue([{ ...placedBill, status: "settled", outstanding: "0.00" }]);
    pay.mockRejectedValue({ code: "bill.allocation_changed", workingOrderId: "wo-4" });

    await takeOnReader(el);

    await vi.waitFor(() => expect(presented(el)!.amount).toBe("0.00"));
    await flush(el);
    expect(presented(el)!.refusal?.code).toBe("bill.allocation_changed");
    expect(page.getByText(t("tender.owed_changed")).query()).toBeNull();
  });

  it("after a reader timeout the presented Pay takes only Check again, Cash and Other card machine greyed, until a resend of that submission is declined", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    expect(tenders(el)).toEqual(["on", "on", "on"]);

    await takeOnReader(el);

    expect(presented(el)!.refusal).toEqual({ code: "card_timeout" });
    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
    expect(cardLabel(el)).toBe(t("bill_pay.recheck"));
    pay.mockImplementation(readerSend("declined"));
    await takeOnReader(el);
    expect(presented(el)!.refusal).toEqual({ code: "declined" });
    expect(tenders(el)).toEqual(["on", "on", "on"]);
    expect(cardLabel(el)).toBe(t("bill_pay.retry"));
  });

  it.each(["cash", "manual"])(
    "after a reader timeout the presented Pay shows Check again and no link, and greyed %s sends nothing and says why",
    async (way) => {
      const pay = readerSend("timeout");
      const { el, stubs } = await openPresented({ pay });
      await takeOnReader(el);
      expect(inPresented(el, "[data-recovery]")).toBeNull();
      expect(cardLabel(el)).toBe(t("bill_pay.recheck"));
      /** Calls to every box request other than a read, by name. */
      const sends = () =>
        Object.entries(stubs)
          .filter(([name, stub]) => !/^(get|read|list)/.test(name) && vi.isMockFunction(stub))
          .map(([name, stub]) => [name, (stub as ReturnType<typeof vi.fn>).mock.calls.length]);
      const before = sends();

      inPresented(el, `[data-quiet-pay-${way}]`)!.click();
      await flush(el);

      expect(sends()).toEqual(before);
      expect(pay).toHaveBeenCalledTimes(1);
      expect(inPresented(el, "[data-cash-pay]")).toBeNull();
      expect(inPresented(el, '[name="externalRef"]')).toBeNull();
      expect(await sheetMessage(el)).toBe(t("deferred_close.payment_unconfirmed"));
    },
  );

  it("Check again answered as still pending keeps the unconfirmed message even after reopening Pay", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    const line = () =>
      text(
        inPresented(el, "wt-form-actions")!.shadowRoot!.querySelector<HTMLElement>(
          '[role="alert"]',
        )!,
      );
    await takeOnReader(el);
    expect(line()).toBe(`${t("card.no_answer")}. ${t("card.pending_check")}`);

    pay.mockImplementation(async (_req, options) => {
      options?.onSubmission?.("sub-1");
      return { outcome: "timeout", pending: true } as never;
    });
    await takeOnReader(el);

    const unconfirmed = t("deferred_close.payment_unconfirmed");
    expect(line()).toBe(unconfirmed);
    expect(inPresented(el, "[data-recovery]")).toBeNull();
    emit(presented(el)!, "presented-pay-close");
    await vi.waitFor(() => expect(presented(el)).toBeNull());
    emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-4" });
    await vi.waitFor(() => expect(presented(el)).not.toBeNull());
    await flush(el);
    expect(line()).toBe(unconfirmed);

    pay.mockImplementation(readerSend("declined"));
    await takeOnReader(el);
    expect(line()).toBe(t("bill_pay.card_declined"));
  });

  it.each(["disk_full", "clock_unusable", "clock_unconfirmed"])(
    "Check again answered as still pending offers no manager for a card the box has yet to record for %s",
    async (reason) => {
      const answer = (outcome: () => unknown) =>
        vi.fn(async (_req: unknown, options?: { onSubmission?: (id: string) => void }) => {
          options?.onSubmission?.("sub-1");
          return (await outcome()) as never;
        });
      const pay = answer(() =>
        Promise.reject({ code: "sale.charged_not_recorded", reason, status: 507 }),
      );
      const { el } = await openPresented({ pay });
      await takeOnReader(el);

      pay.mockImplementation(answer(() => ({ outcome: "timeout", pending: true })));
      await takeOnReader(el);

      expect(pay).toHaveBeenCalledTimes(2);
      const line = inPresented(el, "wt-form-actions")!.shadowRoot!.querySelector<HTMLElement>(
        '[role="alert"]',
      )!;
      expect(text(line)).toBe(t("deferred_close.payment_unconfirmed"));
    },
  );

  const presentedLine = (el: TillApp) =>
    text(
      inPresented(el, "wt-form-actions")!.shadowRoot!.querySelector<HTMLElement>('[role="alert"]'),
    );

  it.each([
    { outcome: "declined", said: "bill_pay.card_declined" },
    { outcome: "network_unavailable", said: "bill_pay.card_unreachable" },
  ] as const)(
    "Check again answered as $outcome on a bill that owes another amount by then says both, and offers to charge the new amount",
    async ({ outcome, said }) => {
      const pay = readerSend("timeout");
      const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
      const { el } = await openPresented({ pay, getPartyBills });
      await takeOnReader(el);
      getPartyBills.mockResolvedValue([{ ...placedBill, outstanding: "32.00" }]);
      pay.mockImplementation(async (_req, options) => {
        options?.onSubmission?.("sub-1");
        return { outcome, owedChanged: true } as never;
      });

      await takeOnReader(el);

      await vi.waitFor(() => expect(presented(el)!.amount).toBe("32.00"));
      expect(presentedLine(el)).toBe(`${t(said)} ${codeMessage("bill.allocation_changed")}`);
      expect(cardLabel(el)).toBe(
        t("bill_pay.charge_on_reader").replace("{amount}", () => formatMoney("32.00", "en")),
      );
    },
  );

  it.each([
    { outcome: "declined", said: "bill_pay.card_declined", retries: true },
    { outcome: "network_unavailable", said: "bill_pay.card_unreachable", retries: false },
  ] as const)(
    "Check again answered as $outcome for another amount, the bill read again owing what Pay shows, says only that the card was not taken",
    async ({ outcome, said, retries }) => {
      const pay = readerSend("timeout");
      const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
      const { el } = await openPresented({ pay, getPartyBills });
      const charge = cardLabel(el);
      await takeOnReader(el);
      getPartyBills.mockClear();
      pay.mockImplementation(async (_req, options) => {
        options?.onSubmission?.("sub-1");
        return { outcome, owedChanged: true } as never;
      });

      await takeOnReader(el);

      await vi.waitFor(() => expect(getPartyBills).toHaveBeenCalled());
      await flush(el);
      expect(presented(el)!.amount).toBe(placedBill.outstanding);
      expect(presentedLine(el)).toBe(t(said));
      expect(cardLabel(el)).toBe(retries ? t("bill_pay.retry") : charge);
    },
  );

  it("Check again answered as declined on a bill that owes the same says only that, and offers Try again", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    await takeOnReader(el);
    pay.mockImplementation(readerSend("declined"));

    await takeOnReader(el);

    expect(presentedLine(el)).toBe(t("bill_pay.card_declined"));
    expect(cardLabel(el)).toBe(t("bill_pay.retry"));
  });

  it("Check again answered as declined, another device having paid part of the bill since, shows what the presented bill still owes", async () => {
    const pay = readerSend("timeout");
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const { el } = await openPresented({ pay, getPartyBills });
    await takeOnReader(el);
    getPartyBills.mockResolvedValue([{ ...placedBill, outstanding: "32.00" }]);
    pay.mockImplementation(async (_req, options) => {
      options?.onSubmission?.("sub-1");
      return { outcome: "declined", owedChanged: true } as never;
    });

    await takeOnReader(el);

    await vi.waitFor(() => expect(presented(el)!.amount).toBe("32.00"));
    expect(tenders(el)).toEqual(["on", "on", "on"]);
    expect(presented(el)!.refusal?.code).toBe("declined");
  });

  /** The table's Pay closed on a reader timeout and opened again, the box then holding that card as
   * `state` and the table's bills as `bills`. */
  async function reopenedOnceEnded(
    state: "received" | "failed",
    bills: () => Promise<PartyBill[]>,
  ) {
    const dropWholeBill = vi.fn();
    const getPartyBills = vi.fn().mockResolvedValue([placedBill]);
    const { el } = await openPresented({
      pay: readerSend("timeout"),
      dropWholeBill,
      getPartyBills,
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          payments: [paymentOf({ method: "card", entry: "reader", submissionId: "sub-1", state })],
        }),
      ),
    });
    await takeOnReader(el);
    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
    emit(presented(el)!, "presented-pay-close");
    await vi.waitFor(() => expect(presented(el)).toBeNull());
    getPartyBills.mockClear().mockImplementation(bills);
    emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-4" });
    await vi.waitFor(() => expect(presented(el)).not.toBeNull());
    return { el, dropWholeBill, getPartyBills };
  }

  it("the presented Pay opened again once the box has ended the card as not taken offers every way", async () => {
    const { el, dropWholeBill } = await reopenedOnceEnded("failed", async () => [placedBill]);

    await vi.waitFor(() => expect(tenders(el)).toEqual(["on", "on", "on"]));
    expect(dropWholeBill).toHaveBeenCalledExactlyOnceWith("wo-4", "sub-1");
  });

  it.each(["failed", "received"] as const)(
    "the presented Pay opened again on a card the box has ended as %s says the bill changed only when it owes another amount",
    async (state) => {
      const changed = await reopenedOnceEnded(state, async () => [
        { ...placedBill, outstanding: "32.00" },
      ]);
      await vi.waitFor(() => expect(tenders(changed.el)).toEqual(["on", "on", "on"]));
      expect(presentedLine(changed.el)).toBe(codeMessage("bill.allocation_changed"));
      changed.el.remove();

      const same = await reopenedOnceEnded(state, async () => [placedBill]);
      await vi.waitFor(() => expect(tenders(same.el)).toEqual(["on", "on", "on"]));
      expect(presentedLine(same.el)).toBe("");
    },
  );

  it("the presented Pay opened again once the box has ended the card as not taken, another device having paid part of the bill since, offers every way for what is still owed", async () => {
    const { el } = await reopenedOnceEnded("failed", async () => [
      { ...placedBill, outstanding: "32.00" },
    ]);

    await vi.waitFor(() => expect(tenders(el)).toEqual(["on", "on", "on"]));
    expect(presented(el)!.amount).toBe("32.00");
  });

  it("the presented Pay opened again on a card the box has taken stays, with only Check again, when the bill cannot be read again", async () => {
    const { el, getPartyBills } = await reopenedOnceEnded("received", async () => {
      throw new TypeError("Failed to fetch");
    });

    await vi.waitFor(() => expect(getPartyBills).toHaveBeenCalled());
    await flush(el);
    expect(presented(el)).not.toBeNull();
    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
  });

  it("the presented Pay opened again once the box has taken part of the bill on the card offers every way for what is still owed", async () => {
    const { el } = await reopenedOnceEnded("received", async () => [
      { ...placedBill, outstanding: "32.00" },
    ]);

    await vi.waitFor(() => expect(tenders(el)).toEqual(["on", "on", "on"]));
    expect(presented(el)!.amount).toBe("32.00");
  });

  it("the presented Pay closed after a reader timeout and opened again says a payment could not be confirmed, until the reader answers", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    const closeAndOpen = async () => {
      emit(presented(el)!, "presented-pay-close");
      await vi.waitFor(() => expect(presented(el)).toBeNull());
      emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-4" });
      await vi.waitFor(() => expect(presented(el)).not.toBeNull());
      await flush(el);
    };
    await takeOnReader(el);

    await closeAndOpen();

    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
    expect(await sheetMessage(el)).toBe(t("deferred_close.payment_unconfirmed"));
    pay.mockImplementation(readerSend("declined"));
    await takeOnReader(el);
    expect(await sheetMessage(el)).toBe(t("bill_pay.card_declined"));
    await closeAndOpen();
    expect(tenders(el)).toEqual(["on", "on", "on"]);
    expect(await sheetMessage(el)).toBe("");
  });

  it("a decline of a different submission gives the presented Pay back every way to pay", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    await takeOnReader(el);
    pay.mockImplementation(async (_req, options) => {
      options?.onSubmission?.("sub-2");
      return { outcome: "declined" } as never;
    });

    await takeOnReader(el);

    expect(presented(el)!.refusal).toEqual({ code: "declined" });
    expect(tenders(el)).toEqual(["on", "on", "on"]);
  });

  it("after a reader timeout, a resend the box refuses as already in progress, then a declined new Charge, gives Pay back every way to pay", async () => {
    const pay = readerSend("timeout");
    const { el } = await openPresented({ pay });
    await takeOnReader(el);
    pay.mockRejectedValueOnce({ code: "reader.payment_in_progress", status: 409 });
    await takeOnReader(el);
    expect(tenders(el)).toEqual(["on", "greyed", "greyed"]);
    pay.mockImplementation(async (_req, options) => {
      options?.onSubmission?.("sub-2");
      return { outcome: "declined" } as never;
    });

    await takeOnReader(el);

    expect(presented(el)!.refusal).toEqual({ code: "declined" });
    expect(tenders(el)).toEqual(["on", "on", "on"]);
  });

  it("a Charge that failed to reach the box before any payment was sent leaves Pay offering every way to pay", async () => {
    const pay = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { el } = await openPresented({ pay });

    await takeOnReader(el);

    expect(await sheetMessage(el)).toBe(t("sale.unconfirmed"));
    expect(tenders(el)).toEqual(["on", "on", "on"]);
    pay.mockImplementation(async (_req, options) => {
      options?.onSubmission?.("sub-2");
      return { outcome: "declined" } as never;
    });
    await takeOnReader(el);
    expect(tenders(el)).toEqual(["on", "on", "on"]);
  });

  it("after a reader timeout, a device that can no longer use the reader says so on Pay, not that it takes no payments", async () => {
    const { el } = await openPresented({ pay: readerSend("timeout") });
    await takeOnReader(el);
    const app = el as unknown as { capabilities: readonly string[] };

    app.capabilities = app.capabilities.filter((flag) => flag !== "integrated-card-payment");
    await flush(el);

    expect(tenders(el)).toEqual(["none", "greyed", "greyed"]);
    const text = presented(el)!.shadowRoot!.textContent!;
    expect(text).toContain(t("card_reader.not_set_up"));
    expect(text).not.toContain(t("bill_pay.no_method"));
  });

  it("a card the reader did not answer for says so in the pay card's words", async () => {
    const { el } = await openPresented({ pay: vi.fn().mockResolvedValue({ outcome: "timeout" }) });
    await takeOnReader(el);

    expect(await sheetMessage(el)).toBe(`${t("card.no_answer")}. ${t("card.pending_check")}`);
  });

  it("a card refused for good says the sale was refused, on the sheet", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockRejectedValue({ code: "fiscal.record_invalid" }),
    });
    await takeOnReader(el);

    expect(presented(el)!.open).toBe(true);
    expect(await sheetMessage(el)).toBe(t("sale.refused"));
    expect(appText(el)).not.toContain(t("sale.refused"));
  });

  it("a card with no answer from the server says to check the sale, on the sheet", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await takeOnReader(el);

    expect(presented(el)!.open).toBe(true);
    expect(await sheetMessage(el)).toBe(t("sale.unconfirmed"));
  });

  it.each([true, false])(
    "a card on the reader refused by a box handing over names the handover only when no earlier tap went unanswered (earlier unanswered: %s)",
    async (unanswered) => {
      const steppingDown = { code: "handover.stepping_down", status: 503 };
      const pay = unanswered
        ? vi
            .fn()
            .mockRejectedValueOnce(new TypeError("Failed to fetch"))
            .mockRejectedValue(steppingDown)
        : vi.fn().mockRejectedValue(steppingDown);
      const { el } = await openPresented({ pay });
      if (unanswered) {
        await takeOnReader(el);
        expect(await sheetMessage(el)).toBe(t("sale.unconfirmed"));
      }
      await takeOnReader(el);

      expect(pay).toHaveBeenCalledTimes(unanswered ? 2 : 1);
      expect(await sheetMessage(el)).toBe(
        unanswered ? t("sale.unconfirmed") : codeMessage("handover.stepping_down"),
      );
    },
  );

  it("a reader card charged but not recorded because invoices are stopped says both and links to recovery", async () => {
    const answer = json(
      {
        error: {
          code: "sale.charged_not_recorded",
          params: { reason: "issuance_refused", recoveryUrl: "/recovery/fiscal-conflict" },
        },
      },
      507,
    );
    const owed = {
      workingOrderId: "wo-4",
      status: "placed",
      total: "120.00",
      outstanding: "120.00",
      payments: [],
    };
    const box = new RealTillApi("", async (_, init) =>
      init?.method === "POST" ? answer : json(owed),
    );
    const { el } = await openPresented({ pay: box.pay.bind(box) });
    await takeOnReader(el);

    await vi.waitFor(async () =>
      expect(await sheetMessage(el)).toBe("Card charged. New invoices are stopped."),
    );
    const link = inPresented(el, "[data-recovery]");
    expect(link?.getAttribute("href")).toBe("/recovery/fiscal-conflict");
    expect(text(link)).toBe("Open recovery");
  });

  it("a card refused while a payment is in flight says so as the pay card does", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockRejectedValue({ code: "order.payment_in_flight" }),
    });
    await takeOnReader(el);

    expect(await sheetMessage(el)).toBe(t("sale.payment_in_flight"));
  });

  it("a card refused because this device may not take card payments says so", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockRejectedValue({ code: "device.forbidden_action", action: "pay" }),
    });
    await takeOnReader(el);

    expect(await sheetMessage(el)).toBe(t("card_reader.not_set_up"));
  });

  it.each([
    [{ code: "order.payment_in_flight" }, "sale.payment_in_flight"],
    [
      { code: "authorization.not_permitted", permission: "payment.take" },
      "take_payment.not_permitted",
    ],
    [{ code: "fiscal.record_invalid" }, "sale.refused"],
    [{ code: "something.else" }, "sale.error"],
    [{ code: "storage.disk_full", status: 507 }, "sale.disk_full"],
  ] as const)("a cash send refused as %o says %s, as the pay card does", async (error, key) => {
    const { el } = await openPresented({ collectOrder: vi.fn().mockRejectedValue(error) });
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(presented(el)!.open).toBe(true);
    expect(await sheetMessage(el)).toBe(t(key));
    expect(appText(el)).not.toContain(t(key));
  });

  it("a cash send refused for a wrong clock shows the date the box's clock reads, on the sheet", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn().mockRejectedValue({
        code: "clock.unusable",
        clockAt: "2001-01-01T11:00:00.000Z",
        offsetMinutes: 60,
        status: 409,
      }),
    });
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(await sheetMessage(el)).toBe(t("sale.clock_unusable").replace("{date}", "1 Jan 2001"));
  });

  it("a cash send refused for a wrong clock names the date while Check the time is available", async () => {
    const marker = {
      owner: "box-clock",
      key: "clock.check_time",
      code: "clock.check_time",
      severity: "error",
      params: {},
    };
    const { el } = await openPresented({
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue({ ...equipmentWith(SECOND_READER), notices: [marker] }),
      collectOrder: vi.fn().mockRejectedValue({
        code: "clock.unusable",
        clockAt: "2001-01-01T11:00:00.000Z",
        offsetMinutes: 60,
        status: 409,
      }),
    });
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(await sheetMessage(el)).toBe(
      t("sale.clock_unusable_check").replace("{date}", "1 Jan 2001"),
    );
  });

  it.each([
    { method: "cash", tendered: "150.00" },
    { method: "manual", externalRef: "OP-4417" },
  ] as const)(
    "a sheet send of $method the till refuses itself while no box answers says no box is taking sales",
    async (detail) => {
      const { el } = await openPresented({
        collectOrder: vi.fn().mockRejectedValue({ code: "server.waiting_sales", status: 503 }),
      });
      await payFromSheet(el, detail);

      expect(presented(el)!.open).toBe(true);
      const said = await sheetMessage(el);
      expect(said).not.toBe(t("sale.error"));
      expect(said).toBe(codeMessage("server.waiting_sales"));
    },
  );

  it("a sheet send on a terminal the box does not talk to, refused for a full disk, adds the card advice", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
    });
    await payFromSheet(el, { method: "manual", externalRef: "OP-4417" });

    expect(await sheetMessage(el)).toBe(t("sale.disk_full_manual_card"));
  });

  it.each([
    [{ code: "storage.disk_full", status: 507 }, "sale.disk_full"],
    [
      {
        code: "sale.charged_not_recorded",
        workingOrderId: "wo-1",
        reason: "disk_full",
        status: 507,
      },
      "sale.charged_disk_full",
    ],
  ] as const)("a reader card refused as %o says %s on the sheet", async (error, key) => {
    const { el } = await openPresented({ pay: vi.fn().mockRejectedValue(error) });
    await takeOnReader(el);

    expect(presented(el)!.open).toBe(true);
    expect(await sheetMessage(el)).toBe(t(key));
  });

  it("a reader card refused for a wrong clock shows the date the box's clock reads", async () => {
    const { el } = await openPresented({
      pay: vi.fn().mockRejectedValue({
        code: "clock.unusable",
        clockAt: "2001-01-01T11:00:00.000Z",
        offsetMinutes: 60,
        status: 409,
      }),
    });
    await takeOnReader(el);

    expect(await sheetMessage(el)).toBe(t("sale.clock_unusable").replace("{date}", "1 Jan 2001"));
  });

  it("a cash send refused as paid meanwhile says so on the sheet and reads the bills again", async () => {
    const { el } = await openPresented({
      collectOrder: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
    });
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(presented(el)!.open).toBe(true);
    expect(await sheetMessage(el)).toBe(t("bill.pay_with_bill_payments"));
    expect(appText(el)).not.toContain(t("bill.pay_with_bill_payments"));
    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  });

  it("an opening read answering after a cash send was refused while it was out picks up no reader", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue({
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", null, [SECOND_READER, THIRD_READER]),
      ],
    });
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentWith(SECOND_READER));
    const { el } = await mountApp(
      onPhone({
        getPartyBills: vi.fn().mockResolvedValue([placedBill]),
        collectOrder: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
        getDeviceEquipment,
        setDeviceEquipment,
      }),
    );
    const order = await openPhoneTable(el);
    let answer!: (equipment: DeviceEquipment) => void;
    getDeviceEquipment.mockImplementationOnce(
      () => new Promise<DeviceEquipment>((resolve) => (answer = resolve)),
    );
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(typeof answer).toBe("function"));
    await payFromSheet(el, { method: "cash", tendered: "150.00" });
    expect(vi.mocked(api.collectOrder)).toHaveBeenCalledOnce();
    expect(presented(el)!.open).toBe(true);
    expect(presented(el)!.busy).toBe(false);

    answer({
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", null, [SECOND_READER]),
      ],
    });
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
  });

  it("a cash send with no answer closes the sheet, leaving the bill's one Pay", async () => {
    const { el, order } = await openPresented({
      collectOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    await payFromSheet(el, { method: "cash", tendered: "150.00" });

    expect(presented(el)).toBeNull();
    expect(order.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")).toBeNull();
    expect(inOrder(order, "[data-pay-sheet]")).not.toBeNull();
  });

  const lookBackgrounds = new Map<string, string>();
  it.each([
    ["light", 390],
    ["light", 1280],
    ["dark", 390],
    ["dark", 1280],
  ] as const)("looks right opened from the bill, %s at %i px", async (theme, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      setLocale("es-ES");
      api = stubApi(onPhone({ getPartyBills: vi.fn().mockResolvedValue([placedBill]) }));
      const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await presented(el)!.updateComplete;
      const panel = presented(el)!
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      lookBackgrounds.set(`${theme}-${width}`, background);
      if (theme === "dark") expect(background).not.toBe(lookBackgrounds.get(`light-${width}`));
      const shot = `__screenshots__/look/a796-presented-from-bill-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-presented-from-bill-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const take = inPresented(el, "[data-quiet-pay-card]")!.getBoundingClientRect();
      await commands.writeFile(
        `src/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          takeInside: take.right <= box.right && take.left >= box.left,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("Close shuts the sheet without a payment", async () => {
    const { el } = await openPresented();
    await closePresentedPay(el);

    expect(presented(el)).toBeNull();
    expect(vi.mocked(api.pay)).not.toHaveBeenCalled();
    expect(vi.mocked(api.collectOrder)).not.toHaveBeenCalled();
  });
});

describe("an unanswered presented payment on a handheld", () => {
  const placedBill = billOf({ status: "placed", receiptAvailable: true });
  const noAnswer = () => new TypeError("Failed to fetch");
  const asked = {
    cash: { method: "cash", tendered: "150.00" },
    manual: { method: "manual", externalRef: "operation-17" },
  } as const satisfies Record<string, PresentedPayDetail>;
  const tenderOf = {
    cash: { method: "cash", amount: "150.00", owed: "120.00" },
    manual: { method: "card", amount: "120.00", externalRef: "operation-17", owed: "120.00" },
  } as const;

  /** The bill's sheet opened, `method` sent from it, and the sheet opened again after no answer. */
  async function sentWithNoAnswer(
    method: "cash" | "manual",
    collectOrder: ReturnType<typeof vi.fn>,
  ) {
    const { el } = await mountApp(
      onPhone({ getPartyBills: vi.fn().mockResolvedValue([placedBill]), collectOrder }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    emit(presented(el)!, "presented-pay", asked[method]);
    await flush(el);
    expect(presented(el)).toBeNull();
    await pressPaySheet(el, order);
    await presented(el)!.updateComplete;
    return { el, order };
  }

  async function expectLockedOn(el: TillApp, method: "cash" | "manual"): Promise<void> {
    const sheet = presented(el)!;
    await sheet.updateComplete;
    expect(sheet.open).toBe(true);
    expect(sheet.confirmation?.tender).toEqual(tenderOf[method]);
    expect(inPresented(el, "[data-presented-pay-resend]")).not.toBeNull();
    expect(inPresented(el, "till-pay-equipment")).toBeNull();
    expect(text(inPresented(el, '[role="status"]'))).toBe(t("sale.unconfirmed"));
    if (method === "cash")
      expect(text(inPresented(el, "[data-pay-tendered] dd"))).toBe(money("150.00"));
    else {
      const ref = inPresented(el, 'wt-input[name="externalRef"]') as HTMLElement & {
        value: string;
        disabled: boolean;
      };
      expect(ref.value).toBe("operation-17");
      expect(ref.disabled).toBe(true);
    }
  }

  /** A share taken from the open bill's sheet gets no answer — or, with `out`, is still waiting for
   * one — the sheet is closed, and the bill is then presented: the table is opened again on it. */
  async function partUnconfirmedThenPresented(
    out = false,
    takeBillPayment: Mock = out
      ? vi.fn(() => new Promise<BillPaymentResult>(() => {}))
      : vi.fn().mockRejectedValue(noAnswer()),
  ) {
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const { el } = await mountApp(
      onPhone({
        getPartyBills,
        takeBillPayment,
        previewBillPayment: vi.fn().mockResolvedValue({
          ...wholeCard,
          applied: "40.00",
          charged: "40.00",
        }),
      }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    if (out) expect(takeBillPayment).toHaveBeenCalledOnce();
    else
      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
        .toBe(t("bill_pay.unconfirmed"));
    const original = structuredClone(
      (takeBillPayment.mock.calls.at(-1) as unknown as [string, BillPaymentRequest])[1],
    );
    await closeBillPay(el);
    getPartyBills.mockResolvedValue([placedBill]);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const order = tableOrder(el);
    await showBillFooter(order);
    return { el, order, takeBillPayment, original };
  }

  it("Pay on a bill presented after a share got no answer opens that share, locked on Check again", async () => {
    const { el, order, takeBillPayment, original } = await partUnconfirmedThenPresented();
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());

    await pressPaySheet(el, order);

    expect(presented(el)).toBeNull();
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    expect(location.pathname).toMatch(/\/payment\/pay$/);
    expect(push).toHaveBeenCalledOnce();
    takeBillPayment.mockResolvedValueOnce(
      takenOf(
        { method: "card", entry: "reader", applied: "40.00", tendered: null, change: null },
        { received: "40.00", outstanding: "80.00" },
      ),
    );
    await press(el, "[data-pay-confirm]");
    expect(takeBillPayment.mock.calls.at(-1)![1]).toEqual(original);
    expect(api.collectOrder).not.toHaveBeenCalled();
  });

  it("Pay on a bill presented while a share is still waiting for its answer opens that share, held, and sends nothing", async () => {
    const { el, order, takeBillPayment } = await partUnconfirmedThenPresented(true);
    const sends = takeBillPayment.mock.calls.length;

    await pressPaySheet(el, order);

    expect(presented(el)).toBeNull();
    await vi.waitFor(() => expect(dialog(el)?.confirmationLocked).toBe(true));
    expect(dialog(el)!.busy).toBe(true);
    expect(paymentStart(el)).toBeNull();
    expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.sending"));
    await press(el, "[data-pay-confirm]");
    expect(takeBillPayment).toHaveBeenCalledTimes(sends);
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(api.pay).not.toHaveBeenCalled();
  });

  it("a share answered while Pay's held sheet is open leaves the form whose Pay items lists the bill's items", async () => {
    let answer: (value: BillPaymentResult) => void = () => {};
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((resolve) => (answer = resolve)),
    );
    const { el, order } = await partUnconfirmedThenPresented(true, takeBillPayment);
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(dialog(el)?.confirmationLocked).toBe(true));

    answer(
      takenOf(
        { method: "card", entry: "reader", applied: "40.00", tendered: null, change: null },
        { received: "40.00", outstanding: "80.00" },
      ),
    );
    await flush(el);
    await vi.waitFor(() => expect(dialog(el)!.confirmationLocked).toBe(false));
    await choosePayWay(el, "items");

    expect(inDialog(el, "[data-items-none]")).toBeNull();
    expect(dialog(el)!.shadowRoot!.querySelectorAll("wt-dish-pick-row").length).toBeGreaterThan(0);
  });

  it.each([
    ["cash", asked.cash],
    ["another card machine", asked.manual],
    ["a card on the reader", { method: "card", readerId: "r2" }],
  ] as const)(
    "%s sent from a presented sheet still open when a bill payment began holding the bill is refused on the sheet",
    async (_name, detail: PresentedPayDetail) => {
      const takeBillPayment = vi.fn(() => new Promise<BillPaymentResult>(() => {}));
      const { el } = await mountApp(
        onPhone({
          getPartyBills: vi.fn().mockResolvedValue([placedBill]),
          takeBillPayment,
          previewBillPayment: vi
            .fn()
            .mockResolvedValue({ ...wholeCard, applied: "40.00", charged: "40.00" }),
        }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      emit(order, "bill-pay", { way: "share", lines: [] });
      await flush(el);
      await choosePayWay(el, "share");
      await splitAmong(el, 3);
      await choosePayMethod(el, "card");
      await takeBillPaymentFromDialog(el);
      expect(takeBillPayment).toHaveBeenCalledOnce();

      emit(presented(el)!, "presented-pay", detail);
      await flush(el);
      await presented(el)!.updateComplete;

      expect(
        presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
          "wt-form-actions",
        )!.error,
      ).toBe(t("bill_pay.sending"));
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(api.pay).not.toHaveBeenCalled();
    },
  );

  it("a whole payment from Find a bill's Pay refused for a share that got no answer names the handheld's Pay, which reopens the share on Check again", async () => {
    const takeBillPayment = vi.fn().mockRejectedValue(noAnswer());
    const { el } = await mountApp(
      onPhone({
        takeBillPayment,
        previewBillPayment: vi
          .fn()
          .mockResolvedValue({ ...wholeCard, applied: "40.00", charged: "40.00" }),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    await closeBillPay(el);

    const found = await payFoundTableBill(el, api);

    expect(found.refusal).toEqual({
      code: "bill_pay.unconfirmed_elsewhere_handheld",
      text: t("bill_pay.unconfirmed_elsewhere_handheld"),
    });
    expect(api.collectOrder).not.toHaveBeenCalled();
    expect(api.recordSale).not.toHaveBeenCalled();
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    await showBillFooter(tableOrder(el));
    await pressPaySheet(el, tableOrder(el));
    await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10_000 }).toBe(true);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
  });

  /** Signs out, signs in as Luis with `permissions` and opens the table again. */
  async function signInAgain(el: TillApp, permissions: string[]) {
    emit(shell(el), "logout");
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
    if (question?.open) await discardUnsavedLeave(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Luis", permissions });
    await flush(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el), "open-table", { tableId: "t4", seated: true });
    await flush(el);
    const order = tableOrder(el);
    await showBillFooter(order);
    return order;
  }

  /** Signs in again as Luis, who may take payments, and presses the bill's Pay. */
  async function signInAgainAndReopen(el: TillApp): Promise<void> {
    await pressPaySheet(el, await signInAgain(el, ["payment.take"]));
  }

  async function resend(el: TillApp): Promise<void> {
    inPresented(el, "[data-presented-pay-resend]")!.click();
    await flush(el);
  }

  it.each(["cash", "manual"] as const)(
    "a %s payment with no answer reopens the sheet locked on it, and its action sends it again; answered, the document choice shows",
    async (method) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(noAnswer())
        .mockResolvedValueOnce(invoiceOf("120.00", "F2"));
      const { el, order } = await sentWithNoAnswer(method, send);

      expect(order.shadowRoot!.querySelector("till-tender-pay")).toBeNull();
      await expectLockedOn(el, method);
      await resend(el);

      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[0]).toEqual([
        "wo-4",
        tenderOf[method],
        undefined,
        expect.objectContaining({ billId: "wo-4" }),
        null,
      ]);
      expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
      expect(vi.mocked(api.pay)).not.toHaveBeenCalled();
      expect(presented(el)).toBeNull();
      expect(documentChoice(el)).not.toBeNull();
    },
  );

  it("Pay reopens the locked sheet on a payment sent before payments paused for the time", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentWith(SECOND_READER));
      const { el } = await mountApp(
        onPhone({
          getPartyBills: vi.fn().mockResolvedValue([placedBill]),
          collectOrder: vi.fn().mockRejectedValue(noAnswer()),
          getDeviceEquipment,
        }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      emit(presented(el)!, "presented-pay", asked.cash);
      await flush(el);
      expect(presented(el)).toBeNull();
      getDeviceEquipment.mockResolvedValue({
        ...equipmentWith(SECOND_READER),
        notices: [CLOCK_WAITING],
      });
      vi.advanceTimersByTime(15_000);
      await flush(el);
      expect((el as unknown as { staffNotices: unknown[] }).staffNotices).toContainEqual(
        CLOCK_WAITING,
      );

      await pressPaySheet(el, order);

      expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).toBeNull();
      await expectLockedOn(el, "cash");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a resend with no answer keeps the sheet open and locked on the same payment", async () => {
    const send = vi.fn().mockRejectedValue(noAnswer());
    const { el } = await sentWithNoAnswer("cash", send);
    await resend(el);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    await expectLockedOn(el, "cash");
    expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeNull();
  });

  it("a resend refused as not recorded frees the bill: the sheet then opens unlocked", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce({ code: "draft.out_of_date" });
    const { el, order } = await sentWithNoAnswer("cash", send);
    await resend(el);
    await closePresentedPay(el);
    await pressPaySheet(el, order);
    await presented(el)!.updateComplete;

    expect(presented(el)!.confirmation).toBeUndefined();
    expect(inPresented(el, "[data-presented-pay-resend]")).toBeNull();
    expect(inPresented(el, "[data-quiet-pay-card]")).not.toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["cash", "sale.disk_full"],
    ["manual", "sale.disk_full_manual_card"],
  ] as const)(
    "a %s resend refused for a full disk says so on the sheet in that tender's words",
    async (method, key) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(noAnswer())
        .mockRejectedValueOnce({ code: "storage.disk_full", status: 507 });
      const { el } = await sentWithNoAnswer(method, send);
      await resend(el);
      await presented(el)!.updateComplete;

      expect(send).toHaveBeenCalledTimes(2);
      expect(
        presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
          "wt-form-actions",
        )!.error,
      ).toBe(t(key));
    },
  );

  it("a hand-keyed card resend refused by a box handing over stays locked as unconfirmed without reporting a terminal charge", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce({ code: "handover.stepping_down", status: 503 });
    const { el } = await sentWithNoAnswer("manual", send);
    await resend(el);
    await presented(el)!.updateComplete;

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    const error = presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
      "wt-form-actions",
    )!.error;
    expect(error ?? "").not.toContain(t("sale.chain_handed_over_manual_card"));
    expect(error ?? "").not.toContain(codeMessage("handover.stepping_down"));
    await expectLockedOn(el, "manual");
  });

  it.each(["cash", "manual"] as const)(
    "a %s resend the till refuses itself while no box answers stays locked as unconfirmed, and goes out with the same id once one answers",
    async (method) => {
      let answering = true;
      const router = new ServerRouter({
        origin: "https://deli.test",
        fetchImpl: async () => {
          if (!answering) throw noAnswer();
          return Response.json({ acceptingSales: true, term: 1 });
        },
      });
      await router.probeNow();
      const posted: string[] = [];
      const wire: typeof fetch = async (_url, options) => {
        if (options?.method === "GET") return Response.json(balanceOf({ status: "placed" }));
        posted.push(String(options?.body));
        if (posted.length === 1) {
          answering = false;
          await router.probeNow();
          throw noAnswer();
        }
        return Response.json({ outcome: "settled", invoice: invoiceOf("120.00", "F2") });
      };
      const client = new RealTillApi("", withServerTarget(wire, router));
      const send = vi.fn(client.collectOrder.bind(client));
      const { el } = await sentWithNoAnswer(method, send);
      await resend(el);

      await expect(send.mock.results[1]!.value).rejects.toMatchObject({
        code: "server.waiting_sales",
        status: 503,
      });
      expect(posted).toHaveLength(1);
      const error = presented(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "wt-form-actions",
      )!.error;
      expect(error ?? "").toBe("");
      await expectLockedOn(el, method);

      answering = true;
      await router.probeNow();
      await resend(el);
      expect(posted).toHaveLength(2);
      expect(JSON.parse(posted[1]!).submissionId).toBe(JSON.parse(posted[0]!).submissionId);
    },
  );

  it("a part payment of the bill is refused as unconfirmed", async () => {
    const send = vi.fn().mockRejectedValue(noAnswer());
    const { el, order } = await sentWithNoAnswer("cash", send);
    await closePresentedPay(el);
    emit(order, "bill-pay", { way: "contribution", lines: [], amount: "30.00" });
    await flush(el);

    expect(dialog(el)).toBeNull();
    expect(api.previewBillPayment).not.toHaveBeenCalled();
    expect(api.takeBillPayment).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
    expect(appText(el)).toContain(t("sale.unconfirmed"));
  });

  it.each(["cash", "manual"] as const)(
    "a %s payment with no answer stays locked after signing out and in as another person",
    async (method) => {
      const send = vi
        .fn()
        .mockRejectedValueOnce(noAnswer())
        .mockResolvedValueOnce(invoiceOf("120.00", "F2"));
      const { el } = await sentWithNoAnswer(method, send);
      await closePresentedPay(el);

      await signInAgainAndReopen(el);

      await expectLockedOn(el, method);
      await resend(el);
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
      expect(documentChoice(el)).not.toBeNull();
    },
  );
  it.each(["cash", "manual"] as const)(
    "a %s payment with no answer shows its warning, without Pay or a resend, to another person who may not take payments",
    async (method) => {
      const send = vi.fn().mockRejectedValue(noAnswer());
      const { el } = await sentWithNoAnswer(method, send);
      await closePresentedPay(el);

      const order = await signInAgain(el, []);

      const tender = order.shadowRoot!.querySelector("till-tender-pay");
      await expect
        .poll(() => tender?.shadowRoot?.querySelector('[role="status"]') ?? null)
        .not.toBeNull();
      expect(text(tender!.shadowRoot!.querySelector('[role="status"]'))).toBe(
        t("sale.unconfirmed"),
      );
      expect(text(tender!.shadowRoot!.querySelector(".total"))).toBe(money("120.00"));
      expect(tender!.shadowRoot!.querySelector(".confirm")).toBeNull();
      expect(inOrder(order, "[data-pay-sheet]")).toBeNull();
      expect(presented(el)).toBeNull();
      expect(send).toHaveBeenCalledOnce();
    },
  );

  it("a resend carries the original request after another person's draft has changed the bill", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValueOnce(invoiceOf("120.00", "F2"));
    const { el } = await sentWithNoAnswer("cash", send);
    const original = structuredClone(send.mock.calls[0]);
    expect(original[3]).toEqual({
      billId: "wo-4",
      editorVersion: 0,
      draftId: null,
      draftRevision: null,
    });
    await closePresentedPay(el);
    drafts.drafts.push({
      id: "draft-luis",
      partyId: "v1",
      billId: "wo-4",
      ownerId: "p2",
      ownerName: "Luis",
      revision: 3,
      takenOverFrom: null,
      lines: [
        {
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          id: "draft-line-1",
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
    });

    await signInAgainAndReopen(el);
    await expectLockedOn(el, "cash");
    await resend(el);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(original);
    expect(documentChoice(el)).not.toBeNull();
  });
});

describe("till-app: a counter till's simulated card outcome", () => {
  it("sends the chosen declined outcome to the bill payment", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "simulator",
        capabilities: ["print-receipt", "integrated-card-payment", "take-cash"] as CapabilityFlag[],
        activeReaders: [],
      }),
      previewBillPayment: vi
        .fn()
        .mockResolvedValue({ ...wholeCard, applied: "40.00", charged: "40.00" }),
      takeBillPayment: vi.fn().mockRejectedValue({ code: "card.declined" }),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    expect(sent()).toEqual([]);
    await press(el, "[data-demo-reader-declined]");

    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ entry: "reader", simulationOutcome: "declined" });
  });
});

describe("till-app: a pick from the sheet", () => {
  function readers(chosen: EquipmentItem): DeviceEquipment {
    return {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", chosen, [SECOND_READER, THIRD_READER, FOURTH_READER]),
      ],
    };
  }

  /** Each request waits until its own `answer` is called. */
  function heldPicks() {
    const answers: Array<() => void> = [];
    const setDeviceEquipment = vi.fn(
      (change: EquipmentChange) =>
        new Promise<DeviceEquipment>((resolve) => {
          const id = typeof change.selection === "object" ? change.selection.id : "";
          const chosen = [SECOND_READER, THIRD_READER, FOURTH_READER].find(
            (each) => each.id === id,
          )!;
          answers.push(() => resolve(readers(chosen)));
        }),
    );
    return { setDeviceEquipment, answers };
  }

  const row = deviceSheet;
  async function savingNote(el: TillApp): Promise<string> {
    await dialog(el)!.updateComplete;
    await row(el)!.updateComplete;
    return text(row(el)!.shadowRoot!.querySelector('[data-pay-note="card_terminal"]'));
  }

  async function openRow(el: TillApp): Promise<void> {
    await openDeviceSheet(el);
  }

  async function pickReader(el: TillApp, label: string): Promise<void> {
    await openDeviceSheet(el);
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combobox.updateComplete;
    const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
      (each) => each.textContent!.trim().startsWith(label),
    );
    if (!option) throw new Error(`no option ${label}`);
    await userEvent.click(option);
    await flush(el);
  }

  async function phoneSheet(overrides: Record<string, unknown>) {
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(readers(SECOND_READER)),
        ...overrides,
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    expect(continueButton(el).disabled).toBe(false);
    return el;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("Card reader carries no required mark while a card is the way of paying", async () => {
    const el = await phoneSheet({});
    await openDeviceSheet(el);
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.required).toBe(false);
  });

  it("a reader pick saves through Equipment and holds Continue until it is answered", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });

    await pickReader(el, "Lector 3");

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual({
      role: "card_terminal",
      selection: { id: READER_ID },
      via: "list",
      takeOver: false,
    });
    expect(continueButton(el).disabled).toBe(true);
    await row(el)!.updateComplete;
    expect(text(row(el)!.shadowRoot!.querySelector('[data-pay-note="card_terminal"]'))).toBe(
      t("pay_equipment.saving"),
    );

    answers[0]!();
    await flush(el);

    expect(continueButton(el).disabled).toBe(false);
    await row(el)!.updateComplete;
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.value).toBe(READER_ID);
    expect(row(el)!.shadowRoot!.querySelector('[data-pay-note="card_terminal"]')).toBeNull();
  });

  it("two picks out at once hold Continue until the second is answered", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });

    await pickReader(el, "Lector 3");
    await pickReader(el, "Lector 4");
    answers[0]!();
    await flush(el);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));

    expect(continueButton(el).disabled).toBe(true);
    answers[1]!();
    await flush(el);
    expect(continueButton(el).disabled).toBe(false);
  });

  it("an NFC tap still out holds Continue too", async () => {
    installNfc();
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });

    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);
    expect(continueButton(el).disabled).toBe(true);

    answers[0]!();
    await flush(el);
    expect(continueButton(el).disabled).toBe(false);
  });

  it("a tap queued, then a logout and a sign-in again, leaves Continue enabled", async () => {
    installNfc();
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });
    await pickReader(el, "Lector 3");
    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await flush(el);

    emit(shell(el), "logout");
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    answers[0]!();
    await flush(el);

    // The tap's session has ended, so it is dropped unsent and stops counting.
    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(continueButton(el).disabled).toBe(false);
  });

  it("a locked confirmation's Check again is not held while an NFC tap is out", async () => {
    installNfc();
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const { setDeviceEquipment } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment, takeBillPayment });
    await takeBillPaymentFromDialog(el);
    await closeBillPay(el);
    await pressPaySheet(el, tableOrder(el));
    await expect.poll(() => dialog(el)!.busy, { timeout: 10_000 }).toBe(false);
    expect(dialog(el)!.confirmationLocked).toBe(true);

    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);

    expect(dialog(el)!.equipmentBusy).toBe(true);
    const confirm = inDialog(el, "[data-pay-confirm]")!;
    expect(text(confirm)).toBe(t("bill_pay.recheck"));
    expect(confirm.disabled).toBe(false);
  });

  it("a pick answered after a read overtook it holds charging until the read after it lands", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const reads: Array<(equipment: DeviceEquipment) => void> = [];
    const getDeviceEquipment = vi.fn().mockResolvedValue(readers(SECOND_READER));
    const el = await phoneSheet({ setDeviceEquipment, getDeviceEquipment });
    await pickReader(el, "Lector 3");
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => reads.push(resolve)),
    );
    await closeBillPay(el);
    await pressPaySheet(el, tableOrder(el));
    await openRow(el);
    expect(reads).toHaveLength(1);

    reads[0]!(readers(SECOND_READER));
    await flush(el);
    answers[0]!();
    await flush(el);

    expect(reads).toHaveLength(2);
    expect(continueButton(el).disabled).toBe(true);
    expect(await savingNote(el)).toBe(t("pay_equipment.saving"));
    reads[1]!(readers(THIRD_READER));
    await flush(el);

    expect(continueButton(el).disabled).toBe(false);
    expect(await savingNote(el)).toBe("");
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.value).toBe(READER_ID);
  });

  it("the saving hint clears once every change and read has ended, whichever ends last", async () => {
    installNfc();
    const changes: Array<{ fail: (error: unknown) => void }> = [];
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>((_resolve, reject) => {
          changes.push({ fail: reject });
        }),
    );
    const reads: Array<(equipment: DeviceEquipment) => void> = [];
    const getDeviceEquipment = vi.fn().mockResolvedValue(readers(SECOND_READER));
    const el = await phoneSheet({ setDeviceEquipment, getDeviceEquipment });
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => reads.push(resolve)),
    );

    await pickReader(el, "Lector 3");
    changes[0]!.fail({ status: 409, code: "device.equipment_held" });
    await flush(el);
    expect(reads).toHaveLength(1);
    (await nfcReader()).read(`waitron-equipment:reader:${FOURTH_READER.id}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
    reads[0]!(readers(SECOND_READER));
    await flush(el);
    expect(continueButton(el).disabled).toBe(true);
    changes[1]!.fail({ status: 403, code: "permission.denied" });
    await flush(el);

    expect(continueButton(el).disabled).toBe(false);
    expect(await savingNote(el)).toBe("");
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.value).toBe("r2");
  });

  it("a read after an overtaken pick that never answers is cut off, and lifts the hold", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const reads: Array<(equipment: DeviceEquipment) => void> = [];
    const getDeviceEquipment = vi.fn().mockResolvedValue(readers(SECOND_READER));
    const el = await phoneSheet({ setDeviceEquipment, getDeviceEquipment });
    await pickReader(el, "Lector 3");
    getDeviceEquipment.mockImplementation(
      (options?: { signal?: AbortSignal }) =>
        new Promise<DeviceEquipment>((resolve, reject) => {
          reads.push(resolve);
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    await closeBillPay(el);
    await pressPaySheet(el, tableOrder(el));
    await openRow(el);
    reads[0]!(readers(SECOND_READER));
    await flush(el);

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      answers[0]!();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(reads).toHaveLength(2);
      expect(continueButton(el).disabled).toBe(true);
      expect(await savingNote(el)).toBe(t("pay_equipment.saving"));

      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS);
      await el.updateComplete;
      await dialog(el)!.updateComplete;
      expect(continueButton(el).disabled).toBe(false);
      expect(await savingNote(el)).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("picking the stored reader again while another pick is saving sends it and ends on it", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });

    await pickReader(el, "Lector 3");
    await pickReader(el, "Lector 2");
    answers[0]!();
    await flush(el);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
    answers[1]!();
    await flush(el);

    expect(setDeviceEquipment.mock.calls[1]![0]).toMatchObject({ selection: { id: "r2" } });
    await row(el)!.updateComplete;
    const combobox = row(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.value).toBe("r2");
  });

  it("Charge is held while an equipment change is out, and enabled after", async () => {
    installNfc();
    const { setDeviceEquipment, answers } = heldPicks();
    const el = await phoneSheet({ setDeviceEquipment });
    await readyBillCharge(el);
    const take = () => inDialog(el, "[data-quiet-pay-card]")!;
    expect(take().disabled).toBe(false);

    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);
    expect(take().disabled).toBe(true);

    answers[0]!();
    await flush(el);
    expect(take().disabled).toBe(false);
  });
});

describe("till-app: a pick from the sheet that fails", () => {
  const KITCHEN_PRINTER = equipmentItem("p2", "Cocina");

  function equipmentOf(reader: EquipmentItem): DeviceEquipment {
    return {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER, KITCHEN_PRINTER]),
        roleOf("card_terminal", reader, [SECOND_READER, THIRD_READER, FOURTH_READER]),
      ],
    };
  }

  const row = deviceSheet;
  async function field(el: TillApp, name: string): Promise<WtCombobox> {
    await dialog(el)!.updateComplete;
    await row(el)!.updateComplete;
    return row(el)!.shadowRoot!.querySelector<WtCombobox>(`wt-combobox[name="${name}"]`)!;
  }

  async function openRow(el: TillApp): Promise<void> {
    await openDeviceSheet(el);
  }

  async function pick(el: TillApp, name: string, label: string): Promise<void> {
    await openDeviceSheet(el);
    const combobox = await field(el, name);
    await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combobox.updateComplete;
    const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
      (each) => each.textContent!.trim().startsWith(label),
    );
    if (!option) throw new Error(`no option ${label}`);
    await userEvent.click(option);
    await flush(el);
  }

  async function phoneSheet(overrides: Record<string, unknown>) {
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(SECOND_READER)),
        ...overrides,
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    return el;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("a refused reader pick leaves the field on the stored reader and says why under it", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValue({ code: "reader.payment_in_progress", status: 409 });
    const el = await phoneSheet({ setDeviceEquipment });

    await pick(el, "cardReaderId", "Lector 3");
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    const reader = await field(el, "cardReaderId");
    expect(reader.value).toBe("r2");
    expect(reader.error).toBe(codeMessage("reader.payment_in_progress"));
    expect((await field(el, "receiptPrinterId")).error).toBe("");
    expect(continueButton(el).disabled).toBe(false);
  });

  it("a refused printer pick says why under the printer field", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValue({ code: "device.binding_invalid", status: 400 });
    const el = await phoneSheet({ setDeviceEquipment });

    await pick(el, "receiptPrinterId", "Cocina");

    const printer = await field(el, "receiptPrinterId");
    expect(printer.value).toBe("p1");
    expect(printer.error).toBe(codeMessage("device.binding_invalid"));
    expect((await field(el, "cardReaderId")).error).toBe("");
    expect(continueButton(el).disabled).toBe(false);
  });

  it("a scanned sticker for the reader replaces an earlier pick's refusal under the field", async () => {
    const camera = cameraShowing(null);
    try {
      vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
      const setDeviceEquipment = vi
        .fn()
        .mockRejectedValueOnce({ code: "reader.payment_in_progress", status: 409 })
        .mockResolvedValueOnce(equipmentOf(THIRD_READER));
      const el = await phoneSheet({ setDeviceEquipment });
      await pick(el, "cardReaderId", "Lector 4");
      expect((await field(el, "cardReaderId")).error).toBe(
        codeMessage("reader.payment_in_progress"),
      );

      camera.show(formatEquipmentCode("reader", READER_ID));
      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2), {
        timeout: 10_000,
      });
      await flush(el);

      const reader = await field(el, "cardReaderId");
      expect(reader.value).toBe(READER_ID);
      expect(reader.error).toBe("");
    } finally {
      camera.stop();
    }
  });

  it("a pick refused only after an NFC tap for the reader was made shows no refusal", async () => {
    installNfc();
    let refuse!: () => void;
    const setDeviceEquipment = vi
      .fn()
      .mockReturnValueOnce(
        new Promise((_, reject) => {
          refuse = () => reject({ code: "reader.payment_in_progress", status: 409 });
        }),
      )
      .mockResolvedValueOnce(equipmentOf(THIRD_READER));
    const el = await phoneSheet({ setDeviceEquipment });
    await pick(el, "cardReaderId", "Lector 4");
    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await flush(el);

    refuse();
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
    await flush(el);

    const reader = await field(el, "cardReaderId");
    expect(reader.value).toBe(READER_ID);
    expect(reader.error).toBe("");
  });

  it("a pick with no answer reads the equipment again, shows what it says, and says it was not saved", async () => {
    const setDeviceEquipment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const getDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER));
    const el = await phoneSheet({ setDeviceEquipment, getDeviceEquipment });
    const readsBefore = getDeviceEquipment.mock.calls.length;
    getDeviceEquipment.mockResolvedValue(equipmentOf(FOURTH_READER));

    await pick(el, "cardReaderId", "Lector 3");
    await flush(el);

    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
    const reader = await field(el, "cardReaderId");
    expect(reader.value).toBe(FOURTH_READER.id);
    expect(reader.error).toBe(t("pay_equipment.not_saved"));
    expect(continueButton(el).disabled).toBe(false);
  });

  it("an earlier pick's refusal is not shown once a later pick of that field has saved", async () => {
    const answers: Array<{ ok: (equipment: DeviceEquipment) => void; fail: (e: unknown) => void }> =
      [];
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>((resolve, reject) => {
          answers.push({ ok: resolve, fail: reject });
        }),
    );
    const el = await phoneSheet({ setDeviceEquipment });

    await pick(el, "receiptPrinterId", "Cocina");
    await pick(el, "receiptPrinterId", "Barra");
    answers[0]!.fail({ code: "device.binding_invalid", status: 400 });
    await flush(el);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
    answers[1]!.ok(equipmentOf(SECOND_READER));
    await flush(el);

    const printer = await field(el, "receiptPrinterId");
    expect(printer.value).toBe("p1");
    expect(printer.error).toBe("");
  });

  it("the next pick of that field clears its message", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValueOnce({ code: "reader.payment_in_progress", status: 409 })
      .mockImplementation(() => new Promise<DeviceEquipment>(() => {}));
    const el = await phoneSheet({ setDeviceEquipment });

    await pick(el, "cardReaderId", "Lector 3");
    await flush(el);
    expect((await field(el, "cardReaderId")).error).not.toBe("");
    await pick(el, "cardReaderId", "Lector 3");
    expect((await field(el, "cardReaderId")).error).toBe("");
  });

  it("closing the sheet clears a field's message", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValue({ code: "device.binding_invalid", status: 400 });
    const el = await phoneSheet({ setDeviceEquipment });
    await pick(el, "receiptPrinterId", "Cocina");
    expect((await field(el, "receiptPrinterId")).error).not.toBe("");

    await closeBillPay(el);
    await pressPaySheet(el, tableOrder(el));
    await openRow(el);

    expect((await field(el, "receiptPrinterId")).error).toBe("");
  });

  it("a refusal that answers after the sheet closed is not shown when it opens again", async () => {
    let refuse: (error: unknown) => void = () => {};
    const setDeviceEquipment = vi.fn(
      () => new Promise<DeviceEquipment>((_resolve, reject) => (refuse = reject)),
    );
    const el = await phoneSheet({ setDeviceEquipment });
    await pick(el, "receiptPrinterId", "Cocina");
    await closeBillPay(el);
    await pressPaySheet(el, tableOrder(el));

    refuse({ code: "device.binding_invalid", status: 400 });
    await flush(el);
    await openRow(el);

    expect((await field(el, "receiptPrinterId")).error).toBe("");
  });

  it("a pick, an NFC tap, a logout, the pick answered and a sign-in leave no saving hint", async () => {
    installNfc();
    let answer: () => void = () => {};
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>(
          (resolve) => (answer = () => resolve(equipmentOf(THIRD_READER))),
        ),
    );
    const el = await phoneSheet({ setDeviceEquipment });
    await pick(el, "cardReaderId", "Lector 3");
    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await flush(el);

    emit(shell(el), "logout");
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    answer();
    await flush(el);
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await openRow(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect((await field(el, "cardReaderId")).hint).toBe("");
    expect(row(el)!.shadowRoot!.querySelector('[data-pay-note="card_terminal"]')).toBeNull();
  });
});

async function nfcReader(): Promise<FakeNdefReader> {
  await vi.waitFor(() => expect(FakeNdefReader.instances.at(-1)?.signal).toBeDefined());
  return FakeNdefReader.instances.at(-1)!;
}

describe("till-app: a pick from the presented bill's sheet", () => {
  function readers(chosen: EquipmentItem): DeviceEquipment {
    return {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", chosen, [SECOND_READER, THIRD_READER]),
      ],
    };
  }

  const row = devicesOf;
  const take = (el: TillApp) =>
    presented(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-quiet-pay-card]",
    )!;

  async function note(el: TillApp): Promise<Element | null> {
    await presented(el)!.updateComplete;
    await row(el).updateComplete;
    return row(el).shadowRoot!.querySelector('[data-pay-note="card_terminal"]');
  }

  async function pickReader(el: TillApp, label: string): Promise<void> {
    await openDeviceSheet(el);
    const combobox = row(el).shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combobox.updateComplete;
    const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
      (each) => each.textContent!.trim().startsWith(label),
    );
    if (!option) throw new Error(`no option ${label}`);
    await userEvent.click(option);
    await flush(el);
  }

  async function presentedSheet(setDeviceEquipment: unknown) {
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(readers(SECOND_READER)),
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
        setDeviceEquipment,
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    return { el, order };
  }

  it("a reader pick is saved once, holds Take until answered, and Take then names it", async () => {
    let answer!: () => void;
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>((resolve) => (answer = () => resolve(readers(THIRD_READER)))),
    );
    const { el, order } = await presentedSheet(setDeviceEquipment);

    await pickReader(el, "Lector 3");
    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(setDeviceEquipment.mock.calls[0]).toEqual([
      { role: "card_terminal", selection: { id: READER_ID }, via: "list", takeOver: false },
      expect.anything(),
    ]);
    expect(text(await note(el))).toBe(t("pay_equipment.saving"));
    expect(take(el).disabled).toBe(true);

    vi.mocked(api.getDeviceEquipment).mockResolvedValue(readers(THIRD_READER));
    answer();
    await flush(el);
    expect(await note(el)).toBeNull();
    expect(take(el).disabled).toBe(false);
    expect(
      row(el).shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="cardReaderId"]')!.value,
    ).toBe(READER_ID);
    expect(await rowSummary(el)).toContain("Lector 3");

    await closePresentedPay(el);
    await pressPaySheet(el, order);
    expect(await note(el)).toBeNull();
    expect(await rowSummary(el)).toContain("Lector 3");
  });

  it("a refused pick says why under its field, and the reopened sheet does not", async () => {
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValue({ code: "reader.payment_in_progress", status: 409 });
    const { el, order } = await presentedSheet(setDeviceEquipment);

    await pickReader(el, "Lector 3");
    await row(el).updateComplete;
    const field = () =>
      row(el).shadowRoot!.querySelector<WtCombobox & { error: string }>(
        'wt-combobox[name="cardReaderId"]',
      )!;
    expect(field().error).toBe(codeMessage("reader.payment_in_progress"));

    await closePresentedPay(el);
    await pressPaySheet(el, order);
    await openDeviceSheet(el);
    expect(field().error).toBe("");
  });

  it("an open bill's sheet opened after a pick from the presented sheet is not held", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(readers(THIRD_READER));
    const { el, order } = await presentedSheet(setDeviceEquipment);
    await pickReader(el, "Lector 3");
    await closePresentedPay(el);

    emit(order, "bill-pay", { way: "whole", lines: [] });
    await flush(el);
    await skipGuestBill(el);

    expect(dialog(el)).not.toBeNull();
    expect(dialog(el)!.equipmentSaving).toBeNull();
    expect(dialog(el)!.equipmentBusy).toBe(false);
    expect(paymentStart(el)!.disabled).toBe(false);
  });
});

describe("till-app: a sticker scanned from the sheet", () => {
  const PORTABLE = equipmentItem(PRINTER_ID, "Portable printer", { portable: true });

  function equipmentOf(reader: EquipmentItem, printer: EquipmentItem): DeviceEquipment {
    return {
      roles: [
        roleOf("receipt", printer, [BAR_PRINTER, PORTABLE]),
        roleOf("card_terminal", reader, [SECOND_READER, THIRD_READER]),
      ],
    };
  }

  let filming: { stop: () => void } | undefined;
  afterEach(() => {
    filming?.stop();
    filming = undefined;
    vi.restoreAllMocks();
  });

  function film(text: string): void {
    const camera = cameraFilming(text);
    filming = camera;
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
  }

  async function scanFromSheet(
    setDeviceEquipment: unknown,
  ): Promise<{ el: TillApp; before: string }> {
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(SECOND_READER, BAR_PRINTER)),
        setDeviceEquipment,
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    const before = await rowSummary(el);
    await openDeviceSheet(el);
    return { el, before };
  }

  it("a reader's sticker is sent as a scan, and the device sheet then names the reader", async () => {
    film(formatEquipmentCode("reader", READER_ID));
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(THIRD_READER, BAR_PRINTER));
    const { el } = await scanFromSheet(setDeviceEquipment);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual({
      kind: "reader",
      selection: { id: READER_ID },
      via: "scan",
    });
    await flush(el);
    expect(deviceSheet(el)!.shadowRoot!.querySelector("till-equipment-scanner")).not.toBeNull();
    expect(await rowSummary(el)).toContain("Lector 3");
  });

  it("a reader's sticker's notice shows inside the sheet, not in the toast beneath it", async () => {
    film(formatEquipmentCode("reader", READER_ID));
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(THIRD_READER, BAR_PRINTER));
    const { el } = await scanFromSheet(setDeviceEquipment);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    await flush(el);
    expect(text(deviceSheet(el)!.shadowRoot!.querySelector("[data-pay-notice]"))).toBe(
      t("equipment.picked_up").replace("{item}", "Lector 3"),
    );
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>("[data-nfc-notice]")!.open,
    ).toBe(false);
  });

  it("a reader's sticker still out holds Continue", async () => {
    film(formatEquipmentCode("reader", READER_ID));
    let answer!: () => void;
    const setDeviceEquipment = vi.fn(
      () =>
        new Promise<DeviceEquipment>(
          (resolve) => (answer = () => resolve(equipmentOf(THIRD_READER, BAR_PRINTER))),
        ),
    );
    const { el } = await scanFromSheet(setDeviceEquipment);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    await flush(el);
    expect(paymentStart(el)!.disabled).toBe(true);

    answer();
    await flush(el);
    expect(paymentStart(el)!.disabled).toBe(false);
  });

  it("a printer's sticker is sent as a printer scan", async () => {
    film(formatEquipmentCode("printer", PRINTER_ID));
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(SECOND_READER, PORTABLE));
    const { el } = await scanFromSheet(setDeviceEquipment);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual({
      kind: "printer",
      selection: { id: PRINTER_ID },
      via: "scan",
    });
    await flush(el);
    expect(await rowSummary(el)).toContain("Portable printer");
  });

  it("a reader's sticker scanned from the presented bill's sheet is sent the same way", async () => {
    film(formatEquipmentCode("reader", READER_ID));
    const setDeviceEquipment = vi.fn().mockResolvedValue(equipmentOf(THIRD_READER, BAR_PRINTER));
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(SECOND_READER, BAR_PRINTER)),
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
        setDeviceEquipment,
      }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    const sheet = await openDeviceSheet(el);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual({
      kind: "reader",
      selection: { id: READER_ID },
      via: "scan",
    });
    await flush(el);
    expect(sheet.shadowRoot!.querySelector("till-equipment-scanner")).not.toBeNull();
    expect(await rowSummary(el)).toContain("Lector 3");
  });

  it("a printer's sticker refused changes nothing on the device sheet", async () => {
    film(formatEquipmentCode("printer", PRINTER_ID));
    const setDeviceEquipment = vi
      .fn()
      .mockRejectedValue({ code: "device.binding_invalid", status: 400 });
    const { el, before } = await scanFromSheet(setDeviceEquipment);

    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce(), { timeout: 10_000 });
    await flush(el);
    expect(before).toContain("Barra");
    expect(await rowSummary(el)).toBe(before);
  });
});

describe("till-app: Pay's device sheet on a phone", () => {
  const PORTABLE = equipmentItem(PRINTER_ID, "Portable printer", { portable: true });
  const equipmentOf = (reader: EquipmentItem, printer: EquipmentItem): DeviceEquipment => ({
    roles: [
      roleOf("receipt", printer, [BAR_PRINTER, PORTABLE]),
      roleOf("card_terminal", reader, [SECOND_READER, THIRD_READER]),
    ],
  });

  let camera: ReturnType<typeof cameraShowing> | undefined;
  afterEach(() => {
    camera?.stop();
    camera = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function phonePay(overrides: Record<string, unknown> = {}) {
    const setDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(equipmentOf(THIRD_READER, BAR_PRINTER))
      .mockResolvedValue(equipmentOf(THIRD_READER, PORTABLE));
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(equipmentOf(SECOND_READER, BAR_PRINTER)),
        setDeviceEquipment,
        ...overrides,
      }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    return { el, setDeviceEquipment };
  }

  it("draws the device button in place of the folded row, with the sheet closed", async () => {
    const { el } = await phonePay();

    expect(deviceSheet(el)).not.toBeNull();
    expect(inDialog(el, "till-pay-equipment")).toBeNull();
    expect(deviceSheetOpen(el)).toBe(false);
  });

  it.each([
    ["working", true],
    ["failed to start", false],
  ] as const)("offers NFC in the sheet's hint only while NFC is %s", async (_, working) => {
    installNfc("granted");
    if (!working)
      FakeNdefReader.scanResult = () =>
        Promise.reject(new DOMException("unavailable", "NotReadableError"));
    const { el } = await phonePay();
    await flush(el);

    const hint = text(deviceSheet(el)!.shadowRoot!.querySelector("[data-device-sheet-hint]"));
    expect(hint.includes(t("device_sheet.hint_nfc"))).toBe(working);
  });

  it("a printer's sticker clears a refusal left under Payment slip printer", async () => {
    camera = cameraShowing(null);
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
    const withSlip = (printer: EquipmentItem) => {
      const equipment = equipmentOf(SECOND_READER, printer);
      equipment.roles.push(roleOf("payment_slip", printer, [BAR_PRINTER, PORTABLE]));
      return equipment;
    };
    const { el } = await phonePay({
      getDeviceEquipment: vi.fn().mockResolvedValue(withSlip(BAR_PRINTER)),
      setDeviceEquipment: vi
        .fn()
        .mockRejectedValueOnce({ code: "device.binding_invalid", status: 400 })
        .mockResolvedValueOnce(withSlip(PORTABLE)),
    });
    const sheet = await openDeviceSheet(el);
    const slip = () =>
      sheet.shadowRoot!.querySelector<WtCombobox>('[name="paymentSlipPrinterId"]')!;
    await userEvent.click(slip().shadowRoot!.querySelector<HTMLElement>('[role="combobox"]')!);
    const options = [...slip().shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
    await userEvent.click(options.find((option) => text(option).includes("Portable printer"))!);
    await vi.waitFor(() => expect(slip().error).not.toBe(""));

    camera.show(formatEquipmentCode("printer", PRINTER_ID));
    await vi.waitFor(() => expect(slip().value).toBe(PRINTER_ID), { timeout: 10_000 });
    expect(slip().error).toBe("");
  });

  const SLIP_ONLY = equipmentItem("p3", "Slip printer");
  it.each([
    ["not listed under Payment slip printer", [BAR_PRINTER, SLIP_ONLY]],
    [
      "listed under Payment slip printer but set only as receipt printer",
      [BAR_PRINTER, PORTABLE, SLIP_ONLY],
    ],
  ])("a sticker for a printer %s keeps a slip pick's refusal", async (_, slipChoices) => {
    camera = cameraShowing(null);
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
    const withSlip = (printer: EquipmentItem) => {
      const equipment = equipmentOf(SECOND_READER, printer);
      equipment.roles.push(roleOf("payment_slip", BAR_PRINTER, slipChoices));
      return equipment;
    };
    let refuse!: (reason: unknown) => void;
    const { el } = await phonePay({
      getDeviceEquipment: vi.fn().mockResolvedValue(withSlip(BAR_PRINTER)),
      setDeviceEquipment: vi
        .fn()
        .mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)))
        .mockResolvedValueOnce(withSlip(PORTABLE)),
    });
    const sheet = await openDeviceSheet(el);
    const field = (name: string) =>
      sheet.shadowRoot!.querySelector<WtCombobox>(`[name="${name}"]`)!;
    const slip = () => field("paymentSlipPrinterId");
    await userEvent.click(slip().shadowRoot!.querySelector<HTMLElement>('[role="combobox"]')!);
    const options = [...slip().shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
    await userEvent.click(options.find((option) => text(option).includes("Slip printer"))!);
    const scanned = new Promise((resolve) => el.addEventListener("pay-equipment-sticker", resolve));

    camera.show(formatEquipmentCode("printer", PRINTER_ID));
    await scanned;
    refuse({ code: "device.binding_invalid", status: 400 });
    await vi.waitFor(() => expect(field("receiptPrinterId").value).toBe(PRINTER_ID), {
      timeout: 10_000,
    });
    expect(slip().value).toBe(BAR_PRINTER.id);
    expect(slip().error).not.toBe("");
  });

  it("two stickers in a row send two scan choices and leave the camera on", async () => {
    camera = cameraShowing(null);
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(camera.stream);
    const { el, setDeviceEquipment } = await phonePay();
    const sheet = await openDeviceSheet(el);

    camera.show(formatEquipmentCode("reader", READER_ID));
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(1), {
      timeout: 10_000,
    });
    await flush(el);
    camera.show(formatEquipmentCode("printer", PRINTER_ID));
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2), {
      timeout: 10_000,
    });
    await flush(el);

    expect(setDeviceEquipment.mock.calls.map(([change]) => change)).toEqual([
      { kind: "reader", selection: { id: READER_ID }, via: "scan" },
      { kind: "printer", selection: { id: PRINTER_ID }, via: "scan" },
    ]);
    expect(deviceSheetOpen(el)).toBe(true);
    expect(sheet.shadowRoot!.querySelector("till-equipment-scanner")).not.toBeNull();
  });
});

describe("till-app: a sticker's notice inside the sheet", () => {
  const pickedUp = (name: string) => t("equipment.picked_up").replace("{item}", name);

  function readers(chosen: EquipmentItem): DeviceEquipment {
    return {
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", chosen, [SECOND_READER, THIRD_READER]),
      ],
    };
  }

  const toast = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>("[data-nfc-notice]")!;

  beforeEach(() => {
    installNfc();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function phoneSheet(overrides: Record<string, unknown> = {}) {
    const setDeviceEquipment = vi.fn().mockResolvedValue(readers(THIRD_READER));
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(readers(SECOND_READER)),
        setDeviceEquipment,
        ...overrides,
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    return { el, order, setDeviceEquipment };
  }

  async function tap(el: TillApp, id = READER_ID): Promise<FakeNdefReader> {
    const nfc = await nfcReader();
    nfc.read(`waitron-equipment:reader:${id}`);
    await flush(el);
    return nfc;
  }

  it("a tap with the pay sheet open changes its row, its drop-downs and its charge button, and leaves the listener running", async () => {
    const { el, setDeviceEquipment } = await phoneSheet();
    const nfc = await tap(el);

    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(pickedUp("Lector 3")),
    );
    expect(inDialog(el, "[data-pay-notice]")!.getAttribute("role")).toBe("status");
    expect(toast(el).open).toBe(false);
    expect(await rowSummary(el)).toContain("Lector 3");
    expect(deviceSheetOpen(el)).toBe(false);
    const combobox = deviceSheet(el)!.shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    expect(combobox.value).toBe(READER_ID);
    const charge = await readyBillCharge(el);
    expect(text(charge)).toBe(`Charge ${money("120.00")}`);
    expect(sent()).toEqual([]);

    expect(nfc.signal!.aborted).toBe(false);
    nfc.read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
  });

  it("a tap on Pay makes Charge send the tapped reader", async () => {
    const { el } = await phoneSheet();
    await readyBillCharge(el);
    expect(await rowSummary(el)).toContain("Lector 2");

    await tap(el);

    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(pickedUp("Lector 3")),
    );
    expect(await rowSummary(el)).toContain("Lector 3");
    expect(toast(el).open).toBe(false);
    await takeBillPaymentFromDialog(el);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ method: "card", entry: "reader", readerId: READER_ID });
  });

  it("the payment taken names the reader it was sent to, not one tapped while it was out", async () => {
    let answer!: (value: unknown) => void;
    const held = new Promise((resolve) => (answer = resolve));
    const { el } = await phoneSheet({ takeBillPayment: vi.fn(() => held) });
    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    expect(sent()[0]).toMatchObject({ readerId: "r2" });

    await tap(el);
    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(pickedUp("Lector 3")),
    );
    const payment = paymentOf({
      method: "card",
      entry: "reader",
      applied: "40.00",
      tendered: null,
      change: null,
    });
    answer(takenOf(payment, { received: "40.00", outstanding: "80.00", payments: [payment] }));

    await vi.waitFor(() =>
      expect(paidSentence(el)).toBe(
        t("bill_pay.taken_on_reader")
          .replace("{amount}", money("40.00"))
          .replace("{reader}", "Lector\u00a02"),
      ),
    );
  });

  it("a refused tap says why in the sheet, as an alert", async () => {
    const { el } = await phoneSheet({
      setDeviceEquipment: vi.fn().mockRejectedValue({ code: "device.equipment_held", status: 409 }),
    });
    await tap(el);

    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(codeMessage("device.equipment_held")),
    );
    expect(inDialog(el, ".form-message[role=alert] [data-pay-notice]")).not.toBeNull();
    expect(toast(el).open).toBe(false);
  });

  it("closing the sheet clears its notice, so the toast does not show it afterwards", async () => {
    const { el } = await phoneSheet();
    await tap(el);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-notice]")).not.toBeNull());

    await closeBillPay(el);

    expect(dialog(el)).toBeNull();
    expect(toast(el).open).toBe(false);
  });

  it("a printer picked up for payment slips only says so in the sheet", async () => {
    const PORTABLE = equipmentItem(PRINTER_ID, "Portable printer", { portable: true });
    const slips = (chosen: EquipmentItem | null): DeviceEquipment => ({
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("payment_slip", chosen, [BAR_PRINTER, PORTABLE]),
        roleOf("card_terminal", SECOND_READER, [SECOND_READER, THIRD_READER]),
      ],
    });
    const { el } = await phoneSheet({
      getDeviceEquipment: vi.fn().mockResolvedValue(slips(null)),
      setDeviceEquipment: vi.fn().mockResolvedValue(slips(PORTABLE)),
    });
    (await nfcReader()).read(`waitron-equipment:printer:${PRINTER_ID}`);
    await flush(el);

    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(
        t("equipment.picked_up_slip_only").replace("{item}", "Portable printer"),
      ),
    );
    expect(toast(el).open).toBe(false);
  });

  it("a notice from before the sheet opened is not shown in it, and the next tap is", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(readers(THIRD_READER));
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment: vi.fn().mockResolvedValue(readers(SECOND_READER)),
        setDeviceEquipment,
      }),
    );
    const order = await openPhoneTable(el);
    await tap(el);
    await vi.waitFor(() => expect(toast(el).open).toBe(true));

    await pressPaySheet(el, order);

    expect(dialog(el)).not.toBeNull();
    expect(inDialog(el, "[data-pay-notice]")).toBeNull();
    expect(toast(el).open).toBe(false);
    await tap(el);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(pickedUp("Lector 3")),
    );
  });

  it("a tap on a presented bill's locked sheet shows above its buttons", async () => {
    const { el, order } = await phoneSheet({
      getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
      collectOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    emit(presented(el)!, "presented-pay", { method: "cash", tendered: "150.00" });
    await flush(el);
    await pressPaySheet(el, order);
    await presented(el)!.updateComplete;
    expect(presented(el)!.confirmation).toBeDefined();

    await tap(el);

    const line = () => presented(el)!.shadowRoot!.querySelector("[data-pay-notice]");
    await vi.waitFor(() => expect(text(line())).toBe(pickedUp("Lector 3")));
    const actions = presented(el)!.shadowRoot!.querySelector("wt-form-actions")!;
    expect(
      line()!.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(toast(el).open).toBe(false);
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
      return { refund: recorded, balance: after };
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

describe("till-app: a card the reader has not answered, on a handheld", () => {
  const share: AllocationPreview = { ...wholeCard, applied: "40.00", charged: "40.00" };
  const own = {
    id: "pay-own",
    submissionId: "sub-own",
    method: "card" as const,
    entry: "reader" as const,
    applied: "40.00",
    change: null,
    tendered: null,
  };
  const ownIs = (state: "pending" | "received" | "declined" | "failed") =>
    balanceOf({
      ...(state === "pending"
        ? { reserved: "40.00", outstanding: "80.00" }
        : state === "received"
          ? { received: "40.00", outstanding: "80.00" }
          : {}),
      payments: [paymentOf({ ...own, state })],
    });
  const PENDING_REREAD_MS = 5_000;
  const lateDecline = (el: TillApp) =>
    text(
      inDialog(el, "wt-dialog")!.shadowRoot!.querySelector(
        ".footer .form-message [data-pay-notice]",
      ),
    );
  const late = (key: "bill_pay.late_received" | "bill_pay.late_not_charged") =>
    t(key).replace("{amount}", money("40.00").replace(/\s/g, " "));

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A share of three sent from the phone and answered that the card is still at the reader, with
   * the interval clock faked from just before the send — and the timeout clock too, with
   * `timeouts`. */
  async function pendingShare(
    getBillBalance = vi.fn(async () => ownIs("pending")),
    timeouts = false,
    {
      stream,
      ...overrides
    }: Partial<
      Pick<TillApi, "getTenderRefundAcknowledgment" | "listIncomingDepartmentTransfers">
    > & {
      stream?: ReturnType<typeof liveReadFixture>;
    } = {},
  ) {
    getBillBalance.mockImplementation(async () => balanceOf());
    const { el } = await mountApp(
      onPhone({
        ...overrides,
        ...(stream === undefined ? {} : { readLiveEvents: stream.read }),
        getBillBalance,
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockResolvedValue({
          ...takenOf({ ...own, state: "pending" }, { reserved: "40.00", outstanding: "80.00" }),
          outcome: "timeout",
        }),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    const charge = await readyBillCharge(el);
    if (stream !== undefined) {
      expect(stream.reads.at(-1)?.types).toContain("bill_payments");
      stream.event("ready");
      await flush(el);
      getBillBalance.mockResolvedValue(ownIs("pending"));
    }
    if (timeouts) {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
      charge.shadowRoot!.querySelector("button")!.click();
      await settleFaked(el);
    } else {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      await userEvent.click(charge);
      await vi.waitFor(() =>
        expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).not.toBeNull(),
      );
      await flush(el);
    }
    expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).not.toBeNull();
    getBillBalance.mockImplementation(async () => ownIs("pending"));
    const before = getBillBalance.mock.calls.length;
    return { el, order, reads: () => getBillBalance.mock.calls.length - before };
  }

  /** Lets the app's work run while the timeout clock is faked, where `flush` would wait forever. */
  async function settleFaked(el: TillApp): Promise<void> {
    for (let i = 0; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
    }
  }

  async function tick(el: TillApp, times = 1): Promise<void> {
    for (let i = 0; i < times; i++) {
      await vi.advanceTimersByTimeAsync(PENDING_REREAD_MS);
      await flush(el);
    }
  }

  it("browser Back closes the second-card question on the same share", async () => {
    const { el } = await pendingShare();
    await tick(el);
    await press(el, "[data-pay-next]");
    const charge = await readyBillCharge(el);
    const sharePath = location.pathname;
    const amount = text(inDialog(el, "[data-quiet-pay-amount]"));
    expect(sharePath).toMatch(/^\/app\/.*\/payment\/share$/);
    expect(amount).toBe(money("40.00"));
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());

    await userEvent.click(charge);
    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).not.toBeNull();
    expect(inDialog(el, 'input[name="way"]')).toBeNull();
    expect(inDialog(el, "[data-quiet-pay] [data-pay-card-ask-take]")).not.toBeNull();
    const questionPath = sharePath.replace(/share$/, "second-card");
    expect(
      push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
    ).toEqual([questionPath]);

    const media = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockReturnValue(new Promise(() => {}));
    onTestFinished(() => media.mockRestore());
    const sheet = await openDeviceSheet(el);
    const scanner = () => sheet.shadowRoot!.querySelector("till-equipment-scanner");
    await expect.poll(scanner).not.toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "second-card/window/1"));
    history.back();
    await expect.poll(scanner).toBeNull();
    expect(location.pathname).toBe(questionPath);
    expect(inDialog(el, "[data-pay-card-ask]")).not.toBeNull();

    history.back();

    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).toBeNull();
    expect(location.pathname).toBe(sharePath);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(amount);
    expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
    expect(sent()).toHaveLength(1);

    await userEvent.click(await readyBillCharge(el));
    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).not.toBeNull();
    await choosePayMethod(el, "cash");
    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "cash"));
    history.back();
    await expect.poll(() => inDialog(el, "[data-cash-pay]")).toBeNull();
    expect(location.pathname).toBe(sharePath);

    history.back();
    await expect.poll(() => inDialog(el, "till-split-equally")).not.toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "split"));
    expect(sent()).toHaveLength(1);
  });

  it("the table button on the second-card question leaves Pay without a second charge", async () => {
    const { el } = await pendingShare();
    await tick(el);
    await press(el, "[data-pay-next]");
    await userEvent.click(await readyBillCharge(el));
    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).not.toBeNull();
    const bar = inDialog(el, "[data-quiet-pay] wt-top-bar")!;
    expect(bar).toHaveProperty("backLabel", dialog(el)!.tableName);
    emit(bar, "wt-back");
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).not.toContain("/payment/");
    expect(sent()).toHaveLength(1);
  });

  it("Other card machine keeps its operation number when the second-card question closes", async () => {
    const { el } = await pendingShare();
    vi.mocked(api.takeBillPayment).mockRejectedValueOnce({ code: "device.forbidden_action" });
    await tick(el);
    await press(el, "[data-pay-next]");
    await readyBillCharge(el);
    await type(el, "externalRef", "OP-17");
    const tenderPath = location.pathname;
    expect(tenderPath).toMatch(/\/payment\/other-card$/);
    const question = () => inDialog(el, "[data-pay-card-ask]");
    const ref = () => inDialog(el, 'wt-input[name="externalRef"]');
    const openQuestion = async () => {
      const record = () => inDialog(el, "[data-pay-continue]");
      await expect.poll(() => record()?.disabled).toBe(false);
      await userEvent.click(record()!);
      await expect.poll(question).not.toBeNull();
    };

    await openQuestion();
    await userEvent.keyboard("{Escape}");
    await expect.poll(question).toBeNull();
    expect(location.pathname).toBe(tenderPath);
    expect(ref()).toHaveProperty("value", "OP-17");

    await openQuestion();
    await press(el, "[data-pay-card-ask-back]");
    await expect.poll(question).toBeNull();
    expect(location.pathname).toBe(tenderPath);
    expect(ref()).toHaveProperty("value", "OP-17");

    await openQuestion();
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => replace.mockRestore());
    const confirmation = vi.fn<(event: Event) => void>();
    dialog(el)!.addEventListener("bill-pay-confirm", confirmation);
    const take = () => inDialog(el, "[data-pay-card-ask-take]");
    await expect.poll(() => take()?.disabled).toBe(false);
    await userEvent.click(take()!);
    await expect.poll(() => confirmation.mock.calls.length).toBe(1);
    expect(question()).toBeNull();
    expect(
      replace.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname),
    ).toContain(tenderPath);
    expect(location.pathname).toBe(tenderPath);
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(confirmation.mock.lastCall?.[0]).toMatchObject({
      detail: { manualCard: { entry: "manual", externalRef: "OP-17" } },
    });
  });

  async function secondCardWithAcknowledgment(method: "reader" | "manual") {
    const { getBillBalance: refundBalance, getTenderRefundAcknowledgment } = completedBillRefund();
    const getBillBalance = vi.fn<() => Promise<BillBalance>>();
    const { el } = await pendingShare(getBillBalance, false, { getTenderRefundAcknowledgment });
    const pending = ownIs("pending");
    const { payments } = await refundBalance("wo-4");
    getBillBalance.mockResolvedValue({ ...pending, payments: [...pending.payments, ...payments] });
    await tick(el);
    await press(el, "[data-pay-next]");
    const charge = await readyBillCharge(el);
    const sharePath = location.pathname;
    if (method === "reader") await userEvent.click(charge);
    else {
      await type(el, "externalRef", "OP-17");
      await press(el, "[data-pay-continue]");
    }
    const question = () => inDialog(el, "[data-pay-card-ask]");
    await expect.poll(question).not.toBeNull();
    const acknowledgment = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    const open = async () => {
      push.mockClear();
      await press(el, '[data-payment-refund-ack="refund-1"]');
      await expect.poll(acknowledgment).not.toBeNull();
      expect(push).toHaveBeenCalledOnce();
      expect(location.pathname).toBe(sharePath.replace(/share$/, "refund-acknowledgment"));
    };
    return { el, sharePath, question, acknowledgment, open };
  }

  it("Escape and browser Back close only the acknowledgment above the second-card question", async () => {
    const { el, sharePath, question, acknowledgment, open } =
      await secondCardWithAcknowledgment("reader");
    for (const close of [() => userEvent.keyboard("{Escape}"), () => history.back()]) {
      await open();
      await close();
      await expect.poll(acknowledgment).toBeNull();
      expect(location.pathname).toBe(sharePath.replace(/share$/, "second-card"));
      expect(question()).not.toBeNull();
    }
    history.back();
    await expect.poll(question).toBeNull();
    expect(location.pathname).toBe(sharePath);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("40.00"));
    expect(sent()).toHaveLength(1);
  });

  it.each(["manual", "reader"] as const)(
    "withdrawing %s closes the second-card question and acknowledgment",
    async (method) => {
      const { el, sharePath, question, acknowledgment, open } =
        await secondCardWithAcknowledgment(method);
      await open();
      if (method === "manual") dialog(el)!.takesManualCard = false;
      else dialog(el)!.takesReaderCard = false;

      await expect.poll(() => location.pathname).toBe(sharePath);
      await expect.poll(acknowledgment).toBeNull();
      expect(question()).toBeNull();
      history.back();
      await expect.poll(() => location.pathname).toBe(sharePath.replace(/share$/, "split"));
      expect(inDialog(el, "till-split-equally")).not.toBeNull();
      expect(sent()).toHaveLength(1);
    },
  );

  it.each(["locked reader", "Other card machine"] as const)(
    "losing the reader keeps the acknowledgment above the %s question",
    async (payment) => {
      const reader = payment === "locked reader";
      const { el, sharePath, question, acknowledgment, open } = await secondCardWithAcknowledgment(
        reader ? "reader" : "manual",
      );
      await open();
      const replace = vi.spyOn(history, "replaceState");
      onTestFinished(() => replace.mockRestore());
      const form = dialog(el)!;
      if (reader) form.confirmationLocked = true;
      form.takesReaderCard = false;
      await flush(el);

      expect(location.pathname).toBe(sharePath.replace(/share$/, "refund-acknowledgment"));
      expect(acknowledgment()).not.toBeNull();
      expect(replace).not.toHaveBeenCalled();
      expect(sent()).toHaveLength(1);

      if (!reader) {
        await userEvent.keyboard("{Escape}");
        await expect.poll(acknowledgment).toBeNull();
        expect(location.pathname).toBe(sharePath.replace(/share$/, "second-card"));
        expect(question()).not.toBeNull();
      }
    },
  );

  it("closes QR when the second-card question loses Other card machine", async () => {
    const { el } = await pendingShare();
    await tick(el);
    await press(el, "[data-pay-next]");
    const sharePath = location.pathname;
    await readyBillCharge(el);
    await type(el, "externalRef", "OP-17");
    await press(el, "[data-pay-continue]");
    await expect.poll(() => inDialog(el, "[data-pay-card-ask]")).not.toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "second-card"));
    const media = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockReturnValue(new Promise(() => {}));
    onTestFinished(() => media.mockRestore());
    const sheet = await openDeviceSheet(el);
    const scanner = () => sheet.shadowRoot!.querySelector("till-equipment-scanner");
    await expect.poll(scanner).not.toBeNull();
    expect(location.pathname).toBe(sharePath.replace(/share$/, "second-card/window/1"));

    dialog(el)!.takesManualCard = false;

    await expect.poll(() => location.pathname).toBe(sharePath);
    await expect
      .poll(() => deviceSheet(el)?.shadowRoot!.querySelector("till-equipment-scanner"))
      .toBeNull();
    expect(inDialog(el, "[data-pay-card-ask]")).toBeNull();
  });

  it("warns, sending staff nowhere else, and reads the bill again every 5 seconds", async () => {
    const { el, reads } = await pendingShare();

    expect(text(inDialog(el, "[data-pay-uncertain-title]"))).toBe(t("bill_pay.uncertain_title"));
    expect(text(inDialog(el, "[data-pay-taken]"))).toBe(
      t("bill_pay.uncertain").replace("{amount}", money("40.00")),
    );
    expect(text(inDialog(el, "[data-pay-uncertain]"))).toBe(
      `${t("bill_pay.uncertain_title")} ${t("bill_pay.uncertain").replace("{amount}", money("40.00"))}`,
    );
    expect(reads()).toBe(0);
    await tick(el);
    expect(reads()).toBe(1);
    await tick(el);
    expect(reads()).toBe(2);
    expect(inDialog(el, "[data-check-pending]")).not.toBeNull();
  });

  it("reads a pending card on a ready feed or payment change and skips a healthy tick", async () => {
    const stream = liveReadFixture();
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance, false, { stream });

    const boundedReads = () =>
      vi.mocked(api.getBillBalance).mock.calls.filter(([, options]) => options?.signal).length;
    await tick(el);
    expect(reads()).toBe(0);
    expect(boundedReads()).toBe(1);
    getBillBalance.mockResolvedValue(ownIs("received"));
    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);

    expect(reads()).toBe(1);
    expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).toBeNull();
    expect(paidScreen(el)?.sentence).toBe(t("paid.by_card").replace("{amount}", money("40.00")));
    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);
    expect(boundedReads()).toBe(2);
  });

  it("catches up on a card result when a change to transfer access reopens the feed", async () => {
    const stream = liveReadFixture();
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const listIncomingDepartmentTransfers = vi
      .fn()
      .mockResolvedValue({ receiving: false, requests: [] });
    const { el } = await pendingShare(getBillBalance, false, {
      stream,
      listIncomingDepartmentTransfers,
    });
    const current = stream.reads.at(-1)!;
    expect(current.types).toContain("department_transfer_requests");
    listIncomingDepartmentTransfers.mockRejectedValue({
      code: "device.forbidden_action",
      status: 403,
    });

    stream.event("change", '[{"type":"department_transfer_requests"}]');
    await expect.poll(() => stream.reads.at(-1)).not.toBe(current);
    expect(stream.reads.at(-1)!.types).not.toContain("department_transfer_requests");

    getBillBalance.mockResolvedValue(ownIs("received"));
    stream.event("ready");
    await flush(el);
    expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).toBeNull();
  });

  it("retries a failed live payment read at the next tick", async () => {
    const stream = liveReadFixture();
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance, false, { stream });
    const answer = deferred<BillBalance>();
    getBillBalance.mockReturnValueOnce(answer.promise);
    getBillBalance.mockResolvedValue(ownIs("received"));

    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);
    answer.reject(new TypeError("Failed to fetch"));
    await flush(el);
    expect(reads()).toBe(1);
    expect(vi.mocked(api.getBillBalance).mock.lastCall?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(inDialog(el, "[data-check-pending]")).not.toBeNull();
    expect(dialog(el)?.refusal).toBeNull();
    await tick(el);

    expect(reads()).toBe(2);
    expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).toBeNull();
  });

  it("queues the latest live payment read behind the one already out", async () => {
    const stream = liveReadFixture();
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance, false, { stream });
    const answer = deferred<BillBalance>();
    getBillBalance.mockReturnValueOnce(answer.promise);
    getBillBalance.mockResolvedValue(ownIs("received"));

    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);
    stream.event("change", '[{"type":"bill_payments"}]');
    await flush(el);
    expect(reads()).toBe(1);
    answer.resolve(ownIs("pending"));
    await flush(el);

    expect(reads()).toBe(2);
    expect(inDialog(el, "[data-pay-uncertain], [data-check-pending]")).toBeNull();
  });

  it("reads on connection loss and recovery and polls only while down", async () => {
    const stream = liveReadFixture();
    const { el, reads } = await pendingShare(undefined, false, { stream });
    const lost = stream.reads.at(-1)!;
    lost.end();
    await flush(el);
    expect(reads()).toBe(1);
    await tick(el);
    expect(reads()).toBe(2);

    await expect.poll(() => stream.reads.at(-1)).not.toBe(lost);
    stream.event("ready");
    await flush(el);
    expect(reads()).toBe(3);
    await tick(el);
    expect(reads()).toBe(3);
  });

  it("sends no second read while the one before is still out", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance);
    getBillBalance.mockImplementation(() => new Promise<BillBalance>(() => {}));

    await tick(el, 3);

    expect(reads()).toBe(1);
  });

  it("a read that never answers is given up at the request limit, keeping the warning, and a later tick reads again", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance, true);
    vi.mocked(api.getBillBalance).mockImplementationOnce(
      (_id, options) =>
        new Promise<BillBalance>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new TypeError("Timed out")));
        }),
    );
    const at = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await settleFaked(el);
    };

    await at(PENDING_REREAD_MS);
    expect(reads()).toBe(1);
    await at(TABLE_REQUEST_LIMIT_MS - 1);
    expect(reads()).toBe(1);
    await at(1);
    expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();
    expect(dialog(el)!.refusal).toBeNull();
    getBillBalance.mockResolvedValue(ownIs("received"));
    await at(PENDING_REREAD_MS);

    expect(reads()).toBe(2);
    expect(dialog(el)!.balance!.payments[0]!.state).toBe("received");
    expect(inDialog(el, "[data-pay-uncertain]")).toBeNull();
  });

  it("a failed read changes nothing shown, and the next tick reads again", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance);
    getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await tick(el);

    expect(reads()).toBe(1);
    expect(dialog(el)!.refusal).toBeNull();
    expect(appText(el) + dialog(el)!.shadowRoot!.textContent).not.toContain(
      t("bill_pay.read_failed"),
    );
    expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();
    await tick(el);
    expect(reads()).toBe(2);
  });

  it("a received card shows as taken, offers the second of three, and stops the reads", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance);
    getBillBalance.mockResolvedValue(ownIs("received"));

    await tick(el);

    expect(inDialog(el, "[data-pay-uncertain]")).toBeNull();
    expect(paidScreen(el)!.sentence).toBe(t("paid.by_card").replace("{amount}", money("40.00")));
    expect(text(inDialog(el, "[data-pay-next]"))).toBe(nextGuestLabel("Guest 2", money("40.00")));
    await tick(el, 3);
    expect(reads()).toBe(1);
  });

  it("opens Paid for An amount only after the reader payment is confirmed on a reread", async () => {
    const getBillBalance = vi.fn(async () => balanceOf());
    const { el } = await mountApp(
      onPhone({
        getBillBalance,
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockResolvedValue({
          ...takenOf({ ...own, state: "pending" }, { reserved: "40.00", outstanding: "80.00" }),
          outcome: "timeout",
        }),
      }),
    );
    await pressPaySheet(el, await openPhoneTable(el));
    await choosePayWay(el, "contribution");
    await type(el, "amount", "40");
    const charge = await readyBillCharge(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await userEvent.click(charge);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
    expect(paidScreen(el)).toBeNull();

    getBillBalance.mockResolvedValue(ownIs("received"));
    await tick(el);

    expect(dialog(el)!.taken?.paymentId).toBe(own.id);
    expect(paidScreen(el)?.heading).toBe(t("paid.title"));
    expect(text(inDialog(el, "[data-pay-next]"))).toBe(`Pay the rest · ${money("80.00")}`);
  });

  it.each(["declined", "failed"] as const)(
    "a %s card says so on the form, ends the run of shares, and stops the reads",
    async (state) => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el, reads } = await pendingShare(getBillBalance);
      const paidPath = location.pathname;
      expect(paidPath).toMatch(/^\/app\/.*\/payment\/paid$/);
      getBillBalance.mockResolvedValue(ownIs(state));

      await tick(el);

      expect(location.pathname).toBe(paidPath.replace(/paid$/, "share"));
      expect(inDialog(el, "[data-pay-uncertain]")).toBeNull();
      expect(inDialog(el, "[data-pay-next]")).toBeNull();
      expect(inDialog(el, "wt-form-actions")!.error).toBe(
        t(state === "declined" ? "bill_pay.card_declined" : "bill_pay.payment_failed"),
      );
      expect(await guestsStillToPay(el)).toBeNull();
      expect(await splitStart(el)).toEqual({ count: 4, question: t("split_equally.question") });
      await tick(el, 3);
      expect(reads()).toBe(1);
    },
  );

  it("a payment the bill no longer lists stops the reads and leaves the sheet as it was", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance);
    getBillBalance.mockResolvedValue(balanceOf({ outstanding: "120.00" }));

    await tick(el, 4);

    expect(reads()).toBe(1);
    expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();
    expect(dialog(el)!.refusal).toBeNull();
  });

  it("a received card read while the next guest's payment is out says so in the notice and leaves the payment out", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el, reads } = await pendingShare(getBillBalance);
    vi.mocked(api.takeBillPayment).mockImplementation(() => new Promise(() => {}));
    await press(el, "[data-pay-next]");
    await takeBillPaymentFromDialog(el);
    expect(dialog(el)!.busy).toBe(true);
    getBillBalance.mockResolvedValue(ownIs("received"));

    await tick(el);

    expect(dialog(el)!.busy).toBe(true);
    expect(dialog(el)!.taken).toBeNull();
    expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
    await tick(el, 3);
    expect(reads()).toBe(1);
  });

  describe("once the sheet has moved on from that card", () => {
    const second = {
      id: "pay-2",
      submissionId: "sub-2",
      method: "card" as const,
      entry: "reader" as const,
      applied: "40.00",
      change: null,
      tendered: null,
    };
    const bothAt = (first: BillPaymentView["state"], next: Partial<BillPaymentView>) =>
      balanceOf({
        received: "40.00",
        reserved: "40.00",
        outstanding: "40.00",
        payments: [paymentOf({ ...own, state: first }), paymentOf(next)],
      });

    /** The next guest's share sent from the sheet, answered `answer`. */
    async function nextGuest(el: TillApp, answer: BillPaymentResult): Promise<void> {
      vi.mocked(api.takeBillPayment).mockResolvedValueOnce(answer);
      await press(el, "[data-pay-next]");
      await takeBillPaymentFromDialog(el);
      await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
      await flush(el);
    }

    it("a read sent before the next guest's payment was answered never puts back the older balance", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      let answerOld: () => void = () => {};
      getBillBalance.mockImplementationOnce(
        () => new Promise<BillBalance>((resolve) => (answerOld = () => resolve(ownIs("pending")))),
      );
      await tick(el);
      const after = bothAt("pending", { ...second, state: "received" });
      getBillBalance.mockResolvedValue(after);

      await nextGuest(el, { ...takenOf({ ...second, state: "received" }, {}), balance: after });
      expect(dialog(el)!.balance!.outstanding).toBe("40.00");
      answerOld();
      await flush(el);

      expect(dialog(el)!.balance!.outstanding).toBe("40.00");
      expect(dialog(el)!.balance!.payments).toHaveLength(2);
    });

    it("retries a live read overtaken by the next guest's payment at the next tick", async () => {
      const stream = liveReadFixture();
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el, reads } = await pendingShare(getBillBalance, false, { stream });
      const answer = deferred<BillBalance>();
      getBillBalance.mockReturnValueOnce(answer.promise);
      stream.event("change", '[{"type":"bill_payments"}]');
      await flush(el);
      expect(reads()).toBe(1);
      expect(vi.mocked(api.getBillBalance).mock.lastCall?.[1]?.signal).toBeInstanceOf(AbortSignal);
      const paid = { ...second, state: "received" as const };
      const after = bothAt("pending", paid);
      await nextGuest(el, { ...takenOf(paid, {}), balance: after });
      await expect.poll(() => inDialog(el, "[data-pay-card-ask-take]")).not.toBeNull();
      await press(el, "[data-pay-card-ask-take]");
      expect(sent()).toHaveLength(2);
      expect(dialog(el)?.balance?.payments).toHaveLength(2);
      getBillBalance.mockResolvedValue(bothAt("received", paid));
      answer.resolve(ownIs("received"));
      await flush(el);
      expect(reads()).toBe(1);
      expect(dialog(el)?.balance?.payments).toHaveLength(2);
      expect(inDialog(el, "[data-pay-notice]")).toBeNull();
      await tick(el);

      expect(reads()).toBe(2);
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
    });

    it("the earlier card received after the next guest's card keeps the next guest's taken view and says so in the notice", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      const after = bothAt("pending", { ...second, state: "received" });
      await nextGuest(el, { ...takenOf({ ...second, state: "received" }, {}), balance: after });
      const shown = dialog(el)!.taken;
      expect(paidScreen(el)!.label).toBe("Guest 2 paid");
      getBillBalance.mockResolvedValue(bothAt("received", { ...second, state: "received" }));

      await tick(el);

      expect(dialog(el)!.taken).toBe(shown);
      expect(paidScreen(el)!.label).toBe("Guest 2 paid");
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
      expect(dialog(el)!.balance!.payments[0]!.state).toBe("received");
    });

    it("the earlier card received after the next guest paid cash keeps the change to give on screen", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      const paidCash = {
        id: "pay-2",
        submissionId: "sub-2",
        method: "cash" as const,
        entry: null,
        applied: "40.00",
        tendered: "50.00",
        change: "10.00",
        state: "received" as const,
      };
      const after = bothAt("pending", paidCash);
      vi.mocked(api.previewBillPayment)
        .mockResolvedValueOnce(cash("40.00", "10.00"))
        .mockResolvedValueOnce(cash("40.00", "10.00"));
      vi.mocked(api.takeBillPayment).mockResolvedValueOnce({
        ...takenOf(paidCash, {}),
        balance: after,
      });
      await press(el, "[data-pay-next]");
      await choosePayMethod(el, "cash");
      await type(el, "tendered", "50");
      await press(el, "[data-pay-continue]");
      await expect.poll(() => inDialog(el, "[data-pay-confirm]")?.disabled).toBe(false);
      await press(el, "[data-pay-confirm]");
      const change = t("paid.change").replace("{amount}", money("10.00"));
      await vi.waitFor(() => expect(paidScreen(el)?.extraLine).toBe(change));
      getBillBalance.mockResolvedValue(bothAt("received", paidCash));

      await tick(el);

      expect(paidScreen(el)!.extraLine).toBe(change);
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
    });

    it.each(["en", "gl-ES"])(
      "the earlier card declined after the next guest's card says it is still owed in %s, keeping the taken view",
      async (locale) => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const { el } = await pendingShare(getBillBalance);
        const after = bothAt("pending", { ...second, state: "received" });
        await nextGuest(el, { ...takenOf({ ...second, state: "received" }, {}), balance: after });
        const shown = dialog(el)!.taken;
        getBillBalance.mockResolvedValue(bothAt("declined", { ...second, state: "received" }));

        setLocale(locale);
        await tick(el);

        expect(dialog(el)!.taken).toBe(shown);
        expect(dialog(el)!.refusal).toBeNull();
        expect(lateDecline(el)).toBe(late("bill_pay.late_not_charged"));
        expect(dialog(el)!.notice?.lateDecline).toBe(true);
      },
    );

    it("the earlier card received while the next guest's form is being filled keeps the form and drops the warning", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      await press(el, "[data-pay-next]");
      await splitAmong(el, 5);
      getBillBalance.mockResolvedValue(ownIs("received"));

      await tick(el);

      expect(await guestsStillToPay(el)).toBe(5);
      expect(inDialog(el, "[data-pay-uncertain]")).toBeNull();
      expect(dialog(el)!.taken).toBeNull();
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
    });

    it("keeps who has paid when Split equally opens again from the share's Pay and from its ways", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      await press(el, "[data-pay-next]");
      getBillBalance.mockResolvedValue(ownIs("received"));
      await tick(el);
      expect(dialog(el)!.taken).toBeNull();
      const split = () => inDialog(el, "till-split-equally") as TillSplitEqually | null;
      const rows = () =>
        split()
          ?.shadowRoot?.querySelector<WtShareList>("wt-share-list")
          ?.shares.map(({ name, state }) => [name, state]);
      const ticked = [
        ["Guest 1", "paid"],
        ["Guest 2", "due"],
        ["Guest 3", "due"],
      ];

      emit(inDialog(el, "[data-quiet-pay] wt-top-bar")!, "wt-back");
      await expect.poll(rows).toEqual(ticked);
      emit(split()!.shadowRoot!.querySelector("wt-top-bar")!, "wt-back");
      await expect.poll(split).toBeNull();
      await press(el, '[data-quiet-pay-way="share"]');

      expect(rows()).toEqual(ticked);
    });

    it("a card declined while the next guest's share is on Pay opens Split equally among every guest, offering no Charge", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      await press(el, "[data-pay-next]");
      expect(
        dialog(el)!.shadowRoot!.querySelector<WtTopBar>("[data-quiet-pay] wt-top-bar")!.heading,
      ).toBe("Guest 2 of 3");
      await expect
        .poll(() => vi.mocked(api.previewBillPayment).mock.calls.at(-1)![1])
        .toMatchObject({ kind: "share", shareOf: 2 });
      const asked = vi.mocked(api.previewBillPayment).mock.calls.length;
      getBillBalance.mockResolvedValue(ownIs("declined"));

      await tick(el);

      const split = () => inDialog(el, "till-split-equally") as TillSplitEqually | null;
      await expect
        .poll(() => text(split()?.shadowRoot?.querySelector("[data-split-question]")))
        .toBe(t("split_equally.question"));
      expect(text(split()!.shadowRoot!.querySelector("wt-button[data-split-start]"))).toBe(
        `Start with Guest 1 · ${money("30.00")}`,
      );
      expect(inDialog(el, "[data-quiet-pay-card]")).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 300));
      await flush(el);
      expect(
        vi
          .mocked(api.previewBillPayment)
          .mock.calls.slice(asked)
          .map(([, choice]) => choice),
      ).toEqual([]);
    });

    it("Back from Split skips the old share when a decline replaced Cash", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      await press(el, "[data-pay-next]");
      const payPath = location.pathname.replace(/share$/, "pay");
      await expect.poll(() => inDialog(el, "[data-pay-own-receipt]") !== null).toBe(true);
      await answerOwnReceipt(el, "no");
      await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
      await press(el, "[data-quiet-pay-cash]");
      expect(location.pathname).toBe(payPath.replace(/pay$/, "cash"));
      getBillBalance.mockResolvedValue(ownIs("declined"));
      await tick(el);
      await expect.poll(() => location.pathname).toBe(payPath.replace(/pay$/, "split"));
      expect(inDialog(el, "till-split-equally")).not.toBeNull();

      history.back();

      await expect.poll(() => location.pathname).toBe(payPath);
      expect(inDialog(el, "till-split-equally")).toBeNull();
      expect(inDialog(el, "[data-quiet-pay]")).not.toBeNull();
    });

    describe("while Split equally is open", () => {
      const split = (el: TillApp) => inDialog(el, "till-split-equally") as TillSplitEqually | null;
      const rows = (el: TillApp) =>
        split(el)
          ?.shadowRoot?.querySelector<WtShareList>("wt-share-list")
          ?.shares.map(({ name, detail, amount }) => [name, detail, amount]);
      const inSplit = (el: TillApp, selector: string) =>
        split(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!;
      const quoted = () => vi.mocked(api.previewBillPayment).mock.calls.at(-1)?.[1];

      /** The next guest's Pay, then Split equally chosen again: Guest 1's card still at the
       * reader. */
      async function openOverPendingCard(getBillBalance: Mock) {
        const { el } = await pendingShare(getBillBalance);
        await press(el, "[data-pay-next]");
        emit(inDialog(el, "[data-quiet-pay] wt-top-bar")!, "wt-back");
        await expect
          .poll(() => rows(el))
          .toEqual([
            ["Guest 1", t("split_equally.card"), money("40.00")],
            ["Guest 2", t("split_equally.due"), money("40.00")],
            ["Guest 3", t("split_equally.due"), money("40.00")],
          ]);
        return el;
      }

      async function start(el: TillApp): Promise<void> {
        inSplit(el, "wt-button[data-split-start]").click();
        await flush(el);
      }

      it("a card declined shows every guest still to pay, and Start shares among them all", async () => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const el = await openOverPendingCard(getBillBalance);
        getBillBalance.mockResolvedValue(ownIs("declined"));

        await tick(el);

        expect(rows(el)).toEqual(
          ["Guest 1", "Guest 2", "Guest 3", "Guest 4"].map((guest) => [
            guest,
            t("split_equally.due"),
            money("30.00"),
          ]),
        );
        expect(text(inSplit(el, "[data-split-question]"))).toBe(t("split_equally.question"));
        expect(text(inSplit(el, "wt-button[data-split-start]"))).toBe(
          `Start with Guest 1 · ${money("30.00")}`,
        );
        await start(el);
        await expect.poll(quoted).toMatchObject({ kind: "share", shareOf: 4 });
      });

      it("a card declined, then Back, leaves Pay with no count, and Split equally starts again among every guest", async () => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const el = await openOverPendingCard(getBillBalance);
        getBillBalance.mockResolvedValue(ownIs("declined"));
        await tick(el);
        expect(text(inSplit(el, "wt-button[data-split-start]"))).toBe(
          `Start with Guest 1 · ${money("30.00")}`,
        );

        emit(inSplit(el, "wt-top-bar"), "wt-back");
        await expect.poll(() => split(el)).toBeNull();
        expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("120.00"));
        expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(true);
        const bar = dialog(el)!.shadowRoot!.querySelector<WtTopBar>("[data-quiet-pay] wt-top-bar")!;
        expect(bar.backLabel).not.toBe(t("bill_pay.share_back"));
        await press(el, '[data-quiet-pay-way="share"]');
        expect(text(inSplit(el, "wt-button[data-split-start]"))).toBe(
          `Start with Guest 1 · ${money("30.00")}`,
        );
        await start(el);
        await expect.poll(quoted).toMatchObject({ kind: "share", shareOf: 4 });
      });

      it("a card declined, then Back, closes Pay without asking about unsaved changes", async () => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const el = await openOverPendingCard(getBillBalance);
        getBillBalance.mockResolvedValue(ownIs("declined"));
        await tick(el);
        const payBar = () => inDialog(el, "[data-quiet-pay] wt-top-bar");
        emit(inSplit(el, "wt-top-bar"), "wt-back");
        await expect.poll(payBar).not.toBeNull();
        emit(payBar()!, "wt-back");

        const asked = () => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open ?? false;
        await expect.poll(() => asked() || dialog(el) === null).toBe(true);
        expect(asked()).toBe(false);
        expect(dialog(el)).toBeNull();
      });

      it("a card received shows its guest paid, and Start shares among the rest", async () => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const el = await openOverPendingCard(getBillBalance);
        getBillBalance.mockResolvedValue(ownIs("received"));

        await tick(el);

        expect(rows(el)).toEqual([
          ["Guest 1", t("split_equally.paid_card"), money("40.00")],
          ["Guest 2", t("split_equally.due"), money("40.00")],
          ["Guest 3", t("split_equally.due"), money("40.00")],
        ]);
        expect(text(inSplit(el, "wt-button[data-split-start]"))).toBe(
          `Start with Guest 2 · ${money("40.00")}`,
        );
        await start(el);
        await expect.poll(quoted).toMatchObject({ kind: "share", shareOf: 2 });
      });

      it("with a guest paid, asks for every guest paying, and one fewer guest leaves one to pay", async () => {
        const getBillBalance = vi.fn(async () => ownIs("pending"));
        const el = await openOverPendingCard(getBillBalance);
        getBillBalance.mockResolvedValue(ownIs("received"));
        await tick(el);

        expect(text(inSplit(el, "[data-split-question]"))).toBe(t("split_equally.question"));
        const stepper = inSplit(el, "wt-stepper");
        stepper.shadowRoot!.querySelector<HTMLElement>('button[data-step="-1"]')!.click();
        await flush(el);
        expect(text(inSplit(el, "wt-button[data-split-start]"))).toBe(
          `Start with Guest 2 · ${money("80.00")}`,
        );
        await start(el);
        await expect.poll(quoted).toMatchObject({ kind: "share", shareOf: 1 });
      });
    });

    it("a second card at the reader keeps the first one watched: its decline is said beside the second's warning", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el, reads } = await pendingShare(getBillBalance);
      const pendingSecond = { ...second, state: "pending" as const };
      await nextGuest(el, {
        ...takenOf(pendingSecond, { reserved: "80.00", outstanding: "40.00" }),
        outcome: "timeout",
      });
      expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();
      getBillBalance.mockResolvedValue(bothAt("declined", pendingSecond));

      await tick(el);

      expect(lateDecline(el)).toBe(late("bill_pay.late_not_charged"));
      expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();
      expect(dialog(el)!.refusal).toBeNull();
      await press(el, "[data-pay-next]");
      expect(await guestsStillToPay(el)).toBeNull();
      expect(await splitStart(el)).toEqual({
        count: 2,
        question: t("split_equally.question_left"),
      });
      expect(inDialog(el, '[data-quiet-pay-way="share"]')).toHaveProperty("selected", true);
      expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("40.00"));
      expect(inDialog(el, "[data-quiet-pay-card]")!.disabled).toBe(true);

      getBillBalance.mockResolvedValue(bothAt("declined", { ...second, state: "received" }));
      await tick(el);
      expect(reads()).toBe(2);
      expect(text(inDialog(el, "[data-pay-notice]"))).toBe(late("bill_pay.late_received"));
      await tick(el, 3);
      expect(reads()).toBe(2);
    });

    it("the first card declined after a second card was received still ends the run of shares", async () => {
      const getBillBalance = vi.fn(async () => ownIs("pending"));
      const { el } = await pendingShare(getBillBalance);
      const pendingSecond = { ...second, state: "pending" as const };
      await nextGuest(el, {
        ...takenOf(pendingSecond, { reserved: "80.00", outstanding: "40.00" }),
        outcome: "timeout",
      });
      getBillBalance.mockResolvedValue(bothAt("pending", { ...second, state: "received" }));
      await tick(el);
      expect(text(inDialog(el, "[data-pay-next]"))).toBe(nextGuestLabel("Guest 3", money("40.00")));
      getBillBalance.mockResolvedValue(
        balanceOf({
          received: "40.00",
          outstanding: "80.00",
          payments: [
            paymentOf({ ...own, state: "declined" }),
            paymentOf({ ...second, state: "received" }),
          ],
        }),
      );

      await tick(el);

      expect(lateDecline(el)).toBe(late("bill_pay.late_not_charged"));
      expect(text(inDialog(el, "[data-pay-next]"))).toBe(t("bill_pay.next"));
      await press(el, "[data-pay-next]");
      expect(await guestsStillToPay(el)).toBeNull();
      expect(await splitStart(el)).toEqual({
        count: 2,
        question: t("split_equally.question_left"),
      });
      expect(inDialog(el, '[data-quiet-pay-way="share"]')).toHaveProperty("selected", true);
      expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("80.00"));
      expect(inDialog(el, "[data-quiet-pay-card]")!.disabled).toBe(true);
    });
  });

  /** A whole-bill card sent from the phone and answered that it is still at the reader, then a
   * read that finds it received and the bill settled. */
  async function settlingCard(
    getFiledTicket: ReturnType<typeof vi.fn>,
    overrides: Record<string, unknown> = {},
  ) {
    const getBillBalance = vi.fn(async () => balanceOf());
    const whole = { ...own, applied: "120.00" };
    const { el } = await mountApp(
      onPhone({
        ...overrides,
        getBillBalance,
        getFiledTicket,
        takeBillPayment: vi.fn().mockResolvedValue({
          ...takenOf({ ...whole, state: "pending" }, { reserved: "120.00", outstanding: "0.00" }),
          outcome: "timeout",
        }),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayMethod(el, "card");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
    getBillBalance.mockResolvedValue(
      balanceOf({
        status: "settled",
        received: "120.00",
        outstanding: "0.00",
        payments: [paymentOf({ ...whole, state: "received" })],
      }),
    );
    return el;
  }

  it("a received card that settles a full invoice's bill shows the ticket, as a card answered at once does", async () => {
    const getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("120.00", "F1"));
    const el = await settlingCard(getFiledTicket, {
      getPartyBills: vi.fn().mockResolvedValue([billOf({ invoiceType: "F1" })]),
    });

    await tick(el);

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(dialog(el)).toBeNull();
    expect(getFiledTicket).toHaveBeenCalledTimes(1);
  });

  it("a received card that settles a simplified invoice's bill shows Paid with the read's payment", async () => {
    const getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("120.00", "F2"));
    const el = await settlingCard(getFiledTicket);

    await tick(el);

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(ticketView(el)).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(documentChoice(el)!.result.total).toBe("120.00");
    await expect
      .element(page.getByText(`${money("120.00")} by card`), { timeout: 2000 })
      .toBeVisible();
    expect(getFiledTicket).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    "a ticket that cannot be read leaves the sheet as it is and retries at the next tick (live: %s)",
    async (connected) => {
      const stream = liveReadFixture();
      const getFiledTicket = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(invoiceOf("120.00", "F2"));
      const el = await settlingCard(
        getFiledTicket,
        connected ? { readLiveEvents: stream.read } : {},
      );

      if (connected) {
        expect(stream.reads.at(-1)?.types).toContain("bill_payments");
        stream.event("ready");
        await flush(el);
      } else await tick(el);
      expect(getFiledTicket).toHaveBeenCalledTimes(1);
      expect(documentChoice(el)).toBeNull();
      expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull();

      await tick(el);
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(getFiledTicket).toHaveBeenCalledTimes(2);
    },
  );

  it("a ticket read that fails after another tick has come is tried again, and the document choice then shows", async () => {
    let fail: () => void = () => {};
    const getFiledTicket = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise((_, reject) => (fail = () => reject(new TypeError("Failed to fetch")))),
      )
      .mockResolvedValue(invoiceOf("120.00", "F2"));
    const el = await settlingCard(getFiledTicket);
    await tick(el);
    expect(getFiledTicket).toHaveBeenCalledTimes(1);
    await tick(el);
    expect(getFiledTicket).toHaveBeenCalledTimes(1);

    fail();
    await flush(el);
    expect(documentChoice(el)).toBeNull();
    await tick(el);

    expect(getFiledTicket).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(dialog(el)).toBeNull();
  });

  it("a ticket read answered after the sheet closed shows nothing", async () => {
    let answer: () => void = () => {};
    const getFiledTicket = vi.fn(
      () => new Promise((resolve) => (answer = () => resolve(invoiceOf("120.00", "F2")))),
    );
    const el = await settlingCard(getFiledTicket);
    await tick(el);
    expect(getFiledTicket).toHaveBeenCalledTimes(1);
    await closeBillPay(el);

    answer();
    await flush(el);

    expect(dialog(el)).toBeNull();
    expect(ticketView(el)).toBeNull();
    expect(documentChoice(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-pay-notice]")).toBeNull();
  });

  it("an older read answering after a newer one changes nothing", async () => {
    const getBillBalance = vi.fn(async () => ownIs("pending"));
    const { el } = await pendingShare(getBillBalance);
    let answerOlder: () => void = () => {};
    getBillBalance.mockImplementationOnce(
      () => new Promise<BillBalance>((resolve) => (answerOlder = () => resolve(ownIs("pending")))),
    );
    await tick(el);
    getBillBalance.mockResolvedValue(ownIs("received"));
    const quotes = vi.mocked(api.previewBillPayment).mock.calls.length;
    await press(el, "[data-pay-next]");
    await expect
      .poll(() => vi.mocked(api.previewBillPayment).mock.calls.length)
      .toBeGreaterThan(quotes);
    let refuseCashQuote = true;
    vi.mocked(api.previewBillPayment).mockImplementation((_id, ask) => {
      if (refuseCashQuote && ask.method === "cash" && ask.tendered === "40") {
        refuseCashQuote = false;
        return Promise.reject({ code: "bill.not_open" });
      }
      return Promise.resolve({ ...share, charged: null, change: "0.00" });
    });
    await type(el, "tendered", "40");
    await vi.waitFor(() => expect(dialog(el)!.balance!.payments[0]!.state).toBe("received"));

    answerOlder();
    await flush(el);

    expect(dialog(el)!.balance!.payments[0]!.state).toBe("received");
  });

  it("closing the sheet stops the reads", async () => {
    const { el, reads } = await pendingShare();
    const closed = new Promise((resolve) =>
      inDialog(el, "wt-dialog")!.addEventListener("wt-close", resolve, { once: true }),
    );

    await press(el, "[data-pay-close]");
    await closed;
    await expect.poll(() => dialog(el)).toBeNull();

    await tick(el, 3);
    expect(reads()).toBe(0);
  });

  it("logging out stops the reads", async () => {
    const { el, reads } = await pendingShare();

    emit(shell(el), "logout");
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes");
    if (question?.open) await discardUnsavedLeave(el);
    expect(dialog(el)).toBeNull();

    await tick(el, 3);
    expect(reads()).toBe(0);
  });

  it("taking the till off the page stops the reads", async () => {
    const { el, reads } = await pendingShare();

    el.remove();
    await tick(el, 3);

    expect(reads()).toBe(0);
  });

  it("another phone's card in progress on the bill shows no warning and starts no reads", async () => {
    const getBillBalance = vi.fn(async () =>
      balanceOf({
        reserved: "40.00",
        outstanding: "80.00",
        payments: [paymentOf({ ...own, submissionId: "sub-other", state: "pending" })],
      }),
    );
    const { el } = await mountApp(onPhone({ getBillBalance }));
    const order = await openPhoneTable(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(dialog(el)!.balance).not.toBeNull());
    const before = getBillBalance.mock.calls.length;

    await tick(el, 3);

    expect(getBillBalance.mock.calls.length).toBe(before);
    expect(inDialog(el, "[data-pay-uncertain], [data-pay-reserved]")).toBeNull();
    expect(inDialog(el, "[data-check-pending]")).not.toBeNull();
  });

  it("a card the opening read finds still in progress for this phone's unanswered send warns and reads again", async () => {
    const getBillBalance = vi.fn(async () => balanceOf());
    const { el } = await mountApp(
      onPhone({
        getBillBalance,
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    const submissionId = sent()[0]!.submissionId;
    getBillBalance.mockResolvedValue(
      balanceOf({
        reserved: "40.00",
        outstanding: "80.00",
        payments: [paymentOf({ ...own, submissionId, state: "pending" })],
      }),
    );
    await closeBillPay(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
    const before = getBillBalance.mock.calls.length;

    await tick(el);

    expect(getBillBalance.mock.calls.length).toBe(before + 1);
  });

  describe("the sheet's automatic re-reads never keep the till signed in", () => {
    const IDLE_SECONDS = 30;
    const signedIn = (el: TillApp) => (el as unknown as { operatorName: string }).operatorName;

    async function settle(el: TillApp): Promise<void> {
      for (let i = 0; i < 3; i++) {
        await vi.advanceTimersByTimeAsync(0);
        await el.updateComplete;
      }
    }

    it("polls on a phone and signs out", async () => {
      const formFactor = "pos";
      const getBillBalance = vi.fn(async () => balanceOf());
      const { el } = await mountApp(
        onPhone(
          {
            getBillBalance,
            getDeviceIdentity: vi.fn().mockResolvedValue({
              deviceId: "d1",
              name: "Waiter 1",
              formFactor,
            }),
            previewBillPayment: vi.fn().mockResolvedValue(share),
            takeBillPayment: vi.fn().mockResolvedValue({
              ...takenOf({ ...own, state: "pending" }, { reserved: "40.00", outstanding: "80.00" }),
              outcome: "timeout",
            }),
          },
          { formFactor, inactivityTimeoutSeconds: IDLE_SECONDS },
        ),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await choosePayWay(el, "share");
      await splitAmong(el, 3);
      await choosePayMethod(el, "card");
      const charge = await readyBillCharge(el);
      vi.useFakeTimers({
        toFake: ["setInterval", "clearInterval", "Date", "setTimeout", "clearTimeout"],
      });
      emit(el, "pointerdown");
      charge.shadowRoot!.querySelector("button")!.click();
      await settle(el);
      await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
      getBillBalance.mockImplementation(async () => ownIs("pending"));
      const before = getBillBalance.mock.calls.length;

      for (let i = 0; i < 5; i++) {
        await vi.advanceTimersByTimeAsync(PENDING_REREAD_MS - 1);
        await settle(el);
        await vi.advanceTimersByTimeAsync(1);
        await settle(el);
      }

      expect(getBillBalance.mock.calls.length - before).toBe(5);
      expect(signedIn(el)).not.toBe("");
      expect(inDialog(el, "[data-check-pending]")).not.toBeNull();

      await vi.advanceTimersByTimeAsync(PENDING_REREAD_MS);
      await settle(el);

      expect(signedIn(el)).toBe("");
      expect(dialog(el)).toBeNull();
    });

    it("the equipment read when the sheet opens does not move the logout past the tap that opened it", async () => {
      let answer!: (equipment: DeviceEquipment) => void;
      const overrides = onPhone({}, { inactivityTimeoutSeconds: IDLE_SECONDS });
      const { el } = await mountApp(overrides);
      const order = await openPhoneTable(el);
      overrides.getDeviceEquipment.mockImplementationOnce(
        () => new Promise<DeviceEquipment>((resolve) => (answer = resolve)),
      );
      const readsBefore = overrides.getDeviceEquipment.mock.calls.length;
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });

      const payButton = inOrder(order, "[data-pay-sheet]")!;
      emit(payButton, "pointerdown");
      payButton.click();
      await settle(el);
      await skipGuestBill(el, settle);
      expect(overrides.getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
      await vi.advanceTimersByTimeAsync(10_000);
      answer(equipmentWith(SECOND_READER));
      await settle(el);

      expect(dialog(el)).not.toBeNull();
      expect(dialog(el)!.equipment).toEqual(equipmentWith(SECOND_READER));
      expect(deviceSheet(el)).not.toBeNull();
      expect(deviceSheetOpen(el)).toBe(false);

      await vi.advanceTimersByTimeAsync(IDLE_SECONDS * 1000 - 10_001);
      await settle(el);
      expect(signedIn(el)).not.toBe("");

      await vi.advanceTimersByTimeAsync(1);
      await settle(el);
      expect(signedIn(el)).toBe("");
      expect(dialog(el)).toBeNull();
    });
  });
});

describe("the document choice on a handheld", () => {
  const share: AllocationPreview = { ...wholeCard, applied: "40.00", charged: "40.00" };
  const simplified = () => invoiceOf("120.00", "F2");
  const full = () => invoiceOf("120.00", "F1");
  const inChoice = (el: TillApp, selector: string) =>
    documentChoice(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
  async function openDelivery(el: TillApp): Promise<void> {
    await vi.waitFor(() => expect(inChoice(el, "[data-paid-delivery]")).not.toBeNull());
    inChoice(el, "[data-paid-delivery]")!.click();
    await flush(el);
  }

  const sharePaid = (n: number) =>
    paymentOf({
      id: `pay-${n}`,
      submissionId: `sub-${n}`,
      method: "card",
      entry: "reader",
      applied: "40.00",
      tendered: null,
      change: null,
    });
  const shareOf = (outstanding: string, invoice?: TillSaleResult) =>
    takenOf(
      { method: "card", entry: "reader", applied: "40.00", tip: "0.00", change: null },
      {
        total: "120.00",
        received: (120 - Number(outstanding)).toFixed(2),
        outstanding,
        ...(outstanding === "0.00"
          ? { status: "settled" as const, payments: [1, 2, 3].map(sharePaid) }
          : {}),
      },
      invoice,
    );
  const printed = { status: "done" as const, jobId: "job-1", canRetry: false };

  /** Three equal shares paid in turn from the phone, the third answered with `invoice`. */
  async function threeShares(
    invoice: TillSaleResult,
    overrides: Record<string, unknown> = {},
    tillOver: Record<string, unknown> = {},
    cashTendered?: string,
  ) {
    const stubs = onPhone(
      {
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi
          .fn()
          .mockResolvedValueOnce(shareOf("80.00"))
          .mockResolvedValueOnce(shareOf("40.00"))
          .mockResolvedValueOnce(shareOf("0.00", invoice)),
        getReceiptPrintStatus: vi.fn().mockResolvedValue(printed),
        getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
        printReceipt: vi.fn().mockResolvedValue(undefined),
        retryReceipt: vi.fn().mockResolvedValue({ jobId: "job-2" }),
        finishTable: vi.fn().mockResolvedValue(undefined),
        ...overrides,
      },
      tillOver,
    );
    api = stubApi(stubs);
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    for (const next of [2, 3]) {
      await takeBillPaymentFromDialog(el);
      await vi.waitFor(() =>
        expect(text(inDialog(el, "[data-pay-next]"))).toBe(
          nextGuestLabel(`Guest ${next}`, money("40.00")),
        ),
      );
      await press(el, "[data-pay-next]");
    }
    if (cashTendered !== undefined) {
      await choosePayMethod(el, "cash");
      await type(el, "tendered", cashTendered);
    }
    await takeBillPaymentFromDialog(el);
    await flush(el);
    return { el };
  }

  it("the third share's answer with a simplified invoice shows the document choice with its three payments", async () => {
    const { el } = await threeShares(simplified());

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(ticketView(el)).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(location.pathname).toMatch(/\/bill\/wo-4\/payment\/receipt$/);
    expect(vi.mocked(api.takeBillPayment)).toHaveBeenCalledTimes(3);
    expect(documentChoice(el)!.result.total).toBe("120.00");
    expect(documentChoice(el)!.originalReceiptPrint).toEqual(printed);
    expect(vi.mocked(api.getReceiptPrintStatus)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.getReceiptPrintStatus)).toHaveBeenCalledWith("wo-4");
    expect(vi.mocked(api.getInvoiceDeliveries)).not.toHaveBeenCalled();
    expect(vi.mocked(api.finishTable)).not.toHaveBeenCalled();
  });

  it("a final cash share shows only its own change beside the document choice", async () => {
    const cashShare = paymentOf({
      id: "pay-3",
      submissionId: "sub-3",
      method: "cash",
      entry: null,
      applied: "40.00",
      tendered: "50.00",
      change: "10.00",
    });
    const { el } = await threeShares(
      simplified(),
      {
        previewBillPayment: vi.fn<TillApi["previewBillPayment"]>(async (_id, request) =>
          request.method === "cash" ? cash("40.00", "10.00") : share,
        ),
        takeBillPayment: vi
          .fn()
          .mockResolvedValueOnce(shareOf("80.00"))
          .mockResolvedValueOnce(shareOf("40.00"))
          .mockResolvedValueOnce(
            takenOf(
              { method: "cash", entry: null, applied: "40.00", tendered: "50.00", change: "10.00" },
              {
                total: "120.00",
                received: "120.00",
                outstanding: "0.00",
                status: "settled",
                payments: [sharePaid(1), sharePaid(2), cashShare],
              },
              {
                ...simplified(),
                tender: { method: "card", charged: "40.00", tip: "0.00", reference: null },
                payments: [
                  { method: "card", amount: "40.00", tip: "0.00", reference: null, refunds: [] },
                  { method: "card", amount: "40.00", tip: "0.00", reference: null, refunds: [] },
                  {
                    method: "cash",
                    amount: "40.00",
                    tip: "0.00",
                    tendered: "50.00",
                    change: "10.00",
                    refunds: [],
                  },
                ],
              },
            ),
          ),
      },
      {},
      "50",
    );

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    await documentChoice(el)!.updateComplete;
    expect(text(inChoice(el, "[data-settlement-change]"))).toContain(
      `${t("label.change")} ${money("10.00")}`,
    );
  });

  it("the explicit original-print action prints once and reads its status again", async () => {
    const { el } = await threeShares(simplified(), {
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    });
    await openDelivery(el);
    await vi.waitFor(() => expect(inChoice(el, '[data-test="print-receipt"]')).not.toBeNull());

    inChoice(el, '[data-test="print-receipt"]')!.click();
    await flush(el);

    expect(vi.mocked(api.printReceipt)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.printReceipt)).toHaveBeenCalledWith("wo-4");
    expect(vi.mocked(api.getReceiptPrintStatus)).toHaveBeenCalledTimes(2);
    expect(documentChoice(el)!.originalReceiptAvailable).toBe(false);
  });

  it("Back from table Paid delivery returns to Paid, then the bill", async () => {
    const { el } = await threeShares(simplified(), {
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    });
    const paid = await pageEntry(/\/payment\/receipt$/);
    await openDelivery(el);
    await expect.poll(() => inChoice(el, '[data-test="print-receipt"]')).not.toBeNull();
    await settledAt(paid.index + 1, paid.pathname + "/window/1");
    await pressBack(el);
    await settledAt(paid.index, paid.pathname);
    await expect.poll(() => inChoice(el, "[data-paid-delivery]")).not.toBeNull();
    await pressBack(el);
    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/table/t4/bill/wo-4");
    await expect.poll(() => documentChoice(el)).toBeNull();
    expect(tableOrder(el).orderId).toBe("wo-4");
  });

  it("a ticket that failed to print is retried from the document choice", async () => {
    const { el } = await threeShares(simplified(), {
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValue({ status: "failed", jobId: "job-1", canRetry: true }),
    });
    await openDelivery(el);
    await vi.waitFor(() => expect(inChoice(el, '[data-test="retry-receipt"]')).not.toBeNull());

    inChoice(el, '[data-test="retry-receipt"]')!.click();
    await flush(el);

    expect(vi.mocked(api.retryReceipt)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.retryReceipt)).toHaveBeenCalledWith("wo-4");
    expect(vi.mocked(api.printReceipt)).not.toHaveBeenCalled();
  });

  it("a device that may not print is offered neither an original, retry nor copy", async () => {
    const { el } = await threeShares(
      simplified(),
      {
        getReceiptPrintStatus: vi
          .fn()
          .mockResolvedValue({ status: "failed", jobId: "job-1", canRetry: true }),
      },
      { capabilities: phoneCapabilities.filter((flag) => flag !== "print-receipt") },
    );
    await vi.waitFor(() => expect(documentChoice(el)?.originalReceiptPrint).not.toBeNull());
    expect(documentChoice(el)!.canPrintReceipt).toBe(false);
    expect(inChoice(el, "[data-paid-delivery]")).toBeNull();
    expect(inChoice(el, '[data-test="print-receipt"]')).toBeNull();
    expect(inChoice(el, '[data-test="retry-receipt"]')).toBeNull();
    expect(inChoice(el, '[data-test="reprint"]')).toBeNull();
  });

  it("a failed ticket read is checked again from the document choice", async () => {
    const getReceiptPrintStatus = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(printed);
    const { el } = await threeShares(simplified(), { getReceiptPrintStatus });
    await vi.waitFor(() => expect(documentChoice(el)?.originalReceiptReadFailed).toBe(true));
    expect(text(inChoice(el, "[data-paid-delivery]"))).toBe(
      "Could not check the receipt’s delivery.",
    );
    await openDelivery(el);
    expect(text(inChoice(el, '[data-test="original-delivery"]'))).toContain(
      t("invoice.print_status_failed"),
    );

    inChoice(el, '[data-test="refresh-receipt"]')!.click();
    await flush(el);

    expect(getReceiptPrintStatus).toHaveBeenCalledTimes(2);
    expect(documentChoice(el)!.originalReceiptReadFailed).toBe(false);
    expect(text(inChoice(el, '[data-test="original-delivery"]'))).toContain(
      t("invoice.print_done"),
    );
  });

  it("on a handheld, the printed receipt is plain on Paid and Find a bill prints its copy", async () => {
    const receipt = simplified();
    const row = transactionRow({
      saleId: "sale-paid",
      transactionId: "sale-paid",
      workingOrderId: "wo-4",
      invoiceNumber: receipt.invoiceNumber,
      type: "sale",
    });
    const { el } = await threeShares(receipt, {
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([])),
      listTransactions: vi.fn().mockResolvedValue(listPage([row])),
      getTransactionReceipt: vi.fn().mockResolvedValue(receipt),
      reprintTransaction: vi.fn().mockResolvedValue(undefined),
    });
    expect(inChoice(el, "[data-paid-delivery]")).toBeNull();
    await userEvent.click(documentsBack(el));
    await expect.poll(() => documentChoice(el)).toBeNull();
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", { row });
    await flush(el);
    const ticket = ticketView(el)!;
    const ticketAction = (action: string) =>
      ticket.shadowRoot!.querySelector<HTMLElement>(`[data-test="${action}"]`)!;
    await userEvent.click(ticketAction("reprint"));
    await flush(el);
    await userEvent.click(ticket.shadowRoot!.querySelector<HTMLElement>("[data-print-again]")!);
    await flush(el);

    expect(api.getTransactionReceipt).toHaveBeenCalledWith("sale-paid", expect.any(Object));
    expect(api.reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-paid", undefined, "p1");
  });

  it("Finish table finishes the table once", async () => {
    const { el } = await threeShares(simplified());
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());

    await finishFromTable(el);

    expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.finishTable).mock.calls[0]![0]).toBe("v1");
  });

  it.each(["button", "browser"] as const)(
    "%s Back returns to the table's order without a new history entry",
    async (back) => {
      const { el } = await threeShares(simplified());
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      const reads = vi.mocked(api.getPartyBills).mock.calls.length;
      const push = vi.spyOn(history, "pushState");
      const replace = vi.spyOn(history, "replaceState");
      const go = vi.spyOn(history, "go");
      try {
        if (back === "button") documentsBack(el).click();
        else history.back();
        await flush(el);

        await expect.poll(() => documentChoice(el)).toBeNull();
        await expect.poll(() => location.pathname).toMatch(/\/bill\/wo-4$/);
        expect(tableOrder(el)).not.toBeNull();
        expect(tableOrder(el).checkVisibility()).toBe(true);
        expect(vi.mocked(api.getPartyBills).mock.calls.length).toBe(reads + 1);
        expect(push).not.toHaveBeenCalled();
        expect(replace).not.toHaveBeenCalled();
        expect(go).toHaveBeenCalledExactlyOnceWith(back === "button" ? -5 : -4);
        expect(vi.mocked(api.finishTable)).not.toHaveBeenCalled();
      } finally {
        push.mockRestore();
        replace.mockRestore();
        go.mockRestore();
      }
    },
  );

  it("after Back, Finish table refused because another bill still owes shows the table's refusal", async () => {
    const { el } = await threeShares(simplified(), {
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
    });
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    const reads = vi.mocked(api.getPartyBills).mock.calls.length;

    await finishFromTable(el);

    expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(1);
    expect(documentChoice(el)).toBeNull();
    expect(tableOrder(el).checkVisibility()).toBe(true);
    const refusal = inOrder(tableOrder(el), "[data-finish-refusal]");
    expect(refusal).not.toBeNull();
    expect(refusal!.checkVisibility()).toBe(true);
    expect(text(refusal!.querySelector("span"))).toBe(codeMessage("party.bill_outstanding"));
    expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  });

  it.each([
    ["holds money", { code: "bill.payments_received" }],
    ["changed elsewhere", { code: "draft.out_of_date" }],
    ["taken over", { code: "draft.taken_over" }],
    ["not permitted", { code: "authorization.not_permitted" }],
    ["unanswered", new TypeError("Failed to fetch")],
  ] as const)(
    "after Back, Finish table refused (%s) says so where it can be seen",
    async (_, refusal) => {
      const { el } = await threeShares(simplified(), {
        finishTable: vi.fn().mockRejectedValue(refusal),
      });
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());

      await finishFromTable(el);

      const alert = appRefusal(el);
      expect(alert).not.toBeNull();
      await expect.poll(() => alert!.firstElementChild!.checkVisibility()).toBe(true);
      expect(text(alert)).not.toBe("");
    },
  );

  const unserved = {
    billId: "wo-4",
    billRevision: 0,
    lineId: "line-1",
    name: "Flan",
    quantity: "1.000",
    context: {
      billStatus: "settled",
      stage: "not_started",
      components: [
        {
          id: "ticket-line-1",
          lineId: "line-1",
          state: "queued",
          firedAt: null,
          requestedAt: null,
          stationId: "station-1",
          quantity: "1.000",
          kitchenQuantity: "1.000",
          servedQuantity: "0.000",
          cancelledQuantity: "0.000",
        },
      ],
    },
  };

  /** Finish table answered that a paid dish is not served yet, then the
   * confirmation's send answered `refusal`. */
  async function refusedAfterUnserved(
    refusal: { code: string },
    overrides: Record<string, unknown> = {},
  ) {
    const { el } = await threeShares(simplified(), {
      finishTable: vi
        .fn()
        .mockRejectedValueOnce({ code: "party.unserved_dishes", partyId: "v1", dishes: [unserved] })
        .mockRejectedValue(refusal),
      getCancellation: vi.fn().mockResolvedValue({
        billId: "wo-4",
        billRevision: 0,
        revision: 3,
        context: structuredClone(unserved.context),
      }),
      ...overrides,
    });
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());

    await finishFromTable(el);
    await flush(el, 8);

    const confirm = el.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("till-finish-table-dialog");
    expect(confirm).not.toBeNull();
    await confirm!.updateComplete;
    expect(
      confirm!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!.checkVisibility(),
    ).toBe(true);
    const reason = confirm!.shadowRoot!.querySelector('wt-combobox[name="reason"]')!;
    const choices = (reason as unknown as { options: { value: string }[] }).options;
    emit(reason, "wt-change", { value: choices[0]!.value });
    await confirm!.updateComplete;
    await userEvent.click(confirm!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!);
    await flush(el, 8);

    expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("till-finish-table-dialog")).toBeNull();
    return el;
  }

  /** The document choice is gone and the order screen shows the instruction to give the money back. */
  async function holdsMoneyOnOrder(el: TillApp): Promise<void> {
    expect(documentChoice(el)).toBeNull();
    expect(tableOrder(el).checkVisibility()).toBe(true);
    const alert = appRefusal(el);
    expect(alert).not.toBeNull();
    await expect.poll(() => alert!.firstElementChild!.checkVisibility()).toBe(true);
    expect(text(alert)).toBe(t("table.finish_bill_holds_money"));
  }

  it("after Back, Finish table with unserved paid dishes opens confirmation; refusing it because a bill owes shows the table's refusal", async () => {
    const el = await refusedAfterUnserved({ code: "party.bill_outstanding" });

    expect(documentChoice(el)).toBeNull();
    const refusal = inOrder(tableOrder(el), "[data-finish-refusal]");
    expect(refusal).not.toBeNull();
    expect(refusal!.checkVisibility()).toBe(true);
  });

  it.each(["party.bill_outstanding", "bill.payments_received"])(
    "the confirmation for paid dishes not yet served, refused with %s, shows Still to pay as the bills now answer it",
    async (code) => {
      const refused = () => vi.mocked(api.finishTable).mock.calls.length >= 2;
      const el = await refusedAfterUnserved(
        { code },
        {
          // A second bill still owes, so Still to pay shows.
          getPartyBills: vi.fn(async () => [
            billOf(),
            billOf({
              workingOrderId: "wo-5",
              billNumber: 2,
              total: refused() ? "30.00" : "50.00",
              outstanding: refused() ? "30.00" : "50.00",
            }),
          ]),
          getTablesState: vi.fn(async () => [
            heldTable({ outstanding: refused() ? "150.00" : "170.00" }),
          ]),
        },
      );

      expect(documentChoice(el)).toBeNull();
      expect(text(inOrder(tableOrder(el), "[data-party-outstanding]"))).toBe(money("150.00"));
    },
  );

  it("after Back, Finish table refused because a bill holds money keeps the instruction on the table", async () => {
    const { el } = await threeShares(simplified(), {
      finishTable: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
    });
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());

    await finishFromTable(el);

    expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(1);
    await holdsMoneyOnOrder(el);
  });

  it("the confirmation for paid dishes not yet served, refused because a bill holds money, leaves the document choice with the instruction", async () => {
    const el = await refusedAfterUnserved({ code: "bill.payments_received" });

    await holdsMoneyOnOrder(el);
  });

  it("an unanswered print-status read leaves Back usable, then Finish table sends once", async () => {
    const { el } = await threeShares(simplified(), {
      getReceiptPrintStatus: vi.fn(() => new Promise(() => {})),
      finishTable: vi.fn(() => new Promise(() => {})),
    });
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    await documentChoice(el)!.updateComplete;
    expect(documentsBack(el).shadowRoot!.querySelector("button")!.disabled).toBe(false);

    await finishFromTable(el);
    await openPartyMenu(tableOrder(el));
    await userEvent.click(inOrder(tableOrder(el), "[data-party-menu] [data-finish-table]")!);
    await flush(el);

    expect(vi.mocked(api.finishTable)).toHaveBeenCalledTimes(1);
  });

  it("collecting a bill through Find a bill on a handheld opens the document choice", async () => {
    const { el } = await mountApp(
      onPhone({ collectOrder: vi.fn().mockResolvedValue(simplified()) }),
    );
    await openPhoneTable(el);

    await payFoundTableBill(el, api, { invoiceNumber: null });

    expect(vi.mocked(api.collectOrder)).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(ticketView(el)).toBeNull();
  });

  it("a full invoice opens the document choice", async () => {
    const { el } = await threeShares(full());

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(ticketView(el)).toBeNull();
  });

  it("a share that leaves money owing shows no document choice", async () => {
    const { el } = await mountApp(
      onPhone({
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockResolvedValue(shareOf("80.00")),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);

    await vi.waitFor(() => expect(inDialog(el, "[data-pay-next]")).not.toBeNull());
    expect(documentChoice(el)).toBeNull();
    expect(ticketView(el)).toBeNull();
  });

  it("the sheet's own card still at the reader shows no document choice", async () => {
    const { el } = await mountApp(
      onPhone({
        takeBillPayment: vi.fn().mockResolvedValue({
          ...takenOf(
            { method: "card", entry: "reader", applied: "120.00", state: "pending", change: null },
            { reserved: "120.00", outstanding: "0.00" },
          ),
          outcome: "timeout",
        }),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);

    await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
    expect(documentChoice(el)).toBeNull();
    expect(ticketView(el)).toBeNull();
  });

  it("a counter till paying a simplified bill opens the document choice and reads its print status", async () => {
    const getReceiptPrintStatus = vi.fn();
    const { el } = await mountApp({
      getReceiptPrintStatus,
      takeBillPayment: vi
        .fn()
        .mockResolvedValue(
          takenOf(
            { applied: "120.00", tendered: "120.00", change: "0.00" },
            { received: "120.00", outstanding: "0.00", status: "settled" },
            simplified(),
          ),
        ),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "120");
    await takeCash(el, { tendered: "120" });

    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(ticketView(el)).toBeNull();
    expect(getReceiptPrintStatus).toHaveBeenCalledOnce();
  });

  describe("on the presented path", () => {
    it("a no-fiscal cash payment opens the paid choice, refreshes bills and returns to the table", async () => {
      const { el, billsBeforePayment } = await payPresented(
        { ...saleOf("120.00"), qr: "", tender: { method: "cash", change: "30.00" } },
        undefined,
        { method: "cash", tendered: "150.00" },
      );

      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      await documentChoice(el)!.updateComplete;
      expect(ticketView(el)).toBeNull();
      expect(documentChoice(el)!.result.total).toBe("120.00");
      expect(text(inChoice(el, "[data-settlement-change]"))).toContain(
        `${t("label.change")} ${money("30.00")}`,
      );
      await vi.waitFor(() =>
        expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(billsBeforePayment),
      );

      await closeDocuments(el);
      await vi.waitFor(() => expect(documentChoice(el)).toBeNull());
      expect(tableOrder(el)).not.toBeNull();
      expect(ticketView(el)).toBeNull();
      expect(vi.mocked(api.collectOrder)).toHaveBeenCalledOnce();
      expect(vi.mocked(api.printReceipt)).toHaveBeenCalledExactlyOnceWith("wo-4", { ifOwed: true });
    });
    it("a simplified invoice opens the document choice with its total", async () => {
      const { el } = await payPresented(simplified());

      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(ticketView(el)).toBeNull();
      expect(documentChoice(el)!.result.total).toBe("120.00");
      expect(vi.mocked(api.getReceiptPrintStatus)).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["cash", { method: "cash", tendered: "150.00" }],
      ["another card machine", { method: "manual", externalRef: "OP-7" }],
    ] as const)(
      "%s with a simplified invoice opens the document choice with its total",
      async (_, detail) => {
        const { el } = await payPresented(simplified(), undefined, detail);

        expect(vi.mocked(api.collectOrder)).toHaveBeenCalledOnce();
        await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
        expect(ticketView(el)).toBeNull();
        expect(documentChoice(el)!.result.total).toBe("120.00");
      },
    );

    it("a device whose profile allows the drawer is offered Open drawer, which opens it once", async () => {
      const { el } = await payPresented(
        simplified(),
        undefined,
        { method: "cash", tendered: "150.00" },
        { capabilities: [...phoneCapabilities, "open-cash-drawer"] },
        { getDeviceEquipment: vi.fn().mockResolvedValue(drawerEquipment) },
      );
      await vi.waitFor(() => expect(inChoice(el, '[data-test="open-drawer"]')).not.toBeNull());

      await userEvent.click(inChoice(el, '[data-test="open-drawer"]')!);
      await flush(el);

      expect(vi.mocked(api.openDrawer)).toHaveBeenCalledTimes(1);
      expect(vi.mocked(api.openDrawer)).toHaveBeenCalledWith();
    });

    it("a device whose profile allows the drawer but which has no drawer it may open is offered no Open drawer", async () => {
      const { el } = await payPresented(
        simplified(),
        undefined,
        { method: "cash", tendered: "150.00" },
        { capabilities: [...phoneCapabilities, "open-cash-drawer"] },
        {
          getDeviceEquipment: vi
            .fn()
            .mockResolvedValue({ ...equipmentWith(SECOND_READER), opensDrawer: false }),
        },
      );
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      await documentChoice(el)!.updateComplete;

      expect(inChoice(el, '[data-test="open-drawer"]')).toBeNull();
    });

    it("a device whose profile does not allow the drawer is offered no Open drawer", async () => {
      const { el } = await payPresented(
        simplified(),
        undefined,
        { method: "cash", tendered: "150.00" },
        {},
        {
          getDeviceEquipment: vi
            .fn()
            .mockResolvedValue({ ...equipmentWith(SECOND_READER), opensDrawer: false }),
        },
      );
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      await documentChoice(el)!.updateComplete;

      expect(inChoice(el, '[data-test="open-drawer"]')).toBeNull();
    });

    it("a full invoice opens the document choice", async () => {
      const { el } = await payPresented(full());

      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(ticketView(el)).toBeNull();
    });
  });

  /** A presented bill paid on the phone's reader, or from the sheet with `detail`, answered with
   * `invoice`. */
  async function payPresented(
    invoice: TillSaleResult,
    theme?: "light" | "dark",
    detail?: PresentedPayDetail,
    tillOver: Record<string, unknown> = {},
    overrides: Record<string, unknown> = {},
  ) {
    const stubs = onPhone(
      {
        ...overrides,
        getPartyBills: vi
          .fn()
          .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
        pay: vi.fn().mockResolvedValue({ outcome: "captured", ticket: invoice }),
        collectOrder: vi.fn().mockResolvedValue(invoice),
        printReceipt: vi.fn().mockResolvedValue(undefined),
        getReceiptPrintStatus: vi.fn().mockResolvedValue(printed),
        getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
        openDrawer: vi.fn().mockResolvedValue(undefined),
      },
      tillOver,
    );
    api = stubApi(stubs);
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    const sheet = el.shadowRoot!.querySelector<TillPresentedPayDialog>(
      "till-presented-pay-dialog",
    )!;
    await sheet.updateComplete;
    const billsBeforePayment = vi.mocked(api.getPartyBills).mock.calls.length;
    if (detail === undefined)
      sheet.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    else emit(sheet, "presented-pay", detail);
    await flush(el);
    return { el, billsBeforePayment };
  }

  /** A part-paid counter order paid off through Find bill, from a phone, in one last payment. */
  async function payCounterOrder({ tableHeld }: { tableHeld: boolean }) {
    const counter = billRow({ workingOrderId: "wo-counter", label: "Lucía" });
    const getPartyBills = vi
      .fn()
      .mockResolvedValue([
        billOf(),
        billOf({ workingOrderId: "wo-5", billNumber: 2, total: "30.00", outstanding: "30.00" }),
      ]);
    const { el } = await mountApp(
      onPhone({
        getPartyBills,
        getTablesState: vi.fn().mockResolvedValue([heldTable({ billCount: 2 })]),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage([counter])),
        getFindBill: vi.fn().mockResolvedValue(counter),
        retrieveWorkingOrder: vi.fn().mockResolvedValue({
          zoneId: null,
          kitchenNote: {
            scope: { workingOrderId: "wo-counter" },
            note: null,
            revision: 0,
            ownerRevision: 0,
          },
          id: "wo-counter",
          orderNumber: 42,
          label: "Lucía",
          discounts: [],
          lines: [],
        }),
        previewBillPayment: vi.fn().mockResolvedValue(share),
        takeBillPayment: vi.fn().mockResolvedValue(
          takenOf(
            { method: "card", entry: "reader", applied: "20.10", tendered: null, change: null },
            {
              workingOrderId: "wo-counter",
              total: "25.10",
              received: "25.10",
              outstanding: "0.00",
              status: "settled",
              payments: [sharePaid(1)],
            },
            { ...simplified(), total: "25.10", orderLabel: "Lucía", invoiceNumber: "F-COUNTER" },
          ),
        ),
        getReceiptPrintStatus: vi.fn().mockResolvedValue(printed),
        getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
      }),
    );
    if (tableHeld) await openPhoneTable(el);
    else {
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
    }
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
      row: counter,
    });
    await flush(el);
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await type(el, "amount", "20.10");
    await choosePayMethod(el, "card");
    await press(el, "[data-pay-continue]");
    const reads = getPartyBills.mock.calls.length;
    await press(el, "[data-pay-confirm]");
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    await flush(el);
    return { el, getPartyBills, reads };
  }

  it.each([
    ["while the last table's party is still held", true],
    ["with no table held", false],
  ])(
    "a counter order paid %s shows its own invoice number, and Done goes home",
    async (_, tableHeld) => {
      const { el } = await payCounterOrder({ tableHeld });

      expect(documentChoice(el)).not.toBeNull();
      expect(ticketView(el)).toBeNull();
      expect(documentChoice(el)!.result.invoiceNumber).toBe("F-COUNTER");

      emit(documentChoice(el)!, "settlement-close");
      await expect.poll(() => documentChoice(el)).toBeNull();

      expect(ticketView(el)).toBeNull();
      expect(floor(el).checkVisibility()).toBe(true);
    },
  );

  it("a counter order paid while a table's party is still held reads none of that party's bills", async () => {
    const { getPartyBills, reads } = await payCounterOrder({ tableHeld: true });

    expect(reads).toBeGreaterThan(0);
    expect(getPartyBills.mock.calls.length).toBe(reads);
  });

  describe("with other bills to pay", () => {
    const billOne = billOf();
    const billTwo = billOf({
      workingOrderId: "wo-5",
      billNumber: 2,
      total: "30.00",
      outstanding: "30.00",
    });
    const billThree = billOf({
      workingOrderId: "wo-9",
      billNumber: 3,
      total: "20.00",
      outstanding: "20.00",
    });
    const settled = (bill: PartyBill): PartyBill => ({
      ...bill,
      status: "settled",
      outstanding: "0.00",
    });
    const firstDrawn = async (el: TillApp) => {
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      await documentChoice(el)!.updateComplete;
    };

    /** Bill 1 of a party paid in three shares from the phone. Bills are read as `before` until the
     * last share is sent, and as `after` from then on: the stub's order is not number order. */
    function payBillOne(
      before: PartyBill[],
      after: () => Promise<PartyBill[]> = async () =>
        before.map((bill) => (bill.workingOrderId === "wo-4" ? settled(bill) : bill)),
      overrides: Record<string, unknown> = {},
    ) {
      const takeBillPayment = vi
        .fn()
        .mockResolvedValueOnce(shareOf("80.00"))
        .mockResolvedValueOnce(shareOf("40.00"))
        .mockResolvedValueOnce(shareOf("0.00", simplified()));
      return threeShares(simplified(), {
        takeBillPayment,
        getPartyBills: vi.fn(async () =>
          takeBillPayment.mock.calls.length >= 3 ? after() : before,
        ),
        getTablesState: vi
          .fn()
          .mockResolvedValue([heldTable({ billCount: before.length, outstanding: "170.00" })]),
        ...overrides,
      });
    }
    const threeBills = [billThree, billOne, billTwo];
    const beer: TillProduct = {
      id: "beer",
      menuItemId: "offer-beer",
      name: "Beer",
      pricingUnit: "each",
      unitPrice: "3.00",
      category: null,
      allergens: null,
    };

    it("Back shows the lowest-numbered bill still to pay, whose own lines are read", async () => {
      const { el } = await payBillOne(threeBills);
      await firstDrawn(el);

      documentsBack(el).click();
      await expect.poll(() => documentChoice(el)).toBeNull();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      expect(vi.mocked(api.getTabLines).mock.lastCall?.[0]).toBe("wo-5");
      expect(tableOrder(el).checkVisibility()).toBe(true);
    });

    it("Back shows a bill paid more than it comes to before a higher-numbered bill still owing", async () => {
      const overpaidTwo = { ...billTwo, outstanding: "0.00", overpaid: "5.00" };
      const { el } = await payBillOne([billThree, billOne, overpaidTwo]);
      await firstDrawn(el);

      documentsBack(el).click();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
    });

    it("Back reads the next bill's lines once", async () => {
      const { el } = await payBillOne(threeBills);
      await firstDrawn(el);

      documentsBack(el).click();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      expect(vi.mocked(api.getTabLines).mock.calls.filter(([id]) => id === "wo-5")).toHaveLength(1);
    });

    it("while the floor read is out at Back, the next bill's lines are already drawn under its name", async () => {
      const nextLines = [{ ...bill120[0]!, name: "Next bill's dish" }];
      const { el } = await payBillOne(threeBills, undefined, {
        getTabLines: vi.fn(async (id: string) => ({
          lines: id === "wo-5" ? nextLines : bill120,
          revision: 0,
        })),
      });
      await firstDrawn(el);
      await flush(el);
      let answerFloor!: (tables: unknown) => void;
      vi.mocked(api.getTablesState).mockImplementation(
        () => new Promise((resolve) => (answerFloor = resolve as (tables: unknown) => void)),
      );

      documentsBack(el).click();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      await expect.poll(() => tableOrder(el).lines).toEqual(nextLines);

      answerFloor([heldTable({ billCount: 3, outstanding: "50.00" })]);
      await expect
        .poll(() => text(inOrder(tableOrder(el), "[data-party-outstanding]")))
        .toBe(money("50.00"));

      expect(tableOrder(el).lines).toEqual(nextLines);
      expect(vi.mocked(api.getTabLines).mock.calls.filter(([id]) => id === "wo-5")).toHaveLength(1);
    });

    it("Back shows the next bill's Still to pay at this table as the floor now answers it", async () => {
      const { el } = await payBillOne(threeBills);
      await firstDrawn(el);
      vi.mocked(api.getTablesState).mockResolvedValue([
        heldTable({ billCount: 3, outstanding: "50.00" }),
      ]);

      documentsBack(el).click();
      await expect.poll(() => documentChoice(el)).toBeNull();
      await expect
        .poll(() => text(inOrder(tableOrder(el), "[data-party-outstanding]")))
        .toBe(money("50.00"));
    });

    it("a floor read failing at Back says the table could not be read again", async () => {
      const { el } = await payBillOne(threeBills);
      await firstDrawn(el);
      vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

      documentsBack(el).click();
      await expect.poll(() => tableOrder(el).orderId).toBe("wo-5");
      await expect.poll(() => text(alert(el))).toBe(t("table.reread_failed"));
    });

    describe("Finish table refused after Back", () => {
      const billOnePaidAndRest = threeBills.map((bill) =>
        bill === billOne ? settled(bill) : bill,
      );
      const allPaidThenRest = () =>
        vi
          .fn<() => Promise<PartyBill[]>>()
          .mockResolvedValueOnce(threeBills.map(settled))
          .mockResolvedValue(billOnePaidAndRest);
      const pressFinish = async (el: TillApp) => {
        await finishFromTable(el);
      };
      const stillToPay = (el: TillApp) => text(inOrder(tableOrder(el), "[data-party-outstanding]"));

      it("because a bill still owes, shows Still to pay as the floor now answers it", async () => {
        const after = allPaidThenRest();
        const { el } = await payBillOne(threeBills, after, {
          finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
        });
        await firstDrawn(el);
        vi.mocked(api.getTablesState).mockResolvedValue([
          heldTable({ billCount: 3, outstanding: "50.00" }),
        ]);

        await pressFinish(el);

        expect(documentChoice(el)).toBeNull();
        expect(inOrder(tableOrder(el), "[data-finish-refusal]")).not.toBeNull();
        expect(stillToPay(el)).toBe(money("50.00"));
      });

      it("because a bill holds money, shows Still to pay as the floor now answers it and keeps the instruction", async () => {
        const after = allPaidThenRest();
        const { el } = await payBillOne(threeBills, after, {
          finishTable: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
        });
        await firstDrawn(el);
        vi.mocked(api.getTablesState).mockResolvedValue([
          heldTable({ billCount: 3, outstanding: "50.00" }),
        ]);

        await pressFinish(el);

        expect(documentChoice(el)).toBeNull();
        expect(text(appRefusal(el))).toBe(t("table.finish_bill_holds_money"));
        expect(stillToPay(el)).toBe(money("50.00"));
      });

      it("because a bill holds money, with the floor unreadable too, the instruction stays", async () => {
        const after = allPaidThenRest();
        const { el } = await payBillOne(threeBills, after, {
          finishTable: vi.fn().mockRejectedValue({ code: "bill.payments_received" }),
        });
        await firstDrawn(el);
        vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

        await pressFinish(el);

        expect(text(appRefusal(el))).toBe(t("table.finish_bill_holds_money"));
      });
    });

    it("Back reads the balance of the next bill, so what it has already taken is shown", async () => {
      const partPaid = { ...billTwo, hasPayments: true, outstanding: "10.00" };
      const getBillBalance = vi.fn(async (id: string) =>
        balanceOf({ workingOrderId: id, total: "30.00", received: "20.00", outstanding: "10.00" }),
      );
      const { el } = await payBillOne([billThree, billOne, partPaid], undefined, {
        getBillBalance,
      });
      await firstDrawn(el);

      documentsBack(el).click();
      await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-5"));
      await flush(el);

      expect(getBillBalance.mock.lastCall?.[0]).toBe("wo-5");
      expect(text(inOrder(tableOrder(el), "[data-bill-received]"))).toContain(money("20.00"));
    });

    it("Back reads the next bill's balance once", async () => {
      const partPaid = { ...billTwo, hasPayments: true, outstanding: "10.00" };
      const getBillBalance = vi.fn(async (id: string) =>
        balanceOf({ workingOrderId: id, total: "30.00", received: "20.00", outstanding: "10.00" }),
      );
      const { el } = await payBillOne([billThree, billOne, partPaid], undefined, {
        getBillBalance,
      });
      await firstDrawn(el);

      documentsBack(el).click();
      await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-5"));
      await flush(el);

      expect(getBillBalance.mock.calls.filter(([id]) => id === "wo-5")).toHaveLength(1);
    });

    it("Back reads only once the move is done, so a slow draft save cannot lose the next bill's balance", async () => {
      const partPaid = { ...billTwo, hasPayments: true, outstanding: "10.00" };
      const bills = [billThree, billOne, partPaid];
      const getBillBalance = vi.fn(async (id: string) =>
        balanceOf({ workingOrderId: id, total: "30.00", received: "20.00", outstanding: "10.00" }),
      );
      const { el } = await payBillOne(bills, async () => bills, { getBillBalance });
      await firstDrawn(el);
      await flush(el);
      const saving = vi.mocked(api.saveDraft);
      const save = saving.getMockImplementation()!;
      let answer!: () => void;
      const held = new Promise<void>((resolve) => (answer = resolve));
      saving.mockImplementation(async (...args) => {
        await held;
        return save(...args);
      });
      tableOrder(el).draftStore!.appendLines([{ product: beer, quantity: "1" }]);

      const savesBeforeBack = saving.mock.calls.length;
      documentsBack(el).click();
      await expect.poll(() => saving.mock.calls.length).toBeGreaterThan(savesBeforeBack);
      expect(tableOrder(el).orderId).toBe("wo-4");
      answer();
      await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-5"));
      await flush(el);

      expect(getBillBalance.mock.lastCall?.[0]).toBe("wo-5");
      expect(text(inOrder(tableOrder(el), "[data-bill-received]"))).toContain(money("20.00"));
    });

    it("when another till paid the remaining bills, the read after payment refreshes their settled states", async () => {
      const { el } = await payBillOne(threeBills, async () => threeBills.map(settled));
      await firstDrawn(el);
      await vi.waitFor(() =>
        expect(tableOrder(el).bills.every((bill) => bill.status === "settled")).toBe(true),
      );
      await documentChoice(el)!.updateComplete;

      expect(tableOrder(el).bills).toEqual(threeBills.map(settled));
    });

    it("when the read after the payment fails, what the screen showed stays", async () => {
      const { el } = await payBillOne(threeBills, () =>
        Promise.reject(new TypeError("Failed to fetch")),
      );
      await firstDrawn(el);
      await flush(el);
      await documentChoice(el)!.updateComplete;

      expect(tableOrder(el).bills.map((bill) => bill.workingOrderId)).toEqual([
        "wo-9",
        "wo-4",
        "wo-5",
      ]);
      expect(appRefusal(el)).toBeNull();
    });

    const alert = (el: TillApp) => appRefusal(el);

    /** A read that answers only when the test says. */
    function heldRead<T = PartyBill[]>() {
      let answer!: (value: T) => void;
      let fail!: (error: unknown) => void;
      const answered = new Promise<T>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      });
      return { answered, answer, fail };
    }

    /** Bill 1 paid in three shares, with `afterSecond` answering the bills read after the second
     * and `afterLast` those from the last share on. */
    async function payBillOneAfter(
      afterSecond: () => Promise<PartyBill[]>,
      afterLast: () => Promise<PartyBill[]>,
      overrides: Record<string, unknown> = {},
      tillOver: Record<string, unknown> = {},
    ) {
      const takeBillPayment = vi
        .fn()
        .mockResolvedValueOnce(shareOf("80.00"))
        .mockResolvedValueOnce(shareOf("40.00"))
        .mockResolvedValueOnce(shareOf("0.00", simplified()));
      const getPartyBills = vi.fn(async () => {
        const taken = takeBillPayment.mock.calls.length;
        if (taken === 2) return afterSecond();
        return taken < 3 ? threeBills : afterLast();
      });
      const { el } = await threeShares(
        simplified(),
        {
          takeBillPayment,
          getPartyBills,
          getTablesState: vi
            .fn()
            .mockResolvedValue([heldTable({ billCount: 3, outstanding: "170.00" })]),
          ...overrides,
        },
        tillOver,
      );
      await firstDrawn(el);
      return { el, getPartyBills };
    }

    const readFailed = () => Promise.reject(new TypeError("Failed to fetch"));
    const billOnePaid = threeBills.map((bill) => (bill === billOne ? settled(bill) : bill));

    it("when the bills read before the last payment failed, the read after it lists what is left and ends the alert", async () => {
      const read = heldRead();
      const { el, getPartyBills } = await payBillOneAfter(readFailed, () => read.answered);

      expect(getPartyBills.mock.settledResults.map((result) => result.type)).toContain("rejected");
      expect(text(alert(el))).toBe(t("table.reread_failed"));

      read.answer(billOnePaid);
      await flush(el);
      await documentChoice(el)!.updateComplete;

      expect(tableOrder(el).bills.map((bill) => bill.workingOrderId)).toEqual([
        "wo-9",
        "wo-4",
        "wo-5",
      ]);
      expect(alert(el)).toBeNull();
    });

    it("when the read after the last payment fails too, the alert stays", async () => {
      const read = heldRead();
      const { el } = await payBillOneAfter(readFailed, () => read.answered);

      read.fail(new TypeError("Failed to fetch"));
      await flush(el);

      expect(documentChoice(el)).not.toBeNull();
      expect(text(alert(el))).toBe(t("table.reread_failed"));
    });

    it("when the 15-second read overtakes the document choice's read and fails, the alert stays once the older read answers", async () => {
      const nativeTimeout = window.setTimeout.bind(window);
      const fifteenSeconds: (() => void)[] = [];
      const timeout = vi.spyOn(window, "setTimeout").mockImplementation(((
        handler: TimerHandler,
        delay?: number,
        ...args: unknown[]
      ) => {
        if (delay === 15_000 && typeof handler === "function")
          fifteenSeconds.push(handler as () => void);
        return nativeTimeout(handler, delay, ...args);
      }) as typeof window.setTimeout);
      try {
        const read = heldRead();
        const afterLast = vi
          .fn<() => Promise<PartyBill[]>>()
          .mockReturnValueOnce(read.answered)
          .mockImplementation(readFailed);
        const { el } = await payBillOneAfter(readFailed, afterLast);
        expect(afterLast).toHaveBeenCalledOnce();
        expect(text(alert(el))).toBe(t("table.reread_failed"));

        for (const fire of fifteenSeconds.splice(0)) fire();
        await flush(el);
        expect(afterLast).toHaveBeenCalledTimes(2);

        read.answer(billOnePaid);
        await flush(el);

        expect(documentChoice(el)).not.toBeNull();
        expect(text(alert(el))).toBe(t("table.reread_failed"));
      } finally {
        timeout.mockRestore();
      }
    });

    it("what a newer re-read says stays once the document choice's older read answers", async () => {
      const read = heldRead();
      const afterLast = vi
        .fn<() => Promise<PartyBill[]>>()
        .mockReturnValueOnce(read.answered)
        .mockImplementation(readFailed);
      const { el } = await payBillOneAfter(async () => threeBills, afterLast, {
        updateOrderLine: vi
          .fn()
          .mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } }),
      });
      expect(alert(el)).toBeNull();
      vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

      emit(tableOrder(el), "change-line", { lineNo: 1, lineName: "x", patch: {}, revision: 0 });
      await flush(el);
      expect(afterLast).toHaveBeenCalledTimes(2);
      expect(text(alert(el))).toBe(t("table.reread_failed"));

      read.answer(billOnePaid);
      await flush(el);

      expect(documentChoice(el)).not.toBeNull();
      expect(text(alert(el))).toBe(t("table.reread_failed"));
    });

    /** Bill 1 paid in three shares with its bills read still out, an earlier failure's alert showing
     * and a Change, sent before the last share, answered: its re-read is out on the floor. */
    async function newerRereadOnTheFloor() {
      const read = heldRead();
      const floor = heldRead<unknown>();
      const change = heldRead<unknown>();
      const afterSecond = vi.fn(() => {
        emit(tableOrder(document.querySelector<TillApp>("till-app")!), "change-line", {
          lineNo: 1,
          lineName: "x",
          patch: {},
          revision: 0,
        });
        return readFailed();
      });
      const afterLast = vi
        .fn<() => Promise<PartyBill[]>>()
        .mockReturnValueOnce(read.answered)
        .mockResolvedValue(billOnePaid);
      const { el } = await payBillOneAfter(afterSecond, afterLast, {
        updateOrderLine: vi.fn(() => change.answered),
      });
      expect(text(alert(el))).toBe(t("table.reread_failed"));
      vi.mocked(api.getTablesState).mockImplementation(() => floor.answered as Promise<never>);

      change.answer({ revision: 1, party: { id: "v1", revision: 4 } });
      await flush(el);
      expect(vi.mocked(api.getTablesState)).toHaveBeenCalled();
      expect(afterLast).toHaveBeenCalledOnce();
      return { el, read, floor };
    }

    it("the document choice's read answering while a newer re-read waits on the floor, with that re-read then fine, ends the alert", async () => {
      const { el, read, floor } = await newerRereadOnTheFloor();

      read.answer(billOnePaid);
      await flush(el);
      floor.answer([heldTable({ billCount: 3, outstanding: "50.00" })]);
      await flush(el);

      expect(documentChoice(el)).not.toBeNull();
      expect(alert(el)).toBeNull();
    });

    it("the document choice's read answering while a newer re-read waits on the floor, with that floor read then failing, says so", async () => {
      const { el, read, floor } = await newerRereadOnTheFloor();

      read.answer(billOnePaid);
      await flush(el);
      floor.fail(new TypeError("Failed to fetch"));
      await flush(el);

      expect(documentChoice(el)).not.toBeNull();
      expect(text(alert(el))).toBe(t("table.reread_failed"));
    });

    it("a refused Open drawer stays when the compact document choice's read succeeds", async () => {
      const read = heldRead();
      const recordSale = vi.fn().mockResolvedValue(simplified());
      const { el } = await mountApp(
        onPhone(
          {
            recordSale,
            getPartyBills: vi.fn(async () =>
              recordSale.mock.calls.length > 0 ? read.answered : threeBills,
            ),
            openDrawer: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
            getDeviceEquipment: vi.fn().mockResolvedValue(drawerEquipment),
          },
          { capabilities: [...phoneCapabilities, "open-cash-drawer"] },
        ),
      );
      const order = await openPhoneTable(el);
      emit(order, "pay-tab", { method: "cash", amount: "120.00" });
      await firstDrawn(el);

      await userEvent.click(inChoice(el, '[data-test="open-drawer"]')!);
      await flush(el);
      expect(text(receiptLine(el))).toBe(t("drawer.error"));

      read.answer(billOnePaid);
      await flush(el);

      expect(tableOrder(el).bills.map((bill) => bill.workingOrderId)).toEqual([
        "wo-9",
        "wo-4",
        "wo-5",
      ]);
      expect(text(receiptLine(el))).toBe(t("drawer.error"));
    });

    it("when the document choice's read answers after Back, what the read at Back said stays", async () => {
      const read = heldRead();
      const afterLast = vi
        .fn<() => Promise<PartyBill[]>>()
        .mockReturnValueOnce(read.answered)
        .mockResolvedValue(billOnePaid);
      const { el } = await payBillOneAfter(readFailed, afterLast);
      vi.mocked(api.getTablesState).mockRejectedValue(new TypeError("Failed to fetch"));

      documentsBack(el).click();
      await expect.poll(() => documentChoice(el)).toBeNull();
      await expect.poll(() => text(alert(el))).toBe(t("table.reread_failed"));

      read.answer(billOnePaid);
      await flush(el);

      expect(text(alert(el))).toBe(t("table.reread_failed"));
    });

    it("a re-read still out from before the last payment says nothing over the document choice", async () => {
      const earlier = heldRead();
      const { el } = await payBillOneAfter(
        () => earlier.answered,
        async () => billOnePaid,
      );
      await flush(el);
      expect(tableOrder(el).bills.map((bill) => bill.workingOrderId)).toEqual([
        "wo-9",
        "wo-4",
        "wo-5",
      ]);

      earlier.fail(new TypeError("Failed to fetch"));
      await flush(el);

      expect(documentChoice(el)).not.toBeNull();
      expect(alert(el)).toBeNull();
    });

    it("a re-read whose floor read is still out from before the last payment reads no more bills", async () => {
      const floorRead = heldRead<unknown>();
      const tables = [heldTable({ billCount: 3, outstanding: "170.00" })];
      const { el, getPartyBills } = await payBillOneAfter(
        async () => threeBills,
        async () => billOnePaid,
        {
          getTablesState: vi.fn(() =>
            vi.mocked(api.takeBillPayment).mock.calls.length === 2
              ? floorRead.answered
              : Promise.resolve(tables),
          ),
        },
      );
      await flush(el);
      const reads = getPartyBills.mock.calls.length;

      floorRead.answer(tables);
      await flush(el);

      expect(getPartyBills.mock.calls.length).toBe(reads);
      expect(tableOrder(el).bills.map((bill) => bill.workingOrderId)).toEqual([
        "wo-9",
        "wo-4",
        "wo-5",
      ]);
    });

    it("Done on a table of one bill keeps that bill, with no table still-to-pay", async () => {
      const { el } = await payBillOne([billOne]);
      await firstDrawn(el);

      expect(inChoice(el, '[data-test="finish-table"]')).toBeNull();

      vi.mocked(api.getTablesState).mockResolvedValue([
        heldTable({ billCount: 1, outstanding: "0.00" }),
      ]);
      documentsBack(el).click();
      await expect.poll(() => documentChoice(el)).toBeNull();

      expect(tableOrder(el).orderId).toBe("wo-4");
      // One bill: no table still-to-pay ("Back shows the next bill's Still to pay…" checks the refresh).
      expect(inOrder(tableOrder(el), "[data-party-outstanding]")).toBeNull();
    });

    it("with a draft save refused at Done, the table keeps its bill and says why", async () => {
      const { el } = await payBillOne(threeBills, () => new Promise<PartyBill[]>(() => {}));
      await firstDrawn(el);
      vi.mocked(api.saveDraft).mockRejectedValue(new TypeError("Failed to fetch"));
      tableOrder(el).draftStore!.appendLines([{ product: beer, quantity: "1" }]);

      documentsBack(el).click();
      await expect.poll(() => text(alert(el))).toContain(t("table.draft_save_failed"));
      expect(api.saveDraft).toHaveBeenCalled();
      expect(documentChoice(el)).toBeNull();
      expect(tableOrder(el).orderId).toBe("wo-4");
    });
  });
});

describe("till-app: a phone's first payment picks up the one free reader (default 18)", () => {
  /** No reader chosen, and `offered` the profile's only reader. */
  const firstUse = (offered: EquipmentItem = SECOND_READER): DeviceEquipment => ({
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("card_terminal", null, [offered]),
    ],
  });
  const holding = (reader: EquipmentItem): DeviceEquipment => ({
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("card_terminal", reader, [reader]),
    ],
  });
  const pickOf = (id: string): EquipmentChange => ({
    role: "card_terminal",
    selection: { id },
    via: "list",
    takeOver: false,
  });

  /** Each pick waits until its own `answer` (or `refuse`) is called. */
  function heldPicks() {
    const answers: Array<{ ok: () => void; fail: (error: unknown) => void }> = [];
    const setDeviceEquipment = vi.fn(
      (change: EquipmentChange) =>
        new Promise<DeviceEquipment>((resolve, reject) => {
          const id = typeof change.selection === "object" ? change.selection.id : "";
          const reader = [SECOND_READER, THIRD_READER].find((each) => each.id === id)!;
          answers.push({ ok: () => resolve(holding(reader)), fail: reject });
        }),
    );
    return { setDeviceEquipment, answers };
  }

  /** The open sheet: the bill's dialog, else the presented bill's. */
  const sheet = (el: TillApp) => dialog(el) ?? presented(el);
  const row = devicesOf;
  const expanded = (el: TillApp) => String(devicesOpen(el));
  async function readerField(el: TillApp): Promise<WtCombobox> {
    await sheet(el)!.updateComplete;
    await row(el).updateComplete;
    return row(el).shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="cardReaderId"]')!;
  }
  async function summary(el: TillApp): Promise<string> {
    await sheet(el)!.updateComplete;
    await row(el).updateComplete;
    const root = row(el).shadowRoot!;
    return (
      text(root.querySelector("[data-pay-equipment-summary]")) ||
      text(
        root
          .querySelector('wt-combobox[name="cardReaderId"]')
          ?.shadowRoot?.querySelector(".trigger") ?? null,
      )
    );
  }
  async function closeSheet(el: TillApp): Promise<void> {
    if (dialog(el) !== null) await closeBillPay(el);
    else await closePresentedPay(el);
    await flush(el);
  }

  async function firstUsePhone(
    overrides: Record<string, unknown> = {},
    theme?: "light" | "dark",
    tillOver: Record<string, unknown> = {},
  ) {
    api = stubApi(
      onPhone(
        { getDeviceEquipment: vi.fn().mockResolvedValue(firstUse()), ...overrides },
        tillOver,
      ),
    );
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
    const order = await openPhoneTable(el);
    return { el, order };
  }

  const placed = { getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]) };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ["bill", {}],
    ["presented", placed],
  ] as const)(
    "on the %s path, picks up the one free reader as the sheet opens and keeps the row closed naming it",
    async (_path, over) => {
      const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
      const { el, order } = await firstUsePhone({ ...over, setDeviceEquipment });
      expect(setDeviceEquipment).not.toHaveBeenCalled();

      await pressPaySheet(el, order);
      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
      await flush(el);

      expect(setDeviceEquipment.mock.calls[0]![0]).toEqual(pickOf(SECOND_READER.id));
      expect(expanded(el)).toBe("false");
      expect(await summary(el)).toContain("Lector 2");
    },
  );

  it.each([
    ["bill", {}],
    ["presented", placed],
  ] as const)(
    "on the %s path, a refused automatic pick opens the row with the reader empty and the refusal under it",
    async (_path, over) => {
      const { setDeviceEquipment, answers } = heldPicks();
      const { el, order } = await firstUsePhone({ ...over, setDeviceEquipment });
      await pressPaySheet(el, order);
      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
      await flush(el);
      expect(expanded(el)).toBe("false");

      answers[0]!.fail({ code: "device.equipment_held", status: 409 });
      await flush(el);

      expect(devicesOpen(el)).toBe(true);
      const reader = await readerField(el);
      expect(reader.value).toBe("");
      expect(reader.error).toBe(codeMessage("device.equipment_held"));
      expect(setDeviceEquipment).toHaveBeenCalledOnce();
    },
  );

  it("an automatic pick with no answer opens the device sheet and says it was not saved", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const { el, order } = await firstUsePhone({ setDeviceEquipment });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());

    answers[0]!.fail(new TypeError("Failed to fetch"));
    await flush(el);

    expect(devicesOpen(el)).toBe(true);
    const reader = await readerField(el);
    expect(reader.value).toBe("");
    expect(reader.error).toBe(t("pay_equipment.not_saved"));
  });

  it("closing and reopening the sheet while the pick is out sends no second pick", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const { el, order } = await firstUsePhone({ setDeviceEquipment });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());

    await closeSheet(el);
    await pressPaySheet(el, tableOrder(el));
    await flush(el);
    vi.mocked(api.getDeviceEquipment).mockResolvedValue(holding(SECOND_READER));
    answers[0]!.ok();
    await flush(el);
    await closeSheet(el);
    await pressPaySheet(el, tableOrder(el));
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(await summary(el)).toContain("Lector 2");
  });

  it("the 15-second equipment poll answering meanwhile sends no second pick", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { setDeviceEquipment, answers } = heldPicks();
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse());
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    const reads = getDeviceEquipment.mock.calls.length;

    await vi.advanceTimersByTimeAsync(15_000);
    await flush(el);
    expect(getDeviceEquipment.mock.calls.length).toBeGreaterThan(reads);
    answers[0]!.fail({ code: "reader.payment_in_progress", status: 409 });
    await flush(el);
    await vi.advanceTimersByTimeAsync(15_000);
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(devicesOpen(el)).toBe(true);
  });

  it("a tap arriving before the opening read answers takes the reader, and nothing is picked by itself", async () => {
    installNfc();
    const { setDeviceEquipment, answers } = heldPicks();
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse(THIRD_READER));
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    const opening: Array<(equipment: DeviceEquipment) => void> = [];
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => opening.push(resolve)),
    );
    await pressPaySheet(el, order);
    expect(opening).toHaveLength(1);

    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    opening[0]!(firstUse(THIRD_READER));
    await flush(el);
    answers[0]!.ok();
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(setDeviceEquipment.mock.calls[0]![0]).toMatchObject({ via: "scan" });
  });

  it("a tap refused before the opening read answers leaves the reader to the waiter", async () => {
    installNfc();
    const { setDeviceEquipment, answers } = heldPicks();
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse(THIRD_READER));
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    const opening: Array<(equipment: DeviceEquipment) => void> = [];
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => opening.push(resolve)),
    );
    await pressPaySheet(el, order);

    (await nfcReader()).read(`waitron-equipment:reader:${READER_ID}`);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    answers[0]!.fail({ code: "device.equipment_held", status: 409 });
    await flush(el);
    for (const answer of opening) answer(firstUse(THIRD_READER));
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
    expect(devicesOpen(el)).toBe(true);
  });

  it("an opening read answering while a cash payment is out picks up no reader", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse());
    const takeBillPayment = vi.fn(() => new Promise<never>(() => {}));
    const previewBillPayment = vi.fn(async (_id: string, ask: BillPaymentAsk) =>
      ask.method === "cash" ? cash("120.00", "0.00") : wholeCard,
    );
    const { el, order } = await firstUsePhone({
      setDeviceEquipment,
      getDeviceEquipment,
      takeBillPayment,
      previewBillPayment,
    });
    const opening: Array<(equipment: DeviceEquipment) => void> = [];
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => opening.push(resolve)),
    );
    await pressPaySheet(el, order);
    expect(opening).toHaveLength(1);

    await takeCash(el, { tendered: "120" });
    expect(takeBillPayment).toHaveBeenCalledOnce();
    opening[0]!(firstUse());
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
  });

  it("a phone that held Lector 2 earlier in the page and lost it picks nothing by itself", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(THIRD_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    getDeviceEquipment.mockResolvedValue(firstUse(THIRD_READER));

    await pressPaySheet(el, order);
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
    expect(devicesOpen(el)).toBe(true);
    expect((await readerField(el)).value).toBe("");
  });

  it("a reader the waiter picked earlier in the page counts as having had one", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(THIRD_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue({
      roles: [
        roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
        roleOf("card_terminal", null, [SECOND_READER, THIRD_READER]),
      ],
    });
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    await pressPaySheet(el, order);
    expect(devicesOpen(el)).toBe(true);
    const combobox = await readerField(el);
    await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combobox.updateComplete;
    const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
      (each) => each.textContent!.trim().startsWith("Lector 3"),
    )!;
    await userEvent.click(option);
    await flush(el);
    expect(setDeviceEquipment).toHaveBeenCalledOnce();

    getDeviceEquipment.mockResolvedValue(firstUse(SECOND_READER));
    await closeSheet(el);
    await pressPaySheet(el, tableOrder(el));
    await flush(el);

    expect(setDeviceEquipment).toHaveBeenCalledOnce();
  });

  it("a practice phone picks up no real reader", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    api = stubApi(
      onPhone(
        { getDeviceEquipment: vi.fn().mockResolvedValue(firstUse()), setDeviceEquipment },
        {
          cardProvider: "simulator",
          activeReaders: [],
        },
      ),
    );
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
    await pressPaySheet(el, await openPhoneTable(el));
    await flush(el);

    expect(dialog(el)!.fixedReader).not.toBeNull();
    expect(setDeviceEquipment).not.toHaveBeenCalled();
  });

  it("a reader another phone holds is never picked up by itself", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const held = {
      ...SECOND_READER,
      heldBy: { deviceId: "d2", deviceName: "Móvil 2", personName: null },
    };
    const { el, order } = await firstUsePhone({
      setDeviceEquipment,
      getDeviceEquipment: vi.fn().mockResolvedValue(firstUse(held)),
    });

    await pressPaySheet(el, order);
    await flush(el);

    expect(setDeviceEquipment).not.toHaveBeenCalled();
    expect(devicesOpen(el)).toBe(true);
  });

  it("an opening read that never answers is cut off, and the device sheet opens with nothing picked", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse());
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    getDeviceEquipment.mockImplementation(
      (options?: { signal?: AbortSignal }) =>
        new Promise<DeviceEquipment>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      inOrder(order, "[data-pay-sheet]")!.click();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      await skipGuestBill(el, async (app) => {
        await vi.advanceTimersByTimeAsync(0);
        await app.updateComplete;
      });
      await sheet(el)!.updateComplete;
      expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
      expect(expanded(el)).toBe("false");

      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS);
      await el.updateComplete;
      await sheet(el)!.updateComplete;
      await row(el).updateComplete;
      expect(devicesOpen(el)).toBe(true);
      expect(setDeviceEquipment).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("an automatic pick refused while a reopened sheet's opening read is out keeps the device sheet closed until that read answers", async () => {
    const { setDeviceEquipment, answers } = heldPicks();
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse());
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    const reads: Array<(equipment: DeviceEquipment) => void> = [];
    getDeviceEquipment.mockImplementation(
      () => new Promise<DeviceEquipment>((resolve) => reads.push(resolve)),
    );
    await closeSheet(el);
    await pressPaySheet(el, tableOrder(el));
    expect(reads).toHaveLength(1);

    answers[0]!.fail({ code: "device.equipment_held", status: 409 });
    await flush(el);
    expect(expanded(el)).toBe("false");

    const held = {
      ...SECOND_READER,
      heldBy: { deviceId: "d2", deviceName: "Móvil 2", personName: null },
    };
    for (const read of reads) read(firstUse(held));
    await flush(el);
    await row(el).updateComplete;
    expect(devicesOpen(el)).toBe(true);
    expect(setDeviceEquipment).toHaveBeenCalledOnce();
  });

  it("an earlier opening's read failing after the sheet reopened leaves the device sheet to the newer opening", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse());
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    const reads: Array<{ ok: (equipment: DeviceEquipment) => void; fail: (e: unknown) => void }> =
      [];
    getDeviceEquipment.mockImplementation(
      () =>
        new Promise<DeviceEquipment>((resolve, reject) =>
          reads.push({ ok: resolve, fail: reject }),
        ),
    );
    await pressPaySheet(el, order);
    await closeSheet(el);
    await pressPaySheet(el, tableOrder(el));
    expect(reads).toHaveLength(2);

    reads[0]!.fail(new TypeError("Failed to fetch"));
    await flush(el);
    expect(expanded(el)).toBe("false");
    expect(setDeviceEquipment).not.toHaveBeenCalled();

    reads[1]!.ok(firstUse());
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);
    expect(expanded(el)).toBe("false");
    expect(await summary(el)).toContain("Lector 2");
  });

  it("when the equipment held offers no reader but the opening read finds one, the pick is sent and the device sheet stays open", async () => {
    const setDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    const getDeviceEquipment = vi.fn().mockResolvedValue({
      roles: [roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]), roleOf("card_terminal", null, [])],
    });
    const { el, order } = await firstUsePhone({ setDeviceEquipment, getDeviceEquipment });
    getDeviceEquipment.mockResolvedValue(firstUse());

    await pressPaySheet(el, order);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
    await flush(el);

    expect(setDeviceEquipment.mock.calls[0]![0]).toEqual(pickOf(SECOND_READER.id));
    expect(devicesOpen(el)).toBe(true);
    expect((await readerField(el)).value).toBe(SECOND_READER.id);
  });

  const lookBackgrounds = new Map<string, string>();
  it.each([
    ["picked", "light", 390],
    ["picked", "dark", 390],
    ["refused", "light", 390],
    ["refused", "dark", 390],
    ["picked", "light", 1280],
    ["picked", "dark", 1280],
  ] as const)("looks right %s, %s at %i px", async (state, theme, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const setDeviceEquipment =
        state === "picked"
          ? vi.fn().mockResolvedValue(holding(SECOND_READER))
          : vi.fn().mockRejectedValue({ code: "device.equipment_held", status: 409 });
      // A person with no language of their own signs in to the venue's (`resolveActiveLocale`).
      const { el, order } = await firstUsePhone({ setDeviceEquipment }, theme, {
        locale: "es-ES",
      });
      await pressPaySheet(el, order);
      await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
      await flush(el);
      await row(el)?.updateComplete;
      expect(expanded(el)).toBe(String(state === "refused"));
      expect(currentLocale()).toBe("es-ES");
      const panel = dialog(el)!
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      lookBackgrounds.set(`${state}-${theme}-${width}`, background);
      if (theme === "dark")
        expect(background).not.toBe(lookBackgrounds.get(`${state}-light-${width}`));
      const shot = `__screenshots__/look/a796-first-use-${state}-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-first-use-${state}-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const rowBox = row(el).getBoundingClientRect();
      await commands.writeFile(
        `src/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          rowInside: rowBox.left >= box.left && rowBox.right <= box.right,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });
});

describe("till-app: why the sheet's reader has gone (default 19)", () => {
  const withReader = (reader: RoleEquipment): DeviceEquipment => ({
    roles: [roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]), reader],
  });
  const holding = (reader: EquipmentItem) =>
    withReader(roleOf("card_terminal", reader, [reader, THIRD_READER]));
  const takenByMarc = withReader(
    roleOf("card_terminal", null, [{ ...SECOND_READER, heldBy: MARC }, THIRD_READER]),
  );
  const OFF = { ...SECOND_READER, available: false };
  const switchedOff = withReader(roleOf("card_terminal", OFF, [OFF, THIRD_READER]));
  const unpaired = withReader({
    ...roleOf("card_terminal", OFF, [OFF, THIRD_READER]),
    resolved: null,
  });
  const dropped = withReader(roleOf("card_terminal", null, [THIRD_READER]));

  const sheet = (el: TillApp) => dialog(el) ?? presented(el);
  const row = devicesOf;
  async function reason(el: TillApp): Promise<{ line: string; hint: string | null } | null> {
    await sheet(el)!.updateComplete;
    await row(el)?.updateComplete;
    const box = row(el)?.shadowRoot!.querySelector("[data-pay-reader-reason]");
    if (box == null) return null;
    const hint = box.querySelector("[data-pay-reader-hint]");
    return {
      line: text(box.querySelector("[data-pay-reader-line]")),
      hint: hint === null ? null : text(hint),
    };
  }
  async function closeSheet(el: TillApp): Promise<void> {
    if (dialog(el) !== null) await closeBillPay(el);
    else await closePresentedPay(el);
    await flush(el);
  }
  const placed = { getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]) };

  /** A phone that held Lector 2 when the table opened; the sheet's opening read answers `then`. */
  async function lostPhone(
    then: DeviceEquipment,
    overrides: Record<string, unknown> = {},
    theme?: "light" | "dark",
    tillOver: Record<string, unknown> = {},
  ) {
    const getDeviceEquipment = vi.fn().mockResolvedValue(holding(SECOND_READER));
    api = stubApi(onPhone({ getDeviceEquipment, ...overrides }, tillOver));
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
    const order = await openPhoneTable(el);
    getDeviceEquipment.mockResolvedValue(then);
    await pressPaySheet(el, order);
    await flush(el);
    return { el, order, getDeviceEquipment };
  }

  const takenLine = () =>
    t("equipment.taken_person")
      .replace("{item}", "Lector 2")
      .replace("{device}", "Móvil 2")
      .replace("{person}", "Marc");

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ["bill", {}],
    ["presented", placed],
  ] as const)(
    "on the %s path, a reader another phone took opens the row saying who took it, and to choose the one in hand",
    async (_path, over) => {
      const { el } = await lostPhone(takenByMarc, over);

      expect(devicesOpen(el)).toBe(true);
      expect(await reason(el)).toEqual({
        line: takenLine(),
        hint: t("pay_equipment.choose_reader_in_use"),
      });
    },
  );

  it.each([
    ["switched off", switchedOff],
    ["unpaired", unpaired],
  ] as const)("a %s reader says it is switched off", async (_how, then) => {
    const { el } = await lostPhone(then);

    expect(devicesOpen(el)).toBe(true);
    expect(await reason(el)).toEqual({
      line: t("equipment.switched_off").replace("{item}", "Lector 2"),
      hint: null,
    });
  });

  it("a switched-off reader says so on a freshly mounted page too", async () => {
    const { el } = await lostPhone(switchedOff, {
      getDeviceEquipment: vi.fn().mockResolvedValue(switchedOff),
    });

    expect(await reason(el)).toEqual({
      line: t("equipment.switched_off").replace("{item}", "Lector 2"),
      hint: null,
    });
  });

  it.each([
    ["bill", {}],
    ["presented", placed],
  ] as const)(
    "on the %s path, a reader taken off the list says it is no longer available",
    async (_path, over) => {
      const { el } = await lostPhone(dropped, over);

      expect(devicesOpen(el)).toBe(true);
      expect(await reason(el)).toEqual({
        line: t("pay_equipment.reader_gone").replace("{item}", "Lector 2"),
        hint: null,
      });
    },
  );

  it("a reader the server has forgotten, on a freshly mounted page, gets no line", async () => {
    const { el } = await lostPhone(takenByMarc, {
      getDeviceEquipment: vi.fn().mockResolvedValue(takenByMarc),
    });

    expect(devicesOpen(el)).toBe(true);
    expect(await reason(el)).toBeNull();
  });

  it("a practice phone gets no missing-reader line", async () => {
    const { el } = await lostPhone(takenByMarc, {}, undefined, {
      cardProvider: "simulator",
      activeReaders: [],
    });

    expect(await reason(el)).toBeNull();
  });

  it("the line goes once the phone has a ready reader again, and stays gone when it loses that one without being told why", async () => {
    const { el, order, getDeviceEquipment } = await lostPhone(takenByMarc);
    expect(await reason(el)).not.toBeNull();

    await closeSheet(el);
    getDeviceEquipment.mockResolvedValue(holding(THIRD_READER));
    await pressPaySheet(el, order);
    await flush(el);
    expect(await reason(el)).toBeNull();

    await closeSheet(el);
    getDeviceEquipment.mockResolvedValue(withReader(roleOf("card_terminal", null, [THIRD_READER])));
    await pressPaySheet(el, order);
    await flush(el);
    expect(devicesOpen(el)).toBe(true);
    expect(await reason(el)).toBeNull();
  });

  it("the line stays when the sheet opens again on a read that says the same", async () => {
    const { el, order } = await lostPhone(takenByMarc);
    await closeSheet(el);
    await pressPaySheet(el, order);
    await flush(el);

    expect(await reason(el)).toEqual({
      line: takenLine(),
      hint: t("pay_equipment.choose_reader_in_use"),
    });
  });

  it("picking Lector 2 again from the list after the takeover asks today's question", async () => {
    const { el } = await lostPhone(takenByMarc);
    const combobox = row(el).shadowRoot!.querySelector<WtCombobox>(
      'wt-combobox[name="cardReaderId"]',
    )!;
    await userEvent.click(combobox.shadowRoot!.querySelector<HTMLElement>(".trigger")!);
    await combobox.updateComplete;
    const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find(
      (each) => each.textContent!.trim().startsWith("Lector 2"),
    )!;
    await userEvent.click(option);
    await flush(el);
    await row(el).updateComplete;

    expect(text(row(el).shadowRoot!.querySelector("[data-equipment-confirm] p"))).toBe(
      t("equipment.take_question_person")
        .replace("{item}", "Lector 2")
        .replace("{device}", "Móvil 2")
        .replace("{person}", "Marc"),
    );
  });

  const lookBackgrounds = new Map<string, string>();
  it.each([
    ["light", 390],
    ["dark", 390],
    ["light", 1280],
    ["dark", 1280],
  ] as const)("looks right taken, %s at %i px", async (theme, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      // A person with no language of their own signs in to the venue's (`resolveActiveLocale`).
      const { el } = await lostPhone(takenByMarc, {}, theme, { locale: "es-ES" });
      await row(el).updateComplete;
      expect(currentLocale()).toBe("es-ES");
      expect(devicesOpen(el)).toBe(true);
      expect(await reason(el)).toEqual({
        line: takenLine(),
        hint: t("pay_equipment.choose_reader_in_use"),
      });
      const panel = dialog(el)!
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      lookBackgrounds.set(`${theme}-${width}`, background);
      if (theme === "dark") expect(background).not.toBe(lookBackgrounds.get(`light-${width}`));
      const shot = `__screenshots__/look/a796-reader-taken-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-reader-taken-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const reasonBox = row(el)
        .shadowRoot!.querySelector("[data-pay-reader-reason]")!
        .getBoundingClientRect();
      await commands.writeFile(
        `src/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          reasonInside: reasonBox.left >= box.left && reasonBox.right <= box.right,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });
});

describe("till-app: a reader refused at Take payment, and a printer that has gone (default 19)", () => {
  const TERRACE_PRINTER = equipmentItem("p2", "Terraza");
  const UNAVAILABLE_BAR_PRINTER = { ...BAR_PRINTER, available: false };

  const holding = (
    receipt: RoleEquipment = roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
  ): DeviceEquipment => ({
    roles: [receipt, roleOf("card_terminal", SECOND_READER, [SECOND_READER, THIRD_READER])],
  });
  const takenByMarc: DeviceEquipment = {
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("card_terminal", null, [{ ...SECOND_READER, heldBy: MARC }, THIRD_READER]),
    ],
  };
  const notHeld = () => ({ code: "reader.not_held", status: 409 });

  const sheet = (el: TillApp) => dialog(el) ?? presented(el);
  const row = devicesOf;
  async function settled(el: TillApp): Promise<TillDeviceSheet> {
    await flush(el);
    await sheet(el)!.updateComplete;
    await row(el)?.updateComplete;
    return row(el);
  }
  const field = (el: TillApp, name: string) =>
    row(el).shadowRoot!.querySelector<WtCombobox>(`wt-combobox[name="${name}"]`)!;
  const printerWarning = (el: TillApp) =>
    row(el).shadowRoot!.querySelector("[data-pay-printer-warning]")?.textContent!.trim();
  const bottom = (el: TillApp) =>
    sheet(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error;
  const shownText = (root: ParentNode): string =>
    [...root.querySelectorAll("*")]
      .map((node) => (node.shadowRoot === null ? "" : shownText(node.shadowRoot)))
      .join(" ") + ` ${root.textContent ?? ""}`;

  /** How many times each of the stub API's requests has been called. */
  const apiCalls = (): Record<string, number> =>
    Object.fromEntries(
      Object.entries(api).map(([name, request]) => {
        expect(vi.isMockFunction(request), name).toBe(true);
        return [name, vi.mocked(request as () => unknown).mock.calls.length];
      }),
    );
  const apiCallsSince = (before: Record<string, number>): Record<string, number> =>
    Object.fromEntries(
      Object.entries(apiCalls())
        .map(([name, count]) => [name, count - (before[name] ?? 0)] as const)
        .filter(([, count]) => count > 0),
    );

  async function billReadyToCharge(overrides: Record<string, unknown> = {}) {
    const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
    const { el } = await mountApp(onPhone({ getDeviceEquipment, ...overrides }));
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    const charge = await readyBillCharge(el);
    return { el, order, getDeviceEquipment, charge };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("a card refused reader.not_held on its first send", () => {
    it("on the bill path, says so under the reader field, reads the equipment once, and opens the device sheet with the reader empty", async () => {
      const { el, getDeviceEquipment } = await billReadyToCharge({
        takeBillPayment: vi.fn().mockRejectedValue(notHeld()),
      });
      getDeviceEquipment.mockResolvedValue(takenByMarc);
      const readsBefore = getDeviceEquipment.mock.calls.length;
      const before = apiCalls();

      await takeBillPaymentFromDialog(el);
      await settled(el);

      expect(sent()).toHaveLength(1);
      expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
      // The bill's own re-reads after a refusal, the refused send, and the one equipment read.
      expect(apiCallsSince(before)).toEqual({
        getTablesState: 1,
        getPartyBills: 1,
        getTabLines: 1,
        listGroups: 1,
        getBillBalance: 1,
        previewBillPayment: 1,
        takeBillPayment: 1,
        getDeviceEquipment: 1,
      });
      expect(getDeviceEquipment.mock.calls.at(-1)).toEqual([{ signal: expect.any(AbortSignal) }]);
      expect(devicesOpen(el)).toBe(true);
      expect(field(el, "cardReaderId").value).toBe("");
      expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
      expect(bottom(el)).toBe("");
      expect(shownText(dialog(el)!.shadowRoot!).split(t("bill_pay.reader_not_held"))).toHaveLength(
        2,
      );
    });

    it.each([
      ["phone", true],
      ["wide till", false],
    ] as const)(
      "on the presented path on a %s, opens the device sheet with the reader refusal",
      async (_width, smallScreen) => {
        const viewport = { width: innerWidth, height: innerHeight };
        onTestFinished(() => page.viewport(viewport.width, viewport.height));
        await page.viewport(smallScreen ? 390 : 1280, 900);
        const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
        const pay = vi.fn().mockRejectedValue(notHeld());
        const { el } = await mountApp(
          onPhone({
            smallScreen,
            getDeviceEquipment,
            pay,
            getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
          }),
        );
        const order = await openPhoneTable(el);
        if (!smallScreen) await expect.poll(() => order.wide).toBe(true);
        await pressPaySheet(el, order);
        await presented(el)!.updateComplete;
        getDeviceEquipment.mockResolvedValue(takenByMarc);
        const readsBefore = getDeviceEquipment.mock.calls.length;

        presented(el)!.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
        await settled(el);

        expect(pay).toHaveBeenCalledOnce();
        expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
        expect(getDeviceEquipment.mock.calls.at(-1)).toEqual([{ signal: expect.any(AbortSignal) }]);
        expect(inPresented(el, "till-device-sheet")).not.toBeNull();
        expect(devicesOpen(el)).toBe(true);
        expect(field(el, "cardReaderId").value).toBe("");
        expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
        expect(bottom(el)).toBe("");
        expect(
          shownText(presented(el)!.shadowRoot!).split(t("bill_pay.reader_not_held")),
        ).toHaveLength(2);
      },
    );

    const rereads = [
      ["fails with no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
      ["still shows the phone holding the reader", () => Promise.resolve(holding())],
    ] as const;

    it.each(rereads)(
      "on the bill path, the device sheet opens with the refusal under the reader field when the re-read %s",
      async (_name, reread) => {
        const { el, getDeviceEquipment } = await billReadyToCharge({
          takeBillPayment: vi.fn().mockRejectedValue(notHeld()),
        });
        expect(devicesOpen(el)).toBe(false);
        getDeviceEquipment.mockImplementation(reread);

        await takeBillPaymentFromDialog(el);
        await settled(el);

        expect(devicesOpen(el)).toBe(true);
        expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
      },
    );

    it.each(rereads)(
      "on the presented path, the row opens with the refusal under the reader field when the re-read %s",
      async (_name, reread) => {
        const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
        const { el } = await mountApp(
          onPhone({
            getDeviceEquipment,
            pay: vi.fn().mockRejectedValue(notHeld()),
            getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
          }),
        );
        const order = await openPhoneTable(el);
        await pressPaySheet(el, order);
        await settled(el);
        expect(devicesOpen(el)).toBe(false);
        getDeviceEquipment.mockImplementation(reread);

        presented(el)!.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
        await settled(el);

        expect(devicesOpen(el)).toBe(true);
        expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
      },
    );

    it("a re-read that never answers is cut off at the request limit", async () => {
      const { getDeviceEquipment, charge } = await billReadyToCharge({
        takeBillPayment: vi.fn().mockRejectedValue(notHeld()),
      });
      const signals: AbortSignal[] = [];
      getDeviceEquipment.mockImplementation(
        (options?: { signal?: AbortSignal }) =>
          new Promise<DeviceEquipment>((_resolve, reject) => {
            if (options?.signal !== undefined) signals.push(options.signal);
            options?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      );
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      charge.shadowRoot!.querySelector("button")!.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(signals).toHaveLength(1);
      expect(signals[0]!.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS);
      expect(signals[0]!.aborted).toBe(true);
    });
  });

  const lookBackgrounds = new Map<string, string>();
  it.each([
    ["reader-refused", "light", 390],
    ["reader-refused", "dark", 390],
    ["reader-refused", "light", 1280],
    ["reader-refused", "dark", 1280],
    ["printer-off", "light", 390],
    ["printer-off", "dark", 390],
    ["printer-off", "light", 1280],
    ["printer-off", "dark", 1280],
  ] as const)("looks right, %s, %s at %i px", async (state, theme, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const refused = state === "reader-refused";
      const getDeviceEquipment = vi
        .fn()
        .mockResolvedValue(
          refused
            ? holding()
            : holding(
                roleOf("receipt", UNAVAILABLE_BAR_PRINTER, [
                  UNAVAILABLE_BAR_PRINTER,
                  TERRACE_PRINTER,
                ]),
              ),
        );
      api = stubApi(
        onPhone(
          { getDeviceEquipment, takeBillPayment: vi.fn().mockRejectedValue(notHeld()) },
          // A person with no language of their own signs in to the venue's (`resolveActiveLocale`).
          { locale: "es-ES" },
        ),
      );
      const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await choosePayMethod(el, "card");
      if (refused) {
        await readyBillCharge(el);
        getDeviceEquipment.mockResolvedValue(takenByMarc);
        await takeBillPaymentFromDialog(el);
      }
      await settled(el);
      expect(currentLocale()).toBe("es-ES");
      expect(devicesOpen(el)).toBe(refused);
      if (refused) expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
      else
        expect(printerWarning(el)).toBe(
          t("pay_equipment.printer_switched_off").replace("{item}", "Barra"),
        );
      const panel = dialog(el)!
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      lookBackgrounds.set(`${state}-${theme}-${width}`, background);
      if (theme === "dark")
        expect(background).not.toBe(lookBackgrounds.get(`${state}-light-${width}`));
      const shot = `__screenshots__/look/a796-${state}-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-${state}-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const rowBox = row(el).getBoundingClientRect();
      await commands.writeFile(
        `src/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          rowInside: rowBox.left >= box.left && rowBox.right <= box.right,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("a retry after a network failure refused reader.not_held says the server could not check it, never that nothing was charged (review 2's C1)", async () => {
    const answers: ((error: unknown) => void)[] = [];
    const takeBillPayment = vi.fn(
      () => new Promise<BillPaymentResult>((_resolve, reject) => answers.push(reject)),
    );
    const { el, getDeviceEquipment } = await billReadyToCharge({
      ...readerReplies(takeBillPayment),
    });
    getDeviceEquipment.mockResolvedValue(takenByMarc);
    const readsBefore = getDeviceEquipment.mock.calls.length;
    await takeBillPaymentFromDialog(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      answers[0]!(new TypeError("Failed to fetch"));
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    expect(answers).toHaveLength(2);
    answers[1]!(notHeld());
    await settled(el);

    expect(bottom(el)).toBe(t("bill_pay.not_checked"));
    expect(shownText(dialog(el)!.shadowRoot!)).not.toContain(t("bill_pay.reader_not_held"));
    expect(row(el) === null ? "" : (field(el, "cardReaderId")?.error ?? "")).toBe("");
    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore);
  });

  /** The sentence of `bill_pay.reader_not_held` that says nothing was charged. */
  const notCharged = () => t("bill_pay.reader_not_held").split(". ").at(-1)!;

  /** The presented sheet's Take, pressed and settled. */
  async function pressTake(el: TillApp): Promise<TillDeviceSheet> {
    presented(el)!.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    return settled(el);
  }

  /** A press refused `reader.not_held` on a bill with an earlier card of unknown outcome: the
   * reader field says so, the red line is `line`, the row is open, one equipment read is sent, and
   * nothing anywhere says no card was charged. */
  async function expectUnknownRefusal(
    el: TillApp,
    getDeviceEquipment: Mock,
    act: () => Promise<TillDeviceSheet>,
    reread: DeviceEquipment = takenByMarc,
    line = "",
  ): Promise<void> {
    getDeviceEquipment.mockResolvedValue(reread);
    const readsBefore = getDeviceEquipment.mock.calls.length;
    await act();
    expect(devicesOpen(el)).toBe(true);
    expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held_unknown"));
    expect(bottom(el)).toBe(line);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(readsBefore + 1);
    expect(codeMessage("reader.not_held")).toContain(notCharged());
    expect(shownText(sheet(el)!.shadowRoot!)).not.toContain(notCharged());
  }

  it.each([
    [
      "a send with no answer",
      (pay: Mock) =>
        pay.mockImplementationOnce(
          async (_req, options?: { onSubmission?: (id: string) => void }) => {
            options?.onSubmission?.("sub-1");
            throw new TypeError("Failed to fetch");
          },
        ),
      () => t("sale.unconfirmed"),
      "deferred_close.payment_unconfirmed",
    ],
    [
      "a reader that did not answer",
      (pay: Mock) => pay.mockResolvedValueOnce({ outcome: "timeout" }),
      () => `${t("card.no_answer")}. ${t("card.pending_check")}`,
      // Sent under no submission id, so Pay still offers every way.
      null,
    ],
  ] as const)(
    "on the presented path, every press after %s refused reader.not_held asks for the reader and says the earlier card got no answer, never that nothing was charged",
    async (_name, first, shownFirst, after) => {
      const line = after === null ? "" : t(after);
      const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
      const pay = vi.fn();
      first(pay);
      pay.mockRejectedValue(notHeld());
      const { el } = await mountApp(
        onPhone({
          getDeviceEquipment,
          pay,
          getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
        }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await settled(el);
      await pressTake(el);
      expect(bottom(el)).toBe(shownFirst());

      // The re-reads still show the phone holding the reader, so the waiter can press again.
      await expectUnknownRefusal(el, getDeviceEquipment, () => pressTake(el), holding(), line);
      // The waiter closes the row; the next refusal opens it again and reads the equipment again.
      row(el).hide();
      await expect.poll(() => devicesOpen(el)).toBe(false);
      await expectUnknownRefusal(el, getDeviceEquipment, () => pressTake(el), holding(), line);
      expect(pay).toHaveBeenCalledTimes(3);
    },
  );

  const unknownBackgrounds = new Map<string, string>();
  it.each(["light", "dark"] as const)(
    "looks right, the presented sheet's refusal after a card that got no answer, %s at 390 px",
    async (theme) => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(390, 900);
      try {
        expect(window.innerWidth).toBe(390);
        const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
        const pay = vi.fn().mockResolvedValueOnce({ outcome: "timeout" });
        pay.mockRejectedValue(notHeld());
        api = stubApi(
          onPhone(
            {
              getDeviceEquipment,
              pay,
              getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
            },
            { locale: "es-ES" },
          ),
        );
        const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true }, theme);
        const order = await openPhoneTable(el);
        await pressPaySheet(el, order);
        await settled(el);
        await pressTake(el);
        getDeviceEquipment.mockResolvedValue(takenByMarc);
        await pressTake(el);
        expect(currentLocale()).toBe("es-ES");
        expect(devicesOpen(el)).toBe(true);
        expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held_unknown"));
        const panel = presented(el)!
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector<HTMLElement>("dialog")!;
        const background = getComputedStyle(panel).backgroundColor;
        unknownBackgrounds.set(theme, background);
        if (theme === "dark") expect(background).not.toBe(unknownBackgrounds.get("light"));
        const shot = `__screenshots__/look/a796-reader-refused-unknown-${theme}-390`;
        await page.screenshot({
          element: panel,
          path: `__screenshots__/look/a796-reader-refused-unknown-${theme}-390.png`,
        });
        const box = panel.getBoundingClientRect();
        const rowBox = row(el).getBoundingClientRect();
        await commands.writeFile(
          `src/${shot}.json`,
          JSON.stringify({
            innerWidth: window.innerWidth,
            panelWidth: box.width,
            rowInside: rowBox.left >= box.left && rowBox.right <= box.right,
            background,
          }),
        );
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );

  it("on the presented path, a send that got no answer after the order was left still marks the bill", async () => {
    const answers: ((error: unknown) => void)[] = [];
    const pay = vi
      .fn()
      .mockImplementationOnce(
        (_req, options?: { onSubmission?: (id: string) => void }) =>
          new Promise((_resolve, reject) => {
            options?.onSubmission?.("sub-1");
            answers.push(reject);
          }),
      )
      .mockRejectedValue(notHeld());
    const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
    const { el } = await mountApp(
      onPhone({
        getDeviceEquipment,
        pay,
        getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed" })]),
      }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await settled(el);
    presented(el)!.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
    await flush(el);
    expect(answers).toHaveLength(1);
    const app = el as unknown as { activeTabId?: string };
    const billId = app.activeTabId;
    app.activeTabId = "elsewhere";
    answers[0]!(new TypeError("Failed to fetch"));
    await flush(el);
    app.activeTabId = billId;
    await flush(el);
    if (presented(el) === null) await pressPaySheet(el, order);
    await settled(el);

    await expectUnknownRefusal(
      el,
      getDeviceEquipment,
      () => pressTake(el),
      takenByMarc,
      t("deferred_close.payment_unconfirmed"),
    );
    expect(pay).toHaveBeenCalledTimes(2);
  });

  /** A card request and two checks that get no answer, leaving the dialog locked on Check again. */
  async function billUnanswered(overrides: Record<string, unknown> = {}) {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValue(notHeld());
    const opened = await billReadyToCharge({
      ...readerReplies(takeBillPayment),
      ...overrides,
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      opened.charge.shadowRoot!.querySelector("button")!.click();
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS * 3);
    } finally {
      vi.useRealTimers();
    }
    await settled(opened.el);
    expectReaderChecks(api, 2);
    expect(bottom(opened.el)).toBe(t("bill_pay.unconfirmed"));
    return { ...opened, takeBillPayment };
  }

  /** Check again, refused `reader.not_held`: the send may have been recorded, so `not_checked`. */
  async function checkAgainRefused(el: TillApp): Promise<void> {
    await press(el, "[data-pay-confirm]");
    await settled(el);
    expectReaderChecks(api, 3);
    expect(bottom(el)).toBe(t("bill_pay.not_checked"));
  }

  it("on the presented path, Pay after a bill payment on that bill got no answer opens that payment locked on Check again, and charges nothing", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const pay = vi.fn().mockRejectedValue(notHeld());
    const { el, order } = await billUnanswered({ getPartyBills, pay });
    getPartyBills.mockResolvedValue([billOf({ status: "placed" })]);
    await closeBillPay(el);
    order.dispatchEvent(
      new CustomEvent("pay-presented", {
        detail: { workingOrderId: billOf().workingOrderId },
        bubbles: true,
        composed: true,
      }),
    );
    await settled(el);

    expect(presented(el)).toBeNull();
    expect(dialog(el)!.confirmationLocked).toBe(true);
    expect(text(inDialog(el, "[data-pay-confirm]"))).toBe(t("bill_pay.recheck"));
    expect(pay).not.toHaveBeenCalled();
  });

  it("on the presented path, a press refused reader.not_held after a bill payment on that bill got no answer, after its Check again was refused reader.not_held, never says nothing was charged", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const pay = vi.fn().mockRejectedValue(notHeld());
    const { el, order, getDeviceEquipment } = await billUnanswered({ getPartyBills, pay });
    await checkAgainRefused(el);
    getPartyBills.mockResolvedValue([billOf({ status: "placed" })]);
    await closeBillPay(el);
    order.dispatchEvent(
      new CustomEvent("pay-presented", {
        detail: { workingOrderId: billOf().workingOrderId },
        bubbles: true,
        composed: true,
      }),
    );
    await settled(el);

    await expectUnknownRefusal(el, getDeviceEquipment, () => pressTake(el));
    expect(pay).toHaveBeenCalledOnce();
  });

  it("on the bill path, a fresh Charge refused reader.not_held after an unanswered card on the bill never says nothing was charged", async () => {
    const { el, getDeviceEquipment } = await billUnanswered();
    await checkAgainRefused(el);
    await readyBillCharge(el);

    await expectUnknownRefusal(el, getDeviceEquipment, async () => {
      await takeBillPaymentFromDialog(el);
      return settled(el);
    });
    expect(sent()).toHaveLength(2);
    expect(sent()[1]!.submissionId).not.toBe(sent()[0]!.submissionId);
  });

  it("on the bill path, a fresh Charge refused reader.not_held after an automatic retry answered not_checked never says nothing was charged", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValue(notHeld());
    const { el, getDeviceEquipment, charge } = await billReadyToCharge({
      ...readerReplies(takeBillPayment),
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      charge.shadowRoot!.querySelector("button")!.click();
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    await settled(el);
    expectReaderChecks(api, 1);
    expect(bottom(el)).toBe(t("bill_pay.not_checked"));
    await readyBillCharge(el);

    await expectUnknownRefusal(el, getDeviceEquipment, async () => {
      await takeBillPaymentFromDialog(el);
      return settled(el);
    });
    expect(sent()).toHaveLength(2);
  });

  it("on the bill path, a cash payment that got no answer does not stop a later card's refusal saying nothing was charged", async () => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        takenOf(
          { method: "cash", entry: null, applied: "40.00", tendered: "40.00", change: "0.00" },
          { received: "40.00", outstanding: "80.00" },
        ),
      )
      .mockRejectedValue(notHeld());
    const getDeviceEquipment = vi.fn().mockResolvedValue(holding());
    const previewBillPayment = vi.fn(async (_id, ask: BillPaymentAsk) =>
      ask.method === "cash"
        ? cash("40.00", "0.00")
        : { ...wholeCard, applied: "40.00", charged: "40.00" },
    );
    const { el } = await mountApp(
      onPhone({ getDeviceEquipment, previewBillPayment, takeBillPayment }),
    );
    const order = await openPhoneTable(el);
    await pressPaySheet(el, order);
    await choosePayWay(el, "share");
    await splitAmong(el, 3);
    await expect.poll(() => inDialog(el, "[data-pay-own-receipt]")).not.toBeNull();
    await answerOwnReceipt(el, "no");
    await choosePayMethod(el, "cash");
    await type(el, "tendered", "40");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-continue]")!.click();
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS * 3);
    } finally {
      vi.useRealTimers();
    }
    await settled(el);
    expect(bottom(el)).toBe(t("bill_pay.unconfirmed"));
    await press(el, "[data-pay-confirm]");
    await flush(el);
    expect(sent()).toHaveLength(4);
    expect(sent()[3]!.submissionId).toBe(sent()[0]!.submissionId);
    expect(paidScreen(el)).not.toBeNull();
    await press(el, "[data-pay-next]");
    await choosePayMethod(el, "card");
    getDeviceEquipment.mockResolvedValue(takenByMarc);

    await takeBillPaymentFromDialog(el);
    await settled(el);

    expect(sent()).toHaveLength(5);
    expect(devicesOpen(el)).toBe(true);
    expect(field(el, "cardReaderId").error).toBe(t("bill_pay.reader_not_held"));
  });

  /** Closes the bill's payment sheet and opens the presented sheet on the same bill. */
  async function presentAfterBill(
    el: TillApp,
    order: HTMLElement,
    getPartyBills: Mock,
  ): Promise<void> {
    getPartyBills.mockResolvedValue([billOf({ status: "placed" })]);
    await closeBillPay(el);
    order.dispatchEvent(
      new CustomEvent("pay-presented", {
        detail: { workingOrderId: billOf().workingOrderId },
        bubbles: true,
        composed: true,
      }),
    );
    await settled(el);
  }

  it("on the presented path, a press refused reader.not_held after a bill-path card whose first attempt got no answer and whose retry was refused reader.not_found never says nothing was charged", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const pay = vi.fn().mockRejectedValue(notHeld());
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValue({ code: "reader.not_found", params: { id: READER_ID }, status: 400 });
    const { el, order, getDeviceEquipment, charge } = await billReadyToCharge({
      getPartyBills,
      pay,
      ...readerReplies(takeBillPayment),
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      charge.shadowRoot!.querySelector("button")!.click();
      await vi.advanceTimersByTimeAsync(SUBMIT_RETRY_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    await settled(el);
    expectReaderChecks(api, 1);
    await presentAfterBill(el, order, getPartyBills);

    await expectUnknownRefusal(el, getDeviceEquipment, () => pressTake(el));
    expect(pay).toHaveBeenCalledOnce();
  });

  it("on the presented path, a press refused reader.not_held after a bill-path card answered timeout never says nothing was charged", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
    const pay = vi.fn().mockRejectedValue(notHeld());
    const takeBillPayment = vi.fn().mockResolvedValue({
      ...takenOf(
        { method: "card", entry: "reader", applied: "120.00", state: "pending", change: null },
        { reserved: "120.00", outstanding: "0.00" },
      ),
      outcome: "timeout",
    });
    const { el, order, getDeviceEquipment } = await billReadyToCharge({
      getPartyBills,
      pay,
      takeBillPayment,
    });
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-uncertain]")).not.toBeNull());
    await presentAfterBill(el, order, getPartyBills);

    await expectUnknownRefusal(el, getDeviceEquipment, () => pressTake(el));
    expect(pay).toHaveBeenCalledOnce();
  });

  it.each([
    {
      code: "server.internal",
      status: 503,
      held: true,
      refusal: "bill_pay.reader_not_held_unknown",
    },
    {
      code: "reader.not_found",
      status: 404,
      held: false,
      refusal: "bill_pay.reader_not_held",
    },
  ] as const)(
    "on the bill path, a reader refusal after an earlier $status answer preserves what is known of the charge",
    async ({ code, status, held, refusal }) => {
      const takeBillPayment = vi
        .fn()
        .mockRejectedValueOnce({ code, status })
        .mockRejectedValue(notHeld());
      const { el, getDeviceEquipment } = await billReadyToCharge({
        ...readerReplies(takeBillPayment),
      });
      await takeBillPaymentFromDialog(el);
      await settled(el);
      if (held) {
        expect(dialog(el)!.confirmationLocked).toBe(true);
        expect(bottom(el)).toBe(t("bill_pay.unconfirmed"));
      } else {
        expect(dialog(el)!.confirmationLocked).toBe(false);
      }
      if (held) {
        await press(el, "[data-pay-confirm]");
        expectReaderChecks(api, 1);
      } else await takeBillPaymentFromDialog(el);
      await settled(el);
      expect(bottom(el)).toBe(t("bill_pay.not_checked"));
      await readyBillCharge(el);
      getDeviceEquipment.mockResolvedValue(takenByMarc);

      await takeBillPaymentFromDialog(el);
      await settled(el);

      const ids = sent().map((request) => request.submissionId);
      expect(ids).toHaveLength(held ? 2 : 3);
      if (!held) expect(ids[1]).toBe(ids[0]);
      expect(ids.at(-1)).not.toBe(ids[0]);
      expect(devicesOpen(el)).toBe(true);
      expect(field(el, "cardReaderId").error).toBe(t(refusal));
    },
  );

  describe("a printer that cannot print now", () => {
    const off = (selection: "item" | "default"): RoleEquipment =>
      selection === "item"
        ? roleOf("receipt", UNAVAILABLE_BAR_PRINTER, [UNAVAILABLE_BAR_PRINTER, TERRACE_PRINTER])
        : {
            ...roleOf("receipt", UNAVAILABLE_BAR_PRINTER, [
              UNAVAILABLE_BAR_PRINTER,
              TERRACE_PRINTER,
            ]),
            selection: "default",
            chosenId: null,
            chosen: null,
            default: UNAVAILABLE_BAR_PRINTER,
          };
    const switchedOffLine = () =>
      t("pay_equipment.printer_switched_off").replace("{item}", "Barra");

    async function onForm(receipt: RoleEquipment) {
      const { el } = await mountApp(
        onPhone({ getDeviceEquipment: vi.fn().mockResolvedValue(holding(receipt)) }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await readyBillCharge(el);
      await settled(el);
      return el;
    }
    const continueDisabled = (el: TillApp) =>
      (paymentStart(el) as HTMLElement & { disabled: boolean }).disabled;
    async function takeCard(el: TillApp): Promise<void> {
      await takeBillPaymentFromDialog(el);
      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({ method: "card", entry: "reader", readerId: "r2" });
    }

    it.each([
      ["chosen and switched off", off("item"), switchedOffLine],
      ["the default, switched off", off("default"), switchedOffLine],
      [
        "listed with none set",
        roleOf("receipt", null, [BAR_PRINTER, TERRACE_PRINTER]),
        () => t("pay_equipment.printer_none"),
      ],
    ] as const)(
      "a printer %s marks the device button and leaves the printer empty with a warning; Charge stays enabled and the card is sent",
      async (_how, receipt, warning) => {
        const el = await onForm(receipt);

        expect(deviceSheetOpen(el)).toBe(false);
        expect(
          deviceSheet(el)!.shadowRoot!.querySelector("[data-device-sheet-badge]"),
        ).not.toBeNull();
        expect(field(el, "receiptPrinterId").value).toBe("");
        expect(printerWarning(el)).toBe(warning());
        expect(continueDisabled(el)).toBe(false);
        await takeCard(el);
      },
    );

    it("a printer the server forgot falls back to the profile's default: picker closed until opened, and the card is sent", async () => {
      const el = await onForm({
        ...roleOf("receipt", TERRACE_PRINTER, [TERRACE_PRINTER]),
        selection: "default",
        chosenId: null,
        chosen: null,
        default: TERRACE_PRINTER,
      });

      expect(deviceSheet(el)).not.toBeNull();
      expect(deviceSheetOpen(el)).toBe(false);
      expect(field(el, "receiptPrinterId").value).toBe(TERRACE_PRINTER.id);
      expect(printerWarning(el)).toBeUndefined();
      await takeCard(el);
    });

    it("a profile with no receipt printer has an empty printer picker and can send the card", async () => {
      const el = await onForm(roleOf("receipt", null, []));

      expect(deviceSheet(el)).not.toBeNull();
      expect(deviceSheetOpen(el)).toBe(false);
      expect(field(el, "receiptPrinterId")).toBeNull();
      expect(printerWarning(el)).toBeUndefined();
      await takeCard(el);
    });

    it("the presented sheet shows the switched-off printer's warning and still takes the card", async () => {
      const pay = vi
        .fn()
        .mockResolvedValue({ outcome: "captured", ticket: invoiceOf("120.00", "F2") });
      const { el } = await mountApp(
        onPhone({
          getDeviceEquipment: vi.fn().mockResolvedValue(holding(off("item"))),
          pay,
          getPartyBills: vi
            .fn()
            .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]),
        }),
      );
      const order = await openPhoneTable(el);
      await pressPaySheet(el, order);
      await settled(el);

      expect(devicesOpen(el)).toBe(false);
      expect(deviceSheet(el)!.badge).toBe(true);
      const equipment = await openDeviceSheet(el);
      expect(printerWarning(el)).toBe(switchedOffLine());
      equipment.hide();
      await expect.poll(() => devicesOpen(el)).toBe(false);
      const take = presented(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        "[data-quiet-pay-card]",
      )!;
      expect(take.disabled).toBe(false);
      take.click();
      await flush(el);
      expect(pay).toHaveBeenCalledOnce();
    });
  });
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

const onFloorWithCounter = () =>
  onPhone({
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(["z1"], ["room"], null)),
  });

describe("collecting a presented counter bill directly from Find a bill", () => {
  const presentedCounter = billRow({
    workingOrderId: "wo-presented",
    orderStatus: "placed",
    partyId: null,
    collectionStatus: null,
    state: "unpaid",
    total: "9.90",
    paid: "0.00",
    stillOwed: "9.90",
  });
  const findDialog = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-dialog");
  const inFind = (el: TillApp, selector: string) =>
    findDialog(el)?.shadowRoot!.querySelector<HTMLElement>(selector) ?? null;
  const stage = (el: TillApp) => (el as unknown as { stage: string }).stage;
  const noCounterTill = {
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
  };
  const tableStartTill = {
    getDeviceZones: vi.fn().mockResolvedValue({
      ...deviceZonesFixture(["bar"], ["z1"]),
      startingZoneId: "z1",
    }),
  };

  async function openRow(
    row: BillRow,
    device: Record<string, unknown>,
    overrides: Record<string, unknown> = {},
    fromCounter?: string,
  ) {
    const { el } = await mountApp({
      ...device,
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([row])),
      getFindBill: vi.fn().mockResolvedValue(row),
      retrievePlacedOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
      retrieveWorkingOrder: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
      getTabLines: vi.fn().mockRejectedValue({ code: "tab.not_open" }),
      collectOrder: vi.fn().mockResolvedValue(saleOf("9.90")),
      getReceiptPrintStatus: vi
        .fn()
        .mockResolvedValue({ status: "done", jobId: "job-1", canRetry: false }),
      getInvoiceDeliveries: vi.fn().mockResolvedValue(null),
      ...overrides,
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    expect(stage(el)).toBe("order");
    if (fromCounter !== undefined) {
      expect(floor(el).checkVisibility()).toBe(true);
      emit(shell(el), "counter-zone-selected", { zoneId: fromCounter, counterFloor: true });
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-counter-screen")?.selectedServiceZoneId).toBe(
        fromCounter,
      );
    }
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
    await flush(el);
    return el;
  }

  const devices = [
    ["a handheld on Floor with a permitted Counter", onFloorWithCounter()],
    ["a till with no counter zones", noCounterTill],
  ] as const;

  const wideFloorHome = { getDeviceZones: onFloorWithCounter().getDeviceZones };
  it.each([
    ...devices.map(([label, device]) => [label, device, undefined] as const),
    ["a handheld opening Find a bill from Counter with Floor home", onFloorWithCounter(), "z1"],
    ["a wide till opening Find a bill from Counter with Floor home", wideFloorHome, "z1"],
  ] as const)(
    "on %s, it opens Find a bill's collecting dialog on what it owes, reads no order into the basket, and cash collects it once",
    async (_, device, fromCounter) => {
      const row =
        device === wideFloorHome
          ? { ...presentedCounter, collectionStatus: "waiting_for_payment" as const }
          : presentedCounter;
      const el = await openRow(row, device, {}, fromCounter);
      await vi.waitFor(() => expect(inFind(el, "[data-pay]")).not.toBeNull());
      expect(text(findDialog(el)!.shadowRoot!.querySelector("strong"))).toContain(money("9.90"));
      expect(el.shadowRoot!.querySelector("till-find-bill-screen")!.checkVisibility()).toBe(true);
      expect(api.retrievePlacedOrder).not.toHaveBeenCalled();
      expect(api.retrieveWorkingOrder).not.toHaveBeenCalled();
      expect(api.getTabLines).not.toHaveBeenCalled();
      expect(stage(el)).toBe("order");

      await collectFindBillCashExact(findDialog(el)!);
      await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
      expect(api.collectOrder).toHaveBeenCalledTimes(1);
      expect(vi.mocked(api.collectOrder).mock.calls[0]!.slice(0, 2)).toEqual([
        "wo-presented",
        { method: "cash", amount: "9.90", owed: "9.90" },
      ]);
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.retrievePlacedOrder).not.toHaveBeenCalled();
      expect(api.getTabLines).not.toHaveBeenCalled();
      expect(stage(el)).toBe("order");
      await closeDocuments(el);
      await expect.poll(() => documentChoice(el)).toBeNull();
      expect(floor(el)?.checkVisibility()).toBe(true);
    },
  );

  it.each([
    ...devices,
    ["a till with counter zones whose starting zone is a table zone", tableStartTill],
    ["a till with counter zones", {}],
  ] as const)("on %s, Find a bill's Back goes home", async (name, device) => {
    const { el } = await mountApp({
      ...device,
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage([])),
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    const app = el as unknown as { activeTabKey?: string; drill?: { kind: string } };
    // Away from home first, so the check after Back shows that Back moved the till there.
    if (device === tableStartTill) {
      app.activeTabKey = "counter";
      await flush(el);
    }
    emit(shell(el), "find-bill");
    await flush(el);
    expect(app.drill?.kind).toBe("find-bill");
    const back = el
      .shadowRoot!.querySelector("till-find-bill-screen")!
      .shadowRoot!.querySelector("wt-top-bar")!
      .shadowRoot!.querySelector<HTMLElement>("wt-button")!;
    const toCounter = name === "a till with counter zones";
    expect(text(back)).toBe("Back");
    back.click();
    await flush(el);
    expect(app.drill).toBeUndefined();
    // Back goes through the browser's history, which moves the tab only when its return arrives.
    await expect.poll(() => app.activeTabKey).toBe(toCounter ? "counter" : "floor");
  });

  const screens = ["show-station", "show-expo", "show-schedule"] as CapabilityFlag[];
  const onTill = (capabilities: CapabilityFlag[]) => ({
    getTill: vi
      .fn()
      .mockResolvedValue({ ...till, capabilities: [...till.capabilities, ...capabilities] }),
  });
  it.each([
    ["a handheld", "show-schedule", "till-schedule-screen"],
    ["a handheld", "show-station", "till-station-screen"],
    ["a handheld", "show-expo", "till-pass-screen"],
    ["a till with no counter zones", "show-schedule", "till-schedule-screen"],
    ["a till with no counter zones", "show-expo", "till-pass-screen"],
    ["a till with counter zones", "show-schedule", "till-schedule-screen"],
    ["a till with counter zones", "show-expo", "till-pass-screen"],
    [
      "a till with counter zones whose starting zone is a table zone",
      "show-schedule",
      "till-schedule-screen",
    ],
    [
      "a till with counter zones whose starting zone is a table zone",
      "show-expo",
      "till-pass-screen",
    ],
  ] as const)("on %s, %s's back button names where it goes", async (name, open, tag) => {
    const device =
      name === "a handheld"
        ? onPhone({}, { capabilities: [...phoneCapabilities, ...screens] })
        : name === "a till with no counter zones"
          ? { ...noCounterTill, ...onTill(screens) }
          : name === "a till with counter zones"
            ? onTill(screens)
            : { ...tableStartTill, ...onTill(screens) };
    const { el } = await mountApp({
      ...device,
      ...(open === "show-station" || open === "show-expo"
        ? {
            getDeviceIdentity: vi.fn().mockResolvedValue({
              deviceId: "d1",
              name: "Device",
              formFactor: "pos",
              kitchenScreens: [
                {
                  kind: open === "show-station" ? "station" : "pass",
                  available: true,
                  stations: [],
                  zones: null,
                },
              ],
            }),
          }
        : {}),
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(shell(el), open);
    await flush(el);
    const back = el.shadowRoot!.querySelector(tag)!.shadowRoot!.querySelector("wt-top-bar")!;
    const toCounter = name === "a till with counter zones";
    if (open !== "show-schedule") {
      const label = back.shadowRoot!.querySelector('[part="back-label"]');
      expect(text(label)).toBe(toCounter ? "Counter" : "Tables");
      await expect
        .element(
          page.elementLocator(back).getByRole("button", {
            name: toCounter ? "Back to counter" : "Back to Tables",
            exact: true,
          }),
        )
        .toBeVisible();
    } else {
      await expect
        .element(
          page.elementLocator(back).getByRole("button", {
            name: toCounter ? "Back to counter" : "Back",
            exact: true,
          }),
        )
        .toBeVisible();
    }
  });

  it("on a till with counter zones, it loads into the counter as before, with no collecting dialog", async () => {
    const el = await openRow(presentedCounter, {});
    await vi.waitFor(() => expect(api.retrievePlacedOrder).toHaveBeenCalledTimes(1));
    await flush(el);
    expect(findDialog(el)).toBeNull();
    expect(api.collectOrder).not.toHaveBeenCalled();
  });

  it.each([
    ["device.cash_not_allowed", "en"],
    ["device.cash_not_allowed", "es"],
    ["device.forbidden_action", "en"],
    ["device.forbidden_action", "es"],
  ] as const)(
    "a collection refused with %s says so in its own words (%s)",
    async (code, locale) => {
      setLocale(locale);
      const el = await openRow(presentedCounter, onPhone(), {
        collectOrder: vi.fn().mockRejectedValue({ code, action: "hand-keyed-card-payment" }),
      });
      await vi.waitFor(() => expect(inFind(el, "[data-pay]")).not.toBeNull());
      await collectFindBillCashExact(findDialog(el)!);
      await vi.waitFor(() => expect(api.collectOrder).toHaveBeenCalledTimes(1));
      await flush(el);
      const pay = el.shadowRoot!.querySelector("till-presented-pay-dialog")!;
      await vi.waitFor(() => expect(pay.refusal).not.toBeNull());
      const shown = refusalText(pay.refusal!);
      expect(shown).toBe(codeMessage(code));
      expect(shown).not.toBe(t("sale.error"));
    },
  );
});

describe("a parked counter bill from Find a bill", () => {
  const draughtBeer = {
    id: "cana",
    menuItemId: "offer-cana",
    menuId: "cat-default",
    name: "Caña",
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
        label: "Lucía",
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
        lines: [line({ id: "l1", lineNo: 1, name: "Caña", unitPriceGross: "9.90" })],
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
    await userEvent.click(refund()!.shadowRoot!.querySelector('input[value="part"]')!);
    history.back();
    await answer("keep");
    await expect.poll(() => question().open).toBe(false);
    expect(location.pathname).toBe(payPath.replace(/pay$/, "refund"));
    expect(refund()!.shadowRoot!.querySelector('input[value="part"]')).toHaveProperty(
      "checked",
      true,
    );
    await userEvent.click(refund()!.shadowRoot!.querySelector("[data-refund-close]")!);
    await expectPay();

    await open();
    await userEvent.click(refund()!.shadowRoot!.querySelector('input[value="part"]')!);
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

  it("on a till with counter zones, paying a part-paid bill off keeps it in the basket until New sale", async () => {
    const el = await openRow(partPaid, {});
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await type(el, "amount", "4.90");
    await payCash(el, "4.90");
    await vi.waitFor(() => expect(documentChoice(el)).not.toBeNull());
    expect(api.takeBillPayment).toHaveBeenCalledTimes(1);
    await signInAgain(el);
    expect(api.listZoneOffers).toHaveBeenCalledWith("z1", { signal: expect.any(AbortSignal) });
  });
});

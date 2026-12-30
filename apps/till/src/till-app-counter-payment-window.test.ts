import { SessionActivity } from "./session-activity.js";
import { navigate } from "../test/floor-navigation.js";
import { TillNavigation } from "./till-navigation.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import {
  openDialogs,
  pageEntry,
  reopenSentOrder,
  pressBack,
  pressForward,
  settledAt,
} from "../test/window-back.js";
import { invoiceScreen, refusalFullInvoice } from "../test/invoice-screen.js";
import { appRefusal, appRefusals, appText } from "../test/order-refusal.js";
import { deferred } from "../test/clock-app.js";
import { pressCashFoot, pressCashKeys } from "../test/cash-pay.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { actionSheetPart, slidIn, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtFormActions } from "@waitron/ui";
import { deviceZonesFixture, deviceZonesFor } from "../test/device-zones.js";
import { receiptPrinterEquipment } from "../test/pay-equipment-fixtures.js";
import { COUNTER_PAID_PANES } from "../test/counter-paid-pane.js";
import { TillApp } from "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import {
  cancelReason,
  cleanupWidgets,
  mountWidget,
  segmentedButton,
  servedMenus,
  startCounterBasket,
  counterTicketMenu,
} from "./widgets/test-helpers.js";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import type { TabLines } from "./api/kitchen-api.js";
import { bill as menuBill } from "../test/set-menu-widgets.js";
import type { TillProduct, ZoneOffers } from "./api/menu-api.js";
import type { BillBalance, BillPaymentAsk, BillPaymentRequest } from "./api/payments-api.js";
import { quantityLabel } from "./state/order-line.js";
import type { CounterWaitingOrder } from "./api/orders-api.js";
import { codeMessage } from "./i18n/codes.js";
import { fill, setLocale, t } from "./i18n/t.js";
import {
  BAR_PRINTER,
  heldTable,
  balanceOf,
  cardPaymentOf,
  choosePayWay,
  completedBillRefund,
  closeBillPay,
  takeBillPaymentFromDialog,
  money,
  payDishCheckbox,
  paymentOf,
  text,
  cash,
  dialog,
  emit,
  equipmentWith,
  flush,
  line,
  lock,
  press,
  resetBillPayDrafts,
  expectReaderChecks,
  reviewAmount,
  reviewItems,
  roleOf,
  SECOND_READER,
  shell,
  splitAmong,
  stubApi,
  takenOf,
  invoiceOf,
  inDialog,
  offers,
  till,
  type,
  pressPayDish,
  OWED_PRINT,
} from "../test/bill-pay-app.js";

const product = {
  id: "meal",
  menuItemId: "offer-meal",
  menuId: "cat-default",
  name: "Lunch",
  pricingUnit: "each" as const,
  unitPrice: "30.00",
  category: null,
  allergens: null,
};

usePressClock();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

async function enterCash(el: TillApp, tendered: string): Promise<void> {
  await reviewItems(el);
  await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
  await type(el, "tendered", tendered);
}

function counterPaidScreen(el: TillApp) {
  return el
    .shadowRoot!.querySelector("till-settlement-document-dialog")
    ?.shadowRoot?.querySelector("till-paid-screen");
}

async function openFreeSetMenu({
  method = "cash",
  smallScreen = false,
  balance = {},
  reopened = false,
}: {
  method?: "cash" | "manual" | "reader";
  smallScreen?: boolean;
  balance?: Parameters<typeof balanceOf>[0];
  reopened?: boolean;
} = {}) {
  const dish = { ...product, unitPrice: "0.00" };
  const id = "free-menu";
  const box = { revision: 5, price: "0.00" };
  const receipt = { ...invoiceOf("0.00"), tender: { method: "unpaid" }, payments: [] };
  const closeZeroBill = vi.fn().mockResolvedValue(receipt);
  const api = stubApi({
    getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(["z1"])),
    closeZeroBill,
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: [
        ...(method === "cash" ? till.capabilities : []),
        ...(method === "reader" ? [] : ["hand-keyed-card-payment"]),
        "integrated-card-payment",
        "print-receipt",
      ],
    }),
    getDeviceEquipment: vi.fn(async () => receiptPrinterEquipment()),
    retrieveWorkingOrder: vi.fn(async () => ({
      zoneId: null,
      id,
      orderNumber: 7,
      revision: box.revision,
      label: null,
      expectedEdit: null,
      dining: "takeaway",
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      discounts: [],
      invoiced: reopened,
      lines: [
        {
          workingOrderLineId: "dish-1",
          menuItemId: dish.menuItemId,
          quantity: "1.000",
          product: { ...dish, unitPrice: box.price },
          setMenuId: "daily",
        },
      ],
    })),
    getTabLines: vi.fn(async () => ({
      revision: box.revision,
      lines: [
        line({
          id: "dish-1",
          name: dish.name,
          unitPriceGross: box.price,
          ...(reopened ? {} : { sentAt: null, firedAt: null }),
        }),
      ],
    })),
    getBillBalance: vi.fn(async () =>
      balanceOf({
        workingOrderId: id,
        revision: box.revision,
        total: box.price,
        outstanding: box.price,
        ...balance,
      }),
    ),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: ["payment.take"],
  });
  await flush(el);
  const counter = () => el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  await startCounterBasket(el);
  emit(counter(), "retrieve-order", { id });
  await expect.poll(() => counter().store.id).toBe(id);
  await flush(el);
  const foot = () => counter().shadowRoot!.querySelector("till-tender-pay")!.shadowRoot!;
  const close = () =>
    foot().querySelector<HTMLElementTagNameMap["wt-button"]>('[data-foot="close-print"]');
  const ready = () =>
    expect.poll(() => close() !== null && !close()!.disabled && !close()!.loading).toBe(true);
  if (!reopened) await ready();
  pastEarlyPress();
  return { api, el, counter, foot, close, ready, box, id, closeZeroBill, receipt };
}

/** Pay as it opens on a free set menu whose bill was reopened, which has no closing buttons. */
async function openSetMenuPay({
  balance,
  ...setup
}: Omit<NonNullable<Parameters<typeof openFreeSetMenu>[0]>, "reopened"> = {}) {
  const opened = await openFreeSetMenu({
    ...setup,
    balance: { saleId: "sale-1", ...balance },
    reopened: true,
  });
  const { el, id, foot } = opened;
  await userEvent.click(foot().querySelector("[data-counter-pay]")!);
  await expect.poll(() => dialog(el)?.balance?.workingOrderId).toBe(id);
  await flush(el);
  pastEarlyPress();
  const confirm = page.getByRole("button", { name: t("action.confirm_payment"), exact: true });
  return { ...opened, confirm };
}

it.each(["cash", "manual", "reader"] as const)(
  "finishes a free Counter set menu on a %s till",
  async (method) => {
    const { el, confirm, id, closeZeroBill, receipt } = await openSetMenuPay({ method });
    await expect.element(confirm, { timeout: 1000 }).toBeEnabled();
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("0.00"));
    const button = confirm.element() as HTMLButtonElement;
    button.click();
    button.click();
    const document = () => el.shadowRoot!.querySelector("till-settlement-document-dialog");
    await expect.poll(() => document()?.result).toEqual(receipt);
    expect(closeZeroBill).toHaveBeenCalledExactlyOnceWith(
      id,
      expect.objectContaining(
        method === "cash" ? { method: "cash" } : { method: "card", entry: method },
      ),
    );
    expect(dialog(el)).toBeNull();
  },
);

it("explains why a free Counter set menu costs nothing without explaining the confirm button", async () => {
  const { el, confirm } = await openSetMenuPay({ smallScreen: true });
  await expect.element(confirm).toBeVisible();
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  expect(counter.shadowRoot!.querySelector("[data-service-zone]")).toBeNull();
  const heading = inDialog(el, "wt-top-bar");
  expect.soft(heading).toHaveProperty("backLabel", "Counter");
  expect.soft(heading).toHaveProperty("subtitle", "z1");
  expect
    .soft(text(inDialog(el, 'wt-amount-block [slot="breakdown"]')))
    .toBe("Set menu · nothing to pay");
  expect(inDialog(el, ".quiet-pay-controls")).toBeNull();
});

it("releases a finished free order from the Counter basket when its receipt opens", async () => {
  const { el, confirm, id, receipt } = await openSetMenuPay();
  await confirm.click();
  await expect
    .poll(() => el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result)
    .toEqual(receipt);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  expect(counter.store.id).not.toBe(id);
  expect(counter.store.lines).toHaveLength(0);
});

it("offers no zero close for a Counter set menu with payment history", async () => {
  const { el, confirm } = await openSetMenuPay({
    balance: { payments: [paymentOf({ state: "declined", receivedAt: null })] },
  });
  await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(true);
  expect(confirm.query()).toBeNull();
});

/** The box above Pay's foot. */
const payRefusal = (el: TillApp) =>
  formMessageOf(inDialog(el, "wt-form-actions") as unknown as WtFormActions);

it.each([
  [{ code: "clock.unconfirmed" }, "sale.clock_unconfirmed"],
  [new TypeError("Network request failed"), "deferred_close.unanswered"],
] as const)("keeps a refused zero close on the same bill with %s", async (refusal, message) => {
  const { el, confirm, id, closeZeroBill } = await openSetMenuPay();
  closeZeroBill.mockRejectedValue(refusal);
  await confirm.click();
  await expect
    .poll(async () => (await payRefusal(el))?.textContent, { timeout: 1000 })
    .toBe(t(message));
  expect((await payRefusal(el))!.checkVisibility()).toBe(true);
  expect(dialog(el)?.balance?.workingOrderId).toBe(id);
  await expect.element(confirm).toBeEnabled();
});

it("reads the new amount when the box refuses the zero close because the bill changed", async () => {
  const { el, api, confirm, id, closeZeroBill } = await openSetMenuPay();
  vi.mocked(api.getBillBalance).mockResolvedValue(
    balanceOf({ workingOrderId: id, total: "4.00", outstanding: "4.00" }),
  );
  vi.mocked(api.previewBillPayment).mockResolvedValue(cash("4.00", "0.00"));
  closeZeroBill.mockRejectedValue({ code: "management.request_invalid", field: "amount" });
  await confirm.click();
  await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("4.00"));
  expect(confirm.query()).toBeNull();
});

it("asks staff to reopen Pay when the changed zero bill cannot be read again", async () => {
  const { el, api, confirm, closeZeroBill } = await openSetMenuPay();
  vi.mocked(api.getBillBalance).mockRejectedValue(new TypeError("Network request failed"));
  closeZeroBill.mockRejectedValue({ code: "management.request_invalid", field: "amount" });
  await confirm.click();
  await expect
    .poll(async () => (await payRefusal(el))?.textContent, { timeout: 1000 })
    .toBe(t("bill_pay.read_failed"));
  expect((await payRefusal(el))!.checkVisibility()).toBe(true);
  expect(inDialog(el, "[data-pay-balance]")).toBeNull();
});

it.each(["cash", "manual", "reader"] as const)(
  "closes a free Counter set menu from its button on a %s till",
  async (method) => {
    const { api, el, close, id, closeZeroBill } = await openFreeSetMenu({ method });
    expect(text(close())).toBe("Print receipt");
    const button = close()!;
    button.click();
    button.click();
    await expect.poll(() => vi.mocked(api.printReceipt).mock.calls.length).toBe(1);
    expect(closeZeroBill).toHaveBeenCalledExactlyOnceWith(
      id,
      expect.objectContaining(
        method === "cash" ? { method: "cash" } : { method: "card", entry: method },
      ),
    );
    expect(dialog(el)).toBeNull();
  },
);

it("offers a free Counter set menu its closing buttons in Pay's place on a phone", async () => {
  const { counter, foot, close } = await openFreeSetMenu({ smallScreen: true });
  expect(counter().shadowRoot!.querySelector("[data-service-zone]")).toBeNull();
  expect(close()!.checkVisibility()).toBe(true);
  expect(counter().shadowRoot!.querySelector("till-total")?.checkVisibility()).toBe(true);
  expect(foot().querySelector("[data-counter-pay]")).toBeNull();
});

it("releases a finished free order from the Counter basket", async () => {
  const { counter, close, id } = await openFreeSetMenu();
  close()!.click();
  await expect.poll(() => counter().store.id).not.toBe(id);
  expect(counter().store.lines).toHaveLength(0);
});

it("still closes a free Counter set menu after a declined card", async () => {
  const { close, closeZeroBill } = await openFreeSetMenu({
    balance: { payments: [paymentOf({ state: "declined", receivedAt: null })] },
  });
  close()!.click();
  await expect.poll(() => closeZeroBill.mock.calls.length).toBe(1);
});

it.each([
  [
    { code: "clock.unconfirmed" },
    "Can't be recorded: the box is waiting for its time to be confirmed.",
  ],
  [new TypeError("Network request failed"), "The box did not answer."],
] as const)("keeps the order when its close is refused with %s", async (refusal, message) => {
  const { el, counter, close, ready, id, closeZeroBill } = await openFreeSetMenu();
  closeZeroBill.mockRejectedValue(refusal);
  close()!.click();
  await expect.poll(() => text(appRefusal(el))).toBe(message);
  expect(appRefusal(el)!.checkVisibility()).toBe(true);
  expect(counter().store.id).toBe(id);
  await ready();
});

it("offers Pay for the new amount when the box refuses the close because the bill changed", async () => {
  const { close, foot, box, closeZeroBill } = await openFreeSetMenu();
  closeZeroBill.mockImplementation(async () => {
    Object.assign(box, { revision: 6, price: "4.00" });
    throw { code: "management.request_invalid", field: "amount" };
  });
  close()!.click();
  await expect.poll(() => text(foot().querySelector("[data-counter-pay]"))).toContain("4.00");
  expect(close()).toBeNull();
});

it("closes a free Counter order at the revision its screen showed, and reads it again when that is out of date", async () => {
  const { close, counter, ready, box, closeZeroBill } = await openFreeSetMenu();
  closeZeroBill.mockImplementationOnce(async () => {
    box.revision = 6;
    throw { code: "working_order.out_of_date" };
  });
  close()!.click();
  await expect.poll(() => counter().store.revision).toBe(6);
  await ready();
  pastEarlyPress();
  close()!.click();
  await expect.poll(() => closeZeroBill.mock.calls.length).toBe(2);
  expect(closeZeroBill.mock.calls.map(([, bill]) => bill.revision)).toEqual([5, 6]);
});

it("says so when the changed zero bill cannot be read again", async () => {
  const { el, api, close, counter, id, closeZeroBill } = await openFreeSetMenu();
  vi.mocked(api.retrieveWorkingOrder).mockRejectedValue(new TypeError("Network request failed"));
  closeZeroBill.mockRejectedValue({ code: "working_order.out_of_date" });
  close()!.click();
  await expect.poll(() => text(appRefusal(el))).not.toBe("");
  expect(appRefusal(el)!.checkVisibility()).toBe(true);
  expect(counter().store.id).toBe(id);
  expect(closeZeroBill).toHaveBeenCalledOnce();
});

it("persists the first Counter payment before opening the window, then offers the remaining tender", async () => {
  let finishSave!: () => void;
  const saved = new Promise<void>((resolve) => {
    finishSave = resolve;
  });
  let id = "";
  const parkOrder = vi.fn(async (request: { id: string }) => {
    id = request.id;
    await saved;
    return { id, orderNumber: 7 };
  });
  const retrieveWorkingOrder = vi.fn(async () => ({
    zoneId: null,
    id,
    orderNumber: 7,
    revision: 0,
    label: null,
    expectedEdit: null,
    kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
    discounts: [],
    lines: [{ workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product }],
  }));
  const api = stubApi({
    parkOrder,
    retrieveWorkingOrder,
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    }),
    getBillBalance: vi.fn(async () =>
      balanceOf({ workingOrderId: id, total: "30.00", outstanding: "30.00" }),
    ),
    previewBillPayment: vi.fn().mockResolvedValue(cash("10.00", "10.00")),
    takeBillPayment: vi.fn(async () => {
      const payment = paymentOf({
        kind: "contribution",
        applied: "10.00",
        tendered: "20.00",
        change: "10.00",
      });
      return takenOf(payment, {
        workingOrderId: id,
        total: "30.00",
        received: "10.00",
        outstanding: "20.00",
        payments: [payment],
      });
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  counter.store.addProduct(product, "1");
  await flush(el);
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await flush(el);
  expect(parkOrder).toHaveBeenCalledTimes(1);
  const pay =
    tender.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-counter-pay]")!;
  expect(pay.loading).toBe(true);
  expect(pay.variant).toBe("primary");
  expect(dialog(el)).toBeNull();
  finishSave();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el);
  expect(retrieveWorkingOrder).toHaveBeenCalledWith(
    id,
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(dialog(el)!.way).toBe("whole");
  expect(inDialog(el, "wt-full-screen-panel[data-quiet-pay]")).not.toBeNull();
  expect(inDialog(el, "wt-top-bar")).toHaveProperty("backLabel", "Counter · z1");
  await choosePayWay(el, "contribution");
  await type(el, "amount", "10");
  await expect
    .poll(() =>
      text(
        segmentedButton(
          dialog(el)!.shadowRoot!,
          "[data-amount-receipt] wt-segmented-control",
          "part",
        ),
      ),
    )
    .toBe("Part payment");
  await reviewAmount(el);
  await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
  await enterCash(el, "20");
  expect(text(inDialog(el, "[data-pay-continue]"))).toBe(
    `Took ${money("20.00")} · give ${money("10.00")}`,
  );
  expect(api.takeBillPayment).not.toHaveBeenCalled();
  await press(el, "[data-pay-continue]");
  expect(api.takeBillPayment).toHaveBeenCalledOnce();
  const [billId, request] = vi.mocked(api.takeBillPayment).mock.calls[0]!;
  expect(billId).toBe(id);
  // Strict, so an addedTip key, even one left undefined, fails it.
  expect(request).toStrictEqual({
    kind: "contribution",
    amount: "10",
    method: "cash",
    tendered: "20",
    applied: "10.00",
    tip: "0.00",
    expectedEdit: null,
    shownInvoice: null,
    submissionId: expect.any(String),
  });
  expect(dialog(el)!.balance).toMatchObject({ received: "10.00", outstanding: "20.00" });
  const paid = dialog(el)!.shadowRoot!.querySelector("till-paid-screen");
  expect(paid).toMatchObject({
    heading: "Paid",
    sentence: `${money("10.00")} in cash`,
    backLabel: t("tab.counter"),
    backToTable: `Back to ${t("tab.counter")}`,
  });
  expect(paid?.next).toBe(`Pay the rest\u00a0· ${money("20.00")}`);
  expect(paid?.payRest).toBe("Another amount");
  vi.mocked(api.previewBillPayment).mockResolvedValue(cash("20.00", "0.00"));
  vi.mocked(api.takeBillPayment).mockResolvedValue(
    takenOf(
      { applied: "20.00", tendered: "20.00", change: "0.00" },
      {
        workingOrderId: id,
        total: "30.00",
        received: "30.00",
        outstanding: "0.00",
        status: "settled",
      },
      invoiceOf("30.00"),
    ),
  );
  paid!.shadowRoot!.querySelector<HTMLElement>("[data-pay-rest]")!.click();
  await flush(el);
  expect(inDialog(el, "[data-amount-pay]")).not.toBeNull();
  await type(el, "amount", "20");
  await type(el, "tendered", "20");
  expect(inDialog(el, '[name="guests"]')).toBeNull();
  await takeBillPaymentFromDialog(el);
  const finalPayment = vi.mocked(api.takeBillPayment).mock.calls[1]![1];
  expect(finalPayment).toMatchObject({ amount: "20" });
  expect(finalPayment).not.toHaveProperty("guestCount");
  expect(dialog(el)).toBeNull();
});

it("refuses a Counter order over the limit before saving or quoting it, and its Full invoice asks for the recipient", async () => {
  const api = stubApi({
    getTill: vi
      .fn()
      .mockResolvedValue({ ...till, fullInvoices: true, simplifiedInvoiceLimit: "20.00" }),
    parkOrder: vi.fn(),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  counter.store.loadFrom("large", [{ product, quantity: "1" }]);
  await flush(el);
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await flush(el);
  const fullInvoice = refusalFullInvoice(el);
  expect(fullInvoice).not.toBeNull();
  expect(invoiceScreen(el)).toBeNull();
  expect(dialog(el)).toBeNull();
  expect(api.parkOrder).not.toHaveBeenCalled();
  expect(api.previewBillPayment).not.toHaveBeenCalled();

  fullInvoice!.click();
  await flush(el);
  expect(invoiceScreen(el)).not.toBeNull();
  expect(dialog(el)).toBeNull();
  expect(api.parkOrder).not.toHaveBeenCalled();
});

it.each([undefined, "F1/7"])(
  "a placed Counter bill offers parts only before invoicing (%s)",
  async (invoiceNumber) => {
    const id = "placed-order";
    const api = stubApi({
      listCounterWaiting: vi.fn().mockResolvedValue([
        {
          id,
          items: [],
          orderNumber: 7,
          label: null,
          status: "placed",
          total: "30.00",
          openedAt: "2026-11-10T10:00:00Z",
          settledAt: null,
          collectedAt: null,
          serviceMode: "ticket_then_pay",
          counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
          canHandOver: false,
          movableDishes: [],
          invoiceNumber,
        },
      ]),
      retrievePlacedOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        id,
        orderNumber: 7,
        revision: 0,
        label: null,
        expectedEdit: null,
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
        discounts: [],
        lines: [
          { workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product },
        ],
      }),
      getTabLines: vi.fn().mockResolvedValue({
        revision: 0,
        lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
      }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
    await flush(el);
    let counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    emit(counter, "pay-waiting-order", { id });
    await flush(el, 6);
    counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
    await tender.updateComplete;
    expect(tender.shadowRoot!.querySelector("[data-counter-pay]") !== null).toBe(
      invoiceNumber === undefined,
    );
    expect(tender.shadowRoot!.querySelector(".pay-card") !== null).toBe(
      invoiceNumber !== undefined,
    );
  },
);

it("a sent Counter order whose own mode takes payment first shows Items barred in its Pay window, with the reason", async () => {
  const id = "placed-order";
  const api = stubApi({
    listCounterWaiting: vi.fn().mockResolvedValue([
      {
        id,
        items: [],
        orderNumber: 7,
        label: null,
        status: "placed",
        total: "30.00",
        openedAt: "2026-11-10T10:00:00Z",
        settledAt: null,
        collectedAt: null,
        serviceMode: "prepay",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
        canHandOver: false,
        movableDishes: [],
      },
    ]),
    retrievePlacedOrder: vi.fn().mockResolvedValue({
      zoneId: null,
      serviceMode: "prepay",
      id,
      orderNumber: 7,
      revision: 0,
      label: null,
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      discounts: [],
      lines: [
        { workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product },
      ],
    }),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    }),
    getBillBalance: vi
      .fn()
      .mockResolvedValue(
        balanceOf({ workingOrderId: id, status: "placed", total: "30.00", outstanding: "30.00" }),
      ),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  let counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  emit(counter, "pay-waiting-order", { id });
  await flush(el, 6);
  counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el);

  const ways = [
    ...dialog(el)!.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
      "[data-quiet-pay-way]",
    ),
  ];
  expect(ways.map((tile) => [tile.dataset.quietPayWay, tile.disabled])).toEqual([
    ["whole", false],
    ["share", false],
    ["items", true],
    ["contribution", false],
  ]);
  ways[2]!.click();
  await flush(el);
  expect(ways.map((tile) => tile.selected)).toEqual([true, false, false, false]);
  expect(dialog(el)!.shadowRoot!.querySelector("[data-pay-lines]")).toBeNull();
  expect(
    dialog(el)!.shadowRoot!.querySelector("[data-pay-items-reason]")?.textContent?.trim(),
  ).toBe(
    "A Counter order in a zone paid before preparation is paid with An amount, Split equally or Whole bill.",
  );
  const root = dialog(el)!.shadowRoot!;
  const reason = root.querySelector("[data-pay-items-reason]");
  expect(
    root.getElementById(root.querySelector("[data-pay-way]")!.getAttribute("aria-describedby")!),
  ).toBe(reason);
});

it.each(["en", "es"] as const)(
  "each barred-Items reason in %s names the window's other choices as they are labelled",
  (locale) => {
    setLocale(locale);
    for (const key of [
      "bill_pay.items_barred_moved_to_table",
      "bill_pay.items_barred_counter_receipt",
      "bill_pay.items_barred_counter_prepay",
    ] as const)
      for (const way of ["way_contribution", "way_share", "way_whole"] as const)
        expect(t(key)).toContain(t(`bill_pay.${way}`));
  },
);

async function sentLunch(onlyDish = false) {
  let id = "";
  let sent = false;
  let lunchGone = false;
  let saved = false;
  const revision = () => Number(saved) + Number(lunchGone);
  const tea = line({
    parentLineNo: null,
    id: "tea",
    lineNo: 3,
    name: "Tea",
    sentAt: null,
    firedAt: null,
    state: null,
  });
  const sentDish = (lineNo: number, name: string, unitPriceGross: string) =>
    line({ parentLineNo: null, id: `dish-${lineNo}`, lineNo, name, unitPriceGross });
  const lunch = sentDish(1, "Lunch", "30.00");
  const beer = sentDish(2, "Beer", "5.00");
  const edit = { editorVersion: 2, draftId: null, draftRevision: null };
  const total = () => ((lunchGone ? 0 : 30) + (onlyDish ? 0 : 5) + (saved ? 1 : 0)).toFixed(2);
  const left = () =>
    balanceOf({ workingOrderId: id, status: "placed", total: total(), outstanding: total() });
  const placedOrder = () => ({
    zoneId: null,
    serviceMode: "ticket_then_pay",
    id,
    orderNumber: 7,
    canAddRound: true,
    revision: revision(),
    label: null,
    expectedEdit: null,
    kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
    discounts: [],
    lines: (lunchGone
      ? []
      : [{ workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product }]
    ).concat([
      ...(onlyDish
        ? []
        : [
            {
              workingOrderLineId: "dish-2",
              menuItemId: "offer-beer",
              quantity: "1.000",
              product: { ...product, id: "beer", name: "Beer", unitPrice: "5.00" },
            },
          ]),
      ...(saved
        ? [
            {
              workingOrderLineId: "tea",
              menuItemId: "tea",
              quantity: "1.000",
              product: { ...product, id: "tea", name: "Tea", unitPrice: "1.00" },
            },
          ]
        : []),
    ]),
  });
  const payForItems = vi.fn(async () => {
    lunchGone = true;
    return {
      billId: "wo-paid",
      payment: takenOf(
        { applied: "30.00", tendered: "50.00", change: "20.00" },
        {
          workingOrderId: "wo-paid",
          status: "settled",
          total: "30.00",
          received: "30.00",
          outstanding: "0.00",
        },
        invoiceOf("30.00"),
      ),
      sourceBalance: left(),
    };
  });
  const api = stubApi({
    getTill: vi
      .fn()
      .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
    parkOrder: vi.fn(async (request: { id: string }) => {
      id = request.id;
      return { id, orderNumber: 7, serviceMode: "ticket_then_pay" };
    }),
    getKitchenNote: vi.fn(async () => ({
      scope: { workingOrderId: id },
      note: null,
      revision: 0,
      ownerRevision: 0,
    })),
    // The order is waiting for collection once sent, which is when the counter's Pay opens the window.
    listCounterWaiting: vi.fn(async () =>
      sent
        ? [
            {
              id,
              items: [],
              orderNumber: 7,
              label: null,
              status: "placed",
              total: total(),
              openedAt: "2026-11-10T10:00:00Z",
              settledAt: null,
              collectedAt: null,
              serviceMode: "ticket_then_pay",
              counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
              canHandOver: false,
              movableDishes: [],
            },
          ]
        : [],
    ),
    placeOrder: vi.fn(async () => {
      sent = true;
      return { id, status: "placed" };
    }),
    retrievePlacedOrder: vi.fn(async () => placedOrder()),
    getFindBill: vi.fn(async () => ({
      workingOrderId: id,
      partyId: null,
      edit: { ...edit, billId: id, editorId: null, editorName: null },
    })),
    getTabLines: vi.fn(async () => ({
      revision: revision(),
      lines: [...(lunchGone ? [] : [lunch]), ...(onlyDish ? [] : [beer]), ...(saved ? [tea] : [])],
    })),
    getBillBalance: vi.fn(async () =>
      lunchGone
        ? left()
        : balanceOf({
            workingOrderId: id,
            status: sent ? "placed" : "open",
            total: total(),
            outstanding: total(),
          }),
    ),
    previewItemPayment: vi
      .fn()
      .mockResolvedValue({ total: "30.00", applied: "30.00", tip: "0.00", change: "20.00" }),
    sendCounterRound: vi.fn(async () => {
      saved = true;
      return { id, revision: revision(), status: "placed" };
    }),
    getCancellation: vi.fn(async () => ({
      billId: id,
      billRevision: revision(),
      revision: revision(),
      context: {
        billStatus: "placed",
        stage: "not_started",
        components: [
          {
            id: "ticket",
            lineId: "dish-1",
            state: "queued",
            firedAt: lunch.firedAt,
            requestedAt: null,
            stationId: "kitchen",
            quantity: "1.000",
            kitchenQuantity: "1.000",
            servedQuantity: "0.000",
            cancelledQuantity: "0.000",
          },
        ],
      },
    })),
    cancelItem: vi.fn(async () => {
      lunchGone = true;
      return { revision: revision() };
    }),
    payForItems,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  await startCounterBasket(el);
  counter.store.addProduct(product, "1");
  await flush(el);
  emit(counter, "place-order");
  await flush(el, 6);
  await reopenSentOrder(el, id);
  expect(api.placeOrder).toHaveBeenCalledWith(id, null);
  expect(counter.stage).toBe("collect");
  expect(counter.roundNumber).toBe(7);
  const collectPath = `/app/tabs/counter/collect/${id}`;
  expect(location.pathname).toBe(collectPath);
  const basket = counter.shadowRoot!.querySelector("till-basket")!;
  await basket.updateComplete;
  return { api, el, id, counter, basket, payForItems, collectPath, left };
}

it.each(["alone", "with Tea"])(
  "opens × for sent Lunch %s and keeps the remaining order editable",
  async (order) => {
    const { api, el, id, counter, basket } = await sentLunch(order === "alone");
    if (order === "with Tea") {
      counter.store.addProduct(
        { ...product, id: "tea", menuItemId: "tea", name: "Tea", unitPrice: "1.00" },
        "1",
      );
      await flush(el);
    }
    expect(basket.cancelControl("dish-1")).toBeTruthy();
    expect(basket.shadowRoot!.querySelector("[data-comp-line]")).toBeNull();
    const control = basket.cancelControl("dish-1");
    expect(control?.textContent?.trim()).toBe("×");
    pastEarlyPress();
    await userEvent.click(control!);
    await flush(el, 8);
    const sheet = el.shadowRoot!.querySelector("till-cancel-sheet")!;
    expect(sheet?.consent?.billRevision).toBe(order === "with Tea" ? 1 : 0);
    const marked = basket.shadowRoot!.querySelectorAll("[data-cancelling]");
    expect(marked).toHaveLength(1);
    expect(marked[0]!.contains(basket.cancelControl("dish-1"))).toBe(true);
    emit(sheet, "cancel-item-choice", {
      lineId: "dish-1",
      quantity: "1",
      outcome: "remove_charge",
      consent: sheet.consent,
    });
    await flush(el, 8);
    expect(api.cancelItem).toHaveBeenCalledWith(
      { billId: id },
      "dish-1",
      expect.objectContaining({ outcome: "remove_charge" }),
      expect.anything(),
    );
    expect(counter.store.lines.map((row) => row.workingOrderLineId)).toEqual(
      order === "with Tea" ? ["dish-2", "tea"] : [],
    );
    if (order === "with Tea") {
      expect(api.sendCounterRound).toHaveBeenCalledWith(
        id,
        expect.objectContaining({ saveOnly: true }),
      );
      expect(counter.store.lines[1]!.counterAddition).toBe(true);
    } else {
      expect(
        counterTicketMenu(counter).querySelector('[data-action="close-without-paying"]'),
      ).toHaveProperty("disabled", false);
    }
  },
);

it("stops cancelling sent Lunch if it disappeared while saving Tea", async () => {
  const { api, el, counter, basket } = await sentLunch();
  const empty = { revision: 1, lines: [], receiptTradingName: null };
  vi.mocked(api.getTabLines).mockResolvedValue(empty);
  counter.store.addProduct({ ...product, id: "tea", menuItemId: "tea", name: "Tea" }, "1");
  await flush(el);
  pastEarlyPress();
  await userEvent.click(basket.cancelControl("dish-1")!);
  await flush(el, 8);
  expect(appText(el)).toContain(codeMessage("tab.cancel_context_changed"));
  expect(api.getCancellation).not.toHaveBeenCalled();
});

it("stops cancelling sent Lunch if saving Tea fails", async () => {
  const { api, el, counter, basket } = await sentLunch();
  vi.mocked(api.sendCounterRound).mockRejectedValue({ code: "storage.disk_full" });
  counter.store.addProduct(
    { ...product, id: "tea", menuItemId: "tea", name: "Tea", unitPrice: "1.00" },
    "1",
  );
  await flush(el);
  pastEarlyPress();
  await userEvent.click(basket.cancelControl("dish-1")!);
  await flush(el, 8);
  expect(api.sendCounterRound).toHaveBeenCalledOnce();
  expect(counter.store.dirty).toBe(true);
  expect(api.getCancellation).not.toHaveBeenCalled();
});

it("a Counter order just sent offers Items, and paying them keeps the Counter on the order showing what is left", async () => {
  const { api, el, id, counter, payForItems, collectPath, left } = await sentLunch();
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  pastEarlyPress();
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el);

  const items = dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
    '[data-quiet-pay-way="items"]',
  )!;
  expect(items.disabled).toBe(false);
  expect(dialog(el)!.shadowRoot!.querySelector("[data-pay-items-reason]")).toBeNull();
  await choosePayWay(el, "items");
  expect(location.pathname).toBe(`${collectPath}/payment/items`);
  await pressPayDish(el, 1);
  await reviewItems(el);
  expect(location.pathname).toBe(`${collectPath}/payment/items-review`);
  await enterCash(el, "50");
  expect(location.pathname).toBe(`${collectPath}/payment/cash`);
  await press(el, "[data-pay-continue]");
  await flush(el, 6);

  expect(payForItems).toHaveBeenCalledOnce();
  expect(payForItems).toHaveBeenCalledWith(
    id,
    expect.objectContaining({ picks: [{ lineId: "dish-1" }], method: "cash", applied: "30.00" }),
    expect.anything(),
  );
  expect(api.takeBillPayment).not.toHaveBeenCalled();
  expect(counter.stage).toBe("collect");
  expect(counter.store.id).toBe(id);
  const screen = counterPaidScreen(el)!;
  await expect.poll(() => screen.subtitle).toContain(money("5.00"));
  expect(dialog(el)).toBeNull();
  expect(screen.querySelector("wt-dish-pick-row")?.label).toBe("Beer");
  expect(location.pathname).toBe(`${collectPath}/payment/receipt`);
  await userEvent.click(screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!);
  await expect.poll(() => dialog(el)?.balance).toEqual(left());
  expect(dialog(el)!.lines.map((row) => row.lineId)).toEqual(["dish-2"]);
  expect(location.pathname).toBe(`${collectPath}/payment/items`);
  await closeBillPay(el);
  expect(location.pathname).toBe(collectPath);
});

it("an unsent Counter order offers Items in its Pay window, with no reason", async () => {
  let id = "";
  const api = stubApi({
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
        { workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product },
      ],
    })),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    }),
    getBillBalance: vi.fn(async () =>
      balanceOf({ workingOrderId: id, total: "30.00", outstanding: "30.00" }),
    ),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  counter.store.addProduct(product, "1");
  await flush(el);
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el);

  const items = dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
    '[data-quiet-pay-way="items"]',
  )!;
  expect(items.disabled).toBe(false);
  expect(dialog(el)!.shadowRoot!.querySelector("[data-pay-items-reason]")).toBeNull();
  items.click();
  await flush(el);
  expect(dialog(el)!.shadowRoot!.querySelector("[data-pay-lines]")).not.toBeNull();
});

it("a sent Counter order in a mode that takes payment first shows Items barred in its Pay window before its balance is read", async () => {
  const id = "placed-order";
  const api = stubApi({
    listCounterWaiting: vi.fn().mockResolvedValue([
      {
        id,
        items: [],
        orderNumber: 7,
        label: null,
        status: "placed",
        total: "30.00",
        openedAt: "2026-11-10T10:00:00Z",
        settledAt: null,
        collectedAt: null,
        serviceMode: "prepay",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
        canHandOver: false,
        movableDishes: [],
      },
    ]),
    retrievePlacedOrder: vi.fn().mockResolvedValue({
      zoneId: null,
      serviceMode: "prepay",
      id,
      orderNumber: 7,
      revision: 0,
      label: null,
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      discounts: [],
      lines: [
        { workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product },
      ],
    }),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    }),
    getBillBalance: vi.fn(() => new Promise(() => {})),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  let counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  emit(counter, "pay-waiting-order", { id });
  await flush(el, 6);
  counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el);

  expect(dialog(el)!.balance).toBeNull();
  const items = dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
    '[data-quiet-pay-way="items"]',
  )!;
  expect(items.disabled).toBe(true);
  expect(
    dialog(el)!.shadowRoot!.querySelector("[data-pay-items-reason]")?.textContent?.trim(),
  ).toBe(t("bill_pay.items_barred_counter_prepay"));
  expect(api.retrievePlacedOrder).toHaveBeenCalledOnce();
  expect(api.getTabLines).toHaveBeenCalledOnce();
});

it.each([
  ["sent to the kitchen", true],
  ["not sent", false],
])(
  "a parked Counter order whose dish quantity changed after its Pay window closed, %s, lists the new quantity in Items",
  async (_, sendFirst) => {
    const id = "wo-1";
    let quantity = "1.000";
    let revision = 0;
    let sent = false;
    const stored = (status: "open" | "placed") => ({
      zoneId: null,
      serviceMode: "ticket_then_pay",
      id,
      orderNumber: 7,
      revision,
      label: null,
      expectedEdit: null,
      status,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      discounts: [],
      lines: [{ workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity, product }],
    });
    const api = stubApi({
      listWorkingOrders: vi.fn(async () =>
        sent
          ? []
          : [
              {
                zoneId: null,
                items: [],
                id,
                orderNumber: 7,
                label: null,
                counts: { ordered: 1, unsent: 1, held: 0, waiting: 0, ready: 0 },
                total: "30.00",
                outstanding: "30.00",
                hasPayments: false,
                partyId: null,
                billNumber: null,
                billName: null,
                openedAt: "2026-11-10T10:00:00Z",
                signals: [],
                serviceMode: "ticket_then_pay",
              },
            ],
      ),
      listCounterWaiting: vi.fn(async () =>
        sent
          ? [
              {
                id,
                items: [],
                orderNumber: 7,
                label: null,
                status: "placed",
                total: "60.00",
                openedAt: "2026-11-10T10:00:00Z",
                settledAt: null,
                collectedAt: null,
                serviceMode: "ticket_then_pay",
                counts: { ordered: 2, unsent: 0, held: 0, waiting: 2, ready: 0 },
                canHandOver: false,
                movableDishes: [],
              },
            ]
          : [],
      ),
      retrieveWorkingOrder: vi.fn(async () => stored("open")),
      retrievePlacedOrder: vi.fn(async () => stored("placed")),
      getTabLines: vi.fn(async () => ({
        revision,
        lines: [
          line({
            id: "dish-1",
            lineNo: 1,
            name: "Lunch",
            quantity,
            unitPriceGross: "30.00",
            ...(sent ? {} : { sentAt: null, firedAt: null, state: null }),
          }),
        ],
      })),
      updateWorkingOrder: vi.fn(async (_id: string, body: { lines: { quantity: string }[] }) => {
        quantity = Number(body.lines[0]!.quantity).toFixed(3);
        revision += 1;
        return { revision };
      }),
      placeOrder: vi.fn(async () => {
        sent = true;
        return { id, status: "placed" };
      }),
      getBillBalance: vi.fn(async () =>
        balanceOf({
          workingOrderId: id,
          status: sent ? "placed" : "open",
          total: quantity === "1.000" ? "30.00" : "60.00",
          outstanding: quantity === "1.000" ? "30.00" : "60.00",
        }),
      ),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
    await flush(el);
    const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    emit(counter, "retrieve-order", { id });
    await flush(el, 6);
    const pay = async () => {
      const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
      await tender.updateComplete;
      pastEarlyPress();
      tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
      await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
      await flush(el);
    };
    await pay();
    expect(dialog(el)!.lines.map((row) => [row.lineId, row.quantity])).toEqual([["dish-1", "1"]]);
    emit(dialog(el)!, "bill-pay-close");
    await expect.poll(() => dialog(el)).toBeNull();

    counter.store.setLineQuantity(0, "2");
    await flush(el);
    if (sendFirst) {
      emit(counter, "place-order");
      await flush(el, 6);
      await reopenSentOrder(el, id);
      expect(api.placeOrder).toHaveBeenCalledWith(id, null);
      expect(counter.stage).toBe("collect");
    }
    await pay();

    expect(dialog(el)!.lines.map((row) => [row.lineId, row.quantity])).toEqual([["dish-1", "2"]]);
    expect(api.getTabLines).toHaveBeenCalledTimes(2);
    expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();
    expect(api.retrievePlacedOrder).toHaveBeenCalledTimes(sendFirst ? 1 : 0);
  },
);

it("a parked Counter order with an invoice choice reads its dishes once across two Pay windows", async () => {
  const id = "wo-1";
  let choiceRevision = 0;
  const api = stubApi({
    getTill: vi
      .fn()
      .mockResolvedValue({ ...till, orderFlow: "ticket_then_pay", fullInvoices: true }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [] }),
    retrieveWorkingOrder: vi.fn(async () => ({
      zoneId: null,
      serviceMode: "ticket_then_pay",
      id,
      orderNumber: 7,
      revision: 0,
      label: null,
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      discounts: [],
      lines: [
        { workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product },
      ],
    })),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [
        line({
          id: "dish-1",
          lineNo: 1,
          name: "Lunch",
          unitPriceGross: "30.00",
          sentAt: null,
          firedAt: null,
        }),
      ],
    }),
    setOrderInvoiceChoice: vi.fn(async () => ({ revision: ++choiceRevision })),
    getBillBalance: vi.fn(async () =>
      balanceOf({ workingOrderId: id, total: "30.00", outstanding: "30.00" }),
    ),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  emit(counter, "retrieve-order", { id });
  await flush(el, 6);
  emit(counter, "choose-invoice");
  await flush(el);
  emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
    delivery: { medium: "receipt" },
    recipient: {
      countryCode: "ES",
      address: "1 Main Street",
      legalName: "Example Guest",
      taxId: "12345678Z",
    },
    invoiceType: "F1",
  });
  await flush(el);
  for (let press = 0; press < 2; press++) {
    const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
    await tender.updateComplete;
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await flush(el);
    expect(dialog(el)!.lines.map((row) => row.lineId)).toEqual(["dish-1"]);
    emit(dialog(el)!, "bill-pay-close");
    await expect.poll(() => dialog(el)).toBeNull();
  }

  expect(api.setOrderInvoiceChoice).toHaveBeenCalledTimes(2);
  expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls[1]![1]).toMatchObject({ revision: 1 });
  expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();
  expect(api.getTabLines).toHaveBeenCalledOnce();
});

it("keeps charging the box's total once Pay saves only the invoice choice of a retrieved Counter order", async () => {
  const id = "wo-1";
  const coffee = { ...product, unitPrice: "1.50" };
  const api = stubApi({
    getTill: vi
      .fn()
      .mockResolvedValue({ ...till, orderFlow: "ticket_then_pay", fullInvoices: true }),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [] }),
    retrieveWorkingOrder: vi.fn(async () => ({
      zoneId: null,
      serviceMode: "ticket_then_pay",
      id,
      orderNumber: 7,
      revision: 3,
      // Two at 1.50 add up to 3.00; the box's figure is 2.70.
      total: "2.70",
      label: null,
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 3 },
      discounts: [],
      lines: [
        {
          workingOrderLineId: "dish-1",
          menuItemId: "offer-meal",
          quantity: "2.000",
          product: coffee,
        },
      ],
    })),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 3,
      lines: [
        line({
          id: "dish-1",
          lineNo: 1,
          name: "Lunch",
          quantity: "2.000",
          unitPriceGross: "1.50",
          sentAt: null,
          firedAt: null,
        }),
      ],
    }),
    setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 4 }),
    getBillBalance: vi.fn(async () =>
      balanceOf({ workingOrderId: id, total: "2.70", outstanding: "2.70" }),
    ),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  emit(counter, "retrieve-order", { id });
  await flush(el, 6);
  expect(counter.store.total).toBe("2.70");
  emit(counter, "choose-invoice");
  await flush(el);
  emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
    delivery: { medium: "receipt" },
    recipient: {
      countryCode: "ES",
      address: "1 Main Street",
      legalName: "Example Guest",
      taxId: "12345678Z",
    },
    invoiceType: "F1",
  });
  await flush(el);
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el);

  expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
  expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls[0]![1]).toMatchObject({ revision: 3 });
  expect(counter.store.revision).toBe(4);
  expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();
  expect(counter.store.total).toBe("2.70");
});

it("a Counter order sent after another order was parked lists its own dishes in Items, not the parked one's", async () => {
  let id = "";
  let sent = false;
  const stored = (orderId: string, lineId: string) => ({
    zoneId: null,
    serviceMode: "ticket_then_pay",
    id: orderId,
    orderNumber: orderId === "wo-1" ? 5 : 7,
    revision: 0,
    label: null,
    expectedEdit: null,
    kitchenNote: { scope: { workingOrderId: orderId }, note: null, revision: 0, ownerRevision: 0 },
    discounts: [],
    lines: [{ workingOrderLineId: lineId, menuItemId: "offer-meal", quantity: "1.000", product }],
  });
  const api = stubApi({
    retrieveWorkingOrder: vi.fn(async () => stored("wo-1", "parked-dish")),
    parkOrder: vi.fn(async (request: { id: string }) => {
      id = request.id;
      return { id, orderNumber: 7, serviceMode: "ticket_then_pay" };
    }),
    getKitchenNote: vi.fn(async () => ({
      scope: { workingOrderId: id },
      note: null,
      revision: 0,
      ownerRevision: 0,
    })),
    listCounterWaiting: vi.fn(async () =>
      sent
        ? [
            {
              id,
              items: [],
              orderNumber: 7,
              label: null,
              status: "placed",
              total: "30.00",
              openedAt: "2026-11-10T10:00:00Z",
              settledAt: null,
              collectedAt: null,
              serviceMode: "ticket_then_pay",
              counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
              canHandOver: false,
              movableDishes: [],
            },
          ]
        : [],
    ),
    placeOrder: vi.fn(async () => {
      sent = true;
      return { id, status: "placed" };
    }),
    retrievePlacedOrder: vi.fn(async () => stored(id, "sent-dish")),
    getTabLines: vi.fn(async (orderId: string) => ({
      revision: 0,
      lines: [
        line({
          id: orderId === "wo-1" ? "parked-dish" : "sent-dish",
          lineNo: 1,
          name: "Lunch",
          unitPriceGross: "30.00",
        }),
      ],
    })),
    getBillBalance: vi.fn(async () =>
      balanceOf({ workingOrderId: id, status: "placed", total: "30.00", outstanding: "30.00" }),
    ),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  emit(counter, "retrieve-order", { id: "wo-1" });
  await flush(el, 6);
  expect(counter.store.id).toBe("wo-1");
  emit(counter, "park-order", { label: counter.store.label });
  await flush(el, 6);
  expect(counter.store.lines).toEqual([]);
  counter.store.addProduct(product, "1");
  await flush(el);
  emit(counter, "place-order");
  await flush(el, 6);
  await reopenSentOrder(el, id);
  expect(counter.stage).toBe("collect");
  expect(counter.store.id).toBe(id);
  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  pastEarlyPress();
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el);

  expect(dialog(el)!.lines.map((row) => row.lineId)).toEqual(["sent-dish"]);
});

/** A Counter order sent to the kitchen in a zone that pays after sending, with no receipt, opened
 * from Waiting with Lunch and Beer on it; Waiting answers what the server lists after `paid`. */
async function sentWaitingOrder(
  paid: () => "no" | "pending" | "items" | "whole" | "handed-over",
  overrides: Record<string, unknown> = {},
  entry?: "overpaid" | "waiting" | "new" | "ready" | "moved" | "ready-printed" | "preparing",
  smallScreen = false,
  keepsSetMenu = false,
  additions?: { saved: boolean },
) {
  let id = "placed-order";
  const split = () => paid() === "items" || paid() === "pending";
  const zoneId = entry === undefined ? null : "bar-de-abajo";
  const overpaid = entry === "overpaid";
  const ready = overpaid || entry === "ready" || entry === "moved" || entry === "ready-printed";
  const beerProduct = {
    ...product,
    id: "beer",
    menuItemId: "offer-beer",
    name: "Beer",
    unitPrice: "5.00",
  };
  const lunch = line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" });
  const beer = line({ id: "dish-2", lineNo: 2, name: "Beer", unitPriceGross: "5.00" });
  const menu = line({
    id: "daily-1",
    lineNo: 3,
    name: "Daily menu",
    productId: null,
    unitPriceGross: "5.00",
  });
  const setMenus = {
    ...menuBill,
    setMenus: [{ ...menuBill.setMenus[0]!, lineNo: menu.lineNo }],
    dishes: [{ ...menuBill.dishes[0]!, lineId: beer.id, priceCents: 0 }],
  };
  const remaining = keepsSetMenu ? [{ ...beer, unitPriceGross: "0.00" }, menu] : [beer];
  const row = (over: Record<string, unknown>) => ({
    id,
    items: [],
    zoneId,
    orderNumber: 7,
    label: null,
    status: "placed",
    total: "35.00",
    openedAt: "2026-11-10T10:00:00Z",
    settledAt: null,
    collectedAt: null,
    serviceMode: "ticket_then_pay",
    counts: {
      ordered: 2,
      unsent: 0,
      held: 0,
      waiting: ready ? 0 : 2,
      ready: ready ? 2 : 0,
    },
    canHandOver: false,
    movableDishes: [],
    ...(entry === "ready-printed" ? { invoiceNumber: "A/9" } : {}),
    ...over,
  });
  const waiting = () => {
    const now = paid();
    if (now === "handed-over") return [];
    if (now === "whole")
      return [
        row({
          status: "settled",
          settledAt: "2026-11-10T10:05:00Z",
          canHandOver: ready || entry === "preparing",
          ...(entry === "preparing"
            ? { counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 2 } }
            : {}),
        }),
      ];
    if (now === "no" && additions?.saved)
      return [
        row({ total: "40.00", counts: { ordered: 3, unsent: 1, held: 0, waiting: 2, ready: 0 } }),
      ];
    if (now === "no") return overpaid || entry === "moved" ? [] : [row({})];
    return [
      row({ total: "5.00", counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 } }),
      row({
        id: "wo-paid",
        orderNumber: 8,
        formerOrderNumbers: [7],
        status: now === "pending" ? "placed" : "settled",
        total: "30.00",
        settledAt: now === "pending" ? null : "2026-11-10T10:05:00Z",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
      }),
    ];
  };
  const api = stubApi({
    ...(ready || entry === "preparing"
      ? {
          getDeviceZones: vi.fn().mockResolvedValue({
            ...deviceZonesFixture(["terrace", "bar-de-abajo"], ["z1"], null),
            startingZoneId: "z1",
          }),
          listZoneOffers: vi.fn(async (zoneId: string) => ({
            ...offers,
            context: { ...offers.context, zoneId },
          })),
        }
      : {}),
    getFindBill: vi.fn(async () => ({
      workingOrderId: id,
      partyId: null,
      edit: { editorVersion: 2, draftId: null, draftRevision: null, billId: id },
    })),
    listCounterWaiting: vi.fn(async () => waiting()),
    ...(overpaid || entry === "moved"
      ? {
          listWorkingOrders: vi.fn(async () =>
            paid() === "no"
              ? [
                  {
                    ...row(overpaid ? { status: undefined, label: "Ana" } : {}),
                    partyId: null,
                    billNumber: null,
                    billName: null,
                    sentAt: "2026-11-10T10:01:00Z",
                    signals: [],
                    outstanding: overpaid ? "-5.00" : "35.00",
                    hasPayments: overpaid,
                  },
                ]
              : [],
          ),
        }
      : {}),
    parkOrder: vi.fn(async (request: { id: string }) => {
      id = request.id;
      return { id, orderNumber: 7 };
    }),
    retrievePlacedOrder: vi.fn(async () => ({
      zoneId,
      serviceMode: "ticket_then_pay",
      id,
      orderNumber: 7,
      revision: split() ? 1 : 0,
      canAddRound: !!additions,
      setMenus: keepsSetMenu ? setMenus : undefined,
      label: null,
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      discounts: [],
      lines: (split()
        ? []
        : [{ workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product }]
      ).concat([
        {
          workingOrderLineId: "dish-2",
          menuItemId: entry === "new" || additions ? beerProduct.menuItemId : product.menuItemId,
          quantity: "1.000",
          product: entry === "new" || additions ? beerProduct : product,
        },
        ...(additions?.saved
          ? [
              {
                workingOrderLineId: "extra",
                menuItemId: beerProduct.menuItemId,
                quantity: "1",
                product: beerProduct,
              },
            ]
          : []),
      ]),
    })),
    getTabLines: vi.fn(async (): Promise<TabLines> => ({
      revision: split() ? 1 : 0,
      lines: split()
        ? remaining
        : [
            lunch,
            ...remaining,
            ...(additions?.saved
              ? [{ ...beer, id: "extra", lineNo: 3, sentAt: null, firedAt: null, state: null }]
              : []),
          ],
      receiptTradingName: null,
    })),
    getBillBalance: vi.fn(async () =>
      split()
        ? balanceOf({ workingOrderId: id, status: "placed", total: "5.00", outstanding: "5.00" })
        : balanceOf({
            workingOrderId: id,
            status: overpaid || entry === "moved" ? "open" : "placed",
            total: "35.00",
            outstanding: "35.00",
          }),
    ),
    ...overrides,
  });
  if (overpaid || entry === "new" || entry === "moved")
    api.retrieveWorkingOrder = api.retrievePlacedOrder;
  const sessionActivity = new SessionActivity();
  const configure = vi.spyOn(sessionActivity, "configure");
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen, sessionActivity });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: overpaid ? ["payment.take"] : [],
  });
  await flush(el);
  if (entry !== undefined) {
    expect(el.shadowRoot!.querySelector("till-floor-screen")?.checkVisibility()).toBe(true);
    emit(shell(el), "counter-zone-selected", { zoneId: "bar-de-abajo", counterFloor: true });
    await flush(el);
  }
  let counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  if (entry === "new") {
    const overview = counter.shadowRoot!.querySelector("till-counter-floor")!;
    await userEvent.click(overview.shadowRoot!.querySelector<HTMLElement>(".new-order wt-button")!);
    counter.store.addProduct(product, "1");
    counter.store.addProduct(beerProduct, "1");
  } else if (additions && ready) {
    emit(counter, "pay-waiting-order", {
      id,
      openOnly: true,
      ready: true,
      serviceMode: "ticket_then_pay",
    });
  } else if (entry === "preparing") {
    await page
      .getByRole("button", {
        name: additions?.saved ? /No\. 7.*not paid.*not sent/i : /^No\. 7.*not paid$/i,
      })
      .click();
  } else if (overpaid) {
    await page.getByRole("button", { name: "Handed over #7" }).click({ timeout: 2000 });
  } else if (ready) {
    await page.getByRole("button", { name: /^Pay .+ #7$/ }).click();
  } else emit(counter, "pay-waiting-order", { id });
  await flush(el, 6);
  counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  if (overpaid || additions || entry === "ready-printed") return { el, api, configure };
  if (entry !== "moved") {
    const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
    await tender.updateComplete;
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  }
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el);
  return { el, api, configure };
}

it("offers Refund and Keep at Handed over for a closed overpaid order", async () => {
  const { el, api } = await sentWaitingOrder(
    () => "no",
    {
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          workingOrderId: "placed-order",
          status: "settled",
          total: "35.00",
          received: "40.00",
          outstanding: "0.00",
          overpaid: "5.00",
          payments: [paymentOf({ applied: "40.00" })],
        }),
      ),
    },
    "overpaid",
  );
  expect(api.getBillBalance).toHaveBeenCalledWith("placed-order", expect.anything());
  const sheet = el.shadowRoot!.querySelector("[data-hand-over-overpaid]");
  expect(sheet).toBeVisible();
  expect(sheet!.querySelector("[data-give-back]")).toBeVisible();
  expect(sheet!.querySelector("[data-give-back]")!.textContent!.trim()).toBe("Refund €5.00");
  expect(sheet!.querySelector("[data-keep-as-tip]")?.textContent?.trim()).toBe("Keep €5.00 as tip");
});

it("asks about the excess before handing over an overpaid Ready order", async () => {
  let state: "no" | "whole" | "handed-over" = "no";
  const workingOrderId = "placed-order";
  const { el, api } = await sentWaitingOrder(
    () => state,
    {
      getBillBalance: vi.fn(async () =>
        balanceOf({
          workingOrderId,
          status: "open",
          total: "35.00",
          received: "40.00",
          outstanding: "0.00",
          overpaid: "5.00",
          payments: [paymentOf({ applied: "40.00" })],
        }),
      ),
      keepOverpaidAsTip: vi.fn(async () => {
        state = "whole";
        return balanceOf({ workingOrderId, status: "settled", tips: "5.00" });
      }),
      markCollected: vi.fn(async () => {
        state = "handed-over";
      }),
    },
    "overpaid",
  );
  const sheet = el.shadowRoot!.querySelector("[data-hand-over-overpaid]")!;
  expect(sheet.querySelector("h2")?.textContent).toBe("Hand over Ana’s order");
  expect(sheet.textContent).toContain("This order is overpaid");
  expect(sheet.querySelector("[data-give-back]")).not.toBeNull();
  expect(api.markCollected).not.toHaveBeenCalled();
  sheet.querySelector<HTMLElement>("[data-keep-as-tip]")!.click();
  await expect.poll(() => state).toBe("handed-over");
  expect(api.keepOverpaidAsTip).toHaveBeenCalledWith(
    workingOrderId,
    expect.any(String),
    { overpaid: "5.00" },
    expect.anything(),
  );
  expect(api.markCollected).toHaveBeenCalledOnce();
});

it.each(["ready", "moved"] as const)(
  "hands over the %s order after taking its full payment",
  async (entry) => {
    let state: "no" | "whole" | "handed-over" = "no";
    const id = "placed-order";
    const receipt = invoiceOf("35.00");
    const markCollected = vi.fn(async () => {
      state = "handed-over";
    });
    const { el, api } = await sentWaitingOrder(
      () => state,
      {
        takeBillPayment: vi.fn(async () => {
          state = "whole";
          return takenOf(
            { applied: "35.00", tendered: "35.00", change: "0.00" },
            {
              workingOrderId: id,
              status: "settled",
              total: "35.00",
              received: "35.00",
              outstanding: "0.00",
            },
            receipt,
          );
        }),
        previewBillPayment: vi.fn().mockResolvedValue(cash("35.00", "0.00")),
        markCollected,
      },
      entry,
    );
    const readWaiting = vi.mocked(api.listCounterWaiting).getMockImplementation()!;
    const stale = await readWaiting();
    const fresh = deferred<CounterWaitingOrder[]>();
    let whilePaid = 0;
    vi.mocked(api.listCounterWaiting).mockImplementation((options) =>
      state !== "whole"
        ? readWaiting(options)
        : ++whilePaid === 1
          ? fresh.promise
          : Promise.resolve(stale),
    );
    await enterCash(el, "35");
    await takeBillPaymentFromDialog(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result)
      .toEqual(receipt);
    if (entry === "ready") await expect.poll(() => whilePaid).toBeGreaterThan(1);
    fresh.resolve(await readWaiting());
    await expect.poll(() => markCollected.mock.calls.length).toBe(1);
    expect(markCollected).toHaveBeenCalledWith(id, expect.any(String), {
      signal: expect.any(AbortSignal),
    });
    await expect.poll(() => waitingShown(el)).toEqual([]);
  },
);

it.each(["cash", "reader"] as const)(
  "hands over a printed Ready order after confirmed %s payment",
  async (method) => {
    let state: "no" | "whole" | "handed-over" = "no";
    const receipt = invoiceOf("35.00");
    const captured = deferred<void>();
    const settle = async () => {
      await captured.promise;
      state = "whole";
      return receipt;
    };
    const { el, api } = await sentWaitingOrder(
      () => state,
      {
        getTill: vi.fn().mockResolvedValue({
          ...till,
          cardProvider: "simulator",
          capabilities: [...till.capabilities, "integrated-card-payment"],
        }),
        collectOrder: vi.fn(settle),
        pay: vi.fn(async () => ({ outcome: "captured", ticket: await settle() })),
        markCollected: vi.fn(async () => {
          state = "handed-over";
        }),
      },
      "ready-printed",
    );
    const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
    const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
    const send = method === "cash" ? api.collectOrder : api.pay;
    if (method === "cash") {
      await userEvent.click(tender.shadowRoot!.querySelector<HTMLElement>(".pay")!);
      await expect.poll(() => tender.shadowRoot!.querySelector("till-numeric-pad")).not.toBeNull();
      await pressCashKeys(tender, ["3", "5"]);
      await pressCashFoot(tender);
    } else {
      pastEarlyPress();
      await userEvent.click(tender.shadowRoot!.querySelector<HTMLElement>(".pay-card")!);
      const approve = () =>
        tender.shadowRoot!.querySelector<HTMLElement>("[data-demo-reader-captured]");
      await expect.poll(approve).not.toBeNull();
      await userEvent.click(approve()!);
    }
    await expect.poll(() => vi.mocked(send).mock.calls.length).toBe(1);
    expect(api.markCollected).not.toHaveBeenCalled();
    captured.resolve();
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result)
      .toEqual(receipt);
    await expect
      .poll(() => vi.mocked(api.markCollected).mock.calls.map(([id]) => id))
      .toEqual(["placed-order"]);
    await expect.poll(() => waitingShown(el)).toEqual([]);
  },
);

it.each([
  { entry: "preparing", reason: "payment started from Preparing", attempts: 0 },
  { entry: "ready", reason: "hand-over was refused", attempts: 1 },
  { entry: "ready", reason: "another round is still preparing", attempts: 0 },
] as const)(
  "keeps Paid usable and the paid order on the list when $reason",
  async ({ entry, reason, attempts }) => {
    let state: "no" | "whole" = "no";
    const receipt = invoiceOf("35.00");
    const { el, api } = await sentWaitingOrder(
      () => state,
      {
        takeBillPayment: vi.fn(async () => {
          state = "whole";
          return takenOf(
            { applied: "35.00", tendered: "35.00" },
            { workingOrderId: "placed-order", status: "settled", outstanding: "0.00" },
            receipt,
          );
        }),
        previewBillPayment: vi.fn().mockResolvedValue(cash("35.00", "0.00")),
        markCollected: vi.fn().mockRejectedValue({ code: "device.forbidden_action" }),
      },
      entry,
    );
    if (reason === "another round is still preparing") {
      const readWaiting = vi.mocked(api.listCounterWaiting).getMockImplementation()!;
      vi.mocked(api.listCounterWaiting).mockImplementation(async (options) =>
        (await readWaiting(options)).map((row) =>
          row.status === "settled"
            ? { ...row, counts: { ordered: 3, unsent: 0, held: 0, waiting: 1, ready: 2 } }
            : row,
        ),
      );
    }
    await enterCash(el, "35");
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => waitingShown(el)).toEqual([[7, "settled", "35.00"]]);
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result).toEqual(
      receipt,
    );
    await flush(el);
    expect(api.markCollected).toHaveBeenCalledTimes(attempts);
  },
);

it("hands over a Ready order only after cash and card together pay the full amount", async () => {
  let state: "no" | "whole" | "handed-over" = "no";
  const id = "placed-order";
  const receipt = invoiceOf("35.00");
  const start = balanceOf({
    workingOrderId: id,
    status: "placed",
    total: "35.00",
    outstanding: "35.00",
  });
  let balance = start;
  const { el, api } = await sentWaitingOrder(
    () => state,
    {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "simulator",
        capabilities: [...till.capabilities, "integrated-card-payment"],
      }),
      getBillBalance: vi.fn(async () => balance),
      previewBillPayment: vi.fn(async (_id: string, { method }: BillPaymentAsk) =>
        method === "cash" ? cash("10.00", "0.00") : { ...cash("25.00", "0.00"), charged: "25.00" },
      ),
      takeBillPayment: vi.fn(async (_id: string, asked: BillPaymentRequest) => {
        const first = asked.method === "cash";
        const payment = first
          ? paymentOf({ applied: "10.00", tendered: "10.00" })
          : paymentOf({ id: "reader-payment", method: "card", entry: "reader", applied: "25.00" });
        balance = first
          ? { ...start, received: "10.00", outstanding: "25.00", payments: [payment] }
          : {
              ...balance,
              status: "settled",
              received: "35.00",
              outstanding: "0.00",
              payments: [...balance.payments, payment],
            };
        if (first) return takenOf(payment, balance);
        state = "whole";
        return takenOf(payment, balance, receipt);
      }),
      markCollected: vi.fn(async () => {
        state = "handed-over";
      }),
    },
    "ready",
  );
  await choosePayWay(el, "contribution");
  await type(el, "amount", "10");
  await type(el, "tendered", "10");
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => inDialog(el, "till-paid-screen")).toBeVisible();
  expect(dialog(el)?.balance?.outstanding).toBe("25.00");
  expect(api.markCollected).not.toHaveBeenCalled();
  await press(el, "[data-pay-rest]");
  await type(el, "amount", "25");
  await takeBillPaymentFromDialog(el);
  await press(el, "[data-demo-reader-captured]");
  expect(vi.mocked(api.takeBillPayment).mock.calls.map(([, request]) => request.method)).toEqual([
    "cash",
    "card",
  ]);
  await expect
    .poll(() => el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result)
    .toEqual(receipt);
  await expect.poll(() => waitingShown(el)).toEqual([]);
  expect(api.markCollected).toHaveBeenCalledOnce();
});

it("goes Back from Counter Pay to collect, then to the waiting order list", async () => {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(390, 844);
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  const { el, api } = await sentWaitingOrder(() => "no");
  const counter = () => el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  const collectPath = location.pathname.replace(/\/payment\/pay$/, "");
  expect(collectPath).toMatch(/\/collect\/placed-order$/);
  expect(location.pathname).toBe(`${collectPath}/payment/pay`);
  expect(push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname)).toEqual(
    expect.arrayContaining([collectPath, `${collectPath}/payment/pay`]),
  );
  const counterPath = collectPath.replace(/\/collect\/placed-order$/, "");
  push.mockClear();

  history.back();
  await expect.poll(() => dialog(el)).toBeNull();
  expect(location.pathname).toBe(collectPath);
  expect(counter().stage).toBe("collect");
  expect(counter().store.id).toBe("placed-order");
  expect(push).not.toHaveBeenCalled();
  emit(shell(el), "find-bill");
  const find = () => el.shadowRoot!.querySelector("till-find-bill-screen");
  await expect.poll(find).not.toBeNull();
  history.back();
  await expect.poll(find).toBeNull();
  expect(location.pathname).toBe(collectPath);
  expect(counter().stage).toBe("collect");
  push.mockClear();

  history.back();
  await expect.poll(() => counter()?.stage).toBe("order");
  expect(location.pathname).toBe(counterPath);
  expect(counter().store.lineCount).toBe(0);
  expect(counter().counterWaiting.map(({ id }) => id)).toContain("placed-order");
  expect(push).not.toHaveBeenCalled();
  expect(api.retrievePlacedOrder).toHaveBeenCalledTimes(1);
  expect(api.takeBillPayment).not.toHaveBeenCalled();

  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => replace.mockRestore());
  history.forward();
  await expect.poll(() => replace.mock.calls.length).toBeGreaterThan(0);
  expect(location.pathname).toBe(counterPath);
  expect(counter().stage).toBe("order");
});

it("goes Back from the sent order to the Counter list", async () => {
  const zones = deviceZonesFixture(["terrace", "bar-de-abajo"], ["z1"], null);
  const { el, api } = await sentWaitingOrder(
    () => "no",
    {
      getDeviceZones: vi.fn().mockResolvedValue({ ...zones, startingZoneId: "z1" }),
      listZoneOffers: vi.fn(async (zoneId: string) => ({
        ...offers,
        context: { ...offers.context, zoneId },
      })),
    },
    "waiting",
  );
  history.back();
  await expect.poll(() => dialog(el)).toBeNull();
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  vi.mocked(api.retrievePlacedOrder).mockRejectedValueOnce(
    new Error("Could not load another order"),
  );
  emit(counter, "pay-waiting-order", { id: "another-order" });
  const notice = () => appRefusal(el)?.textContent ?? "";
  await expect.poll(notice).toContain(t("waiting.pay_error"));
  counter.backToCounter();
  await expect.poll(() => counter.shadowRoot!.querySelector("till-counter-floor")).not.toBeNull();
  expect(notice()).not.toContain(t("waiting.pay_error"));
  expect(location.pathname).toBe("/app/tabs/counter/zone/bar-de-abajo");
  expect(counter.counterWaiting.map(({ id }) => id)).toContain("placed-order");
});

it("shows the full Counter zone name on the shared Back button at phone width", async () => {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(390, 844);
  const zones = deviceZonesFixture(["z1"]);
  zones.zones[0]!.name = "Downstairs bar";
  const { el } = await sentWaitingOrder(() => "no", {
    getDeviceZones: vi.fn().mockResolvedValue(zones),
  });
  const label = inDialog(el, "wt-top-bar")!.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
  expect(label.textContent).toBe("Counter · Downstairs bar");
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
});

it("checks Charge again before sending and looks up the exact unanswered payment", async () => {
  const allocation = (amount: string) => ({
    ...cash(amount, "0.00"),
    change: null,
    charged: amount,
  });
  const previewBillPayment = vi
    .fn()
    .mockResolvedValueOnce(allocation("35.00"))
    .mockResolvedValue(allocation("32.00"));
  const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const { el, api } = await sentWaitingOrder(() => "no", {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "simulator",
      capabilities: [...till.capabilities, "integrated-card-payment"],
      activeReaders: [],
    }),
    previewBillPayment,
    takeBillPayment,
    checkBillReaderPayment: vi.fn().mockResolvedValue(undefined),
  });
  const charge = () => inDialog(el, "[data-quiet-pay-card]");
  await expect.poll(() => text(charge())).toContain(money("35.00"));
  await press(el, "[data-quiet-pay-card]");
  expect(inDialog(el, "till-card-waiting")).toHaveProperty("amount", money("35.00"));
  expect(takeBillPayment).not.toHaveBeenCalled();
  await press(el, "[data-demo-reader-captured]");
  await expect.poll(() => text(charge())).toContain(money("32.00"));
  expect(takeBillPayment).not.toHaveBeenCalled();

  await press(el, "[data-quiet-pay-card]");
  expect(inDialog(el, "till-card-waiting")).toHaveProperty("amount", money("32.00"));
  await press(el, "[data-demo-reader-attempting]");
  await expect.poll(() => takeBillPayment.mock.calls.length).toBeGreaterThan(0);
  const first = takeBillPayment.mock.calls[0]!;
  expect(first[1]).toMatchObject({
    method: "card",
    entry: "reader",
    applied: "32.00",
    simulationOutcome: "attempting",
  });
  await expect
    .poll(() => text(inDialog(el, "[data-pay-confirm]")), { timeout: 10_000 })
    .toBe(t("bill_pay.recheck"));
  expectReaderChecks(api, 1);
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => vi.mocked(api.checkBillReaderPayment).mock.calls.length).toBe(2);
  expectReaderChecks(api, 2);
});

it.each([
  ["opens Paid and prints once", "35.00", "0.00"],
  ["opens no Paid and prints nothing", "34.00", "1.00"],
])("%s when Check again after Back finds %s in", async (_, received, outstanding) => {
  const id = "placed-order";
  let balance = balanceOf({ workingOrderId: id, total: "35.00", outstanding: "35.00" });
  const answer = (state: "pending" | "received", over: Partial<BillBalance>) => {
    const { submissionId } = vi.mocked(api.takeBillPayment).mock.calls[0]![1];
    const payment = cardPaymentOf({ submissionId, applied: "35.00", state });
    balance = { ...balance, outstanding: "0.00", ...over, payments: [payment] };
    return { outcome: state === "pending" ? "timeout" : state, payment, balance };
  };
  const printReceipt = vi.fn().mockResolvedValue(undefined);
  const { el, api } = await sentWaitingOrder(() => "no", {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "stripe_terminal",
      capabilities: [...till.capabilities, "print-receipt", "integrated-card-payment"],
      activeReaders: [SECOND_READER],
      defaultReaderId: SECOND_READER.id,
    }),
    getDeviceEquipment: vi.fn().mockResolvedValue({
      roles: [roleOf("card_terminal", SECOND_READER, [SECOND_READER])],
    }),
    previewBillPayment: vi
      .fn()
      .mockResolvedValue({ ...cash("35.00", "0.00"), change: null, charged: "35.00" }),
    getBillBalance: vi.fn(async () => balance),
    takeBillPayment: vi.fn(async () => answer("pending", { reserved: "35.00" })),
    checkBillReaderPayment: vi.fn(async () =>
      answer("received", { received, outstanding, reserved: "0.00", status: "settled" }),
    ),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("35.00")),
    printReceipt,
  });
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await closeBillPay(el);
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!.shadowRoot!;
  const foot = counter.querySelector("till-tender-pay")!.shadowRoot!;
  foot.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await expect
    .poll(() => dialog(el) && text(inDialog(el, "[data-quiet-pay-card]")))
    .toBe(t("bill_pay.recheck"));
  await press(el, "[data-quiet-pay-card]");
  if (outstanding !== "0.00") {
    await expect.poll(() => dialog(el) && inDialog(el, "[data-pay-reserved]")).toBeNull();
    await flush(el);
    expect(counterPaidScreen(el)).toBeFalsy();
    expect(dialog(el)).toBeTruthy();
    expect(printReceipt).not.toHaveBeenCalled();
    return;
  }
  await expect.poll(() => counterPaidScreen(el)).toBeTruthy();
  expect(dialog(el)).toBeNull();
  emit(el.shadowRoot!.querySelector("till-settlement-document-dialog")!, "settlement-close");
  await flush(el);
  expect(printReceipt).toHaveBeenCalledExactlyOnceWith(id, OWED_PRINT);
  expectReaderChecks(api, 1);
});

it("keeps the current Counter amount when the previous choice answers late", async () => {
  let answer!: (preview: ReturnType<typeof cash>) => void;
  const held = new Promise<ReturnType<typeof cash>>((resolve) => (answer = resolve));
  const previewBillPayment = vi
    .fn()
    .mockReturnValueOnce(held)
    .mockResolvedValue(cash("12.00", "0.00"));
  const { el, api } = await sentWaitingOrder(() => "no", { previewBillPayment });
  await expect.poll(() => previewBillPayment.mock.calls.length).toBe(1);

  await choosePayWay(el, "contribution");
  await type(el, "amount", "12");
  const amount = () => text(inDialog(el, "[data-quiet-pay-amount]"));
  await expect
    .poll(() => inDialog(el, "[data-amount-receipt] wt-segmented-control"))
    .toHaveProperty("value", "part");
  await reviewAmount(el);
  await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
  expect(amount()).toBe(money("12.00"));
  answer(cash("35.00", "0.00"));
  await flush(el);
  expect(amount()).toBe(money("12.00"));
  expect(inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
  expect(api.takeBillPayment).not.toHaveBeenCalled();
});

function redrawSavedCounterBasket(el: TillApp): void {
  const { store } = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  store.adoptSaved([...store.lines], store.revision + 1);
  el.requestUpdate();
}

it("checks the reloaded Counter basket while an earlier quote is out", async () => {
  let answer!: (preview: ReturnType<typeof cash>) => void;
  const held = new Promise<ReturnType<typeof cash>>((resolve) => (answer = resolve));
  const previewBillPayment = vi
    .fn()
    .mockReturnValueOnce(held)
    .mockResolvedValue(cash("12.00", "0.00"));
  const { el } = await sentWaitingOrder(() => "no", { previewBillPayment });
  await expect.poll(() => previewBillPayment.mock.calls.length).toBe(1);
  redrawSavedCounterBasket(el);
  answer(cash("40.00", "0.00"));
  await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("12.00"));
  expect(previewBillPayment).toHaveBeenCalledTimes(2);
});

it("drops Charge after the Counter basket reloads during the kitchen check", async () => {
  let finish!: () => void;
  const held = new Promise<void>((resolve) => (finish = resolve));
  const askOrderDeadEnds = vi.fn(async () => {
    await held;
    return { sends: false, deadEnds: [], stations: [] };
  });
  const { el, api } = await sentWaitingOrder(() => "no", {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "simulator",
      capabilities: [...till.capabilities, "integrated-card-payment"],
    }),
    previewBillPayment: vi.fn().mockResolvedValue({ ...cash("35.00", "0.00"), charged: "35.00" }),
    askOrderDeadEnds,
  });
  await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
  const before = dialog(el)!.checkedQuote!.request.context;
  await press(el, "[data-quiet-pay-card]");
  await press(el, "[data-demo-reader-captured]");
  expect(askOrderDeadEnds).toHaveBeenCalledOnce();
  redrawSavedCounterBasket(el);
  finish();
  await expect
    .poll(() => {
      const refreshed = dialog(el)?.checkedQuote?.request.context;
      return refreshed !== undefined && refreshed !== before;
    })
    .toBe(true);
  expect(api.previewBillPayment).toHaveBeenCalledTimes(2);
  expect(api.takeBillPayment).not.toHaveBeenCalled();
});

const waitingShown = (el: TillApp) =>
  el
    .shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!
    .counterWaiting.map((row) => [row.orderNumber, row.status, row.total]);

it("Items shows no receipt warning on a sent Counter order with no receipt", async () => {
  const { el } = await sentWaitingOrder(() => "no", {
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [
        line({
          id: "dish-1",
          lineNo: 1,
          name: "Lunch",
          unitPriceGross: "30.00",
          optionSnapshots: [
            {
              listName: { en: "Side" },
              listCustomerName: null,
              listKitchenName: null,
              labelName: { en: "Salad" },
              labelCustomerName: null,
              labelKitchenName: null,
            },
          ],
        }),
        line({ id: "dish-2", lineNo: 2, name: "Beer", unitPriceGross: "5.00" }),
      ],
    }),
    previewItemPayment: vi
      .fn()
      .mockResolvedValue({ total: "30.00", applied: "30.00", tip: "0.00", change: "20.00" }),
  });
  await choosePayWay(el, "items");
  const lunch = inDialog(el, 'wt-dish-pick-row[data-pay-line="1"]')!;
  expect(text(lunch.querySelector('[slot="details"]'))).toBe("Salad");
  await pressPayDish(el, 1);
  await enterCash(el, "50");
  await press(el, "[data-pay-continue]");
  await flush(el);

  expect(inDialog(el, "[data-pay-own-bill]")).toBeNull();
});

it("keeps a sent order read-only when the dish list belongs to a different revision", async () => {
  const { el } = await sentWaitingOrder(
    () => "no",
    {
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
      getTabLines: vi.fn().mockResolvedValue({ revision: 9, lines: [line({ id: "dish-1" })] }),
    },
    "ready",
    false,
    false,
    { saved: true },
  );
  const screen = el.shadowRoot!.querySelector("till-counter-screen")!;
  expect(screen.store.id).toBe("placed-order");
  expect(screen.roundNumber).toBeUndefined();
  expect(screen.shadowRoot!.querySelector("till-menu-browser")?.locked).toBe(true);
});

it.each(["ready", "preparing", "returning", "moving", "arrow"] as const)(
  "keeps additions on a sent Counter order (%s)",
  async (entry) => {
    const additions = { saved: false };
    const sendCounterRound = vi.fn(async (id: string, request: { saveOnly: boolean }) => {
      additions.saved = request.saveOnly;
      return {
        id,
        status: "placed",
        revision: 1,
        invoice: undefined as ReturnType<typeof invoiceOf> | undefined,
      };
    });
    const { el, api } = await sentWaitingOrder(
      () => "no",
      {
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
        ...(entry === "moving" && {
          getTablesState: vi
            .fn()
            .mockResolvedValue([
              { ...heldTable(), state: "free", condition: "free", party: null, hasOpenTab: false },
            ]),
          askOrderDeadEnds: vi.fn().mockResolvedValue({ sends: false, deadEnds: [] }),
          previewBillMoveAllergy: vi.fn().mockResolvedValue({
            billId: "placed-order",
            tableId: "t4",
            partyId: null,
            snapshot: null,
            dishes: [],
          }),
          moveBill: vi.fn().mockResolvedValue({ partyId: "party-new", billId: "placed-order" }),
        }),
        sendCounterRound,
      },
      entry === "moving" || entry === "arrow"
        ? "ready"
        : entry === "returning"
          ? "preparing"
          : entry,
      false,
      false,
      additions,
    );
    const screen = () => el.shadowRoot!.querySelector("till-counter-screen")!;
    const foot = (key: string) =>
      screen()
        .shadowRoot!.querySelector("till-tender-pay")!
        .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-foot="${key}"]`)!;
    expect(screen().roundNumber).toBe(7);
    screen().store.addProduct(
      { ...product, id: "beer", menuItemId: "offer-beer", name: "Beer", unitPrice: "5.00" },
      "1",
    );
    await flush(el);
    if (entry === "moving") {
      const move = async () => {
        const menu = counterTicketMenu(screen());
        await userEvent.click(menu.shadowRoot!.querySelector("button")!);
        await userEvent.click(menu.querySelector('[data-action="move"]')!);
      };
      sendCounterRound.mockRejectedValueOnce({ code: "storage.disk_full" });
      await move();
      await expect
        .poll(() => appRefusal(el)?.textContent)
        .toContain(codeMessage("storage.disk_full"));
      expect(screen().store.dirty).toBe(true);
      expect(
        screen()
          .shadowRoot!.querySelector("till-held-orders")
          ?.shadowRoot?.querySelector("[data-table-picker]"),
      ).toBeFalsy();
      await move();
      await expect
        .poll(() => sendCounterRound.mock.calls[0]?.[1])
        .toMatchObject({
          saveOnly: true,
          lines: [{ menuItemId: "offer-beer" }],
        });
      const target = () =>
        screen()
          .shadowRoot!.querySelector("till-held-orders")
          ?.shadowRoot?.querySelector('[data-target="t4"]');
      await expect.poll(target).toBeTruthy();
      await userEvent.click(target()!);
      const none = () =>
        el
          .shadowRoot!.querySelector("till-party-allergy-dialog")
          ?.shadowRoot?.querySelector("[data-none]");
      await expect.poll(none).toBeTruthy();
      await slidIn(
        actionSheetPart(el.shadowRoot!.querySelector("till-party-allergy-dialog")!.shadowRoot),
      );
      await userEvent.click(none()!);
      await expect.poll(() => api.moveBill).toHaveBeenCalledOnce();
      await expect.poll(() => location.pathname).not.toContain("/collect/");
      await expect.poll(() => screen().store.lineCount).toBe(0);
      expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
      return;
    }
    const home = () => screen().backToCounter();
    if (entry === "ready") {
      sendCounterRound.mockRejectedValueOnce({ code: "storage.disk_full" });
      home();
      await expect.poll(() => sendCounterRound.mock.calls.length).toBe(1);
      await flush(el);
      expect(screen().store.lines).toHaveLength(3);
      expect(location.pathname).toContain("/collect/");
      home();
    } else if (entry === "arrow") {
      const basket = screen().shadowRoot!.querySelector("till-basket")!;
      const bar = basket.shadowRoot!.querySelector("wt-top-bar[data-order-top-bar]")!;
      const arrow = bar.shadowRoot!.querySelector("wt-button");
      expect(arrow).not.toBeNull();
      await userEvent.click(arrow!);
    } else {
      if (entry === "returning") {
        emit(shell(el), "screen-select", { screen: "floor" });
        await flush(el);
        emit(shell(el), "screen-select", { screen: "counter" });
        await flush(el);
      }
      history.back();
    }
    await expect.poll(() => additions.saved).toBe(true);
    await expect.poll(() => location.pathname).not.toContain("/collect/");
    expect(sendCounterRound).toHaveBeenCalledTimes(entry === "ready" ? 2 : 1);
    expect(sendCounterRound.mock.calls.at(-1)?.[1]).toMatchObject({
      saveOnly: true,
      lines: [{ menuItemId: "offer-beer" }],
    });
    if (entry === "returning") return;
    await page
      .getByRole("button", { name: /No\. 7.*not paid.*not sent/i })
      .click({ timeout: 2000 });
    await expect.poll(() => screen().roundNumber).toBe(7);
    expect(page.getByRole("button", { name: t("action.hold"), exact: true }).query()).toBeNull();
    expect(foot("pay").unavailable).toBe(true);
    pastEarlyPress();
    await userEvent.click(foot("pay"));
    await expect.poll(() => appText(el)).toContain(t("bill_pay.unsent"));
    expect(dialog(el)).toBeNull();
    if (entry === "ready") {
      screen().store.removeLine(2);
      await flush(el);
      pastEarlyPress();
      await userEvent.click(foot("pay"));
      await expect.poll(() => dialog(el)).not.toBeNull();
      expect(sendCounterRound.mock.calls.at(-1)?.[1]).toMatchObject({ saveOnly: true, lines: [] });
      return;
    }
    api.askSaleDeadEnds = vi.fn().mockResolvedValue({ sends: true, deadEnds: [], stations: [] });
    sendCounterRound.mockResolvedValueOnce({
      invoice: invoiceOf("40.00"),
      id: "placed-order",
      status: "settled",
      revision: 2,
    });
    await userEvent.click(foot("send"));
    await expect
      .poll(() => sendCounterRound.mock.calls[1]?.[1])
      .toMatchObject({ saveOnly: false, lines: [{ workingOrderLineId: "extra" }] });
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result)
      .toEqual(invoiceOf("40.00"));
  },
);

const counterItemsPaidScenarios = [
  "cash",
  "Back without a collect history entry",
  "late card",
  "find a bill",
  "schedule",
  "floor",
  "no kitchen ticket",
  "handover",
  "set menu",
  "wide round",
  "phone round",
  "another till sends",
  "ordering not allowed",
];

it.each(counterItemsPaidScenarios)(
  "Counter Items Paid after %s",
  async function exerciseCounterPaidAndTheRemainingOrder(method) {
    const late = method === "late card";
    const noTicket = method === "no kitchen ticket";
    const remote = method === "handover";
    const ordersAllowed = method !== "ordering not allowed";
    const round =
      method === "wide round" ||
      method === "phone round" ||
      method === "another till sends" ||
      !ordersAllowed;
    const phone = method === "phone round";
    const destination =
      method === "find a bill"
        ? "find-bill"
        : method === "schedule" || method === "floor"
          ? method
          : undefined;
    if (round || late) {
      const { innerWidth, innerHeight } = window;
      onTestFinished(() => page.viewport(innerWidth, innerHeight));
      await page.viewport(phone || late ? 390 : 1120, 844);
    }
    let paid: "no" | "pending" | "items" | "whole" = "no";
    const paidBill = { workingOrderId: "wo-paid", total: "30.00", outstanding: "0.00" };
    const left = { workingOrderId: "placed-order", total: "5.00", outstanding: "5.00" };
    const taken = takenOf({ applied: "30.00", tendered: "50.00", change: "20.00" }, paidBill);
    const confirmed = { ...taken.payment, method: "card", entry: "reader", change: null } as const;
    const zones = deviceZonesFixture(late || round ? ["terrace", "bar-de-abajo"] : undefined, [
      "z1",
    ]);
    if (late || round) zones.startingZoneId = "z1";
    const ticket = { ...invoiceOf("30.00"), orderNumber: 8 };
    const add = {
      id: "offer-bravas",
      menuId: "cat-default",
      productId: "bravas",
      name: "Bravas",
      grossPrice: "6.50",
      unitPrice: "6.50",
      available: true,
      image: null,
      description: null,
      menuName: "Carta",
      placements: [[]],
      customerName: null,
      kitchenName: null,
      category: null,
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      offeredModifiers: [],
      variants: [],
      courseId: null,
    };
    let roundSent = false;
    let roundRevision = 1;
    const sendCounterRound = vi.fn(async () => {
      roundSent = true;
      return { id: left.workingOrderId, status: "placed", revision: ++roundRevision };
    });
    const fixtures = {
      markCollected: vi.fn().mockRejectedValue({ code: "storage.disk_full" }),
      previewBillPayment: vi.fn().mockResolvedValue(cash("5.00", "0.00")),
      takeBillPayment: vi.fn(async () => {
        paid = "whole";
        return takenOf(
          { applied: "5.00", tendered: "5.00", change: "0.00" },
          { ...left, status: "settled", received: "5.00", outstanding: "0.00" },
          { ...invoiceOf("5.00"), orderNumber: 7 },
        );
      }),
      getFiledTicket: vi.fn().mockResolvedValue(ticket),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: late ? "sumup_cloud" : "none",
        activeReaders: [{ id: "r2", name: "Reader 2", provider: "sumup_cloud" }],
        defaultReaderId: "r2",
        capabilities: [
          ...till.capabilities,
          "integrated-card-payment",
          "show-schedule",
          ...(round && ordersAllowed ? ["take-orders"] : []),
        ],
      }),
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [
          ...equipmentWith(SECOND_READER).roles,
          roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]),
        ],
      }),
      printPaymentSlip: vi.fn().mockResolvedValue({ slip: "queued" }),
      getDeviceZones: vi.fn().mockResolvedValue(zones),
      listZoneOffers: vi.fn(async (zoneId: string) => ({
        ...offers,
        context: { ...offers.context, zoneId },
        ...(round
          ? {
              defaultMenuId: "cat-default",
              menus: servedMenus(offers.menus, [add]),
              offers: [add],
            }
          : {}),
      })),
      sendCounterRound,
      previewItemPayment: vi
        .fn()
        .mockResolvedValue({ ...cash("30.00", "20.00"), total: "30.00", charged: "30.00" }),
      payForItems: vi.fn(async () => {
        paid = late ? "pending" : "items";
        return {
          billId: "wo-paid",
          sourceBalance: balanceOf({ ...left, status: "placed" }),
          payment: late
            ? { ...taken, outcome: "timeout", payment: { ...confirmed, state: "pending" } }
            : { ...taken, invoice: ticket },
        };
      }),
    };
    const { el, api } = await sentWaitingOrder(
      () => paid,
      fixtures,
      late || round ? "waiting" : undefined,
      late || phone,
      method === "set menu",
    );
    expect(waitingShown(el)).toEqual([[7, "placed", "35.00"]]);
    const waiting = vi.mocked(api.listCounterWaiting).getMockImplementation()!;
    if (round) {
      const bravas = line({
        id: "dish-3",
        lineNo: 3,
        name: "Bravas",
        unitPriceGross: "6.50",
        sentAt: "2026-09-30T19:14:00Z",
      });
      const readPlaced = vi.mocked(api.retrievePlacedOrder).getMockImplementation()!;
      vi.mocked(api.retrievePlacedOrder).mockImplementation(async (id, options) => {
        const order = await readPlaced(id, options);
        const lines = order.lines.map((line) =>
          line.product !== undefined && line.workingOrderLineId === "dish-2"
            ? {
                ...line,
                menuItemId: "offer-beer",
                product: {
                  ...line.product,
                  id: "beer",
                  menuItemId: "offer-beer",
                  name: "Beer",
                  unitPrice: "5.00",
                },
              }
            : line,
        );
        return {
          ...order,
          canAddRound: true,
          total: roundSent ? "11.50" : paid === "items" ? "5.00" : "35.00",
          revision: paid === "items" ? roundRevision : order.revision,
          lines: roundSent
            ? [
                ...lines,
                {
                  workingOrderLineId: "dish-3",
                  quantity: "1.000",
                  menuItemId: add.id,
                  product: {
                    ...product,
                    id: "bravas",
                    menuItemId: add.id,
                    name: "Bravas",
                    unitPrice: "6.50",
                  },
                },
              ]
            : lines,
        };
      });
      const readLines = vi.mocked(api.getTabLines).getMockImplementation()!;
      vi.mocked(api.getTabLines).mockImplementation(async (id, options) => {
        const view = await readLines(id, options);
        const lines = phone
          ? view.lines.map((line) =>
              line.id === "dish-2" ? { ...line, sentAt: null, firedAt: null } : line,
            )
          : view.lines;
        return {
          ...view,
          revision: paid === "items" ? roundRevision : view.revision,
          lines: roundSent ? [...lines, bravas] : lines,
        };
      });
      vi.mocked(api.listCounterWaiting).mockImplementation(async (options) =>
        (await waiting(options)).map((row) =>
          roundSent && row.id === left.workingOrderId ? { ...row, total: "11.50" } : row,
        ),
      );
      const readBalance = vi.mocked(api.getBillBalance).getMockImplementation()!;
      vi.mocked(api.getBillBalance).mockImplementation(async (id, options) =>
        roundSent && id === left.workingOrderId
          ? balanceOf({ ...left, status: "placed", total: "11.50", outstanding: "11.50" })
          : readBalance(id, options),
      );
    }
    const collectedAt = "2026-11-10T10:06:00Z";
    const paidBalance = balanceOf({ ...paidBill, status: "settled", received: "30.00" });
    const stalled = deferred<BillBalance>();
    const stalledClose = deferred<BillBalance>();
    let remoteCollected = false;
    let paidReads = 0;
    let closingSignal: AbortSignal | undefined;
    if (method === "another till sends") {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => {
        vi.useRealTimers();
      });
    }
    if (noTicket || remote) {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      vi.mocked(api.listCounterWaiting).mockImplementation(async (options) =>
        (await waiting(options)).filter(
          ({ id }) => id !== "wo-paid" || (!noTicket && !remoteCollected),
        ),
      );
      const readBalance = vi.mocked(api.getBillBalance).getMockImplementation()!;
      vi.mocked(api.getBillBalance).mockImplementation(async (id, options) => {
        if (id !== "wo-paid") return readBalance(id, options);
        paidReads += 1;
        if (remote) return { ...paidBalance, collectedAt };
        if (paidReads === 1) return stalled.promise;
        if (paidReads === 2)
          return { ...paidBalance, workingOrderId: left.workingOrderId, collectedAt };
        if (paidReads === 3) return paidBalance;
        closingSignal = options?.signal;
        closingSignal?.addEventListener("abort", () => stalledClose.reject(closingSignal?.reason), {
          once: true,
        });
        return stalledClose.promise;
      });
    } else if (method === "cash") {
      vi.mocked(api.listCounterWaiting).mockImplementation(async (options) =>
        (await waiting(options)).map((row) =>
          row.id === "wo-paid" ? { ...row, canHandOver: true } : row,
        ),
      );
    }
    await choosePayWay(el, "items");
    if (method === "set menu")
      expect(inDialog(el, '[data-pay-line="2"] [slot="details"]')).toBeNull();
    await pressPayDish(el, 1);
    if (late) {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      await takeBillPaymentFromDialog(el);
      await expect.poll(() => inDialog(el, "[data-check-pending]")).not.toBeNull();
      await expect
        .poll(() => waitingShown(el).find(([number]) => number === 8)?.[1])
        .toBe("placed");
      paid = "items";
      vi.mocked(api.getBillBalance).mockImplementation(async (id) =>
        id === "wo-paid"
          ? balanceOf({ ...paidBill, status: "settled", received: "30.00", payments: [confirmed] })
          : balanceOf({ ...left, status: "placed" }),
      );
      await vi.advanceTimersByTimeAsync(5_000);
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-paid", OWED_PRINT);
    } else {
      await enterCash(el, "50");
      await press(el, "[data-pay-continue]");
    }
    await flush(el, 8);
    expect(api.payForItems).toHaveBeenCalledOnce();
    const paidScreen = () => counterPaidScreen(el);
    await expect.poll(() => paidScreen()?.heading).toBe("Paid");
    expect(dialog(el)).toBeNull();
    expect(paidScreen()?.backLabel).toBe("Counter");
    if (late) {
      const panel = paidScreen()!.shadowRoot!.querySelector("wt-full-screen-panel")!;
      await expect.poll(() => panel.getBoundingClientRect().bottom).toBe(window.innerHeight);
      expect(panel.getBoundingClientRect().top).toBe(0);
    }
    expect(paidScreen()?.subtitle).toBe(`No. 7 · ${money("5.00")} left`);
    expect(paidScreen()?.sentence).toBe(
      late ? `${money("30.00")} by card` : `${money("30.00")} in cash`,
    );
    expect(paidScreen()?.querySelector("[data-items-paid-bill]")?.textContent).toContain(
      "No. 8 (was 7) · paid",
    );
    expect(text(paidScreen()?.querySelector("[data-items-paid-bill] p"))).toBe("Lunch");
    if (!late) {
      expect(text(paidScreen()?.querySelector("[data-paid-cash-change]"))).toContain(
        `Took ${money("50.00")}`,
      );
      expect(paidScreen()?.extraLine).toBeNull();
    }
    const remaining = [...paidScreen()!.querySelectorAll("wt-dish-pick-row")];
    expect(remaining.map(({ label, quantity, amount }) => [label, quantity, amount])).toEqual(
      method === "set menu"
        ? [
            ["Daily menu", "", money("5.00")],
            ["Beer", "", ""],
          ]
        : [["Beer", "", money("5.00")]],
    );
    if (method === "Back without a collect history entry") {
      const back = vi
        .spyOn(TillNavigation.prototype, "backFromCounterCollect")
        .mockImplementationOnce((otherwise) => {
          otherwise?.();
          return false;
        });
      onTestFinished(() => back.mockRestore());
      const screen = el.shadowRoot!.querySelector("till-counter-screen")!;
      const overview = vi.spyOn(screen, "returnToOverview");
      paidScreen()!.back!();
      await expect.poll(() => overview.mock.calls.length).toBe(1);
      expect(paidScreen()).toBeUndefined();
      return;
    }
    if (method === "another till sends") {
      roundSent = true;
      await vi.advanceTimersByTimeAsync(15_000);
      await expect.poll(() => paidScreen()?.subtitle).toBe(`No. 7 · ${money("11.50")} left`);
      const added = [...paidScreen()!.querySelectorAll("wt-dish-pick-row")].find(
        (row) => row.label === "Bravas",
      );
      expect(added?.hasAttribute("highlighted")).toBe(true);
      expect(paidScreen()?.payRest).toContain(money("11.50"));
      setLocale("es-ES");
      await expect.poll(() => paidScreen()?.getBoundingClientRect().left).toBeGreaterThan(0);
      return;
    }
    if (round) {
      const screen = el.shadowRoot!.querySelector("till-counter-screen")!;
      if (!ordersAllowed) {
        expect(screen.roundNumber).toBeUndefined();
        expect(screen.shadowRoot!.querySelector("till-menu-browser")?.locked).toBe(true);
        return;
      }
      const foot = (action: string) =>
        screen
          .shadowRoot!.querySelector("till-tender-pay")
          ?.shadowRoot?.querySelector<HTMLElement>(`[data-foot="${action}"]`);
      if (phone) {
        await userEvent.click(paidScreen()!.shadowRoot!.querySelector("[data-pay-close]")!);
        await navigate(el, "Menu");
      }
      const browser = screen.shadowRoot!.querySelector("till-menu-browser")!;
      await expect.poll(() => browser.locked).toBe(false);
      await userEvent.click(browser.shadowRoot!.querySelector('[data-kind="product"]')!);
      pastEarlyPress();
      if (phone) await userEvent.click(screen.shadowRoot!.querySelector("[data-menu-foot]")!);
      await expect.poll(paidScreen).toBeUndefined();
      expect(screen.store.id).toBe(left.workingOrderId);
      expect(screen.store.lines.map((item) => item.product.name)).toEqual(["Beer", "Bravas"]);
      const basket = screen.shadowRoot!.querySelector("till-basket")!;
      expect(text(basket.shadowRoot!.querySelector("[data-last-added]"))).toContain("Bravas");
      expect(text(basket.querySelector('[slot="counter-title"]'))).toContain("No. 7");
      const heading = basket.shadowRoot!.querySelector("wt-course-heading")!;
      expect(heading.getBoundingClientRect().right).toBe(basket.getBoundingClientRect().right);
      const total = screen.shadowRoot!.querySelector("till-total")!;
      const lastRow = basket.shadowRoot!.querySelector("[data-last-added]")!;
      expect(
        total.getBoundingClientRect().top - lastRow.getBoundingClientRect().bottom,
      ).toBeLessThan(24);
      expect(text(basket.shadowRoot!.querySelector(".sent-row"))).toContain("Beer");
      await userEvent.click(basket.shadowRoot!.querySelector(".sent-row .draft-row-open")!);
      await screen.updateComplete;
      expect(basket.querySelector('[data-draft-open="0"]')).toBeNull();
      const sentDetails = () => basket.shadowRoot!.querySelector("till-modifier-picker");
      await expect.poll(() => sentDetails()?.readOnly).toBe(true);
      emit(sentDetails()!, "wt-modifier-cancel");
      expect(basket.shadowRoot!.textContent).toContain(t("table.draft_not_sent"));
      expect(text(total.shadowRoot!.querySelector(".amount"))).toBe(money("11.50"));
      const payRect = foot("pay")!.getBoundingClientRect();
      const sendRect = foot("send")!.getBoundingClientRect();
      expect(sendRect.width / payRect.width).toBeCloseTo(1.3, 2);
      expect(sendRect.left - payRect.right).toBeCloseTo(8, 1);
      if (phone) expect(foot("menu")).toBeNull();
      expect(screen.shadowRoot!.textContent).not.toContain("was paid as No. 8");
      if (!phone) {
        const readWaiting = vi.mocked(api.listCounterWaiting).getMockImplementation()!;
        vi.mocked(api.listCounterWaiting).mockImplementation(async (options) =>
          (await readWaiting(options)).map((row) =>
            row.id === left.workingOrderId ? { ...row, invoiceNumber: "A/9" } : row,
          ),
        );
        screen.refreshFloorOrders?.();
        const cashControl = () =>
          screen
            .shadowRoot!.querySelector("till-tender-pay")
            ?.shadowRoot?.querySelector(".tenders wt-button.pay");
        await expect.poll(cashControl).toBeTruthy();
        await userEvent.click(cashControl()!);
        await expect.poll(() => appText(el)).toContain(t("bill_pay.unsent"));
        expect(cashControl()).toBeTruthy();
        vi.mocked(api.listCounterWaiting).mockImplementation(readWaiting);
        screen.refreshFloorOrders?.();
        await expect.poll(() => foot("pay")).toBeTruthy();
      }
      pastEarlyPress();
      await userEvent.click(foot("pay")!);
      await expect.poll(() => appText(el)).toContain(t("bill_pay.unsent"));
      expect(dialog(el)).toBeNull();
      if (!phone) {
        api.askSaleDeadEnds = vi
          .fn()
          .mockResolvedValueOnce({
            sends: true,
            needsPreparation: true,
            numbered: false,
            allergy: { snapshot: null, dishes: [] },
            deadEnds: [
              {
                key: "0",
                name: "Bravas",
                quantity: "1",
                stationId: "old",
                stationName: "Pass",
                why: "closed",
              },
            ],
            stations: [{ id: "hot", name: "Hot kitchen", open: true }],
          })
          .mockResolvedValue({
            sends: true,
            needsPreparation: true,
            numbered: false,
            deadEnds: [],
            stations: [{ id: "hot", name: "Hot kitchen", open: true }],
            allergy: { snapshot: null, dishes: [] },
          });
        sendCounterRound.mockRejectedValueOnce({ code: "route.station_inactive" });
        let lockedDuringSend = false;
        sendCounterRound.mockImplementationOnce(async () => {
          lockedDuringSend = screen.store.editsLocked;
          throw new TypeError("Network request failed");
        });
        pastEarlyPress();
        await userEvent.click(foot("send")!);
        const sheet = () => el.shadowRoot!.querySelector("till-late-send-dialog")?.shadowRoot;
        const routing = () => el.shadowRoot!.querySelector("till-dead-ends-dialog");
        await expect.poll(routing).toBeTruthy();
        expect(sendCounterRound).not.toHaveBeenCalled();
        emit(routing()!, "dead-ends-continue", { choices: { "0": "hot" }, removed: [] });
        await expect.poll(() => sheet()?.querySelector("wt-input")).toBeTruthy();
        emit(sheet()!.querySelector("wt-input")!, "wt-change", { value: "Jo" });
        await expect.poll(() => sheet()?.querySelector("[data-allergy-none]")).toBeTruthy();
        await userEvent.click(sheet()!.querySelector("[data-allergy-none]")!);
        await userEvent.click(sheet()!.querySelector("[data-confirm]")!);
        await expect.poll(() => appText(el)).toContain(t("place.unconfirmed"));
        expect(lockedDuringSend).toBe(true);
        expect(screen.store.editsLocked).toBe(true);
      } else {
        const bravas = screen.store.lines[1]!;
        screen.store.appendLines([{ ...bravas, product: { ...bravas.product, name: "Soup" } }]);
        const preview = (names: string[]) => ({
          sends: true,
          needsPreparation: true,
          numbered: true,
          stations: [],
          deadEnds: [],
          allergy: {
            snapshot: null,
            dishes: names.map((name, lineIndex) => ({
              name,
              quantity: "1",
              allergens: null,
              extras: [],
              line: { kind: "submitted", groupIndex: 0, lineIndex },
            })),
          },
        });
        api.askSaleDeadEnds = vi
          .fn()
          .mockResolvedValueOnce(preview(["Bravas", "Soup"]))
          .mockResolvedValueOnce({
            ...preview(["Bravas", "Soup"]),
            deadEnds: [
              {
                key: "1",
                name: "Soup",
                quantity: "1",
                stationId: "old",
                stationName: "Pass",
                why: "closed",
              },
            ],
          })
          .mockResolvedValueOnce(preview(["Bravas"]))
          .mockResolvedValue({ sends: true, deadEnds: [], stations: [] });
        sendCounterRound
          .mockRejectedValueOnce({ code: "route.station_inactive" })
          .mockRejectedValueOnce({ code: "working_order.out_of_date" });
        roundRevision += 1;
        await expect.poll(() => text(foot("send"))).toBe("Send 2");
        pastEarlyPress();
        await userEvent.click(foot("send")!);
        const sheet = () => el.shadowRoot!.querySelector("till-late-send-dialog")?.shadowRoot;
        await expect.poll(() => sheet()?.querySelector("[data-allergy-add]")).toBeTruthy();
        await userEvent.click(sheet()!.querySelector("[data-allergy-add]")!);
        await expect.poll(() => sheet()?.querySelector("till-party-allergy-dialog")).toBeTruthy();
        emit(sheet()!.querySelector("till-party-allergy-dialog")!, "allergy-confirm", {
          patch: {
            party: {
              answer: "allergies",
              guests: [{ who: "May", allergens: { milk: {} }, note: null }],
            },
            ticks: [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 1 }, guestIndex: 0 }],
          },
        });
        await expect.poll(() => sheet()?.querySelector("[data-confirm]")).toBeTruthy();
        await userEvent.click(sheet()!.querySelector("[data-confirm]")!);
        const routing = () => el.shadowRoot!.querySelector("till-dead-ends-dialog");
        await expect.poll(routing).toBeTruthy();
        emit(routing()!, "dead-ends-continue", { choices: {}, removed: ["1"] });
        await expect.poll(() => sheet()?.querySelector("[data-allergy-none]")).toBeTruthy();
        await userEvent.click(sheet()!.querySelector("[data-allergy-none]")!);
        await userEvent.click(sheet()!.querySelector("[data-confirm]")!);
        await expect
          .poll(() => sendCounterRound.mock.calls[1])
          .toMatchObject([
            left.workingOrderId,
            { allergy: { party: { answer: "none" }, ticks: [] } },
          ]);
        await expect.poll(() => screen.store.revision).toBe(2);
        expect(screen.store.lines.map(({ product }) => product.name)).toEqual(["Beer", "Bravas"]);
        expect(appText(el)).toContain(t("held.changed_elsewhere"));
        expect(
          screen.store.lines.find(({ product }) => product.name === "Bravas")?.workingOrderLineId,
        ).toBeUndefined();
        vi.mocked(api.retrievePlacedOrder).mockRejectedValueOnce(
          new TypeError("Network request failed"),
        );
      }
      pastEarlyPress();
      await userEvent.click(foot("send")!);
      if (phone) {
        const message = "The round was sent, but the order could not be read again.";
        await expect.poll(() => appText(el)).toContain(message);
        expect(basket.shadowRoot!.textContent).not.toContain(t("table.draft_not_sent"));
        pastEarlyPress();
        await userEvent.click(foot("pay")!);
        expect(appText(el)).toContain(message);
        expect(screen.store.dirty).toBe(false);
        emit(screen, "pay-waiting-order", { id: left.workingOrderId });
      }
      await expect.poll(() => screen.store.revision).toBe(phone ? 3 : 2);
      expect((foot("pay") as HTMLElementTagNameMap["wt-button"]).unavailable).toBe(false);
      expect(sendCounterRound).toHaveBeenCalledTimes(3);
      if (!phone) {
        expect(sendCounterRound.mock.calls[0]).toEqual(sendCounterRound.mock.calls[1]);
        expect(sendCounterRound.mock.calls[1]).toEqual(sendCounterRound.mock.calls[2]);
      }
      expect(sendCounterRound).toHaveBeenLastCalledWith(
        left.workingOrderId,
        expect.objectContaining({
          ...(!phone
            ? { label: "Jo", allergy: { party: { answer: "none", guests: [] }, ticks: [] } }
            : {}),
          revision: phone ? 2 : 1,
          lines: [
            {
              menuItemId: add.id,
              quantity: "1",
              makeAt: phone ? null : "hot",
              menuVersionId: "v1",
            },
          ],
        }),
      );
      expect(
        [
          ...basket.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["till-fired-ago"]>(
            "wt-course-heading till-fired-ago",
          ),
        ].map(({ firedAt }) => firedAt),
      ).toEqual(
        phone ? ["2026-09-30T19:14:00Z"] : ["2026-09-30T19:00:00.000Z", "2026-09-30T19:14:00Z"],
      );
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-paid", OWED_PRINT);
      return;
    }
    if (method === "set menu") {
      expect(remaining[0]?.querySelector('[slot="details"]')).toBeNull();
      expect(remaining[1]?.hasAttribute("data-set-menu-dish")).toBe(true);
    }
    if (noTicket) {
      expect(waitingShown(el)).toEqual([[7, "placed", "5.00"]]);
      expect(paidScreen()?.querySelector("[data-paid-hand-over]")).toBeNull();
      expect(paidReads).toBe(1);
      const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
      await vi.advanceTimersByTimeAsync(15_000);
      await expect
        .poll(() => vi.mocked(api.listCounterWaiting).mock.calls.length)
        .toBeGreaterThan(waitingReads);
      await flush(el);
      expect(paidReads).toBe(1);
      stalled.reject(new TypeError("Network request failed"));
      await flush(el);
      await vi.advanceTimersByTimeAsync(15_000);
      await expect.poll(() => paidReads).toBe(2);
      await flush(el);
      expect(paidScreen()?.querySelector("[data-paid-hand-over]")).toBeNull();

      await vi.advanceTimersByTimeAsync(15_000);
      await expect.poll(() => paidReads).toBe(3);
      await flush(el);
      expect(paidScreen()?.querySelector("[data-paid-hand-over]")).toBeNull();

      await vi.advanceTimersByTimeAsync(15_000);
      await expect.poll(() => paidReads).toBe(4);
      expect(closingSignal?.aborted).toBe(false);
      emit(shell(el), "screen-select", { screen: "floor" });
      await expect.poll(paidScreen).toBeUndefined();
      expect(closingSignal?.aborted).toBe(true);
      return;
    }
    if (remote) {
      expect(waitingShown(el)).toContainEqual([8, "settled", "30.00"]);
      expect(paidReads).toBe(0);
      remoteCollected = true;
      await vi.advanceTimersByTimeAsync(15_000);
      await expect.poll(() => waitingShown(el)).toEqual([[7, "placed", "5.00"]]);
      await expect
        .poll(() => text(paidScreen()?.querySelector("[data-paid-hand-over][data-collected]")))
        .toContain("Handed over");
      expect(paidReads).toBe(1);
      expect(api.markCollected).not.toHaveBeenCalled();
      return;
    }
    expect(waitingShown(el)).toEqual([
      [7, "placed", "5.00"],
      [8, "settled", "30.00"],
    ]);
    expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-paid", OWED_PRINT);
    if (destination !== undefined) {
      if (destination === "floor") emit(shell(el), "screen-select", { screen: "floor" });
      else emit(shell(el), destination === "find-bill" ? "find-bill" : "show-schedule");
      await expect.poll(() => location.pathname).toContain(destination);
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      history.back();
      await expect.poll(() => location.pathname).not.toContain(destination);
      expect(location.pathname).not.toContain("/receipt");
      expect(paidScreen()).toBeUndefined();
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-paid", OWED_PRINT);
      return;
    }
    if (!late && method !== "set menu") {
      await userEvent.click(
        paidScreen()!.querySelector<HTMLElement>("[data-paid-hand-over] wt-button")!,
      );
      await expect
        .poll(() => text(paidScreen()?.querySelector("[data-paid-hand-over] [role=alert]")))
        .toContain("out of disk space");
      setLocale("es-ES");
      const place = fill(t("find_page.order_number", "es-ES"), { number: "7" });
      await expect
        .poll(() => paidScreen()?.backToTable)
        .toBe(fill(t("paid.counter_back_order", "es-ES"), { place }));
      expect(text(paidScreen()?.querySelector("[data-paid-hand-over] [role=alert]"))).toBe(
        codeMessage("storage.disk_full", "es-ES"),
      );
      setLocale("en");
      await flush(el);
    }
    if (late) {
      await userEvent.click(
        paidScreen()!.shadowRoot!.querySelector<HTMLElement>("[data-print-payment-slip]")!,
      );
      expect(api.printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-paid", confirmed.id);
      await expect
        .poll(() => paidScreen()?.shadowRoot?.querySelector("[data-payment-slip-queued]") ?? null)
        .not.toBeNull();
    }
    const next = late ? "[data-pay-next]" : "[data-pay-rest]";
    await userEvent.click(paidScreen()!.shadowRoot!.querySelector<HTMLElement>(next)!);
    await expect.poll(() => dialog(el)?.way).toBe(late ? "items" : "whole");
    expect(paidScreen()).toBeUndefined();
    expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-paid", OWED_PRINT);
    if (!late) {
      await enterCash(el, "5");
      await press(el, "[data-pay-continue]");
      await expect.poll(() => paidScreen()?.subtitle).toBe("No. 7 · all paid");
      expect(api.takeBillPayment).toHaveBeenCalledOnce();
      if (method === "set menu")
        expect(text(paidScreen()?.querySelector("[data-items-paid-bill] p"))).toBe("Beer");
      expect(paidScreen()?.next).toBe("Back to Counter");
      await userEvent.click(
        paidScreen()!.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!,
      );
      await expect.poll(() => paidScreen()).toBeUndefined();
      expect(location.pathname).not.toContain("/collect/");
      expect(api.printReceipt).toHaveBeenCalledTimes(2);
      expect(api.printReceipt).toHaveBeenNthCalledWith(2, "placed-order", OWED_PRINT);
    }
  },
);

it.each(["Cash Back", "Escape"])("%s returns to the Counter Pay entry", async (leave) => {
  const { el } = await sentWaitingOrder(() => "no");
  const payPath = location.pathname;
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-cash]");
  expect(location.pathname).toBe(payPath.replace(/pay$/, "cash"));

  if (leave === "Escape") await userEvent.keyboard("{Escape}");
  else emit(inDialog(el, "[data-cash-pay] wt-top-bar")!, "wt-back");

  await expect.poll(() => location.pathname).toBe(payPath);
  await expect.poll(() => inDialog(el, "[data-quiet-pay]")).not.toBeNull();
  expect(push).toHaveBeenCalledTimes(1);
});

it.each(["separate", "docked"])(
  "%s Counter Pay unwinds Cash, dish review and Items one screen at a time",
  unwindCounterItems,
);

async function unwindCounterItems(layout: string) {
  const { el, api, payPath, push } = await counterPayLayout(layout, {
    previewItemPayment: vi
      .fn()
      .mockResolvedValue({ total: "30.00", applied: "30.00", tip: "0.00", change: "20.00" }),
  });
  expect(payPath).toMatch(/^\/app\/.*\/payment\/pay$/);
  await choosePayWay(el, "items");
  const items = location.pathname;
  await pressPayDish(el, 1);
  await reviewItems(el);
  const review = location.pathname;
  await enterCash(el, "50");
  expect(items).toBe(payPath.replace(/pay$/, "items"));
  expect(review).toBe(payPath.replace(/pay$/, "items-review"));
  expect(location.pathname).toBe(payPath.replace(/pay$/, "cash"));

  history.back();
  await expect.poll(() => inDialog(el, "[data-cash-pay]")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(location.pathname).toBe(payPath.replace(/pay$/, "items-review"));
  expect(inDialog(el, "[data-items-review]")).not.toBeNull();

  await userEvent.keyboard("{Escape}");
  await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
  expect(location.pathname).toBe(payPath.replace(/pay$/, "items"));
  expect(payDishCheckbox(dialog(el)!, 1).checked).toBe(true);
  emit(inDialog(el, "wt-top-bar")!, "wt-back");
  await expect.poll(() => inDialog(el, '[data-quiet-pay-way="items"]')).not.toBeNull();
  expect(location.pathname).toBe(payPath);

  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => replace.mockRestore());
  history.forward();
  await expect.poll(() => replace.mock.calls.length).toBe(1);
  expect(location.pathname).toBe(payPath);
  history.back();
  await expect.poll(() => dialog(el)).toBeNull();
  expect(location.pathname).toBe(payPath.replace(/\/payment\/pay$/, ""));
  expect(push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname)).toEqual([
    items,
    review,
    payPath.replace(/pay$/, "cash"),
  ]);
  expect(api.payForItems).not.toHaveBeenCalled();
}

it.each([
  ["separate", "Back"],
  ["separate", "Items becomes unavailable"],
  ["docked", "Back"],
  ["docked", "Items becomes unavailable"],
])(
  "%s Counter dish review closes its refund acknowledgment in place when %s",
  async (layout, close) => {
    const { el, payPath } = await counterPayLayout(layout, {
      ...completedBillRefund({
        workingOrderId: "placed-order",
        status: "placed",
        total: "35.00",
        outstanding: "35.00",
      }),
      previewItemPayment: vi
        .fn()
        .mockResolvedValue({ total: "30.00", applied: "30.00", tip: "0.00", change: "20.00" }),
    });
    await choosePayWay(el, "items");
    await pressPayDish(el, 1);
    await reviewItems(el);
    const acknowledgment = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
    const link = '[data-payment-refund-ack="refund-1"]';
    await press(el, link);
    await expect.poll(acknowledgment).not.toBeNull();
    if (close === "Back") {
      expect(location.pathname).toBe(payPath.replace(/pay$/, "refund-acknowledgment"));
      history.back();
      await expect.poll(acknowledgment).toBeNull();
      expect(location.pathname).toBe(payPath.replace(/pay$/, "items-review"));
      expect(inDialog(el, "[data-items-review] wt-dish-pick-row")).toHaveProperty("label", "Lunch");
      return;
    }
    dialog(el)!.itemsBarred = "bill_pay.items_barred_counter_receipt";
    await expect.poll(acknowledgment).toBeNull();
    expect(location.pathname).toBe(payPath);
    expect(inDialog(el, "[data-pay-items-reason]")).not.toBeNull();
    history.back();
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).toBe(payPath.replace(/\/payment\/pay$/, ""));
  },
);

it.each(["separate", "docked"])(
  "%s Counter Pay retires review when a chosen dish disappears under Cash",
  retireMissingCounterDish,
);

async function retireMissingCounterDish(layout: string) {
  const { el, payPath } = await counterPayLayout(layout);
  await choosePayWay(el, "items");
  await pressPayDish(el, 1);
  await pressPayDish(el, 2);
  await enterCash(el, "50");

  const form = dialog(el)!;
  form.lines = form.lines.filter((dish) => dish.lineNo !== 1);
  await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
  expect(location.pathname).toBe(payPath.replace(/pay$/, "items"));
  expect(payDishCheckbox(form, 2).checked).toBe(true);
  history.back();
  await expect.poll(() => inDialog(el, '[data-quiet-pay-way="items"]')).not.toBeNull();
  expect(location.pathname).toBe(payPath);
}

it.each([
  ["separate", "review"],
  ["separate", "Cash"],
  ["separate", "Other card machine"],
  ["docked", "review"],
  ["docked", "Cash"],
  ["docked", "Other card machine"],
])(
  "%s Counter Pay returns directly to Pay when Items becomes unavailable under %s",
  async (layout, screen) => {
    const { el, payPath } = await counterPayLayout(layout, {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [...till.capabilities, "hand-keyed-card-payment"],
      }),
      previewItemPayment: vi
        .fn()
        .mockResolvedValue({ total: "30.00", applied: "30.00", charged: "30.00", tip: "0.00" }),
    });
    await choosePayWay(el, "items");
    await pressPayDish(el, 1);

    if (screen === "Other card machine") {
      await reviewItems(el);
      await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
      await press(el, "[data-quiet-pay-manual]");
      expect(location.pathname).toBe(payPath.replace(/pay$/, "other-card"));
      expect(inDialog(el, 'wt-input[name="externalRef"]')).not.toBeNull();
    } else if (screen === "Cash") {
      await enterCash(el, "50");
      expect(location.pathname).toBe(payPath.replace(/pay$/, "cash"));
    } else await reviewItems(el);
    dialog(el)!.itemsBarred = "bill_pay.items_barred_counter_receipt";
    await expect.poll(() => inDialog(el, "[data-pay-items-reason]")).not.toBeNull();
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(location.pathname).toBe(payPath);
    history.back();
    await expect.poll(() => dialog(el) === null).toBe(true);
    expect(location.pathname).toBe(payPath.replace(/\/payment\/pay$/, ""));
  },
);

/** A till whose SumUp reader takes a card for one of the order's dishes, settling it and leaving
 * 5.00 owed; `onPaid` runs as the payment is taken. */
function oneDishByCard(onPaid: () => void) {
  return {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: [...till.capabilities, "integrated-card-payment"],
      cardProvider: "sumup_cloud",
      activeReaders: [{ id: SECOND_READER.id, name: SECOND_READER.name, provider: "sumup_cloud" }],
      defaultReaderId: SECOND_READER.id,
    }),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(SECOND_READER)),
    previewItemPayment: vi
      .fn()
      .mockResolvedValue({ total: "30.00", applied: "30.00", charged: "30.00", tip: "0.00" }),
    payForItems: vi.fn(async () => {
      onPaid();
      return {
        billId: "wo-paid",
        payment: takenOf(
          { method: "card", entry: "reader", applied: "30.00", tendered: null, change: null },
          { workingOrderId: "wo-paid", status: "settled", total: "30.00", outstanding: "0.00" },
          { ...invoiceOf("30.00"), orderNumber: 8 },
        ),
        sourceBalance: balanceOf({
          workingOrderId: "placed-order",
          total: "5.00",
          outstanding: "5.00",
        }),
      };
    }),
  };
}

/** Picks the first dish, reviews it and pays it by card through to the Paid screen; answers the
 * review step's path. */
async function payOneDishByCard(el: Parameters<typeof choosePayWay>[0]) {
  await choosePayWay(el, "items");
  await pressPayDish(el, 1);
  await reviewItems(el);
  const reviewPath = location.pathname;
  await expect.poll(() => inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-card]");
  await expect.poll(() => counterPaidScreen(el)?.heading).toBe("Paid");
  return reviewPath;
}

it.each([
  ["separate", "browser Back"],
  ["separate", "Counter header"],
  ["separate", "Back to order"],
  ["docked", "browser Back"],
  ["docked handheld", "browser Back"],
  ["docked", "Next guest: choose dishes"],
])(
  "paying for one of the dishes at the %s Counter follows %s from the Paid screen",
  async (layout, leave) => {
    let paid: "no" | "items" = "no";
    const { el, api, payPath } = await counterPayLayout(
      layout,
      oneDishByCard(() => (paid = "items")),
      () => paid,
    );
    const reviewPath = await payOneDishByCard(el);
    expect(api.payForItems).toHaveBeenCalledOnce();
    expect(reviewPath).toBe(payPath.replace(/pay$/, "items-review"));
    expect(location.pathname).toBe(payPath.replace(/pay$/, "receipt"));
    const screen = counterPaidScreen(el)!;
    if (leave === "Next guest: choose dishes") {
      const next = screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!;
      expect(text(next)).toBe(t("paid.items_next_guest"));
      await userEvent.click(next);
      await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
      expect(counterPaidScreen(el)).toBeUndefined();
      expect(location.pathname).toBe(payPath.replace(/pay$/, "items"));
      expect(payDishCheckbox(dialog(el)!, 2).checked).toBe(false);
      history.back();
      await expect.poll(() => inDialog(el, '[data-quiet-pay-way="items"]')).not.toBeNull();
      expect(location.pathname).toBe(payPath);
      return;
    }
    if (leave === "Counter header") {
      const header = screen.shadowRoot!.querySelector("wt-top-bar")!;
      await userEvent.click(header.shadowRoot!.querySelector("wt-button")!);
    } else if (leave === "Back to order") {
      await userEvent.click(screen.shadowRoot!.querySelector<HTMLElement>("[data-pay-close]")!);
    } else history.back();
    await expect.poll(() => counterPaidScreen(el)).toBeUndefined();
    expect(dialog(el)).toBeNull();
    const orderPath = payPath.replace(/\/payment\/pay$/, "");
    expect(location.pathname).toBe(
      leave === "Counter header"
        ? orderPath.slice(0, orderPath.lastIndexOf("/collect/"))
        : orderPath,
    );
    if (leave !== "Counter header") {
      const order = el.shadowRoot!.querySelector("till-counter-screen")!;
      expect(order.shadowRoot!.textContent).not.toContain("was paid as No. 8");
    }
  },
);

it("docked Counter Back discards an Other card machine reference and returns to dish review", async () => {
  const { el, api, payPath } = await dockedCounterPay({
    previewItemPayment: vi
      .fn()
      .mockResolvedValue({ total: "30.00", applied: "30.00", charged: "30.00", tip: "0.00" }),
  });
  await choosePayWay(el, "items");
  await pressPayDish(el, 1);
  await reviewItems(el);
  await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-manual]");
  const reference = () => inDialog(el, 'wt-input[name="externalRef"]');
  await type(el, "externalRef", "OP-17");
  expect(location.pathname).toBe(payPath.replace(/pay$/, "other-card"));

  history.back();
  const discard = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => discard()?.open).toBe(true);
  await userEvent.click(
    discard().shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!,
  );
  await expect
    .poll(() => inDialog(el, "[data-items-review] wt-dish-pick-row"))
    .toHaveProperty("label", "Lunch");
  expect(reference()).toBeNull();
  expect(location.pathname).toBe(payPath.replace(/pay$/, "items-review"));
  await press(el, "[data-quiet-pay-manual]");
  await expect.poll(reference).toHaveProperty("value", "");
  expect(api.payForItems).not.toHaveBeenCalled();
});

it("declining Other card machine leaves its one Counter Pay step and records nothing", async () => {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(390, 844);
  const { el, api } = await sentWaitingOrder(() => "no", {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: [...till.capabilities, "hand-keyed-card-payment"],
    }),
  });
  const payPath = location.pathname;
  const manualPath = payPath.replace(/pay$/, "other-card");
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-manual]");
  expect(location.pathname).toBe(manualPath);
  await type(el, "externalRef", "OP-17");
  await press(el, "[data-other-card-declined]");
  await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")).not.toBeNull();
  expect(location.pathname).toBe(payPath);
  expect(push).toHaveBeenCalledOnce();
  expect(api.takeBillPayment).not.toHaveBeenCalled();

  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => replace.mockRestore());
  history.forward();
  await expect.poll(() => replace.mock.calls.length).toBe(1);
  expect(location.pathname).toBe(payPath);
  history.back();
  await expect.poll(() => dialog(el)).toBeNull();
  expect(location.pathname).toBe(payPath.replace(/\/payment\/pay$/, ""));
});

it.each([
  ["whole", "pay"],
  ["contribution", "amount-review"],
] as const)(
  "a double press on Other card machine's It was declined, paying %s, goes back one step only",
  async (way, step) => {
    const { el, api } = await sentWaitingOrder(() => "no", {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: [...till.capabilities, "hand-keyed-card-payment"],
      }),
    });
    const payPath = location.pathname;
    const stepPath = payPath.replace(/pay$/, step);
    if (way === "contribution") {
      await choosePayWay(el, way);
      await type(el, "amount", "3.50");
      await reviewAmount(el);
    }
    const openManual = async () => {
      await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
      await press(el, "[data-quiet-pay-manual]");
      expect(location.pathname).toBe(payPath.replace(/pay$/, "other-card"));
    };
    await openManual();
    const go = history.go.bind(history);
    const held = vi.spyOn(history, "go").mockImplementation(() => {});
    onTestFinished(() => held.mockRestore());

    await userEvent.dblClick(inDialog(el, "[data-other-card-declined]")!);
    await flush(el);
    const moves = [...held.mock.calls];
    held.mockRestore();
    for (const [delta] of moves) go(delta);

    await expect.poll(() => location.pathname).not.toMatch(/\/other-card$/);
    await flush(el, 6);
    expect(location.pathname).toBe(stepPath);
    expect(inDialog(el, "[data-other-card-declined]")).toBeNull();

    await openManual();
    await press(el, "[data-other-card-declined]");
    await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")).not.toBeNull();
    expect(location.pathname).toBe(stepPath);

    await pressBack(el);
    if (way === "contribution") {
      await expect.poll(() => inDialog(el, "[data-amount-pay]")).not.toBeNull();
      expect(location.pathname).toBe(payPath.replace(/pay$/, "amount"));
    } else {
      await expect.poll(() => dialog(el)).toBeNull();
      expect(location.pathname).toBe(payPath.replace("/payment/pay", ""));
    }
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  },
);

it.each([1, 3])("Back from a Counter tender skips %i refused sends", backAfterRefusals);

async function backAfterRefusals(refusals: number) {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(390, 844);
  const takeBillPayment = vi.fn().mockRejectedValue({ code: "device.forbidden_action" });
  const { el } = await sentWaitingOrder(() => "no", {
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: [...till.capabilities, "hand-keyed-card-payment"],
    }),
    takeBillPayment,
  });
  const payPath = location.pathname;
  await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-manual]");
  for (let attempt = 0; attempt < refusals; attempt++) {
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    await press(el, "[data-pay-continue]");
    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(attempt + 1);
    await expect.poll(() => dialog(el)?.busy).toBe(false);
    expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
    expect(location.pathname).toBe(payPath.replace(/pay$/, "other-card"));
  }
  expect(takeBillPayment).toHaveBeenCalledTimes(refusals);
  history.back();
  await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")).not.toBeNull();
  expect(location.pathname).toBe(payPath);
}

async function counterPayLayout(
  layout: string,
  overrides: Record<string, unknown> = {},
  paid: Parameters<typeof sentWaitingOrder>[0] = () => "no",
) {
  if (layout === "docked") return dockedCounterPay(overrides, paid);
  if (layout === "docked handheld")
    return dockedCounterPay(overrides, paid, { width: 1100, height: 550 }, true);
  const { el, api } = await sentWaitingOrder(paid, overrides);
  const payPath = location.pathname;
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  return { el, api, payPath, push };
}

async function dockedCounterPay(
  overrides: Record<string, unknown> = {},
  paid: Parameters<typeof sentWaitingOrder>[0] = () => "no",
  viewport = { width: 1440, height: 900 },
  smallScreen = false,
) {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(viewport.width, viewport.height);
  const { el, api } = await sentWaitingOrder(
    paid,
    smallScreen
      ? {
          getDeviceZones: vi
            .fn()
            .mockResolvedValue(deviceZonesFixture(["bar-de-abajo"], ["z1"], null)),
          listZoneOffers: vi.fn(async (zoneId: string) => ({
            ...offers,
            context: { ...offers.context, zoneId },
          })),
          ...overrides,
        }
      : overrides,
    smallScreen ? "waiting" : undefined,
    smallScreen,
  );
  const form = dialog(el)!;
  await expect.poll(() => form.panelInset).toBeGreaterThan(0);
  if (smallScreen) expect(form.handheld).toBe(true);
  const payPath = location.pathname;
  expect(payPath).toMatch(/^\/app\/.*\/payment\/pay$/);
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  return { el, api, form, payPath, push };
}

it.each(["docked", "separate"])(
  "opens and backs out of An amount on %s Counter Pay",
  async (layout) => {
    const { el, api, payPath } = await counterPayLayout(layout);
    const amount = () => inDialog(el, "[data-amount-pay]");
    const review = () => inDialog(el, "[data-amount-continue]");
    await choosePayWay(el, "contribution");
    expect(amount()).not.toBeNull();
    expect(location.pathname).toBe(payPath.replace(/pay$/, "amount"));
    expect(review()?.disabled).toBe(false);
    await press(el, "[data-amount-continue]");
    expect(review()?.disabled).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(amount).toBeNull();
    expect(location.pathname).toBe(payPath);

    await choosePayWay(el, "contribution");
    expect(review()?.disabled).toBe(false);
    await type(el, "amount", "10.25");
    expect(text(inDialog(el, "[data-amount-remainder] strong"))).toBe(money("24.75"));
    await press(el, "[data-amount-continue]");
    expect(location.pathname).toBe(payPath.replace(/pay$/, "amount-review"));
    expect(inDialog(el, "[data-pay-own-receipt]")).toBeNull();
    history.back();
    await expect.poll(amount).not.toBeNull();
    expect(inDialog(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "10.25");
    expect(api.takeBillPayment).not.toHaveBeenCalled();
  },
);

it("returns to Counter Pay without taking money when the till reconnects during amount review", async () => {
  const { el, api, payPath } = await counterPayLayout("docked");
  await choosePayWay(el, "contribution");
  await type(el, "amount", "10.25");
  await press(el, "[data-amount-continue]");
  expect(location.pathname).toBe(payPath.replace(/pay$/, "amount-review"));
  const parent = el.parentElement!;
  el.remove();
  parent.append(el);
  await flush(el);
  expect(location.pathname).toBe(payPath);
  expect(inDialog(el, "[data-amount-pay]")).toBeNull();
  expect(api.takeBillPayment).not.toHaveBeenCalled();
  await choosePayWay(el, "contribution");
  expect(inDialog(el, "[data-amount-continue]")?.disabled).toBe(false);
});

const counterRefundLink = '[data-payment-refund-ack="refund-1"]';

it("docked Counter Refund goes Back to Pay and closes in place after reattaching Pay", async () => {
  const { el, payPath, push } = await counterPayLayout("docked", {
    getBillBalance: vi.fn().mockResolvedValue(
      balanceOf({
        workingOrderId: "placed-order",
        status: "placed",
        total: "35.00",
        received: "5.00",
        outstanding: "30.00",
        payments: [paymentOf({ applied: "5.00", tendered: "5.00" })],
      }),
    ),
  });
  const action = '[data-payment-refund="pay-1"]';
  const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
  await press(el, action);
  await expect.poll(refund).not.toBeNull();
  expect(location.pathname).toBe(payPath.replace(/pay$/, "refund"));
  history.back();
  await expect.poll(refund).toBeNull();
  expect(location.pathname).toBe(payPath);

  const parent = el.parentElement!;
  el.remove();
  parent.append(el);
  await flush(el);
  push.mockClear();
  await press(el, action);
  await expect.poll(refund).not.toBeNull();
  expect(push).not.toHaveBeenCalled();
  await userEvent.keyboard("{Escape}");
  await expect.poll(refund).toBeNull();
  expect(location.pathname).toBe(payPath);
  expect(inDialog(el, action)).not.toBeNull();
});

async function counterPayWithRefund(layout: string, overrides: Record<string, unknown> = {}) {
  const { el, api, payPath, push } = await counterPayLayout(layout, {
    ...completedBillRefund({
      workingOrderId: "placed-order",
      status: "placed",
      total: "35.00",
      outstanding: "35.00",
    }),
    previewBillPayment: vi.fn().mockResolvedValue({ ...cash("35.00", "0.00"), charged: "35.00" }),
    ...overrides,
  });
  const acknowledgment = () => el.shadowRoot!.querySelector("till-refund-acknowledgment");
  const open = async () => {
    push.mockClear();
    await press(el, counterRefundLink);
    await expect.poll(acknowledgment).not.toBeNull();
    expect(push).toHaveBeenCalledOnce();
    expect(location.pathname).toBe(payPath.replace(/pay$/, "refund-acknowledgment"));
  };
  const expectLinkFocused = async () => {
    await expect
      .poll(() => dialog(el)?.shadowRoot?.activeElement?.getAttribute("data-payment-refund-ack"))
      .toBe("refund-1");
  };
  return { el, api, payPath, acknowledgment, open, expectLinkFocused };
}

it.each(["docked", "docked handheld"])(
  "%s Counter Back from a refund acknowledgment returns to Pay",
  async (layout) => {
    const { el, payPath, acknowledgment, open, expectLinkFocused } =
      await counterPayWithRefund(layout);
    await open();
    history.back();
    await expect.poll(acknowledgment).toBeNull();
    expect(location.pathname).toBe(payPath);
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("35.00"));
    expect(inDialog(el, '[data-quiet-pay-way="items"]')).not.toBeNull();
    await expectLinkFocused();
  },
);

async function counterCashConfirmationWithRefund(layout: string) {
  if (layout === "separate") {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 844);
  }
  let cashQuoteUnavailable = false;
  const { el, api, payPath, acknowledgment, open, expectLinkFocused } = await counterPayWithRefund(
    layout,
    {
      previewItemPayment: vi.fn(async (_id: string, ask: { tendered?: string }) => {
        if (cashQuoteUnavailable && Number(ask.tendered) === 50) throw { code: "server.internal" };
        return { total: "30.00", applied: "30.00", tip: "0.00", change: "20.00" };
      }),
    },
  );
  await choosePayWay(el, "items");
  await pressPayDish(el, 1);
  await reviewItems(el);
  await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
  // Continue can recheck the cash while the refused read's balance refresh is still pending.
  const balance = dialog(el)!.balance!;
  const refresh = deferred<BillBalance>();
  onTestFinished(() => refresh.resolve(balance));
  vi.mocked(api.getBillBalance).mockReturnValueOnce(refresh.promise);
  cashQuoteUnavailable = true;
  await enterCash(el, "50");
  await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
  await expect.poll(() => text(inDialog(el, "[data-pay-continue]"))).toBe(t("bill_pay.continue"));
  cashQuoteUnavailable = false;
  await press(el, "[data-pay-continue]");
  await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
  const confirmPath = payPath.replace(/pay$/, "confirm");
  expect(location.pathname).toBe(confirmPath);
  refresh.resolve(balance);
  if (layout === "separate") expect(dialog(el)!.panelInset).toBe(0);
  return { el, payPath, confirmPath, acknowledgment, open, expectLinkFocused };
}

it.each(["docked", "docked handheld"])(
  "%s Counter Escape from a refund acknowledgment returns to Cash confirmation from dish review",
  async (layout) => {
    const { el, confirmPath, acknowledgment, open, expectLinkFocused } =
      await counterCashConfirmationWithRefund(layout);
    await open();
    await userEvent.keyboard("{Escape}");
    await expect.poll(acknowledgment).toBeNull();
    expect(location.pathname).toBe(confirmPath);
    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    expect(text(inDialog(el, "[data-pay-applied] dd"))).toBe(money("30.00"));
    await expectLinkFocused();
  },
);

it.each([
  ["docked", true],
  ["docked", false],
  ["separate", true],
  ["separate", false],
] as const)(
  "%s Counter Back keeps the picked dishes when Cash is withdrawn (acknowledgment open: %s)",
  async (layout, acknowledgmentOpen) => {
    const { el, payPath, acknowledgment, open } = await counterCashConfirmationWithRefund(layout);
    if (acknowledgmentOpen) await open();
    dialog(el)!.takesCash = false;
    await expect.poll(acknowledgment).toBeNull();
    await expect.poll(() => inDialog(el, "[data-items-review]")).not.toBeNull();
    expect(location.pathname).toBe(payPath.replace(/pay$/, "items-review"));
    history.back();
    await expect.poll(() => location.pathname).toBe(payPath.replace(/pay$/, "items"));
    await expect.poll(() => payDishCheckbox(dialog(el)!, 1).checked).toBe(true);
    history.back();
    await expect.poll(() => location.pathname).toBe(payPath);
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  },
);

const pendingCounterBalance = () =>
  vi.fn().mockResolvedValue(
    balanceOf({
      workingOrderId: "placed-order",
      status: "placed",
      total: "35.00",
      reserved: "10.00",
      outstanding: "25.00",
      payments: [
        paymentOf({ method: "card", entry: "reader", applied: "10.00", state: "pending" }),
      ],
    }),
  );

it("docked handheld Back and Escape close QR over Cash confirmation", async () => {
  const media = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockReturnValue(new Promise(() => {}));
  onTestFinished(() => media.mockRestore());
  const { el, payPath } = await counterPayLayout("docked handheld", {
    getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(null)),
    // Pay's figure covers the whole balance and asks nothing. The stub's figure for €50 applies only
    // €20 of the €35, so the payer's own-receipt question is newly needed and the confirmation opens.
    previewBillPayment: vi.fn(async (_id: string, ask: { tendered?: string }) =>
      ask.tendered === "50"
        ? cash("20.00", "30.00")
        : { ...cash("35.00", "0.00"), charged: "35.00", change: null },
    ),
  });
  await splitAmong(el, 1);
  await enterCash(el, "50");
  await press(el, "[data-pay-continue]");
  await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
  const confirmPath = payPath.replace(/pay$/, "confirm");
  expect(location.pathname).toBe(confirmPath);
  const scanner = () => inDialog(el, "till-equipment-scanner");

  for (const close of [() => history.back(), () => userEvent.keyboard("{Escape}")]) {
    const equipment = inDialog(el, "till-pay-equipment")!;
    await userEvent.click(equipment.shadowRoot!.querySelector<HTMLElement>("[data-pay-qr]")!);
    await expect.poll(scanner).not.toBeNull();
    expect(location.pathname).toBe(payPath.replace(/pay$/, "qr"));
    await close();
    await expect.poll(scanner).toBeNull();
    expect(location.pathname).toBe(confirmPath);
    expect(inDialog(el, "[data-pay-confirm]")).not.toBeNull();
    expect(dialog(el)?.preview?.applied).toBe("20.00");
  }
});

it("docked handheld Back from Take the next returns to the remaining Counter balance", async () => {
  const payment = paymentOf({ applied: "2.00", tendered: "2.00" });
  const balance = balanceOf({
    workingOrderId: "placed-order",
    status: "placed",
    total: "35.00",
    received: "2.00",
    outstanding: "33.00",
    payments: [payment],
  });
  const getBillBalance = vi.fn().mockResolvedValue(
    balanceOf({
      workingOrderId: "placed-order",
      status: "placed",
      total: "35.00",
      outstanding: "35.00",
    }),
  );
  const { el, payPath, push } = await counterPayLayout("docked handheld", {
    getBillBalance,
    previewBillPayment: vi.fn().mockResolvedValue(cash("2.00", "0.00")),
    takeBillPayment: vi.fn(async () => {
      getBillBalance.mockResolvedValue(balance);
      return takenOf(payment, balance);
    }),
  });
  await choosePayWay(el, "contribution");
  await type(el, "amount", "2");
  await type(el, "tendered", "2");
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => inDialog(el, "[data-pay-next]")).not.toBeNull();
  const paidPath = payPath.replace(/pay$/, "paid");
  expect(location.pathname).toBe(paidPath);
  expect(
    push.mock.calls
      .map(([, , url]) => new URL(String(url), location.href).pathname)
      .filter((url) => url === paidPath),
  ).toEqual([paidPath]);

  history.back();
  await expect.poll(() => location.pathname).toBe(payPath);
  await expect.poll(() => inDialog(el, "[data-pay-next]")).toBeNull();
  expect(dialog(el)?.balance).toMatchObject({
    workingOrderId: "placed-order",
    outstanding: "33.00",
  });
});

it("acknowledgment Back keeps Take the next open at the docked Counter", async () => {
  const payment = paymentOf({
    id: "counter-cash",
    kind: "share",
    shareOf: 5,
    applied: "7.00",
    tendered: "7.00",
  });
  const { el, api, payPath, acknowledgment, open, expectLinkFocused } = await counterPayWithRefund(
    "docked handheld",
    {
      previewBillPayment: vi.fn().mockResolvedValue(cash("7.00", "0.00")),
      takeBillPayment: vi.fn(async () => {
        const previous = await api.getBillBalance("placed-order");
        const balance = {
          ...previous,
          received: "7.00",
          outstanding: "28.00",
          payments: [...previous.payments, payment],
        };
        vi.mocked(api.getBillBalance).mockResolvedValue(balance);
        return takenOf(payment, balance);
      }),
    },
  );
  await splitAmong(el, 5);
  await type(el, "tendered", "7");
  await takeBillPaymentFromDialog(el);
  const paidPath = payPath.replace(/pay$/, "paid");
  await expect.poll(() => location.pathname).toBe(paidPath);
  await open();

  await userEvent.click(acknowledgment()!.shadowRoot!.querySelector("[data-back-to-find-bill]")!);
  await expect.poll(() => location.pathname).toBe(paidPath);
  await expect.poll(acknowledgment).toBeNull();
  expect(inDialog(el, "[data-pay-next]")).toBeVisible();
  expect(dialog(el)?.balance?.outstanding).toBe("28.00");
  await expectLinkFocused();

  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => replace.mockRestore());
  history.forward();
  await expect.poll(() => replace.mock.calls.length).toBe(1);
  await expect.poll(() => location.pathname).toBe(paidPath);
  expect(acknowledgment()).toBeNull();
  expect(inDialog(el, "[data-pay-next]")).toBeVisible();

  history.back();
  await expect.poll(() => location.pathname).toBe(payPath);
  await expect.poll(() => inDialog(el, "[data-pay-next]")).toBeNull();
  expect(dialog(el)?.balance?.outstanding).toBe("28.00");
  expect(api.takeBillPayment).toHaveBeenCalledOnce();
});

it("docked Counter Back returns from the second-card question to Other card machine before recording", async () => {
  const { el, api, payPath, push } = await dockedCounterPay({
    getBillBalance: pendingCounterBalance(),
    takeBillPayment: vi.fn().mockRejectedValue({ code: "device.forbidden_action" }),
  });
  const tenderPath = payPath.replace(/pay$/, "other-card");
  const questionPath = payPath.replace(/pay$/, "second-card");
  const question = () => inDialog(el, "[data-pay-card-ask]");
  const reference = () => inDialog(el, 'wt-input[name="externalRef"]');
  const openQuestion = async () => {
    await press(el, "[data-pay-continue]");
    await expect.poll(question).not.toBeNull();
    expect(location.pathname).toBe(questionPath);
  };
  await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-manual]");
  expect(location.pathname).toBe(tenderPath);
  await type(el, "externalRef", "OP-17");

  await openQuestion();
  history.back();
  await expect.poll(question).toBeNull();
  expect(location.pathname).toBe(tenderPath);
  expect(reference()).toHaveProperty("value", "OP-17");

  await openQuestion();
  await userEvent.keyboard("{Escape}");
  await expect.poll(question).toBeNull();
  expect(location.pathname).toBe(tenderPath);
  expect(reference()).toHaveProperty("value", "OP-17");

  expect(api.takeBillPayment).not.toHaveBeenCalled();
  await openQuestion();
  await press(el, "[data-pay-card-ask-take]");
  await expect.poll(() => vi.mocked(api.takeBillPayment).mock.calls.length).toBe(1);
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
  expect(push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname)).toEqual([
    tenderPath,
    questionPath,
    questionPath,
    questionPath,
  ]);
  await expect.poll(reference).not.toBeNull();
  expect(location.pathname).toBe(tenderPath);
  expect(reference()).toHaveProperty("value", "OP-17");

  history.back();
  const discard = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => discard()?.open).toBe(true);
  await userEvent.click(
    discard().shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!,
  );
  await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")).not.toBeNull();
  expect(location.pathname).toBe(payPath);
  expect(api.takeBillPayment).toHaveBeenCalledOnce();
});

it("separate Counter acknowledgment Back returns to the second-card question", async () => {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(390, 844);
  const pending = await pendingCounterBalance()();
  const { payments } = await completedBillRefund().getBillBalance("placed-order");
  const { el, api, payPath, acknowledgment, open, expectLinkFocused } = await counterPayWithRefund(
    "separate",
    {
      getBillBalance: vi.fn().mockResolvedValue({
        ...pending,
        payments: [
          ...payments,
          { ...pending.payments[0]!, id: "pay-pending", submissionId: "sub-pending" },
        ],
      }),
    },
  );
  expect(dialog(el)?.panelInset).toBe(0);
  await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-manual]");
  await type(el, "externalRef", "OP-17");
  await press(el, "[data-pay-continue]");
  const question = () => inDialog(el, "[data-pay-card-ask]");
  await expect.poll(question).not.toBeNull();
  await open();

  await userEvent.click(acknowledgment()!.shadowRoot!.querySelector("[data-back-to-find-bill]")!);
  await expect.poll(acknowledgment).toBeNull();
  expect(location.pathname).toBe(payPath.replace(/pay$/, "second-card"));
  expect(question()).not.toBeNull();
  await expectLinkFocused();

  await press(el, "[data-pay-card-ask-back]");
  await expect.poll(question).toBeNull();
  expect(location.pathname).toBe(payPath.replace(/pay$/, "other-card"));
  expect(inDialog(el, 'wt-input[name="externalRef"]')).toHaveProperty("value", "OP-17");
  expect(api.takeBillPayment).not.toHaveBeenCalled();
});

it("docked Counter Back skips a reader's retired second-card question", async () => {
  const { el, api, payPath, push } = await dockedCounterPay({
    getBillBalance: pendingCounterBalance(),
    getTill: vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "simulator",
      capabilities: ["print-receipt", "integrated-card-payment"],
      activeReaders: [],
    }),
    previewBillPayment: vi.fn().mockResolvedValue({ ...cash("25.00", "0.00"), charged: "25.00" }),
    takeBillPayment: vi.fn().mockRejectedValue({ code: "declined" }),
  });
  const charge = () => inDialog(el, "[data-quiet-pay-card]");
  const question = () => inDialog(el, "[data-pay-card-ask]");
  await expect.poll(() => charge()?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-card]");
  await expect.poll(question).not.toBeNull();
  expect(location.pathname).toBe(payPath.replace(/pay$/, "second-card"));
  expect(push).toHaveBeenCalledOnce();
  history.back();
  await expect.poll(() => charge()?.disabled).toBe(false);
  expect(location.pathname).toBe(payPath);
  expect(api.takeBillPayment).not.toHaveBeenCalled();

  await press(el, "[data-quiet-pay-card]");
  await press(el, "[data-pay-card-ask-take]");
  await press(el, "[data-demo-reader-declined]");
  await expect.poll(() => dialog(el)?.refusal?.code).toBe("declined");
  expect(dialog(el)?.confirmationLocked).toBe(false);
  expect(api.takeBillPayment).toHaveBeenCalledOnce();
  expect(location.pathname).toBe(payPath);
  history.back();
  await expect.poll(() => dialog(el)).toBeNull();
  expect(location.pathname).toBe(payPath.replace(/\/payment\/pay$/, ""));
});

it("docked Counter Cash steps back from its confirmation, leaves on Back without asking, and returns to Pay if Cash is withdrawn", async () => {
  // Pay's figure covers the whole balance and asks nothing. The stub's figure for €50 applies only
  // €20 of the €35, so the payer's own-receipt question is newly needed and the confirmation opens.
  const { el, api, form, payPath, push } = await dockedCounterPay({
    previewBillPayment: vi.fn(async (_id: string, ask: { tendered?: string }) =>
      ask.tendered === "50"
        ? cash("20.00", "30.00")
        : { ...cash("35.00", "0.00"), charged: "35.00", change: null },
    ),
  });
  const cashPath = payPath.replace(/pay$/, "cash");
  const confirmPath = payPath.replace(/pay$/, "confirm");
  const confirmation = () => inDialog(el, "[data-pay-confirm]");
  const tender = () => inDialog(el, '[data-cash-pay] wt-price-input[name="tendered"]');
  const discard = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  const openConfirmation = async () => {
    await enterCash(el, "50");
    expect(location.pathname).toBe(cashPath);
    await press(el, "[data-pay-continue]");
    await expect.poll(confirmation).not.toBeNull();
    expect(location.pathname).toBe(confirmPath);
  };
  await splitAmong(el, 1);
  push.mockClear();
  await openConfirmation();
  expect(push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname)).toEqual([
    cashPath,
    confirmPath,
  ]);

  history.back();
  await expect.poll(confirmation).toBeNull();
  expect(location.pathname).toBe(cashPath);
  expect(tender()).toHaveProperty("value", "50");
  history.back();
  await expect.poll(tender).toBeNull();
  expect(discard().open).toBe(false);
  expect(location.pathname).toBe(payPath);
  expect(inDialog(el, "[data-quiet-pay-cash]")).not.toBeNull();

  await openConfirmation();
  form.takesCash = false;
  await expect.poll(() => location.pathname).toBe(payPath);
  expect(confirmation()).toBeNull();
  expect(tender()).toBeNull();
  history.back();
  await expect.poll(() => discard()?.open).toBe(true);
  discard().shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => dialog(el)).toBeNull();
  expect(location.pathname).toBe(payPath.replace(/\/payment\/pay$/, ""));
  expect(api.takeBillPayment).not.toHaveBeenCalled();
});

it("replaces stale Counter Cash on Forward and skips its duplicate amount review", async () => {
  const { el } = await sentWaitingOrder(() => "no");
  const payPath = location.pathname;
  await choosePayWay(el, "contribution");
  await type(el, "amount", "20");
  await reviewAmount(el);
  await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-cash]");
  history.back();
  await expect
    .poll(() => dialog(el)?.shadowRoot?.querySelector("[data-quiet-pay]") ?? null)
    .not.toBeNull();
  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => replace.mockRestore());

  history.forward();

  await expect.poll(() => replace.mock.calls.length).toBe(1);
  expect(location.pathname).toBe(payPath.replace(/pay$/, "amount-review"));
  expect(inDialog(el, "[data-cash-pay]")).toBeNull();
  history.back();
  await expect
    .poll(() => inDialog(el, 'wt-price-input[name="amount"]'))
    .toHaveProperty("value", "20");
  expect(location.pathname).toBe(payPath.replace(/pay$/, "amount"));
  history.back();
  await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(true);
  el.shadowRoot!.querySelector("wt-unsaved-changes")!
    .shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!
    .click();
  await expect.poll(() => location.pathname).toBe(payPath);
  expect(inDialog(el, '[data-quiet-pay-way="contribution"]')).not.toBeNull();
  history.back();
  await expect.poll(() => Boolean(dialog(el))).toBe(false);
  expect(location.pathname).toBe(payPath.replace(/\/payment\/pay$/, ""));
});

it("replaces Cash with Counter Pay if the device stops taking cash", async () => {
  const { el } = await sentWaitingOrder(() => "no");
  const payPath = location.pathname;
  await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
  await press(el, "[data-quiet-pay-cash]");
  expect(location.pathname).toBe(payPath.replace(/pay$/, "cash"));
  const form = dialog(el)!;
  form.takesCash = false;

  await expect.poll(() => inDialog(el, "[data-cash-pay]")).toBeNull();
  expect(location.pathname).toBe(payPath);
  history.back();
  await expect.poll(() => Boolean(dialog(el))).toBe(false);
  expect(location.pathname).toBe(payPath.replace(/\/payment\/pay$/, ""));
});

it.each(["cash", "other-card", "confirm"])(
  "uses the Counter fallback at a fresh %s link",
  async (phase) => {
    history.replaceState(null, "", `/app/tabs/counter/collect/placed-order/payment/${phase}`);
    const { el } = await mountWidget<TillApp>("till-app", { api: stubApi() });
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });

    await expect.poll(() => location.pathname).toBe("/app/tabs/counter");
    expect(dialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-counter-screen")?.stage).toBe("order");
  },
);

it.each([
  ["waiting", "New sale"],
  ["new", "New sale"],
  ["new", "idle"],
  ["new", "logout"],
  ["waiting", "browser Back"],
  ["waiting", "Escape"],
] as const)(
  "returns to the selected Counter after paying from %s and choosing %s",
  async (entry, leave) => {
    const zones = deviceZonesFixture(["terrace", "bar-de-abajo"], ["z1"], null);
    zones.zones[1]!.name = "Downstairs bar";
    let settled = false;
    const { el, api, configure } = await sentWaitingOrder(
      () => (settled ? "whole" : "no"),
      {
        getDeviceZones: vi.fn().mockResolvedValue({ ...zones, startingZoneId: "z1" }),
        listZoneOffers: vi.fn(async (zoneId: string) => ({
          ...offers,
          context: { ...offers.context, zoneId },
        })),
        previewBillPayment: vi.fn().mockResolvedValue(cash("35.00", "15.00")),
        takeBillPayment: vi.fn(async (id: string) => {
          settled = true;
          return takenOf(
            { applied: "35.00", tendered: "50.00", change: "15.00" },
            {
              workingOrderId: id,
              status: "settled",
              total: "35.00",
              received: "35.00",
              outstanding: "0.00",
            },
            invoiceOf("35.00"),
          );
        }),
      },
      entry,
    );
    if (entry === "waiting") expect(waitingShown(el)).toEqual([[7, "placed", "35.00"]]);
    const payPath = location.pathname;
    expect(payPath).toMatch(/\/payment\/pay$/);
    await enterCash(el, "50");
    await press(el, "[data-pay-continue]");
    const documents = () => el.shadowRoot!.querySelector("till-settlement-document-dialog");
    await expect.poll(documents).not.toBeNull();
    expect(api.takeBillPayment).toHaveBeenCalledOnce();
    if (entry === "waiting")
      await expect.poll(() => waitingShown(el)).toEqual([[7, "settled", "35.00"]]);
    const newSale = () =>
      documents()
        ?.shadowRoot?.querySelector("till-paid-screen")
        ?.shadowRoot?.querySelector<HTMLElement>("[data-pay-next]");
    await expect.poll(() => text(newSale())).toBe(t("action.new_sale"));
    expect(location.pathname).toBe(payPath.replace(/\/pay$/, "/receipt"));
    if (leave === "idle" || leave === "logout") {
      const store = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!.store;
      const paidId = store.id;
      expect(store.lineCount).toBe(2);
      if (leave === "idle") configure.mock.calls.at(-1)![0].onIdle();
      else emit(shell(el), "logout");
      await expect.poll(() => lock(el)).not.toBeNull();
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
      await flush(el);
      expect(lock(el)).toBeNull();
      expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith(paidId, OWED_PRINT);
      expect(store.lineCount).toBe(0);
      history.back();
      await expect.poll(() => location.pathname).toContain("/counter/");
      expect(page.getByRole("button", { name: /Pay.*35[.]00/ }).query()).toBeNull();
      expect(dialog(el)).toBeNull();
      expect(api.takeBillPayment).toHaveBeenCalledOnce();
      return;
    }
    if (leave === "browser Back") history.back();
    else if (leave === "Escape") await userEvent.keyboard("{Escape}");
    else await userEvent.click(newSale()!);
    await expect.poll(documents).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(location.pathname).toBe("/app/tabs/counter/zone/bar-de-abajo");

    const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen");
    expect(counter?.zoneName).toBe("Downstairs bar");
    expect(counter!.store.lineCount).toBe(0);
    expect(counter!.shadowRoot!.querySelector("till-counter-floor")?.zoneId).toBe("bar-de-abajo");
    if (leave !== "New sale") {
      history.back();
      await expect.poll(() => location.pathname).toBe("/app/tabs/floor");
    }
  },
);

it.each([
  ["sent to the kitchen first", true],
  ["never saved", false],
])(
  "an English till's Counter order %s keeps its dishes' English unit words after Pay reads it again",
  async (_, sendFirst) => {
    const each = {
      id: EACH_UNIT_ID,
      staffName: "Each",
      staffAbbreviation: "ea",
      name: { en: "each", es: "unidad" },
      abbreviation: { en: "ea", es: "ud" },
      precision: 0,
      hardwareUnit: null,
    };
    const live: TillProduct = { ...product, unit: each };
    // The server keeps a line's unit words in the venue's default language only.
    const stored = {
      ...product,
      unit: {
        ...each,
        staffName: "unidad",
        staffAbbreviation: "ud",
        name: { es: "unidad" },
        abbreviation: { es: "ud" },
      },
    };
    let id = "";
    let sent = false;
    const storedOrder = () => ({
      zoneId: null,
      serviceMode: "ticket_then_pay",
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
          product: stored,
        },
      ],
    });
    const offer: ZoneOffers["offers"][number] = {
      id: "offer-meal",
      menuId: "cat-default",
      productId: "meal",
      grossPrice: "30.00",
      unitPrice: "30.00",
      available: true,
      image: null,
      description: null,
      menuName: "Carta",
      placements: [[]],
      name: "Lunch",
      customerName: null,
      kitchenName: null,
      unit: each,
      category: "Other",
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      offeredModifiers: [],
      variants: [],
      courseId: null,
    };
    const api = stubApi({
      listDefaultZoneOffers: vi.fn().mockResolvedValue({
        ...offers,
        offers: [offer],
        menus: servedMenus(
          [{ id: "cat-default", name: "Carta", isDefault: true, versionId: "v1" }],
          [offer],
        ),
      }),
      parkOrder: vi.fn(async (request: { id: string }) => {
        id = request.id;
        return { id, orderNumber: 7, serviceMode: "ticket_then_pay" };
      }),
      getKitchenNote: vi.fn(async () => ({
        scope: { workingOrderId: id },
        note: null,
        revision: 0,
        ownerRevision: 0,
      })),
      placeOrder: vi.fn(async () => {
        sent = true;
        return { id, status: "placed" };
      }),
      listCounterWaiting: vi.fn(async () =>
        sent
          ? [
              {
                id,
                items: [],
                orderNumber: 7,
                label: null,
                status: "placed",
                total: "30.00",
                openedAt: "2026-11-10T10:00:00Z",
                settledAt: null,
                collectedAt: null,
                serviceMode: "ticket_then_pay",
                counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
                canHandOver: false,
                movableDishes: [],
              },
            ]
          : [],
      ),
      retrieveWorkingOrder: vi.fn(async () => storedOrder()),
      retrievePlacedOrder: vi.fn(async () => storedOrder()),
      getTabLines: vi.fn(async () => ({
        revision: 0,
        lines: [
          line({
            id: "dish-1",
            lineNo: 1,
            name: "Lunch",
            unitPriceGross: "30.00",
            ...(sent ? {} : { sentAt: null, firedAt: null, state: null }),
          }),
        ],
      })),
      getBillBalance: vi.fn(async () =>
        balanceOf({
          workingOrderId: id,
          status: sent ? "placed" : "open",
          total: "30.00",
          outstanding: "30.00",
        }),
      ),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
    await flush(el);
    const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    counter.store.addProduct(live, "1");
    await flush(el);
    if (sendFirst) {
      emit(counter, "place-order");
      await flush(el, 6);
      await reopenSentOrder(el, id);
      expect(counter.stage).toBe("collect");
    }
    expect(counter.store.lines.map(quantityLabel)).toEqual(["1 ea"]);
    const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
    await tender.updateComplete;
    pastEarlyPress();
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await flush(el);

    expect(sendFirst ? api.retrievePlacedOrder : api.retrieveWorkingOrder).toHaveBeenCalled();
    expect(counter.store.lines.map(quantityLabel)).toEqual(["1 ea"]);
  },
);

it("Items is available on reopening a sent order, while Waiting is still being read", async () => {
  let id = "";
  let sent = false;
  let answerWaiting!: () => void;
  const waitingHeld = new Promise<void>((resolve) => {
    answerWaiting = resolve;
  });
  const api = stubApi({
    parkOrder: vi.fn(async (request: { id: string }) => {
      id = request.id;
      return { id, orderNumber: 7, serviceMode: "ticket_then_pay" };
    }),
    getKitchenNote: vi.fn(async () => ({
      scope: { workingOrderId: id },
      note: null,
      revision: 0,
      ownerRevision: 0,
    })),
    listCounterWaiting: vi.fn(async () => {
      if (!sent) return [];
      await waitingHeld;
      return [
        {
          id,
          items: [],
          orderNumber: 7,
          label: null,
          status: "placed",
          total: "30.00",
          openedAt: "2026-11-10T10:00:00Z",
          settledAt: null,
          collectedAt: null,
          serviceMode: "ticket_then_pay",
          counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
          canHandOver: false,
          movableDishes: [],
        },
      ];
    }),
    placeOrder: vi.fn(async () => {
      sent = true;
      return { id, status: "placed" };
    }),
    retrievePlacedOrder: vi.fn(async () => ({
      zoneId: null,
      serviceMode: "ticket_then_pay",
      id,
      orderNumber: 7,
      revision: 0,
      label: null,
      expectedEdit: null,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
      discounts: [],
      lines: [
        { workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product },
      ],
    })),
    getTabLines: vi.fn(async () => ({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    })),
    getBillBalance: vi.fn(async () =>
      balanceOf({ workingOrderId: id, status: "placed", total: "30.00", outstanding: "30.00" }),
    ),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  counter.store.addProduct(product, "1");
  await flush(el);
  emit(counter, "place-order");
  await flush(el, 6);
  await reopenSentOrder(el, id);
  expect(counter.stage).toBe("collect");
  expect(counter.counterWaiting).toEqual([]);

  const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  const pay = tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]");
  expect(pay).not.toBeNull();
  pastEarlyPress();
  pay!.click();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el);
  const items = dialog(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
    '[data-quiet-pay-way="items"]',
  )!;
  expect(items.disabled).toBe(false);
  answerWaiting();
});

it.each([
  ...COUNTER_PAID_PANES.map(({ window, pane }) => [window, pane] as const),
  [{ width: 1000, height: 480 }, null] as const,
])("the Counter's Paid pane at a %o window is drawn at %o", async (viewport, pane) => {
  let paid: "no" | "items" = "no";
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(viewport.width, viewport.height);
  const { el } = await sentWaitingOrder(
    () => paid,
    oneDishByCard(() => (paid = "items")),
  );
  await payOneDishByCard(el);
  const host = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
  const { left, top, width, height } = host.getBoundingClientRect();
  expect({
    docked: counterPaidScreen(el)!.hasAttribute("data-counter-docked"),
    pane: pane === null ? null : { left, top, width, height },
  }).toEqual({ docked: pane !== null, pane });
});

it.each([false, true])(
  "Back from Counter Paid closes a report first, then Paid (phone %s)",
  async (phone) => {
    let paid: "no" | "items" = "no";
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(phone ? 390 : 1280, 900);
    const { el } = await sentWaitingOrder(
      () => paid,
      oneDishByCard(() => (paid = "items")),
      phone ? "ready" : undefined,
      phone,
    );
    const bar = shell(el).shadowRoot!.querySelector("[data-floor-bar]")!;
    const screen = el.shadowRoot!.querySelector("till-counter-screen")!.shadowRoot!;
    const basket = screen.querySelector("[data-draft-pane]")!;
    expect(bar.getBoundingClientRect().left).toBeCloseTo(
      phone ? 0 : basket.getBoundingClientRect().left,
      0,
    );
    expect(bar.getBoundingClientRect().right).toBe(window.innerWidth);
    if (!phone) {
      await expect
        .poll(() => screen.querySelector(".menu-cell")!.getBoundingClientRect().bottom)
        .toBe(window.innerHeight);
    }
    await payOneDishByCard(el);
    const parent = await pageEntry(/\/payment\/receipt$/);
    expect(counterPaidScreen(el)!.hasAttribute("data-counter-docked")).toBe(!phone);
    emit(shell(el), "open-problem-report", { opener: shell(el) });
    await expect.poll(() => openDialogs()).toHaveLength(phone ? 2 : 1);
    await settledAt(parent.index + 1, parent.pathname + "/window/1");
    await pressBack(el);
    await settledAt(parent.index, parent.pathname);
    await expect.poll(() => openDialogs()).toHaveLength(phone ? 1 : 0);
    expect(counterPaidScreen(el)).toBeTruthy();
    await pressBack(el);
    await expect.poll(() => location.pathname).toMatch(/\/collect\/placed-order$/);
    expect(el.shadowRoot!.querySelector("till-counter-screen")?.paidPane).toBe(false);
  },
);

it.each(["prepay", "ticket_then_pay"] as const)(
  "opens a paid %s order read-only and hands it over only when Ready",
  async (orderFlow) => {
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(orderFlow === "prepay" ? 1024 : 390, 844);
    const id = "order-11";
    const paid: CounterWaitingOrder = {
      id,
      orderNumber: 11,
      label: "Ana",
      zoneId: "zone-counter",
      status: "settled",
      serviceMode: null,
      total: "30.00",
      openedAt: "2026-12-16T10:00:00Z",
      settledAt: "2026-12-16T10:01:00Z",
      readyAt: null,
      collectedAt: null,
      canHandOver: true,
      counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
      items: [],
      movableDishes: [],
    };
    const zone = {
      ...offers,
      context: { ...offers.context, zoneId: "zone-counter", serviceMode: orderFlow },
    };
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        fullInvoices: true,
        orderFlow,
        capabilities: ["take-orders", "hand-over-orders"],
      }),
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(zone)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(zone),
      listZoneOffers: vi.fn().mockResolvedValue(zone),
      listCounterWaiting: vi.fn().mockResolvedValue([paid]),
      getTabLines: vi.fn().mockResolvedValue({
        settled: true,
        revision: 1,
        setMenus: { ...menuBill, setMenus: menuBill.setMenus.slice(0, 1) },
        lines: [
          line({
            id: "water",
            lineNo: 3,
            name: "Water",
            quantity: "250.000",
            unitName: { en: "ml" },
            unitPriceGross: "0.00",
          }),
          line({
            id: "sent-sirloin",
            lineNo: 1,
            name: "Sirloin",
            note: "No salt",
            unitPriceGross: "0.00",
          }),
          line({
            id: "daily-1",
            lineNo: 2,
            name: "Lunch",
            productId: null,
            unitPriceGross: "30.00",
          }),
        ],
      }),
      getFindBill: vi.fn().mockResolvedValue({
        workingOrderId: id,
        orderStatus: "settled",
        invoiceType: "F2",
        saleId: "sale-11",
        reissued: orderFlow === "ticket_then_pay",
      }),
      getTransactionReceipt: vi
        .fn()
        .mockResolvedValue({ ...invoiceOf("30.00"), invoiceType: "F2" }),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      getRefundableTenders: vi.fn().mockResolvedValue([]),
      previewFullInvoice: vi.fn().mockResolvedValue({}),
      markCollected: vi.fn().mockResolvedValue(undefined),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
    await flush(el);
    const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
    const root = counter.shadowRoot!;
    const floor = root.querySelector("till-counter-floor")!;
    const list = floor.shadowRoot!.querySelector("till-counter-waiting")!;
    const pending = deferred<Awaited<ReturnType<typeof api.getTabLines>>>();
    if (orderFlow === "prepay") vi.mocked(api.getTabLines).mockReturnValueOnce(pending.promise);
    await userEvent.click(list.shadowRoot!.querySelector("button.summary")!);
    await flush(el);
    await pageEntry(/\/pane\/paid-order-11$/);
    if (orderFlow === "prepay") {
      await expect.poll(() => root.querySelector("wt-placeholder")).not.toBeNull();
      pending.reject(new Error("Read failed"));
      await expect.element(page.getByText("The dishes could not be loaded.")).toBeVisible();
      await page.getByRole("button", { name: "Try again" }).click();
      await expect.element(page.getByText("Sirloin", { exact: true })).toBeVisible();
      await pressBack(el);
    } else counter.counterFloor = false;
    await pageEntry(/\/tabs\/counter$/);
    expect(vi.mocked(api.getTabLines).mock.calls[0]![1]?.signal?.aborted).toBe(true);
    expect(vi.mocked(api.getFindBill).mock.calls[0]![1]?.signal?.aborted).toBe(true);
    counter.counterFloor = true;
    await expect.poll(() => root.querySelector("till-counter-floor")).not.toBeNull();
    if (orderFlow === "prepay") await pressForward(el);
    else {
      counter.counterWaiting = [{ ...paid, zoneId: "other" }];
      await pressForward(el);
      await pageEntry(/\/tabs\/counter$/);
      expect(root.querySelector("till-counter-floor")).not.toBeNull();
      counter.counterWaiting = [paid];
      await page.getByRole("button", { name: /No\. 11.*Ana/ }).click();
    }
    await flush(el);
    expect(shell(el).shadowRoot!.querySelector("[data-counter-controls]")).toBeNull();
    const dish = root.querySelector('[data-order-id="order-11"] [data-set-menu]')!;
    expect(
      root
        .querySelector(".sent-row:not([data-set-menu], [data-set-menu-dish]) .row-name")
        ?.textContent?.trim(),
    ).toBe("Water\u00a0250\u00a0ml");
    expect(dish.querySelector(".row-name")?.textContent?.trim()).toBe("Lunch");
    expect(dish.querySelector(".row-price")?.textContent?.trim()).toBe("€30.00");
    expect(
      root.querySelector(
        "till-basket, till-tender-pay, [data-waiting-hand-over], .sent-row button",
      ),
    ).toBeNull();
    const included = root.querySelector("[data-set-menu-dish]")!;
    expect(included.querySelector(".row-name")?.textContent?.trim()).toBe("Sirloin");
    expect(included.querySelector(".row-price")?.textContent?.trim()).toBe("");
    const start = (row: Element) => row.querySelector(".row-name")!.getBoundingClientRect().left;
    expect(start(included) - start(dish)).toBeCloseTo(24, 0);
    expect(included?.textContent).toContain("No salt");
    const menu = root.querySelector("wt-row-actions")!;
    expect(menu.getAttribute("sheet-heading")).toBe("No. 11 · Ana · €30.00");
    expect(
      [...menu.querySelectorAll("wt-menu-row")].map((row) => row.getAttribute("label")),
    ).toEqual(
      orderFlow === "prepay"
        ? [t("invoice.full"), t("kitchen_note.menu_title")]
        : [t("kitchen_note.menu_title")],
    );
    if (orderFlow === "prepay") {
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      const icon = menu.querySelector('[data-choose-bill-invoice] wt-icon[slot="leading"]')!;
      const { width, height } = icon.getBoundingClientRect();
      expect([width, height]).toEqual([22, 22]);
      const row = icon.closest("wt-menu-row")!.shadowRoot!.querySelector(".row")!;
      expect(getComputedStyle(row).fontSize).toBe("16px");
      const label = row.querySelector(".label")!.getBoundingClientRect();
      expect(label.left - icon.getBoundingClientRect().right).toBe(14);
      await userEvent.click(menu.querySelector("[data-choose-bill-invoice]")!);
      await expect.poll(() => vi.mocked(api.previewFullInvoice).mock.calls).toEqual([["sale-11"]]);
      const ticket = () => el.shadowRoot!.querySelector("till-ticket-view");
      emit(ticket()!, "full-invoice-show", { saleId: "replacement" });
      await expect.poll(() => ticket()?.saleId).toBe("replacement");
      emit(ticket()!, "back-to-find-bill");
      await expect.poll(() => ticket()).toBeNull();
      await expect.poll(() => root.querySelector('[data-order-id="order-11"]')).not.toBeNull();
      expect(el.shadowRoot!.querySelector("till-find-bill-screen:not([hidden])")).toBeNull();
      return;
    }
    counter.counterWaiting = [{ ...paid, counts: { ...paid.counts, waiting: 0, ready: 1 } }];
    await counter.updateComplete;
    counter.ordersUnreachable = true;
    await counter.updateComplete;
    expect(root.querySelector("[data-waiting-hand-over]")).toBeNull();
    counter.ordersUnreachable = false;
    await counter.updateComplete;
    vi.mocked(api.listCounterWaiting).mockResolvedValue([]);
    pastEarlyPress();
    await userEvent.click(root.querySelector("[data-waiting-hand-over]")!);
    await expect.poll(() => root.querySelector("till-counter-floor")).not.toBeNull();
    expect(api.markCollected).toHaveBeenCalledWith(id, expect.any(String), expect.anything());
    await startCounterBasket(el);
    expect(counter.store.lineCount).toBe(0);
    expect(counter.store.id).not.toBe(id);
  },
);

async function editableCounter(saved = false, first?: Promise<BillBalance>) {
  const balance = balanceOf({
    workingOrderId: "placed-order",
    status: "placed",
    total: saved ? "40.00" : "35.00",
    received: "10.00",
    outstanding: saved ? "30.00" : "25.00",
    payments: [paymentOf({ applied: "10.00" })],
  });
  const getBillBalance = vi.fn(async () => balance);
  if (first) getBillBalance.mockReturnValueOnce(first);
  const { el } = await sentWaitingOrder(
    () => "no",
    {
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
      getBillBalance,
      previewBillPayment: vi.fn().mockResolvedValue(cash("25.00", "0.00")),
    },
    "preparing",
    false,
    false,
    { saved },
  );
  const screen = () => el.shadowRoot!.querySelector("till-counter-screen")!;
  const foot = (key = "pay") =>
    screen()
      .shadowRoot!.querySelector("till-tender-pay")!
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-foot="${key}"]`)!;
  return { el, screen, foot, getBillBalance };
}

it("editable Counter Pay matches the window before and after Back", async () => {
  const { el, foot, screen } = await editableCounter();
  expect(counterTicketMenu(screen()).getAttribute("sheet-heading")).toContain(money("25.00"));
  expect(text(foot())).toContain(money("25.00"));
  const root = screen().shadowRoot!;
  expect(
    Array.from(root.querySelectorAll("[data-bill-totals] dd"), (cell) => cell.textContent.trim()),
  ).toEqual([money("35.00"), money("10.00"), money("25.00")]);
  expect(root.querySelector("[data-order-total]:not([hidden])")).toBeNull();
  foot().click();
  await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("25.00");
  await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("25.00"));
  await closeBillPay(el);
  await expect.poll(() => text(foot())).toContain(money("25.00"));
});

it.each([false, true])("editable Counter Pay includes unsent Beer (saved %s)", async (saved) => {
  const { el, screen, foot, getBillBalance } = await editableCounter(saved);
  if (!saved) {
    screen().store.addProduct(
      { ...product, id: "beer", menuItemId: "offer-beer", name: "Beer", unitPrice: "5.00" },
      "1",
    );
    await flush(el);
  }
  expect(
    counterTicketMenu(screen()).querySelector('[data-action="close-without-paying"]'),
  ).toBeNull();
  expect(text(foot())).toContain(money("30.00"));
  const root = screen().shadowRoot!;
  expect(
    Array.from(root.querySelectorAll("[data-bill-totals] dd"), (cell) => cell.textContent.trim()),
  ).toEqual([money("40.00"), money("10.00"), money("30.00")]);
  expect(root.querySelector("[data-order-total]:not([hidden])")).toBeNull();
  expect(getBillBalance).toHaveBeenCalledOnce();
  expect(text(foot("send"))).toContain("1");
  expect(foot().unavailable).toBe(true);
  pastEarlyPress();
  await userEvent.click(foot());
  await expect.poll(() => appText(el)).toContain(t("bill_pay.unsent"));
  expect(dialog(el)).toBeNull();
});

it("editable Counter hides the figure during a slow or failed read and keeps Pay's answer", async () => {
  const first = deferred<BillBalance>();
  const { el, foot, screen } = await editableCounter(false, first.promise);
  expect(counterTicketMenu(screen()).getAttribute("sheet-heading")).toBe("No. 7");
  expect(foot().querySelector(".foot-amount")).toBeNull();
  expect(foot().querySelector("[aria-hidden=true]")).toBeTruthy();
  const label = document.createRange();
  label.selectNodeContents(foot().querySelector(".pay-label")!);
  const word = label.getClientRects()[0]!;
  const button = foot().getBoundingClientRect();
  expect(Math.abs(word.left + word.width / 2 - (button.left + button.width / 2))).toBeLessThan(1);
  first.reject(new Error("offline"));
  await flush(el);
  expect(foot().querySelector(".foot-amount")).toBeNull();
  expect(foot().querySelector("[aria-hidden=true]")).toBeTruthy();
  foot().click();
  await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("25.00");
  await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money("25.00"));
  await closeBillPay(el);
  await expect.poll(() => text(foot())).toContain(money("25.00"));
});

it("Counter close is disabled while a card payment is unconfirmed", async () => {
  const { screen } = await editableCounter();
  const counter = screen();
  counter.paymentUnconfirmed = true;
  await counter.updateComplete;
  expect(
    counterTicketMenu(counter).querySelector('[data-action="close-without-paying"]'),
  ).toHaveProperty("disabled", true);
});

it.each(["cancel", "unpaid", "changed"])(
  "Counter close preserves the bill on Back and handles the box response (%s)",
  async (scenario) => {
    const ending = scenario === "changed" ? "cancel" : scenario;
    const empty = { total: "0.00", dishes: [], cancelSlip: false };
    const lunch = {
      total: "35.00",
      dishes: [
        { lineId: "dish-1", name: "Lunch", quantity: "1", amount: "35.00", chargeKept: false },
      ],
    };
    const closeWithoutPaying = vi.fn().mockResolvedValue({ state: "closed", departures: [] });
    if (scenario === "changed") closeWithoutPaying.mockRejectedValueOnce({ code: "bill.changed" });
    const { el } = await sentWaitingOrder(
      () => "no",
      {
        readCloseWithoutPaying: vi.fn().mockResolvedValue({
          ending,
          receipt: null,
          served: ending === "cancel" ? empty : lunch,
          sent: ending === "cancel" ? { ...lunch, cancelSlip: true } : empty,
          held: empty,
          payments: [],
          paid: "0.00",
          tips: "0.00",
          unpaid: ending === "cancel" ? "0.00" : "35.00",
          correctedReceiptPrints: false,
          needs: [],
          refusal: null,
          shown: "box-preview",
        }),
        closeWithoutPaying,
      },
      "preparing",
      false,
      false,
      { saved: false },
    );
    const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
    const open = async () => {
      const menu = counterTicketMenu(counter);
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      expect(menu.querySelector('[data-action="discard"]')).toBeNull();
      const row = menu.querySelector('[data-action="close-without-paying"]');
      expect(row).toBeTruthy();
      expect(row!.querySelector("wt-menu-row")!.description).toBe("");
      await userEvent.click(row!);
      await flush(el);
      return el.shadowRoot!.querySelector("till-close-without-paying")!;
    };
    emit(await open(), "back");
    await flush(el);
    expect(closeWithoutPaying).not.toHaveBeenCalled();
    expect(counter.store.id).toBe("placed-order");
    const sheet = await open();
    if (ending === "cancel")
      expect(sheet.shadowRoot!.querySelector(".main")!.textContent!.trim()).toBe("Cancel No. 7");
    else
      expect(sheet.shadowRoot!.querySelector(".main")!.textContent!.trim()).toBe(
        `Record ${money("35.00")} unpaid`,
      );
    await userEvent.click(sheet.shadowRoot!.querySelector(".main")!);
    await flush(el);
    expect(closeWithoutPaying).toHaveBeenCalledWith(
      "placed-order",
      {
        submissionId: expect.any(String),
        ending,
        shown: "box-preview",
        expectedRevision: 0,
        expectedEdits: [
          { billId: "placed-order", editorVersion: 2, draftId: null, draftRevision: null },
        ],
      },
      expect.anything(),
    );
    if (scenario === "changed") {
      expect(counter.store.id).toBe("placed-order");
      expect(appRefusal(el)?.textContent).toContain(t("close_without_paying.changed"));
    } else expect(counter.store.id).not.toBe("placed-order");
  },
);

it.each([
  [
    "on the Counter's list: nothing when the box's answer names no print",
    false,
    undefined,
    true,
    false,
  ],
  ["on the Counter's list: why the receipt did not print", false, "not_queued", true, false],
  [
    "on the Counter's list: why the receipt did not print and that the list could not refresh",
    false,
    "not_queued",
    false,
    false,
  ],
  [
    "behind and after the refund window: why the credit did not print",
    true,
    "not_queued",
    true,
    false,
  ],
  ["after a completed refund: why the credit did not print", true, "not_queued", true, true],
] as const)("Counter close says %s", async (_, held, status, listRead, complete) => {
  const empty = { total: "0.00", dishes: [], cancelSlip: false };
  const payment = paymentOf({ id: "p1", applied: "5.00", tendered: "5.00" });
  let closed = false;
  const { el, api } = await sentWaitingOrder(
    () => (closed ? "handed-over" : "no"),
    {
      listAdjustmentReasons: vi.fn().mockResolvedValue([cancelReason]),
      refundBillPayment: vi.fn().mockResolvedValue({
        refund: {
          id: "r1",
          paymentId: "p1",
          appliedAmount: "5.00",
          tipAmount: "0.00",
          state: "completed",
          reason: "Charged twice",
        },
        balance: balanceOf({
          workingOrderId: "placed-order",
          status: "settled",
          total: "0.00",
          outstanding: "0.00",
        }),
      }),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue({ roles: [roleOf("receipt", null, [BAR_PRINTER])] }),
      getBillBalance: vi.fn(async () =>
        balanceOf({
          workingOrderId: "placed-order",
          status: "placed",
          total: closed ? "0.00" : "35.00",
          ...(held && { payments: [payment], received: "5.00" }),
          outstanding: closed ? "0.00" : "35.00",
          ...(held && closed && { overpaid: "5.00", cancelled: true as const }),
        }),
      ),
      readCloseWithoutPaying: vi.fn().mockResolvedValue({
        ending: held ? "cancel" : "unpaid",
        receipt: null,
        served: empty,
        sent: empty,
        held: empty,
        payments: [],
        paid: held ? "5.00" : "0.00",
        tips: "0.00",
        unpaid: "35.00",
        correctedReceiptPrints: false,
        needs: [],
        refusal: null,
        shown: "box-preview",
      }),
      closeWithoutPaying: vi.fn(async () => {
        closed = true;
        return {
          state: "closed",
          departures: [],
          ...(status && { receiptPrint: { status, thisDevice: true } }),
        };
      }),
    },
    "ready-printed",
  );
  const said = () => appRefusals(el).map((line) => line.textContent!.trim());
  const listFailure = () =>
    el
      .shadowRoot!.querySelector('[data-refresh-notice="held"] .refresh-message')!
      .textContent!.trim();
  expect(listFailure()).toBe("");
  if (!listRead)
    vi.mocked(api.listWorkingOrders).mockRejectedValue({ code: "server.internal", status: 500 });
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  emit(counter, "close-without-paying", { workingOrderId: "placed-order", counterLabel: "No. 7" });
  await flush(el);
  await userEvent.click(
    el.shadowRoot!.querySelector("till-close-without-paying")!.shadowRoot!.querySelector(".main")!,
  );
  await flush(el);
  const reason = "No receipt printer is assigned to this device.";
  const box = ["Receipt could not print. " + reason];
  const line = status ? (held ? [reason] : box) : [];
  const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
  expect(refund() !== null).toBe(held);
  expect(counter.store.id === "placed-order").toBe(held);
  expect(said()).toEqual(line);
  expect(listFailure()).toBe(listRead ? "" : "The list of parked orders could not refresh.");
  if (!held) return;
  if (complete) {
    const dialog = refund()!.shadowRoot!;
    emit(dialog.querySelector("wt-combobox[name=reason]")!, "wt-change", {
      value: cancelReason.id,
    });
    await flush(el);
    pastEarlyPress();
    await userEvent.click(dialog.querySelector("[data-refund-continue]")!);
    await expect.poll(refund).toBeNull();
    expect(api.refundBillPayment).toHaveBeenCalledOnce();
    await expect.poll(said).toEqual(box);
    expect(appRefusals(el)[0]!.matches('wt-banner[variant="floating-dismissible"]')).toBe(true);
    return;
  }
  emit(refund()!, "bill-refund-close");
  await expect.poll(refund).toBeNull();
  expect(said()).toEqual(line);
  const warning = appRefusals(el)[0]!;
  const foot = warning.closest("wt-foot-button-bar")!.getBoundingClientRect();
  const bounds = warning.getBoundingClientRect();
  expect(bounds.left - foot.left).toBeCloseTo(12, 0);
  expect(foot.right - bounds.right).toBeCloseTo(12, 0);
  expect(bounds.top - foot.top).toBeCloseTo(11, 0);
  expect(foot.bottom - bounds.bottom).toBeCloseTo(22, 0);
});

it("Counter close offers a refund when cancelling a printed order holding money", async () => {
  const empty = { total: "0.00", dishes: [], cancelSlip: false };
  const payment = paymentOf({ id: "p1", applied: "5.00", tendered: "5.00" });
  let cancelled = false;
  const { el } = await sentWaitingOrder(
    () => "no",
    {
      getBillBalance: vi.fn(async () =>
        balanceOf({
          workingOrderId: "placed-order",
          status: "placed",
          total: cancelled ? "0.00" : "35.00",
          payments: [payment],
          received: "5.00",
          outstanding: cancelled ? "0.00" : "30.00",
          overpaid: cancelled ? "5.00" : "0.00",
          ...(cancelled ? { cancelled: true as const } : {}),
        }),
      ),
      readCloseWithoutPaying: vi.fn().mockResolvedValue({
        ending: "cancel",
        receipt: { number: "A/9", issuedAt: "2026-11-10T10:00:00Z", printedAt: null },
        served: empty,
        sent: empty,
        held: empty,
        payments: [{ method: "cash", amount: "5.00" }],
        paid: "5.00",
        tips: "0.00",
        unpaid: "-5.00",
        correctedReceiptPrints: true,
        needs: [],
        refusal: null,
        shown: "printed",
      }),
      closeWithoutPaying: vi.fn(async () => {
        cancelled = true;
        return { state: "closed", departures: [] };
      }),
    },
    "ready-printed",
  );
  const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
  const menu = counterTicketMenu(counter);
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  const close = menu.querySelector('[data-action="close-without-paying"]');
  expect(close).toBeTruthy();
  await userEvent.click(close!);
  await flush(el);
  await userEvent.click(
    el.shadowRoot!.querySelector("till-close-without-paying")!.shadowRoot!.querySelector(".main")!,
  );
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toMatchObject({
    payment: { id: "p1" },
    suggested: "5.00",
  });
  expect(
    counterTicketMenu(counter).querySelector('[data-action="close-without-paying"]'),
  ).toBeNull();
});

it("signing out after paying for one dish keeps the unpaid dish on the Counter order", async () => {
  let paid: "no" | "items" = "no";
  const { el } = await sentWaitingOrder(
    () => paid,
    oneDishByCard(() => (paid = "items")),
  );
  await payOneDishByCard(el);
  const store = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!.store;
  await expect.poll(() => store.lineCount).toBe(1);
  emit(shell(el), "logout");
  await expect.poll(() => lock(el)).not.toBeNull();
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  expect(lock(el)).toBeNull();
  expect(store.id).toBe("placed-order");
  expect(store.lineCount).toBe(1);
});

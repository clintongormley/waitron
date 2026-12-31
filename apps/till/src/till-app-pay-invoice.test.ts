import { holdNext } from "../test/clock-app.js";
import { stalledBox } from "../test/stalled-read.js";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { appRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { CloseWithoutPayingView } from "./api/client.js";
import {
  BAR_PRINTER,
  balanceOf,
  bill120,
  cashCollection,
  receivedCash,
  billOf,
  cash,
  payWithTip,
  tipPayment,
  dialog,
  discardUnsavedLeave,
  emit,
  equipmentItem,
  flush,
  inDialog,
  invoiceOf,
  openDialog,
  openTable,
  press,
  readyBillCharge,
  choosePayMethod,
  choosePayWay,
  splitAmong,
  paidScreen,
  resetBillPayDrafts,
  roleOf,
  shell,
  showBillFooter,
  stubApi,
  takeBillPaymentFromDialog,
  tableOrder,
  takenOf,
  text,
  type,
  paymentOf,
  orderTakingTill,
} from "../test/bill-pay-app.js";
import type { TillApi } from "./api/client.js";
import { openSharedFoundPay, takeCash } from "../test/cash-pay.js";
import {
  OFFICE,
  SPANISH_CUSTOMER,
  fill,
  openCounterPay,
  openPayInvoice,
  openTablePay,
  payInvoiceLine,
  payReceiptInstead,
  retrievedCounterOrder,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { invoiceBack, invoiceScreen } from "../test/invoice-screen.js";
import { billOptions, billRow, listPage } from "../test/find-bill-fixtures.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  panelBackButton,
  resetPage,
  segmentedButton,
} from "./widgets/test-helpers.js";
import { refusalText } from "./widgets/pay-refusal.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import { setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApp } from "./till-app.js";
import type { PartyBill } from "./api/floor-api.js";
import "./till-app.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const officeItem = equipmentItem(OFFICE.id, OFFICE.name, { kind: "a4" });
const equipment = {
  getDeviceEquipment: vi.fn().mockResolvedValue({
    roles: [
      roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
      roleOf("invoice", officeItem, [officeItem]),
    ],
  }),
};
const options = {
  getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
    printers: [OFFICE],
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  }),
};
const recipient = {
  taxId: "12345678Z",
  legalName: "Example Guest",
  address: "1 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const fullBill = (over: Partial<PartyBill> = {}) =>
  billOf({
    revision: 8,
    invoiceType: "F1",
    recipient,
    invoiceDelivery: { medium: "a4", pagePrinterId: OFFICE.id },
    ...over,
  } as Partial<PartyBill>);

/** The party's bills read `before` until the bill's choice is saved, and `after` from then on. */
function billsUntilSaved(before: PartyBill, after: PartyBill) {
  let saved = false;
  return {
    getPartyBills: vi.fn(async () => [saved ? after : before]),
    setOrderInvoiceChoice: vi.fn(async () => {
      saved = true;
      return { revision: after.revision };
    }),
  };
}

/** The line's two parts, "Full invoice · <name>" and how it is sent, joined by " / ". */
function lineText(el: TillApp): string {
  const root = payInvoiceLine(el)?.shadowRoot;
  const delivery = text(root?.querySelector("[data-pay-invoice-delivery]"));
  const whole = text(root?.querySelector("[data-pay-invoice-text]"));
  return delivery === "" ? whole : `${whole.slice(0, -delivery.length).trim()} / ${delivery}`;
}

/** The invoice a payment's request names as the one Pay showed. */
const shownIn = (call: readonly unknown[]) => (call[1] as { shownInvoice?: unknown }).shownInvoice;

function focusedOn(host: Element): boolean {
  for (let at = document.activeElement; at !== null; at = at.shadowRoot?.activeElement ?? null)
    if (at === host) return true;
  return false;
}

function counterPayApi() {
  return {
    ...equipment,
    ...options,
    previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
    takeBillPayment: vi.fn(async () =>
      takenOf(
        { applied: "30.00", tendered: "30.00", change: "0.00" },
        { workingOrderId: "wo-1", status: "settled", total: "30.00", received: "30.00" },
      ),
    ),
  };
}

it("takes Tip on a retrieved Counter order", async () => {
  const tip = tipPayment(
    balanceOf({ workingOrderId: "wo-1", total: "30.00", received: "10.00", outstanding: "20.00" }),
    "12.00",
    "18.00",
  );
  const { el } = await retrievedCounterOrder(null, { ...counterPayApi(), ...tip.api });
  await openCounterPay(el);
  const screen = await openPayInvoice(el);
  await fill(screen, SPANISH_CUSTOMER);
  await useFullInvoice(el, screen);
  await expect.poll(() => payInvoiceLine(el)?.invoice?.name).toBe(recipient.legalName);
  await payWithTip(el);
  expect(tip.api.useTip.mock.calls[0]?.[1].shownInvoice).toEqual({ taxId: recipient.taxId });
  expect(tip.api.useTip.mock.calls.map(([id]) => id)).toEqual(["wo-1"]);
  expect(paidScreen(el)?.next).toContain("€18.00");
});

describe("Pay placement", () => {
  it.each(["table", "Counter"] as const)(
    "opens Equipment under its button within wide %s Pay",
    async (surface) => {
      await pageAt(1920, 1080);
      try {
        const { el } =
          surface === "table"
            ? await openTablePay(equipment)
            : await retrievedCounterOrder(null, counterPayApi());
        if (surface === "Counter") await openCounterPay(el);
        const payment = dialog(el)!;
        const native = payment
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector("dialog")!;
        const area = native.getBoundingClientRect();
        expect(area.left).toBeGreaterThan(0);
        const equipmentSheet = payment.shadowRoot!.querySelector("till-device-sheet")!;
        await equipmentSheet.updateComplete;
        const menu = equipmentSheet.shadowRoot!.querySelector("wt-row-actions")!;
        const trigger = menu.shadowRoot!.querySelector('[part="trigger"]')!;
        await userEvent.click(trigger);
        const panel = actionSheetPart(menu.shadowRoot!, "sheet");
        await slidIn(panel);
        const box = panel.getBoundingClientRect();
        expect(box.width).toBeCloseTo(Math.min(420, area.width - 8), 0);
        expect(box.left).toBeGreaterThanOrEqual(area.left - 0.5);
        expect(box.right).toBeLessThanOrEqual(area.right + 0.5);
        expect(box.top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 8, 0);
      } finally {
        await resetPage();
      }
    },
  );

  it.each(["table", "Counter"] as const)(
    "docks %s Pay and its invoice details in the visible order",
    async (surface) => {
      const viewport = { width: innerWidth, height: innerHeight };
      try {
        await page.viewport(1180, 820);
        const { el } =
          surface === "table"
            ? await openTablePay(options)
            : await retrievedCounterOrder(null, counterPayApi());
        if (surface === "Counter") await openCounterPay(el);
        el.parentElement!.setAttribute("data-theme", "dark");
        const order =
          surface === "table"
            ? tableOrder(el).shadowRoot!.querySelector("[data-draft-pane]")!
            : el
                .shadowRoot!.querySelector("till-counter-screen")!
                .shadowRoot!.querySelector(".basket-cell")!;
        const pay = inDialog(el, "wt-dialog")!.shadowRoot!.querySelector("dialog")!;
        expect(order.getBoundingClientRect().left).toBeGreaterThan(0);
        await expect
          .poll(() => pay.getBoundingClientRect().left)
          .toBeCloseTo(order.getBoundingClientRect().left, 0);

        const invoice = await openPayInvoice(el);
        const details = invoice
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector("dialog")!;
        await expect
          .poll(() => details.getBoundingClientRect().left)
          .toBeCloseTo(order.getBoundingClientRect().left, 0);
        for (const modal of [pay, details]) {
          expect(modal.getBoundingClientRect().bottom).toBeCloseTo(innerHeight, 0);
          const body = modal.querySelector('[part="body"]')!;
          expect.soft(getComputedStyle(body).borderInlineStartWidth).toBe("1px");
          expect.soft(getComputedStyle(body).borderInlineStartColor).not.toBe("rgba(0, 0, 0, 0)");
        }
        expect(getComputedStyle(pay, "::backdrop").backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
        expect(getComputedStyle(details, "::backdrop").backgroundColor).toBe("rgba(0, 0, 0, 0)");
        await userEvent.click(invoiceBack(invoice));
        await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());

        for (const [width, height] of [
          [390, 844],
          [844, 390],
          [1180, 390],
        ] as const) {
          await page.viewport(width, height);
          await expect.poll(() => pay.getBoundingClientRect().left).toBe(0);
          expect(pay.getBoundingClientRect().right).toBe(width);
          await expect.poll(() => pay.getBoundingClientRect().bottom).toBeCloseTo(height, 0);
        }
        await page.viewport(1180, 820);
        await expect
          .poll(() => pay.getBoundingClientRect().left)
          .toBeCloseTo(order.getBoundingClientRect().left, 0);
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );
});

describe("Pay's Full invoice instead on the Counter", () => {
  it.each([true, false])(
    "saves the full invoice before the payment, and shows its line (email %s)",
    async (emailAvailable) => {
      const { el, api } = await retrievedCounterOrder(null, {
        ...counterPayApi(),
        getInvoiceDeliveryOptions: vi
          .fn()
          .mockResolvedValue({ printers: [OFFICE], emailAvailable }),
      });
      await openCounterPay(el);
      await vi.waitFor(() => expect(payInvoiceLine(el)?.hidden).toBe(false));
      expect(payInvoiceLine(el)!.invoice).toBeNull();

      const screen = await openPayInvoice(el);
      expect(screen.backLabel).toBe(t("bill_pay.title"));
      if (emailAvailable) expect(screen.shadowRoot!.querySelector('[name="printer"]')).toBeNull();
      else expect(screen.shadowRoot!.querySelector('[name="printer"]')).not.toBeNull();
      await fill(screen, SPANISH_CUSTOMER);
      const quotes = vi.mocked(api.previewBillPayment).mock.calls.length;
      await useFullInvoice(el, screen);
      await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());

      expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
      expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls[0]![1]).toMatchObject({
        invoiceType: "F1",
      });
      await vi.waitFor(() =>
        expect(lineText(el)).toBe(
          emailAvailable
            ? "Full invoice · Example Guest"
            : "Full invoice · Example Guest / Printed on Office",
        ),
      );
      await vi.waitFor(() =>
        expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBeGreaterThan(quotes),
      );

      expect(dialog(el)?.invoicePrinter?.name).toBe("Office");
      await takeCash(el, { tendered: "30" });
      await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
      expect(vi.mocked(api.setOrderInvoiceChoice).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(api.takeBillPayment).mock.invocationCallOrder[0]!,
      );
      expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
      expect(shownIn(vi.mocked(api.takeBillPayment).mock.calls[0]!)).toEqual({
        taxId: "12345678Z",
      });
    },
  );

  it("keeps a refused save on the screen and Pay on a receipt", async () => {
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      setOrderInvoiceChoice: vi.fn().mockRejectedValue({ code: "invoice.choice_locked" }),
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);

    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
    expect(invoiceScreen(el)).not.toBeNull();
    expect(screen.refusal).toBe(codeMessage("invoice.choice_locked"));
    expect(payInvoiceLine(el)!.invoice).toBeNull();
  });

  it("Receipt instead, then Cash, pays with a receipt", async () => {
    const { el, api } = await retrievedCounterOrder(null, counterPayApi());
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    vi.mocked(api.setOrderInvoiceChoice).mockResolvedValue({ revision: 2 });

    await payReceiptInstead(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.lastCall![1]).toMatchObject({
      invoiceType: "F2",
      recipient: null,
    });

    await takeCash(el, { tendered: "30" });
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledTimes(2);
  });
});

describe("Pay's Full invoice instead at a table", () => {
  it("saves through the bill's choice, then Charge pays the full invoice at a fresh amount", async () => {
    const bills = billsUntilSaved(billOf(), fullBill());
    const takeBillPayment = vi.fn(async () =>
      takenOf({ applied: "120.00" }, { status: "settled", received: "120.00" }),
    );
    const { el, api } = await openTablePay({
      ...equipment,
      ...options,
      getTill: vi.fn().mockResolvedValue({
        ...orderTakingTill,
        cardProvider: "simulator",
        tipsEnabled: false,
        capabilities: [...orderTakingTill.capabilities, "integrated-card-payment"],
        fullInvoices: true,
      }),
      ...bills,
      previewBillPayment: vi.fn().mockResolvedValue({
        kind: "allocated",
        applied: "120.00",
        tip: "0.00",
        charged: "120.00",
        change: null,
      }),
      takeBillPayment,
    });
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    const screen = await openPayInvoice(el);
    expect(screen.backLabel).toBe(t("bill_pay.title"));
    await fill(screen, SPANISH_CUSTOMER);
    const quotes = vi.mocked(api.previewBillPayment).mock.calls.length;
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());

    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await vi.waitFor(() =>
      expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBeGreaterThan(quotes),
    );

    await takeBillPaymentFromDialog(el);
    await press(el, "[data-demo-reader-captured]");
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.invocationCallOrder[0]).toBeLessThan(
      takeBillPayment.mock.invocationCallOrder[0]!,
    );
    expect(shownIn(takeBillPayment.mock.calls[0]!)).toEqual({ taxId: recipient.taxId });
  });

  it("names a printed bill's full invoice when it is paid, though Pay draws no invoice line", async () => {
    const takeBillPayment = vi.fn(async () =>
      takenOf({ applied: "120.00", tendered: "120.00", change: "0.00" }, { status: "settled" }),
    );
    const { el } = await openTablePay({
      ...options,
      previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          fullBill({ status: "placed", invoiceNumber: "F-7", receiptAvailable: true }),
        ]),
      takeBillPayment,
    });
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    expect(payInvoiceLine(el)).toBeNull();
    await takeCash(el, { tendered: "120" });
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
    expect(shownIn(takeBillPayment.mock.calls[0]!)).toEqual({ taxId: recipient.taxId });
  });

  const reissueReceipt = {
    getTill: vi.fn().mockResolvedValue({
      ...orderTakingTill,
      fullInvoices: true,
    }),
    previewFullInvoice: vi.fn().mockResolvedValue(undefined),
  };

  it.each([false, true])(
    "opens a printed receipt's bill's receipt and Back returns to the table, show replacement %s",
    async (show) => {
      const getTransactionReceipt = vi.fn().mockResolvedValue(invoiceOf("120.00"));
      const { el } = await openTablePay({
        ...reissueReceipt,
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            billOf({ status: "placed", invoiceNumber: "A-7", receiptAvailable: true }),
          ]),
        getBillBalance: vi.fn().mockResolvedValue(balanceOf({ status: "placed", saleId: "s-7" })),
        getTransactionReceipt,
      });
      await vi.waitFor(() => expect(payInvoiceLine(el)?.hidden).toBe(false));
      payInvoiceLine(el)!
        .shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-instead]")!
        .click();

      await vi.waitFor(() =>
        expect(getTransactionReceipt).toHaveBeenCalledWith("s-7", expect.anything()),
      );
      expect(dialog(el)).toBeNull();
      const ticket = () => el.shadowRoot!.querySelector("till-ticket-view");
      await vi.waitFor(() => expect(ticket()?.saleId).toBe("s-7"));
      if (show) {
        ticket()!.dispatchEvent(
          new CustomEvent("full-invoice-show", { detail: { saleId: "replacement" } }),
        );
        await expect.poll(() => ticket()?.saleId).toBe("replacement");
      }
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
      expect(el.shadowRoot!.querySelector("till-find-bill-screen:not([hidden])")).toBeNull();
      expect(tableOrder(el)).not.toBeNull();
    },
  );

  it("opens no Give money back over the receipt, though its bill took a payment", async () => {
    const getRefundableTenders = vi.fn().mockResolvedValue([
      {
        tenderId: "11111111-1111-4111-8111-111111111111",
        method: "cash",
        last4: null,
        appliedRemaining: "30.00",
        tipRemaining: "0.00",
        pendingRefundId: null,
        manual: false,
      },
    ]);
    const { el } = await openTablePay({
      ...reissueReceipt,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ status: "placed", invoiceNumber: "A-7", receiptAvailable: true }),
        ]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          status: "placed",
          saleId: "s-7",
          received: "30.00",
          outstanding: "90.00",
          payments: [paymentOf({ applied: "30.00", saleId: "s-7" })],
        }),
      ),
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("120.00")),
      getRefundableTenders,
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)?.hidden).toBe(false));
    payInvoiceLine(el)!
      .shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-instead]")!
      .click();

    const ticket = () => el.shadowRoot!.querySelector("till-ticket-view");
    await vi.waitFor(() => expect(ticket()?.saleId).toBe("s-7"));
    await vi.waitFor(() => expect(getRefundableTenders).toHaveBeenCalled());
    await flush(el, 4);
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")).toBeNull();
  });

  it.each([
    ["opens the receipt", undefined],
    ["offers nothing once the receipt was made a full invoice", true as const],
  ])("%s of a bill left unpaid, from Find a bill's collection window", async (_, reissued) => {
    const found = billRow({
      workingOrderId: "wo-1",
      orderStatus: "placed",
      collectionStatus: "left_without_paying",
      invoiceType: "F2",
      saleId: "s-9",
      ...(reissued && { reissued }),
    });
    const getTransactionReceipt = vi.fn(() => new Promise(() => {}));
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({ ...orderTakingTill, fullInvoices: true }),
      getFindBill: vi.fn().mockResolvedValue(found),
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listBills: vi.fn().mockResolvedValue(listPage([found])),
      getTransactionReceipt,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    emit(shell(el), "find-bill");
    await flush(el);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: found });
    const shown = () => el.shadowRoot!.querySelector("till-find-bill-dialog")?.shadowRoot;
    await vi.waitFor(() => expect(shown()?.querySelector("wt-form-actions")).toBeTruthy());
    const link = shown()!.querySelector<HTMLElement>("[data-full-invoice-instead]");
    expect(link === null).toBe(reissued === true);
    if (reissued) return;
    link!.click();

    await vi.waitFor(() =>
      expect(getTransactionReceipt).toHaveBeenCalledWith("s-9", expect.anything()),
    );
  });

  it("opens a saved invoice address on Email even with a receipt printer", async () => {
    const { el } = await openTablePay({
      ...equipment,
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
        printers: [OFFICE],
        emailAvailable: true,
        emailNeedsReceiptContact: false,
      }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          fullBill({ invoiceDelivery: { medium: "email", recipient: "accounts@example.org" } }),
        ]),
    });
    const root = dialog(el)!.shadowRoot!;
    await vi.waitFor(() =>
      expect(
        root.querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="email"]')?.value,
      ).toBe("accounts@example.org"),
    );
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
        'wt-segmented-control[name="delivery"]',
      )?.value,
    ).toBe("email");
  });

  it("offers the bill invoice address only on the last equal share and saves it before Cash", async () => {
    const before = fullBill({ invoiceDelivery: { medium: "email", recipient: "old@example.org" } });
    const delivery = { medium: "email" as const, recipient: "new@example.org" };
    const saved = billsUntilSaved(before, fullBill({ revision: 9, invoiceDelivery: delivery }));
    const { el } = await openTablePay({
      ...equipment,
      ...saved,
      getInvoiceDeliveryOptions: vi
        .fn()
        .mockResolvedValue({ printers: [OFFICE], emailAvailable: true }),
      previewBillPayment: vi.fn().mockResolvedValue(cash("60.00", "0.00")),
      takeBillPayment: vi.fn().mockResolvedValueOnce(
        takenOf(
          {
            id: "first",
            method: "cash",
            entry: null,
            applied: "60.00",
            tendered: "60.00",
            change: "0.00",
          },
          { received: "60.00", outstanding: "60.00" },
        ),
      ),
    });
    const root = dialog(el)!.shadowRoot!;
    const input = () =>
      root.querySelector('.invoice-way wt-input[name="email"]')?.shadowRoot?.querySelector("input");
    await expect.poll(() => input()?.value).toBe("old@example.org");
    await choosePayWay(el, "share");
    await splitAmong(el, 2);
    expect(root.querySelector(".invoice-way")).toBeNull();
    await choosePayMethod(el, "cash");
    await takeCash(el, { tendered: "60" });
    await expect.poll(() => paidScreen(el)?.label).toBe("Guest 1 paid");
    await press(el, "[data-pay-next]");
    await expect.poll(() => input()?.value).toBe("old@example.org");
    await userEvent.fill(input()!, delivery.recipient);
    const saving = holdNext(saved.setOrderInvoiceChoice);
    await choosePayMethod(el, "cash");
    expect(saved.setOrderInvoiceChoice).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ recipient, delivery }),
      expect.anything(),
    );
    expect(root.querySelector("[data-cash-pay]")).toBeNull();
    saving.release();
    await expect.poll(() => root.querySelector("[data-cash-pay]")).not.toBeNull();
  });

  it.each([false, true])(
    "saves a changed invoice address before Other card machine, refused %s",
    async (refused) => {
      const before = fullBill({
        invoiceDelivery: { medium: "email", recipient: "old@example.org" },
      });
      const delivery = { medium: "email" as const, recipient: "new@example.org" };
      const saved = billsUntilSaved(before, fullBill({ revision: 9, invoiceDelivery: delivery }));
      if (refused)
        saved.setOrderInvoiceChoice.mockRejectedValueOnce({ code: "invoice.choice_locked" });
      const { el, api } = await openTablePay({
        ...equipment,
        ...saved,
        getTill: vi.fn().mockResolvedValue({
          ...orderTakingTill,
          fullInvoices: true,
          capabilities: [...orderTakingTill.capabilities, "hand-keyed-card-payment"],
        }),
        getInvoiceDeliveryOptions: vi
          .fn()
          .mockResolvedValue({ printers: [OFFICE], emailAvailable: true }),
        previewBillPayment: vi
          .fn()
          .mockResolvedValue({ ...cash("120.00", "0.00"), charged: "120.00", change: null }),
      });
      const root = dialog(el)!.shadowRoot!;
      const input = () =>
        root.querySelector('wt-input[name="email"]')?.shadowRoot?.querySelector("input");
      await vi.waitFor(() => expect(input()?.value).toBe("old@example.org"));
      await userEvent.fill(input()!, delivery.recipient);
      const preview = vi.mocked(api.previewBillPayment);
      await vi.waitFor(() => expect(dialog(el)?.checkedQuote).toBeTruthy());
      preview.mockClear();
      await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-manual]")!);
      await vi.waitFor(() =>
        expect(saved.setOrderInvoiceChoice).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({ revision: 8, recipient, delivery }),
          expect.anything(),
        ),
      );
      if (refused) {
        await vi.waitFor(() => expect(dialog(el)?.refusal?.code).toBe("invoice.choice_locked"));
        expect(input()?.value).toBe(delivery.recipient);
        expect(inDialog(el, "[data-pay-continue]")).toBeNull();
        expect(api.takeBillPayment).not.toHaveBeenCalled();
      } else {
        await vi.waitFor(() => expect(inDialog(el, "[data-pay-continue]")?.disabled).toBe(false));
        await vi.waitFor(() => expect(preview).toHaveBeenCalled());
        expect(saved.setOrderInvoiceChoice.mock.invocationCallOrder[0]).toBeLessThan(
          preview.mock.invocationCallOrder[0]!,
        );
      }
    },
  );

  it.each([true, false])(
    "returns to the current invoice printer after email (retry %s)",
    async (retry) => {
      const back = { ...OFFICE, id: "pp-back", name: "Back office" };
      const picked = equipmentItem(back.id, back.name, { kind: "a4" });
      const available = vi.fn().mockResolvedValue({
        printers: retry ? [back] : [OFFICE, { ...back, own: null }],
        emailAvailable: true,
      });
      if (retry) available.mockResolvedValueOnce({ printers: [OFFICE], emailAvailable: true });
      const save = vi
        .fn()
        .mockRejectedValue({ code: "invoice_delivery.printer_invalid", status: 422 });
      const { el } = await openTablePay({
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [roleOf("invoice", retry ? officeItem : picked, [officeItem, picked])],
        }),
        getInvoiceDeliveryOptions: available,
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            fullBill({ invoiceDelivery: { medium: "email", recipient: "guest@example.org" } }),
          ]),
        setOrderInvoiceChoice: save,
      });
      const root = dialog(el)!.shadowRoot!;
      await vi.waitFor(() => expect(root.querySelector('wt-input[name="email"]')).not.toBeNull());
      await userEvent.click(
        segmentedButton(root, 'wt-segmented-control[name="delivery"]', "print")!,
      );
      for (let i = 0; i < (retry ? 2 : 1); i++) {
        await vi.waitFor(() => expect(inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false));
        await press(el, "[data-quiet-pay-cash]");
        await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(i + 1));
      }
      if (retry)
        expect(save.mock.calls[0]![1].delivery).toEqual({ medium: "a4", pagePrinterId: OFFICE.id });
      expect(save.mock.calls.at(-1)![1].delivery).toEqual({ medium: "a4", pagePrinterId: back.id });
    },
  );

  it("saves Print on the invoice printer before charging the reader", async () => {
    const { el, api } = await openTablePay({
      ...equipment,
      ...cardTill(),
      ...billsUntilSaved(
        fullBill({ invoiceDelivery: { medium: "email", recipient: "accounts@example.org" } }),
        fullBill({ revision: 9 }),
      ),
      getInvoiceDeliveryOptions: vi
        .fn()
        .mockResolvedValue({ printers: [OFFICE], emailAvailable: true }),
    });
    const root = dialog(el)!.shadowRoot!;
    await vi.waitFor(() => expect(root.querySelector('wt-input[name="email"]')).not.toBeNull());
    await userEvent.click(segmentedButton(root, 'wt-segmented-control[name="delivery"]', "print")!);
    await userEvent.click(await readyBillCharge(el));
    await vi.waitFor(() => expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(inDialog(el, "[data-demo-reader-captured]")).not.toBeNull());
    await press(el, "[data-demo-reader-captured]");
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledBefore(vi.mocked(api.takeBillPayment));
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls[0]![1].delivery).toEqual({
      medium: "a4",
      pagePrinterId: OFFICE.id,
    });
  });

  it.each(["receipt", "invoice"])(
    "keeps a typed %s address off a new customer's full invoice",
    async (from) => {
      const receipt = billOf({ revision: 9 });
      const next = fullBill({ revision: 10, recipient: { ...recipient, legalName: "Beta" } });
      const { el } = await openTablePay({
        getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
        getInvoiceDeliveryOptions: vi
          .fn()
          .mockResolvedValue({ printers: [OFFICE], emailAvailable: true }),
        ...(from === "receipt"
          ? billsUntilSaved(receipt, next)
          : billsAfterSave(fullBill(), [[receipt], [next]])),
      });
      const root = dialog(el)!.shadowRoot!;
      const email = () => segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email");
      const input = () =>
        root.querySelector('wt-input[name="email"]')?.shadowRoot?.querySelector("input");
      await expect.poll(email).toBeTruthy();
      await userEvent.click(email()!);
      await userEvent.fill(input()!, "first@example.org");
      expect(input()?.value).toBe("first@example.org");
      if (from === "invoice") {
        await payReceiptInstead(el);
        await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
      }
      const screen = await openPayInvoice(el);
      await fill(screen, { ...SPANISH_CUSTOMER, legalName: "Beta" });
      await useFullInvoice(el, screen);
      await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice?.name).toBe("Beta"));
      await userEvent.click(email()!);
      expect(input()?.value).toBe("");
    },
  );

  it("drops the typed invoice address when a different customer is saved", async () => {
    const { el, api } = await openTablePay({
      ...equipment,
      ...billsUntilSaved(
        fullBill({ invoiceDelivery: { medium: "email", recipient: "saved@example.org" } }),
        fullBill({ revision: 9, recipient: { ...recipient, legalName: "Beta" } }),
      ),
      getInvoiceDeliveryOptions: vi
        .fn()
        .mockResolvedValue({ printers: [OFFICE], emailAvailable: true }),
    });
    const root = dialog(el)!.shadowRoot!;
    const ways = 'wt-segmented-control[name="delivery"]';
    await vi.waitFor(() => expect(root.querySelector(ways)).not.toBeNull());

    await userEvent.fill(
      root.querySelector('wt-input[name="email"]')!.shadowRoot!.querySelector("input")!,
      "first@example.org",
    );
    const screen = await openPayInvoice(el);
    await fill(screen, { legalName: "Beta" });
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice?.name).toBe("Beta"));
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls[0]![1].delivery).toEqual({
      medium: "a4",
      pagePrinterId: OFFICE.id,
    });
    expect(root.querySelector('wt-input[name="email"]')).toBeNull();
    await userEvent.click(segmentedButton(root, ways, "email")!);
    expect(
      root.querySelector('wt-input[name="email"]')?.shadowRoot?.querySelector("input")?.value,
    ).toBe("");
  });

  it.each(["other", "local"])(
    "does not save a withdrawn printer from %s when correcting a customer",
    async (deviceId) => {
      const { el, api } = await openTablePay({
        ...equipment,
        getInvoiceDeliveryOptions: vi
          .fn()
          .mockResolvedValue({ deviceId: "local", printers: [OFFICE], emailAvailable: true }),
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            fullBill({ invoiceDelivery: { medium: "a4", pagePrinterId: "pp-old", deviceId } }),
          ]),
      });
      await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice?.name).toBe(recipient.legalName));
      const screen = await openPayInvoice(el);
      await fill(screen, { legalName: "Beta" });
      await useFullInvoice(el, screen);
      expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls[0]![1].delivery).toEqual({
        medium: "a4",
        pagePrinterId: OFFICE.id,
      });
    },
  );

  it("lets staff pick a printer if the saved email is unavailable", async () => {
    const { el } = await openTablePay({
      ...options,
      ...equipment,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          fullBill({ invoiceDelivery: { medium: "email", recipient: "guest@example.org" } }),
        ]),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)?.invoice?.delivery?.by).toBe("email"));
    const screen = await openPayInvoice(el);
    expect(screen.shadowRoot!.querySelector('[name="printer"]')).not.toBeNull();
  });

  it.each(["failed", "disabled"])(
    "keeps the details choice when Pay cannot offer email (%s)",
    async (reason) => {
      const read = vi.fn().mockResolvedValue({ printers: [OFFICE], emailAvailable: true });
      if (reason === "failed")
        read.mockRejectedValueOnce(lostReply()).mockRejectedValueOnce(lostReply());
      else read.mockResolvedValueOnce({ printers: [OFFICE], emailAvailable: false });
      const { el } = await openTablePay({
        ...equipment,
        getInvoiceDeliveryOptions: read,
        getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
      });
      await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(reason === "failed" ? 2 : 1));
      const screen = await openPayInvoice(el);
      expect(screen.shadowRoot!.querySelector('[name="printer"]')).not.toBeNull();
    },
  );

  it("offers a printer when the box refuses the hidden default", async () => {
    const { el } = await openTablePay({
      ...equipment,
      getInvoiceDeliveryOptions: vi
        .fn()
        .mockResolvedValue({ printers: [OFFICE], emailAvailable: true }),
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
      setOrderInvoiceChoice: vi
        .fn()
        .mockRejectedValue({ code: "invoice_delivery.printer_invalid", status: 422 }),
    });
    await vi.waitFor(() => expect(dialog(el)?.receiptDelivery?.emailAvailable).toBe(true));
    const screen = await openPayInvoice(el);
    expect(screen.shadowRoot!.querySelector('[name="printer"]')).toBeNull();
    await fill(screen, { legalName: "Beta" });
    await useFullInvoice(el, screen);
    await vi.waitFor(() =>
      expect(screen.shadowRoot!.querySelector('[name="printer"]')).not.toBeNull(),
    );
  });

  it("reports a missing invoice printer only on Paid", async () => {
    const takeBillPayment = vi
      .fn()
      .mockResolvedValue(
        takenOf(
          { applied: "120.00", tendered: "120.00", change: "0.00" },
          { status: "settled", received: "120.00" },
          { ...invoiceOf("120.00"), invoiceType: "F1" },
        ),
      );
    const { el } = await openTablePay({
      takeBillPayment,
      previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
      getInvoiceDeliveries: vi.fn().mockResolvedValue({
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
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([fullBill({ invoiceDelivery: { medium: "receipt" } })]),
    });
    const root = dialog(el)!.shadowRoot!;
    await vi.waitFor(() =>
      expect(root.querySelector('wt-segmented-control[name="delivery"]')).not.toBeNull(),
    );
    expect.soft(root.textContent).not.toContain(t("document.no_receipt_printer_assigned_invoice"));
    await vi.waitFor(() => expect(inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false));
    await takeCash(el, { tendered: "120" });
    await expect
      .poll(
        () =>
          el
            .shadowRoot!.querySelector("till-settlement-document-dialog")
            ?.shadowRoot?.querySelector("[data-paid-delivery]")?.textContent,
      )
      .toContain(t("invoice.not_delivered"));
    expect(takeBillPayment).toHaveBeenCalledOnce();
  });

  it("reads a printer the equipment does not list as A4", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          fullBill({ invoiceDelivery: { medium: "a4", pagePrinterId: "pp-gone" } }),
        ]),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on A4");
  });

  it("names the receipt printer for receipt paper", async () => {
    const { el } = await openTablePay({
      ...equipment,
      ...options,
      getPartyBills: vi
        .fn()
        .mockResolvedValue([fullBill({ invoiceDelivery: { medium: "receipt" } })]),
    });
    await vi.waitFor(() =>
      expect(lineText(el)).toBe(`Full invoice · Example Guest / Printed on ${BAR_PRINTER.name}`),
    );
  });

  it("Receipt instead, then Cash, pays with a receipt", async () => {
    const takeBillPayment = vi.fn(async () =>
      takenOf({ applied: "40.00" }, { received: "40.00", outstanding: "80.00" }),
    );
    const { el, api } = await openTablePay({
      ...options,
      ...billsUntilSaved(fullBill(), billOf({ revision: 9 })),
      takeBillPayment,
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());

    await payReceiptInstead(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
    expect(vi.mocked(api.setOrderInvoiceChoice).mock.calls[0]![1]).toMatchObject({
      revision: 8,
      invoiceType: "F2",
      recipient: null,
    });

    await takeCash(el, { tendered: "50" });
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
  });

  it("Receipt instead on Pay leaves a document still offering its own Receipt instead alone", async () => {
    const switchA4ToReceipt = vi.fn().mockResolvedValue({});
    const transactionReceiptInstead = vi.fn().mockResolvedValue({});
    const { el, api } = await openTablePay({
      ...options,
      ...billsUntilSaved(fullBill(), billOf({ revision: 9 })),
      switchA4ToReceipt,
      transactionReceiptInstead,
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    // An earlier sale's document, its A4 invoice still able to become a receipt.
    Object.assign(el as unknown as Record<string, unknown>, {
      result: { ...invoiceOf("30.00"), invoiceType: "F1" },
      ticketWorkingOrderId: "wo-earlier",
      invoiceDeliveries: {
        current: null,
        originalCompleted: false,
        originalPrinterId: null,
        actions: { retryOriginal: null, print: null, receiptInstead: { deliveryId: "d1" } },
      },
    });

    await payReceiptInstead(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
    expect(switchA4ToReceipt).not.toHaveBeenCalled();
    expect(transactionReceiptInstead).not.toHaveBeenCalled();
  });

  it("shows invoice.choice_locked on Pay when Receipt instead is refused", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
      setOrderInvoiceChoice: vi.fn().mockRejectedValue({ code: "invoice.choice_locked" }),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);
    await vi.waitFor(() => expect(dialog(el)!.refusal).toEqual({ code: "invoice.choice_locked" }));
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error)
      .toBe(codeMessage("invoice.choice_locked"));
    expect(payInvoiceLine(el)!.invoice).not.toBeNull();
  });

  it("hides Receipt instead over the simplified-invoice limit", async () => {
    const { el } = await openTablePay({
      ...options,
      getTill: vi.fn().mockResolvedValue({
        ...orderTakingTill,
        fullInvoices: true,
        simplifiedInvoiceLimit: "3000.00",
      }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([fullBill({ total: "3000.01", outstanding: "3000.01" })]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(balanceOf({ total: "3000.01", outstanding: "3000.01" })),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    expect(payInvoiceLine(el)!.invoice).toMatchObject({ receiptAllowed: false });
  });

  it("hides the invoice screen's Receipt instead when Change opens it from Pay over the limit", async () => {
    const { el } = await openTablePay({
      ...options,
      getTill: vi.fn().mockResolvedValue({
        ...orderTakingTill,
        fullInvoices: true,
        simplifiedInvoiceLimit: "3000.00",
      }),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([fullBill({ total: "3000.01", outstanding: "3000.01" })]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(balanceOf({ total: "3000.01", outstanding: "3000.01" })),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    const screen = await openPayInvoice(el);
    expect(screen.shadowRoot!.querySelector("[data-invoice-simplified]")).toBeNull();
  });

  it("offers the invoice screen's Receipt instead when Change opens it from Pay under the limit", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    const screen = await openPayInvoice(el);
    expect(screen.shadowRoot!.querySelector("[data-invoice-simplified]")).not.toBeNull();
  });

  it("hides Receipt instead once the bill holds a payment", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill({ hasPayments: true })]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(
          balanceOf({ received: "50.00", outstanding: "70.00", payments: [paymentOf()] }),
        ),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    expect(payInvoiceLine(el)!.invoice).toMatchObject({ receiptAllowed: false });
  });

  it("offers Receipt instead at or under the limit with no payment", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    expect(payInvoiceLine(el)!.invoice).toMatchObject({ receiptAllowed: true });
  });

  it("gives focus back to the link after Back, and to Change after Use full invoice", async () => {
    const { el } = await openTablePay({ ...options, ...billsUntilSaved(billOf(), fullBill()) });
    let screen = await openPayInvoice(el);
    await userEvent.click(invoiceBack(screen));
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    const link = () =>
      payInvoiceLine(el)!.shadowRoot!.querySelector("[data-full-invoice-instead]")!;
    await vi.waitFor(() => expect(focusedOn(link())).toBe(true));

    screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    const change = () => payInvoiceLine(el)!.shadowRoot!.querySelector("[data-change-invoice]");
    await vi.waitFor(() => expect(change()).not.toBeNull());
    await vi.waitFor(() => expect(focusedOn(change()!)).toBe(true));
  });

  it("keeps the amount to pay on screen in landscape when focus comes back to Change", async () => {
    await page.viewport(844, 390);
    try {
      const { el } = await openTablePay({ ...options, ...billsUntilSaved(billOf(), fullBill()) });
      const screen = await openPayInvoice(el);
      await fill(screen, SPANISH_CUSTOMER);
      await useFullInvoice(el, screen);
      await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
      const change = () => payInvoiceLine(el)!.shadowRoot!.querySelector("[data-change-invoice]");
      await vi.waitFor(() => expect(focusedOn(change()!)).toBe(true));
      await new Promise(requestAnimationFrame);

      const amount = inDialog(el, "[data-quiet-pay-amount]")!.getBoundingClientRect();
      const bar = inDialog(el, "wt-top-bar")!.getBoundingClientRect();
      expect(amount.top).toBeGreaterThanOrEqual(bar.bottom);
      expect(amount.bottom).toBeLessThanOrEqual(window.innerHeight);
      const shown = change()!.getBoundingClientRect();
      expect(shown.top).toBeGreaterThanOrEqual(0);
      expect(shown.bottom).toBeLessThanOrEqual(window.innerHeight);
    } finally {
      await page.viewport(414, 896);
    }
  });

  it("draws no choice with full invoices off", async () => {
    const { el } = await openTablePay({
      getTill: vi.fn().mockResolvedValue({ ...orderTakingTill, fullInvoices: false }),
    });
    await flush(el);
    expect(dialog(el)).not.toBeNull();
    expect(payInvoiceLine(el)).toBeNull();
  });

  it("hides the choice while Pay is busy", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
      setOrderInvoiceChoice: vi.fn(() => new Promise(() => {})),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    expect(payInvoiceLine(el)!.hidden).toBe(false);
    await payReceiptInstead(el);
    expect(dialog(el)!.busy).toBe(true);
    expect(payInvoiceLine(el)!.hidden).toBe(true);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const charge = (el: TillApp) => inDialog(el, "[data-quiet-pay-card]")!;
const payMessage = (el: TillApp) => inDialog(el, "wt-form-actions")?.error;
const lostReply = () => new TypeError("Failed to fetch");

function cardTill() {
  return {
    getTill: vi.fn().mockResolvedValue({
      ...orderTakingTill,
      cardProvider: "simulator",
      tipsEnabled: false,
      capabilities: [...orderTakingTill.capabilities, "integrated-card-payment"],
      fullInvoices: true,
    }),
    previewBillPayment: vi.fn().mockResolvedValue({
      kind: "allocated",
      applied: "120.00",
      tip: "0.00",
      charged: "120.00",
      change: null,
    }),
    takeBillPayment: vi.fn(async () =>
      takenOf({ applied: "120.00" }, { status: "settled", received: "120.00" }),
    ),
  };
}

/** The party's bills read `before` until the choice is saved; each read after that gives the
 * next of `after`, failing for an Error, and the last one once the list runs out. */
function billsAfterSave(
  before: PartyBill,
  after: Array<PartyBill[] | Error | Promise<PartyBill[]>>,
) {
  let saved = false;
  return {
    getPartyBills: vi.fn(async () => {
      if (!saved) return [before];
      const next = after.length > 1 ? after.shift()! : after[0]!;
      if (next instanceof Error) throw next;
      return next;
    }),
    setOrderInvoiceChoice: vi.fn(async () => {
      saved = true;
      return { revision: 9 };
    }),
  };
}

describe("Pay reads the bill again after an invoice save, busy until the read ends", () => {
  it("keeps Charge off until the table's bills are read again after Use full invoice", async () => {
    const read = deferred<PartyBill[]>();
    const { el, api } = await openTablePay({
      ...equipment,
      ...options,
      ...cardTill(),
      ...billsAfterSave(billOf(), [read.promise]),
    });
    await readyBillCharge(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    await flush(el);

    expect(dialog(el)!.busy).toBe(true);
    expect(charge(el).disabled).toBe(true);
    charge(el).click();
    await flush(el);
    expect(api.takeBillPayment).not.toHaveBeenCalled();

    const quotes = vi.mocked(api.previewBillPayment).mock.calls.length;
    read.resolve([fullBill({ revision: 9 })]);
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    await userEvent.click(await readyBillCharge(el));
    await press(el, "[data-demo-reader-captured]");
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
    expect(vi.mocked(api.previewBillPayment).mock.calls.length).toBeGreaterThan(quotes);
  });

  it("stays busy after a table's Receipt instead until the bills are read again, then shows the receipt", async () => {
    const read = deferred<PartyBill[]>();
    const bills = billsAfterSave(fullBill(), [read.promise]);
    const { el } = await openTablePay({ ...options, ...cardTill(), ...bills });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);
    await vi.waitFor(() => expect(bills.setOrderInvoiceChoice).toHaveBeenCalledOnce());
    await flush(el);
    expect(dialog(el)!.busy).toBe(true);

    read.resolve([billOf({ revision: 9 })]);
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    expect(payInvoiceLine(el)!.invoice).toBeNull();
  });

  it("leaves Pay on the receipt it last read when the bills cannot be read after Use full invoice, and pays naming it", async () => {
    const { el, api } = await openTablePay({
      ...equipment,
      ...options,
      ...cardTill(),
      ...billsAfterSave(billOf(), [lostReply()]),
    });
    await readyBillCharge(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());

    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    expect(payInvoiceLine(el)!.invoice).toBeNull();
    await userEvent.click(await readyBillCharge(el));
    await press(el, "[data-demo-reader-captured]");
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
    expect(shownIn(vi.mocked(api.takeBillPayment).mock.calls[0]!)).toBeNull();
  });

  it.each(["a full invoice", "a receipt instead"])(
    "keeps a discounted bill's amount on the order's Pay button after %s is saved from Pay",
    async (saved) => {
      const half = { total: "60.00", outstanding: "60.00" };
      const makeFull = saved === "a full invoice";
      const [before, after] = makeFull ? [billOf, fullBill] : [fullBill, billOf];
      const bills = billsAfterSave(before({ ...half, revision: 0 }), [
        [after({ ...half, revision: 9 })],
      ]);
      const getTabLines = vi.fn(async () => ({
        lines: bill120,
        revision: bills.setOrderInvoiceChoice.mock.calls.length === 0 ? 0 : 9,
      }));
      const box = { ...equipment, ...options, ...cardTill(), ...bills, getTabLines };
      const { el } = await openTablePay(box);
      const pay = () => text(tableOrder(el).shadowRoot!.querySelector("[data-foot=pay]"));
      await expect.poll(pay).toBe("Pay €60.00");
      if (makeFull) {
        const screen = await openPayInvoice(el);
        await fill(screen, SPANISH_CUSTOMER);
        await useFullInvoice(el, screen);
      } else await payReceiptInstead(el);
      await expect.poll(() => tableOrder(el).bills[0]!.revision).toBe(9);
      await flush(el);
      expect(pay()).toBe("Pay €60.00");
    },
  );

  it("keeps the bill's name in Pay's title when the bills cannot be read after the save", async () => {
    const bills = billsAfterSave(billOf(), [lostReply()]);
    const { el } = await openTablePay({ ...equipment, ...options, ...cardTill(), ...bills });
    await readyBillCharge(el);
    const name = dialog(el)!.billName;
    expect(name).not.toBe("");
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    const reads = bills.getPartyBills.mock.calls.length;
    await useFullInvoice(el, screen);

    await vi.waitFor(() => expect(bills.getPartyBills.mock.calls.length).toBeGreaterThan(reads));
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    expect(dialog(el)!.billName).toBe(name);
    expect(inDialog(el, "wt-top-bar")).toHaveProperty("subtitle", name);
  });

  it("frees Pay's payments when the bills cannot be read after Receipt instead", async () => {
    const bills = billsAfterSave(fullBill(), [lostReply()]);
    const { el, api } = await openTablePay({ ...options, ...cardTill(), ...bills });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    const reads = bills.getPartyBills.mock.calls.length;
    await payReceiptInstead(el);

    await vi.waitFor(() => expect(bills.getPartyBills.mock.calls.length).toBeGreaterThan(reads));
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    await userEvent.click(await readyBillCharge(el));
    await press(el, "[data-demo-reader-captured]");
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
  });

  it("reads the table's bill again when Receipt instead gets no answer", async () => {
    const { el } = await openTablePay({
      ...options,
      getPartyBills: vi
        .fn()
        .mockResolvedValueOnce([fullBill()])
        .mockResolvedValue([billOf({ revision: 9 })]),
      setOrderInvoiceChoice: vi.fn().mockRejectedValue(lostReply()),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
    expect(payInvoiceLine(el)!.hidden).toBe(false);
    expect(payMessage(el)).toBe(t("bill_pay.invoice_unanswered"));
  });

  it("reads the Counter order again when Use full invoice gets no answer, busy until it shows what it holds", async () => {
    let attempted = false;
    let gate: Promise<unknown> = Promise.resolve();
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      setOrderInvoiceChoice: vi.fn(async () => {
        attempted = true;
        throw lostReply();
      }),
    });
    const retrieve = vi.mocked(api.retrieveWorkingOrder);
    const stored = retrieve.getMockImplementation()!;
    retrieve.mockImplementation(async (...args) => {
      await gate;
      const order = await stored(...args);
      return attempted
        ? {
            ...order,
            revision: 4,
            invoiceType: "F1",
            recipient,
            invoiceDelivery: { medium: "a4", pagePrinterId: OFFICE.id },
          }
        : order;
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    const answer = deferred<void>();
    gate = answer.promise;
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(true));
    await userEvent.click(invoiceBack(invoiceScreen(el)!));
    await discardUnsavedLeave(el);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());

    answer.resolve();
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
  });

  it("reads the Counter order again when Receipt instead gets no answer, busy until the read ends", async () => {
    let gate: Promise<unknown> = Promise.resolve();
    const { el, api } = await retrievedCounterOrder(null, counterPayApi());
    const retrieve = vi.mocked(api.retrieveWorkingOrder);
    const stored = retrieve.getMockImplementation()!;
    retrieve.mockImplementation(async (...args) => {
      await gate;
      return stored(...args);
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    vi.mocked(api.setOrderInvoiceChoice).mockRejectedValue(lostReply());
    const reads = retrieve.mock.calls.length;
    const answer = deferred<void>();
    gate = answer.promise;

    await payReceiptInstead(el);
    await vi.waitFor(() => expect(retrieve.mock.calls.length).toBeGreaterThan(reads));
    expect(dialog(el)!.busy).toBe(true);
    answer.resolve();
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    expect(payMessage(el)).toBe(t("bill_pay.invoice_unanswered"));
  });

  it.each([
    ["no answer", lostReply],
    ["a server error", () => ({ code: "server.internal" })],
  ])(
    "draws and pays the receipt the box holds after a Counter Receipt instead gets %s",
    async (_, failure) => {
      const { el, api } = await retrievedCounterOrder(null, counterPayApi());
      await openCounterPay(el);
      const screen = await openPayInvoice(el);
      await fill(screen, SPANISH_CUSTOMER);
      await useFullInvoice(el, screen);
      await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
      vi.mocked(api.setOrderInvoiceChoice).mockRejectedValue(failure());

      await payReceiptInstead(el);
      await vi.waitFor(() => expect(payMessage(el)).toBe(t("bill_pay.invoice_unanswered")));
      await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
      expect(payInvoiceLine(el)!.invoice).toBeNull();
      await takeCash(el, { tendered: "30" });
      await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
      expect(shownIn(vi.mocked(api.takeBillPayment).mock.calls[0]!)).toBeNull();
    },
  );

  it("draws the receipt the box still holds when a Counter Use full invoice gets no answer", async () => {
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      setOrderInvoiceChoice: vi.fn().mockRejectedValue(lostReply()),
    });
    await openCounterPay(el);
    const reads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() =>
      expect(vi.mocked(api.retrieveWorkingOrder).mock.calls.length).toBeGreaterThan(reads),
    );
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    expect(payInvoiceLine(el)!.invoice).toBeNull();
  });

  it("opens no invoice screen when Pay closed during its delivery read", async () => {
    const read = deferred<unknown>();
    const { el } = await openTablePay({
      getInvoiceDeliveryOptions: vi.fn(() => read.promise),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)?.hidden).toBe(false));
    payInvoiceLine(el)!
      .shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-instead]")!
      .click();
    await flush(el);
    inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(dialog(el)).toBeNull());

    read.resolve({
      printers: [OFFICE],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
    });
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
  });

  it("lets a Counter save from before the till was reconnected leave a newer save's guard alone", async () => {
    const first = deferred<{ revision: number }>();
    const second = deferred<{ revision: number }>();
    const { el, api } = await retrievedCounterOrder(null, {
      ...counterPayApi(),
      setOrderInvoiceChoice: vi
        .fn()
        .mockImplementationOnce(() => first.promise)
        .mockImplementationOnce(() => second.promise),
    });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    const host = el.parentElement!;
    el.remove();
    host.appendChild(el);
    await flush(el);
    expect(dialog(el)).not.toBeNull();
    await useFullInvoice(el, invoiceScreen(el)!);
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledTimes(2);

    first.resolve({ revision: 4 });
    await flush(el);
    await useFullInvoice(el, invoiceScreen(el)!);
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledTimes(2);
    second.resolve({ revision: 5 });
    await expect.poll(() => invoiceScreen(el)).toBeNull();
    await expect.poll(() => location.pathname).toMatch(/\/payment\/pay$/);
    emit(dialog(el)!, "bill-pay-close");
    await expect.poll(() => dialog(el)).toBeNull();
    expect(location.pathname).not.toContain("/payment/");
  });

  it("takes a newer bill read that overtook Pay's read again after Use full invoice", async () => {
    const first = deferred<PartyBill[]>();
    const bills = billsAfterSave(billOf(), [first.promise, [fullBill({ revision: 9 })]]);
    const { el } = await openTablePay({ ...equipment, ...options, ...cardTill(), ...bills });
    await readyBillCharge(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    const reads = bills.getPartyBills.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(bills.getPartyBills.mock.calls.length).toBeGreaterThan(reads));
    await flush(el);

    first.resolve([fullBill({ revision: 9 })]);
    await vi.waitFor(() =>
      expect(lineText(el)).toBe("Full invoice · Example Guest / Printed on Office"),
    );
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
  });

  it("frees Pay once its read again is still unanswered at the request limit", async () => {
    const save = deferred<{ revision: number }>();
    const box = stalledBox();
    let saved = false;
    const { el } = await openTablePay({
      ...equipment,
      ...options,
      ...cardTill(),
      getPartyBills: vi.fn(async (...args: Parameters<typeof box.api.getPartyBills>) =>
        saved ? box.api.getPartyBills(...args) : [billOf()],
      ),
      setOrderInvoiceChoice: vi.fn(() => {
        saved = true;
        return save.promise;
      }),
    });
    await readyBillCharge(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    screen.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      save.resolve({ revision: 9 });
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1_000);
      await el.updateComplete;
      expect(box.aborted()).toBe(false);
      expect(dialog(el)!.busy).toBe(true);

      await vi.advanceTimersByTimeAsync(1_000);
      await el.updateComplete;
      expect(box.aborted()).toBe(true);
      expect(dialog(el)!.busy).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Pay's invoice save across a sign-out", () => {
  async function signOutAndBackIn(el: TillApp) {
    emit(shell(el), "logout");
    await flush(el);
    if (el.shadowRoot!.querySelector("wt-unsaved-changes")?.open) await discardUnsavedLeave(el);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    await openTable(el, ["payment.take"], "p2");
  }

  function receiptInsteadUntilAnswered() {
    const save = deferred<{ revision: number }>();
    let saved = false;
    return {
      save,
      api: {
        ...options,
        ...cardTill(),
        getPartyBills: vi.fn(async () => [saved ? billOf({ revision: 9 }) : fullBill()]),
        setOrderInvoiceChoice: vi.fn(() => {
          saved = true;
          return save.promise;
        }),
      },
    };
  }

  it("lets a Pay window opened while another window's Receipt instead is unanswered close, not busy", async () => {
    const { api: stubs } = receiptInsteadUntilAnswered();
    const { el } = await openTablePay(stubs);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);
    expect(dialog(el)!.busy).toBe(true);
    await signOutAndBackIn(el);

    await openDialog(el, "rest");
    expect(dialog(el)!.busy).toBe(false);
    inDialog(el, "[data-quiet-pay] wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-back", { bubbles: true, composed: true }),
    );
    await flush(el);
    if (el.shadowRoot!.querySelector("wt-unsaved-changes")?.open) await discardUnsavedLeave(el);
    await vi.waitFor(() => expect(dialog(el)).toBeNull());
  });

  it("shows the receipt when Pay opens after a Receipt instead answered once its window was closed by a sign-out, and pays naming it", async () => {
    const { save, api: stubs } = receiptInsteadUntilAnswered();
    const { el, api } = await openTablePay(stubs);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await payReceiptInstead(el);
    await signOutAndBackIn(el);
    save.resolve({ revision: 9 });
    await flush(el);

    await openDialog(el, "rest");
    expect(dialog(el)!.busy).toBe(false);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).toBeNull());
    await userEvent.click(await readyBillCharge(el));
    await press(el, "[data-demo-reader-captured]");
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
    expect(shownIn(vi.mocked(api.takeBillPayment).mock.calls[0]!)).toBeNull();
  });
});

describe("Defer payment while Pay is busy with an invoice save", () => {
  it("opens no deferred close while Receipt instead is unanswered, even when asked past the dialog", async () => {
    const save = deferred<{ revision: number }>();
    const { el, api } = await openTablePay({
      ...options,
      getTill: vi.fn().mockResolvedValue({
        ...orderTakingTill,
        fullInvoices: true,
        capabilities: [...orderTakingTill.capabilities, "close-deferred"],
      }),
      readCurrentOrders: vi.fn().mockResolvedValue({
        revision: 3,
        hasGroups: false,
        nextDisplayNumber: 1,
        retainedCourses: [],
        reminder: null,
        groups: [],
        ungrouped: [],
      }),
      closeDeferred: vi.fn(),
      getPartyBills: vi.fn().mockResolvedValue([fullBill()]),
      setOrderInvoiceChoice: vi.fn(() => save.promise),
    });
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-deferred]")?.disabled).toBe(false));
    await payReceiptInstead(el);
    expect(dialog(el)!.busy).toBe(true);

    emit(dialog(el)!, "bill-pay-deferred");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-deferred-close-dialog")?.open ?? false).toBe(false);
    expect(dialog(el)).not.toBeNull();
    expect(api.closeDeferred).not.toHaveBeenCalled();
  });
});

const CHANGED = { code: "invoice.choice_changed", status: 409, workingOrderId: "wo-4" };

const closeView: CloseWithoutPayingView = {
  ending: "unpaid",
  receipt: null,
  served: {
    total: "30.00",
    dishes: [{ lineId: "l1", name: "Lunch", quantity: "1", amount: "30.00", chargeKept: false }],
  },
  sent: { total: "0.00", dishes: [], cancelSlip: false },
  held: { total: "0.00", dishes: [], cancelSlip: false },
  payments: [],
  paid: "0.00",
  tips: "0.00",
  unpaid: "30.00",
  correctedReceiptPrints: false,
  needs: [],
  refusal: null,
  shown: "shown-1",
};

/** Table 4's bill reads as a full invoice until `refuse` is sent, which another till's Receipt
 * instead has beaten: the box refuses it, and the bill reads as a receipt from then on. */
function turnedIntoReceipt(over: Partial<PartyBill> = {}) {
  let changed = false;
  return {
    getPartyBills: vi.fn(async () => [changed ? billOf({ revision: 9, ...over }) : fullBill(over)]),
    refuse: vi.fn<(...sent: unknown[]) => Promise<unknown>>(async () => {
      changed = true;
      throw CHANGED;
    }),
  };
}

const appError = (el: TillApp) => appRefusal(el)?.textContent ?? "";

describe.each(["en", "es"] as const)(
  "A payment or print the box refuses because the bill's invoice type changed elsewhere (%s)",
  (locale) => {
    beforeEach(() => setLocale(locale));
    afterEach(() => setLocale("en"));
    const words = codeMessage("invoice.choice_changed", locale);
    const tillIn = (over: Record<string, unknown> = {}) => ({
      getTill: vi.fn().mockResolvedValue({
        ...orderTakingTill,
        fullInvoices: true,
        locale: locale === "es" ? "es-ES" : "en",
        ...over,
      }),
    });

    it("Pay says so and then shows the bill as a receipt", async () => {
      const bills = turnedIntoReceipt();
      const { el } = await openTablePay({
        ...options,
        ...tillIn(),
        previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
        getPartyBills: bills.getPartyBills,
        takeBillPayment: bills.refuse,
      });
      await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
      await takeCash(el, { tendered: "120" });
      await vi.waitFor(() => expect(bills.refuse).toHaveBeenCalledOnce());
      expect(shownIn(bills.refuse.mock.calls[0]!)).toEqual({ taxId: recipient.taxId });
      await expect.poll(() => payMessage(el)).toBe(words);
      await vi.waitFor(() => expect(dialog(el)!.invoice).toBeNull());
    });

    it("the presented bill's sheet says so and reads the bill again", async () => {
      const bills = turnedIntoReceipt({ status: "placed", receiptAvailable: true });
      const api = stubApi({
        ...tillIn(),
        getPartyBills: bills.getPartyBills,
        collectOrder: bills.refuse,
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      const order = await openTable(el);
      await showBillFooter(order);
      order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
      await flush(el);
      const presented = () => el.shadowRoot!.querySelector("till-presented-pay-dialog");
      emit(presented()!, "presented-pay", { method: "cash", tendered: "120.00" });
      await vi.waitFor(() => expect(bills.refuse).toHaveBeenCalledOnce());
      expect(bills.refuse.mock.calls[0]![4]).toEqual({ taxId: recipient.taxId });
      await expect.poll(() => refusalText(presented()!.refusal!)).toBe(words);
      await vi.waitFor(() => expect(tableOrder(el).bills[0]?.invoiceType).toBe("F2"));
    });

    it("Pay after no answer and then the refusal sends a new payment naming the receipt", async () => {
      const bills = turnedIntoReceipt();
      const takeBillPayment = vi
        .fn<(...sent: unknown[]) => Promise<unknown>>()
        .mockRejectedValueOnce(lostReply())
        .mockImplementationOnce(bills.refuse)
        .mockResolvedValue(
          takenOf({ applied: "120.00" }, { status: "settled", received: "120.00" }),
        );
      const { el } = await openTablePay({
        ...options,
        ...tillIn(),
        previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
        getPartyBills: bills.getPartyBills,
        takeBillPayment,
      });
      await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
      await type(el, "tendered", "120");
      await press(el, "[data-pay-continue]");
      await expect.poll(() => payMessage(el)).toBe(words);
      expect(takeBillPayment).toHaveBeenCalledTimes(2);
      await vi.waitFor(() => expect(dialog(el)!.invoice).toBeNull());
      await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
      await press(el, "[data-pay-continue]");
      await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(3));
      const [first, resent, fresh] = takeBillPayment.mock.calls.map(
        (call) => call[1] as { submissionId: string; shownInvoice: unknown },
      );
      expect(resent!.submissionId).toBe(first!.submissionId);
      expect(resent!.shownInvoice).toEqual({ taxId: recipient.taxId });
      expect(fresh!.submissionId).not.toBe(first!.submissionId);
      expect(fresh!.shownInvoice).toBeNull();
    });

    it("the table's own whole-bill payment after no answer and then the refusal sends a new payment naming the receipt", async () => {
      const bills = turnedIntoReceipt();
      const recordSale = vi
        .fn<(...sent: unknown[]) => Promise<unknown>>()
        .mockRejectedValueOnce(lostReply())
        .mockImplementationOnce(bills.refuse)
        .mockResolvedValue(invoiceOf("120.00"));
      const api = stubApi({ ...tillIn(), getPartyBills: bills.getPartyBills, recordSale });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      const order = await openTable(el);
      const payTab = () => emit(order, "pay-tab", { method: "cash", amount: "120.00" });
      payTab();
      await vi.waitFor(() => expect(recordSale).toHaveBeenCalledOnce());
      await expect.poll(() => appError(el)).not.toBe("");
      payTab();
      await vi.waitFor(() => expect(recordSale).toHaveBeenCalledTimes(2));
      expect(recordSale.mock.calls[1]![9]).toEqual({ taxId: recipient.taxId });
      await expect.poll(() => appError(el)).toContain(words);
      await vi.waitFor(() => expect(tableOrder(el).bills[0]?.invoiceType).toBe("F2"));
      payTab();
      await vi.waitFor(() => expect(recordSale).toHaveBeenCalledTimes(3));
      expect(recordSale.mock.calls[2]![9]).toBeNull();
    });

    it("Pay on another card machine says the card payment was not recorded", async () => {
      const bills = turnedIntoReceipt();
      const { el } = await openTablePay({
        ...options,
        ...tillIn({
          capabilities: ["print-receipt", "take-orders"],
          cardProvider: "stripe_terminal",
          activeReaders: [],
        }),
        previewBillPayment: vi.fn().mockResolvedValue({
          kind: "allocated",
          applied: "120.00",
          tip: "0.00",
          charged: "120.00",
          change: null,
        }),
        getPartyBills: bills.getPartyBills,
        takeBillPayment: bills.refuse,
      });
      await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
      await choosePayMethod(el, "manual");
      await takeBillPaymentFromDialog(el);
      await vi.waitFor(() => expect(bills.refuse).toHaveBeenCalledOnce());
      await expect.poll(() => payMessage(el)).toBe(t("sale.invoice_changed_manual_card"));
      expect(t("sale.invoice_changed_manual_card")).not.toBe(words);
    });

    it("the table's own payment on another card machine says the card payment was not recorded", async () => {
      const bills = turnedIntoReceipt();
      const api = stubApi({
        ...tillIn(),
        getPartyBills: bills.getPartyBills,
        recordSale: bills.refuse,
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      const order = await openTable(el);
      emit(order, "pay-tab", { method: "card", amount: "120.00" });
      await vi.waitFor(() => expect(bills.refuse).toHaveBeenCalledOnce());
      await expect.poll(() => appError(el)).toContain(t("sale.invoice_changed_manual_card"));
    });

    it("the Counter's payment on another card machine says the card payment was not recorded", async () => {
      const recordSale = vi.fn().mockRejectedValue({ ...CHANGED, workingOrderId: "wo-1" });
      const { el } = await retrievedCounterOrder(null, {
        ...tillIn(),
        ...counterPayApi(),
        recordSale,
      });
      const screen = el.shadowRoot!.querySelector("till-counter-screen")!;
      emit(screen, "confirm-payment", { method: "card", amount: "30.00" });
      await vi.waitFor(() => expect(recordSale).toHaveBeenCalledOnce());
      await expect.poll(() => appError(el)).toContain(t("sale.invoice_changed_manual_card"));
    });

    it("the table's own whole-bill payment says so, reads the bill again, and then pays a receipt", async () => {
      const bills = turnedIntoReceipt();
      const recordSale = vi.fn<(...sent: unknown[]) => Promise<unknown>>(bills.refuse);
      const api = stubApi({ ...tillIn(), getPartyBills: bills.getPartyBills, recordSale });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      const order = await openTable(el);
      const payTab = () => emit(order, "pay-tab", { method: "cash", amount: "120.00" });
      payTab();
      await vi.waitFor(() => expect(recordSale).toHaveBeenCalledOnce());
      expect(recordSale.mock.calls[0]![9]).toEqual({ taxId: recipient.taxId });
      await expect.poll(() => appError(el)).toContain(words);
      await vi.waitFor(() => expect(tableOrder(el).bills[0]?.invoiceType).toBe("F2"));
      recordSale.mockResolvedValue(invoiceOf("120.00"));
      payTab();
      await vi.waitFor(() => expect(recordSale).toHaveBeenCalledTimes(2));
      expect(recordSale.mock.calls[1]![9]).toBeNull();
    });

    it("Find bill says so, reads the bill again, and then pays a receipt", async () => {
      let changed = false;
      const found = (invoice: "F1" | "F2") => ({
        ...billRow({
          workingOrderId: "wo-debt",
          orderStatus: "placed",
          partyId: null,
          invoiceNumber: "F-7",
          collectionStatus: "waiting_for_payment",
          state: "unpaid",
          paid: "0.00",
          total: "30.00",
          stillOwed: "30.00",
          invoiceType: invoice,
          recipient: invoice === "F1" ? recipient : null,
        }),
        edit: null,
      });
      const getFindBill = vi.fn(async () => found(changed ? "F2" : "F1"));
      const takeBillPayment = vi.fn<TillApi["takeBillPayment"]>(async () => {
        changed = true;
        throw { ...CHANGED, workingOrderId: "wo-debt" };
      });
      const api = stubApi({
        ...tillIn(),
        ...cashCollection("30.00"),
        takeBillPayment,
        getFindBill,
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage([found("F1")])),
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el);
      emit(shell(el), "find-bill");
      await flush(el);
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: found("F1"),
      });
      await flush(el);
      const recovery = () => el.shadowRoot!.querySelector("till-find-bill-dialog")!;
      await openSharedFoundPay(recovery());
      const pay = () => takeCash(el, { tendered: "30.00" });
      await pay();
      await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
      expect(takeBillPayment.mock.calls[0]![1].shownInvoice).toEqual({ taxId: recipient.taxId });
      await expect.poll(() => payMessage(el)).toBe(words);
      await vi.waitFor(() => expect(getFindBill).toHaveBeenCalledTimes(2));
      takeBillPayment.mockResolvedValue(receivedCash("30.00"));
      await flush(el);
      await pay();
      await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(2));
      expect(takeBillPayment.mock.calls[1]![1].shownInvoice).toBeNull();
    });

    it("Print the bill says so and reads the bill again", async () => {
      const bills = turnedIntoReceipt();
      const api = stubApi({
        ...tillIn({ capabilities: ["print-receipt", "take-cash"] }),
        getPartyBills: bills.getPartyBills,
        endMeal: bills.refuse,
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el, ["payment.take"]);
      emit(tableOrder(el), "end-meal", { workingOrderId: "wo-4" });
      await vi.waitFor(() => expect(bills.refuse).toHaveBeenCalledOnce());
      expect(shownIn(bills.refuse.mock.calls[0]!)).toEqual({ taxId: recipient.taxId });
      await expect.poll(() => appError(el)).toContain(words);
      await vi.waitFor(() => expect(tableOrder(el).bills[0]?.invoiceType).toBe("F2"));
    });

    it("Close without paying says so and reads the bill again", async () => {
      const bills = turnedIntoReceipt();
      const api = stubApi({
        ...tillIn(),
        getPartyBills: bills.getPartyBills,
        readCloseWithoutPaying: vi.fn().mockResolvedValue(closeView),
        closeWithoutPaying: bills.refuse,
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      const screen = await openTable(el);
      emit(screen, "close-without-paying", { workingOrderId: "wo-4" });
      await flush(el, 5);
      const closing = el.shadowRoot!.querySelector("till-close-without-paying")!;
      closing.shadowRoot!.querySelector<HTMLElement>("[data-close-confirm]")!.click();
      await vi.waitFor(() => expect(bills.refuse).toHaveBeenCalledOnce());
      await expect
        .poll(() => closing.shadowRoot!.querySelector("[slot=message]")?.textContent?.trim())
        .toBe(words);
      await vi.waitFor(() => expect(tableOrder(el).bills[0]?.invoiceType).toBe("F2"));
    });
  },
);

describe("A Counter full invoice another till turned back into a receipt", () => {
  it("refuses the first payment, then pays as a receipt", async () => {
    const takeBillPayment = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => {
      throw { ...CHANGED, workingOrderId: "wo-1" };
    });
    const { el, api } = await retrievedCounterOrder(null, { ...counterPayApi(), takeBillPayment });
    await openCounterPay(el);
    const screen = await openPayInvoice(el);
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(payInvoiceLine(el)!.invoice).not.toBeNull());
    const pay = async () => {
      await takeCash(el, { tendered: "30" });
    };
    await pay();
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
    expect(shownIn(takeBillPayment.mock.calls[0]!)).toEqual({ taxId: "12345678Z" });
    await expect.poll(() => payMessage(el)).toBe(codeMessage("invoice.choice_changed"));
    await vi.waitFor(() => expect(dialog(el)!.invoice).toBeNull());

    takeBillPayment.mockImplementation(counterPayApi().takeBillPayment);
    await pay();
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(2));
    expect(shownIn(takeBillPayment.mock.calls[1]!)).toBeNull();
    expect(api.setOrderInvoiceChoice).toHaveBeenCalledOnce();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  choosePayMethod,
  equipmentItem,
  equipmentWith,
  openDialog,
  openTable,
  readyBillCharge,
  answerOwnReceipt,
  balanceOf,
  choosePayWay,
  billOf,
  cash,
  dialog,
  emit,
  expectReaderChecks,
  flush,
  inDialog,
  line,
  lock,
  partPaymentApi,
  paidScreen,
  paymentOf,
  press,
  resetBillPayDrafts,
  roleOf,
  reviewAmount,
  stubApi,
  takenOf,
  till,
  toTake,
  type,
  typeCash,
} from "../test/bill-pay-app.js";
import {
  SPANISH_CUSTOMER,
  fill,
  meal,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { invoiceBack, invoiceScreen } from "../test/invoice-screen.js";
import { takeCash } from "../test/cash-pay.js";
import { deferred } from "../test/clock-app.js";
import { cleanupWidgets, mountWidget, segmentedButton } from "./widgets/test-helpers.js";
import { setLocale, t } from "./i18n/t.js";
import "./till-app.js";
import type { TillApp } from "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillApi } from "./api/client.js";
import type { PartyBill } from "./api/floor-api.js";
import type { BillPaymentRequest } from "./api/payments-api.js";
import type { CapabilityFlag } from "./layout.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

let api: TillApi;

const customer = {
  taxId: "B12345674",
  legalName: "Example Trading SL",
  address: "Calle Mayor 1, 28001 Madrid, Madrid",
  countryCode: "ES",
};
const fullInvoiceBill: Partial<PartyBill> = { invoiceType: "F1", recipient: customer };

/** The box accepts a payer's own invoice only from a device whose profile takes orders. */
const takesOrders = (capabilities: CapabilityFlag[]): CapabilityFlag[] => [
  ...capabilities,
  "take-orders",
];
const ordering = { ...till, fullInvoices: true, capabilities: takesOrders(till.capabilities) };

async function mountApp(overrides: Record<string, unknown> = {}): Promise<TillApp> {
  api = stubApi({
    getTill: vi.fn().mockResolvedValue(ordering),
    setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 2 }),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  return el;
}

/** Pay for a 30.00 part payment on `bill`, Separate receipt chosen on An amount. */
async function separateChosen(
  bill: Partial<PartyBill> = {},
  overrides: Record<string, unknown> = {},
) {
  const el = await mountApp({ ...partPaymentApi(bill), ...overrides });
  await toTake(el);
  await answerOwnReceipt(el, "yes");
  await reviewAmount(el);
  return el;
}

/** Takes the part payment of 30.00 in cash from Pay. */
const takeIt = (el: TillApp) => takeCash(el, { tendered: "30" });

/** Back from Pay to An amount's keypad, where Part payment and Separate receipt are. */
async function backToAmount(el: TillApp): Promise<void> {
  emit(inDialog(el, "[data-quiet-pay] wt-top-bar")!, "wt-back");
  await expect
    .poll(() => inDialog(el, "[data-amount-receipt] wt-segmented-control"))
    .not.toBeNull();
}

const sent = (): BillPaymentRequest[] =>
  vi.mocked(api.takeBillPayment).mock.calls.map(([, request]) => request);

const ownLine = (el: TillApp) =>
  inDialog(el, "[data-pay-own-invoice] till-pay-invoice-line") as
    HTMLElementTagNameMap["till-pay-invoice-line"] | null;

const lineText = (el: TillApp) =>
  ownLine(el)!
    .shadowRoot!.querySelector<HTMLElement>("[data-pay-invoice-text]")!
    .innerText.replace(/\s+/g, " ")
    .trim();

async function pressOnLine(el: TillApp, selector: string): Promise<void> {
  await vi.waitFor(() => expect(ownLine(el)?.shadowRoot?.querySelector(selector)).toBeTruthy());
  await userEvent.click(ownLine(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!);
  await flush(el);
}

async function openScreen(el: TillApp, selector: string) {
  await pressOnLine(el, selector);
  await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
  const form = invoiceScreen(el)!;
  await form.updateComplete;
  return form;
}

async function chooseGuest(el: TillApp, selector: string): Promise<void> {
  const form = await openScreen(el, selector);
  await fill(form, SPANISH_CUSTOMER);
  await useFullInvoice(el, form);
  await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
  await vi.waitFor(() => expect(lineText(el)).toMatch(/^Full invoice · Example Guest/));
}

/** The next guest's part payment of 30.00, typed on An amount's keypad after Paid's Another
 * amount. */
async function toTakeAgain(el: TillApp): Promise<void> {
  await vi.waitFor(() => expect(paidScreen(el)).not.toBeNull());
  paidScreen(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-rest]")!.click();
  await expect
    .poll(() => inDialog(el, "[data-amount-receipt] wt-segmented-control"))
    .not.toBeNull();
  await type(el, "amount", "30");
}

const guestInvoice = {
  invoiceType: "F1",
  recipient: expect.objectContaining({ taxId: "12345678Z", legalName: "Example Guest" }),
};

describe("till-app: a part payer's own full invoice", () => {
  async function separateWithEmail() {
    const el = await separateChosen(fullInvoiceBill, {
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
    });
    const root = dialog(el)!.shadowRoot!;
    const email = () => segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email");
    await expect.poll(email).toBeTruthy();
    await userEvent.click(email()!);
    await userEvent.fill(
      root.querySelector("wt-input[name=email]")!.shadowRoot!.querySelector("input")!,
      "ana@example.org",
    );
    return el;
  }

  it.each(["cash", "manual"])(
    "checks the separate invoice on opening %s before asking for money",
    async (method) => {
      const preview = { ...cash("30.00", "0.00"), charged: "30.00" };
      const previewBillPayment = vi.fn().mockResolvedValue(preview);
      const el = await separateChosen(
        {},
        {
          previewBillPayment,
          getTill: vi.fn().mockResolvedValue({
            ...ordering,
            capabilities: [...ordering.capabilities, "hand-keyed-card-payment"],
          }),
        },
      );
      await chooseGuest(el, "[data-full-invoice-instead]");
      for (const [, ask] of previewBillPayment.mock.calls)
        expect(ask).not.toHaveProperty("invoice");
      const check = deferred<typeof preview>();
      previewBillPayment.mockClear().mockReturnValue(check.promise);
      await press(el, `[data-quiet-pay-${method}]`);
      if (method === "cash") await typeCash(el, "30", false);
      expect(inDialog(el, ".other-card-steps")).toBeNull();
      await expect
        .poll(() => previewBillPayment.mock.calls[0]?.[1])
        .toMatchObject({
          ownReceipt: true,
          invoice: guestInvoice,
        });
      expect(previewBillPayment.mock.calls[0]![1].invoice).not.toHaveProperty("delivery");
      check.resolve(preview);
      if (method === "manual")
        await expect.poll(() => inDialog(el, ".other-card-steps")).not.toBeNull();
      expect(sent()).toEqual([]);
    },
  );

  it("clears payer delivery when the separate invoice changes customer", async () => {
    const el = await separateWithEmail();
    const root = dialog(el)!.shadowRoot!;
    await chooseGuest(el, "[data-change-invoice]");
    expect(root.querySelector("wt-input[name=email]")).toBeNull();
    expect(
      segmentedButton(root, 'wt-segmented-control[name="delivery"]', "print")?.getAttribute(
        "aria-checked",
      ),
    ).toBe("true");
  });

  it("sends payer delivery only with the separate full invoice", async () => {
    const el = await separateWithEmail();
    await takeIt(el);
    expect(sent()).toMatchObject([
      {
        ownReceipt: true,
        invoice: {
          invoiceType: "F1",
          recipient: customer,
          delivery: { medium: "email", recipient: "ana@example.org" },
        },
      },
    ]);
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("on a ticket bill, Separate receipt then Full invoice opens the customer screen; saving sends the payer's invoice and writes nothing to the bill", async () => {
    const el = await mountApp({
      ...partPaymentApi(),
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
    });
    await toTake(el);
    expect(inDialog(el, "[data-amount-receipt] wt-segmented-control")).toHaveProperty(
      "label",
      "Receipt for this amount",
    );
    await answerOwnReceipt(el, "yes");
    await reviewAmount(el);
    const form = await openScreen(el, "[data-full-invoice-instead]");
    expect(form.shadowRoot!.querySelector("wt-invoice-recipient-fields")!.offerSend).toBe(false);
    expect(form.shadowRoot!.querySelector("wt-top-bar")!.backLabel).toBe(t("bill_pay.title"));
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    await vi.waitFor(() => expect(lineText(el)).toMatch(/^Full invoice · Example Guest/));

    await takeIt(el);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ ownReceipt: true, invoice: guestInvoice });
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("on a bill set for a full invoice to Example Trading SL, Separate receipt shows that invoice by default and sends only ownReceipt", async () => {
    const el = await separateChosen(fullInvoiceBill);
    await vi.waitFor(() => expect(ownLine(el)?.invoice).toBeTruthy());
    expect(lineText(el)).toMatch(/^Full invoice · Example Trading SL/);
    await takeIt(el);
    expect(sent()[0]).toMatchObject({ ownReceipt: true });
    expect(sent()[0]).not.toHaveProperty("invoice");
  });

  it("Full invoice instead after Receipt instead starts from the bill's customer, and saving it sends no choice", async () => {
    const el = await separateChosen(fullInvoiceBill);
    await pressOnLine(el, "[data-receipt-instead]");
    const form = await openScreen(el, "[data-full-invoice-instead]");
    const value = (name: string) =>
      form
        .shadowRoot!.querySelector(`[name=${name}]`)!
        .shadowRoot!.querySelector<HTMLInputElement>("input")!.value;
    await vi.waitFor(() => expect(value("legalName")).toBe("Example Trading SL"));
    await useFullInvoice(el, form);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    await vi.waitFor(() => expect(lineText(el)).toMatch(/^Full invoice · Example Trading SL/));
    await takeIt(el);
    expect(sent()[0]).toMatchObject({ ownReceipt: true });
    expect(sent()[0]).not.toHaveProperty("invoice");
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("Receipt there sends invoice F2, and nothing to the bill", async () => {
    const el = await separateChosen(fullInvoiceBill);
    const form = await openScreen(el, "[data-change-invoice]");
    form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-simplified]")!.click();
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
    await vi.waitFor(() => expect(ownLine(el)?.invoice).toBeNull());
    await takeIt(el);
    expect(sent()[0]).toMatchObject({ ownReceipt: true, invoice: { invoiceType: "F2" } });
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("Receipt instead on the payer's line sends invoice F2 and leaves focus on that line", async () => {
    const el = await separateChosen(fullInvoiceBill);
    await pressOnLine(el, "[data-receipt-instead]");
    await vi.waitFor(() => expect(ownLine(el)?.invoice).toBeNull());
    await expect.poll(() => dialog(el)!.shadowRoot!.activeElement).toBe(ownLine(el));
    expect(ownLine(el)!.shadowRoot!.activeElement?.matches("[data-full-invoice-instead]")).toBe(
      true,
    );
    await takeIt(el);
    expect(sent()[0]).toMatchObject({ ownReceipt: true, invoice: { invoiceType: "F2" } });
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("Back on the screen leaves the choice as it was and returns to Pay", async () => {
    const el = await separateChosen(fullInvoiceBill);
    const form = await openScreen(el, "[data-change-invoice]");
    invoiceBack(form).click();
    await flush(el);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    expect(lineText(el)).toMatch(/^Full invoice · Example Trading SL/);
    await expect.poll(() => dialog(el)!.shadowRoot!.activeElement).toBe(ownLine(el));
    await takeIt(el);
    expect(sent()[0]).not.toHaveProperty("invoice");
  });

  it("the browser's Back while the screen holds typed details asks about them, and Keep keeps the screen over Pay's review", async () => {
    const el = await separateChosen(fullInvoiceBill);
    const form = await openScreen(el, "[data-change-invoice]");
    await fill(form, SPANISH_CUSTOMER);
    history.back();
    const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes");
    await expect.poll(question).toHaveProperty("open", true);
    expect(invoiceScreen(el)).toBe(form);
    expect(inDialog(el, "[data-quiet-pay]")).not.toBeNull();
    expect(inDialog(el, "[data-amount-receipt] wt-segmented-control")).toBeNull();
    await userEvent.click(
      question()!.shadowRoot!.querySelector<HTMLElement>('[data-choice="keep"]')!,
    );
    await expect.poll(() => question()?.open ?? false).toBe(false);
    await flush(el);
    expect(invoiceScreen(el)).toBe(form);
    expect(inDialog(el, "[data-quiet-pay]")).not.toBeNull();
  });

  it("on a device that takes no orders, the choice names a receipt and Separate receipt keeps the bill's choice: no payer's line, and the payment sends no invoice", async () => {
    const el = await mountApp({
      ...partPaymentApi(),
      getTill: vi.fn().mockResolvedValue({ ...till, fullInvoices: true }),
    });
    await toTake(el);
    const receiptChoice = inDialog(el, "[data-amount-receipt] wt-segmented-control");
    expect(receiptChoice).toHaveProperty("label", "Receipt for this amount");
    await answerOwnReceipt(el, "yes");
    expect(receiptChoice).toHaveProperty("value", "separate");
    await reviewAmount(el);
    expect(ownLine(el)).toBeNull();
    await takeIt(el);
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-taken]")).not.toBeNull());
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ ownReceipt: true });
    expect(sent()[0]).not.toHaveProperty("invoice");
  });

  it("Part payment forgets the payer's choice: Separate receipt again starts from the bill's", async () => {
    const el = await separateChosen(fullInvoiceBill);
    await chooseGuest(el, "[data-change-invoice]");
    await backToAmount(el);
    await answerOwnReceipt(el, "no");
    await answerOwnReceipt(el, "yes");
    await reviewAmount(el);
    await vi.waitFor(() => expect(lineText(el)).toMatch(/^Full invoice · Example Trading SL/));
    await takeIt(el);
    expect(sent()[0]).toMatchObject({ ownReceipt: true });
    expect(sent()[0]).not.toHaveProperty("invoice");
  });

  it("a delivery-options answer that arrives after Part payment is chosen again opens no screen", async () => {
    let answerOptions: (options: { printers: [] }) => void = () => undefined;
    const el = await separateChosen(
      {},
      {
        getInvoiceDeliveryOptions: vi.fn(() => new Promise((resolve) => (answerOptions = resolve))),
      },
    );
    await pressOnLine(el, "[data-full-invoice-instead]");
    await vi.waitFor(() => expect(api.getInvoiceDeliveryOptions).toHaveBeenCalledOnce());
    await backToAmount(el);
    await answerOwnReceipt(el, "no");
    answerOptions({ printers: [] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
  });

  it.each(["[data-full-invoice-instead]", "[data-change-invoice]"])(
    "Back to the keypad while %s's options are still read opens no screen and keeps the payer's choice",
    async (selector) => {
      let answerOptions = (): void => undefined;
      const el = await separateChosen();
      const chosen = selector === "[data-change-invoice]";
      if (chosen) await chooseGuest(el, "[data-full-invoice-instead]");
      vi.mocked(api.getInvoiceDeliveryOptions).mockImplementationOnce(
        () => new Promise((resolve) => (answerOptions = () => resolve({ printers: [] } as never))),
      );
      const asked = vi.mocked(api.getInvoiceDeliveryOptions).mock.calls.length;
      await pressOnLine(el, selector);
      await vi.waitFor(() =>
        expect(api.getInvoiceDeliveryOptions).toHaveBeenCalledTimes(asked + 1),
      );
      await backToAmount(el);
      answerOptions();
      await new Promise((resolve) => setTimeout(resolve, 50));
      await flush(el);
      expect(invoiceScreen(el)).toBeNull();

      await reviewAmount(el);
      await vi.waitFor(() => expect(ownLine(el)).not.toBeNull());
      expect(invoiceScreen(el)).toBeNull();
      await takeIt(el);
      if (chosen) expect(sent()[0]).toMatchObject({ ownReceipt: true, invoice: guestInvoice });
      else expect(sent()[0]).not.toHaveProperty("invoice");
    },
  );

  it("an options answer held over Back and a new amount over the limit opens no screen offering a receipt", async () => {
    let answerOptions: (options: { printers: [] }) => void = () => undefined;
    let quoted = "30.00";
    const el = await separateChosen(fullInvoiceBill, {
      getTill: vi.fn().mockResolvedValue({ ...ordering, simplifiedInvoiceLimit: "3000.00" }),
      getPartyBills: vi.fn(async () => [
        billOf({ ...fullInvoiceBill, total: "5000.00", outstanding: "5000.00" }),
      ]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(balanceOf({ total: "5000.00", outstanding: "5000.00" })),
      previewBillPayment: vi.fn(async () => cash(quoted, "0.00")),
      getInvoiceDeliveryOptions: vi
        .fn()
        .mockResolvedValueOnce({ printers: [], emailAvailable: true })
        .mockImplementation(() => new Promise((resolve) => (answerOptions = resolve))),
    });
    expect(api.getInvoiceDeliveryOptions).toHaveBeenCalledOnce();
    await pressOnLine(el, "[data-change-invoice]");
    await vi.waitFor(() => expect(api.getInvoiceDeliveryOptions).toHaveBeenCalledTimes(2));
    await backToAmount(el);
    quoted = "3500.00";
    await type(el, "amount", "3500");
    await reviewAmount(el);
    await vi.waitFor(() => {
      expect(ownLine(el)?.shadowRoot?.querySelector("[data-change-invoice]")).toBeTruthy();
      expect(ownLine(el)!.shadowRoot!.querySelector("[data-receipt-instead]")).toBeNull();
    });
    answerOptions({ printers: [] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
  });

  it("a payment taken leaves no choice for the next guest", async () => {
    const taken = paymentOf({ applied: "30.00", tendered: "30.00" });
    const el = await separateChosen(
      {},
      {
        takeBillPayment: vi
          .fn()
          .mockResolvedValue(
            takenOf(taken, { received: "30.00", outstanding: "90.00", payments: [taken] }),
          ),
      },
    );
    await chooseGuest(el, "[data-full-invoice-instead]");
    await takeIt(el);
    expect(sent()[0]).toMatchObject({ ownReceipt: true, invoice: guestInvoice });

    await toTakeAgain(el);
    await answerOwnReceipt(el, "yes");
    await reviewAmount(el);
    await vi.waitFor(() => expect(ownLine(el)).not.toBeNull());
    expect(ownLine(el)!.invoice).toBeNull();
    await takeIt(el);
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toMatchObject({ ownReceipt: true });
    expect(sent()[1]).not.toHaveProperty("invoice");
  });

  it("a declined card keeps Separate receipt and their full invoice, and Try again sends it", async () => {
    const reader = { id: "5b1c3a52-0000-4000-8000-000000000001", name: "Barra" };
    const onReader = (state: "failed" | "received") =>
      takenOf({ method: "card", applied: "30.00", tendered: null, change: null, state }, {});
    const el = await mountApp({
      ...partPaymentApi(),
      getTill: vi.fn().mockResolvedValue({
        ...ordering,
        cardProvider: "stripe_terminal",
        capabilities: takesOrders(["print-receipt", "integrated-card-payment"]),
        activeReaders: [{ ...reader, provider: "stripe_terminal" }],
        defaultReaderId: reader.id,
      }),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue(
          equipmentWith(equipmentItem(reader.id, reader.name, { provider: "stripe" })),
        ),
      previewBillPayment: vi
        .fn()
        .mockResolvedValue({ kind: "allocated", applied: "30.00", tip: "0.00", change: null }),
      takeBillPayment: vi
        .fn()
        .mockResolvedValueOnce({ ...onReader("failed"), outcome: "declined" })
        .mockResolvedValueOnce(onReader("received")),
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "30");
    await answerOwnReceipt(el, "yes");
    await choosePayMethod(el, "card");
    await chooseGuest(el, "[data-full-invoice-instead]");
    await userEvent.click(await readyBillCharge(el));
    await flush(el);
    await vi.waitFor(() =>
      expect(inDialog(el, "wt-form-actions")!.error).toBe(t("bill_pay.card_declined")),
    );

    expect(lineText(el)).toMatch(/^Full invoice · Example Guest/);
    await backToAmount(el);
    expect(inDialog(el, "[data-amount-receipt] wt-segmented-control")).toHaveProperty(
      "value",
      "separate",
    );
    await userEvent.click(await readyBillCharge(el));
    await flush(el);
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toMatchObject({ ownReceipt: true, invoice: guestInvoice });
  });

  const cardOwn = paymentOf({
    method: "card",
    entry: "reader",
    applied: "30.00",
    tendered: null,
    change: null,
    hasTicket: true,
  });

  const barReader = equipmentItem("5b1c3a52-0000-4000-8000-000000000001", "Barra reader", {
    provider: "stripe",
  });
  async function cardSeparateChosen(
    bill: Partial<PartyBill> = {},
    overrides: Partial<TillApi> = {},
  ) {
    const el = await mountApp({
      ...partPaymentApi(bill),
      getTill: vi.fn().mockResolvedValue({
        ...ordering,
        cardProvider: "stripe_terminal",
        capabilities: takesOrders(["print-receipt", "integrated-card-payment"]),
        activeReaders: [{ id: barReader.id, name: barReader.name, provider: "stripe_terminal" }],
        defaultReaderId: barReader.id,
      }),
      getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(barReader)),
      previewBillPayment: vi
        .fn()
        .mockResolvedValue({ kind: "allocated", applied: "30.00", tip: "0.00", change: null }),
      takeBillPayment: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      checkBillReaderPayment: vi.fn().mockResolvedValue(null),
      ...overrides,
    });
    await openTable(el);
    await openDialog(el, "contribution");
    await type(el, "amount", "30");
    await answerOwnReceipt(el, "yes");
    await choosePayMethod(el, "card");
    return el;
  }

  function readerWithEmail(email: TillApi["emailTransactionInvoice"]) {
    return {
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue({ roles: [roleOf("card_terminal", barReader, [barReader])] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
      emailTransactionInvoice: email,
    };
  }

  async function emailAna(el: TillApp) {
    const root = dialog(el)!.shadowRoot!;
    const way = () => segmentedButton(root, 'wt-segmented-control[name="delivery"]', "email");
    await expect.poll(way).toBeTruthy();
    await userEvent.click(way()!);
    await userEvent.fill(
      root.querySelector("wt-input[name=email]")!.shadowRoot!.querySelector("input")!,
      "ana@example.org",
    );
  }

  it("emails a separate receipt once the reader confirms the pending payment", async () => {
    const pending = { ...cardOwn, state: "pending" as const, receivedAt: null };
    delete pending.hasTicket;
    const held = takenOf(pending, { reserved: "30.00", outstanding: "90.00", payments: [pending] });
    const paid = { ...cardOwn, saleId: "sale-ana" };
    const email = vi.fn().mockResolvedValue({ medium: "email", status: "sent" });
    let balance = balanceOf();
    const el = await cardSeparateChosen(
      {},
      {
        ...readerWithEmail(email),
        getBillBalance: vi.fn(async () => balance),
        takeBillPayment: vi.fn().mockImplementation(async () => {
          balance = held.balance;
          return { ...held, outcome: "timeout" };
        }),
      },
    );
    await emailAna(el);
    const charge = await readyBillCharge(el);
    await userEvent.click(charge);
    await expect.poll(() => dialog(el)?.taken?.pending).toBe("30.00");
    await flush(el);
    expect(email).not.toHaveBeenCalled();
    const lateAnswer = dialog(el)!.taken!.onReceipt!;
    balance = balanceOf({ received: "30.00", outstanding: "90.00", payments: [paid] });
    vi.mocked(api.checkBillReaderPayment).mockResolvedValueOnce(takenOf(paid, balance));
    await press(el, "[data-check-pending]");
    await expect.poll(() => dialog(el)?.taken?.settled).toBe(true);
    lateAnswer(paid, undefined, true);
    expect(email.mock.calls).toEqual([["sale-ana", "ana@example.org", expect.any(String)]]);
    await expect.poll(() => paidScreen(el)?.receiptLine).toBe("Receipt sent by email.");
  });

  /** Charges, waits for the till to say the payment could not be confirmed, then presses again on
   * the same Pay window and waits for its Paid screen. */
  async function chargeUnansweredThenAgain(el: TillApp, paid = cardOwn): Promise<void> {
    await userEvent.click(await readyBillCharge(el));
    await flush(el);
    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
      .toBe(t("bill_pay.unconfirmed"));
    expectReaderChecks(api, 1);
    vi.mocked(api.checkBillReaderPayment).mockResolvedValueOnce(
      takenOf(paid, { received: "30.00", outstanding: "90.00", payments: [paid] }),
    );
    await press(el, "[data-pay-confirm]");
    expectReaderChecks(api, 2);
    await vi.waitFor(() => expect(paidScreen(el)).not.toBeNull());
  }

  it.each(["pending", "received"])(
    "emails once after a lost separate receipt reply when the balance first shows %s",
    async (state) => {
      const email = vi.fn().mockResolvedValue({ medium: "email", status: "sent" });
      const el = await cardSeparateChosen({}, readerWithEmail(email));
      await emailAna(el);
      await userEvent.click(await readyBillCharge(el));
      await expect
        .poll(() => inDialog(el, "wt-form-actions")?.error ?? "", { timeout: 10_000 })
        .toBe(t("bill_pay.unconfirmed"));
      expect(email).not.toHaveBeenCalled();
      const paid = { ...cardOwn, submissionId: sent()[0]!.submissionId, saleId: "sale-ana" };
      if (state === "pending") {
        const pending = {
          ...cardOwn,
          submissionId: paid.submissionId,
          state: "pending" as const,
          receivedAt: null,
        };
        delete pending.hasTicket;
        vi.mocked(api.getBillBalance).mockResolvedValueOnce(
          balanceOf({ reserved: "30.00", outstanding: "90.00", payments: [pending] }),
        );
        await dialog(el)!.keep!.reread();
        await expect.poll(() => dialog(el)?.taken?.pending).toBe("30.00");
        expect(email).not.toHaveBeenCalled();
      }
      vi.mocked(api.getBillBalance).mockResolvedValue(
        balanceOf({ received: "30.00", outstanding: "90.00", payments: [paid] }),
      );
      await dialog(el)!.keep!.reread();
      await dialog(el)!.keep!.reread();
      await expect.poll(() => dialog(el)?.taken?.paymentId).toBe(paid.id);
      expect(sent()).toHaveLength(1);
      expect(email.mock.calls).toEqual([["sale-ana", "ana@example.org", expect.any(String)]]);
      await expect.poll(() => paidScreen(el)?.receiptLine).toBe("Receipt sent by email.");
    },
  );

  it("emails the separate receipt once when a second press confirms a lost reader answer", async () => {
    const email = vi.fn().mockResolvedValue({ medium: "email", status: "sent" });
    const el = await cardSeparateChosen({}, readerWithEmail(email));
    await emailAna(el);
    await chargeUnansweredThenAgain(el, { ...cardOwn, saleId: "sale-ana" });
    expect(sent()).toHaveLength(1);
    expect(email.mock.calls).toEqual([["sale-ana", "ana@example.org", expect.any(String)]]);
    await expect.poll(() => paidScreen(el)?.receiptLine).toBe("Receipt sent by email.");
  });

  it("a card payment with the payer's own full invoice that got no answer names that invoice on Paid once pressed again", async () => {
    const el = await cardSeparateChosen();
    await chooseGuest(el, "[data-full-invoice-instead]");
    await chargeUnansweredThenAgain(el);
    expect(sent()[0]).toMatchObject({ ownReceipt: true, invoice: guestInvoice });
    expect(paidScreen(el)!.receiptLine).toBe("Separate invoice sent to Barra");
  });

  it("Receipt instead on a bill set for a full invoice, its card payment unanswered, says Separate receipt on Paid once pressed again", async () => {
    const el = await cardSeparateChosen(fullInvoiceBill);
    await pressOnLine(el, "[data-receipt-instead]");
    await vi.waitFor(() => expect(ownLine(el)?.invoice).toBeNull());
    await chargeUnansweredThenAgain(el);
    expect(sent()[0]).toMatchObject({ ownReceipt: true, invoice: { invoiceType: "F2" } });
    expect(paidScreen(el)!.receiptLine).toBe("Separate receipt sent to Barra");
  });

  it("offers Receipt instead, on the payer's line and on its screen, only while the payment is within the simplified-invoice limit", async () => {
    for (const [applied, offered] of [
      ["30", true],
      ["3500", false],
    ] as const) {
      const el = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...ordering, simplifiedInvoiceLimit: "3000.00" }),
        getPartyBills: vi.fn(async () => [
          billOf({ ...fullInvoiceBill, total: "5000.00", outstanding: "5000.00" }),
        ]),
        getBillBalance: vi
          .fn()
          .mockResolvedValue(balanceOf({ total: "5000.00", outstanding: "5000.00" })),
        previewBillPayment: vi.fn().mockResolvedValue(cash(`${applied}.00`, "0.00")),
      });
      await toTake(el, applied);
      await answerOwnReceipt(el, "yes");
      await reviewAmount(el);
      await vi.waitFor(() => expect(ownLine(el)?.invoice).toBeTruthy());
      const line = ownLine(el)!;
      await line.updateComplete;
      expect(line.shadowRoot!.querySelector("[data-change-invoice]")).not.toBeNull();
      expect(line.shadowRoot!.querySelector("[data-receipt-instead]") !== null).toBe(offered);
      const form = await openScreen(el, "[data-change-invoice]");
      expect(form.shadowRoot!.querySelector("[data-invoice-simplified]") !== null).toBe(offered);
      cleanupWidgets();
    }
  });

  /** Pay for 3,500.00 on a bill of 5,000.00 set for a full invoice, over a simplified-invoice
   * limit of 3,000.00, Separate receipt chosen at 30.00 and Receipt instead chosen there
   * first when `heldReceipt`. */
  async function overTheLimit(heldReceipt = true): Promise<TillApp> {
    let quoted = "30.00";
    const el = await separateChosen(fullInvoiceBill, {
      getTill: vi.fn().mockResolvedValue({ ...ordering, simplifiedInvoiceLimit: "3000.00" }),
      getPartyBills: vi.fn(async () => [
        billOf({ ...fullInvoiceBill, total: "5000.00", outstanding: "5000.00" }),
      ]),
      getBillBalance: vi
        .fn()
        .mockResolvedValue(balanceOf({ total: "5000.00", outstanding: "5000.00" })),
      previewBillPayment: vi.fn(async () => cash(quoted, "0.00")),
    });
    if (heldReceipt) {
      await pressOnLine(el, "[data-receipt-instead]");
      await vi.waitFor(() => expect(ownLine(el)?.invoice).toBeNull());
    }
    await backToAmount(el);
    const separateLabel = () =>
      segmentedButton(
        dialog(el)!.shadowRoot!,
        "[data-amount-receipt] wt-segmented-control",
        "separate",
      )?.textContent?.trim();
    if (heldReceipt) await expect.poll(separateLabel).toBe("Separate receipt");
    quoted = "3500.00";
    await type(el, "amount", "3500");
    if (heldReceipt) await expect.poll(separateLabel).toBe("Separate invoice");
    await reviewAmount(el);
    await vi.waitFor(() => expect(ownLine(el)?.invoice).toBeTruthy());
    return el;
  }

  it("Receipt instead chosen for 30.00 no longer holds once the amount goes over the limit: the line and the payment are the bill's full invoice", async () => {
    const el = await overTheLimit();
    expect(lineText(el)).toMatch(/^Full invoice · Example Trading SL/);
    expect(ownLine(el)!.shadowRoot!.querySelector("[data-receipt-instead]")).toBeNull();
    await takeCash(el, { tendered: "3500" });
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ ownReceipt: true });
    expect(sent()[0]).not.toHaveProperty("invoice");
  });

  it.each([false, true])(
    "over the limit, Change opens the bill's full invoice unchanged (Receipt instead held first: %s): Use full invoice waits for an edit, and Back leaves without asking",
    async (heldReceipt) => {
      const el = await overTheLimit(heldReceipt);
      const form = await openScreen(el, "[data-change-invoice]");
      expect(form.shadowRoot!.querySelector("[data-invoice-save]")).toHaveProperty(
        "disabled",
        true,
      );
      invoiceBack(form).click();
      await flush(el);
      await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")).toHaveProperty("open", false);
    },
  );

  /** Pay open on a Counter bill of 30.00 whose saved order adds `order`, at its own-receipt
   * question for a part payment of 10.00. */
  async function counterAsked(order: Record<string, unknown> = {}): Promise<TillApp> {
    let id = "";
    const el = await mountApp({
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
            menuItemId: meal.menuItemId,
            quantity: "1.000",
            product: meal,
          },
        ],
        ...order,
      })),
      getTabLines: vi.fn().mockResolvedValue({
        revision: 0,
        lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
      }),
      getBillBalance: vi.fn(async () =>
        balanceOf({ workingOrderId: id, total: "30.00", outstanding: "30.00" }),
      ),
      previewBillPayment: vi.fn().mockResolvedValue(cash("10.00", "0.00")),
      takeBillPayment: vi.fn(async () =>
        takenOf(
          { applied: "10.00", tendered: "10.00" },
          { workingOrderId: id, total: "30.00", received: "10.00", outstanding: "20.00" },
        ),
      ),
    });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
    await flush(el);
    const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    counter.store.addProduct(meal, "1");
    await flush(el);
    const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
    await tender.updateComplete;
    tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
    await flush(el);
    await choosePayWay(el, "contribution");
    await type(el, "amount", "10");
    await expect
      .poll(() => inDialog(el, "[data-amount-receipt] wt-segmented-control"))
      .not.toBeNull();
    return el;
  }

  async function takeCounterPart(el: TillApp): Promise<void> {
    await type(el, "tendered", "10");
    await press(el, "[data-pay-continue]");
    await vi.waitFor(() => expect(inDialog(el, "[data-pay-taken]")).not.toBeNull());
  }

  it("on a Counter bill, Yes then Full invoice sends the payer's invoice and writes nothing to the bill", async () => {
    const el = await counterAsked();
    const separateLabel = () =>
      segmentedButton(
        dialog(el)!.shadowRoot!,
        "[data-amount-receipt] wt-segmented-control",
        "separate",
      )?.textContent?.trim();
    expect(separateLabel()).toBe("Separate receipt");
    await answerOwnReceipt(el, "yes");
    await reviewAmount(el);
    await chooseGuest(el, "[data-full-invoice-instead]");
    await backToAmount(el);
    await expect.poll(separateLabel).toBe("Separate invoice");
    await reviewAmount(el);

    await takeCounterPart(el);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ ownReceipt: true, invoice: guestInvoice });
    expect(api.setOrderInvoiceChoice).not.toHaveBeenCalled();
  });

  it("on a Counter bill saved as a full invoice to Example Trading SL, Yes shows that invoice by default and sends only ownReceipt", async () => {
    const el = await counterAsked({ invoiceType: "F1", recipient: customer });
    await answerOwnReceipt(el, "yes");
    await reviewAmount(el);
    await vi.waitFor(() => expect(ownLine(el)?.invoice).toBeTruthy());
    expect(lineText(el)).toMatch(/^Full invoice · Example Trading SL/);

    await takeCounterPart(el);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ ownReceipt: true });
    expect(sent()[0]).not.toHaveProperty("invoice");
  });
});

it.each([
  ["sent", "Receipt sent by email."],
  ["refused", "Receipt not sent"],
])("emails a separate cash receipt only for the payer who chose it (%s)", async (answer, line) => {
  const payment = paymentOf({
    applied: "30.00",
    tendered: "30.00",
    hasTicket: true,
    saleId: "sale-ana",
  });
  const result = takenOf(payment, { received: "30.00", outstanding: "90.00", payments: [payment] });
  const second = { ...payment, id: "pay-2", submissionId: "sub-2", saleId: "sale-ben" };
  const next = takenOf(second, {
    received: "60.00",
    outstanding: "60.00",
    payments: [payment, second],
  });
  const email = vi.fn().mockResolvedValue({ medium: "email", status: "sent" });
  if (answer === "refused") email.mockRejectedValueOnce({ code: "mail.address_refused" });
  const el = await separateChosen(
    {},
    {
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({ printers: [], emailAvailable: true }),
      takeBillPayment: vi.fn().mockResolvedValueOnce(result).mockResolvedValueOnce(next),
      getBillBalance: vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve([balanceOf(), result.balance, next.balance][sent().length]),
        ),
      emailTransactionInvoice: email,
    },
  );
  const root = dialog(el)!.shadowRoot!;
  const way = (value: string) =>
    segmentedButton(root, 'wt-segmented-control[name="delivery"]', value);
  await expect.poll(() => way("email")).toBeTruthy();
  expect(
    root.querySelector(".receipt-way")!.compareDocumentPosition(ownLine(el)!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await userEvent.click(way("email")!);
  await userEvent.fill(
    root.querySelector("wt-input[name=email]")!.shadowRoot!.querySelector("input")!,
    "ana@example.org",
  );
  await backToAmount(el);
  await answerOwnReceipt(el, "no");
  await reviewAmount(el);
  expect(way("email")).toBeNull();
  await backToAmount(el);
  await answerOwnReceipt(el, "yes");
  await reviewAmount(el);
  expect(way("print")?.getAttribute("aria-checked")).toBe("true");
  await userEvent.click(way("email")!);
  const input = root.querySelector("wt-input[name=email]")!.shadowRoot!.querySelector("input")!;
  expect(input.value).toBe("");
  await userEvent.fill(input, "ana@example.org");
  await takeIt(el);
  await expect
    .poll(() => email.mock.calls)
    .toEqual([["sale-ana", "ana@example.org", expect.any(String)]]);
  expect(api.takeBillPayment).toHaveBeenCalledBefore(email);
  expect(sent()).toMatchObject([{ ownReceipt: true }]);
  expect(JSON.stringify(sent())).not.toContain("ana@example.org");
  if (answer === "refused") {
    await expect
      .poll(() => paidScreen(el)?.shadowRoot?.querySelector('[role="alert"]')?.textContent?.trim())
      .toBe(line);
    expect(paidScreen(el)?.receiptLine).toBe("");
  } else await expect.poll(() => paidScreen(el)?.receiptLine).toBe(line);
  expect(api.takeBillPayment).toHaveBeenCalledOnce();
  if (answer === "refused") return;
  await toTakeAgain(el);
  await answerOwnReceipt(el, "yes");
  await reviewAmount(el);
  expect(way("print")?.getAttribute("aria-checked")).toBe("true");
  await userEvent.click(way("email")!);
  const secondInput = root
    .querySelector("wt-input[name=email]")!
    .shadowRoot!.querySelector("input")!;
  expect(secondInput.value).toBe("");
  await userEvent.fill(secondInput, "ben@example.org");
  await takeIt(el);
  await expect
    .poll(() => email.mock.calls)
    .toEqual([
      ["sale-ana", "ana@example.org", expect.any(String)],
      ["sale-ben", "ben@example.org", expect.any(String)],
    ]);
});

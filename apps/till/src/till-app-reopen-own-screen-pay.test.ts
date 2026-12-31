import { takenDiscount } from "../test/taken-off-fixtures.js";
import {
  fill as fillInvoice,
  SPANISH_CUSTOMER,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import {
  ACME,
  OTHER_TAX_ID,
  changeView,
  confirmButton,
  fill,
} from "../test/customer-change-screen.js";
import { banner, tableOrder } from "../test/party-app-fixture.js";
import type { BillPaymentView } from "./api/payments-api.js";
import type { TillApp } from "./till-app.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { page } from "vitest/browser";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { resetPage } from "./widgets/test-helpers.js";
import { equipmentItem } from "../test/pay-equipment-fixtures.js";
import { deferred } from "../test/clock-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { takeCash } from "../test/cash-pay.js";
import {
  cash,
  paidScreen,
  payWithTip,
  tipPayment,
  cardPaymentOf,
  equipmentWith,
  discardUnsavedLeave,
  emit,
  takeBillPaymentFromDialog,
  wholeCard,
  choosePayWay,
  dialog,
  flush,
  inDialog,
  invoiceOf,
  takenOf,
  till,
  type,
} from "../test/bill-pay-app.js";
import {
  CLOSE,
  ID,
  balance,
  box,
  closePage,
  foot,
  inOwn,
  inPage,
  openFromBills,
  own,
  press,
  pressClose,
  receipt,
  resetBox,
  said,
} from "./till-app-reopen-own-screen.test-helpers.js";

usePressClock();
beforeEach(() => {
  resetBox();
  box.unchanged = false;
  box.bill = { outstanding: "9.00" };
  box.balance = { received: "51.00", outstanding: "9.00" };
  box.listed = {
    ...box.listed,
    state: "part-paid",
    invoiceNumber: "S/1203",
    paid: "51.00",
    stillOwed: "9.00",
  };
});

const cashTill = () => ({
  getTill: vi
    .fn()
    .mockResolvedValue({ ...till, capabilities: ["print-receipt", "take-cash", "take-orders"] }),
});

it("takes Tip on a reopened bill", async () => {
  const tip = tipPayment({ ...balance, ...box.balance }, "53.00", "7.00");
  box.balance = tip.balance;
  const { el } = await openFromBills({ ...cashTill(), ...tip.api });
  press(el, '[data-foot="pay"]');
  await payWithTip(el);
  expect(tip.api.useTip.mock.calls.map(([id]) => id)).toEqual([ID]);
  expect(paidScreen(el)?.next).toContain("€7.00");
});

it("distinguishes a failed Pay read from a box that did not answer", async () => {
  const { el, api } = await openFromBills(cashTill());
  api.getFindBill!.mockRejectedValueOnce({ code: "server.internal", status: 500 });
  press(el, '[data-foot="pay"]');
  await expect.poll(() => banner(el)?.textContent).toBe("Request unsuccessful, please try again.");
});

it("keeps Pay without Put back on a payment-only device", async () => {
  box.bill.takenOff = [takenDiscount({ kind: "bill" })];
  const { el } = await openFromBills({
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt", "take-cash"] }),
  });
  expect(foot(el)).toEqual([["Pay €9.00", "primary"]]);
  expect(
    inOwn(el, "till-bill-discount-row")!.shadowRoot!.querySelector("[data-put-back]"),
  ).toBeNull();
});

it("shows Pay loading until the box fails to answer and leaves Pay available", async () => {
  box.bill.takenOff = [takenDiscount({ kind: "bill" })];
  const { el, api } = await openFromBills(cashTill());
  const restore = () =>
    inOwn(el, "till-bill-discount-row")?.shadowRoot?.querySelector("[data-put-back]");
  expect(restore()?.hasAttribute("disabled")).toBe(false);
  const read = deferred<never>();
  api.getFindBill!.mockImplementationOnce(() => read.promise);
  press(el, '[data-foot="pay"]');
  await flush(el);
  const pay = () => own(el)!.shadowRoot!.querySelector('wt-button[data-foot="pay"]');
  expect.soft(pay()?.hasAttribute("loading")).toBe(true);
  expect.soft(restore()?.hasAttribute("disabled")).toBe(true);
  expect.soft(inOwn(el, "wt-top-bar")?.hasAttribute("back-disabled")).toBe(true);
  read.reject(new TypeError("Failed to fetch"));
  await expect.poll(() => banner(el)?.textContent).toBe("The box did not answer.");
  expect(pay()?.hasAttribute("loading")).toBe(false);
  expect(restore()?.hasAttribute("disabled")).toBe(false);
  expect(foot(el)).toEqual([["Pay €9.00", "primary"]]);
});

it.each(["v1", null])(
  "opens Pay on the reopened bill with Items unavailable (party %s)",
  async (partyId) => {
    box.listed = { ...box.listed, partyId };
    const { el, api } = await openFromBills(cashTill());
    expect(foot(el)).toEqual([["Pay €9.00", "primary"]]);
    const pay = inOwn(el, '[data-foot="pay"]')!;
    expect(pay.offsetWidth).toBeGreaterThan(pay.parentElement!.clientWidth * 0.8);
    const title = inOwn(el, "[data-title-name]")!.textContent;
    api.getFindBill!.mockClear();
    press(el, '[data-foot="pay"]');
    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="items"]')?.disabled).toBe(true);
    expect(dialog(el)?.billName).toBe(title);
    expect(api.getFindBill!.mock.calls[0]![0]).toBe(ID);
  },
);

it("shows the remainder on the reopened bill after a part payment without waiting for live news", async () => {
  const takeBillPayment = vi.fn(async () => {
    box.bill = { outstanding: "5.00" };
    box.balance = { received: "55.00", outstanding: "5.00" };
    return takenOf(
      { id: "cash-2", applied: "4.00", tendered: "4.00", change: "0.00" },
      { ...balance, ...box.balance },
    );
  });
  const { el } = await openFromBills({
    ...cashTill(),
    takeBillPayment,
    previewBillPayment: vi.fn().mockResolvedValue(cash("4.00", "0.00")),
  });
  press(el, '[data-foot="pay"]');
  await expect.poll(() => inDialog(el, '[data-quiet-pay-way="contribution"]')).toBeTruthy();
  await choosePayWay(el, "contribution");
  await type(el, "amount", "4");
  await takeCash(el, { tendered: "4" });
  expect(takeBillPayment).toHaveBeenCalledOnce();
  await expect.poll(() => foot(el)).toEqual([["Pay €5.00", "primary"]]);
});

it("returns to the open table if the bill moved back there before Pay", async () => {
  const { el } = await openFromBills(cashTill());
  delete box.listed.offTable;
  box.atTable = true;
  press(el, '[data-foot="pay"]');
  await expect.poll(() => tableOrder(el)?.party?.id).toBe("v1");
  expect(dialog(el)).toBeNull();
});

it("refreshes the bill instead of taking money when the balance has just been cleared", async () => {
  const { el } = await openFromBills(cashTill());
  box.listed = { ...box.listed, stillOwed: "0.00", paid: "60.00" };
  box.bill = {};
  box.balance = {};
  press(el, '[data-foot="pay"]');
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  expect(dialog(el)).toBeNull();
});

const settlement = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-settlement-document-dialog")?.shadowRoot;
const paidBack = (el: TillApp) =>
  settlement(el)
    ?.querySelector("till-paid-screen")
    ?.shadowRoot?.querySelector<HTMLElement>("[data-pay-next]");
it.each([true, false])(
  "shows change before the newest receipt (early close news %s)",
  async (early) => {
    const stream = liveReadFixture();
    const answer = deferred<void>();
    const takeBillPayment = vi.fn(async () => {
      await answer.promise;
      return takenOf(
        { id: "cash-2", applied: "9.00", tendered: "10.00", change: "1.00" },
        { ...balance, status: "settled", outstanding: "0.00" },
        invoiceOf("60.00"),
      );
    });
    const { el, api } = await openFromBills({
      ...cashTill(),
      readLiveEvents: stream.read,
      takeBillPayment,
      previewBillPayment: vi.fn().mockResolvedValue(cash("9.00", "1.00")),
    });
    press(el, '[data-foot="pay"]');
    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="whole"]')).toBeTruthy();
    await choosePayWay(el, "whole");
    await takeCash(el, { tendered: "10" });
    expect(takeBillPayment).toHaveBeenCalledOnce();
    api.getBillReopening!.mockClear();
    box.reopened = false;
    box.receipt = { saleId: "sale-new", workingOrderId: null };
    box.closedAt = "2026-12-29T18:34:00Z";
    box.correction = {
      saleId: "sale-new",
      fullInvoice: false,
      ...(early ? { way: "emailed", recipient: "guest@example.test" } : { way: "printed" }),
    };
    if (early) {
      stream.event("ready");
      stream.event("change", '[{"type":"working_orders"}]');
      await expect.poll(() => api.getBillReopening!.mock.calls.length).toBeGreaterThan(0);
      await flush(el);
      expect(dialog(el)).not.toBeNull();
      expect(api.getTransactionReceipt!).not.toHaveBeenCalled();
    }
    answer.resolve();
    await expect
      .poll(() => settlement(el)?.querySelector("[data-settlement-change]")?.textContent)
      .toContain("€1.00");
    expect(api.getTransactionReceipt!).not.toHaveBeenCalled();
    paidBack(el)!.click();
    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(said(el)).toBe(
      early
        ? "Bill closed. The corrected receipt is being emailed to guest@example.test."
        : "Bill closed. The corrected receipt is printing.",
    );
    expect(api.getTransactionReceipt!).toHaveBeenCalledExactlyOnceWith(
      "sale-new",
      expect.anything(),
    );
  },
);

it.each(["declined", "timeout", "lost reply"] as const)(
  "shows the right balance or newest receipt after a card payment (%s), charging only once",
  async (outcome) => {
    const waiting = outcome === "timeout";
    box.balance.payments = [cardPaymentOf({ id: "p1", applied: "51.00" })];
    const takeBillPayment = vi.fn(async (_id: string, request: { submissionId: string }) => {
      const payment = cardPaymentOf({
        id: "p2",
        submissionId: request.submissionId,
        applied: "9.00",
        state: waiting ? "pending" : outcome === "declined" ? "declined" : "received",
      });
      box.balance = {
        ...box.balance,
        payments: [...box.balance.payments!, payment],
        ...(waiting && { reserved: "9.00", outstanding: "0.00" }),
      };
      if (outcome === "lost reply") {
        box.reopened = false;
        box.receipt = { saleId: "sale-new", workingOrderId: null };
        box.correction = { saleId: "sale-new", fullInvoice: false, way: "printed" };
        Object.assign(box.balance, { status: "settled", received: "60.00", outstanding: "0.00" });
        throw new TypeError("Failed to fetch");
      }
      return { outcome, payment, balance: { ...balance, ...box.balance } };
    });
    const { el, api } = await openFromBills({
      takeBillPayment,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "sumup_cloud",
        capabilities: [...till.capabilities, "take-orders", "integrated-card-payment"],
        activeReaders: [{ id: "r-1", name: "Reader 2", provider: "sumup_cloud" }],
        defaultReaderId: "r-1",
      }),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue(equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" }))),
      getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("60.00")),
      printReceipt: vi.fn().mockResolvedValue({ outcome: "queued" }),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "done" }),
      previewBillPayment: vi
        .fn()
        .mockResolvedValue({ ...wholeCard, applied: "9.00", charged: "9.00" }),
    });
    press(el, '[data-foot="pay"]');
    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="whole"]')).toBeTruthy();
    await choosePayWay(el, "whole");
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => takeBillPayment).toHaveBeenCalledOnce();
    if (outcome === "lost reply") {
      await expect.poll(() => paidBack(el), { timeout: 5000 }).toBeTruthy();
      paidBack(el)!.click();
      await expect.poll(() => receipt(el)).not.toBeNull();
      expect(api.getTransactionReceipt!).toHaveBeenCalledExactlyOnceWith(
        "sale-new",
        expect.anything(),
      );
      expect(said(el)).toBe("Bill closed. The corrected receipt is printing.");
      expect(takeBillPayment).toHaveBeenCalledOnce();
      return;
    }
    await expect.poll(() => dialog(el)?.busy).toBe(false);
    if (!waiting) expect(dialog(el)?.refusal?.code).toBe("declined");
    emit(dialog(el)!.shadowRoot!.querySelector("wt-top-bar")!, "wt-back");
    if (!waiting) await discardUnsavedLeave(el);
    await expect.poll(() => dialog(el)).toBeNull();
    await flush(el);
    expect(foot(el)).toEqual(waiting ? [] : [["Pay €9.00", "primary"]]);
    expect(takeBillPayment).toHaveBeenCalledOnce();
  },
);

const paidCard = cardPaymentOf({ id: "p1", applied: "51.00" });
const silentCard = (patch: Partial<BillPaymentView> = {}) =>
  cardPaymentOf({
    id: "silent",
    submissionId: "silent-request",
    applied: "9.00",
    state: "pending",
    entry: "reader",
    ...patch,
  });
const noAmountShown = (el: TillApp) => inOwn(el, '[data-foot="pay"] .foot-amount-held') !== null;
/** The bill's last 9.00 on a card nobody answered; `held`, still holding it. */
function unanswered(patch: Partial<BillPaymentView>, held: boolean) {
  box.listed = { ...box.listed, partyId: null, tables: [], orderNumber: 41 };
  box.balance.payments = [paidCard, silentCard(patch)];
  Object.assign(
    box.balance,
    held ? { reserved: "9.00", outstanding: "0.00" } : { reserved: "0.00" },
  );
}

it("offers Pay on a reopened Counter bill after staff replace its unanswered card", async () => {
  unanswered({ readerChoice: "replace" }, false);
  const { el } = await openFromBills(cashTill());
  expect(foot(el)).toEqual([["Pay €9.00", "primary"]]);
  expect(noAmountShown(el)).toBe(false);
  press(el, '[data-foot="pay"]');
  await expect.poll(() => inDialog(el, '[data-quiet-pay-way="whole"]')).toBeTruthy();
  expect(dialog(el)?.balance?.outstanding).toBe("9.00");
});

it("offers Pay on a reopened bill whose unanswered card waits for staff to choose", async () => {
  unanswered({ canChoose: true }, true);
  const { el } = await openFromBills(cashTill());
  expect(foot(el)).toEqual([["Pay €9.00", "primary"]]);
  expect(noAmountShown(el)).toBe(true);
  press(el, '[data-foot="pay"]');
  await expect.poll(() => inDialog(el, "[data-count-paid]")).toBeTruthy();
  expect(inDialog(el, "[data-check-pending]")).toBeTruthy();
});

it("names no amount on Pay while two cards hold the rest and one waits for a choice", async () => {
  unanswered({ canChoose: true, applied: "4.00" }, true);
  box.balance.payments!.push(silentCard({ id: "p3", submissionId: "p3", applied: "5.00" }));
  const { el } = await openFromBills(cashTill());
  expect(noAmountShown(el)).toBe(true);
  press(el, '[data-foot="pay"]');
  await expect.poll(() => inDialog(el, "[data-count-paid]")).toBeTruthy();
});

it("offers Pay once the box lets staff choose, without news of the card", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    unanswered({}, true);
    const stream = liveReadFixture();
    const { el, api } = await openFromBills({ ...cashTill(), readLiveEvents: stream.read });
    stream.event("ready");
    await flush(el);
    expect(foot(el)).toEqual([]);
    api.getBillReopening!.mockClear();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(api.getBillReopening).not.toHaveBeenCalled();
    unanswered({ canChoose: true }, true);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect.poll(() => foot(el)).toEqual([["Pay €9.00", "primary"]]);
    expect(noAmountShown(el)).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it("offers no Pay beside what is outstanding while a refund has no answer", async () => {
  box.balance.payments = [
    {
      ...paidCard,
      refunds: [
        {
          id: "r1",
          paymentId: paidCard.id,
          submissionId: "refund-1",
          state: "pending",
          appliedAmount: "5.00",
          tipAmount: "0.00",
          reason: "Charged twice",
          createdAt: "2026-09-30T20:10:00.000Z",
          completedAt: null,
        },
      ],
    },
  ];
  const { el } = await openFromBills(cashTill());
  expect(foot(el)).toEqual([]);
});

const invoiceTill = () =>
  vi.fn().mockResolvedValue({
    ...till,
    fullInvoices: true,
    capabilities: ["take-orders", "take-cash", "print-receipt"],
  });
const changeApi = () => ({
  readCustomerChange: vi.fn(async () => changeView({ reopened: true })),
  changeCustomer: vi.fn(async (_, { recipient }: { recipient: typeof ACME }) => {
    box.listed = { ...box.listed, recipient };
    box.bill = { ...box.bill, recipient, revision: 7 };
    return { kind: "waiting" };
  }),
});
async function changeToBeta(el: TillApp) {
  const changes = () => el.shadowRoot!.querySelector("till-customer-change-screen");
  await expect.poll(changes).toBeTruthy();
  const screen = changes()!;
  await fill(screen, "taxId", OTHER_TAX_ID);
  await fill(screen, "legalName", "Beta SL");
  confirmButton(screen).click();
}

it("changes the reopened Counter invoice's customer and closes at the revision that saved it", async () => {
  resetBox();
  box.unchanged = false;
  box.listed = { ...box.listed, partyId: null, saleId: "sale-41", orderNumber: 41 };
  box.bill = { invoiceType: "F1", recipient: ACME };
  const { el, api } = await openFromBills({
    getTill: invoiceTill(),
    ...changeApi(),
  });
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  pressClose(el);
  await expect.poll(() => closePage(el)?.step.waiting).toBe(false);
  await closePage(el)!.updateComplete;
  const line = () => closePage(el)?.shadowRoot!.querySelector("till-pay-invoice-line");
  const button = line()?.shadowRoot!.querySelector<HTMLElement>("[data-change-invoice]");
  expect(button).toBeTruthy();
  button!.click();
  await expect
    .poll(() => el.shadowRoot!.querySelector("till-customer-change-screen")?.backLabel)
    .toBe("Close");
  await changeToBeta(el);
  await expect.poll(() => line()?.invoice?.name).toBe("Beta SL");
  expect(api.changeCustomer).toHaveBeenCalledWith(
    "sale-41",
    expect.objectContaining({ reopened: true }),
    expect.anything(),
  );
  expect(api.closeReopenedBill).not.toHaveBeenCalled();
  await expect.poll(() => closePage(el)?.step.waiting).toBe(false);
  pastEarlyPress();
  inPage(el, "[data-close-bill]")!.click();
  await expect
    .poll(() => api.closeReopenedBill!.mock.calls[0]?.[1])
    .toEqual({ how: "print", expectedRevision: 7 });
});

it("keeps Close's page and its customer's page in the order column's place, as Pay does", async () => {
  onTestFinished(resetPage);
  resetBox();
  box.unchanged = false;
  box.listed = { ...box.listed, saleId: "sale-12" };
  box.bill = { invoiceType: "F1", recipient: ACME };
  const { el } = await openFromBills({ getTill: invoiceTill(), ...changeApi() });
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  pressClose(el);
  await expect.poll(() => closePage(el)?.step.waiting).toBe(false);
  const follows = async (shown: () => Element) => {
    for (const [width, height, left] of [
      [1280, 800, 860],
      [800, 1024, 400],
      [390, 844, 0],
      [844, 390, 0],
      [1024, 768, 604],
    ] as const) {
      await page.viewport(width, height);
      await expect
        .poll(
          () => {
            const drawn = shown().shadowRoot!.querySelector("wt-dialog")!;
            const box = drawn.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
            return [box.left, box.right];
          },
          { message: `${width} by ${height}` },
        )
        .toEqual([left, width]);
    }
  };
  await follows(() => closePage(el)!);
  inPage(el, "till-pay-invoice-line")!
    .shadowRoot!.querySelector<HTMLElement>("[data-change-invoice]")!
    .click();
  const customer = () => el.shadowRoot!.querySelector("till-customer-change-screen");
  await expect.poll(customer).toBeTruthy();
  await follows(() => customer()!);
});

it("uses Full invoice from the bill menu without issuing it before close", async () => {
  resetBox();
  box.listed = { ...box.listed, saleId: "sale-12" };
  const { el, api } = await openFromBills({
    getTill: invoiceTill(),
    readCustomerChange: vi.fn(async () =>
      changeView({ reopened: true, customer: null, offered: false }),
    ),
    previewFullInvoice: vi.fn(async () => ({ reopened: true })),
    makeFullInvoice: vi.fn(async (_, { recipient }) => {
      box.bill = { invoiceType: "F1", recipient, revision: 7 };
      box.unchanged = false;
      return { kind: "waiting" };
    }),
  });
  const row = inOwn(el, "[data-choose-bill-invoice]");
  expect(row).toBeTruthy();
  row!.click();
  const page = () => el.shadowRoot!.querySelector("till-invoice-details-screen");
  await expect.poll(page).toBeTruthy();
  await fillInvoice(page()!, { ...SPANISH_CUSTOMER, legalName: "Beta SL" });
  await useFullInvoice(el, page()!);
  await expect.poll(() => foot(el)).toEqual(CLOSE);
  pressClose(el);
  await expect.poll(() => closePage(el)?.step.invoice?.name).toBe("Beta SL");
  expect(api.makeFullInvoice).toHaveBeenCalledWith(
    "sale-12",
    expect.objectContaining({ reopened: true }),
    expect.anything(),
  );
  expect(api.closeReopenedBill).not.toHaveBeenCalled();
});

it("changes the customer inside Pay and sends that customer's tax number with the payment", async () => {
  const full = { invoiceType: "F1" as const, recipient: ACME };
  box.listed = { ...box.listed, ...full, partyId: null, saleId: "sale-41" };
  box.bill = { ...box.bill, ...full };
  const { el, api } = await openFromBills({
    getTill: invoiceTill(),
    ...changeApi(),
    takeBillPayment: vi.fn(async () =>
      takenOf(
        { id: "cash-2", applied: "9.00", tendered: "9.00", change: "0.00" },
        { ...balance, status: "settled", outstanding: "0.00" },
        invoiceOf("60.00"),
      ),
    ),
    previewBillPayment: vi.fn().mockResolvedValue(cash("9.00", "0.00")),
  });
  expect(inOwn(el, "till-pay-invoice-line")).toBeNull();
  press(el, '[data-foot="pay"]');
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  const line = () => dialog(el)?.shadowRoot!.querySelector("till-pay-invoice-line");
  expect(line()?.invoice?.name).toBe("Acme SL");
  line()!.shadowRoot!.querySelector<HTMLElement>("[data-change-invoice]")!.click();
  await changeToBeta(el);
  await expect.poll(() => line()?.invoice?.name).toBe("Beta SL");
  await choosePayWay(el, "whole");
  await takeCash(el, { tendered: "9" });
  expect(api.takeBillPayment!.mock.calls[0]).toMatchObject([
    ID,
    expect.objectContaining({ shownInvoice: { taxId: OTHER_TAX_ID } }),
    expect.anything(),
  ]);
});

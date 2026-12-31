import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { TillApi } from "./api/client.js";
import type { BillBalance } from "./api/payments-api.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import {
  OWED_PRINT,
  balanceOf,
  cardPaymentOf,
  cash,
  payWithTip,
  tipPayment,
  choosePayMethod,
  choosePayWay,
  dialog,
  discardUnsavedLeave,
  emit,
  equipmentWith,
  flush,
  invoiceOf,
  openTable,
  paymentOf,
  resetBillPayDrafts,
  shell,
  stubApi,
  takeBillPaymentFromDialog,
  till,
  type,
} from "../test/bill-pay-app.js";
import { closeDocuments } from "../test/handheld-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import { appText } from "../test/order-refusal.js";
import { json, openPage, billOptions, transactionRow } from "../test/find-bill-fixtures.js";
import { equipmentItem } from "../test/pay-equipment-fixtures.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const edit = {
  billId: "wo-52",
  editorId: null,
  editorName: null,
  editorVersion: 4,
  draftId: null,
  draftRevision: null,
};
const returned = {
  id: "r1",
  paymentId: "p1",
  submissionId: "found",
  appliedAmount: "26.70",
  tipAmount: "0.00",
  reason: "Refund made at the card provider",
  state: "completed" as const,
  createdAt: "2026-12-22T12:00:00.000Z",
  completedAt: "2026-12-22T12:00:00.000Z",
};
/** 28.90 paid 2.20 in cash and 26.70 by card, the card's 26.70 since returned. */
const unoffered = balanceOf({
  workingOrderId: "wo-52",
  saleId: "s-101",
  status: "settled",
  collectedAt: "2026-12-21T22:00:00.000Z",
  total: "28.90",
  received: "2.20",
  outstanding: "26.70",
  payments: [
    paymentOf({ id: "p0", submissionId: "s0", applied: "2.20", tendered: "2.20" }),
    cardPaymentOf({ id: "p1", submissionId: "s1", applied: "26.70", refunds: [returned] }),
  ],
});
const owing: BillBalance = {
  ...unoffered,
  payAgain: { edit, invoice: { invoiceType: "F2", recipient: null } },
};
const paidWith = (payment: ReturnType<typeof paymentOf>): BillBalance => ({
  ...unoffered,
  received: "28.90",
  outstanding: "0.00",
  payments: [...owing.payments, payment],
});
const waiting = cardPaymentOf({ id: "p2", submissionId: "s2", applied: "26.70", state: "pending" });
const held: BillBalance = {
  ...unoffered,
  reserved: "26.70",
  outstanding: "0.00",
  payments: [...owing.payments, waiting],
};

const receipt = { ...invoiceOf("28.90"), invoiceNumber: "S/101", invoiceType: "F2" as const };

/** Opens the bill's receipt from Bills, on a till that takes cash and cards. `box` holds what the
 * box reads the bill as, and `answer` what it says to the payment. */
async function openReceipt(
  answer?: (sent: { submissionId: string }) => {
    outcome: string;
    payment: object;
    balance: BillBalance;
    invoice?: object;
    /** The box took it, but its answer never arrived. */
    lost?: true;
  },
  {
    balance = owing,
    permissions = ["payment.take"],
    capabilities,
    ...over
  }: Record<string, unknown> & {
    balance?: BillBalance;
    permissions?: string[];
    capabilities?: CapabilityFlag[];
  } = {},
) {
  let now = balance;
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  const box = new TillApi("", async (url, init) => {
    if ((init?.method ?? "GET") === "GET")
      return json(now.received === now.total ? now : { ...now, payAgain: balance.payAgain });
    posts.push({ path: String(url), body: JSON.parse(String(init!.body)) });
    const said = answer!(posts.at(-1)!.body as { submissionId: string });
    now = said.balance;
    if (said.lost) throw new TypeError("Failed to fetch");
    return json(said);
  });
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      fullInvoices: true,
      cardProvider: "sumup_cloud",
      capabilities: capabilities ?? [
        "print-receipt",
        "take-orders",
        "take-cash",
        "integrated-card-payment",
      ],
      activeReaders: [{ id: "r-1", name: "Reader 2", provider: "sumup_cloud" }],
      defaultReaderId: "r-1",
    }),
    getDeviceEquipment: vi
      .fn()
      .mockResolvedValue(equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" }))),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listTransactions: vi.fn().mockResolvedValue(openPage([])),
    getTransactionReceipt: vi.fn().mockResolvedValue(receipt),
    getRefundableTenders: vi.fn().mockResolvedValue([]),
    getFiledTicket: vi.fn().mockResolvedValue(receipt),
    previewFullInvoice: vi.fn().mockResolvedValue({}),
    printReceipt: vi.fn().mockResolvedValue({ outcome: "queued" }),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "done" }),
    previewBillPayment: vi
      .fn()
      .mockImplementation((_id, ask) =>
        ask.method === "cash"
          ? cash("26.70", "3.30")
          : { kind: "allocated", applied: "26.70", tip: "0.00", charged: "26.70", change: null },
      ),
    getBillBalance: vi.fn(box.getBillBalance.bind(box)),
    takeBillPayment: box.takeBillPayment.bind(box),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el, permissions);
  emit(shell(el), "find-bill");
  await flush(el);
  await openFromList(el);
  return { el, api, posts };
}
async function openFromList(el: TillApp) {
  emit(bills(el)!, "find-transaction-open", {
    row: transactionRow({ workingOrderId: "wo-52", saleId: "s-101", amount: "28.90" }),
  });
  await vi.waitFor(() => expect(history(el)).not.toBeNull());
  await flush(el);
}
const bills = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-screen");
const ticket = (el: TillApp) => el.shadowRoot!.querySelector("till-ticket-view");
const history = (el: TillApp) =>
  ticket(el)?.shadowRoot?.querySelector<HTMLElement>(".closed-history") ?? null;
const payButton = (el: TillApp) =>
  ticket(el)?.shadowRoot?.querySelector<HTMLElement>("[data-pay]") ?? null;
const paidScreen = (el: TillApp) => el.shadowRoot!.querySelector("till-settlement-document-dialog");
const partPaid = (el: TillApp) => dialog(el)?.shadowRoot!.querySelector("till-paid-screen");
const label = (el: HTMLElement | null) => el?.textContent?.trim();

async function openPay(el: TillApp) {
  payButton(el)!.click();
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await flush(el);
  return dialog(el)!;
}

it.each([true, false])(
  "takes Tip from Pay on a receipt in Bills, Cash and Card enabled %s",
  async (enabled) => {
    const tip = tipPayment(owing, "4.20", "24.70");
    const { el } = await openReceipt(undefined, {
      balance: tip.balance,
      ...tip.api,
      capabilities: enabled ? undefined : ["print-receipt"],
    });
    expect(payButton(el)).not.toBeNull();
    await openPay(el);
    await payWithTip(el);
    expect(tip.api.useTip.mock.calls.map(([id]) => id)).toEqual(["wo-52"]);
    expect(partPaid(el)?.next).toContain("€24.70");
  },
);

it("requires payment permission for Tip even when the box offers it", async () => {
  const tip = tipPayment(owing, "4.20", "24.70");
  const { el } = await openReceipt(undefined, {
    balance: tip.balance,
    ...tip.api,
    permissions: ["sale.refund"],
  });
  expect(payButton(el)).toBeNull();
});

const received = (payment: ReturnType<typeof paymentOf>) => () => ({
  outcome: "received",
  payment,
  balance: paidWith(payment),
  invoice: receipt,
});
const expectedEdit = { billId: "wo-52", editorVersion: 4, draftId: null, draftRevision: null };

/** The receipt itself has Make it a full invoice. */
const offersFullInvoice = (el: TillApp) =>
  dialog(el)!.shadowRoot!.querySelector("till-pay-invoice-line")?.invoiceOffered;

async function backFromPay(el: TillApp, asks = false) {
  emit(dialog(el)!.shadowRoot!.querySelector("wt-top-bar")!, "wt-back");
  if (asks) await discardUnsavedLeave(el);
  await expect.poll(() => dialog(el)).toBeNull();
  await flush(el, 6);
  expect(bills(el)!.active).toBe(true);
  expect(location.pathname).toBe("/app/tabs/floor/view/find-bill");
  await openFromList(el);
}

it("takes in cash what the finished bill owes again, asks only for a receipt still owed, and closes as Bills does", async () => {
  const cashPaid = paymentOf({ id: "p2", applied: "26.70", tendered: "30.00", change: "3.30" });
  const { el, api, posts } = await openReceipt(received(cashPaid));
  expect(label(payButton(el))).toBe("Pay €26.70");
  const pay = await openPay(el);
  expect(pay.billName).toBe("S/101");
  expect(offersFullInvoice(el)).not.toBe(true);
  await choosePayMethod(el, "cash");
  await takeCash(el, { tendered: "30.00" });

  await vi.waitFor(() => expect(paidScreen(el)).not.toBeNull());
  expect(posts).toEqual([
    {
      path: "/api/working-orders/wo-52/payments",
      body: {
        submissionId: expect.any(String),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "30.00",
        applied: "26.70",
        tip: "0.00",
        shownInvoice: null,
        expectedEdit,
      },
    },
  ]);
  expect(dialog(el)).toBeNull();
  expect(ticket(el)).toBeNull();

  await closeDocuments(el);
  await expect.poll(() => paidScreen(el)).toBeNull();
  await expect.poll(() => location.pathname).toBe("/app/tabs/counter");
  expect(ticket(el)).toBeNull();
  expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", OWED_PRINT);
});

it("sends the card reader what is owed, naming the full invoice's customer", async () => {
  const recipient = { taxId: "B1", legalName: "Harbour Foods SL" };
  const cardPaid = cardPaymentOf({ id: "p2", applied: "26.70" });
  const { el, posts } = await openReceipt(received(cardPaid), {
    balance: { ...owing, payAgain: { edit, invoice: { invoiceType: "F1", recipient } } },
  });
  await openPay(el);
  await takeBillPaymentFromDialog(el);

  await vi.waitFor(() => expect(paidScreen(el)).not.toBeNull());
  expect(posts.map((post) => post.body)).toEqual([
    expect.objectContaining({
      method: "card",
      entry: "reader",
      readerId: "r-1",
      applied: "26.70",
      expectedEdit,
      shownInvoice: { taxId: "B1" },
    }),
  ]);
});

it("pays a Counter order at no table, naming no edit state", async () => {
  const cashPaid = paymentOf({ id: "p2", applied: "26.70", tendered: "30.00", change: "3.30" });
  const { el, posts } = await openReceipt(received(cashPaid), {
    balance: { ...owing, payAgain: { ...owing.payAgain!, edit: null } },
  });
  await openPay(el);
  await choosePayMethod(el, "cash");
  await takeCash(el, { tendered: "30.00" });

  await vi.waitFor(() => expect(paidScreen(el)).not.toBeNull());
  expect(posts.map((post) => post.body)).toEqual([
    expect.objectContaining({ applied: "26.70", tendered: "30.00", expectedEdit: null }),
  ]);
});

it("goes back from Pay to Bills, where the receipt still offers what is owed after a refused card", async () => {
  const refused = cardPaymentOf({ id: "p2", applied: "26.70", state: "declined" });
  const { el, posts } = await openReceipt(() => ({
    outcome: "declined",
    payment: refused,
    balance: { ...owing, payments: [...owing.payments, refused] },
  }));
  const pay = await openPay(el);
  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(pay.refusal?.code).toBe("declined"));
  await backFromPay(el, true);

  expect(ticket(el)!.result!.invoiceNumber).toBe("S/101");
  expect(label(payButton(el))).toBe("Pay €26.70");
  expect(posts).toHaveLength(1);
});

it("offers Check again, and no second charge, after a card with no answer", async () => {
  const { el, posts } = await openReceipt(() => ({
    outcome: "timeout",
    payment: waiting,
    balance: held,
  }));
  await openPay(el);
  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(posts).toHaveLength(1));
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  expect(offersFullInvoice(el)).not.toBe(true);
  await backFromPay(el);

  expect(label(payButton(el))).toBe("Check again");
  const pay = await openPay(el);
  expect(pay.shadowRoot!.querySelector("[data-quiet-pay-card]")!.textContent).toContain(
    "Check again",
  );
  expect(posts).toHaveLength(1);
});

it.each([
  ["the box does not offer it", { balance: unoffered }],
  ["the person takes no payments", { permissions: ["sale.refund"] }],
  ["the till takes no money", { capabilities: ["print-receipt"] as CapabilityFlag[] }],
])("shows no Pay when %s", async (_, over) => {
  const { el } = await openReceipt(undefined, over);
  expect(payButton(el)).toBeNull();
});

it.each(["bill", "payment"])(
  "checks a waiting SumUp refund on a receipt opened from a %s",
  async (source) => {
    const { el } = await openReceipt(undefined, {
      checkBillRefund: vi.fn().mockResolvedValue(owing),
      balance: {
        ...unoffered,
        received: "28.90",
        outstanding: "0.00",
        payments: [
          unoffered.payments[0]!,
          cardPaymentOf({
            id: "p1",
            applied: "26.70",
            refunds: [
              {
                ...returned,
                state: "pending",
                completedAt: null,
                provider: "sumup",
                sentAt: returned.createdAt,
                lastLookupAt: "2026-12-22T12:02:00.000Z",
                lastLookupAnswer: "none",
              },
            ],
          }),
        ],
      },
    });
    if (source === "payment") {
      emit(ticket(el)!, "back-to-find-bill");
      await expect.poll(() => ticket(el)).toBeNull();
      emit(bills(el)!, "find-payment-open", {
        payment: { id: "p1", saleId: "s-101", workingOrderId: "wo-52", state: "received" },
        found: "",
      });
      await expect.poll(() => history(el)?.querySelector("[data-found-payment]")).toBeTruthy();
    }
    const actions = () => history(el)?.querySelector("till-refund-waiting")?.shadowRoot;
    expect(actions()?.textContent).toContain("Count as not refunded");
    const row = history(el)!.querySelector("[data-refund-id]")!;
    expect.soft(getComputedStyle(row).borderTopWidth).toBe("1px");
    expect.soft(getComputedStyle(row.querySelector("[data-history]")!).borderTopWidth).toBe("0px");
    expect(payButton(el)).toBeNull();
    actions()!.querySelector<HTMLElement>("wt-button")!.click();
    await expect.poll(() => label(payButton(el))).toBe("Pay €26.70");
    expect(actions()).toBeUndefined();
    expect(ticket(el)!.shadowRoot!.activeElement?.getAttribute("data-refund-id")).toBe("r1");
  },
);

it("offers Pay on the receipt opened from one of the bill's payments", async () => {
  const { el } = await openReceipt();
  emit(ticket(el)!, "back-to-find-bill");
  await expect.poll(() => ticket(el)).toBeNull();
  emit(bills(el)!, "find-payment-open", {
    payment: { id: "p0", saleId: "s-101", workingOrderId: "wo-52", state: "received" },
    found: "",
  });
  await expect.poll(() => history(el)?.querySelectorAll("[data-found-payment]").length).toBe(1);
  expect(label(payButton(el))).toBe("Pay €26.70");
  expect((await openPay(el)).billName).toBe("S/101");
});

it("draws Pay 52 px tall, as the rows above it", async () => {
  const { el } = await openReceipt();
  expect(payButton(el)!.getBoundingClientRect().height).toBe(52);
});

it("shows no Pay on a receipt opened from its order, not from Bills", async () => {
  const { el } = await openReceipt();
  expect(payButton(el)).not.toBeNull();
  emit(el.shadowRoot!.querySelector<HTMLElement>(".app")!, "paid-order-receipt", {
    id: "wo-52",
    saleId: "s-101",
    current: () => true,
  });
  await expect.poll(() => ticket(el)?.backKey).toBe("action.back");
  await vi.waitFor(() => expect(history(el)).not.toBeNull());
  await flush(el);
  expect(payButton(el)).toBeNull();
});

it("says nothing of a receipt on Paid after part of what the finished bill owes", async () => {
  const part = paymentOf({ id: "p2", kind: "contribution", applied: "6.70", tendered: "6.70" });
  const { el, posts } = await openReceipt(
    () => ({
      outcome: "received",
      payment: part,
      balance: {
        ...unoffered,
        received: "8.90",
        outstanding: "20.00",
        payments: [...owing.payments, part],
      },
    }),
    { previewBillPayment: vi.fn().mockResolvedValue(cash("6.70", "0.00")) },
  );
  await openPay(el);
  await choosePayWay(el, "contribution");
  await type(el, "amount", "6.70");
  await takeCash(el, { tendered: "6.70" });
  await expect.poll(() => partPaid(el)?.next).toMatch(/^Pay the rest.*20\.00$/);
  expect(partPaid(el)!.receiptLine).toBe("");
  expect(posts.map((post) => post.body)).toEqual([
    expect.objectContaining({ kind: "contribution", applied: "6.70" }),
  ]);
});

const partOf = (over: Parameters<typeof cardPaymentOf>[0] = {}) =>
  cardPaymentOf({ id: "p2", kind: "contribution", applied: "6.70", ...over });
/** 6.70 of the 26.70 on a card: held while it has no answer, then taken. */
const partHeld = (part: ReturnType<typeof partOf>): BillBalance => ({
  ...unoffered,
  reserved: "6.70",
  outstanding: "20.00",
  payments: [...owing.payments, part],
});
const partTaken = (part: ReturnType<typeof partOf>): BillBalance => ({
  ...unoffered,
  received: "8.90",
  outstanding: "20.00",
  payments: [...owing.payments, part],
});
const quoted = {
  previewBillPayment: vi.fn().mockResolvedValue({
    kind: "allocated",
    applied: "6.70",
    tip: "0.00",
    charged: "6.70",
    change: null,
  }),
};
const checkAgain = (el: TillApp) =>
  dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-check-pending]");
async function stillOwes20(el: TillApp) {
  // After a lost answer the till waits a moment before it reads the bill.
  await expect
    .poll(() => paidScreen(el) !== null || dialog(el)?.balance?.received, { timeout: 5_000 })
    .toBe("8.90");
  await flush(el, 12);
  expect(paidScreen(el)).toBeNull();
  expect(dialog(el)!.balance!.outstanding).toBe("20.00");
}

it.each(["at once", "after Pay was closed and opened again"])(
  "keeps Pay open for the 20.00 left when a card of 6.70 answers late, checked %s",
  async (when) => {
    const waits = partOf({ state: "pending" });
    const checkBillReaderPayment = vi.fn().mockResolvedValue({
      outcome: "received",
      payment: partOf(),
      balance: partTaken(partOf()),
    });
    const { el, posts } = await openReceipt(
      () => ({ outcome: "timeout", payment: waits, balance: partHeld(waits) }),
      { ...quoted, checkBillReaderPayment },
    );
    await openPay(el);
    await choosePayWay(el, "contribution");
    await type(el, "amount", "6.70");
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => checkAgain(el)).not.toBeNull();
    if (when !== "at once") {
      await backFromPay(el);
      await openPay(el);
      await expect.poll(() => checkAgain(el)).not.toBeNull();
    }
    checkAgain(el)!.click();
    await expect.poll(() => checkBillReaderPayment).toHaveBeenCalledOnce();
    await stillOwes20(el);
    expect(posts).toHaveLength(1);
  },
);

it("keeps Pay open for the 20.00 left when the answer to a card of 6.70 was lost", async () => {
  const { el, posts } = await openReceipt(({ submissionId }) => {
    const part = partOf({ submissionId });
    return { outcome: "received", payment: part, balance: partTaken(part), lost: true };
  }, quoted);
  await openPay(el);
  await choosePayWay(el, "contribution");
  await type(el, "amount", "6.70");
  await takeBillPaymentFromDialog(el);
  await stillOwes20(el);
  expect(posts).toHaveLength(1);
});

it.each(["pressing Check again on the receipt after Back", "waiting on Pay"])(
  "shows Paid, charging once, when the box learns that a card with no answer was taken, by %s",
  async (way) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const { el, api, posts } = await openReceipt(() => ({
      outcome: "timeout",
      payment: waiting,
      balance: held,
    }));
    await openPay(el);
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    await expect.poll(() => dialog(el)?.busy).toBe(false);
    if (way !== "waiting on Pay") await backFromPay(el);
    const submissionId = posts[0]!.body.submissionId as string;
    vi.mocked(api.getBillBalance).mockResolvedValue(
      paidWith(cardPaymentOf({ id: "p2", submissionId, applied: "26.70" })),
    );
    if (way === "waiting on Pay") await vi.advanceTimersByTimeAsync(10_000);
    else {
      expect(label(payButton(el))).toBe("Check again");
      payButton(el)!.click();
    }
    await expect.poll(() => paidScreen(el)).not.toBeNull();
    const paid = paidScreen(el)!.shadowRoot!.querySelector("till-paid-screen")!;
    expect(paid.sentence).toBe("€28.90");
    expect(paid.querySelectorAll("[data-history]")).toHaveLength(4);
    expect(dialog(el)).toBeNull();
    expect(posts).toHaveLength(1);
  },
);

it.each([
  ["its table was opened again", unoffered],
  ["another till took the money", paidWith(paymentOf({ id: "p3", applied: "26.70" }))],
])("closes Pay for Bills, saying the bill changed, when %s meanwhile", async (_, fresh) => {
  const { el, api, posts } = await openReceipt();
  vi.mocked(api.getBillBalance).mockResolvedValue(fresh);
  payButton(el)!.click();
  await expect.poll(() => dialog(el)).toBeNull();
  await flush(el, 6);
  expect(dialog(el)).toBeNull();
  expect(bills(el)!.active).toBe(true);
  expect(appText(el)).toContain("The bill changed.");
  expect(posts).toEqual([]);
});

it("takes what the box says is owed now, on the bill as it is now", async () => {
  const taken = paymentOf({ id: "p3", applied: "6.70", tendered: "6.70" });
  const rest = paymentOf({ id: "p2", applied: "20.00", tendered: "20.00", change: "0.00" });
  const { el, api, posts } = await openReceipt(received(rest), {
    previewBillPayment: vi.fn().mockResolvedValue(cash("20.00", "0.00")),
  });
  vi.mocked(api.getBillBalance).mockResolvedValue({
    ...unoffered,
    received: "8.90",
    outstanding: "20.00",
    payments: [...owing.payments, taken],
    payAgain: {
      edit: { ...edit, editorVersion: 5 },
      invoice: { invoiceType: "F1", recipient: { taxId: "B1", legalName: "Harbour Foods SL" } },
    },
  });
  await openPay(el);
  await choosePayMethod(el, "cash");
  await takeCash(el, { tendered: "20.00" });
  await vi.waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0]!.body).toMatchObject({
    applied: "20.00",
    shownInvoice: { taxId: "B1" },
    expectedEdit: { ...expectedEdit, editorVersion: 5 },
  });
});

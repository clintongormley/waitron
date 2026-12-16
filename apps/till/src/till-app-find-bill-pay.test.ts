import { expectRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  billOf,
  cardPaymentOf,
  choosePayMethod,
  type,
  choosePayWay,
  closeBillPay,
  dialog,
  diskFullNotice,
  emit,
  equipmentWith,
  floor,
  flush,
  heldTable,
  inDialog,
  invoiceOf,
  lock,
  money,
  openTable,
  paymentOf,
  pollDiskNotice,
  press,
  pressPayDish,
  resetBillPayDrafts,
  reviewItems,
  shell,
  skipGuestBill,
  stubApi,
  tableOrder,
  takeBillPaymentFromDialog,
  takenOf,
  till,
} from "../test/bill-pay-app.js";
import {
  billOptions,
  billRow,
  json,
  listPage,
  resolvedDates,
  transactionRow,
} from "../test/find-bill-fixtures.js";
import {
  BAR_PRINTER,
  SECOND_READER,
  equipmentItem,
  roleOf,
} from "../test/pay-equipment-fixtures.js";
import {
  backFromCash,
  cashScreen,
  chooseCash,
  deepActive,
  openFoundCash,
  openFoundPay,
  openOtherCard,
  operationField,
  payMessage,
  pressCashFoot,
  recordOtherCard,
} from "../test/cash-pay.js";
import {
  cleanupWidgets,
  draftServer,
  mountWidget,
  pageAt,
  resetPage,
} from "./widgets/test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtFormActions } from "@waitron/ui";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { TillApi } from "./api/client.js";
import type { DeviceEquipment, StaffNotice } from "./api/device-session-api.js";
import type {
  BillBalance,
  BillPaymentRequest,
  BillPaymentResult,
  BillPaymentView,
} from "./api/payments-api.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const found = {
  ...billRow({
    workingOrderId: "wo-52",
    partyId: "party-5",
    label: null,
    orderStatus: "placed",
    collectionStatus: "left_without_paying",
    invoiceNumber: "S/101",
    saleId: "s-101",
    state: "unpaid",
    paid: "0.00",
    stillOwed: "52.00",
    total: "52.00",
  }),
  edit: {
    billId: "wo-52",
    editorId: null,
    editorName: null,
    editorVersion: 4,
    draftId: null,
    draftRevision: null,
  },
  close: null,
};

const owing: BillBalance = {
  workingOrderId: "wo-52",
  revision: 0,
  status: "placed",
  total: "52.00",
  received: "0.00",
  reserved: "0.00",
  outstanding: "52.00",
  overpaid: "0.00",
  tips: "0.00",
  payments: [],
};
const settled: BillBalance = {
  ...owing,
  status: "settled",
  received: "52.00",
  outstanding: "0.00",
};

const receivedCash = () =>
  json({
    outcome: "received",
    payment: paymentOf({ applied: "52.00", tendered: "60.00", change: "8.00" }),
    balance: settled,
    invoice: invoiceOf("52.00"),
  });
const receivedCard = (entry: "reader" | "manual") =>
  json({
    outcome: "received",
    payment: cardPaymentOf({ applied: "52.00", entry }),
    balance: settled,
    invoice: invoiceOf("52.00"),
  });
const readerAnswer = (
  outcome: "declined" | "network_unavailable" | "timeout" | "pending",
  balance = owing,
) =>
  json({
    outcome,
    payment: cardPaymentOf({
      applied: "52.00",
      state: outcome === "declined" || outcome === "network_unavailable" ? "failed" : "pending",
    }),
    balance,
  });

interface Post {
  path: string;
  body: Record<string, unknown> | undefined;
}

/**
 * The box behind a real client: the bill's balance reads as `owing`, each payment POST takes the
 * next answer in `answers`, and a reader stop is accepted. Every POST is kept in `posts`.
 */
function boxAnswering(answers: (() => Promise<Response> | Response)[], balance = owing) {
  const posts: Post[] = [];
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    const path = new URL(String(url), location.origin).pathname;
    if ((init?.method ?? "GET") === "GET") return json(balance);
    posts.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path.endsWith("/cancel")) return json({ outcome: "requested" });
    const next = answers.shift();
    if (next === undefined) throw new Error(`unexpected POST ${path}`);
    return next();
  });
  return { box: new TillApi("", fetcher), posts };
}

const readerTill = {
  ...till,
  cardProvider: "sumup_cloud",
  capabilities: [
    "print-receipt",
    "take-cash",
    "hand-keyed-card-payment",
    "integrated-card-payment",
  ] as CapabilityFlag[],
  activeReaders: [{ id: "r-1", name: "Reader 2", provider: "sumup_cloud" }],
  defaultReaderId: "r-1",
};

const windowOf = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-dialog");
const pay = (el: TillApp) => el.shadowRoot!.querySelector("till-presented-pay-dialog");
const ticket = (el: TillApp) => el.shadowRoot!.querySelector("till-settlement-document-dialog");
const payments = (posts: Post[]) => posts.filter((post) => !post.path.endsWith("/cancel"));

/** Opens S/101 in Find a bill's window. */
async function findBill(
  answers: (() => Promise<Response> | Response)[],
  tillOver: Record<string, unknown> = {},
  {
    smallScreen = false,
    boxBalance,
    ...apiOver
  }: Record<string, unknown> & { smallScreen?: boolean; boxBalance?: BillBalance } = {},
) {
  const { box, posts } = boxAnswering(answers, boxBalance);
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...readerTill, ...tillOver }),
    getFindBill: vi.fn().mockResolvedValue(found),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listBills: vi.fn().mockResolvedValue(listPage([found])),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("52.00")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    pay: box.pay.bind(box),
    pendingSimulationOutcome: box.pendingSimulationOutcome.bind(box),
    getBillBalance: box.getBillBalance.bind(box),
    dropWholeBill: box.dropWholeBill.bind(box),
    collectOrder: box.collectOrder.bind(box),
    cancelBillReaderPayment: box.cancelBillReaderPayment.bind(box),
    ...apiOver,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  await reopen(el);
  return { el, api, posts };
}

/** Opens S/101 from Find a bill's list, waiting for its window. */
async function reopen(el: TillApp): Promise<void> {
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: found });
  await vi.waitFor(() => expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52"));
}

/** Opens Pay from the window, as its Pay button does. */
async function openPay(el: TillApp) {
  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });
  await vi.waitFor(() => expect(pay(el)).not.toBeNull());
  await flush(el);
  return pay(el)!;
}

it("Pay opens over the window for what S/101 still owes, and Back returns to the window sending nothing", async () => {
  const { el, posts } = await findBill([]);

  const shown = await openPay(el);

  const bar = shown.shadowRoot!.querySelector("wt-top-bar")!;
  expect(bar.backLabel).toBe("Back");
  expect(bar.heading).toBe("Pay");
  expect(bar.subtitle).toBe("S/101");
  const panel = shown.shadowRoot!;
  expect(panel.querySelector("[data-quiet-pay-amount]")?.textContent).toBe(money("52.00"));
  expect(panel.querySelector("[data-quiet-pay-card]")).not.toBeNull();
  expect(panel.querySelector("[data-quiet-pay-cash]")).not.toBeNull();
  expect(panel.querySelector("[data-quiet-pay-manual]")).not.toBeNull();
  expect(panel.querySelector("[data-presented-pay-parts]")).toBeNull();
  expect(panel.querySelector("[data-pay-deferred]")).toBeNull();

  bar.dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52");
  expect(posts).toEqual([]);
});

it("Cash sends one share of one with what was handed over, then Paid shows and the window has closed", async () => {
  const { el, posts } = await findBill([receivedCash]);
  const shown = await openPay(el);

  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(1);
  expect(posts[0]!.path).toBe("/api/working-orders/wo-52/payments");
  expect(posts[0]!.body).toMatchObject({
    method: "cash",
    tendered: "60.00",
    kind: "share",
    shareOf: 1,
  });
  expect(windowOf(el)).toBeNull();
  expect(pay(el)).toBeNull();
});

it("Other card machine sends the listed machine and the operation number as a hand-keyed card", async () => {
  const { el, posts } = await findBill([() => receivedCard("manual")]);
  const shown = await openPay(el);

  emit(shown, "presented-pay", {
    method: "manual",
    otherCardMachineId: "m-1",
    externalRef: "op-7",
  });

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(1);
  expect(posts[0]!.body).toMatchObject({
    method: "card",
    entry: "manual",
    otherCardMachineId: "m-1",
    externalRef: "op-7",
    applied: "52.00",
  });
  expect(posts[0]!.body).not.toHaveProperty("externalMachine");
  expect(posts[0]!.body).not.toHaveProperty("externalProvider");
  expect(windowOf(el)).toBeNull();
});

it("a captured reader payment sends what the box says is owed with no dining, then Paid names the reader", async () => {
  const { el, posts } = await findBill([() => receivedCard("reader")]);
  const shown = await openPay(el);

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(1);
  expect(posts[0]!.body).toMatchObject({
    method: "card",
    entry: "reader",
    readerId: "r-1",
    applied: "52.00",
    kind: "share",
    shareOf: 1,
  });
  expect(posts[0]!.body).not.toHaveProperty("tendered");
  expect(posts[0]!.body).not.toHaveProperty("dining");
  expect(pay(el)).toBeNull();
  expect(windowOf(el)).toBeNull();
  await expect.element(page.getByText("Card · Reader 2"), { timeout: 2000 }).toBeVisible();
});

it("a declined card keeps Pay open with its words and Try again, and sends nothing more", async () => {
  const { el, posts } = await findBill([() => readerAnswer("declined")]);
  const shown = await openPay(el);

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("declined"));
  await flush(el, 4);
  expect(pay(el)).toBe(shown);
  expect(windowOf(el)).not.toBeNull();
  await expect
    .element(page.getByText(t("bill_pay.card_declined")), { timeout: 2000 })
    .toBeVisible();
  expect(shown.shadowRoot!.querySelector("[data-quiet-pay-card]")?.textContent).toContain(
    t("bill_pay.retry"),
  );
  expect(ticket(el)).toBeNull();
  expect(payments(posts)).toHaveLength(1);
});

it("Cancel payment asks the box to stop that submission, and a decline then says no payment was taken", async () => {
  let answer!: (response: Response) => void;
  const { el, posts } = await findBill([() => new Promise<Response>((done) => (answer = done))]);
  const shown = await openPay(el);

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.readerStop).toBeDefined());
  shown.readerStop!.request();
  await vi.waitFor(() => expect(posts).toHaveLength(2));
  const submissionId = String(payments(posts)[0]!.body!.submissionId);
  expect(posts[1]!.path).toBe(`/api/working-orders/wo-52/payments/${submissionId}/cancel`);

  answer(await readerAnswer("declined"));

  await vi.waitFor(() => expect(shown.refusal?.text).toBe(t("bill_pay.no_payment_taken")));
  expect(pay(el)).toBe(shown);
});

it("a reader timeout marks the bill: the window, also once reopened from Find a bill, says the card reader did not answer, and the next Check again resends the same submission", async () => {
  const { el, posts } = await findBill([
    () => readerAnswer("timeout"),
    () => receivedCard("reader"),
  ]);
  let shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  await flush(el);
  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());

  await reopen(el);

  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");
  shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body!.submissionId).toBe(posts[0]!.body!.submissionId);
});

/** Sends a reader card from Pay whose answer waits; `answer` sends the box's answer. */
async function readerSendOut() {
  let release!: (response: Response) => void;
  const found = await findBill([() => new Promise<Response>((done) => (release = done))]);
  const shown = await openPay(found.el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(found.posts).toHaveLength(1));
  const answer = async (response: Response) => {
    release(response);
    await flush(found.el, 8);
  };
  return { ...found, answer };
}

it("a captured reader answer that comes after the window closed opens no Paid screen, and S/101 opened again shows no Pay", async () => {
  const { el, answer } = await readerSendOut();
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());

  await answer(await receivedCard("reader"));

  expect(ticket(el)).toBeNull();
  expect(pay(el)).toBeNull();
  await reopen(el);
  await flush(el);
  expect(pay(el)).toBeNull();
  expect(ticket(el)).toBeNull();
});

it("a captured reader answer that comes after sign-out opens no Paid screen and no Pay", async () => {
  const { el, answer } = await readerSendOut();
  emit(shell(el), "logout");
  await flush(el);

  await answer(await receivedCard("reader"));

  expect(ticket(el)).toBeNull();
  expect(pay(el)).toBeNull();
});

it("Pay left open when the window closes does not come back when S/101 is opened again", async () => {
  const { el } = await findBill([]);
  await openPay(el);

  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  await reopen(el);
  await flush(el);

  expect(pay(el)).toBeNull();
});

it("Other card machine refused for a machine setup no longer lists clears the choice, marks the picker and reads setup again", async () => {
  const key = `waitron.otherCardMachine.${till.nif}`;
  localStorage.setItem(key, "m-1");
  onTestFinished(() => localStorage.removeItem(key));
  const { el, api, posts } = await findBill(
    [
      () =>
        json(
          {
            error: {
              code: "management.request_invalid",
              params: { field: "otherCardMachineId" },
            },
          },
          400,
        ),
    ],
    {
      otherCardMachines: [
        { id: "m-1", name: "BBVA", paysInto: "other" },
        { id: "m-2", name: "Sabadell", paysInto: "other" },
      ],
    },
  );
  const shown = await openPay(el);
  const inPay = (selector: string) => shown.shadowRoot!.querySelector<HTMLElement>(selector);
  await userEvent.click(inPay("[data-quiet-pay-manual]")!);
  await shown.updateComplete;
  expect(inPay("wt-combobox")).toHaveProperty("value", "m-1");
  const reads = vi.mocked(api.getTill).mock.calls.length;

  await userEvent.click(inPay("[data-pay-continue]")!);

  await expect.poll(() => vi.mocked(api.getTill).mock.calls.length).toBe(reads + 1);
  await flush(el);
  expect(pay(el)).toBe(shown);
  expect(inPay("wt-combobox")).toHaveProperty("value", "");
  expect(inPay("wt-combobox")).toHaveProperty("error", t("other_card.removed"));
  expect(payments(posts)).toHaveLength(1);
  expect(payments(posts)[0]!.body).toMatchObject({ otherCardMachineId: "m-1" });
  expect(ticket(el)).toBeNull();
});

it("a cash payment that got no answer opens Pay locked on Confirm payment, with no Charge, and Confirm payment resends it", async () => {
  const { el, posts } = await findBill([
    () => {
      throw new TypeError("Failed to fetch");
    },
    receivedCash,
  ]);
  let shown = await openPay(el);
  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });
  await vi.waitFor(() => expect(shown.confirmation).toBeDefined());
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());

  shown = await openPay(el);

  expect(shown.shadowRoot!.querySelector("wt-dialog")?.heading).toBe(t("action.confirm_payment"));
  expect(shown.shadowRoot!.querySelector("[data-presented-pay-resend]")).not.toBeNull();
  expect(shown.shadowRoot!.querySelector("[data-quiet-pay-card]")).toBeNull();

  emit(shown, "presented-pay-resend");
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body).toEqual(posts[0]!.body);
  expect(windowOf(el)).toBeNull();
});

/** A phone with no reader chosen, offered Lector 2 as its only one. */
const firstUse: DeviceEquipment = {
  roles: [
    roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
    roleOf("card_terminal", null, [SECOND_READER]),
  ],
};
const pickLector2 = {
  role: "card_terminal",
  selection: { id: "r2" },
  via: "list",
  takeOver: false,
};
const holdingLector2: DeviceEquipment = {
  roles: [
    roleOf("receipt", BAR_PRINTER, [BAR_PRINTER]),
    roleOf("card_terminal", SECOND_READER, [SECOND_READER]),
  ],
};

it("on a phone, Pay over the window reads the phone's equipment as it opens and picks up the one free reader", async () => {
  const setDeviceEquipment = vi.fn().mockResolvedValue(holdingLector2);
  const { el } = await findBill(
    [],
    {},
    {
      smallScreen: true,
      getDeviceEquipment: vi.fn().mockResolvedValue(firstUse),
      setDeviceEquipment,
    },
  );

  await openPay(el);

  await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledOnce());
  expect(setDeviceEquipment.mock.calls[0]![0]).toEqual(pickLector2);
});

it("on a phone, a payment sent from Pay while its opening equipment read is out leaves the reader to the waiter", async () => {
  const setDeviceEquipment = vi.fn().mockResolvedValue(holdingLector2);
  const getDeviceEquipment = vi.fn().mockResolvedValue(firstUse);
  const { el, posts } = await findBill(
    [() => json({ error: { code: "order.payment_in_flight" } }, 409)],
    {},
    { smallScreen: true, getDeviceEquipment, setDeviceEquipment },
  );
  const opening: ((equipment: DeviceEquipment) => void)[] = [];
  getDeviceEquipment.mockImplementation(
    () => new Promise<DeviceEquipment>((done) => opening.push(done)),
  );
  const shown = await openPay(el);
  expect(opening).toHaveLength(1);

  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("sale.payment_in_flight"));
  opening[0]!(firstUse);
  await flush(el, 6);

  expect(payments(posts)).toHaveLength(1);
  expect(pay(el)).toBe(shown);
  expect(setDeviceEquipment).not.toHaveBeenCalled();
});

/** S/101 read as a copy nobody has said was paid. */
const copiedOrder = () =>
  Promise.resolve({ orderNumber: 101, revision: 9, expectedEdit: null, fromCopy: true });

/** The box's refusal of a POST, as its error envelope. */
const refusal =
  (code: string, status: number, params: Record<string, unknown> = {}) =>
  () =>
    json({ error: { code, params } }, status);

const stopped = { recoveryUrl: "/recovery/fiscal-conflict" };

it.each([
  [
    "a reader card charged but not recorded",
    ["card"],
    refusal("sale.charged_not_recorded", 507, { ...stopped, reason: "issuance_refused" }),
    "Card charged. New invoices are stopped.",
  ],
  [
    "Other card machine refused",
    ["manual", "record"],
    refusal("sif.allocation_invalid", 409, {
      ...stopped,
      reason: "conflict_requires_administrator",
    }),
    "Any charge made on the card terminal still stands. New invoices are stopped.",
  ],
])(
  "%s because invoices are stopped says so on Pay over the window and links to recovery",
  async (_, presses, answer, said) => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(holdingLector2);
    const { el } = await findBill([answer], {}, { getDeviceEquipment });
    const shown = await openPay(el);

    for (const button of presses) {
      shown.shadowRoot!.querySelector<HTMLElement>(`[data-quiet-pay-${button}]`)!.click();
      await flush(el);
    }

    await vi.waitFor(() => expect(redLine(shown)).toBe(said));
    const link = shown.shadowRoot!.querySelector("[data-recovery]");
    expect(link?.getAttribute("href")).toBe("/recovery/fiscal-conflict");
    expect(link?.textContent?.trim()).toBe("Open recovery");
  },
);

it("a resend of a reader timeout that the box then leaves unanswered makes S/101 say the box did not answer", async () => {
  const { el, posts } = await findBill([
    () => readerAnswer("timeout"),
    () => {
      throw new TypeError("Failed to fetch");
    },
  ]);
  const shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("sale.unconfirmed"));
  expect(posts[1]!.body!.submissionId).toBe(posts[0]!.body!.submissionId);
  await flush(el);
  expect(windowOf(el)!.error).toBe("sale.unconfirmed");
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  await reopen(el);
  expect(windowOf(el)!.error).toBe("sale.unconfirmed");
});

it("a reader send with no answer from the box marks the bill: Pay and the window say the payment is unconfirmed, and the next Check again resends the same submission", async () => {
  const { el, posts } = await findBill([
    () => {
      throw new TypeError("Failed to fetch");
    },
    () => receivedCard("reader"),
  ]);
  let shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("sale.unconfirmed"));
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  await flush(el);
  expect(windowOf(el)!.error).toBe("sale.unconfirmed");
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());

  await reopen(el);

  expect(windowOf(el)!.error).toBe("sale.unconfirmed");
  shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body!.submissionId).toBe(posts[0]!.body!.submissionId);
});

it("a reader send the box answers with a server error marks the bill: Pay says the payment is unconfirmed and takes only Check again, Cash and Other card machine greyed, and Check again resends the same submission", async () => {
  const { el, posts } = await findBill([
    refusal("server.internal", 500),
    () => receivedCard("reader"),
  ]);
  const shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("sale.unconfirmed"));
  await flush(el);
  expect(shown.refusal?.text).toBe(t("sale.unconfirmed"));
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  expect(windowOf(el)!.error).toBe("sale.unconfirmed");

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body!.submissionId).toBe(posts[0]!.body!.submissionId);
});

it("a reader payment the box takes for less than the bill owes closes Pay and reads the bill again in the window", async () => {
  const { el, api } = await findBill([
    () =>
      json({
        outcome: "received",
        payment: cardPaymentOf({ applied: "20.00", entry: "reader" }),
        balance: { ...owing, received: "20.00", outstanding: "32.00" },
      }),
  ]);
  const shown = await openPay(el);
  const reads = vi.mocked(api.getFindBill).mock.calls.length;

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(pay(el)).toBeNull());
  await vi.waitFor(() => expect(vi.mocked(api.getFindBill).mock.calls.length).toBe(reads + 1));
  expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52");
  expect(ticket(el)).toBeNull();
});

it.each([
  [
    "the reader is not set up for this device",
    "no",
    "card_reader.not_set_up",
    refusal("device.forbidden_action", 403, { action: "pay" }),
  ],
  [
    "the bill's invoice changed elsewhere",
    "yes",
    "invoice.choice_changed",
    refusal("invoice.choice_changed", 409),
  ],
  [
    "another device took a payment on the bill first",
    "yes",
    "bill.pay_with_bill_payments",
    refusal("bill.payments_received", 409),
  ],
])(
  "a reader send refused because %s keeps Pay open with that refusal; the bill is read again: %s",
  async (_cause, rereads, code, answer) => {
    const { el, api, posts } = await findBill([answer]);
    const shown = await openPay(el);
    const reads = vi.mocked(api.getFindBill).mock.calls.length;

    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

    await vi.waitFor(() => expect(shown.refusal?.code).toBe(code));
    await flush(el, 6);
    expect(pay(el)).toBe(shown);
    expect(vi.mocked(api.getFindBill).mock.calls.length).toBe(
      rereads === "yes" ? reads + 1 : reads,
    );
    expect(ticket(el)).toBeNull();
    expect(payments(posts)).toHaveLength(1);
  },
);

it("a reader send refused because the device no longer holds the reader keeps Pay open, says so on the reader and reads the equipment again", async () => {
  const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [] });
  const { el } = await findBill([refusal("reader.not_held", 409)], {}, { getDeviceEquipment });
  const shown = await openPay(el);
  const reads = getDeviceEquipment.mock.calls.length;

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalledTimes(reads + 1));
  await flush(el);
  expect(pay(el)).toBe(shown);
  expect(shown.refusal).toBeNull();
  await expect
    .element(page.getByText(t("bill_pay.reader_not_held")), { timeout: 2000 })
    .toBeVisible();
});

it.each([
  ["Charge on the reader", { method: "card", readerId: "r-1" }],
  ["Cash", { method: "cash", tendered: "60.00" }],
  ["Other card machine", { method: "manual", otherCardMachineId: "m-1" }],
])(
  "%s refused for a copied bill nobody has answered closes Pay and asks whether the table paid",
  async (_way, detail) => {
    const { el } = await findBill(
      [refusal("copied_bill.unanswered", 409, { workingOrderId: "wo-52" })],
      {},
      { retrieveWorkingOrder: copiedOrder },
    );
    const shown = await openPay(el);

    emit(shown, "presented-pay", detail);

    await vi.waitFor(() => expect(pay(el)).toBeNull());
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull(),
    );
    expect(ticket(el)).toBeNull();
  },
);

it.each([
  ["Charge with no reader named", { method: "card" }, { entry: "reader" }, ["readerId"]],
  [
    "Other card machine with no operation number",
    { method: "manual", otherCardMachineId: "m-1" },
    { entry: "manual", otherCardMachineId: "m-1" },
    ["externalRef"],
  ],
  [
    "Other card machine typed by name, with no machines listed",
    { method: "manual", externalMachine: " Terrace ", externalRef: "op-9" },
    { entry: "manual", externalMachine: "Terrace", externalRef: "op-9" },
    ["otherCardMachineId"],
  ],
])("%s sends only what Pay was given", async (_way, detail, sent, absent) => {
  const { el, posts } = await findBill([
    () => receivedCard((sent as { entry: "reader" | "manual" }).entry),
  ]);
  const shown = await openPay(el);

  emit(shown, "presented-pay", detail);

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(1);
  expect(posts[0]!.body).toMatchObject({ method: "card", applied: "52.00", ...sent });
  for (const field of absent) expect(posts[0]!.body).not.toHaveProperty(field);
});

it("Pay asked for a bill other than the window's does not open", async () => {
  const { el } = await findBill([]);

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-other" });
  await flush(el);

  expect(pay(el)).toBeNull();
});

it("Pay does not open while the box waits for its time to be confirmed, and the paused notice shows instead", async () => {
  const UNCONFIRMED: StaffNotice = {
    owner: "box-clock",
    key: "clock.unconfirmed",
    code: "clock.unconfirmed",
    severity: "error",
    params: { agreed: 1, cause: "start" },
  };
  let notices: StaffNotice[] = [];
  const getDeviceEquipment = vi.fn(async () => ({ roles: [], notices }));
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const { el } = await findBill([], {}, { getDeviceEquipment });
  notices = [UNCONFIRMED];
  await vi.advanceTimersByTimeAsync(15_000);
  await flush(el);

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });
  await flush(el);

  expect(pay(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).not.toBeNull();
});

it("Charge after the till's box connection was replaced sends nothing through the new one", async () => {
  const { el, posts } = await findBill([() => receivedCard("reader")]);
  const shown = await openPay(el);
  el.api = { ...el.api } as TillApi;
  await flush(el);
  expect(pay(el)).toBe(shown);

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await flush(el, 6);

  expect(posts).toEqual([]);
  expect(ticket(el)).toBeNull();
});

it("a second press while a payment from Pay is out sends nothing more", async () => {
  let answer!: (response: Response) => void;
  const { el, posts } = await findBill([() => new Promise<Response>((done) => (answer = done))]);
  const shown = await openPay(el);

  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });
  await vi.waitFor(() => expect(posts).toHaveLength(1));
  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });
  await flush(el);

  expect(posts).toHaveLength(1);
  answer(await receivedCash());
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(1);
});

it.each([
  ["Cash", { method: "cash", tendered: "60.00" }],
  ["Charge on the reader", { method: "card", readerId: "r-1" }],
])(
  "%s on a bill read without its table's edit details sends nothing and says the bill is out of date",
  async (_way, detail) => {
    const { el, posts } = await findBill(
      [],
      {},
      {
        getFindBill: vi.fn().mockResolvedValue({ ...found, edit: null }),
      },
    );
    const shown = await openPay(el);

    emit(shown, "presented-pay", detail);

    await vi.waitFor(() => expect(shown.refusal?.code).toBe("draft.out_of_date"));
    expect(posts).toEqual([]);
    expect(pay(el)).toBe(shown);
  },
);

it("Pay names a bill that has a name by that name", async () => {
  const { el } = await findBill(
    [],
    {},
    {
      getFindBill: vi.fn().mockResolvedValue({ ...found, label: "Lucy" }),
    },
  );

  const shown = await openPay(el);

  expect(shown.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe("Lucy");
});

it("a reader timeout answered once another bill's window is open marks S/101, and the other bill's window says nothing about it", async () => {
  let answer!: (response: Response) => void;
  const other = { ...found, workingOrderId: "wo-53", invoiceNumber: "S/102", saleId: "s-102" };
  const getFindBill = vi.fn(async (id: string) => (id === "wo-53" ? other : found));
  const { el, posts } = await findBill(
    [() => new Promise<Response>((done) => (answer = done)), () => receivedCard("reader")],
    {},
    { getFindBill },
  );
  const shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(posts).toHaveLength(1));
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: other });
  await vi.waitFor(() => expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-53"));

  answer(await readerAnswer("timeout"));
  await flush(el, 8);

  expect(windowOf(el)!.error).toBeUndefined();
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  await reopen(el);
  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");
});

it("Cash refused because the bill's invoice changed elsewhere keeps Pay open with that refusal and reads the bill again", async () => {
  const { el, api } = await findBill([refusal("invoice.choice_changed", 409)]);
  const shown = await openPay(el);
  const reads = vi.mocked(api.getFindBill).mock.calls.length;

  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("invoice.choice_changed"));
  await vi.waitFor(() => expect(vi.mocked(api.getFindBill).mock.calls.length).toBe(reads + 1));
  expect(pay(el)).toBe(shown);
  expect(ticket(el)).toBeNull();
});

it.each([
  ["Cash taken", { method: "cash", tendered: "60.00" }, receivedCash],
  [
    "Cash refused for a copied bill",
    { method: "cash", tendered: "60.00" },
    refusal("copied_bill.unanswered", 409, { workingOrderId: "wo-52" }),
  ],
  [
    "a reader send refused for a copied bill",
    { method: "card", readerId: "r-1" },
    refusal("copied_bill.unanswered", 409, { workingOrderId: "wo-52" }),
  ],
])(
  "%s, answered after the window closed, shows nothing then or when S/101 is opened again",
  async (_answer, detail, response) => {
    let answer!: (response: Response) => void;
    const { el, posts } = await findBill(
      [() => new Promise<Response>((done) => (answer = done))],
      {},
      { retrieveWorkingOrder: copiedOrder },
    );
    const shown = await openPay(el);
    emit(shown, "presented-pay", detail);
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    emit(windowOf(el)!, "find-bill-close");
    await vi.waitFor(() => expect(windowOf(el)).toBeNull());

    answer(await response());
    await flush(el, 8);

    expect(ticket(el)).toBeNull();
    expect(pay(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-copied-bill-dialog")).toBeNull();
    await reopen(el);
    await flush(el);
    expect(pay(el)).toBeNull();
    expect(windowOf(el)!.error).toBeUndefined();
  },
);

it("Confirm payment refused before the box's payment route ran, after the first send got no answer, still says the payment is unconfirmed", async () => {
  const { el, posts } = await findBill([
    () => {
      throw new TypeError("Failed to fetch");
    },
    refusal("handover.stepping_down", 503),
  ]);
  let shown = await openPay(el);
  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });
  await vi.waitFor(() => expect(shown.confirmation).toBeDefined());
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  shown = await openPay(el);

  emit(shown, "presented-pay-resend");

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("sale.unconfirmed"));
  expect(posts).toHaveLength(2);
  expect(shown.confirmation).toBeDefined();
  expect(ticket(el)).toBeNull();
});

const amountOn = (shown: Element) =>
  shown.shadowRoot!.querySelector("[data-quiet-pay-amount]")?.textContent;

it("Charge on a bill that owes less at the box than Pay shows sends no payment, says the bill changed, shows what it owes now, and the next Charge sends that", async () => {
  let row = found;
  const { el, posts } = await findBill(
    [() => receivedCard("reader")],
    {},
    {
      getFindBill: vi.fn(async () => row),
      boxBalance: { ...owing, received: "20.00", outstanding: "32.00" },
    },
  );
  const shown = await openPay(el);
  expect(amountOn(shown)).toBe(money("52.00"));
  row = { ...found, state: "part-paid", paid: "20.00", stillOwed: "32.00" };

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("bill.allocation_changed"));
  await vi.waitFor(() => expect(amountOn(shown)).toBe(money("32.00")));
  expect(posts).toEqual([]);
  expect(pay(el)).toBe(shown);
  expect(shown.refusal?.text).toBe(codeMessage("bill.allocation_changed"));

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(1);
  expect(posts[0]!.body).toMatchObject({ entry: "reader", applied: "32.00" });
});

it("Cash on a bill another till has part paid since Pay opened sends no payment, says the bill changed, shows what it owes now, and the next Cash sends that", async () => {
  let row = found;
  const { el, posts } = await findBill(
    [receivedCash],
    {},
    {
      getFindBill: vi.fn(async () => row),
      boxBalance: { ...owing, received: "20.00", outstanding: "32.00" },
    },
  );
  const shown = await openPay(el);
  expect(amountOn(shown)).toBe(money("52.00"));
  row = { ...found, state: "part-paid", paid: "20.00", stillOwed: "32.00" };

  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("bill.allocation_changed"));
  await vi.waitFor(() => expect(amountOn(shown)).toBe(money("32.00")));
  expect(posts).toEqual([]);
  expect(ticket(el)).toBeNull();
  expect(pay(el)).toBe(shown);

  emit(shown, "presented-pay", { method: "cash", tendered: "40.00" });

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(1);
  expect(posts[0]!.body).toMatchObject({ method: "cash", tendered: "40.00", applied: "32.00" });
});

it("Cash on a bill another till has settled since Pay opened sends no payment, shows no Paid, closes the window and says the cash was not recorded", async () => {
  let row = found;
  const { el, posts } = await findBill(
    [],
    {},
    { getFindBill: vi.fn(async () => row), boxBalance: settled },
  );
  const shown = await openPay(el);
  row = {
    ...found,
    orderStatus: "settled",
    collectionStatus: null,
    state: "paid-not-handed-over",
    paid: "52.00",
    stillOwed: "0.00",
  };

  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });

  await expect.element(page.getByText(t("tender.owed_changed"))).toBeVisible();
  expect(windowOf(el)).toBeNull();
  expect(pay(el)).toBeNull();
  expect(posts).toEqual([]);
  expect(ticket(el)).toBeNull();
});

const otherMachine = { method: "manual", otherCardMachineId: "m-1", externalRef: "op-7" };

it("Other card machine on a bill another till has part paid since Pay opened sends no payment, says the bill changed, shows what it owes now, and the next one sends that", async () => {
  let row = found;
  const { el, posts } = await findBill(
    [() => receivedCard("manual")],
    {},
    {
      getFindBill: vi.fn(async () => row),
      boxBalance: { ...owing, received: "20.00", outstanding: "32.00" },
    },
  );
  const shown = await openPay(el);
  row = { ...found, state: "part-paid", paid: "20.00", stillOwed: "32.00" };

  emit(shown, "presented-pay", otherMachine);

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("bill.allocation_changed"));
  await vi.waitFor(() => expect(amountOn(shown)).toBe(money("32.00")));
  expect(posts).toEqual([]);
  expect(ticket(el)).toBeNull();
  expect(pay(el)).toBe(shown);

  emit(shown, "presented-pay", otherMachine);

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(1);
  expect(posts[0]!.body).toMatchObject({ method: "card", entry: "manual", applied: "32.00" });
});

it("Other card machine on a bill another till has settled since Pay opened sends no payment, shows no Paid, closes the window and says the payment was not recorded", async () => {
  let row = found;
  const { el, posts } = await findBill(
    [],
    {},
    { getFindBill: vi.fn(async () => row), boxBalance: settled },
  );
  const shown = await openPay(el);
  row = {
    ...found,
    orderStatus: "settled",
    collectionStatus: null,
    state: "paid-not-handed-over",
    paid: "52.00",
    stillOwed: "0.00",
  };

  emit(shown, "presented-pay", otherMachine);

  await expect.element(page.getByText(t("tender.owed_changed_manual_card"))).toBeVisible();
  expect(windowOf(el)).toBeNull();
  expect(pay(el)).toBeNull();
  expect(posts).toEqual([]);
  expect(ticket(el)).toBeNull();
});

const settledElsewhere = {
  ...found,
  orderStatus: "settled",
  collectionStatus: null,
  state: "paid-not-handed-over",
  paid: "52.00",
  stillOwed: "0.00",
};

it.each([
  ["Cash", { method: "cash", tendered: "60.00" }, "tender.owed_changed"],
  ["Other card machine", otherMachine, "tender.owed_changed_manual_card"],
] as const)(
  "%s that the box refuses because another till has just settled the bill shows no Paid, closes the window and says the payment was not recorded",
  async (_way, detail, words) => {
    const getFindBill = vi.fn().mockResolvedValue(found);
    const { el, posts } = await findBill(
      [refusal("working_order.not_open", 409, { workingOrderId: "wo-52" })],
      {},
      { getFindBill },
    );
    const shown = await openPay(el);
    getFindBill.mockResolvedValue(settledElsewhere);

    emit(shown, "presented-pay", detail);

    await expect.element(page.getByText(t(words))).toBeVisible();
    expect([pay(el), windowOf(el), ticket(el)]).toEqual([null, null, null]);
    expect(posts).toHaveLength(1);
  },
);

it("Other card machine pressed for an amount S/101 no longer owes returns to Pay's ways, says a charge on the terminal still stands, and forgets the operation number", async () => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el, posts } = await findBill(
    [],
    {},
    { getFindBill, boxBalance: { ...owing, received: "20.00", outstanding: "32.00" } },
  );
  const shown = await openPay(el);
  getFindBill.mockResolvedValue({
    ...found,
    state: "part-paid",
    paid: "20.00",
    stillOwed: "32.00",
  });

  await recordOtherCard(shown, "op-7");

  await vi.waitFor(() => expect(amountOn(shown)).toBe(money("32.00")));
  expect(pay(el)).toBe(shown);
  expect(posts).toEqual([]);
  expect(operationField(shown)).toBeNull();
  expect(offered(shown)).toEqual(["on", "on", "on"]);
  expect(payMessage(shown)).toBe(t("tender.owed_changed_manual_card"));

  await openOtherCard(shown);
  expect(operationField(shown)!.value).toBe("");
});

it("Cash refused twice because the bill changed again says so each time", async () => {
  const balance = { ...owing, received: "20.00", outstanding: "32.00" };
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el, posts } = await findBill([], {}, { getFindBill, boxBalance: balance });
  const shown = await openPay(el);
  getFindBill.mockResolvedValue({ ...found, state: "part-paid", stillOwed: "32.00" });
  const payCash = async () => {
    shown.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-cash]")?.click();
    await shown.updateComplete;
    await chooseCash(shown, t("bill_pay.cash_exact"));
    await pressCashFoot(shown);
  };

  await payCash();
  await vi.waitFor(() => expect(amountOn(shown)).toBe(money("32.00")));
  expect(payMessage(shown)).toBe(codeMessage("bill.allocation_changed"));
  balance.outstanding = "12.00";
  getFindBill.mockResolvedValue({ ...found, state: "part-paid", stillOwed: "12.00" });

  await payCash();
  await vi.waitFor(() => expect(amountOn(shown)).toBe(money("12.00")));
  expect(payMessage(shown)).toBe(codeMessage("bill.allocation_changed"));
  expect(posts).toEqual([]);
});

it("Other card machine for an amount S/101 no longer owes, the bill read again back at its table, says a charge on the terminal still stands on the part payment that opens", async () => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el } = await findBill(
    [],
    {},
    { getFindBill, boxBalance: { ...owing, received: "20.00", outstanding: "32.00" } },
  );
  const shown = await openPay(el);
  getFindBill.mockResolvedValue(partPaid("32.00"));

  emit(shown, "presented-pay", otherMachine);

  await expect.poll(() => contribution(el)?.amount).toBe("32.00");
  await expect.poll(() => contributionLine(el)).toBe(t("tender.owed_changed_manual_card"));
});

it("a payment not recorded is not said to the next person when the first signs out while the bill is read again", async () => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el } = await findBill([], {}, { getFindBill, boxBalance: settled });
  const shown = await openPay(el);
  let answer!: (row: typeof settledElsewhere) => void;
  getFindBill.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const reads = getFindBill.mock.calls.length;

  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });
  await vi.waitFor(() => expect(getFindBill.mock.calls.length).toBeGreaterThan(reads));
  await signInAgain(el);
  answer(settledElsewhere);
  await flush(el, 10);

  expect(lock(el)).toBeNull();
  expect(page.getByText(t("tender.owed_changed")).query()).toBeNull();
});

it("Cash on a phone for a Counter bill another till has settled since Pay opened sends no payment and says the payment was not recorded", async () => {
  const counterBill = { ...found, partyId: null, collectionStatus: null };
  const getFindBill = vi.fn().mockResolvedValue(counterBill);
  const { el, posts } = await findBill(
    [],
    {},
    { smallScreen: true, getFindBill, boxBalance: settled },
  );
  const shown = await openPay(el);
  getFindBill.mockResolvedValue({ ...settledElsewhere, partyId: null });

  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });

  await expectRefusal(el, t("tender.owed_changed"));
  expect([pay(el), windowOf(el)]).toEqual([null, null]);
  expect(posts).toEqual([]);
});

/** Card, Cash and Other card machine on Pay: offered, greyed out, or not shown. */
const offered = (shown: Element) =>
  ["card", "cash", "manual"].map((way) => {
    const button = shown.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      `[data-quiet-pay-${way}]`,
    );
    return button === null ? "none" : button.unavailable ? "greyed" : "on";
  });

/** The words on Pay's card button. */
const cardLabel = (shown: Element) =>
  shown
    .shadowRoot!.querySelector("[data-quiet-pay-card]")!
    .textContent!.replace(/\s+/g, " ")
    .trim();

/** The red line over Pay's buttons. */
const redLine = (shown: Element) =>
  shown.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error;
/** Pay's red line as a person reads it, the manager's words after its message included. */
const shownLine = (shown: Element) =>
  shown
    .shadowRoot!.querySelector("wt-form-actions")!
    .shadowRoot!.querySelector('[role="alert"]')!
    .textContent!.replace(/\s+/g, " ")
    .trim();

it("after a reader timeout, Pay over the window takes only the reader's button, labelled Check again, Cash and Other card machine greyed, also once S/101 is opened again, and Check again resends the same submission", async () => {
  const { el, posts } = await findBill(
    [() => readerAnswer("timeout"), () => receivedCard("reader")],
    {},
    { getDeviceEquipment: vi.fn().mockResolvedValue(holdingLector2) },
  );
  const cardButton = (shown: Element) =>
    shown.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!;
  let shown = await openPay(el);
  expect(offered(shown)).toEqual(["on", "on", "on"]);
  cardButton(shown).click();
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
  await flush(el);
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());

  await reopen(el);
  shown = await openPay(el);

  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  expect(redLine(shown)).toBe(t("deferred_close.payment_unconfirmed"));
  expect(cardButton(shown).textContent!.trim()).toBe(t("bill_pay.recheck"));
  cardButton(shown).click();
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(pay(el)).toBeNull();
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body!.submissionId).toBe(posts[0]!.body!.submissionId);
});

it.each(["cash", "manual"])(
  "after a reader timeout, Pay over the window shows Check again and no link, and greyed %s sends the box nothing and says why",
  async (way) => {
    const { el, posts } = await findBill([() => readerAnswer("timeout")]);
    const shown = await openPay(el);
    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
    await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
    await flush(el);
    expect(shown.shadowRoot!.querySelector("[data-recovery]")).toBeNull();
    expect(shown.shadowRoot!.querySelector("[data-quiet-pay-card]")!.textContent!.trim()).toBe(
      t("bill_pay.recheck"),
    );

    shown.shadowRoot!.querySelector<HTMLElement>(`[data-quiet-pay-${way}]`)!.click();
    await flush(el);

    expect(posts).toHaveLength(1);
    expect(shown.shadowRoot!.querySelector("[data-cash-pay]")).toBeNull();
    expect(shown.shadowRoot!.querySelector('[name="externalRef"]')).toBeNull();
    expect(redLine(shown)).toBe(t("deferred_close.payment_unconfirmed"));
  },
);

it("Check again on Pay over the window, answered as still pending, adds that a manager can finalise the payment", async () => {
  const { el, posts } = await findBill([
    () => readerAnswer("timeout"),
    () => readerAnswer("pending"),
  ]);
  const shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
  expect(shownLine(shown)).not.toContain(t("bill_pay.recheck_or_manager"));

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() =>
    expect(shownLine(shown)).toBe(
      `${t("deferred_close.payment_unconfirmed")} ${t("bill_pay.recheck_or_manager")}`,
    ),
  );
  expect(posts[1]!.body!.submissionId).toBe(posts[0]!.body!.submissionId);
  expect(shown.shadowRoot!.querySelector("[data-recovery]")).toBeNull();
});

/** Find a bill with S/101's €52.00 card left pending after Check again and Pay closed. `end` has the
 * box hold that card as `state`, and the bill as `now`. */
async function unsettledCard(answers: Parameters<typeof findBill>[0] = []) {
  const balance: BillBalance = { ...owing };
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el, api, posts } = await findBill(
    [() => readerAnswer("timeout"), () => readerAnswer("pending"), ...answers],
    {},
    { boxBalance: balance, getFindBill },
  );
  const first = await openPay(el);
  for (const said of ["card_timeout", undefined]) {
    emit(first, "presented-pay", { method: "card", readerId: "r-1" });
    await vi.waitFor(() => expect(first.refusal?.code).toBe(said));
    await vi.waitFor(() => expect(first.busy).toBe(false));
  }
  expect(shownLine(first)).toContain(t("bill_pay.recheck_or_manager"));
  emit(first, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  const { submissionId } = payments(posts)[0]!.body as { submissionId: string };
  const end = (state: BillPaymentView["state"], now: Partial<BillBalance> = {}) =>
    Object.assign(balance, now, {
      payments: [cardPaymentOf({ applied: "20.00", state, submissionId })],
    });
  return { el, api, posts, submissionId, end, getFindBill };
}

it("Pay opened again on a card the box still holds as pending keeps only Check again, and the manager's words", async () => {
  const { el, end } = await unsettledCard();
  end("pending", { reserved: "52.00", outstanding: "0.00" });

  const again = await openPay(el);

  await flush(el);
  expect(offered(again)).toEqual(["on", "greyed", "greyed"]);
  expect(shownLine(again)).toContain(t("bill_pay.recheck_or_manager"));
});

it("Pay opened again once the box has ended the card as not taken offers every way, and Charge sends a new payment", async () => {
  const { el, posts, submissionId, end } = await unsettledCard([() => receivedCard("reader")]);
  end("failed");

  const again = await openPay(el);

  await vi.waitFor(() => expect(offered(again)).toEqual(["on", "on", "on"]));
  expect(redLine(again)).toBe("");
  emit(again, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(payments(posts)).toHaveLength(3));
  expect(payments(posts)[2]!.body!.submissionId).not.toBe(submissionId);
});

it("Pay opened again once the box has taken the whole bill on the card closes with its window, offering nothing more to pay", async () => {
  const { el, posts, end } = await unsettledCard();
  end("received", { status: "settled", received: "52.00", outstanding: "0.00" });

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  expect(pay(el)).toBeNull();
  expect(payments(posts)).toHaveLength(2);
});

it("Pay opened again once the box has taken part of the bill on the card closes, and its window opens for what is still owed", async () => {
  const { el, end, getFindBill } = await unsettledCard();
  end("received", { received: "20.00", outstanding: "32.00" });
  getFindBill.mockResolvedValue({ ...found, stillOwed: "32.00" });

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

  await vi.waitFor(() => expect(windowOf(el)?.bill?.stillOwed).toBe("32.00"));
  expect(pay(el)).toBeNull();
  const again = await openPay(el);
  expect(again.amount).toBe("32.00");
  expect(offered(again)).toEqual(["on", "on", "on"]);
});

it("Pay opened again once the box has ended the card as not taken, another device having paid part of the bill since, closes, and its window opens for what is still owed", async () => {
  const { el, end, getFindBill } = await unsettledCard();
  end("failed", { received: "20.00", outstanding: "32.00" });
  getFindBill.mockResolvedValue({ ...found, stillOwed: "32.00" });

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

  await vi.waitFor(() => expect(windowOf(el)?.bill?.stillOwed).toBe("32.00"));
  expect(pay(el)).toBeNull();
  const again = await openPay(el);
  expect(again.amount).toBe("32.00");
  expect(offered(again)).toEqual(["on", "on", "on"]);
});

it("Pay opened again once the box has ended the card as not taken, another device having paid the whole bill since, closes with its window", async () => {
  const { el, posts, end } = await unsettledCard();
  end("failed", { status: "settled", received: "52.00", outstanding: "0.00" });

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  expect(pay(el)).toBeNull();
  expect(payments(posts)).toHaveLength(2);
});

/** The red line over the buttons of Find a bill's window. */
const windowLine = (el: TillApp) =>
  windowOf(el)!
    .shadowRoot!.querySelector("wt-form-actions")!
    .shadowRoot!.querySelector('[role="alert"]')
    ?.textContent.trim() ?? "";

it.each(["failed", "received"] as const)(
  "Pay closing because the box ended the card as %s on a bill that owes another amount by then leaves its window saying the bill changed, and Pay opened from it does not",
  async (state) => {
    const { el, end, getFindBill } = await unsettledCard();
    end(state, { received: "20.00", outstanding: "32.00" });
    getFindBill.mockResolvedValue({ ...found, stillOwed: "32.00" });

    emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

    await vi.waitFor(() => expect(windowOf(el)?.bill?.stillOwed).toBe("32.00"));
    await vi.waitFor(() => expect(windowLine(el)).toBe(codeMessage("bill.allocation_changed")));
    expect(redLine(await openPay(el))).toBe("");
  },
);

it("Pay closing on another amount, the bill then read as owing what it did, leaves its window saying nothing", async () => {
  const { el, end, getFindBill } = await unsettledCard();
  end("failed", { received: "20.00", outstanding: "32.00" });
  getFindBill.mockClear();

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

  await vi.waitFor(() => expect(getFindBill).toHaveBeenCalled());
  await vi.waitFor(() => expect(windowOf(el)).not.toBeNull());
  await flush(el);
  expect(pay(el)).toBeNull();
  expect(windowLine(el)).toBe("");
});

it.each([
  { outcome: "declined", said: "bill_pay.card_declined" },
  { outcome: "network_unavailable", said: "bill_pay.card_unreachable" },
] as const)(
  "Check again on Pay over the window, answered as $outcome on a bill that owes another amount by then, says both",
  async ({ outcome, said }) => {
    const getFindBill = vi.fn().mockResolvedValue(found);
    const { el } = await findBill(
      [
        () => readerAnswer("timeout"),
        () => readerAnswer(outcome, { ...owing, received: "20.00", outstanding: "32.00" }),
      ],
      {},
      { getFindBill },
    );
    const shown = await openPay(el);
    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
    await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
    getFindBill.mockResolvedValue({ ...found, stillOwed: "32.00" });

    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

    await vi.waitFor(() => expect(shown.amount).toBe("32.00"));
    await vi.waitFor(() => expect(shown.busy).toBe(false));
    expect(shownLine(shown)).toBe(`${t(said)} ${codeMessage("bill.allocation_changed")}`);
  },
);

it.each([
  { outcome: "declined", said: "bill_pay.card_declined", retries: true },
  { outcome: "network_unavailable", said: "bill_pay.card_unreachable", retries: false },
] as const)(
  "Check again on Pay over the window answered as $outcome for another amount, the bill read again owing what Pay shows, says only that the card was not taken",
  async ({ outcome, said, retries }) => {
    const getFindBill = vi.fn().mockResolvedValue(found);
    const { el } = await findBill(
      [
        () => readerAnswer("timeout"),
        () => readerAnswer(outcome, { ...owing, received: "20.00", outstanding: "32.00" }),
      ],
      {},
      { getFindBill },
    );
    const shown = await openPay(el);
    const charge = cardLabel(shown);
    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
    await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
    getFindBill.mockClear();

    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

    await vi.waitFor(() => expect(getFindBill).toHaveBeenCalled());
    await vi.waitFor(() => expect(shown.busy).toBe(false));
    await flush(el);
    expect(shown.amount).toBe(found.stillOwed);
    expect(shownLine(shown)).toBe(t(said));
    expect(cardLabel(shown)).toBe(retries ? t("bill_pay.retry") : charge);
  },
);

/** The part payment that opens in place of the window, for a bill read again as back at its table. */
const contribution = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-pay-dialog");
const contributionLine = (el: TillApp) =>
  contribution(el)?.shadowRoot?.querySelector("wt-form-actions")?.error ?? "";

/** S/101 read as part paid at its table, owing `stillOwed`. */
const partPaid = (stillOwed: string) => ({
  ...found,
  collectionStatus: null,
  state: "part-paid",
  paid: "20.00",
  stillOwed,
});

/** Pay's card ended on another amount, the bill then read again as part paid at its table, owing
 * `stillOwed`; the part payment then cannot read the bill's balance when `unread`. */
async function backAtItsTable(stillOwed: string, { unread = false } = {}) {
  const { el, api, end, getFindBill } = await unsettledCard();
  end("failed", { received: "20.00", outstanding: "32.00" });
  getFindBill.mockImplementation(async () => {
    if (unread) api.getBillBalance = () => Promise.reject(new TypeError("Failed to fetch"));
    return partPaid(stillOwed);
  });

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

  await expect.poll(() => contribution(el)?.amount).toBe(stillOwed);
  expect([pay(el), windowOf(el)]).toEqual([null, null]);
  return el;
}

it("a reduced amount found once Pay's card has ended is said on the part payment that opens when the bill read again is back at its table", async () => {
  const el = await backAtItsTable("32.00");

  await expect.poll(() => contributionLine(el)).toContain(codeMessage("bill.allocation_changed"));
});

it("the part payment that opens when the bill read again is back at its table, owing what Pay showed, says nothing", async () => {
  const el = await backAtItsTable(found.stillOwed);

  await flush(el);
  expect(contributionLine(el)).toBe("");
});

it("the part payment that opens when the bill read again is back at its table, unable to read the bill, says only that", async () => {
  const el = await backAtItsTable("32.00", { unread: true });

  await expect.poll(() => contributionLine(el)).toBe(t("bill_pay.read_failed"));
  await flush(el);
  expect(contributionLine(el)).not.toContain(codeMessage("bill.allocation_changed"));
});

it.each([
  { outcome: "declined", said: "bill_pay.card_declined" },
  { outcome: "network_unavailable", said: "bill_pay.card_unreachable" },
] as const)(
  "a card on Pay over the window answered as $outcome, the bill read again back at its table owing another amount, says both on the part payment that opens",
  async ({ outcome, said }) => {
    const getFindBill = vi.fn().mockResolvedValue(found);
    const { el } = await findBill(
      [() => readerAnswer(outcome, { ...owing, received: "20.00", outstanding: "32.00" })],
      {},
      { getFindBill },
    );
    const shown = await openPay(el);
    getFindBill.mockResolvedValue(partPaid("32.00"));

    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

    await expect.poll(() => contribution(el)?.amount).toBe("32.00");
    expect([pay(el), windowOf(el)]).toEqual([null, null]);
    await expect
      .poll(() => contributionLine(el))
      .toBe(`${t(said)} ${codeMessage("bill.allocation_changed")}`);
  },
);

it("a card the box refuses on Pay over the window, the bill read again back at its table owing another amount, says only that the bill changed on the part payment that opens", async () => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el } = await findBill([refusal("bill.payments_received", 409)], {}, { getFindBill });
  const shown = await openPay(el);
  getFindBill.mockResolvedValue(partPaid("32.00"));

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await expect.poll(() => contribution(el)?.amount).toBe("32.00");
  expect([pay(el), windowOf(el)]).toEqual([null, null]);
  await expect.poll(() => contributionLine(el)).toBe(codeMessage("bill.allocation_changed"));
});

it("a declined card on Pay over the window, the bill read again back at its table owing what Pay showed, says nothing on the part payment that opens", async () => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el } = await findBill(
    [() => readerAnswer("declined", { ...owing, received: "20.00", outstanding: "32.00" })],
    {},
    { getFindBill },
  );
  const shown = await openPay(el);
  getFindBill.mockResolvedValue(partPaid(found.stillOwed));

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await expect.poll(() => contribution(el)?.amount).toBe(found.stillOwed);
  await flush(el);
  expect(contributionLine(el)).toBe("");
});

it("a reader timeout whose resend the reader then declines leaves S/101 reading as unconfirmed no longer, and Pay offers every way again", async () => {
  const { el, posts } = await findBill([
    () => readerAnswer("timeout"),
    () => readerAnswer("declined"),
  ]);
  const shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("declined"));
  expect(posts[1]!.body!.submissionId).toBe(posts[0]!.body!.submissionId);
  await flush(el);
  expect(offered(shown)).toEqual(["on", "on", "on"]);
  expect(shown.shadowRoot!.querySelector("[data-quiet-pay-card]")!.textContent!.trim()).toBe(
    t("bill_pay.retry"),
  );
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  await reopen(el);
  await flush(el);
  expect(windowOf(el)!.error).toBeUndefined();
  expect(redLine(await openPay(el))).toBe("");
});

it("Check again answered as declined, another device having paid part of the bill since, takes nothing until Pay shows what is still owed", async () => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el } = await findBill(
    [
      () => readerAnswer("timeout"),
      () => readerAnswer("declined", { ...owing, received: "20.00", outstanding: "32.00" }),
    ],
    {},
    { getFindBill },
  );
  const shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
  let read!: (row: typeof found) => void;
  getFindBill.mockReturnValue(new Promise((resolve) => (read = resolve)));

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("declined"));
  await flush(el);
  expect(shown.busy).toBe(true);
  read({ ...found, stillOwed: "32.00" });
  await vi.waitFor(() => expect(shown.busy).toBe(false));
  expect(pay(el)).toBe(shown);
  expect(shown.amount).toBe("32.00");
  expect(offered(shown)).toEqual(["on", "on", "on"]);
});

describe.each([
  ["refuses the next Charge as changed", undefined, []],
  [
    "answers Check again as declined",
    owing,
    [
      () => readerAnswer("timeout"),
      () => readerAnswer("declined", { ...owing, received: "20.00", outstanding: "32.00" }),
    ],
  ],
] as [string, BillBalance | undefined, (() => Response)[]][])(
  "another device having paid part of S/101, so that the box %s,",
  (_, boxBalance, answers) => {
    const nowOwing = { ...owing, received: "20.00", outstanding: "32.00" };
    it.each([
      [
        "waits at its table for the rest, opens the bill's payment window for it",
        async () => ({
          ...found,
          collectionStatus: null,
          state: "part-paid",
          paid: "20.00",
          stillOwed: "32.00",
        }),
        true,
      ],
      [
        "cannot be read again, opens nothing",
        async () => {
          throw new TypeError("Failed to fetch");
        },
        false,
      ],
    ])(
      "leaves no Pay or window at the old amount, and where the bill %s",
      async (_bill, row, opens) => {
        const getFindBill = vi.fn().mockResolvedValue(found);
        const { el } = await findBill(
          [...answers],
          {},
          { getFindBill, boxBalance: boxBalance ?? nowOwing },
        );
        const shown = await openPay(el);
        getFindBill.mockImplementation(row);
        for (let sent = 0; sent < Math.max(1, answers.length); sent++) {
          emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
          await flush(el);
          await vi.waitFor(() => expect(shown.busy).toBe(false));
        }

        await vi.waitFor(() => expect(pay(el)).toBeNull());
        await vi.waitFor(() => expect(windowOf(el)).toBeNull());
        await flush(el);
        expect(el.shadowRoot!.querySelector("till-bill-pay-dialog") !== null).toBe(opens);
      },
    );
  },
);

it("the Demo card reader's No answer choice on Pay over the window goes to the box, and Check again resends the same payment with it", async () => {
  const { el, posts } = await findBill(
    [() => readerAnswer("pending"), () => receivedCard("reader")],
    { cardProvider: "simulator", activeReaders: [], defaultReaderId: null },
  );
  const shown = await openPay(el);
  const press = async (button: string) => {
    shown.shadowRoot!.querySelector<HTMLElement>(`[${button}]`)!.click();
    await flush(el);
  };

  await press("data-quiet-pay-card");
  expect(posts).toEqual([]);
  await press("data-demo-reader-attempting");
  await vi.waitFor(() => expect(offered(shown)).toEqual(["on", "greyed", "greyed"]));
  expect(posts[0]!.body).toMatchObject({ entry: "reader", simulationOutcome: "attempting" });
  expect(shown.shadowRoot!.querySelector("[data-quiet-pay-card]")!.textContent!.trim()).toBe(
    t("bill_pay.recheck"),
  );
  expect(shown.shadowRoot!.querySelector("[data-recovery]")).toBeNull();

  await press("data-quiet-pay-card");

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body).toEqual(posts[0]!.body);
});

it("after a reader timeout whose resend the box refuses as already in progress, a declined new Charge gives Pay every way back and S/101 reads as unconfirmed no longer", async () => {
  const { el, posts } = await findBill([
    () => readerAnswer("timeout"),
    () => json({ error: { code: "reader.payment_in_progress" } }, 409),
    () => readerAnswer("declined"),
  ]);
  const shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(posts).toHaveLength(2));
  await flush(el);
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("declined"));
  expect(posts[1]!.body!.submissionId).toBe(posts[0]!.body!.submissionId);
  expect(posts[2]!.body!.submissionId).not.toBe(posts[0]!.body!.submissionId);
  await flush(el);
  expect(offered(shown)).toEqual(["on", "on", "on"]);
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  await reopen(el);
  await flush(el);
  expect(windowOf(el)!.error).toBeUndefined();
});

it.each(["reader.payment_in_progress", "reader.not_held"])(
  "after a reader timeout whose resend the box refuses with %s, closing Pay leaves the window still saying the card reader did not answer",
  async (code) => {
    const { el, posts } = await findBill([
      () => readerAnswer("timeout"),
      () => json({ error: { code } }, 409),
    ]);
    const shown = await openPay(el);
    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
    await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
    await vi.waitFor(() => expect(posts).toHaveLength(2));
    await vi.waitFor(() => expect(shown.busy).toBe(false));
    expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);

    emit(shown, "presented-pay-close");
    await vi.waitFor(() => expect(pay(el)).toBeNull());
    await flush(el);

    expect(redLine(windowOf(el)!)).toBe(t("find_bill.reader_unanswered"));
  },
);

const lostReply = () => {
  throw new TypeError("Failed to fetch");
};

it.each([
  ["got no reply from the box", lostReply, "sale.unconfirmed"],
  ["the reader did not answer", () => readerAnswer("timeout"), "card_timeout"],
] as const)(
  "after a Charge that %s, a resend the box answers as still pending makes Pay and the window say the payment could not be confirmed, Pay adds that a manager can finalise it, and Pay takes only Check again, Cash and Other card machine greyed",
  async (_, first, refused) => {
    const { el, posts } = await findBill([first, () => readerAnswer("pending")]);
    const shown = await openPay(el);
    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
    await vi.waitFor(() => expect(shown.refusal?.code).toBe(refused));
    await vi.waitFor(() => expect(shown.busy).toBe(false));
    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
    await vi.waitFor(() => expect(posts).toHaveLength(2));
    await vi.waitFor(() => expect(shown.busy).toBe(false));
    expect(posts[1]!.body!.submissionId).toBe(posts[0]!.body!.submissionId);
    expect(shown.refusal).toBeNull();
    expect(shownLine(shown)).toBe(
      `${t("deferred_close.payment_unconfirmed")} ${t("bill_pay.recheck_or_manager")}`,
    );
    expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);

    emit(shown, "presented-pay-close");
    await vi.waitFor(() => expect(pay(el)).toBeNull());
    await flush(el);

    expect(redLine(windowOf(el)!)).toBe(t("deferred_close.payment_unconfirmed"));
  },
);

it("a cash payment that got no answer leaves the window saying the box did not answer once Pay is closed", async () => {
  const { el } = await findBill([
    () => {
      throw new TypeError("Failed to fetch");
    },
  ]);
  const shown = await openPay(el);
  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });
  await vi.waitFor(() => expect(shown.confirmation).toBeDefined());
  await vi.waitFor(() => expect(shown.busy).toBe(false));

  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  await flush(el);

  expect(redLine(windowOf(el)!)).toBe(t("sale.unconfirmed"));
});

async function signInAgain(el: TillApp): Promise<void> {
  emit(shell(el), "logout");
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p2",
    displayName: "Luis",
    permissions: ["payment.take"],
  });
  await flush(el);
}

it("cash from Pay whose first send is still out after a sign-out and sign-in is not yet said to have had no answer, and is once it fails", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  let fail!: (error: Error) => void;
  const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
  const { el, posts } = await findBill(
    [() => new Promise<Response>((_, reject) => (fail = reject))],
    {},
    { getDeviceEquipment },
  );
  emit(await openPay(el), "presented-pay", { method: "cash", tendered: "60.00" });
  await vi.waitFor(() => expect(posts).toHaveLength(1));

  await signInAgain(el);
  emit(shell(el), "find-bill");
  await flush(el);
  await reopen(el);
  await flush(el);
  expect(windowOf(el)!.unconfirmed).toBe(true);
  expect(redLine(windowOf(el)!)).toBe("");

  getDeviceEquipment.mockResolvedValue({ roles: [], notices: [diskFullNotice] });
  await pollDiskNotice(el);
  await flush(el);
  expect(el.shadowRoot!.querySelector("wt-stop-screen")).toBeNull();

  fail(new TypeError("Failed to fetch"));
  await vi.waitFor(() => expect(redLine(windowOf(el)!)).toBe(t("sale.unconfirmed")));
});

/** Cash for the whole of S/101, sent from table 4. */
async function payWholeAtTable(el: TillApp, api: TillApi): Promise<void> {
  vi.mocked(api.getTablesState).mockResolvedValue([heldTable({ openingBillId: "wo-52" })]);
  vi.mocked(api.getPartyBills).mockResolvedValue([printedAtTable]);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el), "open-table", { tableId: "t4", seated: true });
  await vi.waitFor(() => expect(tableOrder(el)?.orderId).toBe("wo-52"));
  await flush(el);
  emit(tableOrder(el), "pay-tab", { method: "cash", amount: "52.00" });
}

it("a whole payment from the table whose first send is still out after a sign-out and sign-in is not yet said in Find a bill to have had no answer, and is once it fails", async () => {
  let fail!: (error: Error) => void;
  const collectOrder = vi.fn(() => new Promise<never>((_, reject) => (fail = reject)));
  const { el, api } = await findWaiting([], { collectOrder });
  await closeWindow(el);
  await payWholeAtTable(el, api);
  await vi.waitFor(() => expect(collectOrder).toHaveBeenCalledOnce());

  await signInAgain(el);
  emit(shell(el), "find-bill");
  await flush(el);
  await reopen(el);
  await flush(el);
  expect(windowOf(el)!.unconfirmed).toBe(true);
  expect(redLine(windowOf(el)!)).toBe("");

  fail(new TypeError("Failed to fetch"));
  await vi.waitFor(() => expect(redLine(windowOf(el)!)).toBe(t("sale.unconfirmed")));
});

const otherBill = { ...found, workingOrderId: "wo-53", invoiceNumber: "S/102", saleId: "s-102" };

/** Ana's cash for S/101, sent from Pay over Find a bill's window or from its table, is still out
 * when she signs out and Luis signs in. `goThrough` sends the box's answer that it was taken. */
async function cashOutAsAnotherSignsIn(source: "Find a bill" | "the table") {
  let goThrough!: () => void;
  const listBills = vi.fn().mockResolvedValue(listPage([waiting], 1));
  const collectOrder = vi.fn(
    () =>
      new Promise<ReturnType<typeof invoiceOf>>(
        (done) => (goThrough = () => done(invoiceOf("52.00"))),
      ),
  );
  const { el, api } = await findWaiting([], {
    listBills,
    collectOrder,
    getFindBill: vi.fn(async (id: string) => (id === "wo-53" ? otherBill : waiting)),
  });
  if (source === "Find a bill")
    emit(await openPay(el), "presented-pay", { method: "cash", tendered: "60.00" });
  else {
    await closeWindow(el);
    await payWholeAtTable(el, api);
  }
  await vi.waitFor(() => expect(collectOrder).toHaveBeenCalledOnce());
  await signInAgain(el);
  return { el, api, listBills, goThrough: () => goThrough() };
}

it.each([
  ["Find a bill", "its window"],
  ["Find a bill", "Pay over its window"],
  ["the table", "its window"],
  ["the table", "Pay over its window"],
] as const)(
  "cash for S/101 from %s that goes through once another person has %s open closes it, shows no Paid and reads the page's lists again, and one Back then leaves the page",
  async (source, shown) => {
    const { el, listBills, goThrough } = await cashOutAsAnotherSignsIn(source);
    emit(shell(el), "find-bill");
    await flush(el);
    await reopen(el);
    if (shown === "Pay over its window") expect((await openPay(el)).confirmation).toBeDefined();
    await vi.waitFor(() => expect(openBills(el)).toEqual(["wo-52"]));
    listBills.mockResolvedValue(listPage([], 0));

    goThrough();

    await vi.waitFor(() => expect(windowOf(el)).toBeNull());
    expect(pay(el)).toBeNull();
    await vi.waitFor(() => expect(openBills(el)).toEqual([]));
    expect(ticket(el)).toBeNull();

    history.back();
    await vi.waitFor(() => expect(pageOf(el)).toBeNull());
  },
);

it("cash for S/101 that goes through once another person has Pay open over S/102's window leaves both open and reads the page's lists again", async () => {
  const { el, listBills, goThrough } = await cashOutAsAnotherSignsIn("Find a bill");
  const shown = await payFound(el, otherBill);
  await vi.waitFor(() => expect(openBills(el)).toEqual(["wo-52"]));
  listBills.mockResolvedValue(listPage([otherBill], 1));

  goThrough();

  await vi.waitFor(() => expect(openBills(el)).toEqual(["wo-53"]));
  await flush(el);
  expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-53");
  expect(pay(el)).toBe(shown);
  expect(ticket(el)).toBeNull();
});

it("cash for S/101 from Find a bill that goes through once another person has Pay open at another table leaves that Pay open", async () => {
  const { el, api, goThrough } = await cashOutAsAnotherSignsIn("Find a bill");
  const party = { id: "v5", openingBillId: "wo-60", tableIds: ["t5"] };
  vi.mocked(api.getTablesState).mockResolvedValue([{ ...heldTable(party), id: "t5", label: "5" }]);
  vi.mocked(api.getPartyBills).mockResolvedValue([
    { ...printedAtTable, workingOrderId: "wo-60", partyId: "v5", invoiceNumber: "S/110" },
  ]);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el), "open-table", { tableId: "t5", seated: true });
  await vi.waitFor(() => expect(tableOrder(el)?.orderId).toBe("wo-60"));
  await flush(el);
  emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-60" });
  await vi.waitFor(() => expect(pay(el)).not.toBeNull());
  const shown = pay(el)!;
  await vi.waitFor(() => expect(shown.busy).toBe(true));

  goThrough();

  await vi.waitFor(() => expect(shown.busy).toBe(false));
  await flush(el);
  expect(pay(el)).toBe(shown);
});

it("Defer payment and Reopen bill are greyed once the reader does not answer, and usable again once it declines", async () => {
  const left = {
    ...found,
    partyClosed: true as const,
    close: {
      revision: 8,
      total: "52.00",
      invoiceType: "F2" as const,
      recipient: null,
      receiptLanguage: "en",
    },
  };
  const { el } = await findBill(
    [() => readerAnswer("timeout"), () => readerAnswer("declined")],
    {
      capabilities: [...readerTill.capabilities, "take-orders", "close-deferred"],
    },
    { getFindBill: vi.fn().mockResolvedValue(left) },
  );
  const greyed = () =>
    ["[data-close-deferred]", "[data-reopen-bill]"].map(
      (tile) =>
        windowOf(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(tile)!
          .disabled,
    );
  const chargeAndClosePay = async (refused: string) => {
    const shown = await openPay(el);
    emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
    await vi.waitFor(() => expect(shown.refusal?.code).toBe(refused));
    emit(shown, "presented-pay-close");
    await vi.waitFor(() => expect(pay(el)).toBeNull());
    await flush(el);
  };
  expect(greyed()).toEqual([false, false]);

  await chargeAndClosePay("card_timeout");
  expect(greyed()).toEqual([true, true]);

  await chargeAndClosePay("declined");
  expect(greyed()).toEqual([false, false]);
  expect(redLine(windowOf(el)!)).toBe("");
});

it("a full disk's stop screen waits while the window says the card reader did not answer, and covers the till once the window closes", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
  const { el } = await findBill([() => readerAnswer("timeout")], {}, { getDeviceEquipment });
  const stop = () => el.shadowRoot!.querySelector("wt-stop-screen");
  const shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());

  getDeviceEquipment.mockResolvedValue({ roles: [], notices: [diskFullNotice] });
  await pollDiskNotice(el);
  await flush(el);
  expect(redLine(windowOf(el)!)).toBe(t("find_bill.reader_unanswered"));
  expect(stop()).toBeNull();

  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(stop()).not.toBeNull());
});

it("a Charge that failed to reach the box before any payment was sent leaves Pay offering every way and the window saying nothing of an unconfirmed sale", async () => {
  const { el, posts } = await findBill([]);
  const shown = await openPay(el);
  const failing = vi.spyOn(TillApi.prototype, "getBillBalance");
  failing.mockRejectedValueOnce(new TypeError("Failed to fetch"));

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(failing).toHaveBeenCalled());
  await flush(el);
  failing.mockRestore();
  expect(posts).toHaveLength(0);
  expect(offered(shown)).toEqual(["on", "on", "on"]);
  expect(windowOf(el)!.error).toBeUndefined();
});

/** S/101 as Find a bill and table 4 read it: a printed bill still at the table, waiting for
 * payment. */
const waiting = { ...found, partyId: "v1", collectionStatus: "waiting_for_payment" as const };
const printedAtTable = billOf({
  workingOrderId: "wo-52",
  status: "placed",
  invoiceNumber: "S/101",
  receiptAvailable: true,
  total: "52.00",
  outstanding: "52.00",
});
/** The box's answer to a reader card sent from the table's Pay window: no answer from the reader. */
const windowReaderTimeout = {
  ...takenOf(
    {
      method: "card",
      entry: "reader",
      applied: "52.00",
      tendered: null,
      change: null,
      state: "pending",
    },
    { workingOrderId: "wo-52", total: "52.00", reserved: "52.00", outstanding: "0.00" },
  ),
  outcome: "timeout",
};

/** S/101, still at table 4, opened in Find a bill's window. */
function findWaiting(
  answers: (() => Promise<Response> | Response)[],
  apiOver: Record<string, unknown>,
) {
  const drafts = draftServer();
  drafts.bills.add("wo-52");
  return findBill(
    answers,
    {},
    {
      getFindBill: vi.fn().mockResolvedValue(waiting),
      listBills: vi.fn().mockResolvedValue(listPage([waiting])),
      getBillBalance: vi.fn().mockResolvedValue(owing),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue(equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" }))),
      listDrafts: drafts.listDrafts,
      saveDraft: drafts.saveDraft,
      submitDraft: drafts.submitDraft,
      ...apiOver,
    },
  );
}

async function closeWindow(el: TillApp): Promise<void> {
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
}

/** S/101 found in Find a bill and charged on the reader from Pay over its window, which the
 * reader did not answer; Pay and the window are then closed. */
async function payTimedOut(
  apiOver: Record<string, unknown>,
  later: (() => Promise<Response> | Response)[] = [],
) {
  const opened = await findWaiting([() => readerAnswer("timeout"), ...later], apiOver);
  const { el } = opened;
  const shown = await openPay(el);
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
  await flush(el);
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  await closeWindow(el);
  return opened;
}

/** Opens table 4, holding S/101, from the floor. */
async function openTableFour(el: TillApp, api: TillApi, bill = printedAtTable): Promise<void> {
  vi.mocked(api.getTablesState).mockResolvedValue([heldTable({ openingBillId: "wo-52" })]);
  vi.mocked(api.getPartyBills).mockResolvedValue([bill]);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el), "open-table", { tableId: "t4", seated: true });
  await flush(el);
  await vi.waitFor(() => expect(tableOrder(el)?.orderId).toBe("wo-52"));
}

/** Opens table 4 and, from its Pay, the bill-payment window on S/101, for `way`. */
async function payAtTable(
  el: TillApp,
  api: TillApi,
  way: "whole" | "items" = "whole",
  bill = printedAtTable,
): Promise<void> {
  await openTableFour(el, api, bill);
  tableOrder(el).openPay(way);
  await flush(el);
  await skipGuestBill(el);
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
}

it("a reader card for S/101 sent from Find a bill and left unanswered is resent unchanged by Check again on the table's Pay", async () => {
  const { el, api, posts } = await findWaiting(
    [() => Promise.reject(new TypeError("Failed to fetch")), () => receivedCard("reader")],
    {},
  );
  const found = await openPay(el);
  emit(found, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(found.refusal?.code).toBe("sale.unconfirmed"));
  emit(found, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  await closeWindow(el);

  await openTableFour(el, api);
  emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-52" });
  await vi.waitFor(() => expect(pay(el)).not.toBeNull());
  await flush(el);
  const charge = pay(el)!.shadowRoot!.querySelector<HTMLElement>("[data-quiet-pay-card]")!;
  expect(charge.textContent?.trim()).toBe("Check again");
  charge.click();

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body).toEqual(posts[0]!.body);
});

/** Opens Find a bill's window on `row`, then Pay over it. */
async function openFound(el: TillApp, row: Omit<typeof found, "close">) {
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await vi.waitFor(() => expect(windowOf(el)?.bill?.workingOrderId).toBe(row.workingOrderId));
}

async function payFound(el: TillApp, row: typeof found) {
  await openFound(el, row);
  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: row.workingOrderId });
  await vi.waitFor(() => expect(pay(el)).not.toBeNull());
  await flush(el);
  return pay(el)!;
}

it.each([
  ["the reader", () => vi.fn().mockResolvedValue(windowReaderTimeout)],
  ["the box", () => vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))],
])(
  "after Pay's reader timeout on S/101, a reader card from the table's Pay window that %s did not answer leaves Pay over Find a bill taking only Check again",
  async (_, sending) => {
    const takeBillPayment = sending();
    const { el, api } = await payTimedOut({
      previewBillPayment: vi.fn().mockResolvedValue({
        kind: "allocated",
        applied: "52.00",
        tip: "0.00",
        charged: "52.00",
        change: null,
      }),
      takeBillPayment,
    });

    await payAtTable(el, api);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalled());
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false), { timeout: 5_000 });
    await flush(el, 6);
    await closeBillPay(el);

    expect(offered(await payFound(el, waiting))).toEqual(["on", "greyed", "greyed"]);
  },
);

it.each([
  [
    "no reply from the box",
    "pending",
    [new TypeError("Failed to fetch")],
    1,
    "deferred_close.payment_unconfirmed",
  ],
  ["no reply from the box", "declined", [new TypeError("Failed to fetch")], 1, undefined],
  [
    "a full disk, then no answer from the reader",
    "pending",
    [{ code: "storage.disk_full", status: 507 }, windowReaderTimeout],
    3,
    "deferred_close.payment_unconfirmed",
  ],
] as const)(
  "a card from the table's Pay window that got %s and is %s when sent again makes S/101 say only what the box last said of the card, and nothing once it is answered",
  async (_, outcome, earlier, presses, said) => {
    const payment = {
      ...windowReaderTimeout.payment,
      state: outcome === "pending" ? "pending" : "failed",
    };
    const answers: unknown[] = [...earlier, { ...windowReaderTimeout, outcome, payment }];
    const takeBillPayment = vi.fn<
      (billId: string, request: { submissionId: string }) => Promise<unknown>
    >(async () => {
      const next = answers.shift();
      if (next === undefined) throw new Error("unexpected payment");
      if (next === earlier[0]) throw next;
      return next;
    });
    const { el, api } = await findWaiting([], {
      previewBillPayment: vi.fn().mockResolvedValue({
        kind: "allocated",
        applied: "52.00",
        tip: "0.00",
        charged: "52.00",
        change: null,
      }),
      takeBillPayment,
    });
    await closeWindow(el);
    await payAtTable(el, api);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    for (let pressed = 1; pressed < presses; pressed++) {
      await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
      await press(el, "[data-pay-confirm]");
    }
    await vi.waitFor(() => expect(answers).toEqual([]), { timeout: 5_000 });
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    await flush(el, 6);
    const ids = takeBillPayment.mock.calls.map(([, request]) => request.submissionId);
    expect(new Set(ids).size).toBe(1);
    await closeBillPay(el);
    emit(shell(el), "find-bill");
    await flush(el);
    await reopen(el);
    await flush(el);

    expect(redLine(windowOf(el)!)).toBe(said === undefined ? "" : t(said));
  },
);

it("after Pay's reader timeout on S/101 and a card from the table's Pay window the reader did not answer, a declined resend of Pay's card gives back Defer payment and Reopen bill but leaves Cash and Other card machine greyed, while S/101 still says the card reader did not answer", async () => {
  const takeBillPayment = vi.fn().mockResolvedValue(windowReaderTimeout);
  const { el, api, posts } = await payTimedOut(
    {
      previewBillPayment: vi.fn().mockResolvedValue({
        kind: "allocated",
        applied: "52.00",
        tip: "0.00",
        charged: "52.00",
        change: null,
      }),
      takeBillPayment,
    },
    [() => readerAnswer("declined")],
  );
  await payAtTable(el, api);
  await choosePayMethod(el, "card");
  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalled());
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false), { timeout: 5_000 });
  await flush(el, 6);
  await closeBillPay(el);
  const shown = await payFound(el, waiting);
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  expect(windowOf(el)!.cardUnanswered).toBe(true);
  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("declined"));
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body!.submissionId).toBe(posts[0]!.body!.submissionId);
  await flush(el);
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: waiting });
  await vi.waitFor(() => expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52"));
  await flush(el);
  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");
  expect(windowOf(el)!.cardUnanswered).toBe(false);
});

it("a card from the table's Pay window that the reader leaves unanswered after that Pay window closed shows in S/101 already open in Find a bill", async () => {
  let answer!: (value: unknown) => void;
  const takeBillPayment = vi.fn(() => new Promise((done) => (answer = done)));
  const { el, api } = await findWaiting([], {
    previewBillPayment: vi.fn().mockResolvedValue({
      kind: "allocated",
      applied: "52.00",
      tip: "0.00",
      charged: "52.00",
      change: null,
    }),
    takeBillPayment,
  });
  await closeWindow(el);
  await payAtTable(el, api);
  await choosePayMethod(el, "card");
  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalled());
  await closeBillPay(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: waiting });
  await vi.waitFor(() => expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52"));
  await flush(el, 6);
  expect(redLine(windowOf(el)!)).toBe("");

  answer(windowReaderTimeout);

  await vi.waitFor(() => expect(redLine(windowOf(el)!)).toBe(t("find_bill.reader_unanswered")));
});

/** S/101 once the box has printed it again, as S/102, without the dishes paid for on their own. */
const reopened = {
  ...waiting,
  workingOrderId: "wo-53",
  invoiceNumber: "S/102",
  saleId: "s-102",
  edit: { ...waiting.edit, billId: "wo-53" },
};
/** The box's answer for those dishes, paid on a bill of their own. */
const paidApart = takenOf(
  { method: "card", entry: "reader", applied: "12.00", tendered: null, change: null },
  { workingOrderId: "wo-9", status: "settled", total: "12.00", received: "12.00" },
);

describe("after Pay's reader timeout on S/101, Pay for items from the table's Pay window that reopens S/101 as another bill", () => {
  /** A dish paid for from that window, which is `closed` or not when the box answers `payment`. The
   * reopened bill lists Pay's card as received when `firstEnded`. */
  async function payDishApart(payment: BillPaymentResult, closed = false, firstEnded = false) {
    let answer!: () => void;
    let firstCard: BillPaymentView[] = [];
    const payForItems = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = () =>
            resolve({
              billId: "wo-9",
              payment,
              sourceBalance: {
                ...owing,
                workingOrderId: "wo-53",
                status: "open",
                total: "40.00",
                payments: firstCard,
              },
            });
        }),
    );
    const opened = await payTimedOut({
      getTill: vi.fn().mockResolvedValue({ ...readerTill, tipsEnabled: false }),
      previewItemPayment: vi
        .fn()
        .mockResolvedValue({ total: "12.00", applied: "12.00", tip: "0.00", change: null }),
      payForItems,
    });
    const { el, api, posts } = opened;
    const submissionId = payments(posts)[0]!.body!.submissionId as string;
    if (firstEnded)
      firstCard = [cardPaymentOf({ submissionId, applied: "20.00", state: "received" })];
    await payAtTable(el, api, "items");
    await pressPayDish(el, 4);
    await reviewItems(el);
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(payForItems).toHaveBeenCalledOnce());
    if (closed) await closeBillPay(el);
    answer();
    await flush(el, 6);
    if (dialog(el) !== null) await closeBillPay(el);
    return opened;
  }

  it.each([
    ["open", false],
    ["closed before the box answered", true],
  ])(
    "leaves Pay over Find a bill taking only Check again on that bill, the table's window %s",
    async (_, closed) => {
      const { el, api } = await payDishApart(paidApart, closed);
      vi.mocked(api.getFindBill).mockResolvedValue(reopened);

      expect(offered(await payFound(el, reopened))).toEqual(["on", "greyed", "greyed"]);
    },
  );

  it("leaves Pay over Find a bill offering every way on that bill when the answer lists the timed-out card there as received", async () => {
    const { el, api } = await payDishApart(paidApart, true, true);
    // Nothing read from here on can end the card.
    vi.mocked(api.getBillBalance).mockRejectedValue(new TypeError("Failed to fetch"));
    vi.mocked(api.getFindBill).mockResolvedValue(reopened);

    expect(offered(await payFound(el, reopened))).toEqual(["on", "on", "on"]);
  });

  it("leaves the dishes' own bill offering every way when their card is declined and they stay there", async () => {
    const { el, api } = await payDishApart({
      ...takenOf(
        { method: "card", entry: "reader", applied: "12.00", change: null, state: "failed" },
        { workingOrderId: "wo-9", status: "open", total: "12.00", outstanding: "12.00" },
      ),
      outcome: "declined",
    });
    vi.mocked(api.getFindBill).mockResolvedValue(reopened);
    const shown = await payFound(el, reopened);
    expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
    emit(shown, "presented-pay-close");
    await vi.waitFor(() => expect(pay(el)).toBeNull());
    await closeWindow(el);

    const own = { ...reopened, workingOrderId: "wo-9", edit: { ...waiting.edit, billId: "wo-9" } };
    vi.mocked(api.getFindBill).mockResolvedValue(own);
    expect(offered(await payFound(el, own))).toEqual(["on", "on", "on"]);
  });
});

it.each([
  [
    "listed there as pending: no warning, and Pay offers every way",
    true,
    undefined,
    ["on", "on", "on"],
  ],
  [
    "never listed: a warning, and Pay offers only Charge",
    false,
    "sale.unconfirmed",
    ["on", "greyed", "greyed"],
  ],
] as const)(
  "Find a bill on S/102, which the box reopened S/101 as for dishes paid on their own, after a reader card from the table's Pay window on S/101 that got no answer and that the box %s",
  async (_, listed, warning, ways) => {
    const takeBillPayment = vi.fn(async (_id: string, { submissionId }: BillPaymentRequest) => {
      if (!listed && takeBillPayment.mock.calls.length > 1)
        throw Object.assign(new Error("reader.not_held"), { code: "reader.not_held", status: 409 });
      if (!listed) throw new TypeError("Failed to fetch");
      const payment = cardPaymentOf({ submissionId, applied: "20.00", state: "pending" });
      const balance = { ...owing, reserved: "20.00", outstanding: "32.00", payments: [payment] };
      return { outcome: "timeout", payment, balance };
    });
    const reopenedOwing = { ...owing, workingOrderId: "wo-53", total: "40.00", payments: [] };
    const payForItems = vi.fn().mockResolvedValue({
      billId: "wo-9",
      payment: paidApart,
      sourceBalance: reopenedOwing,
    });
    const { el, api } = await findWaiting([], {
      getTill: vi.fn().mockResolvedValue({ ...readerTill, tipsEnabled: false }),
      previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
      takeBillPayment,
      previewItemPayment: vi
        .fn()
        .mockResolvedValue({ total: "12.00", applied: "12.00", tip: "0.00", change: null }),
      payForItems,
    });
    await closeWindow(el);
    await payAtTable(el, api);
    await choosePayMethod(el, "card");
    // No read of S/101 tells the till that the card has ended.
    vi.mocked(api.getBillBalance).mockRejectedValue(new TypeError("Failed to fetch"));
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalled());
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false), { timeout: 8_000 });
    await flush(el, 6);
    expect(dialog(el)!.readerUnanswered).toBe(!listed);

    await choosePayWay(el, "items");
    await pressPayDish(el, 4);
    await reviewItems(el);
    await takeBillPaymentFromDialog(el);
    if (listed) await press(el, "[data-pay-card-ask-take]");
    await vi.waitFor(() => expect(payForItems).toHaveBeenCalledOnce());
    await flush(el, 6);
    if (dialog(el) !== null) await closeBillPay(el);

    vi.mocked(api.getBillBalance).mockResolvedValue(reopenedOwing);
    vi.mocked(api.getFindBill).mockResolvedValue(reopened);
    const shown = await payFound(el, reopened);
    expect(windowOf(el)!.error).toBe(warning);
    expect(offered(shown)).toEqual(ways);
  },
);

it("a reader payment the box takes for less than the bill owes offers its payment slip in the window when a slip printer is free", async () => {
  const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
  const { el } = await findBill(
    [
      () =>
        json({
          outcome: "received",
          payment: cardPaymentOf({ id: "part", applied: "20.00", entry: "reader" }),
          balance: { ...owing, received: "20.00", outstanding: "32.00" },
        }),
    ],
    {},
    {
      printPaymentSlip,
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])],
      }),
    },
  );
  const shown = await openPay(el);

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });

  await vi.waitFor(() => expect(pay(el)).toBeNull());
  const slip = await vi.waitFor(() => {
    const button = windowOf(el)!.shadowRoot!.querySelector<HTMLElement>(
      "[data-print-payment-slip]",
    );
    expect(button).not.toBeNull();
    return button!;
  });
  slip.click();
  await vi.waitFor(() => expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-52", "part"));
});

/** At 390×844, a part card payment, then a second one the reader leaves unanswered, so the window
 * shows `find_bill.reader_unanswered` with its payment slip offered. */
async function unansweredAfterPart(
  printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" }),
) {
  await pageAt(390, 844);
  onTestFinished(resetPage);
  const { el } = await findBill(
    [
      () =>
        json({
          outcome: "received",
          payment: cardPaymentOf({ id: "part", applied: "20.00", entry: "reader" }),
          balance: { ...owing, received: "20.00", outstanding: "32.00" },
        }),
      () => readerAnswer("timeout"),
    ],
    {},
    {
      smallScreen: true,
      printPaymentSlip,
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])],
      }),
    },
  );
  const first = await openPay(el);
  emit(first, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  const root = () => windowOf(el)!.shadowRoot!;
  await vi.waitFor(() => expect(root().querySelector("[data-print-payment-slip]")).not.toBeNull());
  const again = await openPay(el);
  emit(again, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(again.refusal?.code).toBe("card_timeout"));
  emit(again, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  await vi.waitFor(() => expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered"));
  return { el, root };
}

/** The red line in the foot of Find a bill's window, once drawn. */
async function windowRedLine(el: TillApp): Promise<Element> {
  const actions = () => windowOf(el)!.shadowRoot!.querySelector<WtFormActions>("wt-form-actions")!;
  await expect.poll(() => formMessageOf(actions())).not.toBeNull();
  return (await formMessageOf(actions()))!;
}

it("at 390×844 a second reader payment left unanswered after a part payment draws its refusal as the red line below the bill's lines and its payment slip", async () => {
  const { el, root } = await unansweredAfterPart();

  const line = await windowRedLine(el);
  expect(line.textContent!.trim()).toBe(t("find_bill.reader_unanswered"));
  const top = line.getBoundingClientRect().top;
  for (const shown of [".summary", "[data-print-payment-slip]"])
    expect(
      top - root().querySelector(shown)!.getBoundingClientRect().bottom,
      shown,
    ).toBeGreaterThanOrEqual(15.5);
});

it("printing the payment slip keeps the line saying the reader never answered, while that card's outcome is unknown", async () => {
  const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
  const { el, root } = await unansweredAfterPart(printPaymentSlip);
  expect(root().querySelector(".actions")).toBeNull();
  await windowRedLine(el);

  await userEvent.click(root().querySelector<HTMLElement>("[data-print-payment-slip]")!);
  await vi.waitFor(() => expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-52", "part"));
  for (let at = 0; at < 10; at += 1) await new Promise(requestAnimationFrame);

  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");
  expect((await windowRedLine(el)).textContent!.trim()).toBe(t("find_bill.reader_unanswered"));
});

it("Cash refused for unsent dishes on a bill named Lucy says so on Pay by that name", async () => {
  const { el } = await findBill(
    [
      refusal("bill.unsent_dishes", 409, {
        billId: "wo-52",
        owners: [{ personId: "ana", name: "Ana", quantity: "2.000" }],
      }),
    ],
    {},
    { getFindBill: vi.fn().mockResolvedValue({ ...found, label: "Lucy" }) },
  );
  const shown = await openPay(el);

  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });

  await vi.waitFor(() =>
    expect(shown.refusal?.text).toBe("Lucy. This bill cannot be paid while it has unsent dishes."),
  );
  expect(pay(el)).toBe(shown);
  expect(ticket(el)).toBeNull();
});

it("Other card machine taken remembers that machine for the next Other card machine", async () => {
  const key = `waitron.otherCardMachine.${till.nif}`;
  localStorage.setItem(key, "m-1");
  onTestFinished(() => localStorage.removeItem(key));
  const { el } = await findBill([() => receivedCard("manual")]);
  const shown = await openPay(el);

  emit(shown, "presented-pay", { method: "manual", otherCardMachineId: "m-2", externalRef: "7" });

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(localStorage.getItem(key)).toBe("m-2");
});

it("Pay names a bill with no invoice and no name by its order number", async () => {
  const { el } = await findBill(
    [],
    {},
    {
      getFindBill: vi.fn().mockResolvedValue({ ...found, invoiceNumber: null, orderNumber: 77 }),
    },
  );

  const shown = await openPay(el);

  expect(shown.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe("77");
});

it.each([
  ["Charge on the reader", { method: "card", readerId: "r-1" }],
  ["Cash", { method: "cash", tendered: "60.00" }],
])(
  "%s on a bill read without its edit state is refused as out of date and sends nothing",
  async (_way, detail) => {
    const { el, posts } = await findBill(
      [],
      {},
      { getFindBill: vi.fn().mockResolvedValue({ ...found, edit: null }) },
    );
    const shown = await openPay(el);

    emit(shown, "presented-pay", detail);

    await vi.waitFor(() => expect(shown.refusal?.code).toBe("draft.out_of_date"));
    expect(posts).toEqual([]);
    expect(pay(el)).toBe(shown);
  },
);

it("Confirm payment with no payment left unanswered sends nothing", async () => {
  const { el, posts } = await findBill([]);
  const shown = await openPay(el);

  emit(shown, "presented-pay-resend");
  await flush(el);

  expect(posts).toEqual([]);
  expect(pay(el)).toBe(shown);
});

/** S/101 once it owes nothing, as the box reads it. */
const owingNothing: BillBalance = { ...owing, total: "0.00", outstanding: "0.00" };
const receivedNothing = () =>
  json({
    outcome: "received",
    payment: paymentOf({ applied: "0.00", tendered: "0.00", change: "0.00" }),
    balance: { ...owingNothing, status: "settled" },
    invoice: invoiceOf("0.00"),
  });
const zeroCash = {
  workingOrderId: "wo-52",
  tender: { method: "cash", amount: "0.00" },
  invoiced: true,
};

it("a bill owing nothing is taken from the window itself as cash, and Paid shows", async () => {
  const { el, posts } = await findBill(
    [receivedNothing],
    {},
    {
      getFindBill: vi.fn().mockResolvedValue({ ...found, stillOwed: "0.00" }),
      boxBalance: owingNothing,
    },
  );

  emit(windowOf(el)!, "find-bill-pay", zeroCash);

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(1);
  expect(posts[0]!.body).toMatchObject({ method: "cash", tendered: "0.00", amount: "0.00" });
  expect(windowOf(el)).toBeNull();
  expect(pay(el)).toBeNull();
});

it("while a bill owing nothing is being taken from the window, the window does not yet say the box did not answer", async () => {
  let fail!: (error: Error) => void;
  const { el, posts } = await findBill(
    [() => new Promise<Response>((_, reject) => (fail = reject))],
    {},
    {
      getFindBill: vi.fn().mockResolvedValue({ ...found, stillOwed: "0.00" }),
      boxBalance: owingNothing,
    },
  );

  emit(windowOf(el)!, "find-bill-pay", zeroCash);
  await vi.waitFor(() => expect(posts).toHaveLength(1));
  el.requestUpdate(); // as any change elsewhere on the till, such as a notice, redraws it
  await flush(el);
  expect(windowOf(el)!.busy).toBe(true);
  expect(redLine(windowOf(el)!)).toBe("");

  fail(new TypeError("Failed to fetch"));
  await vi.waitFor(() => expect(redLine(windowOf(el)!)).toBe(t("sale.unconfirmed")));
});

it("a bill owing nothing refused for a full disk says so in the window", async () => {
  const { el } = await findBill(
    [refusal("storage.disk_full", 507)],
    {},
    {
      getFindBill: vi.fn().mockResolvedValue({ ...found, stillOwed: "0.00" }),
      boxBalance: owingNothing,
    },
  );

  emit(windowOf(el)!, "find-bill-pay", zeroCash);

  await vi.waitFor(() => expect(windowOf(el)!.error).toBe("sale.disk_full"));
  expect(ticket(el)).toBeNull();
  expect(windowOf(el)!.busy).toBe(false);
});

it("a bill owing nothing refused as a copy nobody has answered asks whether the table paid, over the window", async () => {
  const { el } = await findBill(
    [refusal("copied_bill.unanswered", 409, { workingOrderId: "wo-52" })],
    {},
    {
      getFindBill: vi.fn().mockResolvedValue({ ...found, stillOwed: "0.00" }),
      boxBalance: owingNothing,
      retrieveWorkingOrder: copiedOrder,
    },
  );

  emit(windowOf(el)!, "find-bill-pay", zeroCash);

  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull(),
  );
  expect(ticket(el)).toBeNull();
});

it("Cash pressed as the till's box connection is replaced sends nothing", async () => {
  const { el, posts } = await findBill([receivedCash]);
  const shown = await openPay(el);

  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });
  el.api = { ...el.api } as TillApi;
  await flush(el, 6);

  expect(posts).toEqual([]);
  expect(ticket(el)).toBeNull();
});

const salesPage = (rows: ReturnType<typeof transactionRow>[]) => ({
  ...listPage(rows, rows.length),
  dates: resolvedDates,
});
const earlierSale = transactionRow({ transactionId: "sale:s-90", saleId: "s-90" });
const paidSale = transactionRow({ transactionId: "sale:s-101", saleId: "s-101", amount: "52.00" });
const pageOf = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-find-bill-screen")?.shadowRoot ?? null;
const openBills = (el: TillApp) =>
  [...pageOf(el)!.querySelectorAll<HTMLElement>("[data-bill]")].map((row) => row.dataset.bill);
const salesShown = (el: TillApp) =>
  [...pageOf(el)!.querySelectorAll<HTMLElement>("[data-transaction]")].map(
    (row) => row.dataset.transaction,
  );

/** S/101's window over the page, which lists S/101 as still open and one earlier sale. */
async function findBillOnPage(
  answers: (() => Promise<Response> | Response)[],
  over: Parameters<typeof findBill>[2] = {},
) {
  const listBills = vi.fn().mockResolvedValue(listPage([found], 1));
  const listTransactions = vi.fn().mockResolvedValue(salesPage([earlierSale]));
  const opened = await findBill(answers, {}, { listBills, listTransactions, ...over });
  await vi.waitFor(() => expect(openBills(opened.el)).toEqual(["wo-52"]));
  await vi.waitFor(() => expect(salesShown(opened.el)).toEqual(["sale:s-90"]));
  expect([listBills, listTransactions].map((read) => read.mock.calls.length)).toEqual([1, 1]);
  return { ...opened, listBills, listTransactions };
}
const payWith = (detail: Record<string, unknown>) => async (el: TillApp) =>
  emit(await openPay(el), "presented-pay", detail);

it.each([
  ["cash", "New sale", receivedCash, payWith({ method: "cash", tendered: "60.00" }), {}],
  [
    "another card machine",
    "Back",
    () => receivedCard("manual"),
    payWith({ method: "manual", otherCardMachineId: "m-1", externalRef: "op-7" }),
    {},
  ],
  [
    "the reader",
    "New sale",
    () => receivedCard("reader"),
    payWith({ method: "card", readerId: "r-1" }),
    {},
  ],
  [
    "nothing, from the window itself",
    "Back",
    receivedNothing,
    async (el: TillApp) => emit(windowOf(el)!, "find-bill-pay", zeroCash),
    {
      getFindBill: vi.fn().mockResolvedValue({ ...found, stillOwed: "0.00" }),
      boxBalance: owingNothing,
    },
  ],
] as const)(
  "once S/101 is paid with %s, the page reads its lists again while Paid is on show, and not again as %s closes Paid",
  async (_way, leave, answer, take, over) => {
    const { el, listBills, listTransactions } = await findBillOnPage([answer], over);
    listBills.mockResolvedValue(listPage([], 0));
    listTransactions.mockResolvedValue(salesPage([paidSale, earlierSale]));

    await take(el);

    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    await vi.waitFor(() => expect(openBills(el)).toEqual([]));
    await vi.waitFor(() => expect(salesShown(el)).toEqual(["sale:s-101", "sale:s-90"]));
    expect(ticket(el)).not.toBeNull();

    const paid = ticket(el)!.shadowRoot!.querySelector("till-paid-screen")!.shadowRoot!;
    if (leave === "New sale") paid.querySelector<HTMLElement>("[data-pay-next]")!.click();
    else emit(paid.querySelector("wt-top-bar")!, "wt-back");
    await vi.waitFor(() => expect(ticket(el)).toBeNull());
    await flush(el, 6);
    expect(pageOf(el)).toBeNull();
    expect([listBills, listTransactions].map((read) => read.mock.calls.length)).toEqual([2, 2]);
  },
);

it("a list read that fails after S/101 is paid leaves Paid as it was", async () => {
  const { el, listBills, listTransactions } = await findBillOnPage([receivedCash]);
  listBills.mockRejectedValue(new TypeError("Failed to fetch"));
  listTransactions.mockRejectedValue(new TypeError("Failed to fetch"));

  await payWith({ method: "cash", tendered: "60.00" })(el);

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  const paid = ticket(el)!;
  await vi.waitFor(() => expect(pageOf(el)!.querySelector("[data-owed-error]")).not.toBeNull());
  await vi.waitFor(() => expect(pageOf(el)!.querySelector("[data-list-error]")).not.toBeNull());
  expect(ticket(el)).toBe(paid);
  expect(paid.shadowRoot!.activeElement).not.toBeNull();
  expect(openBills(el)).toEqual([]);
});

it("a reader payment for less than S/101 owes makes the page read its lists again, with what is owed now", async () => {
  const { el, listBills, listTransactions } = await findBillOnPage([
    () =>
      json({
        outcome: "received",
        payment: cardPaymentOf({ applied: "20.00", entry: "reader" }),
        balance: { ...owing, received: "20.00", outstanding: "32.00" },
      }),
  ]);
  const strip = () => pageOf(el)!.querySelector("[data-strip-detail]")!.textContent;
  listBills.mockResolvedValue(listPage([{ ...found, paid: "20.00", stillOwed: "32.00" }], 1));

  await payWith({ method: "card", readerId: "r-1" })(el);

  await vi.waitFor(() => expect(pay(el)).toBeNull());
  await vi.waitFor(() => expect(strip()).toContain(money("32.00")));
  expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52");
  expect([listBills, listTransactions].map((read) => read.mock.calls.length)).toEqual([2, 2]);
});

/** The native dialog a till element draws itself in. */
const boxOf = (shown: Element) =>
  shown
    .shadowRoot!.querySelector("wt-dialog")!
    .shadowRoot!.querySelector("dialog")!
    .getBoundingClientRect();
const edges = (shown: Element) => {
  const { left, right } = boxOf(shown);
  return [left, right];
};

it("at 1280 px every step of Pay over the window, and Paid, takes the order column's 420 px on the right", async () => {
  await pageAt(1280, 800);
  onTestFinished(resetPage);
  let answer!: (response: Response) => void;
  const { el } = await findBill(
    [() => new Promise<Response>((done) => (answer = done)), receivedCash],
    {},
    {
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue(equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" }))),
    },
  );
  const column = [860, 1280];

  const shown = await openFoundPay(windowOf(el)!);
  const inPay = (selector: string) => shown.shadowRoot!.querySelector<HTMLElement>(selector)!;
  expect(edges(shown), "Pay").toEqual(column);

  inPay("[data-quiet-pay-manual]").click();
  await flush(el);
  expect(inPay("[data-other-card-declined]")).not.toBeNull();
  expect(edges(shown), "Other card machine").toEqual(column);
  inPay("[data-other-card-declined]").click();
  await flush(el);

  inPay("[data-quiet-pay-card]").click();
  await vi.waitFor(() => expect(inPay("till-card-waiting")).not.toBeNull());
  expect(edges(shown), "at the reader").toEqual(column);
  answer(await readerAnswer("declined"));
  await vi.waitFor(() => expect(redLine(shown)).toBe(t("bill_pay.card_declined")));
  expect(edges(shown), "declined").toEqual(column);

  inPay("[data-quiet-pay-cash]").click();
  await flush(el);
  expect(inPay("[data-cash-pay]")).not.toBeNull();
  expect(edges(shown), "Cash").toEqual(column);
  await chooseCash(shown, t("bill_pay.cash_exact"));
  await pressCashFoot(shown);
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  await flush(el);
  expect(edges(ticket(el)!), "Paid").toEqual(column);
});

it("at 1280 px Paid for a bill owing nothing, taken from the window itself, takes the order column's 420 px on the right", async () => {
  await pageAt(1280, 800);
  onTestFinished(resetPage);
  const { el } = await findBill(
    [receivedNothing],
    {},
    {
      getFindBill: vi.fn().mockResolvedValue({ ...found, stillOwed: "0.00" }),
      boxBalance: owingNothing,
    },
  );

  windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay]")!.click();

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  await flush(el);
  expect(edges(ticket(el)!)).toEqual([860, 1280]);
});

it("Pay over the window follows the till's screen as it is turned or resized", async () => {
  await pageAt(1280, 800);
  onTestFinished(resetPage);
  const { el } = await findBill([]);
  const shown = await openFoundPay(windowOf(el)!);

  for (const [width, height, left] of [
    [1024, 768, 604],
    [800, 1024, 400],
    [390, 844, 0],
    [844, 390, 0],
    [1100, 800, 680],
  ] as const) {
    await page.viewport(width, height);
    await vi.waitFor(() => expect(edges(shown), `${width} by ${height}`).toEqual([left, width]));
  }
});

it("at 1280 px Pay stands in place of the window, and Back puts the window back with its Pay button focused", async () => {
  await pageAt(1280, 800);
  onTestFinished(resetPage);
  const { el } = await findBill([]);
  const form = windowOf(el)!;
  const drawn = () => {
    const box = form.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
    return [
      getComputedStyle(box).opacity,
      getComputedStyle(box, "::backdrop").backgroundColor !== "rgba(0, 0, 0, 0)",
    ];
  };
  expect(drawn()).toEqual(["1", true]);
  form.shadowRoot!.querySelector<HTMLElement>("[data-pay]")!.focus();

  const shown = await openFoundCash(form);
  expect(drawn()).toEqual(["0", false]);
  await backFromCash(shown);
  expect(pay(el)).toBe(shown);
  shown
    .shadowRoot!.querySelector("wt-top-bar")!
    .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  await flush(el);

  expect(drawn()).toEqual(["1", true]);
  expect((deepActive()!.getRootNode() as ShadowRoot).host.hasAttribute("data-pay")).toBe(true);
});

/** The table's Pay window's preview of S/101 paid whole. */
const windowPreview = {
  kind: "allocated",
  applied: "52.00",
  tip: "0.00",
  charged: "52.00",
  change: null,
};
/** S/101 charged on the reader from the table's Pay window, which the reader did not answer, so the
 * box lists the card as pending; the window stays open. */
async function windowTimedOut(apiOver: Record<string, unknown> = {}) {
  const takeBillPayment = vi.fn(async (_: string, { submissionId }: BillPaymentRequest) => {
    const payment = cardPaymentOf({ submissionId, applied: "52.00", state: "pending" });
    const balance = { ...owing, reserved: "52.00", outstanding: "0.00", payments: [payment] };
    vi.mocked(opened.api.getBillBalance).mockResolvedValue(balance);
    return { outcome: "timeout", payment, balance };
  });
  const opened = await findWaiting([], {
    previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
    takeBillPayment,
    ...apiOver,
  });
  const { el, api } = opened;
  await closeWindow(el);
  await payAtTable(el, api);
  await choosePayMethod(el, "card");
  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
  await flush(el, 6);
  return { ...opened, submissionId: takeBillPayment.mock.calls[0]![1].submissionId };
}

/** The table's Pay window's red line. */
const partLine = (el: TillApp) =>
  inDialog(el, "wt-form-actions") === null ? "" : redLine(dialog(el)!);

it("after Pay's reader timeout on S/101, the table's Pay window offers Charge, with Cash and Other card machine greyed, and says the payment could not be confirmed, also after a tap on either, which starts nothing", async () => {
  const takeBillPayment = vi.fn();
  const { el, api } = await payTimedOut({
    previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
    takeBillPayment,
  });

  await payAtTable(el, api);
  await flush(el);

  expect(offered(dialog(el)!)).toEqual(["on", "greyed", "greyed"]);
  expect(partLine(el)).toBe(t("deferred_close.payment_unconfirmed"));
  expect(dialog(el)!.shadowRoot!.textContent).not.toContain(t("tender.cash_at_till"));
  for (const way of ["cash", "manual"]) {
    inDialog(el, `[data-quiet-pay-${way}]`)!.click();
    await flush(el);
    expect(cashScreen(dialog(el)!)).toBeNull();
    expect(offered(dialog(el)!)).toEqual(["on", "greyed", "greyed"]);
    expect(partLine(el)).toBe(t("deferred_close.payment_unconfirmed"));
  }
  expect(takeBillPayment).not.toHaveBeenCalled();
});

it("after Pay's reader timeout on S/101, the table's Pay window on a device whose reader is gone takes no card keyed by hand in its place: Cash and Other card machine are greyed", async () => {
  const { el, api } = await payTimedOut({
    previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
  });
  vi.mocked(api.getDeviceEquipment).mockResolvedValue(equipmentWith(null));

  await payAtTable(el, api);
  await vi.waitFor(() => expect(dialog(el)!.cardReader).toBe("none"));
  await flush(el);

  expect(offered(dialog(el)!)).toEqual(["none", "greyed", "greyed"]);
  expect(partLine(el)).toBe(t("deferred_close.payment_unconfirmed"));
  expect(dialog(el)!.shadowRoot!.textContent).not.toContain(t("bill_pay.no_method"));
});

it("a reader card from the table's Pay window that got no answer and that the box does not list, its resend refused for a reader this device no longer holds, leaves the window and Pay over Find a bill offering only Charge, with Cash and Other card machine greyed, until the reader answers a later Charge there", async () => {
  const takeBillPayment = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValue({ code: "reader.not_held", status: 409 });
  // Every read of the balance, the one Pay makes before it sends a new card included, answers `owing`.
  const { el, api, posts } = await findWaiting([() => readerAnswer("declined")], {
    previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
    takeBillPayment,
  });
  await closeWindow(el);
  await payAtTable(el, api);
  await choosePayMethod(el, "card");
  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(2), { timeout: 5_000 });
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
  await closeBillPay(el);
  await payAtTable(el, api);
  await flush(el);
  expect(offered(dialog(el)!)).toEqual(["on", "greyed", "greyed"]);
  await closeBillPay(el);

  const shown = await payFound(el, waiting);
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  expect(cardLabel(shown)).toBe(`Charge ${money("52.00")}`);

  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("declined"));
  await flush(el);
  expect(payments(posts)).toHaveLength(1);
  expect(offered(shown)).toEqual(["on", "on", "on"]);
});

it("once the box lists the table's Pay window's unanswered reader card as pending, the window offers every way again while Pay over Find a bill stays limited to Charge", async () => {
  const { el, api } = await windowTimedOut();
  await closeBillPay(el);

  await payAtTable(el, api);
  await flush(el, 6);
  expect(offered(dialog(el)!)).toEqual(["on", "on", "on"]);
  await closeBillPay(el);

  expect(offered(await payFound(el, waiting))).toEqual(["on", "greyed", "greyed"]);
});

it.each(["declined", "failed"] as const)(
  "once the box says the table's Pay window's unanswered reader card %s, Pay over Find a bill, opened again, offers every way and the window says nothing of it",
  async (state) => {
    const { el, api, submissionId } = await windowTimedOut();
    await closeBillPay(el);
    vi.mocked(api.getBillBalance).mockResolvedValue({
      ...owing,
      payments: [cardPaymentOf({ submissionId, applied: "52.00", state })],
    });

    const shown = await payFound(el, waiting);

    await expect.poll(() => offered(shown)).toEqual(["on", "on", "on"]);
    expect(redLine(shown)).toBe("");
    expect(windowOf(el)!.error).toBeUndefined();
  },
);

it("once the box says Pay's unanswered reader card on S/101 was declined, the table's Pay window offers every way, also on a device whose reader is gone", async () => {
  const { el, api, posts } = await payTimedOut({
    previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
  });
  vi.mocked(api.getDeviceEquipment).mockResolvedValue(equipmentWith(null));
  vi.mocked(api.getBillBalance).mockResolvedValue({
    ...owing,
    payments: [
      cardPaymentOf({
        submissionId: payments(posts)[0]!.body!.submissionId as string,
        applied: "52.00",
        state: "declined",
      }),
    ],
  });

  await payAtTable(el, api);
  await vi.waitFor(() => expect(dialog(el)!.cardReader).toBe("none"));
  await flush(el, 6);

  expect(offered(dialog(el)!)).toEqual(["none", "on", "on"]);
  expect(partLine(el)).toBe("");
});

it("a hand-keyed card from the table's Pay window that the box did not answer leaves Pay over Find a bill offering every way", async () => {
  const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const { el, api } = await findWaiting([], {
    previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
    takeBillPayment,
  });
  await closeWindow(el);
  await payAtTable(el, api);
  await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
  await choosePayMethod(el, "manual");
  await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
  await press(el, "[data-pay-continue]");
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalled());
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false), { timeout: 5_000 });
  expect(takeBillPayment.mock.calls[0]![1]).toMatchObject({ entry: "manual" });
  await closeBillPay(el);

  const shown = await payFound(el, waiting);
  expect(windowOf(el)!.error).toBe("sale.unconfirmed");
  expect(offered(shown)).toEqual(["on", "on", "on"]);
});

it.each([
  ["by itself", "the bill had changed", 1, "bill.allocation_changed"],
  ["by Check again", "the bill had changed", 3, "bill.allocation_changed"],
  ["by itself", "another card on the bill is pending", 1, "order.payment_in_flight"],
  ["by Check again", "another card on the bill is pending", 3, "order.payment_in_flight"],
])(
  "a reader card from the table's Pay window that got no answer, refused when it was sent again %s because %s, took nothing: the window and Pay over Find a bill offer every way",
  async (_, __, lost, code) => {
    const takeBillPayment = vi.fn<(id: string, request: BillPaymentRequest) => Promise<never>>(
      async () => {
        if (takeBillPayment.mock.calls.length <= lost) throw new TypeError("Failed to fetch");
        throw { code, status: 409 };
      },
    );
    const { el, api } = await findWaiting([], {
      previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
      takeBillPayment,
    });
    await closeWindow(el);
    await payAtTable(el, api);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    if (lost === 3) {
      await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(3), { timeout: 8_000 });
      await vi.waitFor(() => expect(dialog(el)!.confirmationLocked).toBe(true));
      await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
      await press(el, "[data-pay-confirm]");
    }
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(lost + 1), {
      timeout: 8_000,
    });
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    const ids = takeBillPayment.mock.calls.map(([, request]) => request.submissionId);
    expect(new Set(ids).size).toBe(1);
    await closeBillPay(el);

    await payAtTable(el, api);
    await flush(el);
    expect(offered(dialog(el)!)).toEqual(["on", "on", "on"]);
    await closeBillPay(el);

    expect(offered(await payFound(el, waiting))).toEqual(["on", "on", "on"]);
    expect(windowOf(el)!.error).toBeUndefined();
  },
);

it("the box's answer to Find a bill's window that one person opened changes nothing in the same window opened by the next, on a bill whose cash from Pay also got no answer", async () => {
  // The refusal ends the held payment, not the doubt about the first send, so Pay takes cash.
  const takeBillPayment = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValue({ code: "device.profile_changed", status: 409 });
  const { el, api } = await findWaiting([() => Promise.reject(new TypeError("Failed to fetch"))], {
    previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
    takeBillPayment,
  });
  await closeWindow(el);
  await payAtTable(el, api);
  await expect.poll(() => inDialog(el, "[data-quiet-pay-manual]")?.disabled).toBe(false);
  await choosePayMethod(el, "manual");
  await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
  await press(el, "[data-pay-continue]");
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(2), { timeout: 5_000 });
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
  const { submissionId } = takeBillPayment.mock.calls[0]![1] as BillPaymentRequest;
  await closeBillPay(el);
  const shown = await payFound(el, waiting);
  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("sale.unconfirmed"));
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  await closeWindow(el);

  let answer!: (balance: BillBalance) => void;
  vi.mocked(api.getBillBalance)
    .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    .mockRejectedValue(new TypeError("Failed to fetch"));
  await openFound(el, waiting);
  const { bill } = windowOf(el)!;
  await signInAgain(el);
  await openFound(el, waiting);
  await flush(el, 6);
  expect(windowOf(el)!.bill).toBe(bill);
  vi.mocked(api.getFindBill).mockClear();

  answer({
    ...owing,
    received: "20.00",
    outstanding: "32.00",
    payments: [cardPaymentOf({ submissionId, applied: "20.00", state: "received" })],
  });
  await flush(el, 6);

  expect(windowOf(el)).not.toBeNull();
  expect(api.getFindBill).not.toHaveBeenCalled();
});

it.each([
  [
    "charged but not recorded, then refused by Check again because the bill had changed",
    { code: "sale.charged_not_recorded", status: 507, reason: "disk_full" },
    { code: "bill.allocation_changed", status: 409 },
  ],
  [
    "refused twice when it was sent again for a menu the box cannot read, which it can also answer after charging the card",
    { code: "menu.reset_required", status: 500 },
    { code: "menu.reset_required", status: 500 },
  ],
])(
  "a reader card from the table's Pay window that got no answer, %s, still leaves Pay over Find a bill offering only Charge",
  async (_, resent, checked) => {
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(resent)
      .mockRejectedValue(checked);
    const { el, api } = await findWaiting([], {
      previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
      takeBillPayment,
    });
    await closeWindow(el);
    await payAtTable(el, api);
    await choosePayMethod(el, "card");
    await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(2), { timeout: 5_000 });
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    if (dialog(el)!.confirmationLocked) await press(el, "[data-pay-confirm]");
    else await takeBillPaymentFromDialog(el);
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(3));
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    await closeBillPay(el);

    expect(offered(await payFound(el, waiting))).toEqual(["on", "greyed", "greyed"]);
  },
);

/** Two guests' cards from the table's Pay window on S/101, whose receipt is not issued yet, at a box
 * that lists in `rows` every card that reached it: the first goes to the reader, which does not
 * answer; the second is sent as `second` and declined, or is `lost` before the box. The first has
 * ended by then when `firstEnds`. The second is still out on return when `secondWaits` is given, which
 * holds its answer. */
async function twoGuestsPay(
  second: "card" | "manual",
  {
    lost = false,
    firstEnds = false,
    secondWaits,
  }: { lost?: boolean; firstEnds?: boolean; secondWaits?: Promise<void> },
) {
  const rows: BillPaymentView[] = [];
  const balance = (): BillBalance => {
    const reserved = 10 * rows.filter((row) => row.state === "pending").length;
    return {
      ...owing,
      reserved: reserved.toFixed(2),
      outstanding: (52 - reserved).toFixed(2),
      payments: rows.map((row) => ({ ...row })),
    };
  };
  const takeBillPayment = vi.fn(async (_: string, request: BillPaymentRequest) => {
    if (rows.length > 0 && lost) throw new TypeError("Failed to fetch");
    if (rows.length > 0) await secondWaits;
    if (rows.length > 0 && firstEnds) rows[0] = { ...rows[0]!, state: "failed" };
    const row = cardPaymentOf({
      id: `card-${rows.length + 1}`,
      submissionId: request.submissionId,
      applied: "10.00",
      state: rows.length === 0 ? "pending" : "failed",
    });
    rows.push(row);
    return {
      outcome: row.state === "pending" ? "timeout" : "declined",
      payment: row,
      balance: balance(),
    };
  });
  const { el, api } = await findWaiting([], {
    getBillBalance: vi.fn(async () => balance()),
    previewBillPayment: vi
      .fn()
      .mockResolvedValue({ ...windowPreview, applied: "10.00", charged: "10.00" }),
    takeBillPayment,
  });
  await closeWindow(el);
  await payAtTable(el, api, "whole", { ...printedAtTable, receiptAvailable: false });
  const payTen = async (method: "card" | "manual") => {
    await choosePayWay(el, "contribution");
    await type(el, "amount", "10.00");
    await choosePayMethod(el, method);
    if (method === "manual")
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    await takeBillPaymentFromDialog(el);
  };
  await payTen("card");
  await vi.waitFor(() => expect(rows).toHaveLength(1));
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
  await payTen(second);
  await press(el, "[data-pay-card-ask-take]");
  await vi.waitFor(() => expect(takeBillPayment.mock.calls.length).toBeGreaterThan(1));
  if (secondWaits !== undefined) return { el, api, rows };
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false), { timeout: 5_000 });
  await flush(el, 6);
  return { el, api, rows };
}

it.each([
  ["a hand-keyed card that the box does not answer", "manual", true],
  ["a card on the reader that it declines", "card", false],
] as const)(
  "after one guest's reader card from the table's Pay window has no answer, the next guest's, %s, leaves Cash and Other card machine greyed on Pay until the box says the first card has ended",
  async (_, second, lost) => {
    const { el, rows } = await twoGuestsPay(second, { lost });
    await closeBillPay(el);

    const shown = await payFound(el, waiting);
    expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
    emit(shown, "presented-pay-close");
    await vi.waitFor(() => expect(pay(el)).toBeNull());

    rows[0] = { ...rows[0]!, state: "failed" };
    await expect.poll(async () => offered(await openPay(el))).toEqual(["on", "on", "on"]);
  },
);

it("after one guest's reader card from the table's Pay window has no answer, the answer to the next guest's that lists the first card as ended gives Pay every way back, and Find a bill says nothing of it", async () => {
  const { el } = await twoGuestsPay("card", { firstEnds: true });
  await closeBillPay(el);

  await openFound(el, waiting);
  expect(windowOf(el)!.error).toBeUndefined();
  expect(offered(await openPay(el))).toEqual(["on", "on", "on"]);
});

/** The bill the box makes for dishes paid on their own, at table 4 beside S/101. */
const itemsBill = {
  ...waiting,
  workingOrderId: "wo-9",
  invoiceNumber: "S/109",
  saleId: "s-109",
  total: "12.00",
  stillOwed: "12.00",
  edit: { ...waiting.edit, billId: "wo-9" },
};
/** The balance of the dishes' own bill while the card sent as `submissionId` is `state`. */
const itemsBalance = (submissionId: string, state: "pending" | "failed"): BillBalance => ({
  ...owing,
  workingOrderId: "wo-9",
  total: "12.00",
  reserved: state === "pending" ? "12.00" : "0.00",
  outstanding: state === "pending" ? "0.00" : "12.00",
  payments: [cardPaymentOf({ submissionId, applied: "12.00", state })],
});

/** A dish of S/101, not printed yet, paid for on the reader from the table's Pay window. The box
 * gives it a bill of its own, wo-9, which alone lists the card; the reader does not answer. With
 * `lost`, the box answers only Check again. */
async function itemsTimedOut({ lost = false, phone = false } = {}) {
  const boxBalances = new Map<string, BillBalance>([["wo-52", owing]]);
  const payForItems = vi.fn(async (_: string, { submissionId }: { submissionId: string }) => {
    if (lost && payForItems.mock.calls.length <= 3) throw new TypeError("Failed to fetch");
    const balance = itemsBalance(submissionId, "pending");
    boxBalances.set("wo-9", balance);
    return {
      billId: "wo-9",
      payment: { outcome: "timeout", payment: balance.payments[0], balance },
      sourceBalance: { ...owing, outstanding: "40.00", total: "40.00" },
    };
  });
  const opened = await findWaiting([], {
    getTill: vi.fn().mockResolvedValue({
      ...readerTill,
      tipsEnabled: false,
      capabilities: [...readerTill.capabilities, "close-deferred"],
      ...(phone ? { formFactor: "pos" } : {}),
    }),
    ...(phone
      ? {
          smallScreen: true,
          getDeviceIdentity: vi
            .fn()
            .mockResolvedValue({ deviceId: "d1", name: "Phone", formFactor: "pos" }),
        }
      : {}),
    getBillBalance: vi.fn(async (id: string) => boxBalances.get(id) ?? owing),
    previewItemPayment: vi
      .fn()
      .mockResolvedValue({ total: "12.00", applied: "12.00", tip: "0.00", change: null }),
    payForItems,
  });
  const { el, api } = opened;
  await closeWindow(el);
  await payAtTable(el, api, "items", { ...printedAtTable, receiptAvailable: false });
  await pressPayDish(el, 4);
  await choosePayMethod(el, "card");
  await takeBillPaymentFromDialog(el);
  if (lost) {
    await vi.waitFor(() => expect(dialog(el)!.confirmationLocked).toBe(true), { timeout: 8_000 });
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    expect(dialog(el)!.readerUnanswered).toBe(true);
    await press(el, "[data-pay-confirm]");
  }
  await vi.waitFor(() => expect(payForItems).toHaveBeenCalledTimes(lost ? 4 : 1));
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false), { timeout: 5_000 });
  await flush(el, 6);
  return {
    ...opened,
    boxBalances,
    submissionId: payForItems.mock.calls[0]![1].submissionId,
  };
}

it.each([
  ["the reader did not answer", false],
  ["the box answered only by Check again, the reader not having answered", true],
])(
  "a card for chosen dishes that %s leaves the table's bill offering every way to the next guest, and marks the dishes' own bill",
  async (_, lost) => {
    const { el, api } = await itemsTimedOut({ lost });
    expect(dialog(el)!.deferredOffered).toEqual({ state: "offered" });
    await choosePayWay(el, "whole");
    expect(offered(dialog(el)!)).toEqual(["on", "on", "on"]);
    inDialog(el, "[data-quiet-pay-cash]")!.click();
    await expect.poll(() => cashScreen(dialog(el)!)).not.toBeNull();
    await backFromCash(dialog(el)!);
    await closeBillPay(el);

    await openFound(el, waiting);
    expect(windowOf(el)!.error).toBeUndefined();
    await closeWindow(el);
    vi.mocked(api.getFindBill).mockResolvedValue(itemsBill);
    await openFound(el, itemsBill);
    await flush(el, 6);
    expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");
  },
);

it("on a phone, the dishes' own bill, read again until its card ends, is then no longer marked", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const { el, api, boxBalances, submissionId } = await itemsTimedOut({ phone: true });
  boxBalances.set("wo-9", itemsBalance(submissionId, "failed"));
  vi.mocked(api.getBillBalance).mockClear();
  await vi.advanceTimersByTimeAsync(5_000);
  await vi.waitFor(() =>
    expect(api.getBillBalance).toHaveBeenCalledWith("wo-9", expect.anything()),
  );
  await flush(el, 6);
  await closeBillPay(el);

  // Nothing read from here on can end the card.
  vi.mocked(api.getBillBalance).mockRejectedValue(new TypeError("Failed to fetch"));
  vi.mocked(api.getFindBill).mockResolvedValue(itemsBill);
  await openFound(el, itemsBill);
  await flush(el, 6);
  expect(windowOf(el)!.error).toBeUndefined();
});

/** A read of the bill the table's Pay window shows, sent now and answered by `answer`. */
function lateRead(el: TillApp, api: TillApi) {
  let answer!: (balance: BillBalance) => void;
  vi.mocked(api.getBillBalance).mockImplementationOnce(
    () => new Promise<BillBalance>((resolve) => (answer = resolve)),
  );
  const done = dialog(el)!.keep!.reread();
  return async (balance: BillBalance) => {
    answer(balance);
    await done;
    await flush(el, 6);
  };
}

it("once the box has listed the table's Pay window's card, Cash and Other card machine stay on when a balance asked for earlier, which does not list it, arrives last", async () => {
  const { el, api, submissionId } = await windowTimedOut();
  const listed = await api.getBillBalance("wo-52");
  expect(listed.payments).toMatchObject([{ submissionId, state: "pending" }]);
  const answerOlder = lateRead(el, api);
  const answerNewer = lateRead(el, api);

  await answerNewer(listed);
  expect(dialog(el)!.readerUnanswered).toBe(false);
  await answerOlder(owing);

  expect(dialog(el)!.readerUnanswered).toBe(false);
});

it("once the box has listed the table's Pay window's card, the window opened again offers every way when its own read fails after a balance that does not list the card", async () => {
  const { el, api } = await windowTimedOut();
  const answerOlder = lateRead(el, api);
  await closeBillPay(el);
  await answerOlder(owing);
  vi.mocked(api.getBillBalance).mockRejectedValue(new TypeError("Failed to fetch"));

  tableOrder(el).openPay("whole");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el, 6);

  expect(offered(dialog(el)!)).toEqual(["on", "on", "on"]);
});

it("a card from the table's Pay window that the box first lists in a balance read while the window is closed leaves the window offering every way when opened again, though its own read fails", async () => {
  const takeBillPayment = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValue({ code: "reader.not_held", status: 409 });
  const { el, api } = await findWaiting([], {
    previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
    takeBillPayment,
  });
  await closeWindow(el);
  await payAtTable(el, api);
  await choosePayMethod(el, "card");
  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledTimes(2), { timeout: 5_000 });
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
  await flush(el, 6);
  expect(dialog(el)!.readerUnanswered).toBe(true);
  await closeBillPay(el);
  const { submissionId } = takeBillPayment.mock.calls[0]![1] as BillPaymentRequest;
  const listed = {
    ...owing,
    payments: [cardPaymentOf({ submissionId, applied: "20.00", state: "pending" })],
  };
  vi.mocked(api.getBillBalance).mockResolvedValue(listed);
  await openTableFour(el, api, { ...printedAtTable, hasPayments: true });
  await vi.waitFor(() => expect(tableOrder(el).billBalance).toEqual(listed));
  vi.mocked(api.getBillBalance).mockRejectedValue(new TypeError("Failed to fetch"));

  tableOrder(el).openPay("whole");
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
  await flush(el, 6);

  expect(offered(dialog(el)!)).toEqual(["on", "on", "on"]);
});

it("once a card's own answer has listed it, Cash and Other card machine in the table's Pay window stay on when a balance asked for while the card was out arrives last", async () => {
  let answer!: () => void;
  const takeBillPayment = vi.fn(
    (_: string, { submissionId }: BillPaymentRequest) =>
      new Promise((resolve) => {
        const payment = cardPaymentOf({ submissionId, applied: "52.00", state: "pending" });
        const balance = { ...owing, reserved: "52.00", outstanding: "0.00", payments: [payment] };
        answer = () => resolve({ outcome: "timeout", payment, balance });
      }),
  );
  const { el, api } = await findWaiting([], {
    previewBillPayment: vi.fn().mockResolvedValue(windowPreview),
    takeBillPayment,
  });
  await closeWindow(el);
  await payAtTable(el, api);
  await choosePayMethod(el, "card");
  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalledOnce());
  const answerRead = lateRead(el, api);

  answer();
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
  await flush(el, 6);
  expect(dialog(el)!.readerUnanswered).toBe(false);
  await answerRead(owing);

  expect(dialog(el)!.readerUnanswered).toBe(false);
});

it("Find a bill already open on S/101 stops warning when the next guest's answer lists the first guest's card as ended", async () => {
  let release!: () => void;
  const { el } = await twoGuestsPay("card", {
    firstEnds: true,
    secondWaits: new Promise((resolve) => (release = resolve)),
  });
  await closeBillPay(el);
  await openFound(el, waiting);
  await flush(el, 6);
  expect(windowLine(el)).toBe(t("find_bill.reader_unanswered"));

  release();

  await expect.poll(() => windowLine(el)).toBe("");
});

it("Find a bill already open on S/101 stops warning when a balance the closed Pay window had asked for lists its card as ended", async () => {
  const { el, api, submissionId } = await windowTimedOut();
  const answerRead = lateRead(el, api);
  await closeBillPay(el);
  // With another table's bill on the till, the balance itself changes nothing on the screen.
  const party = { id: "v5", openingBillId: "wo-60", tableIds: ["t5"] };
  vi.mocked(api.getTablesState).mockResolvedValue([{ ...heldTable(party), id: "t5", label: "5" }]);
  vi.mocked(api.getPartyBills).mockResolvedValue([
    { ...printedAtTable, workingOrderId: "wo-60", partyId: "v5", invoiceNumber: "S/110" },
  ]);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el), "open-table", { tableId: "t5", seated: true });
  await vi.waitFor(() => expect(tableOrder(el)?.orderId).toBe("wo-60"));
  await flush(el);
  await openFound(el, waiting);
  await flush(el, 6);
  expect(windowLine(el)).toBe(t("find_bill.reader_unanswered"));

  await answerRead({
    ...owing,
    payments: [cardPaymentOf({ submissionId, applied: "52.00", state: "failed" })],
  });

  expect(windowLine(el)).toBe("");
});

describe("Find a bill opened on a bill whose card the box has since ended by itself", () => {
  const left = {
    ...waiting,
    partyClosed: true as const,
    close: {
      revision: 8,
      total: "52.00",
      invoiceType: "F2" as const,
      recipient: null,
      receiptLanguage: "en",
    },
  };
  const leftAtBox = () => ({
    getFindBill: vi.fn().mockResolvedValue(left),
    getTill: vi.fn().mockResolvedValue({
      ...readerTill,
      capabilities: [...readerTill.capabilities, "take-orders", "close-deferred"],
    }),
  });
  /** Pay's card timed out on S/101 and the box now lists it as `state`. */
  async function endedSince(state: BillPaymentView["state"], now: Partial<BillBalance> = {}) {
    const opened = await payTimedOut(leftAtBox());
    const submissionId = payments(opened.posts)[0]!.body!.submissionId as string;
    const balance = {
      ...owing,
      ...now,
      payments: [cardPaymentOf({ submissionId, applied: "52.00", state })],
    };
    vi.mocked(opened.api.getBillBalance).mockClear();
    vi.mocked(opened.api.getBillBalance).mockResolvedValue(balance);
    return { ...opened, balance };
  }
  const tilesOff = (el: TillApp) =>
    ["[data-close-deferred]", "[data-reopen-bill]"].map(
      (tile) =>
        windowOf(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(tile)!
          .disabled,
    );

  it("says nothing of it and offers Defer payment and Reopen bill, asking the box once, without Pay being opened", async () => {
    const { el, api } = await endedSince("failed");

    await openFound(el, left);

    await expect.poll(() => windowLine(el)).toBe("");
    expect(tilesOff(el)).toEqual([false, false]);
    expect(api.getBillBalance).toHaveBeenCalledExactlyOnceWith("wo-52");
    expect(pay(el)).toBeNull();

    await closeWindow(el);
    await openFound(el, left);
    await flush(el, 6);
    expect(api.getBillBalance).toHaveBeenCalledOnce();
  });

  it("still warns while the box holds the card as pending", async () => {
    const { el } = await endedSince("pending", { reserved: "52.00", outstanding: "0.00" });

    await openFound(el, left);
    await flush(el, 6);

    expect(windowLine(el)).toBe(t("find_bill.reader_unanswered"));
    expect(tilesOff(el)).toEqual([true, true]);
  });

  it("opens again for what the bill owes when the card paid part of it since the window's read, saying the bill changed", async () => {
    const { el, api } = await endedSince("received", { received: "20.00", outstanding: "32.00" });
    vi.mocked(api.getFindBill)
      .mockResolvedValueOnce(left)
      .mockResolvedValue({ ...left, stillOwed: "32.00" });

    await openFound(el, left);

    await expect.poll(() => windowOf(el)?.bill?.stillOwed).toBe("32.00");
    await expect.poll(() => windowLine(el)).toBe(codeMessage("bill.allocation_changed"));
    expect(tilesOff(el)).toEqual([false, false]);
  });

  it("closes when the card paid the whole bill since the window's read", async () => {
    const { el, api, balance } = await endedSince("received", {
      status: "settled",
      received: "52.00",
      outstanding: "0.00",
    });
    let answer!: () => void;
    vi.mocked(api.getBillBalance).mockImplementationOnce(
      () => new Promise<BillBalance>((resolve) => (answer = () => resolve(balance))),
    );
    await openFound(el, left);

    answer();

    await expect.poll(() => windowOf(el)).toBeNull();
  });

  it.each(["closed the window", "pressed Defer payment"])(
    "stays closed when the answer, which changes what the bill owes, finds that staff have %s",
    async (later) => {
      const { el, api, submissionId } = await windowTimedOut(leftAtBox());
      await closeBillPay(el);
      let answer!: () => void;
      vi.mocked(api.getBillBalance).mockImplementationOnce(
        () =>
          new Promise<BillBalance>((resolve) => {
            const payment = cardPaymentOf({ submissionId, applied: "20.00", state: "received" });
            answer = () =>
              resolve({ ...owing, received: "20.00", outstanding: "32.00", payments: [payment] });
          }),
      );
      await openFound(el, left);
      vi.mocked(api.getFindBill).mockClear();
      if (later === "closed the window") await closeWindow(el);
      else {
        windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-close-deferred]")!.click();
        await vi.waitFor(() => expect(windowOf(el)).toBeNull());
        await expect
          .poll(() => el.shadowRoot!.querySelector("till-deferred-close-dialog")?.open)
          .toBe(true);
      }

      answer();
      await flush(el, 6);

      expect(windowOf(el)).toBeNull();
      expect(api.getFindBill).not.toHaveBeenCalled();
    },
  );

  it.each(["another bill open in the window", "another person signed in"])(
    "leaves the screen alone when the answer finds %s",
    async (later) => {
      const { el, api, balance } = await endedSince("received", {
        received: "20.00",
        outstanding: "32.00",
      });
      let answer!: () => void;
      vi.mocked(api.getBillBalance).mockImplementationOnce(
        () => new Promise<BillBalance>((resolve) => (answer = () => resolve(balance))),
      );
      await openFound(el, left);
      const other = { ...left, workingOrderId: "wo-53", invoiceNumber: "S/102", saleId: "s-102" };
      const shown = later.startsWith("another bill") ? other : left;
      vi.mocked(api.getBillBalance).mockRejectedValue(new TypeError("Failed to fetch"));
      vi.mocked(api.getFindBill).mockResolvedValue(shown);
      if (shown === other) await closeWindow(el);
      else await signInAgain(el);
      await openFound(el, shown);
      await flush(el, 6);
      const bill = windowOf(el)!.bill;
      vi.mocked(api.getFindBill).mockClear();

      answer();
      await flush(el, 6);

      expect(windowOf(el)!.bill).toBe(bill);
      expect(windowOf(el)!.error).toBe(shown === other ? undefined : "find_bill.reader_unanswered");
      expect(api.getFindBill).not.toHaveBeenCalled();
    },
  );
});

import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cardPaymentOf,
  emit,
  flush,
  invoiceOf,
  money,
  openTable,
  paymentOf,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import { billOptions, billRow, json, listPage } from "../test/find-bill-fixtures.js";
import { BAR_PRINTER, SECOND_READER, roleOf } from "../test/pay-equipment-fixtures.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { TillApi } from "./api/client.js";
import type { DeviceEquipment } from "./api/device-session-api.js";
import type { BillBalance } from "./api/payments-api.js";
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
const readerAnswer = (outcome: "declined" | "timeout") =>
  json({
    outcome,
    payment: cardPaymentOf({
      applied: "52.00",
      state: outcome === "timeout" ? "pending" : "failed",
    }),
    balance: owing,
  });

interface Post {
  path: string;
  body: Record<string, unknown> | undefined;
}

/**
 * The box behind a real client: the bill's balance reads as `owing`, each payment POST takes the
 * next answer in `answers`, and a reader stop is accepted. Every POST is kept in `posts`.
 */
function boxAnswering(answers: (() => Promise<Response> | Response)[]) {
  const posts: Post[] = [];
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    const path = new URL(String(url), location.origin).pathname;
    if ((init?.method ?? "GET") === "GET") return json(owing);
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
  { smallScreen = false, ...apiOver }: Record<string, unknown> & { smallScreen?: boolean } = {},
) {
  const { box, posts } = boxAnswering(answers);
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...readerTill, ...tillOver }),
    getFindBill: vi.fn().mockResolvedValue(found),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listBills: vi.fn().mockResolvedValue(listPage([found])),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("52.00")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    pay: box.pay.bind(box),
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

it("a reader timeout marks the bill: reopened from Find a bill it reads as unconfirmed, and the next Charge resends the same submission", async () => {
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

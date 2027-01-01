import {
  payReceiptInstead,
  OFFICE,
  SPANISH_CUSTOMER,
  fill,
  openPayInvoice,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { BillPaymentResults } from "./state/bill-payment-results.js";
import {
  expectApprovalStepLinesUp,
  chooseApprover,
  typeApproverPin,
} from "./widgets/approval-step.test-helpers.js";
import { FoundBillOpening } from "./screens/found-bill-opening.js";
import { deferred } from "../test/clock-app.js";
import { closeDocuments } from "../test/handheld-pay-app.js";
import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import { stalledBox } from "../test/stalled-read.js";
import { coffee, toCounter } from "../test/till-app-fixture.js";
import { appText, appRefusal, expectRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  balanceOf,
  billOf,
  cardPaymentOf,
  cash,
  choosePayMethod,
  choosePayWay,
  closeBillPay,
  dialog,
  diskFullNotice,
  discardUnsavedLeave,
  emit,
  equipmentWith,
  floor,
  flush,
  heldTable,
  inDialog,
  invoiceOf,
  lock,
  money,
  openCollectionPay,
  openDialog,
  openTable,
  paymentOf,
  pollDiskNotice,
  press,
  pressPayDish,
  resetBillPayDrafts,
  readyBillCharge,
  readerReplies,
  expectReaderChecks,
  reviewItems,
  shell,
  skipGuestBill,
  skipGuestShare,
  splitAmong,
  stubApi,
  tableOrder,
  takeBillPaymentFromDialog,
  takenOf,
  till,
  type,
  OWED_PRINT,
} from "../test/bill-pay-app.js";
import {
  billOptions,
  leftUnpaid as found,
  owing,
  settled,
  json,
  openPage,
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
  chooseCash,
  deepActive,
  openOtherCard,
  operationField,
  takeCash,
} from "../test/cash-pay.js";
import {
  cleanupWidgets,
  draftServer,
  mountWidget,
  pageAt,
  resetPage,
  segmentedButton,
} from "./widgets/test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtChoiceTile, WtFormActions } from "@waitron/ui";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { TillApi } from "./api/client.js";
import type { DeviceEquipment, StaffNotice } from "./api/device-session-api.js";
import type { BillBalance, BillPaymentView, BillPaymentResult } from "./api/payments-api.js";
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

const receivedCash = () =>
  json({
    outcome: "received",
    payment: paymentOf({ applied: "52.00", tendered: "60.00", change: "8.00" }),
    balance: settled,
    invoice: invoiceOf("52.00"),
  });
const receivedCard = (entry: "reader" | "manual", balance = settled) =>
  json({
    outcome: "received",
    payment: cardPaymentOf({ applied: "52.00", entry }),
    balance,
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
  let checked: BillPaymentResult | undefined;
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    const path = new URL(String(url), location.origin).pathname;
    if ((init?.method ?? "GET") === "GET") {
      if (path.startsWith("/api/sales/")) return json(checked?.invoice);
      if (!checked) return json(balance);
      const current = checked.balance;
      if (!checked.invoice) checked = undefined;
      return json(current);
    }
    posts.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path.endsWith("/cancel")) return json({ outcome: "requested" });
    const next = answers.shift();
    if (next === undefined) throw new Error(`unexpected POST ${path}`);
    const reply = await next();
    if (!path.endsWith("/check") || !reply.ok) return reply;
    const answer = (await reply.json()) as BillPaymentResult | { outcome: "not_received" };
    if (answer.outcome === "not_received") return json(answer);
    checked = answer;
    const payment = { ...checked.payment, submissionId: path.split("/").at(-2)! };
    if (checked.outcome === "declined") payment.state = "declined";
    checked.balance = { ...checked.balance, payments: [...checked.balance.payments, payment] };
    return json({
      outcome: payment.state === "pending" ? "unknown" : payment.state,
      billId: checked.balance.workingOrderId,
    });
  });
  return { box: new TillApi("", fetcher), posts };
}

function expectCheck(posts: Post[], index = 1, closeIfMissing = false) {
  expect(posts[index]).toEqual({
    path: `${posts[0]!.path}/${String(posts[0]!.body!.submissionId)}/check`,
    body: closeIfMissing ? { closeIfMissing: true } : undefined,
  });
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
    listOnly = false,
    basket = false,
    permissions,
    boxBalance,
    ...apiOver
  }: Record<string, unknown> & {
    smallScreen?: boolean;
    listOnly?: boolean;
    basket?: boolean;
    permissions?: string[];
    boxBalance?: BillBalance;
  } = {},
) {
  const { box, posts } = boxAnswering(answers, boxBalance);
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...readerTill, ...tillOver }),
    getDeviceEquipment: vi
      .fn()
      .mockResolvedValue(equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" }))),
    getFindBill: vi.fn().mockResolvedValue(found),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listTransactions: vi.fn().mockResolvedValue(openPage([found])),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("52.00")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    takeBillPayment: box.takeBillPayment.bind(box),
    previewBillPayment: vi
      .fn()
      .mockImplementation((_id, ask) =>
        ask.method === "cash"
          ? cash("52.00", "8.00")
          : { kind: "allocated", applied: "52.00", tip: "0.00", charged: "52.00", change: null },
      ),
    pay: box.pay.bind(box),
    pendingSimulationOutcome: box.pendingSimulationOutcome.bind(box),
    getBillBalance: box.getBillBalance.bind(box),
    dropWholeBill: box.dropWholeBill.bind(box),
    collectOrder: box.collectOrder.bind(box),
    checkBillReaderPayment: box.checkBillReaderPayment.bind(box),
    cancelBillReaderPayment: box.cancelBillReaderPayment.bind(box),
    ...apiOver,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen });
  const counter = basket ? await toCounter(el) : undefined;
  if (!counter) await openTable(el, permissions);
  emit(shell(el), "find-bill");
  await flush(el);
  if (!listOnly) await reopen(el);
  return { el, api, posts, counter };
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

async function payWith(el: TillApp, method: "card" | "cash" | "manual") {
  const shown = await openCollectionPay(el);
  if (method === "cash") await takeCash(el, { tendered: "60.00" });
  else {
    if (method === "manual") {
      await type(el, "externalRef", "op-7");
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    }
    await takeBillPaymentFromDialog(el);
  }
  return shown;
}

it("Pay opens over the window for what S/101 still owes, and Back returns to the window sending nothing", async () => {
  await pageAt(1280, 800);
  onTestFinished(resetPage);
  const { el, posts } = await findBill([]);
  const shown = await openCollectionPay(el);
  expect(edges(shown)).toEqual([860, 1280]);

  const bar = shown.shadowRoot!.querySelector("wt-top-bar")!;
  expect(bar.backLabel).toBe("Back");
  expect(bar.heading).toBe("Pay");
  expect(bar.subtitle).toBe("S/101");
  const panel = shown.shadowRoot!;
  expect(panel.querySelector("[data-quiet-pay-amount]")?.textContent).toBe(money("52.00"));
  expect(panel.querySelector("[data-quiet-pay-card]")).not.toBeNull();
  expect(panel.querySelector("[data-quiet-pay-cash]")).not.toBeNull();
  expect(panel.querySelector("[data-quiet-pay-manual]")).not.toBeNull();
  for (const way of ["whole", "share", "contribution", "items"]) {
    expect(
      panel.querySelector<HTMLElement & { disabled: boolean }>(`[data-quiet-pay-way="${way}"]`)
        ?.disabled,
    ).toBe(way === "items");
  }
  expect(panel.querySelector("[data-pay-deferred]")).toBeNull();

  bar.dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52");
  expect(posts).toEqual([]);
});

it("Cash sends one share of one with what was handed over, then Paid shows and the window has closed", async () => {
  const { el, posts } = await findBill([receivedCash]);
  await payWith(el, "cash");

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
  expect(dialog(el)).toBeNull();
});

it("Other card machine sends the listed machine and the operation number as a hand-keyed card", async () => {
  const { el, posts } = await findBill([() => receivedCard("manual")], {
    otherCardMachines: [{ id: "m-1", name: "BBVA", paysInto: "other" }],
  });
  await payWith(el, "manual");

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
  const { el, posts } = await findBill([
    () =>
      receivedCard("reader", {
        ...settled,
        captureWarning: { requestedAmount: "52.00", reportedAmount: "53.00" },
      }),
  ]);
  await payWith(el, "card");

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(ticket(el)!.captureMessage).toContain("53.00");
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
  expect(dialog(el)).toBeNull();
  expect(windowOf(el)).toBeNull();
  await expect.element(page.getByText("Card · Reader 2"), { timeout: 2000 }).toBeVisible();
});

it("on a phone, Paid names the way and no reader after the Demo card reader", async () => {
  const { el, posts } = await findBill(
    [() => receivedCard("reader")],
    { cardProvider: "simulator", activeReaders: [], defaultReaderId: null },
    {
      smallScreen: true,
      getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(null)),
    },
  );
  await payWith(el, "card");
  await press(el, "[data-demo-reader-captured]");

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts[0]!.body).toMatchObject({ entry: "reader", simulationOutcome: "captured" });
  await expect.element(page.getByText("Card", { exact: true })).toBeVisible();
  await expect.element(page.getByText(/Instant simulator/)).not.toBeInTheDocument();
});

it("on a phone, Paid names no reader when the language changes before the Demo card reader answers", async () => {
  const answer = deferred<void>();
  const { el, posts } = await findBill(
    [() => answer.promise.then(() => receivedCard("reader"))],
    { cardProvider: "simulator", activeReaders: [], defaultReaderId: null },
    {
      smallScreen: true,
      getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(null)),
    },
  );
  await payWith(el, "card");
  await press(el, "[data-demo-reader-captured]");
  await vi.waitFor(() => expect(posts).toHaveLength(1));
  setLocale("es");
  answer.resolve();

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  await expect.element(page.getByText("Tarjeta", { exact: true })).toBeVisible();
  await expect.element(page.getByText(/Instant simulator/)).not.toBeInTheDocument();
});

it("on a phone, Paid keeps a real reader's name after the till changes to the Demo card reader", async () => {
  const answer = deferred<void>();
  const name = t("card.instant_simulator");
  const { el, posts } = await findBill(
    [() => answer.promise.then(() => receivedCard("reader"))],
    {},
    {
      smallScreen: true,
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue(equipmentWith(equipmentItem("r-1", name, { provider: "sumup" }))),
    },
  );
  await payWith(el, "card");
  await vi.waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0]!.body).toMatchObject({ readerId: "r-1" });
  (el as unknown as { cardProvider: string }).cardProvider = "simulator";
  answer.resolve();

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  await expect.element(page.getByText(`Card · ${name}`), { timeout: 2000 }).toBeVisible();
});

it("on a phone, Paid names the reader that took the card", async () => {
  const { el } = await findBill([() => receivedCard("reader")], {}, { smallScreen: true });
  await payWith(el, "card");

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  await expect.element(page.getByText("Card · Reader 2"), { timeout: 2000 }).toBeVisible();
});

it("a declined card keeps Pay open with its words and Try again, and sends nothing more", async () => {
  const { el, posts } = await findBill([() => readerAnswer("declined")]);
  const shown = await openCollectionPay(el);

  await takeBillPaymentFromDialog(el);

  await vi.waitFor(() => expect(shown.refusal?.code).toBe("declined"));
  await flush(el, 4);
  expect(dialog(el)).toBe(shown);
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
  const shown = await openCollectionPay(el);

  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(shown.readerStop).not.toBeNull());
  await press(el, "[data-pay-cancel-reader]");
  await vi.waitFor(() => expect(posts).toHaveLength(2));
  const submissionId = String(payments(posts)[0]!.body!.submissionId);
  expect(posts[1]!.path).toBe(`/api/working-orders/wo-52/payments/${submissionId}/cancel`);

  answer(await readerAnswer("declined"));

  await vi.waitFor(() => expect(shown.refusal?.text).toBe(t("bill_pay.no_payment_taken")));
  expect(dialog(el)).toBe(shown);
});

function timeoutFor(posts: Post[]) {
  const payment = {
    ...windowReaderTimeout.payment,
    submissionId: String(posts[0]!.body!.submissionId),
  };
  return {
    outcome: "timeout",
    payment,
    balance: { ...windowReaderTimeout.balance, payments: [payment] },
  };
}

async function waitForReaderCheck(el: TillApp) {
  await expect
    .poll(() => inDialog(el, "[data-quiet-pay-card]")?.textContent?.trim())
    .toBe(t("bill_pay.recheck"));
}

async function readerTimedOut(direct: boolean, ...answers: Parameters<typeof findBill>[0]) {
  const { el, posts, api } = await findBill([
    () => {
      const { payment, balance } = timeoutFor(posts);
      vi.mocked(api.getFindBill).mockResolvedValue({
        ...found,
        pendingReader: true,
        ...(direct ? { collectionStatus: null } : {}),
      });
      api.getBillBalance = vi.fn().mockResolvedValue(balance);
      return json({ outcome: "timeout", payment, balance });
    },
    ...answers,
  ]);
  const shown = await openCollectionPay(el);
  expect(offered(shown)).toEqual(["on", "on", "on"]);
  await takeBillPaymentFromDialog(el);
  await expect
    .poll(() => inDialog(el, "[data-quiet-pay-card]")?.textContent?.trim())
    .toBe(t("bill_pay.recheck"));
  expect(amountOn(shown)).toBe(money("52.00"));
  return { el, api, posts };
}

it("checks directly from Pay after reopening Find a bill without sending a second charge", async () => {
  const { el, posts } = await readerTimedOut(true, () => receivedCard("reader"));
  await closeBillPay(el);
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  await flush(el);
  expect(windowOf(el)?.bill?.stillOwed).toBe("52.00");
  await closeWindow(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: found });
  await waitForReaderCheck(el);
  const check = inDialog(el, "[data-quiet-pay-card]")!;
  expect(check.textContent?.trim()).toBe("Check again");
  check.click();
  await expect.poll(() => posts).toHaveLength(2);
  expectCheck(posts);
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
});

it("after a reader timeout, Pay over the window takes only the reader's button, labelled Check again, Cash and Other card machine greyed, also once S/101 is opened again, and Check again looks up the same submission", async () => {
  const { el, posts } = await readerTimedOut(false, () => receivedCard("reader"));
  expect(offered(dialog(el)!)).toEqual(["on", "greyed", "greyed"]);
  expect(inDialog(el, "[data-quiet-pay-card]")?.textContent?.trim()).toBe(t("bill_pay.recheck"));
  await closeBillPay(el);
  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());

  await reopen(el);
  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");
  const shown = await openCollectionPay(el);
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  expect(redLine(shown)).toBe(t("deferred_close.payment_unconfirmed"));
  expect(cardLabel(shown)).toBe(t("bill_pay.recheck"));
  await press(el, "[data-quiet-pay-card]");
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(pay(el)).toBeNull();
  expect(posts).toHaveLength(2);
  expectCheck(posts);
});

/** Sends a reader card from Pay whose answer waits; `answer` sends the box's answer. */
async function readerSendOut() {
  let release!: (response: Response) => void;
  const found = await findBill([() => new Promise<Response>((done) => (release = done))]);
  await openCollectionPay(found.el);
  await takeBillPaymentFromDialog(found.el);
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
  expect([pay(el), dialog(el)]).toEqual([null, null]);
  await reopen(el);
  await flush(el);
  expect([pay(el), dialog(el)]).toEqual([null, null]);
  expect(ticket(el)).toBeNull();
});

it("a captured reader answer that comes after sign-out opens no Paid screen and no Pay", async () => {
  const { el, answer } = await readerSendOut();
  emit(shell(el), "logout");
  await discardUnsavedLeave(el);
  expect(lock(el)).not.toBeNull();

  await answer(await receivedCard("reader"));

  expect(ticket(el)).toBeNull();
  expect([pay(el), dialog(el)]).toEqual([null, null]);
});

it("Pay left open when the window closes does not come back when S/101 is opened again", async () => {
  const { el } = await findBill([]);
  await openCollectionPay(el);

  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  await reopen(el);
  await flush(el);

  expect([pay(el), dialog(el)]).toEqual([null, null]);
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
  const shown = await openCollectionPay(el);
  const inPay = (selector: string) => shown.shadowRoot!.querySelector<HTMLElement>(selector);
  await userEvent.click(inPay("[data-quiet-pay-manual]")!);
  await shown.updateComplete;
  expect(inPay("wt-combobox")).toHaveProperty("value", "m-1");
  const reads = vi.mocked(api.getTill).mock.calls.length;

  await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
  pastEarlyPress();
  await userEvent.click(inPay("[data-pay-continue]")!);

  await expect.poll(() => vi.mocked(api.getTill).mock.calls.length).toBe(reads + 1);
  await flush(el);
  expect(dialog(el)).toBe(shown);
  expect(inPay("wt-combobox")).toHaveProperty("value", "");
  expect(inPay("wt-combobox")).toHaveProperty("error", t("other_card.removed"));
  expect(payments(posts)).toHaveLength(1);
  expect(payments(posts)[0]!.body).toMatchObject({ otherCardMachineId: "m-1" });
  expect(ticket(el)).toBeNull();
});

it("a cash payment that got no answer opens Pay locked on Check again, with no Charge, and Check again resends it", async () => {
  const { el, posts } = await findBill([lostReply, lostReply, lostReply, receivedCash]);
  await payWith(el, "cash");
  await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 5000 }).toBe(true);
  await press(el, "[data-pay-back]");
  await expect.poll(() => dialog(el)).toBeNull();

  const shown = await openCollectionPay(el);
  expect(shown.confirmationLocked).toBe(true);
  expect(inDialog(el, "[data-pay-confirm]")?.textContent?.trim()).toBe(t("bill_pay.recheck"));
  expect(inDialog(el, "[data-quiet-pay-card]")).toBeNull();
  expect(inDialog(el, "[data-pay-applied]")?.textContent).toContain(money("52.00"));

  await press(el, "[data-pay-confirm]");
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toEqual([posts[0], posts[0], posts[0], posts[0]]);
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

  await openCollectionPay(el);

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
  const shown = await openCollectionPay(el);
  expect(opening).toHaveLength(1);

  await type(el, "tendered", "60.00");
  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("order.payment_in_flight"));
  opening[0]!(firstUse);
  await flush(el, 6);

  expect(payments(posts)).toHaveLength(1);
  expect(dialog(el)).toBe(shown);
  expect(setDeviceEquipment).not.toHaveBeenCalled();
});

/** S/101 read as a copy nobody has said was paid. */
const copiedOrder = () =>
  Promise.resolve({
    orderNumber: 101,
    total: "52.00",
    revision: 9,
    expectedEdit: null,
    fromCopy: true,
  });

/** The box's refusal of a POST, as its error envelope. */
const refusal =
  (code: string, status: number, params: Record<string, unknown> = {}) =>
  () =>
    json({ error: { code, params } }, status);

const stopped = { recoveryUrl: "/recovery/fiscal-conflict" };

it.each([
  [
    "a reader card charged but not recorded",
    "card",
    refusal("sale.charged_not_recorded", 507, { ...stopped, reason: "issuance_refused" }),
    "Card charged. New invoices are stopped.",
  ],
  [
    "Other card machine refused",
    "manual",
    refusal("sif.allocation_invalid", 409, {
      ...stopped,
      reason: "conflict_requires_administrator",
    }),
    "Any charge made on the card terminal still stands. New invoices are stopped.",
  ],
])(
  "%s because invoices are stopped says so on Pay over the window and links to recovery",
  async (_, method, answer, said) => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(holdingLector2);
    const { el } = await findBill([answer], {}, { getDeviceEquipment });
    const shown = await openCollectionPay(el);
    if (method === "manual") {
      await choosePayMethod(el, "manual");
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    }
    await takeBillPaymentFromDialog(el);

    await vi.waitFor(() => expect(redLine(shown)).toBe(said));
    const link = shown.shadowRoot!.querySelector("[data-recovery]");
    expect(link?.getAttribute("href")).toBe("/recovery/fiscal-conflict");
    expect(link?.textContent?.trim()).toBe("Open recovery");
  },
);

it("a check after a reader timeout that the box then leaves unanswered makes S/101 say the box did not answer", async () => {
  const { el, posts } = await readerTimedOut(false, () => {
    throw new TypeError("Failed to fetch");
  });
  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");

  await press(el, "[data-quiet-pay-card]");

  await vi.waitFor(() => expect(dialog(el)?.refusal?.code).toBe("unread"));
  expectCheck(posts);
  await flush(el);
  expect(inDialog(el, "[data-quiet-pay-amount]")?.textContent).toContain(money("52.00"));
  expect(windowOf(el)!.error).toBe("sale.unconfirmed");
  await closeBillPay(el);
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  await reopen(el);
  expect(windowOf(el)!.error).toBe("sale.unconfirmed");
});

it("a lost Charge releases the bill and Back clears its warning", async () => {
  const { el, posts } = await findBill([
    lostReply,
    refusal("server.internal", 500),
    () => json({ outcome: "not_received" }),
    () => receivedCard("reader"),
  ]);
  await payWith(el, "card");
  await vi.waitFor(() =>
    expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed")),
  );
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => redLine(dialog(el)!)).toBe("Payment request failed.");
  expect(posts[2]?.body).toEqual({ closeIfMissing: true });
  expect(offered(dialog(el)!)).toEqual(["on", "on", "on"]);
  await closeBillPay(el);
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  expect(windowOf(el)!.error).not.toBe("sale.unconfirmed");
  await payWith(el, "card");
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts[3]!.body!.submissionId).not.toBe(posts[0]!.body!.submissionId);
});

it("a reader send with no answer from the box marks the bill: Pay and the window say the payment is unconfirmed, and the next Check again looks up the same submission", async () => {
  const { el, posts } = await findBill([
    () => {
      throw new TypeError("Failed to fetch");
    },
    refusal("server.internal", 500),
    () => receivedCard("reader"),
  ]);
  await payWith(el, "card");
  await vi.waitFor(() =>
    expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed")),
  );
  await press(el, "[data-pay-back]");
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  await flush(el);
  expect(windowOf(el)!.error).toBe("sale.unconfirmed");
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());

  await reopen(el);

  expect(windowOf(el)!.error).toBe("sale.unconfirmed");
  await openCollectionPay(el);
  await press(el, "[data-pay-confirm]");
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(3);
  expectCheck(posts, 1, true);
  expectCheck(posts, 2, true);
});

it("a reader send the box answers with a server error marks the bill: Pay says the payment is unconfirmed and takes only Check again on the locked confirmation, and Check again looks up the same submission", async () => {
  const { el, posts } = await findBill([
    refusal("server.internal", 500),
    () => receivedCard("reader"),
  ]);
  const shown = await payWith(el, "card");
  await vi.waitFor(() =>
    expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed")),
  );
  await flush(el);
  expect(inDialog(el, "[data-pay-confirm]")?.textContent?.trim()).toBe(t("bill_pay.recheck"));
  expect(offered(shown)).toEqual(["none", "none", "none"]);
  expect(redLine(windowOf(el)!)).toBe(t("deferred_close.payment_unconfirmed"));

  await press(el, "[data-pay-confirm]");

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(2);
  expectCheck(posts, 1, true);
});

it("a reader payment the box takes for less than the bill owes refreshes the bill behind Pay before Back", async () => {
  const { el, api } = await findBill([
    () =>
      json({
        outcome: "received",
        payment: cardPaymentOf({ applied: "20.00", entry: "reader" }),
        balance: { ...owing, received: "20.00", outstanding: "32.00" },
      }),
  ]);
  await openCollectionPay(el);
  const reads = vi.mocked(api.getFindBill).mock.calls.length;

  await takeBillPaymentFromDialog(el);

  await vi.waitFor(() => expect(vi.mocked(api.getFindBill).mock.calls.length).toBe(reads + 1));
  expect(dialog(el)).not.toBeNull();
  await closeBillPay(el);
  expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52");
  expect(ticket(el)).toBeNull();
});

it.each([
  [
    "the reader is not set up for this device",
    "no",
    "device.forbidden_action",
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
    "bill.payments_received",
    refusal("bill.payments_received", 409),
  ],
])(
  "a reader send refused because %s keeps Pay open with that refusal; the bill is read again: %s",
  async (_cause, rereads, code, answer) => {
    const { el, api, posts } = await findBill([answer]);
    const shown = await openCollectionPay(el);
    const reads = vi.mocked(api.getFindBill).mock.calls.length;

    await takeBillPaymentFromDialog(el);

    await vi.waitFor(() => expect(shown.refusal?.code).toBe(code));
    await flush(el, 6);
    expect(dialog(el)).toBe(shown);
    if (code === "device.forbidden_action")
      expect(redLine(shown)).toBe(t("card_reader.not_set_up"));
    if (code === "bill.payments_received")
      expect(redLine(shown)).toBe(t("bill.pay_with_bill_payments"));
    expect(vi.mocked(api.getFindBill).mock.calls.length).toBe(
      rereads === "yes" ? reads + 1 : reads,
    );
    expect(ticket(el)).toBeNull();
    expect(payments(posts)).toHaveLength(1);
  },
);

it("a reader send refused because the device no longer holds the reader keeps Pay open, says so on the reader and reads the equipment again", async () => {
  const getDeviceEquipment = vi
    .fn()
    .mockResolvedValue(equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" })));
  const { el } = await findBill([refusal("reader.not_held", 409)], {}, { getDeviceEquipment });
  const shown = await openCollectionPay(el);
  const reads = getDeviceEquipment.mock.calls.length;

  await takeBillPaymentFromDialog(el);

  await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalledTimes(reads + 1));
  await flush(el);
  expect(dialog(el)).toBe(shown);
  expect(shown.refusal).toBeNull();
  await expect
    .element(page.getByText(t("bill_pay.reader_not_held")), { timeout: 2000 })
    .toBeVisible();
});

it("asks about the Counter order when Find a bill opens Pay directly", async () => {
  const row = { ...found, partyId: null, tables: [], pendingReader: true, collectionStatus: null };
  const { el } = await findBill(
    [refusal("copied_bill.unanswered", 409, { workingOrderId: "wo-52" })],
    {},
    {
      listOnly: true,
      retrieveWorkingOrder: copiedOrder,
      getFindBill: vi.fn().mockResolvedValue(row),
    },
  );
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await vi.waitFor(() => expect(dialog(el)).toBeTruthy());
  await takeCash(el, { tendered: "60.00" });
  await vi.waitFor(() =>
    expect(
      el
        .shadowRoot!.querySelector("till-copied-bill-dialog")
        ?.shadowRoot?.querySelector("[data-copied-heading]")?.textContent,
    ).toBe("Has this order been paid?"),
  );
  expect(
    el
      .shadowRoot!.querySelector("till-copied-bill-dialog")
      ?.shadowRoot?.querySelector(".order-info")?.textContent,
  ).toBe("No. 101 · Counter · €52.00");
});

it("asks about the Counter order when cash is refused in Find a bill", async () => {
  const { el } = await findBill(
    [refusal("copied_bill.unanswered", 409, { workingOrderId: "wo-52" })],
    {},
    {
      retrieveWorkingOrder: copiedOrder,
      getFindBill: vi.fn().mockResolvedValue({ ...found, partyId: null, tables: [] }),
    },
  );
  await payWith(el, "cash");
  await vi.waitFor(() =>
    expect(
      el
        .shadowRoot!.querySelector("till-copied-bill-dialog")
        ?.shadowRoot?.querySelector("[data-copied-heading]")?.textContent,
    ).toBe("Has this order been paid?"),
  );
  expect(
    el
      .shadowRoot!.querySelector("till-copied-bill-dialog")
      ?.shadowRoot?.querySelector(".order-info")?.textContent,
  ).toBe("No. 101 · Counter · €52.00");
});

it.each([
  ["Charge on the reader", "card"],
  ["Cash", "cash"],
  ["Other card machine", "manual"],
] as const)(
  "%s refused for a copied bill nobody has answered closes Pay and asks whether the table paid",
  async (_way, method) => {
    const { el } = await findBill(
      [refusal("copied_bill.unanswered", 409, { workingOrderId: "wo-52" })],
      {},
      { retrieveWorkingOrder: copiedOrder },
    );
    await payWith(el, method);

    await vi.waitFor(() => expect(dialog(el)).toBeNull());
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull(),
    );
    expect(
      el
        .shadowRoot!.querySelector("till-copied-bill-dialog")
        ?.shadowRoot?.querySelector(".order-info")?.textContent,
    ).toBe("No. 101 · T9 · €52.00");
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
    "Other card machine with no machines listed",
    { method: "manual", externalRef: " op-9 " },
    { entry: "manual", externalProvider: "other", externalRef: "op-9" },
    ["otherCardMachineId", "externalMachine"],
  ],
] as const)("%s sends only what Pay was given", async (_way, detail, sent, absent) => {
  const { el, posts } = await findBill([() => receivedCard(sent.entry)], {
    otherCardMachines:
      "otherCardMachineId" in detail ? [{ id: "m-1", name: "BBVA", paysInto: "other" }] : [],
  });
  const shown = await openCollectionPay(el);

  if (detail.method === "card") {
    await readyBillCharge(el);
    emit(shown, "bill-pay-confirm", { quote: shown.checkedQuote });
  } else {
    await choosePayMethod(el, "manual");
    if ("externalRef" in detail) await type(el, "externalRef", detail.externalRef);
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    await takeBillPaymentFromDialog(el);
  }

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
  expect(dialog(el)).toBeNull();
});

const unconfirmedClock: StaffNotice = {
  owner: "box-clock",
  key: "clock.unconfirmed",
  code: "clock.unconfirmed",
  severity: "error",
  params: { agreed: 1, cause: "start" },
};

it("Pay does not open while the box waits for its time to be confirmed, and the paused notice shows instead", async () => {
  let notices: StaffNotice[] = [];
  const getDeviceEquipment = vi.fn(async () => ({ roles: [], notices }));
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const { el } = await findBill([], {}, { getDeviceEquipment });
  notices = [unconfirmedClock];
  await vi.advanceTimersByTimeAsync(15_000);
  await flush(el);

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });
  await flush(el);

  expect(pay(el)).toBeNull();
  expect(dialog(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).not.toBeNull();
});

it("Charge after the till's box connection was replaced sends nothing through the new one", async () => {
  const { el, posts } = await findBill([() => receivedCard("reader")]);
  const shown = await openCollectionPay(el);
  el.api = { ...el.api } as TillApi;
  await flush(el);
  expect(dialog(el)).toBe(shown);

  await takeBillPaymentFromDialog(el);
  await flush(el, 6);

  expect(posts).toEqual([]);
  expect(ticket(el)).toBeNull();
});

it("a second press while a payment from Pay is out sends nothing more", async () => {
  let answer!: (response: Response) => void;
  const { el, posts } = await findBill([() => new Promise<Response>((done) => (answer = done))]);
  await openCollectionPay(el);
  await type(el, "tendered", "60.00");
  const charge = inDialog(el, "[data-pay-continue]")!;
  await expect.poll(() => charge.disabled).toBe(false);

  charge.click();
  await vi.waitFor(() => expect(posts).toHaveLength(1));
  charge.click();
  await flush(el);

  expect(posts).toHaveLength(1);
  answer(await receivedCash());
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(1);
});

it.each(["cash", "card"] as const)(
  "%s on a bill read without its table's edit details sends nothing and says the bill is out of date",
  async (method) => {
    const { el, posts } = await findBill(
      [],
      {},
      { getFindBill: vi.fn().mockResolvedValue({ ...found, edit: null }) },
    );
    const shown = await openCollectionPay(el);
    if (method === "cash") {
      await takeCash(el, { tendered: "60.00" });
      await expect.poll(() => shown.refusal?.code).toBe("draft.out_of_date");
    } else {
      await expect.poll(() => shown.checkedQuote?.refusal?.code).toBe("draft.out_of_date");
      expect(inDialog(el, "[data-quiet-pay-card]")?.disabled).toBe(true);
    }
    await expect.element(page.getByText(codeMessage("draft.out_of_date"))).toBeVisible();
    expect(posts).toEqual([]);
    expect(dialog(el)).toBe(shown);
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

  const shown = await openCollectionPay(el);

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
  await payWith(el, "card");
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

it.each([true, false])(
  "Cash refused because the bill's invoice changed retries with the new customer (window: %s)",
  async (withWindow) => {
    const row = withWindow ? found : { ...found, collectionStatus: null };
    const getFindBill = vi.fn().mockResolvedValue(row);
    const { el, api, posts } = await findBill(
      [refusal("invoice.choice_changed", 409), receivedCash],
      {},
      { getFindBill, listOnly: !withWindow },
    );
    if (withWindow) await openCollectionPay(el);
    else {
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
      await expect.poll(() => dialog(el)?.busy).toBe(false);
    }
    const shown = dialog(el)!;
    getFindBill.mockResolvedValue({
      ...row,
      invoiceType: "F1",
      recipient: { taxId: "B12345674", legalName: "Harbour Foods SL" },
      edit: { ...found.edit, editorVersion: 5 },
    });
    const reads = vi.mocked(api.getFindBill).mock.calls.length;

    await takeCash(el, { tendered: "60.00" });

    await vi.waitFor(() => expect(shown.refusal?.code).toBe("invoice.choice_changed"));
    await vi.waitFor(() => expect(vi.mocked(api.getFindBill).mock.calls.length).toBe(reads + 1));
    expect(dialog(el)).toBe(shown);
    expect(ticket(el)).toBeNull();
    await takeCash(el, { tendered: "60.00" });
    expect(posts.map((post) => post.body)).toMatchObject([
      { shownInvoice: null, expectedEdit: { editorVersion: 4 } },
      { shownInvoice: { taxId: "B12345674" }, expectedEdit: { editorVersion: 5 } },
    ]);
    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  },
);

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
] as const)(
  "%s, answered after the window closed, shows nothing then or when S/101 is opened again",
  async (_answer, detail, response) => {
    let answer!: (response: Response) => void;
    const { el, posts } = await findBill(
      [() => new Promise<Response>((done) => (answer = done))],
      {},
      { retrieveWorkingOrder: copiedOrder },
    );
    await payWith(el, detail.method);
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    emit(windowOf(el)!, "find-bill-close");
    await vi.waitFor(() => expect(windowOf(el)).toBeNull());

    answer(await response());
    await flush(el, 8);

    expect(ticket(el)).toBeNull();
    expect(pay(el)).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-copied-bill-dialog")).toBeNull();
    await reopen(el);
    await flush(el);
    expect(pay(el)).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(windowOf(el)!.error).toBeUndefined();
  },
);

it("Confirm payment refused before the box's payment route ran, after the first send got no answer, still says the payment is unconfirmed", async () => {
  const { el, posts } = await findBill([
    () => {
      throw new TypeError("Failed to fetch");
    },
    refusal("server.internal", 500),
    refusal("handover.stepping_down", 503),
  ]);
  const first = await payWith(el, "cash");
  await expect.poll(() => first.confirmationLocked).toBe(true);
  await press(el, "[data-pay-back]");
  await expect.poll(() => dialog(el)).toBeNull();
  const shown = await openCollectionPay(el);

  await press(el, "[data-pay-confirm]");

  await expect.poll(() => posts).toHaveLength(3);
  await expect.poll(() => shown.busy).toBe(false);
  expect(posts[1]).toEqual(posts[0]);
  expect(posts[2]).toEqual(posts[0]);
  expect(redLine(shown)).toBe(t("bill_pay.unconfirmed"));
  expect(shown.confirmationLocked).toBe(true);
  expect(ticket(el)).toBeNull();
});

const amountOn = (shown: Element) =>
  shown.shadowRoot!.querySelector("[data-quiet-pay-amount]")?.textContent;

it.each(["reader", "cash", "manual", "manual at table"] as const)(
  "%s shows €32 after another till takes €20 and never sends the stale amount",
  async (source) => {
    const way = source === "manual at table" ? "manual" : source;
    const payment =
      way === "cash"
        ? paymentOf({ applied: "32.00", tendered: "40.00", change: "8.00" })
        : cardPaymentOf({ applied: "32.00", entry: way });
    const getFindBill = vi.fn().mockResolvedValue(found);
    const { el, posts, api } = await findBill(
      [() => json({ outcome: "received", payment, balance: settled, invoice: invoiceOf("52.00") })],
      { otherCardMachines: [{ id: "m-1", name: "BBVA", paysInto: "other" }] },
      { getFindBill },
    );
    const shown = await openCollectionPay(el);
    await expect.poll(() => amountOn(shown)).toBe(money("52.00"));
    if (way === "cash") await type(el, "tendered", "60.00");
    if (way === "manual") await type(el, "externalRef", "op-7");
    if (way === "reader") await readyBillCharge(el);
    else await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    getFindBill.mockClear();
    getFindBill.mockResolvedValue({
      ...partPaid("32.00"),
      collectionStatus: source === "manual at table" ? null : found.collectionStatus,
    });
    vi.mocked(api.previewBillPayment).mockImplementation(async (_id, ask) =>
      ask.method === "cash"
        ? cash("32.00", ask.tendered === "60.00" ? "28.00" : "8.00")
        : { kind: "allocated", applied: "32.00", charged: "32.00", tip: "0.00", change: null },
    );

    await takeBillPaymentFromDialog(el);

    await expect.poll(() => shown.refusal?.code).toBe("bill.allocation_changed");
    await expect.poll(() => amountOn(shown)).toBe(money("32.00"));
    expect(posts).toEqual([]);
    expect(ticket(el)).toBeNull();
    expect(dialog(el)).toBe(shown);
    expect(redLine(shown)).toBe(
      way === "manual"
        ? t("tender.owed_changed_manual_card")
        : way === "cash"
          ? t("bill_pay.cash_bill_changed")
          : codeMessage("bill.allocation_changed"),
    );
    if (way === "manual") {
      expect(operationField(shown)).toBeNull();
      expect(offered(shown)).toEqual(["on", "on", "on"]);
      if (source === "manual at table") {
        await closeBillPay(el);
        await expect.poll(() => windowOf(el)?.bill?.stillOwed).toBe("32.00");
        expect(windowOf(el)?.shadowRoot?.textContent).toContain(money("32.00"));
        expect(getFindBill).toHaveBeenCalledExactlyOnceWith("wo-52", expect.anything());
        expect(posts).toEqual([]);
        return;
      }
      await openOtherCard(shown);
      expect(operationField(shown)!.value).toBe("");
    }

    if (way === "cash") await type(el, "tendered", "40.00");
    if (way === "manual") await type(el, "externalRef", "op-7");
    if (way !== "reader")
      await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    await takeBillPaymentFromDialog(el);

    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toMatchObject(
      way === "cash"
        ? { method: "cash", tendered: "40.00", applied: "32.00" }
        : { method: "card", entry: way, applied: "32.00" },
    );
  },
);

const settledElsewhere = {
  ...found,
  orderStatus: "settled",
  collectionStatus: null,
  state: "paid-not-handed-over",
  paid: "52.00",
  stillOwed: "0.00",
};

it("reader preview refused on a settled bill without a window returns to the list without charging", async () => {
  const row = { ...found, collectionStatus: null };
  const getFindBill = vi.fn().mockResolvedValue(row);
  const { el, api, posts } = await findBill([], {}, { getFindBill, listOnly: true });
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  expect(windowOf(el)).toBeNull();
  await readyBillCharge(el);
  getFindBill.mockRejectedValue({ code: "working_order.not_found", status: 404 });
  vi.mocked(api.previewBillPayment).mockRejectedValue({
    code: "working_order.not_open",
    status: 409,
  });
  await takeBillPaymentFromDialog(el);
  await expectRefusal(el, t("tender.owed_changed"));
  expect([dialog(el), ticket(el)]).toEqual([null, null]);
  expect(posts).toEqual([]);
});

it("a bill still owing after not_open keeps the edit Ana saw on retry", async () => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el, api, posts } = await findBill([receivedCash], {}, { getFindBill });
  const shown = await openCollectionPay(el);
  await type(el, "tendered", "60.00");
  getFindBill.mockClear();
  getFindBill.mockResolvedValue({ ...found, edit: { ...found.edit, editorVersion: 5 } });
  vi.mocked(api.previewBillPayment).mockRejectedValueOnce({
    code: "working_order.not_open",
    status: 409,
  });
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => shown.refusal?.code).toBe("working_order.not_open");
  await expect.poll(() => getFindBill.mock.calls.length).toBe(1);
  await flush(el);
  await takeCash(el, { tendered: "60.00" });
  await expect.poll(() => ticket(el)).not.toBeNull();
  expect(posts.map(({ body }) => body)).toMatchObject([{ expectedEdit: { editorVersion: 4 } }]);
});

it.each([
  ["cash", "preview", "paid"],
  ["manual", "preview", "paid"],
  ["cash", "take", "paid"],
  ["manual", "take", "paid"],
  ["cash", "preview", "gone"],
  ["manual", "take", "gone"],
  ["cash", "take", "cancelled"],
  ["manual", "take", "cancelled"],
  ["manual", "take", "offline"],
  ["cash", "preview", "phone Counter"],
] as const)(
  "a bill settled elsewhere refuses %s at %s (%s) without showing Paid",
  async (method, stage, outcome) => {
    const counter = outcome === "phone Counter";
    const listTransactions = vi.fn().mockResolvedValue(openPage([found]));
    const getBillBalance = vi.fn().mockResolvedValue(owing);
    const getFindBill = vi
      .fn()
      .mockResolvedValue(counter ? { ...found, partyId: null, collectionStatus: null } : found);
    const { el, api, posts } = await findBill(
      stage === "take"
        ? [
            refusal(
              outcome === "cancelled" ? "bill.nothing_outstanding" : "working_order.not_open",
              409,
              { workingOrderId: "wo-52" },
            ),
          ]
        : [],
      { otherCardMachines: [{ id: "m-1", name: "BBVA", paysInto: "other" }] },
      { getFindBill, getBillBalance, listTransactions, smallScreen: counter },
    );
    await openCollectionPay(el);
    if (method === "cash") await type(el, "tendered", "60.00");
    else await type(el, "externalRef", "op-7");
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    getFindBill.mockClear();
    if (outcome === "offline") getFindBill.mockRejectedValue(new TypeError("offline"));
    else if (outcome === "gone") {
      getBillBalance.mockRejectedValue({ code: "working_order.not_found", status: 404 });
      getFindBill.mockRejectedValue({ code: "working_order.not_found", status: 404 });
    } else {
      getBillBalance.mockResolvedValue(settled);
      getFindBill.mockResolvedValue(
        counter ? { ...settledElsewhere, partyId: null } : settledElsewhere,
      );
    }
    if (stage === "preview")
      vi.mocked(api.previewBillPayment).mockRejectedValue({
        code: "working_order.not_open",
        status: 409,
      });

    await takeBillPaymentFromDialog(el);

    await expectRefusal(
      el,
      t(method === "cash" ? "tender.owed_changed" : "tender.owed_changed_manual_card"),
    );
    expect([dialog(el), windowOf(el), ticket(el)]).toEqual([null, null, null]);
    expect(getFindBill).toHaveBeenCalledExactlyOnceWith("wo-52", expect.anything());
    expect(api.getFiledTicket).not.toHaveBeenCalled();
    expect(posts).toHaveLength(stage === "preview" ? 0 : 1);
    if (outcome === "offline") {
      const screen = el.shadowRoot!.querySelector("till-find-bill-screen")!;
      listTransactions.mockResolvedValue(openPage([{ ...found, workingOrderId: "wo-53" }, found]));
      screen.readAgain();
      await expect.poll(() => openBills(el)).toContain("wo-53");
      expect(appRefusal(el)?.textContent).toBe(t("tender.owed_changed_manual_card"));
      getFindBill.mockResolvedValue(found);
      await userEvent.click(pageOf(el)!.querySelector<HTMLElement>('[data-bill="wo-52"]')!);
      await expect.poll(() => windowOf(el)?.bill?.workingOrderId).toBe("wo-52");
    }
  },
);

it("Cash refused twice because the bill changed again says so each time", async () => {
  const { el, api, posts } = await findBill([]);
  const shown = await openCollectionPay(el);
  for (const [owed, change] of [
    ["32.00", "28.00"],
    ["12.00", "48.00"],
  ] as const) {
    await type(el, "tendered", "60.00");
    await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
    vi.mocked(api.previewBillPayment).mockResolvedValue(cash(owed, change));
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => amountOn(shown)).toBe(money(owed));
    expect(redLine(shown)).toBe(t("bill_pay.cash_bill_changed"));
    expect(posts).toEqual([]);
  }
});

async function refusedCashRead() {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el, api } = await findBill([], {}, { getFindBill });
  await openCollectionPay(el);
  await type(el, "tendered", "60.00");
  await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
  vi.mocked(api.previewBillPayment).mockRejectedValue({
    code: "working_order.not_open",
    status: 409,
  });
  return { el, getFindBill };
}

it("keeps the Find a bill payment reread alive through a box restart", async () => {
  const box = stalledBox();
  const { el, getFindBill } = await refusedCashRead();
  getFindBill.mockImplementation(box.api.getFindBill.bind(box.api));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    inDialog(el, "[data-pay-continue]")!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(box.aborted()).toBe(false);
    await vi.advanceTimersByTimeAsync(149_999);
    expect(box.aborted()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(box.aborted()).toBe(true);
    await el.updateComplete;
    expect([dialog(el), windowOf(el)]).toEqual([null, null]);
  } finally {
    vi.useRealTimers();
  }
});

it("a payment not recorded is not said to the next person when the first signs out while the bill is read again", async () => {
  const { el, getFindBill } = await refusedCashRead();
  let answer!: (row: typeof settledElsewhere) => void;
  getFindBill.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const reads = getFindBill.mock.calls.length;

  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(getFindBill.mock.calls.length).toBeGreaterThan(reads));
  await signInAgain(el);
  answer(settledElsewhere);
  await flush(el, 10);

  expect(lock(el)).toBeNull();
  expect(page.getByText(t("tender.owed_changed")).query()).toBeNull();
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
/** Pay's red line as a person reads it, including any additional wording. */
const shownLine = (shown: Element) =>
  shown
    .shadowRoot!.querySelector("wt-form-actions")!
    .shadowRoot!.querySelector('[role="alert"]')!
    .textContent!.replace(/\s+/g, " ")
    .trim();

it.each(["cash", "manual"])(
  "after a reader timeout, Pay over the window shows Check again and no link, and greyed %s sends the box nothing and says why",
  async (way) => {
    const { el, posts } = await readerTimedOut(false);
    await closeBillPay(el);
    const shown = await openCollectionPay(el);
    expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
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

it.each([undefined, "42.00"])(
  "Check again on Pay over the window, answered as still pending, keeps the unconfirmed message after an earlier decline of %s",
  async (failedCountedCard) => {
    const { el, posts } = await findBill(
      [
        () => json(timeoutFor(posts)),
        () => readerAnswer("pending", { ...windowReaderTimeout.balance, payments: [] }),
      ],
      {},
      { getFindBill: vi.fn().mockResolvedValue({ ...found, failedCountedCard }) },
    );
    const shown = await payWith(el, "card");
    await waitForReaderCheck(el);
    const pending = money("52.00");
    expect(inDialog(el, "[data-payment]")?.querySelector("wt-menu-row")?.label).toContain(pending);
    expect(shown.shadowRoot!.textContent).not.toContain(t("bill_pay.recheck_or_manager"));
    await press(el, "[data-quiet-pay-card]");
    await expect.poll(() => posts).toHaveLength(2);
    await expect.poll(() => shown.busy).toBe(false);
    await flush(el);
    expect(inDialog(el, "[data-payment]")?.querySelector("wt-menu-row")?.label).toContain(pending);
    expect(shown.shadowRoot!.textContent).toContain(t("bill_pay.refund_waiting"));
    expectCheck(posts);
    expect(shown.shadowRoot!.querySelector("[data-recovery]")).toBeNull();
  },
);

/** Find a bill with S/101's €52.00 card left pending after Check again and Pay closed. `end` has the
 * box hold that card as `state`, and the bill as `now`. */
async function unsettledCard(
  answers: Parameters<typeof findBill>[0] = [],
  { close = true, counter = false, phone = false, lost = false } = {},
) {
  const balance: BillBalance = { ...owing };
  const row = counter
    ? { ...found, partyId: null, collectionStatus: null, invoiceNumber: null, saleId: undefined }
    : found;
  const getFindBill = vi.fn().mockResolvedValue(row);
  const { el, api, posts } = await findBill(
    [
      ...(lost ? [lostReply, refusal("server.internal", 500)] : [() => json(timeoutFor(posts))]),
      () => readerAnswer("pending", { ...windowReaderTimeout.balance, payments: [] }),
      ...answers,
    ],
    {},
    { boxBalance: balance, getFindBill, smallScreen: phone },
  );
  const first = await payWith(el, "card");
  if (lost) {
    await expect.poll(() => inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
    await press(el, "[data-pay-confirm]");
  } else {
    await waitForReaderCheck(el);
    await press(el, "[data-quiet-pay-card]");
  }
  await expect.poll(() => windowOf(el)?.error).toBe("deferred_close.payment_unconfirmed");
  expect(posts).toHaveLength(lost ? 3 : 2);
  await expect.poll(() => first.busy).toBe(false);
  expectCheck(posts, 1, lost);
  if (lost) expectCheck(posts, 2, true);
  expect(first.shadowRoot!.textContent).toContain(t("bill_pay.refund_waiting"));
  const { submissionId } = payments(posts)[0]!.body as { submissionId: string };
  const end = (state: BillPaymentView["state"], now: Partial<BillBalance> = {}) =>
    Object.assign(balance, owing, now, {
      payments: [
        cardPaymentOf({
          applied: state === "received" ? (now.received ?? "52.00") : "52.00",
          state,
          submissionId,
          ...(state !== "received" && { receivedAt: null }),
        }),
        ...(state === "failed" && now.received
          ? [paymentOf({ id: "cash", applied: now.received, tendered: now.received })]
          : []),
      ],
    });
  end("pending", { reserved: "52.00", outstanding: "0.00" });
  getFindBill.mockResolvedValue({ ...row, collectionStatus: null, pendingReader: true });
  if (close) await closeBillPay(el);
  return { el, api, posts, submissionId, end, getFindBill };
}

it("Back shows the remaining debt after a failed card and cash elsewhere without opening Pay again", async () => {
  const { el, posts, end, getFindBill } = await unsettledCard([], { close: false });
  getFindBill.mockResolvedValue({
    ...found,
    state: "part-paid",
    paid: "20.00",
    stillOwed: "32.00",
  });
  end("failed", { received: "20.00", outstanding: "32.00" });
  await closeBillPay(el);
  await expect.poll(() => windowOf(el)?.bill?.stillOwed).toBe("32.00");
  expect(windowLine(el)).toBe(codeMessage("bill.allocation_changed"));
  expect(posts).toHaveLength(2);
});

it("Back closes a bill settled by the reader without opening Pay again", async () => {
  const { el, api, posts, end, getFindBill } = await unsettledCard([], { close: false });
  api.printReceipt = vi.fn().mockResolvedValue(undefined);
  getFindBill.mockRejectedValue({ code: "working_order.not_found", status: 404 });
  end("received", settled);
  await closeBillPay(el);
  await expect.poll(() => windowOf(el)).toBeNull();
  expect(api.printReceipt).toHaveBeenCalledWith("wo-52", OWED_PRINT);
  expect(posts).toHaveLength(2);
});

it("Check again on a placed Counter order on a phone, then Back and Pay after settlement requests the owed receipt", async () => {
  const { el, api, posts, end } = await unsettledCard([], { counter: true, phone: true });
  expect(windowOf(el)?.bill?.stillOwed).toBe("52.00");
  api.printReceipt = vi.fn().mockResolvedValue(undefined);
  end("received", settled);
  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });
  await expect.poll(() => windowOf(el)).toBeNull();
  expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", OWED_PRINT);
  expect(posts).toHaveLength(2);
});

it("Back after the open Pay learns of a decline clears the unanswered warning", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const { el, end, getFindBill } = await unsettledCard([], { close: false, phone: true });
  end("failed");
  getFindBill.mockResolvedValue(found);
  await vi.advanceTimersByTimeAsync(5000);
  await expect.poll(() => dialog(el)?.balance?.payments[0]?.state).toBe("failed");
  await closeBillPay(el);
  expect(windowLine(el)).toBe("");
});

it("Back leaves the list with a read error when the box cannot answer", async () => {
  const { el, getFindBill } = await unsettledCard([], { close: false });
  getFindBill.mockRejectedValue(new TypeError("Failed to fetch"));
  await closeBillPay(el);
  await expect.poll(() => windowOf(el)).toBeNull();
  expect(appText(el)).toContain(t("held.open_failed"));
});

it("Pay opened again on a card the box still holds as pending keeps only Check again, and the unconfirmed message", async () => {
  const { el, end } = await unsettledCard();
  end("pending", { reserved: "52.00", outstanding: "0.00" });

  const again = await openCollectionPay(el);

  await flush(el);
  const gap = getComputedStyle(inDialog(el, ".payments")!);
  expect([gap.marginTop, gap.marginBottom]).toEqual(["8px", "16px"]);
  expect(amountOn(again)).toBe(money("52.00"));
  expect(inDialog(el, "[data-quiet-pay-tip], [data-quiet-pay-way]")).toBeNull();
  expect(offered(again)).toEqual(["on", "greyed", "greyed"]);
  expect(again.shadowRoot!.textContent).toContain(t("bill_pay.refund_waiting"));
});

it("Pay opened again once the box has ended the card as not taken offers every way, and Charge sends a new payment", async () => {
  const { el, posts, submissionId, end } = await unsettledCard([() => receivedCard("reader")]);
  end("failed");

  const again = await openCollectionPay(el);

  await vi.waitFor(() => expect(offered(again)).toEqual(["on", "on", "on"]));
  expect(again.refusal).toBeNull();
  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(payments(posts)).toHaveLength(3));
  expect(payments(posts)[2]!.body!.submissionId).not.toBe(submissionId);
});

it.each(["failed", "received"] as const)(
  "Pay opened again after the card is %s and the bill is settled",
  async (state) => {
    const { el, posts, end } = await unsettledCard();
    end(state, { status: "settled", received: "52.00", outstanding: "0.00" });

    emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

    await vi.waitFor(() => expect(windowOf(el)).toBeNull());
    expect(dialog(el)).toBeNull();
    expect(payments(posts)).toHaveLength(2);
  },
);

it.each(["failed", "received"] as const)(
  "Pay opened again after the card is %s and €32 remains",
  async (state) => {
    const { el, api, end, getFindBill } = await unsettledCard();
    end(state, { received: "20.00", outstanding: "32.00" });
    getFindBill.mockResolvedValue({ ...found, stillOwed: "32.00" });

    vi.mocked(api.previewBillPayment).mockResolvedValue({
      kind: "allocated",
      applied: "32.00",
      tip: "0.00",
      charged: "32.00",
      change: null,
    });
    emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

    await vi.waitFor(() => expect(windowOf(el)?.bill?.stillOwed).toBe("32.00"));
    expect(dialog(el)).toBeNull();
    const again = await openCollectionPay(el);
    await expect.poll(() => again.balance?.outstanding).toBe("32.00");
    await expect.poll(() => amountOn(again)).toBe(money("32.00"));
    expect(offered(again)).toEqual(["on", "on", "on"]);
  },
);

/** The red line over the buttons of Find a bill's window. */
const windowLine = (el: TillApp) =>
  windowOf(el)!
    .shadowRoot!.querySelector("wt-form-actions")!
    .shadowRoot!.querySelector('[role="alert"]')
    ?.textContent.trim() ?? "";

it.each(["failed", "received"] as const)(
  "reopening Pay reports the earlier card as %s in the changed bill window and leaves Pay without a refusal",
  async (state) => {
    const { el, end, getFindBill } = await unsettledCard();
    end(state, { received: "20.00", outstanding: "32.00" });
    getFindBill.mockResolvedValue({ ...found, stillOwed: "32.00" });

    emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

    await vi.waitFor(() => expect(windowOf(el)?.bill?.stillOwed).toBe("32.00"));
    if (state === "failed") {
      await expect.poll(() => windowLine(el)).toContain(codeMessage("bill.allocation_changed"));
      expect(windowLine(el)).toContain(earlierDecline());
    } else {
      await expect
        .poll(() => windowOf(el)!.shadowRoot!.querySelector("[data-pay-notice]")?.textContent)
        .toContain(t("bill_pay.late_received").replace("{amount}", money("20.00")));
      expect(windowLine(el)).toBe("");
    }
    expect((await openCollectionPay(el)).refusal).toBeNull();
  },
);

it("Pay closing on another amount, the bill then read as owing what it did, leaves its window saying nothing", async () => {
  const { el, end, getFindBill } = await unsettledCard();
  end("failed", { received: "20.00", outstanding: "32.00" });
  getFindBill.mockResolvedValue(found).mockClear();

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

  await vi.waitFor(() => expect(getFindBill).toHaveBeenCalled());
  await vi.waitFor(() => expect(windowOf(el)).not.toBeNull());
  await flush(el);
  await expect.poll(() => dialog(el)).toBeNull();
  await expect.poll(() => windowLine(el)).toBe("");
});

function previewCard(api: TillApi, amount: string) {
  vi.mocked(api.previewBillPayment).mockResolvedValue({
    kind: "allocated",
    applied: amount,
    charged: amount,
    tip: "0.00",
    change: null,
  });
}

describe.each([
  { outcome: "declined", said: "bill_pay.card_declined" },
  { outcome: "network_unavailable", said: "bill_pay.payment_failed" },
] as const)("Check again on Pay over the window answers $outcome", ({ outcome, said }) => {
  it.each(["32.00", "52.00"])(
    "shows the balance of %s and the reader result",
    async (stillOwed) => {
      const getFindBill = vi.fn().mockResolvedValue(found);
      const { el, posts, api } = await findBill(
        [
          () => json(timeoutFor(posts)),
          () =>
            readerAnswer(
              outcome,
              stillOwed === "52.00" ? owing : { ...owing, received: "20.00", outstanding: "32.00" },
            ),
        ],
        {},
        { getFindBill },
      );
      const shown = await openCollectionPay(el);
      const charge = cardLabel(shown);
      await takeBillPaymentFromDialog(el);
      await waitForReaderCheck(el);
      getFindBill.mockClear().mockResolvedValue({ ...found, stillOwed });
      previewCard(api, stillOwed);
      await press(el, "[data-quiet-pay-card]");
      await expect.poll(() => posts).toHaveLength(2);
      await expect.poll(() => shown.busy).toBe(false);
      await flush(el);
      expectCheck(posts);
      expect(getFindBill).not.toHaveBeenCalled();
      expect(shown.balance?.outstanding).toBe(stillOwed);
      expect.soft(amountOn(shown)).toBe(money(stillOwed));
      expect
        .soft(shownLine(shown))
        .toBe(
          stillOwed === "32.00" ? `${t(said)} ${codeMessage("bill.allocation_changed")}` : t(said),
        );
      if (stillOwed === "52.00")
        expect(cardLabel(shown)).toBe(outcome === "declined" ? t("bill_pay.retry") : charge);
    },
  );
});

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
    if (unread)
      api.getBillBalance = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue({ ...owing, outstanding: stillOwed });
    else if (stillOwed === found.stillOwed) api.getBillBalance = async () => owing;
    return partPaid(stillOwed);
  });

  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });

  await expect.poll(() => [pay(el), windowOf(el)]).toEqual([null, null]);
  await expect.poll(() => contribution(el)?.amount).toBe(unread ? "" : stillOwed);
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

it("retries the part payment balance when the bill is back at its table", async () => {
  const el = await backAtItsTable("32.00", { unread: true });

  const panel = () => contribution(el)?.shadowRoot?.querySelector("[data-first-read-failed]");
  await expect.poll(() => panel()?.textContent).toContain(t("server.none_answering"));
  expect(contributionLine(el)).toBe("");
  panel()!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(() => contribution(el)?.amount).toBe("32.00");
  expect(panel()).toBeNull();
  await flush(el);
  expect(contributionLine(el)).not.toContain(codeMessage("bill.allocation_changed"));
});

it.each([
  ["declined", "32.00", "bill_pay.card_declined"],
  ["network_unavailable", "32.00", "bill_pay.card_unreachable"],
  ["declined", "52.00", "bill_pay.card_declined"],
] as const)("direct card %s keeps the reader message at %s", async (outcome, stillOwed, said) => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el, api, posts } = await findBill(
    [
      () => {
        previewCard(api, stillOwed);
        return readerAnswer(
          outcome,
          stillOwed === "52.00" ? owing : { ...owing, received: "20.00", outstanding: "32.00" },
        );
      },
    ],
    {},
    { getFindBill },
  );
  const shown = await openCollectionPay(el);
  await readyBillCharge(el);
  getFindBill.mockClear().mockResolvedValue(partPaid(stillOwed));
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => shown.busy).toBe(false);
  await flush(el);
  expect(posts).toHaveLength(1);
  expect(getFindBill).not.toHaveBeenCalled();
  expect.soft(amountOn(shown)).toBe(money(stillOwed));
  expect(shownLine(shown)).toBe(
    stillOwed === "32.00" ? `${t(said)} ${codeMessage("bill.allocation_changed")}` : t(said),
  );
});

it("a reader timeout whose check the reader then declines leaves S/101 reading as unconfirmed no longer, and Pay offers every way again", async () => {
  const { el, posts } = await findBill([
    () => json(timeoutFor(posts)),
    () => readerAnswer("declined"),
  ]);
  const shown = await payWith(el, "card");
  await waitForReaderCheck(el);
  await press(el, "[data-quiet-pay-card]");
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("declined"));
  expectCheck(posts);
  await flush(el);
  expect(offered(shown)).toEqual(["on", "on", "on"]);
  expect(shown.shadowRoot!.querySelector("[data-quiet-pay-card]")!.textContent!.trim()).toBe(
    t("bill_pay.retry"),
  );
  await closeBillPay(el);
  await closeWindow(el);
  await reopen(el);
  await flush(el);
  expect(windowOf(el)!.error).toBeUndefined();
  expect(redLine(await openCollectionPay(el))).toBe("");
});

it.each([true, false])("changed debt after a refused card (bill readable %s)", async (readable) => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const boxBalance = { ...owing };
  const { el, api, posts } = await findBill(
    [
      () => {
        previewCard(api, "32.00");
        return refusal("bill.payments_received", 409)();
      },
    ],
    {},
    { getFindBill, boxBalance },
  );
  const shown = await openCollectionPay(el);
  await readyBillCharge(el);
  Object.assign(boxBalance, { received: "20.00", outstanding: "32.00" });
  getFindBill.mockClear();
  if (readable) getFindBill.mockResolvedValue(partPaid("32.00"));
  else getFindBill.mockRejectedValue(new TypeError("Failed to fetch"));
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => shown.busy).toBe(false);
  await flush(el);
  expect(posts).toHaveLength(1);
  expect.soft(getFindBill).toHaveBeenCalledTimes(1);
  if (readable) {
    expect(amountOn(shown)).toBe(money("32.00"));
    expect(shownLine(shown)).toBe(t("bill.pay_with_bill_payments"));
  } else {
    expect(windowOf(el)).toBeNull();
    expect(dialog(el)).toBeNull();
  }
});

it("the Demo card reader's No answer choice on Pay over the window goes to the box, and Check again looks up the same payment", async () => {
  const { el, posts } = await findBill(
    [() => json({ ...timeoutFor(posts), outcome: "pending" }), () => receivedCard("reader")],
    { cardProvider: "simulator", activeReaders: [], defaultReaderId: null },
  );
  const shown = await payWith(el, "card");
  expect(posts).toEqual([]);
  await press(el, "[data-demo-reader-attempting]");
  await expect
    .poll(() => inDialog(el, "[data-quiet-pay-card]")?.textContent?.trim())
    .toBe(t("bill_pay.recheck"));
  expect(posts[0]!.body).toMatchObject({ entry: "reader", simulationOutcome: "attempting" });
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  expect(shown.shadowRoot!.querySelector("[data-recovery]")).toBeNull();
  await press(el, "[data-quiet-pay-card]");
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(2);
  expectCheck(posts);
});

async function refusedReaderCheck(code: string, ...answers: Parameters<typeof findBill>[0]) {
  const { el, posts, api } = await readerTimedOut(
    false,
    () => json({ error: { code } }, 409),
    ...answers,
  );
  await press(el, "[data-quiet-pay-card]");
  await expect.poll(() => dialog(el)?.refusal?.code).toBe(code);
  expect(posts).toHaveLength(2);
  expectCheck(posts);
  expect(inDialog(el, "[data-quiet-pay-amount]")?.textContent).toContain(money("52.00"));
  const shown = dialog(el)!;
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  expect(inDialog(el, "[data-quiet-pay-card]")?.textContent?.trim()).toBe(t("bill_pay.recheck"));
  return { el, posts, api, shown };
}

it("after a reader timeout whose check the box refuses as already in progress, a declined second check gives Pay every way back and S/101 reads as unconfirmed no longer", async () => {
  const { el, posts, api, shown } = await refusedReaderCheck("reader.payment_in_progress", () =>
    readerAnswer("declined"),
  );
  vi.mocked(api.getFindBill).mockResolvedValue(found);
  vi.mocked(api.getBillBalance).mockResolvedValue(owing);
  await press(el, "[data-quiet-pay-card]");
  await expect.poll(() => shown.refusal?.code).toBe("declined");
  expectCheck(posts, 2);
  await flush(el);
  expect(offered(shown)).toEqual(["on", "on", "on"]);
  await closeBillPay(el);
  await closeWindow(el);
  await reopen(el);
  await flush(el);
  expect(windowOf(el)!.error).toBeUndefined();
});

it.each(["reader.payment_in_progress", "reader.not_held"])(
  "after a reader timeout whose check the box refuses with %s, closing Pay leaves the window still saying the card reader did not answer",
  async (code) => {
    const { el } = await refusedReaderCheck(code);
    await closeBillPay(el);
    expect(redLine(windowOf(el)!)).toBe(t("find_bill.reader_unanswered"));
    const shown = await openCollectionPay(el);
    expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
    expect(cardLabel(shown)).toBe(t("bill_pay.recheck"));
  },
);

const lostReply = () => {
  throw new TypeError("Failed to fetch");
};

it.each([
  ["got no reply from the box", true],
  ["the reader did not answer", false],
] as const)(
  "after a Charge that %s, a check the box answers as still pending keeps €52 held, warns on Back and leaves only Check again on reopening",
  async (_, lost) => {
    const { el, posts } = await unsettledCard([], { close: false, lost });
    expect(inDialog(el, "[data-payment]")?.querySelector("wt-menu-row")?.label).toContain(
      money("52.00"),
    );
    expect(dialog(el)!.refusal).toBeNull();
    expect(inDialog(el, "[data-quiet-pay-amount]")?.textContent).toContain(money("52.00"));
    expect(offered(dialog(el)!)).toEqual(["on", "greyed", "greyed"]);
    expect(inDialog(el, "[data-quiet-pay-card]")?.textContent?.trim()).toBe(t("bill_pay.recheck"));
    await closeBillPay(el);
    expect(redLine(windowOf(el)!)).toBe(t("deferred_close.payment_unconfirmed"));
    const again = await openCollectionPay(el);
    expect(redLine(again)).toBe(t("deferred_close.payment_unconfirmed"));
    expect(offered(again)).toEqual(["on", "greyed", "greyed"]);
    expect(cardLabel(again)).toBe(t("bill_pay.recheck"));
    expect(posts).toHaveLength(lost ? 3 : 2);
  },
);

it("a cash payment that got no answer leaves the window saying the box did not answer once Pay is closed", async () => {
  const { el } = await findBill([lostReply, lostReply, lostReply]);
  await payWith(el, "cash");
  await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 5000 }).toBe(true);
  await press(el, "[data-pay-back]");
  await expect.poll(() => dialog(el)).toBeNull();
  await flush(el);

  expect(redLine(windowOf(el)!)).toBe(t("sale.unconfirmed"));
});

async function signInAgain(el: TillApp): Promise<void> {
  emit(shell(el), "logout");
  if (dialog(el)) await discardUnsavedLeave(el);
  else await flush(el);
  await signInLuis(el);
}

async function signInLuis(el: TillApp): Promise<void> {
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
  const retry = deferred<Response>();
  let fail!: (error: Error) => void;
  const getDeviceEquipment = vi.fn().mockResolvedValue({ roles: [], notices: [] });
  const { el, posts } = await findBill(
    [() => new Promise<Response>((_, reject) => (fail = reject)), () => retry.promise],
    {},
    { getDeviceEquipment },
  );
  await payWith(el, "cash");
  await vi.waitFor(() => expect(posts).toHaveLength(1));

  await signInAgain(el);
  emit(shell(el), "find-bill");
  await flush(el);
  await reopen(el);
  await flush(el);
  expect(windowOf(el)!.paymentSending).toBe(true);
  expect(redLine(windowOf(el)!)).toBe("");

  getDeviceEquipment.mockResolvedValue({ roles: [], notices: [diskFullNotice] });
  await pollDiskNotice(el);
  await flush(el);
  expect(el.shadowRoot!.querySelector("wt-stop-screen")).toBeNull();

  fail(new TypeError("Failed to fetch"));
  await vi.waitFor(() => expect(redLine(windowOf(el)!)).toBe(t("sale.unconfirmed")));

  getDeviceEquipment.mockResolvedValue({ roles: [], notices: [] });
  await pollDiskNotice(el);
  await openCollectionPay(el);
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => posts).toHaveLength(2);
  expect(posts[1]).toEqual(posts[0]);
  await expect.poll(() => windowOf(el)?.paymentSending).toBe(true);
  expect(redLine(windowOf(el)!)).toBe("");
  retry.resolve(receivedCash());
  await expect.poll(() => ticket(el)).not.toBeNull();
  expect(posts).toHaveLength(2);
});

it("a late cash refusal releases S/101 for the next person in Find a bill", async () => {
  const answer = deferred<Response>();
  const { el, posts } = await findBill([() => answer.promise]);
  await payWith(el, "cash");
  await expect.poll(() => posts).toHaveLength(1);
  await signInAgain(el);
  emit(shell(el), "find-bill");
  await flush(el);
  await reopen(el);
  await expect.poll(() => windowOf(el)?.paymentSending).toBe(true);
  answer.resolve(refusal("device.forbidden_action", 403)());
  await expect.poll(() => windowOf(el)?.paymentSending).toBe(false);
  await openCollectionPay(el);
  expect(dialog(el)?.confirmationLocked).toBe(false);
  expect(posts).toHaveLength(1);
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
  const collectOrder = vi
    .fn()
    .mockImplementationOnce(() => new Promise<never>((_, reject) => (fail = reject)))
    .mockResolvedValue(invoiceOf("52.00"));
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

  const shown = await openPay(el);
  expect(shown.shadowRoot!.querySelector("wt-dialog")?.heading).toBe(t("action.confirm_payment"));
  expect(shown.shadowRoot!.querySelector("[data-quiet-pay-card]")).toBeNull();
  shown.shadowRoot!.querySelector<HTMLElement>("[data-presented-pay-resend]")!.click();
  await expect.poll(() => ticket(el)).not.toBeNull();
  expect(collectOrder.mock.calls).toEqual([collectOrder.mock.calls[0], collectOrder.mock.calls[0]]);
});

const otherBill = { ...found, workingOrderId: "wo-53", invoiceNumber: "S/102", saleId: "s-102" };

/** Ana's cash for S/101, sent from Pay over Find a bill's window or from its table, is still out
 * when she signs out and Luis signs in. `goThrough` sends the box's answer that it was taken. */
async function cashOutAsAnotherSignsIn(source: "Find a bill" | "the table") {
  let goThrough!: () => void;
  const listTransactions = vi.fn().mockResolvedValue(openPage([waiting]));
  const collectOrder = vi.fn(
    () =>
      new Promise<ReturnType<typeof invoiceOf>>(
        (done) => (goThrough = () => done(invoiceOf("52.00"))),
      ),
  );
  const { el, api } = await findWaiting(
    [() => new Promise<Response>((resolve) => (goThrough = () => resolve(receivedCash())))],
    {
      getBillBalance: vi.fn(async (workingOrderId: string) => ({ ...owing, workingOrderId })),
      listTransactions,
      collectOrder,
      getFindBill: vi.fn(async (id: string) => (id === "wo-53" ? otherBill : waiting)),
    },
  );
  if (source === "Find a bill") {
    await payWith(el, "cash");
    await expect.poll(() => goThrough).toBeDefined();
  } else {
    await closeWindow(el);
    await payWholeAtTable(el, api);
    await vi.waitFor(() => expect(collectOrder).toHaveBeenCalledOnce());
  }
  await signInAgain(el);
  return { el, api, listTransactions, goThrough: () => goThrough() };
}

it.each([
  ["Find a bill", "its window"],
  ["Find a bill", "Pay over its window"],
  ["the table", "its window"],
  ["the table", "Pay over its window"],
] as const)(
  "cash for S/101 from %s that goes through once another person has %s open closes it, shows no Paid and reads the page's lists again, and one Back then leaves the page",
  async (source, shown) => {
    const { el, listTransactions, goThrough } = await cashOutAsAnotherSignsIn(source);
    emit(shell(el), "find-bill");
    await flush(el);
    await reopen(el);
    if (shown === "Pay over its window") {
      if (source === "the table") expect((await openPay(el)).confirmation).toBeDefined();
      else {
        emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });
        await expect.poll(() => dialog(el)?.busy).toBe(true);
      }
    }
    await vi.waitFor(() => expect(openBills(el)).toEqual(["wo-52"]));
    listTransactions.mockResolvedValue(openPage([]));

    goThrough();

    await vi.waitFor(() => expect(windowOf(el)).toBeNull());
    expect(pay(el)).toBeNull();
    expect(dialog(el)).toBeNull();
    await vi.waitFor(() => expect(openBills(el)).toEqual([]));
    expect(ticket(el)).toBeNull();

    history.back();
    await vi.waitFor(() => expect(pageOf(el)).toBeNull());
  },
);

it("cash for S/101 that goes through once another person has Pay open over S/102's window leaves both open and reads the page's lists again", async () => {
  const { el, listTransactions, goThrough } = await cashOutAsAnotherSignsIn("Find a bill");
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
    row: otherBill,
  });
  await expect.poll(() => windowOf(el)?.bill?.workingOrderId).toBe("wo-53");
  const shown = await openCollectionPay(el);
  await vi.waitFor(() => expect(openBills(el)).toEqual(["wo-52"]));
  listTransactions.mockResolvedValue(openPage([otherBill]));

  goThrough();

  await vi.waitFor(() => expect(openBills(el)).toEqual(["wo-53"]));
  await flush(el);
  expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-53");
  expect(dialog(el)).toBe(shown);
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
  expect(shown.busy).toBe(false);
  const refreshed = vi.spyOn(FoundBillOpening.prototype, "refreshPaidBill");
  onTestFinished(() => void refreshed.mockRestore());

  goThrough();

  await expect.poll(() => refreshed).toHaveBeenCalledWith("wo-52");
  await flush(el);
  expect(pay(el)).toBe(shown);
  expect(shown.busy).toBe(false);
  expect(ticket(el)).toBeNull();
});

const closedParty = {
  ...found,
  close: {
    revision: 8,
    total: "52.00",
    invoiceType: "F2" as const,
    recipient: null,
    receiptLanguage: "en",
  },
};
it("Defer payment and Reopen bill are greyed once the reader does not answer, and usable again once it declines", async () => {
  const getFindBill = vi.fn().mockResolvedValue(closedParty);
  const { el, posts, api } = await findBill(
    [() => json(timeoutFor(posts)), () => readerAnswer("declined")],
    { capabilities: [...readerTill.capabilities, "take-orders", "close-deferred"] },
    { getFindBill },
  );
  const greyed = () =>
    ["[data-close-deferred]", "[data-reopen-bill]"].map(
      (tile) =>
        windowOf(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(tile)!
          .disabled,
    );
  expect(greyed()).toEqual([false, false]);
  getFindBill.mockResolvedValue({ ...found, collectionStatus: null, pendingReader: true });
  await payWith(el, "card");
  await waitForReaderCheck(el);
  await closeBillPay(el);
  expect(greyed()).toEqual([true, true]);

  const read = api.getBillBalance.bind(api);
  api.getBillBalance = vi.fn(read).mockResolvedValueOnce(timeoutFor(posts).balance);
  await openCollectionPay(el);
  getFindBill.mockResolvedValue(closedParty);
  await press(el, "[data-quiet-pay-card]");
  await expect.poll(() => posts).toHaveLength(2);
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  expectCheck(posts);
  await closeBillPay(el);
  expect(greyed()).toEqual([false, false]);
  expect(redLine(windowOf(el)!)).toBe("");
});

it("a full disk's stop screen waits while the window says the card reader did not answer, and covers the till once the window closes", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const { el, api } = await readerTimedOut(false);
  const stop = () => el.shadowRoot!.querySelector("wt-stop-screen");
  await closeBillPay(el);

  vi.mocked(api.getDeviceEquipment).mockResolvedValue({ roles: [], notices: [diskFullNotice] });
  await pollDiskNotice(el);
  await flush(el);
  expect(redLine(windowOf(el)!)).toBe(t("find_bill.reader_unanswered"));
  expect(stop()).toBeNull();

  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(stop()).not.toBeNull());
});

it("a Charge that failed to reach the box before any payment was sent leaves Pay offering every way and the window saying nothing of an unconfirmed sale", async () => {
  const { el, posts, api } = await findBill([]);
  const shown = await openCollectionPay(el);
  const preview = vi.mocked(api.previewBillPayment);
  preview.mockClear().mockRejectedValueOnce(new TypeError("Failed to fetch"));

  await takeBillPaymentFromDialog(el);

  await expect.poll(() => preview).toHaveBeenCalled();
  await expect.poll(() => shown.busy).toBe(false);
  await flush(el);
  expect(shown.refusal?.code).toBe("server.internal");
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
      listTransactions: vi.fn().mockResolvedValue(openPage([waiting])),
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

async function payTimedOut(
  apiOver: Record<string, unknown>,
  later: (() => Promise<Response> | Response)[] = [],
) {
  const opened = await findWaiting([() => readerAnswer("timeout"), ...later], apiOver);
  const { el } = opened;
  await closeWindow(el);
  await openTableFour(el, opened.api);
  emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-52" });
  await vi.waitFor(() => expect(pay(el)).not.toBeNull());
  const shown = pay(el)!;
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(shown.refusal?.code).toBe("card_timeout"));
  await flush(el);
  expect(offered(shown)).toEqual(["on", "greyed", "greyed"]);
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  return opened;
}

/** Opens table 4, holding S/101, from the floor. */
async function openTableFour(el: TillApp, api: TillApi): Promise<void> {
  vi.mocked(api.getTablesState).mockResolvedValue([heldTable({ openingBillId: "wo-52" })]);
  vi.mocked(api.getPartyBills).mockResolvedValue([printedAtTable]);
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
): Promise<void> {
  await openTableFour(el, api);
  tableOrder(el).openPay(way);
  await flush(el);
  await skipGuestBill(el);
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
}

it("a reader card for S/101 sent from Find a bill and left unanswered is looked up by Check again on the table's Pay", async () => {
  const { el, api, posts } = await findWaiting(
    [
      () => Promise.reject(new TypeError("Failed to fetch")),
      refusal("server.internal", 500),
      () => receivedCard("reader"),
    ],
    {},
  );
  await payWith(el, "card");
  await vi.waitFor(() =>
    expect(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed")),
  );
  await press(el, "[data-pay-back]");
  await flush(el);
  expect(windowOf(el)!.error).toBe("sale.unconfirmed");
  await closeWindow(el);

  await openTableFour(el, api);
  emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-52" });
  await expect.poll(() => dialog(el)?.confirmationLocked).toBe(true);
  await flush(el);
  const charge = inDialog(el, "[data-pay-confirm]")!;
  expect(charge.textContent?.trim()).toBe("Check again");
  charge.click();

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts).toHaveLength(3);
  expectCheck(posts, 1, true);
  expectCheck(posts, 2, true);
});

/** Opens Find a bill's window on `row`, then Pay over it. */
async function payFound(el: TillApp, row: typeof found) {
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await vi.waitFor(() => expect(windowOf(el)?.bill?.workingOrderId).toBe(row.workingOrderId));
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
  "a card from the table's Pay window that got %s and is %s when checked again makes S/101 say only what the box last said of the card, and nothing once it is answered",
  async (_, outcome, earlier, presses, said) => {
    const payment = {
      ...windowReaderTimeout.payment,
      state: outcome === "pending" ? "pending" : "failed",
    };
    const answers: unknown[] = [...earlier, { ...windowReaderTimeout, outcome, payment }];
    const replies = readerReplies(async () => {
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
      ...replies,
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
    expectReaderChecks(api, earlier.length);
    await closeBillPay(el);
    emit(shell(el), "find-bill");
    await flush(el);
    await reopen(el);
    await flush(el);

    expect(redLine(windowOf(el)!)).toBe(said === undefined ? "" : t(said));
  },
);

it("after Pay's reader timeout on S/101 and a card from the table's Pay window the reader did not answer, a declined check of Pay's card gives Pay every way back, while Defer payment and Reopen bill stay disabled and S/101 still says the card reader did not answer", async () => {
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
  expectCheck(posts);
  await flush(el);
  expect(offered(shown)).toEqual(["on", "on", "on"]);
  emit(shown, "presented-pay-close");
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: waiting });
  await vi.waitFor(() => expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52"));
  await flush(el);
  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");
  expect(windowOf(el)!.cardUnanswered).toBe(true);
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

it("after Pay's reader timeout on S/101, Pay for items from the table's Pay window that reopens S/101 as another bill leaves Pay over Find a bill taking only Check again on that bill", async () => {
  const reopened = {
    ...waiting,
    workingOrderId: "wo-53",
    invoiceNumber: "S/102",
    saleId: "s-102",
    edit: { ...waiting.edit, billId: "wo-53" },
  };
  const payForItems = vi.fn().mockResolvedValue({
    billId: "wo-9",
    payment: takenOf(
      { applied: "12.00", tendered: "50.00", change: "38.00" },
      { workingOrderId: "wo-9", status: "settled", total: "12.00", received: "12.00" },
    ),
    sourceBalance: { ...owing, workingOrderId: "wo-53", status: "open", total: "40.00" },
  });
  const { el, api } = await payTimedOut({
    getTill: vi.fn().mockResolvedValue({ ...readerTill, tipsEnabled: false }),
    previewItemPayment: vi
      .fn()
      .mockResolvedValue({ total: "12.00", applied: "12.00", tip: "0.00", change: "38.00" }),
    payForItems,
  });

  await payAtTable(el, api, "items");
  await pressPayDish(el, 4);
  await reviewItems(el);
  await type(el, "tendered", "50");
  await press(el, "[data-pay-continue]");
  await vi.waitFor(() => expect(payForItems).toHaveBeenCalledOnce());
  await flush(el, 6);
  vi.mocked(api.getFindBill).mockResolvedValue(reopened);

  expect(offered(await payFound(el, reopened))).toEqual(["on", "greyed", "greyed"]);
});

async function checkedPart(printPaymentSlip: ReturnType<typeof vi.fn>, smallScreen = false) {
  const balance = { ...owing, received: "20.00", outstanding: "32.00" };
  const answers: Parameters<typeof findBill>[0] = [
    () =>
      json({
        outcome: "received",
        payment: cardPaymentOf({ id: "part", applied: "20.00", entry: "reader" }),
        balance,
      }),
    () => {
      const payment = { ...timeoutFor(posts.slice(2)).payment, applied: "32.00" };
      const held = { ...balance, reserved: "32.00", outstanding: "0.00", payments: [payment] };
      vi.mocked(api.getBillBalance).mockResolvedValue(held);
      return json({ outcome: "timeout", payment, balance: held });
    },
  ];
  const { el, api, posts } = await payTimedOut(
    {
      smallScreen,
      printPaymentSlip,
      getDeviceEquipment: vi.fn().mockResolvedValue({
        roles: [
          ...equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" })).roles,
          roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]),
        ],
      }),
    },
    answers,
  );
  const shown = await payFound(el, waiting);
  vi.mocked(api.getFindBill).mockResolvedValue({ ...waiting, paid: "20.00", stillOwed: "32.00" });
  vi.mocked(api.getBillBalance).mockResolvedValue(balance);
  previewCard(api, "32.00");
  emit(shown, "presented-pay", { method: "card", readerId: "r-1" });
  await vi.waitFor(() => expect(pay(el)).toBeNull());
  expectCheck(posts);
  return el;
}

it("a reader payment the box takes for less than the bill owes offers its payment slip in the window when a slip printer is free", async () => {
  const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
  const el = await checkedPart(printPaymentSlip);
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
  const el = await checkedPart(printPaymentSlip, true);
  const root = () => windowOf(el)!.shadowRoot!;
  await vi.waitFor(() => expect(root().querySelector("[data-print-payment-slip]")).not.toBeNull());
  await payWith(el, "card");
  await waitForReaderCheck(el);
  await closeBillPay(el);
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
  expect(
    [...root().querySelectorAll<WtChoiceTile>(".actions wt-choice-tile")].map((row) => [
      row.label,
      row.disabled,
    ]),
  ).toEqual([["Reopen bill", true]]);
  await windowRedLine(el);

  await userEvent.click(root().querySelector<HTMLElement>("[data-print-payment-slip]")!);
  await vi.waitFor(() => expect(printPaymentSlip).toHaveBeenCalledExactlyOnceWith("wo-52", "part"));
  for (let at = 0; at < 10; at += 1) await new Promise(requestAnimationFrame);

  expect(windowOf(el)!.error).toBe("find_bill.reader_unanswered");
  expect((await windowRedLine(el)).textContent!.trim()).toBe(t("find_bill.reader_unanswered"));
});

it.each(["cash", "manual"] as const)(
  "%s refused for unsent dishes on a bill named Lucy omits that name in Pay",
  async (method) => {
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
    const shown = await payWith(el, method);

    await vi.waitFor(() =>
      expect(inDialog(el, "wt-form-actions")?.error).toBe(
        method === "manual"
          ? "This bill cannot be paid while it has unsent dishes. Any charge made on the card terminal still stands."
          : "This bill cannot be paid while it has unsent dishes.",
      ),
    );
    expect(dialog(el)).toBe(shown);
    expect(ticket(el)).toBeNull();
  },
);

it("Other card machine taken remembers that machine for the next Other card machine", async () => {
  const key = `waitron.otherCardMachine.${till.nif}`;
  localStorage.setItem(key, "m-1");
  onTestFinished(() => localStorage.removeItem(key));
  const { el, posts } = await findBill([() => receivedCard("manual")], {
    otherCardMachines: [
      { id: "m-1", name: "BBVA", paysInto: "other" },
      { id: "m-2", name: "Sabadell", paysInto: "other" },
    ],
  });
  const shown = await openCollectionPay(el);
  await type(el, "externalRef", "7");
  const picker = shown.shadowRoot!.querySelector("wt-combobox")!;
  expect(picker.value).toBe("m-1");
  emit(picker, "wt-change", { value: "m-2" });
  await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
  await takeBillPaymentFromDialog(el);

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts[0]!.body).toMatchObject({ otherCardMachineId: "m-2", externalRef: "7" });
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

  const shown = await openCollectionPay(el);

  expect(shown.shadowRoot!.querySelector("wt-top-bar")!.subtitle).toBe("77");
});

it("shared Pay ignores a confirmation with no payment to confirm", async () => {
  const { el, posts } = await findBill([]);
  const shown = await openCollectionPay(el);

  expect(inDialog(el, "[data-pay-confirm]")).toBeNull();
  emit(shown, "bill-pay-confirm", {});
  await flush(el);

  expect(posts).toEqual([]);
  expect(dialog(el)).toBe(shown);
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

it("asks for the allergy answer before closing a zero bill in Find a bill", async () => {
  const { allergyView } = await import("../test/allergy-app-fixture.js");
  const { el, posts } = await findBill(
    [
      () => json({ error: { code: "allergy.unanswered", params: { partyId: "v1" } } }, 409),
      receivedNothing,
    ],
    {},
    {
      getFindBill: vi.fn().mockResolvedValue({ ...found, stillOwed: "0.00" }),
      boxBalance: owingNothing,
      previewPartyAllergy: vi
        .fn()
        .mockResolvedValue(allergyView(null, { kind: "lines", orderId: "wo-52", lineNos: [] })),
      savePartyAllergy: vi.fn().mockResolvedValue(allergyView("none")),
    },
  );
  emit(windowOf(el)!, "find-bill-pay", zeroCash);
  const question = () => el.shadowRoot!.querySelector("till-party-allergy-dialog");
  await expect.poll(question).not.toBeNull();
  expect(posts).toHaveLength(1);
  await userEvent.click(question()!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await expect.poll(() => ticket(el)).not.toBeNull();
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body).toMatchObject({ method: "cash", amount: "0.00" });
});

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
  await openCollectionPay(el);
  await type(el, "tendered", "60.00");
  const charge = inDialog(el, "[data-pay-continue]")!;
  await expect.poll(() => charge.disabled).toBe(false);
  charge.click();
  el.api = { ...el.api } as TillApi;
  await flush(el, 6);

  expect(posts).toEqual([]);
  expect(ticket(el)).toBeNull();
});

const earlierSale = transactionRow({ transactionId: "sale:s-90", saleId: "s-90" });
const paidSale = transactionRow({ transactionId: "sale:s-101", saleId: "s-101", amount: "52.00" });
const pageOf = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-find-bill-screen")?.shadowRoot ?? null;
const openBills = (el: TillApp) =>
  [...pageOf(el)!.querySelectorAll<HTMLElement>("[data-bill]")].map((row) => row.dataset.bill);
const salesShown = (el: TillApp) =>
  [...pageOf(el)!.querySelectorAll<HTMLElement>("[data-transaction]:not([data-bill])")].map(
    (row) => row.dataset.transaction,
  );

/** S/101's window over the page, which lists S/101 as still open and one earlier sale. */
async function findBillOnPage(
  answers: (() => Promise<Response> | Response)[],
  over: Parameters<typeof findBill>[2] = {},
) {
  const listTransactions = vi.fn().mockResolvedValue(openPage([found], [earlierSale]));
  const opened = await findBill(
    answers,
    { otherCardMachines: [{ id: "m-1", name: "BBVA", paysInto: "other" }] },
    { listTransactions, ...over },
  );
  await vi.waitFor(() => expect(openBills(opened.el)).toEqual(["wo-52"]));
  await vi.waitFor(() => expect(salesShown(opened.el)).toEqual(["sale:s-90"]));
  expect(listTransactions).toHaveBeenCalledTimes(1);
  return { ...opened, listTransactions };
}
it.each([
  ["cash", "New sale", receivedCash, (el: TillApp) => payWith(el, "cash"), {}],
  [
    "another card machine",
    "Back",
    () => receivedCard("manual"),
    (el: TillApp) => payWith(el, "manual"),
    {},
  ],
  [
    "the reader",
    "New sale",
    () => receivedCard("reader"),
    (el: TillApp) => payWith(el, "card"),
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
    const { el, listTransactions } = await findBillOnPage([answer], over);
    listTransactions.mockResolvedValue(openPage([], [paidSale, earlierSale]));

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
    expect(listTransactions).toHaveBeenCalledTimes(2);
  },
);

it("a list read that fails after S/101 is paid leaves Paid as it was", async () => {
  const { el, listTransactions } = await findBillOnPage([receivedCash]);
  listTransactions.mockRejectedValue(new TypeError("Failed to fetch"));

  await openCollectionPay(el);
  await takeCash(el, { tendered: "60.00" });

  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  const paid = ticket(el)!;
  await vi.waitFor(() => expect(pageOf(el)!.querySelector("[data-list-error]")).not.toBeNull());
  expect(ticket(el)).toBe(paid);
  expect(paid.shadowRoot!.activeElement).not.toBeNull();
  expect(openBills(el)).toEqual([]);
});

it("a reader payment for less than S/101 owes makes the page read its lists again, with what is owed now", async () => {
  const { el, api, listTransactions } = await findBillOnPage([
    () =>
      json({
        outcome: "received",
        payment: cardPaymentOf({ applied: "20.00", entry: "reader" }),
        balance: { ...owing, received: "20.00", outstanding: "32.00" },
      }),
  ]);
  const amount = () => pageOf(el)!.querySelector("[data-bill] > .number")?.textContent;
  listTransactions.mockResolvedValue(
    openPage([{ ...found, paid: "20.00", stillOwed: "32.00" }], [earlierSale]),
  );
  vi.mocked(api.getFindBill).mockResolvedValue({
    ...found,
    state: "part-paid",
    paid: "20.00",
    stillOwed: "32.00",
  });

  await payWith(el, "card");

  await expect.poll(() => dialog(el)?.taken).toBeTruthy();
  await closeBillPay(el);
  expect(windowOf(el)?.bill?.stillOwed).toBe("32.00");
  await vi.waitFor(() => expect(amount()).toContain(money("32.00")));
  expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52");
  expect(listTransactions).toHaveBeenCalledTimes(2);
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

  const shown = await openCollectionPay(el);
  const inPay = (selector: string) => shown.shadowRoot!.querySelector<HTMLElement>(selector)!;
  expect(edges(shown), "Pay").toEqual(column);

  inPay("[data-quiet-pay-manual]").click();
  await flush(el);
  expect(inPay("[data-other-card-declined]")).not.toBeNull();
  expect(edges(shown), "Other card machine").toEqual(column);
  inPay("[data-other-card-declined]").click();
  await flush(el);

  await takeBillPaymentFromDialog(el);
  await vi.waitFor(() => expect(inPay("till-card-waiting")).not.toBeNull());
  expect(edges(shown), "at the reader").toEqual(column);
  answer(await readerAnswer("declined"));
  await expect.element(page.getByText(t("bill_pay.card_declined"))).toBeVisible();
  expect(edges(shown), "declined").toEqual(column);

  inPay("[data-quiet-pay-cash]").click();
  await flush(el);
  expect(inPay("[data-cash-pay]")).not.toBeNull();
  expect(edges(shown), "Cash").toEqual(column);
  await chooseCash(shown, "60");
  await expect.poll(() => inDialog(el, "[data-pay-continue]")?.disabled).toBe(false);
  await takeBillPaymentFromDialog(el);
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
  const shown = await openCollectionPay(el);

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
  const drawn = () => {
    const box = windowOf(el)!
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!;
    return [
      getComputedStyle(box).opacity,
      getComputedStyle(box, "::backdrop").backgroundColor !== "rgba(0, 0, 0, 0)",
    ];
  };
  expect(drawn()).toEqual(["1", true]);
  windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay]")!.focus();

  const shown = await openCollectionPay(el);
  inDialog(el, "[data-quiet-pay-cash]")!.click();
  await flush(el);
  expect(drawn()).toEqual(["0", false]);
  await backFromCash(shown);
  await expect.poll(() => inDialog(el, "[data-cash-pay]")).toBeNull();
  expect(dialog(el)).toBe(shown);
  shown
    .shadowRoot!.querySelector("wt-top-bar")!
    .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
  await vi.waitFor(() => expect(dialog(el)).toBeNull());
  await flush(el);

  expect(drawn()).toEqual(["1", true]);
  expect((deepActive()!.getRootNode() as ShadowRoot).host.hasAttribute("data-pay")).toBe(true);
});

it("collects cash in Find a bill after another till chose to replace the unanswered card", async () => {
  const payment: BillPaymentView = {
    ...cardPaymentOf({ applied: "52.00", state: "pending", entry: "reader" }),
    readerChoice: "replace",
  };
  const { el, posts } = await findBill(
    [receivedCash],
    {},
    {
      boxBalance: { ...owing, payments: [payment] },
    },
  );
  await openCollectionPay(el);
  await takeCash(el, { tendered: "60.00" });
  await vi.waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0]!.body).toMatchObject({ method: "cash", applied: "52.00" });
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
});

it("reopens the original till's Pay for a replacement while the reader still has no answer", async () => {
  const { el, end, posts } = await unsettledCard([receivedCash]);
  const balance = end("pending");
  balance.payments[0]!.readerChoice = "replace";
  balance.payments[0]!.applied = "52.00";
  const shown = await openCollectionPay(el);
  await vi.waitFor(() => expect(offered(shown)).toEqual(["on", "on", "on"]));
  await takeCash(el, { tendered: "60.00" });
  await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
  expect(posts.at(-1)?.body).toMatchObject({ method: "cash", applied: "52.00" });
});

it.each([
  ["replace", false],
  ["count-paid", false],
  ["replace", true],
  ["count-paid", true],
] as const)(
  "reopens a fully held bill in Find a bill for %s (handheld Counter %s)",
  async (choice, smallScreen) => {
    const waiting = cardPaymentOf({ state: "pending", applied: "52.00", canChoose: true });
    const held = { ...owing, reserved: "52.00", outstanding: "0.00", payments: [waiting] };
    const payment = { ...waiting, canChoose: undefined, readerChoice: choice };
    const checkBillReaderPayment = vi.fn().mockResolvedValue({
      outcome: "pending",
      payment,
      balance: {
        ...(choice === "replace" ? owing : { ...held, saleId: "s-101" }),
        payments: [payment],
      },
    });
    const options = { smallScreen, boxBalance: held, checkBillReaderPayment };
    const { el, api } = await findBill([], {}, options);
    emit(windowOf(el)!, "find-bill-close");
    await vi.waitFor(() => expect(windowOf(el)).toBeNull());
    const bill = smallScreen ? { ...found, partyId: null } : found;
    const row = { ...bill, collectionStatus: null, pendingReader: true as const };
    vi.mocked(api.getFindBill).mockResolvedValue(row);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
    const button = (selector: string) =>
      dialog(el)?.shadowRoot?.querySelector<HTMLElement>(selector);
    await vi.waitFor(() => expect(button("[data-count-paid]")).toBeTruthy());
    expect(dialog(el)?.shadowRoot?.querySelector("wt-form-actions")?.error).toBe(
      `The card of ${money("52.00")} got no answer and may have gone through.`,
    );
    expect(button("[data-check-pending]")).toBeTruthy();
    button(choice === "replace" ? "[data-quiet-pay-cash]" : "[data-count-paid]")!.click();
    await flush(el, 8);
    expect(checkBillReaderPayment).toHaveBeenCalledWith(
      "wo-52",
      waiting.submissionId,
      expect.objectContaining({ choice }),
    );
    if (choice === "replace") expect(button("[data-cash-pay]")).toBeTruthy();
    if (choice === "count-paid") {
      const paid = () => ticket(el)?.shadowRoot?.querySelector("till-paid-screen");
      await expect.poll(paid).toBeTruthy();
      expect(paid()!.textContent).toContain(t("bill_pay.counted_pending"));
      expect(paid()!.next).toBe("Back to Bills");
      expect(paid()!.payRest).toBe("Check again");
      await pageAt(390, 844);
      setLocale("es");
      el.requestUpdate();
      await flush(el, 5);
      await document.fonts.ready;
      const bar = paid()!.shadowRoot!.querySelector("wt-top-bar")!;
      const label = bar.shadowRoot!.querySelector<HTMLElement>('[part="back-label"]')!;
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
      paid()!.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
      await vi.waitFor(() => expect(ticket(el)).toBeNull());
      expect(el.shadowRoot!.querySelector("till-find-bill-screen")).toBeTruthy();
    }
  },
);

it.each(["unpaid", "part-paid"] as const)(
  "on a fresh till and after Back, a %s issued table bill with a pending reader share checks the original payment",
  async (state) => {
    await pageAt(1280, 800);
    onTestFinished(resetPage);
    const payment = cardPaymentOf({ state: "pending", applied: "60.00", entry: "reader" });
    const paid = state === "part-paid" ? "20.00" : "0.00";
    const row = {
      ...found,
      state,
      paid,
      collectionStatus: null,
      total: state === "part-paid" ? "140.00" : "120.00",
      stillOwed: "120.00",
    };
    const balance = {
      ...owing,
      total: row.total,
      received: paid,
      reserved: "60.00",
      outstanding: "60.00",
      payments: [payment],
    };
    const checkBillReaderPayment = vi
      .fn()
      .mockResolvedValue({ outcome: "pending", payment, balance });
    const takeBillPayment = vi.fn();
    const previewBillPayment = vi.fn().mockResolvedValue(cash(balance.outstanding, "0.00"));
    const { el, posts } = await findBill(
      [],
      {},
      {
        listOnly: true,
        previewBillPayment,
        getFindBill: vi.fn().mockResolvedValue(row),
        listTransactions: vi.fn().mockResolvedValue(openPage([row])),
        boxBalance: balance,
        checkBillReaderPayment,
        takeBillPayment,
      },
    );
    const open = async () => {
      previewBillPayment.mockClear();
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
      const check = () =>
        dialog(el)?.shadowRoot?.querySelector<HTMLElement>("[data-check-pending]");
      await vi.waitFor(() => expect(check()).toBeTruthy());
      await expect
        .poll(() => previewBillPayment)
        .toHaveBeenLastCalledWith(
          row.workingOrderId,
          expect.objectContaining({ kind: "share", shareOf: 1 }),
          expect.anything(),
        );
      expect(
        dialog(el)?.shadowRoot?.querySelector("[data-quiet-pay-amount]")?.textContent?.trim(),
      ).toBe(money("60.00"));
      expect(edges(dialog(el)!)).toEqual([860, 1280]);
      expect(dialog(el)?.shadowRoot?.querySelector("wt-top-bar")?.backLabel).toBe("Back");
      return check()!;
    };
    await open();
    await closeBillPay(el);
    (await open()).click();
    await vi.waitFor(() =>
      expect(checkBillReaderPayment).toHaveBeenCalledWith(
        row.workingOrderId,
        payment.submissionId,
        expect.anything(),
      ),
    );
    await flush(el);
    expect(takeBillPayment).not.toHaveBeenCalled();
    expect(posts).toEqual([]);
  },
);

it.each(["paid", "ticket unread", "Counter ticket unread", "part paid", "declined", "timed out"])(
  "Check again after reload on a reader share (%s)",
  async (result) => {
    const counterBill = result === "Counter ticket unread";
    const printReceipt = vi.fn().mockResolvedValue(undefined);
    const declined = result === "declined";
    const part = result === "part paid";
    const payment = cardPaymentOf({ state: "pending", applied: part ? "12.00" : "32.00" });
    const row = {
      ...found,
      ...(counterBill && { partyId: null, invoiceNumber: null, saleId: undefined }),
      collectionStatus: null,
      ...(part ? {} : { pendingReader: true }),
      state: "part-paid",
      paid: "20.00",
      stillOwed: "32.00",
    };
    const timeout = result === "timed out";
    const held = {
      ...owing,
      received: row.paid,
      outstanding: part ? "20.00" : "0.00",
      reserved: payment.applied,
      payments: [payment],
    };
    const checked = timeout
      ? { ...payment, canChoose: true }
      : { ...payment, state: declined ? "declined" : "received" };
    const takeBillPayment = vi.fn();
    const reply = {
      outcome: checked.state,
      payment: checked,
      balance: {
        ...(timeout
          ? held
          : declined
            ? { ...owing, received: row.paid, outstanding: row.stillOwed }
            : part
              ? { ...owing, received: "32.00", outstanding: "20.00" }
              : settled),
        payments: [checked],
      },
    };
    const listTransactions = vi.fn().mockResolvedValue(openPage([found]));
    const checkBillReaderPayment = vi.fn().mockResolvedValue(reply);
    const getFiledTicket = vi
      .fn()
      .mockResolvedValue({ ...invoiceOf(found.total), invoiceNumber: found.invoiceNumber });
    if (result.endsWith("ticket unread"))
      getFiledTicket.mockRejectedValue(new TypeError("Failed to fetch"));
    const printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
    const { el, posts, counter } = await findBill(
      [],
      {},
      {
        listOnly: true,
        smallScreen: counterBill,
        printReceipt,
        listTransactions,
        basket: !counterBill,
        printPaymentSlip,
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [
            ...equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" })).roles,
            roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER]),
          ],
        }),
        getFindBill: vi.fn().mockResolvedValue(row),
        boxBalance: held,
        previewBillPayment: vi.fn().mockResolvedValue(cash("20.00", "0.00")),
        checkBillReaderPayment,
        takeBillPayment,
        getFiledTicket,
      },
    );
    await expect.poll(() => openBills(el)).toEqual(["wo-52"]);
    listTransactions.mockResolvedValue(openPage([]));
    const store = counter?.store;
    if (!counterBill) store!.addProduct(coffee, "2");
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
    const check = () => dialog(el)?.shadowRoot?.querySelector<HTMLElement>("[data-check-pending]");
    await expect.poll(() => dialog(el)?.balance?.reserved).toBe(payment.applied);
    expect(offered(dialog(el)!).slice(1)).toEqual(part ? ["on", "on"] : ["greyed", "greyed"]);
    if (!part) {
      const shown = dialog(el)!;
      for (const way of ["cash", "manual"]) {
        const button = shown.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
          `[data-quiet-pay-${way}]`,
        )!;
        expect(button.disabled).toBe(false);
        button.click();
        await flush(el);
        expect(shown.shadowRoot!.querySelector("wt-form-actions")!.error).toContain(
          t("deferred_close.payment_unconfirmed"),
        );
        expect(checkBillReaderPayment).not.toHaveBeenCalled();
      }
      expect(cardLabel(shown)).toBe(t("bill_pay.recheck"));
      expect(check()).toBeNull();
      const recheck =
        shown.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
          "[data-quiet-pay-card]",
        )!;
      let finish!: () => void;
      checkBillReaderPayment.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve(reply);
          }),
      );
      recheck.click();
      await flush(el);
      recheck.click();
      expect(checkBillReaderPayment).toHaveBeenCalledOnce();
      expect(recheck.loading).toBe(true);
      finish();
      await expect.poll(() => recheck.loading).toBe(false);
    } else check()!.click();
    await expect
      .poll(() => checkBillReaderPayment)
      .toHaveBeenCalledWith(row.workingOrderId, payment.submissionId, expect.anything());
    if (timeout) {
      await expect
        .poll(() => dialog(el)?.shadowRoot?.querySelector("[data-count-paid]"))
        .toBeTruthy();
      expect(check()).toBeTruthy();
      expect(offered(dialog(el)!)).toEqual(["on", "on", "on"]);
      expect(cardLabel(dialog(el)!)).not.toBe(t("bill_pay.recheck"));
    } else if (part || declined) {
      await expect.poll(() => dialog(el)?.balance?.reserved).toBe("0.00");
      expect(dialog(el)?.balance?.outstanding).toBe(declined ? "32.00" : "20.00");
      expect(dialog(el)?.balance?.received).toBe(declined ? "20.00" : "32.00");
      expect(getFiledTicket).not.toHaveBeenCalled();
      expect(ticket(el)).toBeNull();
    } else if (result.endsWith("ticket unread")) {
      await expect.poll(() => appRefusal(el)?.textContent).toContain(t("bill_pay.ticket_unread"));
      await expect.poll(() => openBills(el)).toEqual([]);
      expect(ticket(el)).toBeNull();
      expect(dialog(el)).toBeNull();
      expect(printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", OWED_PRINT);
    } else {
      await expect
        .poll(() => ticket(el)?.shadowRoot?.querySelector("till-paid-screen"))
        .toBeTruthy();
      expect(getFiledTicket).toHaveBeenCalledOnce();
      expect(getFiledTicket.mock.calls[0]![0]).toBe(row.workingOrderId);
      expect(ticket(el)?.newSale).toBe(false);
      expect(printPaymentSlip).not.toHaveBeenCalled();
      await page.getByRole("button", { name: "Print payment slip" }).click({ timeout: 2000 });
      await expect
        .poll(() => printPaymentSlip)
        .toHaveBeenCalledWith(row.workingOrderId, payment.id);
      await closeDocuments(el);
      await expect.poll(() => ticket(el)).toBeNull();
    }
    if (!counterBill) expect(store!.lines[0]?.quantity).toBe("2");
    expect(takeBillPayment).not.toHaveBeenCalled();
    expect(posts).toEqual([]);
  },
);

it("checks two held cards separately on a till without a reader", async () => {
  const row = {
    ...found,
    collectionStatus: null,
    pendingReader: true,
    state: "part-paid",
    paid: "20.00",
    stillOwed: "32.00",
  };
  const payments = ["first", "second"].map((id) =>
    cardPaymentOf({ id, submissionId: id, state: "pending", applied: "16.00" }),
  );
  const balance = {
    ...owing,
    received: row.paid,
    outstanding: "0.00",
    reserved: "32.00",
    payments,
  };
  const checkBillReaderPayment = vi.fn(async (_bill, id) => ({
    outcome: "pending",
    payment: payments.find((p) => p.submissionId === id),
    balance,
  }));
  const { el, posts } = await findBill(
    [],
    {
      cardProvider: "none",
      activeReaders: [],
      defaultReaderId: null,
      capabilities: ["take-cash", "hand-keyed-card-payment"],
    },
    {
      listOnly: true,
      boxBalance: balance,
      checkBillReaderPayment,
      getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [] }),
      getFindBill: vi.fn().mockResolvedValue(row),
    },
  );
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await expect.poll(() => dialog(el)?.balance?.reserved).toBe("32.00");
  const root = dialog(el)!.shadowRoot!;
  expect(cardLabel(dialog(el)!)).toBe(t("bill_pay.recheck"));
  expect(root.querySelectorAll("[data-check-pending]")).toHaveLength(1);
  root.querySelector<HTMLElement>("[data-quiet-pay-card]")!.click();
  await flush(el);
  root.querySelector<HTMLElement>("[data-check-pending]")!.click();
  await flush(el);
  expect(checkBillReaderPayment.mock.calls.map((call) => call[1])).toEqual(["first", "second"]);
  expect(posts).toEqual([]);
  expect(root.querySelector("[data-quiet-pay-manual]")).toHaveProperty("variant", "ghost");
});

it("opens the receipt for a card already counted on another till without checking the reader", async () => {
  const payment = cardPaymentOf({ state: "pending", applied: "52.00", readerChoice: "count-paid" });
  const checkBillReaderPayment = vi.fn();
  const { el, api } = await findBill(
    [],
    {},
    {
      boxBalance: {
        ...owing,
        saleId: "s-101",
        reserved: "52.00",
        outstanding: "0.00",
        payments: [payment],
      },
      checkBillReaderPayment,
    },
  );
  emit(windowOf(el)!, "find-bill-close");
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  const row = { ...found, collectionStatus: null, pendingReader: true as const };
  vi.mocked(api.getFindBill).mockResolvedValue(row);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await expect
    .poll(() => ticket(el)?.shadowRoot?.querySelector("till-paid-screen")?.payRest)
    .toBe("Check again");
  expect(checkBillReaderPayment).not.toHaveBeenCalled();
});

it.each(["collection", "table", "Counter", "failed quote", "amount"] as const)(
  "Find a bill shows the failed card with tip separately from the debt on %s",
  async (route) => {
    const row = {
      ...found,
      partyId: route === "Counter" ? null : found.partyId,
      collectionStatus: route === "collection" ? found.collectionStatus : null,
      state: "part-paid" as const,
      total: "120.00",
      paid: "80.00",
      stillOwed: "40.00",
      failedCountedCard: "42.00",
    };
    const boxBalance = {
      ...owing,
      total: row.total,
      received: row.paid,
      outstanding: row.stillOwed,
    };
    const { el, api, posts } = await findBill(
      [],
      {},
      {
        boxBalance,
        smallScreen: route === "Counter",
        previewBillPayment:
          route === "failed quote"
            ? vi.fn().mockRejectedValue({ code: "bill.allocation_changed", status: 409 })
            : vi.fn().mockResolvedValue({
                kind: "allocated",
                applied: row.stillOwed,
                charged: row.stillOwed,
                tip: "0.00",
                change: null,
              }),
      },
    );
    emit(windowOf(el)!, "find-bill-close");
    await vi.waitFor(() => expect(windowOf(el)).toBeNull());
    vi.mocked(api.getFindBill).mockResolvedValue(row);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
    if (route === "collection" || route === "Counter") {
      await vi.waitFor(() => expect(windowOf(el)?.bill?.stillOwed).toBe("40.00"));
      await openCollectionPay(el);
    }
    const panel = () => dialog(el);
    if (route === "failed quote") {
      const next = () => panel()?.shadowRoot?.querySelector<HTMLElement>("[data-amount-continue]");
      await expect.poll(next).toBeTruthy();
      await expect.poll(() => inDialog(el, "[data-amount-continue]")?.disabled).toBe(false);
      next()!.click();
    }
    await expect
      .poll(() => panel()?.shadowRoot?.querySelector("wt-form-actions")?.error)
      .toBe(
        route === "failed quote"
          ? codeMessage("bill.allocation_changed")
          : `The earlier card payment of ${money("42.00")} was declined. ${money("40.00")} is still owed.`,
      );
    if (route === "collection" || route === "Counter") {
      expect(panel()?.balance?.outstanding).toBe("40.00");
      expect(amountOn(panel()!)).toBe(money("40.00"));
    } else expect(panel()?.amount).toBe("40.00");
    if (route === "table" || route === "amount" || route === "collection") {
      const dialog = panel()!;
      const root = dialog.shadowRoot!;
      if (route === "table") {
        emit(root.querySelector("[data-amount-pay] wt-top-bar")!, "wt-back");
        await expect.poll(() => root.querySelector("[data-amount-pay]")).toBeNull();
        expect(root.querySelector("wt-form-actions")?.error).toContain(money("42.00"));
      }
      dialog.notice = { tone: "refusal", lateDecline: true, message: "Later decline" };
      await dialog.updateComplete;
      expect(root.textContent).toContain("Later decline");
      expect(root.querySelector("wt-form-actions")?.error).not.toContain(money("42.00"));
    }
    expect(posts).toEqual([]);
  },
);

it("uses the earlier card sentence for a whole card owed without a tip", async () => {
  const { el } = await findBill(
    [],
    {},
    {
      getFindBill: vi.fn().mockResolvedValue({ ...found, failedCountedCard: "52.00" }),
    },
  );
  const shown = await openCollectionPay(el);
  expect(shownLine(shown)).toBe(t("bill_pay.late_not_charged").replace("{amount}", money("52.00")));
});

const retryResults = ["refreshed", "offline", "settled"];
it.each(retryResults)("S/101 retries a lost cash share (%s)", async (refresh) => {
  await pageAt(1280, 800);
  onTestFinished(resetPage);
  let notices: StaffNotice[] = [];
  const getDeviceEquipment = vi.fn(async () => ({ roles: [], notices }));
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const row = { ...found, total: "120.00", stillOwed: "120.00" };
  const balance = { ...owing, total: row.total, outstanding: row.total };
  const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const getFindBill = vi.fn().mockResolvedValue({ ...row, collectionStatus: null });
  const { el, api } = await findBill(
    [],
    { capabilities: [...readerTill.capabilities, "take-orders", "close-deferred"] },
    {
      listOnly: true,
      getDeviceEquipment,
      getFindBill,
      listTransactions: vi.fn().mockResolvedValue(openPage([row])),
      getBillBalance: vi.fn().mockResolvedValue(balance),
      previewBillPayment: vi.fn().mockResolvedValue(cash("60.00", "0.00")),
      takeBillPayment,
    },
  );
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await splitAmong(el, 2);
  await type(el, "tendered", "60");
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10000 }).toBe(true);
  expect.soft(inDialog(el, "wt-dialog")).toHaveProperty("fullScreen", true);
  const body = inDialog(el, "wt-dialog")!.shadowRoot!.querySelector('[part="body"]')!;
  expect(getComputedStyle(body).paddingLeft).toBe("16px");
  expect
    .soft(inDialog(el, "[data-pay-unanswered], [data-pay-equipment], till-paid-screen"))
    .toBeNull();
  expect.soft(inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
  const original = takeBillPayment.mock.calls[0]![1];
  expect(original).toMatchObject({
    method: "cash",
    shareOf: 2,
    submissionId: expect.any(String),
  });
  const collection = {
    ...row,
    close: {
      revision: 8,
      total: row.total,
      invoiceType: "F2",
      recipient: null,
      receiptLanguage: "en",
    },
  };
  getFindBill.mockResolvedValue(collection);
  await closeBillPay(el);
  notices = [unconfirmedClock];
  await vi.advanceTimersByTimeAsync(15_000);
  await flush(el);
  await reopen(el);
  for (const selector of ["[data-close-deferred]", "[data-reopen-bill]"]) {
    expect(
      windowOf(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(selector)
        ?.disabled,
    ).toBe(true);
  }
  const payment = paymentOf({
    submissionId: original.submissionId,
    kind: "share",
    shareOf: 2,
    applied: "60.00",
    tendered: "60.00",
    change: "0.00",
  });
  if (refresh === "settled") {
    const other = { ...payment, id: "p2", submissionId: "other" };
    takeBillPayment.mockResolvedValue({
      outcome: "received",
      payment,
      balance: {
        ...balance,
        status: "settled",
        received: row.total,
        outstanding: "0.00",
        payments: [payment, other],
      },
      invoice: { ...invoiceOf(row.total), invoiceNumber: row.invoiceNumber },
    });
  } else
    takeBillPayment.mockResolvedValue({
      outcome: "received",
      payment,
      balance: { ...balance, received: "60.00", outstanding: "60.00", payments: [payment] },
    });
  const sends = takeBillPayment.mock.calls.length;
  windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay]")!.click();
  await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10000 }).toBe(true);
  expect(windowOf(el)?.behindPay).toBe(true);
  if (refresh === "offline") getFindBill.mockRejectedValue(new TypeError("Failed to fetch"));
  else if (refresh === "refreshed")
    getFindBill.mockResolvedValue({
      ...collection,
      state: "part-paid",
      stillOwed: "60.00",
      paid: "60.00",
      close: { ...collection.close, revision: 9 },
    });
  vi.mocked(api.listTransactions).mockClear();
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => takeBillPayment.mock.calls[sends]?.[1]).toEqual(original);
  if (refresh === "settled") {
    await expect.poll(() => ticket(el)?.shadowRoot?.querySelector("till-paid-screen")).toBeTruthy();
    expect(ticket(el)?.newSale).toBe(false);
    expect(windowOf(el)).toBeNull();
    const paid = ticket(el)!.shadowRoot!.querySelector("till-paid-screen")!;
    expect(paid.next).toBe("Back");
    paid.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
    await expect.poll(() => ticket(el)).toBeNull();
    await expect.poll(() => api.listTransactions).toHaveBeenCalled();
    return;
  }
  if (refresh === "offline") {
    await expect.poll(() => windowOf(el)).toBeNull();
    expect(dialog(el)).toBeNull();
    expect(appText(el)).toContain(t("held.open_failed"));
    return;
  }
  await expect
    .poll(() => windowOf(el)?.bill?.deferred?.bill)
    .toMatchObject({
      outstanding: "60.00",
      revision: 9,
    });
  await expect
    .poll(() => windowOf(el)?.shadowRoot?.querySelector("strong")?.textContent)
    .toContain(money("60.00"));
  const paid = dialog(el)!.shadowRoot!.querySelector("till-paid-screen");
  expect(paid?.next).toContain(money("60.00"));
  expect(edges(dialog(el)!)).toEqual([860, 1280]);
  await closeBillPay(el);
  expect(windowOf(el)?.bill?.stillOwed).toBe("60.00");
});

it("retries an unanswered hand-keyed table card in Find a bill without a reader hold", async () => {
  const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const { el, api } = await findWaiting([], {
    getTill: vi.fn().mockResolvedValue({
      ...readerTill,
      otherCardMachines: [{ id: "m-1", name: "BBVA", paysInto: "other" }],
    }),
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
  await choosePayMethod(el, "manual");
  await type(el, "externalRef", "op-7");
  await expect
    .poll(
      () =>
        dialog(el)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>(
          "[data-pay-continue]",
        )?.disabled,
    )
    .toBe(false);
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => takeBillPayment).toHaveBeenCalled();
  await expect.poll(() => dialog(el)?.confirmationLocked, { timeout: 10000 }).toBe(true);
  const original = takeBillPayment.mock.calls[0]![1];
  expect(original).toMatchObject({ entry: "manual", submissionId: expect.any(String) });
  await closeBillPay(el);
  emit(shell(el), "find-bill");
  await flush(el);
  await reopen(el);
  windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay]")!.click();
  await expect.poll(() => dialog(el)?.confirmationLocked).toBe(true);
  expect(dialog(el)?.balance?.reserved).toBe("0.00");
  const sends = takeBillPayment.mock.calls.length;
  takeBillPayment.mockRejectedValue({ code: "bill.allocation_changed", status: 409 });
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => takeBillPayment.mock.calls[sends]?.[1]).toEqual(original);
  await expect.poll(() => offered(dialog(el)!)).toEqual(["on", "on", "on"]);
});

it.each(["reopen", "slow read"])(
  "S/101 takes two €60 shares from its collection window and ends on Paid (%s)",
  async (mode) => {
    const slow = mode === "slow read";
    const refresh = deferred<never>();
    const finish = deferred<void>();
    const row = { ...found, total: "120.00", stillOwed: "120.00" };
    const balance = { ...owing, total: row.total, outstanding: row.total };
    const first = paymentOf({ applied: "60.00", tendered: "60.00", change: "0.00" });
    const left = { ...balance, received: "60.00", outstanding: "60.00", payments: [first] };
    const getFindBill = vi.fn().mockResolvedValue(row);
    const getBillBalance = vi.fn().mockResolvedValue(balance);
    const takeBillPayment = vi
      .fn()
      .mockResolvedValueOnce({ outcome: "received", payment: first, balance: left })
      .mockImplementationOnce(async () => {
        await finish.promise;
        return {
          outcome: "received",
          payment: { ...first, id: "p2", submissionId: "second" },
          balance: { ...left, status: "settled", received: row.total, outstanding: "0.00" },
          invoice: { ...invoiceOf(row.total), invoiceNumber: row.invoiceNumber },
        };
      });
    const { el } = await findBill(
      [],
      {},
      {
        getFindBill,
        getBillBalance,
        takeBillPayment,
        previewBillPayment: vi.fn().mockResolvedValue(cash("60.00", "0.00")),
      },
    );
    await openCollectionPay(el);
    await splitAmong(el, 2);
    getFindBill.mockResolvedValue({
      ...row,
      state: "part-paid",
      stillOwed: "60.00",
      paid: "60.00",
    });
    if (slow) getFindBill.mockReturnValueOnce(refresh.promise);
    await type(el, "tendered", "60");
    await takeBillPaymentFromDialog(el);
    const paid = () => dialog(el)?.shadowRoot?.querySelector("till-paid-screen");
    await expect.poll(() => paid()?.next).toContain("Guest 2");
    expect(paid()?.subtitle).toContain(money("60.00"));
    if (slow) {
      await expect.poll(() => getFindBill).toHaveBeenCalledTimes(2);
      paid()!.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
      await flush(el);
      await skipGuestShare(el);
    } else {
      await expect.poll(() => windowOf(el)?.bill?.stillOwed).toBe("60.00");
      await closeBillPay(el);
      getBillBalance.mockResolvedValue(left);
      await openCollectionPay(el);
    }
    await type(el, "tendered", "60");
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => takeBillPayment).toHaveBeenCalledTimes(2);
    if (slow) {
      refresh.reject(new TypeError("Failed to fetch"));
      await flush(el, 8);
      expect(dialog(el)?.busy).toBe(true);
    }
    finish.resolve();
    await expect.poll(() => ticket(el)?.shadowRoot?.querySelector("till-paid-screen")).toBeTruthy();
    expect(ticket(el)?.newSale).toBe(false);
    expect(windowOf(el)).toBeNull();
    expect(
      takeBillPayment.mock.calls.map(([id, request]) => [id, request.shareOf, request.tendered]),
    ).toEqual([
      ["wo-52", 2, "60"],
      ["wo-52", 1, "60"],
    ]);
  },
);

async function restoredCardWindow(two = false, marked = false, seated = false) {
  const attest = vi.fn().mockResolvedValue({ outcome: "not_charged" });
  const waiting = cardPaymentOf({
    id: "missing",
    state: "pending",
    applied: "32.00",
    entry: "reader",
  });
  const live = { ...waiting, id: "live", submissionId: "other", applied: "20.00" };
  const row = {
    ...found,
    collectionStatus: null,
    ...(seated ? { invoiceNumber: null, orderNumber: 77, billNumber: 1 } : {}),
    restoredCardIds: two ? ["missing", "live"] : ["missing"],
  };
  const getFindBill = vi.fn().mockResolvedValue(row);
  const balance = { ...owing, received: "20.00", outstanding: "32.00" };
  const getBillBalance = vi.fn().mockResolvedValue({
    ...owing,
    reserved: "52.00",
    outstanding: "0.00",
    payments: [live, waiting],
  });
  if (marked) {
    getFindBill.mockResolvedValueOnce(found).mockResolvedValueOnce(found);
    getBillBalance.mockResolvedValueOnce(owing);
  }
  const result = await findBill(
    marked
      ? [() => readerAnswer("timeout")]
      : [refusal("copied_bill.unanswered", 409, { workingOrderId: "wo-52" })],
    marked ? {} : { activeReaders: [], defaultReaderId: null },
    {
      smallScreen: true,
      retrieveWorkingOrder: copiedOrder,
      getFindBill,
      attestRestoredCard: attest,
      listStaff: vi.fn().mockResolvedValue([{ personId: "m", displayName: "Marta" }]),
      boxBalance: marked ? owing : balance,
      getBillBalance,
    },
  );
  if (marked) {
    const { el } = result;
    await payWith(el, "card");
    await expect.poll(() => result.posts.length).toBe(1);
    await closeBillPay(el);
    await vi.waitFor(() => expect(windowOf(el)?.error).toBe("find_bill.reader_unanswered"));
    emit(windowOf(el)!, "find-bill-close");
    await vi.waitFor(() => expect(windowOf(el)).toBeNull());
    await reopen(el);
  }
  const panel = windowOf(result.el)!.shadowRoot!;
  return { ...result, panel, getFindBill, attest, getBillBalance, balance };
}

async function askForOutcome(panel: ShadowRoot, el: TillApp, failed: boolean, two = false) {
  const buttons = panel.querySelectorAll<HTMLElement>("[data-record-outcome]");
  expect(buttons).toHaveLength(two ? 2 : 1);
  buttons[two ? 1 : 0]!.click();
  await flush(el);
  emit(panel.querySelector("wt-combobox")!, "wt-change", { value: failed ? "failed" : "received" });
  emit(panel.querySelector("wt-input")!, "wt-change", { value: "Checked" });
  await flush(el);
  panel.querySelector<HTMLElement>("[data-outcome-next]")!.click();
  const approval = () => panel.querySelector("till-supervisor-override-dialog");
  await vi.waitFor(() => expect(approval()?.authorizers[0]?.displayName).toBe("Marta"));
  return () => emit(approval()!, "override-confirm", { personId: "m", pin: "1234" });
}

it.each([
  "authorization.not_permitted",
  "closed",
  "acknowledged",
  "clock.unconfirmed",
  "offline",
  "bill.payment_not_stuck",
  "received",
  "second card",
])("restored card result — %s", async (result) => {
  const two = result === "second card";
  const { panel, el, attest, getFindBill, api } = await restoredCardWindow(
    two,
    result === "received",
  );
  const confirm = await askForOutcome(panel, el, two, two);
  const pin = () => panel.querySelector("till-supervisor-override-dialog");
  if (result === "clock.unconfirmed") {
    attest.mockRejectedValueOnce({ code: "pin.invalid" });
    confirm();
    await vi.waitFor(() => expect(pin()?.error?.code).toBe("pin.invalid"));
  }
  if (result === "received") attest.mockResolvedValue({ outcome: "received" });
  else if (!two)
    attest.mockRejectedValue(result === "offline" ? new Error("offline") : { code: result });
  getFindBill.mockResolvedValue({
    ...found,
    collectionStatus: null,
    stillOwed: "32.00",
    restoredCardIds: two ? ["live"] : [],
  });
  if (result === "closed" || result === "acknowledged") {
    getFindBill.mockRejectedValueOnce({ code: "working_order.not_found" });
    if (result === "closed") attest.mockRejectedValueOnce(new Error("offline"));
    else {
      expect(openBills(el)).toEqual(["wo-52"]);
      vi.mocked(api.listTransactions).mockResolvedValue(openPage([]));
      attest.mockResolvedValueOnce({ outcome: "received" });
    }
    confirm();
    if (result === "closed")
      await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-ticket-view")).toBeTruthy());
    else
      await vi.waitFor(() =>
        expect(
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>(
            'wt-toast[open][tone="info"]',
          )?.message,
        ).toBe(t("bill_pay.confirm_received_option")),
      );
    if (result === "acknowledged") {
      await vi.waitFor(() => expect(openBills(el)).toEqual([]));
      expect(getComputedStyle(el.shadowRoot!.querySelector("[data-card-received]")!).position).toBe(
        "fixed",
      );
    }
    return;
  }
  confirm();
  const message = () => windowOf(el)?.shadowRoot?.querySelector("wt-form-actions")?.error;
  if (two) {
    await vi.waitFor(() => expect(message()).toContain("still owed"));
    windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay]")!.click();
    await vi.waitFor(() => expect(message()).toBe(t("copied_bill.refused_payment_in_flight")));
  } else if (result === "received") {
    await vi.waitFor(() =>
      expect(windowOf(el)?.shadowRoot?.querySelector("[data-pay-notice]")?.textContent).toContain(
        "was charged",
      ),
    );
    expect(message()).toBe("");
  } else {
    await vi.waitFor(() =>
      expect(message()).toBe(
        result === "authorization.not_permitted"
          ? t("override.not_permitted")
          : result === "clock.unconfirmed"
            ? codeMessage(result)
            : result === "bill.payment_not_stuck"
              ? t("bill_pay.cash_bill_changed")
              : t("sale.error"),
      ),
    );
    expect(windowOf(el)!.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
    if (result !== "clock.unconfirmed") expect(windowOf(el)?.bill?.stillOwed).toBe("32.00");
  }
});

it("offers only the restored card with no provider answer and keeps Pay live without a reader", async () => {
  const { panel, posts } = await restoredCardWindow(false, false, true);
  expect(panel.querySelector("wt-dialog")!.heading).toBe("Bill 1");
  const buttons = panel.querySelectorAll<HTMLElement>("[data-record-outcome]");
  expect(buttons).toHaveLength(1);
  const row = buttons[0]!.closest("[data-payment]")!;
  expect(row.getAttribute("data-payment")).toBe("missing");
  expect(row.textContent).toContain("Payment 2");
  expect(row.textContent).toContain("Restored bill");
  const collect = panel.querySelector<HTMLButtonElement>("[data-pay]")!;
  expect(collect.disabled).toBe(false);
  const actions = panel.querySelector("wt-form-actions")!;
  expect(actions.error).toBe(t("deferred_close.payment_unconfirmed"));
  collect.click();
  await vi.waitFor(() => expect(actions.error).toBe(t("copied_bill.refused_payment_in_flight")));
  expect(posts).toEqual([]);
});

it("lines up the restored card PIN step with its bold title", async () => {
  const { panel, el, attest } = await restoredCardWindow();
  attest.mockRejectedValue({ code: "pin.invalid" });
  await askForOutcome(panel, el, false);
  await expectApprovalStepLinesUp(windowOf(el)!);
  const title = panel.querySelector("wt-step-sheet")!.shadowRoot!.querySelector("h2")!;
  expect(getComputedStyle(title).textTransform).toBe("none");
});

it("Cancel on the PIN step keeps the restored card choice and note", async () => {
  const { panel, el } = await restoredCardWindow();
  await askForOutcome(panel, el, false);
  panel
    .querySelector("till-supervisor-override-dialog")!
    .shadowRoot!.querySelector<HTMLElement>(".cancel")!
    .click();
  await flush(el);
  expect(panel.querySelector("wt-combobox")?.value).toBe("received");
  expect(panel.querySelector("wt-input")?.value).toBe("Checked");
});

it("requires a note and PIN for the selected restored card and refreshes the amount after Not charged", async () => {
  const { panel, attest, getFindBill, el, getBillBalance, balance } = await restoredCardWindow();
  const click = (key: string) => panel.querySelector<HTMLElement>(key)!.click();
  click("[data-record-outcome]");
  await flush(el);
  const next = panel.querySelector<HTMLButtonElement>("[data-outcome-next]")!;
  const heading = panel.querySelector("wt-step-sheet")!.shadowRoot!.querySelector("h2")!;
  expect(
    heading.getBoundingClientRect().left + parseFloat(getComputedStyle(heading).paddingLeft),
  ).toBeCloseTo(panel.querySelector(".fact")!.getBoundingClientRect().left, 0);
  expect(next).toBeTruthy();
  expect(next.disabled).toBe(false);
  next.click();
  await flush(el);
  for (const field of [panel.querySelector("wt-combobox")!, panel.querySelector("wt-input")!]) {
    expect(field.error).toBe("");
    expect(field.invalid).toBe(true);
  }
  await vi.waitFor(() => expect(panel.activeElement).toBe(panel.querySelector("wt-combobox")));
  emit(panel.querySelector("wt-combobox[name=outcome]")!, "wt-change", { value: "failed" });
  await flush(el);
  expect(next.disabled).toBe(true);
  emit(panel.querySelector("wt-input[name=note]")!, "wt-change", {
    value: " No charge on statement ",
  });
  await flush(el);
  next.click();
  const approval = () => panel.querySelector("till-supervisor-override-dialog");
  await vi.waitFor(() => expect(approval()?.authorizers[0]?.displayName).toBe("Marta"));
  expect(attest).not.toHaveBeenCalled();
  getFindBill.mockResolvedValue({
    ...found,
    state: "part-paid",
    paid: "20.00",
    stillOwed: "32.00",
  });
  const override = { personId: "m", pin: "1234" };
  emit(approval()!, "override-confirm", override);
  await vi.waitFor(() =>
    expect(attest).toHaveBeenCalledWith("wo-52", "missing", {
      outcome: "failed",
      note: "No charge on statement",
      override,
    }),
  );
  await vi.waitFor(() => expect(windowOf(el)?.bill?.stillOwed).toBe("32.00"));
  expect(windowOf(el)!.shadowRoot!.querySelector("[data-record-outcome]")).toBeNull();
  expect(windowOf(el)!.shadowRoot!.querySelector("wt-form-actions")!.error).toContain("still owed");
  getBillBalance.mockResolvedValue(balance);
  await openCollectionPay(el);
  await takeCash(el, { tendered: "32.00" });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull(),
  );
  expect(dialog(el)).toBeNull();
  expect(ticket(el)).toBeNull();
});

it.each(["cancel", "retry"])(
  "failed staff read for a restored card lets the operator %s",
  async (action) => {
    const { panel, api, attest, el } = await restoredCardWindow();
    panel.querySelector<HTMLElement>("[data-record-outcome]")!.click();
    await flush(el);
    vi.mocked(api.listStaff).mockRejectedValueOnce(new Error("offline"));
    emit(panel.querySelector("wt-combobox")!, "wt-change", { value: "received" });
    emit(panel.querySelector("wt-input")!, "wt-change", { value: "Confirmed" });
    await flush(el);
    panel.querySelector<HTMLElement>("[data-outcome-next]")!.click();
    await vi.waitFor(() => expect(panel.textContent).toContain(t("login.load_failed")));
    expect(panel.querySelector("[data-outcome-next]")).toBeNull();
    const retry = panel.querySelector<HTMLElement>("[data-first-read-retry]")!;
    expect(retry.textContent).toContain("Try again");
    if (action === "retry") {
      retry.click();
      await vi.waitFor(() =>
        expect(
          panel.querySelector("till-supervisor-override-dialog")?.authorizers[0]?.displayName,
        ).toBe("Marta"),
      );
      emit(panel.querySelector("till-supervisor-override-dialog")!, "override-cancel", {});
      await flush(el);
      expect(panel.querySelector("wt-input")!.value).toBe("Confirmed");
      expect(panel.querySelector("wt-combobox")!.value).toBe("received");
    }
    panel.querySelector<HTMLElement>('[slot="cancel"]')!.click();
    await vi.waitFor(() => expect(panel.querySelector("[data-record-outcome]")).toBeTruthy());
    expect(attest).not.toHaveBeenCalled();
  },
);

it("closes the saved card decision and reports a load failure when the bill cannot refresh", async () => {
  const { panel, getFindBill, el, attest } = await restoredCardWindow();
  const confirm = await askForOutcome(panel, el, true);
  getFindBill.mockRejectedValueOnce(new Error("offline"));
  confirm();
  await vi.waitFor(() => expect(attest).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(windowOf(el)).toBeNull());
  expect(appText(el)).toContain(t("held.open_failed"));
});

it.each(
  ["advance", "final"].flatMap((kind) =>
    (kind === "advance" ? ["print", "email", "Back"] : ["print", "email"]).map((method) => ({
      kind,
      method,
    })),
  ),
)(
  "Received offers the $kind original by $method on Paid after a manager enters a PIN",
  async ({ kind, method }) => {
    const { panel, api, el, attest } = await restoredCardWindow();
    const advance = kind === "advance";
    const id = advance ? "advance-sale" : "wo-52";
    const print = vi.fn().mockResolvedValue(undefined);
    const email = vi.fn().mockResolvedValue({});
    const offers = vi.fn().mockResolvedValue({
      current: null,
      history: [],
      originalCompleted: false,
      actions: {
        email: { designation: "original" },
        print: null,
        retryOriginal: null,
        receiptInstead: null,
      },
    });
    Object.assign(api, {
      getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(null)),
      getTransactionReceipt: vi.fn().mockResolvedValue(invoiceOf("32.00")),
      getTransactionReceiptPrint: vi.fn().mockResolvedValue({ status: "not_queued" }),
      ...(advance
        ? {
            reprintTransaction: print,
            emailTransactionInvoice: email,
            getTransactionDeliveries: offers,
          }
        : { printReceipt: print, requestEmailDelivery: email, getReceiptEmailDeliveries: offers }),
    });
    attest.mockResolvedValue({
      outcome: "received",
      ...(advance ? { advanceSaleId: id } : { invoiceNumber: "F-0007" }),
    });
    panel.querySelector<HTMLElement>("[data-record-outcome]")!.click();
    await flush(el);
    emit(panel.querySelector("wt-combobox")!, "wt-change", { value: "received" });
    const note = panel.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    note.value = "Statement";
    note.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await flush(el);
    panel.querySelector<HTMLElement>("[data-outcome-next]")!.click();
    const approval = () => panel.querySelector("till-supervisor-override-dialog")!;
    await vi.waitFor(() => expect(approval()?.authorizers[0]?.displayName).toBe("Marta"));
    await chooseApprover(approval(), "m");
    await typeApproverPin(approval(), "1234");
    approval().shadowRoot!.querySelector<HTMLElement>(".authorize")!.click();
    await vi.waitFor(() =>
      expect(attest).toHaveBeenCalledWith("wo-52", "missing", {
        outcome: "received",
        note: "Statement",
        override: { personId: "m", pin: "1234" },
      }),
    );
    await vi.waitFor(() => expect(ticket(el)?.paid?.amount).toBe("32.00"));
    expect(windowOf(el)).toBeNull();
    const receipt = ticket(el)!;
    const paid = receipt.shadowRoot!.querySelector("till-paid-screen")!;
    expect(paid.backLabel).toBe("Bills");
    expect(paid.next).toBe("Back to Bills");
    const click = async (selector: string) => {
      const button = () => receipt.shadowRoot!.querySelector<HTMLElement>(selector);
      await vi.waitFor(() => expect(button()).toBeTruthy());
      button()!.click();
      await flush(el);
    };
    if (method === "Back") {
      await vi.waitFor(() => expect(offers).toHaveBeenCalledWith(id));
      await flush(el);
      emit(paid, "paid-back", {});
      await vi.waitFor(() => expect(print).toHaveBeenCalledWith(id));
      return;
    }
    await click("[data-paid-delivery]");
    if (method === "print") {
      await click("[data-test=print-receipt]");
      await vi.waitFor(() => expect(print).toHaveBeenCalledWith(id));
      return;
    }
    await click("[data-test=email-invoice]");
    expect(receipt.emailOpen).toBe(true);
    emit(receipt, "invoice-email-send", { recipient: "guest@example.org" });
    await vi.waitFor(() =>
      expect(email).toHaveBeenCalledWith(id, "guest@example.org", expect.any(String)),
    );
  },
);

it.each([
  ["cash", false],
  ["manual", false],
  ["cash", true],
  ["manual", true],
] as const)(
  "Check again warns when another till settled before the lost %s reached the box (cancelled %s)",
  async (method, cancelled) => {
    const getFindBill = vi.fn().mockResolvedValue(found);
    const getBillBalance = vi.fn().mockResolvedValue(owing);
    const { el, posts } = await findBill(
      [
        lostReply,
        refusal("server.internal", 500),
        refusal(cancelled ? "bill.nothing_outstanding" : "working_order.not_open", 409, {
          workingOrderId: "wo-52",
        }),
      ],
      { otherCardMachines: [{ id: "m-1", name: "BBVA", paysInto: "other" }] },
      { getFindBill, getBillBalance },
    );
    const shown = await payWith(el, method);
    await expect.poll(() => shown.confirmationLocked).toBe(true);
    getFindBill.mockResolvedValue(settledElsewhere);
    if (cancelled) getBillBalance.mockRejectedValue(new TypeError("offline"));
    else getBillBalance.mockResolvedValue(settled);
    await press(el, "[data-pay-confirm]");
    await expect.poll(() => posts).toHaveLength(3);
    expect(posts[2]).toEqual(posts[0]);
    await expect
      .poll(() => appRefusal(el)?.textContent ?? "")
      .toContain(t(method === "cash" ? "tender.owed_changed" : "tender.owed_changed_manual_card"));
  },
);

it.each(["settled", "shortfall", "offline"])(
  "Back accounts for a lost cash payment without resending (%s)",
  async (mode) => {
    const getFindBill = vi.fn().mockResolvedValue(found);
    const getBillBalance = vi.fn().mockResolvedValue(owing);
    const { el, posts } = await findBill(
      [lostReply, refusal("server.internal", 500), lostReply],
      {},
      { getFindBill, getBillBalance },
    );
    const shown = await payWith(el, "cash");
    await expect.poll(() => shown.confirmationLocked).toBe(true);
    getFindBill.mockResolvedValue(settledElsewhere);
    if (mode === "offline") getFindBill.mockRejectedValue(new TypeError("offline"));
    getBillBalance.mockResolvedValue(
      mode === "shortfall" ? { ...settled, outstanding: "20.00" } : settled,
    );
    await press(el, "[data-pay-back]");
    await expect.poll(() => dialog(el)).toBeNull();
    await flush(el);
    if (mode === "settled")
      await expect.poll(() => appText(el)).toContain(t("tender.owed_changed"));
    else {
      await expect.poll(() => windowOf(el)?.error).toBe("sale.unconfirmed");
      await openCollectionPay(el);
      await expect.poll(() => dialog(el)?.confirmationLocked).toBe(true);
    }
    expect(posts).toHaveLength(2);
  },
);

it("a failed bill read keeps the warning that the reader charged the card", async () => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el } = await findBill([refusal("sale.charged_not_recorded", 507)], {}, { getFindBill });
  await openCollectionPay(el);
  await readyBillCharge(el);
  getFindBill.mockRejectedValue(new TypeError("offline"));
  await takeBillPaymentFromDialog(el);
  await expect
    .poll(() => (dialog(el) ? redLine(dialog(el)!) : appText(el)))
    .toContain(t("bill_pay.charged_not_recorded"));
});

const waitingTwenty = {
  ...owing,
  reserved: "20.00",
  outstanding: "32.00",
  payments: [cardPaymentOf({ state: "pending", applied: "20.00", submissionId: "earlier" })],
};
it("a second card decline leaves the first €20 waiting and €32 payable", async () => {
  const getFindBill = vi.fn().mockResolvedValue(closedParty);
  const { el, api, posts } = await findBill(
    [
      () =>
        json({
          outcome: "declined",
          payment: cardPaymentOf({
            applied: "32.00",
            state: "failed",
            submissionId: posts[0]!.body!.submissionId as string,
          }),
          balance: waitingTwenty,
        }),
    ],
    { capabilities: [...readerTill.capabilities, "take-orders", "close-deferred"] },
    { getFindBill, boxBalance: waitingTwenty },
  );
  const choices = () =>
    ["[data-close-deferred]", "[data-reopen-bill]"].map(
      (selector) =>
        windowOf(el)?.shadowRoot?.querySelector<HTMLElement & { disabled: boolean }>(selector)
          ?.disabled,
    );
  expect(choices()).toEqual([false, false]);
  previewCard(api, "32.00");
  const shown = await payWith(el, "card");
  expect(inDialog(el, "wt-top-bar")).toBeTruthy();
  await press(el, "[data-pay-card-ask-take]");
  await expect.poll(() => posts).toHaveLength(1);
  await expect.poll(() => shown.busy).toBe(false);
  await flush(el);
  expect.soft(amountOn(shown)).toBe(money("32.00"));
  expect
    .soft(inDialog(el, "[data-payment]")?.querySelector("wt-menu-row")?.label ?? "")
    .toContain(money("20.00"));
  expect.soft(inDialog(el, "[data-check-pending]")).toBeTruthy();
  expect(shownLine(shown)).toBe(t("bill_pay.card_declined"));
  getFindBill.mockResolvedValue({ ...found, collectionStatus: null });
  await closeBillPay(el);
  await flush(el);
  expect(choices()).toEqual([true, true]);
});

function phoneCheckout() {
  const payment = cardPaymentOf({
    state: "pending",
    applied: "52.00",
    entry: "online",
    submissionId: "phone",
  });
  const held = { ...owing, reserved: "52.00", outstanding: "0.00", payments: [payment] };
  return { payment, held };
}

it("lets a cash-only till request a stop and announces the saved request", async () => {
  const { payment, held } = phoneCheckout();
  const getBillBalance = vi.fn().mockResolvedValue(held);
  const { el } = await findBill(
    [],
    { capabilities: ["take-cash"], cardProvider: "none", activeReaders: [], defaultReaderId: null },
    { getBillBalance, cancelBillReaderPayment: async () => ({ outcome: "requested" }) },
  );
  const shown = await openCollectionPay(el);
  const cancel = inDialog(el, "[data-cancel-online]");
  expect(cancel?.getAttribute("aria-label")).toContain("52.00");
  getBillBalance.mockResolvedValue({ ...held, payments: [{ ...payment, stopRequested: true }] });
  cancel!.click();
  await expect
    .poll(() => shown.shadowRoot?.activeElement?.textContent?.trim())
    .toBe("Stop requested. Checking the payment…");
  expect(getComputedStyle(shown.shadowRoot!.activeElement!).outlineStyle).toBe("none");
  expect(inDialog(el, "[data-cancel-online]")).toBeNull();
});

it.each([
  ["unknown", "The box did not answer."],
  ["unavailable", "The payment could not be cancelled."],
])("explains a phone cancellation that is %s", async (outcome, message) => {
  const { held, payment } = phoneCheckout();
  const getBillBalance = vi.fn().mockResolvedValue(held);
  const { el } = await findBill(
    [],
    {},
    { getBillBalance, cancelBillReaderPayment: async () => ({ outcome }) },
  );
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const shown = await openCollectionPay(el);
    inDialog(el, "[data-cancel-online]")!.click();
    await flush(el);
    expect(redLine(shown)).toBe(message);
    getBillBalance.mockResolvedValue(
      outcome === "unknown" ? { ...held, payments: [{ ...payment, stopRequested: true }] } : owing,
    );
    await vi.advanceTimersByTimeAsync(10_000);
    await flush(el);
    expect(inDialog(el, "[data-cancel-online]")).toBeNull();
    expect(redLine(shown)).toBeFalsy();
  } finally {
    vi.useRealTimers();
  }
});

it("returns from Pay when the guest pays elsewhere", async () => {
  const { payment, held } = phoneCheckout();
  const getBillBalance = vi.fn().mockResolvedValue(held);
  const { el } = await findBill([], {}, { getBillBalance });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    await openCollectionPay(el);
    getBillBalance.mockResolvedValue({ ...settled, payments: [{ ...payment, state: "received" }] });
    await vi.advanceTimersByTimeAsync(10_000);
    await flush(el);
    expect(dialog(el)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("cancels the phone checkout and offers cash only after the box releases it", async () => {
  const { held } = phoneCheckout();
  const getBillBalance = vi.fn().mockResolvedValue(held);
  const { el, posts } = await findBill([], {}, { getBillBalance });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const shown = await openCollectionPay(el);
    expect(redLine(shown)).toBeFalsy();
    expect(cardLabel(shown)).toContain("52.00");
    inDialog(el, "[data-quiet-pay-cash]")!.click();
    await flush(el);
    expect(redLine(shown)).toBe("This bill is being paid online.");
    const cancel = inDialog(el, "[data-cancel-online]");
    expect(cancel?.textContent?.trim()).toBe("Cancel payment");
    cancel!.click();
    await expect.poll(() => posts[0]?.path).toBe("/api/working-orders/wo-52/payments/phone/cancel");
    await flush(el);
    expect(offered(shown)).toEqual(["greyed", "greyed", "greyed"]);
    getBillBalance.mockResolvedValue(owing);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect.poll(() => offered(shown)[1]).toBe("on");
    expect(inDialog(el, "[data-cancel-online]")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("one waiting card leaves the other card available for replacement when the box offers it", async () => {
  const payments = [true, false].map((canChoose, i) =>
    cardPaymentOf({
      id: "pay-" + i,
      submissionId: "card-" + i,
      state: "pending",
      applied: "26.00",
      ...(canChoose ? { canChoose: true as const } : {}),
    }),
  );
  const { el } = await findBill(
    [],
    {},
    { boxBalance: { ...owing, reserved: "52.00", outstanding: "0.00", payments } },
  );
  const shown = await openCollectionPay(el);
  expect(inDialog(el, "[data-count-paid]")).toBeTruthy();
  expect(offered(shown)).toEqual(["on", "on", "on"]);
});

it.each(["contribution", "share"] as const)(
  "a part-paid bill's first balance, read after the waiter chose %s, leaves what they chose",
  async (way) => {
    const row = { ...partPaid("42.00"), state: "part-paid" as const };
    const read = deferred<BillBalance>();
    const { el } = await findBill(
      [],
      {},
      {
        listOnly: true,
        listTransactions: vi.fn().mockResolvedValue(openPage([row])),
        getFindBill: vi.fn().mockResolvedValue(row),
        getBillBalance: vi.fn(() => read.promise),
        previewBillPayment: vi.fn().mockResolvedValue(cash("16.00", "0.00")),
      },
    );
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
    await expect.poll(() => dialog(el)).not.toBeNull();
    await flush(el);
    await choosePayWay(el, way);
    if (way === "contribution") {
      for (const key of "13.50")
        await userEvent.click(
          inDialog(el, "[data-amount-pay] till-numeric-pad")!.shadowRoot!.querySelector(
            `[data-key="${key}"]`,
          )!,
        );
      expect(inDialog(el, '[data-amount-pay] [name="amount"]')).toHaveProperty("value", "13.50");
    }

    read.resolve({ ...owing, received: "20.00", outstanding: "32.00" });
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("32.00");
    await flush(el);

    if (way === "contribution") {
      expect(inDialog(el, '[data-amount-pay] [name="amount"]')).toHaveProperty("value", "13.50");
      expect(inDialog(el, "[data-amount-continue]")?.textContent).toContain(money("13.50"));
    } else {
      expect(inDialog(el, "till-split-equally")).not.toBeNull();
      expect(location.pathname).toMatch(/\/payment\/split$/);
      await splitAmong(el, 2);
      expect(inDialog(el, "[data-amount-pay]")).toBeNull();
      expect(location.pathname).toMatch(/\/payment\/share$/);
    }
  },
);

it("Back after paying €16 of €32 from the list reads the new balance for the list", async () => {
  const row = { ...partPaid("42.00"), state: "part-paid" as const };
  const listTransactions = vi.fn().mockResolvedValue(openPage([row]));
  const balance = { ...owing, received: "20.00", outstanding: "32.00" };
  const payment = paymentOf({ applied: "16.00", tendered: "16.00", change: "0.00" });
  const takeBillPayment = vi.fn().mockResolvedValue({
    outcome: "received",
    payment,
    balance: { ...balance, received: "36.00", outstanding: "16.00", payments: [payment] },
  });
  const { el } = await findBill(
    [],
    {},
    {
      listOnly: true,
      listTransactions,
      getFindBill: vi.fn().mockResolvedValue(row),
      boxBalance: balance,
      previewBillPayment: vi.fn().mockResolvedValue(cash("16.00", "0.00")),
      takeBillPayment,
    },
  );
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await expect.poll(() => dialog(el)?.amount).toBe("32.00");
  await type(el, "amount", "16");
  listTransactions
    .mockClear()
    .mockResolvedValue(openPage([{ ...row, paid: "36.00", stillOwed: "16.00" }]));
  await takeCash(el, { tendered: "16.00" });
  await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("16.00");
  await expect.poll(() => listTransactions).toHaveBeenCalled();
  listTransactions.mockClear();
  await closeBillPay(el);
  await expect.poll(() => listTransactions).toHaveBeenCalled();
});

it.each([
  ["received", false],
  ["declined", false],
  ["failed", false],
  ["received", true],
  ["declined", true],
] as const)(
  "returning from the list checks the timed-out reader before closing a settled bill (%s, awaiting handover %s)",
  async (state, handover) => {
    const { el, api, end, getFindBill } = await unsettledCard([], { counter: true, phone: true });
    await closeWindow(el);
    api.printReceipt = vi.fn().mockResolvedValue(undefined);
    if (handover) getFindBill.mockResolvedValue({ ...settledElsewhere, partyId: null });
    else getFindBill.mockRejectedValue({ code: "working_order.not_found", status: 404 });
    const open = () =>
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: found,
      });
    open();
    await expect.poll(() => appText(el)).toContain(t("sale.unconfirmed"));
    expect(api.printReceipt).not.toHaveBeenCalled();
    vi.mocked(api.listTransactions).mockResolvedValue(openPage([]));
    end(state, settled);
    open();
    await expect.poll(() => api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", OWED_PRINT);
    await expect.poll(() => openBills(el)).toEqual([]);
    if (state !== "received") await expectLateDecline(el);
  },
);

it.each([true, false])(
  "checking missing cash on return (awaiting handover %s) warns only the same operator",
  async (handover) => {
    const getFindBill = vi.fn().mockResolvedValue(found);
    const getBillBalance = vi.fn().mockResolvedValue(owing);
    const { el } = await findBill(
      [lostReply, refusal("server.internal", 500)],
      { fullInvoices: true },
      { getFindBill, getBillBalance },
    );
    const shown = await payWith(el, "cash");
    await expect.poll(() => shown.confirmationLocked).toBe(true);
    await press(el, "[data-pay-back]");
    await expect.poll(() => dialog(el)).toBeNull();
    expect(
      windowOf(el)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        "[data-full-invoice-instead]",
      )?.disabled,
    ).toBe(true);
    await closeWindow(el);
    if (handover) {
      getFindBill.mockResolvedValue({ ...settledElsewhere, partyId: null });
      getBillBalance.mockResolvedValue(settled);
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: found,
      });
      await expect.poll(() => appText(el)).toContain(t("tender.owed_changed"));
      return;
    }
    getFindBill.mockRejectedValue({ code: "working_order.not_found", status: 404 });
    const read = deferred<BillBalance>();
    getBillBalance.mockClear().mockReturnValue(read.promise);
    emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: found });
    await expect.poll(() => getBillBalance).toHaveBeenCalled();
    await signInAgain(el);
    read.resolve(owing);
    await flush(el, 10);
    expect(appText(el)).not.toContain(t("sale.unconfirmed"));
  },
);

it.each([false, true])("the guest share names the found bill (Counter %s)", async (counter) => {
  const row = counter
    ? { ...found, partyId: null, tables: [], label: "Lunch" }
    : { ...found, tables: ["Garden"] };
  const { el, api } = await findBill([], {}, { getFindBill: vi.fn().mockResolvedValue(row) });
  previewCard(api, "26.00");
  await openCollectionPay(el);
  await splitAmong(el, 2, { guestAsked: true });
  const guest = dialog(el)?.shadowRoot?.querySelector("till-guest-bill");
  expect(guest?.shadowRoot?.querySelector("[data-guest-table]")?.textContent?.trim()).toBe(
    counter ? "Lunch" : "Garden",
  );
});

it.each([
  [true, "share"],
  [false, "share"],
  [true, "contribution"],
  [false, "contribution"],
] as const)(
  "an unanswered card offers Check again without the next guest (phone %s, %s)",
  async (smallScreen, kind) => {
    await pageAt(smallScreen ? 390 : 1280, smallScreen ? 844 : 800);
    onTestFinished(resetPage);
    const payment = cardPaymentOf({
      state: "pending",
      applied: "26.00",
      entry: "reader",
      kind,
      ...(kind === "share" && { shareOf: 2 }),
    });
    const balance = { ...owing, reserved: "26.00", outstanding: "26.00", payments: [payment] };
    const { el, api } = await findBill(
      [() => json({ outcome: "timeout", payment, balance })],
      {},
      { smallScreen },
    );
    previewCard(api, "26.00");
    await openCollectionPay(el);
    if (kind === "share") await splitAmong(el, 2);
    else {
      await choosePayWay(el, "contribution");
      await type(el, "amount", "26");
    }
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => dialog(el)?.taken?.pending).toBeTruthy();
    expect(inDialog(el, "till-paid-screen")).toBeNull();
    expect(inDialog(el, "[data-check-pending]")).toBeTruthy();
    await flush(el);
    expect(amountOn(dialog(el)!)).toBe(money("26.00"));
    expect(edges(dialog(el)!)).toEqual(smallScreen ? [0, 390] : [860, 1280]);
    expect(offered(dialog(el)!)).toEqual(["none", "none", "none"]);
  },
);

it("another till pays during Guest 1's payment so Guest 2 sees only the rest", async () => {
  const first = paymentOf({
    applied: "26.00",
    tendered: "26.00",
    change: "0.00",
    kind: "share",
    shareOf: 2,
  });
  const other = {
    ...first,
    id: "p2",
    submissionId: "other",
    applied: "10.00",
    tendered: "10.00",
    kind: "contribution",
  };
  const balance = { ...owing, received: "36.00", outstanding: "16.00", payments: [first, other] };
  const { el, api } = await findBill(
    [],
    {},
    {
      previewBillPayment: vi.fn().mockResolvedValue(cash("26.00", "0.00")),
      takeBillPayment: vi.fn().mockResolvedValue({ outcome: "received", payment: first, balance }),
    },
  );
  await openCollectionPay(el);
  await splitAmong(el, 2);
  await type(el, "tendered", "26");
  vi.mocked(api.getFindBill).mockResolvedValue({
    ...found,
    state: "part-paid",
    paid: "36.00",
    stillOwed: "16.00",
  });
  await takeBillPaymentFromDialog(el);
  await expect
    .poll(() => dialog(el)?.shadowRoot?.querySelector("till-paid-screen")?.next)
    .toBe("Next: Guest 2\u00a0· " + money("16.00"));
  await pageAt(390, 844);
  onTestFinished(resetPage);
  setLocale("es");
  el.requestUpdate();
  await flush(el, 5);
  await document.fonts.ready;
  const bar = inDialog(el, "till-paid-screen")!.shadowRoot!.querySelector("wt-top-bar")!;
  const label = bar.shadowRoot!.querySelector<HTMLElement>('[part="back-label"]')!;
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
});
const placedCounter = {
  ...found,
  partyId: null,
  collectionStatus: null,
  invoiceNumber: null,
  saleId: undefined,
};
it("A2229 a placed Counter cash settlement after staff change requests the owed receipt", async () => {
  const answer = deferred<Response>();
  const printReceipt = vi.fn().mockResolvedValue(undefined);
  const listTransactions = vi.fn().mockResolvedValue(openPage([found]));
  const { el, posts } = await findBill(
    [() => answer.promise],
    {},
    {
      smallScreen: true,
      getFindBill: vi.fn().mockResolvedValue(placedCounter),
      printReceipt,
      listTransactions,
    },
  );
  await payWith(el, "cash");
  await expect.poll(() => posts).toHaveLength(1);
  await signInAgain(el);
  emit(shell(el), "find-bill");
  await flush(el);
  await reopen(el);
  await expect.poll(() => windowOf(el)?.paymentSending).toBe(true);
  listTransactions.mockResolvedValue(openPage([]));
  answer.resolve(receivedCash());
  await expect.poll(() => windowOf(el)).toBeNull();
  expect(ticket(el)).toBeNull();
  await expect.poll(() => printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", OWED_PRINT);
});

it("a placed Counter cash settlement between staff asks again at the next sign-in", async () => {
  const answer = deferred<Response>();
  const printReceipt = vi.fn().mockRejectedValueOnce({ status: 401 }).mockResolvedValue(undefined);
  const { el, posts } = await findBill(
    [() => answer.promise],
    {},
    {
      smallScreen: true,
      getFindBill: vi.fn().mockResolvedValue(placedCounter),
      printReceipt,
    },
  );
  await payWith(el, "cash");
  await expect.poll(() => posts).toHaveLength(1);
  emit(shell(el), "logout");
  await discardUnsavedLeave(el);
  answer.resolve(receivedCash());
  await expect.poll(() => printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", OWED_PRINT);
  await signInLuis(el);
  await expect.poll(() => printReceipt).toHaveBeenCalledTimes(2);
  expect(printReceipt).toHaveBeenLastCalledWith("wo-52", OWED_PRINT);
  expect(ticket(el)).toBeNull();
});

it.each(["declined", "failed"] as const)(
  "the window reports a %s card when another till settled the bill",
  async (state) => {
    const { el, api, end } = await unsettledCard([], { counter: true, phone: true });
    api.printReceipt = vi.fn().mockResolvedValue(undefined);
    end(state, settled);
    emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52", check: true });
    await expect.poll(() => windowOf(el)).toBeNull();
    expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", OWED_PRINT);
    await expectLateDecline(el);
  },
);

it("Back during Check again still asks for the receipt and reports the payment", async () => {
  const payment = cardPaymentOf({ state: "pending", applied: "52.00", entry: "reader" });
  const row = { ...found, collectionStatus: null, pendingReader: true };
  const answer = deferred<BillPaymentResult>();
  const checkBillReaderPayment = vi.fn(() => answer.promise);
  const printReceipt = vi.fn().mockResolvedValue(undefined);
  const { el } = await findBill(
    [],
    {},
    {
      listOnly: true,
      getFindBill: vi.fn().mockResolvedValue(row),
      boxBalance: { ...owing, outstanding: "0.00", reserved: "52.00", payments: [payment] },
      checkBillReaderPayment,
      printReceipt,
    },
  );
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await waitForReaderCheck(el);
  inDialog(el, "[data-quiet-pay-card]")!.click();
  await expect.poll(() => checkBillReaderPayment).toHaveBeenCalledOnce();
  await closeBillPay(el);
  const received = { ...payment, state: "received" as const };
  answer.resolve({
    outcome: "received",
    payment: received,
    balance: { ...settled, payments: [received] },
  });
  await expect.poll(() => printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", OWED_PRINT);
  await expect
    .poll(
      () =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-nfc-notice]")
          ?.message,
    )
    .toContain(t("bill_pay.late_received").replace("{amount}", money("52.00")));
  expect(ticket(el)).toBeNull();
});

it("says on Paid that a bill collected in part from its window gets its receipt at the end", async () => {
  const payment = paymentOf({ kind: "contribution", applied: "20.00", tendered: "20.00" });
  const balance = { ...owing, received: "20.00", outstanding: "32.00", payments: [payment] };
  const { el } = await findBill(
    [() => json({ outcome: "received", payment, balance })],
    {},
    { previewBillPayment: vi.fn().mockResolvedValue(cash("20.00", "0.00")) },
  );
  await openCollectionPay(el);
  await choosePayWay(el, "contribution");
  await type(el, "amount", "20");
  await takeCash(el, { tendered: "20.00" });
  await expect
    .poll(() => dialog(el)?.shadowRoot!.querySelector("till-paid-screen")?.receiptLine)
    .toBe("Receipt at the end, with the bill");
});

it("the next person sees €32 left when the previous person's €20 arrives late", async () => {
  const answer = deferred<Response>();
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el, posts } = await findBill(
    [() => answer.promise],
    {},
    {
      getFindBill,
      previewBillPayment: vi.fn().mockResolvedValue(cash("20.00", "0.00")),
    },
  );
  await openCollectionPay(el);
  await choosePayWay(el, "contribution");
  await type(el, "amount", "20");
  await takeCash(el, { tendered: "20.00" });
  await expect.poll(() => posts).toHaveLength(1);
  await signInAgain(el);
  emit(shell(el), "find-bill");
  await flush(el);
  await reopen(el);
  await expect.poll(() => windowOf(el)?.bill?.stillOwed).toBe("52.00");
  getFindBill.mockResolvedValue({
    ...found,
    state: "part-paid",
    stillOwed: "32.00",
    paid: "20.00",
  });
  const payment = paymentOf({ applied: "20.00", tendered: "20.00", change: "0.00" });
  answer.resolve(
    json({
      outcome: "received",
      payment,
      balance: { ...owing, received: "20.00", outstanding: "32.00", payments: [payment] },
    }),
  );
  await expect.poll(() => windowOf(el)?.bill?.stillOwed).toBe("32.00");
  expect(ticket(el)).toBeNull();
});

const earlierDecline = () => t("bill_pay.late_not_charged").replace("{amount}", money("52.00"));

async function expectLateDecline(el: TillApp) {
  const box = () => pageOf(el)?.querySelector("wt-banner[variant=floating-dismissible]");
  await expect.poll(() => box()?.textContent).toContain(earlierDecline());
  expect(box()!.getBoundingClientRect().bottom).toBeLessThan(innerHeight);
  emit(box()!, "wt-close");
  await expect.poll(box).toBeNull();
}

it.each([true, false])(
  "Back during Check again reports the earlier decline (window open %s)",
  async (windowOpen) => {
    const reply = deferred<Response>();
    const { el, api, posts } = await readerTimedOut(false, () => reply.promise);
    inDialog(el, "[data-quiet-pay-card]")!.click();
    await expect.poll(() => posts).toHaveLength(2);
    await closeBillPay(el);
    if (!windowOpen) await closeWindow(el);
    vi.mocked(api.getFindBill).mockResolvedValue(found);
    const payment = { ...timeoutFor(posts).payment, state: "declined" as const };
    const balance = { ...owing, payments: [payment] };
    vi.mocked(api.getBillBalance).mockResolvedValue(balance);
    reply.resolve(json({ outcome: "declined", payment, balance }));
    if (windowOpen) await expect.poll(() => windowLine(el)).toContain(earlierDecline());
    else await expectLateDecline(el);
  },
);
it("a late table payment requests the receipt after a change of staff", async () => {
  const answer = deferred<BillPaymentResult>();
  const printReceipt = vi.fn().mockResolvedValue(undefined);
  const takeBillPayment = vi.fn(() => answer.promise);
  const api = stubApi({
    printReceipt,
    takeBillPayment,
    previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  await takeCash(el, { tendered: "120" });
  await expect.poll(() => takeBillPayment).toHaveBeenCalledOnce();
  await signInAgain(el);
  answer.resolve(
    takenOf(
      { applied: "120.00", tendered: "120.00" },
      { status: "settled", received: "120.00", outstanding: "0.00" },
      invoiceOf("120.00"),
    ),
  );
  await expect.poll(() => printReceipt).toHaveBeenCalledExactlyOnceWith("wo-4", OWED_PRINT);
  expect(ticket(el)).toBeNull();
});

it.each(["staff", "bill", "window"])(
  "keeps a late decline for the original bill after a change of %s",
  async (change) => {
    const reply = deferred<Response>();
    const { el, api, posts } = await readerTimedOut(false, () => reply.promise);
    const checked = vi.spyOn(BillPaymentResults.prototype, "checkPending");
    onTestFinished(() => void checked.mockRestore());
    inDialog(el, "[data-quiet-pay-card]")!.click();
    await expect.poll(() => posts).toHaveLength(2);
    await closeBillPay(el);
    await closeWindow(el);
    const payment = { ...timeoutFor(posts).payment, state: "declined" as const };
    const balance = { ...owing, payments: [payment] };
    vi.mocked(api.getFindBill).mockImplementation(async (id) =>
      id === "wo-53" ? otherBill : found,
    );
    vi.mocked(api.getBillBalance).mockResolvedValue(owing);
    if (change === "staff") {
      await signInAgain(el);
      emit(shell(el), "find-bill");
      await flush(el);
    } else {
      emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", {
        row: otherBill,
      });
      await expect.poll(() => windowOf(el)?.bill?.workingOrderId).toBe("wo-53");
      if (change === "bill") await openCollectionPay(el);
    }
    reply.resolve(json({ outcome: "declined", payment, balance }));
    await checked.mock.results[0]!.value;
    await flush(el);
    expect(page.getByText(earlierDecline()).query()).toBeNull();
    if (change !== "staff") {
      if (change === "bill") await closeBillPay(el);
      await closeWindow(el);
    }
    await reopen(el);
    expect(redLine(windowOf(el)!)).toBe(t("find_bill.reader_unanswered"));
  },
);

it.each(["pending", "received", "staff change during refresh"])(
  "a late reader answer after Back keeps the window accurate (%s)",
  async (state) => {
    const reply = deferred<Response>();
    const { el, api, posts } = await readerTimedOut(false, () => reply.promise);
    const checked = vi.spyOn(BillPaymentResults.prototype, "checkPending");
    onTestFinished(() => void checked.mockRestore());
    inDialog(el, "[data-quiet-pay-card]")!.click();
    await expect.poll(() => posts).toHaveLength(2);
    await closeBillPay(el);
    const row = deferred<typeof found>();
    const read = vi
      .mocked(api.getFindBill)
      .mockClear()
      .mockImplementation(() => row.promise);
    if (state === "pending") {
      reply.resolve(json({ ...timeoutFor(posts), outcome: "pending" }));
      await checked.mock.results[0]!.value;
      await flush(el);
      expect(read).not.toHaveBeenCalled();
      expect(redLine(windowOf(el)!)).toBe(t("find_bill.reader_unanswered"));
      return;
    }
    const payment = {
      ...timeoutFor(posts).payment,
      state: "received" as const,
      applied: "20.00",
      charged: "20.00",
    };
    const balance = { ...owing, received: "20.00", outstanding: "32.00", payments: [payment] };
    reply.resolve(json({ outcome: "received", payment, balance }));
    await expect.poll(() => read).toHaveBeenCalled();
    if (state !== "received") await signInAgain(el);
    const changed = { ...found, stillOwed: "32.00", paid: "20.00" };
    row.resolve(changed);
    await checked.mock.results[0]!.value;
    if (state === "received") {
      await expect.poll(() => windowOf(el)?.bill?.stillOwed).toBe("32.00");
      expect(windowOf(el)!.shadowRoot!.querySelector("[data-pay-notice]")?.textContent).toContain(
        money("20.00"),
      );
      expect(windowLine(el)).toBe("");
    } else {
      emit(shell(el), "find-bill");
      await flush(el);
      await reopen(el);
      expect(redLine(windowOf(el)!)).toBe(t("find_bill.reader_unanswered"));
    }
  },
);

it("reports a bill settled without the earlier card when Pay opens again", async () => {
  const { el, end } = await unsettledCard();
  Object.assign(end("received", settled), {
    payments: [paymentOf({ applied: "52.00", tendered: "52.00" })],
  });
  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52", check: true });
  await expect.poll(() => windowOf(el)).toBeNull();
  await expect.poll(() => appText(el)).toContain(t("tender.owed_changed_manual_card"));
});

it("Check again answered after Back still requests the receipt after sign-out", async () => {
  const reply = deferred<Response>();
  const { el, api, posts } = await readerTimedOut(false, () => reply.promise);
  api.printReceipt = vi.fn().mockResolvedValue(undefined);
  inDialog(el, "[data-quiet-pay-card]")!.click();
  await expect.poll(() => posts).toHaveLength(2);
  await closeBillPay(el);
  await signInAgain(el);
  const payment = { ...timeoutFor(posts).payment, state: "received" as const };
  reply.resolve(
    json({ outcome: "received", payment, balance: { ...settled, payments: [payment] } }),
  );
  await expect.poll(() => api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", OWED_PRINT);
  expect(ticket(el)).toBeNull();
});

it("a failed check leaves the lost reader request locked", async () => {
  const { el } = await findBill([lostReply, refusal("venue.time_zone_not_ready", 409)]);
  await payWith(el, "card");
  await expect.poll(() => inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
  expect(dialog(el)?.confirmationLocked).toBe(true);
});

it("a missing second charge never adopts another till's pending card", async () => {
  const { el, api } = await findBill(
    [lostReply, () => json({ outcome: "not_received" })],
    {},
    { boxBalance: waitingTwenty },
  );
  previewCard(api, "32.00");
  const shown = await payWith(el, "card");
  await press(el, "[data-pay-card-ask-take]");
  await expect.poll(() => redLine(shown)).toBe(t("bill_pay.not_received"));
  expect(windowOf(el)?.error).toBeUndefined();
});

it("a missing second charge keeps the first card warning, decline and receipt", async () => {
  const getFindBill = vi.fn().mockResolvedValue(closedParty);
  const first = waitingTwenty.payments[0]!;
  const { el, api, posts } = await findBill(
    [
      () => json({ outcome: "timeout", payment: first, balance: waitingTwenty }),
      lostReply,
      refusal("server.internal", 500),
      () => json({ outcome: "not_received" }),
    ],
    {},
    { getFindBill, boxBalance: waitingTwenty },
  );
  api.printReceipt = vi.fn().mockResolvedValue(undefined);
  previewCard(api, "32.00");
  await payWith(el, "card");
  await press(el, "[data-pay-card-ask-take]");
  await expect.poll(() => windowOf(el)?.error).toBe("find_bill.reader_unanswered");
  await closeBillPay(el);
  const shown = await payWith(el, "card");
  await press(el, "[data-pay-card-ask-take]");
  await expect.poll(() => redLine(shown)).toBe(t("bill_pay.unconfirmed"));
  getFindBill.mockResolvedValue(settledElsewhere);
  const declined = { ...first, state: "declined", submissionId: posts[0]!.body!.submissionId };
  api.getBillBalance = vi.fn().mockResolvedValue({
    ...settled,
    payments: [declined, paymentOf({ applied: "52.00" })],
  });
  await press(el, "[data-pay-confirm]");
  const message = t("bill_pay.late_not_charged").replace("{amount}", money("20.00"));
  await expect.poll(() => pageOf(el)?.textContent).toContain(message);
  expect(appText(el)).toContain(t("bill_pay.not_received"));
  await expect.poll(() => api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", OWED_PRINT);
});

it("a missing charge is explained on the list after another till settles", async () => {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const { el, api } = await findBill(
    [lostReply, refusal("server.internal", 500), () => json({ outcome: "not_received" })],
    {},
    { getFindBill },
  );
  await payWith(el, "card");
  await expect.poll(() => inDialog(el, "wt-form-actions")?.error).toBe(t("bill_pay.unconfirmed"));
  getFindBill.mockResolvedValue(settledElsewhere);
  api.getBillBalance = vi.fn().mockResolvedValue({
    ...settled,
    payments: [paymentOf({ applied: "52.00", tendered: "52.00" })],
  });
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => dialog(el)).toBeNull();
  await expect.poll(() => appText(el)).toContain(t("bill_pay.not_received"));
});

it("a missing answer cannot release a card already reported charged", async () => {
  const { el } = await findBill([
    refusal("sale.charged_not_recorded", 507),
    () => json({ outcome: "not_received" }),
  ]);
  const shown = await payWith(el, "card");
  await expect.poll(() => redLine(shown)).toContain(t("bill_pay.charged_not_recorded"));
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => shown.busy).toBe(false);
  expect(redLine(shown)).toContain(t("bill_pay.charged_not_recorded"));
  expect(shown.confirmationLocked).toBe(true);
});

const invoiceTill = {
  fullInvoices: true,
  capabilities: [...readerTill.capabilities, "take-orders"],
};
const placedWindow = () => ({
  smallScreen: true,
  getFindBill: vi.fn().mockResolvedValue(placedCounter),
});
const full = (revision: number, legalName: string) => ({
  id: "wo-52",
  revision,
  invoiceType: "F1",
  recipient: { taxId: "B12345674", legalName },
});

it("A2298 reads the placed customer's invoice only at Pay and names that customer on Cash", async () => {
  const retrievePlacedOrder = vi.fn().mockResolvedValue({
    ...full(17, "Harbour Foods SL"),
    invoiceDelivery: { medium: "email", recipient: "orders@example.com" },
  });
  const { el, posts } = await findBill([receivedCash], invoiceTill, {
    ...placedWindow(),
    retrievePlacedOrder,
  });
  expect(retrievePlacedOrder).not.toHaveBeenCalled();
  const shown = await openCollectionPay(el);
  await expect
    .poll(() => shown.savedInvoice)
    .toMatchObject({
      name: "Harbour Foods SL",
      delivery: { by: "email", address: "orders@example.com" },
    });
  await takeCash(el, { tendered: "60.00" });
  await expect
    .poll(() => posts.map((post) => post.body))
    .toMatchObject([{ shownInvoice: { taxId: "B12345674" }, expectedEdit: null }]);
});

it("A2298 refreshes the placed customer after a refused charge before retrying", async () => {
  const retrievePlacedOrder = vi
    .fn()
    .mockResolvedValueOnce({ id: "wo-52", revision: 17, invoiceType: "F2" })
    .mockResolvedValue(full(18, "Harbour Foods SL"));
  const { el, posts } = await findBill(
    [refusal("invoice.choice_changed", 409), receivedCash],
    invoiceTill,
    {
      ...placedWindow(),
      retrievePlacedOrder,
    },
  );
  const shown = await payWith(el, "cash");
  await expect.poll(() => shown.savedInvoice?.name).toBe("Harbour Foods SL");
  await takeCash(el, { tendered: "60.00" });
  await expect
    .poll(() => posts.map((post) => post.body))
    .toMatchObject([{ shownInvoice: null }, { shownInvoice: { taxId: "B12345674" } }]);
});

it("A2298 Receipt instead saves the found revision and Cash no longer names the customer", async () => {
  const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 18 });
  const retrievePlacedOrder = vi
    .fn()
    .mockResolvedValueOnce({
      ...full(17, "Harbour Foods SL"),
      invoiceDelivery: { medium: "email", recipient: "orders@example.com" },
    })
    .mockResolvedValue({ id: "wo-52", revision: 18, invoiceType: "F2" });
  const { el, posts } = await findBill([receivedCash], invoiceTill, {
    ...placedWindow(),
    retrievePlacedOrder,
    setOrderInvoiceChoice,
  });
  const shown = await openCollectionPay(el);
  await expect.poll(() => shown.invoiceChoiceOffered).toBe(true);
  await payReceiptInstead(el);
  expect(setOrderInvoiceChoice).toHaveBeenCalledWith("wo-52", {
    revision: 17,
    invoiceType: "F2",
    recipient: null,
    expectedEdit: null,
  });
  await expect.poll(() => shown.savedInvoice).toBeNull();
  await takeCash(el, { tendered: "60.00" });
  await expect.poll(() => posts.map((post) => post.body)).toMatchObject([{ shownInvoice: null }]);
});

it("A2298 Full invoice instead saves the customer against the placed bill before Cash", async () => {
  const recipient = {
    taxId: "12345678Z",
    legalName: "Example Guest",
    address: "1 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };
  const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 18 });
  const retrievePlacedOrder = vi
    .fn()
    .mockResolvedValueOnce({ id: "wo-52", revision: 17, invoiceType: "F2" })
    .mockResolvedValue({
      id: "wo-52",
      revision: 18,
      invoiceType: "F1",
      recipient,
      invoiceDelivery: { medium: "a4", pagePrinterId: OFFICE.id },
    });
  const { el, posts } = await findBill([receivedCash], invoiceTill, {
    ...placedWindow(),
    getInvoiceDeliveryOptions: vi
      .fn()
      .mockResolvedValue({ printers: [OFFICE], emailAvailable: false }),
    retrievePlacedOrder,
    setOrderInvoiceChoice,
  });
  const shown = await openCollectionPay(el);
  const form = await openPayInvoice(el);
  await fill(form, SPANISH_CUSTOMER);
  await useFullInvoice(el, form);
  expect(setOrderInvoiceChoice).toHaveBeenCalledWith(
    "wo-52",
    expect.objectContaining({
      revision: 17,
      invoiceType: "F1",
      recipient,
      expectedEdit: null,
    }),
  );
  await expect.poll(() => shown.savedInvoice?.name).toBe(SPANISH_CUSTOMER.legalName);
  await takeCash(el, { tendered: "60.00" });
  await expect
    .poll(() => posts.map((post) => post.body))
    .toMatchObject([{ shownInvoice: { taxId: SPANISH_CUSTOMER.taxId } }]);
});

it("A2298 Print saves the found customer's delivery before the Cash preview", async () => {
  await pageAt(390, 844);
  const office = equipmentItem(OFFICE.id, OFFICE.name, { kind: "a4" });
  const recipient = { taxId: "B12345674", legalName: "Harbour Foods SL", address: "2 Main Street" };
  const order = { id: "wo-52", revision: 17, invoiceType: "F1", recipient };
  const delivery = { medium: "a4", pagePrinterId: OFFICE.id };
  const save = vi.fn().mockResolvedValue({ revision: 18 });
  const { el, api, posts } = await findBill([receivedCash], invoiceTill, {
    ...placedWindow(),
    getDeviceEquipment: vi.fn().mockResolvedValue({
      roles: [
        ...equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" })).roles,
        roleOf("invoice", office, [office]),
      ],
    }),
    getInvoiceDeliveryOptions: vi
      .fn()
      .mockResolvedValue({ printers: [OFFICE], emailAvailable: true }),
    retrievePlacedOrder: vi
      .fn()
      .mockResolvedValueOnce({
        ...order,
        invoiceDelivery: { medium: "email", recipient: "orders@example.com" },
      })
      .mockResolvedValue({ ...order, revision: 18, invoiceDelivery: delivery }),
    setOrderInvoiceChoice: save,
  });
  const shown = await openCollectionPay(el);
  const root = shown.shadowRoot!;
  await expect.poll(() => root.querySelector('wt-input[name="email"]')).not.toBeNull();
  vi.mocked(api.previewBillPayment).mockClear();
  await userEvent.click(segmentedButton(root, 'wt-segmented-control[name="delivery"]', "print")!, {
    timeout: 2500,
  });
  await flush(el);
  await press(el, "[data-quiet-pay-cash]");
  await expect.poll(() => save.mock.calls.length).toBe(1);
  await takeCash(el, { tendered: "60.00" });
  expect(save).toHaveBeenCalledWith(
    "wo-52",
    { revision: 17, expectedEdit: null, invoiceType: "F1", recipient, delivery },
    expect.anything(),
  );
  expect(save).toHaveBeenCalledBefore(vi.mocked(api.previewBillPayment));
  await expect
    .poll(() => posts.map((post) => post.body))
    .toMatchObject([{ shownInvoice: { taxId: recipient.taxId } }]);
});

it("A2298 a stale Receipt instead shows the new customer without charging", async () => {
  const { el, posts } = await findBill([], invoiceTill, {
    ...placedWindow(),
    retrievePlacedOrder: vi
      .fn()
      .mockResolvedValueOnce(full(17, "Harbour Foods"))
      .mockResolvedValue(full(18, "Harbour Foods SL")),
    setOrderInvoiceChoice: vi
      .fn()
      .mockRejectedValue({ code: "working_order.out_of_date", status: 409, revision: 18 }),
  });
  const shown = await openCollectionPay(el);
  await expect.poll(() => shown.savedInvoice?.name).toBe("Harbour Foods");
  await payReceiptInstead(el);
  await expect.poll(() => shown.refusal?.code).toBe("working_order.out_of_date");
  expect(shown.savedInvoice?.name).toBe("Harbour Foods SL");
  expect(posts).toEqual([]);
});

it.each(["Back", "Pay again"])(
  "A2298 %s cancels the old lookup and only the new customer appears",
  async (action) => {
    const late = deferred<unknown>();
    const retrievePlacedOrder = vi
      .fn()
      .mockReturnValueOnce(late.promise)
      .mockResolvedValue(full(18, "New customer"));
    const { el, posts } = await findBill([], invoiceTill, {
      ...placedWindow(),
      retrievePlacedOrder,
    });
    windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay]")!.click();
    await expect.poll(() => retrievePlacedOrder.mock.calls.length).toBe(1);
    const signal = retrievePlacedOrder.mock.calls[0]![1].signal as AbortSignal;
    if (action === "Back") {
      await closeWindow(el);
      expect(signal.aborted).toBe(true);
      await reopen(el);
    }
    const shown = await openCollectionPay(el);
    if (action !== "Back") expect(signal.aborted).toBe(true);
    late.resolve(full(17, "Old customer"));
    await flush(el);
    expect(dialog(el)).toBe(shown);
    expect(shown.savedInvoice?.name).toBe("New customer");
    expect(posts).toHaveLength(0);
  },
);

it.each(["no order rights", "read failed"])(
  "A2298 ordinary Cash stays available with %s",
  async (reason) => {
    const retrievePlacedOrder = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const allowed = reason === "read failed";
    const { el, posts } = await findBill(
      [receivedCash],
      allowed ? invoiceTill : { fullInvoices: true },
      { ...placedWindow(), retrievePlacedOrder },
    );
    const shown = await openCollectionPay(el);
    expect(retrievePlacedOrder).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(shown.invoiceChoiceOffered).toBe(false);
    await takeCash(el, { tendered: "60.00" });
    await expect.poll(() => posts.map((post) => post.body)).toMatchObject([{ shownInvoice: null }]);
  },
);

it("A2298 shows the customer Cash names without offering edits when the placed read fails", async () => {
  const { el, posts } = await findBill([receivedCash], invoiceTill, {
    ...placedWindow(),
    getFindBill: vi.fn().mockResolvedValue({ ...placedCounter, ...full(17, "Harbour Foods SL") }),
    retrievePlacedOrder: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  const shown = await openCollectionPay(el);
  const line = shown.shadowRoot!.querySelector("till-pay-invoice-line")?.shadowRoot;
  expect(line?.querySelector("[data-pay-invoice-text]")?.textContent).toContain("Harbour Foods SL");
  expect(line?.querySelector("[data-change-invoice], [data-receipt-instead]")).toBeNull();
  await takeCash(el, { tendered: "60.00" });
  await expect
    .poll(() => posts.map((post) => post.body))
    .toMatchObject([{ shownInvoice: { taxId: "B12345674" } }]);
});

it("A2298 a part-paid invoice keeps its customer on a phone", async () => {
  const payment = paymentOf({ applied: "20.00", tendered: "20.00" });
  const { el } = await findBill([], invoiceTill, {
    smallScreen: true,
    permissions: ["payment.take"],
    getFindBill: vi.fn().mockResolvedValue({
      ...placedCounter,
      paid: "20.00",
      stillOwed: "32.00",
    }),
    boxBalance: { ...owing, received: "20.00", outstanding: "32.00", payments: [payment] },
    retrievePlacedOrder: vi.fn().mockResolvedValue(full(17, "Harbour Foods")),
  });
  const shown = await openCollectionPay(el);
  expect(shown.savedInvoice).toMatchObject({ name: "Harbour Foods", receiptAllowed: false });
  await closeBillPay(el);
});

it("A2298 a Pay request without payment rights never reads the customer", async () => {
  const retrievePlacedOrder = vi.fn().mockResolvedValue(full(17, "Harbour Foods"));
  const { el } = await findBill([], invoiceTill, {
    ...placedWindow(),
    permissions: [],
    retrievePlacedOrder,
  });
  emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });
  await flush(el);
  expect(retrievePlacedOrder).not.toHaveBeenCalled();
});

it.each(["card", "manual"] as const)(
  "A2298 a late invoice refresh cannot replace the customer during a %s retry",
  async (method) => {
    const late = deferred<unknown>();
    const retrievePlacedOrder = vi
      .fn()
      .mockResolvedValueOnce(full(17, "Old customer"))
      .mockReturnValue(late.promise);
    const { el, api, posts } = await findBill(
      [
        refusal("invoice.choice_changed", 409),
        () => receivedCard(method === "card" ? "reader" : "manual"),
      ],
      { ...invoiceTill, otherCardMachines: [{ id: "m-1", name: "BBVA", paysInto: "other" }] },
      { ...placedWindow(), retrievePlacedOrder },
    );
    const shown = await payWith(el, method);
    await expect.poll(() => retrievePlacedOrder.mock.calls.length).toBe(2);
    expect(shown.savedInvoice?.name).toBe("Old customer");
    const amount = deferred<void>();
    const preview = vi.mocked(api.previewBillPayment);
    const check = preview.getMockImplementation()!;
    preview.mockClear().mockImplementationOnce(async (...args) => {
      await amount.promise;
      return check(...args);
    });
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => preview).toHaveBeenCalled();
    late.resolve({
      ...full(18, "New customer"),
      recipient: { legalName: "New customer", taxId: "B99999999" },
    });
    await flush(el);
    amount.resolve();
    await expect.poll(() => posts[1]?.body).toMatchObject({ shownInvoice: { taxId: "B12345674" } });
  },
);

it.each(["old revision", "lost reply", "failed invoice read", "retry", "issued elsewhere"])(
  "A2298 invoice save recovery after %s",
  async (reason) => {
    const offline = new TypeError("Failed to fetch");
    const save = vi.fn().mockResolvedValue({ revision: 19 });
    const read = vi.fn().mockResolvedValueOnce({ id: "wo-52", revision: 17, invoiceType: "F2" });
    const saved = { invoiceType: "F1", recipient: SPANISH_CUSTOMER };
    const window = placedWindow();
    const pending = deferred<unknown>();
    if (reason === "retry") {
      const stale = { code: "working_order.out_of_date", status: 409, revision: 18 };
      save.mockRejectedValueOnce(stale).mockRejectedValueOnce(stale);
      read
        .mockRejectedValueOnce(offline)
        .mockResolvedValueOnce({ id: "wo-52", revision: 18, invoiceType: "F2" });
    } else if (reason === "old revision") {
      save.mockRejectedValueOnce({ code: "working_order.out_of_date", status: 409, revision: 18 });
      read.mockReturnValueOnce(pending.promise);
    } else if (reason === "lost reply") {
      save.mockRejectedValueOnce(offline);
      window.getFindBill.mockResolvedValueOnce(placedCounter).mockRejectedValueOnce(offline);
    } else if (reason === "issued elsewhere")
      window.getFindBill.mockResolvedValueOnce(placedCounter).mockResolvedValue(found);
    else {
      const row = { ...placedCounter, ...saved };
      window.getFindBill.mockResolvedValueOnce(placedCounter).mockResolvedValue(row);
      read.mockRejectedValueOnce(offline);
    }
    read.mockResolvedValue({ id: "wo-52", revision: 19, ...saved });
    const { el, posts } = await findBill([], invoiceTill, {
      ...window,
      getInvoiceDeliveryOptions: vi
        .fn()
        .mockResolvedValue({ printers: [OFFICE], emailAvailable: false }),
      retrievePlacedOrder: read,
      setOrderInvoiceChoice: save,
    });
    const shown = await openCollectionPay(el);
    const form = await openPayInvoice(el);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    if (reason === "issued elsewhere") {
      await expect.poll(() => shown.invoiceChoiceOffered).toBe(false);
      expect(redLine(shown)).not.toContain(t("held.reread_failed"));
    } else if (reason === "failed invoice read") {
      await expect.poll(() => redLine(shown)).toContain(t("held.reread_failed"));
      expect(shown.invoice?.name).toBe(SPANISH_CUSTOMER.legalName);
      expect(shown.invoiceReadOnly).toBe(true);
    } else {
      await expect.poll(() => form.refusal).not.toBe("");
      if (reason === "old revision") {
        const button =
          form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
            "[data-invoice-save]",
          )!;
        expect(button.loading).toBe(true);
        pending.resolve({ id: "wo-52", revision: 18, invoiceType: "F2" });
        await expect.poll(() => button.loading).toBe(false);
      }
      if (reason === "retry") {
        await expect.poll(() => redLine(shown)).toContain(t("held.reread_failed"));
        await useFullInvoice(el, form);
        await expect.poll(() => shown.busy).toBe(false);
      }
      await useFullInvoice(el, form);
      expect(save.mock.calls.map(([, body]) => body.revision)).toEqual([
        17,
        ...(reason === "retry" ? [17, 18] : [reason === "old revision" ? 18 : 17]),
      ]);
      await expect.poll(() => shown.savedInvoice?.name).toBe(SPANISH_CUSTOMER.legalName);
      expect(redLine(shown)).not.toContain(t("held.reread_failed"));
    }
    expect(posts).toEqual([]);
  },
);

it("A2298 shows a pending Pay lookup with Back available and opens ordinary Pay within three seconds", async () => {
  const box = stalledBox();
  const { el } = await findBill([], invoiceTill, {
    ...placedWindow(),
    retrievePlacedOrder: box.api.retrievePlacedOrder.bind(box.api),
  });
  const root = windowOf(el)!.shadowRoot!;
  const button = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-pay]")!;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(box.aborted()).toBe(false);
    expect(button.loading).toBe(true);
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-button"]>('[slot="cancel"]')!.disabled,
    ).toBe(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(box.aborted()).toBe(true);
  } finally {
    vi.useRealTimers();
  }
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  expect(button.loading).toBe(false);
});

/** Table 4's cash for S/101 got no answer. Find a bill's Confirm payment is refused with `error`. */
async function confirmTableCash(error: object, apiOver: Record<string, unknown> = {}) {
  const collectOrder = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce({ status: 409, ...error })
    .mockResolvedValue(invoiceOf("52.00"));
  const { el, api } = await findWaiting([], { collectOrder, ...apiOver });
  await closeWindow(el);
  await openTableFour(el, api);
  emit(tableOrder(el), "pay-presented", { workingOrderId: "wo-52" });
  await expect.poll(() => pay(el)).not.toBeNull();
  emit(pay(el)!, "presented-pay", { method: "cash", tendered: "60.00" });
  await expect.poll(() => pay(el)).toBeNull();
  const shown = await payFound(el, waiting);
  const confirm = (row: object | Error = waiting) => {
    const read = vi.mocked(api.getFindBill).mockReset();
    if (row instanceof Error) read.mockRejectedValue(row);
    else read.mockResolvedValue({ ...waiting, ...row });
    shown.shadowRoot!.querySelector<HTMLElement>("[data-presented-pay-resend]")!.click();
  };
  return { el, shown, confirm, collectOrder };
}

it("table cash confirmed in Find a bill after the bill changed says so and offers the €32.00 now owed", async () => {
  const { el, shown, confirm } = await confirmTableCash({ code: "bill.allocation_changed" });
  confirm({ stillOwed: "32.00" });
  await expect.poll(() => windowOf(el)?.bill?.stillOwed).toBe("32.00");
  expect(redLine(shown)).toBe(codeMessage("bill.allocation_changed"));
  await expect.poll(() => shown.amount).toBe("32.00");
  expect(offered(shown)).toEqual(["on", "on", "on"]);
});

it("table cash confirmed in Find a bill after the bill changed says it was not recorded when the bill cannot be read", async () => {
  const { el, confirm } = await confirmTableCash({ code: "bill.allocation_changed" });
  confirm(new TypeError("Failed to fetch"));
  await expect.poll(() => appText(el)).toContain(t("tender.owed_changed"));
  expect([pay(el), windowOf(el)]).toEqual([null, null]);
});

it("table cash confirmed in Find a bill for a copied bill asks whether the table paid, in place of Pay", async () => {
  const { el, confirm } = await confirmTableCash(
    { code: "copied_bill.unanswered", workingOrderId: "wo-52" },
    { retrieveWorkingOrder: copiedOrder },
  );
  confirm();
  await expect.poll(() => el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull();
  expect(pay(el)).toBeNull();
});

it("table cash confirmed in Find a bill after the invoice changed says so, and the next cash names the new customer", async () => {
  const { el, shown, confirm, collectOrder } = await confirmTableCash({
    code: "invoice.choice_changed",
  });
  confirm({ invoiceType: "F1", recipient: { taxId: "B12345674", legalName: "Harbour Foods SL" } });
  await expect.poll(() => redLine(shown)).toBe(codeMessage("invoice.choice_changed"));
  await flush(el);
  emit(shown, "presented-pay", { method: "cash", tendered: "60.00" });
  await expect.poll(() => ticket(el)).not.toBeNull();
  expect(collectOrder.mock.lastCall![4]).toEqual({ taxId: "B12345674" });
});

/** Table 4's reader card for S/101 timed out. Find a bill has S/101 open again. */
async function foundAfterTimeout(...later: (() => Promise<Response> | Response)[]) {
  const opened = await payTimedOut({}, later);
  emit(shell(opened.el), "find-bill");
  await flush(opened.el);
  await reopen(opened.el);
  return opened;
}

it.each([
  ["taken", "received", "0.00"],
  ["refused, with €32.00 still owed", "failed", "32.00"],
  ["refused, with all of it still owed", "failed", "52.00"],
] as const)(
  "Pay opened in Find a bill on a card the box has since %s follows what the bill owes",
  async (_, state, outstanding) => {
    const { el, api, posts } = await foundAfterTimeout();
    const submissionId = String(posts[0]!.body!.submissionId);
    vi.mocked(api.getBillBalance).mockResolvedValue({
      ...owing,
      status: outstanding === "0.00" ? "settled" : "placed",
      outstanding,
      payments: [cardPaymentOf({ submissionId, applied: "52.00", state })],
    });
    vi.mocked(api.getFindBill).mockResolvedValue({ ...waiting, stillOwed: outstanding });
    emit(windowOf(el)!, "find-bill-open-pay", { workingOrderId: "wo-52" });
    if (outstanding === "52.00") {
      await expect.poll(() => pay(el) && offered(pay(el)!)).toEqual(["on", "on", "on"]);
      return;
    }
    if (outstanding === "0.00") await expect.poll(() => windowOf(el)).toBeNull();
    else {
      await expect
        .poll(() => windowOf(el) && redLine(windowOf(el)!))
        .toBe(codeMessage("bill.allocation_changed"));
      expect(windowOf(el)!.bill!.stillOwed).toBe("32.00");
    }
    expect(pay(el)).toBeNull();
  },
);

it("Check again in Find a bill's window shows Paid once the box says table 4's card was taken", async () => {
  const { el, posts } = await foundAfterTimeout(() => receivedCard("reader"));
  windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay]")!.click();
  await expect.poll(() => ticket(el)?.shadowRoot?.querySelector("till-paid-screen")).toBeTruthy();
  expectCheck(posts);
  expect([pay(el), windowOf(el)]).toEqual([null, null]);
});

it("Check again in Find a bill's window on a reader this till no longer holds says the card may have gone through", async () => {
  const { el } = await foundAfterTimeout(refusal("reader.not_held", 409));
  windowOf(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay]")!.click();
  await expect
    .poll(() => pay(el)?.equipmentErrors)
    .toEqual({ card_terminal: t("bill_pay.reader_not_held_unknown") });
  expect(offered(pay(el)!)).toEqual(["on", "greyed", "greyed"]);
});

describe("a closed bill's receipt in Bills", () => {
  const root = (el: TillApp) => el.shadowRoot!;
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
  const owing = balanceOf({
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
  const unanswered = {
    ...returned,
    state: "pending" as const,
    completedAt: null,
    provider: "sumup" as const,
    sentAt: returned.createdAt,
    lastLookupAt: "2026-12-22T12:02:00.000Z",
    lastLookupAnswer: "none" as const,
  };
  const waiting = {
    ...owing,
    received: "28.90",
    outstanding: "0.00",
    payments: [
      owing.payments[0]!,
      cardPaymentOf({ id: "p1", applied: "26.70", refunds: [unanswered] }),
    ],
  };
  const receipt = {
    ...invoiceOf("28.90"),
    invoiceNumber: "S/101",
    invoiceType: "F2" as const,
  };
  const ticket = (el: TillApp) => root(el).querySelector("till-ticket-view");
  const inTicket = (el: TillApp, selector: string) =>
    ticket(el)?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
  const history = (el: TillApp) => inTicket(el, ".closed-history");

  it.each(["bill", "payment"])(
    "checks a waiting SumUp refund on a receipt opened from a %s, which then shows the money owed and no Pay",
    async (source) => {
      const api = stubApi({
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: [...till.capabilities, "take-orders", "integrated-card-payment"],
        }),
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listTransactions: vi.fn().mockResolvedValue(openPage([])),
        getTransactionReceipt: vi.fn().mockResolvedValue(receipt),
        getFiledTicket: vi.fn().mockResolvedValue(receipt),
        getRefundableTenders: vi.fn().mockResolvedValue([]),
        previewFullInvoice: vi.fn().mockResolvedValue({}),
        getBillBalance: vi.fn().mockResolvedValue(waiting),
        checkBillRefund: vi.fn().mockResolvedValue(owing),
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await openTable(el, ["payment.take"]);
      emit(shell(el), "find-bill");
      await flush(el);
      const bills = root(el).querySelector("till-find-bill-screen")!;
      if (source === "bill")
        emit(bills, "find-transaction-open", {
          row: transactionRow({ workingOrderId: "wo-52", saleId: "s-101", amount: "28.90" }),
        });
      else
        emit(bills, "find-payment-open", {
          payment: { id: "p1", saleId: "s-101", workingOrderId: "wo-52", state: "received" },
          found: "",
        });
      await expect
        .poll(() => history(el)?.querySelectorAll("[data-found-payment]").length)
        .toBe(source === "payment" ? 1 : 0);
      await flush(el);

      const actions = () => history(el)?.querySelector("till-refund-waiting")?.shadowRoot;
      expect(actions()?.textContent).toContain("Count as not refunded");
      const row = history(el)!.querySelector("[data-refund-id]")!;
      expect.soft(getComputedStyle(row).borderTopWidth).toBe("1px");
      expect
        .soft(getComputedStyle(row.querySelector("[data-history]")!).borderTopWidth)
        .toBe("0px");
      expect(history(el)!.textContent).not.toContain("Still to pay");

      actions()!.querySelector<HTMLElement>("wt-button")!.click();

      await expect.poll(() => actions()).toBeUndefined();
      expect(history(el)!.textContent!.replace(/\s+/g, " ")).toContain("Still to pay €26.70");
      expect(inTicket(el, "[data-pay]")).toBeNull();
      expect(ticket(el)!.shadowRoot!.activeElement?.getAttribute("data-refund-id")).toBe("r1");
    },
  );
});

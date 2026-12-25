import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  cardPaymentOf,
  paymentOf,
  cash,
  dialog as pay,
  openCollectionPay,
  deviceSheetOpen,
  emit,
  equipmentWith,
  flush,
  invoiceOf,
  openDeviceSheet,
  openTable,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import { takeCash, typeCash } from "../test/cash-pay.js";
import {
  billOptions,
  leftUnpaid as found,
  owing,
  settled,
  json,
  listPage,
} from "../test/find-bill-fixtures.js";
import { SECOND_READER } from "../test/pay-equipment-fixtures.js";
import {
  openDialogs,
  pageEntry,
  pressBack,
  pressForward,
  pushedPaths,
  settledAt,
  trackHistory,
  whileUndoingBack,
  type Entry,
} from "../test/window-back.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./widgets/test-helpers.js";
import { TillApi } from "./api/client.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

const receivedCard = () =>
  json({
    outcome: "received",
    payment: cardPaymentOf({ applied: "52.00", entry: "reader" }),
    balance: settled,
    invoice: invoiceOf("52.00"),
  });

const windowOf = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-dialog");
const receipt = (el: TillApp) => el.shadowRoot!.querySelector("till-settlement-document-dialog");
const list = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-screen");
const unsaved = (el: TillApp) => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
const inPay = (el: TillApp, selector: string) =>
  pay(el)!.shadowRoot!.querySelector<HTMLElement>(selector);

/** S/101, owing €52.00, in Find a bill's window, on a phone or on a till at `width`. `bill` is the
 * window's own entry and `page` the list's. A payment sent waits for `answer`. */
async function foundBill(tillOver: Record<string, unknown> = {}, width = 390, height = 844) {
  await pageAt(width, height);
  onTestFinished(resetPage);
  let answer!: (response: Response | PromiseLike<never>) => void;
  const reply = new Promise<Response>((resolve) => (answer = resolve));
  const bodies: unknown[] = [];
  const sent = vi.fn();
  const box = new TillApi("", async (url, init) => {
    if ((init?.method ?? "GET") === "GET") return json(owing);
    sent(new URL(String(url), location.origin).pathname);
    bodies.push(JSON.parse(String(init?.body)));
    return reply;
  });
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "sumup_cloud",
      capabilities: [
        "print-receipt",
        "take-cash",
        "hand-keyed-card-payment",
        "integrated-card-payment",
      ],
      activeReaders: [{ id: "r2", name: "Lector 2", provider: "sumup_cloud" }],
      defaultReaderId: "r2",
      ...tillOver,
    }),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(SECOND_READER)),
    getFindBill: vi.fn().mockResolvedValue(found),
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listBills: vi.fn().mockResolvedValue(listPage([found])),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("52.00")),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    takeBillPayment: box.takeBillPayment.bind(box),
    previewBillPayment: vi.fn().mockResolvedValue(cash("52.00", "8.00")),
    pay: box.pay.bind(box),
    pendingSimulationOutcome: box.pendingSimulationOutcome.bind(box),
    getBillBalance: box.getBillBalance.bind(box),
    dropWholeBill: box.dropWholeBill.bind(box),
    collectOrder: box.collectOrder.bind(box),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: width < 600 });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  const page = await pageEntry(/\/view\/find-bill$/);
  emit(list(el)!, "find-bill-open", { row: found });
  await expect.poll(() => windowOf(el)?.bill?.workingOrderId).toBe("wo-52");
  const bill = await pageEntry(/\/payment\/pay$/);
  return {
    el,
    api,
    page,
    bill,
    sent,
    bodies,
    answer: (given: Parameters<typeof answer>[0]) => answer(given),
  };
}

/** The entry of the `count`th window over Find a bill's. */
const over = ({ index, pathname }: Entry, count: number): [number, string] => [
  index + count,
  `${pathname}/window/${count}`,
];

async function openPay(el: TillApp, bill: Entry): Promise<void> {
  await openCollectionPay(el);
  await settledAt(...over(bill, 1));
}

/** The list is shown on its own entry, whose address a phone completes with the only room. */
async function onList(el: TillApp, page: Entry): Promise<void> {
  expect((await pageEntry(/\/view\/find-bill$/)).index).toBe(page.index);
  expect(list(el)).not.toBeNull();
}

/** Back from Pay returns to the window and Back from the window to the list, whose page stays. */
async function leavesOneByOne(el: TillApp, page: Entry, bill: Entry): Promise<void> {
  await pressBack(el);
  await expect.poll(() => pay(el)).toBeNull();
  await settledAt(bill.index, bill.pathname);
  expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52");

  await pressBack(el);
  await expect.poll(() => windowOf(el)).toBeNull();
  await onList(el, page);
  expect(openDialogs()).toEqual([]);
}

it.each([
  ["on a phone", 390, 844],
  ["at 1280 px", 1280, 800],
] as const)(
  "Back with Pay open over Find a bill's window %s returns to the window, and the next Back to the list",
  async (_, width, height) => {
    const { el, page, bill, sent } = await foundBill({}, width, height);
    const { push } = trackHistory();

    await openPay(el, bill);
    expect(pushedPaths(push)).toEqual([`${bill.pathname}/window/1`]);

    await leavesOneByOne(el, page, bill);
    expect(sent).not.toHaveBeenCalled();
  },
);

it("Discarding Split equally after Back returns to the bill without sending a payment", async () => {
  const { el, page, bill, sent } = await foundBill();
  await openPay(el, bill);
  inPay(el, '[data-quiet-pay-way="share"]')!.click();
  await expect
    .poll(() => inPay(el, "till-split-equally")?.shadowRoot?.querySelector("wt-stepper"))
    .toBeTruthy();
  inPay(el, "till-split-equally")!
    .shadowRoot!.querySelector<HTMLElement>("[data-split-start]")!
    .click();
  await flush(el);
  await pressBack(el);
  await expect.poll(() => unsaved(el).open).toBe(true);
  unsaved(el).shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => pay(el)).toBeNull();
  await settledAt(bill.index, bill.pathname);
  expect(windowOf(el)?.bill?.workingOrderId).toBe("wo-52");
  await pressBack(el);
  await onList(el, page);
  expect(sent).not.toHaveBeenCalled();
});

it("Back with the reader list open over Find a bill's Pay closes only the list", async () => {
  const { el, page, bill } = await foundBill();
  await openPay(el, bill);
  await openDeviceSheet(el);
  await settledAt(...over(bill, 2));

  await pressBack(el);

  await expect.poll(() => deviceSheetOpen(el)).toBe(false);
  await settledAt(...over(bill, 1));
  expect(pay(el)).not.toBeNull();
  await leavesOneByOne(el, page, bill);
});

const simulator = { cardProvider: "simulator", activeReaders: [], defaultReaderId: null };
it.each([
  ["Cash", "[data-quiet-pay-cash]", {}],
  ["An amount", '[data-quiet-pay-way="contribution"]', {}],
  ["Other card machine", "[data-quiet-pay-manual]", {}],
  ["the demo reader", "[data-quiet-pay-card]", simulator],
] as const)(
  "Back on %s in Find a bill's Pay, with nothing typed, returns to Pay's choices, not to the window",
  async (_, way, tillOver) => {
    const { el, page, bill, sent } = await foundBill(tillOver);
    await openPay(el, bill);
    inPay(el, way)!.click();
    await expect.poll(() => inPay(el, way)).toBeNull();

    await pressBack(el);

    await expect.poll(() => pay(el) && inPay(el, way)).not.toBeNull();
    await settledAt(...over(bill, 1));
    expect(unsaved(el).open).toBe(false);
    await leavesOneByOne(el, page, bill);
    expect(sent).not.toHaveBeenCalled();
  },
);

const cashChoice = "[data-quiet-pay-cash]";
const cashTyped = (el: TillApp) =>
  inPay(el, "[data-cash-pay] [name=tendered]") as (HTMLElement & { value: string }) | null;
const operation = (el: TillApp) =>
  inPay(el, "[name=externalRef]") as (HTMLElement & { value: string }) | null;

it("Back with cash typed on Find a bill's Pay asks nothing and returns to Pay's choices without the cash, as Escape does; the next Back closes Pay and keeps the bill's window", async () => {
  const { el, page, bill, sent } = await foundBill();
  await openPay(el, bill);
  inPay(el, cashChoice)!.click();
  await expect.poll(() => cashTyped(el)).not.toBeNull();
  await typeCash(pay(el)!, "60");
  expect(cashTyped(el)!.value).not.toBe("");

  await pressBack(el);

  await expect.poll(() => pay(el) && inPay(el, cashChoice)).not.toBeNull();
  await settledAt(...over(bill, 1));
  expect(unsaved(el).open).toBe(false);
  expect(cashTyped(el)).toBeNull();
  inPay(el, cashChoice)!.click();
  await expect.poll(() => cashTyped(el)).not.toBeNull();
  expect(cashTyped(el)!.value).toBe("");
  await pressBack(el);
  await expect.poll(() => pay(el) && inPay(el, cashChoice)).not.toBeNull();
  await settledAt(...over(bill, 1));

  await leavesOneByOne(el, page, bill);
  expect(sent).not.toHaveBeenCalled();
});

it("Back with an operation number typed on Find a bill's Pay asks; Keep keeps it, Discard returns to Pay's choices, and the next Back closes Pay and keeps the bill's window", async () => {
  const { el, page, bill, sent } = await foundBill();
  await openPay(el, bill);
  inPay(el, "[data-quiet-pay-manual]")!.click();
  await expect.poll(() => operation(el)).not.toBeNull();
  await userEvent.fill(operation(el)!.shadowRoot!.querySelector("input")!, "60");
  const shown = operation(el)!.value;
  expect(shown).not.toBe("");

  await pressBack(el);
  await expect.poll(() => unsaved(el).open).toBe(true);
  await settledAt(...over(bill, 2));
  unsaved(el).shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => unsaved(el).open).toBe(false);
  await settledAt(...over(bill, 1));
  expect(operation(el)?.value).toBe(shown);

  await pressBack(el);
  await expect.poll(() => unsaved(el).open).toBe(true);
  unsaved(el).shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => pay(el) && inPay(el, cashChoice)).not.toBeNull();
  await settledAt(...over(bill, 1));
  expect(operation(el)).toBeNull();

  await leavesOneByOne(el, page, bill);
  expect(sent).not.toHaveBeenCalled();
});

it("Pay closed with its own Back button takes its step away", async () => {
  const { el, bill } = await foundBill();
  await openPay(el, bill);
  const { push, go } = trackHistory();

  emit(pay(el)!.shadowRoot!.querySelector("wt-top-bar")!, "wt-back");

  await expect.poll(() => pay(el)).toBeNull();
  await settledAt(bill.index, bill.pathname);
  expect(windowOf(el)).not.toBeNull();
  expect(go.mock.calls).toEqual([[-1]]);
  expect(push).not.toHaveBeenCalled();
});

it("Forward onto a closed Pay's step keeps the window, and Back from there leaves it for the list", async () => {
  const { el, page, bill } = await foundBill();
  await openPay(el, bill);
  await pressBack(el);
  await expect.poll(() => pay(el)).toBeNull();
  await settledAt(bill.index, bill.pathname);

  await pressForward(el);
  await settledAt(bill.index + 1, bill.pathname);
  expect([pay(el), windowOf(el) === null]).toEqual([null, false]);

  await pressBack(el);
  await expect.poll(() => windowOf(el)).toBeNull();
  await onList(el, page);
});

it("a card out on the reader keeps Pay on Back; its answer puts the receipt in the window's own entry, and Back from the receipt leaves no window behind", async () => {
  const { el, page, bill, sent, answer } = await foundBill();
  await openPay(el, bill);
  inPay(el, "[data-quiet-pay-card]")!.click();
  await expect.poll(() => sent.mock.calls).toEqual([["/api/working-orders/wo-52/payments"]]);

  await pressBack(el);
  await settledAt(...over(bill, 1));
  expect(pay(el)).not.toBeNull();

  await whileUndoingBack(async () => {
    answer(receivedCard());
    await expect.poll(() => receipt(el)).not.toBeNull();
  });
  await settledAt(bill.index, bill.pathname.replace(/pay$/, "receipt"));
  expect([pay(el), windowOf(el)]).toEqual([null, null]);

  await pressBack(el);
  await expect.poll(() => receipt(el)).toBeNull();
  await settledAt(page.index, "/app/tabs/floor/zone/z1");
  expect(openDialogs()).toEqual([]);
});

it("Back keeps Pay on its unanswered cash, as over a table; the Back button returns to the window, where browser Back leaves for the list", async () => {
  const { el, page, bill, sent, bodies, answer } = await foundBill();
  await openPay(el, bill);
  await takeCash(el, { tendered: "60.00" });
  await expect.poll(() => sent.mock.calls).toHaveLength(1);
  answer(Promise.reject(new TypeError("Failed to fetch")));
  await expect.poll(() => pay(el)?.confirmationLocked, { timeout: 10000 }).toBe(true);

  await pressBack(el);
  await settledAt(...over(bill, 1));
  expect(pay(el)?.confirmationLocked).toBe(true);
  expect(openDialogs()).toHaveLength(2);

  await userEvent.click(inPay(el, "[data-pay-back]")!);
  await expect.poll(() => pay(el)).toBeNull();
  await settledAt(bill.index, bill.pathname);

  await pressBack(el);
  await expect.poll(() => windowOf(el)).toBeNull();
  await onList(el, page);
  expect(sent).toHaveBeenCalledTimes(3);
  expect(bodies[0]).toMatchObject({ method: "cash", submissionId: expect.any(String) });
  expect(bodies).toEqual([bodies[0], bodies[0], bodies[0]]);
});

it("Back requests the owed receipt when the box settled cash but the reply was lost", async () => {
  const { el, api, bill, answer, sent, bodies } = await foundBill();
  await openPay(el, bill);
  await takeCash(el, { tendered: "60.00" });
  await expect.poll(() => sent.mock.calls).toHaveLength(1);
  answer(Promise.reject(new TypeError("Failed to fetch")));
  await expect.poll(() => pay(el)?.confirmationLocked, { timeout: 10000 }).toBe(true);
  const back = inPay(el, "[data-pay-back]")!;
  // The refusal also rereads the bill. Only the read on Back should see it settled.
  back.addEventListener(
    "click",
    () => {
      const { submissionId } = bodies[0] as { submissionId: string };
      api.getBillBalance = vi.fn().mockResolvedValue({
        ...settled,
        payments: [
          paymentOf({ submissionId, applied: "52.00", tendered: "60.00", change: "8.00" }),
        ],
      });
      vi.mocked(api.getFindBill).mockRejectedValue({
        code: "working_order.not_found",
        status: 404,
      });
    },
    { capture: true, once: true },
  );
  await userEvent.click(back);
  await expect.poll(() => windowOf(el)).toBeNull();
  await expect.poll(() => pay(el)).toBeNull();
  expect(api.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-52", {
    ifOwed: true,
    signal: expect.any(AbortSignal),
  });
  expect(sent).toHaveBeenCalledTimes(3);
});

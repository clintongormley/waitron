import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./widgets/test-helpers.js";
import { appText } from "../test/order-refusal.js";
import { TillApp } from "./till-app.js";
import { setLocale, t } from "./i18n/t.js";
import { OLD_INVOICE_NUMBER_MAX } from "@waitron/shared";
import { en, es, type StringKey } from "./i18n/strings.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApi } from "./api/client.js";
import type { PartyBill } from "./api/floor-api.js";
import type { TillCopiedBillDialog } from "./widgets/copied-bill-dialog.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { StaffNotice } from "./api/device-session-api.js";
import type { CapabilityFlag } from "./layout.js";
import {
  billOf,
  dialog,
  emit,
  flush,
  line,
  balanceOf,
  paymentOf,
  press,
  lock,
  openDialog,
  openTable,
  resetBillPayDrafts,
  stubApi,
  tableOrder,
  text,
  till,
  type,
} from "../test/bill-pay-app.js";
import { liveReadFixture } from "../test/live-connection.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());

let api: TillApi;

const marked = { ...billOf({ fromCopy: true, revision: 5 }), orderNumber: 17 };

async function openMarked(overrides: Record<string, unknown> = {}) {
  api = stubApi({
    getPartyBills: vi.fn().mockResolvedValue([marked]),
    answerCopiedBill: vi.fn().mockResolvedValue({ revision: 6 }),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el, ["payment.take"]);
  return { el, order };
}

const sheet = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCopiedBillDialog>("till-copied-bill-dialog");

async function pressPay(el: TillApp): Promise<void> {
  tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
}

/** Presses the button a paid bill has in Pay's place; the box asks about the copy first. */
async function pressClose(el: TillApp): Promise<void> {
  const cause = { code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" };
  api.closeZeroBill = vi.fn().mockRejectedValue(cause);
  tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-foot^=close-]")!.click();
  await flush(el);
}

async function inSheet(el: TillApp, selector: string): Promise<void> {
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  const open = sheet(el)!;
  await open.updateComplete;
  open.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await flush(el, 5);
}

const answers = () => vi.mocked(api.answerCopiedBill).mock.calls;

it("asks before Pay on a bill from the copy, and opens nothing to pay until it is answered", async () => {
  const { el } = await openMarked();
  await pressPay(el);
  expect(sheet(el)).not.toBeNull();
  expect(sheet(el)!.bill.label).toBe("Bill 1");
  expect(dialog(el)).toBeNull();
  expect(api.previewBillPayment).not.toHaveBeenCalled();
  expect(api.takeBillPayment).not.toHaveBeenCalled();
});

it.each(["table", "counter"] as const)(
  "puts the copied-bill question over the wide %s order",
  async (surface) => {
    await pageAt(1920, 1080);
    try {
      const el = surface === "counter" ? await payHeldCounterOrder(true) : (await openMarked()).el;
      if (surface === "table") await pressPay(el);
      const pane =
        surface === "table"
          ? tableOrder(el).shadowRoot!.querySelector("[data-draft-pane]")!
          : el
              .shadowRoot!.querySelector("till-counter-screen")!
              .shadowRoot!.querySelector(".basket-cell")!;
      const area = pane.getBoundingClientRect();
      expect(area.left).toBeGreaterThan(0);
      await expect.poll(() => sheet(el)).not.toBeNull();
      const shared = sheet(el)!.shadowRoot!.querySelector("wt-step-sheet")!;
      await shared.updateComplete;
      expect(sheet(el)!.shadowRoot!.querySelector(".order-info")?.textContent).toBe(
        surface === "counter" ? "No. 9 · Counter · €30.00" : "No. 17 · 4 · €120.00",
      );
      const panel = shared
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector("dialog")!;
      await slidIn(panel);
      const box = panel.getBoundingClientRect();
      expect(box.width).toBeCloseTo(Math.min(576, area.width), 0);
      expect(box.left + box.right).toBeCloseTo(area.left + area.right, 0);
    } finally {
      await resetPage();
    }
  },
);

it("offers no Paid on the old box on a reopened bill from the copy", async () => {
  const { el } = await openMarked({
    getPartyBills: vi.fn().mockResolvedValue([{ ...marked, reopened: true }]),
  });
  await pressPay(el);
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  await sheet(el)!.updateComplete;

  expect(sheet(el)!.bill.reopened).toBe(true);
  expect(text(sheet(el)!.shadowRoot!.querySelector("[data-copied-heading]"))).toBe(
    "Has this table paid?",
  );
  expect(sheet(el)!.shadowRoot!.querySelector("[data-copied-paid]")).toBeNull();
  expect(sheet(el)!.shadowRoot!.querySelector("[data-copied-normal]")).not.toBeNull();
});

it("asks before Refund on a reopened table bill from the copy, then opens Refund", async () => {
  const extra = { outstanding: "-1.80", overpaid: "1.80" };
  const bill = { ...marked, ...extra, reopened: true, hasPayments: true, invoiceNumber: "A/1" };
  const { el, order } = await openMarked({
    getPartyBills: vi.fn().mockResolvedValue([bill]),
    getBillBalance: vi.fn().mockResolvedValue(
      balanceOf({
        ...extra,
        received: "121.80",
        payments: [paymentOf({ applied: "121.80", tendered: "121.80" })],
      }),
    ),
  });
  const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
  order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
  await expect.poll(() => sheet(el)).not.toBeNull();
  const question = sheet(el)!.shadowRoot!;
  expect(text(question.querySelector("[data-copied-heading]"))).toBe("Already refunded?");
  expect(text(question.querySelector("[data-copied-body]"))).toContain("refunded on the old box");
  expect(text(question.querySelector("[data-copied-normal]"))).toBe("Go to Refund");
  vi.mocked(api.answerCopiedBill).mockRejectedValueOnce({ code: "bill.refund_in_progress" });
  await inSheet(el, "[data-copied-normal]");
  await vi.waitFor(() => expect(sheet(el)?.bill.refusal).toBeDefined());
  expect(text(sheet(el)!.shadowRoot!.querySelector("[data-copied-heading]"))).toBe(
    "Already refunded?",
  );
  expect(refund()).toBeNull();
  vi.mocked(api.getPartyBills).mockResolvedValue([{ ...bill, fromCopy: undefined, revision: 6 }]);
  await inSheet(el, "[data-copied-normal]");
  await expect.poll(() => refund()?.suggested).toBe("1.80");
});

const UNANSWERED = { code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" };

/** A reopened table bill from the copy, paid €3.00 too much, whose Keep as tip the box first refuses. */
async function pressKeep(refusal: object = UNANSWERED) {
  const extra = { outstanding: "-3.00", overpaid: "3.00" };
  const row = { ...marked, ...extra, hasPayments: true, reopened: true };
  const money = balanceOf({
    ...extra,
    received: "123.00",
    payments: [paymentOf({ applied: "123.00", tendered: "123.00" })],
  });
  const kept = {
    ...money,
    received: "120.00",
    tips: "3.00",
    outstanding: "0.00",
    overpaid: "0.00",
  };
  const { el, order } = await openMarked({
    getPartyBills: vi.fn().mockResolvedValue([row]),
    getBillBalance: vi.fn().mockResolvedValue(money),
    keepOverpaidAsTip: vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(kept),
  });
  const keep = () =>
    order.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-keep-as-tip]");
  await expect.poll(() => keep()?.disabled).toBe(false);
  keep()!.click();
  await flush(el, 6);
  return { el, keep, row };
}

/** The question's heading, text and buttons, in order. */
const asked = (el: TillApp) =>
  [...sheet(el)!.shadowRoot!.querySelectorAll("h2, [data-copied-body], wt-button")].map(text);

const REFUNDED = [
  "Already refunded?",
  "This bill came from the copy this box started from. The money may have been refunded on the old box after that.",
  "Not refunded",
  "Back to the bill",
];

it("asks whether it was refunded when Keep as tip is refused on a reopened bill, and keeps the tip only when pressed again", async () => {
  const { el, keep, row } = await pressKeep();
  await expect.poll(() => sheet(el)).not.toBeNull();
  await sheet(el)!.updateComplete;
  expect(asked(el)).toEqual(REFUNDED);
  expect(appText(el)).not.toContain(codeMessage("server.internal"));

  vi.mocked(api.getPartyBills).mockResolvedValue([{ ...row, fromCopy: undefined, revision: 6 }]);
  const reads = vi.mocked(api.getPartyBills).mock.calls.length;
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([["wo-4", expect.objectContaining({ answer: "normal" })]]);
  expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  expect(api.keepOverpaidAsTip).toHaveBeenCalledOnce();

  await expect.poll(() => keep()?.disabled).toBe(false);
  keep()!.click();
  await flush(el, 6);
  expect(api.keepOverpaidAsTip).toHaveBeenCalledTimes(2);
  expect(sheet(el)).toBeNull();
});

it("sends nothing when staff go back from the question Keep as tip opened", async () => {
  const { el } = await pressKeep();
  await inSheet(el, "[data-copied-back]");
  await expect.poll(() => sheet(el)).toBeNull();
  expect(api.answerCopiedBill).not.toHaveBeenCalled();
  expect(api.keepOverpaidAsTip).toHaveBeenCalledOnce();
});

it("shows any other refusal of Keep as tip on a reopened copied bill as before", async () => {
  const { el } = await pressKeep({ code: "bill.below_advances", status: 409 });
  expect(sheet(el)).toBeNull();
  await expect.poll(() => appText(el)).toContain(t("bill_refund.tip_on_advance"));
});

it("opens Refund at once on an ordinary bill from the copy, which the box does not refuse", async () => {
  const extra = { outstanding: "-1.80", overpaid: "1.80" };
  const { el, order } = await openMarked({
    getPartyBills: vi.fn().mockResolvedValue([{ ...marked, ...extra, hasPayments: true }]),
    getBillBalance: vi.fn().mockResolvedValue(
      balanceOf({
        ...extra,
        received: "121.80",
        payments: [paymentOf({ applied: "121.80", tendered: "121.80" })],
      }),
    ),
  });
  order.shadowRoot!.querySelector<HTMLElement>("[data-give-back]")!.click();
  await expect
    .poll(() => el.shadowRoot!.querySelector("till-bill-refund-dialog")?.suggested)
    .toBe("1.80");
  expect(sheet(el)).toBeNull();
});

it("asks before a separate terminal refund from View payments on a copied reopened bill", async () => {
  const extra = { outstanding: "0.00", overpaid: "0.00" };
  const bill = { ...marked, ...extra, reopened: true, hasPayments: true, invoiceNumber: "A/1" };
  const { el, order } = await openMarked({
    getPartyBills: vi.fn().mockResolvedValue([bill]),
    getBillBalance: vi.fn().mockResolvedValue(
      balanceOf({
        ...extra,
        received: "120.00",
        payments: [
          paymentOf({
            id: "card",
            method: "card",
            entry: "manual",
            applied: "120.00",
            tendered: null,
            change: null,
            refundNeeds: { toCard: "sale.refund", inCash: "sale.refund" },
          }),
        ],
      }),
    ),
  });
  const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
  order.shadowRoot!.querySelector<HTMLElement>("[data-view-payments]")!.click();
  await flush(el, 5);
  expect(sheet(el)).toBeNull();
  await press(el, '[data-payment-refund="card"]');
  expect(refund()).toBeNull();
  await expect.poll(() => sheet(el)).not.toBeNull();
  expect(text(sheet(el)!.shadowRoot!.querySelector("[data-copied-heading]"))).toBe(
    "Already refunded?",
  );
  vi.mocked(api.getPartyBills).mockResolvedValue([{ ...bill, fromCopy: undefined, revision: 6 }]);
  await inSheet(el, "[data-copied-normal]");
  await expect.poll(() => refund()).not.toBeNull();
});

it("Not paid sends the answer with the bill's revision, then opens the payment", async () => {
  const { el } = await openMarked();
  await pressPay(el);
  vi.mocked(api.getPartyBills).mockResolvedValue([billOf({ revision: 6 })]);
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([
    [
      "wo-4",
      {
        expectedRevision: 5,
        expectedEdit: expect.objectContaining({ billId: "wo-4" }),
        answer: "normal",
      },
    ],
  ]);
  expect(sheet(el)).toBeNull();
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
});

it("Paid on the old box sends the typed number, and the bill leaves the screen", async () => {
  const { el } = await openMarked();
  await pressPay(el);
  await inSheet(el, "[data-copied-paid]");
  const open = sheet(el)!;
  const field = open.shadowRoot!.querySelector<HTMLElement & { value: string }>("wt-input")!;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "T1-000415" } }));
  await open.updateComplete;
  const reads = vi.mocked(api.getPartyBills).mock.calls.length;
  vi.mocked(api.getPartyBills).mockResolvedValue([
    billOf({ status: "abandoned", outstanding: "0.00" }),
    billOf({ workingOrderId: "wo-9", billNumber: 2 }),
  ]);
  await inSheet(el, "[data-copied-close]");
  expect(answers()).toEqual([
    ["wo-4", expect.objectContaining({ answer: "paid_on_old_box", oldInvoiceNumber: "T1-000415" })],
  ]);
  expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  expect(dialog(el)).toBeNull();
  await vi.waitFor(() => expect(tableOrder(el).billGone).not.toBeNull());
});

it("Back to the bill sends nothing and opens nothing to pay", async () => {
  const { el } = await openMarked();
  await pressPay(el);
  await inSheet(el, "[data-copied-back]");
  await vi.waitFor(() => expect(sheet(el)).toBeNull());
  expect(api.answerCopiedBill).not.toHaveBeenCalled();
  expect(dialog(el)).toBeNull();
});

it("opens the payment on an unmarked bill with no question", async () => {
  const { el } = await openMarked({ getPartyBills: vi.fn().mockResolvedValue([billOf()]) });
  await pressPay(el);
  expect(sheet(el)).toBeNull();
  expect(dialog(el)).not.toBeNull();
});

it("asks nothing before a refund on a marked bill", async () => {
  const { el, order } = await openMarked();
  emit(order, "refund-excess", { excess: "20.00" });
  await flush(el, 5);
  expect(sheet(el)).toBeNull();
  expect(dialog(el)).not.toBeNull();
});

it("asks when Print bill is refused for an unanswered copied bill, and prints only when pressed again", async () => {
  const endMeal = vi.fn().mockRejectedValue({ code: "copied_bill.unanswered", status: 409 });
  const { el, order } = await openMarked({
    endMeal,
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt"] }),
  });
  emit(order, "end-meal", { workingOrderId: "wo-4" });
  await flush(el, 6);
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([["wo-4", expect.objectContaining({ answer: "normal" })]]);
  expect(endMeal).toHaveBeenCalledOnce();
});

it("an out-of-date answer reads the bill again and closes the question", async () => {
  const { el } = await openMarked({
    answerCopiedBill: vi
      .fn()
      .mockRejectedValue({ code: "working_order.out_of_date", status: 409, revision: 7 }),
  });
  await pressPay(el);
  const reads = vi.mocked(api.getPartyBills).mock.calls.length;
  await inSheet(el, "[data-copied-normal]");
  expect(sheet(el)).toBeNull();
  expect(vi.mocked(api.getPartyBills).mock.calls.length).toBeGreaterThan(reads);
  expect(dialog(el)).toBeNull();
});

it("shows another refusal of the answer in the question, in its code's words", async () => {
  const { el } = await openMarked({
    answerCopiedBill: vi.fn().mockRejectedValue({ code: "copied_bill.not_marked", status: 409 }),
  });
  await pressPay(el);
  await inSheet(el, "[data-copied-normal]");
  const open = sheet(el)!;
  await open.updateComplete;
  expect(text(open.shadowRoot!.querySelector('[role="alert"]'))).toBe(
    codeMessage("copied_bill.not_marked"),
  );
  await inSheet(el, "[data-copied-back]");
  await vi.waitFor(() => expect(sheet(el)).toBeNull());
  expect(dialog(el)).toBeNull();
});

it.each([
  [
    "a connection failure",
    new TypeError("Failed to fetch"),
    "This device could not reach the box.",
  ],
  [
    "an unknown failure",
    new Error("Unrecognised answer"),
    "Request unsuccessful, please try again.",
  ],
])("describes %s when answering whether a copied bill was paid", async (_, error, refusal) => {
  const { el } = await openMarked({
    answerCopiedBill: vi.fn().mockRejectedValue(error),
  });
  await pressPay(el);
  await inSheet(el, "[data-copied-normal]");
  expect(text(sheet(el)!.shadowRoot!.querySelector('[role="alert"]'))).toBe(refusal);
});

it("asks when Pay's preview is refused for a bill read before it was copied, and closes Pay", async () => {
  const { el } = await openMarked({
    getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 5 })]),
    previewBillPayment: vi
      .fn()
      .mockRejectedValue({ code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" }),
  });
  await openDialog(el, "contribution");
  await type(el, "amount", "40.00");
  await type(el, "tendered", "40.00");
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  expect(dialog(el)).toBeNull();
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([["wo-4", expect.objectContaining({ expectedRevision: 5 })]]);
  expect(dialog(el)).toBeNull();
});

const unanswered = (workingOrderId: string) => ({
  code: "copied_bill.unanswered",
  status: 409,
  workingOrderId,
});
const presented = (el: TillApp) => el.shadowRoot!.querySelector("till-presented-pay-dialog");
const saysUnanswered = (el: TillApp) => appText(el).includes(codeMessage("copied_bill.unanswered"));

async function typeNumber(el: TillApp, number: string): Promise<void> {
  const open = sheet(el)!;
  open
    .shadowRoot!.querySelector("wt-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: number } }));
  await open.updateComplete;
}

it("asks before Pay on a placed bill with no receipt, and opens its payment only once answered", async () => {
  const { el } = await openMarked({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ status: "placed", fromCopy: true, revision: 5 })]),
  });
  await pressPay(el);
  expect(sheet(el)).not.toBeNull();
  expect(presented(el)).toBeNull();
  vi.mocked(api.getPartyBills).mockResolvedValue([billOf({ status: "placed", revision: 6 })]);
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([
    ["wo-4", expect.objectContaining({ expectedRevision: 5, answer: "normal" })],
  ]);
  await vi.waitFor(() => expect(presented(el)).not.toBeNull());
  expect(api.collectOrder).not.toHaveBeenCalled();
  expect(api.recordSale).not.toHaveBeenCalled();
});

it.each(["cash", "card"] as const)(
  "asks when the placed bill's %s payment is refused for an unanswered copied bill, and closes its payment",
  async (method) => {
    const { el, order } = await openMarked({
      getTill: vi.fn().mockResolvedValue({ ...till, cardProvider: "simulator" }),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ status: "placed", revision: 5 })]),
      collectOrder: vi.fn().mockRejectedValue(unanswered("wo-4")),
      pay: vi.fn().mockRejectedValue(unanswered("wo-4")),
    });
    emit(order, "pay-presented", { workingOrderId: "wo-4" });
    await flush(el);
    emit(
      presented(el)!,
      "presented-pay",
      method === "cash" ? { method: "cash", tendered: "120.00" } : { method: "card" },
    );
    await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
    expect(api[method === "cash" ? "collectOrder" : "pay"]).toHaveBeenCalledOnce();
    expect(presented(el)).toBeNull();
    expect(saysUnanswered(el)).toBe(false);
    await inSheet(el, "[data-copied-normal]");
    expect(answers()).toEqual([["wo-4", expect.objectContaining({ expectedRevision: 5 })]]);
  },
);

it("the idle logout takes the question away", async () => {
  const activity = {
    configure: vi.fn(),
    noteInteraction: vi.fn(),
    reacquire: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
  api = stubApi({
    getPartyBills: vi.fn().mockResolvedValue([marked]),
    answerCopiedBill: vi.fn().mockResolvedValue({ revision: 6 }),
  });
  const { el } = await mountWidget<TillApp>("till-app", {
    api,
    sessionActivity: activity as never,
  });
  await openTable(el, ["payment.take"]);
  await pressPay(el);
  expect(sheet(el)).not.toBeNull();
  (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
  await vi.waitFor(() => expect(lock(el)).not.toBeNull());
  await flush(el);
  expect(sheet(el)).toBeNull();
  expect(api.answerCopiedBill).not.toHaveBeenCalled();
});

const CLOCK_WAITING: StaffNotice = {
  owner: "box-clock",
  key: "clock.unconfirmed",
  code: "clock.unconfirmed",
  severity: "error",
  params: { agreed: 1, cause: "start" },
};

it("asks nothing while payments are paused: Pay shows that they are paused", async () => {
  const { el } = await openMarked({
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [], notices: [CLOCK_WAITING] }),
  });
  await pressPay(el);
  expect(el.shadowRoot!.querySelector("till-payments-paused-dialog")).not.toBeNull();
  expect(sheet(el)).toBeNull();
  expect(dialog(el)).toBeNull();
});

it.each([
  ["bill.payments_received", "copied_bill.refused_payments"],
  ["order.payment_in_flight", "copied_bill.refused_payment_in_flight"],
  ["bill.refund_in_progress", "copied_bill.refused_refund_in_progress"],
  ["bill.unsent_dishes", "copied_bill.refused_unsent"],
] as const)(
  "words a %s refusal of the answer for this question, in English and Spanish",
  async (code, key: StringKey) => {
    for (const locale of ["en", "es"] as const) {
      cleanupWidgets();
      const { el } = await openMarked({
        answerCopiedBill: vi.fn().mockRejectedValue({ code, status: 409 }),
      });
      setLocale(locale);
      await pressPay(el);
      await inSheet(el, "[data-copied-normal]");
      await vi.waitFor(() => expect(sheet(el)!.bill.refusal).toBeDefined());
      const open = sheet(el)!;
      await open.updateComplete;
      expect(text(open.shadowRoot!.querySelector('[role="alert"]'))).toBe(
        (locale === "en" ? en : es)[key],
      );
      expect(es[key]).not.toBe(en[key]);
      // Only the card refund's words match `codeMessage`'s.
      expect(en[key] === codeMessage(code, "en")).toBe(code === "bill.refund_in_progress");
    }
  },
);

it("a refused Paid on the old box opens again on the number, keeping what was typed", async () => {
  const { el } = await openMarked({
    answerCopiedBill: vi.fn().mockRejectedValue({ code: "bill.payments_received", status: 409 }),
  });
  await pressPay(el);
  await inSheet(el, "[data-copied-paid]");
  await typeNumber(el, "T1-000499");
  await inSheet(el, "[data-copied-close]");
  await vi.waitFor(() => expect(sheet(el)!.bill.refusal).toBe(t("copied_bill.refused_payments")));
  const open = sheet(el)!;
  await open.updateComplete;
  expect(text(open.shadowRoot!.querySelector("[data-copied-heading]"))).toBe(t("copied_bill.paid"));
  expect(open.shadowRoot!.querySelector<HTMLElement & { value: string }>("wt-input")!.value).toBe(
    "T1-000499",
  );
});

it("puts a refusal of the old invoice number under its field", async () => {
  const { el } = await openMarked({
    answerCopiedBill: vi.fn().mockRejectedValue({
      code: "management.request_invalid",
      status: 400,
      field: "oldInvoiceNumber",
    }),
  });
  await pressPay(el);
  await inSheet(el, "[data-copied-paid]");
  await typeNumber(el, "T1-000499");
  await inSheet(el, "[data-copied-close]");
  await vi.waitFor(() => expect(sheet(el)!.bill.numberError).toBeDefined());
  const open = sheet(el)!;
  await open.updateComplete;
  const field = open.shadowRoot!.querySelector<HTMLElement & { value: string; error: string }>(
    "wt-input",
  )!;
  expect(field.error).toBe(`Use at most ${OLD_INVOICE_NUMBER_MAX} characters`);
  // The limit is the box's own, so the words take it rather than repeating it.
  for (const words of [en, es]) {
    expect(words["copied_bill.number_too_long"]).toContain("{max}");
    expect(words["copied_bill.number_too_long"]).not.toContain(String(OLD_INVOICE_NUMBER_MAX));
  }
  expect(field.value).toBe("T1-000499");
  expect(open.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
});

const lunch = {
  id: "meal",
  menuItemId: "offer-meal",
  menuId: "cat-default",
  name: "Lunch",
  pricingUnit: "each" as const,
  unitPrice: "30.00",
  category: null,
  allergens: null,
};

const counterOrder = (fromCopy: boolean) => ({
  zoneId: null,
  id: "wo-9",
  orderNumber: 9,
  total: "30.00",
  revision: 2,
  label: null,
  expectedEdit: null,
  invoiceType: "F2",
  ...(fromCopy ? { fromCopy: true } : {}),
  kitchenNote: { scope: { workingOrderId: "wo-9" }, note: null, revision: 0, ownerRevision: 0 },
  discounts: [],
  lines: [
    { workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product: lunch },
  ],
});

const noOrders = {
  revision: 3,
  hasGroups: false,
  nextDisplayNumber: 1,
  retainedCourses: [],
  reminder: null,
  groups: [],
  ungrouped: [],
};

const closingTill = {
  ...till,
  capabilities: [...till.capabilities, "close-deferred"] as CapabilityFlag[],
};

async function payHeldCounterOrder(
  fromCopy: boolean,
  over: Record<string, unknown> = {},
  defer = false,
) {
  api = stubApi({
    getTill: vi.fn().mockResolvedValue(closingTill),
    readCurrentOrders: vi.fn().mockResolvedValue(noOrders),
    answerCopiedBill: vi.fn().mockResolvedValue({ revision: 3 }),
    retrieveWorkingOrder: vi.fn().mockResolvedValue(counterOrder(fromCopy)),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 2,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    }),
    getBillBalance: vi
      .fn()
      .mockResolvedValue(
        balanceOf({ workingOrderId: "wo-9", total: "30.00", outstanding: "30.00" }),
      ),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  emit(counter, "retrieve-order", { id: "wo-9" });
  await flush(el);
  if (defer)
    counter
      .shadowRoot!.querySelector("till-basket")!
      .shadowRoot!.querySelector<HTMLButtonElement>('[data-action="defer"]')!
      .click();
  else emit(counter, "counter-bill-pay", {});
  await flush(el, 6);
  return el;
}

it("asks before Pay on a Counter order from the copy, naming an unnamed one Counter", async () => {
  const el = await payHeldCounterOrder(true);
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  expect(sheet(el)!.bill.label).toBe(t("station.counter"));
  expect(text(sheet(el)!.shadowRoot!.querySelector("[data-copied-heading]"))).toBe(
    "Has this order been paid?",
  );
  expect(dialog(el)).toBeNull();
  expect(api.previewBillPayment).not.toHaveBeenCalled();
  const reads = vi.mocked(api.retrieveWorkingOrder).mock.calls.length;
  vi.mocked(api.retrieveWorkingOrder).mockResolvedValue({
    ...counterOrder(false),
    revision: 3,
  } as never);
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([
    ["wo-9", { expectedRevision: 2, expectedEdit: null, answer: "normal" }],
  ]);
  expect(vi.mocked(api.retrieveWorkingOrder).mock.calls.length).toBeGreaterThan(reads);
  await vi.waitFor(() => expect(dialog(el)).not.toBeNull());
});

it("asks when Keep as tip is refused at the Counter, and sends it no second time by itself", async () => {
  const el = await payHeldCounterOrder(true, {
    keepOverpaidAsTip: vi.fn().mockRejectedValue({ ...UNANSWERED, workingOrderId: "wo-9" }),
  });
  await inSheet(el, "[data-copied-back]");
  await expect.poll(() => sheet(el)).toBeNull();
  emit(el.shadowRoot!.querySelector("till-counter-screen")!, "counter-keep-as-tip", {
    overpaid: "3.00",
  });
  await expect.poll(() => sheet(el)).not.toBeNull();
  await sheet(el)!.updateComplete;
  expect(asked(el)[0]).toBe("Has this order been paid?");
  expect(appText(el)).not.toContain(t("sale.error"));
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([["wo-9", expect.objectContaining({ answer: "normal" })]]);
  expect(api.keepOverpaidAsTip).toHaveBeenCalledOnce();
});

const closing = (el: TillApp) => el.shadowRoot!.querySelector("till-deferred-close-dialog");

async function confirmClose(el: TillApp): Promise<void> {
  if (dialog(el)) {
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-deferred]")!.click();
    await flush(el);
  }
  expect(closing(el)).not.toBeNull();
  closing(el)!.shadowRoot!.querySelector<HTMLElement>("[data-deferred-close-confirm]")!.click();
  await flush(el, 8);
}

it("asks about a copied Counter order before opening Defer payment", async () => {
  const el = await payHeldCounterOrder(true, {}, true);
  expect(sheet(el)).not.toBeNull();
  expect(closing(el)).toBeNull();
  vi.mocked(api.retrieveWorkingOrder).mockResolvedValue({
    ...counterOrder(false),
    revision: 3,
  } as never);
  await inSheet(el, "[data-copied-normal]");
  await expect.poll(() => closing(el)?.bill?.total).toBe("30.00");
  expect(answers()).toEqual([
    ["wo-9", { expectedRevision: 2, expectedEdit: null, answer: "normal" }],
  ]);
});

it("asks when Close as paid later on a Counter order is refused for an unanswered copied bill, and closes that window", async () => {
  const el = await payHeldCounterOrder(
    false,
    {
      closeDeferred: vi.fn().mockRejectedValue(unanswered("wo-9")),
    },
    true,
  );
  expect(closing(el)).not.toBeNull();
  vi.mocked(api.retrieveWorkingOrder).mockResolvedValue(counterOrder(true) as never);
  await confirmClose(el);
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(closing(el)).toBeNull();
  expect(saysUnanswered(el)).toBe(false);
});

it("asks when Close as paid later on a table's bill is refused for an unanswered copied bill, and closes that window", async () => {
  const { el } = await openMarked({
    getTill: vi.fn().mockResolvedValue(closingTill),
    readCurrentOrders: vi.fn().mockResolvedValue(noOrders),
    getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 5 })]),
    closeDeferred: vi.fn().mockRejectedValue(unanswered("wo-4")),
  });
  await openDialog(el, "rest");
  await confirmClose(el);
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  expect(api.closeDeferred).toHaveBeenCalledOnce();
  expect(closing(el)).toBeNull();
  expect(saysUnanswered(el)).toBe(false);
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([["wo-4", expect.objectContaining({ expectedRevision: 5 })]]);
});

it("asks when Reopen bill is refused for an unanswered copied bill", async () => {
  const { el, order } = await openMarked({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ status: "placed", receiptAvailable: true, invoiceNumber: "A/1", revision: 5 }),
      ]),
    reopenBill: vi.fn().mockRejectedValue(unanswered("wo-4")),
  });
  emit(order, "split-after-print-bill", { workingOrderId: "wo-4" });
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  await flush(el);
  expect(api.reopenBill).toHaveBeenCalledOnce();
  expect(tableOrder(el).busy).toBe(false);
  expect(saysUnanswered(el)).toBe(false);
  expect(sheet(el)!.bill).toEqual({ label: "Bill 1", invoiceNumber: "A/1" });
});

it("asks when reopening a bill left unpaid is refused for an unanswered copied bill, and closes that window", async () => {
  const printed = { status: "placed", receiptAvailable: true, invoiceNumber: "A/1" } as const;
  const bill = billOf({ ...printed, revision: 5, leftUnpaid: true });
  const { el, order } = await openMarked({
    getPartyBills: vi.fn().mockResolvedValue([bill]),
    splitAfterPrint: vi.fn().mockRejectedValue(unanswered("wo-4")),
  });
  emit(order, "split-after-print-bill", { workingOrderId: "wo-4" });
  await flush(el);
  const reopening = () => el.shadowRoot!.querySelector("till-cancel-credit-dialog");
  reopening()!.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]")!.click();
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  expect(api.splitAfterPrint).toHaveBeenCalledOnce();
  expect(reopening()).toBeNull();
  expect(saysUnanswered(el)).toBe(false);
  expect(sheet(el)!.bill).toEqual({ label: "Bill 1", invoiceNumber: "A/1" });
});

it("an answer that arrives after the person signed out opens nothing to pay", async () => {
  const activity = {
    configure: vi.fn(),
    noteInteraction: vi.fn(),
    reacquire: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
  let release!: (value: { revision: number }) => void;
  api = stubApi({
    getPartyBills: vi.fn().mockResolvedValue([marked]),
    answerCopiedBill: vi.fn(
      () => new Promise<{ revision: number }>((resolve) => (release = resolve)),
    ),
  });
  const { el } = await mountWidget<TillApp>("till-app", {
    api,
    sessionActivity: activity as never,
  });
  await openTable(el, ["payment.take"]);
  await pressPay(el);
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toHaveLength(1);
  (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
  await vi.waitFor(() => expect(lock(el)).not.toBeNull());
  release({ revision: 6 });
  await flush(el, 10);
  expect(dialog(el)).toBeNull();
});

it("Not paid on a bill already paid in full shows its receipt as any settled bill, not Pay", async () => {
  const ticket = { workingOrderId: "wo-4", invoiceType: "F2" };
  const getFiledTicket = vi.fn().mockResolvedValue(ticket);
  const { el } = await openMarked({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ fromCopy: true, revision: 5, outstanding: "0.00", hasPayments: true }),
      ]),
    getFiledTicket,
  });
  await pressClose(el);
  // A settled bill stays on its party's bills, so the till stays on it.
  vi.mocked(api.getPartyBills).mockResolvedValue([
    billOf({ status: "settled", revision: 6, outstanding: "0.00", hasPayments: true }),
  ]);
  vi.mocked(api.getBillBalance).mockResolvedValue(
    balanceOf({ status: "settled", received: "120.00", outstanding: "0.00" }),
  );
  await inSheet(el, "[data-copied-normal]");
  await vi.waitFor(() => expect(getFiledTicket).toHaveBeenCalledWith("wo-4"));
  await flush(el, 5);
  expect(dialog(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
});

it("Not paid on a bill already paid in full shows no receipt once staff have moved to another bill", async () => {
  const getFiledTicket = vi.fn().mockResolvedValue({ workingOrderId: "wo-4", invoiceType: "F2" });
  let release!: (balance: ReturnType<typeof balanceOf>) => void;
  const { el } = await openMarked({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ fromCopy: true, revision: 5, outstanding: "0.00", hasPayments: true }),
        billOf({ workingOrderId: "wo-9", billNumber: 2 }),
      ]),
    getFiledTicket,
  });
  await pressClose(el);
  vi.mocked(api.getBillBalance).mockImplementation(
    () => new Promise((resolve) => (release = resolve)),
  );
  await inSheet(el, "[data-copied-normal]");
  await vi.waitFor(() => expect(api.getBillBalance).toHaveBeenCalledWith("wo-4"));

  emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-9" });
  await flush(el, 6);
  expect(tableOrder(el).orderId).toBe("wo-9");
  release(balanceOf({ status: "settled", received: "120.00", outstanding: "0.00" }));
  await flush(el, 10);

  expect(getFiledTicket).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
});

it("Not paid after a refused Print bill shows no receipt once staff have moved to another bill", async () => {
  const getFiledTicket = vi.fn().mockResolvedValue({ workingOrderId: "wo-4", invoiceType: "F2" });
  let release!: (balance: ReturnType<typeof balanceOf>) => void;
  const { el, order } = await openMarked({
    endMeal: vi.fn().mockRejectedValue({ code: "copied_bill.unanswered", status: 409 }),
    getTill: vi.fn().mockResolvedValue({ ...till, capabilities: ["print-receipt"] }),
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ fromCopy: true, revision: 5, outstanding: "0.00", hasPayments: true }),
        billOf({ workingOrderId: "wo-9", billNumber: 2 }),
      ]),
    getFiledTicket,
  });
  emit(order, "end-meal", { workingOrderId: "wo-4" });
  await flush(el, 6);
  vi.mocked(api.getBillBalance).mockImplementation(
    () => new Promise((resolve) => (release = resolve)),
  );
  await inSheet(el, "[data-copied-normal]");
  await vi.waitFor(() => expect(api.getBillBalance).toHaveBeenCalledWith("wo-4"));

  emit(tableOrder(el), "switch-bill", { workingOrderId: "wo-9" });
  await flush(el, 6);
  expect(tableOrder(el).orderId).toBe("wo-9");
  release(balanceOf({ status: "settled", received: "120.00", outstanding: "0.00" }));
  await flush(el, 10);

  expect(getFiledTicket).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
});

const waitingRow = (over: Record<string, unknown> = {}) => ({
  id: "wo-9",
  items: [],
  orderNumber: 9,
  label: null,
  status: "placed",
  total: "30.00",
  openedAt: "2026-11-30T12:00:00Z",
  settledAt: null,
  readyAt: null,
  zoneId: null,
  collectedAt: null,
  serviceMode: "ticket_then_pay",
  canHandOver: false,
  movableDishes: [],
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
  invoiceNumber: "T1-000415",
  ...over,
});

/** A printed Counter bill taken from the waiting list, read back with `fromCopy` as given. */
async function collectWaiting(fromCopy: boolean, over: Record<string, unknown> = {}) {
  api = stubApi({
    getTill: vi.fn().mockResolvedValue(closingTill),
    readCurrentOrders: vi.fn().mockResolvedValue(noOrders),
    answerCopiedBill: vi.fn().mockResolvedValue({ revision: 3 }),
    listCounterWaiting: vi.fn().mockResolvedValue([waitingRow(fromCopy ? { fromCopy: true } : {})]),
    retrievePlacedOrder: vi
      .fn()
      .mockResolvedValue({ ...counterOrder(fromCopy), status: "placed", invoiced: true }),
    retrieveWorkingOrder: vi.fn().mockResolvedValue({ ...counterOrder(true), invoiced: true }),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 2,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    }),
    getBillBalance: vi
      .fn()
      .mockResolvedValue(
        balanceOf({ workingOrderId: "wo-9", total: "30.00", outstanding: "30.00" }),
      ),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: ["payment.take"],
  });
  await flush(el);
  const counter = () => el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  emit(counter(), "pay-waiting-order", { id: "wo-9" });
  await flush(el, 6);
  emit(counter(), "collect-order", { method: "cash", amount: "30.00" });
  await flush(el, 6);
  return el;
}

it("asks before collecting a printed Counter bill from the copy, filling in its invoice number, and collects once answered", async () => {
  const el = await collectWaiting(true);
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  expect(api.collectOrder).not.toHaveBeenCalled();
  expect(sheet(el)!.bill.invoiceNumber).toBe("T1-000415");
  await inSheet(el, "[data-copied-normal]");
  expect(answers()).toEqual([["wo-9", expect.objectContaining({ answer: "normal" })]]);
  await vi.waitFor(() => expect(api.collectOrder).toHaveBeenCalledOnce());
  expect(vi.mocked(api.collectOrder).mock.calls[0]![0]).toBe("wo-9");
});

it("Back on a printed Counter bill's question collects nothing", async () => {
  const el = await collectWaiting(true);
  await inSheet(el, "[data-copied-back]");
  await vi.waitFor(() => expect(sheet(el)).toBeNull());
  await flush(el, 5);
  expect(api.collectOrder).not.toHaveBeenCalled();
  expect(api.answerCopiedBill).not.toHaveBeenCalled();
});

it("asks when collecting a printed Counter bill is refused for an unanswered copied bill, with its invoice number", async () => {
  const el = await collectWaiting(false, {
    collectOrder: vi.fn().mockRejectedValue(unanswered("wo-9")),
  });
  expect(vi.mocked(api.collectOrder).mock.calls[0]?.[0]).toBe("wo-9");
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  expect(saysUnanswered(el)).toBe(false);
  await inSheet(el, "[data-copied-paid]");
  expect(
    sheet(el)!.shadowRoot!.querySelector<HTMLElement & { value: string }>("wt-input")!.value,
  ).toBe("T1-000415");
});

it("Paid on the old box on a placed Counter order fills in the waiting list's invoice number", async () => {
  const el = await payHeldCounterOrder(true, {
    retrieveWorkingOrder: vi
      .fn()
      .mockResolvedValue({ ...counterOrder(true), invoiced: true, status: "placed" }),
    listCounterWaiting: vi
      .fn()
      .mockResolvedValue([waitingRow({ fromCopy: true, invoiceNumber: "A/123" })]),
  });
  await inSheet(el, "[data-copied-paid]");
  expect(
    sheet(el)!.shadowRoot!.querySelector<HTMLElement & { value: string }>("wt-input")!.value,
  ).toBe("A/123");
});

/** A table showing marked bill 1 as `over` makes it, with live updates connected, when the box
 * closes it as paid on the old box and gives the party bill 2: a change to `working_orders`
 * arrives and the party's bills now read so. */
async function closedOnOldBoxLive(over: Partial<PartyBill>) {
  const stream = liveReadFixture();
  const getPartyBills = vi.fn().mockResolvedValue([billOf({ ...over, fromCopy: true })]);
  api = stubApi({ getPartyBills, readLiveEvents: stream.read });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  stream.event("ready");
  await openTable(el, ["payment.take"]);
  expect(tableOrder(el).orderId).toBe("wo-4");
  getPartyBills.mockResolvedValue([
    billOf({
      ...over,
      status: "abandoned",
      billNumber: null,
      outstanding: "0.00",
      paidOnOldBox: true,
    }),
    billOf({ workingOrderId: "wo-5", billNumber: 2, total: "0.00", outstanding: "0.00" }),
  ]);
  stream.event("change", JSON.stringify([{ type: "working_orders" }]));
  await flush(el, 5);
  return el;
}

const billGone = (el: TillApp) =>
  tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-bill-gone]");

it("an open bill on screen that closed as paid on the old box leaves with the note", async () => {
  const el = await closedOnOldBoxLive({ revision: 5 });

  await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-5"));
  await flush(el);
  expect(text(billGone(el)!)).toBe(
    "Bill 1 was paid on the old box and is closed. Now showing Bill 2.",
  );
});

it("a printed bill on screen that closed as paid on the old box leaves with the note", async () => {
  const el = await closedOnOldBoxLive({
    status: "placed",
    receiptAvailable: true,
    invoiceNumber: "A/1",
    revision: 5,
  });

  await vi.waitFor(() => expect(tableOrder(el).orderId).toBe("wo-5"));
  await flush(el);
  expect(text(billGone(el)!)).toBe(
    "Bill 1 was paid on the old box and is closed. Now showing Bill 2.",
  );
});

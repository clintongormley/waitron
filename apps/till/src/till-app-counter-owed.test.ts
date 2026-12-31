import { deferred } from "../test/clock-app.js";
import { appRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import type { BillBalance } from "./api/payments-api.js";
import type { TillTenderPay } from "./widgets/tender-pay.js";
import { CounterHandOver } from "./state/counter-hand-over.js";
import { TillApp } from "./till-app.js";
import { TillApi as TillClient } from "./api/client.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import {
  BAR_PRINTER,
  roleOf,
  balanceOf,
  cardPaymentOf,
  emit,
  flush,
  invoiceOf,
  line,
  lock,
  paymentOf,
  resetBillPayDrafts,
  stubApi,
  text,
} from "../test/bill-pay-app.js";
import { cashScreen, chooseCash, pressCashFoot, pressCashKeys } from "../test/cash-pay.js";

const id = "moved-table-bill";
const lunch = {
  id: "meal",
  menuItemId: "offer-meal",
  menuId: "cat-default",
  name: "Lunch",
  pricingUnit: "each" as const,
  unitPrice: "80.52",
  category: null,
  allergens: null,
};

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const partPaid = (outstanding = "60.52") =>
  balanceOf({
    workingOrderId: id,
    status: "placed",
    total: "80.52",
    received: subtract("80.52", outstanding),
    outstanding,
    payments: [paymentOf({ applied: subtract("80.52", outstanding), tendered: "20.00" })],
  });

const subtract = (total: string, part: string) => subtractDecimal(decimal(total), decimal(part));

/** A box whose bill is `balance` when the payment is sent, refusing an `applied` other than what it
 * owes as the real one does (`confirmAllocation`). Its first `lost` payments never reach it. With
 * `settledFirst`, another till settles the bill before each payment arrives. */
function boxClient(
  balance: BillBalance,
  posted: Record<string, unknown>[],
  read: string[] = [],
  lost = 0,
  settledFirst = false,
): TillClient {
  const boxOwes = balance.outstanding;
  let unreached = lost;
  return new TillClient("", async (input, init) => {
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posted.push(body);
      if (unreached-- > 0) throw new TypeError("Failed to fetch");
      if (settledFirst)
        return Response.json(
          { error: { code: "working_order.not_open", params: { workingOrderId: id } } },
          { status: 409 },
        );
      if (body.applied !== boxOwes)
        return Response.json(
          { code: "bill.allocation_changed", workingOrderId: id },
          { status: 409 },
        );
      const payment = paymentOf({
        id: "pay-2",
        submissionId: "sub-2",
        applied: boxOwes,
        tendered: "90.00",
      });
      return Response.json({
        outcome: "received",
        payment,
        balance: {
          ...balance,
          status: "settled",
          outstanding: "0.00",
          received: balance.total,
          payments: [...balance.payments, payment],
        },
        invoice: invoiceOf("80.52"),
      });
    }
    read.push(String(input));
    return Response.json(
      String(input) === `/api/working-orders/${id}/payments` ? balance : invoiceOf("80.52"),
    );
  });
}

/** `tendered` pays cash typed on the keypad, `"€90"` the €90 tile, and `"card"` the hand-keyed
 * card. */
async function payAtCounter(
  formReads: string | BillBalance,
  client: TillClient,
  tendered: string,
  onEntry?: (screen: ShadowRoot, api: TillClient) => void,
): Promise<{ el: TillApp; change: string | null; tender: TillTenderPay }> {
  const balance = typeof formReads === "string" ? partPaid(formReads) : formReads;
  const api = stubApi({
    getDeviceEquipment: vi.fn().mockResolvedValue({
      roles: [roleOf("payment_slip", BAR_PRINTER, [BAR_PRINTER])],
    }),
    getBillBalance: vi.fn(async () => balance),
    collectOrder: vi.fn((...args: Parameters<TillClient["collectOrder"]>) =>
      client.collectOrder(...args),
    ),
    listCounterWaiting: vi.fn().mockResolvedValue([
      {
        id,
        items: [],
        orderNumber: 7,
        label: null,
        status: "placed",
        total: balance.total,
        openedAt: "2026-11-10T10:00:00Z",
        settledAt: null,
        collectedAt: null,
        serviceMode: "ticket_then_pay",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 1 },
        canHandOver: false,
        movableDishes: [],
        invoiceNumber: "F1/7",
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
        {
          workingOrderLineId: "dish-1",
          menuItemId: "offer-meal",
          quantity: "1.000",
          product: { ...lunch, unitPrice: balance.total },
        },
      ],
    }),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: balance.total })],
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: ["payment.take"],
  });
  await flush(el);
  emit(
    el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!,
    "pay-waiting-order",
    { id },
  );
  await flush(el, 6);
  const tender = el
    .shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!
    .shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
  await tender.updateComplete;
  const inTender = (selector: string) => tender.shadowRoot!.querySelector<HTMLElement>(selector);

  vi.mocked(api.listCounterWaiting).mockClear();
  vi.mocked(api.listWorkingOrders).mockClear();
  onEntry?.(el.shadowRoot!.querySelector("till-counter-screen")!.shadowRoot!, api);
  if (tendered === "reader") {
    api.pay = client.pay.bind(client);
    tender.cardProvider = "stripe_on_device";
    await tender.updateComplete;
    return { el, change: null, tender };
  }
  if (tendered === "card") {
    inTender(".pay-card")!.click();
    await vi.waitFor(() => expect(inTender(".confirm")).not.toBeNull());
    inTender(".confirm")!.click();
    await flush(el, 6);
    return { el, change: null, tender };
  }
  inTender(".pay")!.click();
  await vi.waitFor(() => expect(cashScreen(tender)).not.toBeNull());
  if (tendered.startsWith("€")) await chooseCash(tender, tendered.slice(1));
  else await pressCashKeys(tender, [...tendered]);
  const change = inTender("[data-cash-change] strong")?.textContent ?? null;
  await pressCashFoot(tender);
  await flush(el, 6);
  return { el, change, tender };
}

it("does not show change from a payment that finishes after reopening the bill", async () => {
  const balance = partPaid();
  const reply = deferred<Response>();
  const client = new TillClient("", async (_, init) =>
    init?.method === "POST" ? reply.promise : Response.json(balance),
  );
  const { el, tender } = await payAtCounter(balance, client, "100");
  tender.store.loadFrom(id, [...tender.store.lines]);
  reply.resolve(
    Response.json({
      outcome: "received",
      payment: paymentOf({ applied: "60.52", tendered: "100.00", change: "39.48" }),
      balance: partPaid("0.00"),
    }),
  );
  await vi.waitFor(() => expect(el.api.listCounterWaiting).toHaveBeenCalled());
  await flush(el, 6);
  expect(tender.shadowRoot!.querySelector("[data-pay-taken]")).toBeNull();
});

it.each(["100", "card"])(
  "takes only the free €60 with %s and stays at the Counter while a card waits",
  async (entry) => {
    const waiting = paymentOf({
      method: "card",
      entry: "reader",
      state: "pending",
      applied: "60.00",
    });
    const balance = balanceOf({
      workingOrderId: id,
      status: "placed",
      total: "120.00",
      received: "0.00",
      reserved: "60.00",
      outstanding: "60.00",
      payments: [waiting],
    });
    const cash = entry !== "card";
    const payment = paymentOf({
      id: "pay-2",
      applied: "60.00",
      method: cash ? "cash" : "card",
      entry: cash ? null : "manual",
      tendered: cash ? "100.00" : null,
      change: cash ? "40.00" : null,
    });
    const posted: unknown[] = [];
    const client = new TillClient("", async (_, init) => {
      if (init?.method !== "POST") return Response.json(balance);
      posted.push(JSON.parse(String(init.body)));
      return Response.json({
        outcome: "received",
        payment,
        balance: {
          ...balance,
          received: "60.00",
          outstanding: "0.00",
          payments: [waiting, payment],
        },
      });
    });
    const handOver = vi.spyOn(CounterHandOver.prototype, "afterPayment");
    const held = deferred<TillCounterScreen["heldOrders"]>();
    const { el, tender } = await payAtCounter(balance, client, entry, (totals, api) => {
      if (cash) vi.mocked(api.listWorkingOrders).mockReturnValueOnce(held.promise);
      expect(text(totals.querySelector("[data-bill-totals]"))).toContain(t("bill_pay.reserved"));
      expect(text(totals.querySelector("[data-last]"))).toContain(
        formatMoney(decimal("60.00"), currentLocale()),
      );
    });
    expect(handOver).not.toHaveBeenCalled();
    handOver.mockRestore();
    expect(el.api.listWorkingOrders).toHaveBeenCalled();
    const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
    const screen = counter.shadowRoot!;
    expect(text(screen.querySelector("[data-bill-received]"))).toContain(
      formatMoney(decimal("60.00"), currentLocale()),
    );
    expect(screen.querySelector("[data-bill-totals] [data-last]")).toBeNull();
    if (cash) {
      const shown = text(screen.querySelector("[data-bill-totals]"));
      const openOrders: TillCounterScreen["heldOrders"] = [];
      held.resolve(openOrders);
      await vi.waitFor(() => expect(counter.heldOrders).toBe(openOrders));
      expect(text(screen.querySelector("[data-bill-totals]"))).toBe(shown);
    }
    await vi.waitFor(() => expect(el.api.listCounterWaiting).toHaveBeenCalled());
    expect(posted).toEqual([expect.objectContaining({ applied: "60.00", method: payment.method })]);
    expect(tender.isConnected).toBe(true);
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
    expect(tender.shadowRoot!.querySelector("[data-pay-taken]")?.textContent?.trim()).toBe(
      cash
        ? t("bill_pay.taken_change").replace(
            "{amount}",
            formatMoney(decimal("40.00"), currentLocale()),
          )
        : t("bill_pay.taken"),
    );

    for (const selector of [".pay", ".pay-card"]) {
      const button = tender.shadowRoot!.querySelector<HTMLElement & { unavailable: boolean }>(
        selector,
      )!;
      expect(button.unavailable).toBe(true);
      expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
      button.click();
      await tender.updateComplete;
      expect(tender.shadowRoot!.textContent).toContain(t("deferred_close.payment_unconfirmed"));
      expect(cashScreen(tender)).toBeNull();
      expect(tender.shadowRoot!.querySelector(".ref-input")).toBeNull();
    }
    const checks = tender.shadowRoot!.querySelectorAll<HTMLElement>("[data-check-pending]");
    expect(checks).toHaveLength(1);
    const failed = { ...waiting, state: "failed" as const };
    el.api.dropWholeBill = vi.fn();
    el.api.checkBillReaderPayment = vi.fn().mockResolvedValue({
      outcome: "failed",
      payment: failed,
      balance: { ...balance, reserved: "0.00", received: "60.00", payments: [failed, payment] },
    });
    checks[0]!.click();
    await flush(el);
    expect(el.api.checkBillReaderPayment).toHaveBeenCalledExactlyOnceWith(id, waiting.submissionId);
    expect(tender.shadowRoot!.querySelector("[data-check-pending]")).toBeNull();
    expect(text(screen.querySelector("[data-last]"))).toContain(
      formatMoney(decimal("60.00"), currentLocale()),
    );
    expect(posted).toHaveLength(1);
    counter.overpaidBalance = balanceOf({
      workingOrderId: id,
      status: "placed",
      total: "120.00",
      received: "140.00",
      reserved: "0.00",
      outstanding: "-20.00",
      overpaid: "20.00",
      payments: [payment, paymentOf({ applied: "80.00" })],
    });
    await counter.updateComplete;
    expect(text(screen.querySelector("[data-overpaid]"))).toContain(
      formatMoney(decimal("20.00"), currentLocale()),
    );
  },
);

it("collecting a part-paid, printed bill moved to the Counter gives change from what is still owed", async () => {
  const posted: Record<string, unknown>[] = [];
  const { el, change } = await payAtCounter("60.52", boxClient(partPaid("60.52"), posted), "90");
  const paid = el
    .shadowRoot!.querySelector("till-settlement-document-dialog")!
    .shadowRoot!.querySelector("till-paid-screen")!;
  expect(paid.shadowRoot!.textContent).toContain("€80.52");
  expect([...paid.querySelectorAll("[data-history]")]).toMatchObject([
    { value: "€20.00" },
    { value: "€60.52" },
  ]);

  expect(change).toBe(formatMoney(decimal("29.48"), currentLocale()));
  expect(posted).toEqual([
    expect.objectContaining({ method: "cash", tendered: "90", applied: "60.52" }),
  ]);
  expect(posted[0]).not.toHaveProperty("owed");
});

it("the €70 tile on a part-paid bill posts 70.00 against what is still owed", async () => {
  const posted: Record<string, unknown>[] = [];
  const { change } = await payAtCounter("60.52", boxClient(partPaid("60.52"), posted), "€70");

  expect(change).toBe(formatMoney(decimal("9.48"), currentLocale()));
  expect(posted).toEqual([
    expect.objectContaining({ method: "cash", tendered: "70.00", applied: "60.52" }),
  ]);
});

it("a lost answer leaves the Counter saying so, and the retry sends one payment with the same body", async () => {
  const posted: Record<string, unknown>[] = [];
  const { el, tender } = await payAtCounter(
    "60.52",
    boxClient(partPaid("60.52"), posted, [], 1),
    "€70",
  );

  expect(posted).toHaveLength(1);
  expect(text(appRefusal(el))).toContain(t("sale.unconfirmed"));
  expect(cashScreen(tender)).toBeNull();

  tender.shadowRoot!.querySelector<HTMLElement>(".pay")!.click();
  await vi.waitFor(() => expect(cashScreen(tender)).not.toBeNull());
  await chooseCash(tender, "70");
  await pressCashFoot(tender);
  await flush(el, 6);

  expect(posted).toHaveLength(2);
  expect(posted[1]).toEqual(posted[0]);
  expect(posted[1]).toEqual(
    expect.objectContaining({ method: "cash", tendered: "70.00", applied: "60.52" }),
  );
});

it("cash is refused, not recorded against a new amount, when what is owed changed before Confirm", async () => {
  const posted: Record<string, unknown>[] = [];
  const { el, change } = await payAtCounter("60.52", boxClient(partPaid("50.52"), posted), "90");

  expect(change).toBe(formatMoney(decimal("29.48"), currentLocale()));
  expect(posted).toEqual([]);
  expect(text(appRefusal(el))).toContain(t("tender.owed_changed"));
});

it.each([
  ["cash", "90", "tender.owed_changed"],
  ["the hand-keyed card", "card", "tender.owed_changed_manual_card"],
] as const)(
  "%s is refused, not shown as collected, when the bill was settled elsewhere before Confirm",
  async (_name, tendered, refusal) => {
    const posted: Record<string, unknown>[] = [];
    const read: string[] = [];
    const settled = { ...partPaid("0.00"), status: "settled" as const };
    const { el } = await payAtCounter("60.52", boxClient(settled, posted, read), tendered);

    expect(posted).toEqual([]);
    expect(read).toEqual([`/api/working-orders/${id}/payments`]);
    expect(text(appRefusal(el))).toContain(t(refusal));
  },
);

it.each([
  ["cash", "90", "tender.owed_changed"],
  ["the hand-keyed card", "card", "tender.owed_changed_manual_card"],
] as const)(
  "%s says the payment was not recorded when the box refuses it because the bill was just settled elsewhere",
  async (_name, tendered, refusal) => {
    const posted: Record<string, unknown>[] = [];
    const client = boxClient(partPaid("60.52"), posted, [], 0, true);
    const { el } = await payAtCounter("60.52", client, tendered);

    expect(posted).toHaveLength(1);
    expect(text(appRefusal(el))).toContain(t(refusal));
  },
);

it("asks before a second reader payment and stays on the bill after collecting the free €60", async () => {
  const waiting = cardPaymentOf({ state: "pending", applied: "60.00" });
  const balance = balanceOf({
    workingOrderId: id,
    status: "placed",
    total: "120.00",
    received: "0.00",
    reserved: "60.00",
    outstanding: "60.00",
    payments: [waiting],
  });
  const posted: unknown[] = [];
  const client = new TillClient("", async (_, init) => {
    if (init?.method !== "POST") return Response.json(balance);
    posted.push(JSON.parse(String(init.body)));
    const payment = cardPaymentOf({ id: "another", submissionId: "new-card", applied: "60.00" });
    return Response.json({
      outcome: "received",
      payment,
      balance: { ...balance, received: "60.00", outstanding: "0.00", payments: [waiting, payment] },
    });
  });
  const { el, tender } = await payAtCounter(balance, client, "reader");
  const button = (selector: string) => tender.shadowRoot!.querySelector<HTMLElement>(selector);
  button(".pay-card")!.click();
  await flush(el);
  const question = button("[data-pay-card-ask]");
  expect(question).not.toBeNull();
  expect(button(".payment [data-check-pending]")).not.toBeNull();
  expect(parseFloat(getComputedStyle(question!).borderTopWidth)).toBeGreaterThan(0);
  expect(question!.previousElementSibling?.textContent).toContain(
    t("deferred_close.payment_unconfirmed"),
  );
  button("[data-pay-card-ask-back]")!.click();
  await flush(el);
  expect(button("[data-pay-card-ask]")).toBeNull();
  expect(posted).toEqual([]);
  button(".pay-card")!.click();
  await flush(el);
  button("[data-pay-card-ask-take]")!.click();
  await flush(el, 8);
  expect(posted).toEqual([expect.objectContaining({ applied: "60.00", entry: "reader" })]);
  expect(tender.directBalance?.outstanding).toBe("0.00");
  expect(button("[data-pay-taken]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
});

async function readerAttempt(
  reply: "pending" | "lost" | "failed",
  balance = partPaid(),
  replacement = false,
) {
  const charges: string[] = [];
  const client = new TillClient("", async (_, init) => {
    if (init?.method !== "POST") return Response.json(balance);
    charges.push(JSON.parse(String(init.body)).submissionId);
    if (replacement && charges.length === 2) {
      const payment = cardPaymentOf({ id: "second", submissionId: charges[1]!, applied: "60.52" });
      return Response.json({
        outcome: "received",
        payment,
        balance: {
          ...balance,
          outstanding: "0.00",
          status: "settled",
          payments: [...balance.payments, payment],
        },
        invoice: invoiceOf("80.52"),
      });
    }
    if (reply === "lost") throw new TypeError("Failed to fetch");
    return Response.json({ outcome: reply, balance });
  });
  const { el, tender } = await payAtCounter(structuredClone(balance), client, "reader");
  el.api.dropWholeBill = client.dropWholeBill.bind(client);
  const button = (selector: string) => tender.shadowRoot!.querySelector<HTMLElement>(selector);
  button(".pay-card")!.click();
  await flush(el, 8);
  return { el, tender, button, charges, client };
}

it.each(["pending", "lost"] as const)(
  "checks a %s reader reply by its own id, even when the box cannot find it",
  async (reply) => {
    const balance = partPaid();
    if (reply === "lost") {
      balance.reserved = "20.00";
      balance.outstanding = "40.52";
      balance.payments.push(
        cardPaymentOf({
          state: "pending",
          applied: "20.00",
          submissionId: "other-till",
        }),
      );
    }
    const { el, tender, button, charges } = await readerAttempt(reply, balance);
    if (reply === "lost") {
      button("[data-pay-card-ask-take]")!.click();
      await flush(el, 8);
    }
    expect(charges).toHaveLength(1);
    const check = vi.fn().mockResolvedValue(undefined);
    el.api.checkBillReaderPayment = check;
    expect(tender.shadowRoot!.querySelectorAll("[data-check-pending]")).toHaveLength(
      reply === "lost" ? 2 : 1,
    );
    const rows = tender.shadowRoot!.querySelectorAll(".payment");
    expect(rows).toHaveLength(reply === "lost" ? 2 : 1);
    for (const row of rows) {
      expect(row.querySelector("[data-check-pending]")).not.toBeNull();
      expect(row.textContent).toContain(t("card.payment_unconfirmed"));
    }
    expect(rows[rows.length - 1]!.textContent).toContain(
      formatMoney(decimal(reply === "lost" ? "40.52" : "60.52"), currentLocale()),
    );
    if (reply === "pending") {
      tender.directBalance = {
        ...balance,
        reserved: "60.52",
        outstanding: "0.00",
        payments: [
          ...balance.payments,
          cardPaymentOf({ state: "pending", applied: "60.52", submissionId: charges[0]! }),
        ],
      };
      await tender.updateComplete;
      expect(tender.shadowRoot!.querySelectorAll(".payment")).toHaveLength(1);
    }
    expect(button(".retry")).toBeNull();
    expect(button(".card-outcome [data-check-pending]")?.textContent?.trim()).toBe(
      t("bill_pay.recheck"),
    );
    button(".card-outcome [data-check-pending]")!.click();
    await flush(el);
    expect(check).toHaveBeenCalledExactlyOnceWith(id, charges[0]);
    expect(button(".card-outcome [data-check-pending]")).not.toBeNull();
    check.mockResolvedValue({ outcome: "failed", balance });
    button(".card-outcome [data-check-pending]")!.click();
    await flush(el);
    expect(button(".card-outcome")).toBeNull();
    expect(button(".pay-card")).not.toBeNull();
    expect(charges).toHaveLength(1);
  },
);

it("refreshes on Cancel and checks the held card after reopening, even if another till settled it", async () => {
  const balance = partPaid();
  const { el, tender, button, charges } = await readerAttempt("pending", balance);
  const held = cardPaymentOf({
    state: "pending",
    submissionId: charges[0]!,
    applied: "60.52",
  });
  vi.mocked(el.api.getBillBalance).mockResolvedValue({
    ...balance,
    reserved: "60.52",
    outstanding: "0.00",
    payments: [...balance.payments, held],
  });
  button(".switch-tender")!.click();
  await flush(el);
  expect(button(".pay-card")?.textContent?.trim()).toBe(t("bill_pay.recheck"));
  emit(el.shadowRoot!.querySelector("till-counter-screen")!, "pay-waiting-order", { id });
  await flush(el, 6);
  el.api.getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("80.52"));
  el.api.checkBillReaderPayment = vi.fn().mockResolvedValue({
    payment: { ...held, state: "received" },
    outcome: "received",
    balance: {
      ...balance,
      status: "settled",
      outstanding: "0.00",
      received: "80.52",
      payments: [...balance.payments, { ...held, state: "received" }],
    },
  });
  button("[data-check-pending]")!.click();
  await flush(el);
  expect(el.api.checkBillReaderPayment).toHaveBeenCalledExactlyOnceWith(id, charges[0]);
  expect(tender.directBalance?.status).toBe("settled");
  const paid = el
    .shadowRoot!.querySelector("till-settlement-document-dialog")!
    .shadowRoot!.querySelector("till-paid-screen")!;
  expect(paid.sentence).toBe("€80.52");
  expect(paid.querySelectorAll("[data-history]")).toHaveLength(2);
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result).toMatchObject(
    invoiceOf("80.52"),
  );
  expect(charges).toHaveLength(1);
});

it("refuses a reader retry after a decline when another till changed the remainder", async () => {
  const balance = partPaid();
  const { el, tender, button, charges } = await readerAttempt("failed", balance);
  Object.assign(balance, partPaid("20.00"));
  vi.mocked(el.api.getBillBalance).mockResolvedValue(balance);
  button(".retry")!.click();
  await flush(el, 8);
  expect(charges).toHaveLength(1);
  expect(text(appRefusal(el))).toContain(t("tender.owed_changed"));
  expect(tender.directBalance?.outstanding).toBe("20.00");
});

it("reports a failed balance read on Retry without reviving the declined card", async () => {
  const { el, client, button, charges } = await readerAttempt("failed");
  vi.spyOn(client, "getBillBalance").mockRejectedValue(new TypeError("Failed to fetch"));
  button(".retry")!.click();
  await flush(el, 8);
  expect(charges).toHaveLength(1);
  expect(button(".card-outcome")).toBeNull();
  expect(text(appRefusal(el))).toContain(t("tender.owed_read_failed"));
});

it("shows a recovered card in place when another hold ended and money is still owed", async () => {
  const balance = partPaid();
  balance.reserved = "20.00";
  balance.outstanding = "40.52";
  balance.payments.push(
    cardPaymentOf({ state: "pending", applied: "20.00", submissionId: "other" }),
  );
  const { el, client, tender, button, charges } = await readerAttempt("lost", balance);
  button("[data-pay-card-ask-take]")!.click();
  await flush(el, 8);
  const remaining = partPaid("20.00");
  const payment = cardPaymentOf({ submissionId: charges[0]!, applied: "40.52" });
  remaining.payments = [balance.payments[0]!, payment];
  vi.mocked(el.api.getBillBalance).mockResolvedValue(remaining);
  vi.spyOn(client, "checkBillReaderPayment").mockResolvedValue({
    outcome: "received",
    balance: remaining,
    payment,
  });
  button(".switch-tender")!.click();
  await flush(el, 6);
  button(".pay-card")!.click();
  await flush(el, 8);
  expect(charges).toHaveLength(1);
  expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
  expect(button("[data-pay-taken]")).not.toBeNull();
  expect(tender.directBalance?.outstanding).toBe("20.00");
  el.api.printPaymentSlip = vi.fn().mockResolvedValue({ slip: "queued" });
  expect(button("[data-print-payment-slip]")).not.toBeNull();
  const slip = button("[data-print-payment-slip]")!.getBoundingClientRect();
  expect(slip.top - button("[data-pay-taken]")!.getBoundingClientRect().bottom).toBe(12);
  expect(button(".pay")!.getBoundingClientRect().top - slip.bottom).toBe(8);
  button("[data-print-payment-slip]")!.click();
  await flush(el);
  expect(el.api.printPaymentSlip).toHaveBeenCalledExactlyOnceWith(id, payment.id);
  expect(button("[data-payment-slip-queued]")).not.toBeNull();
});

it("keeps a confirmed card separate from an unreadable receipt and retries without charging", async () => {
  const { el, tender, button, charges } = await readerAttempt("pending");
  const payment = cardPaymentOf({ submissionId: charges[0]!, applied: "60.52" });
  el.api.checkBillReaderPayment = vi.fn().mockResolvedValue({
    payment,
    outcome: "received",
    balance: { ...partPaid("0.00"), status: "settled" },
  });
  el.api.getFiledTicket = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(invoiceOf("80.52"));
  button("[data-check-pending]")!.click();
  await flush(el);
  expect(tender.shadowRoot!.textContent).toContain(t("bill_pay.ticket_unread"));
  expect(tender.directBalance?.outstanding).toBe("0.00");
  expect(tender.shadowRoot!.textContent).not.toContain(t("card.payment_unconfirmed"));
  button("[data-first-read-retry]")!.click();
  await flush(el);
  expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
  expect(el.api.checkBillReaderPayment).toHaveBeenCalledTimes(1);
  expect(el.api.getFiledTicket).toHaveBeenCalledTimes(2);
  expect(charges).toHaveLength(1);
});

it("names the original automatic reader on Paid without offering a second slip", async () => {
  const { el, tender, button, charges } = await readerAttempt("pending");
  tender.activeReaders = [
    { id: "r1", name: "Terrace", provider: "stripe_terminal", printsOwnSlipAutomatically: true },
  ];
  tender.cardRetryDetail = { ...tender.cardRetryDetail, readerId: "r1" };
  await tender.updateComplete;
  el.api.checkBillReaderPayment = vi.fn().mockResolvedValue({
    payment: cardPaymentOf({ submissionId: charges[0]!, applied: "60.52" }),
    outcome: "received",
    balance: { ...partPaid("0.00"), status: "settled" },
  });
  el.api.getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("80.52"));
  button("[data-check-pending]")!.click();
  await flush(el);
  const paid = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
  expect(paid.paid?.reader).toBe("Terrace");
  expect(paid.paymentSlip).toBeUndefined();
  expect(button(".pay, .pay-card, [data-check-pending]")).toBeNull();
});

it("keeps Check again on the Counter receipt after replacement cash", async () => {
  const card = cardPaymentOf({
    state: "pending",
    applied: "60.52",
    submissionId: "original",
    readerChoice: "replace",
  });
  const bill = partPaid();
  bill.payments.push(card);
  const posted: Record<string, unknown>[] = [];
  const { el } = await payAtCounter(bill, boxClient(bill, posted), "90");
  const paid = el
    .shadowRoot!.querySelector("till-settlement-document-dialog")
    ?.shadowRoot?.querySelector("till-paid-screen");
  expect(text(paid ?? null)).toContain("The earlier card payment of €60.52 has no answer yet.");
  expect(text(paid!.shadowRoot!.querySelector("[data-pay-rest]"))).toBe(t("bill_pay.recheck"));
  expect(posted).toHaveLength(1);
});

it.each(["decline", "charged", "unread", "covered", "logout"] as const)(
  "keeps the counted Counter receipt pending until the answer (%s)",
  async (answer) => {
    const { el, tender, button, charges } = await readerAttempt("pending");
    const submissionId = charges[0]!;
    const waiting = cardPaymentOf({
      state: "pending",
      applied: "60.52",
      submissionId,
      canChoose: true,
    });
    const held = partPaid();
    held.outstanding = "0.00";
    held.reserved = "60.52";
    held.payments.push(waiting);
    tender.directBalance = held;
    await tender.updateComplete;
    const payment = { ...waiting, canChoose: undefined, readerChoice: "count-paid" as const };
    const balance = { ...held, saleId: "sale", payments: [...partPaid().payments, payment] };
    const charged = answer === "charged";
    const settles = charged || answer === "covered";
    if (charged)
      balance.payments.push({
        ...payment,
        id: "early",
        submissionId: "early",
        readerChoice: "replace",
      });
    const state = charged ? ("received" as const) : ("declined" as const);
    const card = { ...payment, state };
    const final = {
      ...partPaid(settles ? "0.00" : "60.52"),
      saleId: "sale",
      status: settles ? ("settled" as const) : ("placed" as const),
      payments: balance.payments.map((p) => (p === payment ? card : p)),
    };
    el.api.getFiledTicket = vi.fn().mockResolvedValue(invoiceOf("80.52"));
    el.api.getBillBalance = vi.fn().mockResolvedValue(balance);
    el.api.checkBillReaderPayment = vi
      .fn()
      .mockResolvedValueOnce({ payment, balance, outcome: "pending" })
      .mockResolvedValueOnce({ payment: card, balance: final, outcome: state });
    if (answer === "unread") vi.mocked(el.api.getFiledTicket).mockRejectedValueOnce(new Error());
    const handOver = vi.spyOn(CounterHandOver.prototype, "afterPayment");
    try {
      button("[data-count-paid]")!.click();
      await flush(el, 10);
      expect(handOver).not.toHaveBeenCalled();
      if (answer === "unread") {
        expect(tender.shadowRoot!.textContent).toContain(t("bill_pay.counted_pending"));
        expect(tender.shadowRoot!.textContent).not.toContain(t("bill_pay.ticket_unread"));
        expect(
          tender.shadowRoot!.querySelector('[data-first-read-failed] [role="alert"]')!.textContent,
        ).toContain(t("bill_pay.receipt_unread"));
        button("[data-first-read-retry]")!.click();
        await flush(el, 10);
      }
      const receipt = () => el.shadowRoot!.querySelector("till-settlement-document-dialog");
      const result = () => receipt()?.shadowRoot?.querySelector("till-paid-screen") ?? null;
      const paid = result();
      expect(text(paid ?? null)).toContain("€60.52 by card");
      expect(text(paid!)).toContain(t("bill_pay.counted_pending"));
      if (answer === "logout") {
        const counter = el.shadowRoot!.querySelector("till-counter-screen")!;
        const store = counter.store;
        emit(counter, "logout");
        await expect.poll(() => lock(el)).not.toBeNull();
        expect(store.id).toBe(id);
        expect(store.lineCount).toBe(1);
        return;
      }
      if (charged) {
        setLocale("es");
        el.requestUpdate();
        await flush(el, 5);
        expect(text(paid!.shadowRoot!.querySelector("[data-pay-next]"))).toBe(
          t("paid.counter_back"),
        );
        setLocale("en");
      }
      paid!.shadowRoot!.querySelector<HTMLElement>("[data-pay-rest]")!.click();
      await flush(el, 10);
      if (settles) {
        if (charged) expect(text(result())).toContain("The earlier card");
        expect(handOver).toHaveBeenCalledExactlyOnceWith(id);
        expect(receipt()?.newSale).toBe(true);
        expect(charges).toHaveLength(1);
        return;
      }
      expect(paid!.shadowRoot!.textContent).toContain(
        "The earlier card payment of €60.52 was declined.",
      );
      expect(tender.directBalance?.outstanding).toBe("60.52");
      expect(charges).toHaveLength(1);
      expect(handOver).not.toHaveBeenCalled();
    } finally {
      handOver.mockRestore();
    }
  },
);

it.each(["timeout", "reopened"])(
  "counts a held Counter card from %s and keeps checking it",
  async (view) => {
    const balance = partPaid();
    const attempt = view === "timeout" ? await readerAttempt("pending") : undefined;
    const submissionId = attempt?.charges[0] ?? "other-till";
    const waiting = cardPaymentOf({
      state: "pending",
      applied: "60.52",
      submissionId,
      canChoose: true,
    });
    const held = {
      ...balance,
      reserved: "60.52",
      outstanding: "0.00",
      payments: [...balance.payments, waiting],
    };
    const { el, tender } = attempt ?? (await payAtCounter(held, boxClient(held, []), "reader"));
    tender.directBalance = held;
    await tender.updateComplete;
    const button = (selector: string) => tender.shadowRoot!.querySelector<HTMLElement>(selector);
    const payment = { ...waiting, canChoose: undefined, readerChoice: "count-paid" as const };
    el.api.checkBillReaderPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "clock.unconfirmed", status: 409 })
      .mockResolvedValue({
        outcome: "pending",
        payment,
        balance: { ...held, payments: [...balance.payments, payment] },
      });
    expect.soft(text(button("[data-no-answer]"))).toBe("No answer");
    const check = button("[data-check-pending]")!.getBoundingClientRect();
    const count = button("[data-count-paid]")!.getBoundingClientRect();
    expect.soft(count.left - check.right).toBeCloseTo(8, 0);
    expect.soft(count.height).toBe(check.height);
    expect(button("[data-count-paid]")).not.toBeNull();
    button("[data-count-paid]")!.click();
    await flush(el, 8);
    expect(tender.shadowRoot!.textContent).toContain(
      "Payment not recorded: the box is waiting for its time to be confirmed. The order stays open.",
    );
    expect(button("[data-check-pending]")).not.toBeNull();
    button("[data-count-paid]")!.click();
    button("[data-check-pending]")!.click();
    await flush(el, 8);
    expect(tender.shadowRoot!.textContent).not.toContain(
      "Payment not recorded: the box is waiting for its time to be confirmed. The order stays open.",
    );
    expect(el.api.checkBillReaderPayment).toHaveBeenCalledTimes(2);
    expect(el.api.checkBillReaderPayment).toHaveBeenLastCalledWith(id, submissionId, {
      choice: "count-paid",
    });
    expect(button("[data-count-paid]")).toBeNull();
    expect(button("[data-counted-paid]")?.textContent).toContain(t("paid.title"));
    const screen = el.shadowRoot!.querySelector("till-counter-screen")!.shadowRoot!;
    expect(text(screen.querySelector("[data-bill-totals]"))).toContain(
      t("bill_pay.counted_pending"),
    );
    expect(button(".pay-card, .pay")).toBeNull();
    expect(button("[data-check-pending]")).not.toBeNull();
    expect(tender.shadowRoot!.textContent).toContain(t("bill_pay.counted_pending"));
  },
);

it.each(["replace", "count-paid"] as const)(
  "opens Counter cash only when the box confirms replacement, winning choice %s",
  async (readerChoice) => {
    const bill = partPaid();
    const waiting = cardPaymentOf({
      state: "pending",
      submissionId: "original",
      applied: bill.outstanding,
      canChoose: true,
    });
    const held = {
      ...bill,
      reserved: bill.outstanding,
      outstanding: "0.00",
      payments: [...bill.payments, waiting],
    };
    const { el, tender } = await payAtCounter(held, boxClient(held, []), "reader");
    const payment = { ...waiting, canChoose: undefined, readerChoice };
    const balance = {
      ...(readerChoice === "replace" ? bill : held),
      payments: [...bill.payments, payment],
    };
    el.api.dropWholeBill = vi.fn();
    const checking = deferred<unknown>();
    el.api.checkBillReaderPayment = vi.fn().mockReturnValue(checking.promise);
    vi.mocked(el.api.getBillBalance).mockResolvedValue(balance);
    const root = tender.shadowRoot!;
    const cash = root.querySelector<HTMLElement>(".pay")!;
    expect(cash).toHaveProperty("unavailable", false);
    cash.click();
    await flush(el, 4);
    expect(cash).toHaveProperty("disabled", true);
    expect(root.querySelector("[data-check-pending]")).toHaveProperty("disabled", true);
    checking.resolve({ outcome: "pending", payment, balance });
    await flush(el, 10);
    expect(el.api.checkBillReaderPayment).toHaveBeenCalledWith(id, "original", {
      choice: "replace",
    });
    if (readerChoice === "replace") {
      expect(el.api.dropWholeBill).toHaveBeenCalledWith(id, "original");
      expect(cash.isConnected).toBe(false);
      expect(cashScreen(tender)).not.toBeNull();
    } else {
      expect(cashScreen(tender)).toBeNull();
      expect(cash.isConnected).toBe(false);
      expect(tender.shadowRoot!.querySelector("[data-counted-paid]")).not.toBeNull();
      expect(tender.shadowRoot!.textContent).toContain(t("bill_pay.counted_pending"));
    }
  },
);

it.each([false, true])("replaces a Counter card at timeout (settled %s)", async (settled) => {
  const bill = partPaid();
  const { el, tender, button, charges } = await readerAttempt("pending", bill, settled);
  const submissionId = charges[0]!;
  const waiting = cardPaymentOf({
    state: "pending",
    applied: bill.outstanding,
    tip: "5.00",
    submissionId,
    canChoose: true,
  });
  tender.takesManualCard = true;
  tender.directBalance = {
    ...bill,
    reserved: bill.outstanding,
    outstanding: "0.00",
    payments: [...bill.payments, waiting],
  };
  await tender.updateComplete;
  expect(button(".pay")).not.toBeNull();
  expect(button(".pay-manual-card")).not.toBeNull();
  expect(tender.shadowRoot!.textContent).toContain(
    t("bill_pay.unanswered_card").replace("{amount}", "€65.52"),
  );
  const payment = { ...waiting, canChoose: undefined, readerChoice: "replace" as const };
  bill.payments.push(payment);
  el.api.checkBillReaderPayment = vi
    .fn()
    .mockResolvedValue({ outcome: "pending", payment, balance: bill });
  button(".pay-card")!.click();
  await flush(el, 12);
  expect(el.api.checkBillReaderPayment).toHaveBeenCalledExactlyOnceWith(id, submissionId, {
    choice: "replace",
  });
  expect(charges).toHaveLength(2);
  expect(charges[1]).toBeTruthy();
  expect(charges[1]).not.toBe(submissionId);
  if (settled) {
    const paid = el
      .shadowRoot!.querySelector("till-settlement-document-dialog")
      ?.shadowRoot?.querySelector("till-paid-screen");
    expect(text(paid ?? null)).toContain("The earlier card payment of €65.52 has no answer yet.");
    expect(paid?.payRest).toBe(t("bill_pay.recheck"));
  }
});

it("offers the Counter choice when the reader deadline passes without another tap", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const payment = cardPaymentOf({ state: "pending", applied: "60.52" });
    const held = { ...partPaid(), reserved: "60.52", outstanding: "0.00", payments: [payment] };
    const { el, tender } = await payAtCounter(held, boxClient(held, []), "reader");
    const count = () => tender.shadowRoot!.querySelector("[data-count-paid]");
    expect(count()).toBeNull();
    vi.mocked(el.api.getBillBalance).mockResolvedValue({
      ...held,
      payments: [{ ...payment, canChoose: true }],
    });
    await vi.advanceTimersByTimeAsync(60_000);
    await flush(el);
    expect(count()).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("asks about the reader deadline only while the till is looked at, and again after a failed read", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  try {
    const payment = cardPaymentOf({ state: "pending", applied: "60.52" });
    const held = { ...partPaid(), reserved: "60.52", outstanding: "0.00", payments: [payment] };
    const { el, tender } = await payAtCounter(held, boxClient(held, []), "reader");
    const read = vi.mocked(el.api.getBillBalance);
    read.mockClear();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    read.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    read.mockResolvedValue({ ...held, payments: [{ ...payment, canChoose: true }] });
    await vi.advanceTimersByTimeAsync(20_000);
    await flush(el);
    expect(tender.shadowRoot!.querySelector("[data-count-paid]")).not.toBeNull();
  } finally {
    hidden.mockRestore();
    vi.useRealTimers();
  }
});

it("keeps a Counter Check again answer across a reader deadline refresh", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const payment = cardPaymentOf({ state: "pending", applied: "60.52" });
    const held = { ...partPaid(), reserved: "60.52", outstanding: "0.00", payments: [payment] };
    const { el, tender } = await payAtCounter(held, boxClient(held, []), "reader");
    const check = deferred<unknown>();
    el.api.dropWholeBill = vi.fn();
    el.api.checkBillReaderPayment = vi.fn().mockReturnValue(check.promise);
    const old = deferred<BillBalance>();
    vi.mocked(el.api.getBillBalance).mockReturnValueOnce(old.promise);
    await vi.advanceTimersByTimeAsync(10_000);
    tender.shadowRoot!.querySelector<HTMLElement>(".pay-card")!.click();
    await tender.updateComplete;
    expect(tender.shadowRoot!.querySelector(".pay-card")).toHaveProperty("disabled", true);
    old.resolve({ ...held });
    await vi.advanceTimersByTimeAsync(10_000);
    await flush(el);
    check.resolve({
      outcome: "declined",
      payment: { ...payment, state: "declined" },
      balance: partPaid(),
    });
    await flush(el, 8);
    expect(tender.directBalance?.outstanding).toBe("60.52");
  } finally {
    vi.useRealTimers();
  }
});

it("offers Check again for a waiting SumUp refund at the Counter", async () => {
  const balance = partPaid();
  const { el } = await payAtCounter(balance, boxClient(balance, []), "reader");
  const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  const payment = cardPaymentOf({});
  counter.overpaidBalance = {
    ...balance,
    received: "140.00",
    outstanding: "-20.00",
    overpaid: "20.00",
    payments: [
      {
        ...payment,
        refunds: [
          {
            id: "refund-1",
            paymentId: payment.id,
            submissionId: "sent",
            appliedAmount: "20.00",
            tipAmount: "0.00",
            reason: "",
            createdAt: "2020-01-01T10:00:00Z",
            state: "pending",
            completedAt: null,
            provider: "sumup",
            sentAt: "2020-01-01T10:00:00Z",
            lastLookupAnswer: "none",
          },
        ],
      },
    ],
  };
  await counter.updateComplete;
  const message = counter.shadowRoot!.querySelector("till-refund-waiting");
  expect(message?.shadowRoot?.textContent ?? "").toContain(t("bill_pay.recheck"));
});

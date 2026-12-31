import { chooseCounterDining } from "../test/bill-pay-app.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TabLine } from "./api/kitchen-api.js";
import type { TillProduct } from "./api/menu-api.js";
import {
  cleanupWidgets,
  counterTicketMenu,
  discountSheet,
  mountWidget,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import { heldMenu } from "./till-app-discounts.test-helpers.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-request.js";
import {
  balanceOf,
  closeBillPay,
  dialog,
  emit,
  flush,
  inDialog,
  invoiceOf,
  line,
  lock,
  offers,
  paymentOf,
  resetBillPayDrafts,
  stubApi,
  text,
  till,
  OWED_PRINT,
} from "../test/bill-pay-app.js";
import { appRefusal } from "../test/order-refusal.js";
import { deferred, holdNext } from "../test/clock-app.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { noPrinter, receiptPrinterEquipment } from "../test/pay-equipment-fixtures.js";
import { pageEntry } from "../test/window-back.js";

usePressClock();
const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const ID = "order-7";
const ANA = "ana@example.com";
const acme = {
  invoiceType: "F1" as const,
  recipient: { legalName: "Acme SL", taxId: "B12345678", address: "Calle 1", countryCode: "ES" },
  invoiceDelivery: { medium: "email" as const, recipient: ANA },
};

interface Setup {
  /** Sent to the kitchen, so staff collect it; otherwise its zone takes payment first. */
  sent?: boolean;
  price?: string;
  balance?: Parameters<typeof balanceOf>[0];
  order?: Record<string, unknown>;
  prints?: boolean;
  email?: boolean;
  equipment?: object;
  api?: Record<string, unknown>;
  /** The basket is a new one, which the box has not stored. */
  unsaved?: boolean;
  /** Whether the till may take orders, which also lets anyone on it close one that owes nothing. */
  takesOrders?: boolean;
  permissions?: string[];
  /** The till's zone sends dishes before it takes payment. */
  sendsFirst?: boolean;
  /** A table's order moved, its dish sent, to a zone that sends dishes before it takes payment. */
  moved?: boolean;
  /** The kitchen has the dish already, as on a table's order moved here. */
  dishSent?: boolean;
  /** The dish is on a set menu. */
  menu?: boolean;
  /** The highest total a receipt may have. */
  limit?: string;
}

/** A Counter till with one dish on its order, which owes nothing unless told otherwise. */
async function openCounter({
  sent = false,
  price = "0.00",
  balance = {},
  order = {},
  prints = true,
  email = true,
  equipment = receiptPrinterEquipment(),
  api: over = {},
  unsaved = false,
  takesOrders = true,
  permissions = ["payment.take"],
  sendsFirst = false,
  moved = false,
  dishSent = sent || moved,
  menu = false,
  limit,
}: Setup = {}) {
  const onMenu = menu ? { setMenuId: "daily" } : {};
  const dish: TillProduct = {
    id: "meal",
    menuItemId: "offer-meal",
    menuId: "cat-default",
    name: "Lunch",
    pricingUnit: "each",
    unitPrice: price,
    category: null,
    allergens: null,
  };
  const box = { revision: 4, owed: "0.00" };
  const read = vi.fn(async (id: string) => ({
    zoneId: null,
    id,
    orderNumber: 7,
    revision: box.revision,
    label: null,
    expectedEdit: null,
    dining: "takeaway",
    kitchenNote: { scope: { workingOrderId: ID }, note: null, revision: 0, ownerRevision: 0 },
    discounts: [],
    total: price,
    ...(sent ? { canAddRound: true } : {}),
    ...(moved ? { serviceMode: "ticket_then_pay" } : {}),
    lines: [
      {
        workingOrderLineId: "dish-1",
        menuItemId: "offer-meal",
        quantity: "1.000",
        product: dish,
        ...onMenu,
      },
    ],
    ...order,
  }));
  const ticket = {
    ...invoiceOf(price),
    invoiceType: (order.invoiceType ?? "F2") as "F1" | "F2",
  };
  const flow = sendsFirst || moved ? ("ticket_then_pay" as const) : ("prepay" as const);
  const served = { ...offers, context: { ...offers.context, serviceMode: flow } };
  const zones = deviceZonesFixture(["z1"]);
  const api = stubApi({
    listDefaultZoneOffers: vi.fn(async () => served),
    listZoneOffers: vi.fn(async () => served),
    getDeviceZones: vi.fn().mockResolvedValue({
      ...zones,
      zones: zones.zones.map((zone) => ({ ...zone, serviceMode: flow })),
    }),
    getTill: vi.fn().mockResolvedValue({
      ...till,
      ...(limit && { simplifiedInvoiceLimit: limit }),
      fullInvoices: true,
      orderFlow: flow,
      deviceId: "dev-1",
      capabilities: [
        "take-cash",
        ...(takesOrders ? ["take-orders"] : []),
        ...(prints ? ["print-receipt"] : []),
      ],
    }),
    getDeviceEquipment: vi.fn(async () => equipment),
    retrieveWorkingOrder: read,
    retrievePlacedOrder: read,
    getTabLines: vi.fn(async () => ({
      revision: box.revision,
      lines: [
        line({
          id: "dish-1",
          name: "Lunch",
          unitPriceGross: price,
          ...(sent ? { sentAt: "2026-12-24T10:00:00Z" } : {}),
          ...(sendsFirst || !dishSent ? { sentAt: null, firedAt: null } : {}),
        }),
      ],
    })),
    getBillBalance: vi.fn(async (id: string) =>
      balanceOf({
        workingOrderId: id,
        revision: box.revision,
        status: sent ? "placed" : "open",
        total: price,
        outstanding: box.owed,
        ...balance,
      }),
    ),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
      printers: [],
      emailAvailable: email,
      emailNeedsReceiptContact: false,
    }),
    parkOrder: vi.fn(async ({ id }: { id: string }) => {
      box.revision = 1;
      return { id, orderNumber: 7, revision: 1 };
    }),
    closeZeroBill: vi.fn(async () => ticket),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions,
  });
  await flush(el);
  await startCounterBasket(el);
  if (unsaved) {
    counter(el).store.addProduct(dish, "1");
    Object.assign(counter(el).store.lines[0]!, onMenu);
  } else {
    emit(counter(el), sent ? "pay-waiting-order" : "retrieve-order", { id: ID });
    await expect.poll(() => counter(el).store.id).toBe(ID);
  }
  await flush(el, 6);
  return { el, api, box, id: counter(el).store.id };
}

const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
const tender = (el: TillApp) => counter(el).shadowRoot!.querySelector("till-tender-pay")!;
const foot = (el: TillApp) => [
  ...tender(el).shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(
    "[data-counter-order-foot] [data-foot]",
  ),
];
const words = (el: TillApp) => foot(el).map(text);
const ready = (el: TillApp) =>
  expect
    .poll(() =>
      foot(el).map((button) => button.dataset.foot?.startsWith("close-") && !button.disabled),
    )
    .toContain(true);
const press = (el: TillApp, way: string) => {
  pastEarlyPress();
  foot(el)
    .find((button) => button.dataset.foot === `close-${way}`)!
    .click();
};
const documentWindow = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-settlement-document-dialog")?.shadowRoot;
const emailWindow = (el: TillApp) => el.shadowRoot!.querySelector("wt-invoice-email-dialog");
const closes = (api: { closeZeroBill: unknown }) =>
  vi.mocked(api.closeZeroBill as (...args: unknown[]) => unknown).mock.calls;

/** The Counter is ready for a new order: no window, no Paid pane and no refusal. */
const expectNewOrder = (el: TillApp) => {
  expect(counter(el).store.lineCount).toBe(0);
  expect(documentWindow(el)).toBeUndefined();
  expect(counter(el).paidPane).toBe(false);
  expect(emailWindow(el)).toBeNull();
  expect(text(appRefusal(el)) || "").toBe("");
};

const PAIR = ["Print receipt", "Email receipt"];
const INVOICE_PAIR = ["Print invoice", "Email invoice"];

it.each<[string, Setup, string[]]>([
  ["prints", {}, PAIR],
  ["has no printer assigned", { equipment: noPrinter }, PAIR],
  ["may not print", { prints: false }, ["Email receipt"]],
  ["can do neither", { prints: false, email: false }, ["Close bill"]],
])("offers a Counter that %s its ways to close a free order", async (_, setup, expected) => {
  for (const sent of [true, false]) {
    const { el } = await openCounter({ ...setup, sent });
    await ready(el);
    expect(words(el)).toEqual(expected);
    expect(tender(el).shadowRoot!.querySelector(".pay, .pay-card, [data-counter-pay]")).toBeNull();
    cleanupWidgets();
  }
});

it("closes a sent order at the revision its screen showed, and lets the basket go", async () => {
  const { el, api } = await openCounter({ sent: true });
  await ready(el);
  press(el, "print");
  press(el, "print");
  await expect.poll(() => counter(el).store.id).not.toBe(ID);
  expect(counter(el).store.lineCount).toBe(0);
  expect(closes(api)).toEqual([
    [
      ID,
      {
        method: "cash",
        sent: true,
        revision: 4,
        expectedEdit: null,
        dining: "takeaway",
        shownInvoice: null,
        receiptLanguage: undefined,
      },
    ],
  ]);
  expect(api.printReceipt).toHaveBeenCalledOnce();
  expect(documentWindow(el)).toBeUndefined();
  expect(dialog(el)).toBeNull();
});

/** The waiting list's row of an unsent order its money covers. */
const paidRow = {
  id: ID,
  items: [],
  orderNumber: 7,
  label: null,
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
  total: "9.00",
  outstanding: "0.00",
  hasPayments: true,
  partyId: null,
  billNumber: null,
  billName: null,
  openedAt: "2026-12-24T10:00:00Z",
  zoneId: null,
  signals: [],
};

it.each([true, false])("closes an order its money covers (sent: %s)", async (sent) => {
  const { el, api } = await openCounter({
    sent,
    price: "9.00",
    balance: { received: "9.00", payments: [paymentOf({ applied: "9.00", tip: "1.00" })] },
    api: sent ? {} : { listWorkingOrders: vi.fn().mockResolvedValue([paidRow]) },
  });
  await ready(el);
  expect(words(el)).toEqual(PAIR);
  press(el, "print");
  await expect.poll(() => closes(api).length).toBe(1);
});

it.each([
  [true, "print"],
  [true, "email"],
  [false, "print"],
  [false, "email"],
])("opens no window once the order is closed (sent: %s, by %s)", async (sent, way) => {
  const change = { method: "cash", applied: "9.00", tendered: "10.00", change: "1.00" } as const;
  for (const [price, payments] of [
    ["0.00", []],
    ["9.00", [paymentOf(change)]],
  ] as const) {
    const requestEmailDelivery = vi.fn().mockResolvedValue({ status: "queued" });
    const { el, api, id } = await openCounter({
      sent,
      price,
      balance: { received: price, payments: [...payments] },
      api: {
        requestEmailDelivery,
        ...(sent || price === "0.00"
          ? {}
          : { listWorkingOrders: vi.fn().mockResolvedValue([paidRow]) }),
      },
    });
    await ready(el);
    press(el, way);
    if (way === "email") {
      await expect.poll(() => emailWindow(el)).not.toBeNull();
      void emailWindow(el)!.send!(ANA);
    }
    await expect.poll(() => counter(el).store.id).not.toBe(id);
    await flush(el);
    expectNewOrder(el);
    expect(vi.mocked(api.printReceipt).mock.calls).toHaveLength(way === "print" ? 1 : 0);
    expect(requestEmailDelivery).toHaveBeenCalledTimes(way === "email" ? 1 : 0);
    cleanupWidgets();
  }
});

it("opens no window once Close bill has closed the order", async () => {
  for (const sent of [true, false]) {
    const { el, id } = await openCounter({ sent, prints: false, email: false });
    await ready(el);
    press(el, "close");
    await expect.poll(() => counter(el).store.id).not.toBe(id);
    await flush(el);
    expectNewOrder(el);
    cleanupWidgets();
  }
});

it("opens no window over another order once staff have left the one closing", async () => {
  const answer = deferred<ReturnType<typeof invoiceOf>>();
  const { el, api } = await openCounter({
    sent: true,
    equipment: noPrinter,
    api: { closeZeroBill: vi.fn(() => answer.promise) },
  });
  await ready(el);
  press(el, "print");
  await expect.poll(() => closes(api).length).toBe(1);
  const { app } = counter(el).paidBill as unknown as { app: TillApp["viewOptions"] };
  Object.assign(app, { activeTab: () => "floor" });
  answer.resolve(invoiceOf("0.00"));
  await expect.poll(() => counter(el)?.store.id).not.toBe(ID);
  await flush(el);
  expect(documentWindow(el)).toBeUndefined();
});

it("says a failed email on the order, with no window, on a till that may not print", async () => {
  const { el, id } = await openCounter({
    sent: true,
    prints: false,
    api: { requestEmailDelivery: vi.fn().mockResolvedValue({ status: "failed" }) },
  });
  await ready(el);
  press(el, "email");
  await expect.poll(() => emailWindow(el)).not.toBeNull();
  void emailWindow(el)!.send!(ANA);
  await expect.poll(() => counter(el).store.id).not.toBe(id);
  expect(text(appRefusal(el))).toBe("Receipt not sent");
  expect(documentWindow(el)).toBeUndefined();
});

it("saves a new pay-first basket before it closes the order", async () => {
  const saved = deferred<{ id: string; orderNumber: number; revision: number }>();
  const { el, api, box, id } = await openCounter({
    unsaved: true,
    api: { parkOrder: vi.fn(() => saved.promise) },
  });
  await ready(el);
  press(el, "print");
  await expect.poll(() => vi.mocked(api.parkOrder).mock.calls.length).toBe(1);
  expect(closes(api)).toEqual([]);
  box.revision = 1;
  saved.resolve({ id, orderNumber: 7, revision: 1 });
  await expect.poll(() => closes(api).length).toBe(1);
  expect(closes(api)[0]).toEqual([id, expect.objectContaining({ revision: 1, method: "cash" })]);
  expect(closes(api)[0]![1]).toMatchObject({ sent: false });
  await expect.poll(() => counter(el).store.id).not.toBe(id);
  expect(dialog(el)).toBeNull();
});

it.each(["print", "email"])(
  "asks a new order's name in a window that carries the words pressed (%s)",
  async (way) => {
    const { el, api } = await openCounter({
      unsaved: true,
      api: {
        askSaleDeadEnds: vi
          .fn()
          .mockResolvedValue({ deadEnds: [], needsPreparation: true, numbered: false }),
      },
    });
    await ready(el);
    press(el, way);
    const check = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-late-send-dialog"]>(
        "till-late-send-dialog",
      )?.check;
    await expect.poll(check).toMatchObject({
      askName: true,
      heading: PAIR[way === "print" ? 0 : 1],
      action: PAIR[way === "print" ? 0 : 1],
    });
    expect(closes(api)).toEqual([]);
  },
);

it("closes nothing when the basket's save is refused", async () => {
  const { el, api, id } = await openCounter({
    unsaved: true,
    api: { parkOrder: vi.fn().mockRejectedValue({ code: "menu.item_unavailable", status: 409 }) },
  });
  await ready(el);
  press(el, "print");
  await expect.poll(() => text(appRefusal(el))).not.toBe("");
  expect(closes(api)).toEqual([]);
  expect(counter(el).store.id).toBe(id);
});

it("opens Pay when the saved order turns out to owe money", async () => {
  const { el, api, box } = await openCounter({ unsaved: true });
  await ready(el);
  box.owed = "4.00";
  press(el, "print");
  await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("4.00");
  expect(closes(api)).toEqual([]);
});

it("saves the basket before the email window opens, then closes and emails", async () => {
  const requestEmailDelivery = vi.fn().mockResolvedValue({ status: "queued" });
  const { el, api, id } = await openCounter({
    unsaved: true,
    prints: false,
    api: { requestEmailDelivery },
  });
  await ready(el);
  press(el, "email");
  await expect.poll(() => emailWindow(el)).not.toBeNull();
  expect(api.parkOrder).toHaveBeenCalledOnce();
  expect(emailWindow(el)!.labels.send).toBe("Email receipt");
  expect(closes(api)).toEqual([]);
  void emailWindow(el)!.send!(ANA);
  await expect.poll(() => requestEmailDelivery.mock.calls).toEqual([[id, ANA, expect.any(String)]]);
  await expect.poll(() => counter(el).store.id).not.toBe(id);
  expect(emailWindow(el)).toBeNull();
});

it("with no printer, closes the order and opens the window that says so", async () => {
  const { el, api } = await openCounter({
    sent: true,
    equipment: noPrinter,
    api: { getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }) },
  });
  await ready(el);
  press(el, "print");
  await expect
    .poll(() => text(documentWindow(el)?.querySelector("wt-dialog")))
    .toContain("Bill closed.");
  expect(text(documentWindow(el)!.querySelector("[data-undelivered]"))).toBe(
    "No receipt printer is assigned to this device.",
  );
  expect(api.printReceipt).not.toHaveBeenCalled();
  expect(counter(el).store.id).not.toBe(ID);
});

it.each([true, false])(
  "says a stale order changed and reads it again before it can close (sent: %s)",
  async (sent) => {
    const { el, api, box } = await openCounter({ sent });
    await ready(el);
    box.revision = 5;
    vi.mocked(api.closeZeroBill).mockRejectedValueOnce({
      code: "working_order.out_of_date",
      status: 409,
    });
    press(el, "print");
    await expect.poll(() => counter(el).store.revision).toBe(5);
    await ready(el);
    expect(text(appRefusal(el))).toBe("Someone else changed this order.");
    expect(closes(api).map(([, bill]) => (bill as { revision: number }).revision)).toEqual([4]);
    press(el, "print");
    await expect.poll(() => closes(api).length).toBe(2);
    expect(closes(api)[1]![1]).toMatchObject({ revision: 5 });
  },
);

it.each([true, false])(
  "keeps the order as the box now has it, and says so, when the close gets no answer (sent: %s)",
  async (sent) => {
    const { el, api, box } = await openCounter({
      sent,
      api: { closeZeroBill: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) },
    });
    await ready(el);
    box.revision = 5;
    press(el, "print");
    await expect.poll(() => counter(el).store.revision).toBe(5);
    await ready(el);
    expect(text(appRefusal(el))).toBe("The box did not answer.");
    expect(counter(el).store.id).toBe(ID);
    expect(closes(api)).toHaveLength(1);
  },
);

it.each([true, false])(
  "says the box did not answer when the order cannot be read again either (sent: %s)",
  async (sent) => {
    const lost = new TypeError("Failed to fetch");
    const { el, api } = await openCounter({
      sent,
      api: { closeZeroBill: vi.fn().mockRejectedValue(lost) },
    });
    await ready(el);
    const read = vi.mocked(sent ? api.retrievePlacedOrder : api.retrieveWorkingOrder);
    read.mockClear();
    read.mockRejectedValue(lost);
    press(el, "print");
    await expect.poll(() => read.mock.calls.length).toBeGreaterThan(0);
    await ready(el);
    expect(text(appRefusal(el))).toBe("The box did not answer.");
    expect(counter(el).store.id).toBe(ID);
  },
);

it.each([
  [true, "print"],
  [true, "email"],
  [false, "print"],
  [false, "email"],
])(
  "delivers the receipt of an order closed by a press that got no answer (sent: %s, by %s)",
  async (sent, way) => {
    const requestEmailDelivery = vi.fn().mockResolvedValue({ status: "queued" });
    const { el, api } = await openCounter({ sent, api: { requestEmailDelivery } });
    await ready(el);
    vi.mocked(api.closeZeroBill).mockImplementationOnce(async () => {
      const gone = { code: "working_order.not_found", status: 404 };
      vi.mocked(api.retrievePlacedOrder).mockRejectedValue(gone);
      vi.mocked(api.retrieveWorkingOrder).mockRejectedValue(gone);
      throw new TypeError("Failed to fetch");
    });
    press(el, way);
    if (way === "email") {
      await expect.poll(() => emailWindow(el)).not.toBeNull();
      void emailWindow(el)!.send!(ANA);
    }
    await expect.poll(() => counter(el).store.id).not.toBe(ID);
    await flush(el);
    expectNewOrder(el);
    expect(vi.mocked(api.printReceipt).mock.calls).toEqual(
      way === "print" ? [[ID, OWED_PRINT]] : [],
    );
    expect(requestEmailDelivery).toHaveBeenCalledTimes(way === "email" ? 1 : 0);
  },
);

it.each([true, false])(
  "emails the receipt of an order left before its close lost its answer, if it closed (closed: %s)",
  async (closed) => {
    const lost = deferred<never>();
    const requestEmailDelivery = vi.fn().mockResolvedValue({ status: "queued" });
    const { el, api } = await openCounter({ sent: true, api: { requestEmailDelivery } });
    await ready(el);
    vi.mocked(api.closeZeroBill).mockImplementationOnce(() => lost.promise);
    press(el, "email");
    await expect.poll(() => emailWindow(el)).not.toBeNull();
    void emailWindow(el)!.send!(ANA);
    await expect.poll(() => closes(api).length).toBe(1);
    const { store, paidBill } = counter(el);
    const { app } = paidBill as unknown as { app: TillApp["viewOptions"] };
    Object.assign(app, { activeTab: () => "floor" });
    const read = vi.mocked(api.getBillBalance);
    read.mockClear();
    if (closed) read.mockResolvedValue(balanceOf({ workingOrderId: ID, status: "settled" }));
    lost.reject(new TypeError("Failed to fetch"));
    await expect.poll(() => read.mock.calls.length).toBeGreaterThan(0);
    await expect.poll(() => store.editsLocked).toBe(false);
    await flush(el);
    expect(closes(api)).toHaveLength(closed ? 2 : 1);
    expect(store.lineCount === 0).toBe(closed);
    expect(requestEmailDelivery.mock.calls).toEqual(closed ? [[ID, ANA, expect.any(String)]] : []);
    expect(documentWindow(el)).toBeUndefined();
    expect(text(appRefusal(el)) || "").toBe("");
  },
);

it("asks about an order copied from the old box instead of refusing it", async () => {
  const cause = { code: "copied_bill.unanswered", status: 409, workingOrderId: ID };
  const { el } = await openCounter({
    sent: true,
    order: { fromCopy: true },
    api: { closeZeroBill: vi.fn().mockRejectedValue(cause) },
  });
  await ready(el);
  press(el, "print");
  await expect.poll(() => el.shadowRoot!.querySelector("till-copied-bill-dialog")).not.toBeNull();
  expect(appRefusal(el)).toBeNull();
});

it("reads a copied order on the Counter again once it is answered", async () => {
  const cause = { code: "copied_bill.unanswered", status: 409, workingOrderId: ID };
  const order: Record<string, unknown> = { fromCopy: true };
  const { el, api } = await openCounter({
    sent: true,
    order,
    api: {
      closeZeroBill: vi.fn().mockRejectedValue(cause),
      answerCopiedBill: vi.fn(async () => {
        delete order.fromCopy;
        order.revision = 9;
        return { revision: 9 };
      }),
    },
  });
  await ready(el);
  press(el, "print");
  const question = () => el.shadowRoot!.querySelector("till-copied-bill-dialog");
  const inQuestion = (part: string) => question()?.shadowRoot?.querySelector<HTMLElement>(part);
  await expect.poll(() => inQuestion("[data-copied-normal]")).toBeTruthy();
  expect(text(inQuestion("[data-copied-heading]"))).toBe("Has this order been paid?");
  const { store } = counter(el);
  expect(store.revision).toBe(4);

  inQuestion("[data-copied-normal]")!.click();

  await expect.poll(() => store.revision).toBe(9);
  expect(api.answerCopiedBill).toHaveBeenCalledOnce();
  expect(store.id).toBe(ID);
  expect(store.lines.map(({ product }) => product.id)).toEqual(["meal"]);
});

it("locks the basket while the order closes", async () => {
  const answer = deferred<ReturnType<typeof invoiceOf>>();
  const { el } = await openCounter({
    sent: true,
    api: { closeZeroBill: vi.fn(() => answer.promise) },
  });
  await ready(el);
  press(el, "print");
  await expect.poll(() => counter(el).store.editsLocked).toBe(true);
  await expect.poll(() => foot(el).map(({ disabled }) => disabled)).toEqual([true, true]);
  answer.resolve(invoiceOf("0.00"));
  await expect.poll(() => counter(el).store.id).not.toBe(ID);
  expect(counter(el).store.editsLocked).toBe(false);
});

it("saves a full invoice's way at the order's revision before it closes", async () => {
  const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 9 });
  const { el, api } = await openCounter({
    sent: true,
    order: acme,
    api: { setOrderInvoiceChoice },
  });
  await ready(el);
  press(el, "print");
  await expect.poll(() => closes(api).length).toBe(1);
  expect(setOrderInvoiceChoice.mock.calls[0]!.slice(0, 2)).toEqual([
    ID,
    {
      revision: 4,
      invoiceType: "F1",
      recipient: acme.recipient,
      delivery: { medium: "receipt" },
      expectedEdit: null,
    },
  ]);
  expect(closes(api)[0]![1]).toMatchObject({
    revision: 9,
    shownInvoice: { taxId: "B12345678" },
  });
});

it.each([
  ["a set menu", "not saved", "F1"],
  ["a set menu", "saved", "F1"],
  ["a set menu", "sent", "F1"],
  ["a dish", "not saved", "F2"],
  ["a dish", "saved", "F2"],
  ["a dish", "sent", "F1"],
])("closes %s for nothing, set up as a full invoice and %s, as %s", async (what, stage, type) => {
  const box: { choice?: string } = stage === "not saved" ? {} : { choice: "F1" };
  let revision = 10;
  const { el, api } = await openCounter({
    menu: what === "a set menu",
    unsaved: stage === "not saved",
    sent: stage === "sent",
    order: stage === "not saved" ? {} : { ...acme, invoiceDelivery: { medium: "receipt" } },
    api: {
      setOrderInvoiceChoice: vi.fn(async (_: string, choice: { invoiceType: string }) => {
        box.choice = choice.invoiceType;
        return { revision: revision++ };
      }),
    },
  });
  if (stage === "not saved") holdOwnChoice(el, false);
  await ready(el);
  await expect.poll(() => words(el)).toEqual(type === "F1" ? INVOICE_PAIR : PAIR);
  press(el, "print");
  await expect.poll(() => closes(api).length).toBe(1);
  expect(box.choice ?? "F2").toBe(type);
  expect(closes(api)[0]![1]).toMatchObject({
    shownInvoice: type === "F1" ? { taxId: "B12345678" } : null,
  });
});

describe("a table's free order moved to a Counter that sends first, set up as a full invoice", () => {
  const openMoved = async (order = toPaper) => {
    const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 9 });
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 5 });
    const opened = await openCounter({
      moved: true,
      order,
      api: { setOrderInvoiceChoice, updateWorkingOrder },
    });
    await ready(opened.el);
    return { ...opened, setOrderInvoiceChoice, updateWorkingOrder };
  };

  it("closes as the full invoice, saving no other choice", async () => {
    const { el, api, setOrderInvoiceChoice } = await openMoved();
    press(el, "print");
    await expect.poll(() => closes(api).length).toBe(1);
    expect(setOrderInvoiceChoice).not.toHaveBeenCalled();
    expect(closes(api)[0]![1]).toMatchObject({
      revision: 4,
      shownInvoice: { taxId: "B12345678" },
    });
  });

  it("closes as the full invoice once a change not saved yet is saved", async () => {
    const { el, api, box, setOrderInvoiceChoice, updateWorkingOrder } = await openMoved();
    updateWorkingOrder.mockImplementation(async () => ({ revision: (box.revision = 5) }));
    const { store } = counter(el);
    store.addProduct({ ...store.lines[0]!.product, id: "tea", name: "Tea" }, "1");
    await expect.poll(() => words(el)).toEqual(["Send 1"]);
    store.removeLine(store.lines.length - 1);
    await ready(el);
    expect(store.dirty).toBe(true);
    expect(invoiceShown(el)).toEqual(WITH_RECEIPT);
    press(el, "print");
    await expect.poll(() => closes(api).length).toBe(1);
    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    expect(setOrderInvoiceChoice).not.toHaveBeenCalled();
    expect(closes(api)[0]![1]).toMatchObject({
      revision: 5,
      shownInvoice: { taxId: "B12345678" },
    });
  });
});

const cardWaiting = paymentOf({ method: "card", state: "pending", receivedAt: null });
const tipKept = paymentOf({
  applied: "9.00",
  tip: "1.00",
  refunds: [
    {
      id: "refund-1",
      state: "completed",
      appliedAmount: "9.00",
      tipAmount: "0.00",
      requestedAt: "2026-12-24T10:00:00Z",
      completedAt: "2026-12-24T10:00:00Z",
    } as never,
  ],
});

it.each([
  [true, true],
  [false, true],
  [true, false],
])("closes a Counter bill, empty %s, kept tip %s", async (empty, kept) => {
  const { el, api } = await openCounter({
    sent: true,
    balance: kept
      ? { tips: "1.00", payments: [tipKept] }
      : { payments: [{ ...tipKept, tip: "0.00" }] },
    ...(empty && {
      order: { lines: [] },
      api: {
        getTabLines: vi.fn(async () => ({ lines: [], revision: 4 })),
        closeZeroBill: vi.fn(async () => undefined),
      },
    }),
  });
  await ready(el);
  expect(words(el)).toEqual(empty ? ["Close bill"] : ["Print receipt", "Email receipt"]);
  const button = counter(el).shadowRoot!.querySelector("[data-view-payments]")!;
  const pane = button.closest(".basket-cell")!;
  expect(
    pane.getBoundingClientRect().right - button.getBoundingClientRect().right,
  ).toBeGreaterThanOrEqual(8);
  expect(
    button.getBoundingClientRect().top -
      pane.querySelector("till-basket")!.getBoundingClientRect().bottom,
  ).toBeGreaterThanOrEqual(8);
  press(el, empty ? "close" : "print");
  await expect.poll(() => closes(api).length).toBe(1);
  expect(vi.mocked(api.closeZeroBill).mock.calls[0]![1].emptyAfterPayment).toBe(empty || undefined);
});

it.each<[string, Setup["balance"]]>([
  ["is reopened", { status: "open", saleId: "sale-1" }],
  ["is printed", { saleId: "sale-1" }],
  ["is cancelled", { cancelled: true }],
  ["has a card waiting", { reserved: "9.00", payments: [cardWaiting] }],
  ["is overpaid", { outstanding: "-2.00", overpaid: "2.00" }],
  ["is being paid on another bill", { beingPaidOn: { billId: "order-8", billNumber: 2 } }],
])("offers no way to close an order that %s", async (_, balance) => {
  for (const sent of [true, false]) {
    const { el, api } = await openCounter({ sent, balance });
    await expect.poll(() => vi.mocked(api.getBillBalance).mock.calls.length).toBeGreaterThan(0);
    await flush(el);
    expect(words(el).filter((word) => word.startsWith("Close"))).toEqual([]);
    cleanupWidgets();
  }
});

it.each<[string, ReturnType<typeof paymentOf>[]]>([
  [
    "a refund",
    [
      paymentOf({
        applied: "9.00",
        refunds: [{ ...tipKept.refunds[0]!, state: "pending", completedAt: null }],
      }),
    ],
  ],
  [
    "a card for a tip alone",
    [
      paymentOf({ applied: "9.00" }),
      { ...cardWaiting, id: "pay-tip", applied: "0.00", tip: "1.00" },
    ],
  ],
])("offers no way to close an order its money covers with %s under way", async (_, payments) => {
  for (const sent of [true, false]) {
    const { el, api } = await openCounter({
      sent,
      price: "9.00",
      balance: { received: "9.00", payments },
      api: sent ? {} : { listWorkingOrders: vi.fn().mockResolvedValue([paidRow]) },
    });
    await expect.poll(() => vi.mocked(api.getBillBalance).mock.calls.length).toBeGreaterThan(0);
    await flush(el);
    expect(words(el).filter((word) => word.startsWith("Close"))).toEqual([]);
    cleanupWidgets();
  }
});

it("offers the ways to close again once a dish not sent is gone, and only then", async () => {
  const { el, api, box } = await openCounter({ sent: true });
  const sendCounterRound = vi.fn(async () => ({
    id: ID,
    status: "placed",
    revision: (box.revision = 5),
  }));
  Object.assign(api, { sendCounterRound });
  await ready(el);
  const { store } = counter(el);
  store.addProduct({ ...store.lines[0]!.product, id: "tea", name: "Tea" }, "1");
  await flush(el);
  expect(words(el).filter((word) => word.startsWith("Close"))).toEqual([]);
  store.removeLine(store.lines.length - 1);
  await flush(el);
  await ready(el);
  press(el, "print");
  await expect.poll(() => closes(api).length).toBe(1);
  expect(sendCounterRound).toHaveBeenCalledOnce();
  expect(closes(api)[0]).toEqual([ID, expect.objectContaining({ sent: true, revision: 5 })]);
});

it("draws the print button wider than the email one, as a table's foot does", async () => {
  for (const sent of [true, false]) {
    const { el } = await openCounter({ sent });
    await ready(el);
    const [print, email] = foot(el).map((button) => button.getBoundingClientRect().width);
    expect(print! / email!).toBeCloseTo(1.3, 1);
    cleanupWidgets();
  }
});

const wayWords = (el: TillApp) =>
  words(el).filter((word) => [...PAIR, ...INVOICE_PAIR, "Close bill"].includes(word));

it.each<[string, (screen: TillCounterScreen) => void]>([
  ["holds a payment", (screen) => (screen.payHeld = true)],
  ["has a payment to check", (screen) => (screen.paymentUnconfirmed = true)],
  ["has a card on the reader", (screen) => (screen.readerStop = {} as never)],
  [
    "waits for a payment's answer",
    (screen) => {
      const { app } = screen.paidBill as unknown as { app: TillApp["viewOptions"] };
      Object.assign(app, { paymentSent: () => true });
      screen.requestUpdate();
    },
  ],
])("offers no way to close an order that %s", async (_, set) => {
  const { el } = await openCounter({ sent: true });
  await ready(el);
  set(counter(el));
  await expect.poll(() => wayWords(el)).toEqual([]);
});

it("offers a Counter that sends first no way to close an order it has not sent", async () => {
  const { el } = await openCounter({
    sendsFirst: true,
    order: { serviceMode: "ticket_then_pay" },
  });
  expect(counter(el).orderFlow).toBe("ticket_then_pay");
  await expect.poll(() => foot(el).map((button) => button.dataset.foot)).toContain("send");
  expect(wayWords(el)).toEqual([]);
});

it("offers Close when a booking covers the Counter order in Pay", async () => {
  let paid = false;
  const waiting = {
    saleId: "s",
    invoiceNumber: "F/3",
    kind: "full" as const,
    payer: "Acme SL",
    bookingDate: "2026-12-14",
    partySize: 2,
    left: "9.00",
    atThisTable: false,
  };
  const balance = () =>
    balanceOf({
      workingOrderId: ID,
      revision: 4,
      total: "9.00",
      outstanding: paid ? "0.00" : "9.00",
      received: paid ? "9.00" : "0.00",
      bookingPaymentsWaiting: paid ? [] : [waiting],
      payments: paid
        ? [paymentOf({ method: "booking_advance", applied: "9.00", hasTicket: true })]
        : [],
    });
  const { el } = await openCounter({
    price: "9.00",
    api: {
      getBillBalance: vi.fn(async () => balance()),
      listWorkingOrders: vi.fn(async () => [
        paid ? paidRow : { ...paidRow, outstanding: "9.00", hasPayments: false },
      ]),
      takeOffBookingPayment: vi.fn(async () => {
        paid = true;
        return balance();
      }),
    },
  });
  pastEarlyPress();
  tender(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await expect.poll(() => inDialog(el, "[data-booking-payment]")).toBeTruthy();
  inDialog(el, "[data-booking-payment]")!.click();
  await expect.poll(() => dialog(el)).toBeNull();
  await ready(el);
  expect(words(el)).toEqual(PAIR);
});

const paidOrder = {
  price: "9.00",
  balance: { received: "9.00", payments: [paymentOf({ applied: "9.00" })] },
  api: { listWorkingOrders: vi.fn().mockResolvedValue([paidRow]) },
} satisfies Setup;

describe.each<[string, Setup]>([
  ["free", {}],
  ["paid", paidOrder],
])("a %s table's order moved to a Counter that sends first", (_, setup) => {
  it("closes once from its ways to close when every dish is sent", async () => {
    const { el, api } = await openCounter({ ...setup, moved: true });
    await ready(el);
    expect(counter(el).orderFlow).toBe("ticket_then_pay");
    expect(words(el)).toEqual(PAIR);
    press(el, "print");
    press(el, "print");
    await expect.poll(() => counter(el).store.id).not.toBe(ID);
    expect(closes(api)).toEqual([
      [ID, expect.objectContaining({ sent: false, revision: 4, method: "cash" })],
    ]);
    expectNewOrder(el);
  });

  it("draws Send, and no way to close, while it holds a dish not sent", async () => {
    const { el } = await openCounter({ ...setup, moved: true });
    await ready(el);
    const { store } = counter(el);
    const tea = { ...store.lines[0]!.product, id: "tea", name: "Tea", unitPrice: "0.00" };
    store.addProduct(tea, "1");
    await expect.poll(() => words(el)).toEqual(["Send 1"]);
    store.removeLine(store.lines.length - 1);
    await ready(el);
    expect(words(el)).toEqual(PAIR);
  });
});

const TEA = {
  workingOrderLineId: "tea-1",
  menuItemId: "offer-tea",
  quantity: "1.000",
  product: {
    id: "tea",
    menuItemId: "offer-tea",
    menuId: "cat-default",
    name: "Tea",
    pricingUnit: "each" as const,
    unitPrice: "4.00",
    category: null,
    allergens: null,
  },
};

/** A table's order moved to a Counter that sends first: a dish of 9.00, paid for, and a tea of 4.00.
 * Once staff change it by `route`, the box holds the dish and `changed`, open and exactly paid. */
async function openOwing(
  route: string,
  answer: object,
  changed: object[],
  { api: more, moved = true }: Pick<Setup, "api" | "moved"> = {},
) {
  const lunch = {
    ...TEA,
    workingOrderLineId: "dish-1",
    menuItemId: "offer-meal",
    product: { ...TEA.product, menuItemId: "offer-meal", name: "Lunch", unitPrice: "9.00" },
  };
  const order: Record<string, unknown> = { total: "13.00", lines: [lunch, TEA] };
  const balance = { ...paidOrder.balance, total: "13.00", outstanding: "4.00" };
  const at = moved ? "2026-12-24T10:00:00Z" : null;
  const held: { box?: { revision: number } } = {};
  const change = vi.fn(async () => {
    held.box!.revision = 5;
    Object.assign(order, { total: "9.00", lines: [lunch, ...changed] });
    Object.assign(balance, { total: "9.00", outstanding: "0.00" });
    return { revision: 5, ...answer };
  });
  const opened = await openCounter({
    ...paidOrder,
    moved,
    order,
    balance,
    api: {
      listWorkingOrders: vi.fn(async () => [
        { ...paidRow, total: order.total, outstanding: balance.outstanding },
      ]),
      getTabLines: vi.fn(async () => ({
        revision: held.box?.revision ?? 4,
        lines: (order.lines as (typeof TEA)[]).map(({ workingOrderLineId: id, product }, index) =>
          line({
            id,
            parentLineNo: null,
            sentAt: at,
            firedAt: at,
            lineNo: index + 1,
            name: product.name,
            unitPriceGross: product.unitPrice,
          }),
        ),
      })),
      [route]: change,
      ...more,
    },
  });
  held.box = opened.box;
  return { ...opened, change };
}

/** The order is still in the basket, exactly paid, with no window, and one press closes it. */
async function expectOneCloseLeft(el: TillApp, api: { closeZeroBill: unknown }, revision = 5) {
  await ready(el);
  expect(counter(el).store.id).toBe(ID);
  expect(words(el)).toEqual(PAIR);
  expect(documentWindow(el)).toBeUndefined();
  expect(closes(api)).toEqual([]);
  press(el, "print");
  await expect.poll(() => counter(el).store.id).not.toBe(ID);
  expect(closes(api)).toEqual([[ID, expect.objectContaining({ revision })]]);
  expectNewOrder(el);
}

const inBasket = (el: TillApp, selector: string) =>
  counter(el)
    .shadowRoot!.querySelector("till-basket")!
    .shadowRoot!.querySelector<HTMLElement>(selector)!;

it("offers the ways to close, and opens no window, once a cancel leaves nothing to pay", async () => {
  const consent = {
    billId: ID,
    billRevision: 4,
    revision: 4,
    context: {
      billStatus: "open",
      stage: "not_started",
      components: [
        {
          id: "ticket-1",
          lineId: TEA.workingOrderLineId,
          state: "queued",
          firedAt: "2026-12-24T10:00:00Z",
          requestedAt: null,
          stationId: "kitchen",
          quantity: "1.000",
          kitchenQuantity: "1.000",
          servedQuantity: "0.000",
          cancelledQuantity: "0.000",
        },
      ],
    },
  };
  const { el, api, change } = await openOwing("cancelItem", {}, [], {
    api: {
      getCancellation: vi.fn().mockResolvedValue(consent),
      listAdjustmentReasons: vi.fn().mockResolvedValue([]),
    },
  });
  await expect.poll(() => words(el)).toContain("Pay €4.00");
  expect(wayWords(el)).toEqual([]);
  inBasket(el, '[data-cancel-line="1"]').click();
  const sheet = () => el.shadowRoot!.querySelector("till-cancel-sheet:not([inert])");
  await expect.poll(sheet).not.toBeNull();
  emit(sheet()!, "cancel-item-choice", {
    lineId: TEA.workingOrderLineId,
    quantity: "1",
    outcome: "remove_charge",
    consent,
  });
  await expect.poll(() => change.mock.calls.length).toBe(1);
  await expectOneCloseLeft(el, api);
});

it("offers the ways to close, and opens no window, once a discount leaves nothing to pay", async () => {
  const free = { ...TEA, product: { ...TEA.product, unitPrice: "0.00" } };
  const { el, api, change } = await openOwing(
    "applyAdjustment",
    { adjustmentIds: ["a-1"], party: null },
    [free],
    {
      api: {
        listAdjustmentReasons: vi.fn().mockResolvedValue([
          {
            id: "r-complaint",
            name: "Complaint",
            kind: "comp",
            actions: ["comp", "discount_percent"],
            noteRequired: false,
            maxPercentBp: null,
            maxAmount: null,
          },
        ]),
        previewAdjustment: vi.fn().mockResolvedValue({
          reduction: "4.00",
          nominalValue: "4.00",
          billTotal: { before: "13.00", after: "9.00" },
          needsApproval: null,
          lines: [],
        }),
      },
    },
  );
  await expect.poll(() => words(el)).toContain("Pay €4.00");
  expect(wayWords(el)).toEqual([]);
  inBasket(el, "[data-discount-bill]").click();
  const inSheet = (selector: string) =>
    discountSheet(el)?.shadowRoot!.querySelector<HTMLElement>(selector) ?? null;
  await expect.poll(() => inSheet("[data-reason]")).not.toBeNull();
  inSheet("[data-reason]")!.click();
  await expect.poll(() => inSheet("[data-discount-confirm]")).not.toBeNull();
  await expect.poll(() => discountSheet(el)!.busy).toBe(false);
  pastEarlyPress();
  inSheet("[data-discount-confirm]")!.click();
  await expect.poll(() => change.mock.calls.length).toBe(1);
  await expectOneCloseLeft(el, api);
});

it("offers the ways to close, and opens no window, once a dish is taken off and saved", async () => {
  const { el, api, change } = await openOwing("updateWorkingOrder", {}, [], { moved: false });
  await expect.poll(() => words(el)).toEqual(["Pay €4.00"]);
  counter(el).store.removeLine(1);
  await expectOneCloseLeft(el, api);
  expect(change).toHaveBeenCalledOnce();
});

it("closes a sent order on a till without orders for someone who may take payments, and for nobody else", async () => {
  const open = (permissions: string[]) =>
    openCounter({ sent: true, takesOrders: false, permissions });
  const { el, api } = await open(["payment.take"]);
  await ready(el);
  press(el, "print");
  await expect.poll(() => closes(api).length).toBe(1);
  cleanupWidgets();

  const other = await open([]);
  await flush(other.el, 6);
  expect(counter(other.el).store.id).toBe(ID);
  expect(wayWords(other.el)).toEqual([]);
});

const viewPayments = (el: TillApp) =>
  counter(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-view-payments]");
const paidByCard = paymentOf({ id: "pay-1", method: "card", applied: "9.00" });

it.each([true, false])(
  "opens a paid sent order's payments, and their refund, beside its ways to close (takes orders: %s)",
  async (takesOrders) => {
    const refund = {
      id: "refund-1",
      paymentId: "pay-1",
      submissionId: "submission-1",
      appliedAmount: "9.00",
      tipAmount: "0.00",
      reason: "Charged twice",
      state: "completed" as const,
      createdAt: "2026-12-24T10:00:00Z",
      completedAt: "2026-12-24T10:00:00Z",
    };
    const refunded = balanceOf({
      workingOrderId: ID,
      revision: 5,
      status: "placed",
      total: "9.00",
      received: "0.00",
      outstanding: "9.00",
      payments: [{ ...paidByCard, left: "0.00", refunds: [refund] }],
    });
    const { el, api } = await openCounter({
      sent: true,
      takesOrders,
      order: takesOrders ? {} : { canAddRound: false },
      price: "9.00",
      balance: { received: "9.00", payments: [paidByCard] },
      permissions: ["payment.take", "sale.refund"],
    });
    Object.assign(api, {
      refundBillPayment: vi.fn(async () => {
        vi.mocked(api.getBillBalance).mockResolvedValue(refunded);
        return { refund, balance: refunded };
      }),
    });
    await ready(el);
    const totals = counter(el).shadowRoot!.querySelectorAll(".bill-order-totals");
    expect(totals).toHaveLength(1);
    expect(viewPayments(el)?.checkVisibility()).toBe(true);
    pastEarlyPress();
    viewPayments(el)!.click();
    const refundButton = () =>
      dialog(el)?.shadowRoot!.querySelector<HTMLElement>('[data-payment-refund="pay-1"]');
    const refundWindow = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
    await expect.poll(refundButton).toBeTruthy();
    expect(location.pathname).toMatch(/\/payment\/payments$/);
    history.back();
    await expect.poll(() => dialog(el)).toBeNull();
    await ready(el);
    viewPayments(el)!.click();
    await expect.poll(refundButton).toBeTruthy();
    refundButton()!.click();
    await expect.poll(refundWindow).toBeTruthy();
    emit(refundWindow()!, "bill-refund-continue", {
      appliedAmount: "9.00",
      tipAmount: "0.00",
      reason: "Charged twice",
    });
    await expect.poll(refundWindow).toBeNull();
    history.back();
    await expect.poll(() => dialog(el)).toBeNull();
    await expect.poll(() => words(el)[0]).toBe("Pay €9.00");
    expect(closes(api)).toEqual([]);
  },
);

it.each<[string, Setup["balance"], string]>([
  ["owes", { received: "4.00", outstanding: "5.00" }, "Pay €5.00"],
  ["is overpaid", { received: "11.00", outstanding: "-2.00", overpaid: "2.00" }, "Pay €0.00"],
])("keeps the payments of a sent order that %s inside Pay", async (_, balance, pay) => {
  const { el } = await openCounter({
    sent: true,
    price: "9.00",
    balance: { ...balance, payments: [paidByCard] },
  });
  await expect.poll(() => words(el)).toEqual([pay, "Send"]);
  expect(viewPayments(el)).toBeNull();
});

it.each<[string, Setup]>([
  ["a new free order", { unsaved: true }],
  ["a saved free order", {}],
])("offers Send alone on a Counter that sends first for %s", async (_, setup) => {
  for (const menu of [false, true]) {
    const { el } = await openCounter({
      ...setup,
      sendsFirst: true,
      order: { serviceMode: "ticket_then_pay" },
    });
    const { store } = counter(el);
    if (menu) {
      Object.assign(store.lines[0]!, { setMenuId: "daily" });
      counter(el).requestUpdate();
    }
    await expect.poll(() => words(el)).toEqual(["Send 1"]);
    expect(tender(el).shadowRoot!.querySelector(".pay, .pay-card, [data-counter-pay]")).toBeNull();
    store.addProduct(
      { ...store.lines[0]!.product, id: "tea", name: "Tea", unitPrice: "2.00" },
      "1",
    );
    await expect.poll(() => words(el)).toEqual(["Pay €2.00", "Send 2"]);
    cleanupWidgets();
  }
});

const reopened = {
  order: { invoiced: true },
  balance: { status: "open", saleId: "sale-1" },
} satisfies Setup;

it.each([true, false])(
  "closes a reopened set menu of 0.00 from Pay (sends first: %s)",
  async (sendsFirst) => {
    const { el, api } = await openCounter({
      ...reopened,
      sendsFirst,
      menu: true,
      order: { ...reopened.order, ...(sendsFirst && { serviceMode: "ticket_then_pay" }) },
    });
    await expect.poll(() => words(el)).toContain("Pay €0.00");
    pastEarlyPress();
    foot(el)
      .find((button) => button.dataset.foot === "pay")!
      .click();
    const confirm = () =>
      [...(dialog(el)?.shadowRoot!.querySelectorAll("wt-button") ?? [])].find(
        (button) => text(button) === "Confirm payment",
      );
    await expect.poll(() => confirm()?.disabled).toBe(false);
    pastEarlyPress();
    confirm()!.click();
    await expect.poll(() => closes(api).length).toBe(1);
    expect(closes(api)[0]).toEqual([ID, expect.objectContaining({ revision: 4 })]);
    await expect.poll(() => documentWindow(el)).toBeTruthy();
    expect(counter(el).store.id).not.toBe(ID);
  },
);

it("keeps Cash and Card on a reopened free dish at a Counter that sends first", async () => {
  const { el } = await openCounter({
    ...reopened,
    sendsFirst: true,
    order: { ...reopened.order, serviceMode: "ticket_then_pay" },
  });
  const pays = () => tender(el).shadowRoot!.querySelectorAll(".pay, .pay-card").length;
  await expect.poll(pays).toBe(2);
});

it.each<[string, Setup]>([
  ["paid", { price: "9.00", balance: { received: "9.00", payments: [paidByCard] } }],
  ["free", {}],
])("offers Send alone for a free dish added to a %s sent order", async (_, setup) => {
  const { el } = await openCounter({ ...setup, sent: true });
  await ready(el);
  const { store } = counter(el);
  const tea = { ...store.lines[0]!.product, id: "tea", name: "Tea" };
  store.addProduct({ ...tea, unitPrice: "0.00" }, "1");
  await expect.poll(() => words(el)).toEqual(["Send 1"]);
  expect(tender(el).shadowRoot!.querySelector(".pay, .pay-card")).toBeNull();
  store.addProduct({ ...tea, id: "cake", name: "Cake", unitPrice: "2.00" }, "1");
  await expect.poll(() => words(el)).toEqual(["Pay €2.00", "Send 2"]);
});

it.each<[string, Setup]>([
  ["sent", { sent: true }],
  [
    "not sent, at a Counter that sends first",
    {
      sendsFirst: true,
      order: { serviceMode: "ticket_then_pay" },
      api: { listWorkingOrders: vi.fn().mockResolvedValue([paidRow]) },
    },
  ],
])("keeps View payments beside Send alone on a paid order %s", async (_, setup) => {
  const { el } = await openCounter({
    ...setup,
    price: "9.00",
    balance: { received: "9.00", payments: [paidByCard] },
  });
  await expect.poll(() => viewPayments(el)).not.toBeNull();
  const { store } = counter(el);
  store.addProduct({ ...store.lines[0]!.product, id: "tea", name: "Tea", unitPrice: "0.00" }, "1");
  await expect.poll(() => words(el)).toEqual([setup.sent ? "Send 1" : "Send 2"]);
  expect(viewPayments(el)?.checkVisibility()).toBe(true);
  expect(counter(el).shadowRoot!.querySelectorAll(".bill-order-totals")).toHaveLength(1);
  pastEarlyPress();
  viewPayments(el)!.click();
  await expect.poll(() => dialog(el)).not.toBeNull();
  expect(location.pathname).toMatch(/\/payment\/payments$/);
});

it.each([
  [true, "print"],
  [false, "print"],
  [true, "email"],
  [false, "email"],
])(
  "opens the document an order's save issued, and closes nothing (sent: %s, by %s)",
  async (sent, way) => {
    const { el, api, box } = await openCounter({
      sent,
      price: "9.00",
      balance: { received: "9.00", payments: [paidByCard] },
      api: sent ? {} : { listWorkingOrders: vi.fn().mockResolvedValue([paidRow]) },
    });
    const save = vi.fn(async () => {
      box.revision = 5;
      return { id: ID, status: "settled", revision: 5, invoice: invoiceOf("9.00") };
    });
    Object.assign(api, { sendCounterRound: save, updateWorkingOrder: save });
    await ready(el);
    const { store } = counter(el);
    store.addProduct({ ...store.lines[0]!.product, id: "tea", name: "Tea" }, "1");
    store.removeLine(store.lines.length - 1);
    await flush(el);
    await ready(el);
    press(el, way);
    await expect.poll(() => documentWindow(el)).toBeTruthy();
    await flush(el);
    expect(save).toHaveBeenCalledOnce();
    expect(closes(api)).toEqual([]);
    expect(emailWindow(el)).toBeNull();
  },
);

const invoiceLine = (el: TillApp) =>
  tender(el).shadowRoot!.querySelector<HTMLElementTagNameMap["till-pay-invoice-line"]>(
    "[data-counter-order-foot] till-pay-invoice-line",
  );
/** The full invoice's name and the choices drawn with it; null when the foot shows none. */
const invoiceShown = (el: TillApp) => {
  const root = invoiceLine(el)?.shadowRoot;
  return root
    ? [root.querySelector("[data-pay-invoice-text]"), ...root.querySelectorAll("wt-button")].map(
        text,
      )
    : null;
};
const ACME = "Full invoice · Acme SL";
const WITH_RECEIPT = [ACME, "Change", "Receipt instead"];
const choose = (el: TillApp, choice: "change-invoice" | "receipt-instead") =>
  invoiceLine(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-${choice}]`)!.click();
const greyed = (el: TillApp) =>
  [...invoiceLine(el)!.shadowRoot!.querySelectorAll("wt-button")].map((each) => each.unavailable);
const detailsScreen = (el: TillApp) => el.shadowRoot!.querySelector("till-invoice-details-screen");
/** The full invoice this till holds for the order itself; `saved` once the box has it. */
const holdOwnChoice = (el: TillApp, saved = true) => {
  Object.assign(el, {
    invoiceChoice: {
      orderId: counter(el).store.id,
      invoice: {
        invoiceType: "F1",
        recipient: acme.recipient,
        delivery: { medium: "receipt" },
      },
      ...(saved && { saved: true }),
    },
  });
  el.requestUpdate();
};
const toPaper = { ...acme, invoiceDelivery: { medium: "receipt" as const } };
const advance = (amount: string) => ({
  balance: {
    received: amount,
    payments: [{ ...paymentOf({ applied: amount }), hasTicket: true as const }],
  },
});
const lostAnswer = new TypeError("Failed to fetch");
const outOfDate = { code: "working_order.out_of_date", status: 409 };

it.each<[string, Setup, string[] | null]>([
  ["a sent free order", { sent: true }, WITH_RECEIPT],
  ["a sent free set menu", { sent: true, menu: true }, WITH_RECEIPT],
  ["a saved free set menu", { menu: true }, WITH_RECEIPT],
  [
    "a sent order an advance covers, at the most a receipt may be",
    { sent: true, price: "3000.00", limit: "3000.00", ...advance("3000.00") },
    WITH_RECEIPT,
  ],
  [
    "a sent order an advance covers, too large for a receipt",
    { sent: true, price: "4000.00", limit: "3000.00", ...advance("4000.00") },
    [ACME, "Change"],
  ],
  [
    "an order not sent that ordinary money covers",
    {
      price: "9.00",
      balance: { received: "9.00", payments: [paymentOf({ applied: "9.00" })] },
      api: { listWorkingOrders: vi.fn().mockResolvedValue([paidRow]) },
    },
    [ACME, "Change"],
  ],
  ["free dishes not sent, which close with a receipt", {}, null],
  ["a table's free order moved here, every dish sent", { moved: true }, WITH_RECEIPT],
  ["a sent order on a till that may not take orders", { sent: true, takesOrders: false }, [ACME]],
  ["a sent order saved for email", { sent: true, order: acme }, WITH_RECEIPT],
  [
    "one saved for email that can no longer go, on a till that may not take orders",
    { sent: true, order: acme, takesOrders: false, email: false },
    [ACME],
  ],
])("shows the full invoice above the closing buttons of %s", async (_, setup, expected) => {
  const { el } = await openCounter({ order: toPaper, ...setup });
  await ready(el);
  expect(invoiceShown(el)).toEqual(expected);
  if (expected === null) return;
  const { bottom } = invoiceLine(el)!.getBoundingClientRect();
  expect(bottom).toBeLessThanOrEqual(foot(el)[0]!.getBoundingClientRect().top);
});

it("shows no invoice line on an order set up as a receipt, or on a reopened one", async () => {
  const { el } = await openCounter({ sent: true });
  await ready(el);
  expect(invoiceShown(el)).toBeNull();
  cleanupWidgets();
  const again = await openCounter({
    menu: true,
    order: { ...toPaper, invoiced: true },
    balance: { status: "open", saleId: "sale-1" },
  });
  await expect.poll(() => words(again.el)).toContain("Pay €0.00");
  expect(invoiceShown(again.el)).toBeNull();
});

it.each<[string, Setup]>([
  ["sent", { sent: true }],
  ["a saved set menu", { menu: true }],
  ["a table's order moved here, every dish sent", { moved: true }],
])(
  "saves a receipt instead before the order can close, then closes it as one (%s)",
  async (_, setup) => {
    const answer = deferred<{ revision: number }>();
    const setOrderInvoiceChoice = vi.fn(() => answer.promise);
    const { el, api } = await openCounter({
      ...setup,
      order: toPaper,
      api: { setOrderInvoiceChoice },
    });
    await ready(el);
    choose(el, "receipt-instead");
    await expect.poll(() => foot(el).map(({ disabled }) => disabled)).toEqual([true, true]);
    await expect.poll(() => greyed(el)).toEqual([true, true]);
    expect(counter(el).store.editsLocked).toBe(true);
    press(el, "print");
    choose(el, "receipt-instead");
    choose(el, "change-invoice");
    await flush(el, 6);
    expect(closes(api)).toEqual([]);
    expect(detailsScreen(el)).toBeNull();
    answer.resolve({ revision: 9 });
    await expect.poll(() => invoiceShown(el)).toBeNull();
    await ready(el);
    expect(words(el)).toEqual(PAIR);
    await expect.poll(() => counter(el).shadowRoot!.activeElement?.id).toBe("counter-title");
    press(el, "print");
    await expect.poll(() => closes(api).length).toBe(1);
    expect(
      (setOrderInvoiceChoice.mock.calls as unknown[][]).map((call) => call.slice(0, 2)),
    ).toEqual([[ID, { revision: 4, invoiceType: "F2", recipient: null, expectedEdit: null }]]);
    expect(closes(api)[0]![1]).toMatchObject({ revision: 9, shownInvoice: null });
  },
);

it("waits for Receipt instead no longer than the till's limit for a request", async () => {
  for (const sent of [true, false]) {
    const setOrderInvoiceChoice = vi.fn(
      (_id: string, _choice: object, options?: { signal?: AbortSignal }) =>
        new Promise<never>((_, reject) =>
          options?.signal?.addEventListener("abort", () => reject(options.signal!.reason)),
        ),
    );
    const { el } = await openCounter({
      sent,
      menu: !sent,
      order: toPaper,
      api: { setOrderInvoiceChoice },
    });
    await ready(el);
    const timers = vi.spyOn(globalThis, "setTimeout");
    choose(el, "receipt-instead");
    await expect.poll(() => setOrderInvoiceChoice.mock.calls.length).toBe(1);
    const limit = timers.mock.calls.find(([, ms]) => ms === TABLE_REQUEST_LIMIT_MS)?.[0];
    timers.mockRestore();
    expect(limit).toBeTypeOf("function");
    (limit as () => void)();
    await expect.poll(() => text(appRefusal(el))).toBe("The box did not answer.");
    await ready(el);
    expect(invoiceShown(el)).toEqual(WITH_RECEIPT);
    cleanupWidgets();
  }
});

it("lets a set menu's invoice go with nothing to save while the box has neither", async () => {
  const setOrderInvoiceChoice = vi.fn();
  const { el, api } = await openCounter({
    unsaved: true,
    menu: true,
    api: { setOrderInvoiceChoice },
  });
  holdOwnChoice(el, false);
  await expect.poll(() => invoiceShown(el)).toEqual(WITH_RECEIPT);
  await ready(el);
  choose(el, "receipt-instead");
  await expect.poll(() => invoiceShown(el)).toBeNull();
  await ready(el);
  press(el, "print");
  await expect.poll(() => closes(api).length).toBe(1);
  expect(setOrderInvoiceChoice).not.toHaveBeenCalled();
  expect(closes(api)[0]![1]).toMatchObject({ shownInvoice: null });
});

const locked = { code: "invoice.choice_locked", status: 409 };

it.each<[string, unknown, string]>([
  [
    "refuses",
    locked,
    "This bill's invoice type can no longer change: its receipt has been issued, or it is set to a full invoice and has already taken a payment.",
  ],
  ["does not answer", lostAnswer, "The box did not answer."],
])(
  "keeps the invoice, and every dish, when the box %s Receipt instead",
  async (_, cause, sentence) => {
    for (const sent of [true, false]) {
      const { el, api } = await openCounter({
        sent,
        menu: !sent,
        order: toPaper,
        api: { setOrderInvoiceChoice: vi.fn().mockRejectedValue(cause) },
      });
      await ready(el);
      const { store } = counter(el);
      if (!sent) store.addProduct({ ...store.lines[0]!.product, id: "tea", name: "Tea" }, "1");
      const dishes = store.lines.length;
      await ready(el);
      choose(el, "receipt-instead");
      await expect.poll(() => text(appRefusal(el))).toBe(sentence);
      await ready(el);
      expect(invoiceShown(el)).toEqual(WITH_RECEIPT);
      expect(greyed(el)).toEqual([false, false]);
      expect(store.lines).toHaveLength(dishes);
      expect(closes(api)).toEqual([]);
      cleanupWidgets();
    }
  },
);

it.each<[string, Setup, boolean | undefined]>([
  ["sent", { sent: true }, undefined],
  ["sent, with this till's own saved invoice", { sent: true }, true],
  ["sent, with a customer this till has not saved", { sent: true }, false],
  ["a saved set menu, with this till's own saved invoice", { menu: true }, true],
])("shows a receipt that landed without an answer (%s)", async (_, setup, own) => {
  const order: Record<string, unknown> = { ...toPaper };
  const { el, api, box } = await openCounter({ ...setup, order });
  Object.assign(api, {
    setOrderInvoiceChoice: vi.fn(async () => {
      box.revision = 5;
      Object.assign(order, { invoiceType: "F2", recipient: null, invoiceDelivery: undefined });
      throw lostAnswer;
    }),
  });
  if (own !== undefined) holdOwnChoice(el, own);
  await ready(el);
  choose(el, "receipt-instead");
  await expect.poll(() => text(appRefusal(el))).toBe("The box did not answer.");
  await expect.poll(() => invoiceShown(el)).toBeNull();
  await ready(el);
  press(el, "print");
  await expect.poll(() => closes(api).length).toBe(1);
  expect(closes(api)[0]![1]).toMatchObject({ revision: 5, shownInvoice: null });
});

/** Holds back the `nth` read of the order from now, until its answer is given. */
const holdRead = (api: Awaited<ReturnType<typeof openCounter>>["api"], nth: number) => {
  const answer = deferred<void>();
  const read = vi.mocked(api.retrieveWorkingOrder);
  const asBefore = read.getMockImplementation()!;
  let reads = 0;
  read.mockImplementation(async (id, ...options) => {
    if (id === ID && ++reads === nth) await answer.promise;
    return asBefore(id, ...options);
  });
  return { ...answer, asked: () => expect.poll(() => reads).toBe(nth) };
};
const openAnother = async (el: TillApp) => {
  emit(counter(el), "retrieve-order", { id: "order-8" });
  await expect.poll(() => counter(el).store.id).toBe("order-8");
  holdOwnChoice(el);
  await ready(el);
};
const expectUntouched = async (el: TillApp) => {
  await flush(el, 12);
  expect(counter(el).store.id).toBe("order-8");
  expect(text(appRefusal(el)) || "").toBe("");
  expect(invoiceShown(el)?.[0]).toBe(ACME);
  expect(counter(el).shadowRoot!.activeElement?.id).not.toBe("counter-title");
};

it("reads an order again whose Receipt instead came too late, unless staff left it", async () => {
  for (const leaves of [false, true]) {
    const { el, api, box } = await openCounter({
      menu: true,
      order: toPaper,
      api: { setOrderInvoiceChoice: vi.fn().mockRejectedValue(outOfDate) },
    });
    await ready(el);
    box.revision = 5;
    const second = holdRead(api, 2);
    choose(el, "receipt-instead");
    await second.asked();
    if (leaves) await openAnother(el);
    second.resolve();
    if (leaves) await expectUntouched(el);
    else {
      await expect.poll(() => counter(el).store.revision).toBe(5);
      await ready(el);
      expect(text(appRefusal(el))).toBe("Someone else changed this order.");
      expect(invoiceShown(el)).toEqual(WITH_RECEIPT);
    }
    cleanupWidgets();
  }
});

const closeRefused = (): Setup => ({
  menu: true,
  api: { closeZeroBill: vi.fn().mockRejectedValue(outOfDate) },
});

it("leaves the invoice of the order now open alone when an earlier one is read late", async () => {
  const { el, api } = await openCounter(closeRefused());
  await ready(el);
  const read = holdRead(api, 1);
  press(el, "print");
  await read.asked();
  await openAnother(el);
  read.resolve();
  await expectUntouched(el);
});

it("keeps this till's own invoice when a refused order cannot be read again", async () => {
  const { el, api } = await openCounter(closeRefused());
  holdOwnChoice(el);
  await ready(el);
  vi.mocked(api.retrieveWorkingOrder).mockRejectedValue(lostAnswer);
  press(el, "print");
  await expect.poll(() => vi.mocked(api.retrieveWorkingOrder).mock.calls.length).toBe(2);
  await ready(el);
  expect(invoiceShown(el)).toEqual(WITH_RECEIPT);
});

it.each<[string, Setup]>([
  ["sent", { sent: true }],
  ["a saved set menu", { menu: true }],
])(
  "closes with a receipt once another till turned this till's own invoice into one (%s)",
  async (_, setup) => {
    const order: Record<string, unknown> = { ...toPaper };
    const { el, api, box } = await openCounter({ ...setup, order });
    holdOwnChoice(el);
    await ready(el);
    box.revision = 5;
    Object.assign(order, { invoiceType: "F2", recipient: null, invoiceDelivery: undefined });
    const refuseStale = (sent: { revision: number; shownInvoice?: unknown }) => {
      if (sent.revision !== 5) throw outOfDate;
      if (sent.shownInvoice) throw { code: "invoice.choice_changed", status: 409 };
    };
    const answer = invoiceOf("0.00");
    Object.assign(api, {
      setOrderInvoiceChoice: vi.fn(async (_id: string, choice: { revision: number }) => {
        refuseStale(choice);
        return { revision: 6 };
      }),
      closeZeroBill: vi.fn(async (_id: string, bill: { revision: number }) => {
        refuseStale(bill);
        return answer;
      }),
    });
    press(el, "print");
    await expect.poll(() => text(appRefusal(el))).toBe("Someone else changed this order.");
    await ready(el);
    expect(invoiceShown(el)).toBeNull();
    press(el, "print");
    await expect.poll(() => counter(el).store.lineCount).toBe(0);
    expect(closes(api).at(-1)![1]).toMatchObject({ revision: 5, shownInvoice: null });
  },
);

it.each<[string, Setup]>([
  ["sent", { sent: true }],
  ["a saved set menu", { menu: true }],
])("keeps an address another till corrected (%s)", async (_, setup) => {
  const order: Record<string, unknown> = { ...toPaper };
  const { el, api, box } = await openCounter({ ...setup, order });
  const setOrderInvoiceChoice = vi.fn(
    async (_id: string, choice: { revision: number; recipient: { address: string } }) => {
      if (choice.revision !== box.revision) throw outOfDate;
      return { revision: ++box.revision };
    },
  );
  Object.assign(api, { setOrderInvoiceChoice });
  holdOwnChoice(el);
  await ready(el);
  const emailIt = async (address: string) => {
    press(el, "email");
    await expect.poll(() => emailWindow(el)).not.toBeNull();
    void emailWindow(el)!.send!(address);
  };
  vi.mocked(api.closeZeroBill).mockRejectedValueOnce({ code: "sale.closed_elsewhere" });
  await emailIt("first@example.com");
  await expect.poll(() => closes(api).length).toBe(1);
  await expect.poll(() => emailWindow(el)?.refusal).toBeTruthy();
  const before = setOrderInvoiceChoice.mock.calls.length;
  box.revision = 8;
  Object.assign(order, { recipient: { ...acme.recipient, address: "Calle 2" } });
  void emailWindow(el)!.send!(ANA);
  await expect.poll(() => counter(el).store.revision).toBe(8);
  await expect.poll(() => emailWindow(el)?.busy).toBe(false);
  void emailWindow(el)!.send!(ANA);
  await expect.poll(() => closes(api).length).toBe(2);
  const accepted = setOrderInvoiceChoice.mock.calls
    .slice(before)
    .map(([, choice]) => choice)
    .filter(({ revision }) => revision >= 8);
  expect(accepted.map(({ recipient }) => recipient.address)).toEqual(["Calle 2"]);
});

it("uses an address another till corrected once this till's own customer is saved and the close refused", async () => {
  const order: Record<string, unknown> = { ...toPaper };
  const savedAddresses: string[] = [];
  const setOrderInvoiceChoice = vi.fn(
    async (_id: string, { recipient }: { recipient: { address: string } }) => {
      savedAddresses.push(recipient.address);
      return { revision: ++box.revision };
    },
  );
  const { el, api, box } = await openCounter({
    sent: true,
    order,
    api: { setOrderInvoiceChoice },
  });
  holdOwnChoice(el, false);
  vi.mocked(api.closeZeroBill).mockImplementationOnce(async () => {
    box.revision = 8;
    Object.assign(order, { recipient: { ...acme.recipient, address: "Calle 2" } });
    throw outOfDate;
  });
  await ready(el);
  press(el, "email");
  await expect.poll(() => emailWindow(el)).not.toBeNull();
  void emailWindow(el)!.send!(ANA);
  await expect.poll(() => counter(el).store.revision).toBe(8);
  await expect.poll(() => emailWindow(el)?.busy).toBe(false);
  expect(savedAddresses.splice(0)).toEqual(["Calle 1", "Calle 1"]);
  void emailWindow(el)!.send!(ANA);
  await expect.poll(() => closes(api).length).toBe(2);
  expect(savedAddresses).toEqual(["Calle 2"]);
});

it("keeps a corrected address when the order changed elsewhere before this till saved its dishes", async () => {
  const order: Record<string, unknown> = { ...toPaper };
  const setOrderInvoiceChoice = vi.fn(async () => ({ revision: ++box.revision }));
  const { el, api, box } = await openCounter({
    menu: true,
    order,
    api: { setOrderInvoiceChoice, updateWorkingOrder: vi.fn().mockRejectedValue(outOfDate) },
  });
  holdOwnChoice(el);
  const { store } = counter(el);
  store.addProduct({ ...store.lines[0]!.product, id: "tea", name: "Tea" }, "1");
  await ready(el);
  box.revision = 8;
  Object.assign(order, { recipient: { ...acme.recipient, address: "Calle 2" } });
  press(el, "email");
  await expect.poll(() => store.revision).toBe(8);
  await ready(el);
  press(el, "email");
  await expect.poll(() => emailWindow(el)).not.toBeNull();
  void emailWindow(el)!.send!(ANA);
  await expect.poll(() => closes(api).length).toBe(1);
  expect(setOrderInvoiceChoice.mock.calls).toEqual([
    [
      ID,
      expect.objectContaining({ recipient: { ...acme.recipient, address: "Calle 2" } }),
      expect.anything(),
    ],
  ]);
});

it.each<[string, Setup]>([
  ["sent", { sent: true }],
  ["a saved set menu", { menu: true }],
])(
  "saves a changed customer before it closes, also after another till changed the order (%s)",
  async (_, setup) => {
    const setOrderInvoiceChoice = vi.fn(async (_id: string, choice: { revision: number }) => {
      if (choice.revision !== box.revision) throw outOfDate;
      return { revision: ++box.revision };
    });
    const { el, api, box } = await openCounter({
      ...setup,
      order: toPaper,
      api: { setOrderInvoiceChoice },
    });
    await ready(el);
    choose(el, "change-invoice");
    await expect.poll(() => detailsScreen(el)).not.toBeNull();
    const beta = { ...acme.recipient, legalName: "Beta SL", taxId: "B87654321" };
    emit(detailsScreen(el)!, "invoice-recipient-confirm", { invoiceType: "F1", recipient: beta });
    await expect.poll(() => invoiceShown(el)?.[0]).toBe("Full invoice · Beta SL");
    expect(setOrderInvoiceChoice).not.toHaveBeenCalled();
    box.revision = 7;
    await ready(el);
    press(el, "print");
    await expect.poll(() => text(appRefusal(el))).toBe("Someone else changed this order.");
    await ready(el);
    expect(invoiceShown(el)?.[0]).toBe("Full invoice · Beta SL");
    expect(closes(api)).toEqual([]);
    press(el, "print");
    await expect.poll(() => closes(api).length).toBe(1);
    expect(setOrderInvoiceChoice.mock.calls.at(-1)![1]).toMatchObject({
      revision: 7,
      recipient: beta,
    });
    expect(closes(api)[0]![1]).toMatchObject({
      revision: 8,
      shownInvoice: { taxId: "B87654321" },
    });
  },
);

it("gives focus back to Change when staff leave the customer's page", async () => {
  const { el } = await openCounter({ sent: true, order: toPaper });
  await ready(el);
  choose(el, "change-invoice");
  await expect.poll(() => detailsScreen(el)).not.toBeNull();
  await pageEntry(/\/window\/1$/);
  history.back();
  await expect.poll(() => detailsScreen(el)).toBeNull();
  await expect
    .poll(() => invoiceLine(el)?.shadowRoot!.activeElement?.hasAttribute("data-change-invoice"))
    .toBe(true);
});

it("ignores Change and Receipt instead from the first moment of a close", async () => {
  const asked = deferred<{ deadEnds: []; needsPreparation: false; numbered: false }>();
  const saved = deferred<{ id: string; orderNumber: number; revision: number }>();
  const setOrderInvoiceChoice = vi.fn(async () => ({ revision: 2 }));
  const { el, api, box, id } = await openCounter({
    unsaved: true,
    menu: true,
    api: {
      askSaleDeadEnds: vi.fn(() => asked.promise),
      parkOrder: vi.fn(() => saved.promise),
      setOrderInvoiceChoice,
    },
  });
  holdOwnChoice(el, false);
  await ready(el);
  await expect.poll(() => invoiceShown(el)).toEqual(WITH_RECEIPT);
  expect(greyed(el)).toEqual([false, false]);
  const tryBoth = async () => {
    await expect.poll(() => greyed(el)).toEqual([true, true]);
    choose(el, "change-invoice");
    choose(el, "receipt-instead");
    await flush(el, 6);
    expect(detailsScreen(el)).toBeNull();
    expect(invoiceShown(el)).toEqual(WITH_RECEIPT);
  };
  press(el, "print");
  await expect.poll(() => vi.mocked(api.askSaleDeadEnds).mock.calls.length).toBe(1);
  await tryBoth();
  asked.resolve({ deadEnds: [], needsPreparation: false, numbered: false });
  await expect.poll(() => vi.mocked(api.parkOrder).mock.calls.length).toBe(1);
  await tryBoth();
  box.revision = 1;
  saved.resolve({ id, orderNumber: 7, revision: 1 });
  await expect.poll(() => closes(api).length).toBe(1);
  expect(closes(api)[0]![1]).toMatchObject({ shownInvoice: { taxId: "B12345678" } });
});

it.each([
  ["email", acme, ["Email invoice"]],
  ["paper", toPaper, ["Print invoice"]],
])(
  "offers a till that may not take orders only the way a full invoice is saved for (%s)",
  async (_, order, expected) => {
    const { el } = await openCounter({ sent: true, takesOrders: false, order });
    await ready(el);
    expect(words(el)).toEqual(expected);
  },
);

it("closes to the saved address, asking for none, on a till that may not take orders", async () => {
  const answer = deferred<ReturnType<typeof invoiceOf>>();
  const setOrderInvoiceChoice = vi.fn();
  const { el, api } = await openCounter({
    sent: true,
    takesOrders: false,
    order: acme,
    api: { setOrderInvoiceChoice, closeZeroBill: vi.fn(() => answer.promise) },
  });
  await ready(el);
  expect(invoiceShown(el)).toEqual([
    expect.stringMatching(/^Full invoice · Acme SL\s*Emailed to ana@example.com$/),
  ]);
  press(el, "email");
  await flush(el, 6);
  expect(emailWindow(el)).toBeNull();
  await expect.poll(() => closes(api).length).toBe(1);
  await expect.poll(() => foot(el).map(({ disabled }) => disabled)).toEqual([true]);
  answer.resolve({ ...invoiceOf("0.00"), invoiceType: "F1" });
  await expect.poll(() => counter(el).store.lineCount).toBe(0);
  expect(setOrderInvoiceChoice).not.toHaveBeenCalled();
  expect(closes(api)).toHaveLength(1);
});

it("says a refused close on the order of a till that may not take orders", async () => {
  const { el } = await openCounter({
    sent: true,
    takesOrders: false,
    order: acme,
    api: { closeZeroBill: vi.fn().mockRejectedValue(outOfDate) },
  });
  await ready(el);
  press(el, "email");
  await expect.poll(() => text(appRefusal(el))).toBe("Someone else changed this order.");
  expect(emailWindow(el)).toBeNull();
  await ready(el);
  expect(words(el)).toEqual(["Email invoice"]);
});

it("asks for the address in a window that says it emails the full invoice", async () => {
  const { el } = await openCounter({ sent: true, order: toPaper });
  await ready(el);
  expect(words(el)).toEqual(INVOICE_PAIR);
  press(el, "email");
  await expect.poll(() => emailWindow(el)?.labels.send).toBe("Email invoice");
});

it.each<[string, Setup, string]>([
  ["every dish sent", { dishSent: true }, "Print receipt"],
  ["no dish sent", { dishSent: false }, "Print receipt"],
  ["a full invoice", { menu: true, order: toPaper }, "Print invoice"],
])("repeats its button in the window that asks for a name (%s)", async (_, setup, word) => {
  const { el } = await openCounter({
    ...setup,
    api: {
      askSaleDeadEnds: vi
        .fn()
        .mockResolvedValue({ deadEnds: [], needsPreparation: true, numbered: false }),
    },
  });
  await ready(el);
  await expect.poll(() => words(el)[0]).toBe(word);
  press(el, "print");
  await expect
    .poll(() => el.shadowRoot!.querySelector("till-late-send-dialog")?.check)
    .toMatchObject({ heading: word, action: word });
});

describe("a changed half-price order says no sum until the box gives it", () => {
  type Sent = { lines: { menuItemId?: string }[] };
  type Paid = { paid?: number; full?: boolean };
  const meal = (id: string): TillProduct => ({
    id,
    menuItemId: id,
    menuId: "cat-default",
    name: id,
    pricingUnit: "each",
    unitPrice: id === "water" ? "0.00" : "30.00",
    category: null,
    allergens: null,
  });

  /** Order 7 holding `dishes`, €30.00 each and water free, at half price unless `full`, with `paid`
   * received; the box sums again what a save holds. */
  async function halfPrice(
    dishes = ["soup"],
    { order: over = {}, paid = 0, full = false, ...setup }: Setup & Paid = {},
  ) {
    const order: Record<string, unknown> = { ...over, revision: 3 };
    const [balance, listed]: [Record<string, unknown>, { lines: TabLine[] }] = [{}, { lines: [] }];
    const hold = (ids: (string | undefined)[]) => {
      const sum = ids.filter((id) => id !== "water").length * (full ? 30 : 15);
      const [total, outstanding] = [sum.toFixed(2), (sum - paid).toFixed(2)];
      const revision = Number(order.revision) + 1;
      const half = { ...heldMenu, target: { kind: "bill" }, holds: "yes", takes: total };
      const lines = ids.map((id) => ({
        workingOrderLineId: id,
        menuItemId: id,
        quantity: "1.000",
        product: meal(id!),
      }));
      Object.assign(order, { total, revision, discounts: full ? [] : [half], lines });
      Object.assign(balance, { total, outstanding, revision });
      balance.overpaid = Math.max(0, paid - sum).toFixed(2);
      const sentAt = setup.sent ? "2026-12-26T10:00:00Z" : null;
      listed.lines = ids.map((id, at) =>
        line({ id, lineNo: at + 1, name: id, unitPriceGross: "30.00", sentAt, firedAt: sentAt }),
      );
      return { id: ID, status: "placed", revision };
    };
    hold(dishes);
    if (paid) {
      balance.received = paid.toFixed(2);
      balance.payments = [paymentOf({ applied: paid.toFixed(2) })];
    }
    const { el, api } = await openCounter({
      ...setup,
      order,
      balance,
      api: {
        listWorkingOrders: vi.fn(async () =>
          paid && !setup.sent ? [{ ...paidRow, ...balance }] : [],
        ),
        getTabLines: vi.fn(async () => ({ revision: order.revision, ...listed })),
        switchDining: vi.fn(async () => hold(listed.lines.map(({ id }) => id))),
        updateWorkingOrder: vi.fn(async (_: string, { lines }: Sent) =>
          hold(lines.map(({ menuItemId }) => menuItemId)),
        ),
        sendCounterRound: vi.fn(async (_: string, { lines }: Sent) =>
          hold([...dishes, ...lines.map(({ menuItemId }) => menuItemId)]),
        ),
      },
    });
    const pay = () => foot(el).find(({ dataset }) => dataset.foot === "pay");
    return {
      el,
      api,
      store: counter(el).store,
      add: async () => {
        counter(el).store.addProduct(meal("steak"), "1");
        await flush(el, 6);
      },
      /** What Pay says, if drawn: its word alone while its sum is held back. */
      pay: () => pay() && text(pay()!.querySelector("[data-held-label] > span") ?? pay()!),
      /** Presses Pay, which saves the order, and closes the window once it shows `owed`. */
      payAndLeave: async (owed: string) => {
        pastEarlyPress();
        pay()!.click();
        await expect.poll(() => dialog(el)?.balance?.outstanding).toBe(owed);
        await closeBillPay(el);
      },
      buttons: () => foot(el).map(({ dataset }) => dataset.foot),
      heading: () => counterTicketMenu(counter(el)).getAttribute("sheet-heading"),
      discount: () =>
        text(
          counter(el)
            .shadowRoot!.querySelector("till-basket")!
            .shadowRoot!.querySelector("till-bill-discount-row")!
            .shadowRoot!.querySelector(".amount"),
        ),
    };
  }

  it("with a dish added, on Pay, the Discount row and the ⋮ menu's heading", async () => {
    const { add, pay, payAndLeave, heading, discount } = await halfPrice();
    const said = () => [pay(), discount(), heading()];
    expect(said()).toEqual(["Pay €15.00", "−\u2060€15.00", "No. 7 · €15.00"]);
    await add();
    expect(said()).toEqual(["Pay", "", "No. 7"]);
    await payAndLeave("30.00");
    expect(said()).toEqual(["Pay €30.00", "−\u2060€30.00", "No. 7 · €30.00"]);
  });

  it("shows the box's new sum once a discounted Counter order is saved with a dish taken off", async () => {
    const { el, store, pay, payAndLeave, heading } = await halfPrice(["soup", "steak"]);
    expect(pay()).toBe("Pay €30.00");
    store.removeLine(1);
    await flush(el, 6);
    expect(pay()).toBe("Pay");
    await payAndLeave("15.00");
    expect([pay(), heading()]).toEqual(["Pay €15.00", "No. 7 · €15.00"]);
  });

  it.each([
    ["at half price", { paid: 5 }, ["Pay €10.00", "Pay", "25.00", "Pay €25.00"]],
    ["at full price", { paid: 5, full: true }, ["Pay €25.00", "Pay €55.00", "55.00", "Pay €55.00"]],
    ["overpaid", { paid: 20 }, [undefined, "Pay", "10.00", "Pay €10.00"]],
  ])("on a part-paid order %s, with a dish added and saved", async (_, setup, says) => {
    const { add, pay, payAndLeave } = await halfPrice(["soup"], setup);
    expect(pay()).toBe(says[0]);
    await add();
    expect(pay()).toBe(says[1]);
    await payAndLeave(says[2]!);
    expect(pay()).toBe(says[3]);
  });

  function holdBalance(api: Awaited<ReturnType<typeof openCounter>>["api"]) {
    const held = deferred<void>();
    const balance = vi.mocked(api.getBillBalance);
    const answer = balance.getMockImplementation()!;
    balance.mockClear().mockImplementation(async (...args) => {
      await held.promise;
      return answer(...args);
    });
    return { balance, held };
  }

  it("keeps the current Total during a plain list refresh", async () => {
    const { el, api } = await halfPrice(["soup"], { paid: 15 });
    const { balance, held } = holdBalance(api);
    await el["viewOptions"].counterListRefresh().refreshOrders();
    await expect.poll(() => balance.mock.calls.length).toBeGreaterThan(0);
    await flush(el, 6);
    try {
      const total = counter(el).shadowRoot!.querySelector("till-total");
      expect(text(total?.shadowRoot?.querySelector(".amount") ?? null)).toContain("€15.00");
    } finally {
      held.resolve();
    }
  });

  it("keeps the payment history without old totals while a saved Counter order is read", async () => {
    const { el, api, add, pay } = await halfPrice(["soup"], { paid: 5, full: true });
    expect(viewPayments(el)).not.toBeNull();
    await add();
    const { balance, held } = holdBalance(api);
    pastEarlyPress();
    foot(el)[0]!.click();
    await expect.poll(() => balance.mock.calls.length).toBeGreaterThan(0);
    await flush(el, 6);
    try {
      expect(pay()).toBe("Pay");
      if (dialog(el)) await closeBillPay(el);
      setLocale("en");
      await flush(el, 6);
      const root = counter(el).shadowRoot!;
      expect(text(root.querySelector("[data-bill-received]"))).toContain("€5.00");
      expect(viewPayments(el)).not.toBeNull();
      expect(root.querySelectorAll("[data-bill-totals] > div")).toHaveLength(1);
    } finally {
      held.resolve();
    }
    await expect.poll(pay).toBe("Pay €55.00");
  });

  it.each([true, false])(
    "offers Pay, not the ways to close, on a paid order with a new dish (read: %s)",
    async (read) => {
      const { el, api, add, pay, buttons, heading } = await halfPrice(["soup"], { paid: 15 });
      expect(buttons()).toEqual(["close-print", "close-email"]);
      await add();
      expect([buttons(), pay()]).toEqual([["pay"], "Pay"]);
      const balance = vi.mocked(api.getBillBalance);
      const answer = balance.getMockImplementation()!;
      const held = deferred<void>();
      balance.mockClear().mockImplementation(async (...args) => {
        await held.promise;
        if (!read) throw new Error("offline");
        return answer(...args);
      });
      pastEarlyPress();
      foot(el)[0]!.click();
      await expect.poll(() => balance.mock.calls.length).toBeGreaterThan(0);
      await flush(el, 6);
      expect([buttons(), pay(), heading()]).toEqual([["pay"], "Pay", "No. 7"]);
      held.resolve();
      await flush(el, 6);
      expect([buttons(), pay()]).toEqual([["pay"], read ? "Pay €15.00" : "Pay"]);
    },
  );

  it.each([true, false])(
    "says no sum on a paid full-price order with a new dish while its balance is not read (failed: %s)",
    async (failed) => {
      const { api, el, add, pay, buttons } = await halfPrice(["soup"], { paid: 30, full: true });
      const held = deferred<void>();
      vi.mocked(api.getBillBalance).mockImplementation(async () => {
        if (!failed) await held.promise;
        throw new Error("offline");
      });
      emit(counter(el), "retrieve-order", { id: ID });
      await flush(el, 6);
      await el["viewOptions"].counterListRefresh().refreshOrders();
      await flush(el, 6);
      await add();
      expect([buttons(), pay()]).toEqual([["pay"], "Pay"]);
      held.resolve();
    },
  );

  it.each(["a discount is removed", "a save finds another till's change"])(
    "drops the ways to close once %s, before the list of orders is read",
    async (change) => {
      const { api, el, add, pay, buttons } = await halfPrice(["soup"], { paid: 15 });
      expect(buttons()).toEqual(["close-print", "close-email"]);
      const after = { total: "30.00", outstanding: "15.00", revision: 9 };
      const order = await api.retrieveWorkingOrder(ID);
      const balance = await api.getBillBalance(ID);
      const changed = () => {
        vi.mocked(api.retrieveWorkingOrder).mockResolvedValue({
          ...order,
          ...after,
          discounts: [],
        });
        vi.mocked(api.getBillBalance).mockResolvedValue({ ...balance, ...after });
        vi.mocked(api.listWorkingOrders).mockReturnValue(new Promise(() => {}));
      };
      if (change === "a discount is removed") {
        api.removeDiscount = vi.fn(async () => (changed(), { revision: 9 }) as never);
        emit(counter(el), "remove-discount", { discountId: "d-50", counter: true });
      } else {
        await add();
        vi.mocked(api.updateWorkingOrder).mockImplementation(async () => {
          changed();
          throw outOfDate;
        });
        pastEarlyPress();
        foot(el)[0]!.click();
      }
      await expect.poll(pay).toBe("Pay €15.00");
      expect(buttons()).toEqual(["pay"]);
    },
  );

  it("waits for the new amount after Send on a part-paid Counter order", async () => {
    const sent = { paid: 5, full: true, sent: true, sendsFirst: true };
    const { el, api, add, pay } = await halfPrice(["soup"], sent);
    await add();
    expect(pay()).toBe("Pay €55.00");
    const { balance, held } = holdBalance(api);
    pastEarlyPress();
    foot(el)
      .find((button) => button.dataset.foot === "send")!
      .click();
    await expect.poll(() => balance.mock.calls.length).toBeGreaterThan(0);
    await flush(el, 6);
    try {
      const button = foot(el).find((item) => item.dataset.foot === "pay")!;
      expect(button.innerText.trim()).toBe("Pay");
    } finally {
      held.resolve();
    }
    await expect.poll(pay).toBe("Pay €55.00");
  });

  it("keeps Pay beside Send on a sent order paid in full before its new dish", async () => {
    const sent = { paid: 15, sent: true, sendsFirst: true };
    const { add, pay, buttons } = await halfPrice(["soup"], sent);
    await add();
    expect([[...buttons()].sort(), pay()]).toEqual([["pay", "send"], "Pay"]);
  });

  it.each([
    ["leaves less than the dish's full price", ["soup", "steak"], 5, "10.00"],
    ["leaves what the dish's full price would cover", ["soup", "pie", "steak"], 15, "15.00"],
    ["leaves only a free dish", ["water", "steak"], 5, "-5.00"],
  ])("keeps Pay to press when a dish taken off a part-paid order %s", async (_, on, paid, owed) => {
    const { el, store, pay, payAndLeave } = await halfPrice(on, { paid });
    store.removeLine(on.length - 1);
    await flush(el, 6);
    expect(pay()).toBe("Pay");
    await payAndLeave(owed);
    expect(pay()).toBe(owed === "-5.00" ? undefined : `Pay €${owed}`);
  });

  it("and saves a dish added during a save at the next press", async () => {
    const { api, add, store, pay, payAndLeave } = await halfPrice(["soup", "steak"]);
    store.removeLine(1);
    const held = holdNext(api.updateWorkingOrder);
    const paying = payAndLeave("15.00");
    await held.asked;
    await add();
    held.release();
    await paying;
    expect(pay()).toBe("Pay");
    await payAndLeave("30.00");
    expect(api.updateWorkingOrder).toHaveBeenCalledTimes(2);
  });

  it("after switching to eat in and back, which leaves a new dish unsaved", async () => {
    const { el, add, store, pay } = await halfPrice(["soup"], { order: { diningChoice: "open" } });
    for (const [revision, says] of [
      [5, "Pay €15.00"],
      [6, "Pay"],
    ] as const) {
      await chooseCounterDining(el, revision === 6);
      await expect.poll(() => store.revision).toBe(revision);
      await flush(el, 6);
      expect(pay()).toBe(says);
      if (revision === 5) await add();
    }
    expect(store.dirty).toBe(true);
  });

  it("on a sent order, its Total line included, until Move has saved it", async () => {
    const { el, add, pay, discount } = await halfPrice(["soup"], { sent: true, sendsFirst: true });
    const total = () =>
      text(
        counter(el)
          .shadowRoot!.querySelector("[data-order-total]:not([hidden]) till-total")
          ?.shadowRoot!.querySelector(".amount"),
      );
    await add();
    expect([pay(), total()]).toEqual(["Pay", ""]);
    const move = vi.fn();
    emit(counter(el), "park-order", { move });
    await expect.poll(() => move.mock.calls.length).toBe(1);
    await expect.poll(pay).toBe("Pay €30.00");
    expect([total(), discount()]).toEqual(["€30.00", "−\u2060€30.00"]);
  });

  it("where a changed order asks where it goes", async () => {
    const { el, add } = await halfPrice(["soup"], { order: { unplaced: true } });
    await add();
    emit(counter(el), "place-order");
    const sheet = () => el.shadowRoot!.querySelector("till-order-destination")?.shadowRoot;
    await expect.poll(() => text(sheet()?.querySelector("wt-step-sheet > p"))).toBe("2 dishes");
  });

  it("in the check Pay asks before it saves a new dish", async () => {
    const { el, add } = await halfPrice(["soup"], { order: { diningChoice: "open" } });
    await add();
    pastEarlyPress();
    foot(el)
      .find(({ dataset }) => dataset.foot === "pay")!
      .click();
    const check = () => el.shadowRoot!.querySelector("till-late-send-dialog")?.check;
    await expect.poll(() => [check()?.heading, check()?.action]).toEqual(["Pay", "Pay"]);
  });
});

it.each([true, false])("updates the Counter order after a SumUp check (sent %s)", async (sent) => {
  const refund = {
    id: "refund-1",
    paymentId: paidByCard.id,
    submissionId: "sub-1",
    appliedAmount: "2.00",
    tipAmount: "0.00",
    reason: "",
    createdAt: "2020-01-01T10:00:00Z",
    sentAt: "2020-01-01T10:00:00Z",
    provider: "sumup",
    state: "pending",
    completedAt: null,
    lastLookupAnswer: "none",
  } as const;
  const payment = { ...paidByCard, entry: "reader", applied: "11.00" } as const;
  const { el } = await openCounter({
    sent,
    price: "9.00",
    balance: {
      received: "11.00",
      outstanding: "-2.00",
      overpaid: "2.00",
      payments: [{ ...payment, refunds: [refund] }],
    },
    api: {
      listWorkingOrders: vi
        .fn()
        .mockResolvedValue(sent ? [] : [{ ...paidRow, outstanding: "-2.00" }]),
      checkBillRefund: async () =>
        balanceOf({
          workingOrderId: ID,
          status: sent ? "placed" : "open",
          revision: 4,
          total: "9.00",
          received: "9.00",
          outstanding: "0.00",
          payments: [
            {
              ...payment,
              refunds: [{ ...refund, state: "completed", completedAt: "2020-01-01T10:03:00Z" }],
            },
          ],
        }),
    },
  });
  const waiting = () => counter(el).shadowRoot!.querySelector("till-refund-waiting");
  await expect.poll(waiting).toBeTruthy();
  if (sent) {
    waiting()!.shadowRoot!.querySelector<HTMLElement>(".ask-actions wt-button")!.click();
    await expect
      .poll(() => counter(el).shadowRoot!.textContent)
      .toContain("SumUp confirmed the refund of €2.00.");
    expect(waiting()).toBeNull();
    return;
  }
  pastEarlyPress();
  viewPayments(el)!.click();
  const actions = () => dialog(el)?.shadowRoot?.querySelector("till-refund-waiting")?.shadowRoot;
  await expect.poll(() => actions()?.textContent).toContain("Check again");
  actions()!.querySelector<HTMLElement>(".ask-actions wt-button")!.click();
  await expect.poll(() => dialog(el)?.shadowRoot?.textContent).toContain("Refunded");
  await flush(el);
  expect(waiting()).toBeNull();
  expect(words(el)).toEqual(["Print receipt", "Email receipt"]);
});

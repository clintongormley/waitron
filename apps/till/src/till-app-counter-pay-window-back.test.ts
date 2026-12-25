import { navigate } from "../test/floor-navigation.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { endSlide } from "@waitron/ui/src/test-helpers.js";
import { offer, unit } from "../test/allergy-app-fixture.js";
import {
  balanceOf,
  cash,
  dialog,
  emit,
  flush,
  invoiceOf,
  line,
  lock,
  offers,
  resetBillPayDrafts,
  shell,
  stubApi,
  takeBillPaymentFromDialog,
  takenOf,
  type,
} from "../test/bill-pay-app.js";
import { pressCashFoot, pressCashKeys } from "../test/cash-pay.js";
import { deferred } from "../test/clock-app.js";
import {
  meal,
  readerTill,
  openCounterPay,
  retrievedCounterOrder,
} from "../test/invoice-choice-requests-app.js";
import { counter as counterScreen, tenderPay } from "../test/till-app-fixture.js";
import {
  drawn,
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
import type { TillSaleResult } from "./api/payments-api.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  servedMenus,
  startCounterBasket,
  showCounterMenu,
} from "./widgets/test-helpers.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

type Shown = { el: TillApp; page: Entry };

const kilogram = { ...unit, id: "unit-kg", precision: 3 };
const ham = {
  ...offer("offer-ham", "Ham"),
  menuId: "cat-default",
  unit: kilogram,
  variants: [
    {
      ...offer("offer-ham", "Large"),
      id: "ham-large",
      menuPrice: null,
      unit: kilogram,
      pricingUnit: "weight" as const,
    },
  ],
};
const menu = {
  ...offers,
  context: { ...offers.context, serviceMode: "ticket_then_pay" },
  defaultMenuId: "cat-default",
  menus: servedMenus(
    [{ id: "cat-default", name: "Menu", isDefault: true, versionId: "v1" }],
    [ham],
  ),
  offers: [ham],
};
const id = "placed-order";
const counter = (el: TillApp) => counterScreen(el)!;
const basketNames = (el: TillApp) => counter(el).store.lines.map(({ product }) => product.name);
const inCounter = (el: TillApp, selector: string) => drawn(counter(el).shadowRoot!, selector);

const logIn = (el: TillApp) =>
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: ["payment.take"],
  });

/** The Counter with an empty basket, on a wide till opened after the floor; `id` waits there with its
 * invoice already issued, so its collection is paid on the Counter itself. */
async function atCounter(overrides: Record<string, unknown> = {}, phone = false): Promise<Shown> {
  await pageAt(phone ? 390 : 1280, phone ? 844 : 900);
  onTestFinished(resetPage);
  const api = stubApi({
    listDefaultZoneOffers: vi.fn().mockResolvedValue(menu),
    listZoneOffers: vi.fn(async (zoneId: string) => ({
      ...menu,
      context: { ...menu.context, zoneId },
    })),
    listCounterWaiting: vi.fn().mockResolvedValue([
      {
        id,
        items: [],
        orderNumber: 7,
        status: "placed",
        total: "30.00",
        openedAt: "2026-11-10T10:00:00Z",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
        invoiceNumber: "F1/7",
      },
    ]),
    retrievePlacedOrder: vi.fn().mockResolvedValue(placed),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
    }),
    getBillBalance: vi
      .fn()
      .mockResolvedValue(
        balanceOf({ workingOrderId: id, status: "placed", total: "30.00", outstanding: "30.00" }),
      ),
    collectOrder: vi.fn().mockResolvedValue(invoiceOf("30.00")),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: phone });
  await flush(el);
  logIn(el);
  await flush(el);
  if (phone)
    emit(shell(el), "counter-zone-selected", { zoneId: "zone-counter", counterFloor: true });
  else for (const screen of ["floor", "counter"]) emit(shell(el), "screen-select", { screen });
  await expect.poll(() => counter(el)).not.toBeNull();
  await startCounterBasket(el);
  await flush(el);
  return { el, page: await pageEntry(/\/counter(\/zone\/[^/]+)?(\/pane\/basket)?$/) };
}

const placed = {
  zoneId: null,
  id,
  orderNumber: 7,
  revision: 0,
  label: null,
  expectedEdit: null,
  kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
  discounts: [],
  lines: [
    { workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product: meal },
  ],
};

/** `id` being collected; `before` is the Counter's entry beneath it. */
async function collecting(
  overrides: Record<string, unknown> = {},
  phone = false,
): Promise<Shown & { before: Entry }> {
  const { el, page: before } = await atCounter(overrides, phone);
  emit(counter(el), "pay-waiting-order", { id });
  const page = await pageEntry(/\/collect\/placed-order$/);
  await flush(el, 6);
  expect(page.index).toBe(before.index + 1);
  return { el, page, before };
}

async function press(el: TillApp, selector: string): Promise<void> {
  await expect.poll(() => inCounter(el, selector)).not.toEqual([]);
  await userEvent.click(inCounter(el, selector)[0]!);
  await flush(el);
}

async function typeCash(el: TillApp): Promise<void> {
  await press(el, ".pay");
  await expect.poll(() => openDialogs()).toHaveLength(1);
  await pressCashKeys(tenderPay(el), ["5", "0"]);
}

async function openReport(el: TillApp): Promise<void> {
  emit(shell(el), "open-problem-report", { opener: shell(el) });
  await flush(el);
}

/** Waits for the one window open to have its step over `page`. */
async function windowStep(page: Entry): Promise<void> {
  await expect.poll(() => openDialogs()).toHaveLength(1);
  await settledAt(page.index + 1, `${page.pathname}/window/1`);
}

async function payCash(el: TillApp): Promise<void> {
  await typeCash(el);
  await pressCashFoot(tenderPay(el));
}

/** `id` with no invoice issued yet, so its collection opens Pay. */
const payable = {
  listCounterWaiting: vi.fn().mockResolvedValue([]),
  previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
  takeBillPayment: vi.fn(async () =>
    takenOf(
      { applied: "30.00", tendered: "30.00" },
      { workingOrderId: id, status: "settled", outstanding: "0.00" },
      invoiceOf("30.00"),
    ),
  ),
};

async function payInPay(el: TillApp): Promise<void> {
  pastEarlyPress();
  await press(el, '[data-foot="pay"]');
  await expect.poll(() => dialog(el)).not.toBeNull();
  await expect.poll(() => location.pathname).toMatch(/\/payment\/pay$/);
  await type(el, "tendered", "30");
  await takeBillPaymentFromDialog(el);
}

const receipt = (el: TillApp) => el.shadowRoot!.querySelector("till-settlement-document-dialog");
const report = (el: TillApp) =>
  openDialogs(el.shadowRoot!.querySelector("till-problem-report")!.shadowRoot!);

/** Waits for the closed report to be let go: the browser's `close` event arrives after its window has
 * closed, and an open asked for before it is ignored. */
const reportLetGo = (el: TillApp) =>
  expect
    .poll(
      () =>
        el
          .shadowRoot!.querySelector("till-problem-report")!
          .shadowRoot!.querySelector("wt-report-dialog")!.open,
    )
    .toBe(false);

/** Back from the receipt of `id` lands on the Counter's entry `before`, with a new order. */
async function backFromReceipt(el: TillApp, before: Entry): Promise<void> {
  expect(receipt(el)).not.toBeNull();
  await pressBack(el);
  await settledAt(before.index, before.pathname);
  expect(receipt(el)).toBeNull();
  expect([counter(el).stage, counter(el).store.lineCount]).toEqual(["order", 0]);
}

/** `id` being collected, its cash payment sent and unanswered until `answer`. */
async function sending() {
  const payment = deferred<TillSaleResult>();
  const collectOrder = vi.fn().mockResolvedValue(invoiceOf("30.00"));
  const shown = await collecting({
    collectOrder: collectOrder.mockReturnValueOnce(payment.promise),
  });
  await payCash(shown.el);
  await settledAt(shown.page.index, shown.page.pathname);
  return { ...shown, answer: () => payment.resolve(invoiceOf("30.00")) };
}

describe("till-app: Back with a window of the Counter's own payment open", () => {
  it("closes a weighed dish's options in the phone's menu, and keeps the menu and the basket", async () => {
    const { el, page } = await atCounter({}, true);
    counter(el).store.addProduct(meal, "1");
    await flush(el);
    const { push } = trackHistory();
    const menuButton = el
      .shadowRoot!.querySelector("till-shell")!
      .shadowRoot!.querySelector<HTMLButtonElement>('[data-floor-bar] button[aria-current="page"]');
    expect(menuButton?.textContent?.trim()).toBe("Menu");
    await userEvent.click(menuButton!);
    await expect.poll(() => inCounter(el, "till-menu-browser")[0]?.checkVisibility()).toBe(true);
    await press(el, '[data-kind="product"]');
    await press(el, '[data-key="1"]');
    await press(el, ".add");
    await expect.poll(() => inCounter(el, "till-modifier-picker")).toHaveLength(1);
    const menu = { index: page.index + 1, pathname: page.pathname.replace(/\/basket$/, "/menu") };
    await windowStep(menu);
    expect(pushedPaths(push)).toEqual([menu.pathname, menu.pathname + "/window/1"]);

    await pressBack(el);

    await expect.poll(() => openDialogs()).toEqual([]);
    await settledAt(menu.index, menu.pathname);
    expect(inCounter(el, "till-menu-browser").map((menu) => menu.checkVisibility())).toEqual([
      true,
    ]);
    expect(basketNames(el)).toEqual(["Lunch"]);
    await pressBack(el);
    await settledAt(page.index, page.pathname);
    const sheet = counter(el).shadowRoot!.querySelector<HTMLElement>("[data-menu-sheet]")!;
    await endSlide(sheet.closest<HTMLElement>(".menu-sheet-room")!, sheet);
    expect(inCounter(el, "till-menu-browser")[0]!.checkVisibility()).toBe(false);
    await pressForward(el);
    await settledAt(menu.index, menu.pathname);
    expect(inCounter(el, "till-menu-browser")[0]!.checkVisibility()).toBe(true);
    pastEarlyPress();
    await press(el, "[data-menu-foot]");
    await settledAt(page.index, page.pathname);
    expect(basketNames(el)).toEqual(["Lunch"]);
  });

  it.each([
    ["Cash with an amount typed, on a phone", true, {}, typeCash],
    [
      "the simulated reader",
      false,
      readerTill(),
      (el: TillApp) => {
        pastEarlyPress();
        return press(el, ".pay-card");
      },
    ],
  ] as const)(
    "closes %s and keeps the order being collected; the next Back returns to the Counter",
    async (_name, phone, overrides, open) => {
      const { el, page, before } = await collecting(overrides, phone);
      await open(el);
      await windowStep(page);

      await pressBack(el);

      await expect.poll(() => openDialogs()).toEqual([]);
      await settledAt(page.index, page.pathname);
      expect([counter(el).stage, counter(el).store.id]).toEqual(["collect", id]);
      await expect.poll(() => inCounter(el, ".pay")).toHaveLength(1);
      expect(el.api.collectOrder).not.toHaveBeenCalled();
      expect(el.api.pay).not.toHaveBeenCalled();

      await pressBack(el);
      await settledAt(before.index, before.pathname);
      expect([counter(el).stage, counter(el).store.lineCount]).toEqual(["order", 0]);
    },
  );
});

describe("till-app: an answer that arrives with a window open at the Counter", () => {
  it("a waiting order's load: the order takes its own entry, the window its step above it", async () => {
    const load = deferred<typeof placed>();
    const { el, page: before } = await atCounter({
      retrievePlacedOrder: vi.fn(() => load.promise),
    });
    emit(counter(el), "pay-waiting-order", { id });
    await openReport(el);
    await windowStep(before);

    load.resolve(placed);

    const page = { index: before.index + 1, pathname: `${before.pathname}/collect/${id}` };
    await windowStep(page);
    await pressBack(el);
    await expect.poll(() => openDialogs()).toEqual([]);
    await settledAt(page.index, page.pathname);
    expect(counter(el).stage).toBe("collect");
    await pressBack(el);
    await settledAt(before.index, before.pathname);
    expect(counter(el).stage).toBe("order");
  });

  it("a payment: Back while it is sent closes the window, then stays on the order; with the window open again, the receipt takes the order's entry, and Back from it keeps the window", async () => {
    const { el, page, before, answer } = await sending();
    await openReport(el);
    await windowStep(page);
    await pressBack(el);
    await expect.poll(() => openDialogs()).toEqual([]);
    await settledAt(page.index, page.pathname);
    await pressBack(el);
    await settledAt(page.index, page.pathname);
    expect([counter(el).stage, counter(el).store.id]).toEqual(["collect", id]);
    await reportLetGo(el);
    await openReport(el);
    await windowStep(page);
    const { replace } = trackHistory();

    answer();

    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(el.api.collectOrder).toHaveBeenCalledOnce();
    expect(report(el)).toHaveLength(1);
    await settledAt(page.index, `${page.pathname}/payment/receipt`);
    expect(pushedPaths(replace)).toEqual([`${page.pathname}/payment/receipt`]);

    await pressBack(el);
    await expect.poll(() => receipt(el)).toBeNull();
    await windowStep(before);
    expect(report(el)).toHaveLength(1);
    expect(counter(el).stage).toBe("order");
    await pressBack(el);
    await expect.poll(() => openDialogs()).toEqual([]);
    await settledAt(before.index, before.pathname);
  });

  it("a payment, while the browser undoes a Back that closes the window: the receipt takes the order's entry once that Back is decided", async () => {
    const { el, page, before, answer } = await sending();
    await openReport(el);
    await windowStep(page);

    await whileUndoingBack(async () => {
      answer();
      await expect.poll(() => receipt(el)).not.toBeNull();
      await flush(el);
    });

    await settledAt(page.index, `${page.pathname}/payment/receipt`);
    await backFromReceipt(el, before);
  });
});

it("a payment answered after a sign-out and taken again: closing its receipt returns to the Counter", async () => {
  const { el, before, answer } = await sending();
  expect(before.index).toBeGreaterThan(0);
  emit(shell(el), "logout");
  await expect.poll(() => lock(el)).not.toBeNull();
  logIn(el);
  answer();
  await expect.poll(() => counterScreen(el)?.stage).toBe("collect");
  await flush(el, 6);
  expect(receipt(el)).toBeNull();

  await payCash(el);
  await expect.poll(() => receipt(el)).not.toBeNull();
  await flush(el, 6);
  await userEvent.keyboard("{Escape}");

  await expect.poll(() => location.pathname).toBe(before.pathname);
  expect(openDialogs()).toEqual([]);
  expect([counter(el).stage, counter(el).store.lineCount]).toEqual(["order", 0]);
});

describe("till-app: Forward around a payment being collected", () => {
  it.each([
    ["on the Counter", {}, payCash],
    ["in Pay", payable, payInPay],
  ] as const)(
    "Forward onto a closed window's step opens nothing, and a payment taken there %s goes Back to the Counter",
    async (_where, overrides, pay) => {
      const { el, page, before } = await collecting(overrides);
      await openReport(el);
      await windowStep(page);
      await pressBack(el);
      await settledAt(page.index, page.pathname);

      await pressForward(el);
      await settledAt(page.index + 1, page.pathname);
      expect(openDialogs()).toEqual([]);
      await pay(el);

      await expect.poll(() => location.pathname).toBe(`${page.pathname}/payment/receipt`);
      await backFromReceipt(el, before);
    },
  );
});

it("after Back from Pay the house saves another lunch and keeps the collection name", async () => {
  const lunch = {
    ...offer("offer-meal", "Lunch"),
    menuId: "cat-default",
    productId: "meal",
    unitPrice: "30.00",
  };
  const served = {
    ...menu,
    menus: servedMenus(menu.menus, [lunch], { shortcuts: true }),
    offers: [lunch],
  };
  const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 1 });
  const { el } = await retrievedCounterOrder(null, {
    updateWorkingOrder,
    listDefaultZoneOffers: vi.fn().mockResolvedValue(served),
    listZoneOffers: vi.fn().mockResolvedValue(served),
    retrieveWorkingOrder: vi.fn().mockResolvedValue({
      ...placed,
      id: "wo-1",
      label: "Alex",
      lines: [{ ...placed.lines[0], menuVersionId: "v1" }],
      serviceMode: "ticket_then_pay",
    }),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 0,
      lines: [
        line({
          id: "dish-1",
          name: "Lunch",
          unitPriceGross: "30.00",
          sentAt: null,
          firedAt: null,
          state: null,
        }),
      ],
    }),
  });
  await openCounterPay(el);
  await pageEntry(/\/payment\/pay$/);
  await pressBack(el);
  await expect.poll(() => dialog(el)).toBeNull();
  await showCounterMenu(counter(el));
  await press(el, '[data-kind="product"]');
  expect(
    counter(el).store.lines.map(({ workingOrderLineId, quantity }) => [
      workingOrderLineId,
      Number(quantity),
    ]),
  ).toEqual([["dish-1", 2]]);
  counter(el).backToCounter();
  await expect.poll(() => counter(el).store.lineCount).toBe(0);
  expect(updateWorkingOrder).toHaveBeenCalledExactlyOnceWith(
    "wo-1",
    expect.objectContaining({ label: "Alex" }),
  );
  emit(counter(el), "retrieve-order", { id: "wo-1" });
  await expect.poll(() => counter(el).store.label).toBe("Alex");
});

it("Back from a pay-later basket parks it without sending the dishes", async () => {
  const { el, page } = await atCounter(
    { parkOrder: vi.fn().mockResolvedValue({ orderNumber: 7 }), placeOrder: vi.fn() },
    true,
  );
  counter(el).store.addProduct(meal, "1");
  await flush(el);
  await pressBack(el);
  await expect.poll(() => el.api.parkOrder).toHaveBeenCalledOnce();
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  await settledAt(page.index - 1, page.pathname.replace(/\/pane\/basket$/, ""));
  await expect.poll(() => inCounter(el, "till-counter-floor")).toHaveLength(1);
  expect(basketNames(el)).toEqual([]);
  expect(el.api.placeOrder).not.toHaveBeenCalled();
});

it("widening the Counter removes the phone Menu step and keeps the basket", async () => {
  const { el, page } = await atCounter({}, true);
  counter(el).store.addProduct(meal, "1");
  await flush(el);
  await navigate(el, "Menu");
  await settledAt(page.index + 1, page.pathname.replace(/\/basket$/, "/menu"));
  await pageAt(1280, 900);
  await settledAt(page.index, page.pathname);
  await pressForward(el);
  await settledAt(page.index + 1, page.pathname);
  expect(basketNames(el)).toEqual(["Lunch"]);
});

async function collectionOrder(label: string | null, sentAt: string | null) {
  const setWorkingOrderLabel = vi.fn().mockResolvedValue({ revision: 1 });
  const { el, api } = await retrievedCounterOrder(null, {
    setWorkingOrderLabel,
    retrieveWorkingOrder: vi.fn().mockResolvedValue({
      ...placed,
      id: "wo-1",
      label,
      billName: label,
      serviceMode: "ticket_then_pay",
    }),
    getTabLines: vi.fn(async () => ({
      revision: setWorkingOrderLabel.mock.calls.length,
      lines: [
        line({
          id: "dish-1",
          name: "Lunch",
          unitPriceGross: "30.00",
          sentAt,
          firedAt: null,
          state: null,
        }),
      ],
    })),
  });
  return { el, api, setWorkingOrderLabel };
}

it.each([
  ["unnamed", null, null],
  ["sent", "Alex", "2026-12-19T13:00:00Z"],
] as const)("omits Name this order when the Counter order is %s", async (_, label, sentAt) => {
  const { el } = await collectionOrder(label, sentAt);
  const rows = inCounter(el, "till-basket")[0]!.shadowRoot!.querySelectorAll("wt-menu-row");
  const names = Array.from(rows, (row) => row.label);
  expect(names.length).toBeGreaterThan(0);
  expect(names).not.toContain("Name this order");
});

it("keeps a refused collection correction for retry without changing the saved name", async () => {
  const { el, setWorkingOrderLabel } = await collectionOrder("Aelx", null);
  setWorkingOrderLabel.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const edit = async () => {
    const menu = counter(el)
      .shadowRoot!.querySelector("till-basket")!
      .shadowRoot!.querySelector("wt-row-actions")!;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await flush(el);
    await userEvent.click(
      [...menu.querySelectorAll("wt-menu-row")].find((row) => row.label === "Name this order")!,
    );
    await flush(el);
    return inCounter(el, 'wt-input[name="billName"]')[0]!.shadowRoot!.querySelector("input")!;
  };
  await userEvent.fill(await edit(), "Alex");
  await flush(el);
  await press(el, "[data-name-save]");
  expect(counter(el).store.label).toBe("Aelx");
  expect((await edit()).value).toBe("Alex");
  await press(el, "[data-name-save]");
  expect(counter(el).store.label).toBe("Alex");
  expect(setWorkingOrderLabel).toHaveBeenCalledTimes(2);
  counter(el).store.label = "Sam";
  await flush(el);
  expect((await edit()).value).toBe("Sam");
});

it("corrects a stored collection name from the Counter bill menu after Back from Pay", async () => {
  const { el, api, setWorkingOrderLabel } = await collectionOrder("Aelx", null);
  await openCounterPay(el);
  await pageEntry(/\/payment\/pay$/);
  await pressBack(el);
  await expect.poll(() => dialog(el)).toBeNull();
  const basket = counter(el).shadowRoot!.querySelector("till-basket")!;
  const menu = basket.shadowRoot!.querySelector("wt-row-actions")!;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  await flush(el);
  const rename = Array.from(menu.querySelectorAll("wt-menu-row")).find(
    (row) => row.label === "Name this order",
  );
  expect(menu.querySelectorAll("wt-menu-row").length).toBeGreaterThan(0);
  expect(menu.getAttribute("sheet-heading")).toBe("No. 7 · Aelx · €30.00");
  expect(rename, "Name this order").toBeDefined();
  await userEvent.click(rename!);
  await flush(el);
  expect(inCounter(el, "till-bill-name-dialog")[0]).toHaveProperty("value", "Aelx");
  const input = inCounter(el, 'wt-input[name="billName"]')[0]!.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "Alex");
  await flush(el);
  await press(el, "[data-name-save]");
  expect(setWorkingOrderLabel).toHaveBeenCalledExactlyOnceWith("wo-1", {
    label: "Alex",
    revision: 0,
    expectedEdit: null,
  });
  expect(basketNames(el)).toEqual(["Lunch"]);
  expect(counter(el).store.label).toBe("Alex");
  expect(counter(el).shadowRoot!.querySelector(".order-title")!.textContent).toContain("Alex");
  await openCounterPay(el);
  expect(api.retrieveWorkingOrder).toHaveBeenCalledOnce();
  expect(dialog(el)).toHaveProperty("billName", "Alex");
});

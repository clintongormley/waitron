import { navigationGuardFor } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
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
  till,
  type,
} from "../test/bill-pay-app.js";
import { pressCashFoot, pressCashKeys } from "../test/cash-pay.js";
import { deferred } from "../test/clock-app.js";
import {
  drawn,
  openDialogs,
  pressBack,
  pressForward,
  pushedPaths,
  settledAt,
  trackHistory,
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
} from "./widgets/test-helpers.js";

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

type Entry = { index: number; pathname: string };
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
const id = "placed-order";
const counter = (el: TillApp) => el.shadowRoot!.querySelector("till-counter-screen")!;
const inCounter = (el: TillApp, selector: string) => drawn(counter(el).shadowRoot!, selector);
const tender = (el: TillApp) => counter(el).shadowRoot!.querySelector("till-tender-pay")!;

/** The page's own entry, once history is at rest on an address ending `ending`. */
async function pageEntry(ending: RegExp): Promise<Entry> {
  const guard = navigationGuardFor(window)!;
  await expect.poll(() => !guard.hasPendingNavigation && ending.test(location.pathname)).toBe(true);
  return { index: guard.position.index, pathname: location.pathname };
}

/** The Counter with an empty basket; `id` waits there with its invoice already issued, so
 * its collection is paid on the Counter itself. */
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
        label: null,
        status: "placed",
        total: "30.00",
        openedAt: "2026-11-10T10:00:00Z",
        settledAt: null,
        collectedAt: null,
        serviceMode: "ticket_then_pay",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
        canHandOver: false,
        movableDishes: [],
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
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: ["payment.take"],
  });
  await flush(el);
  if (phone)
    emit(shell(el), "counter-zone-selected", { zoneId: "zone-counter", counterFloor: true });
  await expect.poll(() => counter(el)).not.toBeNull();
  await startCounterBasket(el);
  await flush(el);
  return { el, page: await pageEntry(/\/counter(\/zone\/[^/]+)?$/) };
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
    { workingOrderLineId: "dish-1", menuItemId: "offer-meal", quantity: "1.000", product: lunch },
  ],
};

/** The Counter with a basket of one Lunch. */
async function basket(phone = false): Promise<Shown> {
  const shown = await atCounter({}, phone);
  counter(shown.el).store.addProduct(lunch, "1");
  await flush(shown.el);
  return shown;
}

/** `id` being collected; `before` is the Counter's entry beneath it. */
async function collecting(
  overrides: Record<string, unknown> = {},
): Promise<Shown & { before: Entry }> {
  const { el, page: before } = await atCounter(overrides);
  emit(counter(el), "pay-waiting-order", { id });
  const page = await pageEntry(/\/collect\/placed-order$/);
  await flush(el, 6);
  expect(page.index).toBe(before.index + 1);
  return { el, page, before };
}

const cardTill = (cardProvider: "simulator" | "sumup") => ({
  getTill: vi.fn().mockResolvedValue({
    ...till,
    cardProvider,
    capabilities: [...till.capabilities, "integrated-card-payment"],
    activeReaders: [
      { id: "r1", name: "Bar", provider: "sumup_cloud", printsOwnSlipAutomatically: false },
    ],
  }),
});

async function press(el: TillApp, selector: string): Promise<void> {
  await expect.poll(() => inCounter(el, selector)).not.toEqual([]);
  await userEvent.click(inCounter(el, selector)[0]!);
  await flush(el);
}

async function openHold(el: TillApp): Promise<void> {
  await press(el, ".hold");
}

/** Weighs 1 kg of Ham, whose size is then chosen in a window. */
async function weighHam(el: TillApp): Promise<void> {
  await press(el, '[data-kind="product"]');
  await press(el, '[data-key="1"]');
  await press(el, ".add");
  await expect.poll(() => inCounter(el, "till-modifier-picker")).toHaveLength(1);
}

async function typeCash(el: TillApp): Promise<void> {
  await press(el, ".pay");
  await expect.poll(openDialogs).toHaveLength(1);
  await pressCashKeys(tender(el), ["5", "0"]);
}

async function openReport(el: TillApp): Promise<void> {
  emit(shell(el), "open-problem-report", { opener: shell(el) });
  await flush(el);
}

/** Waits for the one window open to have its step over `page`. */
async function windowStep(page: Entry): Promise<void> {
  await expect.poll(openDialogs).toHaveLength(1);
  await settledAt(page.index + 1, `${page.pathname}/window/1`);
}

async function payCash(el: TillApp): Promise<void> {
  await typeCash(el);
  await pressCashFoot(tender(el));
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
  await press(el, '[data-foot="pay"]');
  await expect.poll(() => dialog(el)).not.toBeNull();
  await expect.poll(() => location.pathname).toMatch(/\/payment\/pay$/);
  await type(el, "tendered", "30");
  await takeBillPaymentFromDialog(el);
}

const receipt = (el: TillApp) => el.shadowRoot!.querySelector("till-settlement-document-dialog");

/** Back from the receipt of `id` lands on the Counter's entry `before`, with a new order. */
async function backFromReceipt(el: TillApp, before: Entry): Promise<void> {
  await pressBack(el);
  await settledAt(before.index, before.pathname);
  expect(receipt(el)).toBeNull();
  expect([counter(el).stage, counter(el).store.lineCount]).toEqual(["order", 0]);
}

describe("till-app: Back with a window of the Counter's own payment open", () => {
  it.each([
    ["Hold", false, openHold],
    ["a weighed dish's options", false, weighHam],
    [
      "a weighed dish's options in the phone's menu",
      true,
      async (el: TillApp) => {
        await press(el, '[data-foot="menu"]');
        await weighHam(el);
      },
    ],
  ] as const)("closes %s and keeps the basket", async (_name, phone, open) => {
    const { el, page } = await basket(phone);
    const { push } = trackHistory();
    await open(el);
    await windowStep(page);
    expect(pushedPaths(push)).toEqual([`${page.pathname}/window/1`]);

    await pressBack(el);

    await expect.poll(openDialogs).toEqual([]);
    await settledAt(page.index, page.pathname);
    expect(counter(el).store.lines.map(({ product }) => product.name)).toEqual(["Lunch"]);
  });

  it("asks about a name typed in Hold; Keep keeps the window, the name and its step", async () => {
    const { el, page } = await basket();
    await openHold(el);
    await windowStep(page);
    const field = inCounter(el, ".label-input")[0] as HTMLElementTagNameMap["wt-input"];
    await userEvent.fill(field.shadowRoot!.querySelector("input")!, "Garcia");
    const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;

    await pressBack(el);

    await expect.poll(() => question().open).toBe(true);
    emit(question(), "wt-unsaved-choice", { decision: "keep" });
    await expect.poll(() => question().open).toBe(false);
    await windowStep(page);
    expect(field.value).toBe("Garcia");
  });

  it.each([
    ["Cash with an amount typed", {}, typeCash],
    ["the simulated reader", cardTill("simulator"), (el: TillApp) => press(el, ".pay-card")],
    ["the reader picker", cardTill("sumup"), (el: TillApp) => press(el, ".change-reader")],
    ["a window that is not the payment's", {}, openReport],
  ] as const)(
    "closes %s and keeps the order being collected; the next Back returns to the Counter",
    async (_name, overrides, open) => {
      const { el, page, before } = await collecting(overrides);
      await open(el);
      await windowStep(page);

      await pressBack(el);

      await expect.poll(openDialogs).toEqual([]);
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
    await expect.poll(openDialogs).toEqual([]);
    await settledAt(page.index, page.pathname);
    expect(counter(el).stage).toBe("collect");
    await pressBack(el);
    await settledAt(before.index, before.pathname);
    expect(counter(el).stage).toBe("order");
  });

  it("a payment: the receipt replaces the window's step, and Back from it returns to the Counter", async () => {
    const answer = deferred<TillSaleResult>();
    const { el, page, before } = await collecting({ collectOrder: vi.fn(() => answer.promise) });
    await payCash(el);
    await settledAt(page.index, page.pathname);
    await openReport(el);
    await windowStep(page);

    answer.resolve(invoiceOf("30.00"));

    await expect.poll(() => receipt(el)).not.toBeNull();
    await settledAt(page.index + 1, `${page.pathname}/payment/receipt`);
    await userEvent.keyboard("{Escape}");
    await expect.poll(openDialogs).toHaveLength(1);
    await backFromReceipt(el, before);
  });
});

describe("till-app: Back and Forward around a payment being collected", () => {
  it("while the payment is being sent, Back closes a window open over it, then stays on the order", async () => {
    const answer = deferred<TillSaleResult>();
    const { el, page } = await collecting({ collectOrder: vi.fn(() => answer.promise) });
    await payCash(el);
    await settledAt(page.index, page.pathname);
    await openReport(el);
    await windowStep(page);

    await pressBack(el);
    await expect.poll(openDialogs).toEqual([]);
    await settledAt(page.index, page.pathname);
    await pressBack(el);
    await settledAt(page.index, page.pathname);
    expect([counter(el).stage, counter(el).store.id]).toEqual(["collect", id]);

    answer.resolve(invoiceOf("30.00"));
    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(el.api.collectOrder).toHaveBeenCalledOnce();
  });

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

      await expect.poll(() => receipt(el)).not.toBeNull();
      await expect.poll(() => location.pathname).toBe(`${page.pathname}/payment/receipt`);
      await backFromReceipt(el, before);
    },
  );
});

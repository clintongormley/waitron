import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TillApi } from "./api/client.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import {
  cleanupWidgets,
  counterTicketMenu,
  mountWidget,
  pageAt,
  resetPage,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  balanceOf,
  cash,
  closeBillPay,
  dialog,
  emit,
  flush,
  inDialog,
  line,
  lock,
  offers,
  paymentOf,
  resetBillPayDrafts,
  stubApi,
  text,
  till,
} from "../test/bill-pay-app.js";
import { holdNext } from "../test/clock-app.js";
import { heldSummary } from "../test/till-app-shared.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

const locale = currentLocale();
usePressClock();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(async () => {
  cleanupWidgets();
  await resetPage();
  setLocale(locale);
});

const ID = "order-7";
const screenOf = (el: TillApp) => el.shadowRoot!.querySelector("till-counter-screen")!;
const product = {
  id: "meal",
  menuItemId: "offer-meal",
  menuId: "cat-default",
  name: "Lunch",
  pricingUnit: "each" as const,
  unitPrice: "30.00",
  category: null,
  allergens: null,
};
const steak = { ...product, id: "steak", menuItemId: "offer-steak", name: "Steak" };
const half = {
  id: "d1",
  lines: [],
  target: { kind: "bill" as const },
  action: "discount_percent" as const,
  percentBp: 5000,
  amount: null,
  takes: "15.00",
  holds: "yes" as const,
  origin: "given" as const,
  reasonName: "Regular",
};

const served = ({ menuItemId }: { menuItemId?: string }) =>
  menuItemId === steak.menuItemId ? steak : product;

/** The Counter on saved order 7, `dishes` at €30.00 each, which the box takes `discounts` off. */
async function counter({
  discounts = [half],
  paid = "0.00",
  sent = false,
  asksDining = false,
  dishes = [product],
  unplaced = false,
  balanceUnread = false,
} = {}) {
  const flow = sent ? ("ticket_then_pay" as const) : ("prepay" as const);
  const box = { revision: 4, products: dishes };
  const at = sent ? "2026-12-26T10:00:00.000Z" : null;
  const total = () => ((box.products.length * 30) / (discounts.length ? 2 : 1)).toFixed(2);
  const owed = () => (Number(total()) - Number(paid)).toFixed(2);
  const read = vi.fn(async (id: string) => ({
    zoneId: null,
    id,
    orderNumber: 7,
    revision: box.revision,
    label: null,
    expectedEdit: null,
    dining: "eat_in",
    diningChoice: asksDining ? "open" : "none",
    kitchenNote: { scope: { workingOrderId: ID }, note: null, revision: 0, ownerRevision: 0 },
    discounts: discounts.map((one) => ({ ...one, takes: total() })),
    total: total(),
    serviceMode: flow,
    unplaced,
    ...(sent && { canAddRound: true }),
    lines: box.products.map((dish, i) => ({
      workingOrderLineId: `dish-${i}`,
      menuItemId: dish.menuItemId,
      quantity: "1.000",
      product: dish,
    })),
  }));
  const zones = deviceZonesFixture(["z1"]);
  const zoneOffers = { ...offers, context: { ...offers.context, serviceMode: flow } };
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      orderFlow: flow,
      deviceId: "dev-1",
      capabilities: ["take-cash", "take-orders", "print-receipt"],
    }),
    listDefaultZoneOffers: vi.fn(async () => zoneOffers),
    listZoneOffers: vi.fn(async () => zoneOffers),
    getDeviceZones: vi.fn().mockResolvedValue({
      ...zones,
      zones: zones.zones.map((zone) => ({ ...zone, serviceMode: flow })),
    }),
    retrieveWorkingOrder: read,
    retrievePlacedOrder: read,
    getTabLines: vi.fn(async () => ({
      revision: box.revision,
      lines: box.products.map((dish, i) =>
        line({
          id: `dish-${i}`,
          lineNo: i + 1,
          name: dish.name,
          unitPriceGross: dish.unitPrice,
          sentAt: i < dishes.length ? at : null,
          firedAt: i < dishes.length ? at : null,
        }),
      ),
    })),
    setKitchenNote: vi.fn(async (_: unknown, { note }: { note: string | null }) => ({
      scope: { workingOrderId: ID },
      note,
      revision: 1,
      ownerRevision: ++box.revision,
    })),
    switchDining: vi.fn(async () => ({ revision: ++box.revision })),
    updateWorkingOrder: vi.fn(
      async (...[, { lines }]: Parameters<TillApi["updateWorkingOrder"]>) => {
        box.products = lines.map(served);
        return { revision: ++box.revision };
      },
    ),
    sendCounterRound: vi.fn(
      async (id: string, { lines }: Parameters<TillApi["sendCounterRound"]>[1]) => {
        box.products = [...dishes, ...lines.map(served)];
        return { id, status: "placed" as const, revision: ++box.revision };
      },
    ),
    previewBillPayment: vi.fn(async () => cash(total(), "0.00")),
    listWorkingOrders: vi.fn(async () =>
      paid === "0.00" || sent
        ? []
        : [{ ...heldSummary, id: ID, outstanding: owed(), hasPayments: true }],
    ),
    getBillBalance: vi.fn(async (id: string) => {
      if (balanceUnread) throw new Error("offline");
      return balanceOf({
        workingOrderId: id,
        revision: box.revision,
        status: sent ? "placed" : "open",
        total: total(),
        received: paid,
        outstanding: owed(),
        payments: paid === "0.00" ? [] : [paymentOf({ applied: paid })],
      });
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
  const screen = () => screenOf(el);
  emit(screen(), sent ? "pay-waiting-order" : "retrieve-order", { id: ID });
  await expect.poll(() => screen().store.id).toBe(ID);
  await flush(el, 8);
  const root = () => screen().shadowRoot!;
  const button = () =>
    root()
      .querySelector("till-tender-pay")!
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-foot="pay"]')!;
  return {
    el,
    api,
    box,
    screen,
    button,
    add: async () => {
      screen().store.addProduct(steak, "1");
      await flush(el, 6);
    },
    /** What Pay says: its word alone while its sum is held back. */
    pay: () => text(button().querySelector("[data-held-label] > span") ?? button()),
    heading: () => counterTicketMenu(screen()).getAttribute("sheet-heading"),
    totalLine: () => {
      const drawn = root().querySelector("[data-order-total]:not([hidden]) till-total");
      return drawn && text(drawn.shadowRoot!.querySelector(".amount"));
    },
    discount: () =>
      text(
        root()
          .querySelector("till-basket")!
          .shadowRoot!.querySelector("till-bill-discount-row")!
          .shadowRoot!.querySelector(".amount"),
      ),
    totals: () => [...root().querySelectorAll("[data-bill-totals] dd")].map((cell) => text(cell)),
  };
}

it("says Pay alone for a discounted Counter order holding a new dish, and opens Pay at the box's sum", async () => {
  const { el, api, add, button, pay, heading, totalLine, discount } = await counter();
  expect(pay()).toBe("Pay €15.00");
  expect(discount()).toBe("−\u2060€15.00");
  expect(heading()).toBe("No. 7 · €15.00");
  await add();
  expect(pay()).toBe("Pay");
  expect(heading()).toBe("No. 7");
  expect(discount()).toBe("");
  expect(totalLine()).toBeNull();
  expect(button().disabled).toBe(false);
  expect(button().unavailable).toBe(false);

  pastEarlyPress();
  button().click();
  await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("30.00");
  await expect.poll(() => text(inDialog(el, "[data-quiet-pay-amount]"))).toBe("€30.00");
  expect(api.updateWorkingOrder).toHaveBeenCalledOnce();
  await closeBillPay(el);
  expect(dialog(el)).toBeNull();
  expect(pay()).toBe("Pay €30.00");
  expect(discount()).toBe("−\u2060€30.00");
});

it("shows the box's new sum once a discounted Counter order is saved with a dish taken off", async () => {
  const { el, api, screen, button, pay, heading } = await counter({ dishes: [product, steak] });
  expect(pay()).toBe("Pay €30.00");
  screen().store.removeLine(1);
  await flush(el, 6);
  expect(pay()).toBe("Pay");
  pastEarlyPress();
  button().click();
  await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("15.00");
  expect(api.updateWorkingOrder).toHaveBeenCalledOnce();
  await closeBillPay(el);
  expect(pay()).toBe("Pay €15.00");
  expect(heading()).toBe("No. 7 · €15.00");
});

it("opens Pay after a dish is taken off a discounted Counter order whose sum cannot be read back", async () => {
  const { el, api, screen, button, pay } = await counter({ dishes: [product, steak] });
  screen().store.removeLine(1);
  await flush(el, 6);
  vi.mocked(api.retrieveWorkingOrder).mockRejectedValue(new Error("offline"));
  pastEarlyPress();
  button().click();
  await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("15.00");
  expect(api.updateWorkingOrder).toHaveBeenCalledOnce();
  await closeBillPay(el);
  expect(pay()).toBe("Pay");
  expect(screen().store.editsLocked).toBe(false);
});

it.each(["setKitchenNote", "updateWorkingOrder"] as const)(
  "saves a dish added while a discounted Counter order waits for %s at the next press",
  async (call) => {
    const { el, api, add, screen, button, pay } = await counter({ dishes: [product, steak] });
    screen().store.removeLine(1);
    screen().store.kitchenNote = "No salt";
    const held = holdNext(api[call]);
    pastEarlyPress();
    button().click();
    await held.asked;
    await add();
    held.release();
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("15.00");
    await closeBillPay(el);
    expect(screen().store.lines).toHaveLength(2);
    expect(pay()).toBe("Pay");
    pastEarlyPress();
    button().click();
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("30.00");
    expect(api.updateWorkingOrder).toHaveBeenCalledTimes(2);
    await closeBillPay(el);
  },
);

it("shows the box's sum again once a discounted Counter order is switched to takeaway", async () => {
  const { el, api, screen, pay } = await counter();
  emit(screen(), "dining-change", { dining: "takeaway" });
  await expect.poll(() => vi.mocked(api.switchDining!).mock.calls.length).toBe(1);
  await expect.poll(() => screen().store.revision).toBe(5);
  await flush(el, 6);
  expect(pay()).toBe("Pay €15.00");
});

it("keeps a new dish unsaved when a discounted Counter order is switched to takeaway", async () => {
  const { el, add, screen, pay } = await counter();
  await add();
  emit(screen(), "dining-change", { dining: "takeaway" });
  await expect.poll(() => screen().store.revision).toBe(5);
  await flush(el, 6);
  expect(screen().store.dirty).toBe(true);
  expect(pay()).toBe("Pay");
});

it("shows the box's sum again once a sent discounted Counter order's new dish is sent", async () => {
  const { el, api, add, button, pay, totalLine } = await counter({ sent: true });
  await add();
  pastEarlyPress();
  button().click();
  await flush(el, 6);
  expect(dialog(el)).toBeNull();
  expect(api.sendCounterRound).not.toHaveBeenCalled();
  expect(pay()).toBe("Pay");
  emit(screenOf(el), "place-order");
  await expect.poll(pay).toBe("Pay €30.00");
  expect(api.sendCounterRound).toHaveBeenCalledOnce();
  expect(totalLine()).toBe("€30.00");
});

it.each([
  ["discounted", [half], "€30.00"],
  ["undiscounted", [], "€60.00"],
] as const)(
  "shows the box's sum once Move has saved a sent %s Counter order's new dish",
  async (_, held, sum) => {
    const { el, api, add, pay, totalLine, discount } = await counter({
      sent: true,
      discounts: [...held],
    });
    await add();
    const move = vi.fn();
    emit(screenOf(el), "park-order", { move });
    await expect.poll(() => move.mock.calls.length).toBe(1);
    expect(api.sendCounterRound).toHaveBeenCalledExactlyOnceWith(
      ID,
      expect.objectContaining({ saveOnly: true }),
    );
    await expect.poll(pay).toBe(`Pay ${sum}`);
    expect(totalLine()).toBe(sum);
    if (held.length > 0) expect(discount()).toBe(`−\u2060${sum}`);
  },
);

it("keeps saying Pay alone when another till changed the sent order before its new total was read", async () => {
  const { el, api, box, add, pay } = await counter({ sent: true });
  await add();
  const held = holdNext(api.retrievePlacedOrder);
  const move = vi.fn();
  emit(screenOf(el), "park-order", { move });
  await held.asked;
  await expect.poll(() => move.mock.calls.length).toBe(1);
  Object.assign(box, { revision: box.revision + 1, products: [...box.products, steak] });
  held.release();
  await flush(el, 6);
  expect(pay()).toBe("Pay");
});

it.each([
  ["the dishes alone with a discount", [half], "2 dishes"],
  ["the dishes and their sum with none", [], "2 dishes · €60.00"],
] as const)("gives %s where a changed order asks where it goes", async (_, held, words) => {
  const { el, add, screen } = await counter({ discounts: [...held], unplaced: true });
  await add();
  emit(screen(), "place-order");
  const sheet = () => el.shadowRoot!.querySelector("till-order-destination")?.shadowRoot;
  await expect.poll(() => text(sheet()?.querySelector("wt-step-sheet > p"))).toBe(words);
});

it("drops the sum left to pay on a part-paid discounted order holding a new dish, its payments unread", async () => {
  const { add, pay, screen } = await counter({ paid: "5.00", balanceUnread: true });
  const rest = () => text(screen().shadowRoot!.querySelector("[data-counter-bill-payments]"));
  expect(rest()).toBe("€10.00 to pay");
  await add();
  expect(pay()).toBe("Pay");
  expect(rest()).toBe("");
});

it.each([
  ["Pay alone", [half], "Pay"],
  ["the sum with no discount", [], "Pay €60.00"],
] as const)("says %s in the check Pay asks before it saves a new dish", async (_, held, words) => {
  const { el, api, add, button } = await counter({ discounts: [...held], asksDining: true });
  await add();
  pastEarlyPress();
  button().click();
  const check = () => el.shadowRoot!.querySelector("till-late-send-dialog")?.check;
  await expect.poll(() => check()?.heading).toBe(words);
  expect(check()!.action).toBe(words);
  expect(api.updateWorkingOrder).not.toHaveBeenCalled();
});

it("keeps the sum of a Counter order with no discount when a dish is added", async () => {
  const { add, pay, heading } = await counter({ discounts: [] });
  expect(pay()).toBe("Pay €30.00");
  await add();
  expect(pay()).toBe("Pay €60.00");
  expect(heading()).toBe("No. 7 · €60.00");
});

it("shows only what is paid on a sent, part-paid, discounted Counter order holding a new dish", async () => {
  const { add, pay, totals } = await counter({ sent: true, paid: "5.00" });
  expect(totals()).toEqual(["€15.00", "€5.00", "€10.00"]);
  await add();
  expect(pay()).toBe("Pay");
  expect(totals()).toEqual(["€5.00"]);
});

it("hides the Total line of a sent discounted Counter order while it holds a new dish", async () => {
  const { add, pay, totalLine } = await counter({ sent: true });
  expect(totalLine()).toBe("€15.00");
  await add();
  expect(pay()).toBe("Pay");
  expect(totalLine()).toBeNull();
});

it.each([
  ["no sum with a discount", [half], "2 new"],
  ["the sum with none", [], "2 new · +€60.00"],
] as const)("gives the phone menu's Order button %s", async (_, held, words) => {
  await pageAt(390, 844);
  const { el, add, screen } = await counter({ discounts: [...held] });
  screen().openOrderMenu();
  await flush(el, 6);
  await add();
  expect(text(screen().shadowRoot!.querySelector("[data-menu-foot-new]"))).toBe(words);
});

import { afterEach, expect, it, vi } from "vitest";
import { formatMoney } from "@waitron/shared";
import { page, userEvent } from "vitest/browser";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { balanceOf, cardPaymentOf } from "../../test/bill-pay-app.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, mountWidget, servedMenus } from "../widgets/test-helpers.js";
import { heldMenu } from "../till-app-discounts.test-helpers.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import "./till-counter-screen.js";
import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

const originalLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const dish: TillProduct = {
  id: "croquetas",
  menuId: "lunch",
  name: "Croquettes",
  customerName: { es: "House croquettes" },
  pricingUnit: "each",
  unitPrice: "7.80",
  category: null,
  allergens: null,
};

const waiting: CounterWaitingOrder = {
  items: [],
  id: "waiting-11",
  orderNumber: 11,
  label: "Ana",
  status: "settled",
  openedAt: "2026-10-16T10:00:00.000Z",
  settledAt: "2026-10-16T10:01:00.000Z",
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "7.80",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
  canHandOver: true,
  serviceMode: null,
  movableDishes: [],
};

function mount(over: Partial<TillCounterScreen> = {}) {
  setLocale("es-ES");
  const store = new WorkingOrderStore();
  store.addProduct(dish, "1");
  return mountWidget<TillCounterScreen>("till-counter-screen", {
    store,
    products: [dish],
    menus: servedMenus([{ id: "lunch", name: "Lunch", isDefault: true, versionId: "v1" }], []),
    ...over,
  });
}

it("offers a smaller unpaid Send before the primary Pay total on a pay-first counter", async () => {
  const { el } = await mount();
  expect(el.shadowRoot!.querySelector("till-menu-browser")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("till-basket")).not.toBeNull();
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  const pay = tender.shadowRoot!.querySelector('[data-foot="pay"]');
  expect(pay?.textContent).toContain("7,80");
  expect(pay?.getAttribute("variant")).toBe("primary");
  const send = tender.shadowRoot!.querySelector<HTMLElement>('[data-foot="send"]')!;
  expect(send).toBeVisible();
  expect(send.textContent?.trim()).toBe(t("action.send"));
  expect(send.getAttribute("variant")).toBe("secondary");
  expect(send.getBoundingClientRect().left).toBeLessThan(pay!.getBoundingClientRect().left);
  expect(pay!.getBoundingClientRect().width / send.getBoundingClientRect().width).toBeCloseTo(
    1.3,
    1,
  );
  const placed = vi.fn();
  el.addEventListener("place-order", placed);
  await userEvent.click(send);
  expect(placed).toHaveBeenCalledOnce();
  expect(el.shadowRoot!.querySelector("till-card-grid")).toBeNull();
});

it("keeps Send secondary beside the usual free order controls on a pay-first counter", async () => {
  const store = new WorkingOrderStore();
  store.addProduct({ ...dish, unitPrice: "0.00" }, "1");
  const { el } = await mount({ store, takesCash: true });
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  expect(tender.shadowRoot!.querySelector(".pay")).toBeVisible();
  const send = tender.shadowRoot!.querySelector('[data-foot="send"]')!;
  expect(send.getAttribute("variant")).toBe("secondary");
  expect(send.textContent?.trim()).toBe(t("action.send"));
});

it("keeps Send and its count primary on a pay-later counter", async () => {
  const { el } = await mount({ orderFlow: "ticket_then_pay", wide: true });
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  const pay = tender.shadowRoot!.querySelector('[data-foot="pay"]')!;
  const send = tender.shadowRoot!.querySelector('[data-foot="send"]')!;
  expect(pay.getAttribute("variant")).toBe("secondary");
  expect(send.getAttribute("variant")).toBe("primary");
  expect(send.textContent?.trim()).toBe(t("table.foot_send").replace("{n}", "1"));
  expect(send.getBoundingClientRect().width / pay.getBoundingClientRect().width).toBeCloseTo(
    1.3,
    1,
  );
});

it("shows a waiting order when no order is held, and removes the lists when both are empty", async () => {
  const { el } = await mount({
    store: new WorkingOrderStore(),
    counterWaiting: [waiting],
    selectedServiceZoneId: waiting.zoneId!,
    counterFloor: true,
  });
  const floor = el.shadowRoot!.querySelector("till-counter-floor")!.shadowRoot!;
  const list = floor.querySelector("till-counter-waiting");
  expect(list).not.toBeNull();
  await list!.updateComplete;
  expect(
    list!.shadowRoot!.querySelector('[data-waiting-order="waiting-11"]')!.textContent,
  ).toContain("Ana");
  el.counterWaiting = [];
  await el.updateComplete;
  expect(floor.querySelector("till-counter-waiting")).toBeNull();
  expect(floor.querySelector("till-held-orders")).toBeNull();
});

it("keeps Send out after part payment, shows the remaining amount and blocks Pay while busy", async () => {
  const { el } = await mount({ payRest: "7.80" });
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  const button = tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]");
  expect(el.shadowRoot!.querySelector("[data-counter-bill-payments]")!.textContent).toContain(
    "7,80",
  );
  expect(tender.shadowRoot!.querySelector('[data-foot="send"]')).toBeNull();
  expect(button).not.toBeNull();
  const seen = vi.fn();
  el.addEventListener("counter-bill-pay", seen);
  await userEvent.click(page.elementLocator(button!));
  expect(seen).toHaveBeenCalledOnce();
  expect(seen.mock.calls[0]![0].detail).toEqual({});
  expect(seen.mock.calls[0]![0].bubbles).toBe(true);
  expect(seen.mock.calls[0]![0].composed).toBe(true);
  el.busy = true;
  await el.updateComplete;
  await (button as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(button!.shadowRoot!.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
});

it("keeps Send available for new dishes on a pay-later round with a balance", async () => {
  const { el } = await mount({
    payRest: "2.80",
    orderFlow: "ticket_then_pay",
    stage: "collect",
    roundNumber: 11,
  });
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  const send = tender.shadowRoot!.querySelector('[data-foot="send"]')!;
  expect(send).toBeVisible();
  expect(send.shadowRoot!.querySelector("button")).toBeEnabled();
});

it("keeps Pay available while a partly paid order's balance loads", async () => {
  const { el } = await mount({ payRest: "2.80", overpaidBalance: undefined });
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;

  expect(tender.shadowRoot!.querySelector("[data-counter-pay]")).not.toBeNull();

  el.overpaidBalance = balanceOf({ total: "7.80", received: "5.00", outstanding: "2.80" });
  await el.updateComplete;
  const totals = el.shadowRoot!.querySelector("[data-bill-totals]");
  expect([...totals!.querySelectorAll("dd")].map((amount) => amount.textContent)).toEqual(
    ["7.80", "5.00", "2.80"].map((amount) => formatMoney(amount, currentLocale())),
  );
  expect(
    [...totals!.querySelectorAll("dt, dd")].map((cell) => getComputedStyle(cell).fontSize),
  ).toEqual(["14px", "14px", "14px", "14px", "22px", "22px"]);
  expect(tender.shadowRoot!.querySelector("[data-counter-pay]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-counter-bill-payments]")).toBeNull();

  el.overpaidBalance = { ...el.overpaidBalance, reserved: "1.00", outstanding: "1.80" };
  el.store.addProduct(dish, "1");
  await el.updateComplete;
  await tender.updateComplete;
  expect(tender.shadowRoot!.querySelector("[data-counter-pay]")?.textContent).toContain("9,60");

  el.store.removeLine(1);
  el.store.removeLine(0);
  el.store.addProduct({ ...dish, unitPrice: "6.00" }, "1");
  await el.updateComplete;
  await tender.updateComplete;
  expect(tender.shadowRoot!.querySelector("[data-counter-pay]")).toBeNull();
});

it("shows one live Counter balance while hiding settlement through the next balance read", async () => {
  const payment = cardPaymentOf({ applied: "18.60" });
  const store = new WorkingOrderStore();
  store.addProduct(dish, "1");
  store.markPersisted();
  const { el } = await mount({
    store,
    payRest: "-10.80",
    overpaidBalance: balanceOf({
      total: "7.80",
      received: "18.60",
      outstanding: "-10.80",
      overpaid: "10.80",
      payments: [payment],
    }),
    keepsTips: true,
  });
  const visible = page.elementLocator(el);
  const refund = visible.getByRole("button", { name: /Devolver/ });
  const tip = visible.getByRole("button", { name: /propina/ });
  expect(el.shadowRoot!.querySelector("till-total")).toBeNull();
  await expect.element(refund).toBeEnabled();

  el.store.addProduct(dish, "1");
  await el.updateComplete;
  const root = el.shadowRoot!;
  const amounts = () =>
    [...root.querySelectorAll("[data-bill-totals] dd")].map((amount) => amount.textContent);
  const localMoney = (amount: string) => formatMoney(amount, currentLocale());
  expect(amounts()).toEqual(["15.60", "18.60", "3.00"].map(localMoney));
  expect(
    [...root.querySelectorAll("[data-bill-totals] dt, [data-bill-totals] dd")].map(
      (cell) => getComputedStyle(cell).fontSize,
    ),
  ).toEqual(["14px", "14px", "14px", "14px", "22px", "22px"]);
  expect(root.querySelector("[data-overpaid]")).not.toBeNull();
  expect(root.querySelector("till-total, [data-give-back], [data-keep-as-tip]")).toBeNull();
  expect(root.querySelector(".bill-order-totals p")).toBeNull();

  el.store.addProduct({ ...dish, id: "exact", unitPrice: "3.00" }, "1");
  await el.updateComplete;
  expect(amounts()).toEqual(["18.60", "18.60"].map(localMoney));
  const tender = root.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  expect(tender.shadowRoot!.querySelector("[data-counter-pay]")).toBeNull();
  el.store.removeLine(el.store.lineCount - 1);

  const extra = { ...dish, id: "extra" };
  el.store.addProduct(extra, "1");
  await el.updateComplete;
  expect(amounts()).toEqual(["23.40", "18.60", "4.80"].map(localMoney));
  expect(root.querySelector("[data-overpaid]")).toBeNull();
  expect(root.querySelector("till-total, [data-give-back], [data-keep-as-tip]")).toBeNull();
  const pay = visible.getByRole("button", { name: /Cobrar 4,80/ });
  await expect.element(pay, { timeout: 2_000 }).toBeEnabled();
  const requested = vi.fn();
  el.addEventListener("counter-bill-pay", requested);
  pastEarlyPress();
  await pay.click();
  expect(requested).toHaveBeenCalledOnce();
  el.store.removeLine(1);

  el.store.markPersisted();
  el.overpaidBalance = undefined;
  await el.updateComplete;
  await expect.element(refund).not.toBeInTheDocument();

  el.payRest = "-3.00";
  el.overpaidBalance = balanceOf({
    total: "15.60",
    received: "18.60",
    outstanding: "-3.00",
    overpaid: "3.00",
    payments: [payment],
  });
  await expect.element(visible.getByRole("button", { name: /Devolver 3,00/ })).toBeEnabled();
  await expect.element(tip).toBeEnabled();
});

it("offers Retry and keeps Pay hidden when a known overpaid order's balance fails to load", async () => {
  const { el } = await mount({ payRest: "-5.00", overpaidBalance: null });
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;

  expect(tender.shadowRoot!.querySelector("[data-counter-pay]")).toBeNull();
  const retry = el.shadowRoot!.querySelector<HTMLElement>(
    ".bill-order-totals [data-first-read-failed] [data-first-read-retry]",
  );
  expect(retry?.textContent?.trim()).toBe("Reintentar");
});

const readAfterSend = balanceOf({ total: "7.80", received: "5.00", outstanding: "2.80" });
it.each([
  { when: "no other read has the payments", over: {}, offered: true },
  { when: "the sent order's read failed too", over: { sentBalance: null }, offered: true },
  { when: "the sent order's read has them", over: { sentBalance: readAfterSend }, offered: false },
  { when: "the read is under way", over: { overpaidBalance: undefined }, offered: false },
  { when: "no order is held", over: { payRest: null }, offered: false },
])("after an out-of-date sum, offers Retry: $offered when $when", async ({ over, offered }) => {
  const { el } = await mount({ payRest: undefined, overpaidBalance: null, ...over });
  const retry = el.shadowRoot!.querySelector(".bill-order-totals [data-first-read-retry]");
  expect(retry !== null).toBe(offered);
});

it("keeps a saved discount in the edited Counter total", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(dish, "1");
  store.markPersisted();
  store.markSaved(3);
  store.holdBoxTotal("7.02");
  const { el } = await mount({
    store,
    payRest: "-0.98",
    overpaidBalance: balanceOf({
      total: "7.02",
      received: "8.00",
      outstanding: "-0.98",
      overpaid: "0.98",
    }),
  });
  store.addProduct({ ...dish, id: "extra", unitPrice: "0.50" }, "1");
  await el.updateComplete;
  const root = el.shadowRoot!;
  const totals = root.querySelector("[data-bill-totals]")!;
  expect([...totals.querySelectorAll("dd")].map((amount) => amount.textContent)).toEqual(
    ["7.52", "8.00", "0.48"].map((amount) => formatMoney(amount, currentLocale())),
  );
  const tender = root.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  expect(tender.shadowRoot!.querySelector("[data-counter-pay]")).toBeNull();
});

it("leaves the sums a changed discounted order's payments and phone menu show to the box", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(dish, "1");
  store.markPersisted();
  store.markSaved(3);
  store.holdBoxTotal("3.90");
  const { el } = await mount({
    store,
    payRest: "0.00",
    canDefer: true,
    discounts: {
      discounts: [{ ...heldMenu, holds: "yes" }],
      nameOf: () => undefined,
      removing: null,
      counter: true,
    },
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-counter-bill-payments]")).not.toBeNull();
  store.addProduct({ ...dish, id: "extra" }, "1");
  await el.updateComplete;
  expect(root.querySelector("[data-counter-bill-payments]")).toBeNull();
  expect(root.querySelector("till-basket")!.canDefer).toBe(true);
  el.openOrderMenu();
  await el.updateComplete;
  expect(root.querySelector("[data-menu-foot-new]")!.textContent).not.toContain("€");
  el.overpaidBalance = balanceOf({ total: "3.90", received: "1.00", outstanding: "2.90" });
  await el.updateComplete;
  expect(root.querySelectorAll("[data-bill-totals] dd")).toHaveLength(1);
  el.stage = "collect";
  await el.updateComplete;
  expect(root.querySelector("till-tender-pay")!.shadowRoot!.querySelector(".pay-label")).toBeNull();
});

it("offers Pay when the current balance supersedes a held list that said the order was overpaid", async () => {
  const store = new WorkingOrderStore();
  store.addProduct({ ...dish, unitPrice: "90.00" }, "1");
  store.markPersisted();
  const { el } = await mount({
    store,
    payRest: "-5.00",
    overpaidBalance: balanceOf({ total: "90.00", received: "90.00", outstanding: "0.00" }),
  });
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;

  expect(el.shadowRoot!.querySelector("[data-overpaid]")).toBeNull();
  expect(tender.shadowRoot!.querySelector("[data-counter-pay]")).not.toBeNull();
});

it("opens one Counter Pay window without a Park button", async () => {
  const { el } = await mount();
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  const pay = tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]");
  expect(pay).not.toBeNull();
  expect(tender.shadowRoot!.querySelector(".pay-card")).toBeNull();
  expect(tender.shadowRoot!.querySelector(".pay")).toBeNull();
  expect(page.getByRole("button", { name: t("action.hold"), exact: true }).query()).toBeNull();
  const seen = vi.fn();
  el.addEventListener("counter-bill-pay", seen);
  await userEvent.click(page.elementLocator(pay!));
  expect(seen.mock.calls[0]![0].detail).toEqual({});
});

it("passes the separate-machine capability to a counter collecting with a reader", async () => {
  const { el } = await mount({
    cardProvider: "sumup_cloud",
    takesManualCard: true,
    stage: "collect",
    orderFlow: "ticket_then_pay",
  });
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  expect(tender.shadowRoot!.querySelector(".pay-manual-card")).not.toBeNull();
  el.takesManualCard = false;
  await el.updateComplete;
  await tender.updateComplete;
  expect(tender.shadowRoot!.querySelector(".pay-manual-card")).toBeNull();
});

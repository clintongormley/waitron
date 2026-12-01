import { afterEach, describe, expect, it } from "vitest";
import type { BillSetMenuState } from "@waitron/shared";
import { es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { bill } from "../../test/set-menu-widgets.js";
import "./till-counter-screen.js";
import type { TillCounterScreen } from "./till-counter-screen.js";

afterEach(cleanupWidgets);

const formed = bill;
const none: BillSetMenuState = { ...bill, setMenus: [], dishes: [] };

async function mountTakeaway(setMenuBill: BillSetMenuState) {
  const store = new WorkingOrderStore();
  store.loadFrom("counter-bill", [], undefined, 1, undefined, "takeaway");
  return mountWidget<TillCounterScreen>("till-counter-screen", { store, setMenuBill });
}

const notes = (el: TillCounterScreen) =>
  Array.from(el.shadowRoot!.querySelectorAll(".total-cell [data-not-cheapest]"), (note) =>
    note.textContent!.trim(),
  );

describe.each([
  ["en-GB", "set menus formed", formed, "These set menus may not be the cheapest for this bill."],
  ["es-ES", "set menus formed", formed, es["set_menu.not_cheapest"]],
  ["en-GB", "no set menus formed", none, "Set menus might make this bill cheaper."],
  ["es-ES", "no set menus formed", none, es["set_menu.none_maybe_cheaper"]],
] as const)("Counter total in %s, %s", (locale, _case, state, text) => {
  it("says the bill may not be at its cheapest when the server's search stopped early", async () => {
    const originalLocale = currentLocale();
    try {
      setLocale(locale);
      const { el } = await mountTakeaway({ ...state, exact: false });
      expect(notes(el)).toEqual([text]);
    } finally {
      setLocale(originalLocale);
    }
  });

  it("says nothing once the server proves the cheapest", async () => {
    const originalLocale = currentLocale();
    try {
      setLocale(locale);
      const { el } = await mountTakeaway({ ...state, exact: false });
      el.setMenuBill = { ...state, exact: true };
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-not-cheapest]")).toBeNull();
      expect(el.shadowRoot!.textContent).not.toContain(text);
    } finally {
      setLocale(originalLocale);
    }
  });
});

it("says nothing when the Counter has no set-menu answer", async () => {
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store: new WorkingOrderStore(),
  });
  expect(el.shadowRoot!.querySelector("[data-not-cheapest]")).toBeNull();
});

it.each([
  ["order", "0.00"],
  ["collect", "4.00"],
] as const)(
  "keeps a set-menu order in the Pay panel at %s with total %s",
  async (stage, unitPrice) => {
    const store = new WorkingOrderStore();
    const product = { id: "dish", name: "Dish", unitPrice, category: null, allergens: null };
    store.loadFrom("set-menu", [
      { product, quantity: "1", setMenuId: "daily", workingOrderLineId: "dish" },
    ]);
    const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
      store,
      stage,
      paymentWindow: false,
      orderFlow: "ticket_then_pay",
    });
    const pay = el.shadowRoot!.querySelector("till-tender-pay")!;
    await pay.updateComplete;
    expect(pay.shadowRoot!.querySelector("[data-counter-pay]")).not.toBeNull();
    expect(pay.shadowRoot!.querySelector(".pay, .pay-card")).toBeNull();
  },
);

async function mountPricedMenu(price: string, payRest: string | null = null) {
  const store = new WorkingOrderStore();
  const product = { id: "dish", name: "Dish", unitPrice: "0.00", category: null, allergens: null };
  store.loadFrom("set-menu", [
    { product, quantity: "1", setMenuId: "daily", workingOrderLineId: "dish" },
  ]);
  const setMenuBill: BillSetMenuState = {
    ...bill,
    copies: [{ ...bill.copies[0]!, priceCents: Math.round(Number(price) * 100) }],
    setMenus: [bill.setMenus[0]!],
    dishes: [{ ...bill.dishes[0]!, lineId: "dish", priceCents: 0 }],
  };
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store,
    setMenuBill,
    payRest,
    fullInvoices: true,
  });
  const pay = el.shadowRoot!.querySelector("till-tender-pay")!;
  await pay.updateComplete;
  expect(Number(store.total)).toBe(0);
  return pay.shadowRoot!;
}

it.each([
  ["14.00", true],
  ["0.00", false],
] as const)(
  "offers Full invoice on a set menu at %s whose dishes add nothing: %s",
  async (price, offered) => {
    const pay = await mountPricedMenu(price);
    expect(pay.querySelector("[data-counter-pay]")!.textContent).toContain(price);
    expect(pay.querySelector("[data-full-invoice]") !== null).toBe(offered);
  },
);

it("keeps Full invoice on a priced set menu whatever is left to pay", async () => {
  const pay = await mountPricedMenu("14.00", "0.00");
  expect(pay.querySelector("[data-full-invoice]")).not.toBeNull();
});

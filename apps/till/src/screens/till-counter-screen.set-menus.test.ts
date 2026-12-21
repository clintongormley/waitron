import { afterEach, describe, expect, it } from "vitest";
import type { BillSetMenuState } from "@waitron/shared";
import { es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import {
  cleanupWidgets,
  counterInvoiceAction,
  mountWidget,
  pageAt,
  resetPage,
  servedMenus,
} from "../widgets/test-helpers.js";
import { burgerLine } from "../../test/sent-row-fixtures.js";
import { bill, daily, seaBass } from "../../test/set-menu-widgets.js";
import type { TillMenuBrowser } from "../widgets/menu-browser.js";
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
    const basket = el.shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    expect(basket.shadowRoot!.querySelector(".product-name")?.textContent).toBe("Dish");
    expect(basket.shadowRoot!.querySelector(".line .qty")).toBeNull();
    expect(pay.shadowRoot!.querySelector("[data-counter-pay]")).toHaveProperty("disabled", false);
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
  return { pay: pay.shadowRoot!, el };
}

it.each([
  ["14.00", true],
  ["0.00", false],
] as const)(
  "offers Full invoice on a set menu at %s whose dishes add nothing: %s",
  async (price, offered) => {
    const { pay, el } = await mountPricedMenu(price);
    expect(pay.querySelector("[data-counter-pay]")!.textContent).toContain(price);
    expect(counterInvoiceAction(el) !== null).toBe(offered);
  },
);

it("keeps Full invoice on a priced set menu whatever is left to pay", async () => {
  const { el } = await mountPricedMenu("14.00", "0.00");
  expect(counterInvoiceAction(el)).not.toBeNull();
});

it("offers Counter Full invoice only in the order controls and disables it while they are busy", async () => {
  const { el } = await mountPricedMenu("14.00");
  el.orderFlow = "ticket_then_pay";
  el.stage = "collect";
  await el.updateComplete;
  expect(counterInvoiceAction(el)).toBeNull();

  el.orderFlow = "prepay";
  await el.updateComplete;
  expect(counterInvoiceAction(el)?.disabled).toBe(false);
  for (const flag of ["busy", "payHeld", "orderInFlight"] as const) {
    el[flag] = true;
    await el.updateComplete;
    expect(counterInvoiceAction(el)?.disabled, flag).toBe(true);
    el[flag] = false;
  }
  await el.updateComplete;
  expect(counterInvoiceAction(el)?.disabled).toBe(false);
});

describe("a Counter order that started a set menu during Lunch, after Lunch ends", () => {
  const lunch = {
    ...servedMenus([{ id: "lunch", name: "Lunch", isDefault: true, versionId: "lunch" }], [])[0]!,
    structure: { members: [{ kind: "set_menu" as const, menuId: daily.menuId, name: daily.name }] },
    endedPeriodName: "Lunch",
  };
  const noPeriod = {
    open: false,
    zoneOpen: true,
    periodName: null,
    periodOccurrenceKey: null,
    keepOpen: null,
    closedZoneName: null,
  };

  async function mountAfterLunch(menu: typeof lunch & { until?: string }) {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
      store,
      service: noPeriod,
      menus: [menu],
      selectedMenuId: "lunch",
      menuSelectionRequired: true,
      setMenuBill: bill,
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
    });
    return { el, store };
  }

  it("offers its set menu from Lunch's menu still offered, and a course is picked", async () => {
    const until = new Date(Date.now() + 60 * 60_000).toISOString();
    const { el, store } = await mountAfterLunch({ ...lunch, until });
    const browser = el.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!;
    await browser.updateComplete;
    expect(browser.setMenuCopies.map(({ copy }) => copy.menuId)).toEqual([daily.menuId]);
    const entry = [
      ...browser.shadowRoot!.querySelectorAll<HTMLElement>(
        '[data-region="structure"] wt-button[data-kind="set_menu"]',
      ),
    ].find((button) => button.querySelector(".name")?.textContent?.trim() === daily.name);
    expect(entry).toBeDefined();
    entry!.click();
    await browser.updateComplete;
    const folder = browser.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("till-set-menu-folder")!;
    await folder.updateComplete;
    const soup = [...folder.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].find((button) =>
      button.textContent!.includes("Soup"),
    )!;
    soup.click();
    await el.updateComplete;
    expect(store.lines.map((line) => [line.product.name, line.setMenuId])).toEqual([
      ["Soup", daily.menuId],
    ]);
  });

  it("offers no set menu once Lunch's menu is no longer offered", async () => {
    const { el } = await mountAfterLunch(lunch);
    expect(el.shadowRoot!.querySelector("till-menu-browser")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(daily.name);
  });
});

it("keeps an ordinary pick included in the saved menu when adding another dish", async ({
  onTestFinished,
}) => {
  onTestFinished(() => resetPage());
  await pageAt(390, 844);
  const name = "Daily menu from the kitchen garden and the morning market";
  const store = new WorkingOrderStore();
  const product = { id: "hake", name: "Hake", unitPrice: "0.00", category: null, allergens: null };
  const fish = { product, quantity: "1", workingOrderLineId: "fish" };
  store.loadFrom("set-menu", [fish], undefined, 4);
  const fishLine = { ...burgerLine("fish", 1), name: "Hake", productId: "hake" };
  const listed = { ...fishLine, sentAt: null, firedAt: null };
  const lines = [{ ...listed, unitPriceGross: "0.00", listUnitPriceGross: "21.50" }];
  store.addProduct({ ...product, id: "tea", name: "Tea", unitPrice: "2.00" }, "1");
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store,
    storedLines: { orderId: "set-menu", revision: 4, lines },
    setMenuBill: {
      ...bill,
      copies: [{ ...bill.copies[0]!, name }],
      setMenus: [bill.setMenus[0]!],
      dishes: [{ ...bill.dishes[0]!, lineId: "fish", productId: "hake", priceCents: 0 }],
    },
  });
  const pay = el.shadowRoot!.querySelector("till-tender-pay")!;
  await pay.updateComplete;
  expect(pay.shadowRoot!.querySelector("[data-counter-pay]")!.textContent).toContain("16.00");
  const basket = el.shadowRoot!.querySelector("till-basket")!;
  await basket.updateComplete;
  const prices = basket.shadowRoot!.querySelectorAll(".row-price");
  expect(Array.from(prices, (node) => node.textContent)).toEqual([`in ${name}`, "€2.00"]);
  await document.fonts.ready;
  const price = prices[0] as HTMLElement;
  expect(price.offsetWidth).toBeGreaterThan(0);
  expect(price.offsetWidth).toBeLessThan(195);
  expect(price.scrollWidth).toBeLessThanOrEqual(price.clientWidth + 1);
  store.setLineQuantity(0, "2");
  await el.updateComplete;
  await basket.updateComplete;
  expect(basket.shadowRoot!.querySelector(".row-price")?.textContent).toBe("Was €43.00 €0.00");
  store.setLineQuantity(0, "1");
  await el.updateComplete;
  await basket.updateComplete;
  basket.shadowRoot!.querySelector<HTMLElement>('[data-draft-row="0"]')!.click();
  await el.updateComplete;
  const facts = el.shadowRoot!.querySelector("[data-draft-open] wt-dish-facts")!;
  expect(facts.shadowRoot!.querySelector("[part=subtitle]")?.textContent).toContain(`in ${name}`);
  basket.compactRows = false;
  await basket.updateComplete;
  expect(basket.shadowRoot!.querySelector(".line-total")?.textContent).toBe(`in ${name}`);
});

it("adds two saved Sirloin supplements before, during and after unfolding", async () => {
  const store = new WorkingOrderStore();
  const ids = ["sent-sirloin", "second"];
  const steak = { ...seaBass.product, id: "sirloin", menuItemId: "steak", name: "Sirloin" };
  const product = { ...steak, unitPrice: "5.00" };
  store.loadFrom("parked", [
    { product, quantity: "2", workingOrderLineId: ids[0], portionLineIds: ids },
  ]);
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store,
    setMenuBill: {
      ...bill,
      setMenus: bill.setMenus.slice(0, 2),
      dishes: [...bill.dishes, { ...bill.dishes[0]!, lineId: "second", setMenuLineId: "daily-2" }],
    },
  });
  const basket = el.shadowRoot!.querySelector("till-basket")!;
  const amounts = async () => {
    await el.updateComplete;
    await basket.updateComplete;
    return Array.from(
      basket.shadowRoot!.querySelectorAll(".row-price"),
      (node) => node.textContent,
    );
  };
  expect.soft(await amounts()).toEqual(["+€10.00"]);
  basket.querySelector<HTMLElement>("[data-split-draft-line]")!.click();
  expect(await amounts()).toEqual(["+€5.00", "+€5.00"]);
  const fold = basket.querySelector<HTMLElement>("[data-fold-draft-family]")!;
  expect.soft(fold.querySelector(".row-price")!.textContent).toBe("+€10.00");
  fold.click();
  expect(await amounts()).toEqual(["+€10.00"]);
  store.setLineQuantity(0, "1");
  expect(await amounts()).toEqual(["+€5.00"]);
});

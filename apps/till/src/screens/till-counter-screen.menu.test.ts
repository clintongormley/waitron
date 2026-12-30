import { line } from "../../test/bill-pay-app.js";
import { bill } from "../../test/set-menu-widgets.js";
import { heldSummary } from "../../test/till-app-shared.js";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney, UNDECLARED_DIET } from "@waitron/shared";
import { WorkingOrderStore } from "../state/working-order.js";
import {
  cleanupWidgets,
  counterInvoiceAction,
  counterTicketMenu,
  mountWidget,
  pickerCancel,
  servedMenus,
} from "../widgets/test-helpers.js";
import { catalanOrderEntry } from "../i18n/strings/order.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./till-counter-screen.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import type { TillMenuBrowser } from "../widgets/menu-browser.js";
import type { OfferedModifier } from "../api/client.js";
import { sellingValuesOf, type TillProduct, type TillZoneMenu } from "../api/menu-api.js";
afterEach(cleanupWidgets);

function dish(key: string, name: string, menuId: string, extra: Partial<TillProduct> = {}) {
  return {
    id: `p-${key}`,
    productId: `p-${key}`,
    menuItemId: `mi-${menuId}-${key}`,
    menuId: menuId,
    available: true,
    name,
    unitPrice: "2.00",
    category: null,
    allergens: null,
    ...extra,
  } satisfies TillProduct;
}

const vegan = { diet: UNDECLARED_DIET, dietaryDeclarations: ["vegan"] };
const meaty = { diet: UNDECLARED_DIET, dietaryDeclarations: ["no_fish"] };

const salad = dish("salad", "Salad", "lunch", vegan);
const steak = dish("steak", "Steak", "lunch", meaty);
const wine = dish("wine", "Wine", "drinks", vegan);
const beer = dish("beer", "Beer", "drinks", vegan);

/** With `chosen`, the menu's shortcuts are both its dishes; without, it has none. */
function served(id: string, products: TillProduct[], chosen: boolean, isDefault = false) {
  // The meat dish sits alone in its own section, so a lens that hides it empties the section.
  const [first, second] = products.map((each) => ({
    id: each.menuItemId!,
    menuId: id,
    productId: each.productId!,
  }));
  const menu = { id, name: id, isDefault, versionId: `${id}-v1` };
  return servedMenus([menu], [first!, { ...second!, section: `${id} mains` }], {
    shortcuts: chosen,
  })[0]! satisfies TillZoneMenu;
}

const lunchMenu = served("lunch", [salad, steak], true, true);
const drinksMenu = served("drinks", [wine, beer], false);

async function mountBrowser(props: Partial<TillCounterScreen> = {}) {
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store: new WorkingOrderStore(),
    menus: [lunchMenu, drinksMenu],
    products: [salad, steak, wine, beer],
    selectedMenuId: "lunch",
    ...props,
  });
  const browser = () => el.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!;
  await browser().updateComplete;
  return { el, browser };
}

function shownNames(browser: TillMenuBrowser, region: string): string[] {
  return [
    ...browser.shadowRoot!.querySelectorAll(`[data-region="${region}"] wt-button[data-kind] .name`),
  ].map((name) => name.textContent!.trim());
}

it("keeps the stopped main price when the staff menu stays open after Lunch", async () => {
  const special = dish("salad", "Salad", "drinks", { unitPrice: "6.00" });
  const ended = { endedPeriodName: "Lunch", periodName: "Lunch", pricingMenuId: "lunch" };
  const main = { ...lunchMenu, ...ended, orderable: false, stopped: [salad] };
  const staff = {
    ...served("drinks", [special, beer], false),
    ...ended,
    audience: "staff" as const,
    held: "Lunch",
  };
  const { el, browser } = await mountBrowser({
    selectedMenuId: "drinks",
    menus: [staff, main],
    products: [special, beer, salad, steak],
  });
  const root = browser().shadowRoot!;
  const price = formatMoney("2.00", currentLocale());
  expect.soft(root.querySelector('[data-region="structure"] .price')!.textContent).toBe(price);
  const input = root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
  input.value = "salad";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await browser().updateComplete;
  const hit = root.querySelector<HTMLElement>('[data-region="results"] .tile')!;
  expect.soft(hit.querySelector(".price")!.textContent).toBe(price);
  hit.click();
  await browser().updateComplete;
  expect(el.store.lines[0]!.product).toMatchObject({
    menuItemId: salad.menuItemId,
    unitPrice: "2.00",
  });
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "offers Move and Cancel order last on the open order in %s",
  async (locale) => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale(locale);
    const store = new WorkingOrderStore();
    store.addProduct(salad, "1");
    const { el } = await mountBrowser({ store });
    const menu = counterTicketMenu(el);
    await menu.updateComplete;
    expect([...menu.querySelectorAll("wt-menu-row")].slice(-2).map((row) => row.label)).toEqual([
      catalanOrderEntry["held.move_to_table"],
      catalanOrderEntry["counter.cancel_order"],
    ]);
    let discarded = "";
    el.addEventListener("discard-order", (event) => (discarded = (event as CustomEvent).detail.id));
    menu.shadowRoot!.querySelector("button")!.focus();
    await userEvent.keyboard("{Enter}");
    await slidIn(actionSheetPart(menu.shadowRoot!));
    menu.style.setProperty("--wt-color-danger", "rgb(1, 2, 3)");
    const discard = menu.querySelector('[data-action="discard"]')!;
    expect(getComputedStyle(discard).color).toBe("rgb(1, 2, 3)");
    expect(getComputedStyle(discard.querySelector("wt-menu-row")!).color).toBe(
      getComputedStyle(discard).color,
    );
    for (
      let i = 0;
      i < menu.querySelectorAll("[data-row-choice]").length && !discard.matches(":focus");
      i++
    )
      await userEvent.keyboard("{Tab}");
    expect(discard.matches(":focus")).toBe(true);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => discarded).toBe(store.id);
  },
);

it("offers cancellation after a rename only while every saved dish and extra is unsent", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom(
    "wo-1",
    [{ product: salad, quantity: "1", workingOrderLineId: "dish" }],
    "Alex",
    2,
  );
  const { el } = await mountBrowser({ store, heldOrders: [heldSummary] });
  const dish = line({ id: "dish", lineNo: 1, sentAt: null, firedAt: null, state: null });
  const saved = { orderId: store.id, revision: 1, lines: [dish] };
  async function offered() {
    await el.updateComplete;
    await el.shadowRoot!.querySelector("till-basket")!.updateComplete;
    return !!counterTicketMenu(el).querySelector('[data-action="discard"]');
  }
  expect(await offered()).toBe(false);
  el.storedLines = { ...saved, orderId: "other" };
  expect(await offered()).toBe(false);
  el.storedLines = saved;
  expect(await offered()).toBe(true);
  el.storedLines = {
    ...saved,
    lines: [dish, { ...dish, id: "extra", lineNo: 2, parentLineNo: 1, state: "queued" }],
  };
  expect(await offered()).toBe(false);
  el.storedLines = { ...saved, lines: [{ ...dish, firedAt: heldSummary.openedAt }] };
  expect(await offered()).toBe(false);
  el.storedLines = { ...saved, lines: [{ ...dish, sentAt: heldSummary.openedAt }] };
  expect(await offered()).toBe(false);
});

it("ignores the send time only on a Counter set-menu charge", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom("wo-1", [{ product: salad, quantity: "1", workingOrderLineId: "dish" }]);
  const charge = line({
    id: bill.setMenus[0]!.lineId,
    sentAt: heldSummary.openedAt,
    firedAt: null,
    state: null,
  });
  const { el } = await mountBrowser({
    store,
    heldOrders: [heldSummary],
    setMenuBill: bill,
    storedLines: {
      orderId: store.id,
      revision: 0,
      lines: [charge, line({ id: "dish", lineNo: 2, sentAt: null, firedAt: null, state: null })],
    },
  });
  const action = () => counterTicketMenu(el).querySelector('[data-action="discard"]');
  expect(action()).toBeTruthy();
  el.heldOrders = [{ ...heldSummary, partyId: "party" }];
  await el.updateComplete;
  await el.shadowRoot!.querySelector("till-basket")!.updateComplete;
  expect(action()).toBeNull();
});

describe("fixed Counter menu browser", () => {
  it("keeps the menu available while a closed zone still has a running period", async () => {
    const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
      store: new WorkingOrderStore(),
      menus: [lunchMenu],
      products: [salad, steak],
      selectedMenuId: "lunch",
      service: {
        open: true,
        zoneOpen: false,
        periodName: "Lunch",
        periodOccurrenceKey: '["department","2026-10-12","Lunch","08:00"]',
        keepOpen: null,
        closedZoneName: null,
      },
    });
    const closedMenu = el.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser");
    expect(closedMenu).not.toBeNull();
    await closedMenu!.updateComplete;
    expect(shownNames(closedMenu!, "shortcuts")).toEqual(["Salad", "Steak"]);
    expect(el.shadowRoot!.querySelector("[data-zone-closed]")).toBeNull();
    el.service = {
      open: true,
      zoneOpen: true,
      periodName: "Lunch",
      periodOccurrenceKey: '["department","2026-10-12","Lunch","08:00"]',
      keepOpen: null,
      closedZoneName: null,
    };
    await el.updateComplete;
    const browser = el.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!;
    expect(browser).not.toBeNull();
    await browser.updateComplete;
    expect(shownNames(browser, "shortcuts")).toEqual(["Salad", "Steak"]);
  });

  it.each([
    { when: "the zone is closed", zoneOpen: false, customItem: true, stage: "order" },
    { when: "the device cannot serve the zone", zoneOpen: true, customItem: false, stage: "order" },
    { when: "the till is collecting payment", zoneOpen: true, customItem: true, stage: "collect" },
  ] as const)(
    "omits Custom item after last orders when $when",
    async ({ zoneOpen, customItem, stage }) => {
      const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
        store: new WorkingOrderStore(),
        stage,
        customItem,
        menus: [{ ...lunchMenu, orderable: false }],
        service: {
          open: true,
          zoneOpen,
          periodName: "Lunch",
          periodOccurrenceKey: '["department","2026-10-12","Lunch","08:00"]',
          keepOpen: null,
          closedZoneName: zoneOpen ? null : "Terrace",
        },
      });
      expect(el.shadowRoot!.querySelector("[data-last-orders-ended]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector('[data-kind="custom_item"]')).toBeNull();
    },
  );

  it("shows the selected menu, only that menu's products, and hands it the store", async () => {
    const store = new WorkingOrderStore();
    const { browser } = await mountBrowser({ store });
    expect(browser().menu).toBe(lunchMenu);
    expect(browser().products).toEqual([salad, steak]);
    expect(browser().store).toBe(store);
    expect(shownNames(browser(), "shortcuts")).toEqual(["Salad", "Steak"]);
  });

  it("a dish already in the basket wears its count on its tile, and a new line updates it", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(salad, "2");
    store.addProduct(steak, "1");
    const { el, browser } = await mountBrowser({ store });
    const count = (name: string) => {
      const tile = [
        ...browser().shadowRoot!.querySelectorAll<HTMLElement>(
          '[data-region="shortcuts"] wt-button.tile',
        ),
      ].find((each) => each.querySelector(".name")?.textContent?.trim() === name)!;
      const badge = tile.querySelector<HTMLElement & { count: number }>("[data-in-order-count]");
      return badge ? badge.count : null;
    };
    expect(count("Salad")).toBe(2);
    expect(count("Steak")).toBe(1);
    store.addProduct(steak, "1");
    await el.updateComplete;
    await browser().updateComplete;
    expect(count("Steak")).toBe(2);
  });

  it("words a tile's count as items in the basket, not as unsent, on a placed order too", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(salad, "2");
    store.addProduct(steak, "1");
    const { browser } = await mountBrowser({
      store,
      orderFlow: "ticket_then_pay",
      stage: "collect",
    });
    const words = (name: string) =>
      [
        ...browser().shadowRoot!.querySelectorAll<HTMLElement>(
          '[data-region="shortcuts"] wt-button.tile',
        ),
      ]
        .find((each) => each.querySelector(".name")?.textContent?.trim() === name)!
        .querySelector(".in-order-words")!
        .textContent!.trim();
    expect(words("Salad")).toBe(`, ${t("order_counts.items").replace("{n}", "2")}`);
    expect(words("Steak")).toBe(`, ${t("order_counts.items_one")}`);
  });

  it("switching menus shows the other menu with its own Device Home Page", async () => {
    const { el, browser } = await mountBrowser();
    el.selectedMenuId = "drinks";
    await el.updateComplete;
    await browser().updateComplete;
    expect(browser().menu).toBe(drinksMenu);
    expect(browser().products).toEqual([wine, beer]);
    // Drinks' Device Home Page holds no shortcuts.
    expect(shownNames(browser(), "shortcuts")).toEqual([]);
    expect(shownNames(browser(), "structure")).toEqual(["Wine", "drinks mains"]);
  });

  it("shows the zone's default menu when the selected one is not among the menus", async () => {
    // Listed second, so the first menu is not mistaken for the default.
    const { browser } = await mountBrowser({
      menus: [drinksMenu, lunchMenu],
      selectedMenuId: "gone",
    });
    expect(browser().menu).toBe(lunchMenu);
    expect(browser().products).toEqual([salad, steak]);
  });

  it("hides a product the diet lens rejects, and greys in place a section it leaves with nothing", async () => {
    const { browser } = await mountBrowser({ selectedFilters: { diets: ["vegan"], exclude: {} } });
    expect(browser().products).toEqual([salad]);
    expect(browser().unfilteredProducts).toEqual([salad, steak]);
    expect(shownNames(browser(), "structure")).toEqual(["Salad", "lunch mains"]);
    const mains = browser().shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      '[data-region="structure"] wt-button[data-kind="section"]',
    )!;
    expect(mains.disabled).toBe(true);
    expect(mains.hasAttribute("data-filtered")).toBe(true);
    expect(browser().shadowRoot!.textContent).not.toContain("Steak");
  });

  it("hands the browser the same products, filtered and unfiltered, while nothing it reads changes", async () => {
    const { el, browser } = await mountBrowser();
    const first = browser().products;
    const firstUnfiltered = browser().unfilteredProducts;
    el.busy = true;
    await el.updateComplete;
    expect(browser().products).toBe(first);
    expect(firstUnfiltered).toBeDefined();
    expect(browser().unfilteredProducts).toBe(firstUnfiltered);
  });

  describe("search across the served menus", () => {
    async function search(browser: TillMenuBrowser, text: string): Promise<void> {
      const input = browser
        .shadowRoot!.querySelector("wt-input")!
        .shadowRoot!.querySelector("input")!;
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await browser.updateComplete;
    }

    function groups(browser: TillMenuBrowser) {
      return [
        ...browser.shadowRoot!.querySelectorAll<HTMLElement>(
          '[data-region="results"] section[data-menu]',
        ),
      ].map((group) => ({
        menu: group.dataset.menu,
        heading: group.querySelector("h3")!.textContent!.trim(),
        names: [...group.querySelectorAll("wt-button[data-kind] .name")].map((name) =>
          name.textContent!.trim(),
        ),
      }));
    }

    it("shows another served menu's matches in a group of their own", async () => {
      const { browser } = await mountBrowser();
      await search(browser(), "e");
      expect(groups(browser())).toEqual([
        {
          menu: "lunch",
          heading: t("menu.results_this_menu").replace("{menu}", () => "lunch"),
          names: ["Steak"],
        },
        { menu: "drinks", heading: "drinks", names: ["Beer", "Wine"] },
      ]);
    });

    it("leaves a product the diet lens rejects out of another menu's group", async () => {
      // Drinks shown, so Lunch, which holds the one meat dish, is the other menu.
      const { el, browser } = await mountBrowser({ selectedMenuId: "drinks" });
      await search(browser(), "a");
      expect(groups(browser()).find((group) => group.menu === "lunch")?.names).toEqual([
        "Salad",
        "Steak",
        "lunch mains",
      ]);
      el.selectedFilters = { diets: ["vegan"], exclude: {} };
      await el.updateComplete;
      await browser().updateComplete;
      expect(groups(browser()).find((group) => group.menu === "lunch")?.names).toEqual([
        "Salad",
        "lunch mains",
      ]);
      const disabled = browser().shadowRoot!.querySelector<HTMLElement>(
        '[data-menu="lunch"] wt-button[data-filtered]',
      )!;
      expect(disabled.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    });
  });
});

it("A461 Counter forwards unfiltered served offers through both menu diet results", async () => {
  const meatyBeer = { ...beer, ...meaty };
  const { browser } = await mountBrowser({
    selectedFilters: { diets: ["vegan"], exclude: {} },
    products: [salad, steak, wine, meatyBeer],
  });
  const source = browser() as TillMenuBrowser & { unfilteredServedProducts: TillProduct[] };
  expect(source.servedProducts).toEqual([salad, wine]);
  expect(source.unfilteredServedProducts).toEqual([salad, steak, wine, meatyBeer]);
});

describe("the Pay entry while the basket's pay controls are held", () => {
  async function mountHeld(busy: boolean) {
    const store = new WorkingOrderStore();
    store.addProduct(dish("cafe", "Coffee", "lunch"), "1");
    const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
      store,
      payHeld: true,
      busy,
      sendingTender: busy ? "pay" : null,
      menus: servedMenus([{ id: "lunch", name: "Lunch", versionId: "v1", isDefault: true }], []),
    });
    const pay = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "till-tender-pay",
    )!;
    await pay.updateComplete;
    return pay.shadowRoot!.querySelector("[data-counter-pay]")!.getAttribute("variant");
  }

  it("draws Pay grey with a line rung up", async () => {
    expect(await mountHeld(false)).toBe("secondary");
  });

  it("keeps Pay blue while a payment is being sent", async () => {
    expect(await mountHeld(true)).toBe("primary");
  });
});

it("adds a chosen variant at the entered litre amount while payment is held", async () => {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(1280, 800);
  const previous = currentLocale();
  setLocale("es-ES");
  try {
    const parent = {
      ...salad,
      unit: {
        id: "litre",
        staffName: "Litre",
        staffAbbreviation: "L",
        name: { en: "Litre" },
        abbreviation: { en: "L" },
        precision: 3,
        hardwareUnit: null,
        measure: true as const,
      },
    };
    const product = {
      ...parent,
      variants: [
        {
          ...sellingValuesOf(parent),
          id: "still",
          name: "Still",
          unitPrice: "2.00",
          available: true,
        },
      ],
    };
    const { el, browser } = await mountBrowser({ payHeld: true, products: [product, steak] });
    const panel = el.shadowRoot!.querySelector("till-tender-pay")!;
    const root = panel.shadowRoot!;
    const add = () => root.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button.add");
    const tile = browser().shadowRoot!.querySelector<HTMLElement>('[data-kind="product"]')!;
    const amount = () => root.querySelector("wt-price-input")!;
    const input = () => amount().shadowRoot!.querySelector("input")!;
    tile.click();
    await panel.updateComplete;
    expect(add()?.disabled).toBe(false);
    expect(add()?.variant).toBe("primary");
    expect(amount().error).toBe("");
    add()!.click();
    await panel.updateComplete;
    await amount().updateComplete;
    expect(input().required).toBe(true);
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(amount().shadowRoot!.querySelector('[part="error"]')).toBeNull();
    await expect.poll(() => input().matches(":focus")).toBe(true);
    expect(add()?.disabled).toBe(true);
    expect(add()?.variant).toBe("secondary");
    expect(amount()?.label).toBe(product.name);
    await amount().updateComplete;
    expect(input().value).toBe("");
    const unit = amount().shadowRoot!.querySelector('[part="unit"]')!;
    expect(unit.textContent).toBe("L");
    expect(getComputedStyle(unit).visibility).toBe("visible");
    expect(root.querySelector("[data-quantity-step]")).toBeNull();
    await userEvent.fill(input(), "999999999");
    expect(add()?.disabled).toBe(false);
    expect(add()?.variant).toBe("primary");
    await userEvent.fill(input(), "1000000000");
    expect(add()?.disabled).toBe(true);
    await userEvent.fill(input(), "0,");
    expect(amount().error).toBe(t("line.quantity_invalid"));
    await userEvent.keyboard("125");
    expect(input().value).toBe("0,125");
    expect(amount().error).toBe("");
    expect(getComputedStyle(input()).textAlign).toBe("end");
    input().dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        isComposing: true,
        bubbles: true,
        composed: true,
      }),
    );
    expect(root.querySelector("till-modifier-picker")).toBeNull();
    await userEvent.keyboard("{Enter}");
    await panel.updateComplete;
    const picker = () => root.querySelector("till-modifier-picker")!;
    await picker().updateComplete;
    pickerCancel(picker()).click();
    await panel.updateComplete;
    expect(el.store.lines).toEqual([]);

    tile.click();
    await panel.updateComplete;
    const pad = root.querySelector("till-numeric-pad")!;
    await pad.updateComplete;
    for (const key of ["0", ".", "1", "2", "5"]) {
      await userEvent.click(pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!);
    }
    expect(input().value).toBe("0,125");
    add()!.click();
    await panel.updateComplete;
    await picker().updateComplete;
    picker().shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
    expect(el.store.lines.map((line) => [line.product.variantId, line.quantity])).toEqual([
      ["still", "0.125"],
    ]);
    const basket = el.shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    const row = basket.shadowRoot!.querySelector<HTMLElement>("[data-draft-row]")!;
    expect(row.querySelector(".row-qty")?.textContent?.trim()).toBe("0,125\u00a0L");
    await userEvent.click(row);
    expect(basket.querySelector("wt-stepper")).toBeNull();
    const sheet = basket.shadowRoot!.querySelector("[data-draft-dish-sheet]")!;
    await slidIn(actionSheetPart(sheet.shadowRoot!));
    await userEvent.click(basket.querySelector<HTMLElement>("[data-draft-open-options]")!);
    const editor = basket.shadowRoot!.querySelector("till-modifier-picker")!;
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector("wt-price-input")?.value).toBe("0.125");
  } finally {
    setLocale(previous);
  }
});

it("removes a draft from Counter Options with the existing Undo", async () => {
  const { el } = await mountBrowser();
  el.store.addProduct(salad, "2");
  el.store.addProduct(wine, "1");
  await el.updateComplete;
  const basket = el.shadowRoot!.querySelector("till-basket")!;
  await basket.updateComplete;
  await userEvent.click(basket.shadowRoot!.querySelector<HTMLElement>('[data-draft-row="0"]')!);
  await userEvent.click(basket.querySelector<HTMLElement>("[data-draft-open-options]")!);
  const picker = basket.shadowRoot!.querySelector("till-modifier-picker")!;
  await picker.updateComplete;
  const remove =
    picker.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-remove-draft]")!;
  el.busy = true;
  await expect.poll(() => remove.disabled).toBe(true);
  el.busy = false;
  await expect.poll(() => remove.disabled).toBe(false);
  await userEvent.click(remove);
  expect(el.store.lines.map((line) => line.product.name)).toEqual(["Wine"]);
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-undo]")!);
  expect(el.store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
    ["Salad", "2"],
    ["Wine", "1"],
  ]);
});

it("forwards active exclusions to the menu browser and counter weighing panel", async () => {
  const filters = { diets: [], exclude: { nuts: "all" as const } };
  const { el, browser } = await mountBrowser({ selectedFilters: filters });
  expect(browser().filters).toBe(filters);
  expect(
    (
      el.shadowRoot!.querySelector(
        "till-tender-pay",
      )! as import("../widgets/tender-pay.js").TillTenderPay
    ).filters,
  ).toBe(filters);
});

it("disables the Counter invoice action while weighing a dish beside the ticket", async () => {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(1280, 800);
  const unit = {
    id: "kg",
    staffName: "Kilograms",
    staffAbbreviation: "kg",
    name: { en: "Kilograms" },
    abbreviation: { en: "kg" },
    precision: 3,
    hardwareUnit: "kg" as const,
  };
  const store = new WorkingOrderStore();
  store.addProduct(steak, "1");
  const { el, browser } = await mountBrowser({
    store,
    fullInvoices: true,
    products: [{ ...salad, unit }, steak],
  });
  await expect.poll(() => el.wide).toBe(true);
  expect(counterInvoiceAction(el)?.disabled).toBe(false);

  await userEvent.click(browser().shadowRoot!.querySelector<HTMLElement>('[data-kind="product"]')!);
  const panel = el.shadowRoot!.querySelector("till-tender-pay")!;
  await panel.updateComplete;
  expect(panel.shadowRoot!.querySelector(".add")).not.toBeNull();
  await expect.poll(() => counterInvoiceAction(el)?.disabled).toBe(true);

  await userEvent.click(panel.shadowRoot!.querySelector<HTMLElement>(".cancel")!);
  await expect.poll(() => counterInvoiceAction(el)?.disabled).toBe(false);
});

it("keeps Add disabled if a filter chosen during weighing excludes every size", async () => {
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(1280, 800);
  const unit = {
    id: "kg",
    staffName: "Kilograms",
    staffAbbreviation: "kg",
    name: { en: "Kilograms" },
    abbreviation: { en: "kg" },
    precision: 3,
    hardwareUnit: "kg" as const,
  };
  const parent = { ...salad, unit, allergens: {} };
  const product = {
    ...parent,
    variants: [
      {
        ...sellingValuesOf(parent),
        id: "nutty",
        name: "Nutty",
        customerName: { en: "Guest nutty" },
        kitchenName: "Cold nutty",
        allergens: { nuts: {} },
        unitPrice: "2.00",
        available: true,
      },
    ],
  };
  const { el, browser } = await mountBrowser({ products: [product, steak] });
  browser().shadowRoot!.querySelector<HTMLElement>('[data-kind="product"]')!.click();
  const panel = el.shadowRoot!.querySelector(
    "till-tender-pay",
  )! as import("../widgets/tender-pay.js").TillTenderPay;
  await panel.updateComplete;
  panel
    .shadowRoot!.querySelector("till-numeric-pad")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "250" } }));
  await panel.updateComplete;
  el.shadowRoot!.querySelector("till-diet-filter")!.dispatchEvent(
    new CustomEvent("menu-filters-selected", {
      detail: { filters: { diets: [], exclude: { nuts: "all" } } },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  await panel.updateComplete;
  panel.shadowRoot!.querySelector<HTMLElement>(".add")!.click();
  await panel.updateComplete;
  const picker = panel.shadowRoot!.querySelector(
    "till-modifier-picker",
  )! as import("../widgets/modifier-picker.js").TillModifierPicker;
  await picker.updateComplete;
  expect(picker.shadowRoot!.querySelector(".confirm")!.hasAttribute("disabled")).toBe(true);
  expect(picker.shadowRoot!.querySelector('[role="alert"]')).not.toBeNull();
  expect(picker.shadowRoot!.querySelector('[role="alert"]')!.textContent).toContain(
    t("modifier.no_compatible_size"),
  );
  picker.confirm();
  expect(el.store.lines).toHaveLength(0);
});

it("opens a dish with choices on the full-screen options panel, which adds it", async () => {
  const doneness: OfferedModifier = {
    kind: "options",
    id: "doneness",
    name: "Doneness",
    customerName: { en: "Doneness on the menu" },
    kitchenName: "Doneness KDS",
    defaultLabelId: "medium",
    labels: [
      {
        id: "rare",
        name: "Rare",
        customerName: { en: "Rare on the menu" },
        kitchenName: "Rare KDS",
        available: true,
      },
      {
        id: "medium",
        name: "Medium",
        customerName: { en: "Medium on the menu" },
        kitchenName: "Medium KDS",
        available: true,
      },
    ],
  };
  const withChoices = { ...steak, offeredModifiers: [doneness] };
  const { el, browser } = await mountBrowser({ products: [salad, withChoices, wine, beer] });
  [...browser().shadowRoot!.querySelectorAll<HTMLElement>("wt-button[data-kind]")]
    .find((tile) => tile.querySelector(".name")?.textContent?.trim() === "Steak")!
    .click();
  await browser().updateComplete;
  const picker = browser().shadowRoot!.querySelector("till-modifier-picker")!;
  await picker.updateComplete;
  const dialog = picker.shadowRoot!.querySelector("wt-dialog")!;
  expect(dialog.fullScreen).toBe(true);
  expect(dialog.querySelector("wt-top-bar")!.heading).toBe("Steak");
  expect(picker.shadowRoot!.querySelector(".dish-options-foot wt-stepper")).not.toBeNull();
  picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
  await el.updateComplete;
  expect(el.store.lines).toMatchObject([
    { quantity: "1", options: [{ listId: "doneness", labelId: "medium" }] },
  ]);
});

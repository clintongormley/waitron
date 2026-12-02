import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import type { FormFactor } from "../layout.js";
import { WorkingOrderStore } from "../state/working-order.js";
import type { TillShell } from "../widgets/till-shell.js";
import "../widgets/till-shell.js";
import { cleanupWidgets, mountWidget, resetPage, servedMenus } from "../widgets/test-helpers.js";
import "./till-counter-screen.js";
import type { TillCounterScreen } from "./till-counter-screen.js";

const PAGE_PADDING = 24;

afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

function product(key: string, name: string, unitPrice: string): TillProduct {
  return {
    id: `p-${key}`,
    productId: `p-${key}`,
    menuItemId: `mi-${key}`,
    menuId: "drinks",
    available: true,
    name,
    unitPrice,
    category: null,
    allergens: null,
  };
}

const coffee = product("cafe", "Coffee", "1.50");
const ham = { ...product("ham", "Ham", "40.00"), pricingUnit: "weight" } as TillProduct;
const offered = [coffee, ham];
const menus: TillZoneMenu[] = servedMenus(
  [{ id: "drinks", name: "Drinks", isDefault: true, versionId: "drinks-v1" }],
  offered.map((each) => ({ id: each.menuItemId!, menuId: "drinks", productId: each.id })),
);

const frames = async () => {
  for (let frame = 0; frame < 2; frame++)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
};

/** The Counter as the app draws it: a plain child of the real `till-shell`, in a window of
 * `width` × `height` with the page's padding. */
async function inCounterShell(
  width: number,
  height: number,
  formFactor: FormFactor = "till",
  screen: Partial<TillCounterScreen> = {},
): Promise<{ el: TillCounterScreen; shell: TillShell }> {
  await page.viewport(width, height);
  const { el: shell, host } = await mountWidget<TillShell>("till-shell", {
    formFactor,
    activeScreen: "counter",
    operatorName: "Ana",
    // A handheld draws its bottom bar on the Counter only with a counter zone to show in it.
    counterZones: formFactor === "till" ? [] : [{ id: "bar", name: "Bar" }],
    selectedCounterZoneId: "bar",
  });
  Object.assign(host.style, {
    position: "fixed",
    inset: "0",
    boxSizing: "border-box",
    padding: `${PAGE_PADDING}px`,
  });
  host.style.setProperty("--wt-page-padding", `${PAGE_PADDING}px`);
  shell.style.height = "100%";
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const el = document.createElement("till-counter-screen") as TillCounterScreen;
  Object.assign(el, {
    store,
    products: offered,
    menus,
    selectedMenuId: "drinks",
    ...screen,
  });
  shell.append(el);
  await shell.updateComplete;
  await settled(el);
  return { el, shell };
}

async function settled(el: TillCounterScreen): Promise<void> {
  await frames();
  await el.updateComplete;
  const pay = el.shadowRoot!.querySelector("till-tender-pay");
  await pay?.updateComplete;
  await frames();
}

const inShadow = (host: Element, selector: string) =>
  host.shadowRoot!.querySelector<HTMLElement>(selector);
const menuButton = (el: TillCounterScreen) =>
  inShadow(inShadow(el, "till-tender-pay")!, '[data-foot="menu"]');
const sheet = (el: TillCounterScreen) => inShadow(el, "[data-menu-sheet]")!;
const basketCell = (el: TillCounterScreen) => inShadow(el, ".basket-cell")!;
const menuCell = (el: TillCounterScreen) => inShadow(el, ".menu-cell")!;

/** Whether the menu and the order stand side by side, both drawn and reachable. */
function sideBySide(el: TillCounterScreen): boolean {
  const menu = menuCell(el).getBoundingClientRect();
  const order = basketCell(el).getBoundingClientRect();
  return (
    menu.width > 0 &&
    order.left >= menu.right &&
    Math.abs(order.top - menu.top) < 1 &&
    menuButton(el) === null &&
    !basketCell(el).inert
  );
}

/** Whether the order fills the sale, with Menu at its foot and the menu shut away in its sheet. */
function oneAtATime(el: TillCounterScreen): boolean {
  return menuButton(el) !== null && !sheet(el).checkVisibility() && !basketCell(el).inert;
}

describe("Counter switches at the table's 768 px window", () => {
  it.each([700, 767])("at a %i px window shows Menu and its sheet", async (width) => {
    const { el } = await inCounterShell(width, 900);
    expect(el.wide).toBe(false);
    expect(oneAtATime(el)).toBe(true);
    await userEvent.click(menuButton(el)!);
    await settled(el);
    expect(sheet(el)).toBeVisible();
    expect(basketCell(el).inert).toBe(true);
  });

  it("at a 768 px window shows the menu and the order side by side", async () => {
    const { el } = await inCounterShell(768, 900);
    expect(el.wide).toBe(true);
    expect(sideBySide(el)).toBe(true);
  });

  it("weighs a dish in the Menu sheet at a 700 px window, where Pay's keypad would sit under it", async () => {
    const { el } = await inCounterShell(700, 900);
    await userEvent.click(menuButton(el)!);
    await settled(el);
    const browser = inShadow(el, "till-menu-browser")!;
    const tile = [
      ...browser.shadowRoot!.querySelectorAll<HTMLElement>('[data-kind="product"]'),
    ].find((each) => each.textContent?.includes("Ham"))!;
    await userEvent.click(tile);
    const entry = browser.shadowRoot!.querySelector("till-tender-pay[weighonly]");
    const amount = entry?.shadowRoot?.querySelector("wt-price-input");
    expect(amount).toBeVisible();
    expect(inShadow(el, "till-tender-pay")!.shadowRoot!.querySelector("wt-price-input")).toBeNull();
    await userEvent.fill(amount!.shadowRoot!.querySelector("input")!, "0.350");
    await userEvent.click(entry!.shadowRoot!.querySelector<HTMLElement>(".add")!);
    expect(el.store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
      ["Coffee", "1"],
      ["Ham", "0.350"],
    ]);
  });

  it("crosses 768 both ways without leaving the sheet up or the order shut", async () => {
    const { el } = await inCounterShell(1280, 800);
    expect(sideBySide(el)).toBe(true);
    await page.viewport(767, 800);
    await settled(el);
    expect(oneAtATime(el)).toBe(true);
    await userEvent.click(menuButton(el)!);
    await settled(el);
    expect(sheet(el)).toBeVisible();
    await page.viewport(768, 800);
    await settled(el);
    expect(sideBySide(el)).toBe(true);
    await page.viewport(767, 800);
    await settled(el);
    expect(oneAtATime(el)).toBe(true);
  });
});

const rect = (node: Element) => node.getBoundingClientRect();
const footButton = (el: TillCounterScreen, name: "pay" | "send") =>
  inShadow(inShadow(el, "till-tender-pay")!, `[data-foot="${name}"]`)!;
const header = (shell: TillShell) => shell.shadowRoot!.querySelector<HTMLElement>("header.head");
const sending = { orderFlow: "ticket_then_pay" } as const;

describe("Counter's order column", () => {
  it.each([
    [1280, 800, 420],
    [844, 390, 420],
    [800, 1280, 400],
  ])(
    "is %i × %i's order column, %i wide, meeting a till's right and bottom",
    async (width, height, column) => {
      const { el } = await inCounterShell(width, height, "till", sending);
      expect(rect(basketCell(el)).width).toBe(column);
      expect(rect(basketCell(el)).right).toBe(width);
      expect(rect(inShadow(el, ".payment-cell")!).bottom).toBe(height);
    },
  );

  it("stops at a handheld's bottom bar, with Pay above it and taking taps", async () => {
    const { el, shell } = await inCounterShell(1280, 800, "tablet-landscape", sending);
    const bar = shell.shadowRoot!.querySelector(".floor-controls")!;
    expect(bar).toBeVisible();
    expect(rect(basketCell(el)).width).toBe(420);
    expect(rect(basketCell(el)).right).toBe(1280);
    expect(rect(inShadow(el, ".payment-cell")!).bottom).toBe(rect(bar).top);
    const pay = rect(footButton(el, "pay"));
    const hit = el
      .shadowRoot!.querySelector("till-tender-pay")!
      .shadowRoot!.elementFromPoint(pay.left + pay.width / 2, pay.top + pay.height / 2);
    expect(hit?.closest('[data-foot="pay"]')).toBe(footButton(el, "pay"));
  });

  it("draws Pay and Send 56 tall side by side and 52 under the switch", async () => {
    const { el } = await inCounterShell(1280, 800, "till", sending);
    expect([rect(footButton(el, "pay")).height, rect(footButton(el, "send")).height]).toEqual([
      56, 56,
    ]);
    await page.viewport(767, 800);
    await settled(el);
    expect([rect(footButton(el, "pay")).height, rect(footButton(el, "send")).height]).toEqual([
      52, 52,
    ]);
  });

  it("opens the custom-item window in the column", async () => {
    const { el } = await inCounterShell(1280, 800, "till", { customItem: true });
    const column = rect(basketCell(el));
    el.dispatchEvent(new CustomEvent("custom-item-open"));
    await settled(el);
    const custom = inShadow(inShadow(el, "till-custom-item-dialog")!, "wt-dialog")!;
    await expect.poll(() => rect(inShadow(custom, "dialog")!).left).toBe(column.left);
    await page.viewport(1180, 820);
    await settled(el);
    await expect.poll(() => rect(inShadow(custom, "dialog")!).left).toBe(rect(basketCell(el)).left);
    expect(rect(basketCell(el)).left).toBe(1180 - 420);
  });

  it("opens the custom-item PIN window in the column", async () => {
    const { el } = await inCounterShell(1280, 800, "till", {
      customItem: true,
      customItemAsks: true,
      api: {
        listApprovers: () => Promise.resolve([{ personId: "p1", displayName: "Alex" }]),
      } as unknown as TillCounterScreen["api"],
    });
    const column = rect(basketCell(el));
    el.dispatchEvent(new CustomEvent("custom-item-open"));
    await expect.poll(() => inShadow(el, "till-supervisor-override-dialog")).not.toBeNull();
    await settled(el);
    const pin = inShadow(inShadow(el, "till-supervisor-override-dialog")!, "wt-dialog")!;
    await expect.poll(() => rect(inShadow(pin, "dialog")!).left).toBe(column.left);
  });
});

describe("Counter under the till's header", () => {
  it.each([
    ["the queue", { counterFloor: true, store: new WorkingOrderStore() }],
    ["a sale", {}],
  ])("keeps the header with its Floor tab where it was over %s", async (_, screen) => {
    const { shell } = await inCounterShell(1280, 800, "till", screen);
    expect(shell.getAttribute("data-order-edge")).toBe("counter");
    expect(rect(header(shell)!).top).toBe(PAGE_PADDING);
    const floorTab = [...header(shell)!.querySelectorAll(".tab")].find(
      (tab) => tab.textContent?.trim() === "Floor",
    );
    expect(floorTab).toBeVisible();
  });

  // Measured on the Counter before its edge mark: centred in the page's padding, at most 700 wide.
  it.each([
    [1280, 290, 990],
    [740, 24, 716],
  ])("leaves the queue where it was at a %i px window", async (width, left, right) => {
    const { el, shell } = await inCounterShell(width, 800, "till", {
      counterFloor: true,
      store: new WorkingOrderStore(),
    });
    expect(shell.getAttribute("data-order-edge")).toBe("counter");
    const queue = rect(inShadow(el, "till-counter-floor")!);
    expect([queue.left, queue.right, queue.top]).toEqual([
      left,
      right,
      rect(header(shell)!).bottom,
    ]);
  });
});

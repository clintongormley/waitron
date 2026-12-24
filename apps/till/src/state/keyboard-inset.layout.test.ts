import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { currentLocale, setLocale } from "../i18n/t.js";
import { WorkingOrderStore } from "./working-order.js";
import { watchKeyboardInsets, type VisibleArea } from "@waitron/ui/src/keyboard-inset.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  servedMenus,
} from "../widgets/test-helpers.js";
import {
  billOptions,
  findBillApi,
  json,
  listPage,
  resolvedDates,
  transactionRow,
} from "../../test/find-bill-fixtures.js";
import type { TillApi } from "../api/client.js";
import type { TillProduct } from "../api/menu-api.js";
import "../screens/till-find-bill-screen.js";
import "../screens/till-counter-screen.js";
import type { TillCounterScreen } from "../screens/till-counter-screen.js";

// The owner's Pixel tablet in landscape, estimated from screenshots on 2026-11-21: a 640px-high
// page with a keyboard drawn over all but its top 256px.
const PAGE = { width: 1280, height: 640 };
const VISIBLE = 256;

const locale = currentLocale();
let stop: (() => void) | undefined;
afterEach(async () => {
  stop?.();
  stop = undefined;
  cleanupWidgets();
  setLocale(locale);
  document.documentElement.style.removeProperty("--wt-keyboard-inset");
  document.documentElement.style.removeProperty("--wt-keyboard-top");
  window.scrollTo(0, 0);
  await resetPage();
});

class FakeViewport extends EventTarget implements VisibleArea {
  height = PAGE.height;
  offsetTop = 0;
  scale = 1;
}

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** Reports a keyboard over all but the top of the page, as the tablet's browser does, and lets the
 * scroll that follows run. */
async function openKeyboard(): Promise<void> {
  const viewport = new FakeViewport();
  stop = watchKeyboardInsets(
    { visualViewport: viewport, innerHeight: innerHeight },
    document.documentElement,
  );
  viewport.height = VISIBLE;
  viewport.dispatchEvent(new Event("resize"));
  await frame();
  await frame();
}

function inner(host: Element): HTMLInputElement {
  return host.shadowRoot!.querySelector("input")!;
}

function expectFieldAtTopWithRowBelow(field: HTMLElement, row: HTMLElement): void {
  const fieldTop = field.getBoundingClientRect().top;
  const rowBox = row.getBoundingClientRect();
  const seen = `field top ${fieldTop}, row ${rowBox.top}–${rowBox.bottom}, scrollY ${scrollY}`;
  expect(Math.abs(fieldTop), seen).toBeLessThanOrEqual(2);
  expect(rowBox.top, seen).toBeGreaterThanOrEqual(0);
  expect(rowBox.bottom, seen).toBeLessThanOrEqual(VISIBLE);
}

it("Find a bill's search moves to the top of what the keyboard leaves, with a sale below it", async () => {
  await pageAt(PAGE.width, PAGE.height);
  setLocale("en-GB");
  const source = findBillApi(async (url) =>
    json(
      url.pathname.endsWith("options")
        ? billOptions
        : url.pathname === "/api/bills"
          ? listPage([], 0)
          : { ...listPage([transactionRow()]), dates: resolvedDates },
    ),
  );
  const { el } = await mountWidget<HTMLElement & { api: TillApi; active: boolean }>(
    "till-find-bill-screen",
    { api: source.api, active: true },
  );
  const row = await vi.waitFor(() => {
    const found = el.shadowRoot!.querySelector<HTMLElement>("button[data-transaction]");
    expect(found).not.toBeNull();
    return found!;
  });
  const field = inner(el.shadowRoot!.querySelector('wt-input[name="search"]')!);
  field.focus();
  await openKeyboard();
  expectFieldAtTopWithRowBelow(field, row);
});

function product(key: string, name: string): TillProduct {
  return {
    id: `p-${key}`,
    productId: `p-${key}`,
    menuItemId: `mi-${key}`,
    menuId: "drinks",
    available: true,
    name,
    unitPrice: "1.50",
    category: null,
    allergens: null,
  };
}

it("the Counter's product search stays in what the keyboard leaves, with a result below it, without moving the page", async () => {
  await pageAt(PAGE.width, PAGE.height);
  const products = [product("coffee", "Coffee"), product("chips", "Chips")];
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store: new WorkingOrderStore(),
    products,
    menus: servedMenus(
      [{ id: "drinks", name: "Drinks", isDefault: true, versionId: "drinks-v1" }],
      products.map((each) => ({ id: each.menuItemId!, menuId: "drinks", productId: each.id })),
    ),
    selectedMenuId: "drinks",
  });
  const browser = el.shadowRoot!.querySelector("till-menu-browser")!;
  const field = inner(browser.shadowRoot!.querySelector('[data-region="search"] wt-input')!);
  await userEvent.type(field, "Chi");
  const result = await vi.waitFor(() => {
    const found = [...browser.shadowRoot!.querySelectorAll<HTMLElement>("wt-button, button")].find(
      (each) => each.textContent!.includes("Chips"),
    );
    expect(found).toBeDefined();
    return found!;
  });
  field.focus();
  await openKeyboard();
  // Side by side the Counter is held to the part the keyboard leaves, so the page stays put.
  const fieldTop = field.getBoundingClientRect().top;
  const rowBox = result.getBoundingClientRect();
  const seen = `field top ${fieldTop}, row ${rowBox.top}–${rowBox.bottom}, scrollY ${scrollY}`;
  expect(scrollY, seen).toBe(0);
  expect(fieldTop, seen).toBeGreaterThanOrEqual(0);
  expect(rowBox.top, seen).toBeGreaterThanOrEqual(fieldTop);
  expect(rowBox.bottom, seen).toBeLessThanOrEqual(VISIBLE);
});

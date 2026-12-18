import { pastFootChange } from "../widgets/early-press.test-helpers.js";
/** Fixtures and steps shared by the table screen's drafting and order-view suites. */
import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { layerLeaving } from "@waitron/ui/src/leaving-layer.js";
import { t } from "../i18n/t.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillModifierPicker } from "../widgets/modifier-picker.js";
import { mountWidget, servedMenus } from "../widgets/test-helpers.js";
import "./till-table-order-screen.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { DraftStore } from "../state/draft-sync.js";
import type { OfferedModifier } from "../api/client.js";
import type { TillProduct } from "../api/menu-api.js";
import type { TillMenuBrowser } from "../widgets/menu-browser.js";
import "../widgets/till-shell.js";
import type { TillShell } from "../widgets/till-shell.js";
import type { FormFactor } from "../layout.js";

export const beer: TillProduct = {
  id: "beer",
  menuItemId: "offer-beer",
  menuId: "menu-table",
  name: "Beer",
  customerName: { es: "Cerveza de barril" },
  pricingUnit: "each",
  unitPrice: "3.00",
  category: null,
  allergens: null,
  courseId: null,
};

export const flan: TillProduct = { ...beer, id: "flan", menuItemId: "offer-flan", name: "Flan" };

const cookedList: OfferedModifier = {
  kind: "options",
  id: "list-cooked",
  name: "Doneness",
  customerName: { es: "Punto carta" },
  kitchenName: "Punto KDS",
  defaultLabelId: "label-medium",
  labels: [
    {
      id: "label-rare",
      name: "Rare",
      customerName: { es: "Poco hecha carta" },
      kitchenName: "Poco hecha KDS",
      available: true,
    },
    {
      id: "label-medium",
      name: "Medium",
      customerName: { es: "Al punto carta" },
      kitchenName: "Al punto KDS",
      available: true,
    },
  ],
};

const extrasList: OfferedModifier = {
  kind: "extras",
  id: "list-extras",
  name: "Extras",
  customerName: { es: "Extras carta" },
  kitchenName: "Extras KDS",
  minPicks: 0,
  maxPicks: null,
  items: [
    {
      presentation: {
        name: "Bacon",
        customerName: { es: "Bacon carta" },
        kitchenName: "Bacon KDS",
        variantName: null,
        variantCustomerName: null,
        variantKitchenName: null,
      },
      portion: "1",
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { en: "Each", es: "Unidad", ca: "Unitat", eu: "Unitatea", gl: "Unidade" },
        hardwareUnit: null,
        id: "00000000-0000-0000-0000-000000000001",
        abbreviation: { en: "ea", es: "ud", ca: "u", eu: "u", gl: "u" },
        precision: 0,
      },
      productId: "p-bacon",
      name: "Bacon",
      customerName: { es: "Bacon carta" },
      kitchenName: "Bacon KDS",
      price: "1.00",
      maxQuantity: 3,
      preselected: true,
      addAllergens: null,
      suitableFor: [],
    },
  ],
};

export const burger: TillProduct = {
  ...beer,
  id: "burger",
  menuItemId: "offer-burger",
  name: "Burger",
  unitPrice: "9.50",
  offeredModifiers: [cookedList, extrasList],
};

export const ham: TillProduct = {
  ...beer,
  id: "jamon",
  menuItemId: "offer-jamon",
  name: "Jamón",
  pricingUnit: "weight",
  unitPrice: "20.00",
};

export const products = [beer, flan, burger, ham];

export function menuOf(
  offered: TillProduct[],
  section?: (product: TillProduct) => string | undefined,
) {
  return servedMenus(
    [{ id: "menu-table", name: "Carta", isDefault: true, versionId: "menu-table-v1" }],
    offered.map((product) => {
      const placed = section?.(product);
      return {
        id: product.menuItemId!,
        menuId: "menu-table",
        productId: product.id,
        ...(placed === undefined ? {} : { section: placed }),
      };
    }),
  );
}

export async function mount(over: Partial<TillTableOrderScreen> = {}) {
  const offered = over.products ?? products;
  return mountWidget<TillTableOrderScreen>("till-table-order-screen", {
    products: offered,
    menus: menuOf(offered),
    lines: [],
    orderId: "wo-4",
    draftStore: new DraftStore(),
    ...over,
  });
}

export const orderBackButton = (el: TillTableOrderScreen) =>
  el
    .shadowRoot!.querySelector("wt-top-bar[data-order-top-bar]")!
    .shadowRoot!.querySelector("wt-button")!
    .shadowRoot!.querySelector("button")!;

export const browser = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!;
export const store = (el: TillTableOrderScreen) => el.draftStore!;
export const rows = (el: TillTableOrderScreen) =>
  store(el).lines.map(
    (line) => `${line.product.name} ×${line.quantity}${line.noMerge === true ? " apart" : ""}`,
  );

/** Taps the menu browser's tile named `name`. */
export async function tap(el: TillTableOrderScreen, name: string): Promise<void> {
  [...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")]
    .find((tile) => tile.querySelector(".name")?.textContent === name)!
    .click();
  await el.updateComplete;
}

/** Lets a ResizeObserver see a new width and the screen render what it decided. */
export async function resized(el: TillTableOrderScreen): Promise<void> {
  for (let frame = 0; frame < 2; frame++)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  await el.updateComplete;
}

/** Waits until the scroll area has stopped moving, so a smooth reveal has finished. */
export async function scrollSettled(host: HTMLElement): Promise<void> {
  let still = 0;
  let last = host.scrollTop;
  for (let frame = 0; frame < 300 && still < 10; frame++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    still = host.scrollTop === last ? still + 1 : 0;
    last = host.scrollTop;
  }
}

/** Waits until `row` has stayed put for five frames, so a reveal or a re-layout after a split has
 * finished. */
export async function rowSettled(row: HTMLElement): Promise<void> {
  let still = 0;
  let last = row.getBoundingClientRect().top;
  for (let frame = 0; frame < 300 && still < 5; frame++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    const top = row.getBoundingClientRect().top;
    still = top === last ? still + 1 : 0;
    last = top;
  }
}

export const shown = (element: Element | null) => element !== null && element.checkVisibility();

/** Every new dish's row button under `root`, in the order the baskets draw them. */
export const draftRows = (root: ParentNode) =>
  [...root.querySelectorAll<TillBasket>("till-basket")].flatMap((basket) => [
    ...basket.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-draft-row]"),
  ]);

/** Line `index`'s row button on the order. */
export const draftRow = (el: TillTableOrderScreen, index: number) =>
  draftRows(el.shadowRoot!).find((row) => row.dataset.draftRow === String(index)) ?? null;

export function draftRowLabel(row: Element): string {
  return [...row.querySelectorAll(".row-name .product-name, .row-name .row-qty")]
    .map((part) => part.textContent)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** Opens the dish sheet and waits for its controls to be ready for a pointer action. */
export async function openRowControls(
  el: TillTableOrderScreen,
  index: number,
): Promise<HTMLElement> {
  const basket = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((each) =>
    each.lineIndexes?.includes(index),
  );
  if (basket === undefined) throw new Error(`No draft basket for line ${index}`);
  await basket.updateComplete;
  const row = basket.shadowRoot!.querySelector<HTMLElement>(`[data-draft-row="${index}"]`);
  if (row === null) throw new Error(`No row for line ${index}`);
  const sheet = row.closest("wt-row-actions")!;
  await sheet.updateComplete;
  const popup = sheet.shadowRoot!.querySelector("[popover]")!;
  if (!popup.matches(":popover-open") || layerLeaving(popup)) await userEvent.click(row);
  await el.updateComplete;
  await basket.updateComplete;
  await slidIn(actionSheetPart(sheet.shadowRoot!));
  const controls = el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-open="${index}"]`);
  if (controls === null) throw new Error(`Line ${index}'s dish sheet did not open`);
  return controls;
}

/** Opens line `index`'s row in place, then its details through Options. */
export async function openDraftLine(
  el: TillTableOrderScreen,
  index: number,
): Promise<TillModifierPicker> {
  await showView(el, "order", { ifShown: true });
  const basket = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((each) =>
    each.lineIndexes?.includes(index),
  );
  if (basket === undefined) throw new Error(`No draft basket for line ${index}`);
  await basket.updateComplete;
  const controls = await openRowControls(el, index);
  await userEvent.click(controls.querySelector<HTMLElement>("[data-draft-open-options]")!);
  await basket.updateComplete;
  const picker = basket.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker");
  if (picker === null) throw new Error(`No row panel for ${index}`);
  await picker.updateComplete;
  return picker;
}

/** The narrow screen's way to `view`: the foot's Menu on Order, the menu sheet's Order foot on Menu. */
function viewButton(el: TillTableOrderScreen, view: "menu" | "order"): HTMLElement | null {
  return el.shadowRoot!.querySelector<HTMLElement>(
    view === "menu" ? '[data-order-foot-bar] [data-foot="menu"]' : "[data-menu-foot]",
  );
}

/**
 * Taps the narrow screen's way to Menu or Order and waits for the screen to draw it: the foot's
 * Menu on Order, the menu sheet's Order foot on Menu. Asking for the view already shown taps
 * nothing. `ifShown` skips the tap where no way there is on screen, as side by side. `scripted` clicks in
 * script, which, unlike a real tap, does not scroll the button into view first.
 */
export async function showView(
  el: TillTableOrderScreen,
  view: "menu" | "order",
  { ifShown = false, scripted = false }: { ifShown?: boolean; scripted?: boolean } = {},
): Promise<void> {
  pastFootChange();
  const button = shownView(el) === view ? null : viewButton(el, view);
  if (button === null && shownView(el) === view) {
    await el.updateComplete;
    return;
  }
  if (ifShown && !button?.checkVisibility()) {
    await el.updateComplete;
    return;
  }
  if (scripted) button!.click();
  else await userEvent.click(button!);
  await el.updateComplete;
  pastFootChange();
}

/** Which view the narrow screen shows: Menu while the menu sheet shows, Order while the foot offers
 * Menu or while selecting (which only the Order view allows); undefined where neither is drawn, as
 * side by side. */
export function shownView(el: TillTableOrderScreen): "menu" | "order" | undefined {
  const root = el.shadowRoot!;
  if (root.querySelector("[data-menu-sheet]:not([hidden])")?.checkVisibility()) return "menu";
  if (!el.wide && root.querySelector("[data-selection-foot]")?.checkVisibility()) return "order";
  const menu = root.querySelector<HTMLElement>('[data-order-foot-bar] [data-foot="menu"]');
  return menu?.checkVisibility() === true ? "order" : undefined;
}

/** The buttons of a Menu/Order switch, should one be drawn again: toggles (`aria-pressed`) whose
 * name starts with Menu or Order in the current language. */
export function viewToggles(): Element[] {
  const words = [t("table.view_menu"), t("table.view_order")];
  return page
    .getByRole("button")
    .elements()
    .filter(
      (button) =>
        button.hasAttribute("aria-pressed") &&
        words.some((word) => button.textContent!.trim().startsWith(word)),
    );
}

/** The shown menu sheet's scroller, or null where no sheet is shown. */
export function menuSheetBody(el: HTMLElement): HTMLElement | null {
  return (
    el
      .shadowRoot!.querySelector("[data-menu-sheet]:not([hidden])")
      ?.shadowRoot?.querySelector<HTMLElement>(".body") ?? null
  );
}

/** The side-by-side menu column's scroller, or null where the menu is not side by side. */
export function wideMenuBody(el: TillTableOrderScreen): HTMLElement | null {
  return (
    el
      .shadowRoot!.querySelector(".columns [data-browsing]:not([hidden])")
      ?.shadowRoot?.querySelector<HTMLElement>(".body") ?? null
  );
}

/** The side-by-side order's own scroller, under its head and above its dock. */
export const orderPane = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;

/** What the order scrolls in: side by side its own pane, narrow `host`. */
export const orderScroller = (el: TillTableOrderScreen, host: HTMLElement) =>
  el.wide ? orderPane(el) : host;

/** Goes to Order while the menu sheet covers the screen's head; does nothing elsewhere. */
export async function leaveMenuSheet(el: TillTableOrderScreen): Promise<void> {
  if (shownView(el) === "menu") await showView(el, "order");
}

/** Last added's stepper under `root`: a `till-last-added` inside it, or its own shadow root. */
export function lastAddedStepper(root: ParentNode): HTMLElement | null {
  const inner = root.querySelector("till-last-added")?.shadowRoot ?? root;
  return inner.querySelector<HTMLElement>("wt-stepper[data-last-added-stepper]");
}

/** Last added's + (`1`) or its − (`-1`), which is the bin at a quantity of 1, once drawn. */
export async function lastAddedStep(
  root: ParentNode,
  by: -1 | 1 | "-1" | "1",
): Promise<HTMLButtonElement> {
  const stepper = lastAddedStepper(root) as HTMLElement & { updateComplete: Promise<unknown> };
  await stepper.updateComplete;
  return stepper.shadowRoot!.querySelector<HTMLButtonElement>(
    Number(by) === 1 ? 'button[data-step="1"]' : 'button[data-step="-1"], button[data-remove]',
  )!;
}

/** The count Last added's stepper draws, once drawn. */
export async function lastAddedCount(root: ParentNode): Promise<string> {
  const stepper = lastAddedStepper(root) as HTMLElement & { updateComplete: Promise<unknown> };
  await stepper.updateComplete;
  return stepper.shadowRoot!.querySelector(".count")!.textContent!.trim();
}

/** The page's padding `index.html` gives the till. */
export const PAGE_PADDING = 24;

/**
 * The screen in the real `till-shell` filling a `width` × `height` window with the page's padding:
 * in the wide POS drill box, or with `handheld` in the narrow POS Order tab inside the shell’s body.
 * Pass `formFactor` to select the shell presentation explicitly.
 */
export async function inWideShell(
  width: number,
  height: number,
  {
    handheld = false,
    formFactor,
    ...over
  }: Partial<TillTableOrderScreen> & { handheld?: boolean; formFactor?: FormFactor } = {},
) {
  await page.viewport(width, height);
  const { el: shell, host } = await mountWidget<TillShell>("till-shell", {
    formFactor: formFactor ?? (handheld ? "phone-portrait" : "till"),
    operatorName: "Ana",
  });
  Object.assign(host.style, {
    position: "fixed",
    inset: "0",
    boxSizing: "border-box",
    padding: `${PAGE_PADDING}px`,
  });
  host.style.setProperty("--wt-page-padding", `${PAGE_PADDING}px`);
  shell.style.height = "100%";
  const offered = over.products ?? products;
  const el = document.createElement("till-table-order-screen") as TillTableOrderScreen;
  Object.assign(el, {
    products: offered,
    menus: menuOf(offered),
    lines: [],
    orderId: "wo-4",
    draftStore: new DraftStore(),
    ...(handheld ? { embedded: true } : { slot: "drill" }),
    ...over,
  });
  shell.append(el);
  await shell.updateComplete;
  await resized(el);
  await shell.updateComplete;
  await resized(el);
  const region = shell.shadowRoot!.querySelector<HTMLElement>(".region")!;
  return { shell, el, host, region };
}

/** Presses the selecting header's Cancel, which ends selecting and clears the ticks. */
export async function cancelSelecting(el: TillTableOrderScreen): Promise<void> {
  el.shadowRoot!.querySelector("wt-selecting-header")!
    .shadowRoot!.querySelector<HTMLElement>("wt-button")!
    .click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-selection-foot]")).toBeNull();
  pastFootChange();
}

/** Ticks a row, which starts selecting: the selection foot takes the foot's place. */
export async function tickToSelect(el: TillTableOrderScreen, index = 0): Promise<void> {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-select="${index}"]`)!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-selection-foot]")).not.toBeNull();
  pastFootChange();
}

import { besideRefusals } from "../widgets/refusal-box.test-helpers.js";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { afterAll, afterEach, beforeAll, expect, it, describe, onTestFinished } from "vitest";
import { currentLocale, setLocale } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { page, userEvent } from "vitest/browser";
import { WorkingOrderStore } from "../state/working-order.js";
import { applyTokens, currentContentLanguages, setContentLanguages } from "@waitron/ui";
import type { Station } from "../api/kitchen-api.js";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  pickerCancel,
  placeGlyphsFractionally,
  resetPage,
  servedMenus,
  shownLines,
  staffNoticeIn,
  textRects,
  expectNoA11yViolations,
} from "../widgets/test-helpers.js";
import { WINDOW_BUTTON_FONT_SIZE } from "../window-button-size.js";
import "./till-counter-screen.js";
import "../widgets/till-shell.js";
import "../widgets/notice-strip.js";
import type { TillShell } from "../widgets/till-shell.js";
import type { TillTenderPay } from "../widgets/tender-pay.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import { doneness } from "../../test/dish-options.js";
import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

const originalLocale = currentLocale();
const originalContentLanguages = currentContentLanguages();

let phoneFont: FontFace;
beforeAll(async () => {
  phoneFont = await loadPhoneFont();
});
afterAll(() => {
  document.fonts.delete(phoneFont);
});

/** Draws `el` in {@link PHONE_FONT}, glyphs at fractions of a pixel, for a check of what fits. */
async function inPhoneFont(el: HTMLElement): Promise<void> {
  el.style.setProperty("--wt-font-family", PHONE_FONT);
  for (const tag of ["till-menu-browser", "till-basket"])
    placeGlyphsFractionally(el.shadowRoot!.querySelector(tag)!.shadowRoot!);
  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const name = inShadow(
    el.shadowRoot!.querySelector("till-menu-browser"),
    '[data-kind="product"] .name',
  );
  expect(getComputedStyle(name).fontFamily).toBe(PHONE_FONT);
  expect(getComputedStyle(name).textRendering).toBe("geometricprecision");
}

afterEach(async () => {
  cleanupWidgets();
  setLocale(originalLocale);
  setContentLanguages(originalContentLanguages);
  await resetPage();
});

function product(key: string, name: string, unitPrice: string): TillProduct {
  return {
    id: `p-${key}`,
    productId: `p-${key}`,
    menuItemId: `mi-drinks-${key}`,
    menuId: "drinks",
    available: true,
    name,
    unitPrice,
    category: null,
    allergens: null,
  };
}

const coffee = product("cafe", "Café solo", "1.50");
const croquettesDish = product("croquetas", "Croquetas", "7.80");
// Two stations, so each line offers Make at… as it does on a venue with a kitchen and a bar.
const stations: Station[] = [
  {
    id: "bar",
    name: "Bar",
    isDefault: true,
    active: true,
    open: true,
    byHand: null,
    sendsTo: null,
    why: "default" as const,
  },
  {
    id: "grill",
    name: "Grill",
    isDefault: false,
    active: true,
    open: true,
    byHand: null,
    sendsTo: null,
    why: "open" as const,
  },
];
const menus: TillZoneMenu[] = servedMenus(
  [{ id: "drinks", name: "Drinks", isDefault: true, versionId: "drinks-v1" }],
  [coffee, croquettesDish].map((each) => ({
    id: each.menuItemId!,
    menuId: "drinks",
    productId: each.id,
  })),
);

async function mountCounter(
  width: number,
  height: number,
  croquetteQuantity = "15",
  scale = 100,
): Promise<HTMLElement> {
  await pageAt(width, height, scale);
  expect(window.innerWidth).toBe(width);
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  store.addProduct(croquettesDish, croquetteQuantity);
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store,
    products: [coffee, croquettesDish],
    menus,
    selectedMenuId: "drinks",
    makeAtStations: stations,
  });
  el.style.setProperty("--wt-font-size-till-action", WINDOW_BUTTON_FONT_SIZE);
  return el;
}

async function inTillShell(screen: TillCounterScreen): Promise<void> {
  const { host, el: shell } = await mountWidget<TillShell>("till-shell", {
    formFactor: "till",
    activeScreen: "counter",
    operatorName: "Alex",
    counterZones: [{ id: "bar", name: screen.zoneName ?? "Bar" }],
    selectedCounterZoneId: "bar",
  });
  host.style.height = "100%";
  shell.style.height = "100%";
  shell.append(screen);
  await screen.updateComplete;
}

function inShadow(host: Element | null | undefined, selector: string): HTMLElement {
  const found = host?.shadowRoot?.querySelector<HTMLElement>(selector);
  if (found === null || found === undefined) throw new Error(`no ${selector}`);
  return found;
}

/** The share of `target` the browser reports on screen: an `overflow` ancestor that cuts it off
 * lowers this, where its own bounding box would still report it inside the viewport. The page alone
 * is scrolled to bring it level with the viewport first, so a target below the fold of a stacked
 * layout is not mistaken for a clipped one. */
async function shownShare(target: HTMLElement): Promise<number> {
  const top = target.getBoundingClientRect().top;
  if (top < 0 || top > innerHeight / 2) window.scrollBy(0, top - innerHeight / 4);
  const ratio = await new Promise<number>((resolve) => {
    const observer = new IntersectionObserver((entries) => {
      observer.disconnect();
      resolve(entries.at(-1)!.intersectionRatio);
    });
    observer.observe(target);
  });
  return Math.round(ratio * 100) / 100;
}

/** Each control a selling till needs from the basket side, by name, with the card it belongs to. */
function sellingControls(el: HTMLElement): Record<string, [HTMLElement, HTMLElement]> {
  const card = (tag: string) => el.shadowRoot!.querySelector<HTMLElement>(tag)!;
  const basket = card("till-basket");
  const tender = card("till-tender-pay");
  const controls: Record<string, [HTMLElement, HTMLElement]> = {};
  for (const line of basket.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-row]")) {
    const name = line.querySelector(".row-name")!.textContent!.trim();
    controls[`${name} price`] = [line.querySelector<HTMLElement>(".row-price")!, basket];
    controls[`${name} row`] = [line, basket];
  }
  controls.total = [inShadow(tender, ".foot-amount"), tender];
  controls["pay button"] = [inShadow(tender, "[data-counter-pay]"), tender];
  return controls;
}

/** "whole" for a control wholly on screen and inside its own card's box; otherwise what was seen. A
 * control spilling past its card can still be on screen, on a wider page than the card allows. */
async function placement(el: HTMLElement): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const [name, [target, card]] of Object.entries(sellingControls(el))) {
    const share = await shownShare(target);
    const spill = Math.round(
      target.getBoundingClientRect().right - card.getBoundingClientRect().right,
    );
    result[name] = share === 1 && spill <= 0 ? "whole" : `${share} shown, ${spill}px past its card`;
  }
  return result;
}

const allWhole = Object.fromEntries(
  [
    "Café solo price",
    "Café solo row",
    "Croquetas\u00a0×\u00a015 price",
    "Croquetas\u00a0×\u00a015 row",
    "total",
    "pay button",
  ].map((name) => [name, "whole"]),
);

const box = (el: HTMLElement, tag: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(tag)!.getBoundingClientRect();

// What this browser does with one long word, so a CI log says which browser hyphenated what before
// the layout cases below rely on it.
it.each(["es", "en"])("one long word in a 70 px box under lang=%s", async (lang) => {
  await document.fonts.ready;
  const word = document.createElement("div");
  word.lang = lang;
  word.style.cssText = "width: 70px; font: 16px system-ui; hyphens: auto; overflow-wrap: normal;";
  word.textContent = "Strawberries";
  document.body.append(word);
  try {
    const rects = textRects(word);
    const lines = new Set(rects.map((rect) => Math.round(rect.top))).size;
    const right = Math.round(
      Math.max(...rects.map((rect) => rect.right)) - word.getBoundingClientRect().left,
    );
    const seen = `${navigator.userAgent}: ${lines} lines, right edge ${right}px`;
    if (lang === "es") expect(lines, seen).toBeGreaterThan(1);
    else expect(lines, seen).toBe(1);
  } finally {
    word.remove();
  }
});

type MenuLayout = "wide" | "compact" | "sheet";

/** A 130% case must draw scaled text. */
function expectDrawnAt(el: HTMLElement, scale: number): void {
  const name = inShadow(
    el.shadowRoot!.querySelector("till-menu-browser"),
    '[data-kind="product"][data-in-order] .name',
  );
  expect(getComputedStyle(name).fontSize, `counted name at ${scale}%`).toBe(
    scale === 130 ? "20.5px" : "16px",
  );
}

it.each([100, 130])(
  "on a 1280 × 800 till at %i%, the basket stays beside the menu, the pay buttons are whole and Pay ends above the screen's bottom",
  async (scale) => {
    const el = await mountCounter(1280, 800, "2", scale);
    await document.fonts.ready;
    expectDrawnAt(el, scale);
    expect(scrollY).toBe(0);
    const pay = inShadow(el.shadowRoot!.querySelector("till-tender-pay"), "[data-counter-pay]");
    expect(pay.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(1280);
    const browser = box(el, "till-menu-browser");
    const basket = box(el, "till-basket");
    expect(basket.left).toBeGreaterThanOrEqual(browser.right);
    expect(basket.top).toBeLessThan(browser.bottom);
    const shown = await placement(el);
    const outsideBasket = ["total", "pay button"];
    expect(Object.fromEntries(outsideBasket.map((name) => [name, shown[name]]))).toEqual(
      Object.fromEntries(outsideBasket.map((name) => [name, "whole"])),
    );
  },
);

it.each([100, 130])("at 1024 × 768 and %i%, every selling control is whole", async (scale) => {
  const el = await mountCounter(1024, 768, "15", scale);
  await document.fonts.ready;
  expectDrawnAt(el, scale);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(1024);
  expect(await placement(el)).toEqual(allWhole);
});

it.each([100, 130])(
  "on a 390 px phone at %i%, the order has room for every selling control",
  async (scale) => {
    const el = await mountCounter(390, 844, "15", scale);
    await document.fonts.ready;
    expectDrawnAt(el, scale);
    expect(box(el, "till-basket").width).toBeGreaterThan(300);
    expect(box(el, "till-menu-browser").width).toBe(0);
    expect(await placement(el)).toEqual(allWhole);
  },
);

const LONG_NAMES = [
  "Cheeseburger",
  "Strawberries and cream",
  "Hamburger",
  "Mushrooms with garlic",
  "Meatballs",
  "Aubergines",
  "Watermelon",
  "Elderflower lemonade",
  "Chocolate",
  "Raspberries",
  "Blackcurrant",
  "Gingerbread",
].map((name, index) => product(`long-name-${index}`, name, "9.50"));

/** The counter at `scale` under content language `lang`, the long names on its tiles and the first,
 * second and fourth on its bill, with every break other than a hyphen switched off, in a phone's
 * font; a Counter too narrow for the menu beside the order has its Menu sheet open. */
async function mountLongNames(
  width: number,
  height: number,
  lang: string,
  scale: number,
  layout: MenuLayout,
): Promise<HTMLElement> {
  setContentLanguages({ defaultLanguage: lang, languages: [lang] });
  await pageAt(width, height, scale);
  const store = new WorkingOrderStore();
  for (const index of [0, 1, 3]) store.addProduct(LONG_NAMES[index]!, "1");
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store,
    products: LONG_NAMES,
    menus: servedMenus(
      [{ id: "drinks", name: "Drinks", isDefault: true, versionId: "drinks-v1" }],
      LONG_NAMES.map((each) => ({ id: each.menuItemId!, menuId: "drinks", productId: each.id })),
    ),
    selectedMenuId: "drinks",
    makeAtStations: stations,
  });
  el.style.setProperty("--wt-font-size-till-action", WINDOW_BUTTON_FONT_SIZE);
  const noBreak = new CSSStyleSheet();
  noBreak.replaceSync(".name, .product-name { overflow-wrap: normal !important; }");
  for (const tag of ["till-menu-browser", "till-basket"]) {
    const root = el.shadowRoot!.querySelector(tag)!.shadowRoot!;
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, noBreak];
  }
  await inPhoneFont(el);
  expect(el.wide).toBe(layout !== "sheet");
  if (layout !== "sheet") {
    expectDrawnAt(el, scale);
    return el;
  }
  await userEvent.click(
    inShadow(el.shadowRoot!.querySelector("till-tender-pay"), '[data-foot="menu"]'),
  );
  await el.shadowRoot!.querySelector("till-menu-browser")!.updateComplete;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expectDrawnAt(el, scale);
  return el;
}

interface DrawnName {
  name: string;
  /** The name's own box, which its text must stay inside. */
  box: HTMLElement;
  text: HTMLElement;
  /** A tile's name, which ends a line it cannot fit in "…" rather than breaking a word. */
  tile: boolean;
}

function drawnNames(el: HTMLElement): DrawnName[] {
  const browser = el.shadowRoot!.querySelector("till-menu-browser")!.shadowRoot!;
  const basket = el.shadowRoot!.querySelector("till-basket")!.shadowRoot!;
  const tiles = [...browser.querySelectorAll<HTMLElement>('[data-kind="product"] .name')];
  const lines = [...basket.querySelectorAll<HTMLElement>(".row-name .product-name")];
  return [
    ...tiles.map((text) => ({
      name: `tile ${text.textContent!.trim()}`,
      box: text,
      text,
      tile: true,
    })),
    ...lines.map((text) => ({
      name: `bill ${text.textContent!.trim()}`,
      box: text.closest<HTMLElement>(".row-text")!,
      text,
      tile: false,
    })),
  ];
}

/** Each name whose drawn text runs outside its own box, with that box's width. */
function overflows(names: DrawnName[]): string[] {
  return names.flatMap(({ name, box: own, text, tile }) => {
    const edge = own.getBoundingClientRect();
    const out = tile
      ? shownLines(text).some(
          (line) => line.text.left < edge.left - 0.5 || line.right > edge.right + 0.5,
        )
      : textRects(text).some(
          (rect) => rect.left < edge.left - 0.5 || rect.right > edge.right + 0.5,
        );
    return out ? [`${name} (box ${Math.round(edge.width)}px)`] : [];
  });
}

/** Each word drawn on more than one line. */
function brokenWords(names: DrawnName[]): string[] {
  return names.flatMap(({ name, text }) => {
    const node = [...text.childNodes].find(
      (child) => child.nodeType === Node.TEXT_NODE && child.textContent!.trim() !== "",
    )!;
    const broken: string[] = [];
    for (const match of node.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const tops = new Set(
        [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)),
      );
      if (tops.size > 1) broken.push(`${name}: ${match[0]}`);
    }
    return broken;
  });
}

it.each<[number, number, number, MenuLayout]>([
  [1280, 800, 130, "wide"],
  [1024, 768, 130, "wide"],
  [800, 1280, 130, "compact"],
  [844, 390, 100, "compact"],
  [844, 390, 130, "compact"],
  [700, 1000, 130, "sheet"],
  [390, 844, 130, "sheet"],
])(
  "at %ix%i and %i%, long names under Spanish stay inside their boxes, a bill line breaking a word only with a hyphen and a tile never",
  async (width, height, scale, layout) => {
    const el = await mountLongNames(width, height, "es", scale, layout);
    const names = drawnNames(el);
    expect(names.length, "tiles and bill lines drawn").toBe(LONG_NAMES.length + 3);
    const over = overflows(names);
    const broken = brokenWords(names);
    const seen = [
      navigator.userAgent,
      `overflowing: ${over.join(", ") || "none"}`,
      `words on two lines: ${broken.join(", ") || "none"}`,
    ].join("; ");
    expect(over.length, seen).toBe(0);
    expect(
      broken.filter((word) => word.startsWith("tile ")),
      seen,
    ).toEqual([]);
  },
);

it("the same names under English stay inside their boxes too, no tile breaking a word", async () => {
  const el = await mountLongNames(1280, 800, "en", 130, "wide");
  const names = drawnNames(el);
  expect(names.length, "tiles and bill lines drawn").toBe(LONG_NAMES.length + 3);
  expect(overflows(names), navigator.userAgent).toEqual([]);
  expect(brokenWords(names).filter((word) => word.startsWith("tile "))).toEqual([]);
});

it("opens Menu on a phone and returns to the same Counter order after adding a dish", async () => {
  const el = (await mountCounter(390, 844, "5")) as TillCounterScreen;
  setLocale("es-ES");
  el.orderFlow = "ticket_then_pay";
  await el.updateComplete;
  const root = el.shadowRoot!;
  const pay = root.querySelector("till-tender-pay")!;
  await pay.updateComplete;
  const menu = pay.shadowRoot!.querySelector<HTMLElement>('[data-foot="menu"]');
  await inPhoneFont(el);
  const payLabel = inShadow(pay, ".pay-label");
  expect(getComputedStyle(payLabel).fontFamily).toBe(PHONE_FONT);
  const amount = payLabel.querySelector(".foot-amount")!;
  const button = inShadow(pay, '[data-foot="pay"]').getBoundingClientRect();
  for (const rect of [...textRects(payLabel), ...textRects(amount)]) {
    expect(rect.left - button.left).toBeGreaterThanOrEqual(8);
    expect(button.right - rect.right).toBeGreaterThanOrEqual(8);
    expect(rect.bottom).toBeLessThanOrEqual(button.bottom);
  }
  expect(textRects(amount)[0]!.top).toBeGreaterThan(textRects(payLabel)[0]!.top);
  expect(button.height).toBe(52);
  expect(textRects(inShadow(pay, '[data-foot="send"]'))).toHaveLength(1);
  expect(menu).not.toBeNull();
  pastEarlyPress();
  await userEvent.click(menu!);
  const sheet = root.querySelector<HTMLElement>("[data-menu-sheet]")!;
  expect(sheet).toBeVisible();
  const browser = root.querySelector("till-menu-browser")!;
  await browser.updateComplete;
  await userEvent.click(browser.shadowRoot!.querySelector<HTMLElement>('[data-kind="product"]')!);
  expect(sheet.querySelector("[data-menu-foot-new]")?.textContent).toContain("42,00");
  pastEarlyPress();
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-menu-foot]")!);
  expect(sheet.closest("[inert]"), "closed at once").not.toBeNull();
  expect(root.querySelector("till-basket")).toBeVisible();
  await expect.element(sheet).not.toBeVisible();
  expect(el.store.lines.map((line) => [line.product.name, line.quantity])).toEqual([
    ["Café solo", "2"],
    ["Croquetas", "5"],
  ]);
});

const countedDishSizes = [
  [1024, 768],
  [390, 844],
  [800, 1280],
  [844, 390],
  [1280, 800],
];
it.each(countedDishSizes)(
  "draws the whole name of a counted Spanish dish on a %i × %i Counter",
  async (width, height) => {
    const screen = (await mountCounter(width, height, "2")) as TillCounterScreen;
    setLocale("es-ES");
    const hamburger = product("burger", "Hamburguesa", "13.50");
    screen.products = [
      coffee,
      hamburger,
      croquettesDish,
      product("salad", "Ensalada de tomate", "6.00"),
      product("patatas", "Patatas bravas", "7.45"),
      product("tart", "Tarta de queso", "6.35"),
      product("water", "Agua", "1.50"),
      product("lemonade", "Limonada", "3.25"),
    ];
    screen.menus = servedMenus(
      [{ id: "drinks", name: "Drinks", isDefault: true, versionId: "drinks-v1" }],
      screen.products.map((dish) => ({
        id: dish.menuItemId!,
        menuId: "drinks",
        productId: dish.id,
      })),
    );
    screen.store.addMerging(hamburger, "1");
    await inTillShell(screen);
    const tender = screen.shadowRoot!.querySelector("till-tender-pay")!;
    await tender.updateComplete;
    if (width === 390) await userEvent.click(inShadow(tender, '[data-foot="menu"]'));
    const browser = screen.shadowRoot!.querySelector("till-menu-browser")!;
    await browser.updateComplete;
    await inPhoneFont(screen);
    const name = [
      ...browser.shadowRoot!.querySelectorAll<HTMLElement>('[data-kind="product"] .name'),
    ].find((tile) => tile.textContent?.trim() === "Hamburguesa")!;
    expect(name).toBeVisible();
    const word = [...name.childNodes].find((node) => node.textContent?.trim() === "Hamburguesa")!;
    expect(textRects(word)).toHaveLength(1);
    await expect
      .poll(() =>
        Math.max(name.scrollWidth - name.clientWidth, name.scrollHeight - name.clientHeight),
      )
      .toBeLessThanOrEqual(1);
  },
);

it("enters a weighed dish in Menu and can remove it from the ticket", async () => {
  const el = (await mountCounter(390, 844, "2")) as TillCounterScreen;
  el.products = [{ ...coffee, pricingUnit: "weight" }, croquettesDish];
  await el.updateComplete;
  const pay = el.shadowRoot!.querySelector("till-tender-pay")!;
  await pay.updateComplete;
  await userEvent.click(pay.shadowRoot!.querySelector<HTMLElement>('[data-foot="menu"]')!);
  const browser = el.shadowRoot!.querySelector("till-menu-browser")!;
  await browser.updateComplete;
  await userEvent.click(browser.shadowRoot!.querySelector<HTMLElement>('[data-kind="product"]')!);
  const entry = browser.shadowRoot!.querySelector("till-tender-pay[weighonly]");
  const amount = entry?.shadowRoot?.querySelector("wt-price-input");
  besideRefusals().say("held.stale");
  await expect
    .poll(() => entry?.shadowRoot?.querySelector(".form-message")?.textContent?.trim())
    .toBe("held.stale");
  expect(amount).toBeVisible();
  expect(pay.shadowRoot!.querySelector("wt-price-input")).toBeNull();
  await userEvent.fill(amount!.shadowRoot!.querySelector("input")!, "0.350");
  await userEvent.click(inShadow(entry, ".add"));
  pastEarlyPress();
  await userEvent.click(inShadow(el, "[data-menu-foot]"));
  expect(el.store.lines[2]!.quantity).toBe("0.350");
  const basket = el.shadowRoot!.querySelector("till-basket")!;
  await userEvent.click(inShadow(basket, '[data-draft-row="2"]'));
  await userEvent.click(basket.querySelector<HTMLElement>("[data-draft-open-remove]")!);
  expect(el.store.lineCount).toBe(2);
});

it("keeps the opened ticket row and Pay in reach on a sideways 844 × 390 till", async () => {
  const screen = (await mountCounter(844, 390, "2")) as TillCounterScreen;
  setLocale("es-ES");
  screen.counterFloor = true;
  screen.zoneName = "Bar de abajo";
  screen.orderFlow = "ticket_then_pay";
  screen.service = { ...screen.service!, periodName: "Lunch" };
  await inTillShell(screen);
  const basket = screen.shadowRoot!.querySelector("till-basket")!;
  const top = basket.shadowRoot!.querySelector("wt-top-bar")!;
  expect(top).toBeVisible();
  const back = top.shadowRoot!.querySelector(".back wt-button")!;
  expect(back.querySelector('wt-icon[name="home"]')).toBeVisible();
  expect(back).toHaveAttribute("aria-label", "Bar de abajo");
  expect(top.querySelector(".bill-actions")).toBeVisible();
  expect(screen.shadowRoot!.querySelector("[data-service-zone]")).toBeNull();
  const title = screen.shadowRoot!.querySelector("#counter-title")!;
  expect(title.textContent!.trim()).toBe(es["counter.floor_new"]);
  await document.fonts.ready;
  expect(textRects(title.querySelector(".order-title")!)).toHaveLength(1);
  const scroller = basket.parentElement!;
  const settled = new Promise<void>((resolve) => {
    scroller.addEventListener("scrollend", () => resolve(), { once: true });
  });
  for (let index = 0; index < 5; index++) screen.store.addProduct(croquettesDish, "1");
  await basket.updateComplete;
  const lastRow = inShadow(basket, '[data-draft-row="6"]');
  expect(lastRow.getBoundingClientRect().bottom).toBeGreaterThan(
    scroller.getBoundingClientRect().bottom,
  );
  await settled;
  await new Promise((resolve) => setTimeout(resolve, 0));
  // End the reveal's follow-up checks before positioning the basket for the row click.
  scroller.dispatchEvent(new PointerEvent("pointerdown"));
  scroller.scrollTop = scroller.scrollHeight;
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(top.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    scroller.getBoundingClientRect().top,
  );
  const heading = top.shadowRoot!.querySelector(".title")!.getBoundingClientRect();
  expect(title.getBoundingClientRect().right).toBeLessThanOrEqual(heading.right + 1);
  scroller.scrollTop = 0;
  const row = inShadow(basket, '[data-draft-row="0"]');
  await userEvent.click(row);
  await document.fonts.ready;
  const options = basket.querySelector<HTMLElement>("[data-draft-open-options]")!;
  await expect
    .poll(() => {
      const area = scroller.getBoundingClientRect();
      return {
        headingOverlap: Math.max(
          0,
          top.getBoundingClientRect().bottom - row.getBoundingClientRect().top - 1,
        ),
        optionsOverflow: Math.max(0, options.getBoundingClientRect().bottom - area.bottom - 1),
      };
    })
    .toEqual({ headingOverlap: 0, optionsOverflow: 0 });
  expect(
    inShadow(
      screen.shadowRoot!.querySelector("till-tender-pay"),
      '[data-foot="pay"]',
    ).getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(390);
  const tender = screen.shadowRoot!.querySelector("till-tender-pay");
  const foot = inShadow(tender, "[data-counter-order-foot]");
  expect(foot.querySelector(".hold")).toBeNull();
  expect(textRects(foot.querySelector(".pay-label")!)[0]?.top).toBe(
    textRects(foot.querySelector(".foot-amount")!)[0]?.top,
  );
  expect(screen.shadowRoot!.querySelector("till-last-added")).toBeNull();
  const tile = inShadow(
    screen.shadowRoot!.querySelector("till-menu-browser"),
    '[data-kind="product"]',
  );
  expect(tile.getBoundingClientRect().bottom).toBeLessThanOrEqual(390);
});

it.each([
  [1920, 1080, 420],
  [390, 844, 390],
])(
  "centres dish actions and keeps the bill menu over Counter at %i × %i",
  async (width, height, sheetWidth) => {
    const el = await mountCounter(width, height);
    const basket = inShadow(el, "till-basket");
    await userEvent.click(inShadow(basket, '[data-draft-row="0"]'));
    const dish = inShadow(basket, '[data-draft-dish-sheet="0"]');
    await slidIn(actionSheetPart(dish.shadowRoot!));
    await userEvent.click(basket.querySelector<HTMLElement>("[data-draft-open-options]")!);
    const picker = inShadow(basket, "till-modifier-picker");
    const menu = inShadow(basket, "wt-row-actions");
    const order = inShadow(el, ".basket-cell").getBoundingClientRect();
    const area = width === 390 ? { left: 0, right: width } : order;
    if (width > 390) expect(area.right).toBeLessThan(width);
    const checkPlacement = (sheet: Element) => {
      const box = sheet.getBoundingClientRect();
      expect(box.width).toBe(sheetWidth);
      expect(box.left + box.width / 2).toBeCloseTo((area.left + area.right) / 2, 0);
    };
    checkPlacement(inShadow(picker, "wt-full-screen-panel"));
    await userEvent.click(pickerCancel(picker));
    await expect.poll(() => basket.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
    const row = inShadow(basket, '[data-draft-row="0"]');
    await expect.poll(() => row.matches(":focus")).toBe(true);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(dish.hasAttribute("data-open")).toBe(false);
    await userEvent.click(row);
    await expect.poll(() => dish.hasAttribute("data-open")).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => dish.hasAttribute("data-open")).toBe(false);
    const trigger = inShadow(menu, "button[part=trigger]");
    await userEvent.click(trigger);
    await slidIn(actionSheetPart(menu.shadowRoot!));
    const sheet = actionSheetPart(menu.shadowRoot!).getBoundingClientRect();
    if (width === 390) {
      expect(sheet).toMatchObject({ left: 0, right: 390 });
    } else {
      expect(sheet.width).toBe(420);
      expect(sheet.left).toBeGreaterThanOrEqual(area.left - 0.5);
      expect(sheet.right).toBeLessThanOrEqual(area.right + 0.5);
      expect(sheet.top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 8, 0);
    }
  },
);

it("centres a menu tile's dish options over the order on a 1920 × 1080 Counter, following it when the window narrows to 1280", async () => {
  await pageAt(1920, 1080);
  const steak = { ...croquettesDish, offeredModifiers: [doneness] };
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store: new WorkingOrderStore(),
    products: [coffee, steak],
    menus,
    selectedMenuId: "drinks",
    makeAtStations: stations,
  });
  const browser = inShadow(el, "till-menu-browser");
  await userEvent.click(
    [...browser.shadowRoot!.querySelectorAll<HTMLElement>('[data-kind="product"]')].find((tile) =>
      tile.textContent!.includes("Croquetas"),
    )!,
  );
  await expect.poll(() => browser.shadowRoot!.querySelector("till-modifier-picker")).not.toBeNull();
  const panel = inShadow(inShadow(browser, "till-modifier-picker"), "wt-full-screen-panel");
  const order = inShadow(el, ".basket-cell").getBoundingClientRect();
  expect(order.right).toBeLessThan(1920);
  await expect.poll(() => panel.getBoundingClientRect().width).toBe(420);
  const box = panel.getBoundingClientRect();
  expect(box.left + box.width / 2).toBeCloseTo((order.left + order.right) / 2, 0);
  await page.viewport(1280, 1080);
  const orderNow = () => inShadow(el, ".basket-cell").getBoundingClientRect();
  await expect.poll(() => orderNow().right).toBeLessThan(1280);
  await expect
    .poll(() => {
      const sheet = panel.getBoundingClientRect();
      return sheet.left + sheet.width / 2 - (orderNow().left + orderNow().right) / 2;
    })
    .toBeCloseTo(0, 0);
});

it("keeps a short dish name in one line in the upright 800 px Counter ticket", async () => {
  const el = (await mountCounter(800, 1280, "5")) as TillCounterScreen;
  setLocale("es-ES");
  el.orderFlow = "ticket_then_pay";
  await el.updateComplete;
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  const payLabel = inShadow(tender, ".pay-label");
  expect(textRects(payLabel)[0]?.top).toBe(
    textRects(payLabel.querySelector(".foot-amount")!)[0]?.top,
  );
  expect(textRects(inShadow(tender, '[data-foot="send"]'))).toHaveLength(1);
  const basket = el.shadowRoot!.querySelector("till-basket")!;
  const name = inShadow(basket, '[data-draft-row="1"] .product-name');
  expect(name.textContent?.trim()).toBe("Croquetas");
  expect(textRects(name)).toHaveLength(1);
  await userEvent.click(inShadow(basket, '[data-draft-row="1"]'));
  const options = basket.querySelector("[data-draft-open-options]")!;
  const note = basket.querySelector("[data-draft-open-note]")!;
  await slidIn(actionSheetPart(inShadow(basket, '[data-draft-dish-sheet="1"]').shadowRoot!));
  expect(options.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    note.getBoundingClientRect().top,
  );
  expect(options.getBoundingClientRect().left).toBe(note.getBoundingClientRect().left);
});

it("fits the Spanish Pay amount and Send count on a wide till", async () => {
  const screen = (await mountCounter(1280, 800, "5")) as TillCounterScreen;
  setLocale("es-ES");
  screen.orderFlow = "ticket_then_pay";
  screen.store.addProduct(product("extra", "Extra", "2.05"), "1");
  await inTillShell(screen);
  const tender = screen.shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  await document.fonts.ready;
  const label = inShadow(tender, ".pay-label");
  const amount = inShadow(tender, ".foot-amount");
  expect(amount.textContent).toBe("42,55 €");
  expect(tender.shadowRoot!.querySelector(".hold")).toBeNull();
  expect(textRects(label)[0]?.top).toBe(textRects(amount)[0]?.top);
  expect(textRects(inShadow(tender, '[data-foot="send"]'))).toHaveLength(1);
});

it("on a 1280 px till, keeps the basket beside the menu, with the total and the pay buttons whole", async () => {
  const el = await mountCounter(1280, 800, "2");
  const browser = box(el, "till-menu-browser");
  const basket = box(el, "till-basket");
  expect(basket.left).toBeGreaterThanOrEqual(browser.right);
  expect(basket.top).toBeLessThan(browser.bottom);
  const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
  const foot = inShadow(tender, "[data-counter-order-foot]");
  const pay = inShadow(tender, '[data-foot="pay"]');
  expect(foot.querySelector(".hold")).toBeNull();
  expect(foot.getBoundingClientRect().right - pay.getBoundingClientRect().right).toBeLessThan(20);
  const ticket = inShadow(el, ".basket-cell");
  expect(
    foot.getBoundingClientRect().top - ticket.getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(1);
  const shown = await placement(el);
  const outsideBasket = ["total", "pay button"];
  expect(Object.fromEntries(outsideBasket.map((name) => [name, shown[name]]))).toEqual(
    Object.fromEntries(outsideBasket.map((name) => [name, "whole"])),
  );
});

it("keeps the ticket usable when a till narrows to a phone's width while open", async () => {
  const el = await mountCounter(1280, 800);
  await page.viewport(390, 844);
  await (el as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  await expect.poll(() => box(el, "till-menu-browser").width).toBe(0);
  expect(await placement(el)).toEqual(allWhole);
});

it.each([390, 1280])(
  "draws the ticket's top bar at the screen body's top and the order foot at its bottom at %i px",
  async (width) => {
    const el = await mountCounter(width, 844, "2");
    expect(el.hasAttribute("wide")).toBe(width === 1280);
    const body = inShadow(el, ".body.grid-body").getBoundingClientRect();
    const bar = inShadow(el.shadowRoot!.querySelector("till-basket"), "wt-top-bar");
    const tender = el.shadowRoot!.querySelector("till-tender-pay")!;
    const foot = inShadow(tender, "[data-counter-order-foot]").getBoundingClientRect();
    expect(bar.getBoundingClientRect().top).toBe(body.top);
    expect(foot.bottom).toBe(body.bottom);
  },
);

it("draws a Counter ticket in the till at 390 px with its top bar on the page's top edge and its foot at the window edge", async () => {
  // The page's padding reads the tokens from the document, as the till's own page does.
  applyTokens(document.documentElement);
  onTestFinished(() => document.documentElement.removeAttribute("data-wt-theme-root"));
  const screen = (await mountCounter(390, 844, "2")) as TillCounterScreen;
  screen.counterFloor = true;
  await inTillShell(screen);
  const basket = screen.shadowRoot!.querySelector("till-basket")!;
  await basket.updateComplete;
  // Nothing sits above the shell here, so the top bar meets the page's top edge, over its padding.
  expect(parseFloat(getComputedStyle(document.body).paddingTop)).toBeGreaterThan(0);
  const bar = inShadow(basket, "wt-top-bar").getBoundingClientRect();
  expect(bar.top).toBe(0);
  const tender = screen.shadowRoot!.querySelector("till-tender-pay")!;
  const foot = inShadow(tender, "[data-counter-order-foot]").getBoundingClientRect();
  expect(foot.bottom).toBe(inShadow(screen, ".body.grid-body").getBoundingClientRect().bottom);
  expect(
    document.querySelector("till-shell")!.shadowRoot!.querySelector(".floor-controls"),
  ).toBeNull();
  expect(foot.bottom).toBe(innerHeight);
  const menuButton = inShadow(tender, '[data-foot="menu"]');
  expect(menuButton.getBoundingClientRect().left - foot.left).toBe(12);
  for (let i = 0; i < 20; i++)
    screen.store.addProduct(product(`more-${i}`, `Dish ${i}`, "1.00"), "1");
  await basket.updateComplete;
  const cell = inShadow(screen, ".basket-cell");
  expect(cell.hasAttribute("data-head-scrolls")).toBe(false);
  cell.scrollTop = 300;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(cell.scrollTop).toBeGreaterThan(0);
  expect(inShadow(basket, "wt-top-bar").getBoundingClientRect().top, "scrolled").toBe(0);

  const notice = await staffNoticeIn(document.querySelector("till-shell")!);
  await screen.updateComplete;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const noticeBox = notice.getBoundingClientRect();
  expect(noticeBox.height, "the notice drawn").toBeGreaterThan(0);
  expect(noticeBox.bottom, "the notice above the top bar").toBeLessThanOrEqual(
    inShadow(basket, "wt-top-bar").getBoundingClientRect().top,
  );
  expect(noticeBox.top, "the notice at the page's top edge").toBe(0);
});

it.each([390, 720, 1024, 1280, 1920])(
  "keeps a three-digit line and its price inside its basket at %i px",
  async (width) => {
    const el = await mountCounter(width, 800);
    const store = (el as HTMLElement & { store: WorkingOrderStore }).store;
    for (const quantity of ["1", "2", "15"]) {
      store.addProduct(
        product(`long-${quantity}`, "A dish with a very long unbrokennameandmoretext", "7.80"),
        quantity,
      );
    }
    const basket = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "till-basket",
    )!;
    await basket.updateComplete;
    const edge = basket.getBoundingClientRect();
    const prices = basket.shadowRoot!.querySelectorAll<HTMLElement>(".row-price");
    expect(prices).toHaveLength(5);
    for (const price of prices) {
      const rect = price.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(edge.left);
      expect(rect.right).toBeLessThanOrEqual(edge.right);
    }
  },
);

describe.each(["light", "dark"] as const)("sale rail in %s theme", (theme) => {
  describe.each(["en-GB", "es-ES"])("sale rail in %s", (locale) => {
    it.each([
      [1280, 800],
      [1024, 768],
    ])(
      "keeps total and payment controls visible while a long basket scrolls at %i × %i",
      async (width, height) => {
        const grid = await mountCounter(width, height);
        const counter = grid as TillCounterScreen;
        setLocale(locale);
        counter.serviceZones = [
          {
            id: "bar",
            name: "Downstairs bar",
            departmentId: "bar",
            departmentName: "Bar",
            serviceMode: "prepay",
          },
        ];
        counter.selectedServiceZoneId = "bar";
        counter.cardProvider = "simulator";
        counter.menus = [
          { ...menus[0]!, name: "Casa Delgado" },
          { ...menus[0]!, id: "lunch", name: "Menú del Día", isDefault: false },
          { ...menus[0]!, id: "dinner", name: "Dinner and special occasions", isDefault: false },
          { ...menus[0]!, id: "drinks-extra", name: "Drinks and cocktails", isDefault: false },
        ];
        counter.products = [
          { ...coffee, diet: { vegan: "yes", vegetarian: "yes", contains: [] } },
          croquettesDish,
        ];
        const { el: shell, host } = await mountWidget<TillShell>(
          "till-shell",
          {
            formFactor: "till",
            transferAvailable: true,
            canSwitchProfile: true,
            activeScreen: "counter",
            operatorName: "Administradora",
            affordances: ["station", "expo", "schedule", "find-bill"],
          },
          theme,
        );
        host.style.height = `${height - 109}px`;
        host.style.marginTop = "61px";
        shell.style.height = "100%";
        shell.append(counter);
        for (let i = 0; i < 25; i++) {
          counter.store.addProduct(product(`long-${i}`, `Long dish name ${i}`, "117.00"), "1");
        }
        await counter.updateComplete;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await expect
          .element(
            page.getByRole("button", {
              name: locale === "es-ES" ? "Carta: Casa Delgado" : "Menu: Casa Delgado",
              exact: true,
            }),
          )
          .toBeVisible();
        await expect
          .element(
            page.getByRole("button", {
              name: locale === "es-ES" ? "Filtros" : "Filter",
              exact: true,
            }),
          )
          .toBeVisible();
        const controls = sellingControls(grid);
        for (const name of ["total", "pay button"]) {
          const [control] = controls[name]!;
          const rect = control.getBoundingClientRect();
          expect(rect.top, name).toBeGreaterThanOrEqual(0);
          expect(rect.bottom, name).toBeLessThanOrEqual(height);
        }
        const basket = grid.shadowRoot!.querySelector<HTMLElement>("till-basket")!;
        const scroller = inShadow(grid, "[data-draft-pane]");
        expect(scroller).toBe(basket.parentElement);
        const dock = inShadow(grid, "[data-order-dock]");
        expect(dock).toContainElement(grid.shadowRoot!.querySelector("till-tender-pay"));
        expect(scroller.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          dock.getBoundingClientRect().top,
        );
        expect(scroller.clientHeight).toBeGreaterThanOrEqual(44);
        expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
        scroller.scrollTop = scroller.scrollHeight;
        expect(scroller.scrollTop).toBeGreaterThan(0);
        const lastRow = [
          ...basket.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-row]"),
        ].at(-1)!;
        expect(lastRow.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          scroller.getBoundingClientRect().bottom,
        );
        await expectNoA11yViolations(host);
      },
    );
  });
});

it("keeps the basket and payment controls usable after opening New order with many parked orders", async () => {
  const grid = await mountCounter(1280, 800);
  const counter = grid as TillCounterScreen;
  counter.store.clear();
  counter.counterFloor = true;
  counter.selectedServiceZoneId = "counter";
  counter.heldOrders = Array.from({ length: 20 }, (_, i) => ({
    zoneId: "counter",
    items: [],
    id: `held-${i}`,
    orderNumber: i + 1,
    label: `Order ${i + 1}`,
    counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
    total: "7.80",
    outstanding: "7.80",
    hasPayments: false,
    partyId: null,
    billNumber: null,
    billName: null,
    openedAt: "2026-10-08T12:00:00.000Z",
    signals: [],
  }));
  const { el: shell, host } = await mountWidget<TillShell>("till-shell", {
    formFactor: "till",
    activeScreen: "counter",
    operatorName: "Ana",
  });
  host.style.height = "752px";
  shell.style.height = "100%";
  shell.append(counter);
  await counter.updateComplete;
  const floor = counter.shadowRoot!.querySelector("till-counter-floor")!;
  await floor.updateComplete;
  const sections = floor.shadowRoot!.querySelector("till-counter-sections")!;
  await sections.updateComplete;
  const parked = sections.shadowRoot!.querySelectorAll<HTMLSlotElement>(
    'section[aria-labelledby="parked"] slot',
  );
  expect([...parked].flatMap((slot) => slot.assignedElements())).toHaveLength(20);
  floor.shadowRoot!.querySelector<HTMLElement>(".new-order wt-button")!.click();
  for (let i = 0; i < 25; i++)
    counter.store.addProduct(product(`held-long-${i}`, `Long dish ${i}`, "117.00"), "1");
  await counter.updateComplete;
  await (grid as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const basket = grid.shadowRoot!.querySelector("till-basket")!;
  expect(basket.parentElement!.scrollHeight).toBeGreaterThan(basket.parentElement!.clientHeight);
  basket.parentElement!.scrollTop = basket.parentElement!.scrollHeight;
  expect(basket.parentElement!.scrollTop).toBeGreaterThan(0);
  const lastRow = [...basket.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-row]")].at(-1)!;
  expect(lastRow.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    basket.parentElement!.getBoundingClientRect().bottom,
  );
  expect(basket.parentElement!.clientHeight).toBeGreaterThanOrEqual(44);
  expect(
    inShadow(
      grid.shadowRoot!.querySelector("till-tender-pay"),
      "[data-counter-pay]",
    ).getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(800);
  expect(grid.shadowRoot!.querySelector("till-counter-floor")).toBeNull();
});

describe.each(["light", "dark"] as const)("idle payment layout in %s", (theme) => {
  describe.each(["en-GB", "es-ES"])("idle payment layout in %s", (locale) => {
    it.each(["prepay", "ticket_then_pay"] as const)(
      "keeps the tenders usable in %s mode",
      async (mode) => {
        await page.viewport(1024, 768);
        setLocale(locale);
        const store = new WorkingOrderStore();
        store.addProduct(coffee, "1");
        const { el, host } = await mountWidget<TillTenderPay>(
          "till-tender-pay",
          { store, mode },
          theme,
        );
        host.style.width = "360px";
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        expect(el.shadowRoot!.querySelector("[data-full-invoice]")).toBeNull();
        for (const selector of [".pay", ".pay-card"]) {
          const rect = inShadow(el, selector).getBoundingClientRect();
          expect(rect.height).toBeGreaterThanOrEqual(44);
          expect(rect.width).toBeGreaterThanOrEqual(44);
        }
        const actions = inShadow(el, ".idle-actions").getBoundingClientRect();
        if (mode !== "prepay") {
          const place = inShadow(el, ".place").getBoundingClientRect();
          expect(place.width).toBe(actions.width);
        }
        await expectNoA11yViolations(host);
      },
    );
  });
});

it("keeps the cash-at-till explanation across the payment card", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1");
  const { el, host } = await mountWidget<TillTenderPay>("till-tender-pay", {
    store,
    takesCash: false,
  });
  host.style.width = "360px";
  const note = inShadow(el, ".cash-at-till").getBoundingClientRect();
  expect(note.width).toBe(inShadow(el, ".idle-actions").getBoundingClientRect().width);
});

it.each([390, 1280])("shows the Spanish Counter zone in the bottom bar at %i px", async (width) => {
  setLocale("es-ES");
  await page.viewport(width, 844);
  const { el } = await mountWidget<TillShell>("till-shell", {
    counterZones: [
      { id: "bar", name: "Barra" },
      { id: "deli", name: "Deli" },
    ],
    selectedCounterZoneId: "bar",
    activeScreen: "counter",
  });
  const menu = el.shadowRoot!.querySelector<HTMLElement>(
    "[data-floor-bar] [data-floor-zone-chooser]",
  )!;
  await (menu as TillShell).updateComplete;
  const label = menu.querySelector<HTMLElement>('[slot="trigger"]')!;
  expect(label.querySelector("span")!.textContent).toBe("Barra");
  expect(menu.getAttribute("sheet-label")).toBe(es["floor.zones"]);
  expect(menu.getBoundingClientRect().right).toBeLessThanOrEqual(width);
  expect(menu.shadowRoot!.querySelector("button")!.scrollWidth).toBeLessThanOrEqual(
    menu.shadowRoot!.querySelector("button")!.clientWidth,
  );
});

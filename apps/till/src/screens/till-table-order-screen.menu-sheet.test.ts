import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { daily } from "../../test/set-menu-widgets.js";
import { endSlide, frames, transitionsOf } from "@waitron/ui/src/test-helpers.js";
import { sellingValuesOf, type TillProduct } from "../api/menu-api.js";
import { en, es } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import { productAsVariant } from "../state/order-line.js";
import { setMenuProduct } from "../widgets/product-pick.js";
import {
  cleanupWidgets,
  loadPhoneFont,
  pageAt,
  PHONE_FONT,
  placeGlyphsFractionally,
  resetPage,
  resizeVisibleArea,
  shownLines,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import "../widgets/till-shell.js";
import type { PartyBill } from "../api/floor-api.js";
import type { PrintProblem, TabLine } from "../api/kitchen-api.js";
import type { TillTenderPay } from "../widgets/tender-pay.js";
import type { WtRowActions } from "@waitron/ui/src/components/wt-row-actions.js";
import { scrollAncestors } from "@waitron/ui/src/reorder-table.js";
import type { TillMenuSwitcher } from "../widgets/menu-switcher.js";
import {
  menuBox,
  menuBoxIsOpen,
  menuBoxName,
  menuBoxPanel,
  menuBoxRows,
  menuBoxTrigger,
  openMenuBox,
} from "../widgets/menu-switcher.test-helpers.js";
import {
  expectCoverUnderBox,
  expectTouchOverCover,
  hitAt,
  hitAtPoint,
  inTillShell,
  isShown,
  menuCoverOf,
  menuSwitcherOf,
  parkTouch,
} from "../widgets/menu-cover.test-helpers.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { type SubmitDraftDetail, type TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  beer,
  browser,
  flan,
  ham,
  inWideShell,
  menuOf,
  mount,
  products,
  menuSheetBody,
  wideMenuBody,
  resized,
  rows,
  shown,
  showView,
  shownView,
  store,
  tap,
} from "./till-table-order-screen.test-helpers.js";

usePressClock();
beforeEach(async () => {
  setLocale("en");
  await page.viewport(390, 844);
});
afterEach(async () => {
  await parkTouch();
  cleanupWidgets();
  await page.viewport(414, 896);
});

/** The screen where the till puts an opened table: the real shell's drill box, with a notice.
 * `holdRise` lengthens the sheet's rise so a test can catch it running whatever the setup took;
 * the caller takes the rise with {@link heldRise}. */
async function inShell(
  offered = products,
  height = 844,
  { settled = true, holdRise = false } = {},
) {
  const el = document.createElement("till-table-order-screen") as TillTableOrderScreen;
  if (holdRise) el.style.setProperty("--wt-duration-move", "3600s");
  Object.assign(el, {
    products: offered,
    menus: menuOf(offered),
    lines: [],
    orderId: "wo-4",
    draftStore: new DraftStore(),
  });
  const { shell, host, notice } = await inTillShell(el, "drill", {
    formFactor: "phone-portrait",
    height,
  });
  await resized(el);
  await shell.updateComplete;
  if (settled && sheet(el) !== null) await risen(el);
  const drill = shell.shadowRoot!.querySelector<HTMLElement>(".drill")!;
  return { shell, el, drill, notice, host };
}

/** The sheet's rise, paused near its end, its box in view; transitions started later get their own length back. */
function heldRise(el: TillTableOrderScreen): Animation[] {
  const rises = sheet(el)!.getAnimations();
  for (const rise of rises) {
    rise.pause();
    rise.currentTime = Number(rise.effect!.getTiming().duration) * 0.9;
  }
  el.style.removeProperty("--wt-duration-move");
  return rises;
}

const sheet = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("wt-full-screen-panel[data-menu-sheet]");
/** Lets the sheet finish rising, so its box is where it rests. */
async function risen(el: TillTableOrderScreen): Promise<void> {
  await resized(el);
  await Promise.all(
    sheet(el)!
      .getAnimations()
      .map((rise) => rise.finished),
  );
}

/** Ends what moves as the sheet comes in or goes. */
const ended = (el: TillTableOrderScreen) =>
  endSlide(sheet(el)!.closest<HTMLElement>(".menu-sheet-room")!, sheet(el)!);

/** The element drawn around `element`, across shadow roots and slots. */
const boxAround = (element: Element): Element | null =>
  element.assignedSlot ??
  element.parentElement ??
  (element.getRootNode() as ShadowRoot).host ??
  null;

/** Whether `inner` is `outer` or inside it, across shadow roots. */
function covers(outer: Element, inner: Element | null): boolean {
  for (let node: Node | null = inner; node !== null;) {
    if (node === outer) return true;
    node = node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode;
  }
  return false;
}

describe("till-table-order-screen: the menu rises as a sheet over a narrow order", () => {
  it.each([390, 700])("covers the drill box at %i px, less a strip at its top", async (width) => {
    await page.viewport(width, 844);
    const { el, drill } = await inShell();
    const panel = sheet(el)!;
    expect(panel.hasAttribute("rising")).toBe(true);
    const box = panel.getBoundingClientRect();
    const area = drill.getBoundingClientRect();
    const strip = parseFloat(getComputedStyle(panel).getPropertyValue("--wt-space-3"));
    expect(strip).toBeGreaterThan(0);
    expect(box.left).toBe(area.left);
    expect(box.right).toBe(area.right);
    expect(box.top).toBeCloseTo(area.top + strip, 0);
    expect(box.bottom).toBeCloseTo(area.bottom, 0);
  });

  it("slides up its full height over a veil that fades in, each time it opens, without growing or scrolling the page, and back down as it closes, the order usable meanwhile", async () => {
    const { el } = await inShell();
    el.style.setProperty("--wt-duration-move", "9s");
    const veil = () => el.shadowRoot!.querySelector<HTMLElement>("[data-menu-sheet-veil]")!;
    const heading = el.shadowRoot!.querySelector<HTMLElement>("#draft-title")!;
    const foot = el.shadowRoot!.querySelector("[data-menu-foot]")!.shadowRoot!;
    for (let time = 0; time < 2; time++) {
      foot.querySelector("button")!.focus();
      pastEarlyPress();
      await showView(el, "order");
      expect(transitionsOf(sheet(el)!)).toMatchObject([
        { property: "translate", path: ["none", "0px calc(100% + 32px)"], easing: "ease-in" },
      ]);
      expect(transitionsOf(veil())).toMatchObject([
        { property: "opacity", path: ["1", "0"], easing: "ease-in" },
      ]);
      expect(sheet(el)!.checkVisibility()).toBe(true);
      expect(el.shadowRoot!.activeElement).toBe(heading);
      const menuButton = el.shadowRoot!.querySelector('[data-order-foot-bar] [data-foot="menu"]')!;
      const { left, top, width, height } = menuButton.getBoundingClientRect();
      expect(covers(menuButton, hitAtPoint(left + width / 2, top + height / 2))).toBe(true);
      await ended(el);
      expect(sheet(el)!.checkVisibility()).toBe(false);
      expect(veil().checkVisibility()).toBe(false);
      pastEarlyPress();
      await showView(el, "menu");
      expect(transitionsOf(sheet(el)!)).toMatchObject([
        { property: "translate", path: ["0px 100%", "none"], easing: "ease-out" },
      ]);
      expect(transitionsOf(veil())).toMatchObject([{ property: "opacity", path: ["0", "1"] }]);
      for (let at: Element | null = sheet(el); at; at = boxAround(at)) {
        if (getComputedStyle(at).overflowY === "clip") continue;
        expect([at.scrollTop, at.scrollHeight - at.clientHeight], at.tagName).toEqual([0, 0]);
      }
      await ended(el);
    }
  });

  it("opened again halfway down, ends fully up", async () => {
    const { el } = await inShell();
    const { top } = sheet(el)!.getBoundingClientRect();
    el.style.setProperty("--wt-duration-move", "9s");
    await showView(el, "order");
    await frames(2);
    pastEarlyPress();
    await showView(el, "menu");
    await ended(el);
    expect(sheet(el)!.checkVisibility()).toBe(true);
    expect(sheet(el)!.getBoundingClientRect().top).toBe(top);
    expect(el.shadowRoot!.activeElement).toBe(sheet(el));
  });

  it("goes at once under reduced motion", async () => {
    await commands.emulateReducedMotion(true);
    try {
      const { el } = await inShell();
      await showView(el, "order");
      expect(sheet(el)!.checkVisibility()).toBe(false);
    } finally {
      await commands.emulateReducedMotion(false);
    }
  });

  it("keeps the panel's own layout, its grab handle centred", async () => {
    const { el } = await inShell();
    const panel = sheet(el)!;
    expect(getComputedStyle(panel).display).toBe("grid");
    const handle = panel
      .shadowRoot!.querySelector<HTMLElement>("[data-handle]")!
      .getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    expect(
      Math.abs(handle.left + handle.width / 2 - (box.left + box.width / 2)),
    ).toBeLessThanOrEqual(1);
  });

  it("reaches the screen's edges over the veiled order, with the frame's picker, search, Last added and foot", async () => {
    const { el, drill, host, shell } = await inShell();
    // The page's padding, which index.html gives the till, and tokens to tell apart.
    for (const [name, value] of [
      ["--wt-page-padding", "8px"],
      ["--wt-color-surface", "rgb(4, 5, 6)"],
      ["--wt-color-veil", "rgb(7, 8, 9)"],
      ["--wt-blur-veil", "7px"],
      ["--wt-font-size-lg", "19px"],
    ])
      host.style.setProperty(name, value);
    host.style.padding = "8px";
    el.menus = [...el.menus, { ...el.menus[0]!, id: "menu-late", name: "Late", isDefault: false }];
    await tap(el, "Beer");
    await risen(el);
    const token = (name: string) => parseFloat(getComputedStyle(el).getPropertyValue(name));
    const page = host.getBoundingClientRect();
    const panel = sheet(el)!;
    const box = panel.getBoundingClientRect();
    expect(getComputedStyle(panel).backgroundColor).toBe("rgb(4, 5, 6)");
    const handle = panel.shadowRoot!.querySelector<HTMLElement>("[data-handle]")!;
    expect(handle.getBoundingClientRect().top - box.top).toBeCloseTo(
      token("--wt-field-line-width") + token("--wt-menu-sheet-handle-gap"),
      1,
    );
    expect([box.left, box.right, box.bottom]).toEqual([
      page.left,
      page.right,
      shell.shadowRoot!.querySelector("[data-floor-bar]")!.getBoundingClientRect().top,
    ]);
    const edge = getComputedStyle(panel);
    expect([edge.borderTopWidth, edge.borderLeftWidth, edge.borderRightWidth]).toEqual([
      "1px",
      "1px",
      "1px",
    ]);
    const insideLine = [page.left + 1, page.right - 1];
    const frost = el.shadowRoot!.querySelector<HTMLElement>("[data-menu-sheet-veil]")!;
    expect(frost.getBoundingClientRect().top).toBe(drill.getBoundingClientRect().top);
    const veil = getComputedStyle(frost);
    expect([veil.backgroundColor, veil.backdropFilter]).toEqual(["rgb(7, 8, 9)", "blur(7px)"]);

    const switcher = browser(el).querySelector("till-menu-switcher")!;
    const picker = menuBox(switcher);
    const field = getComputedStyle(menuBoxTrigger(switcher));
    expect([
      field.height,
      field.borderTopWidth,
      field.borderTopLeftRadius,
      field.backgroundColor,
    ]).toEqual([`${token("--wt-tap-min")}px`, "1px", "8px", "rgb(4, 5, 6)"]);
    // The box shows the menu's name and nothing else: no label above it, no count.
    expect(switcher.shadowRoot!.querySelector('[slot="trigger"]')!.textContent!.trim()).toBe(
      browser(el).menu!.name,
    );
    const value = getComputedStyle(switcher.shadowRoot!.querySelector("[data-menu-box-name]")!);
    expect([value.fontSize, value.fontWeight]).toEqual(["16px", "600"]);
    const search = browser(el)
      .shadowRoot!.querySelector("wt-input")!
      .shadowRoot!.querySelector(".field")!;
    expect(getComputedStyle(search).backgroundColor).toBe("rgb(4, 5, 6)");
    // The frame's 12 px each side for the picker, the search row and the tiles; not Last added's strip.
    const [start, end] = [page.left + token("--wt-space-3"), page.right - token("--wt-space-3")];
    const inner = browser(el).shadowRoot!;
    const row = inner.querySelector('[data-region="search"]')!.getBoundingClientRect();
    const tiles = [...inner.querySelectorAll("wt-button.tile")].map((t) =>
      t.getBoundingClientRect(),
    );
    const pickerBox = picker.getBoundingClientRect();
    expect(row.top - pickerBox.bottom).toBe(token("--wt-space-2") + token("--wt-space-1") / 2);
    expect([pickerBox.left, pickerBox.right, row.left, row.right]).toEqual([
      start,
      end,
      start,
      end,
    ]);
    expect(Math.min(...tiles.map((t) => t.left))).toBe(start);
    expect(Math.max(...tiles.map((t) => t.right))).toBeCloseTo(end, 1);

    const last = sheet(el)!.querySelector("till-last-added")!.shadowRoot!;
    const strip = last.querySelector("[data-last-added]")!.getBoundingClientRect();
    expect([strip.left, strip.right]).toEqual(insideLine);
    expect(strip.height).toBe(2 * token("--wt-space-2") + token("--wt-tap-min"));
    const label = last.querySelector("[data-last-added-kicker]")!;
    // The label is part of the name's tap area.
    expect(covers(last.querySelector(".detail")!, hitAt(label))).toBe(true);
    const kicker = label.getBoundingClientRect();
    const name = last.querySelector<HTMLElement>(".last-added-name")!;
    expect(name.getBoundingClientRect().top - kicker.bottom).toBeLessThanOrEqual(
      token("--wt-space-1"),
    );
    expect([getComputedStyle(name).fontSize, getComputedStyle(name).fontWeight]).toEqual([
      "19px",
      "600",
    ]);

    const bar = foot(el)!.closest("wt-foot-button-bar")!.shadowRoot!.querySelector("footer")!;
    const pad = getComputedStyle(bar);
    expect([pad.paddingTop, pad.paddingLeft, pad.paddingRight, pad.paddingBottom]).toEqual([
      "10px",
      "11px",
      "11px",
      "22px",
    ]);
    const barBox = bar.getBoundingClientRect();
    expect([barBox.left, barBox.right]).toEqual(insideLine);
    expect(foot(el)!.getBoundingClientRect().width).toBe(page.width - 24);
  });

  it("hangs a tile's count into the 12 px margin and shows a counted Croquettes whole, in a phone's font", async () => {
    const face = await loadPhoneFont();
    try {
      const { el, host } = await inShell([pork, dish("burger", "Hamburguesa"), croquettes]);
      host.style.setProperty("--wt-font-family", PHONE_FONT);
      placeGlyphsFractionally(browser(el).shadowRoot!);
      await tap(el, croquettes.name);
      await tap(el, croquettes.name);
      await risen(el);
      const inner = browser(el).shadowRoot!;
      expect(getComputedStyle(inner.querySelector(".label")!).fontFamily).toBe(PHONE_FONT);
      const tile = [...inner.querySelectorAll<HTMLElement>("wt-button.tile")].find(
        (each) => each.querySelector(".name")!.textContent === croquettes.name,
      )!;
      const burger = inner.querySelectorAll<HTMLElement>('[data-kind="product"] .name')[1]!;
      expect(burger.textContent).toBe("Hamburguesa");
      expect(burger.scrollWidth).toBeLessThanOrEqual(burger.clientWidth);
      expect(browser(el).mergeUnitDishes).toBe(false);
      expect(tile.querySelector(".in-order-words")!.textContent!.trim()).toBe(", 2 unsent");
      const name = tile.querySelector<HTMLElement>(".name")!;
      expect(getComputedStyle(name).textOverflow).toBe("ellipsis");
      const lines = shownLines(name);
      expect(lines.map((line) => line.cut)).toEqual([false]);

      const page = host.getBoundingClientRect();
      const margin = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-3"));
      const box = tile.getBoundingClientRect();
      expect(box.right).toBeCloseTo(page.right - margin, 1);
      const count = tile.querySelector<HTMLElement>("[data-in-order-count]")!;
      const circle = count.getBoundingClientRect();
      expect(circle.right).toBeGreaterThan(box.right);
      expect(circle.right).toBeLessThanOrEqual(page.right);
      // Drawn there, not cut off by the sheet's scroller.
      const overhang = hitAtPoint((box.right + circle.right) / 2, circle.top + circle.height / 2);
      expect(covers(count, overhang)).toBe(true);
    } finally {
      document.fonts.delete(face);
    }
  });

  it("opens a weighed dish's keypad under a whole row, its own, with no row cut by the keypad's top", async () => {
    const tapas = Array.from({ length: 14 }, (_, n) => dish(`tapa-${n}`, `Tapa ${n}`));
    const { el } = await inShell([...tapas.slice(0, 7), ham, ...tapas.slice(7)]);
    await tap(el, ham.name);
    const pad = browser(el).shadowRoot!.querySelector<HTMLElement>("till-tender-pay")!;
    for (let frame = 0; frame < 4; frame++) await resized(el);
    const edge = pad.getBoundingClientRect().top;
    const tiles = [...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")];
    const cut = tiles
      .map((tile) => tile.getBoundingClientRect())
      .filter((box) => box.top < edge - 1 && box.bottom > edge + 1);
    expect(cut).toEqual([]);
    const weighed = tiles.find((tile) => tile.querySelector(".name")?.textContent === ham.name)!;
    expect(weighed.getBoundingClientRect().bottom).toBeLessThanOrEqual(edge + 1);
    expect(weighed.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      menuSheetBody(el)!.getBoundingClientRect().top,
    );
  });

  it.each([
    [390, 667, 0],
    [390, 667, 7],
    [390, 667, 14],
    [760, 560, 14],
  ])(
    "at %i × %i with a notice, keeps the weighed dish's whole row above its keypad, every key in reach (dish at %i)",
    async (width, height, place) => {
      await page.viewport(width, height);
      const tapas = Array.from({ length: 14 }, (_, n) => dish(`tapa-${n}`, `Tapa ${n}`));
      const { el } = await inShell([...tapas.slice(0, place), ham, ...tapas.slice(place)], height);
      await tap(el, ham.name);
      const pad = browser(el).shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
      for (let frame = 0; frame < 4; frame++) await resized(el);
      const body = menuSheetBody(el)!;
      const weighed = [
        ...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile"),
      ].find((tile) => tile.querySelector(".name")?.textContent === ham.name)!;
      const row = weighed.getBoundingClientRect();
      expect(row.top).toBeGreaterThanOrEqual(body.getBoundingClientRect().top);
      expect(row.bottom).toBeLessThanOrEqual(pad.getBoundingClientRect().top + 1);

      const root = pad.shadowRoot!;
      const keys = [
        ...root.querySelector("till-numeric-pad")!.shadowRoot!.querySelectorAll("wt-button"),
        root.querySelector("wt-button.add")!,
        root.querySelector("wt-button.cancel")!,
      ];
      expect(keys.length).toBeGreaterThan(10);
      // What the keypad cannot show at once, a person scrolls to within it.
      if (pad.scrollHeight > pad.clientHeight)
        expect(["auto", "scroll"]).toContain(getComputedStyle(pad).overflowY);
      for (const key of keys) {
        key.scrollIntoView({ block: "nearest" });
        expect(covers(key, hitAt(key)), key.textContent!.trim()).toBe(true);
      }
    },
  );

  it("keeps the shell notice usable and the order's controls inert behind the menu sheet", async () => {
    const { shell, el, notice } = await inShell();
    expect(shell.shadowRoot!.querySelector("header.head")).toBeNull();
    expect(notice.closest("[inert]")).toBeNull();
    expect(covers(notice, hitAt(notice))).toBe(true);
    const root = el.shadowRoot!;
    for (const part of ["[data-order-top-bar]", "[data-party-menu]"]) {
      const found = root.querySelector<HTMLElement>(part)!;
      expect(found.closest("[inert]"), part).not.toBeNull();
      expect(covers(sheet(el)!, hitAt(found)), part).toBe(true);
    }
  });

  it("an order dock behind it is inert", async () => {
    const { el } = await inShell();
    el.handheld = true;
    await tap(el, "Beer");
    await el.updateComplete;
    const dock = el.shadowRoot!.querySelector<HTMLElement>("[data-order-dock]")!;
    expect(dock.inert).toBe(true);
    await showView(el, "order");
    expect(el.shadowRoot!.querySelector<HTMLElement>("[data-order-dock]")!.inert).toBe(false);
  });

  it.each([true, false])(
    "Order from the sheet's foot leaves the order's last new row clear of the bar at its foot, handheld %s",
    async (handheld) => {
      const tapas = Array.from({ length: 5 }, (_, n) => dish(`tapa-${n}`, `Tapa ${n}`));
      const { el } = await inShell(tapas);
      el.handheld = handheld;
      for (const tapa of tapas) await tap(el, tapa.name);
      await showView(el, "order");
      await resized(el);
      const entries = [...el.shadowRoot!.querySelectorAll("[data-draft-pane] till-basket")].flatMap(
        (basket) => [...basket.shadowRoot!.querySelectorAll<HTMLElement>("[part~=entry]")],
      );
      expect(entries.length).toBe(tapas.length);
      const bar = el.shadowRoot!.querySelector<HTMLElement>("[data-order-dock]")!;
      expect(bar.querySelector("[data-selection-foot]")).toBeNull();
      expect(getComputedStyle(bar).position).toBe("sticky");
      expect(entries.at(-1)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        bar.getBoundingClientRect().top + 1,
      );
    },
  );

  it("Menu focuses the sheet, not Search, and Order returns focus to the order's heading", async () => {
    const { el } = await inShell();
    await tap(el, "Beer");
    await showView(el, "order");
    const heading = el.shadowRoot!.querySelector<HTMLElement>("#draft-title")!;
    expect(el.shadowRoot!.activeElement).toBe(heading);

    pastEarlyPress();
    await showView(el, "menu");
    expect(el.shadowRoot!.activeElement).toBe(sheet(el));
    pastEarlyPress();
    await showView(el, "order");
    expect(el.shadowRoot!.activeElement).toBe(heading);

    await userEvent.tab();
    const menuButton = el.shadowRoot!.querySelector('[data-order-foot-bar] [data-foot="menu"]')!;
    menuButton.shadowRoot!.querySelector("button")!.focus();
    pastEarlyPress();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    const panel = sheet(el)!;
    expect(el.shadowRoot!.activeElement).toBe(panel);
    expect(panel.matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(panel).outlineStyle).toBe("none");
    expect(panel.getAttribute("role")).toBe("region");
    expect(sheet(el)!.getAttribute("aria-label")).toBe("Menu");

    pastEarlyPress();
    await showView(el, "order");
    expect(el.shadowRoot!.activeElement).toBe(heading);
  });

  it("after a dish's options are added, focus is back on the sheet and the dish is in Last added", async () => {
    const { el } = await inShell();
    await userEvent.click(
      [...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].find(
        (tile) => tile.querySelector(".name")?.textContent === "Burger",
      )!,
    );
    await el.updateComplete;
    const picker = browser(el).shadowRoot!.querySelector("till-modifier-picker")!;
    await picker.updateComplete;
    await userEvent.click(picker.shadowRoot!.querySelector("#label-list-cooked-label-medium")!);
    await userEvent.click(picker.shadowRoot!.querySelector(".confirm")!);
    await el.updateComplete;
    await expect
      .poll(() => browser(el).shadowRoot!.querySelector("till-modifier-picker"))
      .toBe(null);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(sheet(el));
    const last = sheet(el)!.querySelector("till-last-added")!;
    await expect
      .poll(() => last.shadowRoot!.querySelector(".last-added-name")?.textContent?.trim())
      .toBe("Burger");
  });

  it("keeps its foot above the on-screen keyboard", async () => {
    const { el, drill, host } = await inShell();
    await tap(el, "Beer");
    // The harness declares the tokens on its host, where the app declares them on the page.
    host.style.setProperty("--wt-keyboard-inset", "300px");
    await risen(el);
    const foot = el.shadowRoot!.querySelector<HTMLElement>("[data-menu-foot]")!;
    expect(foot.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      drill.getBoundingClientRect().bottom - 300 + 1,
    );
    expect(sheet(el)!.getBoundingClientRect().bottom).toBeCloseTo(
      drill.getBoundingClientRect().bottom - 300,
      0,
    );
  });

  it.each([false, true])(
    "brings the Menu foot to the visible edge (embedded: %s)",
    async (embedded) => {
      await pageAt(390, 844);
      onTestFinished(resetPage);
      const resize = resizeVisibleArea();
      const { el, host, shell } = embedded
        ? await inWideShell(390, 844, { handheld: true })
        : await inShell();
      host.id = "app";
      host.removeAttribute("style");
      host.removeAttribute("data-wt-theme-root");
      host.style.display = "flex";
      host.style.flexDirection = "column";
      shell.style.removeProperty("height");
      shell.style.minHeight = "0";
      await showView(el, "menu");
      await risen(el);

      resize(544);
      const bar = shell.shadowRoot!.querySelector("[data-floor-bar]")!;
      await expect
        .poll(
          () =>
            bar.getBoundingClientRect().bottom +
            parseFloat(getComputedStyle(bar, "::after").height),
        )
        .toBeCloseTo(544, 0);
      expect(sheet(el)!.getBoundingClientRect().bottom).toBeCloseTo(
        bar.getBoundingClientRect().top,
        0,
      );
      const foot = el.shadowRoot!.querySelector("[data-menu-foot]")!;
      expect(foot.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        bar.getBoundingClientRect().top,
      );
    },
  );

  it("comes back from Order at the sheet's own scroll", async () => {
    const tapas = Array.from({ length: 40 }, (_, n) => ({
      ...beer,
      id: `tapa-${n}`,
      menuItemId: `offer-tapa-${n}`,
      name: `Tapa ${n}`,
    }));
    const { el, drill } = await inShell(tapas);
    await tap(el, "Tapa 1");
    const body = menuSheetBody(el)!;
    body.scrollTop = 400;
    const scrolled = body.scrollTop;
    expect(scrolled).toBeGreaterThan(0);

    await showView(el, "order", { scripted: true });
    expect(drill.scrollTop).toBe(0);
    pastEarlyPress();
    await showView(el, "menu", { scripted: true });
    await resized(el);

    expect(menuSheetBody(el)!.scrollTop).toBe(scrolled);
  });

  it("side by side the menu surface fills the column without a sheet", async () => {
    await page.viewport(1024, 768);
    const { el, host } = await inShell();
    host.style.setProperty("--wt-color-surface", "rgb(4, 5, 6)");
    expect(sheet(el)).toBeNull();
    const column = el.shadowRoot!.querySelector("[data-browsing]")!;
    expect(getComputedStyle(column).backgroundColor).toBe("rgb(4, 5, 6)");
  });
});

const dish = (id: string, name: string): TillProduct => ({
  ...beer,
  id,
  menuItemId: `offer-${id}`,
  name,
});
const croquettes = dish("croquettes", "Croquettes");
const pork = dish("pork", "Pork shoulder");
const dishes = [croquettes, pork];

/** A sent dish on a zero-total open bill: the order pane draws its own pay keypad for it. */
const zeroLine: TabLine = {
  customerName: "Customer name",
  changesAfterSending: "held-or-waiting",
  stationId: null,
  movable: false,
  id: "line-1",
  groupId: null,
  lineNo: 1,
  productId: "cafe",
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "0.00",
  servedAt: null,
  courseId: null,
  sentAt: "2026-08-20T09:59:00.000Z",
  firedAt: "2026-08-20T09:59:00.000Z",
  state: "queued",
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
};
const zeroBill: PartyBill = {
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  workingOrderId: "wo-4",
  revision: 0,
  invoiceType: "F2",
  recipient: null,
  partyId: "v1",
  label: null,
  billNumber: 1,
  billName: null,
  status: "open",
  total: "0.00",
  outstanding: "0.00",
  hasPayments: false,
  receiptAvailable: false,
};

const foot = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-menu-foot]");
const footText = (el: TillTableOrderScreen) => foot(el)!.textContent!.replace(/\s+/g, " ").trim();

async function phone(over: Partial<TillTableOrderScreen> = {}, offered = dishes) {
  const mounted = await mount({ products: offered, menus: menuOf(offered), ...over });
  mounted.host.style.width = "390px";
  await resized(mounted.el);
  return mounted;
}

describe("till-table-order-screen: the menu sheet's Order foot", () => {
  it("names the current bill on the Menu sheet's Order bar", async () => {
    const { el } = await phone({
      orderId: "wo-4",
      party: { ...switcherParty, billCount: 2 },
      bills: [partyBill("wo-1", 1, "0.00"), partyBill("wo-4", 2, "0.00", { billName: "Ana" })],
    });
    expect(footText(el)).toBe("Order · Ana");
  });

  it("reads Order alone while nothing is new, and is not drawn side by side", async () => {
    const { el, host } = await phone();
    expect(shown(foot(el))).toBe(true);
    expect(footText(el)).toBe("Order");
    expect(foot(el)!.querySelector("[data-menu-foot-new]")).toBeNull();
    expect(foot(el)!.getAttribute("icon")).toBe("chevron-down");

    await resizeTestWindow(1280);
    host.style.width = "1280px";
    await resized(el);
    expect(foot(el)).toBeNull();
  });

  it("counts the new dishes, a measured line as one, and sums them at once where no set menu can reprice them", async () => {
    const draft = new DraftStore();
    draft.appendLines([
      { product: beer, quantity: "2" },
      { product: flan, quantity: "1" },
      { product: ham, quantity: "0.375" },
    ]);
    const { el } = await phone({ products, menus: menuOf(products), draftStore: draft });
    expect(footText(el)).toBe("Order 4 new · +€16.50");
  });

  it("shows only the count while set menus could reprice the New order and the box has not priced it", async () => {
    const offer = daily.offers[1]!;
    const draft = new DraftStore();
    draft.appendLines([
      {
        product: setMenuProduct({
          offer: { ...offer, aLaCartePrices: { lunch: { [offer.productId]: "18.00" } } },
          setMenuId: daily.menuId,
          versionId: "lunch",
        }),
        setMenuId: daily.menuId,
        quantity: "1",
        extras: [
          { listId: "extras", productId: "sauce", name: "Sauce", quantity: 1, price: "2.00" },
        ],
      },
      { product: beer, quantity: "2" },
      { product: flan, quantity: "1" },
      { product: ham, quantity: "0.375" },
    ]);
    const { el } = await phone({
      products,
      menus: menuOf(products),
      draftStore: draft,
      setMenuCopies: [{ copy: daily, versionId: "lunch" }],
    });
    await vi.waitFor(() => expect(footText(el)).toBe("Order 5 new"));
    expect(foot(el)!.textContent).not.toContain("€");
  });

  it("says 1 new for one dish", async () => {
    const { el } = await phone();
    store(el).addProduct({ ...pork, pricingUnit: "weight" }, "0.25");
    await el.updateComplete;
    expect(footText(el)).toBe("Order 1 new · +€0.75");
  });

  it("shows only the count when the New order does not raise the total", async () => {
    const { el } = await phone();
    store(el).addProduct({ ...pork, unitPrice: "0.00" }, "1");
    await el.updateComplete;
    expect(footText(el)).toBe("Order 1 new");
    store(el).addProduct({ ...croquettes, unitPrice: "0.00" }, "1");
    await el.updateComplete;
    expect(footText(el)).toBe("Order 2 new");
  });

  const ends: [string, Partial<TillTableOrderScreen>, (el: TillTableOrderScreen) => void][] = [
    [
      "service closes",
      {},
      (el) => {
        el.service = { ...el.service!, open: false };
      },
    ],
    [
      "the chosen menu stops being chosen",
      { menuSelectionRequired: true, selectedMenuId: "menu-table" },
      (el) => {
        el.selectedMenuId = "";
      },
    ],
  ];
  it.each(ends)(
    "gives the foot back when the weighing keypad goes because %s, and Order opens",
    async (_, over, end) => {
      const offered = [croquettes, ham];
      const menus = menuOf(offered);
      const late = { ...menus[0]!, id: "menu-late", name: "Late", isDefault: false };
      const { el } = await phone({ ...over, menus: [...menus, late] }, offered);
      await tap(el, ham.name);
      const pad = browser(el).shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
      await pad.updateComplete;
      await el.updateComplete;
      expect(shown(foot(el))).toBe(false);

      end(el);
      await el.updateComplete;
      await browser(el)?.updateComplete;
      expect(pad.isConnected).toBe(false);
      await expect.poll(() => shown(foot(el))).toBe(true);
      await userEvent.click(foot(el)!);
      await el.updateComplete;
      expect(shownView(el)).toBe("order");
    },
  );

  it("keeps the foot hidden when the order's pay keypad appears mid-entry, and gives it back on Cancel", async () => {
    const offered = [croquettes, ham];
    const { el } = await phone({}, offered);
    await tap(el, ham.name);
    const pad = browser(el).shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
    await pad.updateComplete;
    await el.updateComplete;
    expect(shown(foot(el))).toBe(false);

    el.bills = [zeroBill];
    el.lines = [zeroLine];
    await el.updateComplete;
    const pay = el.shadowRoot!.querySelector<TillTenderPay>("section.pay till-tender-pay")!;
    await pay.updateComplete;
    await el.updateComplete;
    expect(pad.isConnected).toBe(true);
    expect(shown(foot(el))).toBe(false);

    await userEvent.click(pad.shadowRoot!.querySelector<HTMLElement>(".cancel")!);
    await expect.poll(() => shown(foot(el))).toBe(true);
    expect(pad.isConnected).toBe(true);
  });

  it("a tap shows Order once, focus on the order's heading", async () => {
    const { el } = await phone();
    await tap(el, "Croquettes");

    await userEvent.click(foot(el)!);
    await el.updateComplete;

    expect(shownView(el)).toBe("order");
    expect(shown(el.shadowRoot!.querySelector("[data-draft-pane]"))).toBe(true);
    await expect.poll(() => shown(foot(el))).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("#draft-title"));
  });

  it("by keyboard, Enter on the foot opens Order with focus on the order's heading, which keeps it when pressed", async () => {
    const { el } = await phone();
    await tap(el, "Croquettes");

    foot(el)!.focus();
    expect(el.shadowRoot!.activeElement).toBe(foot(el));
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;

    const order = el.shadowRoot!.querySelector<HTMLElement>("#draft-title")!;
    expect(shownView(el)).toBe("order");
    expect(el.shadowRoot!.activeElement).toBe(order);
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(shownView(el)).toBe("order");
    expect(el.shadowRoot!.activeElement).toBe(order);
  });

  it("sends nothing from the sheet: Send is the order foot's, on Order", async () => {
    const { el } = await phone();
    const seen: SubmitDraftDetail[] = [];
    el.addEventListener("submit-draft", (event) =>
      seen.push((event as CustomEvent<SubmitDraftDetail>).detail),
    );
    await tap(el, "Croquettes");
    await tap(el, "Croquettes");
    await tap(el, "Pork shoulder");
    expect(sheet(el)!.querySelector("[data-draft-action]")).toBeNull();

    await userEvent.click(foot(el)!);
    await el.updateComplete;
    expect(seen).toHaveLength(0);
    pastEarlyPress();
    await userEvent.click(
      el.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await el.updateComplete;
    expect(seen).toHaveLength(1);
    expect(seen[0]!.lines).toHaveLength(2);
  });

  it("stays at the sheet's foot while the menu scrolls, and leaves the last tile uncovered at the end", async () => {
    const many = Array.from({ length: 40 }, (_, n) => dish(`dish-${n}`, `Dish ${n}`));
    const { el } = await phone({}, many);
    await tap(el, "Dish 0");
    await risen(el);
    const body = menuSheetBody(el)!;
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);

    const panel = sheet(el)!.getBoundingClientRect();
    expect(Math.abs(foot(el)!.getBoundingClientRect().bottom - panel.bottom)).toBeLessThanOrEqual(
      // The foot bar's own padding below the button.
      parseFloat(getComputedStyle(sheet(el)!).getPropertyValue("--wt-space-5")) + 1,
    );
    const before = foot(el)!.getBoundingClientRect().top;
    body.scrollTop = body.scrollHeight;
    await resized(el);
    expect(foot(el)!.getBoundingClientRect().top).toBe(before);
    const tiles = browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile");
    const lastTile = tiles[tiles.length - 1]!.getBoundingClientRect();
    expect(lastTile.bottom).toBeLessThanOrEqual(before);
  });

  it.each(["en", "es"])("stays one line with many dishes, at 360 px (%s)", async (locale) => {
    setLocale(locale);
    const ten = Array.from({ length: 10 }, (_, n) => dish(`dish-${n}`, `Long dish name ${n}`));
    const { el, host } = await phone({}, ten);
    await tap(el, "Long dish name 0");
    await risen(el);
    const oneLine = foot(el)!.getBoundingClientRect().height;

    host.style.width = "360px";
    await resized(el);
    for (let n = 1; n < 10; n++) await tap(el, `Long dish name ${n}`);
    for (let n = 0; n < 10; n++) store(el).addProduct(ten[n]!, "99");
    await el.updateComplete;

    expect(foot(el)!.getBoundingClientRect().height).toBe(oneLine);
  });

  it("Spanish", async () => {
    setLocale("es");
    const { el } = await phone();
    await tap(el, "Croquettes");
    await tap(el, "Croquettes");
    await tap(el, "Pork shoulder");

    expect(t("table.view_order")).toBe(es["table.view_order"]);
    expect(footText(el)).toMatch(
      new RegExp(
        `^${t("table.view_order")} ${t("table.menu_foot_new").replace("{n}", "3").replace("+", "\\+").replace("{amount}", "9,00\\s€")}$`,
      ),
    );
    await tap(el, "Croquettes");
    store(el).removeLine(1);
    store(el).removeLine(0);
    await el.updateComplete;
    expect(footText(el)).toBe(`${t("table.view_order")}`);
    expect(es["table.menu_foot_new"]).toBe("{n} nuevos · +{amount}");
    expect(es["table.menu_foot_new_one"]).toBe("1 nuevo · +{amount}");
    expect(en["table.menu_foot_new_one"]).toBe("1 new · +{amount}");
    expect(es["table.menu_foot_count"]).toBe("{n} nuevos");
    expect(es["table.menu_foot_count_one"]).toBe("1 nuevo");
    expect(en["table.menu_foot_count_one"]).toBe("1 new");
  });
});

describe("till-table-order-screen: the menu sheet's header", () => {
  const service = { periodName: "Lunch", periodOccurrenceKey: null, closedZoneName: null };
  const lineColours = {
    "[data-service-open]": "rgb(1, 2, 3)",
    "[data-service-zone]": "rgb(1, 2, 3)",
    "[data-receipt-status]": "rgb(4, 5, 6)",
  };
  const found = (el: TillTableOrderScreen, selector: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(selector);

  it("draws no service lines while open, and only a closed state, muted, narrow; side by side keeps them", async () => {
    const open = {
      ...service,
      open: true,
      zoneOpen: true,
      keepOpen: { periodId: "lunch", periodName: "Lunch", endsAt: "05:00", running: true },
    };
    const { el, host } = await phone({ service: open, zoneName: "Dining room" });
    for (const line of Object.keys(lineColours)) expect(found(el, line), line).toBeNull();

    el.service = { ...open, open: false, keepOpen: null };
    el.departmentName = "Restaurant";
    await el.updateComplete;
    // The box says the department is closed, so the sheet draws no line of its own for it.
    expect(found(el, "[data-service-closed]")).toBeNull();
    const switchers = sheet(el)!.querySelectorAll("till-menu-switcher");
    expect(switchers).toHaveLength(1);
    await switchers[0]!.updateComplete;
    expect(menuBoxName(switchers[0]!)).toBe("No menu on");
    expect(
      switchers[0]!.shadowRoot!.querySelector("dd")!.textContent!.replace(/\s+/g, " ").trim(),
    ).toBe("Closed no period on");
    el.service = { ...open, zoneOpen: false };
    await el.updateComplete;
    const closed = found(el, "[data-menu-sheet] [data-zone-closed]")!;
    expect(closed.textContent!.trim()).toBe("Dining room is closed.");
    host.style.setProperty("--wt-font-size-sm", "13px");
    host.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-color-warning", "rgb(4, 5, 6)");
    const style = getComputedStyle(closed);
    expect([style.fontSize, style.color]).toEqual(["13px", "rgb(1, 2, 3)"]);

    el.service = open;
    el.menus = [...el.menus, { ...el.menus[0]!, id: "menu-late", name: "Late", isDefault: false }];
    await resizeTestWindow(800);
    host.style.width = "800px";
    await resized(el);
    for (const [line, colour] of Object.entries(lineColours)) {
      const status = found(el, line);
      expect(shown(status), line).toBe(true);
      const style = getComputedStyle(status!);
      expect([style.fontSize, style.color], line).toEqual(["13px", colour]);
    }
    // Side by side, the lines keep the usual gap above the menu picker.
    const picker = browser(el).querySelector("till-menu-switcher")!.getBoundingClientRect();
    const gap = picker.top - found(el, ".service-period")!.getBoundingClientRect().bottom;
    // Layout rounding can leave the gap a millionth of a pixel short.
    expect(gap).toBeGreaterThanOrEqual(
      parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2")) - 0.01,
    );
  });
});

describe("till-table-order-screen: the period line above the menu box", () => {
  async function sideBySide(width: number) {
    const { el, host } = await mount({
      products: dishes,
      menus: menuOf(dishes),
      service: {
        periodName: "Lunch",
        periodOccurrenceKey: null,
        closedZoneName: null,
        open: true,
        zoneOpen: true,
        keepOpen: null,
      },
      zoneName: "Dining room",
      receiptEquipment: { id: "p1", name: "Bar receipt printer by the door", available: false },
    });
    await resizeTestWindow(width);
    host.style.width = `${width}px`;
    await resized(el);
    const box = (selector: string) =>
      el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
    const [open, printer] = [box("[data-service-open]"), box("[data-receipt-status]")];
    const toBox = browser(el).querySelector("till-menu-switcher")!.getBoundingClientRect().top;
    return { el, open, printer, toBox: toBox - Math.max(open.bottom, printer.bottom) };
  }

  it("wrapped at 800 wide, sits closer between its own rows than above the box", async () => {
    const { open, printer, toBox } = await sideBySide(800);
    expect(printer.top - open.bottom).toBeGreaterThanOrEqual(0);
    expect(printer.top - open.bottom).toBeLessThan(toBox);
  });

  it("on one row at 1280 wide, keeps more than a wide gap above the box", async () => {
    const { el, open, printer, toBox } = await sideBySide(1280);
    expect(printer.top).toBeLessThan(open.bottom);
    expect(toBox).toBeGreaterThan(
      parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-4")),
    );
  });
});

describe("till-table-order-screen: the Menu's tile numbers", () => {
  const tile = (el: TillTableOrderScreen, name: string) =>
    [...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].find(
      (each) => each.querySelector(".name")?.textContent === name,
    )!;
  const number = (el: TillTableOrderScreen, name: string) => {
    const badge = tile(el, name).querySelector<HTMLElement & { count: number }>(
      "[data-in-order-count]",
    );
    return badge ? String(badge.count) : null;
  };

  it("tapping a tile numbers it; a variant counts on its dish; removing the line clears it; side by side keeps the number", async () => {
    const { el, host } = await phone();
    expect(number(el, "Croquettes")).toBeNull();

    await tap(el, "Croquettes");
    expect(number(el, "Croquettes")).toBe("1");
    expect(number(el, "Pork shoulder")).toBeNull();

    const sauce = productAsVariant(croquettes, {
      ...sellingValuesOf(croquettes),
      id: "v-sauce",
      name: "Croquettes with aioli",
      unitPrice: "4.00",
      available: true,
    });
    store(el).addProduct(sauce, "2");
    await el.updateComplete;
    expect(store(el).lines).toHaveLength(2);
    expect(number(el, "Croquettes")).toBe("3");

    store(el).removeLine(1);
    await el.updateComplete;
    expect(number(el, "Croquettes")).toBe("1");
    store(el).removeLine(0);
    await el.updateComplete;
    expect(number(el, "Croquettes")).toBeNull();

    await tap(el, "Croquettes");
    expect(number(el, "Croquettes")).toBe("1");
    await resizeTestWindow(1280);
    host.style.width = "1280px";
    await resized(el);
    expect(store(el).lines).toHaveLength(1);
    expect(number(el, "Croquettes")).toBe("1");
    const wide = tile(el, "Croquettes");
    const box = wide.querySelector("[data-in-order-count]")!.getBoundingClientRect();
    const outer = wide.getBoundingClientRect();
    const grid = wide.closest(".grid")!.getBoundingClientRect();
    expect(box.top).toBeCloseTo(outer.top - 6, 1);
    expect(box.right).toBeCloseTo(outer.right + 6, 1);
    expect(box.top).toBeGreaterThanOrEqual(grid.top);
    expect(box.right).toBeLessThanOrEqual(grid.right);
  });
});

describe("till-table-order-screen: the menu across the side-by-side width", () => {
  const weigh = (el: TillTableOrderScreen) =>
    browser(el).shadowRoot!.querySelector<TillTenderPay>("till-tender-pay");
  const entry = (pad: TillTenderPay) =>
    pad.shadowRoot!.querySelector<HTMLElement & { value: string }>("till-numeric-pad");

  /** Enters 0.25 for the weighed dish at phone width, then widens across the width and narrows back. */
  async function weighedAcross() {
    const { el, host } = await phone({}, [croquettes, ham]);
    await tap(el, ham.name);
    const before = browser(el);
    const pad = weigh(el)!;
    await pad.updateComplete;
    entry(pad)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "0.25" } }));
    await pad.updateComplete;

    host.style.width = "800px";
    await resizeTestWindow(800);
    await resized(el);
    expect(browser(el)).toBe(before);
    expect(weigh(el)).toBe(pad);
    host.style.width = "390px";
    await resizeTestWindow(390);
    await resized(el);
    await resized(el);
    expect(browser(el)).toBe(before);
    expect(weigh(el)).toBe(pad);
    await pad.updateComplete;
    expect(entry(pad)?.value).toBe("0.25");
    const footer = el.shadowRoot!.querySelector(".menu-sheet-footer")!;
    expect(footer.checkVisibility()).toBe(false);
    return { el, pad, footer };
  }

  it("side by side draws no Last added and no bar under the menu, even once a dish is added", async () => {
    const { el, host } = await mount({ products: dishes, menus: menuOf(dishes) });
    host.style.width = "1280px";
    await resizeTestWindow(1280);
    await resized(el);
    const bar = () => el.shadowRoot!.querySelector('[data-browsing] > [slot="footer"]');
    expect(bar()).toBeNull();

    await tap(el, "Croquettes");
    expect(rows(el)).toEqual(["Croquettes ×1"]);
    expect(bar()).toBeNull();
    expect(el.shadowRoot!.querySelector("till-last-added")).toBeNull();

    host.style.width = "390px";
    await resizeTestWindow(390);
    await resized(el);
    await resized(el);
    await showView(el, "menu", { ifShown: true });
    expect(shown(sheet(el)!.querySelector("till-last-added"))).toBe(true);
  });

  it("keeps the same browser and a weighed dish's entry, which Add then adds", async () => {
    const { el, pad } = await weighedAcross();
    pad.shadowRoot!.querySelector<HTMLElement>("wt-button.add")!.click();
    await el.updateComplete;
    expect(rows(el)).toEqual([`${ham.name} ×0.25`]);
  });

  it("keeps a weighed dish's entry, which Cancel then drops, the foot back", async () => {
    const { el, pad, footer } = await weighedAcross();
    await userEvent.click(pad.shadowRoot!.querySelector<HTMLElement>(".cancel")!);
    await expect.poll(() => footer.checkVisibility()).toBe(true);
    expect(entry(pad)).toBeNull();
    expect(rows(el)).toEqual([]);
  });

  /** 160 dishes in an open section, in a 500 px tall scrolling host 390 px wide. */
  async function longMenu() {
    const tapas = Array.from({ length: 160 }, (_, n) => dish(`tapa-${n}`, `Tapa ${n}`));
    const offered = [croquettes, ...tapas];
    const { el, host } = await mount({
      products: offered,
      menus: menuOf(offered, (product) => (product.id.startsWith("tapa") ? "Tapas" : undefined)),
    });
    host.style.width = "390px";
    host.style.height = "500px";
    host.style.overflowY = "auto";
    await resized(el);
    [
      ...browser(el).shadowRoot!.querySelectorAll<HTMLElement>('wt-button[data-kind="section"]'),
    ][0]!.click();
    await browser(el).updateComplete;
    await resized(el);
    return { el, host };
  }

  const tile = (el: TillTableOrderScreen, name: string) =>
    [...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].find(
      (found) => found.querySelector(".name")?.textContent === name,
    )!;
  /** What scrolls the menu: the sheet's body narrow, the menu column's body side by side. */
  const scroller = (el: TillTableOrderScreen) => menuSheetBody(el) ?? wideMenuBody(el)!;
  const areaTop = (box: HTMLElement) => box.getBoundingClientRect().top + box.clientTop;

  /** Scrolls the menu so Tapa 0, the first tile, sits `below` px under the top of what is visible.
   * The tiles reflow into more columns side by side, so only the first row keeps its place in the
   * menu at both widths. */
  function scrollToFirst(el: TillTableOrderScreen, below = 0): void {
    const box = scroller(el);
    box.scrollTop += tile(el, "Tapa 0").getBoundingClientRect().top - areaTop(box) - below;
  }

  /** Expects Tapa 0 to be the first tile whose top is inside what is visible, `below` px under it,
   * within `slack` px. */
  function firstAt(el: TillTableOrderScreen, below = 0, slack = 2): void {
    const top = areaTop(scroller(el));
    const first = [...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].find(
      (found) => found.getBoundingClientRect().top >= top - 2,
    )!;
    expect(first.querySelector(".name")!.textContent).toBe("Tapa 0");
    expect(Math.abs(first.getBoundingClientRect().top - top - below)).toBeLessThanOrEqual(slack);
  }

  async function widthTo(el: TillTableOrderScreen, host: HTMLElement, width: number) {
    host.style.width = `${width}px`;
    await resizeTestWindow(width);
    await resized(el);
    await resized(el);
  }

  /** Narrowing reads the menu's place once the side-by-side page has already been laid out at the
   * phone's width, which moves the menu by however much the screen's head grew there (25 px
   * locally, 40 px on CI's fonts), so narrowing promises the first row in view, within a row. */
  const rowHeight = (el: TillTableOrderScreen) => tile(el, "Tapa 0").getBoundingClientRect().height;

  it("keeps the menu's open section and its place in the menu, both ways", async () => {
    const { el, host } = await longMenu();
    scrollToFirst(el, 40);
    expect(menuSheetBody(el)!.scrollTop).toBeGreaterThan(0);
    await widthTo(el, host, 1280);
    expect(menuSheetBody(el)).toBeNull();
    firstAt(el, 40);

    scrollToFirst(el);
    await widthTo(el, host, 390);
    expect(browser(el).shadowRoot!.querySelector('[data-region="section"]')).not.toBeNull();
    expect(host.scrollTop).toBe(0);
    firstAt(el, 0, rowHeight(el));
  });

  it("shows the screen's head side by side when the menu was not scrolled into", async () => {
    const { el, host } = await longMenu();
    expect(menuSheetBody(el)!.scrollTop).toBe(0);
    await widthTo(el, host, 1280);
    expect(host.scrollTop).toBe(0);
    expect(wideMenuBody(el)!.scrollTop).toBe(0);
  });

  it("keeps its place in the menu when it widens on Order and narrows back", async () => {
    const { el, host } = await longMenu();
    scrollToFirst(el, 40);
    await showView(el, "order", { scripted: true });
    await resized(el);
    await widthTo(el, host, 1280);
    firstAt(el, 40);

    scrollToFirst(el);
    await widthTo(el, host, 390);
    expect(shownView(el)).toBe("order");
    pastEarlyPress();
    await showView(el, "menu", { scripted: true });
    await resized(el);
    firstAt(el, 0, rowHeight(el));
  });

  it("the column goes at once, not as a sheet, when the screen narrows to Order", async () => {
    const { el, host } = await longMenu();
    pastEarlyPress();
    await showView(el, "order", { scripted: true });
    await ended(el);
    await widthTo(el, host, 1280);
    el.style.setProperty("--wt-duration-move", "9s");
    await widthTo(el, host, 390);
    expect(shownView(el)).toBe("order");
    expect(sheet(el)!.checkVisibility()).toBe(false);
  });
});

describe("till-table-order-screen: notices that arrive while the sheet is up", () => {
  const problems: PrintProblem[] = [
    {
      workingOrderId: "wo-4",
      stationId: "st-1",
      stationName: "Cocina",
      printerIds: ["p-kitchen"],
      lineIds: [],
      since: "2026-09-27T10:00:00Z",
    },
  ];

  it("a kitchen printing problem shows once, in the sheet's header, with a working Reprint", async () => {
    const { el } = await inShell();
    const asked: unknown[] = [];
    el.addEventListener("reprint-kitchen-tickets", (event) =>
      asked.push((event as CustomEvent).detail),
    );
    el.printProblems = problems;
    await el.updateComplete;

    const notices = el.shadowRoot!.querySelectorAll<HTMLElement>("[data-print-problem]");
    expect(notices).toHaveLength(1);
    expect(sheet(el)!.contains(notices[0]!)).toBe(true);
    const reprint = notices[0]!.querySelector<HTMLElement>("[data-print-problem-reprint]")!;
    expect(reprint.closest("[inert]")).toBeNull();
    expect(covers(reprint, hitAt(reprint))).toBe(true);
    reprint.focus();
    expect(el.shadowRoot!.activeElement).toBe(reprint);
    await userEvent.click(reprint);
    expect(asked).toEqual([{ workingOrderIds: ["wo-4"] }]);

    await showView(el, "order");
    await ended(el);
    const back = el.shadowRoot!.querySelectorAll<HTMLElement>("[data-print-problem]");
    expect(back).toHaveLength(1);
    expect(sheet(el)!.contains(back[0]!)).toBe(false);
    expect(shown(back[0]!)).toBe(true);
  });

  for (const [locale, stations] of [
    ["en", "Cocina"],
    ["es", "Cocina, Barra de bebidas"],
  ] as const) {
    it(`a kitchen printing problem is one ${locale} row at 390 px: words, then Reprint at the end`, async () => {
      setLocale(locale);
      const { el } = await inShell();
      el.printProblems = stations.split(", ").map((stationName, index) => ({
        ...problems[0]!,
        stationId: `st-${index}`,
        stationName,
      }));
      await el.updateComplete;

      const notice = el.shadowRoot!.querySelector<HTMLElement>("[data-print-problem]")!;
      expect(getComputedStyle(notice.querySelector(".print-problem-title")!).fontSize).toBe("16px");
      const words = notice.querySelector(".print-problem-text")!.getBoundingClientRect();
      const reprint = notice.querySelector("[data-print-problem-reprint]")!.getBoundingClientRect();
      const box = notice.getBoundingClientRect();
      expect(reprint.left).toBeGreaterThanOrEqual(words.right);
      expect(reprint.top).toBeLessThan(words.bottom);
      expect(reprint.bottom).toBeGreaterThan(words.top);
      expect(reprint.right).toBeLessThanOrEqual(box.right);
      expect(box.right - box.left).toBeLessThanOrEqual(390);

      const look = getComputedStyle(notice);
      const probe = document.createElement("span");
      el.shadowRoot!.append(probe);
      probe.style.color = "var(--wt-color-notice-warning-tint)";
      const tint = getComputedStyle(probe).color;
      probe.style.color = "var(--wt-color-notice-text)";
      const text = getComputedStyle(probe).color;
      probe.remove();
      expect([look.backgroundColor, look.color]).toEqual([tint, text]);
    });
  }

  it("a bill gone notice shows once, in the sheet's header", async () => {
    const { el } = await inShell();
    el.billGone = "Bill 3 was paid on another device";
    await el.updateComplete;

    const notices = el.shadowRoot!.querySelectorAll<HTMLElement>("[data-bill-gone]");
    expect(notices).toHaveLength(1);
    expect(sheet(el)!.contains(notices[0]!)).toBe(true);
    expect(notices[0]!.closest("[inert]")).toBeNull();
    expect(covers(notices[0]!, hitAt(notices[0]!))).toBe(true);

    await showView(el, "order");
    await ended(el);
    const back = el.shadowRoot!.querySelectorAll<HTMLElement>("[data-bill-gone]");
    expect(back).toHaveLength(1);
    expect(sheet(el)!.contains(back[0]!)).toBe(false);
    expect(shown(back[0]!)).toBe(true);
  });

  it("closing over a bill gone notice, the sheet slides away as it was, the notice already on the order", async () => {
    const { el } = await inShell();
    el.billGone = "Bill 3 was paid on another device";
    await el.updateComplete;
    el.style.setProperty("--wt-duration-move", "9s");
    const panel = sheet(el)!;
    const body = panel.shadowRoot!.querySelector<HTMLElement>(".body")!;
    const bodyOffset = () => body.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    const before = bodyOffset();

    await showView(el, "order");
    await frames(1);
    expect(panel.checkVisibility()).toBe(true);
    expect(bodyOffset()).toBeCloseTo(before, 0);
    const onOrder = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-bill-gone]")].filter(
      (notice) => !panel.contains(notice),
    );
    expect(onOrder).toHaveLength(1);
    expect(shown(onOrder[0]!)).toBe(true);
    expect(onOrder[0]!.closest("[inert]")).toBeNull();

    await ended(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll("[data-bill-gone]")).toHaveLength(1);
  });

  it("a kitchen printing problem moves to the order column when the screen widens", async () => {
    const { el, host } = await inShell();
    el.printProblems = problems;
    await el.updateComplete;
    expect(sheet(el)!.contains(el.shadowRoot!.querySelector("[data-print-problem]"))).toBe(true);

    await page.viewport(800, 844);
    host.style.width = "800px";
    await resized(el);
    await resized(el);
    expect(sheet(el)).toBeNull();
    const notices = el.shadowRoot!.querySelectorAll<HTMLElement>("[data-print-problem]");
    expect(notices).toHaveLength(1);
    const row = notices[0]!;
    const head = row.closest<HTMLElement>(".screen-head")!;
    const rowBox = row.getBoundingClientRect();
    const headBox = head.getBoundingClientRect();
    expect(rowBox.left).toBeCloseTo(
      headBox.left + parseFloat(getComputedStyle(head).borderLeftWidth),
    );
    expect(rowBox.right).toBeCloseTo(headBox.right);
    expect(rowBox.bottom).toBeCloseTo(
      headBox.bottom - parseFloat(getComputedStyle(head).borderBottomWidth),
    );
    expect(shown(notices[0]!)).toBe(true);
  });
});

describe("till-table-order-screen: the weighing keypad's focus rings in the sheet", () => {
  /** The box `node` is drawn inside: its slot when slotted, its host at a shadow root's top. */
  const drawnIn = (node: Node): Node | null =>
    (node instanceof Element && node.assignedSlot) ||
    (node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode);

  /** The part of the viewport `element` can paint into, cut by every box above it that clips. */
  function paintable(element: Element) {
    const area = { left: 0, right: innerWidth };
    for (let node = drawnIn(element); node instanceof HTMLElement; node = drawnIn(node)) {
      const style = getComputedStyle(node);
      if (style.overflowX === "visible") continue;
      const box = node.getBoundingClientRect();
      const left = box.left + parseFloat(style.borderLeftWidth);
      area.left = Math.max(area.left, left);
      area.right = Math.min(area.right, left + node.clientWidth);
    }
    return area;
  }

  /** How far the focus ring now drawn in the keypad reaches past what can be painted, each side. */
  function ringCut(keypad: Element) {
    let focused = document.activeElement!;
    while (focused.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    let ringed: Element | null = null;
    for (
      let node: Node | null = focused;
      node instanceof Element && node !== keypad;
      node = drawnIn(node)
    )
      if (getComputedStyle(node).outlineStyle !== "none") {
        ringed = node;
        break;
      }
    const host = (focused.getRootNode() as ShadowRoot).host;
    const name = host.localName === "wt-button" ? host.textContent!.trim() : host.localName;
    if (ringed === null) return { name, ring: 0 };
    const style = getComputedStyle(ringed);
    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    const box = ringed.getBoundingClientRect();
    const area = paintable(ringed);
    return {
      name,
      ring,
      left: Math.max(0, Math.round(area.left - (box.left - ring))),
      right: Math.max(0, Math.round(box.right + ring - area.right)),
    };
  }

  it.each([844, 667])(
    "at 390 × %i, the keypad cuts neither the left nor the right of a keyboard focus ring: keys, Add, Cancel, and the amount field with an error",
    async (height) => {
      await page.viewport(390, height);
      const tapas = Array.from({ length: 14 }, (_, n) => dish(`tapa-${n}`, `Tapa ${n}`));
      const { el } = await inShell([...tapas.slice(0, 7), ham, ...tapas.slice(7)], height);
      await tap(el, ham.name);
      for (let frame = 0; frame < 4; frame++) await resized(el);
      const keypad = browser(el).shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;
      const amount = keypad.shadowRoot!.querySelector<HTMLElement>("wt-price-input")!;

      // The side keys line up with the tile columns above, so the ring's room moves no key.
      const pad = [
        ...keypad
          .shadowRoot!.querySelector("till-numeric-pad")!
          .shadowRoot!.querySelectorAll("wt-button"),
      ];
      const key = (label: string) =>
        pad.find((found) => found.textContent!.trim() === label)!.getBoundingClientRect();
      const tiles = [
        ...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile"),
      ].map((tile) => tile.getBoundingClientRect());
      expect(
        Math.abs(key("1").left - Math.min(...tiles.map((tile) => tile.left))),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(key("3").right - Math.max(...tiles.map((tile) => tile.right))),
      ).toBeLessThanOrEqual(1);

      amount.focus();
      await userEvent.keyboard("0.0001{ArrowLeft}{ArrowRight}");
      await keypad.updateComplete;
      const field = ringCut(keypad);
      expect(field.ring).toBeGreaterThan(0);

      await userEvent.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}25");
      await keypad.updateComplete;
      const keys = [];
      for (let step = 0; step < 14; step++) {
        await userEvent.keyboard("{Tab}");
        keys.push(ringCut(keypad));
      }
      expect(keys.map((key) => key.name)).toEqual([
        ..."123456789",
        ".Decimal point",
        "0",
        "Backspace",
        "Add",
        "Cancel",
      ]);
      expect(keys.every((key) => key.ring > 0)).toBe(true);
      expect([field, ...keys].filter((cut) => cut.left! + cut.right! > 0)).toEqual([]);
    },
  );
});

describe("till-table-order-screen: the menu box's panel and cover in the sheet", () => {
  const token = (el: TillTableOrderScreen, name: string) =>
    parseFloat(getComputedStyle(el).getPropertyValue(name));

  async function opened(offered = products) {
    const mounted = await inShell(offered);
    await openMenuBox(menuSwitcherOf(mounted.el));
    await mounted.el.updateComplete;
    return mounted;
  }

  /** From 6 under the box down to the sheet's foot, across the sheet. */
  const expectCoverOverSheet = (el: TillTableOrderScreen) =>
    expectCoverUnderBox(el, sheet(el)!, sheet(el)!.getBoundingClientRect().bottom);

  it("sets the box's top 8 under the sheet's handle, as the frame draws", async () => {
    const { el } = await inShell();
    const handle = sheet(el)!.shadowRoot!.querySelector<HTMLElement>("[data-handle]")!;
    const box = menuBox(menuSwitcherOf(el)).getBoundingClientRect();
    const gap = box.top - handle.getBoundingClientRect().bottom;
    expect(gap).toBeCloseTo(token(el, "--wt-space-2"), 1);
  });

  it("hangs the panel 4 under the box, the box's width, and dims the sheet from 6 under the box to its foot", async () => {
    const { el } = await opened();
    expect(isShown(menuCoverOf(el))).toBe(true);
    const box = menuBox(menuSwitcherOf(el)).getBoundingClientRect();
    const panel = menuBoxPanel(menuSwitcherOf(el)).getBoundingClientRect();
    expect(panel.top).toBeCloseTo(box.bottom + token(el, "--wt-space-1"), 1);
    expect([panel.left, panel.width]).toEqual([box.left, box.width]);
    expectCoverOverSheet(el);
    // The Order foot is under the cover too; the box is not.
    expect(hitAt(foot(el)!)).toBe(menuCoverOf(el));
    expect(covers(menuSwitcherOf(el), hitAt(menuBoxTrigger(menuSwitcherOf(el))))).toBe(true);
  });

  it("dims the same place with the sheet's translate gone, as reduced motion leaves it", async () => {
    const { el } = await inShell();
    sheet(el)!.style.translate = "none";
    await resized(el);
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    expectCoverOverSheet(el);
  });

  it("a tap where a tile is only closes the panel and adds nothing", async () => {
    const { el } = await opened();
    const tile = [...browser(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-button.tile")].find(
      (each) => each.querySelector(".name")?.textContent === "Beer",
    )!;
    const at = tile.getBoundingClientRect();
    const dim = menuCoverOf(el)!.getBoundingClientRect();
    expect(hitAt(tile)).toBe(menuCoverOf(el));
    await userEvent.click(menuCoverOf(el)!, {
      position: { x: at.left + at.width / 2 - dim.left, y: at.top + at.height / 2 - dim.top },
    });
    await vi.waitFor(() => expect(menuBoxIsOpen(menuSwitcherOf(el))).toBe(false));
    // The cover goes with the panel's toggle event, a task after it closes.
    await vi.waitFor(() => expect(isShown(menuCoverOf(el))).toBe(false));
    expect(rows(el)).toEqual([]);
  });

  it("moves the cover and the panel down with the box when a notice arrives", async () => {
    const { el } = await opened();
    const box = () => menuBox(menuSwitcherOf(el)).getBoundingClientRect();
    const [boxBefore, panelBefore, coverBefore] = [
      box(),
      menuBoxPanel(menuSwitcherOf(el)).getBoundingClientRect(),
      menuCoverOf(el)!.getBoundingClientRect(),
    ];
    el.billGone = "Bill 3 was paid on another device";
    await el.updateComplete;
    const notices = el.shadowRoot!.querySelector<HTMLElement>(".menu-sheet-notices")!;
    const moved =
      notices.getBoundingClientRect().height + parseFloat(getComputedStyle(notices).marginBottom);
    expect(moved).toBeGreaterThan(0);
    expect(box().top - boxBefore.top).toBeCloseTo(moved, 1);
    expect(menuBoxIsOpen(menuSwitcherOf(el))).toBe(true);
    expect(
      menuBoxPanel(menuSwitcherOf(el)).getBoundingClientRect().top - panelBefore.top,
    ).toBeCloseTo(moved, 1);
    expect(menuCoverOf(el)!.getBoundingClientRect().top - coverBefore.top).toBeCloseTo(moved, 1);
    expectCoverOverSheet(el);
  });

  it("moves the cover and the panel with the box when the sheet finishes rising after the panel opened", async () => {
    const { el } = await inShell(products, 844, { settled: false, holdRise: true });
    const rises = heldRise(el);
    expect(rises).toHaveLength(1);
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    const gaps = () => {
      const box = menuBox(menuSwitcherOf(el)).getBoundingClientRect();
      return [
        menuCoverOf(el)!.getBoundingClientRect().top - box.bottom,
        menuBoxPanel(menuSwitcherOf(el)).getBoundingClientRect().top - box.bottom,
      ];
    };
    const expected = [token(el, "--wt-space-1") * 1.5, token(el, "--wt-space-1")];
    const before = menuBox(menuSwitcherOf(el)).getBoundingClientRect().top;
    expect(gaps()[0]).toBeCloseTo(expected[0]!, 1);
    expect(gaps()[1]).toBeCloseTo(expected[1]!, 1);
    rises[0]!.finish();
    await rises[0]!.finished;
    expect(before - menuBox(menuSwitcherOf(el)).getBoundingClientRect().top).toBeGreaterThan(0);
    await vi.waitFor(() => {
      expect(gaps()[0]).toBeCloseTo(expected[0]!, 1);
      expect(gaps()[1]).toBeCloseTo(expected[1]!, 1);
    });
    expect(menuBoxIsOpen(menuSwitcherOf(el))).toBe(true);
    expectCoverOverSheet(el);
  });

  it("scrolling the sheet closes the panel and takes the cover away", async () => {
    const many = Array.from({ length: 40 }, (_, n) => dish(`dish-${n}`, `Dish ${n}`));
    const { el } = await opened(many);
    const body = menuSheetBody(el)!;
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    body.scrollTop = 40;
    await vi.waitFor(() => expect(menuBoxIsOpen(menuSwitcherOf(el))).toBe(false));
    await vi.waitFor(() => expect(isShown(menuCoverOf(el))).toBe(false));
  });

  it("a wheel turned over the cover closes the panel and scrolls the sheet, not the order behind it", async () => {
    const many = Array.from({ length: 40 }, (_, n) => dish(`dish-${n}`, `Dish ${n}`));
    const { el, drill } = await inShell(many);
    for (let n = 0; n < 30; n++) await tap(el, `Dish ${n}`);
    const body = menuSheetBody(el)!;
    body.scrollTop = 0;
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    // While the sheet is up the drill box has nothing to scroll, so the wheel moves only the sheet.
    expect(drill.scrollHeight).toBeLessThanOrEqual(drill.clientHeight);
    const cover = menuCoverOf(el)!;
    expect(hitAt(cover)).toBe(cover);
    await userEvent.wheel(cover, { delta: { y: 200 } });
    await vi.waitFor(() => expect(menuBoxIsOpen(menuSwitcherOf(el))).toBe(false));
    await vi.waitFor(() => expect(body.scrollTop).toBeGreaterThan(0));
    expect(drill.scrollTop).toBe(0);
    // The order is long enough to scroll the drill box once it shows.
    await showView(el, "order");
    await resized(el);
    expect(drill.scrollHeight).toBeGreaterThan(drill.clientHeight);
  });

  it("a touch on the cover closes the panel, and a swipe over it scrolls the sheet too", async () => {
    const many = Array.from({ length: 40 }, (_, n) => dish(`dish-${n}`, `Dish ${n}`));
    const { el } = await opened(many);
    await expectTouchOverCover(el, menuSheetBody(el)!);
  });

  it("the panel closed, there is no cover", async () => {
    const { el } = await inShell();
    expect(isShown(menuCoverOf(el))).toBe(false);
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    expect(isShown(menuCoverOf(el))).toBe(true);
    await userEvent.click(menuBoxTrigger(menuSwitcherOf(el)));
    await vi.waitFor(() => expect(menuBoxIsOpen(menuSwitcherOf(el))).toBe(false));
    await vi.waitFor(() => expect(isShown(menuCoverOf(el))).toBe(false));
  });

  it("opening the bill picker draws no menu cover", async () => {
    const { el } = await inShell();
    el.party = { ...switcherParty, billCount: 2 };
    el.bills = [partyBill("wo-4", 1, "12.00"), partyBill("wo-5", 2, "8.00")];
    await el.updateComplete;
    await showView(el, "order");
    const bills = el.shadowRoot!.querySelector<WtRowActions>("[data-bill-switcher]")!;
    const toggles: string[] = [];
    el.addEventListener("menu-switcher-toggle", () => toggles.push("menu"));
    bills.show();
    await vi.waitFor(() =>
      expect(bills.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true),
    );
    await el.updateComplete;
    expect(toggles).toEqual([]);
    expect(isShown(menuCoverOf(el))).toBe(false);
  });

  /** An 844 × 390 phone on its side, Now and Next and three menus on now; the menu has a column of
   * its own beside the order there. */
  async function onItsSide(offered = products, lateName = "Late", height = 390) {
    await page.viewport(844, height);
    const { el, notice } = await inShell(offered, height);
    notice.remove();
    el.handheld = true;
    el.service = {
      open: true,
      zoneOpen: true,
      periodName: "Bar",
      periodOccurrenceKey: "bar-2026-11-30",
      nextPeriod: { name: "Lunch", startsAt: "13:00", endsAt: "16:30" },
      closedZoneName: null,
      keepOpen: { periodId: "bar", periodName: "Bar", endsAt: "13:00", running: true },
    };
    el.menus = [
      ...el.menus,
      { ...el.menus[0]!, id: "menu-late", name: lateName, isDefault: false },
      {
        ...el.menus[0]!,
        id: "menu-staff",
        name: "Staff meals",
        isDefault: false,
        audience: "staff",
      },
    ];
    await el.updateComplete;
    const switcher = menuSwitcherOf(el);
    const scroller = scrollAncestors(switcher).find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement && /(auto|scroll)/.test(getComputedStyle(node).overflowY),
    )!;
    return { el, switcher, scroller };
  }

  /** A service heading can wrap around long zone or printer names. Set the trigger height
   * directly so these panel checks do not depend on how fixture text wraps. */
  async function boxScrolledTo(switcher: TillMenuSwitcher, scroller: HTMLElement, top: number) {
    const offset = menuBox(switcher).getBoundingClientRect().top - top;
    scroller.style.paddingBlockStart = `${Math.max(0, -offset)}px`;
    scroller.style.paddingBlockEnd = `${innerHeight}px`;
    scroller.scrollTop += Math.max(0, offset);
    await new Promise((done) => requestAnimationFrame(() => done(null)));
    // A scroll offset is whole pixels, so the box lands within a pixel of a fractional `top`.
    expect(Math.abs(menuBox(switcher).getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  }

  const partsOf = (switcher: TillMenuSwitcher) => [
    switcher.shadowRoot!.querySelector("dl")!,
    ...switcher.shadowRoot!.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
  ];

  function expectInView(part: Element, seen: DOMRect): void {
    const box = part.getBoundingClientRect();
    expect(box.top, part.textContent!).toBeGreaterThanOrEqual(seen.top - 0.5);
    expect(box.bottom, part.textContent!).toBeLessThanOrEqual(seen.bottom + 0.5);
  }

  // The box where the screen first draws it, and scrolled to 124 from the window's top, where a
  // two-menu panel leaves 27 under it.
  for (const boxTop of [null, 124])
    it(`on a phone on its side with three menus on now, every part of the panel can be reached, the box at ${
      boxTop ?? "its first place"
    }`, async () => {
      const { switcher, scroller } = await onItsSide();
      if (boxTop !== null) await boxScrolledTo(switcher, scroller, boxTop);
      await openMenuBox(switcher);
      const panel = menuBoxPanel(switcher);
      const parts = partsOf(switcher);
      expect(parts).toHaveLength(4);
      const seen = panel.getBoundingClientRect();
      expect(seen.top).toBeGreaterThanOrEqual(0);
      expect(seen.bottom).toBeLessThanOrEqual(innerHeight);
      // Scrolled only inside the panel, each part comes wholly into the panel's view.
      for (const part of parts) {
        panel.scrollTop += Math.max(0, part.getBoundingClientRect().bottom - seen.bottom);
        panel.scrollTop -= Math.max(0, seen.top - part.getBoundingClientRect().top);
        expectInView(part, seen);
      }
      expect(menuBoxIsOpen(switcher)).toBe(true);
    });

  it("on a phone on its side, opening with the last menu chosen shows Now and Next, focus on that menu", async () => {
    const { el, switcher, scroller } = await onItsSide();
    el.selectedMenuId = "menu-staff";
    await el.updateComplete;
    await boxScrolledTo(switcher, scroller, 124);
    await openMenuBox(switcher);
    const panel = menuBoxPanel(switcher);
    const [period, ...choices] = partsOf(switcher);
    expect(panel.scrollTop).toBe(0);
    expectInView(period!, panel.getBoundingClientRect());
    const staff = choices.at(-1)!;
    expect(staff.getAttribute("aria-checked")).toBe("true");
    expect(switcher.shadowRoot!.activeElement).toBe(staff);
  });
  it("on a phone on its side with five menus, opening by keyboard with the last chosen shows that menu, focus on it", async () => {
    const { el, switcher, scroller } = await onItsSide();
    el.menus = [
      ...el.menus,
      ...["Terrace", "Tasting"].map((name) => ({
        ...el.menus[0]!,
        id: `menu-${name.toLowerCase()}`,
        name,
        isDefault: false,
        audience: "staff" as const,
      })),
    ];
    el.selectedMenuId = "menu-tasting";
    await el.updateComplete;
    await boxScrolledTo(switcher, scroller, 124);
    menuBoxTrigger(switcher).focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(true));
    await nextFrame();
    await nextFrame();
    const tasting = menuBoxRows(switcher).at(-1)!;
    expect(tasting.getAttribute("aria-checked")).toBe("true");
    expect(switcher.shadowRoot!.activeElement).toBe(tasting);
    const panel = menuBoxPanel(switcher);
    const seen = panel.getBoundingClientRect();
    expectInView(tasting, {
      top: seen.top + panel.clientTop,
      bottom: seen.top + panel.clientTop + panel.clientHeight,
    } as DOMRect);
    expect(menuBoxIsOpen(switcher)).toBe(true);
  });
  /** Lets a scroll's event, which comes with the next frame, arrive. */
  const nextFrame = () => new Promise((done) => requestAnimationFrame(() => done(null)));

  // The box first sits 208 above the window's foot in the menu's own column, not within 100 of it
  // as under 9a's screen head, but still short of Now, Next, two menus and half the third.
  it("on a phone on its side, a box too low for Now, Next and two menus scrolls up and opens its panel under it", async () => {
    const { el, switcher, scroller } = await onItsSide();
    expect(sheet(el)).toBeNull();
    scroller.style.paddingBlockEnd = `${innerHeight}px`;
    const lower = innerHeight - 80 - menuBox(switcher).getBoundingClientRect().bottom;
    scroller.style.paddingBlockStart = `${Math.max(0, lower)}px`;
    const start = menuBox(switcher).getBoundingClientRect();
    await openMenuBox(switcher);
    await nextFrame();
    await nextFrame();
    expect(menuBoxIsOpen(switcher)).toBe(true);
    const box = menuBox(switcher).getBoundingClientRect();
    expect(box.top).toBeLessThan(start.top);
    expect(box.top).toBeCloseTo(
      scroller.getBoundingClientRect().top + token(el, "--wt-space-1"),
      0,
    );
    const panel = menuBoxPanel(switcher);
    const seen = panel.getBoundingClientRect();
    expect(seen.top).toBeCloseTo(box.bottom + token(el, "--wt-space-1"), 1);
    expect(panel.scrollTop).toBe(0);
    const [period, first, second] = partsOf(switcher);
    for (const part of [period!, first!, second!]) expectInView(part, seen);
    const third = menuBoxRows(switcher)[2]!.getBoundingClientRect();
    expect(innerHeight - 8 - (start.bottom + token(el, "--wt-space-1"))).toBeLessThan(
      third.top + third.height / 2 - seen.top,
    );
  });

  /** The panel's visible foot: the bottom of what its border and height cap let show. */
  function shownBottom(switcher: TillMenuSwitcher): number {
    const panel = menuBoxPanel(switcher);
    return panel.getBoundingClientRect().top + panel.clientTop + panel.clientHeight;
  }

  /** Opens the box with `room` under the panel's top, down to 8 above the window's foot. */
  async function openWithRoom(
    el: TillTableOrderScreen,
    switcher: TillMenuSwitcher,
    scroller: HTMLElement,
    room: number,
  ) {
    const box = menuBox(switcher).getBoundingClientRect();
    await boxScrolledTo(
      switcher,
      scroller,
      innerHeight - 8 - token(el, "--wt-space-1") - room - box.height,
    );
    await openMenuBox(switcher);
    await nextFrame();
    await nextFrame();
  }

  it("on a phone on its side, a box with room for the second menu's top half only scrolls up, that menu whole", async () => {
    const { el, switcher, scroller } = await onItsSide();
    await openMenuBox(switcher);
    const top = menuBoxPanel(switcher).getBoundingClientRect().top;
    const secondFoot = menuBoxRows(switcher)[1]!.getBoundingClientRect().bottom - top;
    menuBox(switcher).hide();
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await openWithRoom(el, switcher, scroller, secondFoot + 10);
    expect(menuBoxRows(switcher)[1]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      shownBottom(switcher) + 0.5,
    );
  });

  const long =
    "Late night bar snacks, small plates and sharing boards for the terrace and the bar counter";

  it("at 844 × 420, the first opening measures a menu name wrapped at the box's width", async () => {
    const { el, switcher, scroller } = await onItsSide(products, long, 420);
    expect(sheet(el)).toBeNull();
    await openMenuBox(switcher);
    const panel = menuBoxPanel(switcher);
    const [first, second, third] = menuBoxRows(switcher);
    const lineOf = (row: HTMLElement) =>
      row.querySelector("[data-menu-row-name]")!.getBoundingClientRect().height;
    expect(lineOf(second!), "the long name wraps at the box's width").toBeGreaterThan(
      lineOf(first!) * 1.5,
    );
    const border = panel.offsetHeight - panel.clientHeight;
    const third_ = third!.getBoundingClientRect();
    const needed =
      third_.top + third_.height / 2 - panel.getBoundingClientRect().top - panel.clientTop + border;
    menuBox(switcher).hide();
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    // As on the first opening after the box is drawn, the panel has no width of its own yet.
    panel.style.removeProperty("width");
    await openWithRoom(el, switcher, scroller, needed - 2);
    expect(second!.getBoundingClientRect().bottom).toBeLessThanOrEqual(shownBottom(switcher) + 0.5);
  });

  // In the menu's own column the box rises no higher than 4 under the column's top, which at 390
  // tall leaves less room than the wrapped name needs, so the check is that the box rises from a
  // place where the name on one line would have fitted.
  it("on a phone on its side, the first opening measures a menu name wrapped at the box's width", async () => {
    const { el, switcher, scroller } = await onItsSide(products, long);
    expect(sheet(el)).toBeNull();
    await openMenuBox(switcher);
    const panel = menuBoxPanel(switcher);
    const [first, second, third] = menuBoxRows(switcher);
    const lineOf = (row: HTMLElement) =>
      row.querySelector("[data-menu-row-name]")!.getBoundingClientRect().height;
    expect(lineOf(second!), "the long name wraps at the box's width").toBeGreaterThan(
      lineOf(first!) * 1.5,
    );
    const border = panel.offsetHeight - panel.clientHeight;
    const third_ = third!.getBoundingClientRect();
    const needed =
      third_.top + third_.height / 2 - panel.getBoundingClientRect().top - panel.clientTop + border;
    const unwrapped =
      needed - (second!.getBoundingClientRect().height - first!.getBoundingClientRect().height);
    menuBox(switcher).hide();
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    // As on the first opening after the box is drawn, the panel has no width of its own yet.
    panel.style.removeProperty("width");
    await openWithRoom(el, switcher, scroller, unwrapped + 2);
    const expectedTop = scroller.getBoundingClientRect().top + token(el, "--wt-space-1");
    expect(
      Math.abs(menuBox(switcher).getBoundingClientRect().top - expectedTop),
    ).toBeLessThanOrEqual(1);
  });

  // The menu column's scroll is set by the screen's `::part(body)` rule, which a plain inline
  // style does not override.
  it("on a phone on its side, a box whose menu cannot scroll up still opens its panel under it, inside the window", async () => {
    const { el, switcher, scroller } = await onItsSide();
    expect(sheet(el)).toBeNull();
    scroller.style.setProperty("overflow-y", "hidden", "important");
    expect(getComputedStyle(scroller).overflowY).toBe("hidden");
    const start = menuBox(switcher).getBoundingClientRect();
    await openMenuBox(switcher);
    await nextFrame();
    const box = menuBox(switcher).getBoundingClientRect();
    expect(box.top).toBeCloseTo(start.top, 1);
    const seen = menuBoxPanel(switcher).getBoundingClientRect();
    expect(seen.top).toBeCloseTo(box.bottom + token(el, "--wt-space-1"), 1);
    expect(seen.bottom).toBeLessThanOrEqual(innerHeight - 8 + 0.5);
    expect(menuBoxIsOpen(switcher)).toBe(true);
  });

  it("side by side the cover dims the menu column, not the sheet, when the box opens", async () => {
    await page.viewport(1024, 768);
    // A shell shorter than the window, so the real drill box, not the window, ends the cover.
    const { el, drill } = await inShell(products, 700);
    await openMenuBox(menuSwitcherOf(el));
    await el.updateComplete;
    expect(sheet(el)).toBeNull();
    const shownFoot = drill.getBoundingClientRect().top + drill.clientTop + drill.clientHeight;
    expect(shownFoot).toBeLessThan(innerHeight);
    const column = el.shadowRoot!.querySelector("[data-browsing]")!;
    expect(column.getBoundingClientRect().bottom).toBeCloseTo(shownFoot, 1);
    expectCoverUnderBox(el, column, Math.min(shownFoot, innerHeight));
  });
});

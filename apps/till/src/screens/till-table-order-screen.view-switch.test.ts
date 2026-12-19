import { switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { storedDish, storedExtra } from "./till-table-order-screen.sent-fallback.test-helpers.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { DraftStore } from "../state/draft-sync.js";
import { cleanupWidgets, resizeTestWindow } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { type TillTableOrderScreen } from "./till-table-order-screen.js";
import {
  beer,
  browser,
  flan,
  ham,
  menuOf,
  mount,
  menuSheetBody,
  wideMenuBody,
  resized,
  rows,
  shown,
  showView,
  shownView,
  tap,
  viewToggles,
} from "./till-table-order-screen.test-helpers.js";
import { usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("till-table-order-screen: browsing and the order by the window's width", () => {
  const draftPane = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]");
  const browsing = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-browsing]");
  /** How far the menu's top sits above the top of what scrolls it: the sheet's body, or the host. */
  const menuAbove = (el: TillTableOrderScreen, host: HTMLElement) => {
    const scroller = menuSheetBody(el) ?? wideMenuBody(el) ?? host;
    return (
      scroller.getBoundingClientRect().top +
      scroller.clientTop -
      browser(el).getBoundingClientRect().top
    );
  };

  const footMenu = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector<HTMLElement>('[data-order-foot-bar] [data-foot="menu"]');
  const menuFootNew = (el: TillTableOrderScreen) =>
    el
      .shadowRoot!.querySelector("[data-menu-foot-new]")
      ?.textContent?.replace(/\s+/g, " ")
      .trim() ?? null;

  it("below the width, the menu sheet's Order foot and the order foot's Menu switch the views, with no Menu/Order switch on either, the sheet's foot counting the New order", async () => {
    const { el, host } = await mount();
    await resizeTestWindow(390);
    host.style.width = "390px";
    await resized(el);
    await tap(el, "Beer");
    await tap(el, "Beer");
    await tap(el, "Flan");

    expect(shownView(el)).toBe("menu");
    expect(viewToggles()).toEqual([]);
    expect(menuFootNew(el)).toMatch(/^3 new · /);
    await showView(el, "order");

    expect(shownView(el)).toBe("order");
    expect(shown(draftPane(el))).toBe(true);
    expect(viewToggles()).toEqual([]);
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("#draft-title"));
    await expect.poll(() => shown(browsing(el))).toBe(false);
    expect(footMenu(el)!.checkVisibility()).toBe(true);
    await expect
      .element(page.getByRole("button", { name: t("table.view_menu"), exact: true }))
      .toBeInTheDocument();

    // Where focus goes on Menu, the sheet, is checked in the menu-sheet file.
    await showView(el, "menu");
    expect(shownView(el)).toBe("menu");
    expect(shown(browsing(el))).toBe(true);
    expect(shown(draftPane(el))).toBe(false);
    expect(viewToggles()).toEqual([]);
  });

  it("the menu sheet's count takes whole, weighed and saved fresh lines as items", async () => {
    const draft = new DraftStore();
    draft.appendLines([
      { product: beer, quantity: "2" },
      {
        product: flan,
        quantity: "1",
        extras: [
          { listId: "extras", productId: "sauce", name: "Sauce", quantity: 3, price: "0.25" },
        ],
      },
      { product: ham, quantity: "0.375" },
      {
        product: { ...beer, id: "saved-fresh", name: "Saved dish" },
        quantity: "2.000",
        noMerge: true,
        draftLineId: "fresh-saved",
      },
    ]);
    const { el, host } = await mount({ draftStore: draft, lines: [storedDish, storedExtra] });
    await resizeTestWindow(390);
    host.style.width = "390px";
    await resized(el);
    await showView(el, "menu");

    expect(menuFootNew(el)).toMatch(/^6 new · /);
  });

  it("an empty New order's menu sheet foot reads Order with no number", async () => {
    const { el, host } = await mount();
    await resizeTestWindow(390);
    host.style.width = "390px";
    await resized(el);

    expect(shownView(el)).toBe("menu");
    expect(menuFootNew(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-menu-foot]")!.textContent!.trim()).toBe(
      t("table.view_order"),
    );
    await expect
      .element(page.getByRole("button", { name: t("table.view_order"), exact: true }))
      .toBeInTheDocument();
  });

  it("draws no Menu/Order switch on Menu or on Order, below the width or at it", async () => {
    const { el, host } = await mount();
    await resizeTestWindow(799);
    host.style.width = "799px";
    await resized(el);
    expect(shownView(el)).toBe("menu");
    expect(viewToggles()).toEqual([]);
    await showView(el, "order");
    expect(shownView(el)).toBe("order");
    expect(viewToggles()).toEqual([]);

    await resizeTestWindow(800);
    host.style.width = "800px";
    await resized(el);
    expect(viewToggles()).toEqual([]);
  });

  it("Spanish: Carta at the foot of Pedido, and Pedido 3 nuevos at the foot of the menu", async () => {
    setLocale("es");
    try {
      expect(t("table.view_menu")).not.toBe("Menu");
      expect(t("table.view_order")).not.toBe("Order");
      const { el, host } = await mount();
      await resizeTestWindow(390);
      host.style.width = "390px";
      await resized(el);
      await tap(el, "Beer");
      await tap(el, "Beer");
      await tap(el, "Flan");

      const sheetFoot = el.shadowRoot!.querySelector("[data-menu-foot]")!;
      expect(sheetFoot.textContent!.replace(/\s+/g, " ").trim()).toMatch(
        new RegExp(`^${t("table.view_order")} 3 nuevos · `),
      );
      await showView(el, "order");
      expect(footMenu(el)!.textContent!.trim()).toBe(t("table.view_menu"));
      expect(viewToggles()).toEqual([]);
    } finally {
      setLocale("en");
    }
  });

  it("gives each line's name the Order view's width at 390 px, so it is not broken letter by letter", async () => {
    const { el, host } = await mount();
    await resizeTestWindow(390);
    host.style.width = "390px";
    await resized(el);
    await tap(el, "Beer");
    await tap(el, "Beer");
    await showView(el, "order", { scripted: true });
    for (const basket of el.shadowRoot!.querySelectorAll<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("till-basket"))
      await basket.updateComplete;

    const toggle = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-select]")!;
    expect(toggle.getBoundingClientRect().height).toBeLessThan(2 * 44);
  });

  it("Menu comes back to the same browsing, its open section and its scroll position, with the draft kept", async () => {
    const fillers = Array.from({ length: 40 }, (_, n) => ({
      ...beer,
      id: `tapa-${n}`,
      menuItemId: `offer-tapa-${n}`,
      name: `Tapa ${n}`,
    }));
    const offered = [beer, ...fillers];
    const { el, host } = await mount({
      products: offered,
      menus: menuOf(offered, (product) => (product.id.startsWith("tapa") ? "Tapas" : undefined)),
    });
    await resizeTestWindow(390);
    host.style.width = "390px";
    host.style.height = "500px";
    host.style.overflowY = "auto";
    await resized(el);
    await tap(el, "Beer");
    const section = [
      ...browser(el).shadowRoot!.querySelectorAll<HTMLElement>('wt-button[data-kind="section"]'),
    ][0]!;
    section.click();
    await browser(el).updateComplete;
    await tap(el, "Tapa 30");
    menuSheetBody(el)!.scrollTop = 900;
    const scrolled = menuSheetBody(el)!.scrollTop;
    expect(scrolled).toBeGreaterThan(0);
    const before = browser(el);

    await showView(el, "order", { scripted: true });
    await showView(el, "menu", { scripted: true });
    await resized(el);

    expect(browser(el)).toBe(before);
    expect(browser(el).shadowRoot!.querySelector('[data-region="section"]')).not.toBeNull();
    expect(menuSheetBody(el)!.scrollTop).toBe(scrolled);
    expect(rows(el)).toEqual(["Beer ×1", "Tapa 30 ×1"]);
    expect(shown(browsing(el))).toBe(true);
  });

  it("shows browsing's place in the menu side by side when it widens on Order, and goes back to Order when it narrows again", async () => {
    const tapas = Array.from({ length: 40 }, (_, n) => ({
      ...beer,
      id: `tapa-${n}`,
      menuItemId: `offer-tapa-${n}`,
      name: `Tapa ${n}`,
    }));
    const { el, host } = await mount({ products: tapas, menus: menuOf(tapas) });
    await resizeTestWindow(390);
    host.style.width = "390px";
    host.style.height = "500px";
    host.style.overflowY = "auto";
    await resized(el);
    await tap(el, "Tapa 1");
    menuSheetBody(el)!.scrollTop = 700;
    expect(menuAbove(el, host)).toBeGreaterThan(0);
    await showView(el, "order", { scripted: true });
    await resized(el);

    await resizeTestWindow(1280);
    host.style.width = "1280px";
    await resized(el);
    await resized(el);
    // Side by side the menu's column scrolls it, and the wider menu is shorter, so the column
    // holds at the most it can scroll.
    const column = wideMenuBody(el)!;
    expect(column.scrollTop).toBeGreaterThan(0);
    expect(column.scrollTop).toBe(column.scrollHeight - column.clientHeight);
    const above = menuAbove(el, host);

    expect(shown(browsing(el))).toBe(true);
    expect(shown(draftPane(el))).toBe(true);

    await resizeTestWindow(390);
    host.style.width = "390px";
    await resized(el);
    await resized(el);
    expect(shownView(el)).toBe("order");
    expect(shown(draftPane(el))).toBe(true);
    expect(shown(browsing(el))).toBe(false);

    await showView(el, "menu", { scripted: true });
    // Narrowing reads the menu's place once the side-by-side page is already laid out at the
    // phone's width, which moves the menu by however much the screen's head grew there: within a
    // row of dishes.
    const row = browser(el).shadowRoot!.querySelector("wt-button.tile")!.getBoundingClientRect();
    expect(Math.abs(menuAbove(el, host) - above)).toBeLessThan(row.height);
  });

  it("stays on Menu when it narrows again after widening on Menu", async () => {
    const { el, host } = await mount();
    await resizeTestWindow(390);
    host.style.width = "390px";
    await resized(el);
    await tap(el, "Beer");
    expect(shownView(el)).toBe("menu");

    await resizeTestWindow(1280);
    host.style.width = "1280px";
    await resized(el);
    await resizeTestWindow(390);
    host.style.width = "390px";
    await resized(el);
    await resized(el);

    expect(shownView(el)).toBe("menu");
    expect(shown(browsing(el))).toBe(true);
    expect(shown(draftPane(el))).toBe(false);
  });

  it("shows browsing and the draft side by side at the width and above, with no Order", async () => {
    const { el, host } = await mount();
    await resizeTestWindow(800);
    host.style.width = "800px";
    await resized(el);
    await tap(el, "Beer");

    expect(viewToggles()).toEqual([]);
    expect(shown(browsing(el))).toBe(true);
    expect(shown(draftPane(el))).toBe(true);
    const side = browsing(el)!.getBoundingClientRect();
    const pane = draftPane(el)!.getBoundingClientRect();
    expect(pane.left).toBeGreaterThanOrEqual(side.right);
  });

  it("returns to Order after a wide party action when the handheld narrows", async () => {
    await resizeTestWindow(1280);
    const { el, host } = await mount({ party: switcherParty });
    host.style.width = "1280px";
    await resized(el);
    const finished = new Promise<void>((resolve) =>
      el.addEventListener("finish-table", () => resolve(), { once: true }),
    );
    el.openFloorPartyAction("finish");
    await finished;

    await resizeTestWindow(799);
    host.style.width = "799px";
    await resized(el);
    expect(shownView(el)).toBe("order");
    expect(shown(draftPane(el))).toBe(true);
  });

  it("goes to Menu when a fresh wide Order narrows", async () => {
    const { el, host } = await mount();
    await resizeTestWindow(1280);
    host.style.width = "1280px";
    await resized(el);
    await tap(el, "Beer");
    expect(viewToggles()).toEqual([]);

    await resizeTestWindow(799);
    host.style.width = "799px";
    await resized(el);

    expect(shownView(el)).toBe("menu");
    expect(viewToggles()).toEqual([]);
    expect(shown(draftPane(el))).toBe(false);
  });

  it.each([["the menu sheet's Order foot", "[data-menu-foot]"]])(
    "showing Order by %s shows its top, with the order's top in view, not the dish just added",
    async (_, opener) => {
      const sent = Array.from({ length: 20 }, (_, n) => ({
        ...storedDish,
        id: `sent-${n}`,
        lineNo: n + 1,
        name: `Sent dish ${n}`,
      }));
      const cola = { ...beer, id: "cola", menuItemId: "offer-cola", name: "Cola" };
      const offered = [beer, flan, cola];
      const { el, host } = await mount({ lines: sent, products: offered, menus: menuOf(offered) });
      await resizeTestWindow(390);
      host.style.width = "390px";
      host.style.height = "600px";
      host.style.overflowY = "auto";
      await resized(el);
      await showView(el, "menu");
      for (const name of ["Beer", "Flan", "Cola"]) await tap(el, name);

      el.shadowRoot!.querySelector<HTMLElement>(opener)!.click();
      await resized(el);
      await new Promise((resolve) => setTimeout(resolve, 500));

      expect(host.scrollHeight).toBeGreaterThan(host.clientHeight);
      expect(viewToggles()).toEqual([]);
      const top = draftPane(el)!.getBoundingClientRect();
      const bar = el.shadowRoot!.querySelector("[data-order-top-bar]")!.getBoundingClientRect();
      expect(Math.abs(top.top - bar.bottom)).toBeLessThanOrEqual(1);
    },
  );

  it("a screen drawn for a bill with sent lines opens on Order", async () => {
    const { el, host } = await mount({ lines: [storedDish] });
    await resizeTestWindow(390);
    host.style.width = "390px";
    await resized(el);

    expect(shownView(el)).toBe("order");
    expect(shown(draftPane(el))).toBe(true);
    expect(shown(browsing(el))).toBe(false);
  });

  it("an open that lands with sent lines opens on Order, and with none on Menu", async () => {
    const { el, host } = await mount({ loading: true });
    await resizeTestWindow(390);
    host.style.width = "390px";
    await resized(el);
    el.lines = [storedDish];
    el.loading = false;
    await el.updateComplete;
    expect(shownView(el)).toBe("order");

    el.loading = true;
    await el.updateComplete;
    el.lines = [];
    el.loading = false;
    await el.updateComplete;
    expect(shownView(el)).toBe("menu");
  });

  it("a bill switch opens dishes on Order and an empty bill on Menu", async () => {
    const { el, host } = await mount({ lines: [storedDish] });
    await resizeTestWindow(390);
    host.style.width = "390px";
    await resized(el);
    await showView(el, "order");
    expect(shownView(el)).toBe("order");

    el.orderId = "wo-5";
    el.lines = [{ ...storedDish, id: "second-dish" }];
    await el.updateComplete;
    expect.soft(shownView(el)).toBe("order");

    el.orderId = "wo-6";
    el.lines = [];
    await el.updateComplete;
    expect(shownView(el)).toBe("menu");
  });

  it("keeps Order when a later read recovers an empty bill whose opening read failed", async () => {
    const { el } = await mount({ billLinesState: "failed" });
    expect.soft(shownView(el)).toBe("order");
    el.billLinesState = "ready";
    await el.updateComplete;
    expect(shownView(el)).toBe("order");
  });

  it("at the width and above, the opening view changes nothing", async () => {
    await page.viewport(1280, 844);
    try {
      const { el, host } = await mount({ lines: [storedDish] });
      await resized(el);
      expect(viewToggles()).toEqual([]);
      expect(shown(browsing(el))).toBe(true);
      expect(shown(draftPane(el))).toBe(true);

      await resizeTestWindow(390);
      host.style.width = "390px";
      await resized(el);
      expect(shownView(el)).toBe("menu");
    } finally {
      await page.viewport(414, 896);
    }
  });
});

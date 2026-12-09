import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, lineNoteBox, pageAt, resetPage } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  browser,
  draft,
  emit,
  flush,
  menu,
  mountApp,
  openTable,
  resetAllergyFixture,
} from "../test/allergy-app-fixture.js";
import { doneness } from "../test/dish-options.js";
import {
  openDraftLine,
  showView,
  shownView,
} from "./screens/till-table-order-screen.test-helpers.js";
import type { TillApp } from "./till-app.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

/** Every open `<dialog>` in `root` and in every shadow root inside it. */
function openDialogs(root: Document | ShadowRoot): HTMLDialogElement[] {
  const found = [...root.querySelectorAll<HTMLDialogElement>("dialog[open]")];
  for (const each of root.querySelectorAll("*"))
    if (each.shadowRoot) found.push(...openDialogs(each.shadowRoot));
  return found;
}

async function tapDish(el: TillApp, name: string): Promise<void> {
  const tile = [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].find(
    (button) => button.querySelector(".name")?.textContent === name,
  )!;
  await userEvent.click(tile);
  await flush(el);
}

/** A phone at a table: Menu, one Steak, then back to Order by the sheet's foot, so the menu's
 * history step is behind the order's. */
async function orderOnPhone(
  overrides: Record<string, unknown> = {},
): Promise<{ el: TillApp; order: TillTableOrderScreen }> {
  await pageAt(390, 844);
  onTestFinished(resetPage);
  const { el } = await mountApp(overrides, undefined, "light", true);
  const order = await openTable(el);
  await showView(order, "menu");
  await flush(el);
  await tapDish(el, "Steak");
  await showView(order, "order");
  await flush(el);
  return { el, order };
}

async function optionsOnPhone(): Promise<{ el: TillApp; order: TillTableOrderScreen }> {
  const shown = await orderOnPhone();
  await openDraftLine(shown.order, 0);
  await flush(shown.el);
  expect(openDialogs(document)).toHaveLength(1);
  return shown;
}

async function pressBack(el: TillApp): Promise<void> {
  const popped = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
  history.back();
  await popped;
  await flush(el, 6);
}

const picker = (order: TillTableOrderScreen) =>
  order
    .shadowRoot!.querySelector("till-basket")
    ?.shadowRoot?.querySelector<HTMLElement>("till-modifier-picker") ?? null;

async function openFromSheet(
  { el, order }: { el: TillApp; order: TillTableOrderScreen },
  action: string,
): Promise<void> {
  const menu = order.shadowRoot!.querySelector<HTMLElement>("[data-party-menu]")!;
  await userEvent.click(menu.querySelector<HTMLElement>('[slot="trigger"]')!);
  await flush(el);
  await userEvent.click(menu.querySelector<HTMLElement>(`[data-action="${action}"]`)!);
  await flush(el, 6);
}

async function expectOnOrder(order: TillTableOrderScreen): Promise<void> {
  expect(shownView(order)).toBe("order");
  await expect.poll(() => location.pathname).toMatch(/\/bill\/wo-4$/);
}

/** With no window open, Back from the order shows the menu, and the menu takes a tap. */
async function backReachesTheMenu(el: TillApp, order: TillTableOrderScreen): Promise<void> {
  await pressBack(el);
  await expect.poll(() => shownView(order)).toBe("menu");
  expect(location.pathname).toMatch(/\/bill\/wo-4\/pane\/menu$/);
  expect(openDialogs(document)).toEqual([]);
  await tapDish(el, "Flan");
  expect(draft(el).lines.map((line) => line.product.name)).toEqual(["Steak", "Flan"]);
}

const unsavedQuestion = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>("wt-unsaved-changes")!;

describe("till-app: Back on a phone's order while a dish's Options is open", () => {
  it("closes Options and stays on the order; the next Back shows the menu", async () => {
    const { el, order } = await optionsOnPhone();

    await pressBack(el);

    await expect.poll(() => openDialogs(document)).toEqual([]);
    await expectOnOrder(order);
    await backReachesTheMenu(el, order);
  });

  it("asks before dropping a changed note, keeps it when the person stays, and on Discard drops it with Options and stays on the order", async () => {
    const { el, order } = await optionsOnPhone();
    await userEvent.fill(lineNoteBox(picker(order)!), "No onions");
    await flush(el);

    await pressBack(el);

    const warning = unsavedQuestion(el);
    await expect.poll(() => warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "keep" });
    await flush(el, 6);
    expect(warning.open).toBe(false);
    expect(lineNoteBox(picker(order)!).value).toBe("No onions");
    expect(openDialogs(document)).toHaveLength(1);
    await expectOnOrder(order);

    await pressBack(el);
    await expect.poll(() => warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => openDialogs(document)).toEqual([]);
    await expectOnOrder(order);
    expect(draft(el).lines.map((line) => line.note ?? null)).toEqual([null]);
    await backReachesTheMenu(el, order);
  });
});

describe("till-app: Back on a phone's order while a window from the table's sheet is open", () => {
  it.each([
    ["name", "till-party-name-dialog"],
    ["guests", "till-party-guests-dialog"],
    ["kitchen-note", "till-order-kitchen-note"],
    ["move", "till-table-order-screen"],
    ["join", "till-table-order-screen"],
  ])(
    "%s: closes it and stays on the order; the next Back shows the menu",
    async (action, drawnBy) => {
      const shown = await orderOnPhone();
      const { el, order } = shown;
      await openFromSheet(shown, action);
      const windows = openDialogs(document);
      expect(windows).toHaveLength(1);
      expect(
        ((windows[0]!.getRootNode() as ShadowRoot).host.getRootNode() as ShadowRoot).host.localName,
      ).toBe(drawnBy);

      await pressBack(el);

      await expect.poll(() => openDialogs(document)).toEqual([]);
      await expectOnOrder(order);
      await backReachesTheMenu(el, order);
    },
  );
});

describe("till-app: Back on a wide till's order while a window is open", () => {
  it("closes the window and stays at the table; the next Back leaves it", async () => {
    await pageAt(1280, 800);
    onTestFinished(resetPage);
    const { el } = await mountApp({}, undefined, "light", true);
    const order = await openTable(el);
    const address = location.pathname;
    await openFromSheet({ el, order }, "name");
    expect(openDialogs(document)).toHaveLength(1);

    await pressBack(el);

    await expect.poll(() => openDialogs(document)).toEqual([]);
    expect(location.pathname).toBe(address);
    expect(order.isConnected).toBe(true);

    await pressBack(el);
    await expect.poll(() => order.isConnected).toBe(false);
    expect(location.pathname).not.toContain("/table/");
  });
});

describe("till-app: Back on a phone's order while the station note is being saved", () => {
  it("keeps the note on screen when it cannot close, and the note still saves after a refusal", async () => {
    let refuse!: (error: unknown) => void;
    const setKitchenNote = vi.fn(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    const { el, order } = await orderOnPhone({ setKitchenNote });
    await openFromSheet({ el, order }, "kitchen-note");
    const editor = order.shadowRoot!.querySelector("till-order-kitchen-note")!;
    const box = editor
      .shadowRoot!.querySelector("wt-textarea")!
      .shadowRoot!.querySelector("textarea")!;
    await userEvent.fill(page.elementLocator(box), "Together");
    await userEvent.click(page.elementLocator(editor.shadowRoot!.querySelector("[data-save]")!));
    await flush(el);
    expect(setKitchenNote).toHaveBeenCalledTimes(1);

    await pressBack(el);
    expect(unsavedQuestion(el).open).toBe(false);
    expect(openDialogs(document)).toHaveLength(1);
    await expectOnOrder(order);
    refuse({ code: "server.internal" });
    await flush(el, 6);

    const [shown] = openDialogs(document);
    expect(openDialogs(document)).toHaveLength(1);
    await expect.poll(() => shown!.checkVisibility({ visibilityProperty: true })).toBe(true);
    await expectOnOrder(order);
    expect(editor.shadowRoot!.textContent).toContain("Request unsuccessful, please try again.");
    setKitchenNote.mockResolvedValue({
      scope: { partyId: "v1" },
      note: "Together",
      revision: 1,
      ownerRevision: 4,
    });
    await userEvent.fill(page.elementLocator(box), "Together");
    await userEvent.click(page.elementLocator(editor.shadowRoot!.querySelector("[data-save]")!));
    await expect.poll(() => openDialogs(document)).toEqual([]);
    expect(setKitchenNote).toHaveBeenCalledTimes(2);
  });
});

describe("till-app: a phone's menu while a dish's window is open and Finish table is refused", () => {
  it("shows the order with the refusal and closes the window the menu took with it", async () => {
    let refuse!: (error: unknown) => void;
    const finishTable = vi.fn(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    const plain = menu("v1");
    const offers = {
      ...plain,
      offers: plain.offers.map((each) => ({ ...each, offeredModifiers: [doneness] })),
    };
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { el } = await mountApp(
      { finishTable, listZoneOffers: vi.fn().mockResolvedValue(offers) },
      undefined,
      "light",
      true,
    );
    const order = await openTable(el);
    await showView(order, "order");
    await flush(el);
    const sheet = order.shadowRoot!.querySelector<HTMLElement>("[data-party-menu]")!;
    await userEvent.click(sheet.querySelector<HTMLElement>('[slot="trigger"]')!);
    await flush(el);
    await userEvent.click(sheet.querySelector<HTMLElement>("[data-finish-table]")!);
    await flush(el);
    expect(finishTable).toHaveBeenCalledTimes(1);
    await showView(order, "menu");
    await flush(el);
    await tapDish(el, "Steak");
    expect(openDialogs(document)).toHaveLength(1);

    refuse({ code: "party.bill_outstanding" });

    await expect.poll(() => shownView(order)).toBe("order");
    expect(order.finishRefused).toBe(true);
    await expect.poll(() => openDialogs(document)).toEqual([]);
  });
});

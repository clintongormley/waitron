import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, lineNoteBox, pageAt, resetPage } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  browser,
  draft,
  emit,
  flush,
  mountApp,
  openTable,
  resetAllergyFixture,
} from "../test/allergy-app-fixture.js";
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

describe("till-app: Back on a phone's order while a dish's Options is open", () => {
  it("shows the menu with Options closed, and the menu takes a tap", async () => {
    const { el, order } = await optionsOnPhone();

    await pressBack(el);

    await expect.poll(() => openDialogs(document)).toEqual([]);
    expect(shownView(order)).toBe("menu");
    await tapDish(el, "Flan");
    expect(draft(el).lines.map((line) => line.product.name)).toEqual(["Steak", "Flan"]);
  });

  it("asks before dropping a changed note, keeps it when the person stays, and drops it with Options on Discard", async () => {
    const { el, order } = await optionsOnPhone();
    await userEvent.fill(lineNoteBox(picker(order)!), "No onions");
    await flush(el);

    await pressBack(el);

    const warning =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
        "wt-unsaved-changes",
      )!;
    await expect.poll(() => warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "keep" });
    await flush(el, 6);
    expect(warning.open).toBe(false);
    expect(lineNoteBox(picker(order)!).value).toBe("No onions");
    expect(openDialogs(document)).toHaveLength(1);
    expect(shownView(order)).toBe("order");

    await pressBack(el);
    await expect.poll(() => warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => openDialogs(document)).toEqual([]);
    expect(shownView(order)).toBe("menu");
    expect(draft(el).lines.map((line) => line.note ?? null)).toEqual([null]);
  });
});

describe("till-app: Back on a phone's order while a window from the table's sheet is open", () => {
  it.each([
    ["name", "till-party-name-dialog", 1],
    ["guests", "till-party-guests-dialog", 1],
    ["kitchen-note", "till-order-kitchen-note", 0],
    ["move", "till-table-order-screen", 1],
    ["join", "till-table-order-screen", 1],
  ])("%s: shows the menu, leaving no window open unseen", async (action, drawnBy, stillOpen) => {
    const { el, order } = await orderOnPhone();
    const menu = order.shadowRoot!.querySelector<HTMLElement>("[data-party-menu]")!;
    await userEvent.click(menu.querySelector<HTMLElement>('[slot="trigger"]')!);
    await flush(el);
    await userEvent.click(menu.querySelector<HTMLElement>(`[data-action="${action}"]`)!);
    await flush(el, 6);
    const windows = openDialogs(document);
    expect(windows).toHaveLength(1);
    expect(
      ((windows[0]!.getRootNode() as ShadowRoot).host.getRootNode() as ShadowRoot).host.localName,
    ).toBe(drawnBy);

    await pressBack(el);

    await expect.poll(() => openDialogs(document)).toHaveLength(stillOpen);
    expect(shownView(order)).toBe("menu");
    for (const shown of openDialogs(document))
      expect(shown.checkVisibility({ visibilityProperty: true })).toBe(true);
  });
});

describe("till-app: Back on a phone's order while the station note is being saved", () => {
  it("shows the note again when it cannot close, and the note still saves after a refusal", async () => {
    let refuse!: (error: unknown) => void;
    const setKitchenNote = vi.fn(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    const { el, order } = await orderOnPhone({ setKitchenNote });
    const menu = order.shadowRoot!.querySelector<HTMLElement>("[data-party-menu]")!;
    await userEvent.click(menu.querySelector<HTMLElement>('[slot="trigger"]')!);
    await flush(el);
    await userEvent.click(menu.querySelector<HTMLElement>('[data-action="kitchen-note"]')!);
    await flush(el, 6);
    const editor = order.shadowRoot!.querySelector("till-order-kitchen-note")!;
    const box = editor
      .shadowRoot!.querySelector("wt-textarea")!
      .shadowRoot!.querySelector("textarea")!;
    await userEvent.fill(page.elementLocator(box), "Together");
    await userEvent.click(page.elementLocator(editor.shadowRoot!.querySelector("[data-save]")!));
    await flush(el);
    expect(setKitchenNote).toHaveBeenCalledTimes(1);

    await pressBack(el);
    const warning =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
        "wt-unsaved-changes",
      )!;
    await expect.poll(() => warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "discard" });
    await flush(el, 6);
    refuse({ code: "server.internal" });
    await flush(el, 6);

    const [shown] = openDialogs(document);
    expect(openDialogs(document)).toHaveLength(1);
    await expect.poll(() => shown!.checkVisibility({ visibilityProperty: true })).toBe(true);
    expect(shownView(order)).toBe("order");
    expect(location.pathname).toMatch(/\/bill\/wo-4$/);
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

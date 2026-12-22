import { actionSheetPart, endSlideOf } from "@waitron/ui/src/test-helpers.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, menuOpen, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import "./till-counter-screen.js";

afterEach(cleanupWidgets);

it("offers the whole-order kitchen note in the bill menu of an empty Counter basket", async () => {
  const previous = currentLocale();
  setLocale("en");
  await page.viewport(1024, 768);
  try {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", { store });
    const grid = el;
    await grid.updateComplete;
    const basket = grid.shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    expect(basket.shadowRoot!.textContent).not.toContain("Basket is empty");
    const menu = basket.shadowRoot!.querySelector("wt-row-actions");
    expect(menu?.label).toBe("Bill actions");
    const trigger = menu!.shadowRoot!.querySelector<HTMLButtonElement>('[part="trigger"]')!;
    expect(trigger.getBoundingClientRect()).toMatchObject({ width: 44, height: 44 });
    expect(getComputedStyle(trigger).borderInlineStartWidth).toBe("1px");
    await userEvent.click(menu!);
    const sheet = actionSheetPart(menu!.shadowRoot!, "sheet");
    const pane = grid.shadowRoot!.querySelector(".basket-cell")!;
    expect(sheet.querySelector("h2")?.textContent).toBe("New order");
    await vi.waitFor(() =>
      expect(sheet.getBoundingClientRect().left).toBeCloseTo(pane.getBoundingClientRect().left, 0),
    );
    const note = basket.shadowRoot!.querySelector<HTMLButtonElement>(
      '[data-action="kitchen-note"]',
    )!;
    const row = note.querySelector("wt-menu-row")!;
    expect(row.label).toBe("Kitchen note");
    expect(note.getBoundingClientRect().height).toBe(52);
    const label = row.shadowRoot!.querySelector(".label")!;
    const rowStart = note.getBoundingClientRect().left;
    // The sheet's own line runs down each side.
    expect(rowStart).toBe(sheet.getBoundingClientRect().left + 1);
    expect(note.getBoundingClientRect().right).toBe(sheet.getBoundingClientRect().right - 1);
    const icon = row.querySelector('[slot="leading"]')!.getBoundingClientRect();
    expect(icon.left - rowStart).toBe(20);
    expect(label.getBoundingClientRect().left).toBeGreaterThan(icon.right);
    store.sending = true;
    await basket.updateComplete;
    expect(note.disabled).toBe(true);
    const disabledColor = getComputedStyle(note).backgroundColor;
    await userEvent.hover(note);
    await expect.poll(() => note.matches(":hover")).toBe(true);
    expect(getComputedStyle(note).backgroundColor).toBe(disabledColor);
    store.sending = false;
    await basket.updateComplete;
    await userEvent.click(note);
    expect(menuOpen(menu!)).toBe(false);
    await endSlideOf(menu!);
    expect(menu!.shadowRoot!.querySelector("[popover]")?.matches(":popover-open")).toBe(false);
    const editor = basket.shadowRoot!.querySelector("till-order-kitchen-note")!;
    const dialog = editor.shadowRoot!.querySelector("wt-dialog");
    expect(dialog?.fullScreen).toBe(true);
    expect(dialog?.querySelector("wt-top-bar")?.heading).toBe("Note for the kitchen");
    expect(dialog?.querySelector("wt-top-bar")?.subtitle).toBe("");
    expect(editor.shadowRoot!.querySelector("[data-edit]")).toBeNull();
    const panel = dialog!.shadowRoot!.querySelector("dialog")!;
    expect(panel.getBoundingClientRect().left).toBeCloseTo(pane.getBoundingClientRect().left, 0);
    await page.viewport(700, 844);
    await vi.waitFor(() => expect(panel.getBoundingClientRect().left).toBe(0));
    await page.viewport(390, 844);
    await vi.waitFor(() => expect(panel.getBoundingClientRect().left).toBe(0));
  } finally {
    setLocale(previous);
    await page.viewport(414, 896);
  }
});

it("follows the basket scope and closes on same-id reload without changing a dish note", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom("order-a", [
    {
      product: {
        id: "dish",
        name: "Dish",
        customerName: { es: "Plato" },
        pricingUnit: "each",
        unitPrice: "1.00",
        category: null,
        allergens: null,
      },
      quantity: "1",
      note: "No ice",
    },
  ]);
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store,
  });
  const grid = el;
  await grid.updateComplete;
  const basket = grid.shadowRoot!.querySelector("till-basket")!;
  await basket.updateComplete;
  const heading = basket.shadowRoot!.querySelector("till-order-kitchen-note")!;
  await heading.updateComplete;
  expect(heading.scopeKey).toBe("order:order-a");
  await userEvent.click(basket.shadowRoot!.querySelector("wt-row-actions")!);
  await userEvent.click(
    basket.shadowRoot!.querySelector<HTMLButtonElement>('[data-action="kitchen-note"]')!,
  );
  await heading.updateComplete;
  expect(heading.shadowRoot!.querySelector("wt-dialog")?.open).toBe(true);
  store.loadFrom("order-a", [...store.lines]);
  await basket.updateComplete;
  await heading.updateComplete;
  expect(heading.shadowRoot!.querySelector("wt-dialog")).toBeNull();
  expect(store.lines[0]?.note).toBe("No ice");
});

it("reopens the saved kitchen note from below the Counter bill", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(
    {
      id: "dish",
      name: "Soup",
      pricingUnit: "each",
      unitPrice: "5.00",
      category: null,
      allergens: null,
    },
    "1",
  );
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", { store });
  const basket = el.shadowRoot!.querySelector("till-basket")!;
  await basket.updateComplete;
  const editor = basket.shadowRoot!.querySelector("till-order-kitchen-note")!;
  await editor.updateComplete;
  expect(editor.shadowRoot!.querySelector("[data-edit]")).toBeNull();

  store.kitchenNote = "Bring the dishes together";
  await basket.updateComplete;
  await editor.updateComplete;
  const row = editor.shadowRoot!.querySelector<HTMLButtonElement>("[data-edit]");
  expect(row?.textContent ?? "").toContain("Bring the dishes together");
  expect(row!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    basket.shadowRoot!.querySelector(".order-lines")!.getBoundingClientRect().bottom,
  );
  await userEvent.click(row!);
  const dialog = editor.shadowRoot!.querySelector("wt-dialog")!;
  const field = dialog.querySelector("wt-textarea")!.shadowRoot!.querySelector("textarea")!;
  expect(field.value).toBe("Bring the dishes together");
});

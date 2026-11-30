import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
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
    const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
      store: new WorkingOrderStore(),
    });
    const grid = el;
    await grid.updateComplete;
    const basket = grid.shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    expect(basket.shadowRoot!.textContent).toContain("Basket is empty");
    const menu = basket.shadowRoot!.querySelector("wt-row-actions");
    expect(menu?.label).toBe("Bill actions");
    await userEvent.click(menu!);
    const note = basket.shadowRoot!.querySelector<HTMLButtonElement>(
      '[data-action="kitchen-note"]',
    )!;
    expect(note.querySelector("wt-menu-row")?.label).toBe("Note for the kitchen");
    await userEvent.click(note);
    const editor = basket.shadowRoot!.querySelector("till-order-kitchen-note")!;
    const dialog = editor.shadowRoot!.querySelector("wt-dialog");
    expect(dialog?.fullScreen).toBe(true);
    expect(dialog?.querySelector("wt-top-bar")?.heading).toBe("Note for the kitchen");
    expect(editor.shadowRoot!.querySelector("[data-edit]")).toBeNull();
    const panel = dialog!.shadowRoot!.querySelector("dialog")!;
    const pane = grid.shadowRoot!.querySelector(".basket-cell")!;
    expect(panel.getBoundingClientRect().left).toBeCloseTo(pane.getBoundingClientRect().left, 0);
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

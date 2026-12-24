import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { WtInput } from "@waitron/ui";
import type { TillProduct } from "../api/menu-api.js";
import { watchKeyboardInsets, type VisibleArea } from "@waitron/ui/src/keyboard-inset.js";
import type { TillModifierPicker } from "./modifier-picker.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./modifier-picker.js";

class FakeViewport extends EventTarget implements VisibleArea {
  height = 640;
  offsetTop = 0;
  scale = 1;
}

const product: TillProduct = {
  id: "dish",
  name: "Staff soup",
  unitPrice: "5.00",
  pricingUnit: "each",
  category: null,
  allergens: null,
};

let stop: (() => void) | undefined;
afterEach(async () => {
  stop?.();
  stop = undefined;
  cleanupWidgets();
  await page.viewport(1280, 900);
});

// The Pixel tablet's landscape readings with the visible area panned down, 2026-11-21.
it("the line-note field being typed in stays in view when the keyboard shrinks the window", async () => {
  await page.viewport(1280, 640);
  const { el, host } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    quantity: "2",
    initialSelections: { note: "No salt" },
    lineDetails: true,
    withNote: true,
  });
  const modal = el.shadowRoot!.querySelector("wt-dialog")!;
  await modal.updateComplete;
  const field = el.shadowRoot!.querySelector<WtInput>('wt-input[data-test="line-note"]')!;
  await field.updateComplete;
  const textarea = field.shadowRoot!.querySelector("input")!;
  textarea.focus();

  const viewport = new FakeViewport();
  stop = watchKeyboardInsets({ visualViewport: viewport, innerHeight: 640 }, host);
  viewport.height = 192;
  viewport.offsetTop = 87;
  viewport.dispatchEvent(new Event("resize"));

  const body = modal
    .querySelector("wt-full-screen-panel")!
    .shadowRoot!.querySelector<HTMLElement>(".body")!;
  await expect
    .poll(() => {
      const outer = body.getBoundingClientRect();
      const inner = textarea.getBoundingClientRect();
      return Math.max(0, outer.top - inner.top, inner.bottom - outer.bottom);
    })
    .toBeLessThanOrEqual(0.5);
  const rect = textarea.getBoundingClientRect();
  let hit: Element | null = document.elementFromPoint(
    rect.left + rect.width / 2,
    rect.top + rect.height / 2,
  );
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    if (!inner || inner === hit) break;
    hit = inner;
  }
  expect(hit).toBe(textarea);
  expect(field.shadowRoot!.activeElement).toBe(textarea);
});

it("the options panel's foot stays above the keyboard while the kitchen note is typed", async () => {
  await page.viewport(390, 844);
  const { el, host } = await mountWidget<TillModifierPicker>("till-modifier-picker", { product });
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  const field = el.shadowRoot!.querySelector<HTMLElement>('wt-input[data-test="line-note"]')!;
  const input = field.shadowRoot!.querySelector("input")!;
  input.focus();

  const viewport = new FakeViewport();
  stop = watchKeyboardInsets({ visualViewport: viewport, innerHeight: 844 }, host);
  viewport.height = 500;
  viewport.dispatchEvent(new Event("resize"));

  const foot = el.shadowRoot!.querySelector<HTMLElement>(".dish-options-foot")!;
  await expect.poll(() => foot.getBoundingClientRect().bottom).toBeLessThanOrEqual(500.5);
  expect(foot.getBoundingClientRect().height).toBeGreaterThan(0);
  const add = foot.querySelector<HTMLElement>(".confirm")!.getBoundingClientRect();
  expect(add.bottom).toBeLessThanOrEqual(500.5);
  expect(field.shadowRoot!.activeElement).toBe(input);
});

it("leaves a gap between the kitchen note and the foot when the keyboard scrolls it into view", async () => {
  await page.viewport(390, 844);
  const labels = Array.from({ length: 12 }, (_, index) => ({
    id: `label-${index}`,
    name: `Choice ${index}`,
    customerName: null,
    kitchenName: null,
    available: true,
  }));
  const { el, host } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: {
      ...product,
      offeredModifiers: [
        {
          kind: "options",
          id: "list",
          name: "Doneness",
          customerName: null,
          kitchenName: null,
          defaultLabelId: null,
          labels,
        },
      ],
    },
  });
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  const field = el.shadowRoot!.querySelector<HTMLElement>('wt-input[data-test="line-note"]')!;
  const input = field.shadowRoot!.querySelector("input")!;
  input.focus({ preventScroll: true });

  const viewport = new FakeViewport();
  stop = watchKeyboardInsets({ visualViewport: viewport, innerHeight: 844 }, host);
  viewport.height = 500;
  viewport.dispatchEvent(new Event("resize"));

  const foot = el.shadowRoot!.querySelector<HTMLElement>(".dish-options-foot")!;
  const probe = document.createElement("div");
  probe.style.blockSize = "var(--wt-space-3)";
  el.shadowRoot!.append(probe);
  const gap = probe.getBoundingClientRect().height;
  probe.remove();
  expect(gap).toBeGreaterThan(0);
  await expect.poll(() => foot.getBoundingClientRect().bottom).toBeLessThanOrEqual(500.5);
  await expect
    .poll(() => foot.getBoundingClientRect().top - field.getBoundingClientRect().bottom)
    .toBeCloseTo(gap, 0);
  expect(field.shadowRoot!.activeElement).toBe(input);
});

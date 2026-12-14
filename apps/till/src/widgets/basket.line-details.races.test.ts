import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtButton, WtInput } from "@waitron/ui";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { TillBasket } from "./basket.js";
import type { TillModifierPicker } from "./modifier-picker.js";
import { cleanupWidgets, lineNoteBox, mountWidget, stepPortionsTo } from "./test-helpers.js";

afterEach(cleanupWidgets);
it("saving Options applies the count and note together and preserves the existing course", async () => {
  const dish: TillProduct = {
    id: "soup",
    name: "Staff soup",
    unitPrice: "5.00",
    pricingUnit: "each",
    category: null,
    allergens: null,
    courseId: "starter",
  };
  const course: TillCourse = {
    id: "starter",
    name: "Starter",
    displayOrder: 1,
    fireNowZoneIds: [],
  };
  const store = new WorkingOrderStore();
  store.loadFrom("draft", [
    { product: dish, quantity: "2", note: "Original note", courseId: course.id, course },
  ]);
  expect(store.lines[0]).toMatchObject({ courseId: course.id, course });
  const { el } = await mountWidget<TillBasket>("till-basket", {
    store,
    lineDetails: true,
  });
  el.openLineDetails(store.lines[0]!);
  await el.updateComplete;
  const picker = el.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;
  await picker.updateComplete;
  expect(picker.shadowRoot!.querySelector('[name="course"]')).toBeNull();
  await stepPortionsTo(picker, 3);
  const note = picker.shadowRoot!.querySelector<WtInput>('[data-test="line-note"]')!;
  await note.updateComplete;
  await userEvent.fill(lineNoteBox(picker), "New note");
  await picker.updateComplete;
  const save = picker.shadowRoot!.querySelector<WtButton>(".confirm")!;
  expect(save.disabled).toBe(false);
  const observations: unknown[] = [];
  store.on("changed", () => observations.push(structuredClone(store.lines)));
  save.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(store.lines).toHaveLength(1);
  expect(store.lines[0]).toMatchObject({ quantity: "3", note: "New note", courseId: course.id });
  expect(observations).toEqual([store.lines]);
  expect(el.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
});

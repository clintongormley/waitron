import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { ProductEditor } from "./product-editor.js";
import type { ProductEditorDraft } from "./product-editor-model.js";

registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);

// Every field the editor shows holds something, in the spellings a stored product can come back in
// (a regional language code, a price with trailing zeros, dietary marks out of order), so a field
// that rewrites its value on first draw would show as a change.
const full: ProductEditorDraft = {
  id: "coffee",
  name: "Coffee",
  customerName: { "en-GB": "House coffee", "es-ES": "House blend" },
  description: { en: "Freshly roasted" },
  kitchenName: "BAR",
  image: null,
  unitId: "each",
  unitPrice: "9.00",
  active: true,
  available: true,
  ordering: "public",
  takeawayVatRate: "10.00",
  variants: [
    {
      id: "small",
      name: "Small",
      customerName: { en: "Small cup", es: "Little cup" },
      kitchenName: "SM",
      image: null,
      unitPrice: "2.00",
      available: true,
      active: true,
    },
    {
      id: "large",
      name: "Large",
      customerName: { en: "Large cup" },
      kitchenName: "LG",
      image: null,
      unitPrice: null,
      available: false,
      active: false,
    },
  ],
  categoryId: "drinks",
  color: "red",
  modifiers: [
    { kind: "extras", id: "sauces" },
    { kind: "options", id: "cooked" },
  ],
  allergens: { milk: {} },
  dietaryDeclarations: ["vegan", "halal"],
  courseId: "starters",
};
const variantPage: ProductEditorDraft = {
  ...full,
  id: "glass",
  parentId: "coffee",
  inherited: {
    name: "Coffee",
    description: { en: "Freshly roasted" },
    image: null,
    unitPrice: "9.00",
    takeawayVatRate: "10.00",
    unitId: "each",
    categoryId: "drinks",
    courseId: "starters",
    allergens: { milk: {} },
    dietaryDeclarations: ["vegan"],
  },
  name: "Glass",
  customerName: { en: "A glass" },
  kitchenName: "GLS",
  unitId: null,
  unitPrice: null,
  variants: [],
  modifiers: [],
  allergens: null,
  dietaryDeclarations: null,
  categoryId: null,
  color: null,
  courseId: null,
};

async function mount(value: ProductEditorDraft | null) {
  const { el } = await mountWidget<ProductEditor>("dashboard-product-editor", {
    open: true,
    value,
    locales: ["en", "es"],
    units: [
      {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "each",
        name: { en: "Each" },
        abbreviation: { en: "ea" },
      },
    ],
    categories: [{ id: "drinks", name: "Drinks", parentId: null, color: null }],
    extraLists: [{ id: "sauces", name: "Sauces", items: [] }],
    optionLists: [{ id: "cooked", name: "Cooked" }],
    courses: [{ id: "starters", name: "Starters" }],
  });
  return el;
}
function button(el: ProductEditor, test: string) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `wt-button[data-test=${test}]`,
  )!;
}
/** What Save looks like and whether a person can press it: the host's state and its inner button's. */
async function saveState(el: ProductEditor) {
  await el.updateComplete;
  const save = button(el, "save");
  await save.updateComplete;
  return {
    variant: save.variant,
    disabled: save.disabled,
    innerDisabled: save.shadowRoot!.querySelector("button")!.disabled,
  };
}
const quiet = { variant: "secondary", disabled: true, innerDisabled: true };
const ready = { variant: "primary", disabled: false, innerDisabled: false };
const blocked = { variant: "primary", disabled: true, innerDisabled: true };
/** A real pointer press on the inner button, as a person makes it. `force` skips Playwright's
 * wait for the button to become enabled, so a disabled one is pressed too. */
async function press(el: ProductEditor, test = "save") {
  const inner = button(el, test).shadowRoot!.querySelector("button")!;
  await userEvent.click(page.elementLocator(inner), { force: true });
  await el.updateComplete;
}
function submissions(el: ProductEditor) {
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  return submit;
}
async function type(el: ProductEditor, name: string, value: string) {
  const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `wt-input[name="${name}"]`,
  )!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}
async function openSections(el: ProductEditor) {
  for (const name of ["details"]) {
    const disclosure = el.shadowRoot!.querySelector<
      HTMLElement & { open: boolean; updateComplete: Promise<unknown> }
    >(`[data-section="${name}"]`)!;
    await disclosure.updateComplete;
    if (!disclosure.open)
      disclosure.shadowRoot!.querySelector<HTMLElement>("button.header")!.click();
    await disclosure.updateComplete;
    expect(disclosure.open, name).toBe(true);
  }
  await el.updateComplete;
}

it("an existing product with every field filled opens with Save quiet and disabled", async () => {
  const el = await mount(full);
  const submit = submissions(el);
  expect(await saveState(el)).toEqual(quiet);
  await openSections(el);
  expect(await saveState(el)).toEqual(quiet);
  await press(el);
  expect(submit).not.toHaveBeenCalled();
});

it("an inactive product opens with Save quiet and disabled and no Enable", async () => {
  const el = await mount({ ...full, active: false });
  const submit = submissions(el);
  expect(await saveState(el)).toEqual(quiet);
  expect(el.shadowRoot!.querySelector("[data-test=restore]")).toBeNull();
  await press(el);
  expect(submit).not.toHaveBeenCalled();
});

it("a variant's own page opens with Save quiet and disabled", async () => {
  const el = await mount(variantPage);
  const submit = submissions(el);
  expect(await saveState(el)).toEqual(quiet);
  await openSections(el);
  expect(await saveState(el)).toEqual(quiet);
  await press(el);
  expect(submit).not.toHaveBeenCalled();
});

it("a new product with nothing typed opens with Save quiet and disabled", async () => {
  const el = await mount(null);
  const submit = submissions(el);
  expect(await saveState(el)).toEqual(quiet);
  await press(el);
  expect(submit).not.toHaveBeenCalled();
  await type(el, "name", "Tea");
  expect(await saveState(el)).toEqual(ready);
});

it("one edit makes Save primary and enabled, and typing the original back makes it quiet again", async () => {
  const el = await mount(full);
  await type(el, "name", "Tea");
  expect(await saveState(el)).toEqual(ready);
  await type(el, "name", "Coffee");
  expect(await saveState(el)).toEqual(quiet);
});

it("a changed form that fails its own checks shows its errors after a press and holds Save until fixed", async () => {
  const el = await mount(full);
  const submit = submissions(el);
  await type(el, "name", "");
  expect(await saveState(el)).toEqual(ready);
  await press(el);
  expect(submit).not.toHaveBeenCalled();
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!.error,
  ).not.toBe("");
  expect(await saveState(el)).toEqual(blocked);
  await type(el, "name", "Tea");
  expect(await saveState(el)).toEqual(ready);
  await press(el);
  expect(submit).toHaveBeenCalledOnce();
});

it("a refused save leaves Save enabled", async () => {
  const el = await mount(full);
  const submit = submissions(el);
  await type(el, "name", "Tea");
  await press(el);
  expect(submit).toHaveBeenCalledOnce();
  el.busy = true;
  await el.updateComplete;
  el.busy = false;
  el.fieldErrors = { name: "Refused by the server" };
  expect(await saveState(el)).toEqual(ready);
});

// A host `.click()` reaches Save's listener even while its inner button is disabled, so these
// press the host: what they prove is that the handler itself sends nothing for an unchanged form.
it("a press that reaches Save's handler on an untouched product sends nothing", async () => {
  const el = await mount(full);
  const submit = submissions(el);
  button(el, "save").click();
  await el.updateComplete;
  expect(submit).not.toHaveBeenCalled();
});

it("a press that reaches Save's handler on an untouched new product marks no field", async () => {
  const el = await mount(null);
  const submit = submissions(el);
  button(el, "save").click();
  await el.updateComplete;
  expect(submit).not.toHaveBeenCalled();
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=name]")!.error,
  ).toBe("");
});

it("Archive then Keep on a saved variant returns Save to quiet without submitting", async () => {
  const el = await mount(full);
  const submit = submissions(el);
  const table = el.shadowRoot!.querySelector("dashboard-variant-table")!;
  table.dispatchEvent(
    new CustomEvent("wt-remove", { detail: { index: 0 }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(await saveState(el)).toEqual(ready);
  table.dispatchEvent(
    new CustomEvent("wt-restore", { detail: { index: 0 }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(await saveState(el)).toEqual(quiet);
  await press(el);
  expect(submit).not.toHaveBeenCalled();
});

it("keeps Save quiet when the same cereal and nut choices return in another order", async () => {
  const el = await mount({
    ...full,
    allergens: { gluten: { kinds: ["rye", "wheat"] }, nuts: { kinds: ["walnuts", "almonds"] } },
  });
  expect(await saveState(el)).toEqual(quiet);
  const picker = el.shadowRoot!.querySelector("dashboard-product-nutrition-picker")!;
  picker.dispatchEvent(
    new CustomEvent("wt-nutrition-change", {
      detail: {
        field: "allergens",
        value: { gluten: { kinds: ["wheat", "rye"] }, nuts: { kinds: ["almonds", "walnuts"] } },
      },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(await saveState(el)).toEqual(quiet);
});

it("unblocks variant Open when the prep station name is cleared back to empty", async () => {
  const el = await mount({ ...full, kitchenName: null });
  await openSections(el);
  const table = el.shadowRoot!.querySelector("dashboard-variant-table")!;
  await type(el, "kitchen-name", "A");
  expect(await saveState(el)).toEqual(ready);
  expect(table.openBlocked).toBe(true);
  await type(el, "kitchen-name", "");
  expect(await saveState(el)).toEqual(quiet);
  expect(table.openBlocked).toBe(false);
});

it("leaves variant Open available when only allergen kind order changes", async () => {
  const el = await mount({ ...full, allergens: { gluten: { kinds: ["rye", "wheat"] } } });
  const table = el.shadowRoot!.querySelector("dashboard-variant-table")!;
  expect(table.openBlocked).toBe(false);
  const picker = el.shadowRoot!.querySelector("dashboard-product-nutrition-picker")!;
  picker.dispatchEvent(
    new CustomEvent("wt-nutrition-change", {
      detail: { field: "allergens", value: { gluten: { kinds: ["wheat", "rye"] } } },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  await table.updateComplete;
  expect(table.openBlocked).toBe(false);
  picker.dispatchEvent(
    new CustomEvent("wt-nutrition-change", {
      detail: { field: "allergens", value: { gluten: { kinds: ["wheat"] } } },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  await table.updateComplete;
  expect(table.openBlocked).toBe(true);
  expect(await saveState(el)).toEqual(ready);
});

it("keeps incomplete allergen kinds dirty for Save and variant Open until reverted", async () => {
  const el = await mount({ ...full, allergens: {} });
  const table = el.shadowRoot!.querySelector("dashboard-variant-table")!;
  const picker = el.shadowRoot!.querySelector("dashboard-product-nutrition-picker")!;
  expect(await saveState(el)).toEqual(quiet);
  expect(table.openBlocked).toBe(false);
  picker.dispatchEvent(
    new CustomEvent("wt-nutrition-change", {
      detail: { field: "allergens", value: { gluten: {} } },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  await table.updateComplete;
  expect(await saveState(el)).toEqual(ready);
  expect(table.openBlocked).toBe(true);
  picker.dispatchEvent(
    new CustomEvent("wt-nutrition-change", {
      detail: { field: "allergens", value: {} },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  await table.updateComplete;
  expect(await saveState(el)).toEqual(quiet);
  expect(table.openBlocked).toBe(false);
});

it.each([full, variantPage])(
  "omits unchanged availability from Save while keeping the full draft ($name)",
  async (value) => {
    const el = await mount(value);
    const submit = submissions(el);
    await type(el, "name", "New name");
    await press(el);
    const detail = submit.mock.calls[0]![0].detail;
    expect(detail.value.available).toBe(true);
    expect(detail.body).not.toHaveProperty("available");
    expect(detail.body.variants.map((v: Record<string, unknown>) => v.available)).toEqual(
      value.variants.map(() => undefined),
    );
    expect(detail.value.variants).toEqual(value.variants);
  },
);
it.each([false, true])(
  "sends only the changed flag after variant reorder (dish available %s)",
  async (available) => {
    const initial = { ...full, variants: full.variants.map((v) => ({ ...v, active: true })) };
    const el = await mount(initial);
    const submit = submissions(el);
    await type(el, "name", "New name");
    const flag = el.shadowRoot!.querySelector('wt-switch[name="available"]')!;
    for (const checked of [false, available]) {
      flag.dispatchEvent(
        new CustomEvent("wt-change", { detail: { checked }, bubbles: true, composed: true }),
      );
      await el.updateComplete;
    }
    const table = el.shadowRoot!.querySelector("dashboard-variant-table")!;
    table.dispatchEvent(
      new CustomEvent("wt-reorder", { detail: { from: 0, to: 1 }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    table.dispatchEvent(
      new CustomEvent("wt-toggle-available", {
        detail: { index: 0, available: true },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    await press(el);
    const { value, body } = submit.mock.calls[0]![0].detail;
    expect(value.available).toBe(available);
    expect(body.available).toBe(available ? undefined : false);
    expect(
      body.variants.map((v: { id: string; available?: boolean }) => [v.id, v.available]),
    ).toEqual([
      ["large", true],
      ["small", undefined],
    ]);
    expect(value.variants.map((v: { available: boolean }) => v.available)).toEqual([true, true]);
  },
);
it("sends availability for a new product and a new variant", async () => {
  const el = await mount({
    ...full,
    id: undefined,
    variants: [{ ...full.variants[0]!, id: undefined }],
  });
  const submit = submissions(el);
  await type(el, "name", "New name");
  await press(el);
  expect(submit.mock.calls[0]![0].detail.body.available).toBe(true);
  expect(submit.mock.calls[0]![0].detail.body.variants[0].available).toBe(true);
});

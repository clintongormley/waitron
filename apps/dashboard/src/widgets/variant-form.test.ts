import { EMPTY_REQUIRED } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterEach, expect, it, vi } from "vitest";
import { cleanupWidgets, closeReportsDelivered, mountWidget } from "./test-helpers.js";
import { formMessageOf, typedTextBox } from "@waitron/ui/src/test-helpers.js";
import type { VariantForm } from "./variant-form.js";
import "./variant-form.js";
import type { ImageUploader } from "./image-upload.js";
import type { ProductEditorVariant } from "../api/client.js";
import { setLocale, t } from "../i18n/t.js";

afterEach(cleanupWidgets);

/**
 * A saved variant. Every one of its three names is a DIFFERENT string on purpose: a fixture whose
 * staff name and customer name are the same text leaves no assertion able to tell the two apart.
 */
const halfPortion: ProductEditorVariant = {
  id: "8f1f2f3f-4f5f-4f6f-8f7f-9f8f7f6f5f4f",
  name: "Half",
  customerName: { es: "Half serving", en: "Half portion" },
  kitchenName: "1/2 PRT",
  image: "half.png",
  unitPrice: "6.50",
  available: true,
  active: true,
};

function stubApi(): ImageUploader {
  return { imageLibraryRequest: vi.fn().mockResolvedValue({}) };
}

async function mountForm(props: Partial<VariantForm> = {}) {
  return (
    await mountWidget<VariantForm>("dashboard-variant-form", {
      open: true,
      locales: ["es", "en"],
      value: null,
      unitLabel: "kg",
      api: stubApi(),
      ...props,
    })
  ).el;
}

/** Drives a field the way the primitive inside it reports a change. */
async function change(el: VariantForm, name: string, value: string | boolean) {
  const node = el.shadowRoot!.querySelector<HTMLElement>(`[name="${name}"]`)!;
  node.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: typeof value === "boolean" ? { checked: value } : { value },
    }),
  );
  await el.updateComplete;
}

async function click(el: VariantForm, id: string) {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${id}"]`)!.click();
  await el.updateComplete;
}

function field(el: VariantForm, name: string) {
  return el.shadowRoot!.querySelector(`[name="${name}"]`) as unknown as {
    value: string;
    inherited?: { value: string };
    label: string;
    checked: boolean;
    required: boolean;
    invalid: boolean;
    error: string;
  };
}

async function bottomOf(el: VariantForm): Promise<string> {
  const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

const saveOf = (el: VariantForm): HTMLElement =>
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="variant-save"]')!;

it("opens with every field of the variant it was given", async () => {
  const el = await mountForm({ value: halfPortion });
  expect(field(el, "name").value).toBe("Half");
  expect(field(el, "unitPrice").value).toBe("6.50");
  expect(field(el, "available").checked).toBe(true);
  expect(field(el, "kitchenName").value).toBe("1/2 PRT");
  expect(field(el, "customerName-es").value).toBe("Half serving");
  expect(field(el, "customerName-en")).toBeNull();
  expect(el.shadowRoot!.querySelector("dl.customerName dd")!.textContent!.trim()).toBe(
    "Half portion",
  );
  expect(el.shadowRoot!.querySelector("dashboard-image-upload")!.image).toBe("half.png");
});

const nameHints = (el: VariantForm) =>
  ["kitchenName", "customerName-es"].map((name) => field(el, name).inherited?.value ?? "");

it("hints a new variant's blank names with what they fall back to, as its name is typed", async () => {
  const el = await mountForm();
  expect(nameHints(el)).toEqual(["", ""]);
  await change(el, "name", "Large");
  expect(nameHints(el)).toEqual(["Large", "Large"]);
  await change(el, "customerName-es", "Large serving");
  expect(nameHints(el)).toEqual(["Large", "Large"]);
});

it("hints an existing variant's blank names with its own name", async () => {
  const el = await mountForm({ value: { ...halfPortion, customerName: null, kitchenName: null } });
  expect(nameHints(el)).toEqual(["Half", "Half"]);
});

it("never hints a customer-facing name with the kitchen name, which keeps its own text", async () => {
  const el = await mountForm({ value: { ...halfPortion, customerName: null } });
  expect(field(el, "kitchenName").value).toBe("1/2 PRT");
  expect(nameHints(el).slice(1)).toEqual(["Half"]);
  await change(el, "customerName-es", "Half serving");
  expect(nameHints(el).slice(1)).toEqual(["Half"]);
  await change(el, "kitchenName", "HALF");
  expect(field(el, "kitchenName").value).toBe("HALF");
  expect(nameHints(el).slice(1)).toEqual(["Half"]);
});

it("marks the name as required and leaves the price and the optional names unmarked", async () => {
  const el = await mountForm();
  expect(field(el, "name").required).toBe(true);
  // A blank price is the variant following its product's.
  expect(field(el, "unitPrice").required).toBe(false);
  expect(field(el, "kitchenName").required).toBe(false);
  expect(field(el, "customerName-es").required).toBe(false);
});

it("shows the product's unit with the price and offers no way to change it", async () => {
  const el = await mountForm({ unitLabel: "kg" });
  expect(field(el, "unitPrice").label).toBe(t("editor.price_unit").replace("{unit}", "kg"));
  // The unit belongs to the product, so the variant window names it but carries no control for it —
  // no unit dropdown, and a price field with no unit button, which in the product editor opens a
  // picker.
  const price = el.shadowRoot!.querySelector('wt-price-input[name="unitPrice"]')!;
  expect(price.shadowRoot!.querySelector("button")).toBeNull();
  expect(el.shadowRoot!.querySelector("select")).toBeNull();
  const buttons = [...el.shadowRoot!.querySelectorAll("button")].map((b) => b.textContent?.trim());
  expect(buttons).not.toContain("kg");
});

it.each([
  { locale: "en-GB", side: "before" },
  { locale: "es-ES", side: "after" },
])("draws the euro sign in the price field where $locale writes it", async ({ locale, side }) => {
  setLocale(locale);
  try {
    const el = await mountForm({ value: halfPortion });
    const price = el.shadowRoot!.querySelector<HTMLElement & { locale: string }>(
      'wt-price-input[name="unitPrice"]',
    )!;
    expect(price.locale).toBe(locale);
    const sign = price.shadowRoot!.querySelector<HTMLElement>('[part~="currency"]')!;
    expect(sign.textContent).toBe("€");
    const signBox = sign.getBoundingClientRect();
    const amount = price.shadowRoot!.querySelector("input")!;
    expect(amount.value).toBe(locale.startsWith("es") ? "6,50" : "6.50");
    const box = typedTextBox(amount);
    const gap = side === "before" ? box.left - signBox.right : signBox.left - box.right;
    expect(gap).toBeGreaterThanOrEqual(-1);
    expect(gap).toBeLessThan(12);
  } finally {
    setLocale("es-ES");
  }
});

it.each([
  { locale: "en-GB", unitLabel: "", label: "Price" },
  { locale: "es-ES", unitLabel: "", label: "Precio" },
  { locale: "en-GB", unitLabel: "kg", label: "Price per kg" },
  { locale: "es-ES", unitLabel: "kg", label: "Precio por kg" },
])(
  "labels the price $label for unit $unitLabel in $locale",
  async ({ locale, unitLabel, label }) => {
    setLocale(locale);
    try {
      const el = await mountForm({ unitLabel });
      expect(field(el, "unitPrice").label).toBe(label);
    } finally {
      setLocale("es-ES");
    }
  },
);

async function headingOf(el: VariantForm): Promise<HTMLElement> {
  const modal = el.shadowRoot!.querySelector("wt-modal")!;
  await modal.updateComplete;
  return modal.shadowRoot!.querySelector<HTMLElement>("h2")!;
}

it.each([
  { locale: "en-GB", editing: true, heading: "Edit variant of: Tortilla" },
  { locale: "en-GB", editing: false, heading: "Add variant to: Tortilla" },
  { locale: "es-ES", editing: true, heading: "Editar variante de: Tortilla" },
  { locale: "es-ES", editing: false, heading: "Añadir variante a: Tortilla" },
])(
  "heads the window $heading in $locale, naming its product",
  async ({ locale, editing, heading }) => {
    setLocale(locale);
    try {
      const el = await mountForm({
        value: editing ? halfPortion : null,
        productName: "Tortilla",
      });
      expect((await headingOf(el)).textContent).toBe(heading);
      await change(el, "name", "Half");
      const edit = t("content_languages.edit_translations");
      await page.getByRole("button", { name: edit }).click({ timeout: 2000 });
      const kind = t("content_gaps.kind_variant");
      expect(page.getByText(kind, { exact: true }).elements()).toHaveLength(1);
    } finally {
      setLocale("es-ES");
    }
  },
);

it("names the product exactly as typed, whatever characters it holds", async () => {
  setLocale("en-GB");
  try {
    const el = await mountForm({ productName: "Beer $& snack $1" });
    expect((await headingOf(el)).textContent).toBe("Add variant to: Beer $& snack $1");
  } finally {
    setLocale("es-ES");
  }
});

it.each(["", "   "])(
  "keeps the plain heading while the product's name is blank (%j)",
  async (productName) => {
    setLocale("en-GB");
    try {
      const adding = await mountForm({ productName });
      expect((await headingOf(adding)).textContent).toBe("Add variant");
      cleanupWidgets();
      const editing = await mountForm({ value: halfPortion, productName });
      expect((await headingOf(editing)).textContent).toBe("Edit variant");
    } finally {
      setLocale("es-ES");
    }
  },
);

it("wraps a long product name onto more lines rather than widening the window at phone width", async () => {
  await page.viewport(390, 844);
  try {
    const name = "Tortilla".repeat(12);
    const el = await mountForm({ productName: name });
    const heading = await headingOf(el);
    const dialog = el.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("dialog")!;
    expect(heading.textContent).toContain(name);
    expect(dialog.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth);
    const body = dialog.querySelector<HTMLElement>(".body")!;
    expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
    const fontSize = parseFloat(getComputedStyle(heading).fontSize);
    expect(heading.getBoundingClientRect().height).toBeGreaterThan(fontSize * 2);
  } finally {
    await page.viewport(1280, 800);
  }
});

it("refuses a blank name, explains it beside the field, and keeps the draft", async () => {
  const el = await mountForm({ value: halfPortion });
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  await change(el, "name", "   ");
  await change(el, "unitPrice", "7.25");
  await click(el, "variant-save");
  expect(submit).not.toHaveBeenCalled();
  expect(field(el, "name").invalid).toBe(true);
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  expect(await bottomOf(el)).toBe("");
  expect(el.shadowRoot!.querySelector("wt-form-error-summary")).toBeNull();
  // The window stays as the person left it, so they correct one field rather than retyping the rest.
  expect(field(el, "unitPrice").value).toBe("7.25");
  await change(el, "name", "Whole");
  await click(el, "variant-save");
  expect(submit).toHaveBeenCalledTimes(1);
});

it("opens a variant with no price of its own blank, and saves it back blank, never 0.00", async () => {
  const el = await mountForm({ value: { ...halfPortion, unitPrice: null } });
  expect(field(el, "unitPrice").value).toBe("");
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  await change(el, "name", "Whole");
  await click(el, "variant-save");
  expect(
    (submit.mock.calls[0]![0] as CustomEvent<{ value: ProductEditorVariant }>).detail.value
      .unitPrice,
  ).toBeNull();
});

it("refuses a price that is not a plain amount", async () => {
  const el = await mountForm({ value: halfPortion });
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  await change(el, "unitPrice", "6,5x");
  await click(el, "variant-save");
  expect(submit).not.toHaveBeenCalled();
  expect(field(el, "unitPrice").error).toBe(t("editor.price_invalid"));
  expect(await bottomOf(el)).toBe("");
});

it("emits the edited variant, keeping its id and folding blank optional text to nothing", async () => {
  const el = await mountForm({ value: halfPortion });
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  await change(el, "name", " Whole ");
  await change(el, "unitPrice", "12.00");
  await change(el, "available", false);
  await change(el, "kitchenName", "  ");
  await change(el, "customerName-es", "Full serving");
  await page
    .getByRole("button", { name: t("content_languages.edit_translations") })
    .click({ timeout: 2000 });
  const fields = el
    .shadowRoot!.querySelector("dashboard-form-translations")!
    .shadowRoot!.querySelector("dashboard-content-translation-window")!.shadowRoot!;
  expect(fields.querySelector("wt-textarea")).toBeNull();
  const second = fields.querySelectorAll("wt-input")[1]!;
  await userEvent.fill(second.shadowRoot!.querySelector("input")!, "   ");
  expect(second.inherited?.value).toBe("Full serving");
  await page.getByRole("button", { name: t("action.done"), exact: true }).click({ timeout: 2000 });
  await click(el, "variant-save");
  const event = submit.mock.calls[0]![0] as CustomEvent<{ value: ProductEditorVariant }>;
  expect(event.detail.value).toEqual({
    id: halfPortion.id,
    name: "Whole",
    customerName: { es: "Full serving" },
    kitchenName: null,
    image: "half.png",
    unitPrice: "12.00",
    available: false,
    active: true,
  });
  expect(event.bubbles).toBe(true);
  expect(event.composed).toBe(true);
});

it("emits a variant with no id and no optional text when it opened empty", async () => {
  const el = await mountForm();
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  await change(el, "name", "Regular");
  await change(el, "unitPrice", "3.00");
  await click(el, "variant-save");
  const value = (submit.mock.calls[0]![0] as CustomEvent<{ value: ProductEditorVariant }>).detail
    .value;
  expect(value).toEqual({
    name: "Regular",
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: "3.00",
    available: true,
    active: true,
  });
  expect("id" in value).toBe(false);
});

it("leaves the image out when there is no library to pick one from", async () => {
  const el = await mountForm({ api: undefined });
  expect(el.shadowRoot!.querySelector("dashboard-image-upload")).toBeNull();
  // The rest of the window still works, so a missing library costs the picture and nothing else.
  expect(el.shadowRoot!.querySelector('[name="name"]')).not.toBeNull();
});

it("takes the image the picker reports", async () => {
  const el = await mountForm();
  el.shadowRoot!.querySelector("dashboard-image-upload")!.dispatchEvent(
    new CustomEvent("image-changed", {
      detail: { image: "whole.png" },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  await change(el, "name", "Whole");
  await change(el, "unitPrice", "9.00");
  await click(el, "variant-save");
  expect(
    (submit.mock.calls[0]![0] as CustomEvent<{ value: ProductEditorVariant }>).detail.value.image,
  ).toBe("whole.png");
});

it("keeps the image picker's open state to itself", async () => {
  const el = await mountForm();
  const seen = vi.fn();
  el.addEventListener("image-picker-state", seen);
  el.shadowRoot!.querySelector("dashboard-image-upload")!.dispatchEvent(
    new CustomEvent("image-picker-state", {
      detail: { open: true },
      bubbles: true,
      composed: true,
    }),
  );
  // The picker belongs to this window, not to the product editor behind it, which suspends itself
  // on its OWN image picker.
  expect(seen).not.toHaveBeenCalled();
});

it("cancels from the button and from the modal's own dismissal", async () => {
  const el = await mountForm({ value: halfPortion });
  const cancel = vi.fn();
  const submit = vi.fn();
  el.addEventListener("wt-cancel", cancel);
  el.addEventListener("wt-submit", submit);
  await click(el, "variant-cancel");
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(cancel.mock.calls[0]![0].detail).toEqual({});
  el.shadowRoot!.querySelector("wt-modal")!.dispatchEvent(new CustomEvent("wt-close"));
  await el.updateComplete;
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(submit).not.toHaveBeenCalled();
});

it("does not report a cancel when it is closed by the form that opened it", async () => {
  const el = await mountForm({ value: halfPortion });
  const cancel = vi.fn();
  el.addEventListener("wt-cancel", cancel);

  el.open = false;
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  await closeReportsDelivered();

  expect(cancel).not.toHaveBeenCalled();
});

it("does nothing while the save it already started is in flight", async () => {
  const el = await mountForm({ value: halfPortion });
  // Changed first, so it is the save in flight, not an unchanged form, that holds Save.
  await change(el, "kitchenName", "HALF");
  el.busy = true;
  await el.updateComplete;
  const submit = vi.fn();
  const cancel = vi.fn();
  el.addEventListener("wt-submit", submit);
  el.addEventListener("wt-cancel", cancel);
  await click(el, "variant-save");
  await click(el, "variant-cancel");
  expect(submit).not.toHaveBeenCalled();
  expect(cancel).not.toHaveBeenCalled();
  expect(field(el, "name").value).toBe("Half");
});

it("reseeds its fields when it is reopened for a different variant", async () => {
  const el = await mountForm({ value: halfPortion });
  await change(el, "name", "Partly edited");
  el.open = false;
  await el.updateComplete;
  el.value = null;
  el.open = true;
  await el.updateComplete;
  expect(field(el, "name").value).toBe("");
  expect(field(el, "customerName-es").value).toBe("");
  expect(field(el, "available").checked).toBe(true);
});

it("puts focus in the first field a refused submit reported", async () => {
  const el = await mountForm({ value: null });
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  await change(el, "unitPrice", "3.00");
  await click(el, "variant-save");
  expect(submit).not.toHaveBeenCalled();
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  // Leaving focus on Save gives a keyboard user nothing to act on: the message is beside a field
  // they would have to go looking for.
  await expect.poll(() => el.shadowRoot!.activeElement?.getAttribute("name")).toBe("name");
});

/** Focuses the name field, where a keyboard user lands first. */
async function focusName(el: VariantForm) {
  await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  const input = el
    .shadowRoot!.querySelector('wt-input[name="name"]')!
    .shadowRoot!.querySelector("input")!;
  input.focus();
  expect((input.getRootNode() as ShadowRoot).activeElement).toBe(input);
}

it("saves on Enter and cancels on Escape from a focused field", async () => {
  const el = await mountForm({ value: halfPortion });
  await change(el, "kitchenName", "HALF");
  await focusName(el);
  const submit = vi.fn();
  const cancel = vi.fn();
  el.addEventListener("wt-submit", submit);
  el.addEventListener("wt-cancel", cancel);
  await userEvent.keyboard("{Enter}");
  expect(submit).toHaveBeenCalledTimes(1);
  await userEvent.keyboard("{Escape}");
  await closeReportsDelivered();
  expect(cancel).toHaveBeenCalledTimes(1);
});

it("holds Escape while the save it started is in flight", async () => {
  const press = async (busy: boolean) => {
    const el = await mountForm({ value: halfPortion, busy });
    const modal = el.shadowRoot!.querySelector("wt-modal")!;
    await modal.updateComplete;
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    modal.dispatchEvent(escape);
    return escape.defaultPrevented;
  };
  // Taking the key is what stops the native dialog closing itself out from under a save in flight.
  expect(await press(true)).toBe(true);
  // The control in the other direction: with nothing in flight the key is left alone, so the dialog
  // closes and the window reports a cancel the ordinary way.
  expect(await press(false)).toBe(false);
});

it("opens a new variant with a blank price whose hint is the base price, and saves it blank", async () => {
  const el = await mountForm({ basePrice: "9.00" });
  expect(field(el, "unitPrice").value).toBe("");
  expect(field(el, "unitPrice").inherited?.value).toBe("9.00");
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  await change(el, "name", "Glass");
  await click(el, "variant-save");
  const value = (submit.mock.calls[0]![0] as CustomEvent<{ value: ProductEditorVariant }>).detail
    .value;
  expect(value.unitPrice).toBeNull();
  expect(value.active).toBe(true);
});

it("keeps an Inactive variant Inactive when it is edited", async () => {
  const el = await mountForm({ value: { ...halfPortion, active: false } });
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  await change(el, "name", "Half portion");
  await click(el, "variant-save");
  expect(
    (submit.mock.calls[0]![0] as CustomEvent<{ value: ProductEditorVariant }>).detail.value.active,
  ).toBe(false);
});

it("hints the main product's photo while the variant has none of its own", async () => {
  const el = await mountForm({
    value: { ...halfPortion, image: null },
    inheritedImage: "whole.png",
  });
  expect(el.shadowRoot!.querySelector("dashboard-image-upload")!.inheritedImage).toBe("whole.png");
});

it("shows no price hint while the product has no base price yet", async () => {
  const el = await mountForm({ basePrice: "" });
  expect(field(el, "unitPrice").inherited).toBeUndefined();
});

it("says nothing about errors before the first submission, and Save works", async () => {
  const el = await mountForm({ value: halfPortion });
  await change(el, "name", "");
  await change(el, "unitPrice", "6,5x");

  expect(field(el, "name").error).toBe("");
  expect(field(el, "unitPrice").error).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("on an invalid submission focuses the first invalid field and disables Save", async () => {
  const el = await mountForm({ value: halfPortion });
  await change(el, "unitPrice", "6,5x");
  await click(el, "variant-save");

  expect(field(el, "name").error).toBe("");
  expect(field(el, "unitPrice").error).toBe(t("editor.price_invalid"));
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);
  await expect.poll(() => el.shadowRoot!.activeElement?.getAttribute("name")).toBe("unitPrice");
});

it("re-checks every change after a failed submission, and Save works again once all are fixed", async () => {
  const el = await mountForm({ value: halfPortion });
  await change(el, "name", " ");
  await change(el, "unitPrice", "6,5x");
  await click(el, "variant-save");

  await change(el, "name", "Whole");
  expect(field(el, "name").error).toBe("");
  expect(field(el, "unitPrice").error).toBe(t("editor.price_invalid"));
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);

  await change(el, "name", "");
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);

  await change(el, "name", "Whole");
  await change(el, "unitPrice", "");
  expect(field(el, "unitPrice").error).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("starts again when reopened: no messages and Save quiet", async () => {
  const el = await mountForm({ value: null });
  await change(el, "unitPrice", "3.00");
  await click(el, "variant-save");
  expect(field(el, "name").error).toBe(EMPTY_REQUIRED);
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;

  expect(field(el, "name").error).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).getAttribute("variant")).toBe("secondary");
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);
  // One edit frees Save: the failed press before the reopen is forgotten, or the blank name would
  // hold it.
  await change(el, "unitPrice", "3.00");
  expect(saveOf(el).getAttribute("variant")).toBe("primary");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("stages an unchanged variant name for its parent on Save", async () => {
  const edit = {
    kind: "variant",
    id: halfPortion.id,
    language: "en",
    field: "name",
    text: "Half portion",
    expected: "original",
  };
  const el = await mountForm({
    value: halfPortion,
    api: {
      ...stubApi(),
      getContentTranslationTargets: vi.fn().mockResolvedValue({
        config: { defaultLanguage: "es", languages: ["es", "en"] },
        rows: [{ name: halfPortion.name, cells: [{ ...edit, eligible: true, was: "Small" }] }],
      }),
    },
  });
  const submit = vi.fn();
  el.addEventListener("wt-submit", submit);
  await expect.element(page.getByText(t("translations.out_of_date"))).toBeVisible();
  await page
    .getByRole("button", { name: new RegExp(t("translations.keep_as_is")) })
    .click({ timeout: 2000 });
  expect(el.shadowRoot!.textContent).toContain(t("translations.not_saved"));
  const editButton = el.shadowRoot!.querySelector(".translation-action wt-button")!;
  expect(editButton.shadowRoot!.activeElement).toBe(
    page.getByRole("button", { name: t("content_languages.edit_translations") }).element(),
  );
  await click(el, "variant-save");
  expect(submit.mock.calls[0]![0].detail.value.reviewedNames).toEqual({ edits: [edit] });
});

it.each([undefined, "Starters"])("translates a variant in %s", async (category) => {
  const suggestDraftNames = vi.fn().mockResolvedValue({ names: { en: "Small plate" } });
  const el = await mountForm({
    category,
    productName: "Soup",
    api: {
      ...stubApi(),
      getContentSuggestions: vi.fn().mockResolvedValue({ service: "on" }),
      suggestDraftNames,
    },
  });
  await change(el, "name", "Small");
  await change(el, "customerName-es", "Small bowl");
  await page.getByRole("button", { name: t("content_languages.edit_translations") }).click();
  await page
    .getByRole("button", { name: t("suggestions.translate"), exact: true })
    .click({ timeout: 2000 });
  await expect.element(page.getByText("· Soup", { exact: false })).toBeVisible();
  expect(suggestDraftNames).toHaveBeenCalledWith(
    {
      kind: "variant",
      parent: "Soup",
      category: category ?? null,
      staffName: "Small",
      names: { es: "Small bowl", en: "" },
    },
    expect.any(AbortSignal),
  );
  await page.getByRole("button", { name: t("action.done"), exact: true }).click();
  expect(el.shadowRoot!.textContent).toContain("Small plate");
});

it("leaves manual translation available before naming the parent product", async () => {
  const el = await mountForm({
    productName: "",
    api: {
      ...stubApi(),
      getContentSuggestions: vi.fn().mockResolvedValue({ service: "on" }),
      suggestDraftNames: vi.fn(),
    },
  });
  await change(el, "name", "Small");
  await page.getByRole("button", { name: t("content_languages.edit_translations") }).click();
  await expect
    .element(page.getByRole("button", { name: t("action.done"), exact: true }))
    .toBeVisible();
  expect(
    page.getByRole("button", { name: t("suggestions.translate"), exact: true }).query(),
  ).toBeNull();
});

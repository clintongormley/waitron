import { EMPTY_REQUIRED } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanupWidgets,
  closeReportsDelivered,
  chooseMenuColour,
  dialogMessageOf,
  expectMessageAboveButtons,
  mountWidget,
} from "./test-helpers.js";
import type { SectionDetails } from "@waitron/shared";
import "./section-details-form.js";
import "./option-label-form.js";
afterEach(cleanupWidgets);
it("marks the required internal name and refuses a blank submission", async () => {
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-section-details-form"]>(
    "dashboard-section-details-form",
    { open: true },
  );
  const save = vi.fn();
  el.addEventListener("wt-submit", save);
  const field = el.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-input"]>(
    'wt-input[name="internalName"]',
  );
  expect(field?.required).toBe(true);
  el.shadowRoot!.querySelector('[name="names-en"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Drinks" }, bubbles: true, composed: true }),
  );
  await (el as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  await (el as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(field!.error).not.toBe("");
  expect(save).not.toHaveBeenCalled();
});
it("puts a Spanish translation refusal under the Spanish text and other refusals in the footer, above the buttons", async () => {
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-section-details-form"]>(
    "dashboard-section-details-form",
    {
      open: true,
      languages: { defaultLanguage: "en", languages: ["en", "es"] },
      refusal: {
        code: "menu_section.translation_required",
        params: { field: "names", language: "es" },
      },
    },
  );
  expect(el.shadowRoot!.querySelector("dl.names .error")?.textContent).toBe(
    codeMessage("menu_section.translation_required"),
  );
  el.refusal = { code: "management.request_invalid" };
  await el.updateComplete;
  await expectMessageAboveButtons(
    el.shadowRoot!.querySelector("wt-modal")!,
    el.shadowRoot!.querySelector('[data-test="save"]')!,
    codeMessage("management.request_invalid"),
  );
});
it("preserves the draft across refusals and submits all details on Enter", async () => {
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-section-details-form"]>(
    "dashboard-section-details-form",
    {
      open: true,
      heading: "Edit Starters",
      languages: { defaultLanguage: "en", languages: ["en", "es"] },
      value: {
        id: "s",
        internalName: "Starters",
        names: { en: "To begin", es: "Start here" },
        image: "photo",
        color: "orange",
        members: [],
      },
    },
  );
  const submitted = vi.fn();
  el.addEventListener("wt-submit", submitted);
  const internal =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="internalName"]')!;
  internal.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: " First courses " },
      bubbles: true,
      composed: true,
    }),
  );
  el.fieldErrors = { image: "Choose another image." };
  await el.updateComplete;
  expect(internal.value).toBe(" First courses ");
  await internal.updateComplete;
  internal
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
  await vi.waitFor(() => expect(submitted).toHaveBeenCalledOnce());
  expect((submitted.mock.calls[0]![0] as CustomEvent).detail).toEqual({
    internalName: "First courses",
    names: { en: "To begin", es: "Start here" },
    image: "photo",
    color: "orange",
  });
});

const sectionValue: SectionDetails = {
  id: "drinks",
  internalName: "Drinks",
  names: { en: "Something to drink", es: "Drinks menu" },
  image: null,
  color: "blue",
  members: [],
};
async function detailsForm(
  props: Partial<HTMLElementTagNameMap["dashboard-section-details-form"]> = {},
) {
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-section-details-form"]>(
    "dashboard-section-details-form",
    {
      open: true,
      heading: "Edit Drinks",
      value: sectionValue,
      languages: { defaultLanguage: "en", languages: ["en", "es"] },
      ...props,
    },
  );
  el.addEventListener("wt-cancel", () => {
    el.open = false;
  });
  return el;
}
const field = (el: HTMLElementTagNameMap["dashboard-section-details-form"], name: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[name="${name}"]`)!;
const saveButton = (el: HTMLElementTagNameMap["dashboard-section-details-form"]) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!;
const modalOf = (el: HTMLElementTagNameMap["dashboard-section-details-form"]) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>("wt-modal")!;
const uploadOf = (el: HTMLElementTagNameMap["dashboard-section-details-form"]) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["dashboard-image-upload"]>(
    "dashboard-image-upload",
  )!;
const bottomOf = (el: HTMLElementTagNameMap["dashboard-section-details-form"]) =>
  dialogMessageOf(modalOf(el));
function changeField(
  el: HTMLElementTagNameMap["dashboard-section-details-form"],
  name: string,
  value: string,
) {
  field(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}
const emit = (target: Element, name: string, detail: unknown) =>
  target.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));

it("wraps a refusal that applies to the whole customer name fieldset", async () => {
  const el = await detailsForm();
  el.fieldErrors = { names: "Check the customer names." };
  await el.updateComplete;
  const message = el.shadowRoot!.querySelector(".names")!.lastElementChild!;
  expect(message.textContent?.trim()).toBe("Check the customer names.");
  expect(getComputedStyle(message).overflowWrap).toBe("anywhere");
});

it("focuses Choose image when a refusal names the image", async () => {
  const el = await detailsForm();
  el.fieldErrors = { image: codeMessage("menu_section.invalid") };
  await el.updateComplete;
  const upload = uploadOf(el);
  await upload.updateComplete;
  await vi.waitFor(() =>
    expect(upload.shadowRoot!.activeElement).toBe(
      upload.shadowRoot!.querySelector('[data-test="choose-image"]'),
    ),
  );
  const button = upload.shadowRoot!.querySelector('[data-test="choose-image"]')!;
  await expect
    .element(page.elementLocator(button.shadowRoot!.querySelector("button")!))
    .toHaveAccessibleDescription(codeMessage("menu_section.invalid"));
  expect(
    upload.shadowRoot!.querySelector('[data-test="choose-image"]')!.getAttribute("aria-invalid"),
  ).toBe("true");
});
it("rechecks invalid name submissions, focuses the field, keeps values and resets on reopening", async () => {
  const el = await detailsForm();
  changeField(el, "internalName", " ");
  await el.updateComplete;
  expect(field(el, "internalName").error).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(saveButton(el).disabled).toBe(false);
  saveButton(el).click();
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(field(el, "internalName").shadowRoot!.activeElement).toBe(
      field(el, "internalName").shadowRoot!.querySelector("input"),
    ),
  );
  expect(saveButton(el).disabled).toBe(true);
  expect(field(el, "names-en").value).toBe("Something to drink");
  changeField(el, "internalName", "Drinks");
  await el.updateComplete;
  expect(await bottomOf(el)).toBe("");
  expect(saveButton(el).disabled).toBe(true);
  changeField(el, "internalName", " ");
  await el.updateComplete;
  expect(field(el, "internalName").error).toBe(EMPTY_REQUIRED);
  expect(await bottomOf(el)).toBe("");
  expect(saveButton(el).disabled).toBe(true);
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  expect(field(el, "internalName").error).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(saveButton(el).disabled).toBe(true);
  expect(field(el, "internalName").value).toBe("Drinks");
});
it("focuses a refused field, keeps Save retryable and clears only that field on change", async () => {
  const el = await detailsForm();
  changeField(el, "names-en", "Cold drinks");
  el.fieldErrors = { internalName: codeMessage("menu_section.invalid") };
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(field(el, "internalName").shadowRoot!.activeElement).toBe(
      field(el, "internalName").shadowRoot!.querySelector("input"),
    ),
  );
  expect(saveButton(el).disabled).toBe(false);
  changeField(el, "names-en", "Drinks");
  await el.updateComplete;
  expect(field(el, "internalName").error).toBe(codeMessage("menu_section.invalid"));
  changeField(el, "internalName", "Drinks bar");
  await el.updateComplete;
  expect(field(el, "internalName").error).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(saveButton(el).disabled).toBe(false);
});
it("keeps a non-field refusal retryable until the next submission", async () => {
  const el = await detailsForm();
  changeField(el, "names-en", "Cold drinks");
  el.refusal = { code: "server.internal" };
  await el.updateComplete;
  expect(await bottomOf(el)).toBe(codeMessage("server.internal"));
  expect(saveButton(el).disabled).toBe(false);
  changeField(el, "internalName", "Drinks bar");
  await el.updateComplete;
  expect(await bottomOf(el)).toBe(codeMessage("server.internal"));
  changeField(el, "internalName", "");
  await el.updateComplete;
  saveButton(el).click();
  await el.updateComplete;
  expect(await bottomOf(el)).toBe("");
});
it("clears translation refusals on retry without discarding other language values", async () => {
  const el = await detailsForm();
  el.refusal = {
    code: "menu_section.translation_required",
    params: { field: "names", language: "es" },
  };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("dl.names .error")?.textContent).toBe(
    codeMessage("menu_section.translation_required"),
  );
  expect(field(el, "names-en").invalid).toBe(false);
  expect(field(el, "names-en").value).toBe("Something to drink");
  expect(await bottomOf(el)).toBe("");
  changeField(el, "internalName", "Drinks bar");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("dl.names .error")?.textContent).toBe(
    codeMessage("menu_section.translation_required"),
  );
  saveButton(el).click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("dl.names .error")).toBeNull();
  expect(await bottomOf(el)).toBe("");
});
it("prevents duplicate save and dismissal while a save is in flight", async () => {
  const el = await detailsForm();
  const submitted = vi.fn(() => {
    el.busy = true;
  });
  el.addEventListener("wt-submit", submitted);
  const idle = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  modalOf(el).dispatchEvent(idle);
  expect(idle.defaultPrevented).toBe(false);
  changeField(el, "internalName", "Drinks bar");
  await el.updateComplete;
  saveButton(el).click();
  await el.updateComplete;
  expect(field(el, "internalName").disabled).toBe(true);
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      ".translation-action wt-button",
    )!.disabled,
  ).toBe(true);
  emit(modalOf(el), "wt-close", {});
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="cancel"]')!.click();
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  modalOf(el).dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(true);
  await el.updateComplete;
  expect(el.open).toBe(true);
  const cancelled = vi.fn();
  el.addEventListener("wt-cancel", cancelled);
  const modal = modalOf(el);
  await modal.updateComplete;
  modal.shadowRoot!.querySelector<HTMLElement>(".body")!.focus();
  const dialog = modal.shadowRoot!.querySelector("dialog")!;
  await userEvent.keyboard("{Escape}");
  await closeReportsDelivered();
  expect(dialog.open).toBe(true);
  await userEvent.keyboard("{Escape}");
  await closeReportsDelivered();
  expect(dialog.open).toBe(true);
  expect(cancelled).not.toHaveBeenCalled();
  saveButton(el).click();
  expect(submitted).toHaveBeenCalledOnce();
  el.busy = false;
  await el.updateComplete;
  emit(modalOf(el), "wt-close", {});
  await el.updateComplete;
  expect(el.open).toBe(false);
});
it("keeps the editor open while its image picker is open and accepts its selected image", async () => {
  const el = await detailsForm();
  const upload = uploadOf(el);
  emit(upload, "image-picker-state", { open: true });
  await el.updateComplete;
  emit(modalOf(el), "wt-close", {});
  await el.updateComplete;
  expect(el.open).toBe(true);
  expect(saveButton(el).disabled).toBe(true);
  emit(upload, "image-changed", { image: "img-1" });
  emit(upload, "image-picker-state", { open: false });
  await el.updateComplete;
  expect(upload.image).toBe("img-1");
  const submitted = vi.fn();
  el.addEventListener("wt-submit", submitted);
  saveButton(el).click();
  expect((submitted.mock.calls[0]![0] as CustomEvent).detail.image).toBe("img-1");
});
it("saves a removed image as none", async () => {
  const el = await detailsForm({ value: { ...sectionValue, image: "img-beer" } });
  const upload = uploadOf(el);
  expect(upload.image).toBe("img-beer");
  await upload.updateComplete;
  upload.shadowRoot!.querySelector<HTMLElement>('[data-test="remove-image"]')!.click();
  await el.updateComplete;
  const submitted = vi.fn();
  el.addEventListener("wt-submit", submitted);
  saveButton(el).click();
  expect((submitted.mock.calls[0]![0] as CustomEvent).detail.image).toBeNull();
});
it("saves a named palette colour selected in the chooser", async () => {
  const el = await detailsForm();
  chooseMenuColour(el, "teal");
  await el.updateComplete;
  const submitted = vi.fn();
  el.addEventListener("wt-submit", submitted);
  saveButton(el).click();
  expect((submitted.mock.calls[0]![0] as CustomEvent).detail.color).toBe("teal");
});

it("names who uses a colour in the section and menu picker", async () => {
  const el = await detailsForm({ colourUsers: [{ name: "Drinks", colour: "red" }] });
  const field = el.shadowRoot!.querySelector("wt-colour-chooser")!;
  field.show();
  const red = field.shadowRoot!.querySelector('[role="radio"][data-value="red"]')!;
  expect(red.getAttribute("aria-label")).toBe("Red, used by Drinks");
});
it("offers No colour first and clears an existing section's colour", async () => {
  const el = await detailsForm();
  const chooser = el.shadowRoot!.querySelector("wt-colour-chooser")!;
  expect(chooser.choices[0]).toMatchObject({ value: "", label: t("editor.color_none") });
  chooseMenuColour(el, "");
  await el.updateComplete;
  const submitted = vi.fn();
  el.addEventListener("wt-submit", submitted);
  saveButton(el).click();
  expect((submitted.mock.calls[0]![0] as CustomEvent).detail.color).toBeNull();
});

it.each([
  ["en-GB", "Customer-facing names", "Customer-facing name", "English", "Spanish"],
  ["es-ES", "Nombres para el cliente", "Nombre para el cliente", "Inglés", "Español"],
])(
  "heads the names with the option window's group label, worded alike (%s)",
  async (locale, headingText, fieldLabel, english, spanish) => {
    setLocale(locale);
    try {
      const el = await detailsForm();
      const heading = el.shadowRoot!.querySelector<HTMLElement>(
        '[data-test="customer-names-heading"]',
      )!;
      expect(heading.textContent!.trim()).toBe(headingText);
      expect(field(el, "names-en").label).toBe(`${fieldLabel} · ${english}`);
      expect(field(el, "names-es")).toBeNull();
      expect(el.shadowRoot!.querySelector("dl.names dt")?.textContent?.trim()).toBe(spanish);

      const { el: optionWindow } = await mountWidget<
        HTMLElementTagNameMap["dashboard-option-label-form"]
      >("dashboard-option-label-form", {
        open: false,
        value: null,
        languages: { defaultLanguage: "en", languages: ["en", "es"] },
      });
      const optionHeading = optionWindow.shadowRoot!.querySelector<HTMLElement>(
        '[data-test="customer-names-heading"]',
      )!;
      expect(optionHeading.textContent!.trim()).toBe(headingText);
      const style = getComputedStyle(heading);
      const optionStyle = getComputedStyle(optionHeading);
      expect(style.textTransform).toBe("uppercase");
      for (const property of ["textTransform", "fontWeight", "fontSize", "color"] as const)
        expect(style[property], property).toBe(optionStyle[property]);
    } finally {
      setLocale("es-ES");
    }
  },
);
it("keeps the main name hint while the translation stays missing", async () => {
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-section-details-form"]>(
    "dashboard-section-details-form",
    {
      open: true,
      languages: { defaultLanguage: "en", languages: ["en", "es"] },
      value: {
        id: "s",
        internalName: "Starters",
        names: {},
        image: null,
        color: null,
        members: [],
      },
    },
  );
  const input = (name: string) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[name="${name}"]`)!;
  const type = async (name: string, value: string) => {
    input(name).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
  };
  const inherited = () => [
    input("names-en").inherited?.value,
    el.shadowRoot!.querySelector("dl.names .translation-missing")?.textContent?.trim(),
  ];
  expect(inherited()).toEqual(["Starters", t("translations.filter_missing")]);
  expect(input("names-es")).toBeNull();
  expect(input("internalName").placeholder).toBe(t("sections.internal_name_help"));
  expect(input("internalName").inherited).toBeUndefined();
  await type("names-en", "To begin");
  expect(inherited()).toEqual(["Starters", t("translations.filter_missing")]);
  await type("internalName", "First courses");
  expect(inherited()).toEqual(["First courses", t("translations.filter_missing")]);
  await type("names-en", " ");
  expect(inherited()).toEqual(["First courses", t("translations.filter_missing")]);
});

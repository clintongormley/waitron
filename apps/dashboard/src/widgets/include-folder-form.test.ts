import { editSecondName } from "./form-translations.test-fixture.js";
import { chooseMenuColour } from "./test-helpers.js";
import { t } from "../i18n/t.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  closeReportsDelivered,
  dialogMessageOf,
  expectMessageAboveButtons,
  mountWidget,
} from "./test-helpers.js";
import type { IncludeFolder, IncludeFolderInput, Presentation } from "@waitron/shared";
import { folderPresentation } from "@waitron/menu/src/include-folder-presentation.js";
import { resolveMenuText } from "@waitron/shared";
import "./include-folder-form.js";
afterEach(cleanupWidgets);

type Form = HTMLElementTagNameMap["dashboard-include-folder-form"];
const own: Presentation = {
  names: { en: "Drinks", es: "ES drinks" },
  image: "own-photo",
  color: "teal",
};
const stored: IncludeFolder = {
  showAsFolder: true,
  overrides: { names: { en: "Bar" }, image: "folder-photo" },
};

it("names who uses a colour in the folder picker", async () => {
  const el = await includeForm({ colourUsers: [{ name: "Drinks", colour: "red" }] });
  const field = colourChooser(el)!;
  field.show();
  const red = field.shadowRoot!.querySelector('[role="radio"][data-value="red"]')!;
  expect(red.getAttribute("aria-label")).toBe("Red, used by Drinks");
});

async function includeForm(props: Partial<Form> = {}) {
  const { el } = await mountWidget<Form>("dashboard-include-folder-form", {
    open: true,
    menuName: "Drinks list",
    own,
    value: stored,
    languages: { defaultLanguage: "en", languages: ["en", "es"] },
    ...props,
  });
  return el;
}
const field = (el: Form, name: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`wt-input[name="${name}"]`);
const switchOf = (el: Form) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
    'wt-switch[name="show-as-folder"]',
  )!;
const colourChooser = (el: Form) =>
  el.shadowRoot!.querySelector('wt-colour-chooser[name="include-color"]') as
    HTMLElementTagNameMap["wt-colour-chooser"] | null;
const uploadOf = (el: Form) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["dashboard-image-upload"]>(
    "dashboard-image-upload",
  );
const bottomOf = (el: Form) => dialogMessageOf(el.shadowRoot!.querySelector("wt-modal")!);
const emit = (target: Element, name: string, detail: unknown) =>
  target.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
async function type(el: Form, name: string, value: string) {
  if (name === "names-es") return editSecondName(el, value);
  emit(field(el, name)!, "wt-change", { value });
  await el.updateComplete;
}
async function toggle(el: Form, checked: boolean) {
  emit(switchOf(el), "wt-change", { checked });
  await el.updateComplete;
}
function submitted(el: Form) {
  const listener = vi.fn();
  el.addEventListener("wt-submit", listener);
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  expect(listener).toHaveBeenCalledOnce();
  return (listener.mock.calls[0]![0] as CustomEvent).detail as unknown;
}

it.each([
  ["follow", {}],
  ["", { color: null }],
  ["blue", { color: "blue" }],
])(
  "saves the chosen folder colour state (%s), even when it matches the menu",
  async (choice, overrides) => {
    const el = await includeForm({
      own: { ...own, color: "blue" },
      value: { showAsFolder: true, overrides: { color: "teal" } },
    });
    const chooser = colourChooser(el);
    expect(chooser).not.toBeNull();
    expect(chooser!.choices[0]).toMatchObject({
      value: "follow",
      inherited: true,
      selectedLabel: "Blue · inherited",
      fill: "var(--wt-color-palette-blue)",
    });
    chooser!.show();
    expect(
      [...chooser!.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
        .slice(0, 2)
        .map((row) => row.dataset.value),
    ).toEqual(["follow", ""]);
    chooser!.shadowRoot!.querySelector<HTMLButtonElement>(`[data-value="${choice}"]`)!.click();
    await el.updateComplete;
    expect(submitted(el)).toEqual({ showAsFolder: true, overrides });
  },
);

it("puts a menu name holding a replacement pattern into its heading as written", async () => {
  const el = await includeForm({ menuName: "Menu $&" });
  expect(el.shadowRoot!.querySelector("wt-modal")!.heading).toBe(
    t("menus.include_edit_heading").split("{name}").join("Menu $&"),
  );
});

it("opens a standard-width modal at the medium height", async () => {
  const modal = (await includeForm()).shadowRoot!.querySelector("wt-modal")!;
  expect(modal.getAttribute("size")).toBe("standard");
  expect(modal.getAttribute("height")).toBe("medium");
});

it("opens with the switch on and every field filled with the folder's current values", async () => {
  const el = await includeForm();
  expect(el.shadowRoot!.querySelector("wt-modal")!.heading).toBe(
    t("menus.include_edit_heading").replace("{name}", "Drinks list"),
  );
  expect(switchOf(el).checked).toBe(true);
  expect(switchOf(el).label).toBe(t("menus.include_show_as_folder"));
  expect(switchOf(el).description).toBe(t("menus.include_direct_hint"));
  expect(field(el, "names-en")!.value).toBe("Bar");
  expect(field(el, "names-es")).toBeNull();
  expect(el.shadowRoot!.querySelector("dashboard-inherited-mark")?.textContent?.trim()).toBe(
    "ES drinks",
  );
  expect(colourChooser(el)!.value).toBe("follow");
  expect(uploadOf(el)!.image).toBe("folder-photo");
});
it("opens with the switch off for an include shown directly, and follows the included menu while it has no setting", async () => {
  const off = await includeForm({ value: { showAsFolder: false, overrides: {} } });
  expect(switchOf(off).checked).toBe(false);
  expect(field(off, "names-en")).toBeNull();
  cleanupWidgets();
  const following = await includeForm({ value: null });
  expect(switchOf(following).checked).toBe(true);
  expect(field(following, "names-en")!.inherited?.value).toBe("Drinks");
  expect(uploadOf(following)!.image).toBe("own-photo");
});
it("switching off hides the names, colour and photo, and switching on shows the values again", async () => {
  const el = await includeForm();
  await type(el, "names-es", "Barra");
  await toggle(el, false);
  expect(field(el, "names-en")).toBeNull();
  expect(field(el, "names-es")).toBeNull();
  expect(colourChooser(el)).toBeNull();
  expect(uploadOf(el)).toBeNull();
  await toggle(el, true);
  expect(field(el, "names-en")!.value).toBe("Bar");
  expect(el.shadowRoot!.querySelector("dl.names")!.textContent).toContain("Barra");
  expect(colourChooser(el)!.value).toBe("follow");
  expect(uploadOf(el)!.image).toBe("folder-photo");
});
it("submits only the switch when it is off", async () => {
  const el = await includeForm();
  await type(el, "names-es", "Barra");
  await toggle(el, false);
  expect(submitted(el)).toEqual({ showAsFolder: false });
});
it("submits a different folder value and drops it when set back to the menu value", async () => {
  const el = await includeForm({
    value: { showAsFolder: true, overrides: { names: { en: "Bar" } } },
  });
  await type(el, "names-es", "Barra");
  expect(submitted(el)).toEqual({
    showAsFolder: true,
    overrides: { names: { en: "Bar", es: "Barra" } },
  });
  await type(el, "names-en", "Drinks");
  expect(submitted(el)).toEqual({ showAsFolder: true, overrides: { names: { es: "Barra" } } });
  emit(uploadOf(el)!, "image-changed", { image: null });
  chooseMenuColour(el, "blue");
  await el.updateComplete;
  expect(submitted(el)).toEqual({
    showAsFolder: true,
    overrides: { names: { es: "Barra" }, image: null, color: "blue" },
  });
});
it("releases a matching fixed photo when Save is pressed", async () => {
  const el = await includeForm({
    value: {
      showAsFolder: true,
      overrides: { names: { en: "Bar" }, image: "own-photo", color: "teal" },
    },
  });
  await type(el, "names-es", "Barra");
  await expect
    .element(page.getByRole("button", { name: t("action.save"), exact: true }))
    .toBeEnabled();
  const submittedBeforeSave = vi.fn();
  el.addEventListener("wt-submit", submittedBeforeSave, { once: true });
  const reset = page.getByRole("button", { name: "Use included menu photo", exact: true });
  await expect.element(reset, { timeout: 600 }).toBeEnabled();
  (reset.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(reset).not.toBeInTheDocument();
  const save = el.shadowRoot!.querySelector('[data-test="save"]')!;
  await expect.poll(() => el.shadowRoot!.activeElement, { timeout: 600 }).toBe(save);
  expect(save.shadowRoot!.activeElement).toBe(save.shadowRoot!.querySelector("button"));
  expect(submittedBeforeSave).not.toHaveBeenCalled();
  expect(submitted(el)).toEqual({
    showAsFolder: true,
    overrides: { names: { en: "Bar", es: "Barra" }, color: "teal" },
  });
});

it("switches fixed no colour to following even when the included menu has no colour", async () => {
  const el = await includeForm({
    own: { ...own, color: null },
    value: { showAsFolder: true, overrides: { color: null } },
  });
  const chooser = colourChooser(el)!;
  expect(chooser.value).toBe("");
  chooseMenuColour(el, "follow");
  await el.updateComplete;
  expect(chooser.value).toBe("follow");
  expect(submitted(el)).toEqual({ showAsFolder: true, overrides: {} });
});

it("returns to a clean draft when the only edit was an unsaved photo override", async () => {
  const el = await includeForm({ value: null });
  const reset = page.getByRole("button", { name: "Use included menu photo", exact: true });
  await expect.element(reset).not.toBeInTheDocument();
  emit(uploadOf(el)!, "image-changed", { image: null });
  await expect.element(reset, { timeout: 600 }).toBeEnabled();
  await reset.click();
  expect(uploadOf(el)!.image).toBe("own-photo");
  await expect
    .element(page.getByRole("button", { name: t("action.save"), exact: true }))
    .toBeDisabled();
  const cancel = el.shadowRoot!.querySelector('[data-test="cancel"]')!;
  await expect.poll(() => el.shadowRoot!.activeElement, { timeout: 600 }).toBe(cancel);
  expect(cancel.shadowRoot!.activeElement).toBe(cancel.shadowRoot!.querySelector("button"));
});

it("submits the matching fixed name from the folder it opened with", async () => {
  const el = await includeForm({
    value: { showAsFolder: true, overrides: { names: { en: "Drinks" } } },
  });
  el.value = null;
  await type(el, "names-es", "Barra");
  expect(submitted(el)).toEqual({
    showAsFolder: true,
    overrides: { names: { en: "Drinks", es: "Barra" } },
  });
});
it("keeps a fixed name in a language the form does not show", async () => {
  const el = await includeForm({
    value: { showAsFolder: true, overrides: { names: { en: "Bar", fr: "Boissons" } } },
  });
  chooseMenuColour(el, "blue");
  await el.updateComplete;
  expect(submitted(el)).toEqual({
    showAsFolder: true,
    overrides: { names: { en: "Bar", fr: "Boissons" }, color: "blue" },
  });
});
it("marks an untranslated folder missing even when renamed", async () => {
  const el = await includeForm({ value: null, own: { names: {}, image: null, color: null } });
  expect(field(el, "names-en")!.inherited?.value).toBe("Drinks list");
  const missing = () =>
    el.shadowRoot!.querySelector("dl.names .translation-missing")?.textContent?.trim();
  expect(missing()).toBe("Missing");
  await type(el, "names-en", "Bar");
  expect(missing()).toBe("Missing");
});
const inherited = (el: Form) =>
  el.shadowRoot!.querySelector("dl.names dashboard-inherited-mark")?.textContent?.trim();
const placeholders = (el: Form) => ({
  en: field(el, "names-en")!.inherited?.value,
  es: inherited(el),
});
/** What a customer reading in `language` sees as the folder's name once `el` saves. */
function customerSees(el: Form, language: string): string {
  const input = submitted(el) as IncludeFolderInput;
  const { names } = folderPresentation(own, {
    showAsFolder: true,
    overrides: {
      ...input.overrides,
      names: Object.fromEntries(
        Object.entries(input.overrides?.names ?? {}).filter(([, text]) => text.trim() !== ""),
      ),
    },
  });
  return resolveMenuText(names, "Drinks list", { kind: "customer", language }, el.languages).text;
}
it("hints a cleared override with its inherited language before the default", async () => {
  const el = await includeForm({
    value: { showAsFolder: true, overrides: { names: { en: "Bar", es: "Fixed" } } },
  });
  await type(el, "names-es", "");
  expect(placeholders(el).es).toBe("ES drinks");
  expect(customerSees(el, "es")).toBe("ES drinks");
});
it("hints every cleared override with the included menu's inherited names", async () => {
  const el = await includeForm();
  await type(el, "names-en", "");
  await type(el, "names-es", "Fixed");
  await type(el, "names-es", "");
  expect(placeholders(el)).toEqual({ en: "Drinks", es: "ES drinks" });
  expect(customerSees(el, "en")).toBe("Drinks");
  expect(customerSees(el, "es")).toBe("ES drinks");
});
it("hints inherited default text while another language keeps its name", async () => {
  const el = await includeForm();
  await type(el, "names-en", "");
  expect(placeholders(el).en).toBe("Drinks");
  expect(submitted(el)).toEqual({
    showAsFolder: true,
    overrides: { names: { en: "" }, image: "folder-photo" },
  });
});
it("keeps inherited enabled-language hints when the menu also has disabled-language text", async () => {
  const el = await includeForm({
    own: { ...own, names: { ...own.names, fr: "Boissons" } },
  });
  await type(el, "names-en", "");
  await type(el, "names-es", "Fixed");
  await type(el, "names-es", "");
  expect(placeholders(el)).toEqual({ en: "Drinks", es: "ES drinks" });
});
it("prefers inherited language text over a live default override", async () => {
  const el = await includeForm();
  await type(el, "names-en", "");
  await type(el, "names-es", "Fixed");
  await type(el, "names-es", "");
  await type(el, "names-en", "Bar counter");
  expect(placeholders(el).es).toBe("ES drinks");
});
const errorText = (el: Form, id: string) =>
  el.shadowRoot!.querySelector(`#${id}`)!.textContent!.trim();
/** What each refusable field shows beside itself: its message, and whether it is marked invalid. */
const besideField: Record<string, (el: Form) => [string, boolean]> = {
  "names-en": (el) => [field(el, "names-en")!.error, field(el, "names-en")!.invalid],
  color: (el) => {
    const field = colourChooser(el)!;
    return [
      field.error,
      field.shadowRoot!.querySelector("button.trigger")!.getAttribute("aria-invalid") === "true",
    ];
  },
  image: (el) => [errorText(el, "include-image-error"), uploadOf(el)!.invalid],
};
it.each(Object.keys(besideField))(
  "shows a refusal beside the field it names (%s) and leaves the footer quiet",
  async (key) => {
    const el = await includeForm();
    const message = `Refused: ${key}`;
    await type(el, "names-es", "Barra");
    expect(besideField[key]!(el)).toEqual(["", false]);
    el.fieldErrors = { [key]: message };
    await el.updateComplete;
    expect(besideField[key]!(el)).toEqual([message, true]);
    if (key === "image") {
      const error = el.shadowRoot!.querySelector("#include-image-error")!;
      expect(uploadOf(el)!.getAttribute("aria-describedby")).toBe(error.id);
      expect(getComputedStyle(error).overflowWrap).toBe("anywhere");
    }
    expect(await bottomOf(el)).toBe("");
    const save =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!;
    expect(save.disabled).toBe(false);
  },
);
it("wraps a refusal that applies to the whole customer name fieldset", async () => {
  const el = await includeForm();
  el.fieldErrors = { names: "Check the customer names." };
  await el.updateComplete;
  const message = el.shadowRoot!.querySelector(".names")!.lastElementChild!;
  expect(message.textContent?.trim()).toBe("Check the customer names.");
  expect(getComputedStyle(message).overflowWrap).toBe("anywhere");
});

it("decides what follows the included menu against its values as the dialog loaded them", async () => {
  const el = await includeForm({ value: null });
  el.own = {
    names: { en: "Beverages", es: "ES drinks nuevas" },
    image: "renamed-photo",
    color: null,
  };
  await el.updateComplete;
  expect(field(el, "names-en")!.inherited?.value).toBe("Drinks");
  chooseMenuColour(el, "blue");
  await el.updateComplete;
  expect(submitted(el)).toEqual({ showAsFolder: true, overrides: { color: "blue" } });
});
it("clears a field's refusal when that field changes, and every refusal on the next submission", async () => {
  const el = await includeForm();
  el.fieldErrors = { "names-en": "Check the English name.", color: "Choose another colour." };
  await el.updateComplete;
  await type(el, "names-en", "Bar counter");
  expect(field(el, "names-en")!.error).toBe("");
  expect(colourChooser(el)!.error).toBe("Choose another colour.");
  submitted(el);
  await el.updateComplete;
  expect(await bottomOf(el)).toBe("");
});
it("puts a refusal for a field it does not show in the bottom message, in the footer above the buttons", async () => {
  const el = await includeForm({ value: { showAsFolder: false, overrides: {} } });
  el.fieldErrors = { "names-en": "Check the English name." };
  await el.updateComplete;
  expect(await bottomOf(el)).toBe("Check the English name.");
  await expectMessageAboveButtons(
    el.shadowRoot!.querySelector("wt-modal")!,
    el.shadowRoot!.querySelector('[data-test="save"]')!,
    "Check the English name.",
  );
});
it("every input has a semantic name", async () => {
  const el = await includeForm();
  expect(switchOf(el)).not.toBeNull();
  expect(field(el, "names-en")).not.toBeNull();
  expect(field(el, "names-es")).toBeNull();
  expect(colourChooser(el)).not.toBeNull();
  expect(uploadOf(el)!.getAttribute("name")).toBe("include-image");
  const names = [...el.shadowRoot!.querySelectorAll("[name]")].map((node) =>
    node.getAttribute("name"),
  );
  expect(names.filter((name) => !name || /wt-/.test(name))).toEqual([]);
});
it("emits wt-cancel from Cancel when nothing changed, and blocks Save and closing while busy", async () => {
  const el = await includeForm();
  const cancelled = vi.fn();
  el.addEventListener("wt-cancel", () => {
    cancelled();
    el.open = false;
  });
  el.busy = true;
  await el.updateComplete;
  expect(switchOf(el).disabled).toBe(true);
  expect(field(el, "names-en")!.disabled).toBe(true);
  const listener = vi.fn();
  el.addEventListener("wt-submit", listener);
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  emit(el.shadowRoot!.querySelector("wt-modal")!, "wt-close", {});
  expect(listener).not.toHaveBeenCalled();
  expect(cancelled).not.toHaveBeenCalled();
  const modal = el.shadowRoot!.querySelector("wt-modal")!;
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
  el.busy = false;
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="cancel"]')!.click();
  await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
});
it("keeps the dialog open while its photo picker is open", async () => {
  const el = await includeForm();
  const cancelled = vi.fn();
  el.addEventListener("wt-cancel", cancelled);
  emit(uploadOf(el)!, "image-picker-state", { open: true });
  await el.updateComplete;
  emit(el.shadowRoot!.querySelector("wt-modal")!, "wt-close", {});
  await el.updateComplete;
  expect(cancelled).not.toHaveBeenCalled();
  expect(el.open).toBe(true);
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!
      .disabled,
  ).toBe(true);
});

it("hints inherited names while a cleared default override and an optional Spanish-only map remain savable", async () => {
  const el = await includeForm();
  await type(el, "names-en", "");
  const input = field(el, "names-en")!;
  await input.updateComplete;
  const native = input.shadowRoot!.querySelector("input")!;
  expect(native.required).toBe(false);
  expect(native.value).toBe("");
  expect(input.inherited?.value).toBe("Drinks");
  expect(inherited(el)).toBe("ES drinks");
  expect(submitted(el)).toEqual({
    showAsFolder: true,
    overrides: { names: { en: "" }, image: "folder-photo" },
  });
});

it("Cancel pressed while saving keeps the dialog open and emits nothing", async () => {
  const el = await includeForm();
  const cancelled = vi.fn();
  el.addEventListener("wt-cancel", cancelled);
  el.busy = true;
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="cancel"]')!.click();
  await el.updateComplete;
  expect(cancelled).not.toHaveBeenCalled();
  expect(el.open).toBe(true);
});

it("leaves focus where it was when a follow button is pressed without taking focus", async () => {
  const el = await includeForm();
  const name = field(el, "names-en")!;
  name.focus();
  const reset = page.getByRole("button", { name: "Use included menu photo", exact: true });
  await expect.element(reset, { timeout: 600 }).toBeEnabled();
  (reset.element() as HTMLElement).click();
  await el.updateComplete;
  const save =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!;
  await save.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(uploadOf(el)!.image).toBe("own-photo");
  expect(el.shadowRoot!.activeElement).toBe(name);
});

it("keeps a staged folder review in step with a later main name edit", async () => {
  const edit = {
    kind: "included_menu",
    id: "folder",
    field: "name",
    language: "en",
    expected: "saved",
    text: "Bar",
  } as const;
  const el = await includeForm({ placementId: edit.id, reviewedNames: { edits: [edit] } });
  expect(el.shadowRoot!.textContent).toContain(t("translations.not_saved"));
  await type(el, "names-en", "Counter");
  expect(submitted(el)).toMatchObject({
    overrides: { names: { en: "Counter" } },
    reviewedNames: { edits: [{ ...edit, text: "Counter" }] },
  });
});

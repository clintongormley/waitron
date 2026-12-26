import { capitaliseFirst } from "@waitron/shared";
import { LiveData } from "@waitron/dashboard-kit";
import {
  installedContentLanguagePresentation,
  resolveInstalledContentLanguageNote,
} from "@waitron/country-packs";
import { setHelpMode, type WtButton, type WtCombobox } from "@waitron/ui";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import type { DashboardApi } from "../api/client.js";
import type { VenueLanguages, VenueLanguagesChange } from "../api/venue-api.js";
import { en, es } from "../i18n/strings.js";
import { galicianLanguageSettings } from "../i18n/strings/language-settings-gl.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { receiptLanguageName } from "../widgets/receipt-language.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  type Theme,
} from "../widgets/test-helpers.js";
import "./venue-languages-panel.js";

type Panel = HTMLElement & {
  api: DashboardApi;
  readOnly: boolean;
  canTranslate: boolean;
  updateComplete: Promise<unknown>;
};
const saved: VenueLanguages = {
  content: { defaultLanguage: "es", languages: ["es", "ca", "fr"] },
  contentRules: { required: ["es"], official: ["es", "ca", "gl", "eu"] },
  contentSaved: true,
  receiptLanguage: {
    language: "es-ES",
    choices: ["es-ES", "ca-ES", "gl-ES"],
    fixed: null,
    copies: ["ca-ES"],
  },
  kitchenLanguage: "es",
  kitchenLanguages: ["en", "es"],
  requiredNote: resolveInstalledContentLanguageNote({ country: "ES", area: "Madrid" }),
};
let originalLocale: string;
beforeEach(() => {
  originalLocale = currentLocale();
  setLocale("en-GB");
});
afterEach(() => {
  cleanupWidgets();
  setHelpMode(false);
  setLocale(originalLocale);
});

async function mount(readOnly = false, canTranslate = true, theme?: Theme, model = saved) {
  const state = { model: structuredClone(model) };
  const putVenueLanguages = vi.fn(async (request: VenueLanguagesChange) => {
    state.model = {
      ...state.model,
      content: request.content?.value ?? state.model.content,
      receiptLanguage: {
        ...state.model.receiptLanguage,
        language: request.receiptLanguage?.value ?? state.model.receiptLanguage.language,
      },
    };
    return structuredClone(state.model);
  });
  const api = {
    liveData: new LiveData(),
    getVenueLanguages: async () => structuredClone(state.model),
    getContentTranslationGaps: vi.fn(async () => [{ language: "fr", count: 3 }]),
    putVenueLanguages,
  };
  const { el, host } = await mountWidget<Panel>(
    "dashboard-venue-languages-panel",
    {
      api: api as unknown as DashboardApi,
      readOnly,
      canTranslate,
    },
    theme,
  );
  expect(el.shadowRoot).not.toBeNull();
  await expect.poll(() => el.shadowRoot?.querySelector("[data-test=main-language]")).toBeTruthy();
  return { el, host, api, state };
}

function find<T extends Element = HTMLElement>(el: Panel, selector: string): T {
  const target = el.shadowRoot!.querySelector<T>(selector);
  expect(target, selector).not.toBeNull();
  return target!;
}

it("retries a failed first language read from the connection panel", async () => {
  const getVenueLanguages = vi
    .fn()
    .mockRejectedValueOnce({ code: "connection.timed_out" })
    .mockResolvedValue(saved);
  const { el } = await mountWidget<Panel>("dashboard-venue-languages-panel", {
    api: { getVenueLanguages } as unknown as DashboardApi,
  });
  const retry = () =>
    el.shadowRoot!.querySelector<HTMLElement>('[data-stage="unreachable"] [data-first-read-retry]');
  await expect.poll(retry).not.toBeNull();
  retry()!.click();
  await expect.poll(() => el.shadowRoot!.querySelector("[data-test=main-language]")).not.toBeNull();
  expect(retry()).toBeNull();
  expect(getVenueLanguages).toHaveBeenCalledTimes(2);
});

async function change(el: Panel, field: string, value: string) {
  find(el, `[name=${field}]`).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

it.each([
  ["ca-ES", "Els tiquets s’imprimeixen en"],
  ["ca-ES-valencia", "Els tiquets s’imprimixen en"],
  ["gl-ES", galicianLanguageSettings["venue_languages.receipt"]],
])("shows the main and receipt language labels in %s", async (locale, receipts) => {
  setLocale(locale);
  const { el } = await mount();
  expect(el.shadowRoot!.textContent).toContain("Idioma principal");
  expect(el.shadowRoot!.textContent).toContain(receipts);
});

it("names the point of sale in Galician when a receipt copy is available", async () => {
  setLocale("gl-ES");
  const { el } = await mount();
  expect(el.shadowRoot!.textContent?.toLowerCase()).toContain(
    installedContentLanguagePresentation().names.fr!.gl!,
  );
  expect(find(el, "[data-test=receipt-copies]").textContent?.trim()).toBe(
    galicianLanguageSettings["venue_languages.receipt_copies"].replace(
      "{languages}",
      receiptLanguageName("ca-ES", false),
    ),
  );
});

it("distinguishes Catalan and Valencian in the Basque language picker", async () => {
  setLocale("eu-ES");
  const { el } = await mount(false, true, undefined, {
    ...saved,
    content: { defaultLanguage: "es", languages: ["es"] },
    contentRules: { ...saved.contentRules, official: ["es", "ca", "ca-ES-valencia", "gl", "eu"] },
  });
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  find(el, "[data-test=add-language]").click();
  await el.updateComplete;
  const picker = find<WtCombobox>(el, 'wt-combobox[name="language"]');
  const label = (code: string) => picker.options.find(({ value }) => value === code)?.label;
  const { names } = installedContentLanguagePresentation();
  for (const code of ["ca", "ca-ES-valencia", "de"]) {
    expect.soft(label(code)).toBe(capitaliseFirst(names[code]!.eu!, "eu-ES"));
  }
});

it("offers new customer languages by their Galician names", async () => {
  setLocale("gl-ES");
  const { el } = await mount();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  find(el, "[data-test=add-language]").click();
  await el.updateComplete;
  const picker = find<WtCombobox>(el, 'wt-combobox[name="language"]');
  expect(picker.options.find(({ value }) => value === "de")?.label.toLowerCase()).toBe(
    installedContentLanguagePresentation().names.de!.gl!,
  );
});

it("joins two receipt copy languages in Galician", async () => {
  setLocale("gl-ES");
  const copies = ["ca-ES", "gl-ES"];
  const { el } = await mount(false, true, undefined, {
    ...saved,
    content: { defaultLanguage: "es", languages: ["es", "ca", "gl"] },
    receiptLanguage: { ...saved.receiptLanguage, copies },
  });
  const { names } = installedContentLanguagePresentation();
  expect(find(el, "[data-test=receipt-copies]").textContent).toContain(
    [names.ca!.gl!, names.gl!.gl!].join(" e "),
  );
  expect(find(el, "[data-test=receipt-copies]").textContent).toContain(
    copies.map((code) => receiptLanguageName(code, false)).join(" e "),
  );
});

it("previews kitchen fallback and saves the staged new main language once", async () => {
  const { el, api } = await mount();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  expect(find<WtButton>(el, "[data-test=save]").disabled).toBe(true);
  expect(find(el, "[data-test=main-language-hint]").textContent).toContain(
    "Blank names in other languages",
  );
  find(el, "[data-test=add-language]").click();
  await el.updateComplete;
  await change(el, "language", "de");
  expect(find(el, "[data-test=language-effects]").textContent?.replace(/\s+/g, " ")).toContain(
    "Customers can choose German on the online menu. Names without a German translation show in Spanish until translated.",
  );
  await change(el, "defaultLanguage", "de");
  const [requiredRow, optionalRow] = find(el, ".language-list").children;
  expect(requiredRow?.textContent).toContain("Required in Spain");
  expect(
    Math.abs(
      requiredRow!.getBoundingClientRect().height - optionalRow!.getBoundingClientRect().height,
    ),
  ).toBeLessThanOrEqual(1);
  const effects = find(el, "[data-test=language-effects]").textContent?.replace(/\s+/g, " ");
  expect(effects).toContain("Kitchen tickets print in English");
  expect(effects).toContain("New receipts show dish names in German");
  expect(effects).toContain("Customers can choose German on the online menu.");
  expect(effects).not.toContain("Names without a German translation");
  expect(api.putVenueLanguages).not.toHaveBeenCalled();

  find(el, "[data-test=save]").click();
  await expect.poll(() => api.putVenueLanguages.mock.calls.length).toBe(1);
  expect(api.putVenueLanguages).toHaveBeenCalledWith({
    content: {
      expected: saved.content,
      value: { defaultLanguage: "de", languages: ["de", "es", "ca", "fr"] },
    },
  });
});

it.each([
  ["ca", "Catalan"],
  ["ca-ES-valencia", "Valencian"],
])("previews the %s ticket wording for a draft main language", async (language, name) => {
  const { el } = await mount(false, true, undefined, {
    ...saved,
    content: { defaultLanguage: "es", languages: ["es", "ca", "ca-ES-valencia"] },
    kitchenLanguages: ["en", "es", "ca", "ca-ES-valencia", "gl", "eu"],
  });
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  await change(el, "defaultLanguage", language);
  const effects = find(el, "[data-test=language-effects]").textContent?.replace(/\s+/g, " ");
  expect(effects).toContain(`Kitchen tickets print in ${name}.`);
});

it("shows the required-language help beside the label only when help is on", async () => {
  const { el } = await mount();
  const label = find(el, "[data-test=main-language] .required");
  const help = label.querySelector("wt-help-tooltip")!;
  expect(label.textContent).toContain("Required in Spain");
  expect(help.getAttribute("mode")).toBe("help-mode");
  expect(help.getAttribute("guide-href")).toBe("/help/en/content-and-images#languages");
  expect(help.checkVisibility()).toBe(false);

  setHelpMode(true);
  await help.updateComplete;
  const text = document.createRange();
  const labelText = Array.from(label.childNodes).find(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.includes("Required in Spain"),
  )!;
  text.selectNodeContents(labelText);
  expect(help.getBoundingClientRect().left).toBeGreaterThan(text.getBoundingClientRect().right);
  expect(help.getBoundingClientRect().right).toBeLessThan(label.getBoundingClientRect().right);
});

it("stages a regional version with its base and stages removal with Undo", async () => {
  const { el, api } = await mount();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  find(el, "[data-test=add-language]").click();
  await el.updateComplete;
  await change(el, "language", "en");
  await change(el, "regionalVersion", "en-GB");
  expect(find(el, "[data-test=language-effects]").textContent).toContain(
    "English (United Kingdom)",
  );

  find(el, "[data-test=remove-fr]").click();
  await el.updateComplete;
  expect(find(el, "[data-test=language-effects]").textContent).toContain("Its names are kept");
  find(el, "[data-test=undo-fr]").click();
  await el.updateComplete;
  expect(find(el, "[data-test=language-effects]").textContent).not.toContain("Its names are kept");
  expect(api.putVenueLanguages).not.toHaveBeenCalled();

  find(el, "[data-test=save]").click();
  await expect.poll(() => api.putVenueLanguages.mock.calls.length).toBe(1);
  expect(api.putVenueLanguages).toHaveBeenCalledWith({
    content: {
      expected: saved.content,
      value: { defaultLanguage: "es", languages: ["es", "ca", "fr", "en", "en-GB"] },
    },
  });
});

it("lets you remove an unsaved language without changing the saved ones", async () => {
  const { el, api } = await mount();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  find(el, "[data-test=add-language]").click();
  await el.updateComplete;
  await change(el, "language", "de");
  expect(find<WtButton>(el, "[data-test=save]").disabled).toBe(false);
  find(el, "[data-new] wt-button").click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-new]")).toBeNull();
  expect(find<WtButton>(el, "[data-test=save]").disabled).toBe(true);
  expect(api.putVenueLanguages).not.toHaveBeenCalled();
});

it("keeps a staged removal when adding a different language", async () => {
  const { el, api } = await mount();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  find(el, "[data-test=add-language]").click();
  await el.updateComplete;
  await change(el, "language", "fr");
  find(el, "[data-test=remove-fr]").click();
  await el.updateComplete;
  find(el, "[data-test=undo-fr]");
  find(el, "[data-test=add-language]").click();
  await el.updateComplete;
  const picker = find<WtCombobox>(el, 'wt-combobox[name="language"]');
  expect(picker.options.map(({ value }) => value)).not.toContain("fr");
  await change(el, "language", "de");

  find(el, "[data-test=save]").click();
  await expect.poll(() => api.putVenueLanguages.mock.calls.length).toBe(1);
  expect(api.putVenueLanguages).toHaveBeenCalledWith({
    content: {
      expected: saved.content,
      value: { defaultLanguage: "es", languages: ["es", "ca", "de"] },
    },
  });
});

it("keeps a foreign-language notice until enough base languages are saved", async () => {
  const model = {
    ...saved,
    content: { defaultLanguage: "es", languages: ["es", "en", "en-GB"] },
    contentRules: {
      ...saved.contentRules,
      foreignLanguageNotice: { minimumForeign: 2, text: { en: "Offer two foreign languages." } },
    },
  };
  const { el, api, state } = await mount(false, true, undefined, model);
  const notice = () => el.shadowRoot!.querySelector("[data-test=foreign-language-notice]");
  expect(notice()?.textContent).toBe("Offer two foreign languages.");
  state.model.content = { ...model.content, languages: [...model.content.languages, "fr"] };
  api.liveData.invalidate([{ type: "settings.venue" }]);
  await expect.poll(notice).toBeNull();
  state.model.content = model.content;
  api.liveData.invalidate([{ type: "settings.venue" }]);
  await expect.poll(() => notice()?.textContent).toBe("Offer two foreign languages.");
});

it("restores all missing required languages and previews the actual first-save kitchen wording", async () => {
  const model = {
    ...saved,
    content: { defaultLanguage: "es", languages: ["es"] },
    contentRules: { ...saved.contentRules, required: ["es", "ca", "gl"] },
    kitchenLanguage: "en",
  };
  const { el, api } = await mount(false, true, undefined, model);
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  const effects = find(el, "[data-test=language-effects]").textContent?.replace(/\s+/g, " ");
  expect(effects).toContain("Kitchen tickets print in Spanish");
  expect(effects).toContain("Catalan");
  expect(effects).toContain("Galician");
  find(el, "[data-test=save]").click();
  await expect.poll(() => api.putVenueLanguages.mock.calls.length).toBe(1);
  expect(api.putVenueLanguages).toHaveBeenCalledWith({
    content: {
      expected: model.content,
      value: { defaultLanguage: "es", languages: ["es", "ca", "gl"] },
    },
  });
});

it("refreshes the card after a save whose answer predates a later write", async () => {
  const { el, api, state } = await mount();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  await change(el, "defaultLanguage", "ca");
  api.putVenueLanguages.mockImplementationOnce(async ({ content }) => {
    const answer = { ...saved, content: content!.value };
    state.model = {
      ...answer,
      content: { ...answer.content, languages: [...answer.content.languages, "it"] },
    };
    return answer;
  });
  find(el, "[data-test=save]").click();
  await expect.poll(() => el.shadowRoot!.querySelector("wt-modal")).toBeNull();
  await expect
    .poll(() => find(el, "[data-test=customer-languages]").textContent)
    .toContain("Italian");
});

it("keeps a stale draft visible and reopens on the settings saved elsewhere", async () => {
  const { el, api, state } = await mount();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  await change(el, "defaultLanguage", "ca");
  state.model.content = { defaultLanguage: "es", languages: ["es", "ca", "fr", "it"] };
  api.putVenueLanguages.mockRejectedValueOnce({ code: "venue.detail_changed" });
  find(el, "[data-test=save]").click();
  await expect
    .poll(() => find<HTMLElementTagNameMap["wt-form-actions"]>(el, "wt-form-actions").error)
    .toBe("This value changed in another session.");
  expect(find(el, "[data-test=language-effects]").textContent).toContain("Catalan");
  await expect
    .poll(() => find(el, "[data-test=customer-languages]").textContent)
    .toContain("Italian");
  find(el, "[data-test=cancel]").click();
  await expect.poll(() => el.shadowRoot!.querySelector("wt-modal")).toBeNull();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  expect(find(el, "wt-modal").textContent).toContain("Italian");
  expect(find<WtButton>(el, "[data-test=save]").disabled).toBe(true);
});

it.each(["light", "dark"] as const)(
  "draws the card and staged language form accessibly in %s",
  async (theme) => {
    const { el, host } = await mount(false, true, theme);
    expect(find(el, "[data-test=translations]").textContent).toContain("Translations: 3 missing");
    expect(find(el, "[data-test=translations]").getAttribute("href")).toBe("/translations");
    await expectNoA11yViolations(host);
    find(el, "[data-test=edit]").click();
    await el.updateComplete;
    find(el, "[data-test=add-language]").click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  },
);

it("updates the Translations link when the last gap is filled", async () => {
  const { el, api } = await mount();
  const link = find<HTMLAnchorElement>(el, "[data-test=translations]");
  expect(link.textContent).toContain("Translations: 3 missing");
  api.getContentTranslationGaps.mockResolvedValue([]);
  api.liveData.invalidate([{ type: "products" }]);
  await expect
    .poll(() => link.querySelector(".translations-label")?.textContent?.trim())
    .toBe("Translations");
});

it("opens Translations in the app and leaves modified clicks to the browser", async () => {
  const { el } = await mount();
  const link = find<HTMLAnchorElement>(el, "[data-test=translations]");
  expect(link.getAttribute("href")).toBe("/translations");
  const push = vi.spyOn(history, "pushState").mockImplementation(() => {});
  onTestFinished(() => push.mockRestore());
  const handledByApp: boolean[] = [];
  link.addEventListener("click", (event) => {
    handledByApp.push(event.defaultPrevented);
    event.preventDefault();
  });
  link.dispatchEvent(new MouseEvent("click", { cancelable: true, metaKey: true }));
  expect(handledByApp).toEqual([false]);
  expect(push).not.toHaveBeenCalled();

  link.click();
  expect(handledByApp).toEqual([false, true]);
  expect(push).toHaveBeenCalledTimes(1);
  expect(new URL(String(push.mock.calls[0]![2])).pathname).toBe("/translations");
});

it.each([
  { requiredNote: null, label: "Required" },
  {
    requiredNote: resolveInstalledContentLanguageNote({ country: "ES", area: "Barcelona" }),
    label: "Required in Catalonia",
  },
])("explains the fixed receipt language with $label", async ({ requiredNote, label }) => {
  const { el } = await mount(false, false, undefined, {
    ...saved,
    requiredNote,
    receiptLanguage: {
      ...saved.receiptLanguage,
      language: "ca-ES",
      fixed: { locale: "ca-ES", reason: { en: "Receipts must be available in Catalan." } },
      copies: [],
    },
  });
  const row = find(el, "[data-test=receipt-language]");
  expect(row.textContent).toContain("Catalan");
  const help = row.querySelector("wt-help-tooltip");
  expect(help?.getAttribute("aria-label")).toBe(label);
  expect(help?.textContent?.trim()).toBe("Receipts must be available in Catalan.");
});

it("updates the till copy line and saves a receipt and content change in one request", async () => {
  const { el, api } = await mount();
  expect(find(el, "[data-test=receipt-copies]").textContent).toContain("Catalan");
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  await change(el, "receiptLanguage", "ca-ES");
  expect(find(el, "wt-modal [data-test=receipt-copies]").textContent).toContain("Spanish");
  await change(el, "defaultLanguage", "ca");
  expect(find(el, "[data-test=language-effects]").textContent).toMatch(
    /print in Catalan by default/i,
  );
  find<WtButton>(el, "[data-test=save]").click();
  await expect
    .poll(() => api.putVenueLanguages.mock.calls)
    .toEqual([
      [
        {
          content: {
            expected: saved.content,
            value: { defaultLanguage: "ca", languages: ["ca", "es", "fr"] },
          },
          receiptLanguage: { expected: "es-ES", value: "ca-ES" },
        },
      ],
    ]);
});

it.each(["en-GB", "es-ES"])(
  "shows the stored-language note and preserves its values in %s",
  async (locale) => {
    setLocale(locale);
    const names = new Intl.DisplayNames(locale, { type: "language" });
    for (const [language, fixed, storedName, fixedName] of [
      ["es-ES", "ca-ES", names.of("es")!, names.of("ca")!],
      ["A $& {fixed}", "B $& {stored}", "A $& {fixed}", "B $& {stored}"],
    ] as const) {
      const { el } = await mount(true, false, undefined, {
        ...saved,
        receiptLanguage: {
          ...saved.receiptLanguage,
          language,
          fixed: { locale: fixed, reason: {} },
        },
      });
      const values = { stored: storedName, fixed: fixedName };
      const words = locale === "es-ES" ? es : en;
      const sentence = words["receipts.language_stored"].replace(
        /\{(stored|fixed)\}/g,
        (_match, name: keyof typeof values) => values[name],
      );
      expect(find(el, "[data-test=stored-differs]").textContent?.trim()).toBe(sentence);
      expect(el.shadowRoot!.querySelector("[data-test=edit]")).toBeNull();
    }
  },
);

it("saves just the receipt language when the menu languages are using their fallback", async () => {
  const { el, api } = await mount(false, false, undefined, {
    ...saved,
    content: { defaultLanguage: "es", languages: ["es"] },
    contentSaved: false,
    receiptLanguage: { ...saved.receiptLanguage, language: "en-GB", copies: [] },
  });
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  const chooser = find<WtCombobox>(el, "[name=receiptLanguage]");
  expect(chooser.value).toBe("en-GB");
  expect(chooser.options.map(({ value }) => value)).toContain("en-GB");
  await change(el, "receiptLanguage", "ca-ES");
  expect(find(el, "wt-modal").querySelector("[data-test=receipt-copies]")).toBeNull();
  find(el, "[data-test=save]").click();
  await expect
    .poll(() => api.putVenueLanguages.mock.calls)
    .toEqual([[{ receiptLanguage: { expected: "en-GB", value: "ca-ES" } }]]);
});

it("updates the receipt language warning as saved and staged languages change", async () => {
  const { el, api, state } = await mount();
  const warning = (root: ParentNode = el.shadowRoot!) =>
    root.querySelector("[data-test=receipt-language-warning]");
  expect(warning()).toBeNull();
  state.model.receiptLanguage.language = "gl-ES";
  api.liveData.invalidate([{ type: "settings.venue" }]);
  await expect
    .poll(() => warning()?.textContent?.trim())
    .toBe(
      "By default, receipts print in Galician, which is not one of your languages. Product names on them print in Spanish, the main language.",
    );
  expect(warning()?.getAttribute("role")).toBe("note");
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  const modal = find(el, "wt-modal");
  expect(warning(modal)?.textContent).toContain("Galician");
  find(el, "[data-test=add-language]").click();
  await el.updateComplete;
  await change(el, "language", "gl");
  expect(warning(modal)).toBeNull();
});

it("lets a manager undo a blocked fixed-language correction and save content alone", async () => {
  const { el, api } = await mount(false, false, undefined, {
    ...saved,
    receiptLanguage: {
      ...saved.receiptLanguage,
      fixed: { locale: "ca-ES", reason: { en: "Required in Catalonia" } },
    },
  });
  api.putVenueLanguages.mockRejectedValueOnce({
    code: "receipt.language_orders_open",
    params: { field: "receiptLanguage", count: 1 },
  });
  const receiptNotes = (root: ParentNode) =>
    Array.from(
      root.querySelectorAll<HTMLElement>("[data-test=stored-differs], [data-test=receipt-copies]"),
      (note) => note.dataset.test,
    );
  expect
    .soft(receiptNotes(find(el, "[data-test=receipt-language]")))
    .toEqual(["stored-differs", "receipt-copies"]);
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  const save = find<WtButton>(el, "[data-test=save]");
  const modal = find(el, "wt-modal");
  expect.soft(receiptNotes(modal)).toEqual(["stored-differs", "receipt-copies"]);
  const correction = () => find<WtButton>(el, "[data-test=receipt-correction]");
  const storedNote = "By default, receipts print in Spanish until you switch to Catalan.";
  expect
    .soft(modal.querySelector("[data-test=stored-differs]")?.textContent?.trim())
    .toBe(storedNote);
  expect
    .soft(modal.querySelector(".receipt-section-label")?.textContent?.trim())
    .toBe("Receipts print in");
  expect
    .soft(correction().closest(".fixed-receipt")?.textContent ?? "")
    .toContain("Receipt language");
  expect(save.disabled).toBe(false);
  expect(correction().textContent).toContain("Undo");
  save.click();
  await expect
    .poll(() => el.shadowRoot!.querySelector("[data-test=receipt-error]")?.textContent)
    .toContain("1 order at this venue is still in progress");
  await correction().updateComplete;
  expect.soft(el.shadowRoot!.activeElement).toBe(correction());
  const error = find(el, "[data-test=receipt-error]").textContent!.trim();
  expect(getComputedStyle(find(el, "[data-test=receipt-error]")).overflowWrap).toBe("anywhere");
  expect
    .soft(error)
    .toBe(
      "1 order at this venue is still in progress in the current receipt language, so it cannot be changed yet.",
    );
  expect
    .soft(correction().shadowRoot?.querySelector("button")?.getAttribute("aria-description"))
    .toBe(error);
  expect(save.disabled).toBe(false);
  correction().click();
  await el.updateComplete;
  expect(save.disabled).toBe(true);
  expect(correction().textContent).toContain("Use Catalan");
  expect.soft(correction().icon).toBe("redo");
  expect
    .soft(modal.querySelector("[data-test=stored-differs]")?.textContent?.trim())
    .toBe(storedNote);
  await change(el, "defaultLanguage", "ca");
  save.click();
  await expect
    .poll(() => api.putVenueLanguages.mock.calls)
    .toMatchObject([
      [{ receiptLanguage: { expected: "es-ES", value: "ca-ES" } }],
      [{ content: { value: { defaultLanguage: "ca" } } }],
    ]);
  expect(api.putVenueLanguages.mock.calls[1]![0]).not.toHaveProperty("receiptLanguage");
});

it.each([
  [
    "receipt.language_orders_open",
    /^2 orders at this venue are still in progress in the current receipt language, so it cannot be changed yet\.$/,
  ],
  ["management.request_invalid", /Choose one of the languages offered\./],
])("explains %s beside the receipt picker and focuses it", async (code, message) => {
  const { el, api } = await mount();
  api.putVenueLanguages.mockRejectedValueOnce({
    code,
    params: { field: "receiptLanguage", count: 2 },
  });
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  await change(el, "receiptLanguage", "ca-ES");
  find(el, "[data-test=save]").click();
  const chooser = find<WtCombobox>(el, "[name=receiptLanguage]");
  await expect.poll(() => chooser.error).toMatch(message);
  await chooser.updateComplete;
  const trigger = chooser.shadowRoot!.querySelector(".trigger")!;
  expect(trigger.getAttribute("aria-invalid")).toBe("true");
  const description = trigger.getAttribute("aria-describedby")!.split(" ");
  expect(
    description.map((id) => chooser.shadowRoot!.getElementById(id)!.textContent!.trim()),
  ).toEqual([chooser.error]);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(chooser);
  expect(trigger.textContent).toContain("Catalan");
});

it("names a regional version's base and says it can't be removed while its versions are in use", async () => {
  const model = {
    ...saved,
    content: { defaultLanguage: "es", languages: ["es", "en", "en-GB"] },
  };
  const { el } = await mount(false, true, undefined, model);
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  const row = (code: string) =>
    find(el, `[data-test=remove-${code}]`).closest<HTMLElement>(".language-row")!;
  expect(row("en-GB").textContent).toContain("English (United Kingdom)");
  expect(row("en-GB").querySelector(".hint")?.textContent?.trim()).toBe(
    "· blank names use English",
  );
  expect(row("en").querySelector("p.hint")?.textContent).toContain(
    "Can't be removed with English (United Kingdom) in use.",
  );
});

it("shows no foreign-language notice when its wording has no text", async () => {
  const model = {
    ...saved,
    content: { defaultLanguage: "es", languages: ["es"] },
    contentRules: {
      ...saved.contentRules,
      foreignLanguageNotice: { minimumForeign: 2, text: {} },
    },
  };
  const { el } = await mount(false, true, undefined, model);
  expect(el.shadowRoot!.querySelector("[data-test=foreign-language-notice]")).toBeNull();
});

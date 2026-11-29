import { LiveData } from "@waitron/dashboard-kit";
import { resolveInstalledContentLanguageNote } from "@waitron/country-packs";
import { setHelpMode, type WtButton, type WtCombobox } from "@waitron/ui";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DashboardApi } from "../api/client.js";
import type { VenueLanguages, VenueLanguagesChange } from "../api/venue-api.js";
import { currentLocale, setLocale } from "../i18n/t.js";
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
    state.model = { ...state.model, content: request.content.value };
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

async function change(el: Panel, field: string, value: string) {
  find(el, `[name=${field}]`).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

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
  const offered = () => find(el, "[data-test=language-effects]").textContent?.replace(/\s+/g, " ");
  expect(offered()).toContain(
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
    const answer = { ...saved, content: content.value };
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
    .toContain("changed in another session");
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
    await expectNoA11yViolations(host);
    find(el, "[data-test=edit]").click();
    await el.updateComplete;
    find(el, "[data-test=add-language]").click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  },
);

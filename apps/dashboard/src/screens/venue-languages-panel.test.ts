import { LiveData } from "@waitron/dashboard-kit";
import { resolveInstalledContentLanguageNote } from "@waitron/country-packs";
import { setHelpMode, type WtButton } from "@waitron/ui";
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

it("previews the actual kitchen wording and sends one request for the staged main language", async () => {
  const { el, api } = await mount();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  expect(find<WtButton>(el, "[data-test=save]").disabled).toBe(true);
  expect(find(el, "[data-test=main-language-hint]").textContent).toContain(
    "Blank names in other languages",
  );
  await change(el, "defaultLanguage", "ca");
  const effects = find(el, "[data-test=language-effects]").textContent?.replace(/\s+/g, " ");
  expect(effects).toContain("Kitchen tickets: print in English");
  expect(effects).toContain("show dish names in Catalan");
  expect(api.putVenueLanguages).not.toHaveBeenCalled();

  find(el, "[data-test=save]").click();
  await expect.poll(() => api.putVenueLanguages.mock.calls.length).toBe(1);
  expect(api.putVenueLanguages).toHaveBeenCalledWith({
    content: {
      expected: { defaultLanguage: "es", languages: ["es", "ca", "fr"] },
      value: { defaultLanguage: "ca", languages: ["ca", "es", "fr"] },
    },
  });
});

it("shows language choices without exposing edit or translations to an unpermitted session", async () => {
  const { el, api } = await mount(true, false);
  const language = find(el, "[data-test=main-language]");
  expect(language.textContent).toContain("Required in Spain");
  const help = language.querySelector("wt-help-tooltip")!;
  expect(help.getAttribute("mode")).toBe("help-mode");
  expect(help.getAttribute("guide-href")).toBe("/help/en/content-and-images#languages");
  expect(el.shadowRoot!.querySelector("[data-test=edit]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=translations]")).toBeNull();
  expect(api.getContentTranslationGaps).not.toHaveBeenCalled();
});

it("anchors the help badge to the required-language label", async () => {
  const { el } = await mount();
  setHelpMode(true);
  const label = find(el, "[data-test=main-language] .required");
  const help = label.querySelector("wt-help-tooltip")!;
  await help.updateComplete;
  const chip = label.getBoundingClientRect();
  const badge = help.getBoundingClientRect();
  expect(badge.x + badge.width / 2).toBeCloseTo(chip.right, 0);
  expect(badge.y + badge.height / 2).toBeCloseTo(chip.top, 0);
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

it("can remove a saved language again after choosing it in an add row", async () => {
  const { el, api } = await mount();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  find(el, "[data-test=remove-fr]").click();
  await el.updateComplete;
  find(el, "[data-test=add-language]").click();
  await el.updateComplete;
  await change(el, "language", "fr");
  expect(find<WtButton>(el, "[data-test=save]").disabled).toBe(true);

  find(el, "[data-test=remove-fr]").click();
  await el.updateComplete;
  find(el, "[data-test=undo-fr]");
  find(el, "[data-test=save]").click();
  await expect.poll(() => api.putVenueLanguages.mock.calls.length).toBe(1);
  expect(api.putVenueLanguages).toHaveBeenCalledWith({
    content: { expected: saved.content, value: { defaultLanguage: "es", languages: ["es", "ca"] } },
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

it("offers to restore all missing required languages in one Save", async () => {
  const model = {
    ...saved,
    content: { defaultLanguage: "en", languages: ["en"] },
    contentRules: { ...saved.contentRules, required: ["es", "ca"] },
  };
  const { el, api } = await mount(false, true, undefined, model);
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  const effects = find(el, "[data-test=language-effects]").textContent;
  expect(effects).toContain("Spanish");
  expect(effects).toContain("Catalan");
  find(el, "[data-test=save]").click();
  await expect.poll(() => api.putVenueLanguages.mock.calls.length).toBe(1);
  expect(api.putVenueLanguages).toHaveBeenCalledWith({
    content: {
      expected: model.content,
      value: { defaultLanguage: "en", languages: ["en", "es", "ca"] },
    },
  });
});

it("does not say the new main language's blank names use that same language", async () => {
  const { el } = await mount();
  find(el, "[data-test=edit]").click();
  await el.updateComplete;
  find(el, "[data-test=add-language]").click();
  await el.updateComplete;
  await change(el, "language", "de");
  await change(el, "defaultLanguage", "de");
  const effects = find(el, "[data-test=language-effects]").textContent;
  expect(effects).toContain("Customers can choose German");
  expect(effects).not.toContain("Blank names show in German until translated");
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

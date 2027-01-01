import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { LiveData } from "@waitron/dashboard-kit";
import { capitaliseFirst, type ContentLanguages } from "@waitron/shared";
import { page, userEvent } from "vitest/browser";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type {
  TranslationCell,
  TranslationItemPage,
  TranslationQuery,
} from "@waitron/menu/src/content-translation-types.js";
import type { DashboardApi } from "../api/client.js";
import type { TranslationLanguageRules } from "../api/translations-api.js";
import { galicianLanguageSettings } from "../i18n/strings/language-settings-gl.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { rowBlankSpot } from "@waitron/ui/src/test-helpers.js";
import "./content-languages-screen.js";
import type { ContentLanguagesScreen } from "./content-languages-screen.js";

const CONFIG: ContentLanguages = { defaultLanguage: "ca", languages: ["ca", "en", "de"] };
const NO_RULES: TranslationLanguageRules = { required: [], official: [], requiredNote: null };

function api(overrides: Record<string, unknown> = {}): DashboardApi {
  return {
    getContentLanguages: vi.fn().mockResolvedValue(CONFIG),
    getContentLanguageRules: vi.fn().mockResolvedValue(NO_RULES),
    getContentTranslationReferences: vi.fn().mockResolvedValue([]),
    getContentTranslationGaps: vi.fn().mockResolvedValue([]),
    getContentSuggestions: vi.fn(async () => ({
      config: { defaultLanguage: "en", languages: ["en", "es", "fr", "ca"] },
      required: [],
      configuration: "suggestion-config",
      run: null,
      suggestions: [],
      next: null,
      service: "not_connected" as const,
      cloudOrigin: null,
    })),
    getContentTranslationTargets: vi.fn(async (): Promise<TranslationItemPage> => ({
      configuration: "suggestion-config",
      config: CONFIG,
      required: [],
      rows: [],
      next: null,
      total: 0,
    })),
    saveContentTranslations: vi.fn().mockResolvedValue({ saved: [] }),
    ...overrides,
  } as unknown as DashboardApi;
}

const q = (el: ContentLanguagesScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector) ??
  el
    .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
      "wt-data-table[data-test=languages]",
    )
    ?.shadowRoot?.querySelector<HTMLElement>(selector) ??
  null;
const name = (code: string) =>
  capitaliseFirst(
    new Intl.DisplayNames([currentLocale()], { type: "language" }).of(code)!,
    currentLocale(),
  );
const rows = (el: ContentLanguagesScreen) => [
  ...el
    .shadowRoot!.querySelector("[data-test=languages]")!
    .shadowRoot!.querySelectorAll<HTMLElement>("tbody tr"),
];
const rowLink = (el: ContentLanguagesScreen, code: string) =>
  q(el, `tr[data-row-key="${code}"] .row-activate`)!;
const shown = (el: ContentLanguagesScreen) =>
  rows(el).map((row) => row.querySelector('[part="language-name"]')!.textContent!.trim());
async function flush(el: ContentLanguagesScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
    "wt-data-table[data-test=languages]",
  )?.updateComplete;
}

async function mount(client: DashboardApi): Promise<ContentLanguagesScreen> {
  const { el } = await mountWidget<ContentLanguagesScreen>("dashboard-content-languages-screen", {
    api: client,
  });
  await flush(el);
  return el;
}

const initialViewport = { width: window.innerWidth, height: window.innerHeight };
const initialUrl = location.href;
beforeEach(() => {
  history.replaceState(null, "", "/translations");
  return page.viewport(1280, 900);
});
afterEach(async () => {
  cleanupWidgets();
  history.replaceState(null, "", initialUrl);
  setLocale("es-ES");
  await page.viewport(initialViewport.width, initialViewport.height);
});

const OFFICIAL = ["es", "ca", "gl", "eu"];
const BARCELONA: TranslationLanguageRules = {
  required: ["ca", "es"],
  official: OFFICIAL,
  requiredNote: null,
};
const rowOf = (el: ContentLanguagesScreen, code: string) =>
  rows(el).find(
    (row) => row.querySelector('[part="language-name"]')!.textContent!.trim() === name(code),
  )!;

it.each([
  ["ca-ES", "Traduccions", "Ajustos del local → Idiomes"],
  ["ca-ES-valencia", "Traduccions", "Ajustos del local → Idiomes"],
  [
    "gl-ES",
    galicianLanguageSettings["content_languages.title"],
    galicianLanguageSettings["content_languages.settings_link"],
  ],
])("links from Translations to the Languages tab in %s", async (locale, title, link) => {
  setLocale(locale);
  const el = await mount(api());
  el.canViewVenue = true;
  await flush(el);
  expect(q(el, "h1")?.textContent).toBe(title);
  expect(q(el, "[data-test=venue-languages-link]")?.textContent?.trim()).toBe(link);
});

it("names the venue's translation languages in Galician", async () => {
  setLocale("gl-ES");
  const el = await mount(api());
  const { names } = installedContentLanguagePresentation();
  expect(shown(el)).toEqual(
    expect.arrayContaining(
      CONFIG.languages.map((code) => capitaliseFirst(names[code]!.gl!, "gl-ES")),
    ),
  );
});

describe("required content languages", () => {
  it("marks required languages and keeps their translation actions", async () => {
    const el = await mount(
      api({
        getContentLanguages: vi
          .fn()
          .mockResolvedValue({ defaultLanguage: "ca", languages: ["ca", "es", "en"] }),
        getContentLanguageRules: vi.fn().mockResolvedValue(BARCELONA),
      }),
    );
    for (const code of ["ca", "es"]) {
      expect(
        rowOf(el, code).querySelector("td:last-child wt-icon[name=chevron-right]"),
      ).not.toBeNull();
    }
    expect(rowOf(el, "ca").textContent).not.toContain(t("content_languages.required"));
    expect(rowOf(el, "es").textContent).toContain(t("content_languages.required"));
    expect(rowOf(el, "en").textContent).not.toContain(t("content_languages.required"));
  });

  it("shows a loading status until the rules arrive", async () => {
    const el = await mount(api({ getContentLanguageRules: vi.fn(() => new Promise(() => {})) }));
    await vi.waitFor(() => expect(q(el, "wt-placeholder")).not.toBeNull());
    expect(q(el, "[data-test=languages]")).toBeNull();
  });

  it("still reports a failed read of the rules when the languages arrive after it", async () => {
    const el = await mount(
      api({
        getContentLanguageRules: vi.fn().mockRejectedValue(new Error("offline")),
        getContentLanguages: vi.fn(
          () => new Promise((resolve) => setTimeout(() => resolve(CONFIG), 50)),
        ),
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    await el.updateComplete;
    expect(q(el, "[role=alert]")?.textContent?.trim()).toBe(t("content_languages.load_error"));
    expect(q(el, "[role=status]")?.textContent?.trim() ?? "").toBe("");
  });

  it("reports a failed read of the rules and shows the languages once a retry succeeds", async () => {
    const client = api({
      getContentLanguageRules: vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(BARCELONA),
    });
    const el = await mount(client);
    expect(q(el, "[role=alert]")!.textContent!.trim()).toBe(t("content_languages.load_error"));
    expect(q(el, "[data-test=languages]")).toBeNull();
    q(el, "[data-first-read-retry]")!.click();
    await flush(el);
    expect(q(el, "[role=alert]")).toBeNull();
    expect(shown(el)).toEqual(["Catalán", "Alemán", "Inglés"]);
  });
});

describe("content languages after the server comes back", () => {
  const down = { code: "connection.failed" };

  it("reads the languages a failed first read of the rules never asked for once the server answers again", async () => {
    setLocale("es-ES");
    const client = Object.assign(
      api({
        getContentLanguageRules: vi.fn().mockRejectedValue(down),
        getContentLanguages: vi
          .fn()
          .mockResolvedValue({ ...CONFIG, languages: [...CONFIG.languages, "es"] }),
      }),
      { liveData: new LiveData() },
    );
    const el = await mount(client);
    await vi.waitFor(() =>
      expect(q(el, '[data-stage="unreachable"] [role=alert]')?.textContent?.trim()).toBe(
        readStateCopy("es-ES").unreachable,
      ),
    );
    expect(client.getContentLanguages).not.toHaveBeenCalled();
    vi.mocked(client.getContentLanguageRules).mockResolvedValue(BARCELONA);
    client.liveData.refresh();
    await vi.waitFor(() => expect(shown(el)).toEqual(["Catalán", "Alemán", "Español", "Inglés"]));
    expect(q(el, "[role=alert]")).toBeNull();
    expect(rowOf(el, "es").textContent).toContain(t("content_languages.required"));
  });

  it("reads the languages again when reattached while the rules' read fails, once it succeeds", async () => {
    const client = Object.assign(api(), { liveData: new LiveData() });
    const { el, host } = await mountWidget<ContentLanguagesScreen>(
      "dashboard-content-languages-screen",
      { api: client },
    );
    await vi.waitFor(() => expect(client.getContentLanguages).toHaveBeenCalledOnce());
    el.remove();
    vi.mocked(client.getContentLanguageRules).mockRejectedValueOnce(down);
    host.appendChild(el);
    await vi.waitFor(() =>
      expect(q(el, '[data-stage="unreachable"] [role=alert]')?.textContent?.trim()).toBe(
        readStateCopy("es-ES").unreachable,
      ),
    );
    client.liveData.refresh();
    await vi.waitFor(() => expect(client.getContentLanguages).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(q(el, "[role=alert]")).toBeNull());
  });

  it("shows the missing translations once the server answers again", async () => {
    const client = Object.assign(
      api({ getContentTranslationGaps: vi.fn().mockRejectedValue(down) }),
      { liveData: new LiveData() },
    );
    const el = await mount(client);
    const connection = () => q(el, '[data-stage="unreachable"] [role="alert"]');
    await vi.waitFor(() =>
      expect(connection()?.textContent?.trim()).toBe(readStateCopy("es-ES").unreachable),
    );
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
    for (const row of rows(el)) expect(row.textContent).not.toContain(t("content_gaps.load_error"));
    vi.mocked(client.getContentTranslationGaps).mockResolvedValue([]);
    client.liveData.refresh();
    await vi.waitFor(() => expect(connection()).toBeNull());
    expect(q(el, "[data-test=gaps-loading]")).toBeNull();
  });
});

describe("content languages screen", () => {
  it("lists the default first, then the others alphabetically by their Spanish names, each starting with a capital", async () => {
    const el = await mount(api());
    expect(q(el, "h1")!.textContent).toBe(t("content_languages.title"));
    expect(el.shadowRoot!.textContent).toContain("tu idioma principal");
    expect(shown(el)).toEqual(["Catalán", "Alemán", "Inglés"]);
    expect(rows(el)[0]!.textContent).toContain(t("content_languages.default"));
    expect(rows(el)[1]!.textContent).not.toContain(t("content_languages.default"));
  });

  it("sorts the other languages by their English names in English", async () => {
    setLocale("en-GB");
    const el = await mount(api());
    expect(q(el, "[slot=intro]")!.textContent!.trim()).toBe(
      "A blank name shows in Catalan, your main language.",
    );
    expect(shown(el)).toEqual(["Catalan", "English", "German"]);
  });

  it("marks language rows that only open All names", async () => {
    const el = await mount(api());
    expect(q(el, "[data-test=add-language]")).toBeNull();
    for (const code of ["ca", "de", "en"]) {
      const row = rowOf(el, code);
      expect(row.querySelectorAll("wt-button")).toHaveLength(0);
      const marker = row.querySelector('td:last-child wt-icon[name="chevron-right"]');
      expect(marker?.closest("td")?.querySelector("a")?.getAttribute("href")).toBe(
        `/translations/language/${code}`,
      );
    }
  });

  it("uses the shared table separators and shows each name in bold", async () => {
    const el = await mount(api());
    const [first, ...others] = rows(el);
    expect(getComputedStyle(first!.querySelector("td")!).borderBottomStyle).toBe("solid");
    for (const row of others.slice(0, -1))
      expect(getComputedStyle(row.querySelector("td")!).borderBottomStyle).toBe("solid");
    expect(getComputedStyle(others.at(-1)!.querySelector("td")!).borderBottomStyle).toBe("none");
    const bold = getComputedStyle(el).getPropertyValue("--wt-font-weight-bold").trim();
    for (const row of rows(el)) {
      expect(getComputedStyle(row.querySelector('[part="language-name"]')!).fontWeight).toBe(bold);
    }
  });

  it("keeps each row's chevron on screen at phone width", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(390, 800);
    try {
      const el = await mount(api());
      const edge = document.documentElement.clientWidth;
      const table = q(el, "[data-test=languages]")!;
      const markers = table.shadowRoot!.querySelectorAll(
        'td:last-child wt-icon[name="chevron-right"]',
      );
      expect(markers).toHaveLength(3);
      for (const marker of markers) {
        const box = marker.getBoundingClientRect();
        expect(box.left, marker.closest("tr")?.dataset.rowKey).toBeGreaterThanOrEqual(0);
        expect(box.right, marker.closest("tr")?.dataset.rowKey).toBeLessThanOrEqual(edge);
      }
    } finally {
      await page.viewport(width, height);
    }
  });

  it("shows a loading status before the languages arrive", async () => {
    const el = await mount(api({ getContentLanguages: vi.fn(() => new Promise(() => {})) }));
    await vi.waitFor(() => expect(q(el, "wt-placeholder")).not.toBeNull());
    expect(q(el, "[data-test=languages]")).toBeNull();
  });

  it("follows a change made elsewhere", async () => {
    const liveData = new LiveData();
    const client = Object.assign(api(), { liveData });
    const el = await mount(client);
    vi.mocked(client.getContentLanguages).mockResolvedValue({
      defaultLanguage: "en",
      languages: ["en"],
    });
    liveData.invalidate([{ type: "settings.venue" }]);
    await vi.waitFor(() => expect(shown(el)).toEqual([name("en")]));
    expect(rows(el)[0]!.textContent).toContain(t("content_languages.default"));
  });

  it("reports a failed read and shows the languages once a retry succeeds", async () => {
    const client = api({
      getContentLanguages: vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(CONFIG),
    });
    const el = await mount(client);
    expect(q(el, "[role=alert]")!.textContent!.trim()).toBe(t("content_languages.load_error"));
    expect(q(el, "[data-test=languages]")).toBeNull();
    q(el, "[data-first-read-retry]")!.click();
    await flush(el);
    expect(q(el, "[role=alert]")).toBeNull();
    expect(shown(el)).toEqual(["Catalán", "Alemán", "Inglés"]);
  });

  it("keeps opening a listed language when a refresh fails", async () => {
    setLocale("es-ES");
    const liveData = new LiveData();
    const client = Object.assign(api(), { liveData });
    const el = await mount(client);
    vi.mocked(client.getContentLanguages).mockRejectedValue(new Error("offline"));
    liveData.invalidate([{ type: "settings.venue" }]);
    await vi.waitFor(() =>
      expect(q(el, "[role=alert]")?.textContent?.trim()).toBe(t("content_languages.load_error")),
    );
    expect(shown(el)).toEqual(["Catalán", "Alemán", "Inglés"]);
    rowLink(el, "en").click();
    await vi.waitFor(() => expect(translations(el).open).toBe(true));
    expect(translations(el).language).toBe("en");
  });
});

it("shows the main and required languages, and warns above the rows about missing names", async () => {
  setLocale("en-GB");
  const el = await mount(
    api({
      getContentLanguages: vi.fn().mockResolvedValue({
        defaultLanguage: "en",
        languages: ["en", "en-GB", "ca"],
      }),
      getContentLanguageRules: vi.fn().mockResolvedValue({
        required: ["en", "ca"],
        official: OFFICIAL,
        requiredNote: {
          area: { en: "Catalonia", es: "Cataluña" },
          reason: { en: "Required for menus.", es: "Obligatorio para las cartas." },
        },
      }),
      getContentTranslationGaps: vi.fn().mockResolvedValue([
        { language: "en", count: 1 },
        { language: "ca", count: 2 },
      ]),
    }),
  );
  expect(q(el, "h1")!.textContent).toBe("Translations");
  expect(rows(el)[0]!.textContent).toContain("Main language");
  expect(rows(el)[1]!.textContent).toContain("Required in Catalonia");
  expect(el.shadowRoot!.querySelector("[data-test=required-gaps-en]")).toBeNull();
  expect(q(el, "[data-test=missing-translations-en]")!.textContent!.trim()).toBe("1 missing");
  expect(el.shadowRoot!.querySelector('[role="note"]')?.textContent).toContain(
    "Catalan is required in Catalonia and 2 names have no Catalan yet.",
  );
  expect(rows(el)[2]!.textContent).toContain("Blank names use English");
  expect(q(el, "[data-test=missing-translations-en-GB]")).toBeNull();
  const openAll = rowOf(el, "en").querySelector('td:last-child [part="row-link-chevron"]');
  expect(openAll?.closest("td")?.querySelector("a")?.getAttribute("href")).toBe(
    "/translations/language/en",
  );
  expect(q(el, "[data-test=missing-translations-ca]")!.textContent!.trim()).toBe("2 missing");
});

it("links back to the Languages card only when the session may view Venue settings", async () => {
  const el = await mount(api());
  expect(q(el, "[data-test=venue-languages-link]")).toBeNull();
  Object.assign(el, { canViewVenue: true });
  await flush(el);
  const link = q(el, "[data-test=venue-languages-link]")!;
  expect(link.getAttribute("href")).toBe("/venue-settings/view/languages");
  const push = vi.spyOn(history, "pushState").mockImplementation(() => {});
  onTestFinished(() => push.mockRestore());
  const handledByApp: boolean[] = [];
  link.addEventListener("click", (event) => {
    handledByApp.push(event.defaultPrevented);
    event.preventDefault();
  });
  link.dispatchEvent(new MouseEvent("click", { cancelable: true, ctrlKey: true }));
  expect(handledByApp).toEqual([false]);
  expect(push).not.toHaveBeenCalled();

  link.click();
  expect(handledByApp).toEqual([false, true]);
  expect(push).toHaveBeenCalledTimes(1);
  expect(new URL(String(push.mock.calls[0]![2])).pathname).toBe("/venue-settings/view/languages");
});

it("shows completeness only from a successful report and refreshes the language rows live", async () => {
  const liveData = new LiveData();
  const client = api({
    liveData,
    getContentTranslationGaps: vi.fn().mockResolvedValue([
      { language: "ca", count: 0 },
      {
        language: "en",
        count: 1,
      },
    ]),
  });
  const el = await mount(client);
  const completeness = () =>
    rows(el)
      .find(
        (row) => row.querySelector('[part="language-name"]')!.textContent!.trim() === name("en"),
      )!
      .querySelector("td:nth-child(2)")!
      .textContent!.trim();
  expect(completeness()).toBe(t("content_gaps.count").replace("{count}", "1"));
  vi.mocked(client.getContentTranslationGaps).mockRejectedValueOnce(new Error("offline"));
  liveData.invalidate([{ type: "products" }]);
  await vi.waitFor(() =>
    expect(q(el, "[data-test=gaps-error]")?.textContent).toContain(t("content_gaps.load_error")),
  );
  expect(completeness()).toBe("");
  expect(q(el, "[data-test=gaps-error]")!.getBoundingClientRect().bottom).toBeLessThan(
    q(el, "wt-data-table")!.getBoundingClientRect().top,
  );
  vi.mocked(client.getContentTranslationGaps).mockResolvedValue([{ language: "en", count: 0 }]);
  liveData.invalidate([{ type: "products" }]);
  await vi.waitFor(() => expect(completeness()).toBe(t("content_gaps.none")));
});

const translations = (el: ContentLanguagesScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["dashboard-content-translations-dialog"]>(
    "dashboard-content-translations-dialog",
  )!;
const translationModal = (el: ContentLanguagesScreen) =>
  translations(el).shadowRoot!.querySelector("wt-modal")!;

it("opens fresh translation fields for a language just added", async () => {
  setLocale("es-ES");
  let config = CONFIG;
  const client = api({
    getContentLanguages: vi.fn(async () => config),
    liveData: new LiveData(),
    getContentTranslationGaps: vi.fn(async () =>
      config.languages.map((language) => ({
        language,
        count: language === "fr" ? 1 : 0,
      })),
    ),
    getContentSuggestions: vi.fn(async () => ({
      config: { defaultLanguage: "en", languages: ["en", "es", "fr", "ca"] },
      required: [],
      configuration: "suggestion-config",
      run: null,
      suggestions: [],
      next: null,
      service: "not_connected" as const,
      cloudOrigin: null,
    })),
    getContentTranslationReferences: vi.fn().mockResolvedValue([{ kind: "product", id: "cheese" }]),
    getContentTranslationTargets: vi.fn(
      async (query: TranslationQuery): Promise<TranslationItemPage> => ({
        config,
        required: [],
        configuration: "suggestion-config",
        next: null,
        total: 1,
        rows: [
          {
            kind: "product",
            id: "cheese",
            name: "STAFF Cheese",
            owners: { kind: "product", parentId: null },
            cells: query.languages.map((language): TranslationCell => ({
              kind: "product",
              id: "cheese",
              language,
              field: "name",
              owners: { kind: "product", parentId: null },
              text: language === "ca" ? "Formatge" : null,
              inheritedText: null,
              effectiveText: null,
              defaultText: "Formatge",
              inheritedDefaultText: null,
              effectiveDefaultText: "Formatge",
              expected: "fresh-fr",
              staffText: "STAFF Cheese",
              eligible: true,
              unavailableReason: null,
            })),
          },
        ],
      }),
    ),
  });
  const el = await mount(client);
  config = { ...CONFIG, languages: [...CONFIG.languages, "fr"] };
  client.liveData.invalidate([{ type: "settings.venue" }]);
  await vi.waitFor(() => expect(q(el, "[data-test=missing-translations-fr]")).not.toBeNull());
  q(el, "[data-test=missing-translations-fr]")!.click();
  await flush(el);
  await vi.waitFor(() =>
    expect(
      translations(el).shadowRoot!.querySelector("dashboard-content-translation-window"),
    ).not.toBeNull(),
  );
  const table = translations(el).shadowRoot!.querySelector("dashboard-content-translation-window")!;
  await table.updateComplete;
  expect(translationModal(el).heading).toBe("Revisar traducciones");
  const dialog = translations(el).shadowRoot!;
  const languages = dialog.querySelector("wt-combobox[multiple]")!;
  expect(languages).toHaveProperty("values", ["fr"]);
  expect(dialog.querySelector("[name=show]")).toHaveProperty("value", "missing");
  const fields = table.shadowRoot!;
  expect(fields.querySelector('wt-input[lang="ca"]')).toHaveProperty("value", "Formatge");
  expect(fields.querySelector('wt-input[lang="de"]')).toBeNull();
  const field = table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    "[name=translation-product-cheese-fr-name]",
  );
  expect(field).not.toBeNull();
  expect(field!.value).toBe("");
  expect(field!.getAttribute("lang")).toBe("fr");
  expect(table.shadowRoot!.textContent).toContain("STAFF Cheese");
  expect(field!.inherited?.value).toBe("Formatge");
  expect(field!.placeholder).toBe("");
  languages.dispatchEvent(new CustomEvent("wt-change", { detail: { values: ["fr", "de"] } }));
  await vi.waitFor(() => {
    const current = dialog.querySelector("dashboard-content-translation-window");
    expect(current?.shadowRoot?.querySelector('wt-input[lang="de"]')).toBeTruthy();
  });
});

it("starts the missing list only on demand and keeps its filters when empty", async () => {
  setLocale("es-ES");
  const client = api({
    getContentTranslationGaps: vi.fn().mockResolvedValue([{ language: "en", count: 1 }]),
  });
  const el = await mount(client);
  expect(client.getContentTranslationReferences).not.toHaveBeenCalled();
  expect(translations(el).open).toBe(false);
  expect(client.getContentTranslationTargets).not.toHaveBeenCalled();
  q(el, "[data-test=missing-translations-en]")!.click();
  await flush(el);
  await vi.waitFor(() =>
    expect(client.getContentTranslationReferences).toHaveBeenCalledExactlyOnceWith({
      languages: ["en"],
      show: "missing",
    }),
  );
  expect(translations(el).open).toBe(true);
  expect(translations(el).language).toBe("en");
  expect(translationModal(el).heading).toBe("Revisar traducciones");
  const languages = translations(el).shadowRoot!.querySelector("wt-combobox[multiple]")!;
  expect(languages).toHaveProperty("values", ["en"]);
  languages.dispatchEvent(new CustomEvent("wt-change", { detail: { values: ["de"] } }));
  await vi.waitFor(() =>
    expect(client.getContentTranslationReferences).toHaveBeenLastCalledWith({
      languages: ["de"],
      show: "missing",
    }),
  );
  expect(translations(el).shadowRoot!.querySelector("[data-test=complete]")).not.toBeNull();
  expect(languages.isConnected).toBe(true);
  translationModal(el).dispatchEvent(
    new CustomEvent("wt-close", { bubbles: true, composed: true }),
  );
  await flush(el);
  expect(translations(el).open).toBe(false);
});

it("opens All names when Edit all is pressed on a complete language", async () => {
  const client = api({
    getContentTranslationGaps: vi.fn().mockResolvedValue([{ language: "en", count: 0 }]),
  });
  const el = await mount(client);
  rowLink(el, "en").click();
  await vi.waitFor(() =>
    expect(client.getContentTranslationReferences).toHaveBeenCalledWith({
      languages: ["en"],
      show: "everything",
    }),
  );
  expect(translations(el).language).toBe("en");
});

it("keeps unknown counts and hides Save when the chosen language has become complete", async () => {
  const el = await mount(
    api({
      getContentTranslationGaps: vi.fn().mockResolvedValue([{ language: "en", count: 1 }]),
    }),
  );
  expect(rows(el)[0]!.querySelector("td:nth-child(2)")!.textContent!.trim()).toBe(
    t("content_gaps.loading"),
  );
  q(el, "[data-test=missing-translations-en]")!.click();
  await flush(el);
  expect(translations(el).open).toBe(true);
  await vi.waitFor(() =>
    expect(translations(el).shadowRoot!.querySelector("[data-test=complete]")).not.toBeNull(),
  );
  expect(translations(el).shadowRoot!.querySelector("[data-test=save]")).toBeNull();
  expect(translations(el).shadowRoot!.querySelector("[name=show]")).toHaveProperty(
    "value",
    "missing",
  );
  const closed = new Promise((resolve) =>
    translationModal(el).addEventListener("wt-close", resolve, { once: true }),
  );
  translations(el).shadowRoot!.querySelector<HTMLElement>("[data-test=close]")!.click();
  await closed;
  await vi.waitFor(() => expect(translations(el).open).toBe(false));
});

it("reopens for another language without keeping the preceding language's fields", async () => {
  setLocale("es-ES");
  const client = api();
  const el = await mount(client);
  rowLink(el, "en").click();
  await flush(el);
  const closed = new Promise((resolve) =>
    translationModal(el).addEventListener("wt-close", resolve, { once: true }),
  );
  translations(el).shadowRoot!.querySelector<HTMLElement>("[data-test=close]")!.click();
  await closed;
  await vi.waitFor(() => expect(location.pathname).toBe("/translations"));
  expect(translations(el).open).toBe(false);
  rowLink(el, "de").click();
  await flush(el);
  expect(translations(el).language).toBe("de");
  expect(translationModal(el).heading).toBe("Revisar traducciones");
  expect(translations(el).shadowRoot!.querySelector("wt-combobox[multiple]")).toHaveProperty(
    "values",
    ["de"],
  );
  expect(translations(el).shadowRoot!.querySelector("[name=show]")).toHaveProperty(
    "value",
    "everything",
  );
  expect(client.getContentTranslationReferences).toHaveBeenNthCalledWith(2, {
    languages: ["de"],
    show: "everything",
  });
});

it("opens the chosen language's target read while completeness is still loading", async () => {
  setLocale("es-ES");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { el } = await mountWidget<ContentLanguagesScreen>("dashboard-content-languages-screen", {
    api: api({ getContentTranslationGaps: vi.fn(() => new Promise(() => {})) }),
  });
  await vi.advanceTimersByTimeAsync(300);
  expect(
    rows(el)[0]!.querySelector("wt-placeholder")!.getBoundingClientRect().height,
  ).toBeGreaterThan(0);
  await vi.advanceTimersByTimeAsync(4700);
  expect(q(el, "[data-stage=waiting]")?.textContent).toContain(readStateCopy("es-ES").waiting);
  expect(q(el, "[data-stage=waiting]")!.getBoundingClientRect().bottom).toBeLessThan(
    q(el, "wt-data-table")!.getBoundingClientRect().top,
  );
  vi.useRealTimers();
  rowLink(el, "de").click();
  await flush(el);
  expect(translations(el).open).toBe(true);
  expect(translations(el).language).toBe("de");
  expect(translationModal(el).heading).toBe("Revisar traducciones");
  expect(translations(el).shadowRoot!.querySelector("wt-combobox[multiple]")).toHaveProperty(
    "values",
    ["de"],
  );
  expect(translations(el).shadowRoot!.querySelector("[name=show]")).toHaveProperty(
    "value",
    "everything",
  );
});

it.each(["es-ES", "en-GB"])(
  "keeps regional required-name warnings and clears only the recovered report's error in %s",
  async (locale) => {
    setLocale(locale);
    const liveData = new LiveData();
    const client = api({
      liveData,
      getContentLanguages: vi
        .fn()
        .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "ca", "en"] }),
      getContentLanguageRules: vi.fn().mockResolvedValue(BARCELONA),
      getContentTranslationGaps: vi.fn().mockResolvedValue([
        { language: "es", count: 0 },
        {
          language: "ca",
          count: 1,
        },
        { language: "en", count: 0 },
      ]),
    });
    const el = await mount(client);
    const warning = () => q(el, "[data-test=required-gaps-ca]");
    expect(warning()!.getAttribute("role")).toBe("note");
    expect(warning()!.textContent!.trim()).toBe(
      t("content_gaps.required_warning_one").replace(
        "{language}",
        new Intl.DisplayNames([locale], { type: "language" }).of("ca")!,
      ),
    );
    vi.mocked(client.getContentTranslationGaps).mockRejectedValueOnce(new Error("offline"));
    liveData.invalidate([{ type: "products" }]);
    await vi.waitFor(() => expect(q(el, "[data-test=gaps-error]")).not.toBeNull());
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
    expect(warning()).toBeNull();
    vi.mocked(client.getContentTranslationGaps).mockResolvedValue([
      { language: "es", count: 0 },
      { language: "ca", count: 0 },
      { language: "en", count: 0 },
    ]);
    q(el, "[data-test=gaps-error] [data-first-read-retry]")!.click();
    await flush(el);
    expect(q(el, "[data-test=gaps-error]")).toBeNull();
    expect(warning()).toBeNull();
    expect(rowOf(el, "ca").querySelector("td:nth-child(2)")!.textContent!.trim()).toBe(
      t("content_gaps.none"),
    );
  },
);

it("reports the initial completeness failure without blocking languages or selected targets", async () => {
  const client = api({
    getContentTranslationGaps: vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue([{ language: "ca", count: 0 }]),
  });
  const el = await mount(client);
  expect(q(el, "[data-test=gaps-error]")).not.toBeNull();
  expect(shown(el)).toEqual(["Catalán", "Alemán", "Inglés"]);
  rowLink(el, "ca").click();
  await flush(el);
  expect(translations(el).open).toBe(true);
  q(el, "[data-test=gaps-error] [data-first-read-retry]")!.click();
  await flush(el);
  expect(q(el, "[data-test=gaps-error]")).toBeNull();
});

it("closes a saved editor before the report refresh fails, keeping the failure on the screen", async () => {
  const client = api();
  const el = await mount(client);
  rowLink(el, "ca").click();
  await flush(el);
  vi.mocked(client.getContentTranslationGaps).mockRejectedValue(new Error("offline"));
  translations(el).open = false;
  translations(el).dispatchEvent(
    new CustomEvent("translations-saved", { detail: { saved: [] }, bubbles: true, composed: true }),
  );
  await vi.waitFor(() => expect(q(el, "[data-test=gaps-error]")).not.toBeNull());
  expect(translations(el).open).toBe(false);
  expect(translationModal(el).open).toBe(false);
});

it("last Save in Everything stays on the item through a failed count refresh", async () => {
  const cell: TranslationCell = {
    kind: "product",
    id: "dish",
    language: "ca",
    field: "name",
    owners: { kind: "product", parentId: null },
    text: null,
    inheritedText: null,
    effectiveText: null,
    defaultText: null,
    inheritedDefaultText: null,
    effectiveDefaultText: null,
    expected: "baseline",
    staffText: "STAFF Soup",
    eligible: true,
    unavailableReason: null,
  };
  const row = {
    kind: "product",
    id: "dish",
    name: "STAFF Soup",
    owners: { kind: "product", parentId: null },
    cells: [cell],
  };
  const client = api({
    getContentTranslationReferences: vi.fn().mockResolvedValue([{ kind: "product", id: "dish" }]),
    saveContentTranslations: vi.fn(async () => ({
      saved: [{ ...cell, text: "Soup", effectiveText: "Soup", expected: "saved" }],
    })),
    getContentSuggestions: vi.fn(async () => ({
      config: { defaultLanguage: "en", languages: ["en", "es", "fr", "ca"] },
      required: [],
      configuration: "suggestion-config",
      run: null,
      suggestions: [],
      next: null,
      service: "not_connected" as const,
      cloudOrigin: null,
    })),
    getContentTranslationTargets: vi.fn().mockResolvedValue({
      configuration: "suggestion-config",
      config: CONFIG,
      required: [],
      rows: [row],
      total: 1,
      next: null,
    }),
  });
  const el = await mount(client);
  rowLink(el, "ca").click();
  await flush(el);
  const form = translations(el);
  const table = form.shadowRoot!.querySelector("dashboard-content-translation-window")!;
  await table.updateComplete;
  table
    .shadowRoot!.querySelector("[name=translation-product-dish-ca-name]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "Soup" }, bubbles: true, composed: true }),
    );
  await form.updateComplete;
  vi.mocked(client.getContentTranslationGaps).mockRejectedValue(new Error("offline"));
  const reviewed = vi.fn();
  form.addEventListener("translation-reviewed", reviewed);
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await vi.waitFor(() => expect(q(el, "[data-test=gaps-error]")).not.toBeNull());
  expect(location.pathname).toBe("/translations/language/ca");
  expect(reviewed).toHaveBeenCalledOnce();
  expect(form.open).toBe(true);
  expect(translationModal(el).open).toBe(true);
  expect(client.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
    edits: [
      {
        kind: "product",
        id: "dish",
        language: "ca",
        field: "name",
        expected: "baseline",
        text: "Soup",
      },
    ],
  });
});

describe("Valencian names on the content languages screen", () => {
  it.each([
    ["en-GB", "Valencian"],
    ["es-ES", "Valenciano"],
  ])("names the separate enabled language in %s", async (locale, label) => {
    setLocale(locale);
    const el = await mount(
      api({
        getContentLanguages: vi.fn().mockResolvedValue({
          defaultLanguage: "ca-ES-valencia",
          languages: ["ca-ES-valencia", "ca", "es"],
        }),
      }),
    );
    expect(shown(el)).toContain(label);
    expect(shown(el)).toContain(locale === "es-ES" ? "Catalán" : "Catalan");
  });
});

it("puts a language tag holding a replacement pattern into its required-translation warning as written", async () => {
  const language = "x-$&";

  const el = await mount(
    api({
      getContentLanguages: vi
        .fn()
        .mockResolvedValue({ defaultLanguage: "es", languages: ["es", language] }),
      getContentLanguageRules: vi
        .fn()
        .mockResolvedValue({ required: [language], official: ["es"] }),
      getContentTranslationGaps: vi.fn().mockResolvedValue([{ language, count: 2 }]),
    }),
  );
  await vi.waitFor(() => expect(q(el, `[data-test="required-gaps-${language}"]`)).not.toBeNull());
  expect(q(el, `[data-test="required-gaps-${language}"]`)!.textContent!.trim()).toBe(
    t("content_gaps.required_warning")
      .split("{count}")
      .map((part) => part.split("{language}").join(language))
      .join("2"),
  );
});

it.each([
  ["en-GB", "Valencian"],
  ["es-ES", "valenciano"],
])("names Valencian in its required-translation warning in %s", async (locale, name) => {
  setLocale(locale);
  const language = "ca-ES-valencia";
  const el = await mount(
    api({
      getContentLanguages: vi
        .fn()
        .mockResolvedValue({ defaultLanguage: language, languages: [language, "es"] }),
      getContentLanguageRules: vi
        .fn()
        .mockResolvedValue({ required: [language], official: [language, "es"] }),
      getContentTranslationGaps: vi.fn().mockResolvedValue([
        {
          language,
          count: 1,
        },
      ]),
    }),
  );
  await vi.waitFor(() => expect(q(el, `[data-test="required-gaps-${language}"]`)).not.toBeNull());
  expect(q(el, `[data-test="required-gaps-${language}"]`)!.textContent!.trim()).toBe(
    t("content_gaps.required_warning_one").replace("{language}", name),
  );
});

it("opens All names for the exact regional version from its row link", async () => {
  setLocale("en-GB");
  const client = api({
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "ca", languages: ["ca", "en", "en-GB"] }),
  });
  const el = await mount(client);
  const regional = rows(el).find((row) => row.textContent!.includes("English (United Kingdom)"))!;
  expect(regional.textContent).toContain("Blank names use English");
  const marker = regional.querySelector('td:last-child wt-icon[name="chevron-right"]');
  const endLink = marker?.closest("td")?.querySelector("a");
  expect(endLink?.getAttribute("href")).toBe("/translations/language/en-GB");
  await userEvent.click(endLink!);
  await vi.waitFor(() =>
    expect(client.getContentTranslationReferences).toHaveBeenCalledWith({
      languages: ["en-GB"],
      show: "everything",
    }),
  );
  expect(translations(el).language).toBe("en-GB");
});

describe.each([1280, 390])("a language row at %i px", (width) => {
  async function mountAt() {
    await page.viewport(width, 900);
    const client = api({
      getContentTranslationGaps: vi.fn().mockResolvedValue([
        { language: "en", count: 0 },
        { language: "de", count: 3 },
      ]),
    });
    const el = await mount(client);
    const table = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
      "wt-data-table[data-test=languages]",
    )!;
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
    await table.updateComplete;
    return { client, el, table };
  }

  it("opens All names from the row's single link and returns focus on close", async () => {
    const { client, el, table } = await mountAt();
    // Stands in for a browser that does not focus a clicked button: the dialog then has nothing of its own to return to.
    table.shadowRoot!.addEventListener("mousedown", (event) => event.preventDefault(), {
      capture: true,
    });
    const { button: opener, click } = await rowBlankSpot(
      rowOf(el, "en").querySelector("td:first-child")!,
    );
    expect(opener.getAttribute("href")).toBe("/translations/language/en");
    expect(opener.getAttribute("aria-label")).toBe(
      `${t("content_languages.edit_all")}: ${name("en")}`,
    );
    const target = table as unknown as { rowClick: (...args: unknown[]) => void };
    const opens = vi.fn(target.rowClick);
    target.rowClick = opens;
    await click();
    expect(opens).toHaveBeenCalledOnce();
    await vi.waitFor(() =>
      expect(client.getContentTranslationReferences).toHaveBeenCalledExactlyOnceWith({
        languages: ["en"],
        show: "everything",
      }),
    );
    expect(translations(el).open).toBe(true);
    expect(translations(el).language).toBe("en");
    expect(location.pathname).toBe("/translations/language/en");
    expect(table.shadowRoot!.activeElement).not.toBe(opener);

    const modal = translationModal(el);
    const closed = new Promise((resolve) =>
      modal.addEventListener("wt-close", resolve, { once: true }),
    );
    await (modal as unknown as { requestClose(reason: string): Promise<boolean> }).requestClose(
      "cancel",
    );
    await closed;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await vi.waitFor(() => expect(location.pathname).toBe("/translations"));
    expect(translations(el).open).toBe(false);
    expect(table.shadowRoot!.activeElement).toBe(opener);
  });

  it("Missing translations opens only that language's missing names, not the row", async () => {
    const { client, el } = await mountAt();
    const missing = q(el, "[data-test=missing-translations-de]")!;
    expect(missing.shadowRoot!.querySelector("a")?.getAttribute("href")).toBe(
      "/translations/language/de/view/missing",
    );
    await userEvent.click(missing);
    await vi.waitFor(() =>
      expect(client.getContentTranslationReferences).toHaveBeenCalledExactlyOnceWith({
        languages: ["de"],
        show: "missing",
      }),
    );
    expect(translations(el).initialShow).toBe("missing");
    expect(location.pathname).toBe("/translations/language/de/view/missing");
  });
});

it("counts each language's out-of-date names in amber beside what is missing", async () => {
  setLocale("en-GB");
  const counts = [
    { language: "en", count: 0 },
    { language: "ca", count: 1, outOfDate: 2 },
    { language: "de", count: 1, missing: 0, outOfDate: 1 },
    { language: "en-GB", count: 0, outOfDate: 3 },
    { language: "fr", count: 1 },
  ];
  const languages = counts.map(({ language }) => language);
  const liveData = new LiveData();
  const client = api({
    liveData,
    getContentLanguages: vi.fn().mockResolvedValue({ defaultLanguage: "en", languages }),
    getContentTranslationGaps: vi.fn().mockResolvedValue(counts),
  });
  const el = await mount(client);
  const names = (code: string) =>
    q(el, `tr[data-row-key="${code}"]`)!
      .querySelector("td:nth-child(2)")!
      .textContent!.replace(/\s+/g, " ")
      .trim();
  expect(Object.fromEntries(languages.map((code) => [code, names(code)]))).toEqual({
    en: "Nothing missing",
    ca: "1 missing 2 out of date",
    de: "1 out of date",
    "en-GB": "Blank names use English 3 out of date",
    fr: "1 missing",
  });
  const amber = q(el, "[data-test=outdated-translations-ca]")!;
  const warning = document.createElement("span");
  warning.style.color = "var(--wt-color-warning)";
  el.shadowRoot!.append(warning);
  const colour = (element: Element) => getComputedStyle(element).color;
  expect(colour(amber.shadowRoot!.querySelector("a")!)).toBe(colour(warning));
  expect(amber.shadowRoot!.querySelector("a")!.getAttribute("aria-label")).toBe(
    "Catalan, 2 out of date",
  );
  const middle = (selector: string) => {
    const range = document.createRange();
    range.selectNodeContents(q(el, `tr[data-row-key="en-GB"] ${selector}`)!);
    const { top, height } = range.getBoundingClientRect();
    return top + height / 2;
  };
  expect(middle('[part="language-meta"]')).toBeCloseTo(middle("wt-button"), 0);
  vi.mocked(client.getContentTranslationGaps).mockRejectedValue(new Error("offline"));
  liveData.invalidate([{ type: "products" }]);
  await vi.waitFor(() => expect(q(el, "[data-test=gaps-error]")).not.toBeNull());
  expect(q(el, "[data-test^=outdated-translations-]")).toBeNull();
  expect(names("en-GB")).toBe("Blank names use English");
});

it.each([
  ["/translations/language/en", "everything"],
  ["/translations/language/en/view/missing", "missing"],
  ["/translations/language/en/view/outdated", "outdated"],
])("opens a copied address %s and clears it on close", async (path, show) => {
  history.replaceState(null, "", path);
  const client = api();
  const el = await mount(client);
  await vi.waitFor(() =>
    expect(client.getContentTranslationReferences).toHaveBeenCalledExactlyOnceWith({
      languages: ["en"],
      show,
    }),
  );
  const modal = translationModal(el);
  const closed = new Promise((resolve) =>
    modal.addEventListener("wt-close", resolve, { once: true }),
  );
  await modal.requestClose("cancel");
  await closed;
  expect(location.pathname).toBe("/translations");
  expect(translations(el).open).toBe(false);
});

it("keeps a copied address through a failed read and reports a language that is no longer enabled", async () => {
  setLocale("es-ES");
  const path = "/translations/language/fr/view/missing";
  history.replaceState(null, "", path);
  const el = await mount(
    api({
      getContentLanguages: vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(CONFIG),
    }),
  );
  expect(q(el, "[role=alert]")?.textContent?.trim()).toBe(t("content_languages.load_error"));
  expect(location.pathname).toBe(path);
  q(el, "[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(location.pathname).toBe("/translations"));
  const banner = () =>
    el.shadowRoot!.querySelector('[slot="row-refusal"] wt-banner') as
      HTMLElementTagNameMap["wt-banner"] | null;
  expect(banner()?.message).toBe("Este idioma ya no está disponible.");
  await page
    .elementLocator(banner()!)
    .getByRole("button", { name: t("action.close") })
    .click();
  await expect.poll(banner).toBeNull();
  expect(translations(el).open).toBe(false);
});

it("keeps an address until a fresh language list can resolve it", async () => {
  const liveData = new LiveData();
  const client = Object.assign(api(), { liveData });
  const el = await mount(client);
  vi.mocked(client.getContentLanguages).mockRejectedValue(new Error("offline"));
  liveData.invalidate([{ type: "settings.venue" }]);
  await vi.waitFor(() => expect(q(el, "[role=alert]")).not.toBeNull());

  const path = "/translations/language/fr";
  history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  await el.updateComplete;
  expect(location.pathname).toBe(path);
  expect(q(el, "wt-notice")).toBeNull();

  vi.mocked(client.getContentLanguages).mockResolvedValue({
    ...CONFIG,
    languages: [...CONFIG.languages, "fr"],
  });
  q(el, "[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(translations(el).open).toBe(true));
  expect(translations(el).language).toBe("fr");
});

it("separates failed suggestions from failed missing names", async () => {
  const liveData = new LiveData();
  const client = api({ liveData });
  const el = await mount(client);
  vi.mocked(client.getContentSuggestions).mockRejectedValue(new Error("suggestions"));
  vi.mocked(client.getContentTranslationGaps).mockRejectedValue(new Error("gaps"));
  liveData.refresh();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-failed]")).toHaveLength(2),
  );
  const [first, second] = el.shadowRoot!.querySelectorAll("[data-first-read-failed]");
  expect(second!.getBoundingClientRect().top - first!.getBoundingClientRect().bottom).toBe(12);
});

it("retries settings, counts and suggestions from the one visible connection panel", async () => {
  setLocale("en-GB");
  const liveData = new LiveData();
  const client = api({ liveData });
  const el = await mount(client);
  const suggestions = await client.getContentSuggestions({});
  vi.mocked(client.getContentSuggestions).mockRejectedValue({ code: "connection.timed_out" });
  const timeout = { code: "connection.timed_out" };
  vi.mocked(client.getContentLanguages).mockRejectedValue(timeout);
  vi.mocked(client.getContentTranslationGaps).mockRejectedValue(timeout);
  liveData.refresh();
  const connection = page.getByText("Can't reach the box.", { exact: true });
  await expect.poll(() => connection.elements()).toHaveLength(1);
  expect(el.shadowRoot!.querySelector("dashboard-content-suggestions-bar")!.error).toBe("");
  expect(shown(el)).toEqual(["Catalan", "English", "German"]);
  vi.mocked(client.getContentLanguages).mockResolvedValue({ ...CONFIG, languages: ["ca", "en"] });
  vi.mocked(client.getContentTranslationGaps).mockResolvedValue([{ language: "en", count: 0 }]);
  vi.mocked(client.getContentSuggestions).mockResolvedValue({ ...suggestions, service: "on" });
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect.poll(() => shown(el)).toEqual(["Catalan", "English"]);
  await expect.poll(() => rowOf(el, "en").textContent).toContain(t("content_gaps.none"));
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-content-suggestions-bar")!.service)
    .toBe("on");
  expect(connection.elements()).toHaveLength(0);
});

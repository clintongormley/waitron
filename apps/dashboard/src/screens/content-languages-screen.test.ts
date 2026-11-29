import { LiveData } from "@waitron/dashboard-kit";
import { capitaliseFirst, type ContentLanguageRules, type ContentLanguages } from "@waitron/shared";
import { page } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  TranslationCell,
  TranslationItemPage,
  TranslationQuery,
} from "@waitron/menu/src/content-translation-types.js";
import type { DashboardApi } from "../api/client.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./content-languages-screen.js";
import type { ContentLanguagesScreen } from "./content-languages-screen.js";

const CONFIG: ContentLanguages = { defaultLanguage: "ca", languages: ["ca", "en", "de"] };
const NO_RULES: ContentLanguageRules = { required: [], official: [] };

function api(overrides: Record<string, unknown> = {}): DashboardApi {
  return {
    getContentLanguages: vi.fn().mockResolvedValue(CONFIG),
    getContentLanguageRules: vi.fn().mockResolvedValue(NO_RULES),
    getContentTranslationGaps: vi.fn().mockResolvedValue([]),
    getContentSuggestions: vi.fn(async () => ({
      config: { defaultLanguage: "en", languages: ["en", "es", "fr", "ca"] },
      required: [],
      configuration: "suggestion-config",
      waitingFixes: 0,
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
    getReceiptLanguage: vi.fn().mockResolvedValue({
      language: "ca-ES",
      choices: ["es-ES", "ca-ES", "gl-ES", "eu-ES"],
      fixed: null,
    }),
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
const shown = (el: ContentLanguagesScreen) =>
  rows(el).map((row) => row.querySelector(".field-value")!.textContent!.trim());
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

afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

const OFFICIAL = ["es", "ca", "gl", "eu"];
const BARCELONA: ContentLanguageRules = { required: ["ca", "es"], official: OFFICIAL };
const rowOf = (el: ContentLanguagesScreen, code: string) =>
  rows(el).find((row) => row.querySelector(".field-value")!.textContent!.trim() === name(code))!;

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
      expect(rowOf(el, code).textContent).toContain(t("content_languages.required"));
      expect(q(el, "[data-test=edit-translations-" + code + "]")).not.toBeNull();
    }
    expect(rowOf(el, "en").textContent).not.toContain(t("content_languages.required"));
  });

  it("shows a loading status until the rules arrive", async () => {
    const el = await mount(api({ getContentLanguageRules: vi.fn(() => new Promise(() => {})) }));
    expect(q(el, "[role=status]")!.textContent!.trim()).toBe(t("content_languages.loading"));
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
    expect(q(el, "[role=status]")).toBeNull();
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
    q(el, "[data-test=retry]")!.click();
    await flush(el);
    expect(q(el, "[role=alert]")).toBeNull();
    expect(shown(el)).toEqual(["Catalán", "Alemán", "Inglés"]);
  });
});

describe("content languages after the server comes back", () => {
  const down = { code: "connection.failed" };

  it("reads the languages a failed first read of the rules never asked for once the server answers again", async () => {
    const client = Object.assign(
      api({ getContentLanguageRules: vi.fn().mockRejectedValue(down) }),
      { liveData: new LiveData() },
    );
    const el = await mount(client);
    await vi.waitFor(() =>
      expect(q(el, "[role=alert]")?.textContent?.trim()).toBe(t("content_languages.load_error")),
    );
    expect(client.getContentLanguages).not.toHaveBeenCalled();
    vi.mocked(client.getContentLanguageRules).mockResolvedValue(BARCELONA);
    client.liveData.refresh();
    await vi.waitFor(() => expect(shown(el)).toEqual(["Catalán", "Alemán", "Inglés"]));
    expect(q(el, "[role=alert]")).toBeNull();
    expect(rowOf(el, "ca").textContent).toContain(t("content_languages.required"));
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
      expect(q(el, "[role=alert]")?.textContent?.trim()).toBe(t("content_languages.load_error")),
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
    await vi.waitFor(() => expect(q(el, "[data-test=gaps-error]")).not.toBeNull());
    vi.mocked(client.getContentTranslationGaps).mockResolvedValue([]);
    client.liveData.refresh();
    await vi.waitFor(() => expect(q(el, "[data-test=gaps-error]")).toBeNull());
    expect(q(el, "[data-test=gaps-loading]")).toBeNull();
  });
});

describe("content languages screen", () => {
  it("lists the default first, then the others alphabetically by their Spanish names, each starting with a capital", async () => {
    const el = await mount(api());
    expect(q(el, "h1")!.textContent).toBe(t("content_languages.title"));
    expect(el.shadowRoot!.textContent).toContain(t("content_languages.help"));
    expect(shown(el)).toEqual(["Catalán", "Alemán", "Inglés"]);
    expect(rows(el)[0]!.textContent).toContain(t("content_languages.default"));
    expect(rows(el)[1]!.textContent).not.toContain(t("content_languages.default"));
  });

  it("sorts the other languages by their English names in English", async () => {
    setLocale("en-GB");
    const el = await mount(api());
    expect(shown(el)).toEqual(["Catalan", "English", "German"]);
  });

  it("keeps Edit translations and moves language-setting actions off the menu page", async () => {
    const el = await mount(api());
    expect(q(el, "[data-test=add-language]")).toBeNull();
    for (const [index, code] of [
      [0, "ca"],
      [1, "de"],
      [2, "en"],
    ] as const) {
      const buttons = [...rows(el)[index]!.querySelectorAll("wt-button")];
      expect(buttons.map((button) => button.dataset.test)).toEqual([`edit-translations-${code}`]);
      expect(buttons[0]!.textContent!.trim()).toBe(t("content_languages.edit_translations_dialog"));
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
      expect(getComputedStyle(row.querySelector(".field-value")!).fontWeight).toBe(bold);
    }
  });

  it("keeps each row's actions on screen at phone width", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(390, 800);
    try {
      const el = await mount(api());
      const edge = document.documentElement.clientWidth;
      for (const button of el.shadowRoot!.querySelectorAll("wt-button")) {
        const box = button.getBoundingClientRect();
        expect(box.left, button.dataset.test).toBeGreaterThanOrEqual(0);
        expect(box.right, button.dataset.test).toBeLessThanOrEqual(edge);
      }
    } finally {
      await page.viewport(width, height);
    }
  });

  it("shows a loading status before the languages arrive", async () => {
    const el = await mount(api({ getContentLanguages: vi.fn(() => new Promise(() => {})) }));
    expect(q(el, "[role=status]")!.textContent!.trim()).toBe(t("content_languages.loading"));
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
    q(el, "[data-test=retry]")!.click();
    await flush(el);
    expect(q(el, "[role=alert]")).toBeNull();
    expect(shown(el)).toEqual(["Catalán", "Alemán", "Inglés"]);
  });

  it("reports a failed refresh while keeping the languages it last read", async () => {
    const liveData = new LiveData();
    const client = Object.assign(api(), { liveData });
    const el = await mount(client);
    vi.mocked(client.getContentLanguages).mockRejectedValue(new Error("offline"));
    liveData.invalidate([{ type: "settings.venue" }]);
    await vi.waitFor(() =>
      expect(q(el, "[role=alert]")?.textContent?.trim()).toBe(t("content_languages.load_error")),
    );
    expect(shown(el)).toEqual(["Catalán", "Alemán", "Inglés"]);
  });
});

describe("receipt language warning", () => {
  const SPANISH_CATALAN: ContentLanguages = { defaultLanguage: "es", languages: ["es", "ca"] };
  const receiptIn = (language: string) =>
    vi
      .fn()
      .mockResolvedValue({ language, choices: OFFICIAL.map((code) => `${code}-ES`), fixed: null });
  const receiptWarning = (el: ContentLanguagesScreen) =>
    q(el, "[data-test=receipt-language-warning]");

  it("says receipts print in a language the content lacks, naming it and the default", async () => {
    setLocale("en-GB");
    const el = await mount(
      api({
        getContentLanguages: vi.fn().mockResolvedValue(SPANISH_CATALAN),
        getReceiptLanguage: receiptIn("gl-ES"),
      }),
    );
    expect(receiptWarning(el)!.getAttribute("role")).toBe("note");
    expect(receiptWarning(el)!.textContent!.trim()).toBe(
      "By default, receipts print in Galician, which is not one of your content languages. Product names on them print in Spanish, the default language.",
    );
  });

  it("goes when Galician is enabled in Venue settings", async () => {
    const liveData = new LiveData();
    const client = Object.assign(api({ getReceiptLanguage: receiptIn("gl-ES") }), { liveData });
    const el = await mount(client);
    expect(receiptWarning(el)).not.toBeNull();
    vi.mocked(client.getContentLanguages).mockResolvedValue({
      ...CONFIG,
      languages: [...CONFIG.languages, "gl"],
    });
    liveData.invalidate([{ type: "settings.venue" }]);
    await expect.poll(() => receiptWarning(el)).toBeNull();
  });

  it("follows a receipt language changed elsewhere", async () => {
    const liveData = new LiveData();
    const client = Object.assign(
      api({ getContentLanguages: vi.fn().mockResolvedValue(SPANISH_CATALAN) }),
      { liveData },
    );
    const el = await mount(client);
    expect(receiptWarning(el)).toBeNull();
    vi.mocked(client.getReceiptLanguage).mockResolvedValue({
      language: "eu-ES",
      choices: [],
      fixed: null,
    });
    liveData.invalidate([{ type: "settings.business_day" }]);
    await vi.waitFor(() => expect(receiptWarning(el)).not.toBeNull());
  });

  it("shows no warning, and still shows the languages, when the receipt language cannot be read", async () => {
    const el = await mount(
      api({
        getContentLanguages: vi.fn().mockResolvedValue(SPANISH_CATALAN),
        getReceiptLanguage: vi.fn().mockRejectedValue(new Error("offline")),
      }),
    );
    expect(receiptWarning(el)).toBeNull();
    expect(q(el, "[role=alert]")).toBeNull();
    expect(q(el, "[data-test=languages]")).not.toBeNull();
  });

  it("writes the warning in Spanish", async () => {
    setLocale("es-ES");
    const el = await mount(
      api({
        getContentLanguages: vi.fn().mockResolvedValue(SPANISH_CATALAN),
        getReceiptLanguage: receiptIn("eu-ES"),
      }),
    );
    expect(receiptWarning(el)!.textContent!.trim()).toBe(
      "Por defecto, los recibos se imprimen en euskera, que no es uno de tus idiomas del contenido. Los nombres de los productos salen en español, el idioma predeterminado.",
    );
  });
});

describe("A420 content language table", () => {
  it("shows one row per language with completeness and a pinned menu", async () => {
    setLocale("en-GB");
    const el = await mount(
      api({
        getContentTranslationGaps: vi.fn().mockResolvedValue([
          { language: "ca", count: 0 },
          {
            language: "en",
            count: 1,
          },
          { language: "de", count: 0 },
        ]),
      }),
    );
    const table = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
      "wt-data-table[data-test=languages]",
    );
    expect(table).not.toBeNull();
    await table!.updateComplete;
    expect(table!.rows).toEqual(["ca", "en", "de"]);
    expect(table!.columns.map(({ key }) => key)).toEqual(["language", "completeness", "actions"]);
    expect(table!.columns.find(({ key }) => key === "actions")!.pinned).toBe("end");
    const rows = [...table!.shadowRoot!.querySelectorAll("tbody tr")];
    expect(rows[0]!.textContent).toContain("Nothing missing");
    expect(rows[1]!.textContent).toContain("1 missing");
    const menu = rows[1]!.querySelector("wt-row-actions")!;
    expect(menu.label).toBe("Actions: English");
    expect(
      [...menu.querySelectorAll("wt-button")].map((button) => button.textContent!.trim()),
    ).toEqual(["Edit translations…"]);
    expect(rows[0]!.querySelector("[data-test=edit-translations-ca]")).not.toBeNull();
  });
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
      .find((row) => row.querySelector(".field-value")!.textContent!.trim() === name("en"))!
      .querySelector("td:nth-child(2)")!
      .textContent!.trim();
  expect(completeness()).toBe(t("content_gaps.count").replace("{count}", "1"));
  vi.mocked(client.getContentTranslationGaps).mockRejectedValueOnce(new Error("offline"));
  liveData.invalidate([{ type: "products" }]);
  await vi.waitFor(() => expect(completeness()).toBe(t("content_gaps.load_error")));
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
      waitingFixes: 0,
      run: null,
      suggestions: [],
      next: null,
      service: "not_connected" as const,
      cloudOrigin: null,
    })),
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
              text: null,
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
  await vi.waitFor(() => expect(q(el, "[data-test=edit-translations-fr]")).not.toBeNull());
  q(el, "[data-test=edit-translations-fr]")!.click();
  await flush(el);
  await vi.waitFor(() =>
    expect(
      translations(el).shadowRoot!.querySelector("dashboard-content-translation-window"),
    ).not.toBeNull(),
  );
  const table = translations(el).shadowRoot!.querySelector("dashboard-content-translation-window")!;
  await table.updateComplete;
  expect(translationModal(el).heading).toBe(t("content_languages.edit_translations"));
  expect(
    translations(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=missing]",
    )!.value,
  ).toBe("fr");
  expect(
    translations(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=jump]")!
      .value,
  ).toBe("fr");
  const field = table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    "[name=translation-product-cheese-fr-name]",
  );
  expect(field).not.toBeNull();
  expect(field!.value).toBe("");
  expect(field!.getAttribute("lang")).toBe("fr");
  expect(table.shadowRoot!.textContent).toContain("STAFF Cheese");
});

it("opens only the clicked language's staged editor, keeping it closed until asked", async () => {
  const client = api();
  const el = await mount(client);
  expect(translations(el).open).toBe(false);
  expect(client.getContentTranslationTargets).not.toHaveBeenCalled();
  q(el, "[data-test=edit-translations-en]")!.click();
  await flush(el);
  await vi.waitFor(() =>
    expect(client.getContentTranslationTargets).toHaveBeenCalledExactlyOnceWith({
      languages: ["ca", "en", "de"],
      missing: { mode: "language", language: "en" },
    }),
  );
  expect(translations(el).open).toBe(true);
  expect(translations(el).language).toBe("en");
  expect(translationModal(el).heading).toBe(t("content_languages.edit_translations"));
  expect(
    translations(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=missing]",
    )!.value,
  ).toBe("en");
  expect(
    translations(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=jump]")!
      .value,
  ).toBe("en");
  translationModal(el).dispatchEvent(
    new CustomEvent("wt-close", { bubbles: true, composed: true }),
  );
  await flush(el);
  expect(translations(el).open).toBe(false);
});

it("keeps missing-report completeness unknown and closes a complete selected-language editor", async () => {
  const el = await mount(api());
  expect(rows(el)[0]!.querySelector("td:nth-child(2)")!.textContent!.trim()).toBe(
    t("content_gaps.loading"),
  );
  q(el, "[data-test=edit-translations-ca]")!.click();
  await flush(el);
  expect(translations(el).open).toBe(true);
  const closed = new Promise((resolve) =>
    translationModal(el).addEventListener("wt-close", resolve, { once: true }),
  );
  translations(el).shadowRoot!.querySelector<HTMLElement>("[data-test=close]")!.click();
  await closed;
  await vi.waitFor(() => expect(translations(el).open).toBe(false));
});

it("reopens for another language without keeping the preceding language's fields", async () => {
  await page.viewport(1280, 900);
  const client = api();
  const el = await mount(client);
  q(el, "[data-test=edit-translations-en]")!.click();
  await flush(el);
  const closed = new Promise((resolve) =>
    translationModal(el).addEventListener("wt-close", resolve, { once: true }),
  );
  translations(el).shadowRoot!.querySelector<HTMLElement>("[data-test=close]")!.click();
  await closed;
  await vi.waitFor(() => expect(translations(el).open).toBe(false));
  q(el, "[data-test=edit-translations-de]")!.click();
  await flush(el);
  expect(translations(el).language).toBe("de");
  expect(translationModal(el).heading).toBe(t("content_languages.edit_translations"));
  expect(
    translations(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=missing]",
    )!.value,
  ).toBe("de");
  expect(
    translations(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=jump]")!
      .value,
  ).toBe("de");
  expect(client.getContentTranslationTargets).toHaveBeenNthCalledWith(2, {
    languages: ["ca", "en", "de"],
    missing: { mode: "language", language: "de" },
  });
});

it("opens the chosen language's target read while completeness is still loading", async () => {
  const el = await mount(api({ getContentTranslationGaps: vi.fn(() => new Promise(() => {})) }));
  q(el, "[data-test=edit-translations-de]")!.click();
  await flush(el);
  expect(translations(el).open).toBe(true);
  expect(translations(el).language).toBe("de");
  expect(translationModal(el).heading).toBe(t("content_languages.edit_translations"));
  expect(
    translations(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=missing]",
    )!.value,
  ).toBe("de");
  expect(
    translations(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=jump]")!
      .value,
  ).toBe("de");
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
    expect(q(el, "[data-test=retry]")).toBeNull();
    expect(warning()).toBeNull();
    vi.mocked(client.getContentTranslationGaps).mockResolvedValue([
      { language: "es", count: 0 },
      { language: "ca", count: 0 },
      { language: "en", count: 0 },
    ]);
    q(el, "[data-test=gaps-retry]")!.click();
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
  q(el, "[data-test=edit-translations-ca]")!.click();
  await flush(el);
  expect(translations(el).open).toBe(true);
  q(el, "[data-test=gaps-retry]")!.click();
  await flush(el);
  expect(q(el, "[data-test=gaps-error]")).toBeNull();
});

it("closes a saved editor before the report refresh fails, keeping the failure on the screen", async () => {
  const client = api();
  const el = await mount(client);
  q(el, "[data-test=edit-translations-ca]")!.click();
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

it("a real translation PUT closes once before a failing report refresh", async () => {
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
    saveContentTranslations: vi.fn(async () => ({
      saved: [{ ...cell, text: "Soup", effectiveText: "Soup", expected: "saved" }],
    })),
    getContentSuggestions: vi.fn(async () => ({
      config: { defaultLanguage: "en", languages: ["en", "es", "fr", "ca"] },
      required: [],
      configuration: "suggestion-config",
      waitingFixes: 0,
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
  q(el, "[data-test=edit-translations-ca]")!.click();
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
  const outcomes: boolean[] = [];
  form.addEventListener("translations-saved", () => outcomes.push(form.open));
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await vi.waitFor(() => expect(q(el, "[data-test=gaps-error]")).not.toBeNull());
  expect(outcomes).toEqual([false]);
  expect(form.open).toBe(false);
  expect(translationModal(el).open).toBe(false);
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

it("shows regional names with inheritance and keeps main-language translation actions", async () => {
  setLocale("en-GB");
  const el = await mount(
    api({
      getContentLanguages: vi
        .fn()
        .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en", "en-US"] }),
    }),
  );
  const regional = rows(el).find((row) => row.textContent!.includes("English (United States)"))!;
  expect(regional.textContent).toContain("Blank names use English");
  expect(regional.querySelector("wt-row-actions")).toBeNull();
  expect(q(el, "[data-test=edit-translations-en]")).not.toBeNull();
});

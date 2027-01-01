import { contentLanguageChoices } from "@waitron/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import { DASHBOARD_ICONS } from "../icons.js";
import type {
  TranslationCell,
  TranslationCellRef,
  TranslationItem,
  TranslationItemPage,
  TranslationQuery,
} from "@waitron/menu/src/content-translation-types.js";
import type { ContentSuggestionRead } from "@waitron/menu/src/content-suggestion-types.js";
import type { DashboardApi } from "../api/client.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./content-translations-dialog.js";
import type { ContentTranslationsDialog } from "./content-translations-dialog.js";

const config = { defaultLanguage: "en", languages: ["en", "es", "fr"] };
const cell = (id: string, language = "es", text: string | null = null): TranslationCell => ({
  kind: "product",
  id,
  language,
  field: "name",
  text,
  owners: { kind: "product", parentId: null },
  inheritedText: null,
  effectiveText: text,
  defaultText: null,
  inheritedDefaultText: null,
  effectiveDefaultText: null,
  expected: `v1-${id}-${language}`,
  staffText: `STAFF ${id}`,
  eligible: true,
  unavailableReason: null,
});
const row = (id: string, languages = config.languages): TranslationItem => ({
  kind: "product",
  id,
  name: `STAFF ${id}`,
  owners: { kind: "product", parentId: null },
  cells: languages.map((language) => cell(id, language)),
});
const result = (rows = [row("001")], next: string | null = null): TranslationItemPage => ({
  config,
  required: [],
  configuration: "configuration-one",
  rows,
  next,
  total: rows.length,
});
const suggestions = (): ContentSuggestionRead => ({
  config,
  required: [],
  configuration: "configuration-one",
  run: null,
  suggestions: [],
  next: null,
  service: "on",
  cloudOrigin: null,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
registerIcons(DASHBOARD_ICONS);
async function mount(
  overrides: Record<string, unknown> = {},
  settings: typeof config | null = config,
  language = "es",
  theme?: "light" | "dark",
) {
  const api = {
    getContentTranslationReferences: async () => [{ kind: "product", id: "001" }],
    getContentTranslationTargets: vi.fn(async () => result()),
    getContentTranslationCells: vi.fn(async (refs: readonly TranslationCellRef[]) => ({
      config,
      required: [],
      configuration: "configuration-one",
      cells: refs.map((ref) => ({ ...cell(ref.id, ref.language), ...ref })),
    })),
    getContentSuggestions: vi.fn(async () => suggestions()),
    saveContentTranslations: vi.fn(async (batch: { edits: TranslationCell[] }) => ({
      saved: batch.edits.map((edit) => ({
        ...cell(edit.id, edit.language, edit.text),
        expected: "saved",
      })),
    })),
    ...overrides,
  };
  const mounted = await mountWidget<ContentTranslationsDialog>(
    "dashboard-content-translations-dialog",
    {
      open: true,
      initialShow: "missing",
      language,
      config: settings,
      api: api as unknown as DashboardApi,
    },
    theme,
  );
  const { el } = mounted;
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-test=loading]")).toBeNull());
  await el.updateComplete;
  return { ...mounted, api };
}
const windowFor = (el: ContentTranslationsDialog) =>
  el.shadowRoot!.querySelector("dashboard-content-translation-window")!;
const input = (el: ContentTranslationsDialog, id = "001", language = "es", field = "name") =>
  windowFor(el)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `[name="translation-product-${id}-${language}-${field}"]`,
  );
const button = (el: ContentTranslationsDialog, name: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test=${name}]`)!;
async function edit(el: ContentTranslationsDialog, value: string, id = "001", language = "es") {
  await vi.waitFor(() => expect(input(el, id, language)).toBeTruthy());
  const field = input(el, id, language)!;
  await field.updateComplete;
  await userEvent.fill(field.shadowRoot!.querySelector("input")!, value);
  await el.updateComplete;
  await windowFor(el).updateComplete;
}
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

it("shows the inherited regional name again after switching to the base language and back", async () => {
  setLocale("en-GB");
  const config = { defaultLanguage: "ca", languages: ["ca", "en", "en-GB"] };
  let inherited: string | null = null;
  const { el } = await mountWidget<ContentTranslationsDialog>(
    "dashboard-content-translations-dialog",
    {
      open: true,
      initialShow: "everything",
      reviewLanguage: "en-GB",
      config,
      api: {
        getContentTranslationReferences: async () => [{ kind: "product", id: "001" }],
        getContentTranslationTargets: async (query: TranslationQuery) => {
          const item = row("001", query.languages);
          for (const cell of item.cells) {
            if (cell.language === "en") cell.text = "Base name";
            if (cell.language === "en-GB") cell.inheritedText = inherited;
          }
          return { ...result([item]), config };
        },
        getContentSuggestions: async () => ({ ...suggestions(), config }),
      } as unknown as DashboardApi,
    },
  );
  const regional = () => input(el, "001", "en-GB");
  await vi.waitFor(() => expect(regional()?.inherited?.value).toBe("Base name"));
  expect(input(el, "001", "en")).toBeNull();
  inherited = "Soup";
  const choose = (language: string) =>
    el
      .shadowRoot!.querySelector("wt-combobox")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { values: [language] } }));
  choose("en");
  await vi.waitFor(() => expect(input(el, "001", "en")).toBeTruthy());
  expect(regional()).toBeNull();
  choose("en-GB");
  await vi.waitFor(() =>
    expect(regional()?.shadowRoot?.querySelector("input")?.placeholder).toBe("Soup"),
  );
  expect(regional()!.value).toBe("");
  expect(input(el, "001", "en")).toBeNull();
});

describe("one-item multilingual translation editor", () => {
  it("keeps all the suggestions for one item when editing past the hundredth name", async () => {
    const languages = contentLanguageChoices("en")
      .map((c) => c.code)
      .slice(0, 102);
    const settings = { defaultLanguage: languages[0]!, languages };
    const item = row("001", languages);
    const offers = item.cells.slice(2).map((c) => ({
      id: c.language,
      kind: c.kind,
      itemId: c.id,
      language: c.language,
      item: { name: item.name },
      text: "Suggested",
      placeholder: false,
      fix: null,
      offered: true,
      stale: false,
      cell: c,
      expected: c.expected,
    }));
    const { el, api } = await mount(
      {
        getContentTranslationTargets: async () => ({ ...result([item]), config: settings }),
        getContentSuggestions: async () => ({ ...suggestions(), suggestions: offers }),
      },
      settings,
    );
    await edit(el, "Soup", "001", languages[1]!);
    expect(button(el, "save").disabled).toBe(false);
    button(el, "save").click();
    await vi.waitFor(() => expect(api.saveContentTranslations).toHaveBeenCalledOnce());
    const sent = api.saveContentTranslations.mock.calls[0]![0].edits;
    expect(sent).toHaveLength(101);
    expect(sent).toContainEqual(expect.objectContaining({ language: languages[1], text: "Soup" }));
  });
  it("saves edits in the second and ninth languages together", async () => {
    const settings = {
      defaultLanguage: "en",
      languages: ["en", "es", "fr", "it", "gl", "de", "pt", "ca", "nl"],
    };
    const { el, api } = await mount(
      {
        getContentTranslationTargets: async (query: TranslationQuery) => ({
          ...result([row("001", query.languages)]),
          config: settings,
        }),
        getContentSuggestions: async () => ({ ...suggestions(), config: settings }),
      },
      settings,
    );
    await edit(el, "Soup");
    await edit(el, "Last name", "001", "nl");
    button(el, "save").click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=complete]")).toBeTruthy(),
    );
    expect(api.saveContentTranslations.mock.calls[0]![0].edits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ language: "es", text: "Soup" }),
        expect.objectContaining({ language: "nl", text: "Last name" }),
      ]),
    );
  });
  it("keeps an edited translation when the window narrows and widens", async () => {
    await page.viewport(1280, 900);
    const settings = { defaultLanguage: "en", languages: ["en", "es", "fr", "it", "pt"] };
    const targets = vi.fn(async (query: TranslationQuery) => ({
      ...result([row("001", [...query.languages])]),
      config: settings,
    }));
    const { el } = await mount({ getContentTranslationTargets: targets }, settings);
    await edit(el, "Soup");
    await vi.waitFor(() => expect(input(el, "001", "pt")).toBeTruthy());

    const native = input(el)!.shadowRoot!.querySelector("input")!;
    native.focus();
    native.setSelectionRange(1, 3);
    for (const width of [390, 1280]) {
      await page.viewport(width, 900);
      await el.updateComplete;
      expect(button(el, "save").disabled).toBe(false);
      expect(input(el, "001", "pt")).toBeTruthy();
      expect(input(el)!.shadowRoot!.querySelector("input")).toBe(native);
      expect(native.value).toBe("Soup");
      expect([native.selectionStart, native.selectionEnd]).toEqual([1, 3]);
    }
  });

  it("retries loading the venue languages when the first read fails", async () => {
    const languages = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(config);
    const { el } = await mount({ getContentLanguages: languages }, null);
    const retry = () =>
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=read-error] [data-first-read-retry]");
    await vi.waitFor(() => expect(retry()).toBeTruthy());

    await userEvent.click(retry()!);
    await vi.waitFor(() => expect(input(el)).toBeTruthy());
    expect(el.shadowRoot!.querySelector("[data-test=read-error]")).toBeNull();
  });

  it("saves separate languages and a deliberate clear as one exact batch, then completes", async () => {
    const one = row("001");
    one.cells[1] = cell("001", "es", "Old Spanish");
    const { el, api } = await mount({
      getContentTranslationTargets: vi.fn(async () => result([one])),
    });
    await edit(el, "  ");
    await edit(el, "Soupe", "001", "fr");
    const saved = vi.fn();
    el.addEventListener("translation-reviewed", saved);
    button(el, "save").click();
    await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(api.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
      edits: [
        {
          kind: "product",
          id: "001",
          language: "es",
          field: "name",
          expected: "v1-001-es",
          text: null,
        },
        {
          kind: "product",
          id: "001",
          language: "fr",
          field: "name",
          expected: "v1-001-fr",
          text: "Soupe",
        },
      ],
    });
    expect(el.shadowRoot!.querySelector("[data-test=complete]")).toBeTruthy();
  });
  it.each([
    new TypeError("connection lost"),
    { code: "connection.failed" },
    { code: "connection.timed_out" },
    { code: "server.internal", status: 500 },
  ])("holds the exact uncertain batch after %j for explicit retry", async (error) => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce({ saved: [cell("001", "es", "Soup")] });
    const { el } = await mount({ saveContentTranslations: save });
    await edit(el, "Soup");
    button(el, "save").click();
    await vi.waitFor(() => expect(button(el, "save").disabled).toBe(false));
    await vi.waitFor(() => expect(input(el)?.disabled).toBe(true));
    const first = JSON.stringify(save.mock.calls[0]![0]);
    button(el, "save").click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=complete]")).toBeTruthy(),
    );
    expect(save).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(save.mock.calls[1]![0])).toBe(first);
    expect(save.mock.calls[1]![0]).toBe(save.mock.calls[0]![0]);
  });
  it("ignores a late page after closing and reopening on a different language", async () => {
    const old = deferred<TranslationItemPage>();
    const items = vi
      .fn()
      .mockImplementationOnce(() => old.promise)
      .mockResolvedValue(result([row("new")]));
    const mounting = mount({ getContentTranslationTargets: items });
    await vi.waitFor(() => expect(items).toHaveBeenCalledTimes(1));
    const el = document.querySelector("dashboard-content-translations-dialog")!;
    el.open = false;
    await el.updateComplete;
    el.reviewLanguage = "fr";
    el.open = true;
    await el.updateComplete;
    await vi.waitFor(() => expect(items).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(input(el, "new", "fr")).toBeTruthy());
    old.resolve(result([row("old")]));
    await old.promise;
    await mounting;
    await el.updateComplete;
    expect(input(el, "old")).toBeNull();
    expect(input(el, "new", "fr")).toBeTruthy();
  });
  it("resumes passive live reads after reconnecting while retaining the personal draft", async () => {
    const liveData = new LiveData();
    const { el, api } = await mount({ liveData });
    await edit(el, "Soup");
    const host = el.parentElement!;
    el.remove();
    host.append(el);
    await vi.waitFor(() => expect(api.getContentTranslationCells).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(button(el, "save").disabled).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 0));
    liveData.invalidate([{ type: "products" }]);
    await vi.waitFor(() => expect(api.getContentTranslationCells).toHaveBeenCalledTimes(2));
    expect(input(el)?.value).toBe("Soup");
    expect(button(el, "save").disabled).toBe(false);
  });
});

for (const locale of ["en-GB", "es-ES"]) {
  for (const theme of ["light", "dark"] as const) {
    it.each([390, 1280])(
      `renders one item with optional unit fields and exact retry in ${locale}/${theme} at %i`,
      async (width) => {
        await page.viewport(width, 900);
        setLocale(locale);
        const unit: TranslationItem = {
          kind: "unit",
          id: "unit",
          name: "STAFF weight",
          owners: { kind: "unit" },
          cells: config.languages.flatMap((language) =>
            (["name", "abbreviation"] as const).map((field) => ({
              ...cell("unit", language),
              kind: "unit",
              field,
              owners: { kind: "unit" },
              staffText: field === "name" ? "STAFF kilogram" : "SKG",
            })),
          ),
        };
        const { el, host } = await mount(
          {
            getContentTranslationReferences: async () => [
              { kind: "product", id: "001" },
              { kind: "unit", id: "unit" },
            ],
            getContentTranslationTargets: vi.fn(
              async ({ targets }: { targets: TranslationItem[] }) =>
                result([targets[0]!.kind === "unit" ? unit : row("001")]),
            ),
            saveContentTranslations: vi.fn().mockRejectedValue({ code: "connection.failed" }),
          },
          config,
          "es",
          theme,
        );
        const kind =
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=kind]")!;
        await kind.updateComplete;
        expect(kind.shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe(
          t("content_gaps.kind_all"),
        );
        const defaultProduct = input(el, "001", "en")!;
        await defaultProduct.updateComplete;
        const productRoot = defaultProduct.shadowRoot!;
        const productName = productRoot.querySelector("input")!;
        expect(productName).toHaveValue("");
        expect(productName.placeholder).toBe("STAFF 001");
        expect(productName).toHaveAccessibleDescription(
          locale === "en-GB" ? "STAFF 001 inherited" : "STAFF 001 heredado",
        );
        expect(productRoot.querySelector('wt-icon[name="inherit"]')?.checkVisibility()).toBe(true);
        button(el, "skip").click();
        await vi.waitFor(() =>
          expect(
            windowFor(el)?.shadowRoot?.querySelector('[name^="translation-unit-"]'),
          ).toBeTruthy(),
        );
        const view = windowFor(el);
        const units = [
          ...view.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>(
            '[name^="translation-unit-"]',
          ),
        ];
        expect(units).toHaveLength(6);
        for (const field of units) {
          await field.updateComplete;
          const root = field.shadowRoot!;
          const native = root.querySelector("input")!;
          expect(native.value).toBe("");
          expect(native.required).toBe(false);
          expect(native.placeholder).toBe(field.name.endsWith("-name") ? "STAFF kilogram" : "SKG");
        }
        const defaultUnit = units.find((field) => field.name === "translation-unit-unit-en-name")!;
        expect(
          defaultUnit.shadowRoot!.querySelector('wt-icon[name="inherit"]')?.checkVisibility(),
        ).toBe(true);
        const modal = el.shadowRoot!.querySelector("wt-modal")!;
        await modal.updateComplete;
        const native = modal.shadowRoot!.querySelector("dialog")!;
        const body = modal.shadowRoot!.querySelector<HTMLElement>(".body")!;
        expect(native.open).toBe(true);
        expect(window.innerWidth).toBe(width);
        expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
        expect(native.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        await expectNoA11yViolations(host);
        await page.screenshot({
          element: native,
          path: `__screenshots__/look/a682-editor-${locale}-${theme}-${width}-ready.png`,
        });
        await userEvent.fill(defaultUnit.shadowRoot!.querySelector("input")!, "Kilogram");
        button(el, "save").click();
        await vi.waitFor(() => expect(defaultUnit.disabled).toBe(true));
        await vi.waitFor(() => expect(button(el, "save").disabled).toBe(false));
        expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).not.toBe("");
        await expectNoA11yViolations(host);
        await page.screenshot({
          element: native,
          path: `__screenshots__/look/a682-editor-${locale}-${theme}-${width}-retry.png`,
        });
      },
    );
  }
}

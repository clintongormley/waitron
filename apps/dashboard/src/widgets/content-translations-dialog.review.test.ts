import { TranslationDrafts } from "./content-translations-model.js";
import type { ContentTranslationWindow } from "./content-translations-window.js";
import { openTranslationReview } from "./content-translations-review.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import type {
  TranslationCell,
  TranslationOwners,
  TranslationCellRef,
  TranslationItem,
  TranslationItemPage,
  TranslationQuery,
} from "@waitron/menu/src/content-translation-types.js";
import type { ContentSuggestionRead } from "@waitron/menu/src/content-suggestion-types.js";
import type { DashboardApi } from "../api/client.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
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
  total: 101,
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
  settings = config,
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
      language,
      config: settings,
      api: api as unknown as DashboardApi,
      reviewNames: true,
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

const review = (el: ContentTranslationsDialog, language = "es", field = "name", id = "001") =>
  el.shadowRoot!.querySelector<HTMLElement>(
    `[data-review='["product","${id}","${language}","${field}"]']`,
  );
async function choose(el: ContentTranslationsDialog, choice: string, language = "es") {
  await vi.waitFor(() =>
    expect(
      review(el, language)?.querySelector<HTMLElementTagNameMap["wt-button"]>(
        `[data-choice=${choice}]`,
      )?.disabled,
    ).toBe(false),
  );
  review(el, language)!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
  await el.updateComplete;
  await windowFor(el).updateComplete;
}
async function expectComplete(el: ContentTranslationsDialog) {
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-test=complete]")).toBeTruthy());
  expect(el.open).toBe(true);
}
async function saveAgainstChange(
  el: ContentTranslationsDialog,
  api: Awaited<ReturnType<typeof mount>>["api"],
) {
  api.saveContentTranslations.mockRejectedValueOnce({ code: "content.translation_stale" });
  button(el, "save").click();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-review]")).toBeTruthy());
  expect(api.saveContentTranslations).toHaveBeenCalledOnce();
  api.saveContentTranslations.mockClear();
}

describe("field-specific multilingual review", () => {
  it("shows old/current/draft independently and keeps only the chosen field with its latest token", async () => {
    let current = cell("001", "es", "Antes");
    const { el, api } = await mount({
      getContentTranslationTargets: vi.fn(async () =>
        result([{ ...row("001"), cells: [current, cell("001", "fr")] }]),
      ),
      getContentTranslationCells: vi.fn(async (refs: readonly TranslationCellRef[]) => ({
        config,
        required: [],
        configuration: "configuration-one",
        cells: refs.map((ref) => (ref.language === "es" ? current : cell(ref.id, ref.language))),
      })),
    });
    await edit(el, "Mi borrador");
    await edit(el, "Mon brouillon", "001", "fr");
    current = { ...cell("001", "es", "Ahora"), expected: "latest-es" };
    await saveAgainstChange(el, api);
    await vi.waitFor(() => expect(review(el)?.textContent).toContain("Antes"));
    expect(review(el)!.textContent).toContain("Ahora");
    expect(review(el)!.textContent).toContain("Mi borrador");
    expect(review(el, "fr")).toBeNull();
    button(el, "save").click();
    await el.updateComplete;
    expect(api.saveContentTranslations).not.toHaveBeenCalled();
    await choose(el, "keep");
    button(el, "save").click();
    await expectComplete(el);
    expect(api.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
      edits: [
        {
          kind: "product",
          id: "001",
          language: "es",
          field: "name",
          expected: "latest-es",
          text: "Mi borrador",
        },
        {
          kind: "product",
          id: "001",
          language: "fr",
          field: "name",
          expected: "v1-001-fr",
          text: "Mon brouillon",
        },
      ],
    });
  });
  it.each(["replace", "discard"])(
    "%s adopts the current field and leaves another language staged",
    async (choice) => {
      let current = cell("001");
      const { el, api } = await mount({
        getContentTranslationCells: vi.fn(async (refs: readonly TranslationCellRef[]) => ({
          config,
          required: [],
          configuration: "configuration-one",
          cells: refs.map((ref) => (ref.language === "es" ? current : cell(ref.id, ref.language))),
        })),
      });
      await edit(el, "Mi borrador");
      await edit(el, "Mon brouillon", "001", "fr");
      current = { ...cell("001", "es", "Ahora"), expected: "latest-es" };
      await saveAgainstChange(el, api);
      await vi.waitFor(() => expect(review(el)).toBeTruthy());
      await choose(el, choice);
      expect(input(el)!.value).toBe("Ahora");
      expect(input(el, "001", "fr")!.value).toBe("Mon brouillon");
      button(el, "save").click();
      await expectComplete(el);
      expect(api.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
        edits: [
          {
            kind: "product",
            id: "001",
            language: "fr",
            field: "name",
            expected: "v1-001-fr",
            text: "Mon brouillon",
          },
        ],
      });
    },
  );
  it("Keep retains an intentional clear and sends null with the reviewed token", async () => {
    let current = cell("001", "es", "Antes");
    const { el, api } = await mount(
      {
        getContentTranslationTargets: vi.fn(async () =>
          result([{ ...row("001"), cells: [current] }]),
        ),
        getContentTranslationCells: vi.fn(async () => ({
          config,
          required: [],
          configuration: "configuration-one",
          cells: [current],
        })),
      },
      config,
      "es",
    );
    await edit(el, "");
    current = { ...cell("001", "es", "Ahora"), expected: "latest-clear" };
    await saveAgainstChange(el, api);
    await vi.waitFor(() => expect(review(el)).toBeTruthy());
    await choose(el, "keep");
    expect(input(el)!.value).toBe("");
    button(el, "save").click();
    await expectComplete(el);
    expect(api.saveContentTranslations).toHaveBeenCalledExactlyOnceWith({
      edits: [
        {
          kind: "product",
          id: "001",
          language: "es",
          field: "name",
          expected: "latest-clear",
          text: null,
        },
      ],
    });
  });
  it.each(["unavailable", "disabled"])("Keep cannot accept a %s change", async (cause) => {
    let current = cell("001");
    let settings = config;
    const { el, api } = await mount({
      getContentTranslationTargets: vi.fn(async () => ({
        ...result([{ ...row("001"), cells: [current] }]),
        config: settings,
      })),
      getContentTranslationCells: vi.fn(async () => ({
        config: settings,
        required: [],
        configuration: "configuration-one",
        cells: [current],
      })),
    });
    await edit(el, "Mi borrador");
    current = { ...current, expected: "changed" };
    if (cause === "unavailable")
      current = { ...current, eligible: false, unavailableReason: "missing" };
    if (cause === "disabled") settings = { defaultLanguage: "en", languages: ["en", "fr"] };
    await saveAgainstChange(el, api);
    await vi.waitFor(() => expect(review(el)).toBeTruthy());
    expect(
      review(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-choice=keep]")!.disabled,
    ).toBe(true);
    button(el, "save").click();
    await el.updateComplete;
    expect(api.saveContentTranslations).not.toHaveBeenCalled();
    expect(review(el)!.textContent).toContain("Mi borrador");
    await choose(el, "discard");
    expect(review(el)).toBeNull();
    expect(button(el, "save").disabled).toBe(true);
  });
});

describe("revealing the exact invalid cell", () => {
  it("flags an oversized field and focuses its native input before refusing the save", async () => {
    const items = vi.fn(async (query: TranslationQuery) =>
      result("search" in query && query.search ? [] : [row("001")]),
    );
    const { el, api } = await mount({ getContentTranslationTargets: items });
    await edit(el, "é".repeat(2049));
    button(el, "save").click();
    await vi.waitFor(() => expect(input(el)?.error).toBe(t("translations.name_bytes")));
    await vi.waitFor(() => expect(input(el)!.shadowRoot!.activeElement?.tagName).toBe("INPUT"));
    expect(input(el)!.value).toBe("é".repeat(2049));
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
        .error,
    ).toBe("");
    expect(api.saveContentTranslations).not.toHaveBeenCalled();
    expect(items).toHaveBeenLastCalledWith({
      languages: ["en", "es", "fr"],
      targets: [{ kind: "product", id: "001" }],
    });
    await edit(el, "Soup");
    expect(input(el)!.error).toBe("");
    expect(button(el, "save").disabled).toBe(false);
  });
  it("a four-part refusal marks the refused language and keeps its message retryable", async () => {
    const settings = {
      defaultLanguage: "en",
      languages: ["en", "es", "fr", "de", "it", "pt", "ja", "ko"],
    };
    const items = vi.fn(async (query: TranslationQuery) => ({
      ...result("search" in query && query.search ? [] : [row("001", query.languages)]),
      config: settings,
    }));
    const save = vi
      .fn()
      .mockRejectedValueOnce({
        code: "content.translation_refused",
        params: {
          kind: "product",
          id: "001",
          language: "es",
          field: "name",
          causeCode: "product.invalid",
        },
      })
      .mockResolvedValue({ saved: [cell("001", "es", "Corregida")] });
    const { el } = await mount(
      {
        getContentTranslationTargets: items,
        getContentTranslationCells: vi.fn(async (refs: readonly TranslationCellRef[]) => ({
          config: settings,
          required: [],
          configuration: "configuration-one",
          cells: refs.map((ref) => cell(ref.id, ref.language)),
        })),
        getContentSuggestions: vi.fn(async () => ({ ...suggestions(), config: settings })),
        saveContentTranslations: save,
      },
      settings,
      "fr",
    );
    await edit(el, "Mi borrador");
    button(el, "save").click();
    await vi.waitFor(() => expect(input(el)?.error).toBe(codeMessage("product.invalid")));
    await vi.waitFor(() => expect(input(el)!.shadowRoot!.activeElement?.tagName).toBe("INPUT"));
    expect(input(el)!.value).toBe("Mi borrador");
    expect(button(el, "save").disabled).toBe(false);
    await edit(el, "Corregida");
    expect(input(el)!.error).toBe("");
    button(el, "save").click();
    await expectComplete(el);
    expect(save).toHaveBeenCalledTimes(2);
  });
});

it("a moved option label cannot Keep its old owner's draft", async () => {
  let owner: TranslationOwners = { kind: "option_label", listId: "original-list" };
  const current = (): TranslationCell => ({
    ...cell("001"),
    kind: "option_label",
    owners: owner,
    expected: JSON.stringify(owner),
  });
  const { el, api } = await mount({
    getContentTranslationReferences: async () => [{ kind: "option_label", id: "001" }],
    getContentTranslationTargets: vi.fn(async () =>
      result([{ ...row("001"), kind: "option_label", owners: owner, cells: [current()] }]),
    ),
    getContentTranslationCells: vi.fn(async () => ({
      config,
      required: [],
      configuration: "configuration-one",
      cells: [current()],
    })),
  });
  const field = () =>
    windowFor(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[name=translation-option_label-001-es-name]",
    )!;
  await field().updateComplete;
  await userEvent.fill(field().shadowRoot!.querySelector("input")!, "Personal label");
  owner = { kind: "option_label", listId: "replacement-list" };
  await saveAgainstChange(el, api);
  const panel = () => el.shadowRoot!.querySelector<HTMLElement>("[data-review]")!;
  await vi.waitFor(() => expect(panel()?.textContent).toContain("Personal label"));
  const keep = panel().querySelector<HTMLElementTagNameMap["wt-button"]>("[data-choice=keep]")!;
  expect(keep.disabled).toBe(true);
  keep.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  button(el, "save").click();
  await vi.waitFor(() => expect(button(el, "save").disabled).toBe(true));
  expect(api.saveContentTranslations).not.toHaveBeenCalled();
  expect(field().value).toBe("Personal label");
  expect(panel()).not.toBeNull();
});
it("routes an abbreviation refusal to that unit field without marking its name", async () => {
  const fields: TranslationCell[] = [
    { ...cell("kg"), kind: "unit", owners: { kind: "unit" }, staffText: "Kilogram" },
    {
      ...cell("kg"),
      kind: "unit",
      owners: { kind: "unit" },
      field: "abbreviation",
      staffText: "kg",
      expected: "abbreviation-token",
    },
  ];
  const saved = deferred<{ saved: TranslationCell[] }>();
  const save = vi
    .fn()
    .mockRejectedValueOnce({
      code: "content.translation_refused",
      params: {
        kind: "unit",
        id: "kg",
        language: "es",
        field: "abbreviation",
        causeCode: "unit.invalid",
      },
    })
    .mockImplementationOnce(() => saved.promise);
  const { el } = await mount({
    getContentTranslationReferences: async () => [{ kind: "unit", id: "kg" }],
    getContentTranslationTargets: vi.fn(async () =>
      result([
        { kind: "unit", id: "kg", name: "Kilogram", owners: { kind: "unit" }, cells: fields },
      ]),
    ),
    getContentTranslationCells: vi.fn(async () => ({
      config,
      required: [],
      configuration: "configuration-one",
      cells: fields,
    })),
    saveContentTranslations: save,
  });
  const control = (field: string) =>
    windowFor(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      `[name=translation-unit-kg-es-${field}]`,
    )!;
  await control("abbreviation").updateComplete;
  await control("name").updateComplete;
  await userEvent.fill(control("name").shadowRoot!.querySelector("input")!, "Customer kilogram");
  await userEvent.click(control("name").shadowRoot!.querySelector("input")!);
  await userEvent.keyboard("{Enter}");
  expect(save).not.toHaveBeenCalled();
  await userEvent.fill(control("abbreviation").shadowRoot!.querySelector("input")!, "K");
  button(el, "save").click();
  await vi.waitFor(() => expect(control("abbreviation").error).toBe(codeMessage("unit.invalid")));
  await vi.waitFor(() =>
    expect(control("abbreviation").shadowRoot!.activeElement?.tagName).toBe("INPUT"),
  );
  expect(control("name").error).toBe("");
  expect(control("name").value).toBe("Customer kilogram");
  expect(button(el, "save").disabled).toBe(false);
  await userEvent.fill(control("abbreviation").shadowRoot!.querySelector("input")!, "kg");
  button(el, "save").click();
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(control("name").disabled).toBe(true));
  button(el, "save").click();
  expect(save).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenLastCalledWith({
    edits: [
      {
        kind: "unit",
        id: "kg",
        language: "es",
        field: "name",
        text: "Customer kilogram",
        expected: "v1-kg-es",
      },
      {
        kind: "unit",
        id: "kg",
        language: "es",
        field: "abbreviation",
        text: "kg",
        expected: "abbreviation-token",
      },
    ],
  });
  saved.resolve({
    saved: [
      {
        ...fields[0]!,
        text: "Customer kilogram",
        effectiveText: "Customer kilogram",
        expected: "saved-name",
      },
      { ...fields[1]!, text: "kg", effectiveText: "kg", expected: "saved" },
    ],
  });
  await save.mock.results[1]!.value;
  await expectComplete(el);
});

for (const locale of ["en-GB", "es-ES"] as const) {
  for (const theme of ["light", "dark"] as const) {
    it.each([390, 1280])(
      `review remains readable and accessible in ${locale}/${theme} at %s px`,
      async (width) => {
        await page.viewport(width, 900);
        setLocale(locale);
        const old = `Old${"x".repeat(200)}`;
        const latest = `Current${"y".repeat(200)}`;
        const personal = `Draft${"z".repeat(200)}`;
        let current = cell("001", "es", old);
        const { el, host, api } = await mount(
          {
            getContentTranslationTargets: vi.fn(async () =>
              result([{ ...row("001"), cells: [current] }]),
            ),
            getContentTranslationCells: vi.fn(async () => ({
              config,
              required: [],
              configuration: "configuration-one",
              cells: [current],
            })),
          },
          config,
          "es",
          theme,
        );
        await edit(el, personal);
        current = { ...cell("001", "es", latest), expected: "visual-current" };
        await saveAgainstChange(el, api);
        await vi.waitFor(() => expect(review(el)?.textContent).toContain(personal));
        expect(window.innerWidth).toBe(width);
        const panel = review(el)!;
        expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
        const modal = el.shadowRoot!.querySelector("wt-modal")!;
        await modal.updateComplete;
        const body = modal.shadowRoot!.querySelector<HTMLElement>(".body")!;
        expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
        expect([...panel.querySelectorAll("dd")].map((value) => value.textContent)).toEqual([
          old,
          latest,
          personal,
        ]);
        for (const control of panel.querySelectorAll("wt-button")) {
          await control.updateComplete;
          expect(
            control.shadowRoot!.querySelector("button")!.getBoundingClientRect().width,
          ).toBeGreaterThan(0);
        }
        await expectNoA11yViolations(host);
        await page.screenshot({
          element: panel,
          path: `__screenshots__/look/a682-review-${locale}-${theme}-${width}.png`,
        });
      },
    );
  }
}

describe("explicit review of an uncertain batch", () => {
  it("keeps Retry frozen until an explicit review and requires every submitted field choice", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockImplementation(async (batch) => ({
        saved: batch.edits.map((edit: TranslationCell) => ({
          ...cell(edit.id, edit.language, edit.text),
          expected: "saved",
        })),
      }));
    const { el } = await mount({ saveContentTranslations: save });
    await edit(el, "Mi borrador");
    await edit(el, "Mon brouillon", "001", "fr");
    button(el, "save").click();
    await vi.waitFor(() => expect(input(el)?.disabled).toBe(true));
    const frozen = JSON.stringify(save.mock.calls[0]![0]);
    expect(button(el, "review-batch")).toBeTruthy();
    button(el, "review-batch").click();
    await vi.waitFor(() => expect(review(el)).toBeTruthy());
    expect(review(el, "fr")).toBeTruthy();
    expect(review(el)!.textContent).not.toContain(t("translations.changed"));
    expect(button(el, "save").disabled).toBe(true);
    expect(input(el)?.disabled).toBe(true);
    expect(save).toHaveBeenCalledOnce();
    expect(JSON.stringify(save.mock.calls[0]![0])).toBe(frozen);
    await choose(el, "keep");
    expect(review(el)).toBeNull();
    expect(review(el, "fr")).toBeTruthy();
    expect(button(el, "save").disabled).toBe(true);
    await choose(el, "discard", "fr");
    expect(button(el, "save").disabled).toBe(false);
    expect(input(el)?.disabled).toBe(false);
    button(el, "save").click();
    await expectComplete(el);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]![0]).toEqual({
      edits: [
        {
          kind: "product",
          id: "001",
          language: "es",
          field: "name",
          expected: "v1-001-es",
          text: "Mi borrador",
        },
      ],
    });
  });
  it("keeps the exact retry available when the explicit review read fails", async () => {
    let fail = false;
    const save = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue({ saved: [cell("001", "es", "Soup")] });
    const { el, api } = await mount({
      saveContentTranslations: save,
      getContentTranslationCells: vi.fn(async () => {
        if (fail) throw { code: "connection.failed" };
        return { ...result(), cells: [cell("001")] };
      }),
    });
    await edit(el, "Soup");
    button(el, "save").click();
    await vi.waitFor(() => expect(input(el)?.disabled).toBe(true));
    const submitted = save.mock.calls[0]![0];
    fail = true;
    expect(button(el, "review-batch")).toBeTruthy();
    button(el, "review-batch").click();
    await vi.waitFor(() => expect(api.getContentTranslationCells).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(button(el, "save").disabled).toBe(false));
    expect(input(el)?.disabled).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-test=read-error]")).toBeTruthy();
    button(el, "save").click();
    await expectComplete(el);
    expect(save.mock.calls[1]![0]).toBe(submitted);
  });
});

it.each(["committed", "owner", "disabled", "removed"])(
  "reviews a %s uncertain cell without silently accepting new evidence",
  async (mode) => {
    let changed = false;
    const fresh = (language: string): TranslationCell => ({
      ...cell(
        "001",
        language,
        changed ? (language === "es" && mode === "committed" ? "Mine" : "Current") : "Before",
      ),
      expected: changed ? `latest-${language}` : `old-${language}`,
      ...(changed && language === "es" && mode === "owner"
        ? { owners: { kind: "variant" as const, parentId: "replacement" } }
        : {}),
      ...(changed && language === "es" && (mode === "disabled" || mode === "removed")
        ? {
            eligible: false,
            unavailableReason:
              mode === "disabled" ? ("language_disabled" as const) : ("missing" as const),
          }
        : {}),
    });
    const save = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockImplementation(async (batch) => ({
        saved: batch.edits.map((edit: TranslationCell) => ({ ...fresh(edit.language), ...edit })),
      }));
    const { el, api } = await mount({
      getContentTranslationTargets: vi.fn(async () =>
        result([{ ...row("001"), cells: [fresh("es"), fresh("fr")] }]),
      ),
      getContentTranslationCells: vi.fn(async (refs: readonly TranslationCellRef[]) => ({
        config:
          changed && mode === "disabled"
            ? { defaultLanguage: "en", languages: ["en", "fr"] }
            : config,
        required: [],
        configuration: "configuration-one",
        cells: refs.map((ref) => fresh(ref.language)),
      })),
      saveContentTranslations: save,
    });
    await edit(el, "Mine");
    await edit(el, "", "001", "fr");
    button(el, "save").click();
    await vi.waitFor(() => expect(input(el)?.disabled).toBe(true));
    changed = true;
    button(el, "review-batch").click();
    await vi.waitFor(() => expect(review(el)?.textContent).toContain("Mine"));
    expect(review(el)?.textContent).toContain("Before");
    expect(review(el, "fr")?.textContent).toContain("Current");
    expect(button(el, "save").disabled).toBe(true);
    const keep =
      review(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-choice=keep]")!;
    expect(keep.disabled).toBe(mode !== "committed");
    if (mode === "committed") await choose(el, "keep");
    else await choose(el, "replace");
    expect(review(el)).toBeNull();
    expect(button(el, "save").disabled).toBe(true);
    await choose(el, "keep", "fr");
    expect(input(el, "001", "fr")?.value).toBe("");
    expect(button(el, "save").disabled).toBe(false);
    button(el, "save").click();
    await expectComplete(el);
    expect(api.saveContentTranslations).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]![0]).toEqual({
      edits: [
        {
          kind: "product",
          id: "001",
          language: "fr",
          field: "name",
          expected: "latest-fr",
          text: null,
        },
      ],
    });
  },
);

it.each(["success", "failure"])(
  "keeps a reopened uncertain batch after an older review's %s",
  async (outcome) => {
    const held = deferred<{
      config: typeof config;
      required: string[];
      configuration: string;
      cells: TranslationCell[];
    }>();
    const save = vi.fn().mockRejectedValue({ code: "connection.failed" });
    const { el, api } = await mount({
      saveContentTranslations: save,
      getContentTranslationCells: vi.fn(() => held.promise),
    });
    await edit(el, "Old draft");
    button(el, "save").click();
    await vi.waitFor(() => expect(input(el)?.disabled).toBe(true));
    button(el, "review-batch").click();
    await vi.waitFor(() => expect(api.getContentTranslationCells).toHaveBeenCalledOnce());
    el.open = false;
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-test=loading]")).toBeNull());
    await edit(el, "New draft");
    button(el, "save").click();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(input(el)?.disabled).toBe(true));
    const current = save.mock.calls[1]![0];
    if (outcome === "success")
      held.resolve({
        config,
        required: [],
        configuration: "configuration-one",
        cells: [cell("001")],
      });
    else held.reject({ code: "connection.failed" });
    await held.promise.catch(() => undefined);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await el.updateComplete;
    await windowFor(el).updateComplete;
    expect(input(el)?.value).toBe("New draft");
    expect(review(el)).toBeNull();
    expect(button(el, "save").textContent).toContain(t("translations.retry_batch"));
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toContain(
      t("translations.uncertain"),
    );
    button(el, "save").click();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(3));
    expect(save.mock.calls[2]![0]).toBe(current);
  },
);

it("names a full disk at the bottom of the form and holds no uncertain batch", async () => {
  expect(codeMessage("storage.disk_full")).not.toBe(codeMessage("server.internal"));
  const save = vi.fn().mockRejectedValue({ code: "storage.disk_full" });
  const { el } = await mount({ saveContentTranslations: save });
  await edit(el, "Draft");
  button(el, "save").click();
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      codeMessage("storage.disk_full"),
    ),
  );
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).not.toContain(
    t("translations.uncertain"),
  );
  expect(button(el, "save").textContent).toContain(t("translations.save_next"));
  expect(input(el)?.disabled).toBe(false);
});

it("still holds the batch as uncertain when a save fails inside the server", async () => {
  const save = vi.fn().mockRejectedValue({ code: "server.internal" });
  const { el } = await mount({ saveContentTranslations: save });
  await edit(el, "Draft");
  button(el, "save").click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      t("translations.uncertain"),
    ),
  );
  expect(button(el, "save").textContent).toContain(t("translations.retry_batch"));
});

it("reviews one of 150 items across suggestion pages and saves only the shown languages", async () => {
  const refs = Array.from({ length: 150 }, (_, i) => ({ kind: "product" as const, id: String(i) }));
  const offers = refs.flatMap(({ id }) =>
    ["es", "fr"].map((language) => ({
      id: id + language,
      kind: "product" as const,
      itemId: id,
      language,
      item: { name: "STAFF " + id },
      text: "Name " + id + language,
      placeholder: false,
      fix: null,
      offered: true,
      stale: false,
      cell: cell(id, language),
      expected: cell(id, language).expected,
    })),
  );
  let changed = false;
  const api = {
    saveContentTranslations: vi
      .fn(async () => ({ saved: [cell("149")] }))
      .mockRejectedValueOnce(new Error("offline")),
    getContentTranslationReferences: async () => refs,
    getContentSuggestions: async ({ after }: { after?: string } = {}) => {
      const start = Number(after ?? 0);
      return {
        ...suggestions(),
        suggestions: offers
          .slice(start, start + 100)
          .map((o) => (changed && o.itemId === "148" ? { ...o, expected: "corrected" } : o)),
        next: start + 100 < offers.length ? String(start + 100) : null,
      };
    },
    getContentTranslationTargets: async (query: TranslationQuery) => {
      if (!("targets" in query)) throw new Error("Expected an exact item");
      return result(
        query.targets.map(({ id }) => {
          const item = row(id, query.languages);
          if (changed && id === "148") item.cells[1]!.expected = "corrected";
          return item;
        }),
      );
    },
  };
  const review = await openTranslationReview(api, config, ["es"]);
  expect(review.total).toBe(150);
  const last = await review.read(149);
  expect(last.item.cells.map((c) => c.language)).toEqual(["en", "es"]);
  expect(last.drafts.submission().edits).toEqual([
    expect.objectContaining({ id: "149", language: "es", text: "Name 149es" }),
  ]);
  last.drafts.undoSuggestion(last.item.cells[1]!);
  expect((await review.read(148)).item.id).toBe("148");
  expect((await review.read(149)).drafts.value(cell("149"))).toBe("Name 149es");
  const dismissal = last.drafts.submission();
  await expect(review.save(dismissal)).rejects.toThrow("offline");
  expect((await review.read(149)).drafts.value(cell("149"))).toBe("Name 149es");
  await review.save(dismissal);
  changed = true;
  expect(api.saveContentTranslations).toHaveBeenLastCalledWith({
    edits: [
      expect.objectContaining({ id: "149", language: "es", text: null, suggestionId: "149es" }),
    ],
  });
  expect((await review.read(149)).drafts.staged()).toEqual([]);
  expect((await review.read(148)).drafts.value(cell("148"))).toBe("Name 148es");
});

it("keeps Undo when typing over a correction and restores the saved name before saving", async () => {
  setLocale("en-GB");
  const saved = cell("one", "en", "Cakee");
  const cells = [saved, cell("one", "es")];
  const drafts = new TranslationDrafts(config, cells, [
    {
      id: "fix",
      kind: "product",
      itemId: saved.id,
      language: "en",
      item: { name: "Staff cake" },
      text: null,
      placeholder: false,
      offered: true,
      stale: false,
      cell: saved,
      expected: saved.expected,
      fix: { field: "en", wrong: "Cakee", right: "Cake" },
    },
    {
      id: "note",
      kind: "product",
      itemId: saved.id,
      language: null,
      item: { name: "Staff cake" },
      text: null,
      placeholder: true,
      offered: false,
      stale: false,
      cell: null,
      expected: null,
      fix: null,
    },
  ]);
  const { el } = await mountWidget<ContentTranslationWindow>(
    "dashboard-content-translation-window",
    {
      rows: [{ ...row("one"), cells }],
      languages: ["en", "es"],
      anchor: "en",
      drafts,
    },
  );
  const root = el.shadowRoot!;
  const field = root.querySelector("wt-input")!;
  expect(root.querySelector('[lang="es"].language')?.textContent).toContain(
    t("suggestions.placeholder"),
  );
  expect(root.querySelector('[lang="en"].language')?.textContent).not.toContain(
    t("suggestions.placeholder"),
  );
  expect(field.value).toBe("Cake");
  expect(field.suggestion).toBe("Suggested");
  expect(root.textContent).toContain("Was: Cakee");
  await document.fonts.ready;
  expect(root.querySelector('wt-input[lang="es"]')!.getBoundingClientRect().top).toBe(
    field.getBoundingClientRect().top,
  );
  await userEvent.fill(field.shadowRoot!.querySelector("input")!, "Chocolate cake");
  expect(field.suggestion).toBe("");
  expect(drafts.personalSubmission().edits).toHaveLength(1);
  await userEvent.click(page.getByRole("button", { name: "Undo suggestion" }));
  expect.soft(root.activeElement).toBe(field);
  expect(field.value).toBe("Cakee");
  expect(drafts.personalSubmission().edits).toHaveLength(0);
  expect(root.textContent).not.toContain("Was: Cakee");
  expect(field.querySelector("wt-icon-button")).toBeNull();
  expect(drafts.submission().edits).toEqual([
    expect.objectContaining({ text: "Cakee", suggestionId: "fix" }),
  ]);
});

it("shows every review language in pairs on desktop and a single column on a phone", async () => {
  const item = row("one");
  const { el } = await mountWidget<ContentTranslationWindow>(
    "dashboard-content-translation-window",
    {
      rows: [item],
      languages: config.languages,
      anchor: "en",
      drafts: new TranslationDrafts(config, item.cells, []),
    },
  );
  const positions = () =>
    [...el.shadowRoot!.querySelectorAll("wt-input")].map(
      (input) => input.getBoundingClientRect().top,
    );
  const [main, second, third] = positions();
  expect
    .soft(el.shadowRoot!.querySelector("a")!.getBoundingClientRect().top)
    .toBeLessThan(el.shadowRoot!.querySelector(".item-details")!.getBoundingClientRect().bottom);
  expect
    .soft(el.shadowRoot!.querySelector("a")!.getBoundingClientRect().bottom)
    .toBeGreaterThan(el.shadowRoot!.querySelector(".item-details")!.getBoundingClientRect().top);
  expect(second).toBe(main);
  expect(third).toBeGreaterThan(main!);
  el.width = "phone";
  await el.updateComplete;
  const phone = positions();
  expect(phone).toHaveLength(3);
  expect(phone[1]).toBeGreaterThan(phone[0]!);
  expect(phone[2]).toBeGreaterThan(phone[1]!);
});

it("jumps to the first review language below the phone viewport and clears the line at the end", async () => {
  setLocale("en-GB");
  await page.viewport(390, 650);
  const languages = ["en", "es", "fr", "it", "de", "pt", "nl"];
  const settings = { ...config, languages };
  const slow = deferred<void>(),
    skip = deferred<void>();
  const { el } = await mountWidget<ContentTranslationsDialog>(
    "dashboard-content-translations-dialog",
    {
      open: true,
      language: "es",
      config: settings,
      reviewNames: true,
      api: {
        getContentTranslationReferences: async () =>
          ["001", "002"].map((id) => ({ kind: "product", id })),
        getContentSuggestions: async () => ({ ...suggestions(), config: settings, next: null }),
        getContentTranslationTargets: async ({
          targets,
          languages: shown,
        }: {
          targets: { id: string }[];
          languages: string[];
        }) => {
          const id = targets[0]!.id;
          if (id === "002") await skip.promise;
          if (shown.length === 6) await slow.promise;
          return { ...result([row(id, shown)]), config: settings };
        },
      } as unknown as DashboardApi,
    },
  );
  const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
  await vi.waitFor(() =>
    expect(
      el.shadowRoot!.querySelector("wt-icon-button[data-test=previous]")?.getAttribute("icon"),
    ).toBe("chevron-left"),
  );
  const item = windowFor(el).shadowRoot!;
  const link = item.querySelector("a")!;
  const previous = el.shadowRoot!.querySelector("[data-test=previous]")!;
  const arrow = previous.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(arrow).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect.soft(item.textContent).toContain("Product");
  expect
    .soft(link.getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(previous.getBoundingClientRect().top);
  expect.soft(Number(getComputedStyle(link).fontWeight)).toBeGreaterThan(400);
  expect.soft(el.shadowRoot!.querySelector("wt-modal")!.heading).toBe("Review translations");
  expect
    .soft(
      windowFor(el)
        .shadowRoot!.querySelector('[role="group"][aria-label="English (main)"] wt-input')
        ?.getAttribute("label"),
    )
    .toBe("Customer-facing name");
  const jump = () => actions.shadowRoot!.querySelector("button");
  await vi.waitFor(() => expect(jump()?.textContent).toContain("Dutch"));
  expect(jump()!.textContent).not.toContain("English");
  const first = jump()!.textContent.trim().split(", ")[0];
  await userEvent.click(jump()!);
  expect(windowFor(el).shadowRoot!.activeElement?.textContent.trim()).toBe(first);
  await vi.waitFor(() => expect(jump()).toBeNull());
  button(el, "skip").click();
  await vi.waitFor(() => expect(windowFor(el).rows).toHaveLength(0));
  const picker = el.shadowRoot!.querySelector("wt-combobox")!;
  const list = picker.shadowRoot!;
  list.querySelector<HTMLElement>(".trigger")!.click();
  await vi.waitFor(() => expect(list.querySelector("[role=option]")).toBeTruthy());
  expect.soft(el.shadowRoot!.querySelector("[data-test=loading]")).toBeTruthy();
  skip.resolve();
  await vi.waitFor(() => expect(windowFor(el).rows[0]?.id).toBe("002"));
  expect.soft(list.querySelector(":popover-open")).toBeTruthy();
  if (!list.querySelector(":popover-open")) list.querySelector<HTMLElement>(".trigger")!.click();
  for (const length of [5, 4]) {
    list.querySelectorAll<HTMLElement>("[role=option]")[length]!.click();
    await vi.waitFor(() => expect(picker.values).toHaveLength(length));
    if (length === 5) await vi.waitFor(() => expect(windowFor(el).rows).toHaveLength(0));
    else slow.resolve();
    expect(list.querySelector(":popover-open")).toBeTruthy();
  }
  await vi.waitFor(() => expect(windowFor(el)?.languages).toHaveLength(5));
  await vi.waitFor(() => expect(windowFor(el).rows[0]?.id).toBe("002"));
  await page.viewport(1280, 900);
});

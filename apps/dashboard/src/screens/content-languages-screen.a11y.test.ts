import type {
  TranslationQuery,
  TranslationItemPage,
  TranslationCell,
} from "@waitron/menu/src/content-translation-types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardApi, LanguageTranslationGaps } from "../api/client.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { page, userEvent } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
registerIcons(DASHBOARD_ICONS);
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./content-languages-screen.js";
import type { ContentLanguagesScreen } from "./content-languages-screen.js";

const LOADED = () => Promise.resolve({ defaultLanguage: "es", languages: ["es", "ca", "en"] });

const NO_RULES = { required: [], official: [] };
const VALENCIA = {
  required: ["ca", "es"],
  official: ["es", "ca", "gl", "eu"],
};

function stubApi(
  read: () => Promise<unknown>,
  rules: unknown = NO_RULES,
  gaps: unknown = [],
): DashboardApi {
  const waiting = (gaps as { waiting?: number }[]).find((row) => row.waiting)?.waiting ?? 0;
  return {
    getContentLanguages: vi.fn(read),
    getContentLanguageRules: vi.fn().mockResolvedValue(rules),
    getContentTranslationGaps: vi.fn(async () =>
      (gaps as LanguageTranslationGaps[]).map(({ language, gaps }) => ({
        language,
        count: gaps.length && waiting ? 1310 : gaps.length,
        missing: gaps.length && waiting ? 1310 - waiting : undefined,
      })),
    ),
    getContentSuggestions: vi.fn(async () => ({
      config: { defaultLanguage: "es", languages: ["es", "ca", "en"] },
      required: [],
      configuration: "suggestion-config",
      run: waiting ? { state: "done", waiting, waitingByLanguage: { ca: waiting } } : null,
      suggestions: [],
      next: null,
      service: waiting ? "on" : "not_connected",
      cloudOrigin: null,
    })),
    getContentTranslationReferences: vi.fn(async () => [{ kind: "product", id: "dish" }]),
    getContentTranslationTargets: vi.fn(
      async (query: TranslationQuery): Promise<TranslationItemPage> => {
        const language =
          "missing" in query && query.missing.mode === "language" ? query.missing.language : "ca";
        const rows = (
          (gaps as LanguageTranslationGaps[]).find((row) => row.language === language)?.gaps ?? []
        ).map((gap) => {
          const owners: TranslationCell["owners"] =
            gap.kind === "product"
              ? { kind: "product", parentId: null }
              : gap.kind === "section"
                ? { kind: "section", menuId: gap.parent!.id }
                : { kind: "unit" };
          return {
            kind: gap.kind,
            id: gap.id,
            name: gap.name,
            parent: gap.parent,
            owners,
            cells: query.languages.flatMap((language) =>
              (gap.kind === "unit" ? (["name", "abbreviation"] as const) : (["name"] as const)).map(
                (field): TranslationCell => ({
                  kind: gap.kind,
                  id: gap.id,
                  language,
                  field,
                  owners,
                  text: language === "es" ? "Default name" : null,
                  inheritedText: null,
                  effectiveText: null,
                  defaultText: "Default name",
                  inheritedDefaultText: null,
                  effectiveDefaultText: "Default name",
                  staffText: field === "abbreviation" ? "kg" : gap.name,
                  eligible: true,
                  unavailableReason: null,
                  expected: `token-${gap.id}-${language}-${field}`,
                }),
              ),
            ),
          };
        });
        return {
          config: { defaultLanguage: "es", languages: ["es", "ca", "en"] },
          required: ["ca", "es"],
          configuration: "suggestion-config",
          next: null,
          rows,
          total: rows.length,
        };
      },
    ),
  } as unknown as DashboardApi;
}

async function flush(el: ContentLanguagesScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const initialUrl = location.href;
beforeEach(() => history.replaceState(null, "", "/translations"));
afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", initialUrl);
});

describe.each(["light", "dark"] as const)("content-languages-screen a11y (%s theme)", (theme) => {
  it.each([
    ["en-GB", 390],
    ["en-GB", 1280],
    ["es-ES", 390],
    ["es-ES", 1280],
  ] as const)("hovered language actions are accessible in %s at %i px", async (locale, width) => {
    const previous = currentLocale();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    setLocale(locale);
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const { el, host } = await mountWidget<ContentLanguagesScreen>(
        "dashboard-content-languages-screen",
        {
          api: stubApi(LOADED, VALENCIA, [
            { language: "es", gaps: [] },
            {
              language: "ca",
              waiting: 149,
              gaps: [{ kind: "product", id: "dish", name: "STAFF Soup", reason: "partial" }],
            },
            { language: "en", gaps: [] },
          ]),
        },
        theme,
      );
      await flush(el);
      const table = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
        "wt-data-table[data-test=languages]",
      )!;
      await table.updateComplete;
      const action = table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-test=missing-translations-ca]",
      )!;
      await action.updateComplete;
      if (locale === "en-GB") {
        expect.soft(action.textContent).toContain("1,161 missing");
        expect
          .soft(el.shadowRoot!.querySelector("[data-test=required-gaps-ca]")?.textContent)
          .toContain("1,310");
      }
      const review = table.shadowRoot!.querySelector("[data-test=review-translations-ca]")!;
      const badge = table.shadowRoot!.querySelector('[part~="required-language"]')!;
      const gap = (left: Element, right: Element) => {
        const a = left.getBoundingClientRect(),
          b = right.getBoundingClientRect();
        return Math.max(b.left - a.right, b.top - a.bottom);
      };
      expect.soft(gap(badge, review)).toBeGreaterThanOrEqual(8);
      expect.soft(gap(review, action)).toBeGreaterThanOrEqual(8);
      const trigger = action.shadowRoot!.querySelector("a")!;
      const icon = action.querySelector("wt-icon")!;
      await icon.updateComplete;
      expect(icon.shadowRoot!.querySelector("svg")).not.toBeNull();
      const edge = document.documentElement.clientWidth;
      const box = trigger.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(edge);
      await userEvent.hover(trigger);
      expect(trigger.matches(":hover")).toBe(true);
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: host,
        path: `__screenshots__/look/a1654-page-${locale}-${theme}-${width}.png`,
      });
      await userEvent.click(trigger);
      await flush(el);
      expect(
        el
          .shadowRoot!.querySelector("dashboard-content-translations-dialog")!
          .shadowRoot!.querySelector("wt-modal")!.open,
      ).toBe(true);
      const dialog = el.shadowRoot!.querySelector("dashboard-content-translations-dialog")!;
      await vi.waitFor(() => {
        const window = dialog.shadowRoot!.querySelector("dashboard-content-translation-window");
        const field = window?.shadowRoot?.querySelector('wt-input[lang="ca"]');
        expect(field).toBeInstanceOf(HTMLElement);
        expect(field!.shadowRoot!.querySelector("input")!.value).toBe("");
        expect(field!.shadowRoot!.querySelector("input")!.placeholder).toBe(
          t("translations.blank").replace(
            "{language}",
            new Intl.DisplayNames([locale], { type: "language" }).of("es")!,
          ),
        );
        expect(dialog.shadowRoot!.querySelector('[data-test="read-error"]')).toBeNull();
      });
      await expectNoA11yViolations(host);
      await page.screenshot({
        element: dialog.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("dialog")!,
        path: `__screenshots__/look/a1654-editor-${locale}-${theme}-${width}.png`,
      });
    } finally {
      setLocale(previous);
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it.each([
    ["loaded", LOADED],
    ["loading", () => new Promise(() => {})],
    ["load failed", () => Promise.reject(new Error("offline"))],
  ] as const)("renders the %s state accessibly", async (_state, read) => {
    const { el, host } = await mountWidget<ContentLanguagesScreen>(
      "dashboard-content-languages-screen",
      { api: stubApi(read) },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders required languages accessibly", async () => {
    const { el, host } = await mountWidget<ContentLanguagesScreen>(
      "dashboard-content-languages-screen",
      {
        api: stubApi(
          () => Promise.resolve({ defaultLanguage: "es", languages: ["es", "ca"] }),
          VALENCIA,
        ),
      },
      theme,
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-data-table")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it.each([
    [
      "a required language with missing names",
      [
        { language: "es", gaps: [] },
        {
          language: "ca",
          gaps: [
            { kind: "product", id: "prod-1", name: "STAFF Bread", reason: "partial" },
            {
              kind: "section",
              id: "section-1",
              name: "STAFF Drinks",
              reason: "absent",
              parent: { id: "menu-1", name: "Lunch" },
            },
          ],
        },
        {
          language: "en",
          gaps: [{ kind: "unit", id: "unit-1", name: "portion", reason: "partial" }],
        },
      ],
    ],
    [
      "nothing missing anywhere",
      [
        { language: "es", gaps: [] },
        { language: "ca", gaps: [] },
        { language: "en", gaps: [] },
      ],
    ],
  ])("renders the missing translations with %s accessibly", async (_state, gaps) => {
    const { el, host } = await mountWidget<ContentLanguagesScreen>(
      "dashboard-content-languages-screen",
      { api: stubApi(LOADED, VALENCIA, gaps) },
      theme,
    );
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("wt-disclosure")).toHaveLength(0);
    expect(el.shadowRoot!.querySelector("dashboard-content-translations-dialog")).not.toBeNull();
    await el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
      "wt-data-table[data-test=languages]",
    )!.updateComplete;
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
      "wt-data-table[data-test=languages]",
    )!
      .shadowRoot!.querySelector<HTMLElement>(
        gaps.find(({ language }) => language === "ca")!.gaps.length
          ? "[data-test=missing-translations-ca]"
          : "a.row-activate[href='/translations/language/ca']",
      )!
      .click();
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders a failed read of the missing translations accessibly", async () => {
    const api = stubApi(LOADED, VALENCIA);
    vi.mocked(api.getContentTranslationGaps).mockRejectedValue(new Error("offline"));
    const { el, host } = await mountWidget<ContentLanguagesScreen>(
      "dashboard-content-languages-screen",
      { api },
      theme,
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=gaps-error]")).not.toBeNull();
    await el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
      "wt-data-table[data-test=languages]",
    )!.updateComplete;
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
      "wt-data-table[data-test=languages]",
    )!
      .shadowRoot!.querySelector<HTMLElement>("a.row-activate[href='/translations/language/ca']")!
      .click();
    await flush(el);
    await expectNoA11yViolations(host);
  });
});

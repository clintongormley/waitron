import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import { resolveInstalledContentLanguageNote } from "@waitron/country-packs";
import { resolveContentText } from "@waitron/shared";
import type { DashboardApi } from "../api/client.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { ContentLanguagesScreen } from "./content-languages-screen.js";
import "./content-languages-screen.js";

registerIcons(DASHBOARD_ICONS);

const viewport = { width: window.innerWidth, height: window.innerHeight };
afterEach(async () => {
  cleanupWidgets();
  setLocale("es-ES");
  await page.viewport(viewport.width, viewport.height);
});

describe.each(["light", "dark"] as const)("regional translation warnings (%s)", (theme) => {
  const requiredNote = resolveInstalledContentLanguageNote({ country: "ES", area: "Barcelona" })!;
  const config = { defaultLanguage: "en", languages: ["es", "ar", "ca", "en", "en-GB"] };
  it.each([390, 1280])(
    "keeps the full note readable and actions reachable at %i px",
    async (width) => {
      await page.viewport(width, 850);
      expect(window.innerWidth).toBe(width);
      for (const locale of ["en-GB", "es-ES"]) {
        cleanupWidgets();
        setLocale(locale);
        const api = {
          getContentLanguages: vi.fn().mockResolvedValue(config),
          getContentLanguageRules: vi.fn().mockResolvedValue({
            required: ["es", "ca"],
            official: ["es", "ca"],
            requiredNote,
          }),
          getContentSuggestions: vi.fn().mockResolvedValue({
            config,
            required: ["es", "ca"],
            configuration: "suggestion-config",
            waitingFixes: 0,
            run: null,
            suggestions: [],
            next: null,
            service: "on",
            cloudOrigin: null,
          }),
          getContentTranslationGaps: vi.fn().mockResolvedValue([
            { language: "es", count: 0 },
            { language: "ca", count: 12345 },
            { language: "en", count: 0 },
            { language: "ar", count: 0 },
          ]),
        } as unknown as DashboardApi;
        const { el, host } = await mountWidget<ContentLanguagesScreen>(
          "dashboard-content-languages-screen",
          { api, canViewVenue: true },
          theme,
        );
        const table = () =>
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
            "[data-test=languages]",
          );
        const note = () =>
          el.shadowRoot!.querySelector<HTMLElement>("[data-test=required-gaps-ca]");
        await vi.waitFor(() => expect(note()).toBeInstanceOf(HTMLElement));
        const area = resolveContentText(requiredNote.area, locale, "en");
        expect(note()!.textContent).toContain(area);
        expect(note()!.textContent).toContain("12345");
        expect(getComputedStyle(note()!).whiteSpace).toBe("normal");
        expect(note()!.scrollWidth).toBeLessThanOrEqual(note()!.clientWidth + 1);
        expect(note()!.scrollHeight).toBeLessThanOrEqual(note()!.clientHeight + 1);
        await table()!.updateComplete;
        expect(table()!.columns).toHaveLength(width === 390 ? 2 : 3);
        expect(table()!.rows.filter((code) => code !== "en-GB")).toEqual(["en", "ca", "ar", "es"]);
        const regional = table()!.shadowRoot!.querySelector('[data-row-key="en-GB"]')!;
        const rowBounds = regional.getBoundingClientRect();
        const name = regional.querySelector('[part="language-name"]')!.getBoundingClientRect();
        const status = regional.querySelector('[part="language-meta"]')!.getBoundingClientRect();
        expect(name.top - rowBounds.top).toBeCloseTo(rowBounds.bottom - status.bottom, -1);
        if (width === 390) {
          const completeRequired = table()!.shadowRoot!.querySelector('[data-row-key="es"]');
          expect(completeRequired?.textContent?.toLocaleLowerCase(locale)).toContain(
            t("content_gaps.none").toLocaleLowerCase(locale),
          );
        }
        const action = table()!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
          "[data-test=missing-translations-ca]",
        )!;
        const row = action.closest("tr")!;
        expect(row.querySelector('[part~="required-language"]')?.textContent).toContain(
          fill("venue_languages.required_in", { area }),
        );
        const chevron = row.querySelector('td:last-child [part="row-link-chevron"]');
        expect(chevron?.closest("td")?.querySelector("a[href]")?.getAttribute("href")).toBe(
          "/translations/language/ca",
        );
        expect(action.closest("td")).not.toBe(chevron?.closest("td"));
        expect(getComputedStyle(row.querySelector('[part~="required-language"]')!).display).toBe(
          width === 390 ? "block" : "inline-flex",
        );
        await action.updateComplete;
        const link = action.shadowRoot!.querySelector("a[href]")!;
        const icon = action.querySelector("wt-icon")!;
        await icon.updateComplete;
        expect(icon.shadowRoot!.querySelector("svg path")).not.toBeNull();
        const text = [...action.childNodes].find((node) => node.textContent?.includes("12345"))!;
        const range = document.createRange();
        range.selectNodeContents(text);
        expect([...range.getClientRects()]).toHaveLength(1);
        const bounds = link.getBoundingClientRect();
        expect(bounds.width).toBeGreaterThan(0);
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThanOrEqual(width);
        await userEvent.hover(link);
        expect(link.matches(":hover")).toBe(true);
        await expectNoA11yViolations(host);
        await page.screenshot({
          element: el,
          path: `__screenshots__/look/a1654-translations-${locale}-${theme}-${width}.png`,
        });
      }
    },
  );
});

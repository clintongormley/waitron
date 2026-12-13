import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { registerIcons, setHelpMode } from "@waitron/ui";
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
  setHelpMode(false);
  setLocale("es-ES");
  await page.viewport(viewport.width, viewport.height);
});

describe.each(["light", "dark"] as const)("regional translation warnings (%s)", (theme) => {
  it.each([390, 1280])(
    "keeps the full note readable and actions reachable at %i px",
    async (width) => {
      await page.viewport(width, 850);
      expect(window.innerWidth).toBe(width);
      for (const locale of width === 390 ? ["en-GB", "es-ES", "ca-ES"] : ["en-GB", "es-ES"]) {
        cleanupWidgets();
        setLocale(locale);
        const language = width === 390 ? "ca-ES-valencia" : "ca";
        const requiredCodes = ["es", language];
        const config = { defaultLanguage: "en", languages: ["es", "ar", language, "en", "en-GB"] };
        const requiredNote = resolveInstalledContentLanguageNote({
          country: "ES",
          area: width === 390 ? "Valencia" : "Barcelona",
        })!;
        const api = {
          getContentLanguages: vi.fn().mockResolvedValue(config),
          getContentLanguageRules: vi.fn().mockResolvedValue({
            required: requiredCodes,
            official: requiredCodes,
            requiredNote,
          }),
          getContentSuggestions: vi.fn().mockResolvedValue({
            config,
            required: requiredCodes,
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
            { language, count: 12345 },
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
          el.shadowRoot!.querySelector<HTMLElement>(`[data-test="required-gaps-${language}"]`);
        await vi.waitFor(() => expect(note()).toBeInstanceOf(HTMLElement));
        const area = resolveContentText(requiredNote.area, locale, "en");
        expect(note()!.textContent).toContain(area);
        expect(note()!.textContent).toContain("12345");
        expect(getComputedStyle(note()!).whiteSpace).toBe("normal");
        expect(note()!.scrollWidth).toBeLessThanOrEqual(note()!.clientWidth + 1);
        expect(note()!.scrollHeight).toBeLessThanOrEqual(note()!.clientHeight + 1);
        await expect.poll(() => table()!.hasAttribute("phone-rows")).toBe(width === 390);
        expect(table()!.columns).toHaveLength(3);
        expect(table()!.rows.filter((code) => code !== "en-GB")).toEqual([
          "en",
          language,
          "ar",
          "es",
        ]);
        const regional = table()!.shadowRoot!.querySelector('[data-row-key="en-GB"]')!;
        if (width === 390) {
          expect(
            regional.querySelector('[part="phone-row-title"]')?.textContent?.trim(),
          ).toBeTruthy();
          expect(
            regional.querySelector('[part="phone-row-detail"]')?.textContent?.trim(),
          ).toBeTruthy();
          const main = table()!.shadowRoot!.querySelector('[data-row-key="en"]')!;
          const mainTag = main.querySelector('[part="main-language"]')!.getBoundingClientRect();
          const complete = main.querySelector('[part="language-meta"]')!.getBoundingClientRect();
          expect(complete.top).toBeLessThan(mainTag.bottom);
          const completeRequired = table()!.shadowRoot!.querySelector('[data-row-key="es"]');
          expect(completeRequired?.textContent?.toLocaleLowerCase(locale)).toContain(
            t("content_gaps.none").toLocaleLowerCase(locale),
          );
        }
        const action = table()!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
          `[data-test="missing-translations-${language}"]`,
        )!;
        const row = action.closest("tr")!;
        expect(row.querySelector('[part~="required-language"]')?.textContent).toContain(
          fill("venue_languages.required_in", { area }),
        );
        const chevron = row.querySelector('td:last-child [part="row-link-chevron"]');
        expect(chevron?.closest("td")?.querySelector("a[href]")?.getAttribute("href")).toBe(
          `/translations/language/${language}`,
        );
        expect(action.closest("td")).not.toBe(chevron?.closest("td"));
        const required = row.querySelector('[part~="required-language"]')!;
        expect(required.querySelector("wt-help-tooltip")).not.toBeNull();
        if (width === 390) {
          const details = row.querySelector('[part="phone-row-detail"]')!;
          expect(details.contains(required)).toBe(true);
          expect(details.contains(action)).toBe(true);
          const scroll = table()!.shadowRoot!.querySelector(".scroll")!;
          expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
        } else {
          expect(getComputedStyle(required).display).toBe("inline-flex");
          const bounds = regional.getBoundingClientRect();
          const name = regional.querySelector('[part="language-name"]')!.getBoundingClientRect();
          const status = regional.querySelector('[part="language-meta"]')!.getBoundingClientRect();
          expect(name.top - bounds.top).toBeCloseTo(bounds.bottom - status.bottom, -1);
        }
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
        if (width === 390 && locale === "ca-ES") {
          const help = required.querySelector("wt-help-tooltip")!;
          setHelpMode(true);
          await help.updateComplete;
          const trigger = help.shadowRoot!.querySelector("button")!;
          const scroll = table()!.shadowRoot!.querySelector(".scroll")!;
          expect(trigger.getBoundingClientRect().right).toBeLessThanOrEqual(
            scroll.getBoundingClientRect().right,
          );
          expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
          await userEvent.click(trigger);
          expect(help.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
          expect(el.shadowRoot!.querySelector("dashboard-content-translations-dialog")?.open).toBe(
            false,
          );
          setHelpMode(false);
        }
        await expectNoA11yViolations(host);
        await page.screenshot({
          element: el,
          path: `__screenshots__/look/a1654-translations-${locale}-${theme}-${width}.png`,
        });
      }
    },
  );
});

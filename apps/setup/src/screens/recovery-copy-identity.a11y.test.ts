import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { SetupApi } from "../api/client.js";
import {
  DRIVE_BACKUP,
  RESTORABLE_PREVIEW,
  cleanupWidgets,
  driveChoice,
  expectNoA11yViolations,
  mountWidget,
} from "../widgets/test-helpers.js";
import { SetupRecoveryCopy } from "./recovery-copy.js";
import { setLocale, t } from "../i18n/t.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

it.each(["light", "dark"] as const)(
  "the sheet comparison preview stays readable in %s",
  async (theme) => {
    const previous = [window.innerWidth, window.innerHeight] as const;
    const saved = {
      sourceId: "selected-copy",
      fiscalSelection: RESTORABLE_PREVIEW.fiscalSelection,
      createdAt: "2026-10-18T17:29:32.728Z",
      environment: "production",
      nodeId: "3262bf78-1d78-4b10-bae6-61fda564d5e8",
      nodeRecoveryKeyName: "2026-10-18 · K7QF",
      taxpayer: { legalName: "Olive Dining SL", taxId: "B12345674" },
      venueName: "Central Olive",
    };
    try {
      const { el, host } = await mountWidget<SetupRecoveryCopy>(
        "setup-recovery-copy",
        {
          mainFor: null,
          api: new SetupApi("", async () => new Response(JSON.stringify(saved))),
          file: driveChoice(DRIVE_BACKUP),
          masterKey: "synthetic-archive-password",
        },
        theme,
      );
      void el.review();
      const pageRoot = () => el.shadowRoot!.querySelector("setup-restore-check")?.shadowRoot;
      await vi.waitFor(() => expect(pageRoot()?.textContent).toContain("3262 BF78"));
      for (const locale of ["en-GB", "es-ES"] as const) {
        setLocale(locale);
        await el.updateComplete;
        for (const width of [390, 1280]) {
          await page.viewport(width, 1100);
          expect(window.innerWidth).toBe(width);
          const values = Array.from(pageRoot()!.querySelectorAll("dd"));
          expect(values.map((value) => value.textContent)).toContain("3262 BF78");
          expect(values.map((value) => value.textContent)).toContain(
            `2026-10-18 · K7QF${t("restore.facts.key_note")}`,
          );
          expect(el.getBoundingClientRect().right).toBeLessThanOrEqual(width);
          expect(pageRoot()!.textContent).not.toContain(saved.nodeId);
          await expectNoA11yViolations(host);
          if (import.meta.env.VITE_A679_PDF_LOOK === "1")
            await page.screenshot({
              path: `__screenshots__/a679-pdf-preview/${locale}-${theme}-${width}.png`,
            });
        }
      }
    } finally {
      await page.viewport(previous[0], previous[1]);
    }
  },
);

import { afterEach, describe, expect, test } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { registerIcons, setHelpMode } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import type { SpecialDayPainter } from "./special-day-painter.js";
import {
  frame,
  grid,
  painterModel,
  part,
  pick,
  settle,
  specialDayApi,
  storedDay,
} from "../testing/special-day-painter-fixture.js";
import "./special-day-painter.js";

registerIcons({ close: "M3 3l10 10M13 3L3 13" });

const initialViewport = [innerWidth, innerHeight] as const;
afterEach(async () => {
  await page.viewport(...initialViewport);
  setHelpMode(false);
  cleanup();
  setLocale("en");
});

describe.each(["light", "dark"] as const)("special-day painter (%s)", (theme) => {
  test.each([
    "new",
    "stored",
    "department closed",
    "painting help",
    "zone closed behind",
    "refused",
    "adding dates",
    "deleting",
    "read-only",
    "offering",
  ])("%s", async (state) => {
    const wide = state === "department closed" || state === "zone closed behind";
    await page.viewport(wide ? 1280 : 360, wide ? 900 : 800);
    await mountThemed(`<special-day-painter></special-day-painter>`, theme);
    const painter = host.querySelector<SpecialDayPainter>("special-day-painter")!;
    painter.api = specialDayApi([], {
      days: { sd1: storedDay(), sd2: storedDay({ id: "sd2", name: "Navidad" }) },
      answer: () => ({
        code: "special_day.date_taken",
        params: { date: "2026-12-15", name: "Staff party", specialDayId: "sd7" },
      }),
      // Restaurant is closed all of 15 Dec, so its zone shows that behind its paint there.
      ...(state === "zone closed behind" && {
        season: (date: string) =>
          date === "2026-12-15"
            ? {}
            : {
                ranges: [{ periodId: "p2", startsAt: "20:00", endsAt: "23:30" }],
                zones: { z2: [{ startsAt: "21:00", endsAt: "22:00" }] },
              },
      }),
    });
    painter.model = painterModel();
    painter.specialDayId = state === "new" || state === "offering" ? null : "sd1";
    painter.date = state === "new" ? "2026-12-24" : state === "offering" ? "2026-12-25" : null;
    painter.holidays = [
      { id: "h1", date: "2026-12-25", name: "Navidad", scope: "national", sourceId: "es" },
    ];
    painter.readOnly = state === "read-only";
    painter.open = true;
    await settle(painter);
    await expect.poll(() => part(painter, "loading")).toBeNull();
    await settle(painter);
    if (state === "department closed") {
      painter
        .shadowRoot!.querySelector<HTMLInputElement>('input[name="closed.2026-12-15"]')!
        .click();
      await settle(painter);
    }
    if (state === "painting help") {
      setHelpMode(true);
      const help = painter.shadowRoot!.querySelector("wt-help-tooltip")!;
      await help.updateComplete;
      await userEvent.click(help.shadowRoot!.querySelector("button")!);
      await expect
        .poll(() => help.shadowRoot!.querySelector("[popover]")!.matches(":popover-open"))
        .toBe(true);
    }
    if (state === "zone closed behind") {
      await pick(painter, "zone:z2");
      const behind = grid(painter).shadowRoot!.querySelector(
        '.day[data-column="2026-12-15"] .all-closed.behind',
      );
      expect(behind?.textContent?.trim(), "closed-behind label drawn").toBe(
        "Restaurant closed all day",
      );
    }
    if (state === "refused") {
      painter.shadowRoot!.querySelector("wt-input[name=name]")!.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: "Renamed" },
          bubbles: true,
          composed: true,
        }),
      );
      await settle(painter);
      frame(painter).shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
      await expect.poll(() => frame(painter).refusal).not.toBe("");
      await settle(painter);
    }
    if (state === "adding dates") {
      const details = painter.shadowRoot!.querySelector("wt-disclosure")!;
      if (!details.open) await userEvent.click(details.shadowRoot!.querySelector("button")!);
      await expect.poll(() => part(painter, "add-dates")!.checkVisibility()).toBe(true);
      part(painter, "add-dates")!.click();
      await settle(painter);
      await painter.shadowRoot!.querySelector("add-dates-calendar")!.updateComplete;
    }
    if (state === "deleting") {
      part(painter, "delete")!.click();
      await settle(painter);
      await painter.shadowRoot!.querySelector("wt-delete-dialog")!.updateComplete;
    }
    if (state === "offering") {
      await expect.poll(() => part(painter, "offer")).not.toBeNull();
      await settle(painter);
    }
    await expectNoA11yViolations(host);
  });
});

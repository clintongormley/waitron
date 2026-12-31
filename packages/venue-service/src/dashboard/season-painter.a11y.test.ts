import { afterEach, describe, expect, test } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { registerIcons, setHelpMode } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import type { SeasonPainter } from "./season-painter.js";
import { grid, painterApi, painterModel, pick, settle } from "../testing/season-painter-fixture.js";
import "./season-painter.js";

registerIcons({ close: "M3 3l10 10M13 3L3 13" });

const initialViewport = [window.innerWidth, window.innerHeight] as const;
afterEach(async () => {
  await page.viewport(...initialViewport);
  setHelpMode(false);
  cleanup();
  setLocale("en");
});

describe.each(["light", "dark"] as const)("season painter (%s)", (theme) => {
  test.each([
    "department",
    "painting help",
    "zone",
    "zone closed behind",
    "change hours",
    "period dialog",
    "read-only",
    "read-only zone",
    "editable phone",
    "editable sideways",
    "read-only phone",
    "read-only sideways",
  ])("%s", async (state) => {
    const phone = state.endsWith("phone");
    const sideways = state.endsWith("sideways");
    await page.viewport(phone ? 360 : sideways ? 844 : 1280, phone ? 800 : sideways ? 340 : 900);
    await mountThemed(`<season-painter></season-painter>`, theme);
    const painter = host.querySelector<SeasonPainter>("season-painter")!;
    painter.api = painterApi();
    painter.model = painterModel();
    painter.seasonId = "winter";
    painter.departmentId = "d1";
    if (phone || sideways)
      painter.otherView = [
        { id: "hours", label: "Opening hours" },
        { id: "staffing", label: "Staffing", open: () => {} },
      ];
    painter.open = true;
    painter.readOnly = state.startsWith("read-only");
    if (phone || sideways) {
      await painter.updateComplete;
      const list = painter.shadowRoot!.querySelector("painter-day-list")!;
      await list.updateComplete;
      expect(list.shadowRoot!.textContent).toContain("Lunch");
      const strip = painter.shadowRoot!.querySelector("painter-day-strip")!;
      const box = list.getBoundingClientRect();
      const bounds = (selector: string) =>
        painter.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
      const view = bounds('[name="calendarView"]');
      const season = bounds(".season");
      const area = bounds("wt-combobox");
      expect(season.top).toBeGreaterThanOrEqual(view.bottom);
      expect(area.top - season.bottom).toBeLessThanOrEqual(8);
      if (sideways) {
        expect(season.right).toBeLessThanOrEqual(box.left);
        expect(strip.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          bounds(".phone-week").bottom,
        );
        expect(
          painter
            .shadowRoot!.querySelector("painter-frame")!
            .shadowRoot!.querySelector(".bar")!
            .getBoundingClientRect().top,
        ).toBeLessThan(30);
      }
      expect(
        sideways
          ? box.left >= strip.getBoundingClientRect().right
          : box.top >= strip.getBoundingClientRect().bottom,
      ).toBe(true);
    } else await settle(painter);
    if (state === "painting help") {
      setHelpMode(true);
      const help = painter.shadowRoot!.querySelector("wt-help-tooltip")!;
      await help.updateComplete;
      await userEvent.click(help.shadowRoot!.querySelector("button")!);
      await expect
        .poll(() => help.shadowRoot!.querySelector("[popover]")!.matches(":popover-open"))
        .toBe(true);
    }
    if (state === "zone" || state === "read-only zone") await pick(painter, "zone:z2");
    if (state === "zone closed behind") {
      await pick(painter, "zone:z2");
      const behind = grid(painter).shadowRoot!.querySelector(
        '.day[data-column="2"] .all-closed.behind',
      );
      expect(behind?.textContent?.trim(), "closed-behind label drawn").toBe(
        "Restaurant closed all day",
      );
    }
    if (state === "change hours") {
      grid(painter)
        .shadowRoot!.querySelector<HTMLButtonElement>('button[data-starts="13:00"]')!
        .click();
      await painter.updateComplete;
      const dialog = painter.shadowRoot!.querySelector("wt-modal")!;
      await dialog.updateComplete;
      const from = dialog.querySelector('[name="from"]')!.getBoundingClientRect();
      const to = dialog.querySelector('[name="to"]')!.getBoundingClientRect();
      expect(to.left).toBeGreaterThanOrEqual(from.right);
    }
    if (state === "period dialog") {
      painter.shadowRoot!.querySelector<HTMLElement>('[data-test="edit-p1"]')!.click();
      await painter.updateComplete;
      const dialog = painter.shadowRoot!.querySelector("period-dialog");
      expect(dialog, "period dialog drawn").not.toBeNull();
      await dialog!.updateComplete;
      expect(dialog!.shadowRoot!.querySelector("wt-modal")).not.toBeNull();
    }
    await expectNoA11yViolations(host);
  });
});

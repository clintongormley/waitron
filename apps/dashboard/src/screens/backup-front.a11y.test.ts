import { afterEach, describe, expect, it } from "vitest";
import type { DashboardApi } from "../api/client.js";
import { STATES, frontReads, type Given } from "../testing/backup-answers-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { BackupFrontPage } from "./backup-front.js";
import "./backup-front.js";

useLocale("en-GB");
afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("the front of Backups, %s", (theme) => {
  async function scan(given: Given, api: Partial<DashboardApi> = {}) {
    const { el, host } = await mountWidget<BackupFrontPage>(
      "dashboard-backup-front",
      {
        api: { ...frontReads(given), ...api } as unknown as DashboardApi,
        canManage: true,
        canDownload: true,
        onboardingIntent: "live",
      },
      theme,
    );
    await expect.poll(() => el.shadowRoot!.querySelector("wt-disclosure")).not.toBeNull();
    const more = el.shadowRoot!.querySelector("wt-disclosure")!;
    more.open = true;
    await more.updateComplete;
    await expectNoA11yViolations(host);
  }

  it.each(["all-good", "two-faults", "only-on-box", "disk-low", "pack-keep", "running"] as const)(
    "%s",
    (state) => scan(STATES[state]),
  );
  it.each(["stopped-and-overdue", "never-set-up", "no-master-key", "spare-paired"] as const)(
    "the copy's block, the backups' and the pack's: %s",
    (state) => scan(STATES[state]),
  );
  it("a failed load", () =>
    scan({}, { getBackupStatus: () => Promise.reject({ code: "server.internal" }) }));
});

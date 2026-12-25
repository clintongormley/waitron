import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, it, vi } from "vitest";
import type { DashboardApi } from "../api/client.js";
import { STATES, answers, type Given } from "../testing/backup-answers-fixture.js";
import { idle } from "../testing/backup-download-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { BackupFrontPage } from "./backup-front.js";
import "./backup-front.js";

useLocale("en-GB");
afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("the front of Backups, %s", (theme) => {
  async function scan(given: Given, api: Partial<DashboardApi> = {}, open = false) {
    const { status, stream, pack, alerts } = answers(given);
    const { el, host } = await mountWidget<BackupFrontPage>(
      "dashboard-backup-front",
      {
        api: {
          getBackupStatus: async () => status,
          getStreamSettings: async () => stream,
          getRecoveryPackStatus: async () => pack,
          listAlerts: async () => alerts,
          getBackupDownload: async () => idle,
          liveData: new LiveData(),
          ...api,
        } as unknown as DashboardApi,
        canManage: true,
        canDownload: true,
        onboardingIntent: "live",
      },
      theme,
    );
    const more = await vi.waitFor(() => {
      const found = el.shadowRoot!.querySelector("wt-disclosure");
      if (!found) throw new Error("not drawn yet");
      return found;
    });
    more.open = open;
    await more.updateComplete;
    await expectNoA11yViolations(host);
  }

  it.each(["all-good", "two-faults", "only-on-box", "disk-low", "pack-keep", "running"] as const)(
    "%s",
    (state) => scan(STATES[state], {}, true),
  );
  it("a failed load", () =>
    scan({}, { getBackupStatus: () => Promise.reject({ code: "server.internal" }) }));
});

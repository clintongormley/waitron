import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { RecoveryPackStatus } from "../api/backup-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { RecoveryPackCard } from "./recovery-pack-card.js";
import "./recovery-pack-card.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const MADE_AT = "2026-10-12T10:00:00.000Z";
const BASE: RecoveryPackStatus = {
  latest: null,
  cloudMissing: false,
  copiesChanged: false,
  keep: null,
  backupsUseOlderKey: false,
  masterKey: null,
  timeZone: "Europe/Madrid",
  backupKey: {
    number: 3,
    fingerprint: "4f9a21c0",
    changedAt: "2026-11-25T10:00:00.000Z",
    fromCurrentMasterKey: true,
  },
};
const LATEST: NonNullable<RecoveryPackStatus["latest"]> = {
  number: 3,
  madeAt: MADE_AT,
  madeByName: "Marta Puig",
};

const STATES: Record<string, RecoveryPackStatus> = {
  none: BASE,
  "up to date": { ...BASE, latest: LATEST },
  "no Cloud QR code": {
    ...BASE,
    latest: LATEST,
    cloudMissing: true,
    backupsUseOlderKey: true,
  },
  "copies moved": { ...BASE, latest: LATEST, cloudMissing: true, copiesChanged: true },
  "copies unreadable": { ...BASE, latest: LATEST, copiesChanged: null },
  keep: {
    ...BASE,
    latest: { ...LATEST, number: 4 },
    masterKey: { name: "2026-11-23 · QZJV", pack: 4 },
    keep: { keyName: "2026-10-02 · RW7M", replacedAt: "2026-10-12T09:00:00.000Z" },
  },
  "backup key from the old master key": {
    ...BASE,
    latest: LATEST,
    masterKey: { name: "2026-11-23 · QZJV", pack: 3 },
    backupKey: { ...BASE.backupKey!, changedAt: null, fromCurrentMasterKey: false },
  },
};

describe.each(["light", "dark"] as const)("recovery pack card accessibility (%s)", (theme) => {
  it.each(
    Object.keys(STATES).flatMap((state) => [
      { state, locale: "en-GB" },
      { state, locale: "es-ES" },
    ]),
  )("draws $state in $locale", async ({ state, locale }) => {
    setLocale(locale);
    const api = {
      getRecoveryPackStatus: vi.fn().mockResolvedValue(STATES[state]),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el, host } = await mountWidget<RecoveryPackCard>(
      "dashboard-recovery-pack-card",
      { api, canManage: true },
      theme,
    );
    await expect.poll(() => el.shadowRoot!.querySelector("dl")).not.toBeNull();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("draws a read failure and a made pack's links", async () => {
    const api = {
      getRecoveryPackStatus: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      liveData: new LiveData(),
    } as unknown as DashboardApi;
    const { el, host } = await mountWidget<RecoveryPackCard>(
      "dashboard-recovery-pack-card",
      { api, canManage: true },
      theme,
    );
    el.shadowRoot!.querySelector("dashboard-recovery-pack-dialog")!.dispatchEvent(
      new CustomEvent("recovery-pack-made", {
        detail: {
          pdf: new Blob(["%PDF"], { type: "application/pdf" }),
          number: 4,
          madeAt: MADE_AT,
        },
        bubbles: true,
        composed: true,
      }),
    );
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=pack-load-failed]"))
      .not.toBeNull();
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=download-pack]"))
      .not.toBeNull();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
});

import { afterEach, expect, it } from "vitest";
import type { RecoveryBackupPreview } from "../api/client.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { SetupRestoreCheck } from "./restore-check.js";
import "./restore-check.js";

const SOURCE_ID = "a1b2c3d4".repeat(8);

const preview = (overrides: Partial<RecoveryBackupPreview> = {}): RecoveryBackupPreview => ({
  fiscalSelection: {
    module: "fiscal-verifactu",
    country: "ES",
    fiscalTerritory: "ES-common",
    timeZone: "Europe/Madrid",
  },
  activationSourceId: SOURCE_ID,
  sourceId: SOURCE_ID,
  createdAt: new Date(2026, 11, 10, 7, 51).toISOString(),
  environment: "production",
  nodeId: "b00a1fa4-5e6f-4a1b-9c2d-0123456789ab",
  nodeRecoveryKeyName: "2026-11-20 · AZKV",
  taxpayer: { legalName: "Casa Delgado S.L.", taxId: "B12345674" },
  venueName: "Casa Delgado",
  ...overrides,
});

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const states: [string, Partial<SetupRestoreCheck>, boolean][] = [
  ["check", {}, false],
  ["not ticked", {}, true],
  ["other key", { otherKey: { keyName: "2026-12-01 · QF7M" }, kept: true }, true],
  ["old box live", { liveSince: new Date(2026, 11, 12, 20, 14).toISOString(), kept: true }, true],
  ["cannot restore", { preview: preview({ fiscalSelection: undefined }) }, false],
];

for (const theme of ["light", "dark"] as const)
  it.each(states)(`the %s page is accessible in ${theme}`, async (_, props, pressed) => {
    const { el, host } = await mountWidget<SetupRestoreCheck>(
      "setup-restore-check",
      {
        preview: preview(),
        source: "file",
        masterKey: "key",
        ...props,
      },
      theme,
    );
    expect(host.getAttribute("data-theme")).toBe(theme);
    if (pressed) {
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
      await el.updateComplete;
    }
    await expectNoA11yViolations(host);
  });

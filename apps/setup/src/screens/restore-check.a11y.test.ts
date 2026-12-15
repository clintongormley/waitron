import { afterEach, expect, it, vi } from "vitest";
import type { RecoveryBackupPreview } from "../api/client.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { SetupRestoreCheck } from "./restore-check.js";
import "./restore-check.js";

const SOURCE_ID = "a1b2c3d4".repeat(8);
const SUCCESSOR = "b1111111-0000-4000-8000-000000000002";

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
  ["named replacement", { preview: preview({ successorNodeId: SUCCESSOR }) }, true],
  ["unnamed replacement", { preview: preview({ successorNodeId: null }), kept: true }, false],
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
    expect(el.shadowRoot!.querySelector("[data-test=successor-gone]") !== null).toBe(
      props.preview?.successorNodeId !== undefined,
    );
    if (pressed) {
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
      await el.updateComplete;
    }
    await expectNoA11yViolations(host);
  });

const INSTANT = Date.parse("2026-10-18T12:30:00Z");
/** The box answers the clock steps and asks for a wait of 1:32. */
const waitingBox = async (request: { proposal: unknown }) => {
  const action = (request.proposal as { action: string }).action;
  if (action === "clock-challenge")
    return { id: "challenge", boxInstantMs: INSTANT, expiresInMs: 5000 };
  if (action === "compare-clocks")
    return {
      id: "comparison",
      clock: {
        usable: ["box", "browser", "internet"].map((source) => ({
          source,
          lowerMs: INSTANT,
          upperMs: INSTANT,
        })),
        unavailable: [],
        secondClock: true,
        disagreement: false,
        releaseBlocked: false,
        rangeBlocked: false,
      },
    };
  return { status: "waiting", targetMs: INSTANT + 92_000, remainingMs: 92_000 };
};

for (const theme of ["light", "dark"] as const)
  it(`the waiting page is accessible in ${theme}`, async () => {
    const { el, host } = await mountWidget<SetupRestoreCheck>(
      "setup-restore-check",
      {
        preview: preview(),
        source: "file",
        masterKey: "key",
        kept: true,
        prepare: waitingBox,
        checkSource: async () => {},
      },
      theme,
    );
    expect(host.getAttribute("data-theme")).toBe(theme);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
    await vi.waitFor(() => {
      const entry = el.shadowRoot!.querySelector("vf-recovery-hour");
      expect(entry?.shadowRoot?.querySelector("[role=timer]")).not.toBeNull();
    });
    await expectNoA11yViolations(host);
  });

import { afterEach, expect, it, vi } from "vitest";
import { setLocale } from "../i18n/t.js";
import {
  REVIEWED_BUCKET,
  checkPreview as preview,
  cleanupWidgets,
  expectNoA11yViolations,
  fakeRecoveryBox,
  mountWidget,
} from "../widgets/test-helpers.js";
import type { SetupRestoreCheck } from "./restore-check.js";
import "./restore-check.js";

const SUCCESSOR = "b1111111-0000-4000-8000-000000000002";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const states: [string, Partial<SetupRestoreCheck>, boolean][] = [
  ["check", {}, false],
  ["not ticked", {}, true],
  ["other key", { otherKey: { keyName: "2026-12-01 · QF7M" }, kept: true }, false],
  ["old box live", { liveSince: new Date(2026, 11, 12, 20, 14).toISOString(), kept: true }, false],
  ["named replacement", { preview: preview({ successorNodeId: SUCCESSOR }) }, false],
  ["unnamed replacement", { preview: preview({ successorNodeId: null }), kept: true }, false],
  [
    "newer live backup",
    {
      preview: preview({
        liveLocation: {
          writtenAt: new Date(2026, 11, 12, 20, 14).toISOString(),
          bucket: REVIEWED_BUCKET.bucket,
        },
      }),
    },
    false,
  ],
  ["cannot restore", { preview: preview({ fiscalSelection: undefined }) }, false],
];

for (const theme of ["light", "dark"] as const)
  it.each(states)(`the %s page is accessible in ${theme}`, async (_, props, pressed) => {
    const { el, host } = await mountWidget<SetupRestoreCheck>(
      "setup-restore-check",
      {
        mainFor: null,
        preview: preview(),
        source: "file",
        masterKey: "key",
        ...props,
      },
      theme,
    );
    expect(host.getAttribute("data-theme")).toBe(theme);
    expect(el.shadowRoot!.querySelector("[data-test=main]") !== null).toBe(
      props.liveSince !== undefined || props.preview?.successorNodeId === SUCCESSOR,
    );
    if (pressed) {
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
      await el.updateComplete;
    }
    await expectNoA11yViolations(host);
  });

/** The box answers the clock steps and asks for a wait of 1:32. */
const waitingBox = fakeRecoveryBox([92_000]);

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

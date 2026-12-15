import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  chooseDriveFile,
  cleanupWidgets,
  driveChoice,
  expectNoA11yViolations,
  fakeFileRestoreApi,
  mountWidget,
  REVIEWED_CREDENTIALS,
  stubRestoreDrives,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import "./restore-screen.js";
import type { SetupRestoreScreen } from "./restore-screen.js";

beforeEach(() => {
  stubRestoreDrives();
});
afterEach(cleanupWidgets);

/** The form's one message, which `wt-form-actions` draws in its own shadow root. */
async function bottomOf(el: HTMLElement): Promise<string> {
  const actions = el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}

describe.each(["light", "dark"] as const)("setup-restore-screen a11y (%s theme)", (theme) => {
  it("has no violations on the pristine form", async () => {
    const { host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {}, theme);
    await expectNoA11yViolations(host);
  });

  it("has no violations with the fields marked and the message above Review backup", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {}, theme);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toMatch(/[1-9]\d* fields? (?:is|are) not valid\./);
    await expectNoA11yViolations(host);
  });

  it("has no violations with the drive's files listed and the newest chosen", async () => {
    stubRestoreDrives(DRIVE_BACKUP, OLDER_DRIVE_BACKUP);
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {}, theme);
    const list = el.shadowRoot!.querySelector("[data-test=file]")!;
    await vi.waitFor(() =>
      expect(list.shadowRoot!.querySelectorAll("input[type=radio]")).toHaveLength(2),
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations on the check page Review opens in its place", async () => {
    const { api } = fakeFileRestoreApi();
    const { el, host } = await mountWidget<SetupRestoreScreen>(
      "setup-restore-screen",
      { api },
      theme,
    );
    expect(host.getAttribute("data-theme")).toBe(theme);
    chooseDriveFile(el, driveChoice(DRIVE_BACKUP));
    await typeMasterKey(el, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
    const copy = el.shadowRoot!.querySelector("setup-recovery-copy")!;
    await vi.waitFor(() =>
      expect(copy.shadowRoot!.querySelector("setup-restore-check")).not.toBeNull(),
    );
    await copy.shadowRoot!.querySelector("setup-restore-check")!.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations with a server error shown", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>(
      "setup-restore-screen",
      { errorMessage: "Couldn't stage the backup." },
      theme,
    );
    expect(await bottomOf(el)).toBe("Couldn't stage the backup.");
    await expectNoA11yViolations(host);
  });
});

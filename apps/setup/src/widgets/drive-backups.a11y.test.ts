import { page } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DriveBackupList } from "../api/client.js";
import type { SetupDriveBackups } from "./drive-backups.js";
import "./drive-backups.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget, type Theme } from "./test-helpers.js";

afterEach(cleanupWidgets);

const FILES: DriveBackupList["files"] = [
  {
    drive: "sdb1",
    path: "waitron-20261122T030000Z-3f2c9b1e-0d1f-4a5b-9c8d-1234567890ab-5e6f7a8b-0000-4000-8000-a1b2c3d47d41.backup.enc",
    size: 3_400_000_000,
    takenAt: "2026-11-22T03:00:00.000Z",
  },
  {
    drive: "sdb1",
    path: "waitron-20261001T030000Z-3f2c9b1e-0d1f-4a5b-9c8d-1234567890ab-11112222-3333-4444-8555-666677778888.backup.enc",
    size: 512_300_000,
    takenAt: "2026-10-01T03:00:00.000Z",
  },
];
const answer = (files: DriveBackupList["files"]) => async (): Promise<DriveBackupList> => ({
  drives: [{ drive: "sdb1", fileSystem: "exfat", readable: true }],
  files,
});

async function mountSettled(props: Partial<SetupDriveBackups>, theme: Theme) {
  await page.viewport(375, 812);
  const mounted = await mountWidget<SetupDriveBackups>("setup-drive-backups", props, theme);
  await vi.waitFor(() =>
    expect(mounted.el.shadowRoot!.querySelector("[data-test=looking]")).toBeNull(),
  );
  await mounted.el.updateComplete;
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  return mounted;
}

describe.each(["light", "dark"] as const)("the drive backup list at phone width (%s)", (theme) => {
  it("has no axe violations while it looks", async () => {
    const { el, host } = await mountWidget<SetupDriveBackups>(
      "setup-drive-backups",
      { list: () => new Promise<DriveBackupList>(() => {}), required: true },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-test=looking]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no axe violations with files listed and one chosen", async () => {
    const { host } = await mountSettled(
      { list: answer(FILES), file: { drive: "sdb1", path: FILES[0]!.path }, required: true },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("has no axe violations with nothing found", async () => {
    const { host } = await mountSettled({ list: answer([]), required: true, spare: true }, theme);
    await expectNoA11yViolations(host);
  });

  it("has no axe violations with a refused read", async () => {
    const { host } = await mountSettled(
      {
        list: async () => {
          throw { code: "box_host.busy" };
        },
        required: true,
      },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("has no axe violations marked missing", async () => {
    const { el, host } = await mountSettled(
      { list: answer(FILES), file: { drive: "sdb1", path: "gone.backup.enc" }, required: true },
      theme,
    );
    el.file = undefined;
    el.error = "Choose a backup file.";
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=error]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});

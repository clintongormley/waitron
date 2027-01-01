import { EMPTY_REQUIRED } from "@waitron/ui";
import { page } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseFiles } from "@waitron/ui/src/test-helpers.js";
import type { DriveBackupList } from "../api/client.js";
import type { SetupDriveBackups } from "./drive-backups.js";
import "./drive-backups.js";
import {
  DEVICE_BACKUP,
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  cleanupWidgets,
  expectNoA11yViolations,
  fakeDriveList,
  mountWidget,
  type Theme,
} from "./test-helpers.js";

afterEach(cleanupWidgets);

// Long names, for the phone-width check.
const FILES = [
  {
    ...DRIVE_BACKUP,
    path: "waitron-20261122T030000Z-3f2c9b1e-0d1f-4a5b-9c8d-1234567890ab-5e6f7a8b-0000-4000-8000-a1b2c3d47d41.backup.enc",
  },
  {
    ...OLDER_DRIVE_BACKUP,
    path: "waitron-20261001T030000Z-3f2c9b1e-0d1f-4a5b-9c8d-1234567890ab-11112222-3333-4444-8555-666677778888.backup.enc",
  },
];

const expectNoSidewaysScroll = () =>
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);

async function mountSettled(props: Partial<SetupDriveBackups>, theme: Theme) {
  await page.viewport(375, 812);
  const mounted = await mountWidget<SetupDriveBackups>("setup-drive-backups", props, theme);
  await vi.waitFor(() =>
    expect(mounted.el.shadowRoot!.querySelector("[data-test=looking]")).toBeNull(),
  );
  await mounted.el.updateComplete;
  expectNoSidewaysScroll();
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
      {
        list: fakeDriveList(...FILES),
        file: { drive: "sdb1", path: FILES[0]!.path },
        required: true,
      },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("has no axe violations with nothing found", async () => {
    const { host } = await mountSettled(
      { list: fakeDriveList(), required: true, spare: true },
      theme,
    );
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
      {
        list: fakeDriveList(...FILES),
        file: { drive: "sdb1", path: "gone.backup.enc" },
        required: true,
      },
      theme,
    );
    el.file = undefined;
    el.error = EMPTY_REQUIRED;
    await el.updateComplete;
    const group = el.shadowRoot!.querySelector("fieldset")!;
    expect(group.querySelector("[data-test=error]")).toBeNull();
    expect(group.getAttribute("aria-required")).toBe("true");
    expect(group.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
    await expectNoA11yViolations(host);
  });

  it("has no axe violations with an uploaded file, while another is sent, and once that is refused", async () => {
    let refuse!: (error: unknown) => void;
    const { el, host } = await mountSettled(
      {
        list: fakeDriveList(...FILES),
        uploads: {
          held: async () => ({ id: "held", name: `${"copia ".repeat(20)}.enc`, size: 1.2e9 }),
          send: () => new Promise((_, reject) => (refuse = reject)),
        },
        required: true,
      },
      theme,
    );
    const shows = (test: string) =>
      vi.waitFor(() =>
        expect(
          el.shadowRoot!.querySelector(`[data-test=${test}]`)?.textContent?.trim(),
        ).toBeTruthy(),
      );
    chooseFiles(el.shadowRoot!.querySelector("wt-file-input")!, DEVICE_BACKUP);
    await shows("upload-status");
    expectNoSidewaysScroll();
    await expectNoA11yViolations(host);
    refuse({ code: "restore.upload_no_space" });
    await shows("upload-refusal");
    await expectNoA11yViolations(host);
  });

  it("has no axe violations saying the reviewed file changed", async () => {
    const { el, host } = await mountSettled(
      {
        list: fakeDriveList(...FILES),
        notice:
          "This backup file isn't the one you reviewed, or it changed after you reviewed it, so nothing was restored. Check this backup's details again before you restore it.",
        required: true,
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-test=notice]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});

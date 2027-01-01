import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseFiles } from "@waitron/ui/src/test-helpers.js";
import type { UploadedBackup } from "../api/backup-upload.js";
import type { DriveBackupFile } from "../api/client.js";
import {
  DEVICE_BACKUP,
  DRIVE_BACKUP,
  RESTORABLE_PREVIEW,
  REVIEWED_CREDENTIALS,
  chooseDriveFile,
  cleanupWidgets,
  confirmCheckPage,
  fakeDriveList,
  fakeFileRestoreApi,
  mountWidget,
  timesShown,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import type { RestoreRequestDetail } from "../events.js";
import type { SetupRestoreScreen } from "./restore-screen.js";
import "./restore-screen.js";

afterEach(cleanupWidgets);

const KEY = REVIEWED_CREDENTIALS.nodeRecoverySecret;
const CHANGED =
  "This backup file isn't the one you reviewed, or it changed after you reviewed it, so nothing was restored. Check this backup's details again before you restore it.";
const upload = (id: string): UploadedBackup => ({ id, name: `${id}.enc`, size: 5 });

async function mount(
  held: UploadedBackup | null,
  {
    files = [],
    request,
  }: { files?: DriveBackupFile[]; request?: SetupRestoreScreen["request"] } = {},
) {
  const box = fakeFileRestoreApi();
  let arrive!: (file: UploadedBackup) => void;
  box.uploadedBackup.mockResolvedValue(held);
  Object.assign(box.api, {
    listRestoreDrives: fakeDriveList(...files),
    uploadBackup: () => new Promise<UploadedBackup>((resolve) => (arrive = resolve)),
  });
  const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
    api: box.api,
    request,
  });
  const list = () => el.shadowRoot!.querySelector("setup-drive-backups")!;
  const inList = (test: string) =>
    list().shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`);
  await vi.waitFor(() => expect(inList("looking")).toBeNull());
  await el.updateComplete;
  const reviewButton = () =>
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-test=review]")!;
  return {
    el,
    box,
    list,
    inList,
    reviewButton,
    send: async () => {
      chooseFiles(list().shadowRoot!.querySelector("wt-file-input")!, DEVICE_BACKUP);
      await vi.waitFor(() => expect(inList("upload-status")!.textContent).toContain("Uploading"));
      await el.updateComplete;
    },
    arrive: (file: UploadedBackup) => arrive(file),
  };
}

describe("Restore from backup with a file sent from the browser", () => {
  it("holds Review backup back while it is sent, takes the master key meanwhile, then restores the file it reviewed", async () => {
    const page = await mount(null, { files: [DRIVE_BACKUP] });
    const asked = vi.fn();
    page.el.addEventListener("restore-requested", (event) =>
      asked((event as CustomEvent<{ request: RestoreRequestDetail }>).detail.request.file),
    );
    await page.send();
    expect(page.reviewButton().disabled).toBe(true);
    await typeMasterKey(page.el, KEY);
    page.reviewButton().click();
    expect(page.box.previewRestore).not.toHaveBeenCalled();

    page.arrive(upload("mine"));
    await vi.waitFor(() => expect(page.reviewButton().disabled).toBe(false));
    await confirmCheckPage(page.el);
    await vi.waitFor(() => expect(asked).toHaveBeenCalledExactlyOnceWith({ uploaded: "mine" }));
    expect(page.box.previewRestore).toHaveBeenCalledExactlyOnceWith({ uploaded: "mine" }, KEY);
    expect(page.box.stageRecovery.mock.calls[0]![0]).toEqual({ uploaded: "mine" });
  });

  it("Review pressed as soon as a file is chosen does not open the one chosen before", async () => {
    const page = await mount(null, { files: [DRIVE_BACKUP] });
    await typeMasterKey(page.el, KEY);
    const sent = page.send();
    page.reviewButton().click();
    await sent;
    expect(page.box.previewRestore).not.toHaveBeenCalled();
  });

  it.each([
    ["Review", { handedBack: false, now: "theirs" }],
    ["Review, and the box does not say which it holds now", { handedBack: false, now: "mine" }],
    ["Restore, which the wizard hands back", { handedBack: true, now: "theirs" }],
  ])(
    "says once, under the list, that the file was replaced before %s",
    async (_, { handedBack, now }) => {
      const file = { uploaded: "mine" };
      const page = await mount(upload(handedBack ? "theirs" : "mine"), {
        request: handedBack
          ? {
              file,
              selectedSourceId: RESTORABLE_PREVIEW.sourceId,
              masterKey: KEY,
              oldBoxGone: false,
            }
          : undefined,
      });
      if (handedBack) page.el.errorMessage = CHANGED;
      else {
        await typeMasterKey(page.el, KEY);
        await page.el.updateComplete;
        page.box.previewRestore.mockRejectedValueOnce({ code: "restore.copy_changed" });
        if (now === "theirs") page.box.uploadedBackup.mockResolvedValue(upload(now));
        else page.box.uploadedBackup.mockRejectedValue({ code: "server.internal" });
        page.reviewButton().click();
      }
      await vi.waitFor(() => {
        expect(page.inList("notice")?.textContent?.trim()).toBe(CHANGED);
        expect(page.inList("refusal") !== null).toBe(now === "mine");
        expect(page.list().file).toEqual({ uploaded: now });
      });
      await page.el.updateComplete;
      expect(page.inList("error")).toBeNull();
      expect(timesShown(page.el.shadowRoot!, "1 field is not valid.")).toBe(0);
      expect(timesShown(page.el.shadowRoot!, CHANGED)).toBe(1);
      expect(page.reviewButton().disabled).toBe(false);

      // Either of the person's next steps takes the sentence away: another file, or Review and Back.
      if (now === "mine") chooseDriveFile(page.el, DRIVE_BACKUP);
      else {
        page.reviewButton().click();
        const back = await vi.waitUntil(() =>
          page.el
            .shadowRoot!.querySelector("setup-recovery-copy")!
            .shadowRoot!.querySelector("setup-restore-check")
            ?.shadowRoot!.querySelector<HTMLElement>("[data-test=back]"),
        );
        back.click();
        await vi.waitFor(() => expect(page.list()).not.toBeNull());
      }
      await page.el.updateComplete;
      await page.list().updateComplete;
      expect(timesShown(page.el.shadowRoot!, CHANGED)).toBe(0);
    },
  );
});

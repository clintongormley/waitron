import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseFiles } from "@waitron/ui/src/test-helpers.js";
import type { UploadedBackup } from "../api/backup-upload.js";
import type { DriveBackupFile } from "../api/client.js";
import {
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
const CHANGED = "The backup file changed after you reviewed it.";
const upload = (id: string): UploadedBackup => ({ id, name: `${id}.enc`, size: 5 });
const FILE = new File([new Uint8Array([0x57, 0x42, 0x4b, 0x31, 2])], "copy.enc");

async function mount(
  held: UploadedBackup | null,
  {
    files = [],
    request,
  }: { files?: DriveBackupFile[]; request?: SetupRestoreScreen["request"] } = {},
) {
  const box = fakeFileRestoreApi();
  let arrive!: (file: UploadedBackup) => void;
  let signal!: AbortSignal;
  box.uploadedBackup.mockImplementation(async () => held);
  Object.assign(box.api, {
    listRestoreDrives: fakeDriveList(...files),
    uploadBackup: vi.fn((_: File, __: unknown, abort: AbortSignal) => {
      signal = abort;
      return new Promise<UploadedBackup>((resolve) => (arrive = resolve));
    }),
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
    holds: (file: UploadedBackup | null) => (held = file),
    send: async () => {
      chooseFiles(list().shadowRoot!.querySelector("wt-file-input")!, FILE);
      await vi.waitFor(() => expect(inList("sending")).not.toBeNull());
      await el.updateComplete;
    },
    arrive: (file: UploadedBackup) => arrive(file),
    signal: () => signal,
  };
}

describe("Restore from backup with a file sent from the browser", () => {
  it("holds Review backup back while it is sent, takes the master key meanwhile, then reviews it", async () => {
    const page = await mount(null, { files: [DRIVE_BACKUP] });
    await page.send();
    expect(page.reviewButton().disabled).toBe(true);
    await typeMasterKey(page.el, KEY);
    page.reviewButton().click();
    expect(page.box.previewRestore).not.toHaveBeenCalled();

    page.arrive(upload("mine"));
    await vi.waitFor(() => expect(page.reviewButton().disabled).toBe(false));
    page.reviewButton().click();
    await vi.waitFor(() =>
      expect(page.box.previewRestore).toHaveBeenCalledExactlyOnceWith({ uploaded: "mine" }, KEY),
    );
  });

  it("stops the upload when the page is left", async () => {
    const page = await mount(null);
    await page.send();
    page.el.remove();
    expect(page.signal().aborted).toBe(true);
  });

  it("restores the uploaded file it reviewed", async () => {
    const page = await mount(upload("mine"));
    await typeMasterKey(page.el, KEY);
    await page.el.updateComplete;
    const asked = vi.fn();
    page.el.addEventListener("restore-requested", (event) =>
      asked((event as CustomEvent<{ request: RestoreRequestDetail }>).detail.request.file),
    );
    await confirmCheckPage(page.el);
    await vi.waitFor(() => expect(asked).toHaveBeenCalledExactlyOnceWith({ uploaded: "mine" }));
    expect(page.box.stageRecovery.mock.calls[0]![0]).toEqual({ uploaded: "mine" });
  });

  it.each([
    ["Review", undefined],
    [
      "Restore, which the wizard hands back",
      { selectedSourceId: RESTORABLE_PREVIEW.sourceId, masterKey: KEY, oldBoxGone: false },
    ],
  ])(
    "a file replaced before %s: says so once, under the list, and chooses the new one",
    async (_, sent) => {
      const page = await mount(upload(sent ? "theirs" : "mine"), {
        request: sent && { ...sent, file: { uploaded: "mine" } },
      });
      page.box.previewRestore.mockRejectedValueOnce({ code: "restore.copy_changed" });
      if (sent) page.el.errorMessage = CHANGED;
      else {
        await typeMasterKey(page.el, KEY);
        await page.el.updateComplete;
        page.holds(upload("theirs"));
        page.reviewButton().click();
      }
      await vi.waitFor(() => expect(page.list().file).toEqual({ uploaded: "theirs" }));
      await page.el.updateComplete;
      expect(page.inList("notice")?.textContent?.trim()).toBe(CHANGED);
      expect(page.inList("error")).toBeNull();
      expect(timesShown(page.el.shadowRoot!, "1 field is not valid.")).toBe(0);
      expect(timesShown(page.el.shadowRoot!, CHANGED)).toBe(1);
      expect(page.reviewButton().disabled).toBe(false);

      chooseDriveFile(page.el, DRIVE_BACKUP);
      await page.el.updateComplete;
      await page.list().updateComplete;
      expect(page.inList("notice")).toBeNull();
    },
  );

  it("says once that the file was replaced when the box does not answer which one it holds now", async () => {
    const page = await mount(upload("mine"));
    await typeMasterKey(page.el, KEY);
    await page.el.updateComplete;
    page.box.previewRestore.mockRejectedValueOnce({ code: "restore.copy_changed" });
    page.box.uploadedBackup.mockRejectedValue({ code: "server.internal" });
    page.reviewButton().click();
    await vi.waitFor(() => expect(page.inList("refusal")).not.toBeNull());
    expect(page.inList("notice")?.textContent?.trim()).toBe(CHANGED);
    expect(timesShown(page.el.shadowRoot!, CHANGED)).toBe(1);
  });
});

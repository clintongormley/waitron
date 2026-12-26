import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { chooseFiles } from "@waitron/ui/src/test-helpers.js";
import type { UploadedBackup } from "../api/backup-upload.js";
import { localTime, setLocale, t } from "../i18n/t.js";
import type { BackupUploads } from "./backup-upload.js";
import type { DriveFileChange, SetupDriveBackups } from "./drive-backups.js";
import "./drive-backups.js";
import {
  DRIVE_BACKUP,
  cleanupWidgets,
  driveChoice,
  expectNoA11yViolations,
  fakeDriveList,
  mountWidget,
  plain,
} from "./test-helpers.js";

afterEach(cleanupWidgets);
afterEach(() => setLocale("en-GB"));

const NAME = "waitron-20261223T214100Z-b00a1fa4-918c-4b1e-8d52-0c2b6f2c7a11.backup.enc";
const DATED: UploadedBackup = {
  id: "dated",
  name: NAME,
  size: 1_200_000_000,
  takenAt: "2026-12-23T21:41:00.000Z",
};
const RENAMED: UploadedBackup = { id: "renamed", name: "copia (1).enc", size: 1_200_000_000 };
const STICK = driveChoice(DRIVE_BACKUP);
const BACKUP = new File([new Uint8Array([0x57, 0x42, 0x4b, 0x31, 2])], NAME);
Object.defineProperty(BACKUP, "size", { value: 1_200_000_000 });

type Updating = HTMLElement & { updateComplete: Promise<unknown> };

async function mount(held: UploadedBackup | null, props: Partial<SetupDriveBackups> = {}) {
  let settle!: { resolve: (file: UploadedBackup) => void; reject: (error: unknown) => void };
  let signal!: AbortSignal;
  let onSent!: (bytes: number) => void;
  const uploads = {
    held: vi.fn<BackupUploads["held"]>(async () => held),
    send: vi.fn<BackupUploads["send"]>((_, sent, abort) => {
      [onSent, signal] = [sent, abort];
      return new Promise((resolve, reject) => (settle = { resolve, reject }));
    }),
  };
  const changes: DriveFileChange[] = [];
  const sending: boolean[] = [];
  // On the document, because the first choice can be told before mounting returns.
  const seen = (event: Event) => {
    const { detail } = event as CustomEvent<DriveFileChange>;
    changes.push(detail);
    (event.target as SetupDriveBackups).file = detail.file;
  };
  document.addEventListener("drive-file-change", seen, { capture: true });
  onTestFinished(() => document.removeEventListener("drive-file-change", seen, { capture: true }));
  const { el, host } = await mountWidget<SetupDriveBackups>("setup-drive-backups", {
    list: fakeDriveList(DRIVE_BACKUP),
    uploads,
    ...props,
  });
  el.addEventListener("backup-sending", (event) =>
    sending.push((event as CustomEvent<boolean>).detail),
  );
  const root = el.shadowRoot!;
  const find = <T extends HTMLElement = Updating>(test: string) =>
    root.querySelector<T>(`[data-test=${test}]`);
  const text = (test: string) =>
    plain(find(test)?.textContent ?? undefined)
      ?.replace(/\s+/g, " ")
      .trim();
  await vi.waitFor(() => expect(find("looking")).toBeNull());
  await el.updateComplete;
  return {
    el,
    host,
    uploads,
    changes,
    sending,
    find,
    text,
    rows: () =>
      [...root.querySelectorAll("[data-test=drive-file]")].map((row) =>
        row.textContent!.replace(/\s+/g, " ").trim(),
      ),
    checked: () =>
      [...root.querySelectorAll<HTMLInputElement>("input[type=radio]")].map((r) => r.checked),
    lookAgain: async () => {
      find("look-again")!.click();
      await vi.waitFor(() => expect(find("looking")).toBeNull());
      await el.updateComplete;
    },
    choose: async (file = BACKUP, shows = "sending") => {
      chooseFiles(root.querySelector("wt-file-input")!, file);
      await vi.waitFor(() => expect(find(shows)).not.toBeNull());
      await el.updateComplete;
    },
    /** What the box or the connection does with the file being sent. */
    sent: async (bytes: number) => {
      onSent(bytes);
      await el.updateComplete;
    },
    arrive: async (file: UploadedBackup) => {
      settle.resolve(file);
      await vi.waitFor(() => expect(find("sending")).toBeNull());
    },
    refuse: async (error: unknown) => {
      settle.reject(error);
      await vi.waitFor(() => expect(find("sending")).toBeNull());
    },
    signal: () => signal,
  };
}

describe("the uploaded backup file in the list", () => {
  it.each([
    ["with its date", DATED, `${localTime(DATED.takenAt!)} 1.2 GB ${NAME} Uploaded`],
    ["renamed, its name first and no date", RENAMED, "copia (1).enc 1.2 GB Uploaded"],
  ])("is the first row and the first choice: %s", async (_, held, row) => {
    const list = await mount(held);
    expect(list.rows()).toEqual([row, expect.stringContaining("3.4 GB")]);
    expect(list.checked()).toEqual([true, false]);
    await list.lookAgain();
    expect(list.rows()).toHaveLength(2);
    expect(list.checked()).toEqual([true, false]);
  });

  it("is listed and chosen when the box cannot read USB drives", async () => {
    const list = await mount(DATED, {
      list: () => Promise.reject({ code: "box_host.unavailable" }),
    });
    expect(list.rows()).toHaveLength(1);
    expect(list.checked()).toEqual([true]);
    expect(list.text("refusal")).toBe("This box cannot read USB drives.");
  });

  it("leaves out that nothing was found on the drives", async () => {
    const list = await mount(DATED, { list: fakeDriveList() });
    expect(list.text("none-found")).toBeUndefined();
  });

  it("never takes the place of a chosen drive file by itself", async () => {
    const list = await mount(DATED, { file: STICK });
    expect(list.changes).toEqual([]);
    expect(list.checked()).toEqual([false, true]);
  });

  it.each([
    ["another file replaced it", RENAMED, { file: { uploaded: "renamed" }, replaced: true }],
    ["the box holds none", null, { file: undefined }],
  ])("says so when the chosen one is gone: %s", async (_, held, change) => {
    const list = await mount(DATED);
    list.uploads.held.mockResolvedValue(held);
    list.changes.length = 0;
    await list.lookAgain();
    expect(list.changes).toEqual([{ automatic: false, ...change }]);
  });

  it("says when the box did not answer which file it holds, and keeps the choice", async () => {
    const list = await mount(DATED);
    list.changes.length = 0;
    list.uploads.held.mockRejectedValue({ code: "setup.not_ready" });
    await list.lookAgain();
    expect(list.text("refusal")).toBe("Request unsuccessful, please try again.");
    expect(list.changes).toEqual([]);
    expect(list.rows()).toHaveLength(2);
  });

  it("has no upload on the emergency switch, which passes none", async () => {
    const list = await mount(DATED, { uploads: undefined, spare: true });
    expect(list.find("upload")).toBeNull();
    expect(list.rows()).toHaveLength(1);
  });
});

describe("sending a backup file", () => {
  it("shows the amounts, then the file as the chosen first row, and announces only the start and the end", async () => {
    const list = await mount(null);
    expect(list.checked()).toEqual([true]);
    list.changes.length = 0;
    await list.choose();
    expect(list.sending).toEqual([true]);
    const started = list.text("upload-status");
    expect(started).toBe("Uploading… 0 MB of 1.2 GB. Keep this page open.");
    await list.sent(340_000_000);
    expect(list.text("sending")).toBe("Uploading… 340 MB of 1.2 GB. Keep this page open.");
    expect(list.find("sending")!.textContent).toContain("340 MB of 1.2 GB");
    expect(list.text("upload-status")).toBe(started);
    expect(list.find("sending")!.closest("[role],[aria-live]")).toBeNull();
    expect(list.text("upload")).toBe("Cancel");

    await list.arrive(DATED);
    expect(list.changes).toEqual([{ file: { uploaded: "dated" }, automatic: false }]);
    expect(list.rows()).toHaveLength(2);
    expect(list.checked()).toEqual([true, false]);
    expect(list.sending).toEqual([true, false]);
    expect(list.text("upload-status")).toBe("Uploaded");
    expect(list.text("upload")).toBe("Upload a file");

    await list.choose();
    await list.refuse({ code: "restore.upload_no_space" });
    expect(list.text("upload-status")).toBe("");
    expect(list.checked()).toEqual([true, false]);
  });

  it("Cancel stops the send without opening the chooser, keeps the focus, and another can start", async () => {
    const list = await mount(null);
    await list.choose();
    const chooser = vi.spyOn(HTMLInputElement.prototype, "click");
    const button = list.find("upload")!;
    button.focus();
    button.click();
    await list.el.updateComplete;
    expect(chooser).not.toHaveBeenCalled();
    chooser.mockRestore();
    expect(list.signal().aborted).toBe(true);
    expect(list.sending).toEqual([true, false]);
    expect(list.find("sending")).toBeNull();
    expect(list.text("upload-status")).toBe("");
    expect(list.el.shadowRoot!.activeElement).toBe(list.find("upload"));
    // The cancelled send's late amount belongs to nothing on the page.
    await list.sent(5);
    expect(list.find("sending")).toBeNull();
    await list.choose();
    expect(list.uploads.send).toHaveBeenCalledTimes(2);
  });

  it("stops when the list leaves the page", async () => {
    const list = await mount(null);
    await list.choose();
    list.el.remove();
    expect(list.signal().aborted).toBe(true);
  });

  it("a read sent before the file arrived does not take it away", async () => {
    const list = await mount(null);
    let answer!: (held: null) => void;
    list.uploads.held.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await list.choose();
    list.find("look-again")!.click();
    await list.arrive(DATED);
    answer(null);
    await new Promise((resolve) => setTimeout(resolve));
    await list.el.updateComplete;
    expect(list.rows()).toHaveLength(2);
    expect(list.checked()).toEqual([true, false]);
  });

  it.each([
    ["restore.upload_too_large", "restore.upload.too_large"],
    ["restore.upload_not_backup", "restore.upload.not_backup"],
    ["restore.upload_no_space", "restore.upload.no_space"],
    ["restore.upload_in_progress", "restore.upload.in_progress"],
    ["restore.connection_interrupted", "shell.restore.connection_interrupted"],
    ["setup.owner_required", "shell.setup_not_accepted"],
    ["setup.attempt_conflict", "shell.setup_conflict"],
    ["setup.attempt_uncertain", "shell.restore.first_setup_held"],
    ["setup.start_again_incomplete", "shell.restore.first_setup_held"],
    ["setup.request_invalid", "restore.drive.list_failed"],
  ] as const)("a refusal is shown under the list until the next try: %s", async (code, words) => {
    const list = await mount(null);
    list.changes.length = 0;
    await list.choose();
    await list.refuse({ code });
    expect(list.text("upload-refusal")).toBe(plain(t(words)));
    expect(list.find("upload-refusal")!.getAttribute("role")).toBe("alert");
    expect(list.sending).toEqual([true, false]);
    expect(list.changes).toEqual([]);
    expect(list.checked()).toEqual([true]);
    await list.choose();
    expect(list.find("upload-refusal")).toBeNull();
  });

  it("sends nothing of a file that is not a backup", async () => {
    const list = await mount(null);
    await list.choose(new File(["WBK1\u0001"], "configuration.enc"), "upload-refusal");
    expect(list.text("upload-refusal")).toBe("The file is not a Waitron backup.");
    expect(list.uploads.send).not.toHaveBeenCalled();
    expect(list.sending).toEqual([]);
  });

  it("asks for any kind of file, and not while the page reviews one", async () => {
    const list = await mount(null);
    const input = list.el.shadowRoot!.querySelector("wt-file-input")!;
    expect(input.accept).toBe("");
    list.el.reviewing = true;
    await list.el.updateComplete;
    expect(list.find<Updating & { disabled: boolean }>("upload")!.disabled).toBe(true);
    expect(input.disabled).toBe(true);
  });
});

it.each(["light", "dark"] as const)(
  "has no axe violations while sending or refused (%s)",
  async (theme) => {
    const list = await mount(RENAMED);
    list.host.setAttribute("data-theme", theme);
    await list.choose();
    await expectNoA11yViolations(list.host);
    await list.refuse({ code: "restore.upload_no_space" });
    await expectNoA11yViolations(list.host);
  },
);

import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { chooseFiles } from "@waitron/ui/src/test-helpers.js";
import type { UploadedBackup } from "../api/backup-upload.js";
import { localTime, setLocale, t } from "../i18n/t.js";
import type { BackupUploads } from "./backup-upload.js";
import type { DriveFileChange, SetupDriveBackups } from "./drive-backups.js";
import "./drive-backups.js";
import {
  DEVICE_BACKUP,
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  cleanupWidgets,
  driveChoice,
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

/** Lets every answer already given reach the list. */
const answered = () => new Promise((resolve) => setTimeout(resolve));

type Updating = HTMLElement & { updateComplete: Promise<unknown> };

/** Returns once the list has stopped looking, or at once when `held` is an answer still to come. */
async function mount(
  held: UploadedBackup | null | Promise<UploadedBackup | null>,
  props: Partial<SetupDriveBackups> = {},
) {
  let settle!: { resolve: (file: UploadedBackup) => void; reject: (error: unknown) => void };
  const uploads = {
    held: vi.fn<BackupUploads["held"]>(async () => held),
    send: vi.fn<BackupUploads["send"]>(
      () => new Promise((resolve, reject) => (settle = { resolve, reject })),
    ),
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
  const { el } = await mountWidget<SetupDriveBackups>("setup-drive-backups", {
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
  const words = (node: Element | null) =>
    plain(node?.textContent ?? undefined)
      ?.replace(/\s+/g, " ")
      .trim();
  const shows = async (test: string, there: boolean) => {
    await vi.waitFor(() => expect(find(test) !== null).toBe(there));
    await el.updateComplete;
  };
  if (!(held instanceof Promise)) await shows("looking", false);
  return {
    el,
    uploads,
    changes,
    sending,
    find,
    shows,
    text: (test: string) => words(find(test)),
    rows: () => [...root.querySelectorAll("[data-test=drive-file]")].map(words),
    checked: () =>
      [...root.querySelectorAll<HTMLInputElement>("input[type=radio]")].map((r) => r.checked),
    lookAgain: () => (find("look-again")!.click(), shows("looking", false)),
    chooseLastRow: () => {
      [...root.querySelectorAll<HTMLInputElement>("input[type=radio]")].at(-1)!.click();
      return el.updateComplete;
    },
    choose: async () => {
      const before = uploads.send.mock.calls.length;
      chooseFiles(root.querySelector("wt-file-input")!, DEVICE_BACKUP);
      await vi.waitFor(() => expect(uploads.send).toHaveBeenCalledTimes(before + 1));
      await el.updateComplete;
    },
    /** Chooses a file whose first bytes the browser hands over only when `read` is called. */
    chooseSlow: () => {
      let read!: (bytes: Uint8Array) => void;
      const file = new File([], "slow.enc");
      const bytes = new Promise((resolve) => (read = resolve));
      Object.defineProperty(file, "slice", { value: () => ({ arrayBuffer: () => bytes }) });
      chooseFiles(root.querySelector("wt-file-input")!, file);
      return read;
    },
    arrive: (file: UploadedBackup) => (settle.resolve(file), shows("sending", false)),
    refuse: (code: string) => (settle.reject({ code }), shows("sending", false)),
    aborted: () => uploads.send.mock.lastCall![2].aborted,
  };
}

type List = Awaited<ReturnType<typeof mount>>;

describe("the uploaded backup file in the list", () => {
  it.each([
    ["with its date", DATED, `${localTime(DATED.takenAt!)} 1.2 GB ${NAME} Uploaded`],
    ["renamed, its name first and no date", RENAMED, "copia (1).enc 1.2 GB Uploaded"],
  ])("is the first row and the first choice: %s", async (_, held, row) => {
    const list = await mount(held);
    expect(list.rows()).toEqual([row, expect.stringContaining("3.4 GB")]);
    expect(list.checked()).toEqual([true, false]);
  });

  it.each([
    [
      "cannot be read",
      () => Promise.reject({ code: "box_host.unavailable" }),
      "This box can't read USB drives, so it can't list the backup files on them.",
    ],
    ["hold nothing", fakeDriveList(), undefined],
  ])("is listed and chosen when the USB drives %s", async (_, drives, refusal) => {
    const list = await mount(DATED, { list: drives });
    expect(list.checked()).toEqual([true]);
    expect(list.find("refusal")?.querySelector("[role=alert]")?.textContent).toBe(refusal);
    expect(list.text("none-found")).toBeUndefined();
  });

  it("never takes the place of a chosen drive file by itself", async () => {
    const list = await mount(DATED, { file: driveChoice(DRIVE_BACKUP) });
    expect(list.changes).toEqual([]);
    expect(list.checked()).toEqual([false, true]);
  });

  const failed = "The list of backup files couldn't be loaded. Press Look again.";
  it.each([
    ["is still there", async () => DATED, [], undefined],
    [
      "was replaced",
      async () => RENAMED,
      [{ file: { uploaded: "renamed" }, replaced: true }],
      undefined,
    ],
    ["is gone", async () => null, [{ file: undefined }], undefined],
    ["is not told, so stays chosen", () => Promise.reject({}), [], failed],
    ["cannot reach the box", () => Promise.reject(new TypeError()), [], "Can't reach the box."],
  ])("looks again at a chosen file that %s", async (_, held, changes, refusal) => {
    const list = await mount(DATED);
    list.uploads.held.mockImplementation(held);
    list.changes.length = 0;
    await list.lookAgain();
    expect(list.changes).toEqual(changes.map((change) => ({ automatic: false, ...change })));
    expect(list.find("refusal")?.querySelector("[role=alert]")?.textContent).toBe(refusal);
  });

  it.each([
    ["the uploaded file", DATED, false, [true, false, false]],
    ["the newest on a drive when none is uploaded", null, false, [true, false]],
    ["nothing over the row the person chose meanwhile", DATED, true, [false, false, true]],
    ["nothing over that row when none is uploaded", null, true, [false, true]],
  ])(
    "lists the drives' files before the box says which uploaded file it holds, then chooses %s",
    async (_, held, chooses, checked) => {
      let answer!: (held: UploadedBackup | null) => void;
      const list = await mount(new Promise((resolve) => (answer = resolve)), {
        list: fakeDriveList(DRIVE_BACKUP, OLDER_DRIVE_BACKUP),
      });
      await vi.waitFor(() => expect(list.rows()).toHaveLength(2));
      expect(list.checked()).toEqual([false, false]);
      expect(list.find("looking")).not.toBeNull();
      if (chooses) await list.chooseLastRow();
      answer(held);
      await list.shows("looking", false);
      expect(list.checked()).toEqual(checked);
    },
  );

  it("locked before that answer, chooses nothing until it is unlocked and reads again", async () => {
    let answer!: (held: UploadedBackup) => void;
    const list = await mount(new Promise((resolve) => (answer = resolve)));
    await vi.waitFor(() => expect(list.rows()).toHaveLength(1));
    list.el.disabled = true;
    await list.shows("looking", false);
    answer(DATED);
    await answered();
    expect(list.changes).toEqual([]);
    expect(list.rows()).toHaveLength(1);
    list.el.disabled = false;
    await vi.waitFor(() => expect(list.checked()).toEqual([true, false]));
  });

  it("an older answer never replaces a newer one, which chooses in its place", async () => {
    let older!: (held: UploadedBackup) => void;
    const list = await mount(new Promise((resolve) => (older = resolve)), {
      list: fakeDriveList(),
    });
    await list.shows("looking", false);
    list.uploads.held.mockResolvedValue(DATED);
    await list.lookAgain();
    const chosen = [{ file: { uploaded: "dated" }, automatic: true }];
    await vi.waitFor(() => expect(list.changes).toEqual(chosen));
    older(RENAMED);
    await answered();
    await list.el.updateComplete;
    expect(list.changes).toEqual(chosen);
    expect(list.rows()).toEqual([expect.stringContaining(NAME)]);
  });

  it("an answer that comes after the list left the page is dropped", async () => {
    let answer!: (held: UploadedBackup) => void;
    const list = await mount(new Promise((resolve) => (answer = resolve)), {
      list: fakeDriveList(),
    });
    await list.shows("looking", false);
    const told = vi.fn();
    list.el.addEventListener("drive-file-change", told);
    list.el.remove();
    answer(DATED);
    await answered();
    expect(told).not.toHaveBeenCalled();
  });

  it("Look again never chooses a file uploaded since the first answer", async () => {
    const list = await mount(null, { list: fakeDriveList() });
    list.uploads.held.mockResolvedValue(DATED);
    await list.lookAgain();
    await vi.waitFor(() => expect(list.checked()).toEqual([false]));
    expect(list.changes).toEqual([]);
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
    const started = "Uploading… 0 MB of 1.2 GB. Keep this page open.";
    expect(list.text("upload-status")).toBe(started);
    list.uploads.send.mock.lastCall![1](340_000_000);
    await list.el.updateComplete;
    expect(list.find("sending")!.textContent).toContain("340\u00a0MB of 1.2\u00a0GB");
    expect(list.text("upload-status")).toBe(started);
    expect(list.find("sending")!.closest("[role],[aria-live]")).toBeNull();
    expect(list.text("upload")).toBe("Cancel");

    await list.arrive(DATED);
    expect(list.changes).toEqual([{ file: { uploaded: "dated" }, automatic: false }]);
    expect(list.checked()).toEqual([true, false]);
    expect(list.sending).toEqual([true, false]);
    expect(list.text("upload-status")).toBe("Uploaded");
    expect(list.text("upload")).toBe("Upload a file");

    await list.choose();
    await list.refuse("restore.upload_no_space");
    expect(list.text("upload-status")).toBe("");
    expect(list.checked()).toEqual([true, false]);
  });

  it("Cancel stops the send without opening the chooser, keeps the focus, and another can start", async () => {
    const list = await mount(null);
    await list.choose();
    const chooser = vi.spyOn(HTMLInputElement.prototype, "click");
    onTestFinished(() => chooser.mockRestore());
    const button = list.find("upload")!;
    button.focus();
    button.click();
    await list.el.updateComplete;
    expect(chooser).not.toHaveBeenCalled();
    expect(list.aborted()).toBe(true);
    expect(list.sending).toEqual([true, false]);
    expect(list.find("sending")).toBeNull();
    expect(list.text("upload-status")).toBe("");
    expect(list.el.shadowRoot!.activeElement).toBe(list.find("upload"));
    await list.choose();
    expect(list.uploads.send).toHaveBeenCalledTimes(2);
  });

  it("stops when the list leaves the page", async () => {
    const list = await mount(null);
    await list.choose();
    list.el.remove();
    expect(list.aborted()).toBe(true);
  });

  it("a file that arrived before the first answer is not chosen again by Look again", async () => {
    let answer!: (held: null) => void;
    const list = await mount(new Promise((resolve) => (answer = resolve)));
    await vi.waitFor(() => expect(list.rows()).toHaveLength(1));
    await list.choose();
    await list.arrive(DATED);
    answer(null);
    await list.shows("looking", false);
    await list.chooseLastRow();
    list.el.list = fakeDriveList();
    list.uploads.held.mockImplementation(async () => (await answered(), DATED));
    await list.lookAgain();
    await answered();
    await answered();
    expect(list.changes.at(-1)).toEqual({ file: undefined, automatic: false });
  });

  it("a read sent before the file arrived does not take it away", async () => {
    const list = await mount(null);
    let answer!: (held: null) => void;
    list.uploads.held.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await list.choose();
    list.find("look-again")!.click();
    await list.arrive(DATED);
    answer(null);
    await answered();
    await list.el.updateComplete;
    expect(list.checked()).toEqual([true, false]);
  });

  it.each([
    ["restore.upload_too_large", "restore.upload.too_large"],
    ["restore.upload_not_backup", "restore.upload.not_backup"],
    ["restore.upload_no_space", "restore.upload.no_space"],
    ["restore.upload_in_progress", "restore.upload.in_progress"],
    ["restore.connection_interrupted", "shell.restore.connection_interrupted"],
    ["setup.connection_insecure", "shell.connection_insecure"],
    ["setup.owner_required", "shell.setup_not_accepted"],
    ["setup.attempt_conflict", "shell.setup_conflict"],
    ["setup.attempt_uncertain", "shell.restore.first_setup_held"],
    ["setup.start_again_incomplete", "shell.restore.first_setup_held"],
    ["setup.request_invalid", "restore.drive.list_failed"],
  ] as const)("a refusal is shown under the list until the next try: %s", async (code, words) => {
    const list = await mount(null, { list: fakeDriveList(DRIVE_BACKUP, OLDER_DRIVE_BACKUP) });
    list.changes.length = 0;
    await list.choose();
    await list.refuse(code);
    expect(list.text("upload-refusal")).toBe(plain(t(words)));
    expect(list.find("upload-refusal")!.getAttribute("role")).toBe("alert");
    expect(list.sending).toEqual([true, false]);
    expect(list.changes).toEqual([]);
    for (const next of [list.lookAgain, list.chooseLastRow, list.choose]) {
      await next();
      expect(list.find("upload-refusal")).toBeNull();
      if (next === list.choose) continue;
      await list.choose();
      await list.refuse(code);
      expect(list.find("upload-refusal")).not.toBeNull();
    }
  });

  it("holds the page back while a file is checked, and sends nothing of one that is not a backup", async () => {
    const list = await mount(null);
    const read = list.chooseSlow();
    list.chooseSlow();
    expect(list.sending).toEqual([true]);
    await list.shows("sending", true);
    expect(list.text("upload-status")).toBe("");
    read(new TextEncoder().encode("WBK1\u0001"));
    await list.shows("upload-refusal", true);
    expect(list.text("upload-refusal")).toBe(
      "This file isn't a Waitron backup. Choose another file.",
    );
    expect(list.uploads.send).not.toHaveBeenCalled();
    expect(list.sending).toEqual([true, false]);
    expect(list.find("sending")).toBeNull();
  });

  it.each([
    ["Cancel is pressed", (list: List) => list.find("upload")!.click()],
    ["the list leaves the page", (list: List) => list.el.remove()],
  ])("sends nothing when %s while the file is checked", async (_, stop) => {
    const list = await mount(null);
    const read = list.chooseSlow();
    await list.shows("sending", true);
    stop(list);
    expect(list.sending).toEqual([true, false]);
    read(new Uint8Array([0x57, 0x42, 0x4b, 0x31, 2]));
    await answered();
    expect(list.uploads.send).not.toHaveBeenCalled();
    expect(list.sending).toEqual([true, false]);
  });

  it("starts nothing from a chooser still open when the list left the page", async () => {
    const list = await mount(null);
    list.el.remove();
    list.chooseSlow();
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

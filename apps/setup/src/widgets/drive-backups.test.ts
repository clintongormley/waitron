import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, focusFirstInvalid } from "@waitron/ui";
import type { DriveBackupFile, DriveBackupList, DriveFileChoice } from "../api/client.js";
import { restoreEs } from "../i18n/strings/restore.js";
import { localTime, setLocale } from "../i18n/t.js";
import type { DriveFileChange, SetupDriveBackups } from "./drive-backups.js";
import "./drive-backups.js";
import {
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  cleanupWidgets,
  driveListAnswer,
  mountWidget,
} from "./test-helpers.js";

afterEach(cleanupWidgets);
afterEach(() => setLocale("en-GB"));

const NEWEST_NAME =
  "waitron-20261122T030000Z-3f2c9b1e-0d1f-4a5b-9c8d-1234567890ab-5e6f7a8b-0000-4000-8000-a1b2c3d47d41.backup.enc";
const NEWEST: DriveBackupFile = { ...DRIVE_BACKUP, path: `backups/${NEWEST_NAME}` };
const OLDER = OLDER_DRIVE_BACKUP;

type Updating = HTMLElement & { updateComplete: Promise<unknown> };

/** A list call answering each of `answers` in turn, the last one again after that. */
function lists(...answers: (DriveBackupFile[] | { code: string })[]) {
  let call = 0;
  return vi.fn(async (): Promise<DriveBackupList> => {
    const answer = answers[Math.min(call++, answers.length - 1)]!;
    if (!Array.isArray(answer)) throw answer;
    return driveListAnswer(answer);
  });
}

async function mount(props: Partial<SetupDriveBackups>) {
  const changes: DriveFileChange[] = [];
  // Captured on the document, because the first list's choice can be told before mounting returns.
  const seen = (event: Event) => {
    const detail = (event as CustomEvent<DriveFileChange>).detail;
    changes.push(detail);
    // A page keeps what it is told, as the restore and switch pages do.
    (event.target as SetupDriveBackups).file = detail.file;
  };
  document.addEventListener("drive-file-change", seen, { capture: true });
  listeners.push(seen);
  const { el } = await mountWidget<SetupDriveBackups>("setup-drive-backups", props);
  await settle(el);
  return { el, changes };
}

const listeners: EventListener[] = [];
afterEach(() => {
  for (const seen of listeners.splice(0))
    document.removeEventListener("drive-file-change", seen, { capture: true });
});

async function settle(el: SetupDriveBackups) {
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-test=looking]")).toBeNull());
  await el.updateComplete;
}

const root = (el: SetupDriveBackups) => el.shadowRoot!;
const rows = (el: SetupDriveBackups) => [...root(el).querySelectorAll("[data-test=drive-file]")];
const radios = (el: SetupDriveBackups) => [
  ...root(el).querySelectorAll<HTMLInputElement>("input[type=radio]"),
];
const text = (el: SetupDriveBackups, test: string) =>
  root(el).querySelector(`[data-test=${test}]`)?.textContent?.replace(/\s+/g, " ").trim();

async function lookAgain(el: SetupDriveBackups) {
  const button = root(el).querySelector<Updating>("[data-test=look-again]")!;
  button.click();
  await settle(el);
}

describe("setup-drive-backups", () => {
  const files = Array.from({ length: 11 }, (_, i) => ({ ...NEWEST, path: String(i) }));

  it("shows five at a time and focuses the first added backup without changing the choice", async () => {
    const { el } = await mount({ list: lists(files) });
    const more = () => root(el).querySelector<HTMLElement>("wt-button[data-test=show-more]");
    expect(rows(el)).toHaveLength(5);
    for (const index of [5, 10]) {
      more()!.click();
      await el.updateComplete;
      expect(root(el).activeElement).toBe(radios(el)[index]);
      expect(radios(el)[0]!.checked).toBe(true);
    }
    expect(rows(el)).toHaveLength(11);
    expect(more()).toBeNull();
  });

  it("keeps a later choice visible on return and leaves the emergency switch list whole", async () => {
    const { el } = await mount({ list: lists(files), file: files[7] });
    expect(radios(el)[7]?.checked).toBe(true);
    radios(el)[0]!.click();
    await el.updateComplete;
    expect(rows(el)).toHaveLength(10);
    const spare = await mount({ list: lists(files), spare: true });
    expect(rows(spare.el)).toHaveLength(11);
  });

  it("shows storage dates, sizes and box IDs without exposing names or reading USB", async () => {
    const list = lists([NEWEST]);
    const choose = vi.fn();
    const backups = [
      { kind: "live", prefix: "hidden-folder", nodeId: "7c21e09d", takenAt: null },
      {
        kind: "file",
        prefix: "hidden-folder",
        nodeId: "1234abcd",
        takenAt: OLDER.takenAt,
        key: "secret",
        size: OLDER.size,
      },
    ] as const;
    const { el } = await mount({ list, storage: { backups, choose } });
    expect(list).not.toHaveBeenCalled();
    expect(text(el, "label")).toBe("Backup");
    expect(rows(el).map((row) => row.textContent!.replace(/\s+/g, " ").trim())).toEqual([
      "Unknown Live backup · Box 7C21 E09D",
      `${localTime(OLDER.takenAt)} 512 MB Box 1234 ABCD`,
    ]);
    expect(root(el).querySelector("[data-test=look-again]")).toBeNull();
    expect(radios(el).some((r) => r.checked)).toBe(false);
    radios(el)[1]!.click();
    expect(choose).toHaveBeenCalledWith(backups[1]);
    el.storage = { backups: [backups[1]], choose, selected: backups[1] };
    el.disabled = true;
    await el.updateComplete;
    expect(radios(el)[0]!.checked).toBe(true);
    expect(radios(el)[0]!.disabled).toBe(true);
    expect(radios(el)[0]!.getAttribute("aria-label")).toBe(`${localTime(OLDER.takenAt)}, 512 MB`);
    expect(root(el).innerHTML).not.toMatch(/hidden-folder|secret|1234 ABCD/);
  });

  it("lists the drive's files in the order the box sent, with date and size", async () => {
    const { el } = await mount({ list: lists([NEWEST, OLDER]), file: OLDER });
    expect(rows(el).map((row) => row.textContent!.replace(/\s+/g, " ").trim())).toEqual([
      `${localTime(NEWEST.takenAt)} 3.4 GB ${NEWEST_NAME}`,
      `${localTime(OLDER.takenAt)} 512 MB waitron-20261001T030000Z-older.backup.enc`,
    ]);
    expect(rows(el).map((row) => row.getAttribute("title"))).toEqual([
      NEWEST_NAME,
      "waitron-20261001T030000Z-older.backup.enc",
    ]);
    expect(radios(el)[0]!.getAttribute("aria-label")).toBe(
      `${NEWEST_NAME}, ${localTime(NEWEST.takenAt)}, 3.4 GB`,
    );
    expect(radios(el).map((radio) => radio.checked)).toEqual([false, true]);
    expect(text(el, "label")).toBe("Backup file");
  });

  it("writes the size in the page's language, with GB as a thousand million bytes", async () => {
    setLocale("es-ES");
    const { el } = await mount({
      list: lists([
        NEWEST,
        { ...OLDER, size: 999_999_999 },
        { ...OLDER, path: "a.backup.enc", size: 1e9 },
      ]),
      file: NEWEST,
    });
    expect(
      rows(el).map((row) => row.querySelector("[data-test=size]")!.textContent!.trim()),
    ).toEqual(["3,4 GB", "1 GB", "1 GB"]);
  });

  it("with nothing found, says which drives were searched, and shows Look again", async () => {
    const { el } = await mount({ list: lists([]) });
    expect(rows(el)).toEqual([]);
    expect(root(el).querySelector(".empty-read-message")).not.toBeNull();
    expect(text(el, "none-found")).toBe(
      "No backup files were found on USB drives plugged into this box. Plug in the drive with the backup, then press Look again.",
    );
    expect(text(el, "look-again")).toBe("Look again");
  });

  it("on the switch, with nothing found, says it searched drives plugged into this spare", async () => {
    setLocale("es-ES");
    const { el } = await mount({ list: lists([]), spare: true });
    expect(text(el, "none-found")).toBe(restoreEs["restore.drive.none_found_spare"]);
    expect(restoreEs["restore.drive.none_found_spare"]).not.toBe(
      restoreEs["restore.drive.none_found"],
    );
    expect(text(el, "look-again")).toBe(restoreEs["restore.drive.look_again"]);
  });

  it("says it is looking while the box reads its drives, and Look again waits", async () => {
    let answer!: (list: DriveBackupList) => void;
    const list = vi.fn(() => new Promise<DriveBackupList>((resolve) => (answer = resolve)));
    const { el } = await mountWidget<SetupDriveBackups>("setup-drive-backups", { list });
    expect(root(el).querySelector("[data-test=looking]")).not.toBeNull();
    await expect
      .poll(() => root(el).querySelector("[data-test=looking] wt-placeholder"))
      .not.toBeNull();
    const button = root(el).querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
      "[data-test=look-again]",
    )!;
    // Loading rather than disabled, so a person who pressed it keeps their focus on it.
    expect(button.loading).toBe(true);
    expect(button.disabled).toBe(false);
    button.click();
    await el.updateComplete;
    answer(driveListAnswer([NEWEST]));
    await settle(el);
    expect(button.loading).toBe(false);
    expect(button.disabled).toBe(false);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("Look again keeps a file still listed and clears one that is gone, saying nothing", async () => {
    const list = lists([NEWEST, OLDER], [OLDER, NEWEST], [NEWEST]);
    const { el, changes } = await mount({
      list,
      required: true,
      file: { drive: OLDER.drive, path: OLDER.path },
    });
    expect(changes).toEqual([]);

    await lookAgain(el);
    expect(list).toHaveBeenCalledTimes(2);
    expect(changes).toEqual([]);
    expect(radios(el).map((radio) => radio.checked)).toEqual([true, false]);
    expect(text(el, "error")).toBeUndefined();

    await lookAgain(el);
    expect(changes).toEqual([{ file: undefined, automatic: false }]);
    expect(radios(el).map((radio) => radio.checked)).toEqual([false]);
    // Nothing was pressed yet, so the list says nothing of the missing choice; the page does later.
    expect(text(el, "error")).toBeUndefined();
    expect(root(el).querySelector("fieldset")!.getAttribute("aria-invalid")).toBe("false");

    radios(el)[0]!.click();
    await el.updateComplete;
    expect(changes.at(-1)).toEqual({
      file: { drive: NEWEST.drive, path: NEWEST.path },
      automatic: false,
    });
  });

  it.each([
    [
      "box_host.busy",
      "This box is busy with another request, so it couldn't look for backup files. Wait a moment, then press Look again.",
    ],
    [
      "box_host.unavailable",
      "This box can't read USB drives, so it can't list the backup files on them.",
    ],
    [
      "box_host.failed",
      "This box couldn't read its USB drives. Unplug the drive, plug it in again, then press Look again.",
    ],
    [
      "setup.not_ready",
      "This box can't read USB drives, so it can't list the backup files on them.",
    ],
    ["setup.drive_list_failed", "The list of backup files couldn't be loaded. Press Look again."],
    ["server.internal", "The list of backup files couldn't be loaded. Press Look again."],
    [
      "setup.connection_insecure",
      "This page isn't using a secure connection, so this box refused this request. Open this page at an address that starts with https://, then try again.",
    ],
    [
      "setup.owner_required",
      "This box refused this request, because it didn't come from the box's own page over a secure connection. Open this box's own address, starting with https://, then try again.",
    ],
  ])("each host refusal shows its words and Look again: %s", async (code, words) => {
    const list = lists({ code }, [NEWEST]);
    const { el, changes } = await mount({ list });
    expect(root(el).querySelector("[data-test=refusal] [role=alert]")?.textContent).toBe(words);
    expect(root(el).querySelector("[data-first-read-retry]")).not.toBeNull();
    expect(text(el, "look-again")).toBe("Look again");
    expect(text(el, "none-found")).toBeUndefined();
    expect(changes).toEqual([]);

    await lookAgain(el);
    expect(text(el, "refusal")).toBeUndefined();
    expect(rows(el)).toHaveLength(1);
    // Look again never chooses by itself.
    expect(changes).toEqual([]);
  });

  it("Try again beside a failed read lists the files without choosing one", async () => {
    const list = lists({ code: "box_host.busy" }, [NEWEST]);
    const { el, changes } = await mount({ list });
    root(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(rows(el)).toHaveLength(1));
    expect(text(el, "refusal")).toBeUndefined();
    expect(list).toHaveBeenCalledTimes(2);
    expect(changes).toEqual([]);
  });

  it("identifies a disconnected box when reading files", async () => {
    const { el } = await mount({
      list: async () => {
        throw new TypeError();
      },
    });
    expect(root(el).querySelector("[data-stage=unreachable]")).not.toBeNull();
  });

  it("a refused Look again keeps the files already listed and the choice", async () => {
    const { el, changes } = await mount({
      list: lists([NEWEST, OLDER], { code: "box_host.busy" }),
    });
    changes.length = 0;
    await lookAgain(el);
    expect(rows(el)).toHaveLength(2);
    expect(radios(el)[0]!.checked).toBe(true);
    expect(changes).toEqual([]);
  });

  it("the newest is chosen when nothing was", async () => {
    const { el, changes } = await mount({ list: lists([NEWEST, OLDER], [NEWEST, OLDER]) });
    const newest: DriveFileChoice = { drive: NEWEST.drive, path: NEWEST.path };
    expect(changes).toEqual([{ file: newest, automatic: true }]);
    expect(radios(el).map((radio) => radio.checked)).toEqual([true, false]);
  });

  it("a file passed in that the first read does not find is cleared, saying nothing", async () => {
    const gone = { drive: "sdc1", path: OLDER.path };
    const { el, changes } = await mount({
      list: lists([NEWEST, OLDER]),
      required: true,
      file: gone,
    });
    expect(changes).toEqual([{ file: undefined, automatic: true }]);
    expect(radios(el).map((radio) => radio.checked)).toEqual([false, false]);
    expect(text(el, "error")).toBeUndefined();
    expect(root(el).querySelector("fieldset")!.getAttribute("aria-invalid")).toBe("false");
  });

  it("the newest is never chosen over a file passed in, nor by Look again", async () => {
    const kept = await mount({ list: lists([NEWEST, OLDER]), file: OLDER });
    expect(kept.changes).toEqual([]);

    const { el, changes } = await mount({ list: lists([], [NEWEST, OLDER]) });
    await lookAgain(el);
    expect(changes).toEqual([]);
    expect(radios(el).map((radio) => radio.checked)).toEqual([false, false]);
  });

  it("hides a locked drive retry until unlocking", async () => {
    const { el } = await mount({ list: lists({ code: "box_host.busy" }) });
    el.disabled = true;
    await el.updateComplete;
    expect(root(el).querySelector("[data-first-read-retry]")).toBeNull();
    el.disabled = false;
    await el.updateComplete;
    expect(root(el).querySelector("[data-first-read-retry]")).not.toBeNull();
  });
  it("Look again pressed with the keyboard keeps focus while the list is read, and a second press asks nothing more", async () => {
    let answer!: (list: DriveBackupList) => void;
    const list = vi
      .fn<() => Promise<DriveBackupList>>()
      .mockResolvedValueOnce(driveListAnswer([NEWEST]))
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const { el } = await mount({ list });
    const button = root(el).querySelector<Updating>("[data-test=look-again]")!;
    const inner = button.shadowRoot!.querySelector("button")!;
    const focusIsOnLookAgain = () => {
      expect(document.activeElement).toBe(el);
      expect(root(el).activeElement).toBe(button);
      expect(button.shadowRoot!.activeElement).toBe(inner);
    };
    button.focus();
    focusIsOnLookAgain();

    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    await button.updateComplete;
    expect(root(el).querySelector("[data-test=looking]")).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(root(el).querySelector("wt-placeholder")).toBeNull();
    focusIsOnLookAgain();
    expect(inner.getAttribute("aria-busy")).toBe("true");

    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(list).toHaveBeenCalledTimes(2);

    answer(driveListAnswer([NEWEST, OLDER]));
    await settle(el);
    await button.updateComplete;
    expect(rows(el)).toHaveLength(2);
    focusIsOnLookAgain();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("while disabled, neither its rows nor Look again change anything", async () => {
    const list = lists([NEWEST, OLDER]);
    const { el, changes } = await mount({ list });
    changes.length = 0;
    el.disabled = true;
    await el.updateComplete;
    expect(radios(el).every((radio) => radio.disabled)).toBe(true);
    const button = root(el).querySelector<HTMLElement & { disabled: boolean }>(
      "[data-test=look-again]",
    )!;
    expect(button.disabled).toBe(true);
    radios(el)[1]!.click();
    button.click();
    await el.updateComplete;
    expect(changes).toEqual([]);
    expect(radios(el).map((radio) => radio.checked)).toEqual([true, false]);
    expect(list).toHaveBeenCalledTimes(1);

    el.disabled = false;
    await el.updateComplete;
    expect(radios(el).some((radio) => radio.disabled)).toBe(false);
    expect(button.disabled).toBe(false);
  });

  it("a Look again answered after the list is locked changes nothing, and can be pressed again once unlocked", async () => {
    let answer!: (list: DriveBackupList) => void;
    const list = vi
      .fn<(signal: AbortSignal) => Promise<DriveBackupList>>()
      .mockResolvedValueOnce(driveListAnswer([NEWEST, OLDER]))
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      .mockResolvedValue(driveListAnswer([OLDER]));
    const { el, changes } = await mount({ list });
    changes.length = 0;
    root(el).querySelector<HTMLElement>("[data-test=look-again]")!.click();
    await el.updateComplete;
    expect(root(el).querySelector("[data-test=looking]")).not.toBeNull();
    expect(list.mock.calls[1]![0].aborted).toBe(false);
    el.disabled = true;
    await el.updateComplete;
    // The page's own call is told the list dropped it.
    expect(list.mock.calls[1]![0].aborted).toBe(true);
    answer(driveListAnswer([OLDER]));
    await new Promise((resolve) => setTimeout(resolve));
    await el.updateComplete;
    expect(changes).toEqual([]);
    expect(radios(el).map((radio) => radio.checked)).toEqual([true, false]);
    expect(text(el, "looking")).toBeUndefined();

    el.disabled = false;
    await el.updateComplete;
    await lookAgain(el);
    expect(list).toHaveBeenCalledTimes(3);
    expect(changes).toEqual([{ file: undefined, automatic: false }]);
  });

  it("a first read cut short by locking the list is read again, as the first, once unlocked", async () => {
    let answer!: (list: DriveBackupList) => void;
    const list = vi
      .fn<() => Promise<DriveBackupList>>()
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      .mockResolvedValue(driveListAnswer([NEWEST, OLDER]));
    const changes: DriveFileChange[] = [];
    const { el } = await mountWidget<SetupDriveBackups>("setup-drive-backups", { list });
    el.addEventListener("drive-file-change", (event) =>
      changes.push((event as CustomEvent<DriveFileChange>).detail),
    );
    el.disabled = true;
    await el.updateComplete;
    answer(driveListAnswer([OLDER]));
    await new Promise((resolve) => setTimeout(resolve));
    await el.updateComplete;
    expect(changes).toEqual([]);
    // Nothing was read, so the list does not say that nothing was found.
    expect(text(el, "none-found")).toBeUndefined();

    el.disabled = false;
    await settle(el);
    expect(list).toHaveBeenCalledTimes(2);
    expect(rows(el)).toHaveLength(2);
    expect(changes).toEqual([
      { file: { drive: NEWEST.drive, path: NEWEST.path }, automatic: true },
    ]);
  });

  it("a list first drawn locked reads only once unlocked, and says nothing was found only after reading", async () => {
    const list = vi.fn(async () => driveListAnswer([NEWEST, OLDER]));
    const { el, changes } = await mount({ list, disabled: true });
    await new Promise((resolve) => setTimeout(resolve));
    await el.updateComplete;
    expect(list).not.toHaveBeenCalled();
    expect(changes).toEqual([]);
    expect(text(el, "looking")).toBeUndefined();
    expect(text(el, "none-found")).toBeUndefined();

    el.disabled = false;
    await settle(el);
    expect(list).toHaveBeenCalledTimes(1);
    expect(rows(el)).toHaveLength(2);
    expect(changes).toEqual([
      { file: { drive: NEWEST.drive, path: NEWEST.path }, automatic: true },
    ]);
  });

  it("tells only its own listeners of a choice: the event does not bubble", async () => {
    const { el, changes } = await mount({ list: lists([NEWEST, OLDER]) });
    const above = vi.fn();
    el.parentElement!.addEventListener("drive-file-change", above);
    radios(el)[1]!.click();
    await el.updateComplete;
    expect(changes.at(-1)).toEqual({
      file: { drive: OLDER.drive, path: OLDER.path },
      automatic: false,
    });
    expect(above).not.toHaveBeenCalled();
  });

  it("an answer that arrives after the list leaves the page changes nothing", async () => {
    let answer!: (list: DriveBackupList) => void;
    const list = vi.fn<(signal: AbortSignal) => Promise<DriveBackupList>>(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const changes: DriveFileChange[] = [];
    const { el } = await mountWidget<SetupDriveBackups>("setup-drive-backups", { list });
    el.addEventListener("drive-file-change", (event) =>
      changes.push((event as CustomEvent<DriveFileChange>).detail),
    );
    el.remove();
    expect(list.mock.calls[0]![0].aborted).toBe(true);
    answer(driveListAnswer([NEWEST]));
    await new Promise((resolve) => setTimeout(resolve));
    expect(changes).toEqual([]);
  });

  it("a refusal that arrives after the list leaves the page says nothing", async () => {
    let refuse!: (error: unknown) => void;
    const list = vi.fn(() => new Promise<DriveBackupList>((_, reject) => (refuse = reject)));
    const changes: DriveFileChange[] = [];
    const { el } = await mountWidget<SetupDriveBackups>("setup-drive-backups", { list });
    el.addEventListener("drive-file-change", (event) =>
      changes.push((event as CustomEvent<DriveFileChange>).detail),
    );
    el.remove();
    refuse({ code: "box_host.busy" });
    await new Promise((resolve) => setTimeout(resolve));
    await el.updateComplete;
    expect(text(el, "refusal")).toBeUndefined();
    expect(changes).toEqual([]);
  });

  it("draws the whole name on one muted line, cut off at its end, below the date and size", async () => {
    const { el } = await mount({ list: lists([NEWEST]), file: NEWEST });
    el.style.inlineSize = "390px";
    await el.updateComplete;
    const row = rows(el)[0]!;
    const name = row.querySelector<HTMLElement>("[data-test=name]")!;
    const when = row.querySelector<HTMLElement>("time")!;
    expect(name.textContent!.trim()).toBe(NEWEST_NAME);
    const style = getComputedStyle(name);
    expect([style.whiteSpace, style.overflow, style.textOverflow]).toEqual([
      "nowrap",
      "hidden",
      "ellipsis",
    ]);
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    expect(name.getBoundingClientRect().height).toBeLessThan(
      when.getBoundingClientRect().height * 1.5,
    );
    expect(name.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      when.getBoundingClientRect().bottom - 1,
    );
    expect(row.getBoundingClientRect().width).toBeLessThanOrEqual(390);
  });

  it("rows whose names match show where each file is, and say it", async () => {
    const name = "waitron-20261128T132644Z-copy.backup.enc";
    const first: DriveBackupFile = { ...OLDER, drive: "sda1", path: name };
    const second: DriveBackupFile = { ...OLDER, drive: "sda2", path: `backups/old/${name}` };
    const unique: DriveBackupFile = { ...NEWEST, drive: "sda2" };
    const { el } = await mount({ list: lists([unique, first, second]), file: unique });
    expect(
      rows(el).map((row) => row.querySelector("[data-test=location]")?.textContent?.trim()),
    ).toEqual([undefined, "sda1", "sda2/backups/old"]);
    expect(radios(el).map((radio) => radio.getAttribute("aria-label"))).toEqual([
      `${NEWEST_NAME}, ${localTime(NEWEST.takenAt)}, 3.4 GB`,
      `${name}, sda1, ${localTime(OLDER.takenAt)}, 512 MB`,
      `${name}, sda2/backups/old, ${localTime(OLDER.takenAt)}, 512 MB`,
    ]);
  });

  it("long names that differ only in the middle show no location", async () => {
    const twin = NEWEST_NAME.replace("0d1f-4a5b", "0d1f-4a5c");
    const other: DriveBackupFile = { ...NEWEST, drive: "sda2", path: twin };
    const { el } = await mount({ list: lists([NEWEST, other]), file: NEWEST });
    expect(rows(el).map((row) => row.querySelector("[data-test=location]"))).toEqual([null, null]);
    expect(
      rows(el).map((row) => row.querySelector("[data-test=name]")!.textContent!.trim()),
    ).toEqual([NEWEST_NAME, twin]);
  });

  it("follows the Forms contract: required, marked invalid with its message, and focusable", async () => {
    const { el } = await mount({ list: lists([NEWEST]), file: undefined, required: true });
    el.file = undefined;
    el.error =
      "This backup file isn't the one you reviewed, or it changed after you reviewed it, so nothing was restored. Check this backup's details again before you restore it.";
    await el.updateComplete;
    expect(root(el).querySelector("[data-test=label] [data-required]")?.textContent).toBe("*");
    const fieldset = root(el).querySelector("fieldset")!;
    expect(fieldset.getAttribute("aria-invalid")).toBe("true");
    const error = root(el).querySelector("[data-test=error]")!;
    expect(error.textContent!.trim()).toBe(
      "This backup file isn't the one you reviewed, or it changed after you reviewed it, so nothing was restored. Check this backup's details again before you restore it.",
    );
    expect(fieldset.getAttribute("aria-describedby")).toContain(error.id);
    expect(radios(el).every((radio) => radio.required)).toBe(true);
    expect(await focusFirstInvalid(el.parentElement!)).toBe(fieldset);

    el.error = "";
    await el.updateComplete;
    expect(fieldset.getAttribute("aria-invalid")).toBe("false");
    expect(root(el).querySelector("[data-test=error]")).toBeNull();
  });

  it("keeps focus when the missing backup choices arrive after Review", async () => {
    let answer!: (list: DriveBackupList) => void;
    const list = () => new Promise<DriveBackupList>((resolve) => (answer = resolve));
    const { el } = await mountWidget<SetupDriveBackups>("setup-drive-backups", {
      list,
      required: true,
    });
    el.error = EMPTY_REQUIRED;
    await el.updateComplete;
    el.focus();
    const group = root(el).querySelector("fieldset")!;
    expect(root(el).activeElement).toBe(group);
    answer(driveListAnswer([NEWEST, OLDER]));
    await settle(el);
    expect(radios(el)).toHaveLength(2);
    expect(root(el).activeElement).toBe(group);
  });

  it("keeps keyboard focus on a missing backup file visible under the danger outline", async () => {
    const { el } = await mount({ list: lists([NEWEST, OLDER]), required: true });
    el.parentElement!.style.setProperty("--wt-color-danger", "rgb(4, 5, 6)");
    el.file = undefined;
    el.error =
      "This backup file isn't the one you reviewed, or it changed after you reviewed it, so nothing was restored. Check this backup's details again before you restore it.";
    await el.updateComplete;
    await userEvent.tab();
    const radio = radios(el)[0]!;
    radio.focus();
    expect(radio.matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(radio).outlineStyle).not.toBe("none");
    expect(getComputedStyle(root(el).querySelector("legend")!).color).toBe("rgb(4, 5, 6)");
    expect(getComputedStyle(root(el).querySelector("li + li")!).borderTopColor).toBe(
      "rgb(4, 5, 6)",
    );
    expect(getComputedStyle(root(el).querySelector("ul")!).borderColor).toBe("rgb(4, 5, 6)");
    const fieldset = root(el).querySelector("fieldset")!;
    fieldset.focus();
    expect(fieldset.matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(fieldset).outlineStyle).not.toBe("none");
    expect(getComputedStyle(root(el).querySelector("ul")!).borderColor).toBe("rgb(4, 5, 6)");
  });

  it("takes focus on the chosen file, else the first, else the list itself", async () => {
    const { el } = await mount({ list: lists([NEWEST, OLDER]), file: OLDER });
    el.focus();
    expect(root(el).activeElement).toBe(radios(el)[1]);
    el.file = undefined;
    await el.updateComplete;
    el.focus();
    expect(root(el).activeElement).toBe(radios(el)[0]);
    const { el: empty } = await mount({ list: lists([]) });
    empty.focus();
    expect(root(empty).activeElement).toBe(root(empty).querySelector("fieldset"));
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import type { LitElement } from "lit";
import { EMPTY_REQUIRED, type WtButton, type WtMasterKeyInput } from "@waitron/ui";
import { localTime, setLocale } from "../i18n/t.js";
import { encodeMasterKeyCode } from "@waitron/shared";
import {
  cleanupWidgets,
  confirmCheckPage,
  confirmRestore,
  enterBucket,
  enterLocation,
  fakeFileRestoreApi,
  RESTORABLE_PREVIEW,
  REVIEWED_BUCKET,
  mountWidget,
  mountWithLeave,
  phoneScreen,
  timesShown,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import type { BucketRestoreRequested, KeptBucketRestoreRequest } from "../events.js";
import type { SetupRestoreCheck } from "./restore-check.js";
import { SetupRestoreBucketScreen } from "./restore-bucket-screen.js";
import { recoveryPackPdf } from "../../test/recovery-pack-pdf.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
/** The shared field keeps its typed code private. */
type KeyField = HTMLElement & { value: string };
const q = <T extends HTMLElement>(el: SetupRestoreBucketScreen, selector: string): T | null =>
  el.shadowRoot!.querySelector<T>(selector);
async function fillBucket(
  el: SetupRestoreBucketScreen,
  name = REVIEWED_BUCKET.bucket.bucket,
): Promise<void> {
  await enterBucket(el, { ...REVIEWED_BUCKET.bucket, bucket: name });
}
/** The screen with every request answered by `fakeFileRestoreApi`, and what it sends. */
async function mount(props: Partial<SetupRestoreBucketScreen> = {}) {
  const box = fakeFileRestoreApi();
  const { el, host } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
    api: box.api,
    ...props,
  });
  const sent: BucketRestoreRequested[] = [];
  host.addEventListener("bucket-restore-requested", (event) =>
    sent.push((event as CustomEvent<BucketRestoreRequested>).detail),
  );
  return { el, host, sent, ...box };
}
async function mountFilled(props: Partial<SetupRestoreBucketScreen> = {}) {
  const mounted = await mount(props);
  await fillBucket(mounted.el);
  await mounted.el.updateComplete;
  return mounted;
}
const press = (el: SetupRestoreBucketScreen) =>
  q(el, "[data-test=review],[data-test=find]")!.click();
const checkOf = (el: SetupRestoreBucketScreen) =>
  q(el, "setup-recovery-copy")!.shadowRoot!.querySelector<SetupRestoreCheck>("setup-restore-check");
const inCheck = <T extends HTMLElement = HTMLElement>(
  el: SetupRestoreBucketScreen,
  selector: string,
) => checkOf(el)!.shadowRoot!.querySelector<T>(selector);
async function checkShown(el: SetupRestoreBucketScreen): Promise<SetupRestoreCheck> {
  await vi.waitFor(() => expect(checkOf(el)).not.toBeNull());
  await checkOf(el)!.updateComplete;
  return checkOf(el)!;
}
async function bottomIn(host: LitElement): Promise<string> {
  const actions = host.shadowRoot!.querySelector<LitElement>("wt-form-actions")!;
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}
/** The one message `wt-form-actions` shows above Review backup; "" when there is none. */
const bottomOf = (el: SetupRestoreBucketScreen) => bottomIn(el);
/** What the box found, drawn under the old-box question's heading; null when it asks nothing. */
const reasonOf = (el: SetupRestoreBucketScreen): string | null =>
  q(el, "[data-test=old-box-reason]")?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const LAST_WRITE = new Date(2026, 11, 12, 20, 14).toISOString();
const LIVE = { code: "restore.stream_source_live", params: { lastChangeAt: LAST_WRITE } };
const UNCHECKED = { code: "restore.stream_source_unchecked", params: { reason: "bucket" } };
/** A filled-in screen whose Review the box refused with `error`, its question on screen. */
async function mountAsked(error: object = LIVE) {
  const mounted = await mountFilled();
  mounted.previewBucketRestore.mockRejectedValueOnce(error);
  press(mounted.el);
  await vi.waitFor(() => expect(q(mounted.el, "[data-test=successor-heading]")).not.toBeNull());
  await mounted.el.updateComplete;
  return mounted;
}
async function answer(el: SetupRestoreBucketScreen): Promise<void> {
  q(el, "[data-test=main]")!.click();
  await el.updateComplete;
}
const text = (node: Node | null | undefined) =>
  node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
/** The check page's Backup date row, its loss line included. */
const madeRow = (el: SetupRestoreBucketScreen) =>
  text(
    [...checkOf(el)!.shadowRoot!.querySelectorAll("dt")].find((dt) => text(dt) === "Backup date")!
      .nextElementSibling,
  );
const LOSS = () =>
  `Sales and changes after ${localTime(LAST_WRITE, "absolute")} aren't in this backup.The tax agency may not have those sales either. Keep the paper receipts and the cash in the drawer.`;
/** Field errors, including marks without text, in page order. */
function fieldMessages(el: SetupRestoreBucketScreen): string[] {
  return [
    ...el.shadowRoot!.querySelectorAll<HTMLElement & { error?: string }>(
      ".error[id$='-error'], wt-input, wt-combobox",
    ),
  ]
    .map((node) => (node.matches(".error") ? node.textContent! : node.error!).trim())
    .filter((message) => message !== "");
}
/** The shared field's own control, which carries its invalid state. */
function controlOf(el: SetupRestoreBucketScreen, field: "bucket"): HTMLElement {
  return q(el, `[data-test=${field}]`)!.shadowRoot!.querySelector<HTMLElement>("input")!;
}

describe("the backup location's page before", () => {
  const keyOf = (el: SetupRestoreBucketScreen) => q<KeyField>(el, "wt-master-key-input")?.value;
  async function readyFile(secondFolder = false) {
    const mounted = await mount();
    const { el, api } = mounted;
    const selected = {
      kind: "file" as const,
      prefix: "restaurant/box/archive",
      key: "saved",
      nodeId: "box",
      takenAt: LAST_WRITE,
      size: 500,
    };
    const find = vi.spyOn(api, "findStorageBackups").mockResolvedValue({
      backups: secondFolder
        ? [selected, { ...selected, prefix: "restaurant/box/other" }]
        : [selected],
      selected,
      incomplete: false,
    });
    const download = vi
      .spyOn(api, "downloadStorageBackup")
      .mockResolvedValue({ downloaded: "chosen" });
    enterLocation(el);
    expect(q(el, "wt-master-key-input")).toBeNull();
    expect(text(q(el, "[data-test=find]"))).toBe("Find backups");
    q(el, "[data-test=find]")!.click();
    await vi.waitFor(() => expect(q(el, "setup-drive-backups")).not.toBeNull());
    expect(find).toHaveBeenCalledWith(REVIEWED_BUCKET.bucket, expect.any(AbortSignal));
    await typeMasterKey(el, REVIEWED_BUCKET.masterKey);
    await el.updateComplete;
    return { ...mounted, download, find, selected };
  }

  async function reviewAndBack(el: SetupRestoreBucketScreen) {
    press(el);
    await checkShown(el);
    inCheck(el, "[data-test=back]")!.click();
    await vi.waitFor(() => expect(q(el, "setup-drive-backups")).not.toBeNull());
  }

  it.each([
    [
      "setup.connection_insecure",
      "This page isn't using a secure connection, so this box refused this request. Open this page at an address that starts with https://, then try again.",
    ],
    [
      "setup.owner_required",
      "This box refused this request, because it didn't come from the box's own page over a secure connection. Open this box's own address, starting with https://, then try again.",
    ],
  ])("explains %s while finding and downloading backups", async (code, message) => {
    const { el, api } = await mount();
    vi.spyOn(api, "findStorageBackups").mockRejectedValueOnce({ code });
    enterLocation(el);
    press(el);
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(message));
    const file = await readyFile();
    file.download.mockRejectedValueOnce({ code });
    press(file.el);
    await vi.waitFor(async () => expect(await bottomOf(file.el)).toBe(message));
  });

  it("Back keeps the selected download until leaving the list", async () => {
    const { el, download, discardStagedRecovery } = await readyFile();
    await reviewAndBack(el);
    await reviewAndBack(el);
    expect(download).toHaveBeenCalledOnce();
    expect(discardStagedRecovery).not.toHaveBeenCalled();
    q(el, "[data-test=back]")!.click();
    await vi.waitFor(() => expect(discardStagedRecovery).toHaveBeenCalledExactlyOnceWith("chosen"));
  });

  it("downloads the same filename separately in another folder", async () => {
    const { el, download, discardStagedRecovery } = await readyFile(true);
    await reviewAndBack(el);
    expect(discardStagedRecovery).not.toHaveBeenCalled();
    q(el, "setup-drive-backups")!.shadowRoot!.querySelectorAll("input")[1]!.click();
    await vi.waitFor(() => expect(discardStagedRecovery).toHaveBeenCalledWith("chosen"));
    press(el);
    await checkShown(el);
    expect(download.mock.calls.map((call) => call[1].prefix)).toEqual([
      "restaurant/box/archive",
      "restaurant/box/other",
    ]);
  });

  it("releases a matching filename and folder when the storage location changes", async () => {
    const { el, selected, download, discardStagedRecovery } = await readyFile();
    await reviewAndBack(el);
    const bucket = { ...REVIEWED_BUCKET.bucket, bucket: "another-location" };
    el.request = {
      ...REVIEWED_BUCKET,
      bucket,
      selectedSourceId: RESTORABLE_PREVIEW.sourceId,
      storage: { bucket, results: { selected, backups: [selected], incomplete: false } },
      oldBoxGone: true,
      venueConfirmed: null,
    };
    await el.updateComplete;
    press(el);
    await checkShown(el);
    expect(download).toHaveBeenCalledTimes(2);
    expect(discardStagedRecovery).toHaveBeenCalledExactlyOnceWith("chosen");
  });

  it.each([
    "restore.copy_changed",
    "backup.archive_invalid",
    "backup.artifact_invalid",
    "restore.drive_file_unreadable",
  ])("replaces a freshly refused file on Review (%s)", async (code) => {
    const { el, download, find, previewRestore, discardStagedRecovery } = await readyFile();
    previewRestore.mockRejectedValueOnce({ code });
    press(el);
    await vi.waitFor(() => expect(discardStagedRecovery).toHaveBeenCalledWith("chosen"));
    expect(find).toHaveBeenCalledTimes(code === "restore.copy_changed" ? 2 : 1);
    const replacement = { downloaded: "replacement" };
    download.mockResolvedValueOnce(replacement);
    press(el);
    await checkShown(el);
    expect(download).toHaveBeenCalledTimes(2);
    expect(previewRestore).toHaveBeenLastCalledWith(replacement, REVIEWED_BUCKET.masterKey);
  });

  it("downloads the chosen older file once more on expiry without searching again", async () => {
    const { el, download, previewRestore, find } = await readyFile(true);
    q(el, "setup-drive-backups")!.shadowRoot!.querySelectorAll("input")[1]!.click();
    await el.updateComplete;
    await reviewAndBack(el);
    let reject!: (error: unknown) => void;
    const held = new Promise<never>((_, fail) => {
      reject = fail;
    });
    previewRestore.mockReturnValueOnce(held);
    press(el);
    await vi.waitFor(() => expect(previewRestore).toHaveBeenCalledTimes(2));
    await el.updateComplete;
    expect.soft(q(el, "[role=status]")).toBeNull();
    reject({ code: "restore.copy_changed" });
    await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(2));
    await checkShown(el);
    expect(download.mock.calls[0]![1].prefix).toBe("restaurant/box/other");
    expect(download.mock.calls[1]![1]).toEqual(download.mock.calls[0]![1]);
    expect(find).toHaveBeenCalledOnce();
  });

  it("rechecks the same selection when it expires on the check page", async () => {
    const { el, download, find, stageRecovery } = await readyFile();
    press(el);
    const check = await checkShown(el);
    stageRecovery.mockRejectedValueOnce({ code: "restore.copy_changed" });
    await expect(check.checkSource!("event", () => true)).rejects.toMatchObject({
      code: "restore.copy_changed",
    });
    await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(2));
    expect(download.mock.calls[1]![1]).toEqual(download.mock.calls[0]![1]);
    expect(find).toHaveBeenCalledOnce();
  });

  it("Back stops a download and leaves the location ready for a fresh search", async () => {
    const { el, download, discardStagedRecovery } = await readyFile();
    let done!: (value: { downloaded: string }) => void;
    download.mockImplementationOnce(async (_bucket, _file, _signal, progress) => {
      progress(250, 500);
      return new Promise((resolve) => {
        done = resolve;
      });
    });
    press(el);
    await vi.waitFor(() => expect(text(el.shadowRoot)).toContain("Downloading backup:"));
    expect(q(el, "setup-drive-backups")!.shadowRoot!.querySelector("input")!.disabled).toBe(true);
    expect(q<WtMasterKeyInput>(el, "wt-master-key-input")!.disabled).toBe(true);
    q(el, "[data-test=back]")!.click();
    await el.updateComplete;
    expect(download.mock.calls[0]![2].aborted).toBe(true);
    const prefix = q<HTMLInputElement>(el, "[data-test=prefix]")!;
    expect(prefix.value).toBe(REVIEWED_BUCKET.bucket.prefix);
    done({ downloaded: "late" });
    await vi.waitFor(() => expect(discardStagedRecovery).toHaveBeenCalledWith("late"));
    press(el);
    await vi.waitFor(() => expect(keyOf(el)).toBe(REVIEWED_BUCKET.masterKey));
  });

  it.each(["review", "countdown"])("explains a refused file during %s", async (step) => {
    const { el, previewRestore, prepareRecovery } = await readyFile();
    const refusal = { code: "backup.archive_invalid", params: { field: "file" } };
    if (step === "review") {
      previewRestore.mockRejectedValueOnce(refusal);
      press(el);
    } else {
      prepareRecovery.mockRejectedValueOnce(refusal);
      await confirmCheckPage(el);
    }
    const message =
      "This box couldn't open this backup file. Check the master key, or choose another file.";
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(message));
  });

  it("keeps the key after correcting refused storage details", async () => {
    const { el, download } = await readyFile();
    download.mockRejectedValueOnce({ params: { field: "bucket" } });
    press(el);
    await vi.waitFor(() => expect(q(el, "[data-test=bucket]")).not.toBeNull());
    expect(fieldMessages(el)).toEqual([
      "This box didn't accept these backup location details. Check every field, then try again.",
    ]);
    enterLocation(el, { ...REVIEWED_BUCKET.bucket, bucket: "corrected" });
    await el.updateComplete;
    press(el);
    await vi.waitFor(() => expect(keyOf(el)).toBe(REVIEWED_BUCKET.masterKey));
  });

  it("refreshes the list when a scheduled file disappears", async () => {
    const { el, download, find } = await readyFile();
    download.mockRejectedValueOnce({ code: "restore.copy_changed" });
    press(el);
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(
        "The backup you selected is no longer in this backup location. Choose another backup.",
      ),
    );
    expect(find).toHaveBeenCalledTimes(2);
  });

  it("ignores a refresh that finishes after Back", async () => {
    const { el, download, find, selected } = await readyFile();
    let finish!: () => void;
    find.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ backups: [selected], selected, incomplete: false });
        }),
    );
    download.mockRejectedValueOnce({ code: "restore.copy_changed" });
    press(el);
    await vi.waitFor(() => expect(find).toHaveBeenCalledTimes(2));
    q(el, "[data-test=back]")!.click();
    expect(find.mock.calls[1]![1].aborted).toBe(true);
    finish();
    await find.mock.results[1]!.value;
    await el.updateComplete;
    expect(q(el, "setup-drive-backups")).toBeNull();
  });

  it("reviews the file’s saved live location and returns to the list", async () => {
    const { el, previewRestore, previewBucketRestore, download } = await readyFile();
    const bucket = { ...REVIEWED_BUCKET.bucket, prefix: "different/live" };
    previewRestore.mockResolvedValueOnce({
      ...RESTORABLE_PREVIEW,
      liveLocation: { bucket, writtenAt: LAST_WRITE },
    });
    press(el);
    await checkShown(el);
    inCheck(el, "[data-test=main]")!.click();
    await checkOf(el)!.updateComplete;
    expect(await bottomIn(checkOf(el)!)).toBe(
      "The live backup is newer than the backup you chose.",
    );
    inCheck(el, "[data-test=use-live]")!.click();
    await vi.waitFor(() =>
      expect(previewBucketRestore).toHaveBeenCalledWith(
        { bucket, masterKey: REVIEWED_BUCKET.masterKey },
        false,
      ),
    );
    await checkShown(el);
    inCheck(el, "[data-test=back]")!.click();
    await vi.waitFor(() => expect(q(el, "setup-drive-backups")).not.toBeNull());
    expect(q<KeyField>(el, "wt-master-key-input")!.value).toBe(REVIEWED_BUCKET.masterKey);
    press(el);
    await checkShown(el);
    expect(download).toHaveBeenCalledTimes(2);
  });

  it("keeps the list when the saved live folder is refused", async () => {
    const { el, previewRestore, previewBucketRestore } = await readyFile();
    previewRestore.mockResolvedValueOnce({
      ...RESTORABLE_PREVIEW,
      liveLocation: {
        bucket: { ...REVIEWED_BUCKET.bucket, prefix: "other" },
        writtenAt: LAST_WRITE,
      },
    });
    previewBucketRestore.mockRejectedValueOnce({ code: "restore.stream_folder_required" });
    press(el);
    await checkShown(el);
    inCheck(el, "[data-test=main]")!.click();
    await checkOf(el)!.updateComplete;
    inCheck(el, "[data-test=use-live]")!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(
        "This box didn't accept these backup location details. Check every field, then try again.",
      ),
    );
    expect(q(el, "[data-test=prefix]")).toBeNull();
    q(el, "[data-test=back]")!.click();
    await el.updateComplete;
    expect(q(el, "setup-drive-backups")!.shadowRoot!.querySelector("input")!.checked).toBe(true);
    expect(q<KeyField>(el, "wt-master-key-input")!.value).toBe(REVIEWED_BUCKET.masterKey);
  });

  it("Find backups then Review backup opens the selected scheduled file", async () => {
    const { el, download, selected, previewRestore, previewBucketRestore, host } =
      await readyFile();
    const sent = vi.fn();
    host.addEventListener("restore-requested", sent);
    press(el);
    await checkShown(el);
    expect(download).toHaveBeenCalledWith(
      REVIEWED_BUCKET.bucket,
      selected,
      expect.any(AbortSignal),
      expect.any(Function),
    );
    expect(previewRestore).toHaveBeenCalledWith(
      { downloaded: "chosen" },
      REVIEWED_BUCKET.masterKey,
    );
    expect(previewBucketRestore).not.toHaveBeenCalled();
    await confirmRestore(checkOf(el)!);
    await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce());
    expect(sent.mock.calls[0]![0].detail.request).toMatchObject({
      file: { downloaded: "chosen" },
      masterKey: REVIEWED_BUCKET.masterKey,
      selectedSourceId: RESTORABLE_PREVIEW.sourceId,
    });
  });

  it("has the details, the master key, Back and a filled Review backup, and no tick", async () => {
    const { el } = await mountFilled();
    expect(el.shadowRoot!.querySelectorAll("input[type=checkbox]")).toHaveLength(0);
    expect(q(el, "[data-test=venue]")).toBeNull();
    expect(q(el, "[data-test=before-restore]")).toBeNull();
    expect(
      [...el.shadowRoot!.querySelectorAll("wt-form-actions wt-button")].map((button) => [
        button.getAttribute("data-test"),
        button.getAttribute("variant"),
        text(button),
      ]),
    ).toEqual([
      ["back", "ghost", "Back"],
      ["review", "primary", "Review backup"],
    ]);
    expect(checkOf(el)).toBeNull();
  });

  it("marks the required details and asks the box nothing when blank", async () => {
    const { el, sent, previewBucketRestore } = await mount();
    expect(q(el, "h1 + wt-input")).not.toBeNull();
    press(el);
    await el.updateComplete;
    expect(previewBucketRestore).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect(await bottomOf(el)).toBe("4 fields are not valid.");
    expect(q(el, "wt-master-key-input")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("[required]")).toHaveLength(4);
    expect(fieldMessages(el)).toEqual(Array<string>(4).fill(EMPTY_REQUIRED));
    expect(q<WtButton>(el, "[data-test=find]")!.disabled).toBe(true);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=bucket]")));
  });

  it("gives Find backups back when the entries it marked are discarded", async () => {
    const { el, discard } = await mountWithLeave<SetupRestoreBucketScreen>(
      "setup-restore-bucket-screen",
      {},
    );
    enterLocation(el, { ...REVIEWED_BUCKET.bucket, bucket: " " });
    await el.updateComplete;
    press(el);
    await el.updateComplete;
    const review = q<WtButton>(el, "[data-test=find]")!;
    expect(review.disabled).toBe(true);
    await discard();
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(""));
    expect(review.disabled).toBe(false);
  });

  it("clears each message as it is answered and marks one undone again", async () => {
    const { el } = await mount();
    press(el);
    await el.updateComplete;
    enterLocation(el);
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([]);
    expect(await bottomOf(el)).toBe("");
    expect(q<WtButton>(el, "[data-test=find]")!.disabled).toBe(false);
    enterLocation(el, { ...REVIEWED_BUCKET.bucket, bucket: " " });
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([EMPTY_REQUIRED]);
    expect(q<WtButton>(el, "[data-test=find]")!.disabled).toBe(true);
  });

  it("steps back to the role screen", async () => {
    const { el, host } = await mount();
    const goto = vi.fn();
    host.addEventListener("setup-goto", goto);
    q(el, "[data-test=back]")!.click();
    expect(goto.mock.calls.map(([event]) => (event as CustomEvent).detail.screen)).toEqual([
      "role",
    ]);
  });

  it("any other Review refusal shows its line above Review backup and asks no question", async () => {
    const { el, previewBucketRestore } = await mountFilled();
    previewBucketRestore.mockRejectedValueOnce({ code: "restore.something_else" });
    press(el);
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe("Request unsuccessful, please try again."),
    );
    expect(q(el, "[data-test=successor-heading]")).toBeNull();
    expect(checkOf(el)).toBeNull();
    expect(q<WtButton>(el, "[data-test=review]")!.disabled).toBe(false);
  });

  it("a master key refused at Review says so once, under the field", async () => {
    const { el, previewBucketRestore } = await mountFilled();
    previewBucketRestore.mockRejectedValueOnce({ code: "promotion.break_glass_invalid" });
    press(el);
    const sentence = "This box didn't accept this master key. Check it, then try again.";
    await vi.waitFor(() =>
      expect(q<WtMasterKeyInput>(el, "wt-master-key-input")!.error).toBe(sentence),
    );
    expect(timesShown(el, sentence)).toBe(1);
    expect(await bottomOf(el)).toBe("1 field is not valid.");
  });

  it("shows a wrong key without exposing the backup key id at Review", async () => {
    const { el, previewBucketRestore } = await mountFilled();
    previewBucketRestore.mockRejectedValueOnce({
      code: "promotion.break_glass_invalid",
      params: { masterKeyId: "13b5f8e1798205df" },
    });
    press(el);
    await vi.waitFor(() =>
      expect(q<WtMasterKeyInput>(el, "wt-master-key-input")!.error).toBe("Wrong master key."),
    );
  });

  it.each(["venue", "venue/main"])(
    "uses the saved storage secret only in the saved folder (%s)",
    async (prefix) => {
      const { bucket, region, accessKeyId } = REVIEWED_BUCKET.bucket;
      const { el, api, previewBucketRestore } = await mount({
        savedBucket: { bucket, region, accessKeyId, prefix: "venue" },
      });
      const selected = { kind: "live" as const, prefix, nodeId: "box", takenAt: LAST_WRITE };
      vi.spyOn(api, "findStorageBackups").mockResolvedValue({
        backups: [selected],
        selected,
        incomplete: false,
      });
      press(el);
      await vi.waitFor(() => expect(q(el, "setup-drive-backups")).not.toBeNull());
      await typeMasterKey(el, REVIEWED_BUCKET.masterKey);
      await el.updateComplete;
      press(el);
      if (prefix !== "venue") {
        await el.updateComplete;
        expect(q<HTMLInputElement>(el, "[data-test=prefix]")?.value).toBe(prefix);
        expect(q<HTMLElement & { error: string }>(el, "[data-test=secretAccessKey]")?.error).toBe(
          EMPTY_REQUIRED,
        );
        expect(previewBucketRestore).not.toHaveBeenCalled();
        return;
      }
      await vi.waitFor(() => expect(previewBucketRestore).toHaveBeenCalledOnce());
      await checkShown(el);
    },
  );

  it.each([true, false])("reviews the chosen folder (incomplete %s)", async (incomplete) => {
    const { el, api, previewBucketRestore } = await mount();
    const backups = ["restaurant/old", "restaurant/new"].map((prefix) => ({
      kind: "live" as const,
      prefix,
      nodeId: prefix,
      takenAt: LAST_WRITE,
    }));
    vi.spyOn(api, "findStorageBackups").mockResolvedValue({
      backups,
      incomplete,
      selected: undefined,
    });
    enterLocation(el);
    press(el);
    await vi.waitFor(() => expect(q(el, "setup-drive-backups")).not.toBeNull());
    const button = q<WtButton>(el, "[data-test=review]")!;
    expect(button.disabled).toBe(false);
    press(el);
    await el.updateComplete;
    expect(q<WtMasterKeyInput>(el, "wt-master-key-input")!.error).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el)).toBe("2 fields are not valid.");
    const list = q(el, "setup-drive-backups")!;
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(list));
    const group = list.shadowRoot!.querySelector("fieldset")!;
    expect(group.querySelector("[data-test=error]")).toBeNull();
    expect(group.hasAttribute("aria-describedby")).toBe(false);
    expect(group.getAttribute("aria-invalid")).toBe("true");
    const first = group.querySelector("input")!;
    expect(first.required).toBe(true);
    expect(first.getAttribute("aria-invalid")).toBe("true");
    expect(list.shadowRoot!.activeElement).toBe(first);
    await typeMasterKey(el, REVIEWED_BUCKET.masterKey);
    expect(await bottomOf(el)).toBe("1 field is not valid.");
    expect(button.disabled).toBe(true);
    list.shadowRoot!.querySelectorAll<HTMLInputElement>("input")[1]!.click();
    await el.updateComplete;
    expect(button.disabled).toBe(false);
    expect(group.getAttribute("aria-invalid")).toBe("false");
    expect(first.getAttribute("aria-invalid")).not.toBe("true");
    const notice = list.shadowRoot!.querySelector("[data-test=notice]");
    expect(text(notice)).toBe(incomplete ? "Newer backups may be missing from this list." : "");
    press(el);
    await checkShown(el);
    expect(previewBucketRestore.mock.calls[0]![0].bucket.prefix).toBe("restaurant/new");
  });

  it.each([
    [
      { code: "backup.stream_request_failed" },
      "This box didn't get a usable reply from the backup location. Check the location's details and keys, and that this box is connected to the internet, then try again.",
      [],
    ],
    [new TypeError("offline"), "Request unsuccessful, please try again.", []],
    [
      { code: "setup.request_invalid", params: { field: "bucket" } },
      "1 field is not valid.",
      ["This box didn't accept these backup location details. Check every field, then try again."],
    ],
  ])("says why the search for backups failed: %o", async (refusal, bottom, fields) => {
    const { el, api } = await mount();
    vi.spyOn(api, "findStorageBackups").mockRejectedValueOnce(refusal);
    enterLocation(el);
    press(el);
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(bottom));
    expect(fieldMessages(el)).toEqual(fields);
    expect(q(el, "setup-drive-backups")).toBeNull();
  });

  it("drops the exact folder message when the next search finds no backups", async () => {
    const { el, api } = await mount();
    vi.spyOn(api, "findStorageBackups")
      .mockRejectedValueOnce({ code: "restore.stream_folder_required" })
      .mockResolvedValueOnce({ backups: [], incomplete: false, selected: undefined });
    enterLocation(el);
    press(el);
    await vi.waitFor(() =>
      expect(fieldMessages(el)).toEqual([
        "This box couldn't tell which backup to use in this backup location. Enter the backup's exact folder.",
      ]),
    );
    press(el);
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(
        "No backups were found at this location. Check the details above, then press Find backups again.",
      ),
    );
    expect(fieldMessages(el)).toEqual([]);
  });

  it.each([
    [
      "restore.stream_pointer_missing",
      "No backup was found in this backup location. Check the location's details, then try again.",
    ],
  ])(
    "says above Review backup why the location has no copy to review (%s)",
    async (code, words) => {
      const { el, previewBucketRestore } = await mountFilled();
      previewBucketRestore.mockRejectedValueOnce({ code, params: {} });
      press(el);
      await vi.waitFor(async () => expect(await bottomOf(el)).toBe(words));
      expect(fieldMessages(el)).toEqual([]);
      expect(q<WtButton>(el, "[data-test=review]")!.disabled).toBe(false);
    },
  );

  it("shows the server's refusal above Review backup until the next press", async () => {
    const { el } = await mount({ errorMessage: "No copy was found here." });
    expect(await bottomOf(el)).toBe("No copy was found here.");
    expect(q<WtButton>(el, "[data-test=find]")!.disabled).toBe(false);
    press(el);
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("4 fields are not valid.");
  });

  it("switches language live, keeping the bucket already entered", async () => {
    const { el } = await mountFilled();
    q(el, "[data-test=back]")!.click();
    setLocale("es-ES");
    await el.updateComplete;
    expect(text(q(el, "h1"))).toBe("Restaurar desde mi ubicación de la copia de seguridad");
    expect(q<HTMLInputElement>(el, "[data-test=bucket]")!.value).toBe(
      REVIEWED_BUCKET.bucket.bucket,
    );
  });

  it("explains the bucket with a Spanish hint and marks it in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mount();
    expect(q(el, "[data-test=endpoint]")!.getAttribute("hint")).toBe(
      "Para proveedores distintos de Amazon S3",
    );
    const field = q(el, "[data-test=secretAccessKey]")!.shadowRoot!;
    const native = field.querySelector("input")!;
    expect(native.type).toBe("password");
    const reveal = field.querySelector<HTMLElement>("wt-button[aria-label]");
    expect(reveal?.getAttribute("aria-label")).toBe("Mostrar clave secreta");
    reveal!.click();
    await vi.waitFor(() => expect(native.type).toBe("text"));
    press(el);
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual(Array<string>(4).fill(EMPTY_REQUIRED));
    expect(q(el, "wt-master-key-input")).toBeNull();
    expect(await bottomOf(el)).toBe("4 campos no son válidos.");
  });
});

describe("the old-box question on the page before", () => {
  it.each([
    [LIVE, `A box of this venue was still running on ${localTime(LAST_WRITE, "absolute")}.`],
    [
      { code: "restore.stream_source_live", params: { lastChangeAt: "not a time" } },
      "A box of this venue was still running on not a time.",
    ],
    [UNCHECKED, null],
    [{ code: "restore.stream_source_live", params: {} }, null],
  ])("a Review refused with %o says only what the box found", async (error, sentence) => {
    const { el } = await mountAsked(error);
    expect(reasonOf(el)).toBe(sentence);
    expect(await bottomOf(el)).toBe("");
    expect(q(el, "wt-master-key-input")).toBeNull();
    expect(
      [...el.shadowRoot!.querySelectorAll("wt-choice-row")].map((row) =>
        row.getAttribute("data-test"),
      ),
    ).toEqual(["spare", "main"]);
  });

  it("shows a readable time without the exact one beside it", async () => {
    const { el } = await mountAsked();
    expect(reasonOf(el)).not.toContain(LAST_WRITE);
    const time = q<HTMLTimeElement>(el, "[data-test=old-box-reason] time")!;
    expect(getComputedStyle(time).whiteSpace).toBe("nowrap");
    expect(time.dateTime).toBe(LAST_WRITE);
    expect(time.textContent).toBe(localTime(LAST_WRITE, "absolute"));
  });

  it("focuses the choice and Back returns to Review without sending", async () => {
    await phoneScreen(600);
    const { el, previewBucketRestore } = await mountAsked();
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=successor-heading]"));
    expect(q(el, "[data-test=review]")).toBeNull();
    q(el, "[data-test=back]")!.click();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=review]")));
    expect(previewBucketRestore).toHaveBeenCalledOnce();
    expect(q<KeyField>(el, "wt-master-key-input")!.value).toBe(REVIEWED_BUCKET.masterKey);
  });

  it("an old-box answer given before Review is carried to Restore", async () => {
    const { el, sent, previewBucketRestore } = await mountAsked();
    previewBucketRestore
      .mockRejectedValueOnce(LIVE)
      .mockResolvedValueOnce({ ...RESTORABLE_PREVIEW, successorNodeId: null });
    await answer(el);
    const check = await checkShown(el);
    expect(inCheck(el, "[data-test=successor-heading]")).toBeNull();
    await confirmRestore(check);
    expect(previewBucketRestore.mock.calls.map(([, oldBoxGone]) => oldBoxGone)).toEqual([
      false,
      false,
      true,
    ]);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.request.oldBoxGone).toBe(true);
    expect(sent[0]!.request.recoveryContext?.successorGone).toBe(true);
    expect(sent[0]!.answered).toEqual({ liveSince: LAST_WRITE, liveUnknown: false });
  });

  it("explains a second write while Review checks Main", async () => {
    const { el, previewBucketRestore } = await mountAsked();
    previewBucketRestore.mockRejectedValueOnce({
      ...LIVE,
      params: { lastChangeAt: new Date(Date.parse(LAST_WRITE) + 1).toISOString() },
    });
    await answer(el);
    await expect
      .poll(() => bottomOf(el))
      .toBe(
        "The other box may still be running, because the time of its last activity has changed since this page last checked. Ensure that the other box is switched off before you restore this box as the main box.",
      );
  });

  it("the check page does not ask again what was answered before Review", async () => {
    const { el, previewBucketRestore } = await mountAsked();
    let finish!: (value: unknown) => void;
    previewBucketRestore.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await answer(el);
    await vi.waitFor(() => expect(previewBucketRestore).toHaveBeenCalledTimes(2));
    expect(q(el, "[data-test=main]")?.closest("[inert]")).toBeTruthy();
    expect(q<WtButton>(el, "[data-test=back]")?.disabled).toBe(true);
    finish(RESTORABLE_PREVIEW);
    await checkShown(el);
    expect(inCheck(el, "[data-test=main]")).toBeNull();
  });

  it.each(["region", "prefix", "master key"])(
    "changing the %s after answering drops the answer",
    async (changed) => {
      const { el, sent, previewBucketRestore } = await mountAsked();
      await answer(el);
      const check = await checkShown(el);
      check.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=review]")).not.toBeNull());
      if (changed === "master key")
        await typeMasterKey(el, encodeMasterKeyCode(new Uint8Array(16).fill(5)));
      else await enterBucket(el, { ...REVIEWED_BUCKET.bucket, [changed]: "another" });
      await el.updateComplete;
      expect(q(el, "[data-test=successor-heading]")).toBeNull();
      await confirmCheckPage(el);
      expect(previewBucketRestore.mock.calls.at(-1)![1]).toBe(false);
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]!.request.oldBoxGone).toBe(true);
      expect(sent[0]!.answered).toBeUndefined();
    },
  );

  it("asks again, unanswered, when the bucket is changed and then changed back", async () => {
    const { el, previewBucketRestore } = await mountAsked();
    await answer(el);
    const check = await checkShown(el);
    check.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=review]")).not.toBeNull());
    await fillBucket(el, "second");
    await el.updateComplete;
    await fillBucket(el);
    await el.updateComplete;
    previewBucketRestore.mockRejectedValueOnce(LIVE);
    press(el);
    await vi.waitFor(() => expect(q(el, "[data-test=main]")).not.toBeNull());
    expect(checkOf(el)).toBeNull();
    expect(previewBucketRestore.mock.calls.at(-1)![1]).toBe(false);
  });
});

describe("the backup location's check page", () => {
  it("the location's check page has the two ticks and no business tick", async () => {
    const { el } = await mountFilled({ mainFor: null });
    press(el);
    const check = await checkShown(el);
    expect(check.source).toBe("location");
    expect(
      [...check.shadowRoot!.querySelectorAll("p")].some((p) =>
        text(p).startsWith("This box gets the menu, staff, settings and sales"),
      ),
    ).toBe(true);
    expect(
      [...check.shadowRoot!.querySelectorAll("input[type=checkbox]")].map((b) => b.id),
    ).toEqual(["restore-before-newer", "restore-before-alone"]);
    expect(q(el, "[data-test=review]")).toBeNull();
    expect(text(check.shadowRoot)).toContain("Saved venue (89890001K)");
    expect(text(check.shadowRoot)).not.toContain(REVIEWED_BUCKET.bucket.secretAccessKey);
  });

  it("identifies a wrong key when the location refuses it during countdown", async () => {
    const { el, prepareRecovery } = await mountFilled();
    prepareRecovery.mockRejectedValueOnce({
      code: "promotion.break_glass_invalid",
      params: { masterKeyId: "1caa45f2d2fe567b", keyNumber: 2 },
    });
    await confirmCheckPage(el);
    await vi.waitFor(() =>
      expect(inCheck<WtMasterKeyInput>(el, "[data-test=other-key]")?.error).toBe(
        "Wrong master key.",
      ),
    );
  });

  it("a confirmed check sends the reviewed tax number and both answers", async () => {
    const { el, sent, checkRecoverySource, stageRecovery, prepareRecovery } = await mountFilled();
    await confirmCheckPage(el);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const { request } = sent[0]!;
    expect(request).toEqual({
      ...REVIEWED_BUCKET,
      oldBoxGone: true,
      venueConfirmed: RESTORABLE_PREVIEW.taxpayer.taxId,
      nodeRecoverySecret: REVIEWED_BUCKET.masterKey,
      recoveryOperation: expect.any(Object),
      recoveryContext: {
        selectedSourceId: RESTORABLE_PREVIEW.sourceId,
        oldBoxGone: true,
        soleRecovery: true,
      },
    });
    expect(sent[0]!.answered).toBeUndefined();
    // The box checks a location's old box itself, at Review and at the send.
    expect(checkRecoverySource).not.toHaveBeenCalled();
    expect(stageRecovery).not.toHaveBeenCalled();
    expect(prepareRecovery.mock.calls[0]![0]).toEqual({
      kind: "bucket",
      bucket: REVIEWED_BUCKET.bucket,
      masterKey: REVIEWED_BUCKET.masterKey,
    });
  });

  it.each(["newer", "alone"])("sends nothing while the %s tick is missing", async (id) => {
    const { el, sent, prepareRecovery } = await mountFilled({ mainFor: null });
    press(el);
    const check = await checkShown(el);
    for (const other of ["newer", "alone"])
      if (other !== id) inCheck(el, `#restore-before-${other}`)!.click();
    await check.updateComplete;
    inCheck(el, "[data-test=restore]")!.click();
    await check.updateComplete;
    expect(await bottomIn(check)).toBe("1 field is not valid.");
    expect(prepareRecovery).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("Back returns to the details and key, kept, with the cursor on Review backup", async () => {
    const { el, host } = await mountFilled();
    const left = vi.fn();
    host.addEventListener("setup-goto", left);
    press(el);
    await checkShown(el);
    inCheck(el, "[data-test=back]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=review]")).not.toBeNull());
    await el.updateComplete;
    expect(left).not.toHaveBeenCalled();
    expect(q(el, "setup-drive-backups")).not.toBeNull();
    expect(q<KeyField>(el, "wt-master-key-input")!.value).toBe(REVIEWED_BUCKET.masterKey);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=review]")));
    press(el);
    await checkShown(el);
  });

  it("a copy without a master key opens the cannot-restore page, whose button leaves the location page", async () => {
    const { el, host, previewBucketRestore } = await mountFilled();
    const another = vi.fn();
    host.addEventListener("choose-another-backup", another);
    previewBucketRestore.mockResolvedValueOnce({
      ...RESTORABLE_PREVIEW,
      nodeRecoveryKeyName: null,
    });
    press(el);
    await checkShown(el);
    expect(text(inCheck(el, "h1"))).toBe("This box cannot restore this backup");
    expect(inCheck(el, "[data-test=restore]")).toBeNull();
    inCheck(el, "[data-test=another]")!.click();
    expect(another).toHaveBeenCalledOnce();
  });

  it("opens the location with the master key from a pack without a bucket code", async () => {
    const { el, sent } = await mountFilled();
    const key = q<WtMasterKeyInput>(el, "wt-master-key-input")!;
    await key.updateComplete;
    const picker = key.shadowRoot!.querySelector<HTMLInputElement>("input[type=file]")!;
    const selected = new DataTransfer();
    selected.items.add(await recoveryPackPdf(null));
    picker.files = selected.files;
    picker.dispatchEvent(new Event("change"));
    const packKey = encodeMasterKeyCode(new Uint8Array(16).fill(1));
    const input = key.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    await vi.waitFor(() =>
      expect(input.value.replaceAll(" ", "")).toBe(packKey.replaceAll(" ", "")),
    );
    await el.updateComplete;
    await confirmCheckPage(el);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.request).toMatchObject({ masterKey: packKey, nodeRecoverySecret: packKey });
  });

  it("a copy that changed while the minute is chosen goes back to the details, saying so once", async () => {
    const { el, sent, prepareRecovery, previewBucketRestore } = await mountFilled();
    prepareRecovery.mockRejectedValueOnce({ code: "restore.copy_changed", params: {} });
    await confirmCheckPage(el);
    const words =
      "This backup changed after you reviewed it, so nothing was restored. Check this backup's details again before you restore it.";
    await vi.waitFor(() => expect(q(el, "[data-test=review]")).not.toBeNull());
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(words));
    expect(checkOf(el)).toBeNull();
    expect(previewBucketRestore).toHaveBeenCalledOnce();
    expect(sent).toEqual([]);
    expect(q(el, "setup-drive-backups")).not.toBeNull();
    press(el);
    const check = await checkShown(el);
    expect(await bottomIn(check)).toBe("");
  });
});

describe("when the location was last written", () => {
  it("Backup date is when the location was last written", async () => {
    const { el, previewBucketRestore } = await mountFilled({ mainFor: null });
    previewBucketRestore.mockResolvedValueOnce({
      ...RESTORABLE_PREVIEW,
      locationWrittenAt: LAST_WRITE,
    });
    press(el);
    await checkShown(el);
    expect(madeRow(el)).toBe(`${localTime(LAST_WRITE, "absolute")}${LOSS()}`);
    expect(text(checkOf(el)!.shadowRoot)).not.toContain(
      localTime(RESTORABLE_PREVIEW.createdAt, "absolute"),
    );
  });

  it("is the time the box gave on refusing Review, when the copy read after the answer says none", async () => {
    const { el } = await mountAsked();
    await answer(el);
    await checkShown(el);
    expect(madeRow(el)).toBe(`${localTime(LAST_WRITE, "absolute")}${LOSS()}`);
  });

  it("uses Unknown when Review cannot date the location", async () => {
    const { el } = await mountAsked(UNCHECKED);
    await answer(el);
    const check = await checkShown(el);
    await check.updateComplete;
    const details = [...check.shadowRoot!.querySelectorAll("dl.details dd")].map(text);
    expect(details.join(" ")).toContain("Unknown");
    expect(check.shadowRoot!.querySelector(".loss")?.textContent).toBe(
      "Recent sales and changes may be missing.",
    );
    expect(text(check.shadowRoot)).not.toContain(
      localTime(RESTORABLE_PREVIEW.createdAt, "absolute"),
    );
  });
});

describe("a refused send back on the location's page", () => {
  const REQUEST: KeptBucketRestoreRequest = {
    ...REVIEWED_BUCKET,
    oldBoxGone: false,
    venueConfirmed: "89890001K",
  };
  const REFUSAL =
    "This box didn't accept these backup location details. Check every field, then try again.";

  it("keeps the entries, and reviews nothing by itself for a refusal the check page cannot answer", async () => {
    const { el, previewBucketRestore } = await mount({
      request: REQUEST,
      errorMessage: "No copy was found here.",
    });
    expect(q(el, "setup-drive-backups")).not.toBeNull();
    await vi.waitFor(() =>
      expect(q<KeyField>(el, "wt-master-key-input")!.value).toBe(REQUEST.masterKey),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(previewBucketRestore).not.toHaveBeenCalled();
    expect(checkOf(el)).toBeNull();
    expect(await bottomOf(el)).toBe("No copy was found here.");
  });

  it("an answer given before Review stays given, with its time, through a refusal", async () => {
    const { el, sent, previewBucketRestore } = await mount({
      request: { ...REQUEST, oldBoxGone: true },
      answered: { liveSince: LAST_WRITE, liveUnknown: false },
      errorMessage:
        "This box couldn't generate the new invoice numbering, so nothing was restored. Try again.",
      invalidField: "recoveryOperation",
    });
    const check = await checkShown(el);
    expect(previewBucketRestore.mock.calls[0]![1]).toBe(false);
    expect(inCheck(el, "[data-test=main]")).toBeNull();
    expect(madeRow(el)).toContain(localTime(LAST_WRITE, "absolute"));
    expect(await bottomIn(check)).toBe(
      "This box couldn't generate the new invoice numbering, so nothing was restored. Try again.",
    );
    inCheck(el, "[data-test=restore]")!.click();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.request.oldBoxGone).toBe(true);
  });

  it("the check page does not ask again what Back and another Review had answered", async () => {
    const { el, previewBucketRestore } = await mount({ request: REQUEST, liveSince: LAST_WRITE });
    await checkShown(el);
    expect(inCheck(el, "[data-test=main]")).not.toBeNull();
    inCheck(el, "[data-test=back]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=review]")).not.toBeNull());
    previewBucketRestore.mockRejectedValueOnce(LIVE);
    press(el);
    await vi.waitFor(() => expect(q(el, "[data-test=main]")).not.toBeNull());
    expect(previewBucketRestore.mock.calls[1]![1]).toBe(false);
    await answer(el);
    await checkShown(el);
    expect(inCheck(el, "[data-test=main]")).toBeNull();
  });

  it("says once what the send and the Review after it were both refused for", async () => {
    const words =
      "The connection to the box was lost before this step finished. Check that the box is switched on and connected to the network, then try again.";
    const { el, previewBucketRestore } = await mount({ request: REQUEST, errorMessage: words });
    previewBucketRestore.mockRejectedValueOnce({ code: "restore.connection_interrupted" });
    void el.shadowRoot!.querySelector("setup-recovery-copy")!.review();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("setup-recovery-copy")!.reviewRefusal).toBe(words),
    );
    await el.updateComplete;
    expect(await bottomOf(el)).toBe(words);
  });

  it("shows a refusal under the field it names and focuses it, until the field is edited", async () => {
    const { el } = await mount({ request: REQUEST, errorMessage: REFUSAL, invalidField: "bucket" });
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=bucket]")));
    expect(fieldMessages(el)).toEqual([REFUSAL]);
    expect(controlOf(el, "bucket").getAttribute("aria-invalid")).toBe("true");
    expect(await bottomOf(el)).toBe("1 field is not valid.");
    expect(q<WtButton>(el, "[data-test=find]")!.disabled).toBe(false);
    enterLocation(el, { ...REVIEWED_BUCKET.bucket, bucket: "def" });
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([]);
    expect(await bottomOf(el)).toBe("");
    el.errorMessage = "Still the wrong bucket.";
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([]);
  });

  it("drops a field's refusal on the next press, which reviews again", async () => {
    const { el } = await mount({ request: REQUEST, errorMessage: REFUSAL, invalidField: "bucket" });
    await fillBucket(el);
    press(el);
    const check = await checkShown(el);
    expect(await bottomIn(check)).toBe("");
    inCheck(el, "[data-test=back]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=review]")).not.toBeNull());
    expect(fieldMessages(el)).toEqual([]);
    expect(await bottomOf(el)).toBe("");
  });

  it("keeps a pressed-away refusal away when the server then names a field for it", async () => {
    const refusal = "No copy was found here.";
    const { el } = await mount({ errorMessage: refusal });
    press(el);
    await el.updateComplete;
    const pressed = fieldMessages(el);
    expect(await bottomOf(el)).toBe("4 fields are not valid.");
    el.invalidField = "bucket";
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual(pressed);
    expect(fieldMessages(el)).not.toContain(refusal);
  });

  const NOT_ACCEPTED =
    "This box didn't accept your answer about the old box, so nothing was restored. Answer that question again.";
  it("shows a refused old-box answer above Review backup until the location changes", async () => {
    const { el } = await mount({
      request: REQUEST,
      errorMessage: NOT_ACCEPTED,
      invalidField: "oldBoxGone",
    });
    expect(await bottomOf(el)).toBe(NOT_ACCEPTED);
    await fillBucket(el, "def");
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
    expect(q(el, "[aria-invalid=true]")).toBeNull();
  });
});

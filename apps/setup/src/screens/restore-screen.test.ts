import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canFilm } from "@waitron/ui";
import { userEvent } from "vitest/browser";
import { localTime, setLocale } from "../i18n/t.js";
import { SetupApi, type DriveFileChoice } from "../api/client.js";
import type { SetupDriveBackups } from "../widgets/drive-backups.js";
import { encodeMasterKeyCode } from "@waitron/shared";
import {
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  chooseDriveFile,
  cleanupWidgets,
  reviewRefusalOf,
  CONFIRMATION_ORDER,
  confirmationOrder,
  driveChoice,
  mountWidget,
  mountWithLeave,
  REVIEWED_CREDENTIALS,
  REVIEWED_PREVIEW,
  enterRecoveryDetails,
  fakeDriveList,
  reviewBackup,
  stubRestoreDrives,
  timesShown,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import { MASTER_KEY_FIELD_WORDS } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import type { KeptRestoreRequest, RestoreRequestDetail } from "../events.js";
import type { SetupRecoveryCopy } from "./recovery-copy.js";
import type { SetupRecoveryAllocation } from "./recovery-allocation.js";
import { SetupRestoreScreen } from "./restore-screen.js";

beforeEach(() => {
  stubRestoreDrives();
});
afterEach(cleanupWidgets);
const q = <T extends HTMLElement>(el: SetupRestoreScreen, selector: string): T | null =>
  el.shadowRoot!.querySelector<T>(selector);

const BACKUP = driveChoice(DRIVE_BACKUP);
const OTHER = driveChoice(OLDER_DRIVE_BACKUP);

/** A whole master key, as the field prints it; the recovery details `reviewBackup` enters use it too. */
const KEY = REVIEWED_CREDENTIALS.nodeRecoverySecret;
const OTHER_KEY = encodeMasterKeyCode(new Uint8Array(16).fill(3));

/** The master key's own `<input>`, inside the shared field. */
const keyControl = (el: SetupRestoreScreen): HTMLInputElement =>
  q(el, "[data-test=master-key]")!
    .shadowRoot!.querySelector('wt-input[name="master-key"]')!
    .shadowRoot!.querySelector("input")!;

const filePicker = (el: SetupRestoreScreen) => q<SetupDriveBackups>(el, "[data-test=file]")!;
const chooseBackup = (el: SetupRestoreScreen, backup: DriveFileChoice) =>
  chooseDriveFile(el, backup);

/** The group the drive list marks invalid. */
const fileField = (el: SetupRestoreScreen): Element =>
  filePicker(el).shadowRoot!.querySelector("fieldset")!;

async function typeKey(el: SetupRestoreScreen, value: string): Promise<void> {
  await typeMasterKey(el, value);
  await el.updateComplete;
}

async function fill(
  el: SetupRestoreScreen,
  decisions: { file?: boolean; masterKey?: boolean; acknowledge?: boolean },
): Promise<void> {
  if (decisions.file) {
    chooseBackup(el, BACKUP);
  }
  if (decisions.masterKey) await typeKey(el, KEY);
  if (decisions.acknowledge) {
    const ack = q<HTMLInputElement>(el, "[data-test=acknowledge]")!;
    ack.checked = true;
    ack.dispatchEvent(new Event("change"));
  }
  await el.updateComplete;
}

/** The one message `wt-form-actions` shows above Restore; "" when there is none. */
async function bottomOf(el: SetupRestoreScreen): Promise<string> {
  const actions = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "wt-form-actions")!;
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}

/** What the box found, drawn under the old-box question's heading; null when it asks nothing. */
const reasonOf = (el: SetupRestoreScreen): string | null =>
  q(el, "[data-test=old-box-reason]")?.textContent?.replace(/\s+/g, " ").trim() ?? null;

/** The messages shown under the fields, in page order: the screen's own paragraphs, and each
 * shared field's `error`. */
function fieldMessages(el: SetupRestoreScreen): string[] {
  return [
    ...el.shadowRoot!.querySelectorAll<HTMLElement & { error?: string }>(
      ".error[id$='-error'], setup-drive-backups, wt-master-key-input, wt-input, wt-combobox",
    ),
  ]
    .map((node) => (node.matches(".error") ? node.textContent! : node.error!).trim())
    .filter((message) => message !== "");
}

const REVIEW_FIRST = "The backup review is incomplete.";

describe("SetupRestoreScreen", () => {
  it("opens guided Cloud recovery from backup file restore", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const navigation = vi.fn();
    host.addEventListener("setup-goto", navigation);
    q(el, "[data-test=cloud-restore]")!.click();
    expect(navigation.mock.calls[0]?.[0].detail).toEqual({ screen: "cloud-restore" });
  });

  it("draws the Cloud recovery control as a link", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    expect(q(el, "[data-test=cloud-restore]")!.getAttribute("variant")).toBe("link");
  });

  it("marks every required decision and emits nothing when blank", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    const actions = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "wt-form-actions")!;
    await actions.updateComplete;
    expect(actions.shadowRoot!.querySelector("[role=alert]")).not.toBeNull();
    expect(el.shadowRoot!.querySelectorAll("[required]")).toHaveLength(3);
  });

  it("reads the I confirm sentence once: no group title repeats it", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const ack = q<HTMLInputElement>(el, "[data-test=acknowledge]")!;
    const words = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
    const sentence = words(ack.closest("label")!.querySelector(".name")!).replace(/\*$/, "");
    expect(sentence).toMatch(/^I confirm/);
    const legends = [...el.shadowRoot!.querySelectorAll("legend")].map(words);
    expect(legends).not.toContain(sentence);
  });

  it("draws the I confirm tick as a required tick-list row with its reason under it", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const ack = q<HTMLInputElement>(el, "[data-test=acknowledge]")!;
    expect(ack.closest(".tick-list.tick-list-full-size")).not.toBeNull();
    const star = ack.closest("label")!.querySelector(".required")!;
    expect(star.textContent).toBe("*");
    expect(star.getAttribute("aria-hidden")).toBe("true");
    expect(ack.closest(".tick-list")!.querySelector("wt-help-tooltip")).toBeNull();
    expect(q(el, "#acknowledge-description")!.textContent).toBe(
      "A backup may be older than a box that is still running.",
    );
    expect(ack.getAttribute("aria-describedby")).toBe("acknowledge-description");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(ack.getAttribute("aria-invalid")).toBe("true");
    expect(ack.getAttribute("aria-describedby")).toBe("acknowledge-description acknowledge-error");
    expect(q(el, "#acknowledge-error")!.textContent).toBe(
      "Confirm that no other running box has newer data.",
    );
  });

  it.each([
    ["en-GB", "The backup review is incomplete."],
    ["es-ES", "La revisión de la copia de seguridad está incompleta."],
  ] as const)("sends nothing for incomplete review in %s", async (locale, line) => {
    setLocale(locale);
    try {
      const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      const listener = vi.fn();
      host.addEventListener("restore-requested", listener);
      await fill(el, { file: true, masterKey: true, acknowledge: true });
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      expect(listener).not.toHaveBeenCalled();
      expect(await bottomOf(el)).toBe(line);
    } finally {
      setLocale("en-GB");
    }
  });

  it("drops the Review backup line, and gives Restore back, when the file it was for is discarded", async () => {
    const { el, discard } = await mountWithLeave<SetupRestoreScreen>("setup-restore-screen", {});
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    const restore = q<HTMLElement & { disabled: boolean }>(el, "[data-test=restore]")!;
    expect(await bottomOf(el)).toBe(REVIEW_FIRST);
    expect(restore.disabled).toBe(true);
    await discard();
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(""));
    expect(restore.disabled).toBe(false);
  });

  it("drops the Review backup line once Review backup answers, and then sends", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe(REVIEW_FIRST);
    await reviewBackup(el);
    expect(await bottomOf(el)).toBe("");
    q(el, "[data-test=restore]")!.click();
    expect(listener).toHaveBeenCalledOnce();
  });

  it("drops the Review backup line when another file is chosen, and shows it again on Restore", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe(REVIEW_FIRST);
    chooseBackup(el, OTHER);
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(""));
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(await bottomOf(el)).toBe(REVIEW_FIRST);
  });

  it("sends nothing after Review backup until its recovery details are entered", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      api: new SetupApi("", async () => Response.json(REVIEWED_PREVIEW)),
    });
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    const copy = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "setup-recovery-copy")!;
    await copy.updateComplete;
    copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await vi.waitFor(() =>
      expect(copy.shadowRoot!.querySelector("setup-recovery-allocation")).not.toBeNull(),
    );
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(await bottomOf(el)).toBe("3 fields are not valid.");
  });

  it("a review refused for its environment shows the panel's general refusal and marks no field", async () => {
    const api = new SetupApi("", async () =>
      Response.json(
        {
          error: {
            code: "restore.environment_mismatch",
            params: { backup: "production", target: "preproduction" },
          },
        },
        { status: 409 },
      ),
    );
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    const copy = q<SetupRecoveryCopy>(el, "setup-recovery-copy")!;
    await copy.updateComplete;
    copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    const panelError = () => reviewRefusalOf(copy);
    await expect.poll(panelError).not.toBe("");
    expect(panelError()).toBe("Couldn't review this backup.");
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("");
    expect(fieldMessages(el)).toEqual([]);
  });

  it.each(["restore.stream_source_live", "restore.stream_source_unchecked"])(
    "a file's review refused with %s keeps the panel's general refusal, as this page asks no question at Review",
    async (code) => {
      const api = new SetupApi("", async () =>
        Response.json(
          { error: { code, params: { lastChangeAt: "2026-12-12T19:14:00.000Z" } } },
          { status: 409 },
        ),
      );
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
      await fill(el, { file: true, masterKey: true, acknowledge: true });
      const copy = q<SetupRecoveryCopy>(el, "setup-recovery-copy")!;
      await copy.updateComplete;
      copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
      const panelError = () => reviewRefusalOf(copy);
      await expect.poll(panelError).not.toBe("");
      expect(panelError()).toBe("Couldn't review this backup.");
      expect(q(el, "[data-test=old-box-heading]")).toBeNull();
    },
  );

  it("asks separately about the replacement and forgets the answer on another review", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    const preview = {
      ...REVIEWED_PREVIEW,
      successorNodeId: "b1111111-0000-4000-8000-000000000002",
    };
    await reviewBackup(el, preview);
    const sent: RestoreRequestDetail[] = [];
    host.addEventListener("restore-requested", (event) => {
      sent.push((event as CustomEvent<{ request: RestoreRequestDetail }>).detail.request);
    });
    const tick = () => q<HTMLInputElement>(el, "[data-test=successor-gone]")!;
    expect(q(el, "#successor-reason")?.textContent).toContain("loses all later work");
    expect(tick().labels![0]!.textContent).toContain("B111 1111");
    expect(tick().required).toBe(true);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(sent).toHaveLength(0);
    expect(tick().getAttribute("aria-invalid")).toBe("true");
    tick().click();
    await el.updateComplete;
    q(el, "[data-test=restore]")!.click();
    expect(sent[0]?.recoveryContext).toMatchObject({ successorGone: true });
    const unnamed = { ...preview, successorNodeId: null };
    await reviewBackup(el, unnamed);
    expect(tick().checked).toBe(false);
    expect(tick().labels![0]!.textContent).toContain(
      "The replacement box is switched off for good.",
    );
  });

  it("has no environment field and sends none", async () => {
    const previews: Record<string, unknown>[] = [];
    const api = new SetupApi("", async (_input, init) => {
      previews.push(JSON.parse(String(init!.body)) as Record<string, unknown>);
      return Response.json(REVIEWED_PREVIEW);
    });
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
    expect(q(el, "[name=environment]")).toBeNull();
    expect(q(el, "[data-test=environment]")).toBeNull();
    chooseBackup(el, BACKUP);
    await typeKey(el, KEY);
    const copy = q<SetupRecoveryCopy>(el, "setup-recovery-copy")!;
    await copy.updateComplete;
    copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await vi.waitFor(() => expect(previews).toHaveLength(1));
    expect(previews[0]).toEqual({ file: BACKUP, masterKey: KEY });
    const ack = q<HTMLInputElement>(el, "[data-test=acknowledge]")!;
    ack.checked = true;
    ack.dispatchEvent(new Event("change"));
    await el.updateComplete;

    const outcome = new Promise<RestoreRequestDetail>((resolve) =>
      host.addEventListener("restore-requested", (event: Event) => {
        resolve((event as CustomEvent<{ request: RestoreRequestDetail }>).detail.request);
      }),
    );
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    await expect(outcome).resolves.toEqual({
      ...REVIEWED_CREDENTIALS,
      file: BACKUP,
      masterKey: KEY,
      selectedSourceId: REVIEWED_PREVIEW.sourceId,
      oldBoxGone: false,
    });
  });

  it("Restore names the copy Review backup answered for, so the box refuses a file changed since", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    await reviewBackup(el, { ...REVIEWED_PREVIEW, sourceId: "copy-on-the-stick" });
    q(el, "[data-test=restore]")!.click();
    expect(
      listener.mock.calls.map(
        ([event]) =>
          (event as CustomEvent<{ request: RestoreRequestDetail }>).detail.request.selectedSourceId,
      ),
    ).toEqual(["copy-on-the-stick"]);
  });

  it("lists the box's drives when it opens, and again on Look again", async () => {
    const list = stubRestoreDrives(DRIVE_BACKUP);
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    const picker = filePicker(el);
    expect(picker.required).toBe(true);
    expect(picker.querySelector("wt-help-tooltip[slot=help]")!.getAttribute("aria-label")).toBe(
      "Help with backup file",
    );
    await vi.waitFor(() =>
      expect(picker.shadowRoot!.querySelector("[data-test=looking]")).toBeNull(),
    );
    picker.shadowRoot!.querySelector<HTMLElement>("[data-test=look-again]")!.click();
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it("hands the list the same read on every redraw, so typing elsewhere does not redraw it", async () => {
    stubRestoreDrives(DRIVE_BACKUP);
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const read = filePicker(el).list;
    await fill(el, { masterKey: true });
    await el.updateComplete;
    expect(filePicker(el).list).toBe(read);
  });

  it("a file Look again finds gone is asked for only once Restore is pressed", async () => {
    const list = stubRestoreDrives(DRIVE_BACKUP);
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const picker = filePicker(el);
    await vi.waitFor(() => expect(picker.file).toEqual(BACKUP));
    list.mockImplementation(fakeDriveList(OLDER_DRIVE_BACKUP));
    picker.shadowRoot!.querySelector<HTMLElement>("[data-test=look-again]")!.click();
    await vi.waitFor(() => expect(picker.file).toBeUndefined());
    await el.updateComplete;
    await picker.updateComplete;
    const shown = () =>
      picker.shadowRoot!.querySelector("[data-test=error]")?.textContent?.trim() ?? "";
    expect(shown()).toBe("");
    await fill(el, { masterKey: true, acknowledge: true });
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    await picker.updateComplete;
    expect(shown()).toBe("Choose a backup file.");
  });

  it("a Look again that finds the file gone while Review backup is answered drops that review", async () => {
    const list = stubRestoreDrives(DRIVE_BACKUP);
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const picker = filePicker(el);
    await vi.waitFor(() => expect(picker.file).toEqual(BACKUP));
    await fill(el, { masterKey: true, acknowledge: true });
    const copy = q<SetupRecoveryCopy>(el, "setup-recovery-copy")!;
    let answerReview!: () => void;
    const previewRestore = vi
      .spyOn(copy.api, "previewRestore")
      .mockImplementation(
        () =>
          new Promise(
            (resolve) => (answerReview = () => resolve(structuredClone(REVIEWED_PREVIEW))),
          ),
      );
    await copy.updateComplete;
    copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await vi.waitFor(() => expect(previewRestore).toHaveBeenCalledTimes(1));
    list.mockImplementation(fakeDriveList(OLDER_DRIVE_BACKUP));
    picker.shadowRoot!.querySelector<HTMLElement>("[data-test=look-again]")!.click();
    await vi.waitFor(() => expect(picker.file).toBeUndefined());
    answerReview();
    await new Promise((resolve) => setTimeout(resolve));
    await copy.updateComplete;
    expect(copy.shadowRoot!.querySelector("[data-test=selected-copy]")).toBeNull();
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    await picker.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(picker.error).toBe("Choose a backup file.");
  });

  it("Restore sends the chosen drive file", async () => {
    stubRestoreDrives(DRIVE_BACKUP, OLDER_DRIVE_BACKUP);
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const picker = filePicker(el);
    await vi.waitFor(() =>
      expect(picker.shadowRoot!.querySelectorAll("input[type=radio]")).toHaveLength(2),
    );
    await el.updateComplete;
    expect(filePicker(el).file).toEqual(BACKUP);
    picker.shadowRoot!.querySelectorAll<HTMLInputElement>("input[type=radio]")[1]!.click();
    await el.updateComplete;
    await fill(el, { masterKey: true, acknowledge: true });
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect(
      listener.mock.calls.map(([event]) => (event as CustomEvent).detail.request.file),
    ).toEqual([OTHER]);
  });

  it("never chooses the newest file over a kept request's", async () => {
    stubRestoreDrives(DRIVE_BACKUP, OLDER_DRIVE_BACKUP);
    const request: KeptRestoreRequest = {
      file: OTHER,
      masterKey: KEY,
      selectedSourceId: REVIEWED_PREVIEW.sourceId,
      oldBoxGone: false,
    };
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { request });
    const picker = filePicker(el);
    await vi.waitFor(() =>
      expect(picker.shadowRoot!.querySelectorAll("input[type=radio]")).toHaveLength(2),
    );
    await el.updateComplete;
    expect(picker.file).toEqual(OTHER);
    const radios = picker.shadowRoot!.querySelectorAll<HTMLInputElement>("input[type=radio]");
    expect([...radios].map((radio) => radio.checked)).toEqual([false, true]);
  });

  it("a kept request's file the first list does not show is cleared, so Review backup sends nothing", async () => {
    stubRestoreDrives(DRIVE_BACKUP);
    const request: KeptRestoreRequest = {
      file: OTHER,
      masterKey: KEY,
      selectedSourceId: REVIEWED_PREVIEW.sourceId,
      oldBoxGone: false,
    };
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      request,
      invalidField: "file",
      errorMessage: "The backup file could not be read.",
      refusal: {},
    });
    const picker = filePicker(el);
    await vi.waitFor(() =>
      expect(picker.shadowRoot!.querySelectorAll("input[type=radio]")).toHaveLength(1),
    );
    await el.updateComplete;
    expect(picker.file).toBeUndefined();
    const radios = picker.shadowRoot!.querySelectorAll<HTMLInputElement>("input[type=radio]");
    expect([...radios].map((radio) => radio.checked)).toEqual([false]);
    expect(picker.error).toBe("The backup file could not be read.");
    const copy = q<SetupRecoveryCopy>(el, "setup-recovery-copy")!;
    const previewRestore = vi.spyOn(copy.api, "previewRestore");
    await copy.updateComplete;
    const review = copy.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-test=preview]",
    )!;
    expect(review.disabled).toBe(true);
    await copy.review();
    expect(previewRestore).not.toHaveBeenCalled();
  });

  it.each([
    ["after it is drawn", true],
    ["before it is drawn", false],
  ])("picking the reviewed file again keeps its review, and Restore %s sends", async (_, drawn) => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    await reviewBackup(el);
    chooseBackup(el, driveChoice(BACKUP));
    if (drawn) await el.updateComplete;
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    expect(listener).toHaveBeenCalledOnce();
    expect(await bottomOf(el)).toBe("");
  });

  it("a late automatic choice never replaces the file a kept request names", async () => {
    stubRestoreDrives(DRIVE_BACKUP, OLDER_DRIVE_BACKUP);
    const request: KeptRestoreRequest = {
      file: OTHER,
      masterKey: KEY,
      selectedSourceId: REVIEWED_PREVIEW.sourceId,
      oldBoxGone: false,
    };
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { request });
    filePicker(el).dispatchEvent(
      new CustomEvent("drive-file-change", {
        detail: { file: BACKUP, automatic: true },
      }),
    );
    await el.updateComplete;
    expect(filePicker(el).file).toEqual(OTHER);
  });

  it("the same file named again as a new object keeps the kept request's old-server answer", async () => {
    stubRestoreDrives(DRIVE_BACKUP);
    const request: KeptRestoreRequest = {
      file: BACKUP,
      masterKey: KEY,
      selectedSourceId: REVIEWED_PREVIEW.sourceId,
      oldBoxGone: true,
    };
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      request,
      liveSince: "2026-09-23T11:58:00.000Z",
    });
    chooseBackup(el, driveChoice(BACKUP));
    await el.updateComplete;
    expect(q(el, "[data-test=old-box-heading]")).not.toBeNull();
    expect(q<HTMLInputElement>(el, "[data-test=old-box-gone]")!.checked).toBe(true);
  });

  it.each([
    ["the backup file", { masterKey: true, acknowledge: true }, "Choose a backup file."],
    ["the master key", { file: true, acknowledge: true }, "Enter the master key."],
    [
      "the confirmation",
      { file: true, masterKey: true },
      "Confirm that no other running box has newer data.",
    ],
  ])("lists only %s when it is the one decision missing", async (_, decisions, message) => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    await fill(el, decisions);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(fieldMessages(el)).toEqual([message]);
    expect(await bottomOf(el)).toBe("1 field is not valid.");
  });

  it("asks the old-server question when the old server wrote recently, and sends the answer", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveSince: "2026-09-23T11:58:00.000Z",
    });
    const sentence = `The old box wrote to its backup location at ${localTime("2026-09-23T11:58:00.000Z", "absolute")}.`;
    expect(reasonOf(el)).toBe(sentence);
    expect(await bottomOf(el)).toBe("");
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(fieldMessages(el)).toEqual(["Confirm that the old box is switched off for good."]);
    expect(await bottomOf(el)).toBe("1 field is not valid.");
    expect(reasonOf(el)).toBe(sentence);
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(
      "Confirm that the old box is switched off for good.",
    );
    const box = q<HTMLInputElement>(el, "[data-test=old-box-gone]")!;
    box.checked = true;
    box.dispatchEvent(new Event("change"));
    await el.updateComplete;
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect(listener).toHaveBeenCalledOnce();
    expect(
      (listener.mock.calls[0]![0] as CustomEvent<{ request: RestoreRequestDetail }>).detail.request
        .oldBoxGone,
    ).toBe(true);
  });

  it("sends nothing when everything but the I confirm tick is answered", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveSince: "2026-09-23T11:58:00.000Z",
    });
    await fill(el, { file: true, masterKey: true });
    q(el, "[data-test=old-box-gone]")!.click();
    await el.updateComplete;
    await reviewBackup(el);
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(q<HTMLInputElement>(el, "[data-test=old-box-gone]")!.checked).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    expect(fieldMessages(el)).toEqual(["Confirm that no other running box has newer data."]);
  });

  it("sends nothing once the I confirm tick is ticked and then unticked", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveSince: "2026-09-23T11:58:00.000Z",
    });
    await fill(el, { file: true, masterKey: true });
    q(el, "[data-test=old-box-gone]")!.click();
    const ack = q<HTMLInputElement>(el, "[data-test=acknowledge]")!;
    ack.click();
    await el.updateComplete;
    expect(ack.checked).toBe(true);
    ack.click();
    await el.updateComplete;
    await reviewBackup(el);
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(q<HTMLInputElement>(el, "[data-test=acknowledge]")!.checked).toBe(false);
    expect(fieldMessages(el)).toEqual(["Confirm that no other running box has newer data."]);
  });

  it("asks the same question when whether the old server is writing could not be checked", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveUnknown: true,
    });
    expect(reasonOf(el)).toBe(
      "The box could not check whether the old box still writes to its backup location.",
    );
    expect(await bottomOf(el)).toBe("");
    expect(q(el, "[data-test=old-box-gone]")).not.toBeNull();
  });

  it("keeps what the box found under the heading once the old-box tick is ticked", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveUnknown: true,
    });
    q(el, "[data-test=old-box-gone]")!.click();
    await el.updateComplete;
    expect(q<HTMLInputElement>(el, "[data-test=old-box-gone]")!.checked).toBe(true);
    expect(reasonOf(el)).toBe(
      "The box could not check whether the old box still writes to its backup location.",
    );
  });

  it("moves focus to the old-box question when it appears", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    expect(q(el, "[data-test=old-box-heading]")).toBeNull();
    el.liveUnknown = true;
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=old-box-heading]"));
  });

  it("draws the old-box heading at the large size with room above it and before the buttons", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveUnknown: true,
    });
    host.style.setProperty("--wt-font-size-lg", "19px");
    host.style.setProperty("--wt-space-5", "23px");
    host.style.setProperty("--wt-space-2", "7px");
    const heading = getComputedStyle(q(el, "[data-test=old-box-heading]")!);
    expect(heading.fontSize).toBe("19px");
    expect(heading.marginTop).toBe("23px");
    expect(heading.marginBottom).toBe("7px");
    expect(getComputedStyle(q(el, ".old-box-question")!).marginBottom).toBe("23px");
  });

  it("groups Review backup, then Before you restore and its tick, then the old-box question last", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveUnknown: true,
    });
    expect(confirmationOrder(el.shadowRoot!)).toEqual(CONFIRMATION_ORDER);
    const before = q(el, "[data-test=before-restore]")!;
    expect(before.localName).toBe("h2");
    expect(before.textContent!.trim()).toBe("Before you restore");
  });

  it("makes Restore the only filled button among the page's own buttons and Review backup", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    const copy = q(el, "setup-recovery-copy")!;
    const filled = [
      ...el.shadowRoot!.querySelectorAll("wt-button"),
      ...copy.shadowRoot!.querySelectorAll("wt-button"),
    ].filter((button) => button.getAttribute("variant") === "primary");
    expect(filled.map((button) => button.getAttribute("data-test"))).toEqual(["restore"]);
  });

  it("draws Before you restore like the old-box heading, with room from Review above it", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveUnknown: true,
    });
    host.style.setProperty("--wt-font-size-lg", "19px");
    host.style.setProperty("--wt-space-6", "31px");
    host.style.setProperty("--wt-space-2", "7px");
    const before = getComputedStyle(q(el, "[data-test=before-restore]")!);
    const oldBox = getComputedStyle(q(el, "[data-test=old-box-heading]")!);
    expect(before.fontSize).toBe("19px");
    expect(before.fontWeight).toBe(oldBox.fontWeight);
    expect(before.marginTop).toBe("31px");
    expect(before.marginBottom).toBe("7px");
  });

  it("draws the old box's reason as the bold red line with the warning triangle between its heading and tick", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveUnknown: true,
    });
    host.style.setProperty("--wt-space-2", "7px");
    const line = q(el, "[data-test=old-box-reason]")!;
    const reason = getComputedStyle(line);
    const danger = document.createElement("span");
    danger.style.color = "var(--wt-color-danger)";
    danger.style.fontWeight = "var(--wt-font-weight-bold)";
    el.shadowRoot!.append(danger);
    const intro = getComputedStyle(q(el, "h1 ~ p:not(:has(wt-button))")!);
    const svg = line.querySelector<SVGElement>("svg[data-danger-icon]")!;
    expect(line.firstElementChild!.contains(svg)).toBe(true);
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    const icon = svg.getBoundingClientRect();
    expect([icon.width, icon.height]).toEqual([20, 20]);
    const words = line.lastElementChild as HTMLElement;
    expect(words.getBoundingClientRect().left - icon.right).toBe(7);
    const look = getComputedStyle(words);
    expect(look.color).toBe(getComputedStyle(danger).color);
    expect(look.color).not.toBe(intro.color);
    expect(look.fontWeight).toBe(getComputedStyle(danger).fontWeight);
    expect(look.fontWeight).not.toBe(intro.fontWeight);
    expect(look.fontSize).toBe("16px");
    expect(look.lineHeight).toBe(`${16 * 1.35}px`);
    expect(reason.marginTop).toBe("0px");
    expect(reason.marginBottom).toBe("7px");
  });

  it("shows no ring on the old-box heading when a keyboard press brought the question", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    q(el, "[data-test=restore]")!.focus();
    await userEvent.keyboard("{Shift}");
    el.liveUnknown = true;
    await el.updateComplete;
    const heading = q(el, "[data-test=old-box-heading]")!;
    expect(el.shadowRoot!.activeElement).toBe(heading);
    expect(heading.matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(heading).outlineStyle).toBe("none");
  });

  it("when the question appears the red line is empty, the reason sits under the heading and the tick shows no error", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    await fill(el, { file: true, masterKey: true });
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("1 field is not valid.");
    await fill(el, { acknowledge: true });
    const liveSince = new Date(2026, 11, 12, 20, 14).toISOString();
    el.liveSince = liveSince;
    await el.updateComplete;
    const sentence = `The old box wrote to its backup location at ${localTime(liveSince, "absolute")}.`;
    expect(await bottomOf(el)).toBe("");
    expect(reasonOf(el)).toBe(sentence);
    expect(q<HTMLTimeElement>(el, "[data-test=old-box-reason] time")!.dateTime).toBe(liveSince);
    expect(fieldMessages(el)).toEqual([]);
    expect(q(el, "#old-box-gone-error")).toBeNull();
    expect(q(el, "[data-test=old-box-gone]")!.hasAttribute("aria-invalid")).toBe(false);
    const restore = q<HTMLElement & { disabled: boolean }>(el, "[data-test=restore]")!;
    expect(restore.disabled).toBe(false);
    restore.click();
    await el.updateComplete;
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(
      "Confirm that the old box is switched off for good.",
    );
    expect(await bottomOf(el)).toBe("1 field is not valid.");
    expect(reasonOf(el)).toBe(sentence);
  });

  it("a press with the tick unticked shows the tick's error and '1 field is not valid.'", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveUnknown: true,
    });
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    await reviewBackup(el);
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(listener).not.toHaveBeenCalled();
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(
      "Confirm that the old box is switched off for good.",
    );
    expect(await bottomOf(el)).toBe("1 field is not valid.");
  });

  it("a server refusal after the question appeared takes the red line", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveUnknown: true,
    });
    el.errorMessage = "The connection was interrupted.";
    el.refusal = {};
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("The connection was interrupted.");
  });

  it("sends no old-server answer when it was not asked", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    expect(q(el, "[data-test=old-box-heading]")).toBeNull();
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect(
      (listener.mock.calls[0]![0] as CustomEvent<{ request: RestoreRequestDetail }>).detail.request
        .oldBoxGone,
    ).toBe(false);
  });

  // The old-server question is answered by sending the same backup again; the shell hands the last
  // request back so the file does not have to be chosen and the key typed a second time.
  it("comes back from a refusal with the backup, the key and the answers kept", async () => {
    stubRestoreDrives(DRIVE_BACKUP);
    const request: KeptRestoreRequest = {
      file: BACKUP,
      masterKey: KEY,
      selectedSourceId: REVIEWED_PREVIEW.sourceId,
      oldBoxGone: false,
    };
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      request,
      liveUnknown: true,
    });
    expect(filePicker(el).file).toEqual(BACKUP);
    expect(keyControl(el).value).toBe(KEY);
    expect(q<HTMLInputElement>(el, "[data-test=acknowledge]")!.checked).toBe(true);
    const box = q<HTMLInputElement>(el, "[data-test=old-box-gone]")!;
    box.checked = true;
    box.dispatchEvent(new Event("change"));
    await el.updateComplete;
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect(listener.mock.calls.map(([event]) => (event as CustomEvent).detail.request)).toEqual([
      { ...request, ...REVIEWED_CREDENTIALS, oldBoxGone: true },
    ]);
  });

  // The old-server check was made on the backup that was sent; another file is another copy.
  it("drops the old-server answer when a different backup file is chosen", async () => {
    stubRestoreDrives(DRIVE_BACKUP, OLDER_DRIVE_BACKUP);
    const request: KeptRestoreRequest = {
      file: BACKUP,
      masterKey: KEY,
      selectedSourceId: REVIEWED_PREVIEW.sourceId,
      oldBoxGone: true,
    };
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      request,
      liveSince: "2026-09-23T11:58:00.000Z",
    });
    expect(q<HTMLInputElement>(el, "[data-test=old-box-gone]")!.checked).toBe(true);
    chooseBackup(el, OTHER);
    await el.updateComplete;
    expect(q(el, "[data-test=old-box-heading]")).toBeNull();
    const listener = vi.fn();
    host.addEventListener("restore-requested", listener);
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect(listener.mock.calls.map(([event]) => (event as CustomEvent).detail.request)).toEqual([
      { ...request, ...REVIEWED_CREDENTIALS, file: OTHER, oldBoxGone: false },
    ]);
  });

  describe("messages above Restore (design-system.md, Forms)", () => {
    it("says nothing and leaves Restore working before the first press", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      expect(await bottomOf(el)).toBe("");
      expect(fieldMessages(el)).toEqual([]);
      expect(q(el, "wt-form-error-summary")).toBeNull();
      expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(false);
    });

    it("marks each missing decision, says one sentence above Restore, focuses the first, and holds Restore", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      expect(fieldMessages(el)).toHaveLength(3);
      expect(await bottomOf(el)).toBe("3 fields are not valid.");
      expect(q(el, "wt-form-error-summary")).toBeNull();
      expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(true);
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=file]")));
    });

    it("clears each message as its decision is made, and gives Restore back when the last is", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      await fill(el, { file: true, masterKey: true });
      expect(fieldMessages(el)).toEqual(["Confirm that no other running box has newer data."]);
      expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(true);
      await fill(el, { acknowledge: true });
      expect(fieldMessages(el)).toEqual([]);
      expect(await bottomOf(el)).toBe("");
      expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(false);
    });

    it("marks a decision again when it is undone after the press", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      await fill(el, { file: true, acknowledge: true });
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      await fill(el, { masterKey: true });
      expect(fieldMessages(el)).toEqual([]);
      await typeKey(el, "");
      expect(fieldMessages(el)).toEqual(["Enter the master key."]);
      expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(true);
    });

    it("shows the server's refusal above Restore, leaves Restore working, and drops it on the next press", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        errorMessage: "The backup could not be staged. Check the connection and try again.",
      });
      expect(await bottomOf(el)).toBe(
        "The backup could not be staged. Check the connection and try again.",
      );
      expect(q(el, "[data-test=server-error]")).toBeNull();
      expect(q(el, "[data-test=restore]")!.hasAttribute("disabled")).toBe(false);
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      expect(await bottomOf(el)).toBe("3 fields are not valid.");
    });

    it("keeps a field's refusal away once the owner edits the field, through a new message about it", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        errorMessage: "Check the master key.",
        invalidField: "masterKey",
      });
      expect(fieldMessages(el)).toEqual(["Check the master key."]);
      await typeKey(el, OTHER_KEY);
      expect(fieldMessages(el)).toEqual([]);
      el.errorMessage = "Still the wrong master key.";
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual([]);
    });

    it("keeps a pressed-away refusal away when the server then names a field for it", async () => {
      const refusal = "The backup could not be staged. Check the connection and try again.";
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        errorMessage: refusal,
      });
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      const pressed = fieldMessages(el);
      expect(await bottomOf(el)).toBe("3 fields are not valid.");
      el.invalidField = "masterKey";
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual(pressed);
      expect(fieldMessages(el)).not.toContain(refusal);
    });

    it("marks a missing backup file only after Restore is pressed, and not once one is chosen", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      const picker = filePicker(el);
      await picker.updateComplete;
      expect(fileField(el).getAttribute("aria-invalid")).toBe("false");
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      await picker.updateComplete;
      expect(fileField(el).getAttribute("aria-invalid")).toBe("true");
      await fill(el, { file: true });
      await picker.updateComplete;
      expect(fileField(el).getAttribute("aria-invalid")).toBe("false");
    });
  });

  describe("a refusal about one field", () => {
    const REQUEST: KeptRestoreRequest = {
      file: BACKUP,
      masterKey: KEY,
      selectedSourceId: REVIEWED_PREVIEW.sourceId,
      oldBoxGone: false,
    };
    const REFUSAL = {
      file: "Check the backup file.",
      masterKey: "Check the master key.",
    } as const;
    beforeEach(() => {
      stubRestoreDrives(DRIVE_BACKUP);
    });

    it("shows it under that field and focuses it, leaving Restore working", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        request: REQUEST,
        errorMessage: REFUSAL.masterKey,
        invalidField: "masterKey",
      });
      await new Promise((resolve) => setTimeout(resolve));
      const key = q<HTMLInputElement>(el, "[data-test=master-key]")!;
      expect(fieldMessages(el)).toEqual([REFUSAL.masterKey]);
      expect(keyControl(el).getAttribute("aria-invalid")).toBe("true");
      expect(el.shadowRoot!.activeElement).toBe(key);
      expect(await bottomOf(el)).toBe("1 field is not valid.");
      expect(q<HTMLElement & { disabled: boolean }>(el, "[data-test=restore]")!.disabled).toBe(
        false,
      );

      await typeKey(el, OTHER_KEY);
      await (key as unknown as { updateComplete: Promise<unknown> }).updateComplete;
      expect(fieldMessages(el)).toEqual([]);
      expect(keyControl(el).getAttribute("aria-invalid")).toBe("false");
      expect(await bottomOf(el)).toBe("");
    });

    it.each([["file", (el: SetupRestoreScreen) => fileField(el)]] as const)(
      "marks the %s field it names",
      async (field, control) => {
        const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
          request: REQUEST,
          errorMessage: REFUSAL[field],
          invalidField: field,
        });
        expect(control(el).getAttribute("aria-invalid")).toBe("true");
        expect(fieldMessages(el)).toEqual([REFUSAL[field]]);
      },
    );

    it("outlines the backup file list it names in the danger colour", async () => {
      const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        request: REQUEST,
        errorMessage: REFUSAL.file,
        invalidField: "file",
      });
      host.style.setProperty("--wt-color-danger", "rgb(4, 5, 6)");
      await vi.waitFor(() => expect(fileField(el).querySelector("ul")).not.toBeNull());
      expect(getComputedStyle(fileField(el).querySelector("ul")!).borderColor).toBe("rgb(4, 5, 6)");
    });

    it("drops it when the named field changes", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        request: REQUEST,
        errorMessage: REFUSAL.masterKey,
        invalidField: "masterKey",
      });
      await typeKey(el, OTHER_KEY);
      expect(fieldMessages(el)).toEqual([]);
      expect(await bottomOf(el)).toBe("");
    });

    it("drops it on the next press and sends the request again", async () => {
      const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        request: REQUEST,
        errorMessage: REFUSAL.file,
        invalidField: "file",
      });
      const listener = vi.fn();
      host.addEventListener("restore-requested", listener);
      await reviewBackup(el);
      q(el, "[data-test=restore]")!.click();
      await el.updateComplete;
      expect(listener).toHaveBeenCalledOnce();
      expect(fieldMessages(el)).toEqual([]);
      expect(await bottomOf(el)).toBe("");
    });
  });

  it("steps back to the role screen", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const goto = vi.fn();
    host.addEventListener("setup-goto", goto);
    q(el, "[data-test=back]")!.click();
    expect(goto.mock.calls.map(([event]) => (event as CustomEvent).detail.screen)).toEqual([
      "role",
    ]);
  });
});

describe("SetupRestoreScreen in Spanish", () => {
  afterEach(() => setLocale("en-GB"));

  it("asks for the backup, the key and the confirmation in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    expect(q(el, "h1")!.textContent).toBe("Restaurar desde una copia de seguridad");
    const picker = filePicker(el);
    await picker.updateComplete;
    expect(picker.shadowRoot!.textContent).toContain("Archivo de copia de seguridad");
    expect(q(el, "[data-test=restore]")!.textContent).toBe("Restaurar la copia");
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([
      "Elige un archivo de copia de seguridad.",
      "Escribe la clave maestra.",
      "Confirma que ningún otro servidor en funcionamiento tiene datos más recientes.",
    ]);
    expect(await bottomOf(el)).toBe("3 campos no son válidos.");
  });

  it("asks the old-server question in Spanish, with the time in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      liveSince: new Date(2026, 8, 23, 11, 58).toISOString(),
    });
    expect(reasonOf(el)).toBe(
      "El servidor anterior escribió en su ubicación de la copia de seguridad el 23 sep 2026 11:58.",
    );
    expect(await bottomOf(el)).toBe("");
    expect(q(el, "[data-test=old-box-heading]")!.textContent!.trim()).toBe(
      "Puede que el servidor anterior siga funcionando",
    );
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    q(el, "[data-test=restore]")!.click();
    await el.updateComplete;
    expect(q(el, "#old-box-gone-error")!.textContent).toBe(
      "Confirma que el servidor anterior está apagado para siempre.",
    );
  });

  it("switches language live, keeping the master key already typed", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    await fill(el, { masterKey: true });
    setLocale("es-ES");
    await el.updateComplete;
    expect(q(el, "h1")!.textContent).toBe("Restaurar desde una copia de seguridad");
    expect(keyControl(el).value).toBe(KEY);
  });
});

describe("SetupRestoreScreen drive file refusals", () => {
  function previewsAs(refusal: object) {
    return new SetupApi("", async () => Response.json({ error: refusal }, { status: 422 }));
  }

  async function mountWith(api: SetupApi) {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
    await fill(el, { file: true, masterKey: true });
    const copy = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "setup-recovery-copy")!;
    await copy.updateComplete;
    return { el, copy };
  }

  it.each([
    [{ code: "setup.request_invalid", params: { field: "file" } }, ""],
    [{ code: "restore.drive_file_unreadable" }, "The backup file could not be read."],
  ])("a refused drive file %o at Review shows under the list", async (refusal, bottom) => {
    const { el, copy } = await mountWith(previewsAs(refusal));
    copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await vi.waitFor(() => expect(filePicker(el).error).toBe("The backup file was not accepted."));
    expect(fieldMessages(el)).toEqual(["The backup file was not accepted."]);
    await copy.updateComplete;
    expect(reviewRefusalOf(copy)).toBe(bottom);
  });

  it.each([
    [{ code: "setup.request_invalid", params: { field: "file" } }, 400],
    [{ code: "recovery.passphrase_invalid" }, 422],
  ] as const)(
    "a file refused with %o at Review says so once, under the list, and the bottom line counts it",
    async (refusal, status) => {
      const api = new SetupApi("", async () => Response.json({ error: refusal }, { status }));
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
      await fill(el, { file: true, masterKey: true, acknowledge: true });
      const copy = q<SetupRecoveryCopy>(el, "setup-recovery-copy")!;
      await copy.updateComplete;
      copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
      const sentence = "The backup file was not accepted.";
      await vi.waitFor(() => expect(filePicker(el).error).toBe(sentence));
      await copy.updateComplete;
      expect(reviewRefusalOf(copy)).toBe("");
      expect(timesShown(el, sentence)).toBe(1);
      expect(await bottomOf(el)).toBe("1 field is not valid.");
    },
  );

  it("a master key refused at Review says so once, under the field", async () => {
    const api = new SetupApi("", async () =>
      Response.json({ error: { code: "promotion.break_glass_invalid" } }, { status: 400 }),
    );
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    const copy = q<SetupRecoveryCopy>(el, "setup-recovery-copy")!;
    await copy.updateComplete;
    copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    const sentence = "The master key was not accepted.";
    await vi.waitFor(() =>
      expect(q<HTMLElement & { error: string }>(el, "[data-test=master-key]")!.error).toBe(
        sentence,
      ),
    );
    await copy.updateComplete;
    expect(reviewRefusalOf(copy)).toBe("");
    expect(timesShown(el, sentence)).toBe(1);
    expect(await bottomOf(el)).toBe("1 field is not valid.");
  });

  it.each([
    { code: "setup.request_invalid", params: { field: "file" } },
    { code: "restore.drive_file_unreadable", params: {} },
  ])("a drive file %o refused while the box copies it shows under the list", async (refusal) => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    await fill(el, { file: true, masterKey: true, acknowledge: true });
    await reviewBackup(el);
    const copy = q<SetupRecoveryCopy>(el, "setup-recovery-copy")!;
    vi.spyOn(copy.api, "stageRecovery").mockRejectedValue(refusal);
    const allocation = copy.shadowRoot!.querySelector<SetupRecoveryAllocation>(
      "setup-recovery-allocation",
    )!;
    const { binding } = REVIEWED_CREDENTIALS.recoveryOperation;
    await expect(
      allocation.prepare!({
        binding: { ...binding, eventId: "staged-event" },
        context: { selectedSourceId: binding.sourceId, oldBoxGone: false, soleRecovery: true },
        nodeRecoverySecret: KEY,
        proposal: { action: "clock-challenge" },
      }),
    ).rejects.toBe(refusal);
    await el.updateComplete;
    expect(filePicker(el).error).toBe("The backup file was not accepted.");
    expect(fieldMessages(el)).toEqual(["The backup file was not accepted."]);
  });
});

describe("Restore from backup's master key", () => {
  afterEach(() => setLocale("en-GB"));
  const KEY = REVIEWED_CREDENTIALS.nodeRecoverySecret;
  const KEY_NAME = "2026-11-23 · QZJV";
  type KeyField = HTMLElement & {
    updateComplete: Promise<unknown>;
    copy?: { label: string };
    error: string;
    required: boolean;
    readPack?: unknown;
    maxPdfBytes?: number;
    pdfRead: Promise<void> | null;
  };
  const keyField = (el: SetupRestoreScreen) => q<KeyField>(el, "wt-master-key-input")!;
  /** The text input inside the master-key field, and the shared field drawing it. */
  async function keyText(el: SetupRestoreScreen) {
    await keyField(el).updateComplete;
    const input = keyField(el).shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown>; label: string; hint?: string }
    >('wt-input[name="master-key"]')!;
    await input.updateComplete;
    return { field: input, control: input.shadowRoot!.querySelector("input")! };
  }
  async function acknowledged(el: SetupRestoreScreen) {
    chooseBackup(el, BACKUP);
    const ack = q<HTMLInputElement>(el, "[data-test=acknowledge]")!;
    ack.checked = true;
    ack.dispatchEvent(new Event("change"));
    await el.updateComplete;
  }
  function requested(host: HTMLElement): Promise<RestoreRequestDetail> {
    return new Promise((resolve) =>
      host.addEventListener("restore-requested", (event: Event) =>
        resolve((event as CustomEvent<{ request: RestoreRequestDetail }>).detail.request),
      ),
    );
  }

  it.each([
    ["en-GB", "Master key", "Scan the recovery pack", "Choose the recovery pack PDF"],
    [
      "es-ES",
      "Clave maestra",
      "Escanear el paquete de recuperación",
      "Elegir el PDF del paquete de recuperación",
    ],
    [
      "ca-ES",
      "Clau mestra",
      "Escaneja el paquet de recuperació",
      "Tria el PDF del paquet de recuperació",
    ],
    [
      "ca-ES-valencia",
      "Clau mestra",
      "Escaneja el paquet de recuperació",
      "Tria el PDF del paquet de recuperació",
    ],
  ])(
    "asks for the master key with the scan and PDF controls in %s",
    async (locale, label, scan, pdf) => {
      setLocale(locale);
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      const field = keyField(el);
      expect(field).not.toBeNull();
      expect(q(el, 'wt-input[name="recovery-key"]')).toBeNull();
      expect(field.required).toBe(true);
      expect(field.readPack).toBe(loadRecoveryPackReader);
      expect(field.maxPdfBytes).toBe(MAX_PACK_PDF);
      const { field: text } = await keyText(el);
      expect(text.shadowRoot!.querySelector("label")?.textContent?.trim()).toContain(label);
      expect(text.getAttribute("hint")).toBeNull();
      expect(canFilm()).toBe(true);
      expect(
        [...field.shadowRoot!.querySelectorAll("wt-button")].map((button) =>
          button.textContent!.trim(),
        ),
      ).toEqual(expect.arrayContaining([scan, pdf]));
    },
  );

  it("a pack PDF fills the master key", async () => {
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    await acknowledged(el);
    const field = keyField(el);
    field.readPack = async () => async () => ({
      masterKey: KEY,
      masterKeyName: KEY_NAME,
      masterKeyHeldBy: null,
    });
    const chooser = field.shadowRoot!.querySelector<HTMLInputElement>('input[type="file"]')!;
    const files = new DataTransfer();
    files.items.add(new File(["%PDF-1.7"], "pack.pdf", { type: "application/pdf" }));
    chooser.files = files.files;
    chooser.dispatchEvent(new Event("change", { bubbles: true }));
    await expect.poll(() => field.pdfRead).not.toBeNull();
    await field.pdfRead;
    await el.updateComplete;
    const outcome = requested(host);
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect((await outcome).masterKey).toBe(KEY);
  });

  it("the master key typed once opens the backup and authorises recovery", async () => {
    const opened: Array<string | null> = [];
    const api = new SetupApi("", async (_url, init) => {
      opened.push(JSON.parse(String(init?.body)).masterKey as string);
      return Response.json(REVIEWED_PREVIEW);
    });
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
    await acknowledged(el);
    await typeMasterKey(el, KEY);
    await el.updateComplete;
    const copy = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "setup-recovery-copy")!;
    await copy.updateComplete;
    copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await vi.waitFor(() =>
      expect(copy.shadowRoot!.querySelector("setup-recovery-allocation")).not.toBeNull(),
    );
    expect(opened).toEqual([KEY]);
    const allocation = copy.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<unknown> }
    >("setup-recovery-allocation")!;
    await allocation.updateComplete;
    expect(allocation.shadowRoot!.querySelector("wt-master-key-input")).toBeNull();
    await enterRecoveryDetails(allocation);
    const outcome = requested(host);
    q(el, "[data-test=restore]")!.click();
    const request = await outcome;
    expect({
      masterKey: request.masterKey,
      nodeRecoverySecret: request.nodeRecoverySecret,
    }).toEqual({ masterKey: KEY, nodeRecoverySecret: KEY });
  });

  it.each([
    ["en-GB", "en"],
    ["es-ES", "es"],
    ["ca-ES", "ca-ES"],
    ["ca-ES-valencia", "ca-ES-valencia"],
  ] as const)(
    "a wrong master key at Review shows the key to use under the field in %s",
    async (locale, words) => {
      setLocale(locale);
      const api = new SetupApi("", async () =>
        Response.json(
          {
            error: {
              code: "promotion.break_glass_invalid",
              params: { masterKeyId: "key-2", keyNumber: 2, keyName: KEY_NAME },
            },
          },
          { status: 400 },
        ),
      );
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
      await acknowledged(el);
      await typeMasterKey(el, KEY);
      await el.updateComplete;
      const copy = q<HTMLElement & { updateComplete: Promise<unknown> }>(
        el,
        "setup-recovery-copy",
      )!;
      await copy.updateComplete;
      copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
      const line = MASTER_KEY_FIELD_WORDS[words].wrongKey(KEY_NAME);
      await vi.waitFor(() => expect(keyField(el).error).toBe(line));
      const { field } = await keyText(el);
      expect(field.shadowRoot?.textContent).toContain(line);
      expect(line).toContain(KEY_NAME);
      // The field says which key to use, so Review backup adds no vaguer line of its own.
      await copy.updateComplete;
      expect(reviewRefusalOf(copy)).toBe("");
    },
  );

  it("the typed master key survives a refusal and a language switch", async () => {
    stubRestoreDrives(DRIVE_BACKUP);
    const request: KeptRestoreRequest = {
      file: BACKUP,
      masterKey: KEY,
      selectedSourceId: REVIEWED_PREVIEW.sourceId,
      oldBoxGone: false,
    };
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      request,
      errorMessage: "Check the master key.",
      invalidField: "masterKey",
    });
    const shown = async () => (await keyText(el)).control.value.replaceAll(" ", "");
    expect(await shown()).toBe(KEY.replaceAll(" ", ""));
    expect(keyField(el).error).toBe("Check the master key.");
    setLocale("es-ES");
    await el.updateComplete;
    expect(await shown()).toBe(KEY.replaceAll(" ", ""));
    expect((await keyText(el)).field.label).toBe("Clave maestra");
    const outcome = requested(host);
    await reviewBackup(el);
    q(el, "[data-test=restore]")!.click();
    expect((await outcome).masterKey).toBe(KEY);
  });
});

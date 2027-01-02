import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_REQUIRED, canFilm } from "@waitron/ui";
import { invalidFieldsMessage, setLocale } from "../i18n/t.js";
import { SetupApi, type DriveFileChoice } from "../api/client.js";
import type { SetupDriveBackups } from "../widgets/drive-backups.js";
import { encodeMasterKeyCode } from "@waitron/shared";
import {
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  chooseDriveFile,
  cleanupWidgets,
  driveChoice,
  mountWidget,
  REVIEWED_CREDENTIALS,
  REVIEWED_PREVIEW,
  fakeDriveList,
  RESTORABLE_PREVIEW,
  fakeFileRestoreApi,
  stubRestoreDrives,
  timesShown,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import { MASTER_KEY_FIELD_WORDS } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import type { KeptRestoreRequest, RestoreRequestDetail } from "../events.js";
import type { SetupRecoveryCopy } from "./recovery-copy.js";
import { SetupRestoreScreen } from "./restore-screen.js";
import type { SetupRestoreCheck } from "./restore-check.js";

beforeEach(() => {
  stubRestoreDrives();
});
afterEach(cleanupWidgets);
const q = <T extends HTMLElement>(el: SetupRestoreScreen, selector: string): T | null =>
  el.shadowRoot!.querySelector<T>(selector);

const BACKUP = driveChoice(DRIVE_BACKUP);
const OTHER = driveChoice(OLDER_DRIVE_BACKUP);

/** A whole master key, as the field prints it. */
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
  decisions: { file?: boolean; masterKey?: boolean },
): Promise<void> {
  if (decisions.file) {
    chooseBackup(el, BACKUP);
  }
  if (decisions.masterKey) await typeKey(el, KEY);
  await el.updateComplete;
}

/** The one message `wt-form-actions` shows above Restore; "" when there is none. */
async function bottomOf(el: SetupRestoreScreen): Promise<string> {
  const actions = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, "wt-form-actions")!;
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}

/** Field errors, including marks without text, in page order: the screen's own paragraphs, and each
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

const copyOf = (el: SetupRestoreScreen) => q<SetupRecoveryCopy>(el, "setup-recovery-copy")!;
/** The check page Review backup opens in place of the page before; null while it is not drawn. */
const checkOf = (el: SetupRestoreScreen) =>
  copyOf(el).shadowRoot!.querySelector<SetupRestoreCheck>("setup-restore-check");
const inCheck = <T extends HTMLElement = HTMLElement>(el: SetupRestoreScreen, selector: string) =>
  checkOf(el)!.shadowRoot!.querySelector<T>(selector);
const words = (node: Node | null | undefined) =>
  node?.textContent?.replace(/\s+/g, " ").trim() ?? "";

/** Presses Review backup and waits for the check page. */
async function review(el: SetupRestoreScreen): Promise<void> {
  q(el, "[data-test=review]")!.click();
  await vi.waitFor(() => expect(checkOf(el)).not.toBeNull());
  await checkOf(el)!.updateComplete;
}

async function tickAll(el: SetupRestoreScreen): Promise<void> {
  inCheck(el, "[data-test=main]")?.click();
  await checkOf(el)!.updateComplete;
  for (const id of ["newer", "alone"])
    inCheck<HTMLInputElement>(el, `#restore-before-${id}`)!.click();
  await checkOf(el)!.updateComplete;
}

/**
 * Answers the screen's requests with `fakeFileRestoreApi`, then presses Review backup, ticks the
 * check page's two ticks and presses Restore backup; resolves with what the screen sends.
 */
async function restoreThroughCheck(el: SetupRestoreScreen): Promise<RestoreRequestDetail> {
  Object.assign(el, { api: fakeFileRestoreApi().api, mainFor: null });
  await el.updateComplete;
  const sent = new Promise<RestoreRequestDetail>((resolve) =>
    el.addEventListener("restore-requested", (event) =>
      resolve((event as CustomEvent<{ request: RestoreRequestDetail }>).detail.request),
    ),
  );
  await review(el);
  await tickAll(el);
  inCheck(el, "[data-test=restore]")!.click();
  return sent;
}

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

  it("a review refused for its environment shows the general refusal above Review backup and marks no field", async () => {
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
    await fill(el, { file: true, masterKey: true });
    q(el, "[data-test=review]")!.click();
    await expect.poll(() => bottomOf(el)).toBe("Request unsuccessful, please try again.");
    expect(checkOf(el)).toBeNull();
    expect(fieldMessages(el)).toEqual([]);
  });

  it.each(["restore.stream_source_live", "restore.stream_source_unchecked"])(
    "a file's review refused with %s shows the general refusal above Review backup, as this page asks no question at Review",
    async (code) => {
      const api = new SetupApi("", async () =>
        Response.json(
          { error: { code, params: { lastChangeAt: "2026-12-12T19:14:00.000Z" } } },
          { status: 409 },
        ),
      );
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
      await fill(el, { file: true, masterKey: true });
      q(el, "[data-test=review]")!.click();
      await expect.poll(() => bottomOf(el)).toBe("Request unsuccessful, please try again.");
      expect(q(el, "[data-test=main]")).toBeNull();
      expect(checkOf(el)).toBeNull();
    },
  );

  it("has no environment field and sends none", async () => {
    const previews: Record<string, unknown>[] = [];
    const api = new SetupApi("", async (_input, init) => {
      previews.push(JSON.parse(String(init!.body)) as Record<string, unknown>);
      return Response.json(REVIEWED_PREVIEW);
    });
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
    expect(q(el, "[name=environment]")).toBeNull();
    expect(q(el, "[data-test=environment]")).toBeNull();
    chooseBackup(el, BACKUP);
    await typeKey(el, KEY);
    q(el, "[data-test=review]")!.click();
    await vi.waitFor(() => expect(previews).toHaveLength(1));
    expect(previews[0]).toEqual({ file: BACKUP, masterKey: KEY });
    const sent = await restoreThroughCheck(el);
    expect(Object.keys(sent).sort()).toEqual(
      [
        "file",
        "masterKey",
        "nodeRecoverySecret",
        "oldBoxGone",
        "recoveryContext",
        "recoveryOperation",
        "selectedSourceId",
      ].sort(),
    );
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
    expect(words(picker.querySelector("wt-help-tooltip"))).toMatch(
      /Choose the backup from the box you are recovering\. A file over 4\sGB needs a USB stick\.$/,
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

  it("a file Look again finds gone is asked for only once Review backup is pressed", async () => {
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
    await fill(el, { masterKey: true });
    q(el, "[data-test=review]")!.click();
    await el.updateComplete;
    await picker.updateComplete;
    expect(picker.error).toBe(EMPTY_REQUIRED);
    expect(shown()).toBe("");
    const group = picker.shadowRoot!.querySelector("fieldset")!;
    expect(group.getAttribute("aria-invalid")).toBe("true");
    expect(group.hasAttribute("aria-describedby")).toBe(false);
  });

  it("a Look again that finds the file gone while Review backup is answered drops that review", async () => {
    const list = stubRestoreDrives(DRIVE_BACKUP);
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const picker = filePicker(el);
    await vi.waitFor(() => expect(picker.file).toEqual(BACKUP));
    await fill(el, { masterKey: true });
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
    q(el, "[data-test=review]")!.click();
    await vi.waitFor(() => expect(previewRestore).toHaveBeenCalledTimes(1));
    list.mockImplementation(fakeDriveList(OLDER_DRIVE_BACKUP));
    picker.shadowRoot!.querySelector<HTMLElement>("[data-test=look-again]")!.click();
    await vi.waitFor(() => expect(picker.file).toBeUndefined());
    answerReview();
    await new Promise((resolve) => setTimeout(resolve));
    await copy.updateComplete;
    expect(checkOf(el)).toBeNull();
    expect(filePicker(el)).toBe(picker);
    q(el, "[data-test=review]")!.click();
    await el.updateComplete;
    await picker.updateComplete;
    expect(previewRestore).toHaveBeenCalledTimes(1);
    expect(picker.error).toBe(EMPTY_REQUIRED);
  });

  it("Restore sends the chosen drive file", async () => {
    stubRestoreDrives(DRIVE_BACKUP, OLDER_DRIVE_BACKUP);
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    const picker = filePicker(el);
    await vi.waitFor(() =>
      expect(picker.shadowRoot!.querySelectorAll("input[type=radio]")).toHaveLength(2),
    );
    await el.updateComplete;
    expect(filePicker(el).file).toEqual(BACKUP);
    picker.shadowRoot!.querySelectorAll<HTMLInputElement>("input[type=radio]")[1]!.click();
    await el.updateComplete;
    await fill(el, { masterKey: true });
    expect((await restoreThroughCheck(el)).file).toEqual(OTHER);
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
      errorMessage:
        "This box couldn't read this backup file. Check that the USB drive is still plugged into the box, then choose the file again.",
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
    expect(picker.error).toBe(
      "This box couldn't read this backup file. Check that the USB drive is still plugged into the box, then choose the file again.",
    );
    const copy = q<SetupRecoveryCopy>(el, "setup-recovery-copy")!;
    const previewRestore = vi.spyOn(copy.api, "previewRestore");
    await copy.updateComplete;
    q(el, "[data-test=review]")!.click();
    await el.updateComplete;
    expect(picker.error).toBe(EMPTY_REQUIRED);
    await copy.review();
    expect(previewRestore).not.toHaveBeenCalled();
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

  it.each([
    ["the backup file", { masterKey: true }, EMPTY_REQUIRED],
    ["the master key", { file: true }, EMPTY_REQUIRED],
  ])("marks only %s when it is the one decision missing", async (_, decisions, message) => {
    const { api, previewRestore } = fakeFileRestoreApi();
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
    await fill(el, decisions);
    q(el, "[data-test=review]")!.click();
    await el.updateComplete;
    expect(previewRestore).not.toHaveBeenCalled();
    expect(fieldMessages(el)).toEqual([message]);
    expect(await bottomOf(el)).toBe("1 field is not valid.");
  });

  describe("messages above Review backup (design-system.md, Forms)", () => {
    it("says nothing and leaves Review backup working before the first press", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      expect(await bottomOf(el)).toBe("");
      expect(fieldMessages(el)).toEqual([]);
      expect(q(el, "wt-form-error-summary")).toBeNull();
      expect(q(el, "[data-test=review]")!.hasAttribute("disabled")).toBe(false);
    });

    it("marks each missing decision, says one sentence above Review backup, focuses the first, and holds Review backup", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      q(el, "[data-test=review]")!.click();
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual([EMPTY_REQUIRED, EMPTY_REQUIRED]);
      expect(await bottomOf(el)).toBe("2 fields are not valid.");
      expect(q(el, "wt-form-error-summary")).toBeNull();
      expect(q(el, "[data-test=review]")!.hasAttribute("disabled")).toBe(true);
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=file]")));
    });

    it("clears each mark as its decision is made, and gives Review backup back when the last is", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      q(el, "[data-test=review]")!.click();
      await el.updateComplete;
      await fill(el, { file: true });
      expect(fieldMessages(el)).toEqual([EMPTY_REQUIRED]);
      expect(q(el, "[data-test=review]")!.hasAttribute("disabled")).toBe(true);
      await fill(el, { masterKey: true });
      expect(fieldMessages(el)).toEqual([]);
      expect(await bottomOf(el)).toBe("");
      expect(q(el, "[data-test=review]")!.hasAttribute("disabled")).toBe(false);
    });

    it("marks a decision again when it is undone after the press", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      await fill(el, { file: true });
      q(el, "[data-test=review]")!.click();
      await el.updateComplete;
      await fill(el, { masterKey: true });
      expect(fieldMessages(el)).toEqual([]);
      await typeKey(el, "");
      expect(fieldMessages(el)).toEqual([EMPTY_REQUIRED]);
      expect(q(el, "[data-test=review]")!.hasAttribute("disabled")).toBe(true);
    });

    it("shows the server's refusal above Review backup, leaves Review backup working, and drops it on the next press", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        errorMessage: "The backup could not be staged. Check the connection and try again.",
      });
      expect(await bottomOf(el)).toBe(
        "The backup could not be staged. Check the connection and try again.",
      );
      expect(q(el, "[data-test=server-error]")).toBeNull();
      expect(q(el, "[data-test=review]")!.hasAttribute("disabled")).toBe(false);
      q(el, "[data-test=review]")!.click();
      await el.updateComplete;
      expect(await bottomOf(el)).toBe("2 fields are not valid.");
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
      q(el, "[data-test=review]")!.click();
      await el.updateComplete;
      const pressed = fieldMessages(el);
      expect(await bottomOf(el)).toBe("2 fields are not valid.");
      el.invalidField = "masterKey";
      await el.updateComplete;
      expect(fieldMessages(el)).toEqual(pressed);
      expect(fieldMessages(el)).not.toContain(refusal);
    });

    it("marks a missing backup file only after Review backup is pressed, and not once one is chosen", async () => {
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
      const picker = filePicker(el);
      await picker.updateComplete;
      expect(fileField(el).getAttribute("aria-invalid")).toBe("false");
      q(el, "[data-test=review]")!.click();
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

    it("shows it under that field and focuses it, leaving Review backup working", async () => {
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
      expect(q<HTMLElement & { disabled: boolean }>(el, "[data-test=review]")!.disabled).toBe(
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

    it("drops it on the next press and reviews the backup again", async () => {
      const { api, previewRestore } = fakeFileRestoreApi();
      previewRestore.mockImplementation(() => new Promise(() => {}));
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        api,
        request: REQUEST,
        errorMessage: REFUSAL.file,
        invalidField: "file",
      });
      await vi.waitFor(() => expect(filePicker(el).file).toEqual(BACKUP));
      q(el, "[data-test=review]")!.click();
      await el.updateComplete;
      expect(previewRestore).toHaveBeenCalledExactlyOnceWith(BACKUP, KEY);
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

  it("marks both missing fields and counts them in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    expect(q(el, "h1")!.textContent).toBe("Restaurar desde una copia de seguridad");
    const picker = filePicker(el);
    await picker.updateComplete;
    expect(picker.shadowRoot!.textContent).toContain("Archivo de copia de seguridad");
    expect(q(el, "[data-test=review]")!.textContent).toBe("Revisar copia");
    q(el, "[data-test=review]")!.click();
    await el.updateComplete;
    expect(fieldMessages(el)).toEqual([EMPTY_REQUIRED, EMPTY_REQUIRED]);
    expect(await bottomOf(el)).toBe("2 campos no son válidos.");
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
    [
      { code: "restore.drive_file_unreadable" },
      "This box couldn't read this backup file. Check that the USB drive is still plugged into the box, then choose the file again.",
    ],
  ])("a refused drive file %o at Review shows under the list", async (refusal, bottom) => {
    const { el, copy } = await mountWith(previewsAs(refusal));
    q(el, "[data-test=review]")!.click();
    await vi.waitFor(() =>
      expect(filePicker(el).error).toBe(
        "This box couldn't open this backup file. Check the master key, or choose another file.",
      ),
    );
    expect(fieldMessages(el)).toEqual([
      "This box couldn't open this backup file. Check the master key, or choose another file.",
    ]);
    await copy.updateComplete;
    await el.updateComplete;
    expect(await bottomOf(el)).toBe(
      bottom === "" ? "1 field is not valid." : `${bottom} 1 field is not valid.`,
    );
  });

  it.each([
    [{ code: "setup.request_invalid", params: { field: "file" } }, 400],
    [{ code: "recovery.passphrase_invalid" }, 422],
  ] as const)(
    "a file refused with %o at Review says so once, under the list, and the bottom line counts it",
    async (refusal, status) => {
      const api = new SetupApi("", async () => Response.json({ error: refusal }, { status }));
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
      await fill(el, { file: true, masterKey: true });
      q(el, "[data-test=review]")!.click();
      const sentence =
        "This box couldn't open this backup file. Check the master key, or choose another file.";
      await vi.waitFor(() => expect(filePicker(el).error).toBe(sentence));
      expect(timesShown(el, sentence)).toBe(1);
      expect(await bottomOf(el)).toBe("1 field is not valid.");
    },
  );

  it.each([
    [{}, "This box didn't accept this master key. Check it, then try again."],
    [{ masterKeyId: "13b5f8e1798205df" }, "Wrong master key."],
  ] as const)("Review marks the refused key once (%j)", async (params, sentence) => {
    const api = new SetupApi("", async () =>
      Response.json({ error: { code: "promotion.break_glass_invalid", params } }, { status: 400 }),
    );
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
    await fill(el, { file: true, masterKey: true });
    q(el, "[data-test=review]")!.click();
    await vi.waitFor(() =>
      expect(q<HTMLElement & { error: string }>(el, "[data-test=master-key]")!.error).toBe(
        sentence,
      ),
    );
    expect(timesShown(el, sentence)).toBe(1);
    expect(await bottomOf(el)).toBe("1 field is not valid.");
  });

  it.each([
    [{ code: "setup.request_invalid", params: { field: "file" } }, ""],
    [
      { code: "restore.drive_file_unreadable", params: {} },
      "This box couldn't read this backup file. Check that the USB drive is still plugged into the box, then choose the file again. ",
    ],
  ])(
    "a drive file %o refused while the box copies it at Restore goes back to the list and says so under it",
    async (refusal, line) => {
      stubRestoreDrives(DRIVE_BACKUP);
      const { api, stageRecovery, prepareRecovery } = fakeFileRestoreApi();
      stageRecovery.mockRejectedValue(refusal);
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
      await fill(el, { file: true, masterKey: true });
      await review(el);
      await tickAll(el);
      inCheck(el, "[data-test=restore]")!.click();
      await vi.waitFor(() => expect(checkOf(el)).toBeNull());
      await el.updateComplete;
      expect(filePicker(el).error).toBe(
        "This box couldn't open this backup file. Check the master key, or choose another file.",
      );
      expect(fieldMessages(el)).toEqual([
        "This box couldn't open this backup file. Check the master key, or choose another file.",
      ]);
      expect(await bottomOf(el)).toBe(`${line}1 field is not valid.`);
      expect(stageRecovery).toHaveBeenCalledOnce();
      expect(prepareRecovery).not.toHaveBeenCalled();
    },
  );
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
  async function chosen(el: SetupRestoreScreen) {
    chooseBackup(el, BACKUP);
    await el.updateComplete;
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
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    await chosen(el);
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
    expect((await restoreThroughCheck(el)).masterKey).toBe(KEY);
  });

  it("the master key typed once opens the backup and authorises recovery", async () => {
    const { api, previewRestore, stageRecovery } = fakeFileRestoreApi();
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api });
    await chosen(el);
    await typeMasterKey(el, KEY);
    await el.updateComplete;
    const outcome = new Promise<RestoreRequestDetail>((resolve) =>
      host.addEventListener("restore-requested", (event: Event) =>
        resolve((event as CustomEvent<{ request: RestoreRequestDetail }>).detail.request),
      ),
    );
    await review(el);
    expect(previewRestore.mock.calls.map(([, key]) => key)).toEqual([KEY]);
    expect(inCheck(el, "wt-master-key-input")).toBeNull();
    await tickAll(el);
    inCheck(el, "[data-test=restore]")!.click();
    const request = await outcome;
    expect(stageRecovery.mock.calls.map(([, key]) => key)).toEqual([KEY]);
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
      await chosen(el);
      await typeMasterKey(el, KEY);
      await el.updateComplete;
      q(el, "[data-test=review]")!.click();
      const line = MASTER_KEY_FIELD_WORDS[words].wrongKey(KEY_NAME);
      await vi.waitFor(() => expect(keyField(el).error).toBe(line));
      const { field } = await keyText(el);
      expect(field.shadowRoot?.textContent).toContain(line);
      expect(line).toContain(KEY_NAME);
      // The field says which key to use, so Review backup adds no vaguer line of its own.
      expect(await bottomOf(el)).toBe(invalidFieldsMessage(1));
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
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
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
    expect((await restoreThroughCheck(el)).masterKey).toBe(KEY);
  });
});

describe("the backup file's check page", () => {
  const actionButtons = (root: ShadowRoot) =>
    [...root.querySelector("wt-form-actions")!.querySelectorAll("wt-button")].map((button) => ({
      text: words(button),
      variant: button.getAttribute("variant"),
    }));

  async function mountFile(options: Parameters<typeof fakeFileRestoreApi>[0] = {}) {
    stubRestoreDrives(DRIVE_BACKUP);
    const fake = fakeFileRestoreApi(options);
    const { el, host } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
      api: fake.api,
      mainFor: null,
    });
    const requests: RestoreRequestDetail[] = [];
    host.addEventListener("restore-requested", (event) =>
      requests.push((event as CustomEvent<{ request: RestoreRequestDetail }>).detail.request),
    );
    await fill(el, { file: true, masterKey: true });
    return { el, requests, ...fake };
  }

  it("the page before ends in Back and Review backup", async () => {
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {});
    expect(actionButtons(el.shadowRoot!)).toEqual([
      { text: "Back", variant: "ghost" },
      { text: "Review backup", variant: "primary" },
    ]);
    expect(q(el, "[data-test=restore]")).toBeNull();
    expect(q(el, "[data-test=acknowledge]")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("[required]")).toHaveLength(2);
    expect(words(el.shadowRoot)).not.toContain(
      "Restoring replaces the database already on this box.",
    );
    expect(words(el.shadowRoot)).not.toContain("Use cold recovery only");
    expect(timesShown(el, "Review backup")).toBe(1);
  });

  it("Review with no file or key marks both and asks the box nothing", async () => {
    const fake = fakeFileRestoreApi();
    const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", { api: fake.api });
    q(el, "[data-test=review]")!.click();
    await el.updateComplete;
    expect(await bottomOf(el)).toBe("2 fields are not valid.");
    expect(fake.previewRestore).not.toHaveBeenCalled();
  });

  it("leaves no space under the buttons, before Review and on the check page", async () => {
    const { el } = await mountFile();
    const space = () => {
      const style = getComputedStyle(copyOf(el));
      return [style.marginBlockStart, style.marginBlockEnd];
    };
    expect(getComputedStyle(el).getPropertyValue("--wt-space-4").trim()).toBe("16px");
    expect(space()).toEqual(["0px", "0px"]);
    await review(el);
    expect(space()).toEqual(["0px", "0px"]);
  });

  it("Review shows the check page in place of the page before", async () => {
    const { el, previewRestore } = await mountFile();
    await review(el);
    expect(previewRestore).toHaveBeenCalledExactlyOnceWith(BACKUP, KEY);
    expect(q(el, "h1")).toBeNull();
    expect(q(el, "[data-test=file]")).toBeNull();
    expect(q(el, "[data-test=master-key]")).toBeNull();
    expect(q(el, "[data-test=review]")).toBeNull();
    const h1 = inCheck(el, "h1")!;
    expect(words(h1)).toBe("Restore this backup?");
    await vi.waitFor(() => expect(checkOf(el)!.shadowRoot!.activeElement).toBe(h1));
    expect(el.shadowRoot!.activeElement).toBe(copyOf(el));
    expect(copyOf(el).shadowRoot!.activeElement).toBe(checkOf(el));
    expect(copyOf(el).shadowRoot!.querySelector("[data-test=preview]")).toBeNull();
    expect(copyOf(el).shadowRoot!.querySelector("[data-test=selected-copy]")).toBeNull();
  });

  it("Back on the check page returns to the file and key", async () => {
    const { el, previewRestore } = await mountFile();
    await review(el);
    inCheck(el, "[data-test=back]")!.click();
    await vi.waitFor(() => expect(checkOf(el)).toBeNull());
    await el.updateComplete;
    expect(words(q(el, "h1"))).toBe("Restore from backup");
    expect(filePicker(el).file).toEqual(BACKUP);
    await vi.waitFor(() => expect(keyControl(el).value).not.toBe(""));
    await review(el);
    expect(previewRestore.mock.calls).toEqual([
      [BACKUP, KEY],
      [BACKUP, KEY],
    ]);
  });

  it("a confirmed check sends the file, key, reviewed id and both answers", async () => {
    const { el, requests } = await mountFile();
    await review(el);
    await tickAll(el);
    inCheck(el, "[data-test=restore]")!.click();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    const [sent] = requests;
    expect(sent!.file).toEqual(BACKUP);
    expect(sent!.masterKey).toBe(KEY);
    expect(sent!.selectedSourceId).toBe(RESTORABLE_PREVIEW.sourceId);
    expect(sent!.oldBoxGone).toBe(true);
    expect(sent!.recoveryContext).toEqual({
      selectedSourceId: RESTORABLE_PREVIEW.sourceId,
      oldBoxGone: true,
      soleRecovery: true,
    });
    expect(sent!.nodeRecoverySecret).toBe(KEY);
    expect(sent!.recoveryOperation.binding).toMatchObject({
      sourceId: RESTORABLE_PREVIEW.sourceId,
      targetNodeId: RESTORABLE_PREVIEW.nodeId,
    });
  });

  it("asks about the replacement and forgets the answer on another review", async () => {
    const { el, requests, previewRestore } = await mountFile();
    el.mainFor = undefined;
    previewRestore.mockResolvedValueOnce({
      ...RESTORABLE_PREVIEW,
      successorNodeId: "b1111111-0000-4000-8000-000000000002",
    });
    await review(el);
    const h1 = inCheck(el, "h1")!;
    await vi.waitFor(() => expect(checkOf(el)!.shadowRoot!.activeElement).toBe(h1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(checkOf(el)!.shadowRoot!.activeElement).toBe(h1);
    expect(q(el, "[data-test=successor-gone]")).toBeNull();
    expect(words(h1)).toContain("B111 1111");
    expect(inCheck(el, "[data-test=restore]")).toBeNull();
    inCheck(el, "[data-test=main]")!.click();
    await checkOf(el)!.updateComplete;
    await tickAll(el);
    inCheck(el, "[data-test=restore]")!.click();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]!.recoveryContext).toEqual({
      selectedSourceId: RESTORABLE_PREVIEW.sourceId,
      oldBoxGone: true,
      soleRecovery: true,
      successorGone: true,
    });

    previewRestore.mockResolvedValueOnce({ ...RESTORABLE_PREVIEW, successorNodeId: null });
    copyOf(el).back();
    await vi.waitFor(() => expect(checkOf(el)).toBeNull());
    await el.updateComplete;
    expect(q(el, "[data-test=successor-gone]")).toBeNull();
    await review(el);
    expect(inCheck(el, "[data-test=main]")).not.toBeNull();
    expect(words(inCheck(el, "h1"))).not.toContain("B111 1111");
  });

  it("one press stages the file once", async () => {
    const { el, requests, stageRecovery, checkRecoverySource, prepareRecovery } = await mountFile();
    await review(el);
    await tickAll(el);
    inCheck(el, "[data-test=restore]")!.click();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(stageRecovery).toHaveBeenCalledOnce();
    const [file, masterKey, eventId] = stageRecovery.mock.calls[0]!;
    expect([file, masterKey]).toEqual([BACKUP, KEY]);
    const source = { kind: "staged", stagedId: `staged-${eventId}` };
    expect(checkRecoverySource).toHaveBeenCalledExactlyOnceWith(source);
    expect(checkRecoverySource.mock.invocationCallOrder[0]!).toBeLessThan(
      prepareRecovery.mock.invocationCallOrder[0]!,
    );
    expect(prepareRecovery.mock.calls.length).toBeGreaterThan(0);
    for (const [prepared, request] of prepareRecovery.mock.calls) {
      expect(prepared).toEqual(source);
      expect((request as { binding: { eventId: string } }).binding.eventId).toBe(eventId);
    }
    expect(requests[0]!.recoveryOperation.binding.eventId).toBe(eventId);
  });

  function held<T>() {
    let resolve!: (value: T) => void;
    let reject!: (cause: unknown) => void;
    const promise = new Promise<T>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  }
  /** Long enough for the fake box's answers, which are all microtasks, to have been sent. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  it.each(["Back", "leaving"])(
    "%s while the file is staged for the old-box check sends no check for it",
    async (way) => {
      const { el, stageRecovery, checkRecoverySource, discardStagedRecovery } = await mountFile();
      const upload = held<{ stagedId: string }>();
      stageRecovery.mockImplementationOnce(() => upload.promise);
      await review(el);
      await tickAll(el);
      inCheck(el, "[data-test=restore]")!.click();
      await vi.waitFor(() => expect(stageRecovery).toHaveBeenCalledOnce());
      if (way === "leaving") el.remove();
      else {
        inCheck(el, "[data-test=back]")!.click();
        await vi.waitFor(() => expect(checkOf(el)).toBeNull());
      }
      upload.resolve({ stagedId: "late-copy" });
      await vi.waitFor(() => expect(discardStagedRecovery).toHaveBeenCalledWith("late-copy"));
      await settle();
      expect(checkRecoverySource).not.toHaveBeenCalled();
    },
  );

  const FILE_REFUSALS = [
    [{ code: "setup.request_invalid", params: { field: "file" } }, ""],
    [
      { code: "restore.drive_file_unreadable", params: {} },
      "This box couldn't read this backup file. Check that the USB drive is still plugged into the box, then choose the file again. ",
    ],
  ] as const;
  it.each([
    ...FILE_REFUSALS.map((refusal) => ["when the box copies it", ...refusal] as const),
    ...FILE_REFUSALS.map((refusal) => ["by the clock steps", ...refusal] as const),
  ])(
    "a drive file refused %s for the countdown, the old box confirmed off, goes back to the list and says so under it (%o)",
    async (when, refusal, line) => {
      const { el, requests, stageRecovery, checkRecoverySource, prepareRecovery } =
        await mountFile();
      checkRecoverySource.mockRejectedValueOnce({
        code: "restore.stream_source_live",
        params: { lastChangeAt: RESTORABLE_PREVIEW.createdAt },
      });
      await review(el);
      await tickAll(el);
      inCheck(el, "[data-test=restore]")!.click();
      await vi.waitFor(() => expect(inCheck(el, "[data-test=main]")).not.toBeNull());
      const copies = when === "when the box copies it";
      if (copies) stageRecovery.mockRejectedValueOnce(refusal);
      else prepareRecovery.mockRejectedValueOnce(refusal);
      const refusals: unknown[] = [];
      copyOf(el).addEventListener("preview-refusal", (event) =>
        refusals.push((event as CustomEvent<{ field?: string }>).detail.field),
      );
      inCheck(el, "[data-test=main]")!.click();
      await checkOf(el)!.updateComplete;
      inCheck(el, "[data-test=restore]")!.click();
      await vi.waitFor(() => expect(checkOf(el)).toBeNull());
      await settle();
      expect(words(q(el, "h1"))).toBe("Restore from backup");
      expect(filePicker(el).file).toEqual(BACKUP);
      expect(filePicker(el).error).toBe(
        "This box couldn't open this backup file. Check the master key, or choose another file.",
      );
      expect(fieldMessages(el)).toEqual([
        "This box couldn't open this backup file. Check the master key, or choose another file.",
      ]);
      expect(await bottomOf(el)).toBe(`${line}1 field is not valid.`);
      expect(refusals.at(-1)).toBe("file");
      expect(checkRecoverySource).toHaveBeenCalledTimes(copies ? 1 : 2);
      expect(stageRecovery).toHaveBeenCalledTimes(2);
      expect(prepareRecovery).toHaveBeenCalledTimes(copies ? 0 : 1);
      expect(requests).toEqual([]);
    },
  );

  /** Restore with the stick pulled out meanwhile: the copy is refused, and the list comes back empty. */
  async function restoreWithStickGone(el: SetupRestoreScreen): Promise<void> {
    stubRestoreDrives();
    inCheck(el, "[data-test=restore]")!.click();
    await vi.waitFor(() => expect(checkOf(el)).toBeNull());
    await vi.waitFor(() =>
      expect(filePicker(el).shadowRoot!.querySelector("[data-test=none-found]")).not.toBeNull(),
    );
    await settle();
    expect(filePicker(el).file).toBeUndefined();
  }

  it.each(["another file is chosen", "the master key is changed"])(
    "a file that could not be read because its stick is gone says so on the page before, until %s",
    async (change) => {
      const { el, requests, stageRecovery, prepareRecovery } = await mountFile();
      stageRecovery.mockRejectedValueOnce({ code: "restore.drive_file_unreadable", params: {} });
      await review(el);
      await tickAll(el);
      await restoreWithStickGone(el);
      expect(fieldMessages(el)).toEqual([EMPTY_REQUIRED]);
      expect(await bottomOf(el)).toBe(
        "This box couldn't read this backup file. Check that the USB drive is still plugged into the box, then choose the file again. 1 field is not valid.",
      );
      expect(prepareRecovery).not.toHaveBeenCalled();
      expect(requests).toEqual([]);

      if (change === "the master key is changed") await typeKey(el, OTHER_KEY);
      else {
        stubRestoreDrives(OLDER_DRIVE_BACKUP);
        const list = filePicker(el).shadowRoot!;
        list.querySelector<HTMLElement>("[data-test=look-again]")!.click();
        await vi.waitFor(() => expect(list.querySelector("input[type=radio]")).not.toBeNull());
        list.querySelector<HTMLElement>("input[type=radio]")!.click();
        await vi.waitFor(() => expect(filePicker(el).file).toEqual(OTHER));
      }
      await settle();
      expect(await bottomOf(el)).toBe(
        change === "the master key is changed" ? "1 field is not valid." : "",
      );
    },
  );

  it.each(FILE_REFUSALS)(
    "a file refused with %o on a check page a refused send came back to, its stick then gone, says so under the list",
    async (refusal, line) => {
      stubRestoreDrives(DRIVE_BACKUP);
      const { api, stageRecovery } = fakeFileRestoreApi();
      stageRecovery.mockRejectedValueOnce(refusal);
      const request: KeptRestoreRequest = {
        file: BACKUP,
        masterKey: KEY,
        selectedSourceId: RESTORABLE_PREVIEW.sourceId,
        oldBoxGone: false,
      };
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        api,
        request,
      });
      await vi.waitFor(() => expect(checkOf(el)).not.toBeNull());
      await checkOf(el)!.updateComplete;
      await restoreWithStickGone(el);
      expect(fieldMessages(el)).toEqual([
        "This box couldn't open this backup file. Check the master key, or choose another file.",
      ]);
      expect(await bottomOf(el)).toBe(`${line}1 field is not valid.`);
    },
  );

  it.each(["newer", "alone"])(
    "%s taken off while the file uploads sends no old-box check for it, and Restore works again once it is back",
    async (which) => {
      const { el, requests, previewRestore, stageRecovery, checkRecoverySource } =
        await mountFile();
      const successorNodeId = "b1111111-0000-4000-8000-000000000002";
      previewRestore.mockResolvedValueOnce({ ...RESTORABLE_PREVIEW, successorNodeId });
      const upload = held<{ stagedId: string }>();
      stageRecovery.mockImplementationOnce(() => upload.promise);
      await review(el);
      inCheck(el, "[data-test=main]")!.click();
      await checkOf(el)!.updateComplete;
      await tickAll(el);
      await checkOf(el)!.updateComplete;
      const restore = () => inCheck<HTMLElement & { loading: boolean }>(el, "[data-test=restore]")!;
      restore().click();
      await vi.waitFor(() => expect(stageRecovery).toHaveBeenCalledOnce());
      const changed = `#restore-before-${which}`;
      inCheck(el, changed)!.click();
      await checkOf(el)!.updateComplete;
      upload.resolve({ stagedId: "late-copy" });
      await vi.waitFor(() => expect(restore().loading).toBe(false));
      await settle();
      expect(checkRecoverySource).not.toHaveBeenCalled();
      expect(words(inCheck(el, "h1"))).toBe("Restore this backup?");
      const actions = inCheck<HTMLElement & { error: string }>(el, "wt-form-actions")!;
      expect(actions.error).toBe("1 field is not valid.");
      inCheck(el, changed)!.click();
      await checkOf(el)!.updateComplete;
      expect(actions.error).toBe("");
      restore().click();
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      expect(checkRecoverySource).toHaveBeenCalledOnce();
    },
  );

  it("a file that changed while the minute is chosen is reviewed again, saying so, with no ticks", async () => {
    const { el, requests, ...box } = await mountFile();
    const { previewRestore, stageRecovery, prepareRecovery, discardStagedRecovery } = box;
    prepareRecovery.mockRejectedValueOnce({ code: "restore.copy_changed", params: {} });
    await review(el);
    const reviewed = checkOf(el)!;
    await tickAll(el);
    previewRestore.mockResolvedValueOnce({ ...RESTORABLE_PREVIEW, sourceId: "swapped-copy" });
    inCheck(el, "[data-test=restore]")!.click();
    await vi.waitFor(() => expect(checkOf(el)?.preview?.sourceId).toBe("swapped-copy"));
    const check = checkOf(el)!;
    await check.updateComplete;
    expect(check).not.toBe(reviewed);
    expect(stageRecovery).toHaveBeenCalledOnce();
    await vi.waitFor(() =>
      expect(discardStagedRecovery.mock.calls).toEqual([
        [`staged-${stageRecovery.mock.calls[0]![2]}`],
      ]),
    );
    expect(inCheck(el, "[data-test=cancel]")).toBeNull();
    const bottom = () => inCheck<HTMLElement & { error: string }>(el, "wt-form-actions")!.error;
    expect(bottom()).toBe(
      "This backup file isn't the one you reviewed, or it changed after you reviewed it, so nothing was restored. Check this backup's details again before you restore it.",
    );
    expect(requests).toEqual([]);

    expect(inCheck(el, "[data-test=restore]")).toBeNull();
    inCheck(el, "[data-test=main]")!.click();
    await check.updateComplete;
    for (const id of ["newer", "alone"])
      expect(inCheck<HTMLInputElement>(el, `#restore-before-${id}`)!.checked).toBe(false);
    await tickAll(el);
    inCheck(el, "[data-test=restore]")!.click();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]!.selectedSourceId).toBe("swapped-copy");
    expect(stageRecovery).toHaveBeenCalledTimes(2);

    inCheck(el, "[data-test=cancel]")?.click();
    await vi.waitFor(() => expect(inCheck(el, "[data-test=back]")).not.toBeNull());
    inCheck(el, "[data-test=back]")!.click();
    await check.updateComplete;
    expect(inCheck(el, "[data-test=spare]")).not.toBeNull();
    inCheck(el, "[data-test=back]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=review]")).not.toBeNull());
    await review(el);
    expect(bottom()).toBe("");
  });

  it.each([
    ["the same words", "restore.connection_interrupted", ""],
    ["other words", "restore.something_else", " Request unsuccessful, please try again."],
  ])(
    "a send and the Review after it refused in %s say each sentence once above Review backup",
    async (_, code, second) => {
      const words =
        "The connection to the box was lost before this step finished. Check that the box is switched on and connected to the network, then try again.";
      const { api, previewRestore } = fakeFileRestoreApi();
      previewRestore.mockRejectedValueOnce({ code });
      stubRestoreDrives(DRIVE_BACKUP);
      const { el } = await mountWidget<SetupRestoreScreen>("setup-restore-screen", {
        api,
        errorMessage: words,
        request: {
          file: BACKUP,
          masterKey: KEY,
          selectedSourceId: RESTORABLE_PREVIEW.sourceId,
          oldBoxGone: false,
        },
      });
      await vi.waitFor(() => expect(copyOf(el).reviewRefusal).not.toBe(""));
      await el.updateComplete;
      expect(await bottomOf(el)).toBe(words + second);
    },
  );

  it("Cancel stages nothing more when the box then says it lost the copy", async () => {
    const { el, requests, stageRecovery, prepareRecovery } = await mountFile();
    const answer = held<never>();
    prepareRecovery.mockImplementationOnce(() => answer.promise);
    await review(el);
    await tickAll(el);
    inCheck(el, "[data-test=restore]")!.click();
    await vi.waitFor(() => expect(prepareRecovery).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(inCheck(el, "[data-test=cancel]")).not.toBeNull());
    inCheck(el, "[data-test=cancel]")!.click();
    await vi.waitFor(() => expect(inCheck(el, "[data-test=restore]")).not.toBeNull());
    answer.reject({ code: "restore.staged_copy_missing" });
    await settle();
    expect(stageRecovery).toHaveBeenCalledOnce();
    expect(prepareRecovery).toHaveBeenCalledOnce();
    expect(requests).toEqual([]);
  });

  it("Cancel while uploading a lost copy sends no clock request for the new upload", async () => {
    const { el, requests, stageRecovery, prepareRecovery } = await mountFile();
    prepareRecovery.mockRejectedValueOnce({ code: "restore.staged_copy_missing" });
    await review(el);
    await tickAll(el);
    const upload = held<{ stagedId: string }>();
    stageRecovery
      .mockResolvedValueOnce({ stagedId: "lost" })
      .mockImplementationOnce(() => upload.promise);
    inCheck(el, "[data-test=restore]")!.click();
    await vi.waitFor(() => expect(stageRecovery).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(inCheck(el, "[data-test=cancel]")).not.toBeNull());
    inCheck(el, "[data-test=cancel]")!.click();
    await vi.waitFor(() => expect(inCheck(el, "[data-test=restore]")).not.toBeNull());
    upload.resolve({ stagedId: "late-copy" });
    await settle();
    expect(prepareRecovery).toHaveBeenCalledOnce();
    expect(prepareRecovery.mock.calls[0]![0]).toEqual({ kind: "staged", stagedId: "lost" });
    expect(requests).toEqual([]);
  });

  it.each([
    ["names the key it expects", { keyName: "2026-12-01 · QF7M" }],
    ["names no key", {}],
  ])(
    "the box refusing the page's master key while it counts down asks for the other key on the check page when it %s",
    async (_, params) => {
      const { el, requests, prepareRecovery } = await mountFile();
      prepareRecovery.mockImplementation(async () => {
        throw { code: "promotion.break_glass_invalid", params };
      });
      await review(el);
      await tickAll(el);
      inCheck(el, "[data-test=restore]")!.click();
      await vi.waitFor(() => expect(inCheck(el, "[data-test=other-key]")).not.toBeNull());
      await el.updateComplete;
      expect(words(inCheck(el, "h1"))).toBe("Restore this backup?");
      expect(q(el, "[data-test=file]")).toBeNull();
      expect(q(el, "[data-test=master-key]")).toBeNull();
      expect(requests).toEqual([]);
    },
  );
});

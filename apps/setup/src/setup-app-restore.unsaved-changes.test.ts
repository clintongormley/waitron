import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, leaveCoordinatorFor } from "@waitron/ui";
import { SetupApp, type Screen } from "./setup-app.js";
import type { DriveBackupList, SetupApi } from "./api/client.js";
import type { SetupDriveBackups } from "./widgets/drive-backups.js";
import type { SetupRestoreScreen } from "./screens/restore-screen.js";
import type { WtUnsavedChanges } from "@waitron/ui/src/components/wt-unsaved-changes.js";
import {
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  chooseDriveFile,
  cleanupWidgets,
  driveChoice,
  fakeDriveList,
  mountWidget,
  REVIEWED_CREDENTIALS,
  RESTORABLE_PREVIEW,
  confirmCheckPage,
  fakeFileRestoreApi,
  typeMasterKey,
} from "./widgets/test-helpers.js";
import { setLocale, t } from "./i18n/t.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
const warning = (el: SetupApp) =>
  el.shadowRoot!.querySelector<WtUnsavedChanges>("wt-unsaved-changes")!;
const screen = (el: SetupApp) => (el as unknown as { screen: Screen }).screen;
const q = <T extends HTMLElement>(form: SetupRestoreScreen, selector: string) =>
  form.shadowRoot!.querySelector<T>(selector)!;
const KEY = REVIEWED_CREDENTIALS.nodeRecoverySecret;
/** The master-key field's own text input. */
const keyInput = (form: SetupRestoreScreen) =>
  q(form, "[data-test=master-key]")
    .shadowRoot!.querySelector('wt-input[name="master-key"]')!
    .shadowRoot!.querySelector("input")!;
const keyValue = (form: SetupRestoreScreen) => keyInput(form).value;
/** The file the drive list shows as chosen. */
const chosen = (form: SetupRestoreScreen) => q<SetupDriveBackups>(form, "[data-test=file]").file;
const backup = driveChoice(OLDER_DRIVE_BACKUP);
async function mount(
  listRestoreDrives: () => Promise<DriveBackupList> = fakeDriveList(),
  answers?: Array<number | "selected">,
) {
  const {
    previewRestore,
    stageRecovery,
    checkRecoverySource,
    prepareRecovery,
    discardStagedRecovery,
  } = fakeFileRestoreApi({ answers });
  const box = {
    previewRestore,
    stageRecovery,
    checkRecoverySource,
    prepareRecovery,
    discardStagedRecovery,
  };
  const api = {
    ...box,
    listRestoreDrives,
    uploadedBackup: vi.fn().mockResolvedValue(null),
    firstSetupStatus: vi.fn().mockResolvedValue({ claimed: false }),
    firstSetupOfferings: vi.fn().mockResolvedValue({ modules: [] }),
    getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: false }),
    getStatus: vi.fn().mockResolvedValue({ environment: "preproduction", needs: ["venue"] }),
    restore: vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true }),
  } as unknown as SetupApi;
  const { el, host } = await mountWidget<SetupApp>("setup-app", { api });
  await vi.waitFor(() => expect(screen(el)).toBe("mode"));
  Object.assign(el, { screen: "restore" });
  await el.updateComplete;
  const form = el.shadowRoot!.querySelector<SetupRestoreScreen>("setup-restore-screen")!;
  await form.updateComplete;
  return { el, form, host, api };
}
async function edit(form: SetupRestoreScreen, field: string) {
  if (field === "file") {
    chooseDriveFile(form, backup);
  } else {
    await typeMasterKey(form, KEY);
  }
  await form.updateComplete;
}
function back(form: SetupRestoreScreen, destination = "back") {
  q(form, `[data-test=${destination}]`).click();
}
async function choose(el: SetupApp, decision: "keep" | "discard") {
  warning(el).dispatchEvent(
    new CustomEvent("wt-unsaved-choice", { detail: { decision }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
async function fill(form: SetupRestoreScreen) {
  await edit(form, "file");
  await edit(form, "master-key");
}

/** What the module's entry sends once the fake box has chosen the minute. */
const SELECTED_INPUT = {
  allocation: {
    installationIdentity: "0CRHE",
    series: [{ code: "A-0CRHE", purpose: "standard" }],
  },
};

describe("setup archive restore unsaved changes", () => {
  it("leaving during the countdown asks once", async () => {
    const { el, form, api } = await mount(fakeDriveList(OLDER_DRIVE_BACKUP), [92_000]);
    await fill(form);
    await confirmCheckPage(form);
    const copy = form.shadowRoot!.querySelector("setup-recovery-copy")!;
    const heading = () =>
      copy.shadowRoot!.querySelector("setup-restore-check")?.shadowRoot!.querySelector("h1")
        ?.textContent;
    await vi.waitFor(() => expect(heading()).toBe("Getting ready to restore"));
    form.dispatchEvent(
      new CustomEvent("setup-goto", { detail: { screen: "role" }, bubbles: true, composed: true }),
    );
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "keep");
    await el.updateComplete;
    expect(screen(el)).toBe("restore");
    expect(heading()).toBe("Getting ready to restore");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(warning(el).open).toBe(false);
    form.dispatchEvent(
      new CustomEvent("setup-goto", { detail: { screen: "role" }, bubbles: true, composed: true }),
    );
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "discard");
    await expect.poll(() => screen(el)).toBe("role");
    expect(warning(el).open).toBe(false);
    expect(api.restore).not.toHaveBeenCalled();
    expect(unload()).toBe(false);
  });

  it.each(["file", "master-key"])(
    "Back preserves edited %s until Discard, restoring only the child",
    async (field) => {
      const { el, form } = await mount();
      form.dispatchEvent(
        new CustomEvent("setup-patch", {
          detail: { patch: { admin: { email: "root@example.test" } } },
          bubbles: true,
          composed: true,
        }),
      );
      await edit(form, field);
      back(form);
      await expect.poll(() => warning(el).open).toBe(true);
      expect(screen(el)).toBe("restore");
      await choose(el, "keep");
      if (field === "file") expect(chosen(form)).toEqual(backup);
      else expect(keyValue(form)).toBe(KEY);
      back(form);
      await expect.poll(() => warning(el).open).toBe(true);
      await choose(el, "discard");
      await expect.poll(() => screen(el)).toBe("role");
      expect(chosen(form)).toBeUndefined();
      expect(keyValue(form)).toBe("");
      expect(leaveCoordinatorFor(el)!.isDirty([el])).toBe(true);
    },
  );
  it("Cloud recovery navigation preserves the archive form on Keep", async () => {
    const { el, form } = await mount();
    await fill(form);
    back(form, "cloud-restore");
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "keep");
    expect(screen(el)).toBe("restore");
    expect(keyValue(form)).toBe(KEY);
    expect(chosen(form)).toEqual(backup);
    back(form, "cloud-restore");
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "discard");
    await expect.poll(() => screen(el)).toBe("cloud-restore");
    expect(unload()).toBe(false);
  });
  it("clean Back is direct", async () => {
    const { el, form } = await mount();
    expect(unload()).toBe(false);
    back(form);
    await expect.poll(() => screen(el)).toBe("role");
    expect(warning(el).open).toBe(false);
  });
  it("reverting all authoring fields clears unload and leaves directly", async () => {
    const { el, form } = await mount();
    await fill(form);
    expect(unload()).toBe(true);
    chooseDriveFile(form, undefined);
    await typeMasterKey(form, "");
    await form.updateComplete;
    expect(unload()).toBe(false);
    back(form);
    await expect.poll(() => screen(el)).toBe("role");
  });
  it("native warning Escape preserves the exact master key and returns focus", async () => {
    const { el, form } = await mount();
    const input = keyInput(form);
    await userEvent.fill(page.elementLocator(input), KEY);
    const button = q(form, "[data-test=back]");
    await userEvent.click(page.elementLocator(button));
    await expect.poll(() => warning(el).open).toBe(true);
    const modal = warning(el).shadowRoot!.querySelector("wt-modal")!;
    await modal.updateComplete;
    await expect.poll(() => modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    const closed = new Promise((resolve) =>
      warning(el)
        .shadowRoot!.querySelector("wt-modal")!
        .addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await expect.poll(() => warning(el).open).toBe(false);
    expect(input.value).toBe(KEY);
    expect(screen(el)).toBe("restore");
    await expect.poll(() => form.shadowRoot!.activeElement).toBe(button);
  });
  it("Restore sends the existing exact arguments directly and success releases unload", async () => {
    const { el, form, api } = await mount();
    await fill(form);
    expect(unload()).toBe(true);
    await confirmCheckPage(form);
    await expect.poll(() => screen(el)).toBe("done");
    const [eventId] = vi.mocked(api.stageRecovery).mock.calls.map(([, , event]) => event);
    expect(api.restore).toHaveBeenCalledExactlyOnceWith(
      backup,
      KEY,
      RESTORABLE_PREVIEW.sourceId,
      false,
      {
        recoveryOperation: {
          binding: {
            module: "fiscal-verifactu",
            action: "restore",
            eventId,
            sourceId: RESTORABLE_PREVIEW.sourceId,
            targetNodeId: RESTORABLE_PREVIEW.nodeId,
          },
          input: SELECTED_INPUT,
        },
        nodeRecoverySecret: KEY,
        recoveryContext: {
          selectedSourceId: RESTORABLE_PREVIEW.sourceId,
          oldBoxGone: true,
          soleRecovery: true,
        },
      },
    );
    expect(warning(el).open).toBe(false);
    expect(unload()).toBe(false);
  });
  it.each(["en-GB", "es-ES"])(
    "explains archive capacity without blaming the backup (%s)",
    async (locale) => {
      const { el, form, api } = await mount();
      setLocale(locale);
      vi.mocked(api.restore).mockRejectedValue({ code: "restore.archive_resource_limit" });
      await fill(form);
      await confirmCheckPage(form);
      await expect
        .poll(
          () =>
            el.shadowRoot!.querySelector<SetupRestoreScreen>("setup-restore-screen")?.errorMessage,
        )
        .toBeDefined();
      expect(
        el.shadowRoot!.querySelector<SetupRestoreScreen>("setup-restore-screen")?.errorMessage,
      ).toBe(t("shell.restore.space"));
      expect(screen(el)).toBe("restore");
      expect(unload()).toBe(true);
    },
  );
  it.each(["invalid", "unsupported"])("explains a %s manifest refusal", async (reason) => {
    const { el, form, api } = await mount();
    vi.mocked(api.restore).mockRejectedValue({
      code: "restore.manifest_invalid",
      params: { reason },
    });
    await fill(form);
    await confirmCheckPage(form);
    await expect
      .poll(
        () =>
          el.shadowRoot!.querySelector<SetupRestoreScreen>("setup-restore-screen")?.errorMessage,
      )
      .toBe(
        reason === "unsupported"
          ? "This backup uses a format that this version of Waitron can't restore. Choose another backup."
          : "This backup's list of contents is damaged or incomplete, so this backup can't be restored. Choose another backup.",
      );
  });
  it("a refused request remains protected against the original empty form", async () => {
    const { el, form, api } = await mount(fakeDriveList(DRIVE_BACKUP, OLDER_DRIVE_BACKUP));
    vi.mocked(api.restore).mockRejectedValue({ code: "restore.copy_changed" });
    await fill(form);
    await confirmCheckPage(form);
    await expect.poll(() => screen(el)).toBe("restore");
    await expect
      .poll(
        () =>
          el.shadowRoot!.querySelector<SetupRestoreScreen>("setup-restore-screen")?.request?.file,
      )
      .toEqual(backup);
    const returned = el.shadowRoot!.querySelector<SetupRestoreScreen>("setup-restore-screen")!;
    const check = () =>
      returned
        .shadowRoot!.querySelector("setup-recovery-copy")!
        .shadowRoot!.querySelector<HTMLElement>("setup-restore-check");
    await expect.poll(check).not.toBeNull();
    expect(unload()).toBe(true);
    check()!.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
    await expect
      .poll(() => returned.shadowRoot!.querySelector("[data-test=review]"))
      .not.toBeNull();
    await returned.updateComplete;
    expect(unload()).toBe(true);
    expect(keyValue(returned)).toBe(KEY);
    expect(chosen(returned)).toEqual(backup);
    back(returned);
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "keep");
    expect(keyValue(returned)).toBe(KEY);
  });
  it("invalid submission retains and protects typed credentials", async () => {
    const { el, form, api } = await mount();
    await edit(form, "master-key");
    q(form, "[data-test=review]").click();
    await form.updateComplete;
    expect(api.previewRestore).not.toHaveBeenCalled();
    expect(api.restore).not.toHaveBeenCalled();
    back(form);
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "keep");
    expect(keyValue(form)).toBe(KEY);
  });
  it("editing during a question invalidates its old Discard", async () => {
    const { el, form } = await mount();
    await edit(form, "master-key");
    back(form);
    await expect.poll(() => warning(el).open).toBe(true);
    await edit(form, "file");
    await expect.poll(() => warning(el).open).toBe(false);
    await choose(el, "discard");
    expect(screen(el)).toBe("restore");
    expect(keyValue(form)).toBe(KEY);
    expect(unload()).toBe(true);
  });
  it("disconnect removes unload and reconnect restores the retained dirty draft, less the master key", async () => {
    const { el, form, host } = await mount();
    await fill(form);
    expect(unload()).toBe(true);
    el.remove();
    expect(unload()).toBe(false);
    host.append(el);
    await el.updateComplete;
    // The master-key field forgets its key whenever it leaves the page, and says so to the form.
    expect(keyValue(form)).toBe("");
    expect(chosen(form)).toEqual(backup);
    expect(unload()).toBe(true);
    q(form, "[data-test=review]").click();
    await form.updateComplete;
    expect(q<HTMLElement & { error: string }>(form, "[data-test=master-key]").error).toBe(
      EMPTY_REQUIRED,
    );
  });
  it.each(["success", "refusal"])(
    "a departed restore %s cannot replace a new form",
    async (result) => {
      const { el, form, api } = await mount();
      let resolve!: () => void;
      let reject!: (error: unknown) => void;
      vi.mocked(api.restore).mockReturnValue(
        new Promise<Awaited<ReturnType<SetupApi["restore"]>>>((yes, no) => {
          resolve = () => yes({ restoreStaged: true, restarting: true });
          reject = no;
        }),
      );
      await fill(form);
      await confirmCheckPage(form);
      await expect.poll(() => screen(el)).toBe("provisioning");
      Object.assign(el, { screen: "restore" });
      await el.updateComplete;
      const replacement = el.shadowRoot!.querySelector<SetupRestoreScreen>("setup-restore-screen")!;
      await replacement.updateComplete;
      await edit(replacement, "master-key");
      if (result === "success") resolve();
      else reject({ code: "restore.copy_changed" });
      await new Promise((done) => setTimeout(done, 20));
      await el.updateComplete;
      expect(screen(el)).toBe("restore");
      expect(el.shadowRoot!.querySelector("setup-restore-screen")).toBe(replacement);
      expect(replacement.request).toBeUndefined();
      expect(replacement.errorMessage).toBeUndefined();
      expect(keyValue(replacement)).toBe(KEY);
      expect(unload()).toBe(true);
    },
  );

  it.each(["success", "refusal"])(
    "a previous connection's restore %s cannot overwrite the reconnected wizard",
    async (result) => {
      const { el, form, host, api } = await mount();
      let resolve!: () => void;
      let reject!: (error: unknown) => void;
      vi.mocked(api.restore).mockReturnValue(
        new Promise<Awaited<ReturnType<SetupApi["restore"]>>>((yes, no) => {
          resolve = () => yes({ restoreStaged: true, restarting: true });
          reject = no;
        }),
      );
      await fill(form);
      await confirmCheckPage(form);
      await expect.poll(() => screen(el)).toBe("provisioning");
      el.remove();
      host.append(el);
      await el.updateComplete;
      const retained = el.shadowRoot!.querySelector("setup-provisioning-screen");
      if (result === "success") resolve();
      else reject({ code: "restore.copy_changed" });
      await new Promise((done) => setTimeout(done, 20));
      await el.updateComplete;
      expect(screen(el)).toBe("provisioning");
      expect(el.shadowRoot!.querySelector("setup-provisioning-screen")).toBe(retained);
      expect(warning(el).open).toBe(false);
      expect(unload()).toBe(false);
    },
  );
  it("removing only the archive child releases its unload scope", async () => {
    const { el, form } = await mount();
    await fill(form);
    expect(unload()).toBe(true);
    Object.assign(el, { screen: "role" });
    await el.updateComplete;
    expect(form.isConnected).toBe(false);
    expect(unload()).toBe(false);
  });

  it("a partly typed master key is unsaved work", async () => {
    const { el, form } = await mount();
    await typeMasterKey(form, "q");
    await form.updateComplete;
    expect(unload()).toBe(true);
    back(form);
    await expect.poll(() => warning(el).open).toBe(true);
    await choose(el, "keep");
    expect(keyValue(form)).toBe("Q");
  });

  it.each(["success", "refusal"])(
    "an older restore %s cannot complete the newer pending attempt",
    async (result) => {
      const { el, form, api } = await mount();
      let resolveFirst!: () => void;
      let rejectFirst!: (error: unknown) => void;
      let resolveSecond!: () => void;
      vi.mocked(api.restore)
        .mockReturnValueOnce(
          new Promise<Awaited<ReturnType<SetupApi["restore"]>>>((yes, no) => {
            resolveFirst = () => yes({ restoreStaged: true, restarting: true });
            rejectFirst = no;
          }),
        )
        .mockReturnValueOnce(
          new Promise<Awaited<ReturnType<SetupApi["restore"]>>>((yes) => {
            resolveSecond = () => yes({ restoreStaged: true, restarting: true });
          }),
        );
      await fill(form);
      await confirmCheckPage(form);
      await expect.poll(() => screen(el)).toBe("provisioning");
      Object.assign(el, { screen: "restore" });
      await el.updateComplete;
      const second = el.shadowRoot!.querySelector<SetupRestoreScreen>("setup-restore-screen")!;
      await second.updateComplete;
      await fill(second);
      await confirmCheckPage(second);
      await expect.poll(() => screen(el)).toBe("provisioning");
      if (result === "success") resolveFirst();
      else rejectFirst({ code: "restore.copy_changed" });
      await new Promise((done) => setTimeout(done, 20));
      await el.updateComplete;
      expect(screen(el)).toBe("provisioning");
      expect(el.shadowRoot!.querySelector("setup-restore-screen")).toBeNull();
      resolveSecond();
      await expect.poll(() => screen(el)).toBe("done");
      expect(unload()).toBe(false);
    },
  );

  describe("the newest file the list chooses by itself", () => {
    it("leaving straight after the list arrives asks nothing", async () => {
      const { el, form } = await mount(fakeDriveList(DRIVE_BACKUP, OLDER_DRIVE_BACKUP));
      await expect.poll(() => chosen(form)).toEqual(driveChoice(DRIVE_BACKUP));
      expect(unload()).toBe(false);
      back(form);
      await expect.poll(() => screen(el)).toBe("role");
      expect(warning(el).open).toBe(false);
    });

    it.each(["master-key"])(
      "%s edited while the list was being read still counts",
      async (field) => {
        let answer!: (list: DriveBackupList) => void;
        const { el, form } = await mount(
          () => new Promise<DriveBackupList>((resolve) => (answer = resolve)),
        );
        await edit(form, field);
        answer(await fakeDriveList(DRIVE_BACKUP)());
        await expect.poll(() => chosen(form)).toEqual(driveChoice(DRIVE_BACKUP));
        expect(unload()).toBe(true);
        back(form);
        await expect.poll(() => warning(el).open).toBe(true);
        await choose(el, "discard");
        await expect.poll(() => screen(el)).toBe("role");
      },
    );

    it("another file chosen after it is unsaved work", async () => {
      const { el, form } = await mount(fakeDriveList(DRIVE_BACKUP, OLDER_DRIVE_BACKUP));
      await expect.poll(() => chosen(form)).toEqual(driveChoice(DRIVE_BACKUP));
      await edit(form, "file");
      expect(unload()).toBe(true);
      back(form);
      await expect.poll(() => warning(el).open).toBe(true);
    });
  });
});

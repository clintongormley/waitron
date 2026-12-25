import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type {
  BackupDestinationStatus,
  BackupStatusView,
  BackupWriteAnswer,
} from "../api/backup-api.js";
import "./backup-screen.js";
import type { BackupScreen } from "./backup-screen.js";
import type { RecoveryPackCard } from "./recovery-pack-card.js";

afterEach(cleanupWidgets);

const testAddress = location.href;
beforeEach(() => history.replaceState(null, "", "/backup/view/scheduled"));
afterEach(() => history.replaceState(null, "", testAddress));

const NAMESPACE = "waitron/";

const quiet: BackupDestinationStatus = {
  id: "primary",
  lastBackupAt: null,
  ageSeconds: null,
  stale: false,
  readErrorCode: null,
  storedUnderCurrentKey: false,
  uploadErrorCode: null,
  pruneErrorCode: null,
};

const TWO: BackupStatusView = {
  enabled: true,
  isPrimary: true,

  revision: "6f1c2a43-8a49-4d0f-9b51-4d4f4c7c2a10",
  storedDisabled: false,
  loadErrorCode: null,
  destinations: [
    { id: "primary", kind: "local-fs", dir: "/mnt/usb/waitron" },
    {
      id: "bucket",
      kind: "s3",
      endpoint: null,
      region: "eu-north-1",
      bucket: "owner-bucket",
      prefix: "waitron",
      accessKeyId: "AKIAOWNER",
      namespace: NAMESPACE,
      credentialPresent: true,
    },
  ],
  schedule: { kind: "wall-clock", days: "daily", at: "auto" },
  retention: { count: 7, days: 30 },
  keyFingerprint: "ab12cd34",
  backupStatus: {
    configured: true,
    destinations: [
      { ...quiet, id: "primary" },
      { ...quiet, id: "bucket" },
    ],
  },
  archiveUnderCurrentKey: false,
  recoveryKeySet: true,
  recoveryKeyTooShort: false,
};

const LOCAL_ONLY: BackupStatusView = {
  ...TWO,
  destinations: [TWO.destinations[0]!],
  backupStatus: { configured: true, destinations: [{ ...quiet, id: "primary" }] },
};

function withOutcomes(
  primary: Partial<BackupDestinationStatus>,
  bucket: Partial<BackupDestinationStatus>,
): BackupStatusView {
  return {
    ...TWO,
    backupStatus: {
      configured: true,
      destinations: [
        { ...quiet, id: "primary", ...primary },
        { ...quiet, id: "bucket", ...bucket },
      ],
    },
  };
}

function stubApi(status: BackupStatusView, overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    getBackupStatus: vi.fn().mockResolvedValue(status),
    applyBackup: vi.fn().mockResolvedValue(status),
    rotateBackupKey: vi.fn().mockResolvedValue(status),
    getStreamSettings: vi.fn().mockResolvedValue({
      isPrimary: true,
      configured: false,
      bucket: null,
      status: { state: "off" },
      recoveryKeySet: false,
      keyFingerprint: null,
    }),
    liveData: new LiveData(),
    ...overrides,
  } as unknown as DashboardApi;
}

const q = (el: BackupScreen, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);

async function mount(status: BackupStatusView, overrides: Partial<DashboardApi> = {}) {
  const api = stubApi(status, overrides);
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
    api,
    onboardingIntent: "live",
  });
  await vi.waitFor(() => expect(q(el, "[data-test=status]")).not.toBeNull());
  await el.updateComplete;
  return { el, api };
}

function row(el: BackupScreen, id: string): HTMLElement {
  const found = q(el, `[data-test=destination-row][data-destination="${id}"]`);
  expect(found, `a status row for ${id}`).not.toBeNull();
  return found!;
}

const text = (node: HTMLElement) => node.textContent ?? "";

describe("what each destination did", () => {
  it("lists the local folder and the bucket on rows of their own, labelled on the box and off it", async () => {
    const { el } = await mount(TWO);
    const local = row(el, "primary");
    const bucket = row(el, "bucket");
    expect(local.dataset.place).toBe("local");
    expect(bucket.dataset.place).toBe("off-box");
    expect(text(local)).toContain(t("backup.destination.local"));
    expect(text(local)).toContain("/mnt/usb/waitron");
    expect(text(bucket)).toContain(t("backup.destination.off_box"));
    expect(text(bucket)).toContain(`owner-bucket/${NAMESPACE}`);
    expect(text(local)).not.toContain("owner-bucket");
  });

  it("says the bucket's upload failed while the local folder stored one, and claims no off-box success", async () => {
    const { el } = await mount({
      ...withOutcomes(
        { storedUnderCurrentKey: true, lastBackupAt: "2026-10-12T02:00:00Z", ageSeconds: 60 },
        { uploadErrorCode: "storage.upload_failed" },
      ),
      archiveUnderCurrentKey: true,
    });
    const local = row(el, "primary");
    const bucket = row(el, "bucket");
    expect(text(local)).toContain(t("backup.destination.stored"));
    expect(text(bucket)).toContain(t("backup.destination.failed"));
    expect(text(bucket)).toContain(codeMessage("storage.upload_failed"));
    expect(text(bucket)).not.toContain(t("backup.destination.stored"));
    expect(text(bucket)).not.toContain(t("backup.status.fresh"));
  });

  it("says the bucket failed when a later upload failed after an earlier one was stored", async () => {
    const { el } = await mount(
      withOutcomes(
        {},
        {
          storedUnderCurrentKey: true,
          uploadErrorCode: "storage.upload_failed",
          lastBackupAt: "2026-10-12T02:00:00Z",
          ageSeconds: 60,
        },
      ),
    );
    const bucket = row(el, "bucket");
    expect(text(bucket)).toContain(t("backup.destination.failed"));
    expect(text(bucket)).not.toContain(t("backup.destination.stored"));
  });

  it("does not call a failed bucket up to date because its last stored backup is recent", async () => {
    const { el } = await mount(
      withOutcomes(
        {},
        {
          uploadErrorCode: "storage.upload_failed",
          lastBackupAt: "2026-10-12T02:00:00Z",
          ageSeconds: 60,
          stale: false,
        },
      ),
    );
    const bucket = row(el, "bucket");
    expect(text(bucket)).toContain(t("backup.destination.failed"));
    expect(text(bucket)).not.toContain(t("backup.status.fresh"));
  });

  it("does not call a bucket stored because another destination stored one", async () => {
    const { el } = await mount({
      ...withOutcomes({ storedUnderCurrentKey: true }, {}),
      archiveUnderCurrentKey: true,
    });
    expect(text(row(el, "bucket"))).not.toContain(t("backup.destination.stored"));
  });

  it("says a destination that could not be listed could not be checked, not that nothing has run", async () => {
    const { el } = await mount(
      withOutcomes({}, { readErrorCode: "storage.unreachable", stale: true }),
    );
    const bucket = row(el, "bucket");
    expect(text(bucket)).toContain(t("backup.destination.unreadable"));
    expect(text(bucket)).not.toContain(t("backup.status.never"));
    expect(text(row(el, "primary"))).toContain(t("backup.status.never"));
  });

  it("shows a destination whose old backups could not be removed", async () => {
    const { el } = await mount(
      withOutcomes(
        {},
        {
          storedUnderCurrentKey: true,
          lastBackupAt: "2026-10-12T02:00:00Z",
          pruneErrorCode: "storage.delete_failed",
        },
      ),
    );
    const bucket = row(el, "bucket");
    expect(text(bucket)).toContain(t("backup.destination.prune_failed"));
    expect(text(bucket)).toContain(codeMessage("storage.delete_failed"));
    expect(text(row(el, "primary"))).not.toContain(t("backup.destination.prune_failed"));
  });

  it("says archives are off because the saved settings can't be used, and why", async () => {
    const { el } = await mount({
      ...TWO,
      enabled: false,
      loadErrorCode: "backup.archive_settings_invalid",
      backupStatus: { configured: false, loadErrorCode: "backup.archive_settings_invalid" },
    });
    const status = text(q(el, "[data-test=status]")!);
    expect(text(q(el, "[data-test=load-failed]")!)).toContain(t("backup.status.load_failed"));
    expect(status).toContain(codeMessage("backup.archive_settings_invalid"));
  });

  it("reads a stored-off record as switched off, still naming the saved destination", async () => {
    const { el } = await mount({
      ...LOCAL_ONLY,
      enabled: false,
      storedDisabled: true,
      backupStatus: { configured: false },
    });
    const status = text(q(el, "[data-test=status]")!);
    expect(status).toContain(t("backup.status.stored_off"));
    expect(text(row(el, "primary"))).toContain("/mnt/usb/waitron");
  });
});

describe("a write whose reload failed", () => {
  const reloadFailed = (status: BackupStatusView): BackupWriteAnswer => ({
    ...status,
    reloadErrorCode: "backup.archive_settings_invalid",
  });

  it("closes the editor, keeps the saved draft, and says the box could not load the settings", async () => {
    const { el, api } = await mount(LOCAL_ONLY, {
      applyBackup: vi.fn().mockResolvedValue(reloadFailed(LOCAL_ONLY)),
    });
    q(el, "[data-test=edit-settings]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    q(el, "[data-test=destination]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "/mnt/usb/other" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).toBeNull());
    expect(api.applyBackup).toHaveBeenCalledOnce();
    const notice = q(el, "[data-test=reload-failed]");
    expect(notice).not.toBeNull();
    expect(notice!.querySelector("[data-error]")).not.toBeNull();
    expect(notice!.nextElementSibling).toBe(q(el, "[data-test=edit-settings]"));
    expect(text(notice!)).toContain(t("backup.reload_failed_after_save"));
    expect(text(notice!)).toContain(codeMessage("backup.archive_settings_invalid"));
    expect(q(el, "[role=alert]:not([data-test=reload-failed] *)")).toBeNull();
    expect(q(el, "[data-test=edit-settings]")).not.toBeNull();
  });

  it("after a first Apply, does not offer Apply again", async () => {
    const off: BackupStatusView = {
      ...LOCAL_ONLY,
      enabled: false,

      revision: null,
      destinations: [],
      backupStatus: { configured: false },
    };
    const { el, api } = await mount(off, {
      applyBackup: vi.fn().mockResolvedValue(reloadFailed({ ...LOCAL_ONLY })),
    });
    await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
    q(el, "[data-test=destination]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "/mnt/usb/waitron" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=reload-failed]")).not.toBeNull());
    expect(api.applyBackup).toHaveBeenCalledWith(
      expect.objectContaining({ destinations: [{ kind: "local-fs", dir: "/mnt/usb/waitron" }] }),
    );
    expect(q(el, "[data-test=apply]")).toBeNull();
    expect(q(el, "[role=alert]:not([data-test=reload-failed] *)")).toBeNull();
  });

  it("when the saved settings can't be used, shows no refusal and leaves Apply quiet", async () => {
    const off: BackupStatusView = {
      ...LOCAL_ONLY,
      enabled: false,

      revision: null,
      destinations: [],
      backupStatus: { configured: false },
    };
    const unusable: BackupWriteAnswer = {
      ...off,
      loadErrorCode: "backup.archive_settings_invalid",
      backupStatus: { configured: false, loadErrorCode: "backup.archive_settings_invalid" },
      reloadErrorCode: "backup.archive_settings_invalid",
    };
    const { el } = await mount(off, { applyBackup: vi.fn().mockResolvedValue(unusable) });
    await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
    q(el, "[data-test=destination]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "/mnt/usb/waitron" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=reload-failed]")).not.toBeNull());
    expect(q(el, "[role=alert]:not([data-test=reload-failed] *)")).toBeNull();
    const apply = q(el, "[data-test=apply]") as HTMLElementTagNameMap["wt-button"];
    expect(apply).not.toBeNull();
    await apply.updateComplete;
    expect([apply.variant, apply.disabled]).toEqual(["secondary", true]);
  });

  it("after saving settings that can't be used, closes the editor and leaves Apply quiet with the folder kept", async () => {
    const unusable: BackupWriteAnswer = {
      ...LOCAL_ONLY,
      enabled: false,
      destinations: [],
      loadErrorCode: "backup.archive_settings_invalid",
      backupStatus: { configured: false, loadErrorCode: "backup.archive_settings_invalid" },
      reloadErrorCode: "backup.archive_settings_invalid",
    };
    const { el } = await mount(LOCAL_ONLY, { applyBackup: vi.fn().mockResolvedValue(unusable) });
    q(el, "[data-test=edit-settings]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    q(el, "[data-test=destination]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "/mnt/usb/other" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).toBeNull());
    await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
    expect(q(el, "[role=alert]:not([data-test=reload-failed] *)")).toBeNull();
    const apply = q(el, "[data-test=apply]") as HTMLElementTagNameMap["wt-button"];
    await apply.updateComplete;
    expect([apply.variant, apply.disabled]).toEqual(["secondary", true]);
    expect((q(el, "[data-test=destination]") as HTMLElementTagNameMap["wt-input"]).value).toBe(
      "/mnt/usb/other",
    );
  });
});

const STREAM_BUCKET = {
  endpoint: null,
  region: "eu-north-1",
  bucket: "stream-bucket",
  prefix: "venues",
  accessKeyId: "AKIASTREAM",
};

const STREAM_ON = {
  isPrimary: true,
  configured: true,
  bucket: STREAM_BUCKET,
  status: { state: "streaming" },
  recoveryKeySet: true,
  keyFingerprint: "ab12cd34",
  revision: "11111111-2222-4333-8444-555555555555",
};

const OFF_WITH_KEY: BackupStatusView = {
  ...LOCAL_ONLY,
  enabled: false,

  revision: null,
  destinations: [],
  backupStatus: { configured: false },
};

/** Archives on, stored as the same bucket the stream uses. */
const ON_STREAM_BUCKET: BackupStatusView = {
  ...TWO,
  destinations: [
    {
      id: "bucket",
      kind: "s3",
      ...STREAM_BUCKET,
      namespace: "venues/",
      credentialPresent: true,
    },
  ],
  backupStatus: { configured: true, destinations: [{ ...quiet, id: "bucket" }] },
};

type Combo = HTMLElementTagNameMap["wt-combobox"];
type Field = HTMLElementTagNameMap["wt-input"];
type Button = HTMLElementTagNameMap["wt-button"];
type Switch = HTMLElementTagNameMap["wt-switch"];

const customField = (el: BackupScreen, name: string) =>
  q(el, `wt-input[name=archive-bucket-${name}]`) as Field;

const choice = (el: BackupScreen) => q(el, "wt-combobox[name=archive-destination]") as Combo | null;

async function choose(el: BackupScreen, value: string) {
  const box = choice(el)!;
  box.value = value;
  box.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

const folderSwitch = (el: BackupScreen) =>
  q(el, "wt-switch[data-test=archive-folder-on]") as Switch | null;

async function setFolder(el: BackupScreen, on: boolean) {
  const box = folderSwitch(el)!;
  box.checked = on;
  box.dispatchEvent(
    new CustomEvent("wt-change", { detail: { checked: on }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

async function typeFolder(el: BackupScreen, value: string) {
  q(el, "[data-test=destination]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

async function buttonState(el: BackupScreen, test: string) {
  await el.updateComplete;
  const button = q(el, `[data-test=${test}]`) as Button;
  await button.updateComplete;
  return [button.variant, button.disabled];
}

async function bottomOf(el: BackupScreen, test: string): Promise<string | null> {
  const actions = q(el, `[data-test=${test}]`) as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[role=alert]")?.textContent ?? null;
}

const banner = (el: BackupScreen) =>
  q(el, "[data-error][role=alert]:not([data-test=reload-failed] *)");

async function openConfigure(overrides: Partial<DashboardApi> = {}) {
  const { el, api } = await mount(OFF_WITH_KEY, {
    getStreamSettings: vi.fn().mockResolvedValue(STREAM_ON),
    ...overrides,
  });
  await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
  return { el, api };
}

async function openEdit(status: BackupStatusView, overrides: Partial<DashboardApi> = {}) {
  const { el, api } = await mount(status, {
    getStreamSettings: vi.fn().mockResolvedValue(STREAM_ON),
    ...overrides,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  q(el, "[data-test=edit-settings]")!.click();
  await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
  return { el, api };
}

describe("choosing where backups go", () => {
  it("offers a folder switch and only usable archive bucket choices", async () => {
    const { el } = await openConfigure();
    const folder = folderSwitch(el)!;
    expect(folder.checked).toBe(true);
    expect(folder.label).toBe(t("backup.destination.choice_local"));
    expect(folder.getAttribute("name")).toBe("archive-folder");
    const box = choice(el)!;
    expect(box.label).toBe(t("backup.destination.bucket"));
    expect(box.value).toBe("none");
    expect(box.options.map((o) => o.value)).toEqual(["none", "custom-s3"]);
    expect(box.options[0]!.label).toBe(t("backup.destination.bucket_none"));
  });

  it("names the folder field, marks it required, and hides it when the folder switch is off", async () => {
    const { el } = await openConfigure();
    const folder = q(el, "[data-test=destination]") as Field;
    expect(folder.getAttribute("name")).toBe("backup-folder");
    expect(folder.required).toBe(true);
    await setFolder(el, false);
    expect(q(el, "[data-test=destination]")).toBeNull();
  });

  it("offers the on-box folder as an example without filling or saving it", async () => {
    const { el, api } = await openConfigure();
    const folder = q(el, "[data-test=destination]") as Field;
    await folder.updateComplete;
    const input = folder.shadowRoot!.querySelector("input")!;
    expect(input.placeholder).toBe("/var/lib/waitron/backups");
    expect(input.value).toBe("");
    expect(await buttonState(el, "apply")).toEqual(["secondary", true]);
    expect(api.applyBackup).not.toHaveBeenCalled();
  });

  it("warns about the disk without repeating the Cloud switch or S3 fields", async () => {
    const previousLocale = currentLocale();
    setLocale("en-GB");
    try {
      const { el } = await mount({ ...OFF_WITH_KEY, cloudBackups: "available" });
      await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
      expect(el.shadowRoot!.textContent).toContain(
        "Copies saved on this box’s disk are lost if that disk fails.",
      );
      expect(q(el, "[data-test=archive-cloud]")).not.toBeNull();
      expect
        .soft(el.shadowRoot!.textContent)
        .not.toContain("Uses this box’s Waitron Cloud connection.");
      await choose(el, "custom-s3");
      expect(customField(el, "region")).not.toBeNull();
      expect(el.shadowRoot!.textContent).not.toContain(
        "Enter the bucket name, region, access key ID and secret access key from your S3 provider.",
      );
    } finally {
      setLocale(previousLocale);
    }
  });

  it("Apply opens quiet, wakes on a choice change, and quiets when changed back; a forced press while unchanged sends nothing", async () => {
    const { el, api } = await openConfigure();
    expect(await buttonState(el, "apply")).toEqual(["secondary", true]);
    await choose(el, "custom-s3");
    expect(await buttonState(el, "apply")).toEqual(["primary", false]);
    await choose(el, "none");
    expect(await buttonState(el, "apply")).toEqual(["secondary", true]);
    q(el, "[data-test=apply]")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.applyBackup).not.toHaveBeenCalled();
  });

  it("turns off autocorrect, the capital first letter and spellcheck on the folder and every bucket setting", async () => {
    const { el } = await openConfigure();
    await choose(el, "custom-s3");
    const fields = [
      q(el, "[data-test=destination]") as Field,
      ...["endpoint", "region", "name", "prefix", "access-key-id", "secret-access-key"].map(
        (name) => customField(el, name),
      ),
    ];
    for (const field of fields) {
      await field.updateComplete;
      const input = field.shadowRoot!.querySelector("input")!;
      expect(
        ["autocapitalize", "autocorrect", "spellcheck"].map((name) => input.getAttribute(name)),
      ).toEqual(["none", "off", "false"]);
    }
  });

  it("a saved bucket opens as custom fields with Save quiet", async () => {
    const { el } = await openEdit(ON_STREAM_BUCKET);
    expect(choice(el)!.value).toBe("custom-s3");
    expect(await buttonState(el, "save-settings")).toEqual(["secondary", true]);
  });

  it("a stored bucket that is not the bucket copy's opens on another bucket, its settings filled in", async () => {
    const { el } = await openEdit(ON_STREAM_BUCKET, {
      getStreamSettings: vi.fn().mockResolvedValue({
        ...STREAM_ON,
        bucket: { ...STREAM_BUCKET, accessKeyId: "AKIAOTHER" },
      }),
    });
    expect(choice(el)!.value).toBe("custom-s3");
    expect(customField(el, "access-key-id").value).toBe("AKIASTREAM");
    expect(customField(el, "secret-access-key").value).toBe("");
  });

  it("turning the folder on beside a stored bucket is a change", async () => {
    const { el } = await openEdit(ON_STREAM_BUCKET);
    await setFolder(el, true);
    expect(await buttonState(el, "save-settings")).toEqual(["primary", false]);
  });

  it("after a refused folder, choosing a custom bucket keeps the fix-the-fields sentence until the folder changes", async () => {
    const { el } = await openEdit(LOCAL_ONLY, {
      applyBackup: vi
        .fn()
        .mockRejectedValue({ code: "backup.request_invalid", params: { field: "dir" } }),
    });
    await typeFolder(el, "/mnt/usb\tother");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el, "settings-actions")).toBe("1 field is not valid."),
    );
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    expect(await bottomOf(el, "settings-actions")).toBe("1 field is not valid.");
    await typeFolder(el, "/mnt/usb/other");
    expect(await bottomOf(el, "settings-actions")).toBeNull();
  });

  it("an empty folder is held by the form's own check: the field says why, no request goes", async () => {
    const { el, api } = await openEdit(LOCAL_ONLY);
    await typeFolder(el, "");
    expect(await buttonState(el, "save-settings")).toEqual(["primary", false]);
    q(el, "[data-test=save-settings]")!.click();
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.applyBackup).not.toHaveBeenCalled();
    expect((q(el, "[data-test=destination]") as Field).error).toBe(
      t("backup.destination.folder_required"),
    );
    expect(await bottomOf(el, "settings-actions")).toBe("1 field is not valid.");
    expect(await buttonState(el, "save-settings")).toEqual(["primary", true]);
    await typeFolder(el, "/mnt/usb/other");
    expect((q(el, "[data-test=destination]") as Field).error).toBe("");
    expect(await buttonState(el, "save-settings")).toEqual(["primary", false]);
  });

  it("a refused folder sits under the folder field with the generic bottom sentence, focus on it, and Save still works", async () => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en");
    const { el } = await openEdit(LOCAL_ONLY, {
      applyBackup: vi
        .fn()
        .mockRejectedValue({ code: "backup.request_invalid", params: { field: "dir" } }),
    });
    await typeFolder(el, "/mnt/usb\tother");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() =>
      expect((q(el, "[data-test=destination]") as Field).error).toBe(
        "The folder path cannot contain tabs, line breaks or other control characters.",
      ),
    );
    expect(await bottomOf(el, "settings-actions")).toBe("1 field is not valid.");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=destination]")),
    );
    expect(await buttonState(el, "save-settings")).toEqual(["primary", false]);
    expect(banner(el)).toBeNull();
  });

  it("a namespace overlap sits in the bottom message, never the page banner, and Apply stays enabled", async () => {
    const { el } = await openConfigure({
      applyBackup: vi.fn().mockRejectedValue({ code: "backup.archive_namespace_overlap" }),
    });
    await setFolder(el, false);
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el, "apply-actions")).toBe(
        codeMessage("backup.archive_namespace_overlap"),
      ),
    );
    expect(banner(el)).toBeNull();
    expect(await buttonState(el, "apply")).toEqual(["primary", false]);
  });

  it("a failed bucket test says why in the bottom message", async () => {
    const { el } = await openConfigure({
      applyBackup: vi
        .fn()
        .mockRejectedValue({ code: "backup.archive_test_failed", params: { reason: "timed_out" } }),
    });
    await setFolder(el, false);
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el, "apply-actions")).toBe(
        `${codeMessage("backup.archive_test_failed")} ${t("backup.archive_test.timed_out")}`,
      ),
    );
    expect(banner(el)).toBeNull();
  });

  it("a passive status read with a new revision during an edit leaves the staged choice alone", async () => {
    const { el, api } = await openEdit(LOCAL_ONLY);
    await choose(el, "custom-s3");
    const reads = vi.mocked(api.getBackupStatus).mock.calls.length;
    vi.mocked(api.getBackupStatus).mockResolvedValue({
      ...ON_STREAM_BUCKET,
      revision: "99999999-2222-4333-8444-555555555555",
    });
    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() =>
      expect(vi.mocked(api.getBackupStatus).mock.calls.length).toBeGreaterThan(reads),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(choice(el)!.value).toBe("custom-s3");
    expect(await buttonState(el, "save-settings")).toEqual(["primary", false]);
    await choose(el, "none");
    expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/usb/waitron");
  });
});

/** Archives on, stored as a folder and the bucket copy's bucket. */
const FOLDER_AND_STREAM: BackupStatusView = {
  ...TWO,
  destinations: [TWO.destinations[0]!, ON_STREAM_BUCKET.destinations[0]!],
};

async function openStoredOff(status: BackupStatusView, overrides: Partial<DashboardApi> = {}) {
  const { el, api } = await mount(
    { ...status, enabled: false, storedDisabled: true },
    { getStreamSettings: vi.fn().mockResolvedValue(STREAM_ON), ...overrides },
  );
  await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
  await settle();
  await el.updateComplete;
  return { el, api };
}

describe("opening a stored folder and bucket", () => {
  it.each([
    ["Edit", openEdit, "save-settings", ["secondary", true]],
    ["turning stored-off settings back on", openStoredOff, "apply", ["primary", false]],
  ] as const)(
    "a stored folder and another bucket open, on %s, with the switch on, the folder and the bucket's fields",
    async (_how, open, action, opening) => {
      const { el } = await open(TWO);
      expect(folderSwitch(el)!.checked).toBe(true);
      expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/usb/waitron");
      expect(choice(el)!.value).toBe("custom-s3");
      expect(customField(el, "region").value).toBe("eu-north-1");
      expect(customField(el, "name").value).toBe("owner-bucket");
      expect(customField(el, "prefix").value).toBe("waitron");
      expect(customField(el, "access-key-id").value).toBe("AKIAOWNER");
      expect(customField(el, "secret-access-key").value).toBe("");
      expect(await buttonState(el, action)).toEqual(opening);
    },
  );

  it.each([
    ["Edit", openEdit, "save-settings", ["secondary", true]],
    ["turning stored-off settings back on", openStoredOff, "apply", ["primary", false]],
  ] as const)(
    "a stored folder and bucket open, on %s, with the switch on and editable bucket fields",
    async (_how, open, action, opening) => {
      const { el } = await open(FOLDER_AND_STREAM);
      expect(folderSwitch(el)!.checked).toBe(true);
      expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/usb/waitron");
      expect(choice(el)!.value).toBe("custom-s3");
      expect(await buttonState(el, action)).toEqual(opening);
    },
  );

  it("a stored bucket alone opens with the folder switch off and that bucket chosen", async () => {
    const { el } = await openEdit(ON_STREAM_BUCKET);
    expect(folderSwitch(el)!.checked).toBe(false);
    expect(q(el, "[data-test=destination]")).toBeNull();
    expect(choice(el)!.value).toBe("custom-s3");
  });

  it("a stored folder alone opens with the switch on and no bucket", async () => {
    const { el } = await openEdit(LOCAL_ONLY);
    expect(folderSwitch(el)!.checked).toBe(true);
    expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/usb/waitron");
    expect(choice(el)!.value).toBe("none");
  });

  it("a stored folder alone opens, on turning stored-off settings back on, with the switch on and no bucket", async () => {
    const { el } = await openStoredOff(LOCAL_ONLY);
    expect(folderSwitch(el)!.checked).toBe(true);
    expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/usb/waitron");
    expect(choice(el)!.value).toBe("none");
  });
});

describe("where a refusal of a folder and a bucket lands", () => {
  it("a refused folder sent beside a bucket sits under the folder, and stays there when the bucket choice changes", async () => {
    const { el } = await openEdit(TWO, {
      applyBackup: vi
        .fn()
        .mockRejectedValue({ code: "backup.request_invalid", params: { field: "dir" } }),
    });
    await typeFolder(el, "/mnt/usb\tother");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() =>
      expect((q(el, "[data-test=destination]") as Field).error).toBe(
        t("backup.destination.folder_refused"),
      ),
    );
    expect(customField(el, "region").error).toBe("");
    await choose(el, "none");
    expect((q(el, "[data-test=destination]") as Field).error).toBe(
      t("backup.destination.folder_refused"),
    );
    expect(await bottomOf(el, "settings-actions")).toBe("1 field is not valid.");
  });

  it.each([
    ["the folder switch", (el: BackupScreen) => setFolder(el, false)],
    ["the folder", (el: BackupScreen) => typeFolder(el, "/mnt/usb/third")],
  ] as const)("a refused folder's message goes once %s changes", async (_what, act) => {
    const { el } = await openEdit(TWO, {
      applyBackup: vi
        .fn()
        .mockRejectedValue({ code: "backup.request_invalid", params: { field: "dir" } }),
    });
    await typeFolder(el, "/mnt/usb\tother");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el, "settings-actions")).toBe("1 field is not valid."),
    );
    await act(el);
    expect(await bottomOf(el, "settings-actions")).toBeNull();
    await setFolder(el, true);
    expect((q(el, "[data-test=destination]") as Field).error).toBe("");
  });

  it("a refused bucket field sent beside a folder sits under that field, not the folder", async () => {
    const { el } = await openEdit(TWO, {
      applyBackup: vi
        .fn()
        .mockRejectedValue({ code: "backup.request_invalid", params: { field: "region" } }),
    });
    await typeCustom(el, "region", "eu-west-9");
    await typeCustom(el, "secret-access-key", "SECRET-1");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(customField(el, "region").error).toBe(t("stream.field.check")));
    expect((q(el, "[data-test=destination]") as Field).error).toBe("");
    expect(await bottomOf(el, "settings-actions")).toBe("1 field is not valid.");
  });

  it("a refusal of the list of destinations itself goes to the bottom message, under no field", async () => {
    const { el } = await openEdit(TWO, {
      applyBackup: vi
        .fn()
        .mockRejectedValue({ code: "backup.request_invalid", params: { field: "destinations" } }),
    });
    await setRetainCount(el, "9");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el, "settings-actions")).toBe(codeMessage("backup.request_invalid")),
    );
    expect((q(el, "[data-test=destination]") as Field).error).toBe("");
    expect(customField(el, "region").error).toBe("");
    expect(banner(el)).toBeNull();
  });
});

/** Archives on, stored as a bucket of the owner's own, not the bucket copy's. */
const ON_CUSTOM: BackupStatusView = {
  ...TWO,
  destinations: [TWO.destinations[1]!],
  backupStatus: { configured: true, destinations: [{ ...quiet, id: "bucket" }] },
};

async function typeCustom(el: BackupScreen, name: string, value: string) {
  customField(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

async function fillCustom(el: BackupScreen, secret: string) {
  await typeCustom(el, "region", "eu-west-3");
  await typeCustom(el, "name", "my-bucket");
  await typeCustom(el, "prefix", "/shop/");
  await typeCustom(el, "access-key-id", "AKIAMINE");
  await typeCustom(el, "secret-access-key", secret);
}

async function setRetainCount(el: BackupScreen, value: string) {
  q(el, "[data-test=retain-count]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("another S3-compatible bucket", () => {
  it.each(["ca-ES", "ca-ES-valencia"])(
    "shows the full endpoint label for off-box storage at 390 px in %s",
    async (locale) => {
      const previousLocale = currentLocale();
      const [width, height] = [innerWidth, innerHeight];
      onTestFinished(async () => {
        setLocale(previousLocale);
        await page.viewport(width, height);
      });
      setLocale(locale);
      await page.viewport(390, 850);
      await expect.poll(() => innerWidth).toBe(390);
      const { el } = await openConfigure();
      await choose(el, "custom-s3");
      const endpoint = customField(el, "endpoint");
      await endpoint.updateComplete;
      const label = endpoint.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
      expect(label.textContent).toContain("Amazon S3");
      expect(label.clientWidth).toBeGreaterThan(0);
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    },
  );

  it("names its fields, marks the required ones, and keeps the secret write-only with a reveal button", async () => {
    const { el } = await openConfigure();
    await choose(el, "custom-s3");
    const names = [...el.shadowRoot!.querySelectorAll<Field>("wt-input")]
      .map((f) => f.getAttribute("name"))
      .filter((n) => n?.startsWith("archive-bucket-"));
    expect(names).toEqual([
      "archive-bucket-endpoint",
      "archive-bucket-region",
      "archive-bucket-name",
      "archive-bucket-prefix",
      "archive-bucket-access-key-id",
      "archive-bucket-secret-access-key",
    ]);
    expect(
      ["endpoint", "region", "name", "prefix", "access-key-id", "secret-access-key"].map(
        (n) => customField(el, n).required,
      ),
    ).toEqual([false, true, true, false, true, true]);
    const secret = customField(el, "secret-access-key");
    expect(secret.type).toBe("password");
    expect(secret.autocomplete).toBe("new-password");
    const reveal = secret.shadowRoot!.querySelector<Button>("wt-button")!;
    expect(reveal.getAttribute("aria-label")).toBe(t("stream.form.show_secret"));
    expect(reveal.querySelector("svg[aria-hidden=true]")).not.toBeNull();
    expect(text(reveal).trim()).toBe("");
    reveal.click();
    await secret.updateComplete;
    expect(customField(el, "secret-access-key").shadowRoot!.querySelector("input")!.type).toBe(
      "text",
    );
  });

  it("shows where in the bucket backups will be stored", async () => {
    const { el } = await openConfigure();
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    expect(text(q(el, "[data-test=custom-location]")!)).toContain("my-bucket/shop/");
    expect(customField(el, "prefix").hint).toBe(t("backup.destination.prefix_hint"));
  });

  it("a first save with no secret is held by the form's own check: the secret is marked, no request goes", async () => {
    const { el, api } = await openConfigure();
    await setFolder(el, false);
    await choose(el, "custom-s3");
    await fillCustom(el, "");
    q(el, "[data-test=apply]")!.click();
    await el.updateComplete;
    await settle();
    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(customField(el, "secret-access-key").error).toBe(
      t("stream.form.secret_access_key_required"),
    );
    expect(await bottomOf(el, "apply-actions")).toBe("1 field is not valid.");
  });

  it("a first save with the required fields empty marks each one, and no request goes", async () => {
    const { el, api } = await openConfigure();
    await setFolder(el, false);
    await choose(el, "custom-s3");
    q(el, "[data-test=apply]")!.click();
    await el.updateComplete;
    await settle();
    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(customField(el, "region").error).toBe(t("stream.form.region_required"));
    expect(customField(el, "name").error).toBe(t("stream.form.bucket_required"));
    expect(customField(el, "access-key-id").error).toBe(t("stream.form.access_key_id_required"));
    expect(customField(el, "endpoint").error).toBe("");
  });

  it.each(["https://user:secret@s3.example.test", "https://s3.example.test#"])(
    "a save with the address %s marks the address, no request goes, and Save waits until it is fixed",
    async (endpoint) => {
      const { el, api } = await openConfigure();
      await setFolder(el, false);
      await choose(el, "custom-s3");
      await fillCustom(el, "SECRET-1");
      await typeCustom(el, "endpoint", endpoint);
      expect(customField(el, "endpoint").error).toBe("");
      q(el, "[data-test=apply]")!.click();
      await el.updateComplete;
      await settle();
      expect(api.applyBackup).not.toHaveBeenCalled();
      expect(customField(el, "endpoint").error).toBe(t("stream.form.endpoint_invalid"));
      expect(await bottomOf(el, "apply-actions")).toBe("1 field is not valid.");
      expect(await buttonState(el, "apply")).toEqual(["primary", true]);
      await typeCustom(el, "endpoint", "https://s3.example.test");
      expect(customField(el, "endpoint").error).toBe("");
      expect(await buttonState(el, "apply")).toEqual(["primary", false]);
    },
  );

  it.each(["https://s3.example.test:9000/path", "HTTPS://S3.EXAMPLE.TEST"])(
    "the address %s is accepted and sent",
    async (endpoint) => {
      const { el, api } = await openConfigure();
      await setFolder(el, false);
      await choose(el, "custom-s3");
      await fillCustom(el, "SECRET-1");
      await typeCustom(el, "endpoint", endpoint);
      q(el, "[data-test=apply]")!.click();
      await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
      expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations[0]).toMatchObject({
        endpoint,
      });
      expect(customField(el, "endpoint").error).toBe("");
    },
  );

  it("sends only this kind's fields, as strings, with the endpoint and folder trimmed of spaces", async () => {
    const { el, api } = await openConfigure();
    await setFolder(el, false);
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    await typeCustom(el, "endpoint", " https://s3.example.test ");
    await typeCustom(el, "prefix", " /shop/ ");
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations).toEqual([
      {
        kind: "custom-s3",
        endpoint: "https://s3.example.test",
        region: "eu-west-3",
        bucket: "my-bucket",
        prefix: "/shop/",
        accessKeyId: "AKIAMINE",
        secretAccessKey: "SECRET-1",
      },
    ]);
  });

  it("bucket fields typed and then left for a folder are not sent", async () => {
    const { el, api } = await openConfigure();
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    await choose(el, "none");
    await typeFolder(el, "/mnt/usb/waitron");
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations).toEqual([
      {
        kind: "local-fs",
        dir: "/mnt/usb/waitron",
      },
    ]);
  });

  it("switching to another choice and back keeps the typed bucket fields", async () => {
    const { el } = await openConfigure();
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    await choose(el, "none");
    await choose(el, "custom-s3");
    expect(customField(el, "region").value).toBe("eu-west-3");
    expect(customField(el, "name").value).toBe("my-bucket");
    expect(customField(el, "secret-access-key").value).toBe("SECRET-1");
  });

  it("a stored bucket opens filled in, with an empty secret whose hint says it is kept, and Save quiet", async () => {
    const { el } = await openEdit(ON_CUSTOM);
    expect(choice(el)!.value).toBe("custom-s3");
    expect(customField(el, "endpoint").value).toBe("");
    expect(customField(el, "region").value).toBe("eu-north-1");
    expect(customField(el, "name").value).toBe("owner-bucket");
    expect(customField(el, "prefix").value).toBe("waitron");
    expect(customField(el, "access-key-id").value).toBe("AKIAOWNER");
    const secret = customField(el, "secret-access-key");
    expect(secret.value).toBe("");
    expect(secret.required).toBe(false);
    expect(secret.hint).toBe(t("backup.destination.secret_keep"));
    expect(await buttonState(el, "save-settings")).toEqual(["secondary", true]);
  });

  it("with the stored bucket unchanged, an empty secret keeps the saved one and the save is sent without it", async () => {
    const { el, api } = await openEdit(ON_CUSTOM);
    await setRetainCount(el, "9");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    const destinations = vi.mocked(api.applyBackup).mock.calls[0]![0].destinations;
    expect(destinations).toEqual([
      {
        kind: "custom-s3",
        region: "eu-north-1",
        bucket: "owner-bucket",
        prefix: "waitron",
        accessKeyId: "AKIAOWNER",
      },
    ]);
  });

  it("a folder spelled with extra slashes is still the stored bucket's folder, so the secret is kept", async () => {
    const { el, api } = await openEdit(ON_CUSTOM);
    await typeCustom(el, "prefix", "/waitron/");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    expect(customField(el, "secret-access-key").error).toBe("");
  });

  it.each([
    ["endpoint", "https://s3.example.test"],
    ["region", "eu-west-1"],
    ["name", "other-bucket"],
    ["prefix", "elsewhere"],
    ["access-key-id", "AKIAOTHER"],
  ])("changing the stored bucket's %s makes the secret required again", async (name, value) => {
    const { el, api } = await openEdit(ON_CUSTOM);
    await typeCustom(el, name, value);
    expect(customField(el, "secret-access-key").required).toBe(true);
    q(el, "[data-test=save-settings]")!.click();
    await el.updateComplete;
    await settle();
    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(customField(el, "secret-access-key").error).toBe(t("backup.destination.secret_needed"));
    expect(await bottomOf(el, "settings-actions")).toBe("1 field is not valid.");
  });

  it("the server asking for the secret puts the refusal under the secret, and Save waits for one", async () => {
    const { el } = await openEdit(ON_CUSTOM, {
      applyBackup: vi.fn().mockRejectedValue({
        code: "backup.request_invalid",
        params: { field: "secretAccessKey" },
      }),
    });
    await setRetainCount(el, "9");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() =>
      expect(customField(el, "secret-access-key").error).toBe(
        t("stream.form.secret_access_key_required"),
      ),
    );
    expect(customField(el, "secret-access-key").required).toBe(true);
    expect(customField(el, "secret-access-key").hint).toBe("");
    expect(await bottomOf(el, "settings-actions")).toBe("1 field is not valid.");
    expect(await buttonState(el, "save-settings")).toEqual(["primary", true]);
    expect(banner(el)).toBeNull();
    await typeCustom(el, "secret-access-key", "SECRET-2");
    expect(customField(el, "secret-access-key").error).toBe("");
    expect(await buttonState(el, "save-settings")).toEqual(["primary", false]);
  });

  it.each([
    ["endpoint", "endpoint", "stream.form.endpoint_invalid"],
    ["region", "region", "stream.field.check"],
    ["bucket", "name", "stream.field.bucket_characters"],
    ["prefix", "prefix", "stream.field.check"],
    ["accessKeyId", "access-key-id", "stream.field.key_characters"],
  ] as const)(
    "the server refusing %s puts the refusal under that field",
    async (field, name, key) => {
      const { el } = await openConfigure({
        applyBackup: vi
          .fn()
          .mockRejectedValue({ code: "backup.request_invalid", params: { field } }),
      });
      await setFolder(el, false);
      await choose(el, "custom-s3");
      await fillCustom(el, "SECRET-1");
      q(el, "[data-test=apply]")!.click();
      await vi.waitFor(() => expect(customField(el, name).error).toBe(t(key)));
      expect(await bottomOf(el, "apply-actions")).toBe("1 field is not valid.");
      expect(await buttonState(el, "apply")).toEqual(["primary", false]);
      expect(banner(el)).toBeNull();
    },
  );

  it("a failed bucket test for another bucket says why in the bottom message", async () => {
    const { el } = await openConfigure({
      applyBackup: vi
        .fn()
        .mockRejectedValue({ code: "backup.archive_test_failed", params: { reason: "timed_out" } }),
    });
    await setFolder(el, false);
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(async () =>
      expect(await bottomOf(el, "apply-actions")).toBe(
        `${codeMessage("backup.archive_test_failed")} ${t("backup.archive_test.timed_out")}`,
      ),
    );
    expect(await buttonState(el, "apply")).toEqual(["primary", false]);
  });

  it("after a save with a new secret the editor closes clean, and reopening shows the secret empty with Save quiet", async () => {
    const { el, api } = await openEdit(ON_CUSTOM);
    await typeCustom(el, "secret-access-key", "SECRET-NEW");
    expect(await buttonState(el, "save-settings")).toEqual(["primary", false]);
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).toBeNull());
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations).toMatchObject([
      {
        secretAccessKey: "SECRET-NEW",
      },
    ]);
    q(el, "[data-test=edit-settings]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    expect(customField(el, "secret-access-key").value).toBe("");
    expect(await buttonState(el, "save-settings")).toEqual(["secondary", true]);
  });

  it("leaving the screen forgets a typed secret, but not the other bucket fields", async () => {
    const { el } = await openConfigure();
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    const parent = el.parentNode!;
    el.remove();
    parent.appendChild(el);
    await vi.waitFor(() => expect(customField(el, "secret-access-key")).not.toBeNull());
    await el.updateComplete;
    expect(customField(el, "secret-access-key").value).toBe("");
    expect(customField(el, "name").value).toBe("my-bucket");
  });

  it("a save that leaves another change staged clears the secret from the field", async () => {
    let answer!: (value: BackupWriteAnswer) => void;
    const { el } = await openEdit(ON_CUSTOM, {
      applyBackup: vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve))),
    });
    await typeCustom(el, "secret-access-key", "SECRET-NEW");
    q(el, "[data-test=save-settings]")!.click();
    await settle();
    await setRetainCount(el, "9");
    answer(ON_CUSTOM);
    await vi.waitFor(async () =>
      expect(await buttonState(el, "save-settings")).toEqual(["primary", false]),
    );
    expect(customField(el, "secret-access-key").value).toBe("");
  });

  it('a refused folder holding an empty, "." or ".." folder says those cannot be used', async () => {
    const { el } = await openConfigure({
      applyBackup: vi
        .fn()
        .mockRejectedValue({ code: "backup.request_invalid", params: { field: "prefix" } }),
    });
    await setFolder(el, false);
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    await typeCustom(el, "prefix", "shop//daily");
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() =>
      expect(customField(el, "prefix").error).toBe(t("stream.field.prefix_folders")),
    );
  });

  it("a refused typed secret for the stored bucket says which characters work, sent as typed, with no keep hint", async () => {
    const { el, api } = await openEdit(ON_CUSTOM, {
      applyBackup: vi.fn().mockRejectedValue({
        code: "backup.request_invalid",
        params: { field: "secretAccessKey" },
      }),
    });
    await typeCustom(el, "secret-access-key", "SECRET-1 ");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() =>
      expect(customField(el, "secret-access-key").error).toBe(
        t("backup.destination.secret_characters"),
      ),
    );
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations).toMatchObject([
      {
        secretAccessKey: "SECRET-1 ",
      },
    ]);
    expect(customField(el, "secret-access-key").hint).toBe("");
    expect(await bottomOf(el, "settings-actions")).toBe("1 field is not valid.");
  });

  it("a refused typed secret on a first save says which characters work", async () => {
    const { el, api } = await openConfigure({
      applyBackup: vi.fn().mockRejectedValue({
        code: "backup.request_invalid",
        params: { field: "secretAccessKey" },
      }),
    });
    await setFolder(el, false);
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1 ");
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() =>
      expect(customField(el, "secret-access-key").error).toBe(
        t("backup.destination.secret_characters"),
      ),
    );
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations).toMatchObject([
      {
        secretAccessKey: "SECRET-1 ",
      },
    ]);
  });

  it("after the server refuses to keep the saved secret, the secret stays required until the bucket's place changes", async () => {
    const { el, api } = await openEdit(ON_CUSTOM, {
      applyBackup: vi.fn().mockRejectedValue({
        code: "backup.request_invalid",
        params: { field: "secretAccessKey" },
      }),
    });
    await setRetainCount(el, "9");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(customField(el, "secret-access-key").error).not.toBe(""));
    q(el, "[data-test=save-settings]")!.click();
    await el.updateComplete;
    await settle();
    expect(api.applyBackup).toHaveBeenCalledOnce();
    const secret = customField(el, "secret-access-key");
    expect(secret.required).toBe(true);
    expect(secret.hint).toBe("");
    expect(secret.error).toBe(t("stream.form.secret_access_key_required"));
    await typeCustom(el, "region", "eu-west-1");
    await typeCustom(el, "region", "eu-north-1");
    expect(customField(el, "secret-access-key").required).toBe(false);
    expect(customField(el, "secret-access-key").hint).toBe(t("backup.destination.secret_keep"));
    expect(customField(el, "secret-access-key").error).toBe("");
  });

  it("a first save with a new secret moves past set-up, and the form shown again later holds no secret, with Apply quiet", async () => {
    const SAVED: BackupStatusView = {
      ...ON_CUSTOM,
      destinations: [
        {
          id: "bucket",
          kind: "s3",
          endpoint: null,
          region: "eu-west-3",
          bucket: "my-bucket",
          prefix: "shop",
          accessKeyId: "AKIAMINE",
          namespace: "shop/",
          credentialPresent: true,
        },
      ],
    };
    const { el, api } = await openConfigure();
    vi.mocked(api.applyBackup).mockImplementation(async () => {
      vi.mocked(api.getBackupStatus).mockResolvedValue(SAVED);
      return SAVED;
    });
    await setFolder(el, false);
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=apply]")).toBeNull());
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations).toMatchObject([
      {
        secretAccessKey: "SECRET-1",
      },
    ]);
    vi.mocked(api.getBackupStatus).mockResolvedValue(OFF_WITH_KEY);
    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
    await el.updateComplete;
    expect(choice(el)!.value).toBe("custom-s3");
    expect(customField(el, "secret-access-key").value).toBe("");
    expect(await buttonState(el, "apply")).toEqual(["secondary", true]);
  });

  it("reopening the editor after the server refused to keep the saved secret lets it be kept again", async () => {
    const { el } = await openEdit(ON_CUSTOM, {
      applyBackup: vi.fn().mockRejectedValue({
        code: "backup.request_invalid",
        params: { field: "secretAccessKey" },
      }),
    });
    await setRetainCount(el, "9");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(customField(el, "secret-access-key").required).toBe(true));
    q(el, "[data-test=cancel-edit]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).toBeNull());
    q(el, "[data-test=edit-settings]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    expect(customField(el, "secret-access-key").required).toBe(false);
    expect(customField(el, "secret-access-key").hint).toBe(t("backup.destination.secret_keep"));
  });

  it("once a secret the server asked for is saved, the next save may keep it", async () => {
    let answer!: (value: BackupWriteAnswer) => void;
    const applyBackup = vi
      .fn()
      .mockRejectedValueOnce({
        code: "backup.request_invalid",
        params: { field: "secretAccessKey" },
      })
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { el } = await openEdit(ON_CUSTOM, { applyBackup });
    await setRetainCount(el, "9");
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(customField(el, "secret-access-key").required).toBe(true));
    await typeCustom(el, "secret-access-key", "SECRET-NEW");
    q(el, "[data-test=save-settings]")!.click();
    await settle();
    await setRetainCount(el, "10");
    answer(ON_CUSTOM);
    await vi.waitFor(async () =>
      expect(await buttonState(el, "save-settings")).toEqual(["primary", false]),
    );
    expect(customField(el, "secret-access-key").required).toBe(false);
    expect(customField(el, "secret-access-key").hint).toBe(t("backup.destination.secret_keep"));
  });
});

async function read(el: BackupScreen, api: DashboardApi, status: BackupStatusView) {
  const reads = vi.mocked(api.getBackupStatus).mock.calls.length;
  vi.mocked(api.getBackupStatus).mockResolvedValue(status);
  api.liveData.invalidate([{ type: "backup_status" }]);
  await vi.waitFor(() =>
    expect(vi.mocked(api.getBackupStatus).mock.calls.length).toBeGreaterThan(reads),
  );
  await settle();
  await el.updateComplete;
}

const NEW_REVISION = "99999999-2222-4333-8444-555555555555";

async function arrive(el: BackupScreen) {
  await settle();
  await el.updateComplete;
}

const OFF_REVISION = "77777777-2222-4333-8444-555555555555";

/** What the box answers to a turn-off: the record kept, switched off. */
const storedOff = (status: BackupStatusView): BackupStatusView => ({
  ...status,
  enabled: false,
  storedDisabled: true,
  revision: OFF_REVISION,
  backupStatus: { configured: false },
});

/** A box whose later status reads answer what its turn-off left, as a real box's do. */
function turnsOff(
  status: BackupStatusView,
  answer: Promise<BackupStatusView> = Promise.resolve(storedOff(status)),
): Partial<DashboardApi> {
  const getBackupStatus = vi.fn().mockResolvedValue(status);
  return {
    getBackupStatus,
    disableBackup: vi.fn(() => {
      getBackupStatus.mockResolvedValue(storedOff(status));
      return answer;
    }),
  };
}

async function press(el: BackupScreen, test: string) {
  const inside = q(el, "dashboard-backup-configuration-export")?.shadowRoot;
  const button =
    q(el, `[data-test=${test}]`) ?? inside?.querySelector<HTMLElement>(`[data-test=${test}]`);
  button!.click();
  await el.updateComplete;
}

describe("switching off", () => {
  it("needs two presses, explaining what happens on the first, and sends one turn-off", async () => {
    const { el, api } = await mount(LOCAL_ONLY, turnsOff(LOCAL_ONLY));
    expect(q(el, "[data-test=turn-off-explain]")).toBeNull();
    await press(el, "turn-off");
    expect(api.disableBackup).toHaveBeenCalledTimes(0);
    expect(q(el, "[data-test=turn-off]")!.dataset.armed).toBe("true");
    expect(text(q(el, "[data-test=turn-off-explain]")!)).toContain(t("backup.turn_off.explain"));
    await press(el, "turn-off");
    await vi.waitFor(() => expect(api.disableBackup).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(text(q(el, "[data-test=status]")!)).toContain(t("backup.status.stored_off")),
    );
    expect(text(row(el, "primary"))).toContain("/mnt/usb/waitron");
    expect(q(el, "[data-test=turn-off]")).toBeNull();
  });

  it("Cancel disarms it and sends nothing", async () => {
    const { el, api } = await mount(LOCAL_ONLY, { disableBackup: vi.fn() });
    await press(el, "turn-off");
    await press(el, "turn-off-cancel");
    expect(q(el, "[data-test=turn-off]")!.dataset.armed).toBeUndefined();
    expect(q(el, "[data-test=turn-off-explain]")).toBeNull();
    expect(q(el, "[data-test=turn-off-cancel]")).toBeNull();
    await settle();
    expect(api.disableBackup).not.toHaveBeenCalled();
  });

  it("keeps its own colour while its own request is sent", async () => {
    const { el } = await mount(LOCAL_ONLY, {
      disableBackup: vi.fn().mockReturnValue(new Promise(() => undefined)),
    });
    await press(el, "turn-off");
    await press(el, "turn-off");
    expect(await buttonState(el, "turn-off")).toEqual(["danger", true]);
  });

  it("while its request is out, Edit settings cannot be pressed", async () => {
    const { el } = await mount(LOCAL_ONLY, {
      disableBackup: vi.fn().mockReturnValue(new Promise(() => undefined)),
    });
    await press(el, "turn-off");
    await press(el, "turn-off");
    expect(await buttonState(el, "edit-settings")).toEqual(["secondary", true]);
  });

  it("keeps its own colour while its own request is sent, whatever else is pressed", async () => {
    history.replaceState(null, "", "/backup");
    const { el } = await mount(TWO, {
      disableBackup: vi.fn().mockReturnValue(new Promise(() => undefined)),
    });
    await press(el, "turn-off");
    await press(el, "turn-off");
    for (const other of ["edit-settings", "configuration-export"]) {
      await press(el, other);
      expect(await buttonState(el, "turn-off"), other).toEqual(["danger", true]);
    }
  });

  it("an Edit pressed while the turn-off is out does not open the settings editor once backups are back on", async () => {
    let answer!: (value: BackupStatusView) => void;
    const { el, api } = await mount(
      LOCAL_ONLY,
      turnsOff(LOCAL_ONLY, new Promise<BackupStatusView>((resolve) => (answer = resolve))),
    );
    await press(el, "turn-off");
    await press(el, "turn-off");
    await press(el, "edit-settings");
    answer(storedOff(LOCAL_ONLY));
    await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
    await settle();
    await el.updateComplete;
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(q(el, "[data-test=edit-settings]")).not.toBeNull());
    expect(q(el, "[data-test=edit-title]")).toBeNull();
  });

  for (const [other, overrides] of [["configuration-export", {}]] as const) {
    it(`pressing ${other} disarms it`, async () => {
      history.replaceState(null, "", "/backup");
      const { el, api } = await mount(TWO, { disableBackup: vi.fn(), ...overrides });
      await press(el, "turn-off");
      await press(el, other);
      expect(await buttonState(el, "turn-off")).toEqual(["ghost", false]);
      expect(q(el, "[data-test=turn-off-explain]")).toBeNull();
      expect(api.disableBackup).not.toHaveBeenCalled();
    });
  }

  it("pressing make-recovery-pack disarms it", async () => {
    history.replaceState(null, "", "/backup");
    const { el, api } = await mount(TWO, {
      disableBackup: vi.fn(),
      getRecoveryPackStatus: vi.fn(() => new Promise<never>(() => undefined)),
      getProfile: vi.fn(() => new Promise<never>(() => undefined)),
    });
    el.canManage = true;
    await el.updateComplete;
    await press(el, "turn-off");
    const card = q(el, "dashboard-recovery-pack-card") as RecoveryPackCard;
    await card.updateComplete;
    card.shadowRoot!.querySelector<HTMLElement>("[data-test=make-recovery-pack]")!.click();
    expect(await buttonState(el, "turn-off")).toEqual(["ghost", false]);
    expect(q(el, "[data-test=turn-off-explain]")).toBeNull();
    expect(api.disableBackup).not.toHaveBeenCalled();
  });

  it("an answer whose reload failed says the box could not load the settings", async () => {
    const { el } = await mount(LOCAL_ONLY, {
      disableBackup: vi.fn().mockResolvedValue({
        ...storedOff(LOCAL_ONLY),
        reloadErrorCode: "backup.archive_settings_invalid",
      }),
    });
    await press(el, "turn-off");
    await press(el, "turn-off");
    await vi.waitFor(() => expect(q(el, "[data-test=reload-failed]")).not.toBeNull());
    expect(text(q(el, "[data-test=reload-failed]")!)).toContain(
      t("backup.reload_failed_after_save"),
    );
  });

  it("a refusal shows its wording and leaves the button usable", async () => {
    const { el, api } = await mount(LOCAL_ONLY, {
      disableBackup: vi.fn().mockRejectedValue({ code: "backup.archive_settings_unreadable" }),
    });
    await press(el, "turn-off");
    await press(el, "turn-off");
    await vi.waitFor(() =>
      expect(text(banner(el)!)).toContain(codeMessage("backup.archive_settings_unreadable")),
    );
    expect(banner(el)!.nextElementSibling).toBe(q(el, "[data-test=turn-off]")!.parentElement);
    expect(await buttonState(el, "turn-off")).toEqual(["ghost", false]);
    await press(el, "turn-off");
    await press(el, "turn-off");
    await vi.waitFor(() => expect(api.disableBackup).toHaveBeenCalledTimes(2));
  });

  it("a Turn off refused because the box holds no backup settings says so", async () => {
    const { el } = await mount(LOCAL_ONLY, {
      disableBackup: vi.fn().mockRejectedValue({ code: "backup.not_configured", params: {} }),
    });
    await press(el, "turn-off");
    await press(el, "turn-off");
    await vi.waitFor(() =>
      expect(text(banner(el)!).trim()).toBe("This box has no backup settings yet."),
    );
  });

  for (const locale of ["en-GB", "es-ES"] as const) {
    it(`a refused Turn off for unreadable settings leaves the settings editor available (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mount(LOCAL_ONLY, {
          disableBackup: vi.fn().mockRejectedValue({ code: "backup.archive_settings_unreadable" }),
        });
        await press(el, "turn-off");
        await press(el, "turn-off");
        const message = codeMessage("backup.archive_settings_unreadable");
        await vi.waitFor(() => expect(text(banner(el)!)).toContain(message));
        const edit = q(el, "[data-test=edit-settings]")!.textContent!.trim();
        expect(edit).not.toBe("");
        expect(text(banner(el)!)).not.toContain(edit);
        expect(message).not.toContain(t("backup.apply"));
        await press(el, "edit-settings");
        expect(q(el, "[data-test=save-settings]")?.textContent?.trim()).toBe(t("backup.edit.save"));
        expect(message).not.toMatch(/Save them again|Vuelve a guardarlos/);
      } finally {
        setLocale(previous);
      }
    });
  }

  it("is not offered on a node that is not the primary", async () => {
    const { el } = await mount({ ...TWO, isPrimary: false });
    expect(q(el, "[data-test=not-primary]")).not.toBeNull();
    expect(q(el, "[data-test=turn-off]")).toBeNull();
    expect(q(el, "[data-test=edit-settings]")).toBeNull();
  });
});

describe("turning stored settings back on", () => {
  async function openOff(status: BackupStatusView, overrides: Partial<DashboardApi> = {}) {
    const opened = await mount(storedOff(status), {
      getStreamSettings: vi.fn().mockResolvedValue(STREAM_ON),
      ...overrides,
    });
    await vi.waitFor(() => expect(q(opened.el, "[data-test=apply]")).not.toBeNull());
    await settle();
    await opened.el.updateComplete;
    return opened;
  }

  it("a stored folder opens filled in, with Turn on ready, and sends that folder", async () => {
    const { el, api } = await openOff({
      ...LOCAL_ONLY,
      schedule: { kind: "wall-clock", days: [1, 3], at: { hour: 4, minute: 30 } },
      retention: { count: 5, days: 20 },
    });
    expect(folderSwitch(el)!.checked).toBe(true);
    expect(choice(el)!.value).toBe("none");
    expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/usb/waitron");
    expect((q(el, "[data-test=retain-count]") as Field).value).toBe("5");
    expect(await buttonState(el, "apply")).toEqual(["primary", false]);
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    const body = vi.mocked(api.applyBackup).mock.calls[0]![0];
    expect(body.destinations).toEqual([{ kind: "local-fs", dir: "/mnt/usb/waitron" }]);
    expect(body.schedule).toEqual({
      kind: "wall-clock",
      days: [1, 3],
      at: { hour: 4, minute: 30 },
    });
    expect(body.retention).toEqual({ count: 5, days: 20 });
    expect(body).not.toHaveProperty("recoveryKey");
  });

  it("another stored bucket opens filled in with an empty secret that is kept, and is sent without one", async () => {
    const { el, api } = await openOff(ON_CUSTOM);
    expect(choice(el)!.value).toBe("custom-s3");
    expect(customField(el, "name").value).toBe("owner-bucket");
    expect(customField(el, "access-key-id").value).toBe("AKIAOWNER");
    const secret = customField(el, "secret-access-key");
    expect(secret.value).toBe("");
    expect(secret.required).toBe(false);
    expect(secret.hint).toBe(t("backup.destination.secret_keep"));
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations).toEqual([
      {
        kind: "custom-s3",
        region: "eu-north-1",
        bucket: "owner-bucket",
        prefix: "waitron",
        accessKeyId: "AKIAOWNER",
      },
    ]);
  });

  it("after a turn-off, the form opens with the stored folder", async () => {
    const { el } = await mount(LOCAL_ONLY, turnsOff(LOCAL_ONLY));
    await press(el, "turn-off");
    await press(el, "turn-off");
    await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
    await settle();
    await el.updateComplete;
    expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/usb/waitron");
    expect(await buttonState(el, "apply")).toEqual(["primary", false]);
  });

  it("a later read does not overwrite a folder typed since", async () => {
    const { el, api } = await openOff(LOCAL_ONLY);
    await typeFolder(el, "/mnt/usb/other");
    await read(el, api, { ...storedOff(LOCAL_ONLY), revision: NEW_REVISION });
    expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/usb/other");
  });

  it("a later read naming other stored settings, with nothing typed, fills the form in from them", async () => {
    const { el, api } = await openOff(LOCAL_ONLY);
    await read(el, api, {
      ...storedOff(LOCAL_ONLY),
      revision: NEW_REVISION,
      destinations: [{ id: "primary", kind: "local-fs", dir: "/mnt/usb/moved" }],
    });
    expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/usb/moved");
    expect(await buttonState(el, "apply")).toEqual(["primary", false]);
  });

  it("a later read naming the same stored settings leaves the untouched form as it is, not filled in again", async () => {
    const { el, api } = await openOff(LOCAL_ONLY);
    const draft = () => (el as unknown as { custom: object }).custom;
    const before = draft();
    await read(el, api, storedOff(LOCAL_ONLY));
    expect(draft(), "the form's bucket fields, filled in again").toBe(before);
    expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/usb/waitron");
    expect(await buttonState(el, "apply")).toEqual(["primary", false]);
  });
});

describe("a folder typed and switched off, when backup status refreshes", () => {
  it("keeps the folder for the switch when stored-off settings are refreshed", async () => {
    const { el, api } = await openStoredOff(ON_STREAM_BUCKET);
    expect(folderSwitch(el)!.checked).toBe(false);
    await setFolder(el, true);
    await typeFolder(el, "/mnt/kept");
    await setFolder(el, false);
    const reads = vi.mocked(api.getBackupStatus).mock.calls.length;
    vi.mocked(api.getBackupStatus).mockResolvedValue({
      ...ON_STREAM_BUCKET,
      enabled: false,
      storedDisabled: true,
      revision: "99999999-2222-4333-8444-555555555555",
      retention: { count: 9, days: 30 },
    });
    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() =>
      expect(vi.mocked(api.getBackupStatus).mock.calls.length).toBeGreaterThan(reads),
    );
    await vi.waitFor(() => expect((q(el, "[data-test=retain-count]") as Field).value).toBe("9"));
    expect(folderSwitch(el)!.checked).toBe(false);
    await setFolder(el, true);
    expect((q(el, "[data-test=destination]") as Field).value).toBe("/mnt/kept");
  });
});

describe("a status read that began before a write answers after it", () => {
  /** A read the test answers by hand, begun now as the 10-second refresh would begin one. */
  async function heldRead(api: DashboardApi) {
    let answer!: (value: BackupStatusView) => void;
    const reads = vi.mocked(api.getBackupStatus).mock.calls.length;
    vi.mocked(api.getBackupStatus).mockReturnValueOnce(
      new Promise<BackupStatusView>((r) => (answer = r)),
    );
    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() => expect(api.getBackupStatus).toHaveBeenCalledTimes(reads + 1));
    return (value: BackupStatusView) => answer(value);
  }

  it("does not undo a Turn off, and the screen asks for a fresh read after the turn-off", async () => {
    const { el, api } = await mount(LOCAL_ONLY, turnsOff(LOCAL_ONLY));
    const answerOldRead = await heldRead(api);
    const getBackupStatus = vi.mocked(api.getBackupStatus);
    const reads = getBackupStatus.mock.calls.length;
    await press(el, "turn-off");
    await press(el, "turn-off");
    await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
    // The fresh read is still on its way when the old one answers, as on a real network.
    getBackupStatus.mockReturnValueOnce(new Promise(() => undefined));
    answerOldRead(LOCAL_ONLY);
    await arrive(el);
    expect(text(q(el, "[data-test=status]")!), "the turn-off's answer").toContain(
      t("backup.status.stored_off"),
    );
    expect(q(el, "[data-test=apply]")).not.toBeNull();
    await vi.waitFor(() => expect(getBackupStatus).toHaveBeenCalledTimes(reads + 1));
  });

  it("does not replace the answer to Save settings", async () => {
    const saved: BackupStatusView = {
      ...LOCAL_ONLY,
      revision: NEW_REVISION,
      destinations: [{ id: "primary", kind: "local-fs", dir: "/mnt/usb/new" }],
    };
    const { el, api } = await openEdit(LOCAL_ONLY, {
      applyBackup: vi.fn().mockResolvedValue(saved),
    });
    const answerOldRead = await heldRead(api);
    await typeFolder(el, "/mnt/usb/new");
    await press(el, "save-settings");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-settings]")).not.toBeNull());
    expect(text(row(el, "primary"))).toContain("/mnt/usb/new");
    answerOldRead(LOCAL_ONLY);
    await arrive(el);
    expect(text(row(el, "primary")), "the save's answer").toContain("/mnt/usb/new");
  });
});

describe("Turn off after leaving settings", () => {
  it("does not open the editor, and the usual actions are back once backups are turned on again", async () => {
    let answerOff!: (value: BackupStatusView) => void;
    const getBackupStatus = vi.fn().mockResolvedValue(LOCAL_ONLY);
    const { el, api } = await mount(LOCAL_ONLY, {
      getBackupStatus,
      disableBackup: vi.fn().mockReturnValue(new Promise((r) => (answerOff = r))),
      applyBackup: vi.fn(() => {
        getBackupStatus.mockResolvedValue(LOCAL_ONLY);
        return Promise.resolve(LOCAL_ONLY);
      }),
    });
    await press(el, "edit-settings");
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    await press(el, "cancel-edit");
    await press(el, "turn-off");
    await press(el, "turn-off");
    await vi.waitFor(() => expect(api.disableBackup).toHaveBeenCalledOnce());
    await arrive(el);
    expect(q(el, "[data-test=edit-title]"), "the editor, while the turn-off is out").toBeNull();
    getBackupStatus.mockResolvedValue(storedOff(LOCAL_ONLY));
    answerOff(storedOff(LOCAL_ONLY));
    await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
    await arrive(el);
    await press(el, "apply");
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    await arrive(el);
    expect(q(el, "[data-test=edit-title]")).toBeNull();
    expect(q(el, "[data-test=edit-settings]"), "Edit settings").not.toBeNull();
    expect(q(el, "[data-test=turn-off]"), "Turn off").not.toBeNull();
  });
});

describe("a refusal naming nothing the form shows a field for", () => {
  for (const [what, params] of [
    ["the schedule", { field: "schedule" }],
    ["no field", undefined],
  ] as const) {
    it(`naming ${what} sits in the bottom message, never the page banner, and Save stays enabled`, async () => {
      const { el } = await openEdit(LOCAL_ONLY, {
        applyBackup: vi.fn().mockRejectedValue({ code: "backup.request_invalid", params }),
      });
      await setRetainCount(el, "9");
      await press(el, "save-settings");
      await arrive(el);
      expect(await bottomOf(el, "settings-actions"), "bottom message").toBe(
        codeMessage("backup.request_invalid"),
      );
      expect(banner(el)).toBeNull();
      expect(await buttonState(el, "save-settings")).toEqual(["primary", false]);
    });
  }

  it("on turning backups on, sits in the bottom message", async () => {
    const { el } = await openConfigure({
      applyBackup: vi
        .fn()
        .mockRejectedValue({ code: "backup.request_invalid", params: { field: "schedule" } }),
    });
    await typeFolder(el, "/mnt/usb/waitron");
    await press(el, "apply");
    await arrive(el);
    expect(await bottomOf(el, "apply-actions")).toBe(codeMessage("backup.request_invalid"));
    expect(banner(el)).toBeNull();
  });
});

describe("a field refusal that answers after its field was hidden", () => {
  let locale: ReturnType<typeof currentLocale>;
  beforeEach(() => {
    locale = currentLocale();
    setLocale("en");
  });
  afterEach(() => setLocale(locale));

  /** A save the test refuses by hand, after acting on the form while it is out. */
  function heldRefusal() {
    let refuse!: (error: unknown) => void;
    const applyBackup = vi
      .fn()
      .mockReturnValue(new Promise<BackupWriteAnswer>((_, r) => (refuse = r)));
    return { applyBackup, refuse: (field: string) => refuse(refusalNaming(field)) };
  }
  const refusalNaming = (field: string) => ({ code: "backup.request_invalid", params: { field } });

  const settingsEditor = async (applyBackup: DashboardApi["applyBackup"]) => {
    const { el } = await openEdit(TWO, { applyBackup });
    return { el, action: "save-settings", actions: "settings-actions" };
  };
  const turnOn = async (applyBackup: DashboardApi["applyBackup"]) => {
    const { el } = await openConfigure({ applyBackup });
    await typeFolder(el, "/mnt/usb/waitron");
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    return { el, action: "apply", actions: "apply-actions" };
  };

  it.each([
    ["the settings editor", settingsEditor],
    ["turning backups on", turnOn],
  ] as const)(
    "on %s, a refused folder switched off while the save was out is said once at the bottom, marking nothing",
    async (_where, open) => {
      const held = heldRefusal();
      const { el, action, actions } = await open(held.applyBackup);
      await typeFolder(el, "/mnt/usb\tother");
      await press(el, action);
      await vi.waitFor(() => expect(held.applyBackup).toHaveBeenCalledOnce());
      await setFolder(el, false);
      held.refuse("dir");
      await arrive(el);
      expect(await bottomOf(el, actions)).toBe("The backup settings are invalid.");
      expect(await buttonState(el, action)).toEqual(["primary", false]);
      expect(banner(el)).toBeNull();
    },
  );

  it.each([
    ["the settings editor", settingsEditor, "region"],
    ["the settings editor (secret)", settingsEditor, "secretAccessKey"],
    ["turning backups on", turnOn, "region"],
    ["turning backups on (secret)", turnOn, "secretAccessKey"],
  ] as const)(
    "on %s, a refused bucket field left for a local folder while the save was out is said once at the bottom, marking nothing",
    async (_where, open, field) => {
      const held = heldRefusal();
      const { el, action, actions } = await open(held.applyBackup);
      await typeCustom(el, "region", "eu-west-9");
      await typeCustom(el, "secret-access-key", "SECRET-2");
      await press(el, action);
      await vi.waitFor(() => expect(held.applyBackup).toHaveBeenCalledOnce());
      await choose(el, "none");
      await setFolder(el, true);
      await typeFolder(el, "/mnt/usb/other");
      held.refuse(field);
      await arrive(el);
      expect(await bottomOf(el, actions)).toBe("The backup settings are invalid.");
      expect(await buttonState(el, action)).toEqual(["primary", false]);
      expect(banner(el)).toBeNull();
    },
  );
});

describe("the secret's reveal button", () => {
  it("is back to hidden when the editor is opened again after Cancel", async () => {
    const { el } = await openEdit(ON_CUSTOM);
    const secret = customField(el, "secret-access-key");
    secret.shadowRoot!.querySelector<Button>("wt-button")!.click();
    await secret.updateComplete;
    expect(customField(el, "secret-access-key").shadowRoot!.querySelector("input")!.type).toBe(
      "text",
    );
    await press(el, "cancel-edit");
    await vi.waitFor(() => expect(q(el, "[data-test=edit-settings]")).not.toBeNull());
    await press(el, "edit-settings");
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    await typeCustom(el, "secret-access-key", "NEW-SECRET-2");
    expect(customField(el, "secret-access-key").shadowRoot!.querySelector("input")!.type).toBe(
      "password",
    );
  });

  it("is back to hidden when the editor is opened again after a save", async () => {
    const { el, api } = await openEdit(ON_CUSTOM);
    const secret = customField(el, "secret-access-key");
    secret.shadowRoot!.querySelector<Button>("wt-button")!.click();
    await secret.updateComplete;
    await typeCustom(el, "secret-access-key", "NEW-SECRET-1");
    await press(el, "save-settings");
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(q(el, "[data-test=edit-settings]")).not.toBeNull());
    await press(el, "edit-settings");
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    await typeCustom(el, "secret-access-key", "NEW-SECRET-2");
    expect(customField(el, "secret-access-key").shadowRoot!.querySelector("input")!.type).toBe(
      "password",
    );
  });
});

describe("Enter in another bucket's fields", () => {
  async function enterIn(el: BackupScreen, name: string) {
    const input = customField(el, name).shadowRoot!.querySelector("input")!;
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
    );
    await arrive(el);
  }

  it("turns backups on, as Apply does", async () => {
    const { el, api } = await openConfigure();
    await setFolder(el, false);
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    await enterIn(el, "name");
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
  });

  it("saves the settings editor, as Save does", async () => {
    const { el, api } = await openEdit(ON_CUSTOM);
    await typeCustom(el, "region", "eu-west-3");
    await typeCustom(el, "secret-access-key", "SECRET-1");
    await enterIn(el, "secret-access-key");
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
  });

  it("in the folder field, saves the settings editor too", async () => {
    const { el, api } = await openEdit(LOCAL_ONLY);
    await typeFolder(el, "/mnt/usb/new");
    const input = q(el, "[data-test=destination]")!.shadowRoot!.querySelector("input")!;
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
    );
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
  });
});

describe("a folder on this box and a bucket together", () => {
  it("a folder kept on beside another bucket sends both, the folder first", async () => {
    const { el, api } = await openConfigure();
    await typeFolder(el, "/mnt/usb/waitron");
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    expect(q(el, "[data-test=destination]")).not.toBeNull();
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations).toEqual([
      { kind: "local-fs", dir: "/mnt/usb/waitron" },
      {
        kind: "custom-s3",
        region: "eu-west-3",
        bucket: "my-bucket",
        prefix: "/shop/",
        accessKeyId: "AKIAMINE",
        secretAccessKey: "SECRET-1",
      },
    ]);
  });

  it("with the folder switched off, the folder field is hidden and only the custom bucket is sent", async () => {
    const { el, api } = await openConfigure();
    await typeFolder(el, "/mnt/usb/waitron");
    await setFolder(el, false);
    expect(q(el, "[data-test=destination]")).toBeNull();
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations).toEqual([
      {
        kind: "custom-s3",
        region: "eu-west-3",
        bucket: "my-bucket",
        prefix: "/shop/",
        accessKeyId: "AKIAMINE",
        secretAccessKey: "SECRET-1",
      },
    ]);
  });

  it("with the folder on and no bucket, only the folder is sent", async () => {
    const { el, api } = await openConfigure();
    await typeFolder(el, "/mnt/usb/waitron");
    expect(choice(el)!.value).toBe("none");
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0].destinations).toEqual([
      { kind: "local-fs", dir: "/mnt/usb/waitron" },
    ]);
  });

  it("neither a folder nor a bucket is held by the form's own check until the folder is back with a path", async () => {
    const { el, api } = await openConfigure();
    await setFolder(el, false);
    expect(await buttonState(el, "apply")).toEqual(["primary", false]);
    q(el, "[data-test=apply]")!.click();
    await el.updateComplete;
    await settle();
    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(choice(el)!.error).toBe(t("backup.destination.nothing_chosen"));
    expect(await bottomOf(el, "apply-actions")).toBe("1 field is not valid.");
    expect(await buttonState(el, "apply")).toEqual(["primary", true]);
    await setFolder(el, true);
    expect(choice(el)!.error).toBe("");
    expect(await buttonState(el, "apply")).toEqual(["secondary", true]);
    await typeFolder(el, "/mnt/usb/waitron");
    expect(await buttonState(el, "apply")).toEqual(["primary", false]);
  });

  it("neither a folder nor a bucket, once refused, is fixed by choosing a bucket", async () => {
    const { el, api } = await openConfigure();
    await setFolder(el, false);
    q(el, "[data-test=apply]")!.click();
    await el.updateComplete;
    await settle();
    expect(choice(el)!.error).toBe(t("backup.destination.nothing_chosen"));
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    expect(choice(el)!.error).toBe("");
    expect(await bottomOf(el, "apply-actions")).toBeNull();
    expect(await buttonState(el, "apply")).toEqual(["primary", false]);
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
  });

  it("on the settings editor, turning a stored folder off with no bucket is held by the form's own check", async () => {
    const { el, api } = await openEdit(LOCAL_ONLY);
    await setFolder(el, false);
    expect(choice(el)!.value).toBe("none");
    q(el, "[data-test=save-settings]")!.click();
    await el.updateComplete;
    await settle();
    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(choice(el)!.error).toBe(t("backup.destination.nothing_chosen"));
  });

  it("a missing bucket field beside a filled folder marks only the bucket field", async () => {
    const { el, api } = await openConfigure();
    await typeFolder(el, "/mnt/usb/waitron");
    await choose(el, "custom-s3");
    await fillCustom(el, "SECRET-1");
    await typeCustom(el, "region", "");
    q(el, "[data-test=apply]")!.click();
    await el.updateComplete;
    await settle();
    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(customField(el, "region").error).toBe(t("stream.form.region_required"));
    expect((q(el, "[data-test=destination]") as Field).error).toBe("");
  });
});

it.each([
  [
    "scratch",
    "/var/lib/waitron/state/scratch/backups",
    "This folder is inside /var/lib/waitron/state/scratch, which the box empties at startup.",
  ],
  ["unreadable", "/var/backups", "The box could not read this folder."],
  ["relative", "backups", "This folder is not a full path starting with /."],
])("a %s folder refusal names the problem", async (reason, folder, expected) => {
  const before = currentLocale();
  try {
    setLocale("en");
    const applyBackup = vi.fn().mockRejectedValue({
      code: "backup.request_invalid",
      params: {
        field: "dir",
        reason,
        scratchRoot: "/var/lib/waitron/state/scratch",
      },
    });
    const { el } = await openEdit(LOCAL_ONLY, { applyBackup });
    await typeFolder(el, folder);
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() =>
      expect((q(el, "[data-test=destination]") as Field).error).toBe(expected),
    );
    expect(applyBackup).toHaveBeenCalledWith(
      expect.objectContaining({ destinations: [{ kind: "local-fs", dir: folder }] }),
    );
  } finally {
    setLocale(before);
  }
});

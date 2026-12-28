import { EMPTY_REQUIRED } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import type { BackupStatusView, BackupWriteAnswer } from "../api/backup-api.js";
import { t } from "../i18n/t.js";
import "./backup-screen.js";
import type { BackupScreen } from "./backup-screen.js";

afterEach(cleanupWidgets);

const testAddress = location.href;
beforeEach(() => history.replaceState(null, "", "/backup/view/scheduled"));
afterEach(() => history.replaceState(null, "", testAddress));

const OFF_WITH_KEY: BackupStatusView = {
  enabled: false,
  isPrimary: true,

  revision: null,
  storedDisabled: false,
  loadErrorCode: null,
  destinations: [],
  backupStatus: { configured: false },
  archiveUnderCurrentKey: false,
  recoveryKeySet: true,
  recoveryKeyTooShort: false,
};

// Every field the settings form shows holds something other than its default, in the shapes the
// status read returns, so a field that rewrites its value on first draw would show as a change.
const ENABLED: BackupStatusView = {
  enabled: true,
  isPrimary: true,

  revision: "6f1c2a43-8a49-4d0f-9b51-4d4f4c7c2a10",
  storedDisabled: false,
  loadErrorCode: null,
  destinations: [{ id: "primary", kind: "local-fs", dir: "/mnt/usb/waitron" }],
  schedule: { kind: "wall-clock", days: [3, 0], at: { hour: 2, minute: 5 } },
  retention: { count: 5, days: 14 },
  keyFingerprint: "ab12cd34",
  backupStatus: { configured: true, destinations: [] },
  archiveUnderCurrentKey: true,
  recoveryKeySet: true,
  recoveryKeyTooShort: false,
};

const STORED_BODY = {
  destinations: [{ kind: "local-fs", dir: "/mnt/usb/waitron" }],
  schedule: { kind: "wall-clock", days: [3, 0], at: { hour: 2, minute: 5 } },
  retention: { count: 5, days: 14 },
};

function stubApi(status: BackupStatusView): DashboardApi {
  return {
    getBackupStatus: vi.fn().mockResolvedValue(status),
    applyBackup: vi.fn().mockResolvedValue(ENABLED),
    rotateBackupKey: vi.fn().mockResolvedValue(ENABLED),
    getStreamSettings: vi.fn().mockResolvedValue({
      isPrimary: true,
      configured: false,
      bucket: null,
      status: { state: "off" },
      recoveryKeySet: false,
      keyFingerprint: null,
    }),
    liveData: new LiveData(),
  } as unknown as DashboardApi;
}

const q = <T extends HTMLElement = HTMLElement>(el: BackupScreen, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);

const reloadFailed = (el: BackupScreen) =>
  q(el, "wt-form-actions")!.shadowRoot!.textContent!.includes(t("backup.reload_failed_after_save"));

async function openSettings(status: BackupStatusView = ENABLED) {
  const api = stubApi(status);
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
  await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
  return { el, api };
}

async function openConfigure() {
  const api = stubApi(OFF_WITH_KEY);
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
  await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
  return { el, api };
}

const action = (el: BackupScreen, test: string) =>
  q<HTMLElementTagNameMap["wt-button"]>(el, `[data-test=${test}]`)!;

/** What the action looks like and whether a person can press it: the host's state and its inner button's. */
async function state(el: BackupScreen, test: string) {
  await el.updateComplete;
  const button = action(el, test);
  await button.updateComplete;
  return {
    variant: button.variant,
    disabled: button.disabled,
    innerDisabled: button.shadowRoot!.querySelector("button")!.disabled,
  };
}
const quiet = { variant: "secondary", disabled: true, innerDisabled: true };
const ready = { variant: "primary", disabled: false, innerDisabled: false };

/** A real pointer press on the inner button; `force` presses a disabled one too. */
async function press(el: BackupScreen, test: string) {
  await userEvent.click(
    page.elementLocator(action(el, test).shadowRoot!.querySelector("button")!),
    {
      force: true,
    },
  );
  await el.updateComplete;
}

type Edit = (el: BackupScreen) => Promise<void>;
function typeInto(test: string, value: string): Edit {
  return async (el) => {
    const field = q<HTMLElement & { updateComplete: Promise<unknown> }>(el, `[data-test=${test}]`)!;
    await field.updateComplete;
    await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
    await el.updateComplete;
  };
}
function toggleWeekday(n: number): Edit {
  return async (el) => {
    await userEvent.click(page.elementLocator(q(el, `[data-test=weekday-${n}]`)!));
    await el.updateComplete;
  };
}
function pick(test: string, value: string): Edit {
  return async (el) => {
    await chooseOption(q(el, `[data-test=${test}]`)!, value);
    await el.updateComplete;
  };
}

describe("the backup settings form's Save", () => {
  it("shows the running settings with no button to open them, Save quiet and no Cancel, and a press sends nothing", async () => {
    const { el, api } = await openSettings();
    expect(q<HTMLElementTagNameMap["wt-input"]>(el, "[data-test=at-time]")!.value).toBe("02:05");
    expect(q<HTMLInputElement>(el, "[data-test=weekday-3]")!.checked).toBe(true);
    expect(await state(el, "save-settings")).toEqual(quiet);
    await press(el, "save-settings");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.applyBackup).not.toHaveBeenCalled();
    for (const gone of ["edit-settings", "cancel-edit"])
      expect(q(el, `[data-test=${gone}]`), gone).toBeNull();
  });

  it.each<[string, Edit, Edit]>([
    [
      "destination",
      typeInto("destination", "/mnt/usb/other"),
      typeInto("destination", "/mnt/usb/waitron"),
    ],
    ["the storage", pick("archive-destination", "custom-s3"), pick("archive-destination", "none")],
    ["a weekday", toggleWeekday(5), toggleWeekday(5)],
    ["the days", pick("days-mode", "daily"), pick("days-mode", "weekdays")],
    ["the time", typeInto("at-time", "04:30"), typeInto("at-time", "02:05")],
    ["the time mode", pick("time-mode", "auto"), pick("time-mode", "fixed")],
    ["the kept count", typeInto("retain-count", "6"), typeInto("retain-count", "5")],
    ["the kept days", typeInto("retain-days", "21"), typeInto("retain-days", "14")],
  ])(
    "one edit to %s wakes Save, and putting the running value back quiets it",
    async (_, edit, revert) => {
      const { el } = await openSettings();
      await edit(el);
      expect(await state(el, "save-settings")).toEqual(ready);
      await revert(el);
      expect(await state(el, "save-settings")).toEqual(quiet);
    },
  );

  it("a press after one edit sends that edit and every other field as it was read", async () => {
    const { el, api } = await openSettings();
    await typeInto("retain-days", "21")(el);
    await press(el, "save-settings");
    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenCalledExactlyOnceWith({
        ...STORED_BODY,
        retention: { count: 5, days: 21 },
      }),
    );
  });

  it("a press that reaches an untouched Save's handler sends nothing", async () => {
    const { el, api } = await openSettings();
    // A host `.click()` reaches the listener even while the inner button is disabled.
    action(el, "save-settings").click();
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.applyBackup).not.toHaveBeenCalled();
  });

  it("an edit made while the save is in flight stays in the form, measured from what was sent", async () => {
    const { el, api } = await openSettings();
    let finish!: (status: BackupStatusView) => void;
    vi.mocked(api.applyBackup).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await typeInto("destination", "/mnt/usb/second")(el);
    await press(el, "save-settings");
    await typeInto("destination", "/mnt/usb/third")(el);
    finish({
      ...ENABLED,
      destinations: [{ id: "primary", kind: "local-fs", dir: "/mnt/usb/second" }],
    });
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await state(el, "save-settings")).toEqual(ready);
    await typeInto("destination", "/mnt/usb/second")(el);
    expect(await state(el, "save-settings")).toEqual(quiet);
  });
});

// The form cannot write these stored shapes, so it shows its defaults in their place: saving what it
// shows changes the box, and Save must be pressable at once.
describe("the settings form over a stored policy the form cannot write", () => {
  it.each<[string, BackupStatusView, object]>([
    [
      "an interval schedule",
      { ...ENABLED, schedule: { kind: "interval", ms: 3_600_000 } },
      {
        ...STORED_BODY,
        schedule: { kind: "wall-clock", days: "daily", at: "auto" },
      },
    ],
    [
      "no retention",
      { ...ENABLED, retention: undefined },
      { ...STORED_BODY, retention: { count: 7, days: 30 } },
    ],
  ])(
    "over %s opens with Save ready, sends the defaults it shows, and is quiet once saved",
    async (_, status, body) => {
      const { el, api } = await openSettings(status);
      expect(await state(el, "save-settings")).toEqual(ready);
      await press(el, "save-settings");
      await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledExactlyOnceWith(body));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(await state(el, "save-settings")).toEqual(quiet);
    },
  );

  it("an edit made while that save is in flight leaves Save measured from what was sent", async () => {
    const { el, api } = await openSettings({
      ...ENABLED,
      schedule: { kind: "interval", ms: 3_600_000 },
    });
    let finish!: (status: BackupStatusView) => void;
    vi.mocked(api.applyBackup).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await press(el, "save-settings");
    await typeInto("destination", "/mnt/usb/other")(el);
    finish(ENABLED);
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await state(el, "save-settings")).toEqual(ready);
    await typeInto("destination", "/mnt/usb/waitron")(el);
    expect(await state(el, "save-settings")).toEqual(quiet);
  });
});

describe("turning archives on: Apply", () => {
  it("after an apply the person kept editing through, Save quiets once the applied values are back", async () => {
    const { el, api } = await openConfigure();
    let finish!: (status: BackupStatusView) => void;
    vi.mocked(api.applyBackup).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await typeInto("destination", "/mnt/usb/first")(el);
    await press(el, "apply");
    await typeInto("destination", "/mnt/usb/second")(el);
    finish({
      ...ENABLED,
      destinations: [{ id: "primary", kind: "local-fs", dir: "/mnt/usb/first" }],
    });
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await state(el, "save-settings")).toEqual(ready);
    await typeInto("destination", "/mnt/usb/first")(el);
    expect(await state(el, "save-settings")).toEqual(quiet);
    await press(el, "save-settings");
    action(el, "save-settings").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.applyBackup).toHaveBeenCalledOnce();
    await typeInto("destination", "/mnt/usb/second")(el);
    const folder = q<HTMLElementTagNameMap["wt-input"]>(el, "[data-test=destination]")!;
    await folder.updateComplete;
    await userEvent.click(page.elementLocator(folder.shadowRoot!.querySelector("input")!));
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledTimes(2));
  });
});

it.each(["initial turn-on", "settings form"] as const)(
  "retries the saved bucket without retyping its secret after a reload failure from %s",
  async (source) => {
    const editing = source === "settings form";
    const { el, api } = editing ? await openSettings() : await openConfigure();
    const saved: BackupWriteAnswer = {
      ...OFF_WITH_KEY,
      reloadErrorCode: "backup.reload_in_progress",
    };
    vi.mocked(api.applyBackup).mockResolvedValueOnce(saved);
    if (!editing) await typeInto("destination", "/mnt/usb/waitron")(el);
    await pick("archive-destination", "custom-s3")(el);
    await typeInto("archive-bucket-region", "eu-west-3")(el);
    await typeInto("archive-bucket-name", "my-bucket")(el);
    await typeInto("archive-bucket-access-key-id", "AKIAMINE")(el);
    await typeInto("archive-bucket-secret-access-key", "SECRET-1")(el);

    await press(el, editing ? "save-settings" : "apply");
    await vi.waitFor(() => expect(reloadFailed(el)).toBe(true));
    const secret = q<HTMLElementTagNameMap["wt-input"]>(
      el,
      "[data-test=archive-bucket-secret-access-key]",
    )!;
    expect(secret.value).toBe("");
    expect(await state(el, "apply")).toEqual(ready);
    await press(el, "apply");

    const requests = vi.mocked(api.applyBackup).mock.calls.map(([body]) => body);
    const bucket = {
      kind: "custom-s3",
      region: "eu-west-3",
      bucket: "my-bucket",
      accessKeyId: "AKIAMINE",
    };
    expect(requests).toHaveLength(2);
    expect(requests[0]!.destinations).toEqual([
      { kind: "local-fs", dir: "/mnt/usb/waitron" },
      { ...bucket, secretAccessKey: "SECRET-1" },
    ]);
    expect(requests[1]).toEqual({
      ...requests[0],
      destinations: [{ kind: "local-fs", dir: "/mnt/usb/waitron" }, bucket],
    });
    await vi.waitFor(() => expect(reloadFailed(el)).toBe(false));
    expect(q(el, "[data-test=apply]")).toBeNull();
  },
);

it.each(["running", "opened again"] as const)(
  "keeps an unchanged save the box could not load ready to send again, until it is %s",
  async (outcome) => {
    const { el, api } = await openConfigure();
    vi.mocked(api.applyBackup).mockResolvedValueOnce({
      ...OFF_WITH_KEY,
      reloadErrorCode: "backup.reload_in_progress",
    });
    await typeInto("destination", "/mnt/usb/waitron")(el);
    await press(el, "apply");
    await vi.waitFor(() => expect(reloadFailed(el)).toBe(true));
    expect(await state(el, "apply")).toEqual(ready);

    if (outcome === "running") {
      vi.mocked(api.getBackupStatus).mockResolvedValue(ENABLED);
      api.liveData.invalidate([{ type: "backup_status" }]);
      await vi.waitFor(() => expect(q(el, "[data-test=apply]")).toBeNull());
    } else {
      const host = el.parentElement!;
      el.remove();
      host.append(el);
      await vi.waitFor(() => expect(reloadFailed(el)).toBe(false));
      expect(await state(el, "apply"), "with nothing on the page to say why not").toEqual(ready);
    }
    expect(reloadFailed(el)).toBe(false);
  },
);

describe("the always-open form", () => {
  const SUGGESTED = "/var/lib/waitron/backups";
  const UNUSABLE: BackupStatusView = {
    ...OFF_WITH_KEY,
    loadErrorCode: "backup.archive_settings_invalid",
    backupStatus: { configured: false, loadErrorCode: "backup.archive_settings_invalid" },
  };
  const STORED_OFF: BackupStatusView = {
    ...ENABLED,
    enabled: false,
    storedDisabled: true,
    backupStatus: { configured: false },
  };

  async function mount(status: BackupStatusView) {
    const api = stubApi(status);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await vi.waitFor(() => expect(q(el, "#backup-body")).not.toBeNull());
    await el.updateComplete;
    return { el, api };
  }

  /** The next read of the status, as the box answers it to the page while it is open. */
  async function read(el: BackupScreen, api: DashboardApi, status: BackupStatusView) {
    const reads = vi.mocked(api.getBackupStatus).mock.calls.length;
    vi.mocked(api.getBackupStatus).mockResolvedValue(status);
    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() =>
      expect(vi.mocked(api.getBackupStatus).mock.calls.length).toBeGreaterThan(reads),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }

  const value = (el: BackupScreen, test: string) =>
    q<HTMLElement & { value: string }>(el, `[data-test=${test}]`)?.value;
  const limits = (el: BackupScreen) => [value(el, "retain-count"), value(el, "retain-days")];
  const folderIsOn = (el: BackupScreen) =>
    q<HTMLElementTagNameMap["wt-switch"]>(el, "[data-test=archive-folder-on]")!.checked;

  it("Cancel appears with a change, puts the saved values back and goes, keeping the keyboard in the form", async () => {
    const { el, api } = await mount(ENABLED);
    await typeInto("retain-days", "90")(el);
    await pick("archive-destination", "custom-s3")(el);
    await typeInto("archive-bucket-secret-access-key", "SECRET-1")(el);
    await press(el, "save-settings");
    expect(q(el, "[data-test=settings-actions]")).toHaveProperty(
      "error",
      "3 fields are not valid.",
    );
    await press(el, "cancel-edit");
    expect(limits(el)).toEqual(["5", "14"]);
    expect(value(el, "archive-destination")).toBe("none");
    expect(await state(el, "save-settings")).toEqual(quiet);
    expect(q(el, "[data-test=settings-actions]")).toHaveProperty("error", "");
    expect(q(el, "[data-test=cancel-edit]")).toBeNull();
    expect(q(el, "#backup-body :focus")).not.toBeNull();
    await pick("archive-destination", "custom-s3")(el);
    expect(value(el, "archive-bucket-secret-access-key")).toBe("");
    expect(api.applyBackup).not.toHaveBeenCalled();
  });

  it("a box never set up opens with a folder and limits filled in, and sends them only when pressed", async () => {
    const { el, api } = await mount(OFF_WITH_KEY);
    expect(value(el, "destination")).toBe(SUGGESTED);
    expect(q(el, "[data-test=destination]")!.shadowRoot!.querySelector("input")!.value).toBe(
      SUGGESTED,
    );
    expect(limits(el)).toEqual(["7", "30"]);
    expect(await state(el, "apply")).toEqual(ready);
    expect(q(el, "[data-test=cancel-edit]")).toBeNull();
    expect(api.applyBackup).not.toHaveBeenCalled();
    await press(el, "apply");
    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenCalledExactlyOnceWith({
        destinations: [{ kind: "local-fs", dir: SUGGESTED }],
        schedule: { kind: "wall-clock", days: "daily", at: "auto" },
        retention: { count: 7, days: 30 },
      }),
    );
  });

  it("settings that cannot be used open with both limits empty, and nothing is sent until both are typed", async () => {
    const { el, api } = await mount(UNUSABLE);
    expect(value(el, "destination")).toBe(SUGGESTED);
    expect(limits(el)).toEqual(["", ""]);
    const errors = () =>
      ["retain-count", "retain-days"].map(
        (test) =>
          q<HTMLElementTagNameMap["wt-number-stepper"]>(el, `[data-test=${test}]`)!.error !== "",
      );
    await press(el, "apply");
    expect(errors()).toEqual([true, true]);
    await typeInto("retain-count", "60")(el);
    expect(errors()).toEqual([false, true]);
    action(el, "apply").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.applyBackup).not.toHaveBeenCalled();
    await typeInto("retain-days", "90")(el);
    await press(el, "apply");
    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ retention: { count: 60, days: 90 } }),
      ),
    );
  });

  it("settings that stop being usable while the page is open take the limits away", async () => {
    const { el, api } = await mount(ENABLED);
    await read(el, api, UNUSABLE);
    expect(limits(el)).toEqual(["", ""]);
    expect(value(el, "destination")).toBe(SUGGESTED);
  });

  it("a live read fills in what nobody has changed, and leaves a limit being typed until Cancel", async () => {
    const { el, api } = await mount(ENABLED);
    await read(el, api, { ...ENABLED, retention: { count: 6, days: 15 } });
    expect(limits(el)).toEqual(["6", "15"]);
    await typeInto("retain-days", "90")(el);
    await read(el, api, { ...ENABLED, retention: { count: 8, days: 20 } });
    expect(limits(el)).toEqual(["8", "90"]);
    await press(el, "cancel-edit");
    expect(limits(el)).toEqual(["8", "20"]);
    expect(await state(el, "save-settings")).toEqual(quiet);
  });

  it("settings that stop being readable under a typed folder take both guessed limits away, and nothing is sent until both are typed", async () => {
    const { el, api } = await mount(OFF_WITH_KEY);
    await typeInto("destination", "/mnt/usb/waitron")(el);
    await read(el, api, UNUSABLE);
    expect(value(el, "destination")).toBe("/mnt/usb/waitron");
    expect(limits(el)).toEqual(["", ""]);
    await press(el, "apply");
    await typeInto("retain-count", "60")(el);
    action(el, "apply").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.applyBackup).not.toHaveBeenCalled();
    await typeInto("retain-days", "90")(el);
    await press(el, "apply");
    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          destinations: [{ kind: "local-fs", dir: "/mnt/usb/waitron" }],
          retention: { count: 60, days: 90 },
        }),
      ),
    );
  });

  it("a limit saved on another device is shown and sent beside a folder typed here", async () => {
    const { el, api } = await mount(ENABLED);
    await typeInto("destination", "/mnt/usb/other")(el);
    await read(el, api, { ...ENABLED, retention: { count: 5, days: 60 } });
    expect(value(el, "destination")).toBe("/mnt/usb/other");
    expect(limits(el)).toEqual(["5", "60"]);
    await press(el, "save-settings");
    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenCalledExactlyOnceWith({
        ...STORED_BODY,
        destinations: [{ kind: "local-fs", dir: "/mnt/usb/other" }],
        retention: { count: 5, days: 60 },
      }),
    );
  });

  it("a bucket being typed keeps all its fields and its secret while the schedule and limits follow the box", async () => {
    const { el, api } = await mount(ENABLED);
    await pick("archive-destination", "custom-s3")(el);
    await typeInto("archive-bucket-name", "my-bucket")(el);
    await typeInto("archive-bucket-secret-access-key", "SECRET-1")(el);
    await read(el, api, {
      ...ENABLED,
      destinations: [
        {
          id: "bucket",
          kind: "s3",
          endpoint: null,
          region: "eu-north-1",
          bucket: "their-bucket",
          prefix: "",
          accessKeyId: "AKIATHEIRS",
          namespace: "waitron/",
          credentialPresent: true,
        },
      ],
      schedule: { kind: "wall-clock", days: "daily", at: { hour: 4, minute: 30 } },
      retention: { count: 8, days: 20 },
    });
    const bucket = () =>
      ["region", "name", "access-key-id", "secret-access-key"].map((name) =>
        value(el, `archive-bucket-${name}`),
      );
    expect(bucket()).toEqual(["", "my-bucket", "", "SECRET-1"]);
    expect(folderIsOn(el)).toBe(false);
    expect([value(el, "days-mode"), value(el, "at-time")]).toEqual(["daily", "04:30"]);
    expect(limits(el)).toEqual(["8", "20"]);
    await press(el, "cancel-edit");
    expect(bucket()).toEqual(["eu-north-1", "their-bucket", "AKIATHEIRS", ""]);
  });

  it.each(["accepted", "refused"] as const)(
    "a read that arrives while a save is out fills in nothing before the answer: %s",
    async (answer) => {
      const { el, api } = await mount(ENABLED);
      const sent = { ...ENABLED, retention: { count: 5, days: 90 } };
      let finish!: () => void;
      vi.mocked(api.applyBackup).mockReturnValueOnce(
        new Promise((resolve, reject) => {
          finish = () => (answer === "accepted" ? resolve(sent) : reject(new Error("offline")));
        }),
      );
      await typeInto("retain-days", "90")(el);
      await press(el, "save-settings");
      await read(el, api, { ...ENABLED, retention: { count: 8, days: 20 } });
      expect(limits(el)).toEqual(["5", "90"]);
      finish();
      await vi.waitFor(() => expect(limits(el)).toEqual([answer === "accepted" ? "5" : "8", "90"]));
      expect(await state(el, "save-settings")).toEqual(answer === "accepted" ? quiet : ready);
    },
  );

  it("a save the box could not load is not undone under a folder typed since by a read naming the older settings", async () => {
    const { el, api } = await mount(ENABLED);
    vi.mocked(api.applyBackup).mockResolvedValueOnce({
      ...ENABLED,
      reloadErrorCode: "backup.reload_in_progress",
    });
    await typeInto("retain-days", "90")(el);
    await press(el, "save-settings");
    await vi.waitFor(() => expect(reloadFailed(el)).toBe(true));
    await typeInto("destination", "/mnt/usb/other")(el);
    await read(el, api, ENABLED);
    expect(limits(el)).toEqual(["5", "90"]);
    await press(el, "cancel-edit");
    expect(value(el, "destination")).toBe("/mnt/usb/waitron");
    expect(limits(el)).toEqual(["5", "90"]);
  });

  it("cannot be sent while Turn off is asking, and can once it is answered", async () => {
    const { el, api } = await mount(ENABLED);
    await typeInto("destination", "/mnt/usb/other")(el);
    await press(el, "turn-off");
    expect((await state(el, "save-settings")).disabled).toBe(true);
    expect(q(el, "[data-test=cancel-edit]"), "one Cancel at a time").toBeNull();
    action(el, "save-settings").click();
    await typeInto("destination", "/mnt/usb/third")(el);
    await userEvent.keyboard("{Enter}");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.applyBackup).not.toHaveBeenCalled();
    await press(el, "turn-off-cancel");
    expect(await state(el, "save-settings")).toEqual(ready);
    expect(q(el, "[data-test=cancel-edit]")).not.toBeNull();
  });

  const refuse = () =>
    new Promise<never>((_, reject) => setTimeout(reject, 50, { code: "connection.failed" }));
  it.each<[string, string[], string, Partial<DashboardApi>]>([
    ["Turn off’s Cancel", ["turn-off", "turn-off-cancel"], "turn-off", {}],
    [
      "Turn off, done",
      ["turn-off", "turn-off"],
      "archive-destination",
      { disableBackup: async () => STORED_OFF },
    ],
    ["Turn off, refused", ["turn-off", "turn-off"], "turn-off", { disableBackup: refuse }],
    ["Save, done", ["save-settings"], "archive-destination", {}],
    ["Save, refused", ["save-settings"], "save-settings", { applyBackup: refuse }],
  ])("the keyboard keeps its place after %s", async (_what, presses, place, answers) => {
    const { el, api } = await mount(ENABLED);
    Object.assign(api, answers);
    const host = el.parentElement!;
    Object.assign(host.style, { height: "200px", overflow: "auto" });
    if (presses[0] === "save-settings") await typeInto("destination", "/mnt/usb/other")(el);
    host.scrollTop = host.scrollHeight;
    for (const test of presses) {
      action(el, test).focus();
      await userEvent.keyboard("{Enter}");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(q(el, ":focus")?.dataset["test"]).toBe(place);
    const first = q(el, "[data-test=archive-destination]")!.getBoundingClientRect();
    expect(first.bottom, "not scrolled to").toBeLessThan(host.getBoundingClientRect().top);
  });

  it.each<[string, object | null]>([
    ["accepted", null],
    ["refused for its folder", { code: "backup.request_invalid", params: { field: "dir" } }],
    ["refused for Cloud", { code: "backup.cloud_unavailable", params: { field: "cloud" } }],
  ])("someone typing when a save is %s keeps their field and their place", async (_, refusal) => {
    const offered = { ...ENABLED, cloudBackups: "available" } as const;
    const { el, api } = await mount(offered);
    const host = el.parentElement!;
    Object.assign(host.style, { height: "200px", overflow: "auto" });
    let answer!: () => void;
    vi.mocked(api.applyBackup).mockReturnValueOnce(
      new Promise((resolve, reject) => {
        answer = () => (refusal === null ? resolve(offered) : reject(refusal));
      }),
    );
    await typeInto("destination", "/mnt/usb/other")(el);
    await press(el, "save-settings");
    await typeInto("at-time", "04:30")(el);
    answer();
    await vi.waitFor(async () => expect(await state(el, "save-settings")).toEqual(ready));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(q(el, ":focus")?.dataset["test"]).toBe("at-time");
    for (const marked of ["destination", "archive-cloud"])
      expect(
        q(el, `[data-test=${marked}]`)!.getBoundingClientRect().bottom,
        "not scrolled to",
      ).toBeLessThan(host.getBoundingClientRect().top);
  });

  it("keeps a typed change across Turn off, Cancel then shows what the box kept, and Turn on brings Turn off back", async () => {
    const { el, api } = await mount(ENABLED);
    api.disableBackup = vi.fn(async () => {
      vi.mocked(api.getBackupStatus).mockResolvedValue(STORED_OFF);
      return STORED_OFF;
    });
    await typeInto("destination", "/mnt/usb/other")(el);
    await press(el, "turn-off");
    await press(el, "turn-off");
    await vi.waitFor(() => expect(q(el, "[data-test=apply]")).not.toBeNull());
    expect(value(el, "destination")).toBe("/mnt/usb/other");
    await press(el, "cancel-edit");
    expect(value(el, "destination")).toBe("/mnt/usb/waitron");
    expect(await state(el, "apply")).toEqual(ready);
    await press(el, "apply");
    await vi.waitFor(() => expect(q(el, "[data-test=turn-off]")).not.toBeNull());
    expect(await state(el, "save-settings")).toEqual(quiet);
  });

  it("backups that go only to Waitron Cloud open with the folder off, so a save adds none", async () => {
    const { el, api } = await mount({
      ...ENABLED,
      destinations: [],
      cloud: true,
      cloudBackups: "available",
    });
    expect(folderIsOn(el)).toBe(false);
    await typeInto("retain-days", "21")(el);
    await press(el, "save-settings");
    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenCalledExactlyOnceWith({
        ...STORED_BODY,
        destinations: [],
        retention: { count: 5, days: 21 },
      }),
    );
  });

  it("a save the box could not load keeps what was saved in the form, through later reads", async () => {
    const { el, api } = await mount(ENABLED);
    vi.mocked(api.applyBackup).mockResolvedValueOnce({
      ...ENABLED,
      reloadErrorCode: "backup.reload_in_progress",
    });
    await typeInto("retain-days", "90")(el);
    await press(el, "save-settings");
    await vi.waitFor(() => expect(reloadFailed(el)).toBe(true));
    await read(el, api, ENABLED);
    expect(limits(el)).toEqual(["5", "90"]);
    await read(el, api, {
      ...STORED_OFF,
      revision: REVISION(1),
      retention: { count: 4, days: 40 },
    });
    expect(limits(el), "turned off on another device").toEqual(["4", "40"]);
    expect(await state(el, "apply")).toEqual(ready);
  });

  const REVISION = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-2222-4333-8444-555555555555`;
  const NOT_LOADED = { reloadErrorCode: "backup.reload_in_progress" };
  const error = (el: BackupScreen, test: string) =>
    q<HTMLElement & { error: string }>(el, `[data-test=${test}]`)!.error;
  const BUCKET = {
    id: "bucket",
    kind: "s3",
    endpoint: null,
    region: "eu-north-1",
    bucket: "held-bucket",
    prefix: "",
    accessKeyId: "AKIAHELD",
    namespace: "waitron/",
    credentialPresent: true,
  } as const;
  const IN_BUCKET: BackupStatusView = { ...ENABLED, destinations: [BUCKET] };
  const refuseNext = (api: DashboardApi, code: string, params: object) =>
    vi.mocked(api.applyBackup).mockRejectedValueOnce({ code, params });

  it("a save the box could not load gives way once the box has loaded something newer", async () => {
    const { el, api } = await mount(ENABLED);
    vi.mocked(api.applyBackup).mockResolvedValueOnce({ ...ENABLED, ...NOT_LOADED });
    await typeInto("retain-days", "20")(el);
    await press(el, "save-settings");
    await vi.waitFor(() => expect(reloadFailed(el)).toBe(true));
    await read(el, api, { ...ENABLED, revision: null });
    expect(limits(el), "nothing loaded").toEqual(["5", "20"]);
    expect(reloadFailed(el), "nothing loaded").toBe(true);
    await read(el, api, {
      ...ENABLED,
      revision: REVISION(1),
      retention: { count: 5, days: 20 },
    });
    expect(reloadFailed(el), "the save itself loaded").toBe(false);
    await read(el, api, {
      ...ENABLED,
      revision: REVISION(2),
      retention: { count: 60, days: 90 },
    });
    expect(limits(el), "raised on another device").toEqual(["60", "90"]);
    expect(await state(el, "save-settings")).toEqual(quiet);
  });

  it.each<[string, string, Edit, string]>([
    [
      "Turn off is not loaded either",
      "retain-days",
      async (el) => {
        await press(el, "turn-off");
        await press(el, "turn-off");
        await vi.waitFor(() => expect(q(el, "[data-test=turn-off-cancel]")).toBeNull());
      },
      "save-settings",
    ],
    [
      "the saved settings become unreadable",
      "destination",
      async (el) => read(el, el.api, UNUSABLE),
      "apply",
    ],
  ])(
    "after a save the box could not load, when %s, no press sends",
    async (_, field, then, test) => {
      const { el, api } = await mount(ENABLED);
      vi.mocked(api.applyBackup).mockResolvedValueOnce({ ...ENABLED, ...NOT_LOADED });
      api.disableBackup = vi.fn().mockResolvedValue({ ...ENABLED, ...NOT_LOADED });
      await typeInto(field, field === "destination" ? "/mnt/usb/other" : "90")(el);
      await press(el, "save-settings");
      await vi.waitFor(() => expect(reloadFailed(el)).toBe(true));
      await then(el);
      expect(await state(el, test)).toEqual(quiet);
      await press(el, test);
      action(el, test).click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(api.applyBackup).toHaveBeenCalledOnce();
    },
  );

  it("a Turn off the box could not load stops saying so once the box has loaded it", async () => {
    const { el, api } = await mount(ENABLED);
    api.disableBackup = vi.fn().mockResolvedValue({ ...ENABLED, ...NOT_LOADED });
    await press(el, "turn-off");
    await press(el, "turn-off");
    await vi.waitFor(() => expect(reloadFailed(el)).toBe(true));
    expect(await state(el, "save-settings"), "a press would turn them on again").toEqual(quiet);
    await read(el, api, ENABLED);
    expect(reloadFailed(el)).toBe(true);
    await read(el, api, { ...STORED_OFF, revision: REVISION(1) });
    expect(reloadFailed(el)).toBe(false);
  });

  it.each([
    ["one the box has since replaced", ENABLED.destinations, "/mnt/usb/moved", ""],
    ["one typed here", undefined, "/mnt/usb/typed", t("backup.destination.folder_refused")],
  ] as const)("a refused folder, %s, after a later read", async (_, held, folder, message) => {
    const { el, api } = await mount(ENABLED);
    if (held === undefined) await typeInto("destination", "/mnt/usb/typed")(el);
    else await typeInto("retain-days", "90")(el);
    refuseNext(api, "backup.request_invalid", { field: "dir" });
    await press(el, "save-settings");
    await vi.waitFor(() =>
      expect(error(el, "destination")).toBe(t("backup.destination.folder_refused")),
    );
    await read(el, api, {
      ...ENABLED,
      destinations: [{ id: "primary", kind: "local-fs", dir: "/mnt/usb/moved" }],
      retention: { count: 8, days: 14 },
    });
    expect(value(el, "destination")).toBe(folder);
    expect(error(el, "destination")).toBe(message);
  });

  it("refused limits keep the message on the one typed here, and lose it on the one the box replaced", async () => {
    const { el, api } = await mount(ENABLED);
    await typeInto("retain-days", "90")(el);
    refuseNext(api, "backup.request_invalid", { field: "retention" });
    await press(el, "save-settings");
    await vi.waitFor(() => expect(error(el, "retain-count")).not.toBe(""));
    await read(el, api, { ...ENABLED, retention: { count: 8, days: 20 } });
    expect(limits(el)).toEqual(["8", "90"]);
    expect(error(el, "retain-count")).toBe("");
    expect(error(el, "retain-days")).toBe(t("backup.retention_invalid"));
  });

  it("limits a read empties are not marked until the next press", async () => {
    const { el, api } = await mount(ENABLED);
    const typed = typeInto("destination", "");
    await typed(el);
    await press(el, "save-settings");
    expect(error(el, "destination")).not.toBe("");
    await read(el, api, UNUSABLE);
    expect(limits(el)).toEqual(["", ""]);
    expect([error(el, "retain-count"), error(el, "retain-days")]).toEqual(["", ""]);
    expect(error(el, "destination"), "typed here").not.toBe("");
    await typeInto("destination", "/mnt/usb/other")(el);
    expect(await state(el, "apply")).toEqual(ready);
    await press(el, "apply");
    expect([error(el, "retain-count"), error(el, "retain-days")]).toEqual([
      EMPTY_REQUIRED,
      EMPTY_REQUIRED,
    ]);
    expect(api.applyBackup).not.toHaveBeenCalled();
  });

  it("a secret the box asked for stays asked for while the bucket stays, and not once the box names another", async () => {
    const { el, api } = await mount(IN_BUCKET);
    const secret = () =>
      q<HTMLElementTagNameMap["wt-input"]>(el, "[data-test=archive-bucket-secret-access-key]")!;
    await typeInto("retain-days", "90")(el);
    refuseNext(api, "backup.request_invalid", { field: "secretAccessKey" });
    await press(el, "save-settings");
    await vi.waitFor(() => expect(secret().error).not.toBe(""));
    await read(el, api, { ...IN_BUCKET, retention: { count: 8, days: 14 } });
    expect(limits(el)).toEqual(["8", "90"]);
    expect([secret().required, secret().error]).toEqual([
      true,
      t("backup.destination.secret_refused"),
    ]);
    await read(el, api, { ...IN_BUCKET, destinations: [{ ...BUCKET, bucket: "moved" }] });
    expect(value(el, "archive-bucket-name")).toBe("moved");
    expect([secret().required, secret().error]).toEqual([false, ""]);
  });

  it("days refused because Cloud needs every day are no longer refused once the box has Cloud off", async () => {
    const on = { ...ENABLED, cloud: true, cloudBackups: "available" } as const;
    const { el, api } = await mount(on);
    await toggleWeekday(5)(el);
    refuseNext(api, "backup.cloud_needs_daily", { field: "schedule" });
    await press(el, "save-settings");
    await vi.waitFor(() => expect(error(el, "days-mode")).not.toBe(""));
    await read(el, api, { ...on, retention: { count: 8, days: 14 } });
    expect(error(el, "days-mode")).not.toBe("");
    await read(el, api, { ...on, cloud: false });
    expect(error(el, "days-mode")).toBe("");
    expect(q<HTMLInputElement>(el, "[data-test=weekday-5]")!.checked).toBe(true);
  });

  it("a secret typed while a save is out stays as an unsaved change", async () => {
    const { el, api } = await mount(IN_BUCKET);
    let finish!: (status: BackupStatusView) => void;
    vi.mocked(api.applyBackup).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await typeInto("archive-bucket-secret-access-key", "SECRET-1")(el);
    await press(el, "save-settings");
    await typeInto("archive-bucket-secret-access-key", "SECRET-2")(el);
    finish(IN_BUCKET);
    await vi.waitFor(async () => expect(await state(el, "save-settings")).toEqual(ready));
    expect(value(el, "archive-bucket-secret-access-key")).toBe("SECRET-2");
  });

  it("Cancel shows the limits last sent where the box names none, after the page is left and opened again", async () => {
    const { el, api } = await mount(OFF_WITH_KEY);
    vi.mocked(api.applyBackup).mockResolvedValueOnce({ ...OFF_WITH_KEY, ...NOT_LOADED });
    await typeInto("retain-count", "60")(el);
    await typeInto("retain-days", "90")(el);
    await press(el, "apply");
    await vi.waitFor(() => expect(reloadFailed(el)).toBe(true));
    const host = el.parentElement!;
    el.remove();
    host.append(el);
    await vi.waitFor(() => expect(reloadFailed(el)).toBe(false));
    await typeInto("destination", "/mnt/usb/other")(el);
    await press(el, "cancel-edit");
    expect(value(el, "destination")).toBe(SUGGESTED);
    expect(limits(el)).toEqual(["60", "90"]);
  });

  describe("a Cloud choice while Cloud cannot be reached", () => {
    const REACHED = { ...ENABLED, cloudBackups: "available" } as const;
    const UNREACHED = { ...ENABLED, cloudBackups: "unavailable" } as const;
    const cloud = (el: BackupScreen) =>
      q<HTMLElementTagNameMap["wt-switch"]>(el, "[data-test=archive-cloud]");
    const switchCloud: Edit = async (el) => {
      await userEvent.click(page.elementLocator(cloud(el)!.shadowRoot!.querySelector("input")!), {
        force: true,
      });
      await el.updateComplete;
    };

    it("saved but not loaded, is not an unsaved change", async () => {
      const { el, api } = await mount(REACHED);
      vi.mocked(api.applyBackup).mockResolvedValueOnce({ ...REACHED, ...NOT_LOADED });
      await switchCloud(el);
      await press(el, "save-settings");
      await vi.waitFor(() => expect(reloadFailed(el)).toBe(true));
      await read(el, api, UNREACHED);
      expect(await state(el, "save-settings")).toEqual(quiet);
      expect(q(el, "[data-test=cancel-edit]")).toBeNull();
    });

    it.each([true, false])(
      "saved as %s but not loaded, is sent again when changed back",
      async (saved) => {
        const before: BackupStatusView = { ...REACHED, cloud: !saved };
        const { el, api } = await mount(before);
        vi.mocked(api.applyBackup).mockResolvedValue({ ...before, ...NOT_LOADED });
        for (let times = 0; times < 2; times++) {
          await switchCloud(el);
          await press(el, "save-settings");
          await vi.waitFor(async () => expect(await state(el, "save-settings")).toEqual(quiet));
        }
        expect(vi.mocked(api.applyBackup).mock.calls.map(([body]) => body.cloud)).toEqual([
          saved,
          !saved,
        ]);
      },
    );

    it("made here, comes back unsaved when Cloud does, though other settings were followed and saved meanwhile", async () => {
      const { el, api } = await mount(REACHED);
      await switchCloud(el);
      await read(el, api, { ...UNREACHED, retention: { count: 8, days: 20 } });
      expect(cloud(el)).toBeNull();
      expect(limits(el)).toEqual(["8", "20"]);
      expect(await state(el, "save-settings")).toEqual(quiet);
      const saved = { ...UNREACHED, retention: { count: 8, days: 21 } };
      vi.mocked(api.applyBackup).mockResolvedValueOnce(saved);
      await typeInto("retain-days", "21")(el);
      await press(el, "save-settings");
      await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
      expect(vi.mocked(api.applyBackup).mock.calls[0]![0]).not.toHaveProperty("cloud");
      await read(el, api, saved);
      expect(await state(el, "save-settings")).toEqual(quiet);
      await read(el, api, { ...saved, cloudBackups: "available" });
      expect(cloud(el)!.checked).toBe(true);
      expect(await state(el, "save-settings")).toEqual(ready);
    });
  });
});

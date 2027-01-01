import { EMPTY_REQUIRED } from "@waitron/ui";
import { useLocale } from "../testing/locale-setup.js";
import { LiveData, hasCodeMessage } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { alertMessage } from "../i18n/alerts.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import type {
  BackupStatusView,
  BackupWriteAnswer,
  RecoveryPackStatus,
  StreamSettingsView,
} from "../api/backup-api.js";
import { BackupScreen } from "./backup-screen.js";
import type { BackupSettingsEvidenceDialog } from "../widgets/backup-settings-evidence.js";
import { apiAnswering, deferred, evidence } from "../testing/backup-settings-evidence-fixture.js";
import { STATES, answers, stream } from "../testing/backup-answers-fixture.js";
import { en, es, regionalDashboardCatalogues } from "../i18n/strings.js";
import type { RecoveryPackCard } from "./recovery-pack-card.js";
import type { WtFormActions, WtInput, WtMenuRow } from "@waitron/ui";

useLocale("es-ES");

afterEach(cleanupWidgets);

const testAddress = location.href;
beforeEach(() => history.replaceState(null, "", "/backup/view/scheduled"));
afterEach(() => history.replaceState(null, "", testAddress));

const OFF: BackupStatusView = {
  enabled: false,
  isPrimary: true,

  revision: null,
  storedDisabled: false,
  loadErrorCode: null,
  destinations: [],
  backupStatus: { configured: false },
  archiveUnderCurrentKey: false,
  recoveryKeySet: false,
  recoveryKeyTooShort: false,
};

it.each(["gl-ES", "eu-ES", "ca-ES", "ca-ES-valencia"] as const)(
  "shows the Backups heading from navigation in %s",
  async (locale) => {
    history.replaceState(null, "", "/backup");
    setLocale(locale);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, OFF),
      canManage: true,
    });
    await flush(el);
    expect(front(el, "h1")?.textContent?.trim()).toBe(
      locale === "gl-ES" || locale === "eu-ES"
        ? regionalDashboardCatalogues[locale]["nav.backup"]
        : "Còpies de seguretat",
    );
  },
);

it.each(["ca-ES", "ca-ES-valencia"])(
  "offers to check a backup from the recovery pack card in %s",
  async (locale) => {
    history.replaceState(null, "", "/backup/view/keys");
    setLocale(locale);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi(
        { getRecoveryPackStatus: async () => ({ ...PACK_UP_TO_DATE, canCheckBackup: true }) },
        OFF,
      ),
      canManage: true,
    });
    await flush(el);
    const card = el.shadowRoot?.querySelector("dashboard-recovery-pack-card");
    await card?.updateComplete;
    expect(card?.shadowRoot?.querySelector('[data-test="check-backup"]')?.textContent?.trim()).toBe(
      "Comprova una còpia de seguretat",
    );
  },
);

it.each([
  ["en-GB", "Backups guide", "/help/en/backups", true],
  ["en-GB", "Backups guide", "/help/en/backups", false],
  ["es-ES", "Guía de copias de seguridad", "/help/es/backups", true],
  ["es-ES", "Guía de copias de seguridad", "/help/es/backups", false],
] as const)(
  "offers the Backups guide (%s, %s, %s, manager %s)",
  async (locale, label, href, canManage) => {
    history.replaceState(null, "", "/backup");
    setLocale(locale);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, OFF),
      canManage,
    });
    await expect.poll(() => front(el, "wt-disclosure")).not.toBeNull();
    front(el, "wt-disclosure")!.shadowRoot!.querySelector("button")!.click();
    const links = page.getByRole("link", { name: label, exact: true });
    await expect.poll(() => links.all().length).toBe(1);
    await expect.element(links).toBeVisible();
    await expect.element(links).toHaveAttribute("href", href);
  },
);

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"])(
  "names what could not be loaded on Backups in %s",
  (locale) => {
    const keys = [
      "backup.status_load_error",
      "stream.settings_load_error",
      "recovery_pack.load_failed",
    ] as const;
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("en-GB");
    const english = keys.map((key) => t(key));
    expect(english).toEqual([
      "The backup status couldn't be loaded.",
      "The backup location settings could not be loaded.",
      "The recovery pack could not be loaded.",
    ]);
    setLocale(locale);
    const words = keys.map((key) => t(key));
    words.forEach((sentence, index) => {
      expect(sentence).toMatch(/\.$/);
      expect(sentence).not.toBe(codeMessage("server.internal"));
      if (locale !== "en-GB") expect(sentence).not.toBe(english[index]);
    });
  },
);

it.each([
  ["en-GB", "pack", 1],
  ["en-GB", "keys", 2],
  ["es-ES", "pack", 1],
  ["es-ES", "keys", 2],
] as const)(
  "fits the recovery-pack action labels on one line each on a desktop in %s on the %s page",
  async (locale, view, count) => {
    history.replaceState(null, "", `/backup/view/${view}`);
    const [width, height] = [innerWidth, innerHeight];
    onTestFinished(() => page.viewport(width, height));
    await page.viewport(1280, 700);
    await expect.poll(() => innerWidth).toBe(1280);
    setLocale(locale);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({ getRecoveryPackStatus: async () => PACK_UP_TO_DATE }, OFF),
      canManage: true,
    });
    el.style.maxWidth = "928px";
    const card = el.shadowRoot!.querySelector("dashboard-recovery-pack-card")!;
    const buttons = () => [...card.shadowRoot!.querySelectorAll(".pack-actions wt-button")];
    await expect.poll(() => buttons().length).toBe(count);

    const labels = buttons().map((button) => {
      const label = document.createRange();
      label.selectNodeContents(button);
      return new Set(
        [...label.getClientRects()].filter((rect) => rect.width > 0).map((rect) => rect.top),
      ).size;
    });
    expect(labels).toEqual(Array(count).fill(1));
  },
);

it("does not offer key replacement without system.manage", async () => {
  history.replaceState(null, "", "/backup/view/keys");
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
    api: stubApi({}, OFF),
    canManage: false,
  });
  expect(el.shadowRoot!.querySelector("dashboard-recovery-pack-card")).toBeNull();
});

it.each([
  ["prepare", true],
  ["live", true],
  ["demo", false],
  [undefined, false],
] as const)(
  "offers the configuration export for setup choice %s: %s",
  async (onboardingIntent, shown) => {
    history.replaceState(null, "", "/backup");
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, { ...OFF, venueName: "Deli / East" }),
      canManage: true,
      onboardingIntent,
    });
    await flush(el);
    expect(front(el, "[data-test=row-export]") !== null).toBe(shown);
    history.pushState(null, "", "/backup/view/export");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush(el);
    const card = el.shadowRoot!.querySelector("dashboard-backup-configuration-export");
    expect(card !== null).toBe(shown);
    expect(card?.venueName).toBe(shown ? "Deli / East" : undefined);
  },
);

it.each([
  ["prepare", true],
  ["live", true],
  [undefined, true],
  ["demo", false],
] as const)("offers the bucket copy for setup choice %s: %s", async (onboardingIntent, offered) => {
  history.replaceState(null, "", "/backup");
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
    api: stubApi({}, ENABLED),
    canManage: true,
    onboardingIntent,
  });
  await expect.poll(() => front(el, "[data-test=row-scheduled]")).not.toBeNull();
  expect(front(el, "[data-test=copy-first-line]") !== null).toBe(offered);
});

const ENABLED: BackupStatusView = {
  enabled: true,
  isPrimary: true,

  revision: "6f1c2a43-8a49-4d0f-9b51-4d4f4c7c2a10",
  storedDisabled: false,
  loadErrorCode: null,
  destinations: [{ id: "primary", kind: "local-fs", dir: "/mnt/usb/waitron" }],
  schedule: { kind: "wall-clock", days: "daily", at: "auto" },
  retention: { count: 7, days: 30 },
  keyFingerprint: "ab12cd34",
  backupStatus: {
    configured: true,
    destinations: [
      {
        id: "primary",
        lastBackupAt: "2026-09-09T02:00:00Z",
        ageSeconds: 3600,
        stale: false,
        readErrorCode: null,
        storedUnderCurrentKey: true,
        uploadErrorCode: null,
        pruneErrorCode: null,
      },
    ],
  },
  archiveUnderCurrentKey: true,
  recoveryKeySet: true,
  recoveryKeyTooShort: false,
};

const STREAM_ON: StreamSettingsView = {
  isPrimary: true,
  configured: true,
  bucket: {
    endpoint: null,
    region: "eu-west-1",
    bucket: "venue-copy",
    prefix: "",
    accessKeyId: "AKIAEXAMPLE",
  },
  status: { state: "off" },
  recoveryKeySet: true,
  keyFingerprint: "ab12cd34",
  revision: "0123456789abcdef",
};

function stubApi(
  overrides: Partial<DashboardApi> = {},
  status: BackupStatusView = OFF,
): DashboardApi {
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
    getRecoveryPackStatus: vi.fn().mockResolvedValue(NO_PACK),
    listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [] }),
    getBackupDownload: vi.fn().mockResolvedValue({ status: "idle" }),
    liveData: new LiveData(),
    ...overrides,
  } as unknown as DashboardApi;
}

const NO_PACK: RecoveryPackStatus = {
  latest: null,
  cloudMissing: false,
  copiesChanged: false,
  keep: null,
  backupsUseOlderKey: false,
  masterKey: null,
  timeZone: "Europe/Madrid",
  backupKey: null,
};
const PACK_UP_TO_DATE: RecoveryPackStatus = {
  ...NO_PACK,
  latest: {
    number: 1,
    madeAt: "2026-10-12T10:00:00.000Z",
    madeByName: "Mary Price",
  },
  masterKey: { name: "2026-10-12 · QZJV", pack: 1 },
};

const panelOf = (el: BackupScreen) =>
  el.shadowRoot!.querySelector("dashboard-stream-settings")!.shadowRoot!;

async function flush(el: BackupScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const front = (el: BackupScreen, sel: string) =>
  el
    .shadowRoot!.querySelector("dashboard-backup-front")!
    .shadowRoot!.querySelector<HTMLElement>(sel);
const q = (el: BackupScreen, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
const alertText = (el: BackupScreen) => q(el, "[role=alert]")?.textContent;
const archiveAlertText = (el: BackupScreen) =>
  el
    .shadowRoot!.querySelector("[data-test=apply-actions], [data-test=settings-actions]")
    ?.shadowRoot?.querySelector("[role=alert]")?.textContent;

function setInput(el: BackupScreen, sel: string, value: string): void {
  q(el, sel)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

/** One edit to the form, so its Save can be pressed: an untouched form's Save is disabled. */
async function editDestination(el: BackupScreen, value = "/mnt/usb/waitron-2"): Promise<void> {
  setInput(el, "[data-test=destination]", value);
  await el.updateComplete;
}

function tickCheckbox(el: BackupScreen, sel: string): void {
  const box = q(el, sel) as HTMLInputElement;
  box.checked = true;
  box.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
}

describe("backup-screen", () => {
  it("shows archive status loading shapes before the settings arrive", async () => {
    const read = deferred<BackupStatusView>();
    const api = stubApi({ getBackupStatus: vi.fn().mockReturnValue(read.promise) });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await expect.poll(() => q(el, "wt-placeholder")?.checkVisibility()).toBe(true);
    expect(q(el, "h1")?.checkVisibility()).toBe(true);
    expect(q(el, "#backup-body")).toBeNull();
    read.resolve(OFF);
    await expect.poll(() => q(el, "#backup-body")).not.toBeNull();
    expect(q(el, "wt-placeholder")).toBeNull();
  });

  it.each([
    ["off", { ...OFF, recoveryKeySet: true }],
    ["on", ENABLED],
  ] as const)(
    "Backups shows no key step, no Paste my own key and no Show the current key (backups %s)",
    async (_label, status) => {
      setLocale("en-GB");
      const api = stubApi({}, status);
      const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
      await flush(el);
      const text = el.shadowRoot!.textContent!;
      for (const words of [
        "Backup encryption key",
        "Paste my own key instead",
        "Show the current key",
        "Change the backup encryption key",
        "I have saved this key somewhere safe",
        "Download key file",
      ])
        expect(text).not.toContain(words);
      for (const sel of [
        "minted-key",
        "copy-key",
        "download-key",
        "advanced-toggle",
        "paste-key",
        "saved-it",
        "retry-key",
        "existing-key",
        "rotate",
        "show-old-key",
        "rotate-confirm",
      ])
        expect(q(el, `[data-test=${sel}]`)).toBeNull();
      expect(el.shadowRoot!.querySelector("input[type=checkbox]")).toBeNull();
      if (!status.enabled) {
        const apply = q(el, "[data-test=apply]")!;
        await expect.element(apply).toBeVisible();
        q(el, "[data-test=destination]")!.dispatchEvent(
          new CustomEvent("wt-change", { detail: { value: "/mnt/usb/waitron" } }),
        );
        await flush(el);
        apply.click();
        await flush(el);
        expect(api.applyBackup).toHaveBeenCalledTimes(1);
        expect(vi.mocked(api.applyBackup).mock.calls[0]![0]).not.toHaveProperty("recoveryKey");
      }
    },
  );

  it("turning backups on sends no key: the server uses the one it holds", async () => {
    const api = stubApi({}, { ...OFF, recoveryKeySet: true });
    const invalidate = vi.spyOn(api.liveData, "invalidate");
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
    await el.updateComplete;
    q(el, "[data-test=apply]")!.click();
    await flush(el);
    expect(api.applyBackup).toHaveBeenCalledWith({
      destinations: [{ kind: "local-fs", dir: "/mnt/usb/waitron" }],
      schedule: { kind: "wall-clock", days: "daily", at: "auto" },
      retention: { count: 7, days: 30 },
    });
    expect(invalidate).not.toHaveBeenCalledWith([{ type: "backup_status" }]);
    expect(q(el, "[data-test=save-settings]")).not.toBeNull();
  });

  it("shows the bucket copy panel, handing it the screen's api", async () => {
    history.replaceState(null, "", "/backup/view/continuous");
    const api = stubApi({}, ENABLED);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    const panel = q(el, "dashboard-stream-settings") as HTMLElement & { api: DashboardApi };
    expect(panel.api).toBe(api);
    expect(api.getStreamSettings).toHaveBeenCalled();
  });

  it("loads and renders the status view (off, then on)", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    expect(api.getBackupStatus).toHaveBeenCalled();
    expect(el.shadowRoot!.querySelectorAll("h1").length).toBe(1);
    expect(q(el, "[data-test=apply]")).not.toBeNull();

    const { el: on } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, ENABLED),
    });
    await flush(on);
    // The on state names where and how fresh.
    expect((q(on, "[data-test=destination]") as WtInput).value).toBe("/mnt/usb/waitron");
    expect(q(on, "[data-test=place-primary]")).not.toBeNull();
  });

  it.each([
    { status: OFF, canManage: true },
    { status: ENABLED, canManage: false },
    { status: { ...ENABLED, isPrimary: false }, canManage: true },
  ])(
    "does not offer Back up now when the operator cannot start it",
    async ({ status, canManage }) => {
      history.replaceState(null, "", "/backup");
      const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
        api: stubApi({}, status),
        canManage,
      });
      await flush(el);
      expect(front(el, "[data-test=row-pack], .form-message")).not.toBeNull();
      expect(front(el, "[data-test=run-now]")).toBeNull();
    },
  );

  it("leaves the folder field out when backups go only to a bucket", async () => {
    const bucket: BackupStatusView = {
      ...ENABLED,
      destinations: [
        {
          id: "bucket",
          kind: "s3",
          endpoint: null,
          region: "eu-north-1",
          bucket: "owner-bucket",
          prefix: "waitron",
          accessKeyId: "AKIAOWNER",
          namespace: "waitron/",
          credentialPresent: true,
        },
      ],
    };
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, bucket),
    });
    await flush(el);
    expect(q(el, "[data-test=archive-bucket-name]")).not.toBeNull();
    expect(q(el, "[data-test=destination]")).toBeNull();
  });

  it("names a retention stepper's buttons by a label holding a replacement pattern as written", async () => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api: stubApi() });
    await flush(el);
    const stepper = q(el, "[data-test=retain-count]") as HTMLElementTagNameMap["wt-number-stepper"];
    expect(stepper.decreaseLabel("Copias $&")).toBe(
      t("action.decrease").split("{label}").join("Copias $&"),
    );
    expect(stepper.increaseLabel("Copias $&")).toBe(
      t("action.increase").split("{label}").join("Copias $&"),
    );
  });

  it("surfaces a rejected apply as a localised role=alert (never the raw code)", async () => {
    const api = stubApi({
      applyBackup: vi.fn().mockRejectedValue({ code: "backup.not_primary" }),
    });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
    await el.updateComplete;
    q(el, "[data-test=apply]")!.click();
    await flush(el);
    const banner = archiveAlertText(el);
    expect(banner).toContain(codeMessage("backup.not_primary", "es-ES"));
    expect(banner).not.toContain("backup.not_primary");
  });

  it("applies a weekday/fixed-time policy", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    setInput(el, "[data-test=destination]", "/mnt/disk/waitron");
    await chooseOption(q(el, "[data-test=days-mode]")!, "weekdays");
    await chooseOption(q(el, "[data-test=time-mode]")!, "fixed");
    await el.updateComplete;
    q(el, "[data-test=weekday-6]")!.dispatchEvent(new Event("change", { bubbles: true }));
    q(el, "[data-test=weekday-1]")!.dispatchEvent(new Event("change", { bubbles: true }));
    setInput(el, "[data-test=at-time]", "02:30");
    setInput(el, "[data-test=retain-count]", "5");
    setInput(el, "[data-test=retain-days]", "14");
    await el.updateComplete;
    q(el, "[data-test=apply]")!.click();
    await flush(el);
    expect(api.applyBackup).toHaveBeenCalledWith({
      destinations: [{ kind: "local-fs", dir: "/mnt/disk/waitron" }],
      schedule: { kind: "wall-clock", days: [2, 3, 4, 5, 6], at: { hour: 2, minute: 30 } },
      retention: { count: 5, days: 14 },
    });
  });

  it("lets an enabled box change its destination through applyBackup", async () => {
    const rotatedEnabled: BackupStatusView = {
      ...ENABLED,
      keyRotatedAt: "2026-08-05T09:00:00Z",
    };
    const api = stubApi({}, rotatedEnabled);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    expect((q(el, "[data-test=destination]") as HTMLElement & { value: string }).value).toBe(
      "/mnt/usb/waitron",
    );
    setInput(el, "[data-test=destination]", "/mnt/usb/waitron-2");
    await el.updateComplete;
    q(el, "[data-test=save-settings]")!.click();
    await flush(el);
    // Re-applied under the SAME (current) key — the running schedule/retention are preserved.
    expect(api.applyBackup).toHaveBeenCalledWith({
      destinations: [{ kind: "local-fs", dir: "/mnt/usb/waitron-2" }],
      schedule: { kind: "wall-clock", days: "daily", at: "auto" },
      retention: { count: 7, days: 30 },
    });
  });

  it("is read-only on a non-primary node", async () => {
    const api = stubApi({}, { ...OFF, isPrimary: false });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    expect(q(el, "[data-test=not-primary]")?.textContent?.trim()).toBe(
      "Los ajustes de las copias solo se pueden cambiar en el servidor principal.",
    );
    expect(q(el, "[data-test=destination]")).toBeNull();
    expect(q(el, "[data-test=apply]")).toBeNull();
  });
});

describe("the status watcher's read alerts", () => {
  function failFirstRead(): DashboardApi {
    return stubApi({
      getBackupStatus: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(OFF),
    });
  }

  it("clears the failed-read alert once a later read succeeds", async () => {
    const api = failFirstRead();
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      readStateCopy(currentLocale()).unreachable,
    );

    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() => expect(q(el, "#backup-body")).not.toBeNull());
    expect(alertText(el)).toBeUndefined();
    expect(q(el, "[data-first-read-failed]")).toBeNull();
  });

  it("offers Try again when the first status read fails, and moves focus to the heading once it loads", async () => {
    const answer = deferred<BackupStatusView>();
    const getBackupStatus = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(answer.promise);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({ getBackupStatus }),
    });
    await flush(el);
    expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      t("backup.status_load_error"),
    );
    expect(q(el, "[data-error]")).toBeNull();
    q(el, "[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    expect(getBackupStatus).toHaveBeenCalledTimes(2);
    answer.resolve(OFF);
    await vi.waitFor(() => expect(q(el, "#backup-body")).not.toBeNull());
    expect(q(el, "[data-first-read-failed]")).toBeNull();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
  });

  it("keeps the settings under a failed refresh's notice", async () => {
    const api = stubApi({}, ENABLED);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    vi.mocked(api.getBackupStatus).mockRejectedValueOnce({ code: "server.internal" });
    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() =>
      expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
        t("backup.status_load_error"),
      ),
    );
    expect(q(el, "[data-test=save-settings]")).not.toBeNull();
    q(el, "[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).toBeNull());
  });

  it("names the status as not loaded, never as the box out of reach, when the box answered its read with a failure", async () => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({
        getBackupStatus: vi.fn().mockRejectedValue({ code: "connection.failed", status: 502 }),
      }),
    });
    await flush(el);
    expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      `${t("backup.status_load_error")} ${codeMessage("connection.failed")}`,
    );
  });

  it("puts focus back on Try again when the read fails again", async () => {
    const again = deferred<BackupStatusView>();
    const down = { code: "connection.failed" };
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({
        getBackupStatus: vi.fn().mockRejectedValueOnce(down).mockReturnValueOnce(again.promise),
      }),
    });
    await flush(el);
    q(el, "[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    again.reject(down);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-first-read-retry]")),
    );
  });

  it("keeps a refused Apply's alert through a later refresh", async () => {
    const api = stubApi(
      { applyBackup: vi.fn().mockRejectedValue({ code: "backup.recovery_key_missing" }) },
      { ...OFF, recoveryKeySet: true },
    );
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
    await el.updateComplete;
    q(el, "[data-test=apply]")!.click();
    await flush(el);

    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() => expect(api.getBackupStatus).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(q(el, "[data-test=apply-actions]")!.shadowRoot!.textContent).toContain(
      codeMessage("backup.recovery_key_missing"),
    );
    expect(alertText(el)).toBeUndefined();
    expect(q(el, "[data-test=apply]")!.hasAttribute("disabled")).toBe(false);
  });

  async function mountThenFailARead(api: DashboardApi): Promise<BackupScreen> {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    vi.mocked(api.getBackupStatus).mockRejectedValue({ code: "connection.failed" });
    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() =>
      expect(alertText(el)?.trim()).toBe(readStateCopy(currentLocale()).unreachable),
    );
    return el;
  }

  async function startApply(el: BackupScreen): Promise<void> {
    setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
    await el.updateComplete;
    q(el, "[data-test=apply]")!.click();
    await el.updateComplete;
  }

  it("clears the failed-read alert when Apply starts", async () => {
    const api = stubApi({ applyBackup: vi.fn().mockReturnValue(new Promise(() => {})) });
    const el = await mountThenFailARead(api);

    await startApply(el);
    expect(api.applyBackup).toHaveBeenCalledOnce();
    expect(alertText(el)).toBeUndefined();
  });

  it("raises the failed-read alert again when a read after Apply fails", async () => {
    const api = stubApi();
    const el = await mountThenFailARead(api);
    const readsBeforeApply = vi.mocked(api.getBackupStatus).mock.calls.length;

    await startApply(el);
    await flush(el);
    expect(api.applyBackup).toHaveBeenCalledOnce();
    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() => expect(api.getBackupStatus).toHaveBeenCalledTimes(readsBeforeApply + 1));
    await flush(el);
    expect(alertText(el)?.trim()).toBe(readStateCopy(currentLocale()).unreachable);
  });

  it("clears the failed-read alert when Save settings starts", async () => {
    const api = stubApi({ applyBackup: vi.fn().mockReturnValue(new Promise(() => {})) }, ENABLED);
    const el = await mountThenFailARead(api);
    await editDestination(el);

    q(el, "[data-test=save-settings]")!.click();
    await el.updateComplete;
    expect(api.applyBackup).toHaveBeenCalledOnce();
    expect(alertText(el)).toBeUndefined();
  });

  it("raises the failed-read alert again when a read after Save settings fails", async () => {
    const api = stubApi({}, ENABLED);
    const el = await mountThenFailARead(api);
    const readsBeforeSave = vi.mocked(api.getBackupStatus).mock.calls.length;
    await editDestination(el);

    q(el, "[data-test=save-settings]")!.click();
    await flush(el);
    expect(api.applyBackup).toHaveBeenCalledOnce();
    expect(alertText(el)).toBeUndefined();
    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() => expect(api.getBackupStatus).toHaveBeenCalledTimes(readsBeforeSave + 1));
    await flush(el);
    expect(alertText(el)?.trim()).toBe(readStateCopy(currentLocale()).unreachable);
  });

  it("keeps the failed-read alert through an edit and Cancel", async () => {
    const api = stubApi({}, ENABLED);
    const el = await mountThenFailARead(api);
    await editDestination(el);

    q(el, "[data-test=cancel-edit]")!.click();
    await el.updateComplete;
    expect(alertText(el)?.trim()).toBe(readStateCopy(currentLocale()).unreachable);
  });
});

describe("backup-screen failures and filled-in settings", () => {
  async function mountLoaded(api: DashboardApi): Promise<BackupScreen> {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      onboardingIntent: "live",
    });
    await vi.waitFor(() => expect(q(el, "#backup-body")).not.toBeNull());
    return el;
  }

  async function mountWith(status: BackupStatusView) {
    const api = stubApi({}, status);
    const el = await mountLoaded(api);
    return { el, api };
  }

  it("offers Cloud as the only destination and saves the choice", async () => {
    const api = stubApi({}, { ...OFF, recoveryKeySet: true, cloudBackups: "available" });
    const el = await mountLoaded(api);
    const choice = q(el, "[data-test=archive-cloud]")!;
    expect(choice).not.toBeNull();
    await page.getByRole("switch", { name: "Waitron Cloud" }).click();
    q(el, "[data-test=archive-folder-on]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { checked: false } }),
    );
    await el.updateComplete;
    q(el, "[data-test=apply]")!.click();
    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenCalledWith(
        expect.objectContaining({ cloud: true, destinations: [] }),
      ),
    );
  });

  it("shows a saved Cloud outcome, hides the unavailable choice and preserves it on a local save", async () => {
    const { el, api } = await mountWith({
      ...ENABLED,
      cloud: true,
      cloudBackups: "unavailable",
      backupStatus: {
        configured: true,
        destinations: [
          {
            id: "cloud",
            lastBackupAt: null,
            ageSeconds: null,
            stale: true,
            readErrorCode: "cloud.unavailable",
            storedUnderCurrentKey: false,
            uploadErrorCode: null,
            pruneErrorCode: null,
          },
        ],
      },
    });
    expect(q(el, "[data-test=archive-cloud]")).toBeNull();
    expect(q(el, "[data-test=place-cloud]")?.textContent).toContain(
      codeMessage("cloud.unavailable"),
    );
    const folder = page.getByText(t("backup.destination.choice_local"), { exact: true });
    await folder.click();
    q(el, "[data-test=save-settings]")!.click();
    await el.updateComplete;
    expect(api.applyBackup).not.toHaveBeenCalled();
    await folder.click();
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledOnce());
    expect(vi.mocked(api.applyBackup).mock.calls[0]![0]).not.toHaveProperty("cloud");
  });

  it("removes saved Cloud while unavailable and saves a weekday schedule", async () => {
    const { el, api } = await mountWith({ ...ENABLED, cloud: true, cloudBackups: "unavailable" });
    await vi.waitFor(() => expect(q(el, "[data-test=remove-cloud]")).not.toBeNull());
    q(el, "[data-test=remove-cloud]")!.click();
    await el.updateComplete;
    expect(q(el, "[data-test=save-settings]")).toHaveProperty("disabled", false);
    await chooseOption(q(el, "[data-test=days-mode]")!, "weekdays");
    await el.updateComplete;
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenLastCalledWith(
        expect.objectContaining({
          cloud: false,
          schedule: { kind: "wall-clock", days: [1, 2, 3, 4, 5], at: "auto" },
        }),
      ),
    );
  });

  it("holds an empty Pick days schedule until a day is ticked", async () => {
    setLocale("en-GB");
    const { el, api } = await mountWith(ENABLED);
    const days = q(el, "[data-test=days-mode]")!;
    await chooseOption(days, "weekdays");
    await el.updateComplete;
    const first = q(el, "[data-test=weekday-1]")!;
    expect(first.closest('[role="group"]')?.getAttribute("aria-label")).toBe("Days");
    for (const n of [1, 2, 3, 4, 5]) q(el, `[data-test=weekday-${n}]`)!.click();
    await el.updateComplete;
    const save = q(el, "[data-test=save-settings]")!;
    expect(save).toHaveProperty("disabled", false);
    save.click();
    await el.updateComplete;
    expect(api.applyBackup).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(first));
    expect(days).toHaveProperty("error", EMPTY_REQUIRED);
    expect(archiveAlertText(el)).toBe("1 field is not valid.");
    expect(save).toHaveProperty("disabled", true);
    first.click();
    await el.updateComplete;
    expect(days).toHaveProperty("error", "");
    expect(save).toHaveProperty("disabled", false);
    save.click();
    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenCalledWith(
        expect.objectContaining({ schedule: { kind: "wall-clock", days: [1], at: "auto" } }),
      ),
    );
  });

  it("places the daily refusal under the schedule and fixes the draft when asked", async () => {
    const { el, api } = await mountWith({
      ...ENABLED,
      cloud: true,
      cloudBackups: "available",
    });
    vi.mocked(api.applyBackup).mockRejectedValueOnce({
      code: "backup.cloud_needs_daily",
      params: { field: "schedule" },
    });
    await chooseOption(q(el, "[data-test=days-mode]")!, "weekdays");
    tickCheckbox(el, "[data-test=weekday-1]");
    await el.updateComplete;
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=days-mode]")).toHaveProperty(
        "error",
        codeMessage("backup.cloud_needs_daily"),
      ),
    );
    expect(archiveAlertText(el)).toBe("1 campo no es válido.");
    expect(q(el, "[data-test=save-settings]")).toHaveProperty("disabled", false);
    q(el, "[data-test=cloud-daily]")!.click();
    await el.updateComplete;
    expect(q(el, "[data-test=days-mode]")).toHaveProperty("value", "daily");
    expect(q(el, "[data-test=days-mode]")).toHaveProperty("error", "");
    expect(api.applyBackup).toHaveBeenCalledOnce();
  });

  it("puts a Cloud refusal under the choice and clears it when that choice changes", async () => {
    const { el, api } = await mountWith({ ...ENABLED, cloudBackups: "available" });
    vi.mocked(api.applyBackup).mockRejectedValueOnce({
      code: "backup.cloud_unavailable",
      params: { field: "cloud" },
    });
    const choice = page.getByRole("switch", { name: "Waitron Cloud" });
    await choice.click();
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=archive-cloud]")).toHaveProperty(
        "description",
        codeMessage("backup.cloud_unavailable"),
      ),
    );
    expect(archiveAlertText(el)).toBe("1 campo no es válido.");
    const control = q(el, "[data-test=archive-cloud]")!.shadowRoot!;
    await vi.waitFor(() => expect(control.activeElement).toBe(control.querySelector("input")));
    await userEvent.keyboard(" ");
    expect(q(el, "[data-test=archive-cloud]")).toHaveProperty("description", "");
  });

  it("explains a missing key at Save", async () => {
    const { el, api } = await mountWith(ENABLED);
    vi.mocked(api.applyBackup).mockRejectedValue({ code: "backup.recovery_key_missing" });
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() =>
      expect(archiveAlertText(el)).toBe(codeMessage("backup.recovery_key_missing")),
    );
    expect(q(el, "[data-test=save-settings]")).not.toBeNull();
  });

  it("keeps the form with a localized alert when saving settings is rejected", async () => {
    const { el, api } = await mountWith(ENABLED);
    vi.mocked(api.applyBackup).mockRejectedValue({ code: "connection.failed" });
    await editDestination(el);

    q(el, "[data-test=save-settings]")!.click();

    await vi.waitFor(() => expect(archiveAlertText(el)).toBe(codeMessage("connection.failed")));
    expect(q(el, "[data-test=save-settings]")).not.toBeNull();
  });

  it("does not save settings while the destination is blank", async () => {
    const { el, api } = await mountWith(ENABLED);
    setInput(el, "[data-test=destination]", "   ");
    await el.updateComplete;
    expect(q(el, "[data-test=save-settings]")!.hasAttribute("disabled")).toBe(false);

    q(el, "[data-test=save-settings]")!.click();
    await el.updateComplete;

    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(q(el, "[data-test=save-settings]")!.hasAttribute("disabled")).toBe(true);
  });

  it("Cancel after a refused save puts the saved folder back and clears the refusal", async () => {
    const { el, api } = await mountWith(ENABLED);
    vi.mocked(api.applyBackup).mockRejectedValueOnce({ code: "connection.failed" });
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(archiveAlertText(el)).toBe(codeMessage("connection.failed")));

    q(el, "[data-test=cancel-edit]")!.click();
    await el.updateComplete;

    expect((q(el, "[data-test=destination]") as WtInput).value).toBe("/mnt/usb/waitron");
    expect(archiveAlertText(el)).toBeUndefined();
    expect(alertText(el)).toBeUndefined();
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.applyBackup).mock.calls[1]![0]).not.toHaveProperty("recoveryKey");
  });

  it("prefills picked weekdays and a fixed time, and re-applies them unchanged beside an edit", async () => {
    const { el, api } = await mountWith({
      ...ENABLED,
      schedule: { kind: "wall-clock", days: [0, 3], at: { hour: 2, minute: 5 } },
    });

    expect((q(el, "[data-test=days-mode]") as HTMLElement & { value: string }).value).toBe(
      "weekdays",
    );
    expect((q(el, "[data-test=weekday-0]") as HTMLInputElement).checked).toBe(true);
    expect((q(el, "[data-test=weekday-3]") as HTMLInputElement).checked).toBe(true);
    expect((q(el, "[data-test=weekday-1]") as HTMLInputElement).checked).toBe(false);
    expect((q(el, "[data-test=at-time]") as WtInput).value).toBe("02:05");
    // The pre-fill reads back equal to what the box runs: Save is quiet.
    const save = q(el, "[data-test=save-settings]") as HTMLElementTagNameMap["wt-button"];
    expect([save.variant, save.disabled]).toEqual(["secondary", true]);

    setInput(el, "[data-test=retain-count]", "8");
    await el.updateComplete;
    q(el, "[data-test=save-settings]")!.click();

    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenCalledExactlyOnceWith({
        destinations: [{ kind: "local-fs", dir: "/mnt/usb/waitron" }],
        schedule: { kind: "wall-clock", days: [0, 3], at: { hour: 2, minute: 5 } },
        retention: { count: 8, days: 30 },
      }),
    );
  });

  it("leaves the schedule and retention at their defaults when the running policy is not one the form can author", async () => {
    const { el, api } = await mountWith({
      ...ENABLED,
      destinations: [],
      schedule: { kind: "interval", ms: 3_600_000 },
      retention: undefined,
    });

    expect((q(el, "[data-test=destination]") as HTMLElement & { value: string }).value).toBe("");
    setInput(el, "[data-test=destination]", "/mnt/usb/new");
    await el.updateComplete;
    q(el, "[data-test=save-settings]")!.click();

    await vi.waitFor(() =>
      expect(api.applyBackup).toHaveBeenCalledWith({
        destinations: [{ kind: "local-fs", dir: "/mnt/usb/new" }],
        schedule: { kind: "wall-clock", days: "daily", at: "auto" },
        retention: { count: 7, days: 30 },
      }),
    );
  });
});

describe("backup-screen retention boxes", () => {
  async function bottomOf(el: BackupScreen, id: string): Promise<string | null> {
    const actions = q(el, `[data-test=${id}]`) as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    await actions.updateComplete;
    return actions.shadowRoot!.querySelector("[role=alert]")?.textContent ?? null;
  }

  const boxError = (el: BackupScreen, box: "count" | "days"): string | null =>
    (q(el, `[data-test=retain-${box}]`) as (HTMLElement & { error: string }) | null)?.error || null;

  async function readyToApply(api: DashboardApi): Promise<BackupScreen> {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
    await el.updateComplete;
    return el;
  }

  const FORMS = [
    { box: "off", status: OFF, button: "[data-test=apply]", actions: "apply-actions" },
    {
      box: "on",
      status: ENABLED,
      button: "[data-test=save-settings]",
      actions: "settings-actions",
    },
  ];

  it("explains a partially typed backup time and sends nothing", async () => {
    setLocale("en-GB");
    const api = stubApi();
    const el = await readyToApply(api);
    await chooseOption(q(el, "[data-test=time-mode]")!, "fixed");
    await el.updateComplete;
    const at = q(el, "[data-test=at-time]") as WtInput;
    const input = at.shadowRoot!.querySelector("input")!;
    input.focus();
    await userEvent.keyboard("{Home}{Delete}{ArrowRight}{Delete}{ArrowLeft}04");
    expect(input.validity.badInput).toBe(true);
    q(el, "[data-test=apply]")!.click();
    await flush(el);
    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(at.shadowRoot!.textContent).toContain("Enter a valid time.");
  });

  it("a blank time of day sends nothing: the field turns red, focus moves to it, and Apply waits until it is filled", async () => {
    const api = stubApi();
    const el = await readyToApply(api);
    await chooseOption(q(el, "[data-test=time-mode]")!, "fixed");
    await el.updateComplete;
    const at = q(el, "[data-test=at-time]") as WtInput;
    expect(at.required).toBe(true);
    setInput(el, "[data-test=at-time]", "");
    await el.updateComplete;

    q(el, "[data-test=apply]")!.click();
    await flush(el);

    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(at.error).toBe(EMPTY_REQUIRED);
    expect(await bottomOf(el, "apply-actions")).toBe("1 campo no es válido.");
    expect(el.shadowRoot!.activeElement).toBe(at);
    expect(q(el, "[data-test=apply]")!.hasAttribute("disabled")).toBe(true);

    setInput(el, "[data-test=at-time]", "04:15");
    await el.updateComplete;
    expect(at.error).toBe("");
    expect(q(el, "[data-test=apply]")!.hasAttribute("disabled")).toBe(false);
    q(el, "[data-test=apply]")!.click();
    await flush(el);
    expect(api.applyBackup).toHaveBeenCalledWith(
      expect.objectContaining({
        schedule: { kind: "wall-clock", days: "daily", at: { hour: 4, minute: 15 } },
      }),
    );
  });

  it.each([
    { ...FORMS[0]!, blank: "count", other: "days", sent: { count: 5, days: 30 } },
    { ...FORMS[1]!, blank: "days", other: "count", sent: { count: 7, days: 5 } },
  ] as const)(
    "a blank box sends nothing: the box turns red, focus moves to it, and the button waits until it is filled, backups $box",
    async ({ status, button, actions, blank, other, sent }) => {
      const api = stubApi({}, status);
      const el = await readyToApply(api);
      setInput(el, `[data-test=retain-${blank}]`, "");
      await el.updateComplete;
      expect(q(el, button)!.hasAttribute("disabled")).toBe(false);

      q(el, button)!.click();
      await flush(el);

      expect(api.applyBackup).not.toHaveBeenCalled();
      expect(boxError(el, blank)).toBe(EMPTY_REQUIRED);
      expect(
        q(el, `[data-test=retain-${blank}]`)!
          .shadowRoot!.querySelector("input")!
          .getAttribute("aria-invalid"),
      ).toBe("true");
      expect(boxError(el, other)).toBeNull();
      expect(await bottomOf(el, actions)).toBe("1 campo no es válido.");
      expect(el.shadowRoot!.activeElement).toBe(q(el, `[data-test=retain-${blank}]`));
      expect(q(el, button)!.hasAttribute("disabled")).toBe(true);
      expect(alertText(el)).toBeUndefined();

      setInput(el, `[data-test=retain-${blank}]`, "5");
      await el.updateComplete;
      expect(boxError(el, blank)).toBeNull();
      expect(await bottomOf(el, actions)).toBeNull();
      expect(q(el, button)!.hasAttribute("disabled")).toBe(false);
      q(el, button)!.click();
      await flush(el);
      expect(api.applyBackup).toHaveBeenCalledWith(expect.objectContaining({ retention: sent }));
    },
  );

  it("zero, a negative and a fraction are refused by the form as a blank is", async () => {
    for (const value of ["0", "-3", "2.5"]) {
      history.replaceState(null, "", "/backup/view/scheduled");
      const api = stubApi();
      const el = await readyToApply(api);
      setInput(el, "[data-test=retain-days]", value);
      q(el, "[data-test=apply]")!.click();
      await flush(el);
      expect(api.applyBackup, value).not.toHaveBeenCalled();
      expect(boxError(el, "days"), value).toBe(t("backup.retention_invalid"));
      expect(q(el, "[data-test=retain-days]")!.shadowRoot!.activeElement).toBe(
        q(el, "[data-test=retain-days]")!.shadowRoot!.querySelector("input"),
      );
      cleanupWidgets();
    }
  });

  it("Cancel clears the form's messages", async () => {
    const api = stubApi(
      {
        applyBackup: vi.fn().mockRejectedValue({
          code: "backup.request_invalid",
          params: { field: "retention" },
          status: 400,
        }),
      },
      ENABLED,
    );
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    await flush(el);
    expect(boxError(el, "days")).toBe(t("backup.retention_invalid"));

    q(el, "[data-test=cancel-edit]")!.click();
    await el.updateComplete;

    expect(boxError(el, "days")).toBeNull();
    expect(await bottomOf(el, "settings-actions")).toBeNull();
    const save = q(el, "[data-test=save-settings]") as HTMLElementTagNameMap["wt-button"];
    expect([save.variant, save.disabled]).toEqual(["secondary", true]);
    await editDestination(el);
    expect(boxError(el, "days")).toBeNull();
    expect(save.hasAttribute("disabled")).toBe(false);
  });

  it.each(FORMS)(
    "the server's refusal of the retention shows under both boxes, moves focus to the first, and leaves the button working, backups $box",
    async ({ status, button, actions }) => {
      const api = stubApi(
        {
          applyBackup: vi.fn().mockRejectedValue({
            code: "backup.request_invalid",
            params: { field: "retention" },
            status: 400,
          }),
        },
        status,
      );
      const el = await readyToApply(api);
      await editDestination(el);

      q(el, button)!.click();
      await flush(el);

      expect(boxError(el, "count")).toBe(t("backup.retention_invalid"));
      expect(boxError(el, "days")).toBe(t("backup.retention_invalid"));
      expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=retain-count]"));
      expect(await bottomOf(el, actions)).toBe("2 campos no son válidos.");
      expect(alertText(el)).toBeUndefined();
      expect(q(el, button)!.hasAttribute("disabled")).toBe(false);

      setInput(el, "[data-test=retain-count]", "8");
      await el.updateComplete;
      expect(boxError(el, "count")).toBeNull();
      expect(boxError(el, "days")).toBeNull();
      expect(await bottomOf(el, actions)).toBeNull();
    },
  );

  it.each(FORMS)(
    "a whole number written as 7.0 or 1e2 is sent as 7 and 100, backups $box",
    async ({ status, button }) => {
      const api = stubApi({}, status);
      const el = await readyToApply(api);
      setInput(el, "[data-test=retain-count]", "7.0");
      setInput(el, "[data-test=retain-days]", "1e2");
      await el.updateComplete;

      q(el, button)!.click();
      await flush(el);

      expect(boxError(el, "count")).toBeNull();
      expect(boxError(el, "days")).toBeNull();
      expect(api.applyBackup).toHaveBeenCalledWith(
        expect.objectContaining({ retention: { count: 7, days: 100 } }),
      );
    },
  );
});

describe("backup-screen dates", () => {
  it.each([
    ["en-GB", "Yesterday 02:00"],
    ["es-ES", "Ayer 02:00"],
  ])("shows the last backup's time in %s", async (locale, last) => {
    setLocale(locale);
    vi.setSystemTime(new Date("2026-09-10T12:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, ENABLED),
    });
    await flush(el);
    expect((q(el, "[data-test=place-primary]") as WtMenuRow).value).toBe(last);
  });
});

describe("backup-screen fields", () => {
  type Combobox = HTMLElement & { options: { value: string }[]; value: string };
  type Stepper = HTMLElement & { value: string; min: number; label: string; required: boolean };

  it("the days and time choices are dropdowns showing the stored choice, and a pick shows what it opens", async () => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api: stubApi() });
    await flush(el);
    const days = q(el, "wt-combobox[data-test=days-mode]") as Combobox;
    const time = q(el, "wt-combobox[data-test=time-mode]") as Combobox;
    expect(days.options.map((o) => o.value)).toEqual(["daily", "weekdays"]);
    expect(days.value).toBe("daily");
    expect(time.options.map((o) => o.value)).toEqual(["auto", "fixed"]);
    expect(time.value).toBe("auto");

    await chooseOption(days, "weekdays");
    await chooseOption(time, "fixed");
    await el.updateComplete;
    expect(q(el, "[data-test=weekday-1]")).not.toBeNull();
    const at = q(el, "wt-input[data-test=at-time]") as HTMLElement & {
      type: string;
      value: string;
    };
    expect(at.type).toBe("time");
    expect(at.value).toBe("03:00");
    expect(at.getAttribute("label")).toBe(t("backup.schedule.at"));
  });

  it("each retention box is a whole-number stepper from 1 under its own name", async () => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api: stubApi() });
    await flush(el);
    for (const box of ["count", "days"] as const) {
      const stepper = q(el, `wt-number-stepper[name=retention-${box}]`) as Stepper;
      expect(stepper, box).not.toBeNull();
      expect(stepper.min).toBe(1);
      expect(stepper.required).toBe(true);
      expect(stepper.label).toBe(t(`backup.retention.${box}`));
    }
    expect((q(el, "wt-number-stepper[name=retention-count]") as Stepper).value).toBe("7");
  });
});

describe("backup-key configuration refusal", () => {
  for (const locale of ["en-GB", "es-ES"] as const) {
    it(`apply explains key uncertainty and stays ready after a mismatch in ${locale}`, async () => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const refusal = { code: "backup.effective_mismatch" };
        const write = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(ENABLED);
        const api = stubApi({ applyBackup: write }, { ...OFF, recoveryKeySet: true });
        const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
        await flush(el);
        setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
        await el.updateComplete;
        const action = q(el, "[data-test=apply]") as HTMLElementTagNameMap["wt-button"];
        expect(action.disabled).toBe(false);
        action.click();
        await vi.waitFor(() =>
          expect(archiveAlertText(el)?.trim()).toBe(codeMessage(refusal.code)),
        );
        expect(archiveAlertText(el)?.trim()).toBe(
          locale === "en-GB"
            ? "The box could not confirm which backup key its backups use. The key it loaded differs from the one it has saved."
            : "El servidor no ha podido confirmar qué clave usan sus copias. La clave que ha cargado es distinta de la que tiene guardada.",
        );
        expect(write).toHaveBeenCalledTimes(1);
        expect(action.disabled).toBe(false);
        action.click();
        await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
        await flush(el);
        expect(archiveAlertText(el)).toBeUndefined();
        expect(q(el, "[data-test=save-settings]")).not.toBeNull();
      } finally {
        setLocale(before);
      }
    });
  }
});

/** What the amber notice over the form says, if it is there. */
const noticeText = (el: BackupScreen) => q(el, "wt-banner[tone=warning]")?.textContent?.trim();
/** The last line above the form's buttons. */
const reloadLine = (el: BackupScreen) =>
  [...q(el, "wt-form-actions")!.shadowRoot!.querySelectorAll("[role=alert]")]
    .at(-1)
    ?.textContent?.replace(/\s+/g, " ")
    .trim();

describe("A1089 unreadable archive settings choices", () => {
  const NO_KEY = ["backup.recovery_key_missing", "backup.recovery_key_too_short"];
  const unusable = (code = "") =>
    NO_KEY.includes(code)
      ? codeMessage(code)
      : currentLocale() === "en-GB"
        ? "Scheduled backups are off because this box couldn't use the saved settings. Existing backups aren't affected. Check the settings and press Turn on backups to restart scheduled backups."
        : `${t("backup.fault.settings_unusable.first")}. ${t("backup.fault.settings_unusable.reason")}`;
  for (const locale of ["en-GB", "es-ES"] as const) {
    it(`shows a refusal and applies corrected choices (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi(
          {},
          {
            ...OFF,
            loadErrorCode: "backup.archive_settings_invalid",
            recoveryKeySet: true,
            keyFingerprint: "ab12cd34",
          },
        );
        vi.mocked(api.applyBackup).mockRejectedValueOnce({
          code: "backup.request_invalid",
          params: { field: "dir" },
        });
        const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
        await flush(el);
        const apply = () => q(el, "[data-test=apply]") as HTMLElement & { disabled: boolean };
        expect(apply().textContent!.trim()).toBe(t("backup.apply"));
        expect(noticeText(el)).toBe(unusable());
        expect(api.applyBackup).not.toHaveBeenCalled();
        setInput(el, "[data-test=retain-count]", "7");
        setInput(el, "[data-test=retain-days]", "30");
        setInput(el, "[data-test=destination]", "/mnt/usb/unavailable");
        await el.updateComplete;
        apply().click();
        await flush(el);
        expect(q(el, "[data-test=destination]")!.getAttribute("error")).toBeTruthy();
        expect((q(el, "[data-test=destination]") as WtInput).value).toBe("/mnt/usb/unavailable");
        expect(noticeText(el)).toBe(unusable());
        setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
        await el.updateComplete;
        expect(apply().disabled).toBe(false);
        apply().click();
        await flush(el);
        expect(api.applyBackup).toHaveBeenCalledTimes(2);
        expect(api.applyBackup).toHaveBeenLastCalledWith({
          destinations: [{ kind: "local-fs", dir: "/mnt/usb/waitron" }],
          schedule: { kind: "wall-clock", days: "daily", at: "auto" },
          retention: { count: 7, days: 30 },
        });
        expect(noticeText(el)).toBeUndefined();
        expect((q(el, "[data-test=destination]") as WtInput).value).toBe("/mnt/usb/waitron");
        expect(api.rotateBackupKey).not.toHaveBeenCalled();
      } finally {
        setLocale(previous);
      }
    });

    it.each(["backup.archive_settings_invalid", "credentials.decrypt_failed", ...NO_KEY])(
      `says over the form, in the words of Backups, why backups are off after %s (${locale})`,
      async (loadErrorCode) => {
        const previous = currentLocale();
        setLocale(locale);
        try {
          const recoveryKeyTooShort = loadErrorCode === NO_KEY[1];
          const api = stubApi({}, { ...OFF, loadErrorCode, recoveryKeyTooShort });
          const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
          await flush(el);
          expect(noticeText(el)).toBe(unusable(loadErrorCode));
          expect(q(el, "[data-test=evidence-open]")).not.toBeNull();
          expect(q(el, ".unusable")!.nextElementSibling).toBe(q(el, "#backup-body"));
          expect(q(el, "[data-test=apply]")!.textContent!.trim()).toBe(t("backup.apply"));
        } finally {
          setLocale(previous);
        }
      },
    );

    /** Turns backups on from a box holding a key, answering `answer`; returns the reload line. */
    async function reloadLineAfterApply(answer: BackupWriteAnswer): Promise<{
      el: BackupScreen;
      line: string;
    }> {
      const held = { ...OFF, recoveryKeySet: true, keyFingerprint: "ab12cd34" };
      const api = stubApi({ applyBackup: vi.fn().mockResolvedValue(answer) }, held);
      const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
      await flush(el);
      setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
      await el.updateComplete;
      q(el, "[data-test=apply]")!.click();
      await flush(el);
      expect(api.applyBackup).toHaveBeenCalledOnce();
      return { el, line: reloadLine(el)! };
    }

    it(`a save whose reload failed with no words of its own says what retries, not "try again" (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const { el, line } = await reloadLineAfterApply({
          ...OFF,
          recoveryKeySet: true,
          reloadErrorCode: "unknown",
        });
        expect(hasCodeMessage("unknown")).toBe(false);
        expect(line).not.toContain(codeMessage("unknown"));
        if (locale === "en-GB")
          expect(line).toBe(
            "Your changes have been saved, but this box couldn't load them. Scheduled backups may be off until the new settings are loaded. This box will try again when it restarts, or when the scheduled backup settings are saved again.",
          );
        expect(line).toBe(
          `${t("backup.reload_failed_after_save")} ${t("backup.reload_failed_retry")}`,
        );
        expect(line).not.toMatch(/support|soporte|manager|responsable|encargad/i);
        expect(noticeText(el)).toBeUndefined();
      } finally {
        setLocale(previous);
      }
    });

    it.each([
      ["backup.recovery_key_missing", true],
      ["backup.archive_settings_invalid", true],
      ["credentials.decrypt_failed", false],
    ])(
      `a save whose reload left settings unusable with %s gives its reason where it has one, and never says the box tries again (${locale})`,
      async (code, worded) => {
        const previous = currentLocale();
        setLocale(locale);
        try {
          const { el, line } = await reloadLineAfterApply({
            ...OFF,
            recoveryKeySet: true,
            loadErrorCode: code,
            backupStatus: { configured: false, loadErrorCode: code },
            reloadErrorCode: code,
          });
          expect(hasCodeMessage(code)).toBe(worded);
          expect(line).toBe(
            t("backup.reload_failed_after_save") + (worded ? ` ${codeMessage(code)}` : ""),
          );
          expect(noticeText(el)).toBe(unusable(code));
        } finally {
          setLocale(previous);
        }
      },
    );

    it(`a save whose reload failed with words of its own still shows them (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const { line } = await reloadLineAfterApply({
          ...OFF,
          recoveryKeySet: true,
          reloadErrorCode: "backup.reload_in_progress",
        });
        expect(line).toBe(
          `${t("backup.reload_failed_after_save")} ${codeMessage("backup.reload_in_progress")}`,
        );
      } finally {
        setLocale(previous);
      }
    });
  }
});

describe("A1089 what the box recorded", () => {
  const evidenceDialog = (el: BackupScreen) =>
    el.shadowRoot!.querySelector<BackupSettingsEvidenceDialog>(
      "dashboard-backup-settings-evidence",
    );
  const evidenceButton = (el: BackupScreen) => q(el, "[data-test=evidence-open]");
  const FAILED: BackupStatusView = {
    ...OFF,
    loadErrorCode: "credentials.decrypt_failed",
    recoveryKeySet: true,
  };

  for (const [locale, words] of [
    ["en-GB", en],
    ["es-ES", es],
  ] as const) {
    it(`offers the dialog beside the load failure, labelled as its heading (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
          api: stubApi({}, FAILED),
          canManage: true,
        });
        await flush(el);
        const button = evidenceButton(el);
        expect(button).not.toBeNull();
        expect(button!.previousElementSibling).toBe(q(el, "wt-banner"));
        expect(button!.textContent!.trim()).toBe(words["backup_evidence.heading"]);
      } finally {
        setLocale(previous);
      }
    });

    it(`the alert for unusable settings says why backups are off (${locale})`, () => {
      expect(alertMessage("backup.archive_settings_unusable", {}, locale)).toBe(
        locale === "en-GB"
          ? "Scheduled backups are off because this box couldn't use the saved settings. Existing backups aren't affected. Check the scheduled backup settings and turn backups on again."
          : "Las copias programadas están desactivadas porque este servidor no ha podido usar los ajustes guardados. Las copias que ya tienes no se ven afectadas. Revisa los ajustes de las copias programadas y vuelve a activarlas.",
      );
    });
  }

  it("shows no button and no open dialog when the settings loaded", async () => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, OFF),
      canManage: true,
    });
    await flush(el);
    expect(evidenceButton(el)).toBeNull();
    expect(evidenceDialog(el)?.open ?? false).toBe(false);
  });

  it("removes the button once a later status read finds the settings loaded", async () => {
    const api = stubApi({}, FAILED);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
    });
    await flush(el);
    expect(evidenceButton(el)).not.toBeNull();

    vi.mocked(api.getBackupStatus).mockResolvedValue(OFF);
    api.liveData.invalidate([{ type: "backup_status" }]);
    await vi.waitFor(() => expect(api.getBackupStatus).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(noticeText(el)).toBeUndefined();
    expect(evidenceButton(el)).toBeNull();
  });

  it("opens the dialog on the screen's api, reading only then, and closes it on its close event", async () => {
    const answers = apiAnswering(() => Promise.resolve(evidence()));
    const api = stubApi(answers, FAILED);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
    });
    await flush(el);
    expect(answers.getBackupSettingsEvidence).not.toHaveBeenCalled();
    evidenceButton(el)!.click();
    await flush(el);
    const dialog = evidenceDialog(el)!;
    expect(dialog.open).toBe(true);
    expect(dialog.api).toBe(api);
    await vi.waitFor(() => expect(answers.getBackupSettingsEvidence).toHaveBeenCalledOnce());
    dialog.dispatchEvent(new CustomEvent("evidence-close", { bubbles: true, composed: true }));
    await flush(el);
    expect(evidenceDialog(el)?.open ?? false).toBe(false);
    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(api.rotateBackupKey).not.toHaveBeenCalled();
  });

  it("lets the dialog's administrator sign-in reach past the screen", async () => {
    const answers = apiAnswering(() => Promise.reject({ code: "authorization.not_permitted" }));
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi(answers, FAILED),
      canManage: true,
    });
    await flush(el);
    const heard = vi.fn();
    el.addEventListener("admin-sign-in", heard);
    evidenceButton(el)!.click();
    await flush(el);
    const signIn = () =>
      evidenceDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-test=admin-sign-in]");
    await expect.poll(signIn).not.toBeNull();
    signIn()!.click();
    expect(heard).toHaveBeenCalledOnce();
  });
});

it.each(["at-time", "retain-count", "retain-days"])(
  "submits backup choices with Enter from %s",
  async (id) => {
    const api = stubApi();
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
    await chooseOption(q(el, "[data-test=time-mode]")!, "fixed");
    await chooseOption(q(el, "[data-test=days-mode]")!, "weekdays");
    await el.updateComplete;
    expect(q(el, "[data-test=weekday-1]")!.getAttribute("name")).toBe("backup-weekday-1");
    const control = q(el, `[data-test=${id}]`)!;
    await (control as WtInput).updateComplete;
    control
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await flush(el);
    expect(api.applyBackup).toHaveBeenCalledOnce();
  },
);

describe("the form's action row in a short scroller", () => {
  it.each([
    { form: "turning backups on", status: OFF, above: null, row: "apply" },
    { form: "editing the settings", status: ENABLED, above: ".places", row: "save-settings" },
  ])(
    "is held in view under its form for $form, and stays out of view beside the places",
    async ({ status, above, row }) => {
      const { el, host } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
        api: stubApi({}, status),
        canManage: true,
      });
      await flush(el);
      host.style.height = "200px";
      host.style.overflow = "auto";
      const first = q(el, "[data-test=archive-destination]")!;
      const actions = q(el, `[data-test=${row}]`)!.closest("wt-form-actions")!;
      const view = host.getBoundingClientRect();
      if (above) {
        q(el, above)!.scrollIntoView({ block: "end" });
        expect(first.getBoundingClientRect().top).toBeGreaterThanOrEqual(view.bottom);
        expect(actions.getBoundingClientRect().top).toBeGreaterThanOrEqual(view.bottom);
      }

      first.scrollIntoView({ block: "start" });
      const box = actions.getBoundingClientRect();
      expect(host.scrollTop).toBeGreaterThan(0);
      expect(box.top).toBeGreaterThanOrEqual(view.top);
      expect(box.bottom).toBeLessThanOrEqual(view.bottom + 0.5);
    },
  );
});

it.each(["scheduled", "continuous"])(
  "offers one administrator sign-in for a permission refusal on the %s page",
  async (view) => {
    history.replaceState(null, "", `/backup/view/${view}`);
    const api = stubApi({
      getBackupStatus: vi.fn().mockRejectedValue({
        code: "authorization.not_permitted",
        params: { permission: "system.manage" },
      }),
      getStreamSettings: vi.fn().mockRejectedValue({
        code: "authorization.not_permitted",
        params: { permission: "system.manage" },
      }),
    });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    const buttons = el.shadowRoot!.querySelectorAll<HTMLElement>(
      "[data-test=backup-admin-sign-in]",
    );
    expect(buttons).toHaveLength(1);
    const messages = [
      ...el.shadowRoot!.querySelectorAll(".form-message"),
      ...(q(el, "dashboard-stream-settings")?.shadowRoot!.querySelectorAll(".form-message") ?? []),
    ].map((message) => message.textContent);
    expect(messages).toEqual([codeMessage("authorization.not_permitted")]);
    expect(buttons[0]!.textContent!.trim()).toBe(t("staff.sign_in_as_admin"));
    const heard = vi.fn();
    document.body.addEventListener("admin-sign-in", heard);
    try {
      buttons[0]!.click();
      expect(heard).toHaveBeenCalledOnce();
    } finally {
      document.body.removeEventListener("admin-sign-in", heard);
    }
  },
);

it("keeps a refused Turn off beside its button, an administrator sign-in between the two", async () => {
  const denied = { code: "authorization.not_permitted", params: { permission: "system.manage" } };
  const api = stubApi({ disableBackup: vi.fn().mockRejectedValue(denied) }, ENABLED);
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
  await flush(el);
  q(el, "[data-test=turn-off]")!.click();
  await flush(el);
  q(el, "[data-test=turn-off]")!.click();
  await flush(el);
  expect(api.disableBackup).toHaveBeenCalledOnce();
  const signIn = q(el, ".turn-off-actions")!.previousElementSibling as HTMLElement;
  expect(signIn.dataset["test"]).toBe("backup-admin-sign-in");
  expect(signIn.previousElementSibling?.closest("[data-error]")?.textContent).toBe(
    codeMessage(denied.code),
  );
  expect(el.shadowRoot!.querySelectorAll("[data-test=backup-admin-sign-in]")).toHaveLength(1);
});

it("offers administrator sign-in when only the stream panel refuses permission", async () => {
  history.replaceState(null, "", "/backup/view/continuous");
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
    api: stubApi(
      {
        getStreamSettings: vi.fn().mockRejectedValue({
          code: "authorization.not_permitted",
          params: { permission: "system.manage" },
        }),
      },
      ENABLED,
    ),
  });
  await flush(el);
  expect(
    q(el, "dashboard-stream-settings")!.parentElement!.querySelector(
      "[data-test=backup-admin-sign-in]",
    ),
  ).not.toBeNull();
});
it.each(["turn-on", "settings"] as const)(
  "a short-key refusal at a %s Save explains why the key cannot be used and offers no key step",
  async (source) => {
    const api = stubApi(
      { applyBackup: vi.fn().mockRejectedValue({ code: "backup.recovery_key_too_short" }) },
      source === "settings" ? ENABLED : { ...OFF, recoveryKeySet: true },
    );
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    await editDestination(el);
    q(el, source === "settings" ? "[data-test=save-settings]" : "[data-test=apply]")!.click();
    await vi.waitFor(() =>
      expect(archiveAlertText(el)?.trim()).toBe(
        "La clave de las copias que tiene este servidor es demasiado corta.",
      ),
    );
    expect(q(el, "[data-test=recovery-key-action]")).toBeNull();
    expect(api.applyBackup).toHaveBeenCalledOnce();
  },
);

it("does not offer administrator sign-in for a connection failure", async () => {
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
    api: stubApi({ getBackupStatus: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
  });
  await flush(el);
  expect(q(el, "[data-test=backup-admin-sign-in]")).toBeNull();
});

it.each(["settings", "turn-on"])(
  "offers administrator sign-in beside a refused %s Save",
  async (source) => {
    const api = stubApi(
      {
        applyBackup: vi.fn().mockRejectedValue({
          code: "authorization.not_permitted",
          params: { permission: "system.manage" },
        }),
      },
      source === "settings" ? ENABLED : { ...OFF, recoveryKeySet: true },
    );
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    const action = source === "settings" ? "save-settings" : "apply";
    const actions = source === "settings" ? "settings-actions" : "apply-actions";
    await editDestination(el);
    q(el, `[data-test=${action}]`)!.click();
    await vi.waitFor(() =>
      expect(q(el, `[data-test=${actions}] [data-test=backup-admin-sign-in]`)).not.toBeNull(),
    );
    expect(q(el, "[data-test=backup-admin-sign-in]")!.getAttribute("variant")).toBe("secondary");
    expect(el.shadowRoot!.querySelectorAll("[data-test=backup-admin-sign-in]")).toHaveLength(1);
  },
);

describe("the pages behind Backups", () => {
  async function mountAt(path: string, props: Partial<BackupScreen> = {}): Promise<BackupScreen> {
    setLocale("en-GB");
    history.replaceState(null, "", path);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({ getRecoveryPackStatus: async () => PACK_UP_TO_DATE }, ENABLED),
      canManage: true,
      onboardingIntent: "live",
      ...props,
    });
    await flush(el);
    return el;
  }

  function goTo(path: string): void {
    history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }

  async function leaveAndReturn(el: BackupScreen): Promise<void> {
    for (const name of ["pack", "scheduled"]) {
      goTo(`/backup/view/${name}`);
      await flush(el);
    }
  }

  const CARDS = {
    scheduled: "#backup-body",
    continuous: "dashboard-stream-settings",
    pack: "dashboard-recovery-pack-card",
    keys: "dashboard-recovery-pack-card",
    export: "dashboard-backup-configuration-export",
  } as const;

  const shownCards = (el: BackupScreen) =>
    [...new Set(Object.values(CARDS))].filter((selector) => q(el, selector) !== null);

  it("offers Connect again instead of restart or diagnostics for a disconnected Cloud copy", async () => {
    const el = await mountAt("/backup/view/continuous", {
      api: stubApi(
        {
          getStreamSettings: async () =>
            stream({
              state: "off",
              reason: "start_failed",
              stateSince: "2026-12-24T12:00:00Z",
              toCloud: true,
            }),
        },
        STATES["cloud-disconnected"].status,
      ),
    });
    const panel = panelOf(el);
    expect(
      panel.querySelector('[data-test="stream-state"] .fault > span')?.textContent?.trim(),
    ).toBe(
      "This box is no longer connected to Waitron Cloud. New changes and backups from this box aren't being saved to Waitron Cloud, but you can keep selling. Use Connect again to restart them.",
    );
    expect(panel.querySelector('wt-button[href="/cloud"]')?.textContent?.trim()).toBe(
      "Connect again",
    );
    expect(
      panel.querySelector('[data-test="restart"], [data-test="go-to-diagnostics"]'),
    ).toBeNull();
  });

  it("gives live backup the scheduled page width", async () => {
    const [width, height] = [innerWidth, innerHeight];
    onTestFinished(() => page.viewport(width, height));
    await page.viewport(1280, 800);
    const el = await mountAt("/backup/view/continuous");
    expect(q(el, CARDS.continuous)!.getBoundingClientRect().width).toBe(704);
  });

  it.each([
    ["scheduled", "Scheduled backup"],
    ["continuous", "Live backup"],
    ["pack", "Recovery pack"],
    ["keys", "Keys and backup check"],
    ["export", "Configuration export"],
  ] as const)("opens the page its address names: %s", async (name, title) => {
    const el = await mountAt(`/backup/view/${name}`);
    expect(shownCards(el)).toEqual([CARDS[name]]);
    if (name === "pack" || name === "keys")
      expect((q(el, CARDS[name]) as RecoveryPackCard).section).toBe(name);
    await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent(title);
    expect(page.getByRole("heading", { name: title, exact: true }).all()).toHaveLength(1);
    const back = page.getByRole("link", { name: "Backups ›", exact: true });
    await expect.element(back).toHaveAttribute("href", "/backup");
  });

  it("uses the scheduled page width and spacing for the keys and check cards", async () => {
    const [width, height] = [innerWidth, innerHeight];
    onTestFinished(() => page.viewport(width, height));
    await page.viewport(1280, 800);
    const el = await mountAt("/backup/view/keys", {
      api: stubApi(
        { getRecoveryPackStatus: async () => ({ ...PACK_UP_TO_DATE, canCheckBackup: true }) },
        ENABLED,
      ),
    });
    const keys = q(el, CARDS.keys) as RecoveryPackCard;
    await expect.poll(() => keys.shadowRoot!.querySelectorAll(".box").length).toBe(2);
    const [check, details] = [...keys.shadowRoot!.querySelectorAll(".box")].map((node) =>
      node.getBoundingClientRect(),
    );
    expect(check!.width).toBe(704);
    expect(details!.top - check!.bottom).toBe(24);
  });

  it.each([
    ["an unknown page", "/backup/view/elsewhere", {}],
    ["the live backup in Demo", "/backup/view/continuous", { onboardingIntent: "demo" }],
    ["the export in Demo", "/backup/view/export", { onboardingIntent: "demo" }],
    ["the recovery pack without its permission", "/backup/view/pack", { canManage: false }],
    ["the keys without their permission", "/backup/view/keys", { canManage: false }],
  ] as const)("%s shows the front", async (_what, path, props) => {
    const el = await mountAt(path, props);
    await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent("Backups");
    expect(q(el, "dashboard-backup-front")).not.toBeNull();
    expect(q(el, "nav.parent-link")).toBeNull();
  });

  it("Turn off asks again after leaving the page and coming back, and an old refusal is gone", async () => {
    const disableBackup = vi.fn().mockRejectedValue({ code: "backup.apply_failed" });
    const el = await mountAt("/backup/view/scheduled", {
      api: stubApi({ disableBackup }, ENABLED),
    });
    const turnOff = () => q(el, "[data-test=turn-off]")!;
    turnOff().click();
    await flush(el);
    turnOff().click();
    await flush(el);
    expect(disableBackup).toHaveBeenCalledOnce();
    expect(alertText(el)).toBeTruthy();
    turnOff().click();
    await flush(el);
    expect(turnOff().dataset.armed).toBe("true");

    await leaveAndReturn(el);
    expect(alertText(el)).toBeUndefined();
    expect(turnOff().dataset.armed).toBeUndefined();
    turnOff().click();
    await flush(el);
    expect(disableBackup).toHaveBeenCalledOnce();
  });

  it("forgets a typed storage secret when the page changes", async () => {
    const el = await mountAt("/backup/view/scheduled", { api: stubApi({}, OFF) });
    await chooseOption(q(el, "[data-test=archive-destination]")!, "custom-s3");
    await flush(el);
    const secret = () => q(el, "wt-input[name=archive-bucket-secret-access-key]") as WtInput;
    secret().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "s3cret" } }));
    await flush(el);
    expect(secret().value).toBe("s3cret");
    await leaveAndReturn(el);
    expect(secret().value).toBe("");
  });

  it("forgets the settings form's refusals when the page changes", async () => {
    const el = await mountAt("/backup/view/scheduled", {
      api: stubApi(
        { applyBackup: vi.fn().mockRejectedValue({ code: "backup.archive_test_failed" }) },
        ENABLED,
      ),
    });
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    const refusal = () => (q(el, "[data-test=settings-actions]") as WtFormActions).error;
    await vi.waitFor(() => expect(refusal()).not.toBe(""));
    await leaveAndReturn(el);
    expect(refusal()).toBe("");
  });

  it("the front reads again what one page could not", async () => {
    let fail = true;
    const answer = await stubApi().getStreamSettings();
    const getStreamSettings = vi.fn(async () => {
      if (fail) throw { code: "connection.failed" };
      return answer;
    });
    const el = await mountAt("/backup/view/continuous", {
      api: stubApi({ getStreamSettings }, ENABLED),
    });
    await expect.poll(() => panelOf(el).querySelector("[data-first-read-failed]")).not.toBeNull();
    fail = false;
    goTo("/backup");
    await expect.poll(() => front(el, "[data-test=copy-first-line]")).not.toBeNull();
    expect(front(el, "[data-first-read-failed]")).toBeNull();
  });

  it.each(["/backup?recovery-pack=make", "/backup/view/pack?recovery-pack=make"])(
    "the linked Print opens the window on the pack page, and it is still open after the address has been cleaned: %s",
    async (path) => {
      const el = await mountAt(path);
      const card = q(el, "dashboard-recovery-pack-card") as RecoveryPackCard;
      const isOpen = () =>
        card
          .shadowRoot!.querySelector("dashboard-recovery-pack-dialog")
          ?.shadowRoot?.querySelector("wt-dialog")
          ?.shadowRoot?.querySelector("dialog")?.open;
      await expect.poll(isOpen).toBe(true);
      await expect.poll(() => location.pathname + location.search).toBe("/backup/view/pack");
      await flush(el);
      expect(q(el, "dashboard-recovery-pack-card")).toBe(card);
      expect(isOpen()).toBe(true);
    },
  );

  it("Change location opens the form", async () => {
    const listAlerts = vi.fn().mockResolvedValue(answers(STATES["location-refused"]).alerts);
    const el = await mountAt("/backup", {
      api: stubApi(
        { getStreamSettings: vi.fn().mockResolvedValue(STREAM_ON), listAlerts },
        ENABLED,
      ),
    });
    await expect.poll(() => front(el, "[data-test=mend]")).not.toBeNull();
    await page.getByRole("link", { name: "Change location", exact: true }).click();
    await expect.poll(() => location.pathname).toBe("/backup/view/continuous");
    // The app's navigation guard tells the screen of its own move; there is none here.
    goTo("/backup/view/continuous");
    await expect.poll(() => panelOf(el).querySelector("wt-input[name=bucket-name]")).not.toBeNull();
    goTo("/backup");
    await flush(el);
    goTo("/backup/view/continuous");
    await expect.poll(() => panelOf(el).querySelector("[data-test=stream-status]")).not.toBeNull();
    expect(panelOf(el).querySelector("wt-input[name=bucket-name]")).toBeNull();
  });

  it("the front asks for a new pack after a save changed where the copies go", async () => {
    const api = stubApi({}, ENABLED);
    vi.mocked(api.getRecoveryPackStatus).mockResolvedValue(PACK_UP_TO_DATE);
    vi.mocked(api.applyBackup).mockImplementation(async () => {
      vi.mocked(api.getRecoveryPackStatus).mockResolvedValue({
        ...PACK_UP_TO_DATE,
        copiesChanged: true,
      });
      return ENABLED;
    });
    const el = await mountAt("/backup", { api });
    const packRow = () => front(el, "[data-test=row-pack]")?.textContent ?? "";
    await expect.poll(() => front(el, "[data-test=row-pack]")).not.toBeNull();
    expect(packRow()).not.toContain(t("backup.front.pack_out_of_date"));
    goTo("/backup/view/scheduled");
    await expect.poll(() => q(el, "[data-test=save-settings]")).not.toBeNull();
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    await expect.poll(() => vi.mocked(api.applyBackup).mock.calls.length).toBe(1);
    goTo("/backup");
    await expect.poll(packRow).toContain(t("backup.front.pack_out_of_date"));
  });
});

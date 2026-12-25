import { useLocale } from "../testing/locale-setup.js";
import { LiveData, hasCodeMessage } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { alertMessage } from "../i18n/alerts.js";
import { formatMoney } from "@waitron/shared";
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
import { en, es, regionalDashboardCatalogues } from "../i18n/strings.js";
import type { RecoveryPackCard } from "./recovery-pack-card.js";
import type { StreamSettingsPanel } from "./stream-settings-panel.js";
import type { WtFormActions, WtInput } from "@waitron/ui";

useLocale("es-ES");

afterEach(cleanupWidgets);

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

it("shows the Galician Backups heading from navigation", async () => {
  setLocale("gl-ES");
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
    api: stubApi({}, OFF),
    canManage: true,
  });
  await flush(el);
  expect(el.shadowRoot?.querySelector("h1")?.textContent?.trim()).toBe(
    regionalDashboardCatalogues["gl-ES"]["nav.backup"],
  );
});

it.each([
  ["ca-ES", "Còpia contínua a la teva ubicació de la còpia de seguretat"],
  ["ca-ES-valencia", "Còpia contínua a la teua ubicació de la còpia de seguretat"],
] as const)("shows Backups and its continuous copy in %s", async (locale, continuousCopy) => {
  setLocale(locale);
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
    api: stubApi({}, OFF),
    canManage: true,
    onboardingIntent: "demo",
  });
  await flush(el);
  expect(el.shadowRoot?.querySelector("h1")?.textContent?.trim()).toBe("Còpies de seguretat");
  expect(el.shadowRoot?.querySelector("#stream-demo-title")?.textContent?.trim()).toBe(
    continuousCopy,
  );
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "offers to check a backup from the recovery pack card in %s",
  async (locale) => {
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
    setLocale(locale);
    await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, OFF),
      canManage,
    });
    const links = page.getByRole("link", { name: label, exact: true });
    await expect.poll(() => links.all().length).toBe(1);
    await expect.element(links).toBeVisible();
    await expect.element(links).toHaveAttribute("href", href);
  },
);

it("offers the manager the recovery pack card first, even with archives and bucket streaming off", async () => {
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
    api: stubApi({}, OFF),
    canManage: true,
  });
  const panel = el.shadowRoot!.querySelector("dashboard-recovery-pack-card");
  expect(panel).not.toBeNull();
  expect(panel!.api).toBe(el.api);
  expect(panel!.canManage).toBe(true);
  expect(el.shadowRoot!.querySelector(".card")!.contains(panel)).toBe(true);
});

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
      "The backup status could not be loaded.",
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

it.each([390, 1280])(
  "spaces the status's failed-load panel from the card above and the section below, at the content's width, at %i pixels",
  async (viewport) => {
    const [width, height] = [innerWidth, innerHeight];
    onTestFinished(() => page.viewport(width, height));
    await page.viewport(viewport, 800);
    await expect.poll(() => innerWidth).toBe(viewport);
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("en-GB");
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({
        getBackupStatus: vi.fn().mockRejectedValue({ code: "server.internal" }),
        getRecoveryPackStatus: async () => PACK_UP_TO_DATE,
      }),
      canManage: true,
    });
    await vi.waitFor(() => expect(q(el, "[data-first-read-failed]")).not.toBeNull());
    expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      "The backup status could not be loaded.",
    );
    const panel = q(el, "[data-first-read-failed]")!.getBoundingClientRect();
    const above = q(el, ".card.recovery-pack")!.getBoundingClientRect();
    const below = q(el, "dashboard-stream-settings")!.closest(".card")!.getBoundingClientRect();
    expect(panel.top - above.bottom).toBeGreaterThanOrEqual(16);
    expect(below.top - panel.bottom).toBeGreaterThanOrEqual(16);
    expect(panel.width).toBe(below.width);
  },
);

it.each(["en-GB", "es-ES"])(
  "fits the recovery-pack action labels on one line each on a desktop in %s",
  async (locale) => {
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
    await expect.poll(() => buttons().length).toBe(3);

    const labels = buttons().map((button) => {
      const label = document.createRange();
      label.selectNodeContents(button);
      return new Set(
        [...label.getClientRects()].filter((rect) => rect.width > 0).map((rect) => rect.top),
      ).size;
    });
    expect(labels).toEqual([1, 1, 1]);
  },
);

it("does not offer key replacement without system.manage", async () => {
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
  "draws the configuration export card for setup choice %s: %s",
  async (onboardingIntent, shown) => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, OFF),
      canManage: true,
      onboardingIntent,
    });
    expect(el.shadowRoot!.querySelector("#configuration-export-title") !== null).toBe(shown);
    expect(el.shadowRoot!.querySelector("[data-test=configuration-export]") !== null).toBe(shown);
  },
);

it.each([
  ["prepare", true],
  ["live", true],
  [undefined, true],
  ["demo", false],
] as const)(
  "offers the bucket copy for setup choice %s: %s, and otherwise says a Demo venue offers none",
  async (onboardingIntent, offered) => {
    const api = stubApi({}, OFF);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
      onboardingIntent,
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("dashboard-stream-settings") !== null).toBe(offered);
    const line = el.shadowRoot!.querySelector<HTMLElement>("[data-test=stream-demo]");
    expect(line !== null).toBe(!offered);
    if (!offered) {
      await expect.element(line!).toBeVisible();
      expect(line!.textContent?.trim()).toBe(t("stream.demo"));
      expect(api.getStreamSettings).not.toHaveBeenCalled();
    }
  },
);

it("words the Demo venue's bucket-copy line in English and Spanish", () => {
  expect(en["stream.demo"]).toBe("A Demo venue does not offer a copy to your backup location.");
  expect(es["stream.demo"]).toBe(
    "Un local en Demostración no ofrece copia en tu ubicación de la copia de seguridad.",
  );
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
const PACK_OUT_OF_DATE: RecoveryPackStatus = {
  ...PACK_UP_TO_DATE,
  cloudMissing: true,
};

const panelOf = (el: BackupScreen) =>
  el.shadowRoot!.querySelector("dashboard-stream-settings")!.shadowRoot!;

async function flush(el: BackupScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const q = (el: BackupScreen, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
const alertText = (el: BackupScreen) =>
  q(el, "[role=alert]:not([data-test=reload-failed] *)")?.textContent;
const archiveAlertText = (el: BackupScreen) =>
  el
    .shadowRoot!.querySelector("[data-test=apply-actions], [data-test=settings-actions]")
    ?.shadowRoot?.querySelector("[role=alert]")?.textContent;

async function configurationBottom(el: BackupScreen): Promise<string | null> {
  const actions = q(el, "[data-test=configuration-actions]") as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[role=alert]")?.textContent ?? null;
}

const configurationErrors = (el: BackupScreen): (string | null)[] =>
  ["configuration-passphrase", "configuration-confirm"].map((id) =>
    q(el, `[data-test=${id}]`)!.getAttribute("error"),
  );

function setInput(el: BackupScreen, sel: string, value: string): void {
  q(el, sel)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

/** One edit to the settings editor, so its Save can be pressed: an untouched editor's Save is disabled. */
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
    expect((q(el, "[data-test=apply]") as HTMLElement & { disabled: boolean }).disabled).toBe(true);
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
    expect(el.shadowRoot!.textContent).toContain("/mnt/usb/waitron");
  });

  it("puts the recovery pack card above the continuous copy panel when the backup key is too short", async () => {
    const api = stubApi({}, { ...OFF, recoveryKeySet: true, recoveryKeyTooShort: true });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
    });
    await flush(el);
    const card = q(el, "dashboard-recovery-pack-card")!;
    const panel = q(el, "dashboard-stream-settings") as StreamSettingsPanel;
    expect(card.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("still shows the bucket-copy panel when the status read fails", async () => {
    const api = stubApi({
      getBackupStatus: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      readStateCopy(currentLocale()).unreachable,
    );
    expect(q(el, "[data-error]")).toBeNull();
    expect(q(el, "[data-test=apply]")).toBeNull();
    const panel = q(el, "dashboard-stream-settings") as StreamSettingsPanel;
    expect(panel).not.toBeNull();
  });

  it("shows the bucket copy panel, handing it the screen's api", async () => {
    const api = stubApi({}, ENABLED);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    const panel = q(el, "dashboard-stream-settings") as HTMLElement & { api: DashboardApi };
    expect(panel.api).toBe(api);
    expect(api.getStreamSettings).toHaveBeenCalled();
  });

  it("exports prepared configuration under a confirmed passphrase", async () => {
    const api = stubApi(
      {
        exportConfiguration: vi
          .fn()
          .mockResolvedValue(new Blob(["artifact"], { type: "application/octet-stream" })),
      },
      { ...OFF, venueName: "Deli / East" },
    );
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:configuration");
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      onboardingIntent: "live",
    });
    await flush(el);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    for (const minute of ["04", "05"]) {
      vi.setSystemTime(new Date(`2026-12-23T12:${minute}:00Z`));
      setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
      setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");
      (q(el, "[data-test=configuration-export]") as HTMLElement).click();
      await flush(el);
    }
    expect(names).toEqual([
      "waitron-configuration-Deli-East-2026-12-23T12-04-00-000Z.enc",
      "waitron-configuration-Deli-East-2026-12-23T12-05-00-000Z.enc",
    ]);
    expect(api.exportConfiguration).toHaveBeenCalledWith("a strong passphrase");
    expect(createObjectURL).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    createObjectURL.mockRestore();
    click.mockRestore();
  });

  it("explains a configuration export passphrase mismatch beside both fields", async () => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi(),
      onboardingIntent: "live",
    });
    await flush(el);
    setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
    setInput(el, "[data-test=configuration-confirm]", "a different passphrase");
    (q(el, "[data-test=configuration-export]") as HTMLElement).click();
    await el.updateComplete;
    expect(await configurationBottom(el)).toBeNull();
    expect(q(el, "[data-test=configuration-error]")).toBeNull();
    const fields = configurationErrors(el);
    expect(fields).toEqual([
      t("backup.configuration.match_error"),
      t("backup.configuration.match_error"),
    ]);
  });

  it("says nothing about the configuration export before it is first pressed, and it works", async () => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi(),
      onboardingIntent: "live",
    });
    await flush(el);
    setInput(el, "[data-test=configuration-passphrase]", "short");
    await el.updateComplete;
    expect(configurationErrors(el)).toEqual(["", ""]);
    expect(await configurationBottom(el)).toBeNull();
    expect(q(el, "[data-test=configuration-export]")!.hasAttribute("disabled")).toBe(false);
  });

  it("focuses the passphrase after a refused configuration export and holds the export until both fields are fixed", async () => {
    const api = stubApi({
      exportConfiguration: vi
        .fn()
        .mockResolvedValue(new Blob(["artifact"], { type: "application/octet-stream" })),
    });
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:configuration");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      onboardingIntent: "live",
    });
    await flush(el);
    q(el, "[data-test=configuration-export]")!.click();
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
    const passphrase = q(el, "[data-test=configuration-passphrase]")!;
    expect(passphrase.shadowRoot!.activeElement).toBe(
      passphrase.shadowRoot!.querySelector("input"),
    );
    const exportButton = q(el, "[data-test=configuration-export]")!;
    expect(exportButton.hasAttribute("disabled")).toBe(true);

    setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
    await el.updateComplete;
    expect(configurationErrors(el)).toEqual([
      t("backup.configuration.match_error"),
      t("backup.configuration.match_error"),
    ]);
    expect(exportButton.hasAttribute("disabled")).toBe(true);

    setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");
    await el.updateComplete;
    expect(configurationErrors(el)).toEqual(["", ""]);
    expect(await configurationBottom(el)).toBeNull();
    expect(exportButton.hasAttribute("disabled")).toBe(false);

    exportButton.click();
    await flush(el);
    expect(api.exportConfiguration).toHaveBeenCalledWith("a strong passphrase");
    expect(configurationErrors(el)).toEqual(["", ""]);
    expect(exportButton.hasAttribute("disabled")).toBe(false);
    createObjectURL.mockRestore();
    click.mockRestore();
  });

  it("lets the operator reveal both configuration export passphrases", async () => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi(),
      onboardingIntent: "live",
    });
    await flush(el);
    const passphrase = q(el, "[data-test=configuration-passphrase]")!;
    const confirmation = q(el, "[data-test=configuration-confirm]")!;
    for (const field of [passphrase, confirmation]) {
      field.shadowRoot!.querySelector<HTMLElement>("wt-button")!.click();
      await vi.waitFor(() => expect(field.shadowRoot!.querySelector("input")!.type).toBe("text"));
    }
  });

  it("loads and renders the status view (off, then on)", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    expect(api.getBackupStatus).toHaveBeenCalled();
    expect(el.shadowRoot!.querySelectorAll("h1").length).toBe(1);
    expect(q(el, "[data-test=status]")).not.toBeNull();

    const { el: on } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, ENABLED),
    });
    await flush(on);
    // The on state names where and how fresh.
    expect(on.shadowRoot!.textContent).toContain("/mnt/usb/waitron");
  });

  it("acknowledges an accepted manual backup even when the status stays the same", async () => {
    const { innerWidth: width, innerHeight: height } = window;
    onTestFinished(() => page.viewport(width, height));
    await page.viewport(390, 820);
    const request = deferred<void>();
    const api = stubApi({ runBackupNow: () => request.promise }, ENABLED);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
    });
    await flush(el);
    const button = q(el, "[data-test=run-now]")!;
    const toast = el.shadowRoot!.querySelector("wt-toast")!;
    const held: boolean[] = [];
    toast.addEventListener("beforetoggle", (event) => {
      if ((event as ToggleEvent).newState === "open") held.push(toast.held);
    });
    button.scrollIntoView({ block: "end" });
    button.click();
    const notice = page.getByText("Copia de seguridad solicitada");
    expect(notice.query()).toBeNull();
    request.resolve();
    await expect.element(notice).toBeVisible();
    expect(notice.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    toast.dispatchEvent(new CustomEvent("wt-close"));
    await el.updateComplete;
    button.click();
    await expect.element(notice).toBeVisible();
    expect(held).toEqual([true, true]);
  });

  it("starts one manual backup and follows live status to the destination result", async () => {
    vi.setSystemTime(new Date("2026-11-20T20:01:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const request = deferred<void>();
    const runBackupNow = vi.fn(() => request.promise);
    const api = stubApi({ runBackupNow }, ENABLED);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
    });
    const button = page.getByRole("button", { name: "Hacer copia ahora", exact: true });
    await expect.element(button).toBeEnabled();
    await button.click();
    await expect.element(button).toBeDisabled();
    expect(runBackupNow).toHaveBeenCalledOnce();

    vi.mocked(api.getBackupStatus).mockResolvedValue({
      ...ENABLED,
      activeRun: { kind: "manual", startedAt: "2026-11-20T20:00:00Z" },
    });
    request.resolve();
    await vi.waitFor(() => {
      expect(q(el, "[data-test=backup-run-status]")).toMatchTextContent(
        "Copia manual en curso (inicio: Hoy 20:00)",
      );
    });
    await expect.element(button).toBeDisabled();

    if (!ENABLED.backupStatus.configured) throw new Error("expected configured backups");
    const [stored] = ENABLED.backupStatus.destinations;
    vi.mocked(api.getBackupStatus).mockResolvedValue({
      ...ENABLED,
      destinations: [
        ...ENABLED.destinations,
        { id: "second", kind: "local-fs", dir: "/mnt/second" },
      ],
      backupStatus: {
        configured: true,
        destinations: [
          stored!,
          { ...stored!, id: "second", uploadErrorCode: "backup.cloud_unavailable" },
        ],
      },
    });
    api.liveData.invalidate([{ type: "backup_status" }]);
    await expect.element(button).toBeEnabled();
    expect(q(el, "[data-destination=primary]")).toMatchTextContent(t("backup.destination.stored"));
    expect(q(el, "[data-destination=second]")).toMatchTextContent(t("backup.destination.failed"));
  });

  it.each([
    { status: OFF, canManage: true },
    { status: ENABLED, canManage: false },
    { status: { ...ENABLED, isPrimary: false }, canManage: true },
  ])(
    "does not offer Back up now when the operator cannot start it",
    async ({ status, canManage }) => {
      const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
        api: stubApi({}, status),
        canManage,
      });
      await flush(el);
      expect(q(el, "[data-test=status]")).not.toBeNull();
      expect(q(el, "[data-test=run-now]")).toBeNull();
    },
  );

  it.each([
    ["beside Back up now to an administrator", ENABLED, true, true],
    ["to an administrator where backups are off", OFF, true, true],
    ["to no manager", ENABLED, false, false],
    ["to nobody on a spare", { ...ENABLED, isPrimary: false }, true, false],
  ] as const)("offers Download %s", async (_name, status, canDownload, offered) => {
    const getBackupDownload = vi.fn().mockResolvedValue({ status: "idle" });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({ getBackupDownload }, status),
      canManage: true,
      canDownload,
    });
    await flush(el);
    const download = q(el, "dashboard-backup-download");
    const runNow = q(el, "[data-test=run-now]");
    expect(download !== null).toBe(offered);
    expect(getBackupDownload.mock.calls.length > 0).toBe(offered);
    expect(runNow !== null).toBe(status.enabled && status.isPrimary);
    if (runNow) expect(download?.contains(runNow) ?? false).toBe(offered);
  });

  it("explains a busy refusal and refreshes the running backup's status", async () => {
    const api = stubApi(
      {
        runBackupNow: vi.fn().mockRejectedValue({ code: "backup.run_in_progress" }),
      },
      ENABLED,
    );
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
    });
    const button = page.getByRole("button", { name: "Hacer copia ahora", exact: true });
    vi.mocked(api.getBackupStatus).mockResolvedValue({
      ...ENABLED,
      activeRun: { kind: "scheduled", startedAt: "2026-11-20T20:00:00Z" },
    });
    await button.click();
    await vi.waitFor(() =>
      expect(alertText(el)).toContain("Ya había una copia de seguridad en curso"),
    );
    await expect.element(button).toBeDisabled();
    expect(q(el, "[data-test=backup-run-status]")).toMatchTextContent("Copia programada en curso");
  });

  it("starting a backup cancels an armed Turn off confirmation", async () => {
    const disableBackup = vi.fn().mockResolvedValue(OFF);
    const api = stubApi(
      { disableBackup, runBackupNow: vi.fn().mockResolvedValue(undefined) },
      ENABLED,
    );
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
    });
    await flush(el);
    q(el, "[data-test=turn-off]")!.click();
    await el.updateComplete;
    expect(q(el, "[data-test=turn-off-cancel]")).not.toBeNull();

    await page.getByRole("button", { name: "Hacer copia ahora", exact: true }).click();
    await flush(el);
    q(el, "[data-test=turn-off]")!.click();
    await el.updateComplete;
    expect(disableBackup).not.toHaveBeenCalled();
    expect(q(el, "[data-test=turn-off-cancel]")).not.toBeNull();
  });

  it("shows that the last backup stopped because the disk is low on space", async () => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, { ...ENABLED, runStoppedCode: "backup.staging_space_low" }),
      canManage: true,
    });
    await flush(el);
    expect(q(el, "[data-test=backup-run-status]")?.textContent?.trim()).toBe(
      "La última copia se detuvo porque queda poco espacio en el disco.",
    );
  });

  it.each([
    [
      "en-GB",
      "The last backup stopped because its settings changed while it was running.",
      "Back up now",
    ],
    [
      "es-ES",
      "La última copia se detuvo porque sus ajustes cambiaron mientras se hacía.",
      "Hacer copia ahora",
    ],
  ] as const)(
    "shows that changed settings stopped the backup and leaves Back up now enabled (%s)",
    async (locale, message, action) => {
      setLocale(locale);
      const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
        api: stubApi({}, { ...ENABLED, runStoppedCode: "backup.settings_changed" }),
        canManage: true,
      });
      await flush(el);
      expect(q(el, "[data-test=backup-run-status]")?.textContent?.trim()).toBe(message);
      await expect.element(page.getByRole("button", { name: action, exact: true })).toBeEnabled();
    },
  );

  it("names a bucket destination by its bucket and archive folder, and leaves the folder field empty", async () => {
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
    expect(el.shadowRoot!.textContent).toContain("owner-bucket/waitron/");
    expect((q(el, "[data-test=destination]") as { value?: string } | null)?.value ?? "").toBe("");
  });

  it("shows the destination and policy fields when configurable", async () => {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api: stubApi() });
    await flush(el);
    expect(q(el, "[data-test=destination]")).not.toBeNull();
    expect(q(el, "[data-test=days-mode]")).not.toBeNull();
    expect(q(el, "[data-test=time-mode]")).not.toBeNull();
    expect(q(el, "[data-test=retain-count]")).not.toBeNull();
    expect(q(el, "[data-test=retain-days]")).not.toBeNull();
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

  it("apply sends the destination + policy and refreshes the status", async () => {
    const api = stubApi();
    vi.mocked(api.applyBackup).mockImplementation(async () => {
      vi.mocked(api.getBackupStatus).mockResolvedValue(ENABLED);
      return ENABLED;
    });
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
    // Refreshed to the enabled status.
    expect(el.shadowRoot!.textContent).toContain("/mnt/usb/waitron");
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
    // The configure form is not shown outright on an enabled box; an edit affordance is.
    expect(q(el, "[data-test=destination]")).toBeNull();
    q(el, "[data-test=edit-settings]")!.click();
    await flush(el);
    // Editing prefills the destination.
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

  it("surfaces keyRotatedAt and archiveUnderCurrentKey in the status view", async () => {
    const status: BackupStatusView = {
      ...ENABLED,
      keyRotatedAt: "2026-08-05T09:00:00Z",
      archiveUnderCurrentKey: false,
    };
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, status),
    });
    await flush(el);
    expect(q(el, "[data-test=key-rotated]")).not.toBeNull();
    expect(q(el, "[data-test=archive-current]")!.textContent).toContain(
      t("backup.status.archive_no"),
    );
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

  it("shows a stale last-backup marker", async () => {
    const stale: BackupStatusView = {
      ...ENABLED,
      backupStatus: {
        configured: true,
        destinations: [
          {
            id: "primary",
            lastBackupAt: "2026-08-01T02:00:00Z",
            ageSeconds: 999999,
            stale: true,
            readErrorCode: null,
            storedUnderCurrentKey: false,
            uploadErrorCode: null,
            pruneErrorCode: null,
          },
        ],
      },
    };
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, stale),
    });
    await flush(el);
    expect(el.shadowRoot!.textContent).toContain(t("backup.status.stale"));
  });
});

describe("whose key the status lines name (A1665)", () => {
  const cloudRow = {
    id: "cloud",
    lastBackupAt: "2026-11-29T10:45:59Z",
    ageSeconds: 60,
    stale: false,
    readErrorCode: null,
    storedUnderCurrentKey: false,
    uploadErrorCode: null,
    pruneErrorCode: null,
  };
  const CLOUD_ONLY: BackupStatusView = {
    ...ENABLED,
    destinations: [],
    cloud: true,
    cloudBackups: "available",
    backupStatus: { configured: true, destinations: [cloudRow] },
    archiveUnderCurrentKey: false,
  };
  const CLOUD_ONLY_OFF: BackupStatusView = {
    ...CLOUD_ONLY,
    enabled: false,
    storedDisabled: true,
    backupStatus: { configured: false },
  };
  const withLocal = (archiveUnderCurrentKey: boolean): BackupStatusView => ({
    ...ENABLED,
    cloud: true,
    cloudBackups: "available",
    backupStatus: {
      configured: true,
      destinations: [
        { ...cloudRow, id: "primary", storedUnderCurrentKey: archiveUnderCurrentKey },
        cloudRow,
      ],
    },
    archiveUnderCurrentKey,
  });

  async function statusRows(locale: string, status: BackupStatusView) {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale(locale);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, status),
    });
    await flush(el);
    return [...el.shadowRoot!.querySelectorAll("[data-test=status] > div")].map((row) => [
      row.querySelector("dt")!.textContent!.trim(),
      row.querySelector("dd")!.textContent!.trim(),
    ]);
  }

  it.each([
    ["en-GB", "Backup key fingerprint", "Backup under the current key"],
    ["es-ES", "Huella de la clave de las copias", "Copia con la clave actual"],
  ])(
    "with Waitron Cloud alone, names the fingerprint the backup key's and leaves out the current-key line (%s)",
    async (locale, fingerprint, current) => {
      const rows = await statusRows(locale, CLOUD_ONLY);
      expect(rows).toContainEqual([fingerprint, "ab12cd34"]);
      expect(rows.map(([label]) => label)).not.toContain(current);
    },
  );

  it.each([
    ["en-GB", "Backup key fingerprint", "No backup has run yet"],
    ["es-ES", "Huella de la clave de las copias", "Aún no se ha hecho ninguna copia"],
  ])(
    "with Waitron Cloud alone and scheduled backups off, claims no missing backup (%s)",
    async (locale, fingerprint, never) => {
      const rows = await statusRows(locale, CLOUD_ONLY_OFF);
      expect(rows).toContainEqual([fingerprint, "ab12cd34"]);
      expect(rows.flat()).not.toContain(never);
    },
  );

  it.each([
    ["en-GB", true, "Backup under the current key", "Stored a backup under the current key"],
    ["en-GB", false, "Backup under the current key", "Stored a backup under the current key"],
    ["es-ES", true, "Copia con la clave actual", "Ha guardado una copia con la clave actual"],
    ["es-ES", false, "Copia con la clave actual", "Ha guardado una copia con la clave actual"],
  ])(
    "with Waitron Cloud beside a folder, leaves the current-key answer to the folder's own row (%s, stored %s)",
    async (locale, stored, current, folderStored) => {
      const rows = await statusRows(locale, withLocal(stored));
      expect(rows.map(([label]) => label)).not.toContain(current);
      const folder = rows.find(([, value]) => value.includes("/mnt/usb/waitron"));
      expect(folder![1].includes(folderStored)).toBe(stored);
    },
  );

  it.each([
    ["en-GB", "Backup key fingerprint", "Backup under the current key", "yes"],
    ["es-ES", "Huella de la clave de las copias", "Copia con la clave actual", "sí"],
  ])(
    "without Waitron Cloud, names the backup key and keeps the current-key line (%s)",
    async (locale, fingerprint, current, answer) => {
      const rows = await statusRows(locale, ENABLED);
      expect(rows).toContainEqual([fingerprint, "ab12cd34"]);
      expect(rows).toContainEqual([current, answer]);
    },
  );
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
    await vi.waitFor(() => expect(q(el, "[data-test=status]")).not.toBeNull());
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
    await vi.waitFor(() => expect(q(el, "[data-test=status]")).not.toBeNull());
    expect(q(el, "[data-first-read-failed]")).toBeNull();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
  });

  it("shows one failed-load panel when the status, bucket copy and recovery pack reads all fail because the box cannot be reached, and Try again reads all three", async () => {
    const down = { code: "connection.failed" };
    const api = stubApi({
      getBackupStatus: vi.fn().mockRejectedValueOnce(down).mockResolvedValue(OFF),
      getStreamSettings: vi
        .fn()
        .mockRejectedValueOnce(down)
        .mockResolvedValue({
          isPrimary: true,
          configured: false,
          bucket: null,
          status: { state: "off" },
          recoveryKeySet: false,
          keyFingerprint: null,
        }),
      getRecoveryPackStatus: vi.fn().mockRejectedValueOnce(down).mockResolvedValue(NO_PACK),
    });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
    });
    await flush(el);
    const card = () => q(el, "dashboard-recovery-pack-card")!.shadowRoot!;
    const panels = () =>
      [el.shadowRoot!, panelOf(el), card()].flatMap((root) => [
        ...root.querySelectorAll("[data-first-read-failed]"),
      ]);
    await vi.waitFor(() => expect(api.getRecoveryPackStatus).toHaveBeenCalledTimes(1));
    await flush(el);
    expect(panels()).toEqual([q(el, "[data-first-read-failed]")]);
    expect(panelOf(el).querySelector("[role=alert]")).toBeNull();
    expect(card().querySelector("[role=alert]")).toBeNull();
    q(el, "[data-first-read-retry]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=status]")).not.toBeNull());
    await flush(el);
    expect(api.getBackupStatus).toHaveBeenCalledTimes(2);
    expect(api.getStreamSettings).toHaveBeenCalledTimes(2);
    expect(api.getRecoveryPackStatus).toHaveBeenCalledTimes(2);
    expect(panels()).toEqual([]);
    expect(panelOf(el).querySelector("wt-input")).not.toBeNull();
    expect(card().querySelector("[data-test=pack-status]")).not.toBeNull();
  });

  describe("one failed-load panel for the reads that cannot reach the box", () => {
    const down = { code: "connection.failed" };
    const SETTINGS_OFF: StreamSettingsView = {
      revision: null,
      isPrimary: true,
      configured: false,
      bucket: null,
      status: { state: "off" },
      recoveryKeySet: false,
      keyFingerprint: null,
    };
    const unreachable = () => readStateCopy(currentLocale()).unreachable;
    const cardRoot = (el: BackupScreen) => q(el, "dashboard-recovery-pack-card")!.shadowRoot!;

    /** Every failed-load panel on the page, as "<place>: <words>"; "page" is the one at the top. */
    function failedPanels(el: BackupScreen): string[] {
      const places = [
        ["screen", el.shadowRoot!],
        ["pack", cardRoot(el)],
        ["stream", q(el, "dashboard-stream-settings")?.shadowRoot],
      ] as const;
      return places.flatMap(([place, root]) =>
        [...(root?.querySelectorAll("[data-first-read-failed]") ?? [])].map(
          (panel) =>
            `${place === "screen" ? (panel.closest("[data-test=backup-reads-failed]") ? "page" : "status") : place}: ${panel.querySelector("[role=alert]")!.textContent!.trim()}`,
        ),
      );
    }

    const groupRetry = (el: BackupScreen) =>
      q(el, "[data-test=backup-reads-failed] [data-first-read-retry]");

    async function mountReads(reads: Partial<DashboardApi>, status?: BackupStatusView) {
      const api = stubApi(reads, status);
      const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
        api,
        canManage: true,
      });
      await vi.waitFor(() => expect(api.getRecoveryPackStatus).toHaveBeenCalledTimes(1));
      await flush(el);
      return { api, el };
    }

    it("retries failed refreshes together without repeating or losing the refused action", async () => {
      const { el, api } = await mountReads(
        {
          getStreamSettings: vi.fn().mockResolvedValue(SETTINGS_OFF),
          runBackupNow: vi.fn().mockRejectedValue({ code: "backup.run_in_progress" }),
        },
        ENABLED,
      );
      vi.mocked(api.getBackupStatus).mockRejectedValue(down);
      vi.mocked(api.getStreamSettings).mockRejectedValue(down);
      q(el, "[data-test=run-now]")!.click();
      await vi.waitFor(() => expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]));
      await vi.waitFor(() => expect(api.getStreamSettings).toHaveBeenCalledTimes(2));
      await flush(el);
      expect(q(el, "[data-test=run-now]")!.previousElementSibling!.textContent).toBe(
        codeMessage("backup.run_in_progress"),
      );
      vi.mocked(api.getBackupStatus).mockResolvedValue(ENABLED);
      vi.mocked(api.getStreamSettings).mockResolvedValue(SETTINGS_OFF);
      groupRetry(el)!.click();
      await vi.waitFor(() => expect(failedPanels(el)).toEqual([]));
      expect(api.getStreamSettings).toHaveBeenCalledTimes(3);
      expect(api.runBackupNow).toHaveBeenCalledOnce();
      expect(alertText(el)).toBe(codeMessage("backup.run_in_progress"));
    });

    it("keeps the settings under their own failed refresh notices when the box answers", async () => {
      const { el, api } = await mountReads({}, ENABLED);
      const rejected = { code: "server.internal" };
      vi.mocked(api.getBackupStatus).mockRejectedValueOnce(rejected);
      vi.mocked(api.getStreamSettings).mockRejectedValueOnce(rejected);
      api.liveData.invalidate([{ type: "backup_status" }]);
      await vi.waitFor(() =>
        expect(failedPanels(el)).toEqual([
          `status: ${t("backup.status_load_error")}`,
          `stream: ${t("stream.settings_load_error")}`,
        ]),
      );
      expect(q(el, ".read-failed")!.nextElementSibling).toBe(q(el, ".recovery-pack"));
      expect(q(el, "[data-test=edit-settings]")).not.toBeNull();
      expect(
        panelOf(el)
          .querySelector("h2")!
          .nextElementSibling!.querySelector("[data-first-read-failed]"),
      ).not.toBeNull();
      expect(panelOf(el).querySelector("wt-input")).not.toBeNull();
      q(el, "[data-first-read-retry]")!.click();
      await vi.waitFor(() =>
        expect(failedPanels(el)).toEqual([`stream: ${t("stream.settings_load_error")}`]),
      );
      panelOf(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
      await vi.waitFor(() => expect(failedPanels(el)).toEqual([]));
    });

    it("puts the status's lone unreachable read in the panel at the top, keeps the bucket copy's own failure apart, and Try again reads only the status", async () => {
      const { api, el } = await mountReads({
        getBackupStatus: vi.fn().mockRejectedValueOnce(down).mockResolvedValue(OFF),
        getStreamSettings: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
      });
      expect(failedPanels(el)).toEqual([
        `page: ${unreachable()}`,
        `stream: ${t("stream.settings_load_error")}`,
      ]);
      groupRetry(el)!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=status]")).not.toBeNull());
      await flush(el);
      expect(api.getBackupStatus).toHaveBeenCalledTimes(2);
      expect(api.getStreamSettings).toHaveBeenCalledTimes(1);
      expect(api.getRecoveryPackStatus).toHaveBeenCalledTimes(1);
      expect(failedPanels(el)).toEqual([`stream: ${t("stream.settings_load_error")}`]);
    });

    it("keeps the status's own failure apart, and groups the two cards that cannot reach the box at the top of the page", async () => {
      const { api, el } = await mountReads({
        getBackupStatus: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
        getStreamSettings: vi.fn().mockRejectedValueOnce(down).mockResolvedValue(SETTINGS_OFF),
        getRecoveryPackStatus: vi.fn().mockRejectedValueOnce(down).mockResolvedValue(NO_PACK),
      });
      expect(failedPanels(el)).toEqual([
        `page: ${unreachable()}`,
        `status: ${t("backup.status_load_error")}`,
      ]);
      groupRetry(el)!.click();
      await vi.waitFor(() => expect(panelOf(el).querySelector("wt-input")).not.toBeNull());
      await flush(el);
      expect(api.getBackupStatus).toHaveBeenCalledTimes(1);
      expect(api.getStreamSettings).toHaveBeenCalledTimes(2);
      expect(api.getRecoveryPackStatus).toHaveBeenCalledTimes(2);
      expect(failedPanels(el)).toEqual([`status: ${t("backup.status_load_error")}`]);
    });

    it("draws one panel when the status loads and both cards cannot reach the box, and its Try again keeps Run backup now's refusal", async () => {
      const getStreamSettings = vi.fn().mockRejectedValue(down);
      const getRecoveryPackStatus = vi.fn().mockRejectedValue(down);
      const { api, el } = await mountReads(
        {
          getStreamSettings,
          getRecoveryPackStatus,
          runBackupNow: vi.fn().mockRejectedValue({ code: "backup.run_in_progress" }),
        },
        ENABLED,
      );
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
      q(el, "[data-test=run-now]")!.click();
      await vi.waitFor(() =>
        expect(
          q(el, "[data-test=run-now]")?.previousElementSibling?.closest("[data-error]")
            ?.textContent,
        ).toBe(codeMessage("backup.run_in_progress")),
      );
      await flush(el);
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
      const run = q(el, "[data-test=run-now]")!;
      const line = run.previousElementSibling!.getBoundingClientRect();
      expect(line.top - q(el, "[data-test=status]")!.getBoundingClientRect().bottom).toBeCloseTo(
        16,
      );
      expect(run.getBoundingClientRect().top - line.bottom).toBeCloseTo(12);
      const reads = () =>
        [api.getBackupStatus, getStreamSettings, getRecoveryPackStatus].map(
          (read) => vi.mocked(read).mock.calls.length,
        );
      const [status, settings, pack] = reads();
      getStreamSettings.mockResolvedValue(SETTINGS_OFF);
      getRecoveryPackStatus.mockResolvedValue(NO_PACK);
      groupRetry(el)!.click();
      await vi.waitFor(() => expect(panelOf(el).querySelector("wt-input")).not.toBeNull());
      await flush(el);
      expect(reads()).toEqual([status, settings + 1, pack + 1]);
      expect(failedPanels(el)).toEqual([]);
      expect(
        q(el, "[data-test=run-now]")?.previousElementSibling?.closest("[data-error]")?.textContent,
      ).toBe(codeMessage("backup.run_in_progress"));
    });

    it("names the status as not loaded, never as the box out of reach, when the box answered its read with a failure", async () => {
      const { el } = await mountReads({
        getBackupStatus: vi.fn().mockRejectedValue({ code: "connection.failed", status: 502 }),
        getStreamSettings: vi.fn().mockRejectedValue(down),
      });
      expect(failedPanels(el)).toEqual([
        `page: ${unreachable()}`,
        `status: ${t("backup.status_load_error")} ${codeMessage("connection.failed")}`,
      ]);
    });

    function heldReads() {
      const status = deferred<BackupStatusView>();
      const settings = deferred<unknown>();
      const pack = deferred<RecoveryPackStatus>();
      const reads = {
        getBackupStatus: vi.fn().mockRejectedValueOnce(down).mockReturnValueOnce(status.promise),
        getStreamSettings: vi
          .fn()
          .mockRejectedValueOnce(down)
          .mockReturnValueOnce(settings.promise),
        getRecoveryPackStatus: vi
          .fn()
          .mockRejectedValueOnce(down)
          .mockReturnValueOnce(pack.promise),
      };
      return { reads, status, settings, pack };
    }

    it("keeps one panel while Try again's reads are pending, and puts focus back on its Try again when they fail again", async () => {
      const held = heldReads();
      const { api, el } = await mountReads(held.reads);
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
      const retry = q(el, "[data-first-read-retry]")!;
      retry.focus();
      await userEvent.keyboard("{Enter}");
      for (let turn = 0; turn < 3; turn++) {
        await flush(el);
        expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
      await flush(el);
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
      expect(api.getBackupStatus).toHaveBeenCalledTimes(2);
      expect(api.getStreamSettings).toHaveBeenCalledTimes(2);
      expect(api.getRecoveryPackStatus).toHaveBeenCalledTimes(2);
      held.status.reject(down);
      held.settings.reject(down);
      held.pack.reject(down);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-first-read-retry]")),
      );
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
    });

    it("draws the one panel above the recovery pack card when the status and recovery pack reads cannot reach the box", async () => {
      const { el } = await mountReads({
        getBackupStatus: vi.fn().mockRejectedValue(down),
        getRecoveryPackStatus: vi.fn().mockRejectedValue(down),
      });
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
      const card = q(el, "dashboard-recovery-pack-card")!;
      expect(
        groupRetry(el)!.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it.each([
      ["the status loads and both cards fail again", true],
      ["the status and the bucket copy load and the recovery pack fails again", false],
    ])("keeps focus on the one panel's Try again when %s", async (_, settingsFail) => {
      const held = heldReads();
      const { el } = await mountReads(held.reads);
      q(el, "[data-first-read-retry]")!.focus();
      await userEvent.keyboard("{Enter}");
      await flush(el);
      held.status.resolve(OFF);
      if (settingsFail) held.settings.reject(down);
      else held.settings.resolve(SETTINGS_OFF);
      held.pack.reject(down);
      await vi.waitFor(() => expect(q(el, "[data-test=status]")).not.toBeNull());
      await vi.waitFor(() =>
        expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-first-read-retry]")),
      );
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
    });

    it("lets the one panel's Try again read the recovery pack once the demo has taken the bucket copy panel away", async () => {
      const getRecoveryPackStatus = vi
        .fn()
        .mockRejectedValueOnce(down)
        .mockRejectedValueOnce(down)
        .mockResolvedValue(NO_PACK);
      const { el } = await mountReads({
        getStreamSettings: vi.fn().mockRejectedValue(down),
        getRecoveryPackStatus,
      });
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
      el.onboardingIntent = "demo";
      await flush(el);
      expect(q(el, "dashboard-stream-settings")).toBeNull();
      groupRetry(el)!.click();
      await vi.waitFor(() => expect(getRecoveryPackStatus).toHaveBeenCalledTimes(2));
      await flush(el);
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
      groupRetry(el)!.click();
      await vi.waitFor(() =>
        expect(cardRoot(el).querySelector("[data-test=pack-status]")).not.toBeNull(),
      );
      await flush(el);
      expect(getRecoveryPackStatus).toHaveBeenCalledTimes(3);
      expect(failedPanels(el)).toEqual([]);
    });

    it("leaves the screen undrawn while the cards' reads fail again the same way when retried", async () => {
      const fails = () => Promise.reject({ code: "connection.failed" });
      const getStreamSettings = vi.fn(fails);
      const getRecoveryPackStatus = vi.fn(fails);
      const { el } = await mountReads({ getStreamSettings, getRecoveryPackStatus }, ENABLED);
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
      const render = vi.spyOn(el, "render");
      for (let poll = 0; poll < 2; poll++) {
        await el.shadowRoot!.querySelector("dashboard-recovery-pack-card")!.retryRead();
        await (q(el, "dashboard-stream-settings") as StreamSettingsPanel).retryRead();
        await flush(el);
      }
      expect(getRecoveryPackStatus).toHaveBeenCalledTimes(3);
      expect(getStreamSettings).toHaveBeenCalledTimes(3);
      expect(render).not.toHaveBeenCalled();
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
    });

    it("moves focus to the heading once Try again's pending reads all load", async () => {
      const held = heldReads();
      const { el } = await mountReads(held.reads);
      q(el, "[data-first-read-retry]")!.focus();
      await userEvent.keyboard("{Enter}");
      await flush(el);
      held.pack.resolve(NO_PACK);
      await flush(el);
      expect(failedPanels(el)).toEqual([`page: ${unreachable()}`]);
      held.settings.resolve(SETTINGS_OFF);
      held.status.resolve(OFF);
      await vi.waitFor(() => expect(q(el, "[data-test=status]")).not.toBeNull());
      await flush(el);
      expect(failedPanels(el)).toEqual([]);
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
    });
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

  async function enterEditAfterAFailedRead(api: DashboardApi): Promise<BackupScreen> {
    const el = await mountThenFailARead(api);
    q(el, "[data-test=edit-settings]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    expect(alertText(el)?.trim()).toBe(readStateCopy(currentLocale()).unreachable);
    return el;
  }

  it("clears the failed-read alert when Save settings starts", async () => {
    const api = stubApi({ applyBackup: vi.fn().mockReturnValue(new Promise(() => {})) }, ENABLED);
    const el = await enterEditAfterAFailedRead(api);
    await editDestination(el);

    q(el, "[data-test=save-settings]")!.click();
    await el.updateComplete;
    expect(api.applyBackup).toHaveBeenCalledOnce();
    expect(alertText(el)).toBeUndefined();
  });

  it("raises the failed-read alert again when a read after Save settings fails", async () => {
    const api = stubApi({}, ENABLED);
    const el = await enterEditAfterAFailedRead(api);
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

  it("keeps the failed-read alert through Edit and Cancel edit", async () => {
    const api = stubApi({}, ENABLED);
    const el = await enterEditAfterAFailedRead(api);

    q(el, "[data-test=cancel-edit]")!.click();
    await el.updateComplete;
    expect(alertText(el)?.trim()).toBe(readStateCopy(currentLocale()).unreachable);
  });
});

describe("backup-screen failures and edit-mode prefill", () => {
  async function mountLoaded(api: DashboardApi): Promise<BackupScreen> {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      onboardingIntent: "live",
    });
    await vi.waitFor(() => expect(q(el, "[data-test=status]")).not.toBeNull());
    return el;
  }

  async function enterEdit(status: BackupStatusView) {
    const api = stubApi({}, status);
    const el = await mountLoaded(api);
    await vi.waitFor(() => expect(q(el, "[data-test=edit-settings]")).not.toBeNull());
    q(el, "[data-test=edit-settings]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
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
    const { el, api } = await enterEdit({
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
    expect(q(el, "[data-destination=cloud]")?.textContent).toContain(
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
    const { el, api } = await enterEdit({ ...ENABLED, cloud: true, cloudBackups: "unavailable" });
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

  it("places the daily refusal under the schedule and fixes the draft when asked", async () => {
    const { el, api } = await enterEdit({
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
    const { el, api } = await enterEdit({ ...ENABLED, cloudBackups: "available" });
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
    const { el, api } = await enterEdit(ENABLED);
    vi.mocked(api.applyBackup).mockRejectedValue({ code: "backup.recovery_key_missing" });
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() =>
      expect(archiveAlertText(el)).toBe(codeMessage("backup.recovery_key_missing")),
    );
    expect(q(el, "[data-test=edit-title]")).not.toBeNull();
  });

  it("keeps the edit form open with a localized alert when saving settings is rejected", async () => {
    const { el, api } = await enterEdit(ENABLED);
    vi.mocked(api.applyBackup).mockRejectedValue({ code: "connection.failed" });
    await editDestination(el);

    q(el, "[data-test=save-settings]")!.click();

    await vi.waitFor(() => expect(archiveAlertText(el)).toBe(codeMessage("connection.failed")));
    expect(q(el, "[data-test=edit-title]")).not.toBeNull();
  });

  it("does not save settings while the destination is blank", async () => {
    const { el, api } = await enterEdit(ENABLED);
    setInput(el, "[data-test=destination]", "   ");
    await el.updateComplete;
    expect(q(el, "[data-test=save-settings]")!.hasAttribute("disabled")).toBe(false);

    q(el, "[data-test=save-settings]")!.click();
    await el.updateComplete;

    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(q(el, "[data-test=save-settings]")!.hasAttribute("disabled")).toBe(true);
  });

  it("cancels edit mode back to the status view, clearing the banner", async () => {
    const { el, api } = await enterEdit(ENABLED);
    vi.mocked(api.applyBackup).mockRejectedValueOnce({ code: "connection.failed" });
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(archiveAlertText(el)).toBe(codeMessage("connection.failed")));

    q(el, "[data-test=cancel-edit]")!.click();
    await el.updateComplete;

    expect(q(el, "[data-test=edit-title]")).toBeNull();
    expect(q(el, "[data-test=edit-settings]")).not.toBeNull();
    expect(alertText(el)).toBeUndefined();
    q(el, "[data-test=edit-settings]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    await vi.waitFor(() => expect(api.applyBackup).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.applyBackup).mock.calls[1]![0]).not.toHaveProperty("recoveryKey");
  });

  it("prefills picked weekdays and a fixed time, and re-applies them unchanged beside an edit", async () => {
    const { el, api } = await enterEdit({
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
    // The pre-fill reads back equal to what the box runs: the editor opens with Save quiet.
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
    const { el, api } = await enterEdit({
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

  it("says no backup has run when the destination has not received one yet", async () => {
    const el = await mountLoaded(
      stubApi({}, {
        ...ENABLED,
        backupStatus: {
          configured: true,
          destinations: [{ id: "primary", lastBackupAt: null, ageSeconds: null, stale: true }],
        },
      } as BackupStatusView),
    );

    expect(el.shadowRoot!.textContent).toContain(t("backup.status.never"));
    expect(el.shadowRoot!.textContent).not.toContain(t("backup.status.stale"));
  });

  it("says no backup has run when a configured duty reports no destinations", async () => {
    const el = await mountLoaded(
      stubApi({}, { ...ENABLED, backupStatus: { configured: true, destinations: [] } }),
    );

    expect(el.shadowRoot!.textContent).toContain(t("backup.status.never"));
  });

  it("refuses a configuration export passphrase below the minimum length", async () => {
    const api = stubApi({ exportConfiguration: vi.fn() });
    const el = await mountLoaded(api);
    setInput(el, "[data-test=configuration-passphrase]", "short");
    setInput(el, "[data-test=configuration-confirm]", "short");

    q(el, "[data-test=configuration-export]")!.click();
    await el.updateComplete;

    expect(api.exportConfiguration).not.toHaveBeenCalled();
    expect(await configurationBottom(el)).toBeNull();
    const fieldErrors = configurationErrors(el);
    expect(fieldErrors).toHaveLength(2);
    expect(fieldErrors[0]).toBe(t("backup.configuration.passphrase_error"));
  });

  it("shows both soup prices and opens the changed menu for review only with menu access", async () => {
    const api = stubApi({
      exportConfiguration: vi.fn().mockRejectedValue({
        code: "configuration_export.menu_changed",
        params: { menuId: "lunch", menu: "Lunch", dish: "Soup", draft: "7.25", live: "5.00" },
      }),
    });
    const el = await mountLoaded(api);
    setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
    setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");
    q(el, "[data-test=configuration-export]")!.click();
    await vi.waitFor(async () => expect(await configurationBottom(el)).toContain("Soup"));
    for (const price of ["7.25", "5.00"])
      expect(await configurationBottom(el)).toContain(formatMoney(price, currentLocale()));
    const actions = q(el, "[data-test=configuration-actions]")!;
    expect(actions.querySelector("[data-test=backup-admin-sign-in]")).not.toBeNull();
    expect(actions.querySelector("wt-button[href]")).toBeNull();
    el.canManageMenus = true;
    await el.updateComplete;
    const reviewLink = () =>
      actions
        .querySelector("wt-button[href]")
        ?.shadowRoot?.querySelector("a")
        ?.getAttribute("href");
    expect(reviewLink()).toBe("/menus/menu/lunch/view/preview");
    vi.mocked(api.exportConfiguration).mockRejectedValueOnce({
      code: "configuration_export.menu_changed",
      params: { menuId: "dinner", menu: "Dinner" },
    });
    q(el, "[data-test=configuration-export]")!.click();
    await vi.waitFor(async () =>
      expect(await configurationBottom(el)).toBe(
        t("backup.configuration.menu_changed").replace("{menu}", "Dinner"),
      ),
    );
    expect(reviewLink()).toBe("/menus/menu/dinner/view/preview");
  });

  it("explains a failed configuration export without blaming the fields, and keeps the passphrase", async () => {
    const api = stubApi({ exportConfiguration: vi.fn().mockRejectedValue(new Error("offline")) });
    const el = await mountLoaded(api);
    setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
    setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");

    q(el, "[data-test=configuration-export]")!.click();

    await vi.waitFor(async () =>
      expect(await configurationBottom(el)).toBe(t("backup.configuration.request_error")),
    );
    expect(configurationErrors(el)).toEqual(["", ""]);
    expect(
      (q(el, "[data-test=configuration-passphrase]") as HTMLElement & { value: string }).value,
    ).toBe("a strong passphrase");
    expect(q(el, "[data-test=configuration-export]")!.hasAttribute("disabled")).toBe(false);
  });

  it("says that a configuration export is too large, without blaming the fields", async () => {
    const api = stubApi({
      exportConfiguration: vi
        .fn()
        .mockRejectedValue({ code: "configuration_export.too_large", params: {}, status: 413 }),
    });
    const el = await mountLoaded(api);
    setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
    setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");
    q(el, "[data-test=configuration-export]")!.click();
    await vi.waitFor(async () =>
      expect(await configurationBottom(el)).toBe(t("backup.configuration.too_large")),
    );
    expect(configurationErrors(el)).toEqual(["", ""]);
  });

  it("drops a failed configuration export's message when the export is pressed again", async () => {
    const api = stubApi({
      exportConfiguration: vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockReturnValueOnce(new Promise(() => {})),
    });
    const el = await mountLoaded(api);
    setInput(el, "[data-test=configuration-passphrase]", "a strong passphrase");
    setInput(el, "[data-test=configuration-confirm]", "a strong passphrase");
    q(el, "[data-test=configuration-export]")!.click();
    await vi.waitFor(async () =>
      expect(await configurationBottom(el)).toBe(t("backup.configuration.request_error")),
    );

    q(el, "[data-test=configuration-export]")!.click();
    await el.updateComplete;
    expect(await configurationBottom(el)).toBeNull();
    expect(api.exportConfiguration).toHaveBeenCalledTimes(2);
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

  it("a blank time of day sends nothing: the field says why, focus moves to it, and Apply waits until it is filled", async () => {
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
    expect(at.error).toBe(t("backup.schedule.at_required"));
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

  it("a blank box sends nothing: the box says why, focus moves to it, and Apply waits until it is filled", async () => {
    const api = stubApi();
    const el = await readyToApply(api);
    setInput(el, "[data-test=retain-count]", "");
    await el.updateComplete;
    expect(q(el, "[data-test=apply]")!.hasAttribute("disabled")).toBe(false);

    q(el, "[data-test=apply]")!.click();
    await flush(el);

    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(boxError(el, "count")).toBe(t("backup.retention_invalid"));
    expect(
      q(el, "[data-test=retain-count]")!
        .shadowRoot!.querySelector("input")!
        .getAttribute("aria-invalid"),
    ).toBe("true");
    expect(boxError(el, "days")).toBeNull();
    expect(await bottomOf(el, "apply-actions")).toBe("1 campo no es válido.");
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=retain-count]"));
    expect(q(el, "[data-test=apply]")!.hasAttribute("disabled")).toBe(true);
    expect(alertText(el)).toBeUndefined();

    setInput(el, "[data-test=retain-count]", "5");
    await el.updateComplete;
    expect(boxError(el, "count")).toBeNull();
    expect(await bottomOf(el, "apply-actions")).toBeNull();
    expect(q(el, "[data-test=apply]")!.hasAttribute("disabled")).toBe(false);
    q(el, "[data-test=apply]")!.click();
    await flush(el);
    expect(api.applyBackup).toHaveBeenCalledWith(
      expect.objectContaining({ retention: { count: 5, days: 30 } }),
    );
  });

  it("zero, a negative and a fraction are refused by the form as a blank is", async () => {
    for (const value of ["0", "-3", "2.5"]) {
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

  it("turning backups on with a held key holds a blank box too", async () => {
    const api = stubApi({}, { ...OFF, recoveryKeySet: true });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
    setInput(el, "[data-test=retain-count]", "");
    await el.updateComplete;

    q(el, "[data-test=apply]")!.click();
    await flush(el);

    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(boxError(el, "count")).toBe(t("backup.retention_invalid"));
    expect(q(el, "[data-test=apply]")!.hasAttribute("disabled")).toBe(true);
  });

  it("the settings editor holds a blank box the same way", async () => {
    const api = stubApi({}, ENABLED);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    q(el, "[data-test=edit-settings]")!.click();
    await flush(el);
    setInput(el, "[data-test=retain-days]", "");
    await el.updateComplete;

    q(el, "[data-test=save-settings]")!.click();
    await flush(el);

    expect(api.applyBackup).not.toHaveBeenCalled();
    expect(boxError(el, "days")).toBe(t("backup.retention_invalid"));
    expect(await bottomOf(el, "settings-actions")).toBe("1 campo no es válido.");
    expect(q(el, "[data-test=save-settings]")!.hasAttribute("disabled")).toBe(true);
  });

  it("cancelling the settings editor starts it again with no messages", async () => {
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
    q(el, "[data-test=edit-settings]")!.click();
    await flush(el);
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    await flush(el);
    expect(boxError(el, "days")).toBe(t("backup.retention_invalid"));

    q(el, "[data-test=cancel-edit]")!.click();
    await el.updateComplete;
    q(el, "[data-test=edit-settings]")!.click();
    await flush(el);

    expect(boxError(el, "days")).toBeNull();
    expect(await bottomOf(el, "settings-actions")).toBeNull();
    const save = q(el, "[data-test=save-settings]") as HTMLElementTagNameMap["wt-button"];
    expect([save.variant, save.disabled]).toEqual(["secondary", true]);
    await editDestination(el);
    expect(boxError(el, "days")).toBeNull();
    expect(save.hasAttribute("disabled")).toBe(false);
  });

  it("the server's refusal of the retention shows under both boxes, moves focus to the first, and leaves Apply working", async () => {
    const api = stubApi({
      applyBackup: vi.fn().mockRejectedValue({
        code: "backup.request_invalid",
        params: { field: "retention" },
        status: 400,
      }),
    });
    const el = await readyToApply(api);

    q(el, "[data-test=apply]")!.click();
    await flush(el);

    expect(boxError(el, "count")).toBe(t("backup.retention_invalid"));
    expect(boxError(el, "days")).toBe(t("backup.retention_invalid"));
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=retain-count]"));
    expect(await bottomOf(el, "apply-actions")).toBe("2 campos no son válidos.");
    expect(alertText(el)).toBeUndefined();
    expect(q(el, "[data-test=apply]")!.hasAttribute("disabled")).toBe(false);

    setInput(el, "[data-test=retain-count]", "8");
    await el.updateComplete;
    expect(boxError(el, "count")).toBeNull();
    expect(boxError(el, "days")).toBeNull();
    expect(await bottomOf(el, "apply-actions")).toBeNull();
  });

  it("the settings editor shows the server's refusal of the retention under both boxes and moves focus to the first", async () => {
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
    q(el, "[data-test=edit-settings]")!.click();
    await flush(el);
    await editDestination(el);

    q(el, "[data-test=save-settings]")!.click();
    await flush(el);

    expect(boxError(el, "count")).toBe(t("backup.retention_invalid"));
    expect(boxError(el, "days")).toBe(t("backup.retention_invalid"));
    expect(el.shadowRoot!.activeElement).toBe(q(el, "[data-test=retain-count]"));
    expect(await bottomOf(el, "settings-actions")).toBe("2 campos no son válidos.");
    expect(alertText(el)).toBeUndefined();
    expect(q(el, "[data-test=save-settings]")!.hasAttribute("disabled")).toBe(false);
  });

  it("a whole number written as 7.0 or 1e2 is sent as 7 and 100 when turning backups on", async () => {
    const api = stubApi();
    const el = await readyToApply(api);
    setInput(el, "[data-test=retain-count]", "7.0");
    setInput(el, "[data-test=retain-days]", "1e2");
    await el.updateComplete;

    q(el, "[data-test=apply]")!.click();
    await flush(el);

    expect(boxError(el, "count")).toBeNull();
    expect(boxError(el, "days")).toBeNull();
    expect(api.applyBackup).toHaveBeenCalledWith(
      expect.objectContaining({ retention: { count: 7, days: 100 } }),
    );
  });

  it("a whole number written as 7.0 or 1e2 is sent as 7 and 100 from the settings editor", async () => {
    const api = stubApi({}, ENABLED);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
    await flush(el);
    q(el, "[data-test=edit-settings]")!.click();
    await flush(el);
    setInput(el, "[data-test=retain-count]", "7.0");
    setInput(el, "[data-test=retain-days]", "1e2");
    await el.updateComplete;

    q(el, "[data-test=save-settings]")!.click();
    await flush(el);

    expect(boxError(el, "count")).toBeNull();
    expect(boxError(el, "days")).toBeNull();
    expect(api.applyBackup).toHaveBeenCalledWith(
      expect.objectContaining({ retention: { count: 7, days: 100 } }),
    );
  });

  it("a refusal naming a field the form does not show goes in the bottom message, not under the boxes", async () => {
    const api = stubApi({
      applyBackup: vi.fn().mockRejectedValue({
        code: "backup.request_invalid",
        params: { field: "schedule" },
        status: 400,
      }),
    });
    const el = await readyToApply(api);

    q(el, "[data-test=apply]")!.click();
    await flush(el);

    expect(await bottomOf(el, "apply-actions")).toBe(codeMessage("backup.request_invalid"));
    expect(alertText(el)).toBeUndefined();
    expect(boxError(el, "count")).toBeNull();
    expect(boxError(el, "days")).toBeNull();
  });
});

describe("backup-screen dates", () => {
  it.each([
    ["en-GB", "5 Aug 09:00", "Yesterday 02:00"],
    ["es-ES", "5 ago 09:00", "Ayer 02:00"],
  ])("shows backup and key dates in %s", async (locale, rotated, last) => {
    setLocale(locale);
    vi.setSystemTime(new Date("2026-09-10T12:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, { ...ENABLED, keyRotatedAt: "2026-08-05T09:00:00Z" }),
    });
    await flush(el);
    expect(q(el, "[data-test=key-rotated]")!.textContent!.trim()).toBe(rotated);
    expect(el.shadowRoot!.textContent).toContain(last);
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
    it(`apply explains key uncertainty and keeps the key status after a mismatch in ${locale}`, async () => {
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
        expect(q(el, ".off")?.textContent?.trim()).toBe(t("backup.status.off"));
        expect(action.disabled).toBe(false);
        action.click();
        await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
        await flush(el);
        expect(archiveAlertText(el)).toBeUndefined();
        expect(el.shadowRoot!.textContent).toContain(ENABLED.keyFingerprint);
      } finally {
        setLocale(before);
      }
    });
  }
});

describe("A1089 unreadable archive settings choices", () => {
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
        expect(q(el, "[data-test=load-failed]")!.textContent).toContain(
          codeMessage("backup.archive_settings_invalid"),
        );
        expect(api.applyBackup).not.toHaveBeenCalled();
        setInput(el, "[data-test=destination]", "/mnt/usb/unavailable");
        await el.updateComplete;
        apply().click();
        await flush(el);
        expect(q(el, "[data-test=destination]")!.getAttribute("error")).toBeTruthy();
        expect((q(el, "[data-test=destination]") as WtInput).value).toBe("/mnt/usb/unavailable");
        expect(q(el, "[data-test=load-failed]")!.textContent).toContain(
          codeMessage("backup.archive_settings_invalid"),
        );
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
        expect(q(el, "[data-test=load-failed]")).toBeNull();
        expect(el.shadowRoot!.textContent).toContain("/mnt/usb/waitron");
        expect(api.rotateBackupKey).not.toHaveBeenCalled();
      } finally {
        setLocale(previous);
      }
    });

    it(`shows invalid saved settings beside the Turn on backups button (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi({}, { ...OFF, loadErrorCode: "backup.archive_settings_invalid" });
        const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
        await flush(el);
        const message = codeMessage("backup.archive_settings_invalid");
        const apply = q(el, "[data-test=apply]")!.textContent!.trim();
        expect(apply).toBe(t("backup.apply"));
        expect(q(el, "[data-test=load-failed]")!.textContent).toContain(message);
        expect(message).not.toContain(apply);
        expect(message).not.toMatch(/Save them again|Vuelve a guardarlos/);
      } finally {
        setLocale(previous);
      }
    });

    it(`a load failure with no words of its own says what happened (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi({}, { ...OFF, loadErrorCode: "credentials.decrypt_failed" });
        const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
        await flush(el);
        const line = q(el, "[data-test=load-failed]")!.textContent!.trim();
        const words = codeMessage("backup.archive_settings_unusable");
        expect(hasCodeMessage("backup.archive_settings_unusable")).toBe(true);
        expect(line).toBe(words);
        expect(line).not.toContain(codeMessage("server.internal"));
        expect(line).not.toContain(t("backup_evidence.heading"));
        expect(line).not.toContain(t("backup.apply"));
        expect(words).not.toMatch(/support|soporte|manager|responsable|encargad/i);
      } finally {
        setLocale(previous);
      }
    });

    it(`a load failure with words of its own still shows them (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi({}, { ...OFF, loadErrorCode: "backup.archive_settings_invalid" });
        const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
        await flush(el);
        const line = q(el, "[data-test=load-failed]")!.textContent!;
        expect(line).toContain(t("backup.status.load_failed"));
        expect(line).toContain(codeMessage("backup.archive_settings_invalid"));
        expect(line).not.toContain(codeMessage("backup.archive_settings_unusable"));
      } finally {
        setLocale(previous);
      }
    });

    it(`explains stopping without replacing unreadable settings (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi(
          {},
          {
            ...OFF,
            loadErrorCode: "credentials.decrypt_failed",
            recoveryKeySet: true,
          },
        );
        const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
        await flush(el);

        const line = q(el, "[data-test=load-failed]")!.textContent!;
        expect(line).toContain(codeMessage("backup.archive_settings_unusable"));
        expect(line).not.toContain(codeMessage("credentials.decrypt_failed"));
        setInput(el, "[data-test=destination]", "/mnt/usb/reconsidered");
        await el.updateComplete;
        el.remove();
        await flush(el);
        expect(api.applyBackup).not.toHaveBeenCalled();
        expect(api.rotateBackupKey).not.toHaveBeenCalled();
      } finally {
        setLocale(previous);
      }
    });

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
      const line = q(el, "[data-test=reload-failed]")!.textContent!.replace(/\s+/g, " ").trim();
      return { el, line };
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
        expect(line).toBe(
          `${t("backup.reload_failed_after_save")} ${t("backup.reload_failed_retry")}`,
        );
        expect(line).not.toMatch(/support|soporte|manager|responsable|encargad/i);
        expect(q(el, "[data-test=status]")!.textContent).toContain(t("backup.status.off"));
        expect(q(el, "[data-test=load-failed]")).toBeNull();
      } finally {
        setLocale(previous);
      }
    });

    it(`a save whose reload left settings with no words unusable leaves the explaining to the status line (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const { el, line } = await reloadLineAfterApply({
          ...OFF,
          recoveryKeySet: true,
          loadErrorCode: "credentials.decrypt_failed",
          backupStatus: { configured: false, loadErrorCode: "credentials.decrypt_failed" },
          reloadErrorCode: "credentials.decrypt_failed",
        });
        expect(line).toBe(t("backup.reload_failed_after_save"));
        expect(q(el, "[data-test=load-failed]")!.textContent!.trim()).toBe(
          codeMessage("backup.archive_settings_unusable"),
        );
      } finally {
        setLocale(previous);
      }
    });

    it(`a save whose reload left settings unusable shows the code's words once, in the status line (${locale})`, async () => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const { el, line } = await reloadLineAfterApply({
          ...OFF,
          recoveryKeySet: true,
          loadErrorCode: "backup.archive_settings_invalid",
          backupStatus: { configured: false, loadErrorCode: "backup.archive_settings_invalid" },
          reloadErrorCode: "backup.archive_settings_invalid",
        });
        expect(line).toBe(t("backup.reload_failed_after_save"));
        const words = codeMessage("backup.archive_settings_invalid");
        const body = q(el, "#backup-body")!.textContent!;
        expect(body.split(words)).toHaveLength(2);
        expect(q(el, "[data-test=load-failed]")!.textContent).toContain(words);
      } finally {
        setLocale(previous);
      }
    });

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
        expect(button!.closest("dd")).toBe(q(el, "[data-test=load-failed]")!.closest("dd"));
        expect(button!.textContent!.trim()).toBe(words["backup_evidence.heading"]);
      } finally {
        setLocale(previous);
      }
    });

    it(`the alert for unusable settings says why backups are off (${locale})`, () => {
      expect(alertMessage("backup.archive_settings_unusable", {}, locale)).toBe(
        locale === "en-GB"
          ? "Scheduled backups are off because their saved settings could not be used. Sales continue."
          : "Las copias programadas están desactivadas porque no se han podido usar sus ajustes guardados. Las ventas continúan.",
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
    expect(q(el, "[data-test=load-failed]")).toBeNull();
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

describe("the recovery pack card after the screen's own writes", () => {
  const packLine = (el: BackupScreen) =>
    (
      el
        .shadowRoot!.querySelector("dashboard-recovery-pack-card")!
        .shadowRoot!.querySelector("[data-test=pack-status]")?.textContent ?? ""
    )
      .replace(/\s+/g, " ")
      .trim();
  const reads = (api: DashboardApi) => vi.mocked(api.getRecoveryPackStatus).mock.calls.length;

  it("reads the card again after the bucket copy's Save, where the kit used to appear", async () => {
    const api = stubApi({ saveStreamSettings: vi.fn().mockResolvedValue(STREAM_ON) });
    vi.mocked(api.getRecoveryPackStatus).mockResolvedValue(PACK_UP_TO_DATE);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
    });
    await flush(el);
    await vi.waitFor(() => expect(packLine(el)).not.toBe(""));
    expect(packLine(el)).not.toContain(t("recovery_pack.make_new"));
    vi.mocked(api.getRecoveryPackStatus).mockResolvedValue(PACK_OUT_OF_DATE);
    const panel = panelOf(el);
    for (const [name, value] of [
      ["bucket-region", "eu-west-1"],
      ["bucket-name", "venue-copy"],
      ["bucket-access-key-id", "AKIAEXAMPLE"],
      ["bucket-secret-access-key", "not-a-real-secret-0123456789"],
    ]) {
      panel
        .querySelector(`wt-input[name=${name}]`)!
        .dispatchEvent(
          new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
        );
    }
    await el.updateComplete;
    panel.querySelector<HTMLElement>("[data-test=save]")!.click();
    await vi.waitFor(() => expect(packLine(el)).toContain(t("recovery_pack.make_new")), {
      timeout: 2_000,
    });
  });

  it.each([
    [
      "Apply",
      OFF,
      {},
      async (el: BackupScreen) => {
        setInput(el, "[data-test=destination]", "/mnt/usb/waitron");
        await el.updateComplete;
        q(el, "[data-test=apply]")!.click();
      },
    ],
    [
      "Save settings",
      ENABLED,
      {},
      async (el: BackupScreen) => {
        q(el, "[data-test=edit-settings]")!.click();
        await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
        await editDestination(el);
        q(el, "[data-test=save-settings]")!.click();
      },
    ],
    [
      "Turn off",
      ENABLED,
      { disableBackup: vi.fn().mockResolvedValue({ ...OFF, storedDisabled: true }) },
      async (el: BackupScreen) => {
        q(el, "[data-test=turn-off]")!.click();
        await flush(el);
        q(el, "[data-test=turn-off]")!.click();
      },
    ],
  ] as const)("reads the card's status again after %s", async (_name, status, overrides, act) => {
    const api = stubApi(overrides as Partial<DashboardApi>, status);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api,
      canManage: true,
    });
    await flush(el);
    await vi.waitFor(() => expect(reads(api)).toBe(1));
    await act(el);
    await vi.waitFor(() => expect(reads(api)).toBeGreaterThan(1), { timeout: 2_000 });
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

describe("configuration export at phone width", () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  afterEach(async () => {
    await page.viewport(viewport.width, viewport.height);
  });

  it("fits both Galician export passphrase labels at 390 px", async () => {
    setLocale("gl-ES");
    await page.viewport(390, 844);
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi(),
      onboardingIntent: "prepare",
    });
    await flush(el);
    await document.fonts.ready;

    for (const id of ["configuration-passphrase", "configuration-confirm"]) {
      const field = q(el, `[data-test=${id}]`) as WtInput;
      await field.updateComplete;
      const label = field.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
      expect(label.clientWidth, id).toBeGreaterThan(0);
      expect(label.scrollWidth, id).toBeLessThanOrEqual(label.clientWidth);
    }
  });

  it.each(["en-GB", "es-ES"])(
    "keeps each passphrase label clear of its show button at 390 px (%s)",
    async (locale) => {
      setLocale(locale);
      await page.viewport(390, 850);
      const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
        api: stubApi(),
        onboardingIntent: "live",
      });
      await flush(el);
      for (const id of ["configuration-passphrase", "configuration-confirm"]) {
        const field = q(el, `[data-test=${id}]`) as WtInput;
        await field.updateComplete;
        const label = field.shadowRoot!.querySelector(".field-label")!.getBoundingClientRect();
        const button = field.shadowRoot!.querySelector("wt-button")!.getBoundingClientRect();
        expect(label.width).toBeGreaterThan(0);
        expect(label.right).toBeLessThanOrEqual(button.left);
      }
    },
  );
});

describe("an archive form's action row in a short scroller", () => {
  it.each([
    {
      form: "turning backups on",
      status: OFF,
      edit: false,
      first: "[data-test=archive-folder-on]",
      row: "[data-test=apply]",
    },
    {
      form: "editing the settings",
      status: ENABLED,
      edit: true,
      first: "[data-test=edit-title]",
      row: "[data-test=save-settings]",
    },
  ])(
    "stays out of view beside the status panel until its form for $form scrolls in",
    async ({ status, edit, first, row }) => {
      const { el, host } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
        api: stubApi({}, status),
        canManage: true,
      });
      await flush(el);
      if (edit) {
        q(el, "[data-test=edit-settings]")!.click();
        await flush(el);
      }
      host.style.height = "300px";
      host.style.overflow = "auto";
      q(el, "[data-test=status]")!.scrollIntoView({ block: "end" });
      const actions = q(el, row)!.closest("wt-form-actions")!;
      const view = host.getBoundingClientRect();
      expect(q(el, first)!.getBoundingClientRect().top).toBeGreaterThanOrEqual(view.bottom);
      expect(actions.getBoundingClientRect().top).toBeGreaterThanOrEqual(view.bottom);

      q(el, first)!.scrollIntoView({ block: "start" });
      const box = actions.getBoundingClientRect();
      expect(host.scrollTop).toBeGreaterThan(0);
      expect(box.top).toBeGreaterThanOrEqual(view.top);
      expect(box.bottom).toBeLessThanOrEqual(view.bottom + 0.5);
    },
  );
});

it("offers one administrator sign-in for permission refusals", async () => {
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
  const buttons = el.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=backup-admin-sign-in]");
  expect(buttons).toHaveLength(1);
  expect(q(el, ".form-message")).toBeNull();
  const heading = q(el, "dashboard-stream-settings")!.shadowRoot!.querySelector("h2")!;
  expect(
    heading.getBoundingClientRect().top -
      q(el, ".guide")!.parentElement!.getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(24);
  expect(
    q(el, "dashboard-stream-settings")!.shadowRoot!.querySelector(".form-message")?.textContent,
  ).toBe(codeMessage("authorization.not_permitted"));
  expect(buttons[0]!.textContent!.trim()).toBe(t("staff.sign_in_as_admin"));
  const heard = vi.fn();
  document.body.addEventListener("admin-sign-in", heard);
  try {
    buttons[0]!.click();
    expect(heard).toHaveBeenCalledOnce();
  } finally {
    document.body.removeEventListener("admin-sign-in", heard);
  }
});

it("keeps a refused Turn off beside its button when continuous copy also refuses permission", async () => {
  const denied = { code: "authorization.not_permitted", params: { permission: "system.manage" } };
  const api = stubApi(
    {
      getStreamSettings: vi.fn().mockRejectedValue(denied),
      disableBackup: vi.fn().mockRejectedValue(denied),
    },
    ENABLED,
  );
  const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", { api });
  await flush(el);
  q(el, "[data-test=turn-off]")!.click();
  await flush(el);
  q(el, "[data-test=turn-off]")!.click();
  await flush(el);
  expect(api.disableBackup).toHaveBeenCalledOnce();
  expect(
    q(el, ".turn-off-actions")!.previousElementSibling?.closest("[data-error]")?.textContent,
  ).toBe(codeMessage(denied.code));
  expect(el.shadowRoot!.querySelectorAll("[data-test=backup-admin-sign-in]")).toHaveLength(1);
});

it("offers administrator sign-in when only the stream panel refuses permission", async () => {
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
    if (source === "settings") {
      q(el, "[data-test=edit-settings]")!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    }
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
    if (source === "settings") {
      q(el, "[data-test=edit-settings]")!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    }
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

it("opens the existing pack maker for its linked address", async () => {
  const before = location.href;
  history.replaceState(null, "", "/backup?recovery-pack=make");
  try {
    const { el } = await mountWidget<BackupScreen>("dashboard-backup-screen", {
      api: stubApi({}, OFF),
      canManage: true,
    });
    const card = el.shadowRoot!.querySelector("dashboard-recovery-pack-card")!;
    await card.updateComplete;
    const dialog = card.shadowRoot!.querySelector("dashboard-recovery-pack-dialog")!;
    await expect
      .poll(
        () =>
          dialog.shadowRoot?.querySelector("wt-dialog")?.shadowRoot?.querySelector("dialog")?.open,
      )
      .toBe(true);
    expect(new URL(location.href).searchParams.has("recovery-pack")).toBe(false);
  } finally {
    history.replaceState(null, "", before);
  }
});

describe("the pages behind Backups", () => {
  function openAt(path: string): void {
    const before = location.href;
    history.replaceState(null, "", path);
    onTestFinished(() => history.replaceState(null, "", before));
  }

  async function mountAt(path: string, props: Partial<BackupScreen> = {}): Promise<BackupScreen> {
    setLocale("en-GB");
    openAt(path);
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

  const CARDS = {
    scheduled: "#backup-body",
    continuous: "dashboard-stream-settings",
    pack: "dashboard-recovery-pack-card",
    keys: "dashboard-recovery-pack-card",
    export: "[data-test=configuration-passphrase]",
  } as const;

  const shownCards = (el: BackupScreen) =>
    [...new Set(Object.values(CARDS))].filter((selector) => q(el, selector) !== null);

  it.each([
    ["scheduled", "Scheduled backup"],
    ["continuous", "Continuous copy"],
    ["pack", "Recovery pack"],
    ["keys", "Keys and backup check"],
    ["export", "Configuration export"],
  ] as const)("opens the page its address names: %s", async (name, title) => {
    const el = await mountAt(`/backup/view/${name}`);
    expect(shownCards(el)).toEqual([CARDS[name]]);
    await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent(title);
    expect(page.getByRole("heading", { name: title, exact: true }).all()).toHaveLength(1);
    const back = page.getByRole("link", { name: "Backups ›", exact: true });
    await expect.element(back).toHaveAttribute("href", "/backup");
    await userEvent.click(back);
    await expect.poll(() => location.pathname).toBe("/backup");
  });

  it.each([
    ["an unknown page", "/backup/view/elsewhere", {}],
    ["the continuous copy in Demo", "/backup/view/continuous", { onboardingIntent: "demo" }],
    ["the export in Demo", "/backup/view/export", { onboardingIntent: "demo" }],
    ["the recovery pack without its permission", "/backup/view/pack", { canManage: false }],
    ["the keys without their permission", "/backup/view/keys", { canManage: false }],
  ] as const)("%s shows the front", async (_what, path, props) => {
    const el = await mountAt(path, props);
    await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent("Backups");
    expect(q(el, "#backup-body")).not.toBeNull();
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

    goTo("/backup/view/pack");
    await flush(el);
    goTo("/backup/view/scheduled");
    await flush(el);
    expect(alertText(el)).toBeUndefined();
    expect(turnOff().dataset.armed).toBeUndefined();
    turnOff().click();
    await flush(el);
    expect(disableBackup).toHaveBeenCalledOnce();
  });

  it("forgets typed passphrases when the page changes", async () => {
    const el = await mountAt("/backup/view/export");
    const field = () => q(el, "[data-test=configuration-passphrase]") as WtInput;
    field().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "a long secret" } }));
    await flush(el);
    expect(field().value).toBe("a long secret");
    goTo("/backup");
    await flush(el);
    expect(field().value).toBe("");
  });

  it("forgets a typed storage secret when the page changes", async () => {
    const el = await mountAt("/backup/view/scheduled", { api: stubApi({}, OFF) });
    await chooseOption(q(el, "[data-test=archive-destination]")!, "custom-s3");
    await flush(el);
    const secret = () => q(el, "wt-input[name=archive-bucket-secret-access-key]") as WtInput;
    secret().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "s3cret" } }));
    await flush(el);
    expect(secret().value).toBe("s3cret");
    goTo("/backup/view/pack");
    await flush(el);
    goTo("/backup/view/scheduled");
    await flush(el);
    expect(secret().value).toBe("");
  });

  it("closes the settings form and forgets its refusals when the page changes", async () => {
    const el = await mountAt("/backup/view/scheduled", {
      api: stubApi(
        { applyBackup: vi.fn().mockRejectedValue({ code: "backup.archive_test_failed" }) },
        ENABLED,
      ),
    });
    const open = async () => {
      q(el, "[data-test=edit-settings]")!.click();
      await vi.waitFor(() => expect(q(el, "[data-test=save-settings]")).not.toBeNull());
    };
    await open();
    await editDestination(el);
    q(el, "[data-test=save-settings]")!.click();
    const refusal = () => (q(el, "[data-test=settings-actions]") as WtFormActions).error;
    await vi.waitFor(() => expect(refusal()).not.toBe(""));
    goTo("/backup/view/pack");
    await flush(el);
    goTo("/backup/view/scheduled");
    await flush(el);
    expect(q(el, "[data-test=save-settings]")).toBeNull();
    await open();
    expect(refusal()).toBe("");
  });

  it("a failed read on one page leaves no failure on the front once it has been read", async () => {
    let fail = true;
    const getStreamSettings = vi.fn(async () => {
      if (fail) throw { code: "connection.failed" };
      return {
        isPrimary: true,
        configured: false,
        bucket: null,
        status: { state: "off" },
        recoveryKeySet: false,
        keyFingerprint: null,
      };
    });
    const el = await mountAt("/backup/view/continuous", {
      api: stubApi({ getStreamSettings } as unknown as Partial<DashboardApi>, ENABLED),
    });
    await expect.poll(() => panelOf(el).querySelector("[data-first-read-failed]")).not.toBeNull();
    expect(q(el, "[data-test=backup-reads-failed]")).toBeNull();
    fail = false;
    goTo("/backup");
    await flush(el);
    expect(q(el, "[data-test=backup-reads-failed]")).toBeNull();
  });

  it("the pack page prints, and the keys page has the backup check and the two keys", async () => {
    const el = await mountAt("/backup/view/pack");
    const card = () => q(el, "dashboard-recovery-pack-card") as RecoveryPackCard;
    const buttons = () =>
      [...card().shadowRoot!.querySelectorAll<HTMLElement>(".pack-actions wt-button")].map(
        (button) => button.dataset["test"],
      );
    await vi.waitFor(() => expect(buttons()).toEqual(["make-recovery-pack"]));
    goTo("/backup/view/keys");
    await vi.waitFor(() => expect(buttons()).toEqual(["change-backup-key", "make-master-key"]));
  });

  it("the pack page opens its window for the linked Print", async () => {
    const el = await mountAt("/backup/view/pack?recovery-pack=make");
    const card = q(el, "dashboard-recovery-pack-card") as RecoveryPackCard;
    const dialog = card.shadowRoot!.querySelector("dashboard-recovery-pack-dialog")!;
    await expect
      .poll(
        () =>
          dialog.shadowRoot?.querySelector("wt-dialog")?.shadowRoot?.querySelector("dialog")?.open,
      )
      .toBe(true);
    expect(location.pathname + location.search).toBe("/backup/view/pack");
  });
});

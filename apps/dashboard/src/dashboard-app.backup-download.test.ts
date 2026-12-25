import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import { SUPPORTED_LOCALES } from "@waitron/shared";
import type { WtToast } from "@waitron/ui";
import type { BackupDownloadDto, BackupDownloadRefusal } from "./api/backup-api.js";
import type { DashboardApi } from "./api/client.js";
import "./dashboard-app.js";
import type { DashboardApp } from "./dashboard-app.js";
import { setLocale } from "./i18n/t.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";

// Built from local clock parts: the notice shows the browser's local time.
const UNTIL = new Date(2026, 11, 24, 14, 26).toISOString();
const idle: BackupDownloadDto = { status: "idle" };
const making = (id = "f1", askedByYou = true): BackupDownloadDto => ({
  status: "making",
  id,
  askedByYou,
});
const ready = (askedByYou = true): BackupDownloadDto => ({
  status: "ready",
  id: "f1",
  name: "waitron.wtbackup",
  bytes: 1_200_000_000,
  until: UNTIL,
  askedByYou,
});
const refused = (cause: BackupDownloadRefusal, askedByYou = true): BackupDownloadDto => ({
  status: "refused",
  id: "f1",
  cause,
  askedByYou,
});
const READY = "The backup file is ready to save until 14:26.";
const GONE = "This file is no longer on the box.";
const ADMINISTRATOR = ["venue.view", "system.manage", "node.manage"];

const backupsOff = {
  enabled: false,
  isPrimary: true,
  loadErrorCode: null,
  destinations: [],
  backupStatus: { configured: false },
  archiveUnderCurrentKey: false,
  recoveryKeySet: true,
  recoveryKeyTooShort: false,
};
const streamOff = {
  isPrimary: true,
  configured: false,
  bucket: null,
  status: { state: "off" },
  recoveryKeySet: true,
  keyFingerprint: null,
};

/** The shell on `path`, signed in, over a box whose answer `shows` changes and announces. */
async function mount(first: BackupDownloadDto, permissions = ADMINISTRATOR, path = "/alerts") {
  history.replaceState(null, "", path);
  let view = first;
  const liveData = new LiveData();
  const getBackupDownload = vi.fn(async () => view);
  const names = { venueDefault: "es-ES", loginDefault: "es-ES", venueName: "Deli Test SL" };
  const me = {
    personId: "p1",
    roleIds: ["administrator"],
    email: "marta@example.com",
    locale: "en-GB",
    venueLocale: "es-ES",
    sessionDefault: "es-ES",
    venueName: "Deli Test SL",
    onboardingIntent: "prepare",
    permissions,
    modules: [],
  };
  const answers: Record<string, unknown> = {
    liveData,
    getBackupDownload,
    backupDownloadFileUrl: (id: string) => `/api/backup/download/${id}/file`,
    forgetLocales: () => {},
    logout: async () => undefined,
    getMe: async () => me,
    getLocales: async () => ({ locales: [...SUPPORTED_LOCALES], ...names }),
    getGoogleConfig: async () => ({ configured: false }),
    getVenueTheme: async () => ({ hash: "waitron", css: "", logo: null }),
    getLegalAbout: async () => ({ release: null, build: "test" }),
    getContentLanguages: async () => ({ defaultLanguage: "es", languages: ["es"] }),
    listAlerts: async () => ({ visible: false, alerts: [] }),
    getDiskStop: vi.fn(async () => ({ stopped: false, deleted: null })),
    getBackupStatus: async () => backupsOff,
    getStreamSettings: async () => streamOff,
  };
  const startDownload = vi.fn();
  const { el } = await mountWidget<DashboardApp>("dashboard-app", {
    api: { ...answers, background: answers } as unknown as DashboardApi,
    startDownload,
  });
  await expect.poll(() => vi.mocked(answers["getDiskStop"] as () => void)).toHaveBeenCalled();
  await settle(el);
  const holds = (next: BackupDownloadDto) => (view = next);
  /** Resolves once the shell has read and drawn `next`. */
  const shows = async (next: BackupDownloadDto) => {
    holds(next);
    const reads = getBackupDownload.mock.calls.length;
    liveData.invalidate([{ type: "backup_download" }]);
    await expect.poll(() => getBackupDownload.mock.calls.length).toBeGreaterThan(reads);
    await settle(el);
  };
  return { el, getBackupDownload, startDownload, holds, shows };
}

async function settle(el: DashboardApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}
const toast = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<WtToast>("wt-toast[data-test=backup-download-toast]");
const action = (el: DashboardApp) => toast(el)?.querySelector<HTMLElement>("[slot=action]");
const shut = (el: DashboardApp) =>
  toast(el)!.shadowRoot!.querySelector<HTMLButtonElement>("button.close")!;
/** What a person sees of the notice; null while there is none. */
const notice = (el: DashboardApp) =>
  toast(el)?.open
    ? {
        says: toast(el)!.shadowRoot!.querySelector(".message")!.textContent,
        tone: toast(el)!.tone,
        button: action(el)?.textContent?.trim(),
      }
    : null;
const READY_NOTICE = { says: READY, tone: "info", button: "Save the file" };

const initialUrl = location.href;
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", initialUrl);
  sessionStorage.clear();
  localStorage.clear();
  setLocale("es-ES");
});

it.each(["/alerts", "/backup"])(
  "tells the administrator who pressed that the file is ready, on %s, until it is closed",
  async (path) => {
    const { el, shows } = await mount(making(), ADMINISTRATOR, path);
    expect(notice(el)).toBeNull();
    await shows(ready());
    expect(notice(el)).toEqual(READY_NOTICE);
    expect(toast(el)!.duration).toBe(0);
    shut(el).click();
    await settle(el);
    expect(notice(el)).toBeNull();
    await shows(ready());
    expect(notice(el)).toBeNull();
  },
);

it.each([
  ["over_limit", "The backup is over 4 GB, the most you can download."],
  ["no_key", "The file was not prepared because this box holds no backup key."],
  [
    "older_key",
    "The file was not prepared because the box's backups still use the previous backup key.",
  ],
  ["settings_changed", "The file was not prepared because the backup settings changed."],
  ["box_restarted", "The box restarted before the backup file was ready."],
  ["unknown", "The backup file could not be prepared."],
] as const)("says why the file was refused, with no button: %s", async (cause, says) => {
  const { el, shows } = await mount(making());
  await shows(refused(cause));
  expect(notice(el)).toEqual({ says, tone: "error", button: undefined });
  expect(toast(el)!.duration).toBe(0);
});

it("offers Backups when the box has no room for the file", async () => {
  const { el, shows } = await mount(making());
  await shows(refused("no_room"));
  expect(notice(el)).toEqual({
    says: "The box does not have enough free space to prepare the backup file.",
    tone: "error",
    button: "Go to Backups",
  });
  action(el)!.click();
  await expect.poll(() => location.pathname).toBe("/backup");
  await settle(el);
  expect(notice(el)).toBeNull();
});

it.each([
  ["ready", ready()],
  ["refused", refused("no_key")],
])("says nothing of a file the sign-in's first read already finds %s", async (_name, view) => {
  const { el, getBackupDownload, shows } = await mount(view);
  expect(getBackupDownload).toHaveBeenCalled();
  await shows(view);
  expect(notice(el)).toBeNull();
});

it.each([
  ["ready", ready(false)],
  ["refused", refused("no_key", false)],
])("says nothing to another administrator when the file is %s", async (_name, view) => {
  const { el, shows } = await mount(making("f1", false));
  await shows(view);
  expect(notice(el)).toBeNull();
});

it("asks the box nothing for a manager who may not download a backup", async () => {
  const { el, getBackupDownload } = await mount(ready(), ["venue.view", "system.manage"]);
  expect(getBackupDownload).not.toHaveBeenCalled();
  expect(notice(el)).toBeNull();
});

it("closes the ready notice when the file goes: deleted, out of time or replaced", async () => {
  const { el, shows } = await mount(making());
  await shows(ready());
  expect(notice(el)).toEqual(READY_NOTICE);
  await shows(idle);
  expect(notice(el)).toBeNull();
});

it("drops the last refusal once a new file is being made", async () => {
  const { el, shows } = await mount(making());
  await shows(refused("no_key"));
  expect(notice(el)).not.toBeNull();
  await shows(making("f2"));
  expect(notice(el)).toBeNull();
});

it.each([
  ["the download starts", ready(), null, [["/api/backup/download/f1/file"]]],
  ["the file is gone", idle, { says: GONE, tone: "error", button: undefined }, []],
])(
  "returns focus to where it was after Save the file, when %s",
  async (_name, held, after, started) => {
    const { el, startDownload, holds, shows } = await mount(making());
    await shows(ready());
    const menu = el.shadowRoot!.querySelector<HTMLElement>("[data-test=account-menu]")!;
    menu.focus();
    const press = action(el)!.shadowRoot!.querySelector("button")!;
    press.focus();
    holds(held);
    press.click();
    await expect.poll(() => notice(el)).toEqual(after);
    expect(startDownload.mock.calls).toEqual(started);
    expect(el.shadowRoot!.activeElement).toBe(menu);
  },
);

it("closes the notice once the Backups page saved the file", async () => {
  const { el, shows, startDownload } = await mount(making(), ADMINISTRATOR, "/backup");
  await shows(ready());
  expect(notice(el)).toEqual(READY_NOTICE);
  const button = el
    .shadowRoot!.querySelector("dashboard-backup-screen")!
    .shadowRoot!.querySelector("dashboard-backup-download")!;
  button.startDownload = startDownload;
  button.shadowRoot!.querySelector<HTMLElement>("[data-test=backup-download]")!.click();
  await expect.poll(() => notice(el)).toBeNull();
  expect(startDownload).toHaveBeenCalledOnce();
});

it("clears the notice at sign-out, and a Save still being answered brings none back", async () => {
  const { el, getBackupDownload, shows } = await mount(making());
  await shows(ready());
  let answer!: (view: BackupDownloadDto) => void;
  getBackupDownload.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  action(el)!.click();
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
  const login = () => el.shadowRoot!.querySelector("dashboard-login-screen");
  await expect.poll(login).not.toBeNull();
  answer(idle);
  login()!.dispatchEvent(
    new CustomEvent("logged-in", {
      detail: { loginMethod: "password", rememberEmail: false },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(login).toBeNull();
  await settle(el);
  expect(notice(el)).toBeNull();
});

it.each([
  [
    "es-ES",
    "El archivo de la copia de seguridad se puede guardar hasta las 14:26.",
    "No se pudo preparar el archivo de la copia de seguridad.",
  ],
  [
    "ca-ES",
    "Pots desar el fitxer de la còpia de seguretat fins a les 14:26.",
    "No s’ha pogut preparar el fitxer de la còpia de seguretat.",
  ],
  [
    "ca-ES-valencia",
    "Pots guardar el fitxer de la còpia de seguretat fins a les 14:26.",
    "No s’ha pogut preparar el fitxer de la còpia de seguretat.",
  ],
  [
    "gl-ES",
    "Podes gardar o ficheiro da copia de seguridade ata as 14:26.",
    "Non se puido preparar o ficheiro da copia de seguridade.",
  ],
])("speaks %s", async (locale, readyWords, unknownWords) => {
  const { el, shows } = await mount(making());
  setLocale(locale);
  await shows(ready());
  expect(notice(el)!.says).toBe(readyWords);
  await shows(making("f2"));
  await shows(refused("unknown"));
  expect(notice(el)!.says).toBe(unknownWords);
});

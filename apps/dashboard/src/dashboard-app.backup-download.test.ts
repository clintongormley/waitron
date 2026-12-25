import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SUPPORTED_LOCALES } from "@waitron/shared";
import type { WtToast } from "@waitron/ui";
import type { BackupDownloadDto } from "./api/backup-api.js";
import type { DashboardApi } from "./api/client.js";
import "./dashboard-app.js";
import type { DashboardApp } from "./dashboard-app.js";
import { es, regionalDashboardCatalogues } from "./i18n/strings.js";
import { setLocale } from "./i18n/t.js";
import { backupBox, idle, making, ready, refused } from "./testing/backup-download-fixture.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";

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
  const box = backupBox(first);
  const { getBackupDownload } = box.answers;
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
    ...box.answers,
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
  /** Resolves once the shell has read and drawn `next`. */
  const shows = async (next: BackupDownloadDto) => {
    const reads = getBackupDownload.mock.calls.length;
    box.shows(next);
    await expect.poll(() => getBackupDownload.mock.calls.length).toBeGreaterThan(reads);
    await settle(el);
  };
  return { el, getBackupDownload, startDownload, holds: box.holds, shows };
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

it("tells the administrator who pressed that the file is ready, until it is closed", async () => {
  const { el, shows } = await mount(making());
  expect(notice(el)).toBeNull();
  await shows(ready());
  expect(notice(el)).toEqual(READY_NOTICE);
  expect(toast(el)!.duration).toBe(0);
  shut(el).click();
  await settle(el);
  expect(notice(el)).toBeNull();
  await shows(ready());
  expect(notice(el)).toBeNull();
});

it.each([
  ["over_limit", "The backup is over 4\u00a0GB, the most you can download."],
  ["unknown", "The backup file could not be prepared."],
] as const)("says why the file was refused, with no button: %s", async (cause, says) => {
  const { el, shows } = await mount(making());
  await shows(refused(cause));
  expect(notice(el)).toEqual({ says, tone: "error", button: undefined });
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

it("says the box has no room, with no button to Backups, on Backups itself", async () => {
  const { el, shows } = await mount(making(), ADMINISTRATOR, "/backup");
  await shows(refused("no_room"));
  expect(notice(el)).toEqual({
    says: "The box does not have enough free space to prepare the backup file.",
    tone: "error",
    button: undefined,
  });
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
  const { el, shows } = await mount(making(false));
  await shows(view);
  expect(notice(el)).toBeNull();
});

it("offers a manager no Download on Backups, and asks the box nothing about one", async () => {
  const manager = ["venue.view", "system.manage"];
  const { el, getBackupDownload } = await mount(ready(), manager, "/backup");
  const backups = el.shadowRoot!.querySelector("dashboard-backup-screen")!.shadowRoot!;
  await expect.poll(() => backups.querySelector("[data-test=status]")).not.toBeNull();
  expect(backups.querySelector("dashboard-backup-download")).toBeNull();
  expect(getBackupDownload).not.toHaveBeenCalled();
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
  await shows(making(true, "f2"));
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

const regional = regionalDashboardCatalogues;
it.each([
  ["es-ES", es],
  ["ca-ES", regional["ca-ES"]],
  ["ca-ES-valencia", { ...regional["ca-ES"], ...regional["ca-ES-valencia"] }],
  ["gl-ES", regional["gl-ES"]],
])("speaks %s", async (locale, words) => {
  const { el, shows } = await mount(making());
  setLocale(locale);
  await shows(ready());
  expect(notice(el)!.says).toBe(words["backup.download.notice_ready"].replace("{time}", "14:26"));
  await shows(refused("unknown"));
  expect(notice(el)!.says).toBe(words["backup.download.notice_failed"]);
});

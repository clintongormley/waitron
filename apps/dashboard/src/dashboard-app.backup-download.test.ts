import { pressOnBox } from "./testing/phone-press.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { nothing } from "lit";
import type { WtToast } from "@waitron/ui";
import type { BackupDownloadDto } from "./api/backup-api.js";
import type { DashboardApi } from "./api/client.js";
import "./dashboard-app.js";
import type { DashboardApp } from "./dashboard-app.js";
import { diag } from "./diagnostics.js";
import { es, regionalDashboardCatalogues } from "./i18n/strings.js";
import { setLocale } from "./i18n/t.js";
import { noStream, pack } from "./testing/backup-answers-fixture.js";
import { backupBox, idle, making, ready, refused } from "./testing/backup-download-fixture.js";
import { stubShellApi } from "./testing/venue-logo-fixture.js";
import {
  BackupDownloadNotice,
  pressedHere,
  rememberPress,
} from "./widgets/backup-download-notice.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";

const READY = "The backup file is ready, but hasn't been downloaded yet.";
const GONE = "This file is no longer on the box.";
const ADMINISTRATOR = ["venue.view", "system.manage", "node.manage"];

const backupsOff = { enabled: false, destinations: [], backupStatus: { configured: false } };

/** The shell on `path`, signed in, over a box whose answer `shows` changes and announces. */
async function mount(
  first: BackupDownloadDto,
  permissions = ADMINISTRATOR,
  path = "/alerts",
  isPrimary = true,
  read?: () => Promise<BackupDownloadDto>,
) {
  history.replaceState(null, "", path);
  const box = backupBox(first);
  const { getBackupDownload } = box.answers;
  if (read) getBackupDownload.mockImplementation(read);
  const shell = stubShellApi(true, "en-GB");
  const me = (await shell.getMe()) as { personId: string; permissions: string[] };
  me.permissions = permissions;
  const answers: Record<string, unknown> = {
    ...shell,
    ...box.answers,
    startBackupDownload: vi.fn(async () => box.holds(making(true, "pressed"))),
    logout: async () => undefined,
    getDiskStop: vi.fn(async () => ({ stopped: false, deleted: null })),
    getBackupStatus: async () => ({ ...backupsOff, isPrimary }),
    getStreamSettings: async () => noStream(),
    getRecoveryPackStatus: async () => pack(),
    listAlerts: async () => ({ visible: true, alerts: [] }),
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
  return { el, me, getBackupDownload, startDownload, holds: box.holds, shows };
}

async function settle(el: DashboardApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}
const toast = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<WtToast>("wt-toast[data-test=backup-download-toast]");
const refusal = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    "wt-banner[data-test=backup-download-toast]",
  );
const action = (el: DashboardApp) =>
  (refusal(el) ?? toast(el))?.querySelector<HTMLElement>("[slot=action]");
const shut = (el: DashboardApp) =>
  toast(el)!.shadowRoot!.querySelector<HTMLButtonElement>("button.close")!;
/** What a person sees of the notice; null while there is none. */
const notice = (el: DashboardApp) =>
  refusal(el)
    ? {
        says: refusal(el)!.message,
        tone: refusal(el)!.tone,
        button: action(el)?.textContent?.trim(),
      }
    : toast(el)?.open
      ? {
          says: toast(el)!.shadowRoot!.querySelector(".message")!.textContent,
          tone: toast(el)!.tone,
          button: action(el)?.textContent?.trim(),
        }
      : null;
const READY_NOTICE = { says: READY, tone: "info", button: "Download (1.2\u00a0GB)" };

const initialUrl = location.href;
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  vi.restoreAllMocks();
  cleanupWidgets();
  history.replaceState(null, "", initialUrl);
  sessionStorage.clear();
  localStorage.clear();
  setLocale("es-ES");
});

/** Moves the ten-second clocks on; the page's other clocks stay real. */
function clocks() {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  return async (el: DashboardApp, ms: number) => {
    vi.advanceTimersByTime(ms);
    await settle(el);
    await settle(el);
  };
}
const goTo = async (el: DashboardApp, path: string) => {
  history.pushState(null, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
  await settle(el);
};
/** False while a download that started by itself holds the file's lock. */
const untouched = (id: string) =>
  navigator.locks.request(
    `waitron-backup-download-${id}`,
    { ifAvailable: true },
    (lock) => lock !== null,
  );
const backupFront = (el: DashboardApp) =>
  el
    .shadowRoot!.querySelector("dashboard-backup-screen")
    ?.shadowRoot!.querySelector("dashboard-backup-front")?.shadowRoot;
/** The Backups page's button, once its first reads are in. */
const downloadButton = (el: DashboardApp) =>
  backupFront(el)
    ?.querySelector("dashboard-backup-download")
    ?.shadowRoot!.querySelector<HTMLElement>("[data-test=backup-download]:not([disabled])");
const urlOf = (id: string) => [`/api/backup/download/${id}/file`];

it("downloads the file by itself, once, on whatever page the person who pressed has gone to", async () => {
  const pass = clocks();
  const { el, shows, startDownload } = await mount(idle, ADMINISTRATOR, "/backup");
  await expect.poll(() => downloadButton(el)).toBeTruthy();
  downloadButton(el)!.click();
  await expect.poll(() => pressedHere("pressed")).toBe(true);
  await goTo(el, "/alerts");
  startDownload.mockImplementation(() => expect(pressedHere("pressed")).toBe(false));
  await shows(ready(true, { id: "pressed" }));
  await expect.poll(() => startDownload.mock.calls).toEqual([urlOf("pressed")]);
  expect(startDownload.mock.results[0]!.type).toBe("return");
  await shows(ready(true, { id: "pressed", fileRequestedByYou: true }));
  await pass(el, 10_000);
  expect(startDownload).toHaveBeenCalledOnce();
  expect(notice(el)).toBeNull();
});

it("downloads a file that became ready while the tab was loading again", async () => {
  rememberPress("reloaded");
  const { el, startDownload } = await mount(ready(true, { id: "reloaded" }));
  await expect.poll(() => startDownload.mock.calls).toEqual([urlOf("reloaded")]);
  expect(notice(el)).toBeNull();
});

it("starts one download when a copy of the tab, with its memory, sees the file at the same time", async () => {
  rememberPress("copied");
  const { el, startDownload, shows } = await mount(making(true, "copied"));
  // One page holds both, so each start puts back what the other tab would still remember.
  startDownload.mockImplementation(() => rememberPress("copied"));
  const locks = vi.spyOn(navigator.locks, "request");
  const { api } = el;
  const controls = { addController() {}, requestUpdate() {}, renderRoot: document };
  const other = Object.assign(new EventTarget(), { api, startDownload, ...controls });
  const copy = new BackupDownloadNotice(
    () => "",
    other as unknown as DashboardApp,
    (_toast, close) => close(),
    () => nothing,
  );
  copy.watch(true);
  await shows(ready(true, { id: "copied" }));
  await expect.poll(() => locks).toHaveBeenCalledTimes(2);
  // Only the refused request ends; the other keeps the lock.
  await Promise.race(locks.mock.results.map((request) => request.value as Promise<unknown>));
  expect(startDownload).toHaveBeenCalledOnce();
});

it.each([
  ["did not press", null, ready(true, { id: "a1" })],
  ["pressed for an older file", "a0", ready(true, { id: "a2" })],
  ["now has somebody else signed in", "a4", ready(false, { id: "a4" })],
  ["sees the file already requested", "a5", ready(true, { id: "a5", fileRequestedByYou: true })],
])("starts no download in a tab that %s", async (_name, pressed, file) => {
  if (pressed !== null) rememberPress(pressed);
  const { el, shows, startDownload } = await mount(making(true, "making"));
  if (pressed !== null) rememberPress(pressed);
  await shows(file);
  expect(await untouched((file as { id: string }).id)).toBe(true);
  expect(startDownload).not.toHaveBeenCalled();
  expect(notice(el)).toBeNull();
});

it.each([
  ["a file requested elsewhere just before", "late", true],
  ["a person who signed out meanwhile", "left", false],
])("asks the box afresh, and starts nothing for %s", async (_name, id, fileRequestedByYou) => {
  rememberPress(id);
  const { el, shows, getBackupDownload, startDownload } = await mount(making(true, id));
  let answer!: (view: BackupDownloadDto) => void;
  getBackupDownload
    .mockResolvedValueOnce(ready(true, { id }))
    .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await shows(ready(true, { id }));
  await expect.poll(() => getBackupDownload.mock.calls.length).toBeGreaterThan(2);
  if (!fileRequestedByYou) {
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
    await expect.poll(() => pressedHere(id)).toBe(false);
  }
  answer(ready(true, { id, fileRequestedByYou }));
  await expect.poll(() => untouched(id)).toBe(true);
  expect(startDownload).not.toHaveBeenCalled();
});

it("forgets the press, and takes back the notice, when somebody else signs in", async () => {
  const { el, me, holds, startDownload } = await mount(ready(true, { id: "theirs" }));
  expect(notice(el)).toEqual(READY_NOTICE);
  rememberPress("theirs");
  me.personId = "p2";
  holds(ready(false, { id: "theirs" }));
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => notice(el)).toBeNull();
  expect(pressedHere("theirs")).toBe(false);
  expect(await untouched("theirs")).toBe(true);
  expect(startDownload).not.toHaveBeenCalled();
});

it("offers the file ten seconds after it was ready when nothing took it, and not before", async () => {
  const pass = clocks();
  rememberPress("untaken");
  const { el, shows, startDownload } = await mount(making(true, "untaken"));
  await shows(ready(true, { id: "untaken" }));
  // A poll would move the clocks on by itself.
  while (startDownload.mock.calls.length === 0) await settle(el);
  await pass(el, 9_999);
  expect(notice(el)).toBeNull();
  await pass(el, 1);
  await expect.poll(() => notice(el)).toEqual(READY_NOTICE);
});

it("only offers a file whose own download could not ask the box, and does not also start it", async () => {
  const pass = clocks();
  rememberPress("f1");
  const { el, shows, getBackupDownload, startDownload } = await mount(making());
  getBackupDownload.mockResolvedValueOnce(ready()).mockRejectedValueOnce({ code: "x" });
  await shows(ready());
  await expect.poll(() => untouched("f1")).toBe(true);
  await pass(el, 10_000);
  await expect.poll(() => notice(el)).toEqual(READY_NOTICE);
  expect(await untouched("f1")).toBe(true);
  expect(startDownload).not.toHaveBeenCalled();
});

it("still offers the file, and signs out, in a browser that refuses its storage", async () => {
  const pass = clocks();
  const { el, shows } = await mount(making());
  vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
    throw new DOMException("", "SecurityError");
  });
  rememberPress("f1");
  await shows(ready());
  await pass(el, 10_000);
  expect(notice(el)).toEqual(READY_NOTICE);
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
  await expect.poll(() => el.shadowRoot!.querySelector("dashboard-login-screen")).not.toBeNull();
});

it("reads the box every ten seconds while the file is made and the stream is down, and records a failed read", async () => {
  const pass = clocks();
  const record = vi.spyOn(diag, "record");
  const { el, holds, getBackupDownload } = await mount(making());
  const code = { code: "connection.failed" };
  getBackupDownload.mockRejectedValueOnce(code);
  await pass(el, 10_000);
  expect(record).toHaveBeenCalledWith("warn", "backup_download.load_failed", code);
  holds(refused("unknown"));
  await pass(el, 10_000);
  expect(notice(el)?.tone).toBe("error");
});

/** The box refuses every read with `code`; says how often it is asked, in turn, after an
 * announcement, after a reconnection and at the next session read. */
async function askedAgain(code: string) {
  const { el, getBackupDownload } = await mount(making(), undefined, undefined, undefined, () =>
    Promise.reject({ code }),
  );
  expect(getBackupDownload).toHaveBeenCalled();
  const asked: number[] = [];
  const count = async (act: () => unknown) => {
    getBackupDownload.mockClear();
    await act();
    await settle(el);
    await settle(el);
    asked.push(getBackupDownload.mock.calls.length);
  };
  const liveData = el.api.liveData;
  await count(() => liveData.invalidate([{ type: "backup_download" }]));
  await count(() => liveData.catchUp([]));
  await count(async () => {
    const reads = vi.spyOn(el.api, "getMe");
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => reads).toHaveBeenCalled();
  });
  return asked;
}

it("stops asking for a file the box will not tell this page about, until the session is read again", async () => {
  expect(await askedAgain("node.operation_page_required")).toEqual([0, 0, 1]);
});

it("keeps asking after any other failure", async () => {
  expect(await askedAgain("connection.failed")).toEqual([1, 1, 1]);
});

it("reads the box again before that offer, and makes none for a file requested meanwhile", async () => {
  const pass = clocks();
  const { el, holds, shows } = await mount(making());
  await shows(ready());
  holds(ready(true, { fileRequestedByYou: true }));
  await pass(el, 10_000);
  expect(notice(el)).toBeNull();
});

it("makes no quick reads once the file was requested, while the stream is down", async () => {
  const pass = clocks();
  const { el, getBackupDownload } = await mount(ready(true, { fileRequestedByYou: true }));
  const reads = getBackupDownload.mock.calls.length;
  await pass(el, 30_000);
  expect(getBackupDownload).toHaveBeenCalledTimes(reads);
});

it("offers a file nothing took to the administrator who pressed, on signing in, until it is closed", async () => {
  const { el, shows } = await mount(ready());
  expect(notice(el)).toEqual(READY_NOTICE);
  expect(toast(el)!.duration).toBe(0);
  shut(el).click();
  await settle(el);
  expect(notice(el)).toBeNull();
  await shows(ready());
  expect(notice(el)).toBeNull();
});

const FAILED = "The backup file couldn't be generated. Existing backups aren't affected.";
it.each([
  [
    "no_room",
    "The backup file needs 4.4\u00a0GB of free disk space, but only 1.3\u00a0GB is free. Free up space on this box's disk. Press Go to Backups to try again.",
  ],
  [
    "over_limit",
    "The backup file can't be downloaded because it would be larger than 4 GB, the maximum. Existing backups aren't affected.",
  ],
  ["unknown", `${FAILED} Press Go to Backups to try again.`],
] as const)("says why the file was refused, and offers Backups: %s", async (cause, says) => {
  const figures = { neededBytes: 4_400_000_000, availableBytes: 1_300_000_000 };
  rememberPress("f1");
  const view = refused(cause, true, cause === "no_room" ? figures : {});
  // One is refused while the tab was loading again.
  const { el, shows } = await mount(cause === "over_limit" ? view : making());
  if (cause !== "over_limit") await shows(view);
  expect(refusal(el)?.variant).toBe("floating-dismissible");
  expect(notice(el)).toEqual({ says, tone: "error", button: "Go to Backups" });
  expect(pressedHere("f1")).toBe(false);
  action(el)!.click();
  await expect.poll(() => location.pathname).toBe("/backup");
  await settle(el);
  expect(notice(el)).toBeNull();
});

it("does not name Go to Backups when the notice offers sign-in", async () => {
  const { el, shows } = await mount(making(), ["venue.view", "node.manage"]);
  await shows(refused("unknown"));
  expect(notice(el)).toEqual({
    says: FAILED,
    tone: "error",
    button: "Sign in as an administrator",
  });
});

it.each(["/backup", "/alerts"])(
  "leaves a refusal to the red line on Backups, also after leaving: refused on %s",
  async (path) => {
    const { el, shows } = await mount(making(), ADMINISTRATOR, path);
    if (path === "/backup") await expect.poll(() => downloadButton(el)).toBeTruthy();
    await shows(refused("no_room"));
    expect(notice(el) === null).toBe(path === "/backup");
    await goTo(el, "/backup");
    await expect.poll(() => notice(el)).toBeNull();
    await goTo(el, "/alerts");
    expect(notice(el)).toBeNull();
  },
);

it.each([
  ["a new file is made", making(true, "f2")],
  ["the box reports no refusal", idle],
])(
  "shows a refusal, with no way to Backups, on Backups without its red line, until %s",
  async (_name, next) => {
    const { el, shows } = await mount(making(), ADMINISTRATOR, "/backup", false);
    await shows(refused("unknown"));
    const says = FAILED;
    expect(notice(el)).toEqual({ says, tone: "error", button: undefined });
    const heading = backupFront(el)!.querySelector("h1")!;
    await expect
      .poll(() => refusal(el)!.getBoundingClientRect().top)
      .toBeGreaterThanOrEqual(heading.getBoundingClientRect().bottom);
    await shows(next);
    expect(notice(el)).toBeNull();
  },
);

const requested = ready(true, { fileRequestedByYou: true });
it.each([
  ["a file the sign-in's first read finds requested", requested, requested],
  ["a refusal the sign-in's first read finds", refused("no_key"), refused("no_key")],
  ["another administrator's file", making(false), ready(false)],
  ["another administrator's refusal", making(false), refused("no_key", false)],
])("says nothing of %s", async (_name, first, then) => {
  const pass = clocks();
  const { el, shows } = await mount(first);
  await shows(then);
  await pass(el, 10_000);
  expect(notice(el)).toBeNull();
});

it("offers a manager no Download on Backups, and asks the box nothing about one", async () => {
  const manager = ["venue.view", "system.manage"];
  const { el, getBackupDownload } = await mount(ready(), manager, "/backup");
  await expect.poll(() => backupFront(el)?.querySelector("[data-test=mend]")).toBeTruthy();
  expect(backupFront(el)!.querySelector("dashboard-backup-download")).toBeNull();
  expect(getBackupDownload).not.toHaveBeenCalled();
});

it.each([
  ["is cancelled, deleted or out of time", idle],
  ["was requested, here or elsewhere", requested],
])(
  "closes the ready notice once the box says the file %s, and keeps the press for a newer one",
  async (_name, view) => {
    const { el, shows } = await mount(ready());
    expect(notice(el)).toEqual(READY_NOTICE);
    rememberPress("newer");
    await shows(view);
    expect(notice(el)).toBeNull();
    expect(pressedHere("newer")).toBe(true);
  },
);

it.each([
  ["the download starts", ready(), null, [["/api/backup/download/f1/file"]]],
  ["the file is gone", idle, { says: GONE, tone: "error", button: undefined }, []],
  ["another replaced it", ready(true, { id: "f2" }), { says: GONE, tone: "error" }, []],
])(
  "returns focus to where it was after the notice's Download, when %s",
  async (_name, held, after, started) => {
    const { el, startDownload, holds } = await mount(ready());
    const menu = el.shadowRoot!.querySelector<HTMLElement>("[data-test=account-menu]")!;
    menu.focus();
    const press = action(el)!.shadowRoot!.querySelector("button")!;
    press.focus();
    pressOnBox(press, "/backup");
    expect(startDownload).not.toHaveBeenCalled();
    holds(held);
    press.click();
    press.click();
    await expect.poll(() => notice(el)).toEqual(after);
    expect(startDownload.mock.calls).toEqual(started);
    expect(el.shadowRoot!.activeElement).toBe(menu);
  },
);

it("clears the notice and the press at sign-out, and a Download still being answered brings none back", async () => {
  const { el, getBackupDownload, holds } = await mount(ready());
  let answer!: (view: BackupDownloadDto) => void;
  getBackupDownload.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  action(el)!.click();
  rememberPress("f1");
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
  const login = () => el.shadowRoot!.querySelector("dashboard-login-screen");
  await expect.poll(login).not.toBeNull();
  expect(pressedHere("f1")).toBe(false);
  answer(idle);
  holds(idle);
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
  ["eu-ES", regional["eu-ES"]],
])("speaks %s", async (locale, words) => {
  const { el, shows } = await mount(ready());
  setLocale(locale);
  await settle(el);
  expect(notice(el)!.says).toBe(words["backup.download.notice_ready"]);
  await shows(refused("unknown"));
  expect(notice(el)!.says).toContain(words["backup.download.page.unknown"]);
  expect(notice(el)!.says).toContain(notice(el)!.button!);
});

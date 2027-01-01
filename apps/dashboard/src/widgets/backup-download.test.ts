import { pressOnBox } from "../testing/phone-press.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { html, render } from "lit";
import type { WtButton, WtDeleteDialog } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { BackupDownloadDto } from "../api/backup-api.js";
import { backupBox, idle, making, ready, refused } from "../testing/backup-download-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale } from "../i18n/t.js";
import type { BackupDownloadButton } from "./backup-download.js";
import "./backup-download.js";
import { pressedHere, rememberPress } from "./backup-download-notice.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

useLocale("en-GB");
beforeEach(() => rememberPress("f1"));
afterEach(() => {
  cleanupWidgets();
  sessionStorage.clear();
});

const GONE = { code: "backup.download_missing" };
const PREPARING = {
  button: "Generating the backup file…",
  busy: true,
  line: "The backup file will download automatically when it's ready, if the Dashboard is still open.",
  end: "Cancel",
};
const SAVE = "Download (1.2\u00a0GB)";
const READY = {
  button: SAVE,
  line: "This box keeps the backup file until 14:26.",
  end: "Delete the backup file",
};

async function mount(first: BackupDownloadDto, overrides: Partial<DashboardApi> = {}) {
  const { answers, holds, shows } = backupBox(first);
  const api = {
    ...answers,
    startBackupDownload: vi.fn(async () => holds(making())),
    cancelBackupDownload: vi.fn(async () => holds(idle)),
    deleteBackupDownload: vi.fn(async () => holds(idle)),
    ...overrides,
  } as unknown as DashboardApi;
  const startDownload = vi.fn();
  const { el } = await mountWidget<BackupDownloadButton>("dashboard-backup-download", {
    api,
    startDownload,
  });
  render(html`<wt-button variant="secondary">Back up now</wt-button>`, el);
  await vi.waitFor(() => expect(main(el)?.disabled ?? false).toBe(false));
  return { el, api, startDownload, holds, shows };
}

const part = <T extends HTMLElement>(el: HTMLElement, name: string) =>
  el.shadowRoot!.querySelector<T>(`[data-test=${name}]`);
const main = (el: HTMLElement) => part<WtButton>(el, "backup-download");
const quiet = (el: HTMLElement) => part<WtButton>(el, "backup-download-end");
const status = (el: HTMLElement) => part(el, "backup-download-line")!;
const question = (el: HTMLElement) =>
  el.shadowRoot!.querySelector<WtDeleteDialog>("wt-delete-dialog")!;
const focused = (el: HTMLElement) =>
  (el.shadowRoot!.activeElement as HTMLElement | null)?.dataset["test"];
/** What the widget says: its red line, its button and the line below them. */
const said = (el: HTMLElement) => ({
  error: el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim(),
  button: main(el)?.textContent?.trim(),
  busy: main(el)?.loading,
  line: status(el).textContent!.trim() || undefined,
  end: quiet(el)?.textContent?.trim(),
});
const says = (el: HTMLElement, expected: Partial<ReturnType<typeof said>>) =>
  vi.waitFor(() =>
    expect(said(el)).toEqual({
      error: undefined,
      button: undefined,
      busy: main(el) ? false : undefined,
      line: undefined,
      end: undefined,
      ...expected,
    }),
  );

it("keeps the keyboard on its one button from Download to the file's own Download with its size", async () => {
  sessionStorage.clear();
  const { el, api, shows } = await mount(idle);
  const icon = () => main(el)!.querySelector("wt-icon")?.getAttribute("name");
  await says(el, { button: "Download" });
  expect(icon()).toBe("download");
  pressOnBox(main(el)!);
  expect(api.startBackupDownload).not.toHaveBeenCalled();
  main(el)!.focus();
  await userEvent.keyboard("{Enter}");
  await says(el, PREPARING);
  expect(api.startBackupDownload).toHaveBeenCalledOnce();
  expect(focused(el)).toBe("backup-download");
  shows(ready());
  await says(el, READY);
  expect(icon()).toBe("download");
  expect(main(el)!.variant).toBe("secondary");
  expect(focused(el)).toBe("backup-download");
  shows(idle);
  await says(el, { button: "Download" });
});

it.each([
  ["another administrator", false],
  ["the person who pressed, in another tab,", true],
])("shows %s only the spinner, then lets them download or delete the file", async (_who, mine) => {
  if (mine) sessionStorage.clear();
  const { el, shows } = await mount(making(mine));
  await says(el, { button: "Generating the backup file…", busy: true });
  shows(ready(mine));
  await says(el, READY);
});

it.each([
  [
    "no_room",
    "The backup file couldn't be generated because this box doesn't have enough free disk space. Free up space on this box's disk. Press Try again.",
    "Try again",
  ],
  [
    "no_key",
    "The backup file couldn't be generated because this box has no usable backup key. Set up the keys in Keys and backup check.",
    undefined,
  ],
  [
    "older_key",
    "The backup file couldn't be generated because backups on this box still use the old backup key. Update the backup key in Keys and backup check.",
    undefined,
  ],
  [
    "settings_changed",
    "The backup file wasn't generated because the backup settings or keys were changed. Press Try again.",
    "Try again",
  ],
  [
    "box_restarted",
    "The backup file wasn't generated because this box restarted. Press Try again.",
    "Try again",
  ],
  [
    "unknown",
    "The backup file couldn't be generated. Existing backups aren't affected. Press Try again.",
    "Try again",
  ],
  [
    "over_limit",
    "The backup file can't be downloaded because it would be larger than 4 GB, the maximum. Existing backups aren't affected.",
    undefined,
  ],
] as const)(
  "tells only the person who pressed why the file was refused, but everybody of a key: %s",
  async (cause, error, button) => {
    const { el, shows } = await mount(refused(cause));
    await says(el, { error, button });
    expect(el.shadowRoot!.querySelector("wt-icon")).toBeNull();
    const key = cause === "no_key" || cause === "older_key";
    shows(idle);
    await says(el, { button: "Download" });
    shows(refused(cause, false));
    await says(el, key ? { error } : { button: "Download" });
    if (!key) return;
    shows({ status: "idle", cause });
    await says(el, { error });
  },
);

it("says how much room the file needs and how much is free, unless both read the same", async () => {
  const room = (neededBytes: number, availableBytes: number) =>
    refused("no_room", true, { neededBytes, availableBytes });
  const { el, shows } = await mount(room(4_400_000_000, 1_300_000_000));
  await says(el, {
    error:
      "The backup file needs 4.4\u00a0GB of free disk space, but only 1.3\u00a0GB is free. Free up space on this box's disk. Press Try again.",
    button: "Try again",
  });
  shows(room(4_420_000_000, 4_390_000_000));
  await says(el, {
    error:
      "The backup file couldn't be generated because this box doesn't have enough free disk space. Free up space on this box's disk. Press Try again.",
    button: "Try again",
  });
});

it.each([
  ["over_limit", "to the message from the button", true],
  ["no_key", "to the message from the button", true],
  ["older_key", "nowhere from elsewhere", false],
] as const)("moves the keyboard, when %s takes the button away, %s", async (cause, _name, on) => {
  const { el, shows } = await mount(making());
  await says(el, PREPARING);
  const other = el.querySelector<HTMLElement>("wt-button")!;
  (on ? main(el)! : other).focus();
  shows(refused(cause));
  await vi.waitFor(() => expect(main(el)).toBeNull());
  const message = el.shadowRoot!.querySelector("[role=alert]");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(on ? message : null);
  if (!on) expect(document.activeElement).toBe(other);
  else expect(getComputedStyle(message!).outlineStyle).toBe("none");
});

it.each([
  ["backup.not_primary", "Only the venue’s main box can manage backups.", "Download"],
  ["backup.failed", "Request unsuccessful, please try again.", "Try again"],
])(
  "drops the last refusal on a new press, then shows the request's own: %s",
  async (code, error, button) => {
    const { el, shows } = await mount(refused("no_room"), {
      startBackupDownload: vi.fn().mockRejectedValue({ code }),
    });
    main(el)!.click();
    await el.updateComplete;
    expect(said(el)).toMatchObject({ error: undefined, busy: true });
    await says(el, { error, button });
    shows({ status: "idle", cause: "no_key" });
    await says(el, {
      error:
        "The backup file couldn't be generated because this box has no usable backup key. Set up the keys in Keys and backup check.",
    });
  },
);

it.each([
  ["stops asking when the box will not tell this page", "node.operation_page_required", [0, 0]],
  ["keeps asking after any other failure", "connection.failed", [1, 1]],
] as const)("%s, and Download still says why it failed", async (_name, code, expected) => {
  const read = vi.fn().mockRejectedValue({ code });
  const startBackupDownload = vi.fn().mockRejectedValue({ code });
  const { el, api } = await mount(idle, { getBackupDownload: read, startBackupDownload });
  await vi.waitFor(() => expect(main(el)!.disabled).toBe(false));
  const asked: number[] = [];
  for (const act of [
    () => api.liveData.invalidate([{ type: "backup_download" }]),
    () => api.liveData.catchUp([]),
  ]) {
    read.mockClear();
    act();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    asked.push(read.mock.calls.length);
  }
  expect(asked).toEqual(expected);
  expect(main(el)!.disabled).toBe(false);
  main(el)!.click();
  await vi.waitFor(() => expect(said(el).error).toBe(codeMessage(code)));
  expect(startBackupDownload).toHaveBeenCalledOnce();
  expect(main(el)!.disabled).toBe(false);
  expect(main(el)!.loading).toBe(false);
});

it("cancels the file being made, and puts the keyboard on Download", async () => {
  const { el, api } = await mount(making());
  await says(el, PREPARING);
  quiet(el)!.focus();
  await userEvent.keyboard("{Enter}");
  await says(el, { button: "Download" });
  expect(api.cancelBackupDownload).toHaveBeenCalledWith("f1");
  expect(focused(el)).toBe("backup-download");
});

it("keeps one status line on the page, which takes no room until it has words", async () => {
  const { el, shows } = await mount(idle);
  const line = status(el);
  const room = () => el.getBoundingClientRect().bottom - main(el)!.getBoundingClientRect().bottom;
  expect(line.getAttribute("role")).toBe("status");
  expect(line.checkVisibility()).toBe(true);
  expect(room()).toBe(0);
  shows(making());
  await says(el, PREPARING);
  expect(status(el)).toBe(line);
  expect(room()).toBeGreaterThan(0);
  shows(idle);
  await says(el, { button: "Download" });
  expect(status(el)).toBe(line);
  expect(room()).toBe(0);
});

it.each([
  ["the ready file, and no refusal, when it comes too late", GONE, ready(), READY],
  [
    "why it failed, and keeps the press",
    { code: "backup.failed" },
    making(),
    { ...PREPARING, error: "Request unsuccessful, please try again." },
  ],
])("keeps the line while Cancel is answered, then shows %s", async (_name, refusal, held, then) => {
  const { el, holds } = await mount(making(), {
    cancelBackupDownload: vi.fn(async () => {
      expect(pressedHere("f1")).toBe(false);
      throw refusal;
    }),
  });
  await vi.waitFor(() => expect(quiet(el)).not.toBeNull());
  holds(held);
  quiet(el)!.click();
  await el.updateComplete;
  expect(said(el)).toMatchObject(PREPARING);
  await says(el, then);
  expect(pressedHere("f1")).toBe(refusal !== GONE);
});

it("leaves the press forgotten when Cancel ends the session", async () => {
  const cancelBackupDownload = vi.fn(async () => {
    el.remove();
    throw { code: "session.expired" };
  });
  const { el } = await mount(making(), { cancelBackupDownload });
  await vi.waitFor(() => expect(quiet(el)).not.toBeNull());
  quiet(el)!.click();
  await expect.poll(() => el["pending"]).toBeNull();
  expect(cancelBackupDownload).toHaveBeenCalledOnce();
  expect(pressedHere("f1")).toBe(false);
});

it("starts one download on a double click, and another on a later press or from the keyboard", async () => {
  const { el, startDownload } = await mount(ready());
  await says(el, READY);
  const clicks: number[] = [];
  main(el)!.addEventListener("click", (event) => clicks.push(event.detail));
  // Long enough between the two clicks for the first's answer to arrive.
  await userEvent.dblClick(main(el)!, { delay: 150 });
  await says(el, READY);
  expect(clicks).toEqual([1, 2]);
  expect(startDownload).toHaveBeenCalledOnce();
  await userEvent.click(main(el)!);
  await expect.poll(() => startDownload.mock.calls.length).toBe(2);
  await says(el, READY);
  main(el)!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => startDownload.mock.calls.length).toBe(3);
});

it("starts the browser's download of a file the box still holds, and says so when it is gone", async () => {
  const { el, startDownload, holds } = await mount(ready());
  await says(el, READY);
  pressOnBox(main(el)!);
  expect(startDownload).not.toHaveBeenCalled();
  main(el)!.click();
  await expect.poll(() => startDownload.mock.calls).toEqual([["/api/backup/download/f1/file"]]);
  await says(el, READY);
  expect(pressedHere("f1")).toBe(false);
  holds(ready(true, { id: "f2" }));
  main(el)!.click();
  await says(el, { ...READY, error: "This file is no longer on the box." });
  holds(idle);
  main(el)!.click();
  await says(el, { error: "This file is no longer on the box.", button: "Download" });
  expect(startDownload).toHaveBeenCalledOnce();
});

it.each([
  ["deletes the file", undefined],
  ["shows no refusal for a file already gone", GONE],
])(
  "asks before Delete the backup file, then %s and puts the keyboard on Download",
  async (_name, refusal) => {
    const { el, api, holds } = await mount(ready());
    await says(el, READY);
    quiet(el)!.focus();
    await userEvent.keyboard("{Enter}");
    await expect
      .element(page.getByRole("dialog", { name: "Delete the backup file?" }))
      .toBeVisible();
    expect(api.deleteBackupDownload).not.toHaveBeenCalled();
    if (refusal) {
      holds(idle);
      vi.mocked(api.deleteBackupDownload).mockRejectedValue(refusal);
    }
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await says(el, { button: "Download" });
    expect(api.deleteBackupDownload).toHaveBeenCalledWith("f1");
    await expect.poll(() => question(el).shadowRoot!.querySelector(":modal")).toBeNull();
    await expect.poll(() => focused(el)).toBe("backup-download");
  },
);

it("keeps the question open with the reason when the file could not be deleted", async () => {
  const { el } = await mount(ready(), {
    deleteBackupDownload: vi.fn().mockRejectedValue({ code: "backup.failed" }),
  });
  await vi.waitFor(() => expect(quiet(el)).not.toBeNull());
  quiet(el)!.click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect
    .element(page.getByRole("dialog").getByRole("alert"))
    .toHaveTextContent("Request unsuccessful, please try again.");
  expect(question(el).open).toBe(true);
});

it.each([
  [
    "es-ES",
    "Generando el archivo de la copia…",
    "Este servidor conserva el archivo de la copia hasta las 14:26.",
  ],
  [
    "ca-ES",
    "Generant el fitxer de la còpia…",
    "Aquest servidor conserva el fitxer de la còpia fins a les 14:26.",
  ],
  [
    "ca-ES-valencia",
    "Generant el fitxer de la còpia…",
    "Este servidor conserva el fitxer de la còpia fins a les 14:26.",
  ],
  [
    "gl-ES",
    "Xerando o ficheiro da copia…",
    "Este servidor conserva o ficheiro da copia ata as 14:26.",
  ],
  [
    "eu-ES",
    "Segurtasun-kopiaren fitxategia sortzen…",
    "Waitron zerbitzari honek 14:26 arte gordeko du segurtasun-kopiaren fitxategia.",
  ],
])("speaks %s", async (locale, button, line) => {
  setLocale(locale);
  const { el, shows } = await mount(making());
  await vi.waitFor(() => expect(said(el).button).toBe(button));
  shows(ready());
  await vi.waitFor(() => expect(said(el).line).toBe(line));
  shows(refused("box_restarted"));
  await vi.waitFor(() => expect(said(el).error).toContain(said(el).button!));
});

it("shares a phone's row in halves while both labels fit, and gives each its own line when they do not", async () => {
  const [width, height] = [innerWidth, innerHeight];
  onTestFinished(() => page.viewport(width, height));
  await page.viewport(390, 844);
  const { el, shows } = await mount(idle);
  const boxes = () =>
    [el.querySelector("wt-button")!, main(el)!].map((button) => button.getBoundingClientRect());
  await vi.waitFor(() => {
    const [now, download] = boxes();
    expect(download!.top).toBe(now!.top);
    expect(Math.abs(download!.width - now!.width)).toBeLessThan(1);
    expect(download!.right).toBeCloseTo(el.getBoundingClientRect().right, 0);
  });
  el.style.width = "240px";
  shows(ready());
  await vi.waitFor(() => {
    const [now, save] = boxes();
    expect(save!.top).toBeGreaterThanOrEqual(now!.bottom);
    expect(save!.width).toBe(240);
    expect(now!.width).toBe(240);
  });
});

it.each([
  ["being made", making()],
  ["ready", ready()],
  ["refused", refused("no_room")],
])("has no accessibility violations when %s", async (_state, view) => {
  const { el } = await mount(view);
  await vi.waitFor(() => expect(said(el).line ?? said(el).error).toBeTruthy());
  await expectNoA11yViolations(el);
});

it("draws what is placed below between its buttons and its own line", async () => {
  const { el } = await mount(ready());
  render(html`<p slot="below">Started: today 13:29</p>`, el);
  const below = el.querySelector("p")!.getBoundingClientRect();
  expect(below.top).toBeGreaterThanOrEqual(main(el)!.getBoundingClientRect().bottom);
  expect(below.bottom).toBeLessThanOrEqual(status(el).getBoundingClientRect().top);
});

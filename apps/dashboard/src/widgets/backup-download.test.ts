import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { html, render } from "lit";
import type { WtButton, WtDeleteDialog } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { BackupDownloadDto } from "../api/backup-api.js";
import { backupBox, idle, making, ready, refused } from "../testing/backup-download-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { setLocale } from "../i18n/t.js";
import type { BackupDownloadButton } from "./backup-download.js";
import "./backup-download.js";
import { rememberPress } from "./backup-download-notice.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

useLocale("en-GB");
beforeEach(() => {
  setLocale("en-GB");
  rememberPress("f1");
});
afterEach(() => {
  cleanupWidgets();
  sessionStorage.clear();
});

const GONE = { code: "backup.download_missing" };
const PREPARING = {
  button: "Preparing the file…",
  busy: true,
  line: "The file downloads by itself when ready. You can open other Dashboard pages.",
  end: "Cancel",
};
const SAVE = "Download (1.2\u00a0GB)";
const READY = {
  button: SAVE,
  line: "The box keeps the file until 14:26.",
  end: "Delete the file",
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

it("offers Download beside the button it holds, prepares the file and then offers it with its size", async () => {
  sessionStorage.clear();
  const { el, api, shows } = await mount(idle);
  await says(el, { button: "Download" });
  expect(main(el)!.querySelector("wt-icon")!.getAttribute("name")).toBe("download");
  main(el)!.click();
  await says(el, PREPARING);
  expect(api.startBackupDownload).toHaveBeenCalledOnce();
  shows(ready());
  await says(el, READY);
  expect(main(el)!.querySelector("wt-icon")!.getAttribute("name")).toBe("download");
  expect(main(el)!.variant).toBe("secondary");
  shows(idle);
  await says(el, { button: "Download" });
});

it("shows another administrator only the spinner while the file is made, then lets them download or delete it", async () => {
  const { el, shows } = await mount(making(false));
  await says(el, { button: "Preparing the file…", busy: true });
  shows(ready(false));
  await says(el, READY);
});

it.each([
  ["no_room", "The box does not have enough free space to prepare the backup file.", "Try again"],
  ["no_key", "The file was not prepared because this box holds no backup key.", "Download"],
  [
    "older_key",
    "The file was not prepared because the box's backups still use the previous backup key.",
    "Download",
  ],
  [
    "settings_changed",
    "The file was not prepared because the backup settings changed.",
    "Try again",
  ],
  ["box_restarted", "The box restarted before the backup file was ready.", "Try again"],
  ["unknown", "Request unsuccessful, please try again.", "Try again"],
] as const)(
  "tells only the person who pressed why the file was refused: %s",
  async (cause, error, button) => {
    const { el, shows } = await mount(refused(cause));
    await says(el, { error, button });
    expect(main(el)!.querySelector("wt-icon") !== null).toBe(button === "Download");
    shows(refused(cause, false));
    await says(el, { button: "Download" });
  },
);

it("says how much room the file needs and how much is free, unless both read the same", async () => {
  const room = (neededBytes: number, availableBytes: number) =>
    refused("no_room", true, { neededBytes, availableBytes });
  const { el, shows } = await mount(room(4_400_000_000, 1_300_000_000));
  const short = "The box does not have enough free space to prepare the backup file";
  await says(el, {
    error: `${short}: 4.4\u00a0GB needed, 1.3\u00a0GB free.`,
    button: "Try again",
  });
  shows(room(4_420_000_000, 4_390_000_000));
  await says(el, { error: `${short}.`, button: "Try again" });
});

it("shows the person who pressed only the spinner in a tab that did not press", async () => {
  sessionStorage.clear();
  const { el } = await mount(making());
  await says(el, { button: "Preparing the file…", busy: true });
});

it.each([
  ["on the button, to the message", "backup-download", undefined],
  ["elsewhere, nowhere", null, null],
])("moves the keyboard, when the button goes over the limit: %s", async (_name, from, to) => {
  const { el, shows } = await mount(making());
  await says(el, PREPARING);
  const other = el.querySelector<HTMLElement>("wt-button")!;
  (from === null ? other : main(el)!).focus();
  shows(refused("over_limit"));
  await vi.waitFor(() => expect(main(el)).toBeNull());
  const message = el.shadowRoot!.querySelector("[role=alert]");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(to === null ? null : message);
  if (to === null) expect(document.activeElement).toBe(other);
  else expect(getComputedStyle(message!).outlineStyle).toBe("none");
});

it("offers no Download to the person whose file was over the limit, and a plain one to others", async () => {
  const { el, shows } = await mount(refused("over_limit"));
  await says(el, { error: "The backup is over 4\u00a0GB, the most you can download." });
  shows(refused("over_limit", false));
  await says(el, { button: "Download" });
});

it("drops the last refusal when Download is pressed again, and shows a refused request in its place", async () => {
  const { el } = await mount(refused("no_room"), {
    startBackupDownload: vi.fn().mockRejectedValue({ code: "backup.not_primary" }),
  });
  main(el)!.click();
  await el.updateComplete;
  expect(said(el)).toMatchObject({ error: undefined, busy: true });
  await says(el, {
    error: "Only the venue’s main box can manage backups.",
    button: "Download",
  });
});

it("offers Try again when the request itself failed for no known cause", async () => {
  const { el } = await mount(idle, {
    startBackupDownload: vi.fn().mockRejectedValue({ code: "backup.failed" }),
  });
  main(el)!.click();
  await says(el, { error: "Request unsuccessful, please try again.", button: "Try again" });
});

it("cancels the file being made", async () => {
  const { el, api } = await mount(making());
  await says(el, PREPARING);
  quiet(el)!.click();
  await says(el, { button: "Download" });
  expect(api.cancelBackupDownload).toHaveBeenCalledWith("f1");
});

it("keeps the keyboard on its button from Download to the file's own Download, and after Cancel", async () => {
  const { el, shows } = await mount(idle);
  main(el)!.focus();
  await userEvent.keyboard("{Enter}");
  await says(el, PREPARING);
  expect(focused(el)).toBe("backup-download");
  shows(ready());
  await says(el, READY);
  expect(focused(el)).toBe("backup-download");
  shows(making());
  await says(el, PREPARING);
  quiet(el)!.focus();
  await userEvent.keyboard("{Enter}");
  await says(el, { button: "Download" });
  expect(focused(el)).toBe("backup-download");
});

it("puts the keyboard on Download after Delete the file", async () => {
  const { el } = await mount(ready());
  await says(el, READY);
  quiet(el)!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("dialog", { name: "Delete the file?" })).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await says(el, { button: "Download" });
  await expect.poll(() => question(el).shadowRoot!.querySelector(":modal")).toBeNull();
  await expect.poll(() => focused(el)).toBe("backup-download");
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

it("shows the ready file, and no refusal, when Cancel comes too late", async () => {
  const { el, holds } = await mount(making(), {
    cancelBackupDownload: vi.fn().mockRejectedValue(GONE),
  });
  await vi.waitFor(() => expect(quiet(el)).not.toBeNull());
  holds(ready());
  quiet(el)!.click();
  await says(el, READY);
});

it("asks the box again before the browser starts downloading the file", async () => {
  const { el, api, startDownload } = await mount(ready());
  await vi.waitFor(() => expect(main(el)!.textContent).toContain(SAVE));
  vi.mocked(api.getBackupDownload).mockClear();
  startDownload.mockImplementation(() => expect(api.getBackupDownload).toHaveBeenCalled());
  main(el)!.click();
  await vi.waitFor(() =>
    expect(startDownload.mock.calls).toEqual([["/api/backup/download/f1/file"]]),
  );
  expect(startDownload.mock.results[0]!.type).toBe("return");
});

it("says so when the file is gone, and offers Download again", async () => {
  const { el, startDownload, holds } = await mount(ready());
  await vi.waitFor(() => expect(main(el)!.textContent).toContain(SAVE));
  holds(idle);
  main(el)!.click();
  await says(el, { error: "This file is no longer on the box.", button: "Download" });
  expect(startDownload).not.toHaveBeenCalled();
});

it.each([
  ["deletes the file", undefined],
  ["shows no refusal for a file already gone", GONE],
])("asks before Delete the file, then %s", async (_name, refusal) => {
  const { el, api, holds } = await mount(ready());
  await vi.waitFor(() => expect(quiet(el)).not.toBeNull());
  quiet(el)!.click();
  await vi.waitFor(() => expect(question(el).open).toBe(true));
  await expect.element(page.getByRole("dialog", { name: "Delete the file?" })).toBeVisible();
  expect(api.deleteBackupDownload).not.toHaveBeenCalled();
  if (refusal) {
    holds(idle);
    vi.mocked(api.deleteBackupDownload).mockRejectedValue(refusal);
  }
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await says(el, { button: "Download" });
  expect(api.deleteBackupDownload).toHaveBeenCalledWith("f1");
  expect(question(el).open).toBe(false);
});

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

it("reads the box again every ten seconds while the file is made and the live stream is down", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const { el, holds } = await mount(making());
  await says(el, PREPARING);
  holds(ready());
  vi.advanceTimersByTime(10_000);
  await vi.waitFor(() => expect(main(el)!.textContent).toContain(SAVE));
});

it.each([
  ["es-ES", "Preparando el archivo…", "El servidor conserva el archivo hasta las 14:26."],
  ["ca-ES", "Preparant el fitxer…", "El servidor conserva el fitxer fins a les 14:26."],
  ["ca-ES-valencia", "Preparant el fitxer…", "El servidor conserva el fitxer fins a les 14:26."],
  ["gl-ES", "Preparando o ficheiro…", "O servidor conserva o ficheiro ata as 14:26."],
])("speaks %s", async (locale, button, line) => {
  setLocale(locale);
  const { el, shows } = await mount(making());
  await vi.waitFor(() => expect(said(el).button).toBe(button));
  shows(ready());
  await vi.waitFor(() => expect(said(el).line).toBe(line));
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

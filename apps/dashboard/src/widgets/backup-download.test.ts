import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { html, render } from "lit";
import { LiveData } from "@waitron/dashboard-kit";
import type { WtButton, WtDeleteDialog } from "@waitron/ui";
import { DashboardApi } from "../api/client.js";
import type { BackupDownloadDto, BackupDownloadRefusal } from "../api/backup-api.js";
import { createFreshSignInGate } from "../api/fresh-sign-in.js";
import { useLocale } from "../testing/locale-setup.js";
import { setLocale } from "../i18n/t.js";
import type { BackupDownloadButton } from "./backup-download.js";
import "./backup-download.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

useLocale("en-GB");
beforeEach(() => setLocale("en-GB"));
afterEach(cleanupWidgets);

// Built from local clock parts: the line shows the browser's local time.
const UNTIL = new Date(2026, 11, 24, 14, 26).toISOString();
const idle: BackupDownloadDto = { status: "idle" };
const making = (askedByYou = true): BackupDownloadDto => ({
  status: "making",
  id: "f1",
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
const GONE = { code: "backup.download_missing" };
const LEAVE = "You can leave this page: a notice appears when it is ready.";
const SAVE = "Save the file (1.2 GB)";

/** A box whose answer `shows` changes and announces, as the live topic does. */
async function mount(first: BackupDownloadDto, overrides: Partial<DashboardApi> = {}) {
  let view = first;
  const liveData = new LiveData();
  const answers = (next: BackupDownloadDto) =>
    vi.fn(async () => {
      view = next;
      return next;
    });
  const api = {
    liveData,
    getBackupDownload: vi.fn(async () => view),
    startBackupDownload: answers(making()),
    cancelBackupDownload: answers(idle),
    deleteBackupDownload: answers(idle),
    backupDownloadFileUrl: (id: string) => `/api/backup/download/${id}/file`,
    ...overrides,
  } as unknown as DashboardApi;
  const startDownload = vi.fn();
  const { el } = await mountWidget<BackupDownloadButton>("dashboard-backup-download", {
    api,
    startDownload,
  });
  render(html`<wt-button variant="secondary">Back up now</wt-button>`, el);
  const holds = (next: BackupDownloadDto) => (view = next);
  const shows = (next: BackupDownloadDto) => {
    holds(next);
    liveData.invalidate([{ type: "backup_download" }]);
  };
  await vi.waitFor(() => expect(main(el)?.disabled ?? false).toBe(false));
  return { el, api, startDownload, holds, shows };
}

const part = <T extends HTMLElement>(el: HTMLElement, name: string) =>
  el.shadowRoot!.querySelector<T>(`[data-test=${name}]`);
const main = (el: HTMLElement) => part<WtButton>(el, "backup-download");
const quiet = (el: HTMLElement) => part<WtButton>(el, "backup-download-end");
const question = (el: HTMLElement) =>
  el.shadowRoot!.querySelector<WtDeleteDialog>("wt-delete-dialog")!;
/** What the widget says: its red line, its button and the line below them. */
const said = (el: HTMLElement) => ({
  error: el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim(),
  button: main(el)?.textContent?.trim(),
  busy: main(el)?.loading,
  line: part(el, "backup-download-line")?.textContent?.trim(),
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

it("offers Download beside the button it holds, prepares the file and then offers to save it", async () => {
  const { el, api, shows } = await mount(idle);
  await says(el, { button: "Download" });
  expect(main(el)!.querySelector("wt-icon")!.getAttribute("name")).toBe("download");
  main(el)!.click();
  await says(el, { button: "Preparing the file…", busy: true, line: LEAVE, end: "Cancel" });
  expect(api.startBackupDownload).toHaveBeenCalledOnce();
  shows(ready());
  await says(el, {
    button: SAVE,
    line: "The file is ready to save until 14:26.",
    end: "Delete the file",
  });
  expect(main(el)!.variant).toBe("secondary");
  shows(idle);
  await says(el, { button: "Download" });
});

it("shows another administrator only the spinner while the file is made, then lets them save or delete it", async () => {
  const { el, startDownload, shows } = await mount(making(false));
  await says(el, { button: "Preparing the file…", busy: true });
  shows(ready(false));
  await says(el, {
    button: SAVE,
    line: "The file is ready to save until 14:26.",
    end: "Delete the file",
  });
  main(el)!.click();
  await vi.waitFor(() => expect(startDownload).toHaveBeenCalledOnce());
});

it.each([
  ["no_room", "The box does not have enough free space to prepare the backup file."],
  ["no_key", "The file was not prepared because this box holds no backup key."],
  [
    "older_key",
    "The file was not prepared because the box's backups still use the previous backup key.",
  ],
  ["settings_changed", "The file was not prepared because the backup settings changed."],
  ["box_restarted", "The box restarted before the backup file was ready."],
  ["unknown", "Request unsuccessful, please try again."],
] as const)(
  "tells only the person who pressed why the file was refused: %s",
  async (cause, error) => {
    const { el, shows } = await mount(refused(cause));
    await says(el, { error, button: "Download" });
    shows(refused(cause, false));
    await says(el, { button: "Download" });
  },
);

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

it("asks for a recent sign-in when Download is pressed with an old one, then prepares the file", async () => {
  let signedIn = false;
  let view: BackupDownloadDto = idle;
  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (init?.method !== "POST") return answer(200, view);
    if (!signedIn)
      return answer(400, { error: { code: "management_session.proof_required", params: {} } });
    return answer(202, (view = making()));
  });
  const prompt = vi.fn(async () => (signedIn = true));
  const sessionGeneration = () => 1;
  const freshSignIn = createFreshSignInGate({ sessionGeneration, prompt });
  const api = new DashboardApi("", fetchImpl as typeof fetch, undefined, undefined, false, {
    sessionGeneration,
    freshSignIn,
  });
  const { el } = await mountWidget<BackupDownloadButton>("dashboard-backup-download", { api });
  await says(el, { button: "Download" });
  main(el)!.click();
  await says(el, { button: "Preparing the file…", busy: true, line: LEAVE, end: "Cancel" });
  expect(prompt).toHaveBeenCalledOnce();
});

it("cancels the file being made", async () => {
  const { el, api } = await mount(making());
  await says(el, { button: "Preparing the file…", busy: true, line: LEAVE, end: "Cancel" });
  quiet(el)!.click();
  await says(el, { button: "Download" });
  expect(api.cancelBackupDownload).toHaveBeenCalledWith("f1");
});

it("shows the ready file, and no refusal, when Cancel comes too late", async () => {
  const { el, holds } = await mount(making(), {
    cancelBackupDownload: vi.fn().mockRejectedValue(GONE),
  });
  await vi.waitFor(() => expect(quiet(el)).not.toBeNull());
  holds(ready());
  quiet(el)!.click();
  await says(el, {
    button: SAVE,
    line: "The file is ready to save until 14:26.",
    end: "Delete the file",
  });
});

it("asks the box again before the browser starts saving the file", async () => {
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

it("says so when the file to save is gone, and offers Download again", async () => {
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
  await says(el, { button: "Preparing the file…", busy: true, line: LEAVE, end: "Cancel" });
  holds(ready());
  vi.advanceTimersByTime(10_000);
  await vi.waitFor(() => expect(main(el)!.textContent).toContain(SAVE));
});

it.each([
  ["es-ES", "Preparando el archivo…", "El archivo se puede guardar hasta las 14:26."],
  ["ca-ES", "Preparant el fitxer…", "Pots desar el fitxer fins a les 14:26."],
  ["ca-ES-valencia", "Preparant el fitxer…", "Pots guardar el fitxer fins a les 14:26."],
  ["gl-ES", "Preparando o ficheiro…", "Podes gardar o ficheiro ata as 14:26."],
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

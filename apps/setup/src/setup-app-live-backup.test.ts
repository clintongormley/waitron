import { encodeMasterKeyCode } from "@waitron/shared";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import type { WtUnsavedChanges } from "@waitron/ui";
import type { SetupRestoreBucketScreen } from "./screens/restore-bucket-screen.js";
import type { SetupRestoreScreen } from "./screens/restore-screen.js";
import type { SetupRestoreCheck } from "./screens/restore-check.js";
import "./setup-app.js";
import type { SetupApp } from "./setup-app.js";
import { setLocale } from "./i18n/t.js";
import {
  DRIVE_BACKUP,
  RESTORABLE_PREVIEW,
  REVIEWED_BUCKET,
  cleanupWidgets,
  confirmRestore,
  driveChoice,
  enterLocation,
  fakeDriveList,
  fakeFileRestoreApi,
  mountWidget,
  typeMasterKey,
} from "./widgets/test-helpers.js";

afterEach(() => {
  vi.restoreAllMocks();
  cleanupWidgets();
  setLocale("en-GB");
});

const { bucket: BUCKET, masterKey: KEY } = REVIEWED_BUCKET;
const SECRET = BUCKET.secretAccessKey;
const WRITTEN = "2026-12-12T20:14:00.000Z";
const NEWER = "The live backup has been updated since this backup file was generated.";
const LIVE_REFUSAL = { code: "restore.stream_source_live", params: { lastChangeAt: WRITTEN } };
const FIELDS = Object.keys(BUCKET) as (keyof typeof BUCKET)[];

const shown = (app: SetupApp) => (app as unknown as { screen: string }).screen;
const fileScreen = (app: SetupApp) =>
  app.shadowRoot!.querySelector<SetupRestoreScreen>("setup-restore-screen");
const locationScreen = (app: SetupApp) =>
  app.shadowRoot!.querySelector<SetupRestoreBucketScreen>("setup-restore-bucket-screen");
const checkOn = (screen: HTMLElement | null) =>
  screen
    ?.shadowRoot!.querySelector("setup-recovery-copy")
    ?.shadowRoot!.querySelector<SetupRestoreCheck>("setup-restore-check") ?? null;
const inside = <T extends HTMLElement>(page: HTMLElement | null, name: string) =>
  page?.shadowRoot!.querySelector<T>(`[data-test=${name}]`) ?? null;
const ticks = (check: SetupRestoreCheck) =>
  ["newer", "alone"].map(
    (id) => check.shadowRoot!.querySelector<HTMLInputElement>(`#restore-before-${id}`)!.checked,
  );
const warning = (app: SetupApp) =>
  app.shadowRoot!.querySelector<WtUnsavedChanges>("wt-unsaved-changes")!;
/** The master key the page's field shows. */
const keyShown = (page: HTMLElement | null) =>
  inside(page, "master-key")!
    .shadowRoot!.querySelector("wt-input")!
    .shadowRoot!.querySelector("input")!.value;
async function redLine(page: LitElement): Promise<string> {
  const actions = page.shadowRoot!.querySelector<LitElement>("wt-form-actions")!;
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}
/** Whether closing the browser tab would first ask about unsaved changes. */
function closingAsks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
async function drawn(
  read: () => SetupRestoreCheck | null,
  refused = false,
): Promise<SetupRestoreCheck> {
  await expect.poll(read).not.toBeNull();
  const check = read()!;
  await check.updateComplete;
  if (refused) expect(inside(check, "old-box-reason")!.textContent).toBeTruthy();
  inside(check, "main")?.click();
  await check.updateComplete;
  return check;
}
async function backToSource(check: SetupRestoreCheck) {
  await userEvent.click(inside(check, "back")!);
  expect(inside(check, "main")).not.toBeNull();
  await userEvent.click(inside(check, "back")!);
}
const fileCheck = (app: SetupApp) => drawn(() => checkOn(fileScreen(app)));
const locationCheck = (app: SetupApp, refused = false) =>
  drawn(() => checkOn(locationScreen(app)), refused);
/** The location's own page, once its Review was refused. */
async function refusedLocation(app: SetupApp): Promise<SetupRestoreBucketScreen> {
  await expect
    .poll(() => {
      const review = inside<HTMLElement & { loading: boolean }>(locationScreen(app), "review");
      return review !== null && !review.loading;
    })
    .toBe(true);
  return locationScreen(app)!;
}

/** The shell on "Restore this backup?" for a file whose live backup is newer. */
async function mountApp() {
  const box = fakeFileRestoreApi();
  box.previewRestore.mockImplementation(async () => ({
    ...structuredClone(RESTORABLE_PREVIEW),
    liveLocation: { writtenAt: WRITTEN, bucket: { ...BUCKET } },
  }));
  box.previewBucketRestore.mockImplementation(async () => ({
    ...structuredClone(RESTORABLE_PREVIEW),
    sourceId: "live-copy",
    locationWrittenAt: WRITTEN,
  }));
  const api = Object.assign(box.api, {
    listRestoreDrives: fakeDriveList(DRIVE_BACKUP),
    firstSetupStatus: vi.fn().mockResolvedValue({ claimed: false }),
    firstSetupOfferings: vi.fn().mockResolvedValue({ modules: [] }),
    getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: false }),
    getStatus: vi.fn().mockResolvedValue({ environment: "preproduction", needs: ["venue"] }),
    restore: vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true }),
    restoreFromBucket: vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true }),
  });
  const { el: app } = await mountWidget<SetupApp>("setup-app", { api });
  await expect.poll(() => shown(app)).toBe("mode");
  return { app, api };
}
async function mountNewer() {
  const { app, api } = await mountApp();
  Object.assign(app, { screen: "restore" });
  await app.updateComplete;
  const form = fileScreen(app)!;
  await expect
    .poll(() => (form as unknown as { file?: object }).file)
    .toEqual(driveChoice(DRIVE_BACKUP));
  await typeMasterKey(form, KEY);
  await form.updateComplete;
  await userEvent.click(inside(form, "review")!);
  const check = await fileCheck(app);
  return { app, api, check };
}
async function useLive() {
  const mounted = await mountNewer();
  await userEvent.click(inside(mounted.check, "use-live")!);
  return mounted;
}
async function expectFileCheck(app: SetupApp): Promise<SetupRestoreCheck> {
  const check = await fileCheck(app);
  expect(shown(app)).toBe("restore");
  expect(ticks(check)).toEqual([false, false]);
  expect(await redLine(check)).toBe(NEWER);
  expect(inside(check, "use-live")).not.toBeNull();
  expect(warning(app).open).toBe(false);
  return check;
}
/** Whether the storage secret is in any property of the shell or of a restore screen it draws. */
function secretHeld(app: SetupApp): boolean {
  return [app, fileScreen(app), locationScreen(app)]
    .filter((element) => element !== null)
    .some((element) =>
      [...(element.constructor as typeof LitElement).elementProperties.keys()]
        .filter((name) => name !== "api")
        .some((name) =>
          (
            JSON.stringify((element as unknown as Record<PropertyKey, unknown>)[name]) ?? ""
          ).includes(SECRET),
        ),
    );
}

it("the button opens the live backup's check page, reviewed at once with the file's settings and master key", async () => {
  const { app, api, check: file } = await mountNewer();
  await userEvent.click(file.shadowRoot!.querySelector<HTMLElement>("#restore-before-newer")!);
  await userEvent.click(inside(file, "use-live")!);
  expect(warning(app).open).toBe(false);
  const check = await locationCheck(app);
  expect(shown(app)).toBe("restore-bucket");
  expect(api.previewBucketRestore.mock.calls).toEqual([
    [{ bucket: BUCKET, masterKey: KEY }, false],
  ]);
  expect(check.shadowRoot!.querySelector("h1")!.textContent).toBe("Restore this backup?");
  expect(check.source).toBe("location");
  expect(ticks(check)).toEqual([false, false]);
  expect(await redLine(check)).toBe("");
  expect(inside(check, "use-live")).toBeNull();
  await expect
    .poll(() => check.shadowRoot!.activeElement)
    .toBe(check.shadowRoot!.querySelector("h1"));
  expect(closingAsks()).toBe(true);
});

it("while the box reads the live backup the page is filled in and Review shows it is working", async () => {
  const { app, api, check } = await mountNewer();
  let answer!: (preview: unknown) => void;
  api.previewBucketRestore.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await userEvent.click(inside(check, "use-live")!);
  await expect
    .poll(() => inside<HTMLElement & { loading: boolean }>(locationScreen(app), "review")?.loading)
    .toBe(true);
  const page = locationScreen(app)!;
  expect(page.request?.bucket).toEqual(BUCKET);
  expect(page.shadowRoot!.querySelector("setup-drive-backups")).not.toBeNull();
  expect(page.fromFile).toMatchObject({ bucket: BUCKET, masterKey: KEY });
  answer(structuredClone(RESTORABLE_PREVIEW));
  await locationCheck(app);
});

it("Restore backup still restores the file", async () => {
  const { app, api, check } = await mountNewer();
  await confirmRestore(check);
  await expect.poll(() => shown(app)).toBe("done");
  expect(api.restore.mock.calls[0]!.slice(0, 4)).toEqual([
    driveChoice(DRIVE_BACKUP),
    KEY,
    RESTORABLE_PREVIEW.sourceId,
    false,
  ]);
  expect(api.restoreFromBucket).not.toHaveBeenCalled();
  expect(api.previewBucketRestore).not.toHaveBeenCalled();
  expect(secretHeld(app)).toBe(false);
});

it("restores the live backup, and then holds its storage keys no longer", async () => {
  const { app, api } = await useLive();
  const check = await locationCheck(app);
  expect(secretHeld(app)).toBe(true);
  await confirmRestore(check);
  await expect.poll(() => shown(app)).toBe("done");
  expect(api.restoreFromBucket).toHaveBeenCalledOnce();
  expect(api.restoreFromBucket.mock.calls[0]![0]).toMatchObject({
    bucket: BUCKET,
    masterKey: KEY,
    selectedSourceId: "live-copy",
    oldBoxGone: false,
  });
  expect(api.restore).not.toHaveBeenCalled();
  expect(secretHeld(app)).toBe(false);
});

it("Back returns to the file's check page with its warning and nothing ticked, though ticks were given", async () => {
  const { app, api } = await useLive();
  const check = await locationCheck(app);
  await userEvent.click(check.shadowRoot!.querySelector<HTMLElement>("#restore-before-newer")!);
  await backToSource(check);
  const file = await expectFileCheck(app);
  expect(api.previewRestore.mock.calls).toEqual([
    [driveChoice(DRIVE_BACKUP), KEY],
    [driveChoice(DRIVE_BACKUP), KEY],
  ]);
  expect(api.previewBucketRestore).toHaveBeenCalledOnce();
  await userEvent.click(inside(file, "use-live")!);
  await locationCheck(app);
  expect(api.previewBucketRestore).toHaveBeenCalledTimes(2);
});

const CANNOT = { ...RESTORABLE_PREVIEW, nodeRecoveryKeyName: null };
const LIVE = { writtenAt: WRITTEN, bucket: { ...BUCKET } };

/** Presses Choose another backup, then opens both restore pages from Join or recover. */
async function expectStartsAgain(app: SetupApp, cannot: SetupRestoreCheck): Promise<void> {
  expect(inside(cannot, "cannot-reason")).not.toBeNull();
  await userEvent.click(inside(cannot, "another")!);
  await expect.poll(() => shown(app)).toBe("role");
  await app.updateComplete;
  expect(warning(app).open).toBe(false);
  expect(closingAsks()).toBe(false);
  expect(secretHeld(app)).toBe(false);
  const choose = (name: string) =>
    userEvent.click(inside(app.shadowRoot!.querySelector("setup-role-screen"), name)!);
  await choose("choose-restore");
  await expect.poll(() => inside(fileScreen(app), "review")).not.toBeNull();
  await fileScreen(app)!.updateComplete;
  expect(keyShown(fileScreen(app))).toBe("");
  await userEvent.click(inside(fileScreen(app), "back")!);
  await expect.poll(() => shown(app)).toBe("role");
  await app.updateComplete;
  await choose("choose-restore-bucket");
  await expect.poll(() => inside(locationScreen(app), "find")).not.toBeNull();
  const page = locationScreen(app)!;
  await page.updateComplete;
  for (const field of FIELDS)
    expect(inside(page, field)!.shadowRoot!.querySelector("input")!.value, field).toBe("");
  expect(inside(page, "master-key")).toBeNull();
  expect(page.fromFile).toBeUndefined();
}

it("Choose another backup, when the live backup cannot be restored, starts again at Join or recover", async () => {
  const { app, api, check } = await mountNewer();
  api.previewBucketRestore.mockImplementation(async () => structuredClone(CANNOT));
  await userEvent.click(inside(check, "use-live")!);
  await expectStartsAgain(app, await locationCheck(app));
});

it("Choose another backup, when a file cannot be restored, starts again at Join or recover", async () => {
  const { app, api, check } = await mountNewer();
  api.previewRestore.mockImplementation(async () => ({
    ...structuredClone(CANNOT),
    liveLocation: LIVE,
  }));
  await backToSource(check);
  await expect.poll(() => inside(fileScreen(app), "review")).not.toBeNull();
  await userEvent.click(inside(fileScreen(app), "review")!);
  await expectStartsAgain(app, await fileCheck(app));
});

it("Choose another backup, when a typed location's copy cannot be restored, starts again at Join or recover", async () => {
  const { app, api } = await mountNewer();
  api.previewBucketRestore.mockImplementation(async () => structuredClone(CANNOT));
  await openTypedLocation(app);
  await expectStartsAgain(app, await locationCheck(app));
});

it("Back to a file whose live backup the box no longer finds shows the page without the warning", async () => {
  const { app, api } = await useLive();
  const check = await locationCheck(app);
  api.previewRestore.mockResolvedValueOnce(structuredClone(RESTORABLE_PREVIEW));
  await backToSource(check);
  const file = await fileCheck(app);
  expect(await redLine(file)).toBe("");
  expect(inside(file, "use-live")).toBeNull();
});

it("Back to a file the box can no longer read shows the file's own page, filled in, with the refusal", async () => {
  const { app, api } = await useLive();
  const check = await locationCheck(app);
  api.previewRestore.mockRejectedValueOnce({ code: "restore.connection_interrupted" });
  await backToSource(check);
  await expect.poll(async () => fileScreen(app) && (await redLine(fileScreen(app)!))).toBeTruthy();
  expect(checkOn(fileScreen(app))).toBeNull();
  expect(keyShown(fileScreen(app))).toBe(KEY);
});

it("Cancel on the live backup's wait returns to its check page, and Back from there to the file", async () => {
  const { app, api, check: file } = await mountNewer();
  const answers = fakeFileRestoreApi({ answers: [60_000] });
  api.prepareRecovery.mockImplementation(answers.prepareRecovery);
  await userEvent.click(inside(file, "use-live")!);
  const check = await locationCheck(app);
  await confirmRestore(check);
  await expect.poll(() => inside(check, "cancel")).not.toBeNull();
  await userEvent.click(inside(check, "cancel")!);
  await expect.poll(() => inside(check, "restore")).not.toBeNull();
  expect(ticks(check)).toEqual([true, true]);
  await backToSource(check);
  await expectFileCheck(app);
});

it("a refused Review lands on the live backup's own page, filled in, and Back returns to the file", async () => {
  const { app, api, check } = await mountNewer();
  api.previewBucketRestore.mockRejectedValueOnce({ code: "backup.stream_request_failed" });
  await userEvent.click(inside(check, "use-live")!);
  const page = await refusedLocation(app);
  expect(page.request?.bucket).toEqual(BUCKET);
  expect(page.shadowRoot!.querySelector("setup-drive-backups")).not.toBeNull();
  expect(keyShown(page)).toBe(KEY);
  expect(await redLine(page)).not.toBe("");
  expect(checkOn(page)).toBeNull();
  expect(closingAsks()).toBe(false);
  await userEvent.click(inside(page, "back")!);
  await expectFileCheck(app);
});

it("a Review refused because the old box wrote asks its question there, and the answer opens the check page", async () => {
  const { app, api, check } = await mountNewer();
  api.previewBucketRestore.mockRejectedValueOnce(LIVE_REFUSAL);
  await userEvent.click(inside(check, "use-live")!);
  await expect.poll(() => inside(locationScreen(app), "main")).not.toBeNull();
  const page = locationScreen(app)!;
  expect(page.request?.bucket).toEqual(BUCKET);
  await userEvent.click(inside(page, "main")!);
  const live = await locationCheck(app);
  expect(api.previewBucketRestore.mock.calls.map(([, skip]) => skip)).toEqual([false, false]);
  expect(ticks(live)).toEqual([false, false]);
  await userEvent.click(inside(live, "back")!);
  await expectFileCheck(app);
});

it("Back asks only about a master key the person changed", async () => {
  const { app, api, check } = await mountNewer();
  api.previewBucketRestore.mockRejectedValueOnce({ code: "backup.stream_request_failed" });
  await userEvent.click(inside(check, "use-live")!);
  const page = await refusedLocation(app);
  await typeMasterKey(page, encodeMasterKeyCode(new Uint8Array(16).fill(7)));
  await page.updateComplete;
  expect(closingAsks()).toBe(true);
  await userEvent.click(inside(page, "back")!);
  await expect.poll(() => warning(app).open).toBe(true);
  const [, discard] = warning(app).shadowRoot!.querySelectorAll<HTMLElement>("wt-button");
  await userEvent.click(discard!);
  await expect.poll(() => shown(app)).toBe("restore");
  await expectFileCheck(app);
});

it("Back on the check page of a changed master key keeps it on their page", async () => {
  const { app, api, check } = await mountNewer();
  api.previewBucketRestore.mockRejectedValueOnce({ code: "backup.stream_request_failed" });
  await userEvent.click(inside(check, "use-live")!);
  const page = await refusedLocation(app);
  const edited = encodeMasterKeyCode(new Uint8Array(16).fill(7));
  await typeMasterKey(page, edited);
  await userEvent.click(inside(page, "review")!);
  const changed = await locationCheck(app);
  const left = vi.fn();
  app.shadowRoot!.addEventListener("setup-goto", left, { capture: true });
  await backToSource(changed);
  await expect.poll(() => inside(page, "review")).not.toBeNull();
  await expect.poll(() => keyShown(page)).toBe(edited);
  expect(left).not.toHaveBeenCalled();
  expect(shown(app)).toBe("restore-bucket");
  await userEvent.click(inside(page, "back")!);
  await expect.poll(() => warning(app).open).toBe(true);
});

it("a refused send returns to the live backup's check page with its ticks, and Back from there to the file", async () => {
  const { app, api } = await useLive();
  const check = await locationCheck(app);
  const before = locationScreen(app);
  api.restoreFromBucket.mockRejectedValueOnce(LIVE_REFUSAL);
  await confirmRestore(check);
  await expect
    .poll(() => locationScreen(app) !== before && checkOn(locationScreen(app)) !== null)
    .toBe(true);
  const returned = await locationCheck(app, true);
  expect(ticks(returned)).toEqual([true, true]);
  expect(closingAsks()).toBe(true);
  await backToSource(returned);
  const file = await expectFileCheck(app);
  await userEvent.click(inside(file, "use-live")!);
  expect(ticks(await locationCheck(app))).toEqual([false, false]);
  expect(api.previewBucketRestore.mock.calls.map(([, skip]) => skip)).toEqual([
    false,
    false,
    false,
  ]);
});

it("leaving the route drops the storage keys, and nothing puts them in the address or the browser's storage", async () => {
  const { app, check } = await mountNewer();
  const pushed = vi.spyOn(history, "pushState");
  const replaced = vi.spyOn(history, "replaceState");
  const logged = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
    vi.spyOn(console, level),
  );
  await userEvent.click(inside(check, "use-live")!);
  await backToSource(await locationCheck(app));
  const file = await expectFileCheck(app);
  expect(locationScreen(app)).toBeNull();
  // From the file's check page, Back is its own page and then "Join or recover".
  await backToSource(file);
  await expect.poll(() => inside(fileScreen(app), "back")).not.toBeNull();
  await userEvent.click(inside(fileScreen(app), "back")!);
  await expect.poll(() => warning(app).open).toBe(true);
  const [, discard] = warning(app).shadowRoot!.querySelectorAll<HTMLElement>("wt-button");
  await userEvent.click(discard!);
  await expect.poll(() => shown(app)).toBe("role");
  expect(secretHeld(app)).toBe(false);
  expect(location.href).not.toContain(SECRET);
  const kept = JSON.stringify([
    { ...localStorage },
    { ...sessionStorage },
    pushed.mock.calls,
    replaced.mock.calls,
    logged.map((spy) => spy.mock.calls.map((call) => call.map(String))),
  ]);
  expect(kept).not.toContain(SECRET);
});

it("the backup location opened by itself afterwards is empty, and its Back leads to Join or recover", async () => {
  const { app } = await useLive();
  await backToSource(await locationCheck(app));
  await expectFileCheck(app);
  Object.assign(app, { screen: "restore-bucket" });
  await app.updateComplete;
  const page = locationScreen(app)!;
  await page.updateComplete;
  expect(page.fromFile).toBeUndefined();
  for (const field of FIELDS) expect(inside<HTMLInputElement>(page, field)!.value).toBe("");
  await userEvent.click(inside(page, "back")!);
  await expect.poll(() => shown(app)).toBe("role");
});

it("another setup holding the box ends the route and drops the storage keys", async () => {
  const { app, api } = await useLive();
  const check = await locationCheck(app);
  api.restoreFromBucket.mockRejectedValueOnce({ code: "setup.attempt_conflict" });
  await confirmRestore(check);
  await expect.poll(() => api.restoreFromBucket.mock.calls.length).toBe(1);
  await expect.poll(() => secretHeld(app)).toBe(false);
  expect(shown(app)).toBe("provisioning");
});

/** Opens the location's page by itself, types every detail and reviews it. */
async function openTypedLocation(app: SetupApp): Promise<SetupRestoreBucketScreen> {
  Object.assign(app, { screen: "restore-bucket" });
  await app.updateComplete;
  const page = locationScreen(app)!;
  await page.updateComplete;
  for (const field of FIELDS)
    await userEvent.fill(inside(page, field)!.shadowRoot!.querySelector("input")!, BUCKET[field]);
  const selected = {
    kind: "live" as const,
    prefix: BUCKET.prefix,
    nodeId: "box",
    takenAt: WRITTEN,
  };
  page.api.findStorageBackups = vi.fn(async () => ({
    backups: [selected],
    selected,
    incomplete: false,
  }));
  await userEvent.click(inside(page, "find")!);
  await expect.poll(() => inside(page, "master-key")).not.toBeNull();
  await typeMasterKey(page, KEY);
  await userEvent.click(inside(page, "review")!);
  return page;
}

it("Back on the check page of a location the person entered returns to that location's page", async () => {
  const { app } = await mountNewer();
  const page = await openTypedLocation(app);
  await backToSource(await locationCheck(app));
  await expect.poll(() => inside(page, "review")).not.toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(shown(app)).toBe("restore-bucket");
  expect(warning(app).open).toBe(false);
});

it.each(["file", "live", "live recheck", "expired"] as const)(
  "keeps the storage list after a refused %s restore",
  async (kind) => {
    const { app, api } = await mountApp();
    Object.assign(app, { screen: "restore-bucket" });
    await app.updateComplete;
    const form = locationScreen(app)!;
    await form.updateComplete;
    const live = {
      kind: "live" as const,
      prefix: "restaurant/child",
      nodeId: "box",
      takenAt: WRITTEN,
    };
    const file = { ...live, kind: "file" as const, key: "scheduled", size: 500 };
    const selected = kind === "file" || kind === "expired" ? file : live;
    api.findStorageBackups = vi.fn(async () => ({
      backups: [live, file],
      selected,
      incomplete: false,
    }));
    api.downloadStorageBackup = vi.fn(async () => ({ downloaded: "chosen" }));
    enterLocation(form);
    await userEvent.click(inside(form, "find")!);
    await expect.poll(() => inside(form, "master-key")).not.toBeNull();
    await typeMasterKey(form, KEY);
    await userEvent.click(inside(form, "review")!);
    const check = await locationCheck(app);
    if (kind === "expired") {
      api.restore.mockRejectedValueOnce({ code: "restore.copy_changed" });
      await confirmRestore(check);
      const page = await refusedLocation(app);
      await userEvent.click(inside(page, "review")!);
      await locationCheck(app);
      expect(api.downloadStorageBackup).toHaveBeenCalledTimes(2);
      expect(api.findStorageBackups).toHaveBeenCalledOnce();
      return;
    }
    (kind === "file" ? api.restore : api.restoreFromBucket).mockRejectedValueOnce(LIVE_REFUSAL);
    await confirmRestore(check);
    await expect.poll(() => locationScreen(app) !== form).toBe(true);
    await expect.poll(() => shown(app)).toBe("restore-bucket");
    let returned = await locationCheck(app, true);
    const previous = locationScreen(app);
    const newer = {
      ...LIVE_REFUSAL,
      params: { lastChangeAt: "2026-12-12T20:14:00.001Z" },
    };
    (kind === "file" ? api.restore : api.restoreFromBucket).mockRejectedValueOnce(newer);
    if (kind === "live recheck") {
      api.previewBucketRestore.mockRejectedValueOnce(newer).mockRejectedValueOnce(newer);
    }
    await userEvent.click(inside(returned, "restore")!);
    await expect.poll(() => locationScreen(app) !== previous).toBe(true);
    const question = () =>
      kind === "live recheck" ? locationScreen(app) : checkOn(locationScreen(app));
    await expect.poll(() => inside(question(), "main")).not.toBeNull();
    expect(await redLine(question()!)).toBe(
      "The other box may still be running, because the time of its last activity has changed since this page last checked. Ensure that the other box is switched off before you restore this box as the main box.",
    );
    await userEvent.click(inside(question(), "main")!);
    await expect.poll(() => checkOn(locationScreen(app))).not.toBeNull();
    returned = checkOn(locationScreen(app))!;
    expect(await redLine(returned)).toBe(
      kind === "file" ? "The live backup is newer than the backup you chose." : "",
    );
    expect(ticks(returned)).toEqual([true, true]);
    if (kind === "file") {
      expect(api.discardStagedRecovery).not.toHaveBeenCalled();
      const before = locationScreen(app);
      api.restore.mockRejectedValueOnce({
        code: "setup.request_invalid",
        params: { field: "recoveryOperation" },
      });
      await userEvent.click(inside(returned, "restore")!);
      await expect.poll(() => locationScreen(app) !== before).toBe(true);
      returned = await locationCheck(app);
      expect(ticks(returned)).toEqual([true, true]);
      await userEvent.click(inside(returned, "back")!);
    } else if (kind === "live recheck") {
      expect(api.previewBucketRestore.mock.calls.slice(-3).map(([, gone]) => gone)).toEqual([
        false,
        false,
        true,
      ]);
      await userEvent.click(inside(returned, "back")!);
    } else await backToSource(returned);
    const page = locationScreen(app)!;
    const rows = page.shadowRoot!.querySelector("setup-drive-backups")!.shadowRoot!;
    expect([...rows.querySelectorAll("input")].map((r) => r.checked)).toEqual([
      selected === live,
      kind === "file",
    ]);
    expect(keyShown(page)).toBe(KEY);
    if (kind === "file") {
      const corrected = encodeMasterKeyCode(new Uint8Array(16).fill(7));
      await typeMasterKey(page, corrected);
      await userEvent.click(inside(page, "review")!);
      await locationCheck(app);
      expect(api.previewRestore).toHaveBeenLastCalledWith({ downloaded: "chosen" }, corrected);
      expect(api.downloadStorageBackup).toHaveBeenCalledOnce();
      expect(api.discardStagedRecovery).not.toHaveBeenCalled();
      await backToSource(await locationCheck(app));
      await expect.poll(() => inside(page, "review")).not.toBeNull();
    }
    await userEvent.click(inside(page, "back")!);
    if (kind === "file") {
      const staged = await api.stageRecovery.mock.results.at(-1)!.value;
      await expect.poll(() => api.discardStagedRecovery.mock.calls).toEqual([[staged.stagedId]]);
    }
    expect(inside<HTMLInputElement>(page, "prefix")!.value).toBe(BUCKET.prefix);
  },
);

it("shows refused saved storage details without marking a hidden field", async () => {
  const { app, api } = await useLive();
  api.restoreFromBucket.mockRejectedValueOnce({
    code: "setup.request_invalid",
    params: { field: "region" },
  });
  const before = locationScreen(app);
  await confirmRestore(await locationCheck(app));
  await expect.poll(() => locationScreen(app) !== before).toBe(true);
  const page = await refusedLocation(app);
  expect(inside(page, "region")).toBeNull();
  expect(await redLine(page)).toBe(
    "This box didn't accept these backup location details. Check every field, then try again.",
  );
});

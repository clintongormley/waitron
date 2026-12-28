import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LitElement } from "lit";
import type { LeaveController, WtButton, WtMasterKeyInput } from "@waitron/ui";
import { encodeMasterKeyCode } from "@waitron/shared";
import { sameBackupFile } from "./api/client.js";
import type { SetupRestoreScreen } from "./screens/restore-screen.js";
import type { SetupCloudRestoreScreen } from "./screens/cloud-restore-screen.js";
import type { SetupRestoreBucketScreen } from "./screens/restore-bucket-screen.js";
import type { SetupRestoreCheck } from "./screens/restore-check.js";
import { SetupApp } from "./setup-app.js";
import { FIRST_SETUP_SESSION_KEY } from "./first-setup-session.js";
import { localTime, setLocale, t as say } from "./i18n/t.js";
import { masterKeyFieldWords } from "./i18n/master-key-words.js";
import { catalogues } from "./i18n/strings.js";
import { shellEn } from "./i18n/strings/shell.js";
import { initial } from "../test/first-setup-browser.js";
import {
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  RESTORABLE_PREVIEW,
  REVIEWED_BUCKET,
  REVIEWED_CREDENTIALS,
  chooseDriveFile,
  cleanupWidgets,
  confirmCheckPage,
  coveredFrom,
  driveChoice,
  enterBucket,
  fakeDriveList,
  fakeFileRestoreApi,
  mountWidget,
  phoneScreen,
  plain,
  typeMasterKey,
} from "./widgets/test-helpers.js";

beforeEach(() => sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY));
afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
  await navigator.locks.request(`waitron:first-setup:attempt:${initial.attemptId}`, () => {});
});

const FILE_KEY = REVIEWED_CREDENTIALS.nodeRecoverySecret;

/** The shell on the backup file's restore page, its requests answered by `fakeFileRestoreApi`. */
async function mountFileRestore(files = [OLDER_DRIVE_BACKUP]) {
  const box = fakeFileRestoreApi();
  const api = Object.assign(box.api, {
    listRestoreDrives: fakeDriveList(...files),
    firstSetupStatus: vi.fn().mockResolvedValue({ claimed: false }),
    firstSetupOfferings: vi.fn().mockResolvedValue({ modules: [] }),
    getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: false }),
    getStatus: vi.fn().mockResolvedValue({ environment: "preproduction", needs: ["venue"] }),
    restore: vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true }),
  });
  const { el } = await mountWidget<SetupApp>("setup-app", { api });
  await vi.waitFor(() => expect((el as unknown as { screen: string }).screen).toBe("mode"));
  Object.assign(el, { screen: "restore" });
  await el.updateComplete;
  const form = restoreScreen(el)!;
  await form.updateComplete;
  chooseDriveFile(form, driveChoice(files[0]!));
  await typeMasterKey(form, FILE_KEY);
  await form.updateComplete;
  return { app: el, form, api };
}
const restoreScreen = (app: SetupApp) =>
  app.shadowRoot!.querySelector<SetupRestoreScreen>("setup-restore-screen");
const checkPage = (app: SetupApp) =>
  restoreScreen(app)
    ?.shadowRoot!.querySelector("setup-recovery-copy")
    ?.shadowRoot!.querySelector<SetupRestoreCheck>("setup-restore-check") ?? null;
const checkTicks = (check: SetupRestoreCheck) =>
  ["newer", "off", "alone"].map(
    (id) => check.shadowRoot!.querySelector<HTMLInputElement>(`#restore-before-${id}`)!.checked,
  );
const checkBottom = (check: SetupRestoreCheck) => pageBottom(check);
async function pageBottom(page: LitElement): Promise<string> {
  const actions = page.shadowRoot!.querySelector<LitElement>("wt-form-actions")!;
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}
/** The restore event of the `n`th `api.restore` call. */
const sentEvent = (api: { restore: ReturnType<typeof vi.fn> }, n: number) =>
  (api.restore.mock.calls[n]![4] as { recoveryOperation: { binding: { eventId: string } } })
    .recoveryOperation.binding.eventId;

it("a send refused because the old box wrote meanwhile returns to the check page with the question", async () => {
  const { app, form, api } = await mountFileRestore();
  const refusal = {
    code: "restore.stream_source_live",
    params: { lastChangeAt: new Date(2026, 9, 18, 12, 41).toISOString() },
  };
  api.restore.mockRejectedValueOnce(refusal).mockRejectedValueOnce(refusal);
  await confirmCheckPage(form);
  const first = checkPage(app)!;
  await expect.poll(() => api.restore.mock.calls.length).toBe(1);
  await expect
    .poll(() => checkPage(app)?.shadowRoot!.querySelector("[data-test=old-box-heading]") ?? null)
    .not.toBeNull();
  const check = checkPage(app)!;
  expect(check).not.toBe(first);
  expect(first.isConnected).toBe(false);
  expect(restoreScreen(app)).not.toBe(form);
  expect(checkTicks(check)).toEqual([true, true, true]);
  const heading = check.shadowRoot!.querySelector("[data-test=old-box-heading]");
  await expect.poll(() => check.shadowRoot!.activeElement).toBe(heading);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(check.shadowRoot!.activeElement).toBe(heading);
  expect((app as unknown as { leave: LeaveController }).leave.coordinator.isDirty([check])).toBe(
    false,
  );
  check.shadowRoot!.querySelector<HTMLInputElement>("[data-test=old-box-gone]")!.click();
  await check.updateComplete;
  check.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
  await expect.poll(() => api.restore.mock.calls.length).toBe(3);
  expect(api.restore.mock.calls.map((call) => call[3])).toEqual([false, false, true]);
  expect(sentEvent(api, 2)).toBe(sentEvent(api, 1));
  expect(sentEvent(api, 1)).not.toBe(sentEvent(api, 0));
  await expect.poll(() => app.shadowRoot!.querySelector("[data-test=screen-restore]")).toBeNull();
});

it.each([
  ["that it names", "b1111111-0000-4000-8000-000000000002"],
  ["that it cannot name", null],
])(
  "a send refused because a replacement %s was not confirmed off returns to the check page with the question, unanswered at every review",
  async (_, successorNodeId) => {
    await phoneScreen(844);
    const { app, form, api } = await mountFileRestore();
    const refusal = { code: "restore.successor_unconfirmed", params: { successorNodeId } };
    api.restore.mockRejectedValueOnce(refusal).mockRejectedValueOnce(refusal);
    await confirmCheckPage(form);
    api.previewRestore.mockImplementation(async () =>
      structuredClone({ ...RESTORABLE_PREVIEW, successorNodeId }),
    );
    const tickOf = () =>
      checkPage(app)?.shadowRoot!.querySelector<HTMLInputElement>("[data-test=successor-gone]") ??
      null;
    const press = () =>
      checkPage(app)!.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
    await expect.poll(() => api.restore.mock.calls.length).toBe(1);
    await expect.poll(tickOf).not.toBeNull();
    const first = checkPage(app)!;
    expect(checkTicks(first)).toEqual([true, true, true]);
    expect(tickOf()!.checked).toBe(false);
    expect(first.shadowRoot!.querySelector("[data-test=old-box-heading]")).toBeNull();
    expect(await checkBottom(first)).toBe(
      "The replacement box is not confirmed as switched off for good.",
    );
    await expect
      .poll(() => first.shadowRoot!.activeElement)
      .toBe(first.shadowRoot!.querySelector("[data-test=successor-heading]"));
    await expect
      .poll(() => {
        const question = tickOf()!.closest(".old-box-question")!.getBoundingClientRect();
        return question.top >= 0 && question.bottom <= coveredFrom(first);
      })
      .toBe(true);
    expect(window.scrollY).toBeGreaterThan(0);
    expect(first.shadowRoot!.querySelector<WtButton>("[data-test=restore]")!.disabled).toBe(false);
    press();
    await first.updateComplete;
    expect(await checkBottom(first)).toBe("1 field is not valid.");
    expect(api.restore).toHaveBeenCalledOnce();

    tickOf()!.click();
    await first.updateComplete;
    press();
    await expect.poll(() => api.restore.mock.calls.length).toBe(2);
    await expect.poll(() => checkPage(app) !== null && checkPage(app) !== first).toBe(true);
    await expect.poll(tickOf).not.toBeNull();
    const second = checkPage(app)!;
    expect(checkTicks(second)).toEqual([true, true, true]);
    expect(tickOf()!.checked).toBe(false);

    tickOf()!.click();
    await second.updateComplete;
    press();
    await expect.poll(() => api.restore.mock.calls.length).toBe(3);
    const context = {
      selectedSourceId: RESTORABLE_PREVIEW.sourceId,
      oldBoxGone: true,
      soleRecovery: true,
    };
    expect(
      api.restore.mock.calls.map(
        (call) => (call[4] as { recoveryContext: unknown }).recoveryContext,
      ),
    ).toEqual([context, { ...context, successorGone: true }, { ...context, successorGone: true }]);
  },
);

it.each(["es-ES", "ca-ES", "ca-ES-valencia"])(
  "a send refused because a replacement was not confirmed off says so on the check page in its own words (%s)",
  async (locale) => {
    const { app, form, api } = await mountFileRestore();
    setLocale(locale);
    api.restore.mockRejectedValueOnce({
      code: "restore.successor_unconfirmed",
      params: { successorNodeId: null },
    });
    await confirmCheckPage(form);
    api.previewRestore.mockImplementation(async () =>
      structuredClone({ ...RESTORABLE_PREVIEW, successorNodeId: null }),
    );
    const question = () =>
      checkPage(app)?.shadowRoot!.querySelector<HTMLInputElement>("[data-test=successor-gone]") ??
      null;
    await expect.poll(question).not.toBeNull();
    expect(question()!.checked).toBe(false);
    const words = catalogues[locale]!["shell.restore.successor_unconfirmed"];
    expect(words).toBeTruthy();
    expect(words).not.toBe(shellEn["shell.restore.successor_unconfirmed"]);
    expect(await checkBottom(checkPage(app)!)).toBe(words);
  },
);

it("a send refused at the minute returns to the check page with its words", async () => {
  const { app, form, api } = await mountFileRestore();
  api.restore.mockRejectedValueOnce({
    // As the box refuses a recovery operation it cannot use (setup-operation-routes.ts:120-124).
    code: "setup.request_invalid",
    params: { field: "recoveryOperation" },
  });
  await confirmCheckPage(form);
  await expect.poll(() => api.restore.mock.calls.length).toBe(1);
  await expect.poll(() => checkPage(app)).not.toBeNull();
  const check = checkPage(app)!;
  await expect.poll(() => checkBottom(check)).toBe(say("restore.allocation_invalid"));
  expect(say("restore.allocation_invalid")).toBe("The box could not make the new invoice numbers.");
  expect(checkTicks(check)).toEqual([true, true, true]);
  expect(check.shadowRoot!.querySelector("[data-test=old-box-heading]")).toBeNull();
  expect(restoreScreen(app)!.shadowRoot!.querySelector("[data-test=review]")).toBeNull();
  check.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
  const review = () =>
    restoreScreen(app)!.shadowRoot!.querySelector<HTMLElement>("[data-test=review]");
  await expect.poll(review).not.toBeNull();
  review()!.click();
  await expect.poll(() => checkPage(app)).not.toBeNull();
  const again = checkPage(app)!;
  await again.updateComplete;
  expect(checkTicks(again)).toEqual([false, false, false]);
  expect(await checkBottom(again)).toBe("");
});

it("a send refused because whether the old box is writing could not be checked returns to the check page with the question", async () => {
  const { app, form, api } = await mountFileRestore();
  api.restore.mockRejectedValueOnce({
    code: "restore.stream_source_unchecked",
    params: { reason: "bucket" },
  });
  await confirmCheckPage(form);
  await expect.poll(() => api.restore.mock.calls.length).toBe(1);
  await expect
    .poll(() => checkPage(app)?.shadowRoot!.querySelector("[data-test=old-box-heading]") ?? null)
    .not.toBeNull();
  const check = checkPage(app)!;
  expect(checkTicks(check)).toEqual([true, true, true]);
  expect(check.shadowRoot!.querySelector("[data-test=old-box-reason]")!.textContent!.trim()).toBe(
    say("old_box.unchecked"),
  );
  const heading = check.shadowRoot!.querySelector("[data-test=old-box-heading]");
  await expect.poll(() => check.shadowRoot!.activeElement).toBe(heading);
  check.shadowRoot!.querySelector<HTMLInputElement>("[data-test=old-box-gone]")!.click();
  await check.updateComplete;
  check.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
  await expect.poll(() => api.restore.mock.calls.length).toBe(2);
  expect(api.restore.mock.calls.map((call) => call[3])).toEqual([false, false]);
  expect(sentEvent(api, 1)).not.toBe(sentEvent(api, 0));
});

it("a second send refused for another reason, the old-box question still shown, focuses the check page's heading", async () => {
  const { app, form, api } = await mountFileRestore();
  api.restore
    .mockRejectedValueOnce({ code: "restore.stream_source_unchecked", params: {} })
    .mockRejectedValueOnce({ code: "sif.allocation_invalid", params: {} });
  await confirmCheckPage(form);
  const question = (check: SetupRestoreCheck | null) =>
    check?.shadowRoot!.querySelector<HTMLElement>("[data-test=old-box-heading]") ?? null;
  await expect.poll(() => question(checkPage(app))).not.toBeNull();
  const first = checkPage(app)!;
  await expect.poll(() => first.shadowRoot!.activeElement).toBe(question(first));
  first.shadowRoot!.querySelector<HTMLInputElement>("[data-test=old-box-gone]")!.click();
  await first.updateComplete;
  first.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
  await expect.poll(() => api.restore.mock.calls.length).toBe(2);
  await expect.poll(() => checkPage(app) !== null && checkPage(app) !== first).toBe(true);
  const second = checkPage(app)!;
  await expect
    .poll(() => checkBottom(second))
    .toBe("The box could not make the new invoice numbers.");
  expect(question(second)).not.toBeNull();
  const heading = second.shadowRoot!.querySelector("h1");
  await expect.poll(() => second.shadowRoot!.activeElement).toBe(heading);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(second.shadowRoot!.activeElement).toBe(heading);
});

it("another backup reviewed after a send refused because the old box wrote shows no question and sends no old-box answer", async () => {
  const { app, form, api } = await mountFileRestore([DRIVE_BACKUP, OLDER_DRIVE_BACKUP]);
  api.previewRestore.mockImplementation(async (file) =>
    structuredClone(
      sameBackupFile(file, OLDER_DRIVE_BACKUP)
        ? { ...RESTORABLE_PREVIEW, sourceId: "older-copy" }
        : RESTORABLE_PREVIEW,
    ),
  );
  api.restore.mockRejectedValueOnce({
    code: "restore.stream_source_live",
    params: { lastChangeAt: new Date(2026, 9, 18, 12, 41).toISOString() },
  });
  await confirmCheckPage(form);
  await expect
    .poll(() => checkPage(app)?.shadowRoot!.querySelector("[data-test=old-box-heading]") ?? null)
    .not.toBeNull();
  checkPage(app)!.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
  await expect
    .poll(() => restoreScreen(app)?.shadowRoot!.querySelector("[data-test=review]") ?? null)
    .not.toBeNull();
  const returned = restoreScreen(app)!;
  chooseDriveFile(returned, driveChoice(OLDER_DRIVE_BACKUP));
  await returned.updateComplete;
  returned.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
  await expect.poll(() => checkPage(app)).not.toBeNull();
  const check = checkPage(app)!;
  await check.updateComplete;
  expect(check.preview?.sourceId).toBe("older-copy");
  expect(check.shadowRoot!.querySelector("[data-test=old-box-heading]")).toBeNull();
  for (const id of ["newer", "off", "alone"])
    check.shadowRoot!.querySelector<HTMLInputElement>(`#restore-before-${id}`)!.click();
  await check.updateComplete;
  check.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
  await expect.poll(() => api.restore.mock.calls.length).toBe(2);
  expect(api.restore.mock.calls[1]![2]).toBe("older-copy");
  expect(api.restore.mock.calls[1]![3]).toBe(false);
});

it("a send refused at the minute by the box's clock check returns to the check page with its words", async () => {
  const { app, form, api } = await mountFileRestore();
  // As the fiscal module refuses a minute chosen too long ago (hour-setup-clock.ts:147).
  api.restore.mockRejectedValueOnce({
    code: "sif.allocation_invalid",
    params: { reason: "clock_stale" },
  });
  await confirmCheckPage(form);
  await expect.poll(() => api.restore.mock.calls.length).toBe(1);
  await expect.poll(() => checkPage(app)).not.toBeNull();
  const check = checkPage(app)!;
  await expect
    .poll(() => checkBottom(check))
    .toBe("The box could not make the new invoice numbers.");
  expect(checkTicks(check)).toEqual([true, true, true]);
});

async function chooseMainForChangedCopy(check: SetupRestoreCheck) {
  const file = check.source === "file";
  expect(inPage(check, "restore")).toBeNull();
  expect(inPage(check, "spare")).not.toBeNull();
  expect(await checkBottom(check)).toBe(
    file ? say("shell.restore.copy_changed") : "The backup changed after you reviewed it.",
  );
  inPage(check, "main")!.click();
  await check.updateComplete;
  expect(checkTicks(check)).toEqual([false, false, false]);
}

it("a send refused because the file changed opens the swapped backup's check page with no ticks", async () => {
  const { app, form, api } = await mountFileRestore();
  api.restore.mockRejectedValueOnce({ code: "restore.copy_changed" });
  await confirmCheckPage(form);
  api.previewRestore.mockImplementation(async () =>
    structuredClone({
      ...RESTORABLE_PREVIEW,
      sourceId: "swapped-copy",
      venueName: "Bar Llevant",
      taxpayer: { legalName: "Bar Llevant S.L.", taxId: "B76543210" },
    }),
  );
  await expect.poll(() => api.restore.mock.calls.length).toBe(1);
  await expect.poll(() => checkPage(app)?.preview?.sourceId).toBe("swapped-copy");
  const check = checkPage(app)!;
  await check.updateComplete;
  await chooseMainForChangedCopy(check);
});

it.each([
  [
    "a replacement was not confirmed off",
    { code: "restore.successor_unconfirmed", params: { successorNodeId: null } },
  ],
  [
    "the old box still writes",
    { code: "restore.stream_source_live", params: { lastChangeAt: "2026-12-12T20:14:00.000Z" } },
  ],
  [
    "the backup has no administrator password",
    { code: "restore.administrator_password_missing", params: {} },
  ],
  ["the invoice numbers could not be made", { code: "sif.allocation_invalid", params: {} }],
])(
  "a send refused because %s opens a swapped backup's check page saying the file changed, with no ticks and the title focused",
  async (_, refusal) => {
    const { app, form, api } = await mountFileRestore();
    api.restore.mockRejectedValueOnce(refusal);
    await confirmCheckPage(form);
    api.previewRestore.mockImplementation(async () =>
      structuredClone({ ...RESTORABLE_PREVIEW, sourceId: "swapped-copy" }),
    );
    await expect.poll(() => api.restore.mock.calls.length).toBe(1);
    await expect.poll(() => checkPage(app)?.preview?.sourceId).toBe("swapped-copy");
    const check = checkPage(app)!;
    const root = check.shadowRoot!;
    await check.updateComplete;
    expect(root.querySelector("[data-test=successor-gone]")).toBeNull();
    await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
    await chooseMainForChangedCopy(check);
  },
);

it("a send refused for a reason the page does not know says only that the request failed", async () => {
  const { app, form, api } = await mountFileRestore();
  api.restore.mockRejectedValueOnce({ code: "restore.unclassified" });
  await confirmCheckPage(form);
  await expect.poll(() => api.restore.mock.calls.length).toBe(1);
  await expect.poll(() => checkPage(app)).not.toBeNull();
  const check = checkPage(app)!;
  await expect.poll(() => checkBottom(check)).toBe("Request unsuccessful, please try again.");
});

const NAMED_KEY = "2026-11-02 · QZJV";
const otherKeyField = (app: SetupApp) =>
  checkPage(app)?.shadowRoot!.querySelector<LitElement & { value: string; error: string }>(
    "[data-test=other-key]",
  ) ?? null;

it.each([
  [
    "names another master key",
    { code: "promotion.break_glass_invalid", params: { keyName: NAMED_KEY } },
    () => masterKeyFieldWords().wrongKey(NAMED_KEY),
  ],
  [
    "names the key without saying which",
    { code: "setup.request_invalid", params: { field: "nodeRecoverySecret" } },
    () => say("restore.check.master_key"),
  ],
])(
  "a send whose refusal %s returns to the check page asking for that key at once, its words under the empty field",
  async (_, refusal, line) => {
    const { app, form, api } = await mountFileRestore();
    api.restore.mockRejectedValueOnce(refusal);
    await confirmCheckPage(form);
    await expect.poll(() => api.restore.mock.calls.length).toBe(1);
    await expect.poll(() => otherKeyField(app)).not.toBeNull();
    const check = checkPage(app)!;
    const root = check.shadowRoot!;
    const field = otherKeyField(app)!;
    await field.updateComplete;
    expect(field.value).toBe("");
    expect(plain(field.error)).toBe(line());
    expect(await checkBottom(check)).toBe("1 field is not valid.");
    expect(checkTicks(check)).toEqual([true, true, true]);
    await expect.poll(() => root.activeElement).toBe(field);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(root.activeElement).toBe(field);
    expect(root.querySelector<WtButton>("[data-test=restore]")!.disabled).toBe(true);
    expect((app as unknown as { leave: LeaveController }).leave.coordinator.isDirty([check])).toBe(
      false,
    );
    root.querySelector<HTMLElement>("[data-test=restore]")!.click();
    await check.updateComplete;
    expect(root.activeElement).toBe(field);
    expect(api.restore).toHaveBeenCalledOnce();
    await typeMasterKey(check, encodeMasterKeyCode(new Uint8Array(16).fill(9)));
    await check.updateComplete;
    expect(root.querySelector<WtButton>("[data-test=restore]")!.disabled).toBe(false);
  },
);

it("does not blame a different current key for an opening key refusal", async () => {
  const { app, form, api } = await mountFileRestore();
  const code = "promotion.break_glass_invalid";
  api.restore
    .mockRejectedValueOnce({ code, params: { keyName: NAMED_KEY } })
    .mockRejectedValueOnce({ code, params: { masterKeyId: "13b5f8e1798205df" } });
  await confirmCheckPage(form);
  await expect.poll(() => otherKeyField(app)).not.toBeNull();
  const check = checkPage(app)!;
  await typeMasterKey(check, encodeMasterKeyCode(new Uint8Array(16).fill(8)));
  await check.updateComplete;
  check.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
  await expect.poll(() => api.restore.mock.calls.length).toBe(2);
  await expect.poll(() => otherKeyField(app)?.error).toBe("The master key was not accepted.");
});

it("the other master key asked for after a refused send is kept through a language change, and is not asked for again once entered and sent", async () => {
  const { app, form, api } = await mountFileRestore();
  api.restore
    .mockRejectedValueOnce({
      code: "promotion.break_glass_invalid",
      params: { keyName: NAMED_KEY },
    })
    .mockRejectedValueOnce({ code: "sif.allocation_invalid", params: {} });
  await confirmCheckPage(form);
  await expect.poll(() => otherKeyField(app)).not.toBeNull();
  const check = checkPage(app)!;
  const key = encodeMasterKeyCode(new Uint8Array(16).fill(9));
  await typeMasterKey(check, key);
  await check.updateComplete;
  const typed = otherKeyField(app)!.value;
  expect(typed).not.toBe("");
  setLocale("es-ES");
  await app.updateComplete;
  await check.updateComplete;
  expect(checkPage(app)).toBe(check);
  expect(otherKeyField(app)!.value).toBe(typed);
  expect(otherKeyField(app)!.error).toBe("");
  setLocale("en-GB");
  await check.updateComplete;

  // The box names yet another key at the clock steps: the first refusal's name does not return.
  api.prepareRecovery.mockRejectedValueOnce({
    code: "promotion.break_glass_invalid",
    params: { keyName: "2026-12-02 · ZX4P" },
  });
  const restore = () => check.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!;
  restore().click();
  const later = masterKeyFieldWords().wrongKey("2026-12-02 · ZX4P");
  await expect.poll(() => plain(otherKeyField(app)?.error)).toBe(later);
  restoreScreen(app)!.requestUpdate();
  app.requestUpdate();
  await app.updateComplete;
  await check.updateComplete;
  expect(plain(otherKeyField(app)!.error)).toBe(later);

  await typeMasterKey(check, key);
  await check.updateComplete;
  restore().click();
  await expect.poll(() => api.restore.mock.calls.length).toBe(2);
  expect(api.restore.mock.calls[1]![4]).toMatchObject({ nodeRecoverySecret: key });
  await expect.poll(() => checkPage(app) !== null && checkPage(app) !== check).toBe(true);
  const returned = checkPage(app)!;
  await expect
    .poll(() => checkBottom(returned))
    .toBe("The box could not make the new invoice numbers.");
  expect(otherKeyField(app)).toBeNull();
});

it("a send refused naming another master key asks for it only on the same backup's check page, and not after Back", async () => {
  const { app, form, api } = await mountFileRestore();
  const refusal = { code: "promotion.break_glass_invalid", params: { keyName: NAMED_KEY } };
  api.restore.mockRejectedValueOnce(refusal).mockRejectedValueOnce(refusal);
  await confirmCheckPage(form);
  await expect.poll(() => otherKeyField(app)).not.toBeNull();
  checkPage(app)!.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!.click();
  const reviewButton = () =>
    restoreScreen(app)!.shadowRoot!.querySelector<HTMLElement>("[data-test=review]");
  await expect.poll(reviewButton).not.toBeNull();
  await restoreScreen(app)!.updateComplete;
  expect(
    restoreScreen(app)!.shadowRoot!.querySelector<WtMasterKeyInput>("[data-test=master-key]")!
      .error,
  ).toBe("");
  await confirmCheckPage(restoreScreen(app)!);
  expect(otherKeyField(app)).toBeNull();
  api.previewRestore.mockImplementation(async () =>
    structuredClone({ ...RESTORABLE_PREVIEW, sourceId: "swapped-copy" }),
  );
  await expect.poll(() => api.restore.mock.calls.length).toBe(2);
  await expect.poll(() => checkPage(app)?.preview?.sourceId).toBe("swapped-copy");
  const swapped = checkPage(app)!;
  await swapped.updateComplete;
  expect(otherKeyField(app)).toBeNull();
  await chooseMainForChangedCopy(swapped);
  expect(otherKeyField(app)).toBeNull();
});

it.each([
  [{}, "The master key was not accepted."],
  [{ masterKeyId: "13b5f8e1798205df" }, "Wrong master key."],
] as const)("a refused file key marks the field (%j)", async (params, line) => {
  const { app, form, api } = await mountFileRestore();
  api.restore.mockRejectedValueOnce({ code: "promotion.break_glass_invalid", params });
  await confirmCheckPage(form);
  await expect.poll(() => api.restore.mock.calls.length).toBe(1);
  await expect
    .poll(() => restoreScreen(app)?.shadowRoot!.querySelector("[data-test=review]"))
    .not.toBeNull();
  const returned = restoreScreen(app)!;
  await returned.updateComplete;
  const key = returned.shadowRoot!.querySelector<WtMasterKeyInput>("[data-test=master-key]")!;
  expect(returned.errorMessage).toBe(line);
  expect(key.error).toBe(line);
  expect(checkPage(app)).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(checkPage(app)).toBeNull();
  expect(api.previewRestore).toHaveBeenCalledOnce();
});

/** The shell on the backup location's page, filled in, its requests answered by the fake box. */
async function mountLocationRestore() {
  const box = fakeFileRestoreApi();
  const api = Object.assign(box.api, {
    firstSetupStatus: vi.fn().mockResolvedValue({ claimed: false }),
    firstSetupOfferings: vi.fn().mockResolvedValue({ modules: [] }),
    getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: false }),
    getStatus: vi.fn().mockResolvedValue({ environment: "preproduction", needs: ["venue"] }),
    restoreFromBucket: vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true }),
  });
  const { el: app } = await mountWidget<SetupApp>("setup-app", { api });
  await vi.waitFor(() => expect((app as unknown as { screen: string }).screen).toBe("mode"));
  Object.assign(app, { screen: "restore-bucket" });
  await app.updateComplete;
  const form = locationScreen(app)!;
  await form.updateComplete;
  await enterBucket(form);
  await form.updateComplete;
  return { app, form, api };
}
const locationScreen = (app: SetupApp) =>
  app.shadowRoot!.querySelector<SetupRestoreBucketScreen>("setup-restore-bucket-screen");
const locationCheck = (app: SetupApp) =>
  locationScreen(app)
    ?.shadowRoot!.querySelector("setup-recovery-copy")
    ?.shadowRoot!.querySelector<SetupRestoreCheck>("setup-restore-check") ?? null;
/** The check page a refused send came back to, once drawn in a new screen. */
async function returnedLocationCheck(
  app: SetupApp,
  form: SetupRestoreBucketScreen,
): Promise<SetupRestoreCheck> {
  await expect.poll(() => locationCheck(app) !== null && locationScreen(app) !== form).toBe(true);
  const check = locationCheck(app)!;
  await check.updateComplete;
  return check;
}
const inPage = <T extends HTMLElement>(check: SetupRestoreCheck, name: string) =>
  check.shadowRoot!.querySelector<T>(`[data-test=${name}]`);
const bucketSends = (api: { restoreFromBucket: ReturnType<typeof vi.fn> }) =>
  api.restoreFromBucket.mock.calls.map(
    ([body]) =>
      body as {
        oldBoxGone: boolean;
        venueConfirmed: string;
        nodeRecoverySecret: string;
        recoveryContext: { oldBoxGone: boolean; successorGone?: boolean };
        recoveryOperation: { binding: { eventId: string } };
      },
  );

it.each([
  [
    "the old box wrote meanwhile",
    {
      code: "restore.stream_source_live",
      params: { lastChangeAt: new Date(2026, 9, 18, 12, 41).toISOString() },
    },
  ],
  [
    "whether the old box writes could not be checked",
    { code: "restore.stream_source_unchecked", params: { reason: "clock" } },
  ],
])(
  "a location send refused because %s returns to the check page with the question",
  async (_, refusal) => {
    const { app, form, api } = await mountLocationRestore();
    api.restoreFromBucket.mockRejectedValueOnce(refusal).mockRejectedValueOnce(refusal);
    await confirmCheckPage(form);
    const check = await returnedLocationCheck(app, form);
    expect(checkTicks(check)).toEqual([true, true, true]);
    expect(inPage(check, "old-box-heading")).not.toBeNull();
    expect(api.previewBucketRestore.mock.calls.map(([, skip]) => skip)).toEqual([false, false]);
    expect(inPage<HTMLInputElement>(check, "old-box-gone")!.checked).toBe(false);
    const made = check.shadowRoot!.querySelector("dl.details")!.textContent;
    expect(made).toContain(
      refusal.code === "restore.stream_source_live"
        ? localTime(new Date(2026, 9, 18, 12, 41).toISOString(), "absolute")
        : "Unknown",
    );
    inPage(check, "old-box-gone")!.click();
    await check.updateComplete;
    inPage(check, "restore")!.click();
    await expect.poll(() => api.restoreFromBucket.mock.calls.length).toBe(3);
    const [first, second, retry] = bucketSends(api);
    expect([first!.oldBoxGone, second!.oldBoxGone, retry!.oldBoxGone]).toEqual([
      false,
      false,
      true,
    ]);
    expect([first!.recoveryContext.oldBoxGone, second!.recoveryContext.oldBoxGone]).toEqual([
      true,
      true,
    ]);
  },
);

it("a location send refused because a replacement was not confirmed off returns to the check page with its question", async () => {
  const { app, form, api } = await mountLocationRestore();
  api.restoreFromBucket.mockRejectedValueOnce({
    code: "restore.successor_unconfirmed",
    params: { successorNodeId: null },
  });
  await confirmCheckPage(form);
  api.previewBucketRestore.mockImplementation(async () =>
    structuredClone({ ...RESTORABLE_PREVIEW, successorNodeId: null }),
  );
  const check = await returnedLocationCheck(app, form);
  expect(checkTicks(check)).toEqual([true, true, true]);
  expect(await checkBottom(check)).toBe(
    "The replacement box is not confirmed as switched off for good.",
  );
  await expect.poll(() => check.shadowRoot!.activeElement).toBe(inPage(check, "successor-heading"));
  expect(api.previewBucketRestore.mock.calls.at(-1)![1]).toBe(false);
  inPage(check, "successor-gone")!.click();
  await check.updateComplete;
  inPage(check, "restore")!.click();
  await expect.poll(() => api.restoreFromBucket.mock.calls.length).toBe(2);
  expect(bucketSends(api)[1]!.recoveryContext.successorGone).toBe(true);
  expect(bucketSends(api)[1]!.oldBoxGone).toBe(false);
});

it.each([
  { code: "sif.allocation_invalid", params: { reason: "clock_stale" } },
  { code: "setup.request_invalid", params: { field: "recoveryOperation" } },
])("a location send refused with %o returns to the check page with its words", async (refusal) => {
  const { app, form, api } = await mountLocationRestore();
  api.restoreFromBucket.mockRejectedValueOnce(refusal);
  await confirmCheckPage(form);
  const check = await returnedLocationCheck(app, form);
  expect(await checkBottom(check)).toBe("The box could not make the new invoice numbers.");
  expect(checkTicks(check)).toEqual([true, true, true]);
  expect(inPage(check, "old-box-heading")).toBeNull();
  inPage(check, "restore")!.click();
  await expect.poll(() => api.restoreFromBucket.mock.calls.length).toBe(2);
});

it.each([
  [
    { code: "promotion.break_glass_invalid", params: { keyName: NAMED_KEY } },
    () => masterKeyFieldWords().wrongKey(NAMED_KEY),
  ],
  [
    { code: "setup.request_invalid", params: { field: "nodeRecoverySecret" } },
    () => say("restore.check.master_key"),
  ],
])(
  "a location send refused with %o returns to the check page asking for the other key",
  async (refusal, line) => {
    const { app, form, api } = await mountLocationRestore();
    api.restoreFromBucket.mockRejectedValueOnce(refusal);
    await confirmCheckPage(form);
    const check = await returnedLocationCheck(app, form);
    const field = inPage<LitElement & { error: string }>(check, "other-key")!;
    expect(plain(field.error)).toBe(line());
    expect(await checkBottom(check)).toBe("1 field is not valid.");
    expect(checkTicks(check)).toEqual([true, true, true]);
    await expect.poll(() => check.shadowRoot!.activeElement).toBe(field);
    const key = encodeMasterKeyCode(new Uint8Array(16).fill(5));
    await typeMasterKey(check, key);
    await check.updateComplete;
    inPage(check, "restore")!.click();
    await expect.poll(() => api.restoreFromBucket.mock.calls.length).toBe(2);
    expect(bucketSends(api)[1]).toMatchObject({
      masterKey: REVIEWED_BUCKET.masterKey,
      nodeRecoverySecret: key,
    });
  },
);

it("a location send refused because the old box wrote, its copy then another, opens that copy with no ticks", async () => {
  const { app, form, api } = await mountLocationRestore();
  api.restoreFromBucket.mockRejectedValueOnce({
    code: "restore.stream_source_live",
    params: { lastChangeAt: "2026-12-12T20:14:00.000Z" },
  });
  await confirmCheckPage(form);
  api.previewBucketRestore.mockImplementation(async () =>
    structuredClone({ ...RESTORABLE_PREVIEW, sourceId: "another-copy" }),
  );
  const check = await returnedLocationCheck(app, form);
  expect(inPage(check, "old-box-reason")).toBeNull();
  await chooseMainForChangedCopy(check);
  expect(inPage(check, "old-box-heading")).toBeNull();
  await confirmFreshCopy(check);
  await expect.poll(() => bucketSends(api).length).toBe(2);
  expect(bucketSends(api)[1]!.oldBoxGone).toBe(false);
});

it.each([
  [
    "names no tax id",
    { code: "restore.stream_venue_unconfirmed", params: { taxId: "" } },
    "shell.bucket.venue_unconfirmed",
  ],
  [
    "gives no tax id",
    { code: "restore.stream_venue_unconfirmed", params: {} },
    "shell.bucket.venue_unconfirmed",
  ],
  [
    "now names another business",
    {
      code: "restore.stream_venue_unconfirmed",
      params: { taxId: "B12345674", legalName: "Casa Delgado S.L.", venueName: "Casa Delgado" },
    },
    "shell.remote.copy_changed",
  ],
  ["changed after Review", { code: "restore.copy_changed" }, "shell.remote.copy_changed"],
  ["is gone", { code: "restore.stream_pointer_missing" }, "shell.bucket.pointer_missing"],
] as const)(
  "a location copy that %s is refused on the page before, which reviews nothing by itself",
  async (_, refusal, key) => {
    const { app, form, api } = await mountLocationRestore();
    api.restoreFromBucket.mockRejectedValueOnce(refusal);
    await confirmCheckPage(form);
    await expect
      .poll(() => locationScreen(app) !== null && locationScreen(app) !== form)
      .toBe(true);
    const returned = locationScreen(app)!;
    await returned.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(locationCheck(app)).toBeNull();
    expect(api.previewBucketRestore).toHaveBeenCalledOnce();
    expect(await pageBottom(returned)).toBe(shellEn[key]);
    expect(returned.shadowRoot!.querySelectorAll("input[type=checkbox]")).toHaveLength(0);
    expect(bucketSends(api)[0]!.venueConfirmed).toBe(RESTORABLE_PREVIEW.taxpayer.taxId);
  },
);

it.each([
  [{}, "The master key was not accepted."],
  [{ masterKeyId: "1caa45f2d2fe567b", keyNumber: 2 }, "Wrong master key."],
] as const)("a refused location key marks the field (%j)", async (params, line) => {
  const { app, form, api } = await mountLocationRestore();
  api.restoreFromBucket.mockRejectedValueOnce({ code: "promotion.break_glass_invalid", params });
  await confirmCheckPage(form);
  await expect.poll(() => locationScreen(app) !== null && locationScreen(app) !== form).toBe(true);
  const returned = locationScreen(app)!;
  await returned.updateComplete;
  expect(
    returned.shadowRoot!.querySelector<WtMasterKeyInput>("[data-test=master-key]")!.error,
  ).toBe(line);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(locationCheck(app)).toBeNull();
  expect(api.previewBucketRestore).toHaveBeenCalledOnce();
});

it.each(["file", "location"])(
  "only the failed %s Review speaks when the other key was refused",
  async (source) => {
    const { app, form, api } =
      source === "file" ? await mountFileRestore() : await mountLocationRestore();
    const send = source === "file" ? api.restore : api.restoreFromBucket;

    const preview = source === "file" ? api.previewRestore : api.previewBucketRestore;
    vi.mocked(send).mockRejectedValueOnce({
      code: "promotion.break_glass_invalid",
      params: { keyName: NAMED_KEY },
    });
    await confirmCheckPage(form);
    preview.mockRejectedValueOnce({ code: "restore.connection_interrupted" });
    const page = () => (source === "file" ? restoreScreen(app) : locationScreen(app));
    await expect
      .poll(() => page()?.shadowRoot!.querySelector("setup-recovery-copy")?.reviewRefusal)
      .toBe(shellEn["shell.restore.connection_interrupted"]);
    expect(await pageBottom(page()!)).toBe(shellEn["shell.restore.connection_interrupted"]);
  },
);

it("a location Review that checked the old box clears the earlier question through the next retry", async () => {
  const { app, form, api } = await mountLocationRestore();
  api.restoreFromBucket.mockRejectedValueOnce({ code: "restore.stream_source_unchecked" });
  await confirmCheckPage(form);
  const check = await returnedLocationCheck(app, form);
  expect(inPage(check, "old-box-heading")).not.toBeNull();
  inPage(check, "back")!.click();
  const returned = locationScreen(app)!;
  await expect.poll(() => returned.shadowRoot!.querySelector("[data-test=review]")).not.toBeNull();
  api.restoreFromBucket.mockRejectedValueOnce({ code: "sif.allocation_invalid", params: {} });
  await confirmCheckPage(returned);
  expect(api.previewBucketRestore.mock.calls.at(-1)![1]).toBe(false);
  expect(inPage(locationCheck(app)!, "old-box-heading")).toBeNull();
  const retry = await returnedLocationCheck(app, returned);
  expect(api.previewBucketRestore.mock.calls.at(-1)![1]).toBe(false);
  expect(inPage(retry, "old-box-heading")).toBeNull();
});

it("a later location refusal about the missing copy stays on the page before", async () => {
  const { app, form, api } = await mountLocationRestore();
  api.restoreFromBucket
    .mockRejectedValueOnce({ code: "restore.stream_source_unchecked" })
    .mockRejectedValueOnce({ code: "restore.stream_pointer_missing" });
  await confirmCheckPage(form);
  const check = await returnedLocationCheck(app, form);
  const second = locationScreen(app)!;
  inPage(check, "old-box-gone")!.click();
  await check.updateComplete;
  inPage(check, "restore")!.click();
  await expect
    .poll(() => locationScreen(app) !== null && locationScreen(app) !== second)
    .toBe(true);
  await locationScreen(app)!.updateComplete;
  expect(api.previewBucketRestore).toHaveBeenCalledTimes(2);
  expect(await pageBottom(locationScreen(app)!)).toBe(shellEn["shell.bucket.pointer_missing"]);
});

async function answerBeforeReview() {
  const { app, form, api } = await mountLocationRestore();
  api.previewBucketRestore.mockRejectedValueOnce({
    code: "restore.stream_source_live",
    params: { lastChangeAt: "2026-12-12T20:14:00.000Z" },
  });
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
  const question = () => form.shadowRoot!.querySelector<HTMLElement>("[data-test=main]");
  await expect.poll(question).not.toBeNull();
  question()!.click();
  await expect.poll(() => locationCheck(app)).not.toBeNull();
  return { app, form, api };
}

async function confirmFreshCopy(check: SetupRestoreCheck) {
  for (const id of ["newer", "off", "alone"])
    check.shadowRoot!.querySelector<HTMLInputElement>(`#restore-before-${id}`)!.click();
  await check.updateComplete;
  inPage(check, "restore")!.click();
}

it.each(["countdown", "send", "business"] as const)(
  "drops the old-box answer when the copy changes at %s",
  async (stage) => {
    const { app, api } = await answerBeforeReview();
    if (stage === "countdown")
      api.prepareRecovery.mockRejectedValueOnce({ code: "restore.copy_changed" });
    else
      api.restoreFromBucket.mockRejectedValueOnce(
        stage === "send"
          ? { code: "restore.copy_changed" }
          : { code: "restore.stream_venue_unconfirmed", params: { taxId: "B12345674" } },
      );
    await confirmFreshCopy(locationCheck(app)!);
    await expect
      .poll(() => locationScreen(app)?.shadowRoot?.querySelector("[data-test=review]") ?? null)
      .not.toBeNull();
    const returned = locationScreen(app)!;
    await confirmCheckPage(returned);
    await expect.poll(() => bucketSends(api).length).toBe(stage === "countdown" ? 1 : 2);
    expect(bucketSends(api).at(-1)!.oldBoxGone).toBe(false);
    expect(api.previewBucketRestore.mock.calls.at(-1)![1]).toBe(false);
  },
);

it.each(["Back", "automatic"])(
  "drops the old-box answer when %s Review finds another copy",
  async (route) => {
    const { app, form, api } = await answerBeforeReview();
    if (route === "Back") {
      inPage(locationCheck(app)!, "back")!.click();
      await expect.poll(() => form.shadowRoot!.querySelector("[data-test=review]")).not.toBeNull();
    } else {
      api.restoreFromBucket.mockRejectedValueOnce({ code: "sif.allocation_invalid", params: {} });
      await confirmFreshCopy(locationCheck(app)!);
    }
    api.previewBucketRestore.mockImplementation(async () =>
      structuredClone({ ...RESTORABLE_PREVIEW, sourceId: "another-copy" }),
    );
    if (route === "Back")
      form.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
    await expect.poll(() => locationCheck(app)?.preview?.sourceId).toBe("another-copy");
    const check = locationCheck(app)!;
    if (route === "automatic") await chooseMainForChangedCopy(check);
    expect.soft(check.shadowRoot!.querySelector("dl.details")!.textContent).toContain("Unknown");
    await confirmFreshCopy(check);
    await expect.poll(() => bucketSends(api).length).toBe(route === "Back" ? 1 : 2);
    expect(bucketSends(api).at(-1)!.oldBoxGone).toBe(false);
  },
);

it("an old-box answer given before Review outlives a send refused for another reason", async () => {
  const { app, form, api } = await answerBeforeReview();
  api.restoreFromBucket.mockRejectedValueOnce({ code: "sif.allocation_invalid", params: {} });
  await confirmFreshCopy(locationCheck(app)!);
  await returnedLocationCheck(app, form);
  expect(locationScreen(app)!.answered).toEqual({
    liveSince: "2026-12-12T20:14:00.000Z",
    liveUnknown: false,
  });
  expect(api.restoreFromBucket.mock.calls[0]![0]).not.toHaveProperty("answered");
});

const CLOUD_VIEW = {
  requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
  code: "12345678",
  openCloudUrl: "https://cloud.example.test/recover",
  expiresAt: "2026-12-13T22:10:00.000Z",
  state: "approved" as const,
  point: {
    id: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
    venueId: "fe78bc70-b66f-4b2f-970d-7acbd3739977",
    capturedAt: "2026-12-12T10:00:00.000Z",
    modules: { core: 1 },
  },
};
const cloudScreen = (app: SetupApp) =>
  app.shadowRoot!.querySelector<SetupCloudRestoreScreen>("setup-cloud-restore-screen");
const cloudCheck = (app: SetupApp) =>
  cloudScreen(app)
    ?.shadowRoot!.querySelector("setup-recovery-copy")
    ?.shadowRoot!.querySelector<SetupRestoreCheck>("setup-restore-check") ?? null;
/** The shell on the Cloud page, its copy approved and key typed, the fake box answering it. */
async function mountCloudRestore() {
  const box = fakeFileRestoreApi();
  const api = Object.assign(box.api, {
    firstSetupStatus: vi.fn().mockResolvedValue({ claimed: false }),
    firstSetupOfferings: vi.fn().mockResolvedValue({ modules: [] }),
    getDiscovery: vi.fn().mockResolvedValue({ caDownloadAvailable: false }),
    getStatus: vi.fn().mockResolvedValue({ environment: "preproduction", needs: ["venue"] }),
    cloudRecoveryStatus: vi.fn().mockResolvedValue(CLOUD_VIEW),
    restoreFromCloud: vi.fn().mockResolvedValue({ restoreStaged: true, restarting: true }),
  });
  const { el: app } = await mountWidget<SetupApp>("setup-app", { api });
  await vi.waitFor(() => expect((app as unknown as { screen: string }).screen).toBe("mode"));
  Object.assign(app, { screen: "cloud-restore", cloudRecoveryView: structuredClone(CLOUD_VIEW) });
  await app.updateComplete;
  const form = cloudScreen(app)!;
  await form.updateComplete;
  await typeMasterKey(form, FILE_KEY);
  await form.updateComplete;
  return { app, form, api };
}
/** The check page a refused send came back to, once drawn in a new screen. */
async function returnedCloudCheck(
  app: SetupApp,
  form: SetupCloudRestoreScreen,
): Promise<SetupRestoreCheck> {
  await expect.poll(() => cloudCheck(app) !== null && cloudScreen(app) !== form).toBe(true);
  const check = cloudCheck(app)!;
  await check.updateComplete;
  return check;
}
/** The page before a refused send came back to, having reviewed nothing by itself. */
async function returnedCloudPage(
  app: SetupApp,
  form: SetupCloudRestoreScreen,
): Promise<SetupCloudRestoreScreen> {
  await expect.poll(() => cloudScreen(app) !== null && cloudScreen(app) !== form).toBe(true);
  const returned = cloudScreen(app)!;
  await returned.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(cloudCheck(app)).toBeNull();
  return returned;
}
interface CloudSend {
  nodeRecoverySecret: string;
  recoveryContext: { oldBoxGone: boolean; successorGone?: boolean };
  recoveryOperation: { binding: { eventId: string } };
}
const cloudCredentials = (api: { restoreFromCloud: ReturnType<typeof vi.fn> }) =>
  api.restoreFromCloud.mock.calls.map(([, , , credentials]) => credentials as CloudSend);
const cloudKeyError = (page: SetupCloudRestoreScreen) =>
  page.shadowRoot!.querySelector<WtMasterKeyInput>("[data-test=master-key]")!.error;

it.each([
  [
    "the old box wrote meanwhile",
    { code: "restore.stream_source_live", params: { lastChangeAt: "2026-12-12T20:14:00.000Z" } },
  ],
  [
    "whether the old box writes could not be checked",
    { code: "restore.stream_source_unchecked", params: { reason: "clock" } },
  ],
  ["the old box wrote at an unknown time", { code: "restore.stream_source_live", params: {} }],
])(
  "a Cloud send refused because %s returns to the check page with the question",
  async (_, refusal) => {
    const { app, form, api } = await mountCloudRestore();
    api.restoreFromCloud.mockRejectedValueOnce(refusal).mockRejectedValueOnce(refusal);
    await confirmCheckPage(form);
    const check = await returnedCloudCheck(app, form);
    expect(api.previewCloudRestore.mock.calls).toEqual([
      [CLOUD_VIEW.point.id, FILE_KEY],
      [CLOUD_VIEW.point.id, FILE_KEY],
    ]);
    expect(checkTicks(check)).toEqual([true, true, true]);
    expect(await checkBottom(check)).toBe("");
    expect(inPage(check, "old-box-heading")).not.toBeNull();
    expect(inPage<HTMLInputElement>(check, "old-box-gone")!.checked).toBe(false);
    inPage(check, "old-box-gone")!.click();
    await check.updateComplete;
    inPage(check, "restore")!.click();
    await expect.poll(() => api.restoreFromCloud.mock.calls.length).toBe(3);
    expect(api.restoreFromCloud.mock.calls.map((call) => call.slice(0, 3))).toEqual([
      [CLOUD_VIEW.point.id, FILE_KEY, false],
      [CLOUD_VIEW.point.id, FILE_KEY, false],
      [CLOUD_VIEW.point.id, FILE_KEY, true],
    ]);
    const [first, second] = cloudCredentials(api);
    expect([first!.recoveryContext.oldBoxGone, second!.recoveryContext.oldBoxGone]).toEqual([
      true,
      true,
    ]);

    await expect
      .poll(() => app.shadowRoot!.querySelector("[data-test=screen-done]"))
      .not.toBeNull();
  },
);

it("a Cloud send refused because a replacement was not confirmed off returns to the check page with its question", async () => {
  const { app, form, api } = await mountCloudRestore();
  api.restoreFromCloud.mockRejectedValueOnce({
    code: "restore.successor_unconfirmed",
    params: { successorNodeId: null },
  });
  await confirmCheckPage(form);
  api.previewCloudRestore.mockImplementation(async () =>
    structuredClone({ ...RESTORABLE_PREVIEW, successorNodeId: null }),
  );
  const check = await returnedCloudCheck(app, form);
  expect(checkTicks(check)).toEqual([true, true, true]);
  expect(await checkBottom(check)).toBe(
    "The replacement box is not confirmed as switched off for good.",
  );
  await expect.poll(() => check.shadowRoot!.activeElement).toBe(inPage(check, "successor-heading"));
  inPage(check, "successor-gone")!.click();
  await check.updateComplete;
  inPage(check, "restore")!.click();
  await expect.poll(() => api.restoreFromCloud.mock.calls.length).toBe(2);
  expect(cloudCredentials(api)[1]!.recoveryContext.successorGone).toBe(true);
  expect(api.restoreFromCloud.mock.calls[1]![2]).toBe(false);
});

it.each([
  { code: "sif.allocation_invalid", params: { reason: "clock_stale" } },
  { code: "setup.request_invalid", params: { field: "recoveryOperation" } },
])("a Cloud send refused with %o returns to the check page with its words", async (refusal) => {
  const { app, form, api } = await mountCloudRestore();
  api.restoreFromCloud.mockRejectedValueOnce(refusal);
  await confirmCheckPage(form);
  const check = await returnedCloudCheck(app, form);
  expect(await checkBottom(check)).toBe("The box could not make the new invoice numbers.");
  expect(checkTicks(check)).toEqual([true, true, true]);
  expect(inPage(check, "old-box-heading")).toBeNull();
  inPage(check, "restore")!.click();
  await expect.poll(() => api.restoreFromCloud.mock.calls.length).toBe(2);
});

it("a Cloud send refused because the old box wrote, its copy then another, opens that copy with no ticks", async () => {
  const { app, form, api } = await mountCloudRestore();
  api.restoreFromCloud.mockRejectedValueOnce({
    code: "restore.stream_source_live",
    params: { lastChangeAt: "2026-12-12T20:14:00.000Z" },
  });
  await confirmCheckPage(form);
  api.previewCloudRestore.mockImplementation(async () =>
    structuredClone({ ...RESTORABLE_PREVIEW, sourceId: "another-copy" }),
  );
  const check = await returnedCloudCheck(app, form);
  expect(inPage(check, "old-box-reason")).toBeNull();
  await chooseMainForChangedCopy(check);
  expect(inPage(check, "old-box-heading")).toBeNull();
  api.restoreFromCloud.mockRejectedValueOnce({ code: "sif.allocation_invalid", params: {} });
  const second = cloudScreen(app)!;
  await confirmFreshCopy(check);
  const retry = await returnedCloudCheck(app, second);
  expect(inPage(retry, "old-box-heading")).toBeNull();
});

it.each([
  [
    "the key that opens the copy",
    { code: "promotion.break_glass_invalid", params: { masterKeyId: "13b5f8e1798205df" } },
    (): string => "Wrong master key.",
  ],
  [
    "the copy's current key",
    { code: "promotion.break_glass_invalid", params: { keyName: NAMED_KEY } },
    () => masterKeyFieldWords().wrongKey(NAMED_KEY),
  ],
  [
    "the field it sent",
    { code: "setup.request_invalid", params: { field: "nodeRecoverySecret" } },
    () => say("restore.check.master_key"),
  ],
])(
  "a Cloud send refusing %s goes back to the page before with the master key marked",
  async (_, refusal, line) => {
    const { app, form, api } = await mountCloudRestore();
    api.restoreFromCloud.mockRejectedValueOnce(refusal);
    await confirmCheckPage(form);
    const returned = await returnedCloudPage(app, form);
    expect(cloudKeyError(returned)).toBe(line());
    expect(await pageBottom(returned)).toBe("1 field is not valid.");
    expect(returned.shadowRoot!.activeElement).toBe(
      returned.shadowRoot!.querySelector("[data-test=master-key]"),
    );
    expect(returned.readConfirmation().masterKey).toBe(FILE_KEY);
    expect(api.previewCloudRestore).toHaveBeenCalledOnce();
  },
);

it.each([
  [{ code: "restore.copy_changed" }, "shell.remote.copy_changed"],
  [{ code: "backup.archive_invalid" }, "shell.cloud.unopenable"],
  [{ code: "server.internal" }, "shell.cloud.restore_unavailable"],
  [
    { code: "setup.request_invalid", params: { field: "oldBoxGone" } },
    "cloud_restore.check.old_box",
  ],
] as const)(
  "a Cloud send refused with %o goes back to the page before with its words",
  async (refusal, key) => {
    const { app, form, api } = await mountCloudRestore();
    api.restoreFromCloud.mockRejectedValueOnce(refusal);
    await confirmCheckPage(form);
    const returned = await returnedCloudPage(app, form);
    expect(await pageBottom(returned)).toBe(say(key));
    expect(cloudKeyError(returned)).toBe("");
    expect(returned.shadowRoot!.querySelector("[aria-invalid=true]")).toBeNull();
    expect(api.previewCloudRestore).toHaveBeenCalledOnce();
  },
);

it.each([
  [{ code: "server.internal" }, "shell.cloud.restore_unavailable"],
  [
    { code: "setup.request_invalid", params: { field: "oldBoxGone" } },
    "cloud_restore.check.old_box",
  ],
] as const)(
  "a second Cloud send refused with %o returns to the page before",
  async (refusal, key) => {
    const { app, form, api } = await mountCloudRestore();
    api.restoreFromCloud.mockRejectedValueOnce({
      code: "restore.stream_source_live",
      params: { lastChangeAt: "2026-12-12T20:14:00.000Z" },
    });
    await confirmCheckPage(form);
    const check = await returnedCloudCheck(app, form);
    const second = cloudScreen(app)!;
    api.restoreFromCloud.mockRejectedValueOnce(refusal);
    inPage(check, "old-box-gone")!.click();
    await check.updateComplete;
    inPage(check, "restore")!.click();
    const returned = await returnedCloudPage(app, second);
    expect(await pageBottom(returned)).toBe(say(key));
    expect(returned.shadowRoot!.querySelector("[data-test=old-box-gone]")).toBeNull();
    expect(
      returned.shadowRoot!.querySelector<HTMLButtonElement>("[data-test=review]")!.disabled,
    ).toBe(false);
    expect(api.previewCloudRestore).toHaveBeenCalledTimes(2);
    returned.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
    await expect.poll(() => cloudCheck(app)).not.toBeNull();
    await cloudCheck(app)!.updateComplete;
    expect(checkTicks(cloudCheck(app)!)).toEqual([false, false, false]);
    expect(inPage(cloudCheck(app)!, "old-box-heading")).not.toBeNull();
    expect(inPage<HTMLInputElement>(cloudCheck(app)!, "old-box-gone")!.checked).toBe(false);
  },
);

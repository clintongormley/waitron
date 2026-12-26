import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import type { LeaveController, WtButton, WtChoiceRow, WtMasterKeyInput } from "@waitron/ui";
import { encodeMasterKeyCode } from "@waitron/shared";
import { sameBackupFile } from "./api/client.js";
import type { SetupRestoreScreen } from "./screens/restore-screen.js";
import type { SetupCloudRestoreScreen } from "./screens/cloud-restore-screen.js";
import type { SetupRestoreBucketScreen } from "./screens/restore-bucket-screen.js";
import type { SetupRestoreCheck } from "./screens/restore-check.js";
import type { SetupApp } from "./setup-app.js";
import { FIRST_SETUP_SESSION_KEY } from "./first-setup-session.js";
import { localTime, setLocale, t as say } from "./i18n/t.js";
import { masterKeyFieldWords } from "./i18n/master-key-words.js";
import { catalogues } from "./i18n/strings.js";
import { shellEn } from "./i18n/strings/shell.js";
import { initialOwnerStrings } from "./i18n/initial-owner-strings.js";
import { initial, venue } from "../test/first-setup-browser.js";
import { click, formErrors, namedSummary, q } from "../test/missing-database-browser.js";
import { refusedCause, settled } from "../test/held-database-browser.js";
import {
  OWNER_HEADER,
  cases,
  confirmation,
  fieldsIn,
  oldRecoveryRequests,
  sends,
  summaryReads,
  t,
  text,
  wipeFixture,
} from "../test/wipe-browser.js";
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

const locales = [
  ["en-GB", "en"],
  ["es-ES", "es"],
] as const;
const tick = (app: SetupApp) => q<HTMLInputElement>(app, "retire-confirmed")!;
const tickLabel = (app: SetupApp) => tick(app).closest("label")!.textContent!.trim();
const paragraph = (app: SetupApp) => q(app, "recover-deletes")!.textContent!.trim();

for (const c of cases)
  it(`${c.name}: Recover sends exactly what Start again sends, with no password and no owner header, and never opens the old recovery`, async () => {
    const { app, requests } = await wipeFixture({
      inspection: c.inspection,
      summary: () => Response.json(c.summary),
    });
    await click(app, "recover-backup");
    expect(oldRecoveryRequests(requests)).toEqual([]);
    await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
    expect(oldRecoveryRequests(requests)).toEqual([]);
    expect(fieldsIn(confirmation(app, "confirm-recover"))).toEqual([]);
    await userEvent.click(tick(app));
    await click(app, "confirm-recover");
    await expect.poll(() => sends(requests).length).toBe(1);
    expect(sends(requests)[0]!.body).toEqual({
      inspectionId: "a".repeat(64),
      revision: 1,
      ownerGeneration: 1,
      ...c.sent,
    });
    await expect.poll(() => text(app)).toContain(t.restarting);
    expect(oldRecoveryRequests(requests)).toEqual([]);
    expect(requests.some((r) => r.headers.has(OWNER_HEADER))).toBe(false);
  });

for (const [locale, lang] of locales)
  it(`Recover shows the confirmation text and requires the tick (${locale})`, async () => {
    const s = initialOwnerStrings[lang];
    const { app } = await wipeFixture({ summary: () => Response.json(namedSummary) });
    setLocale(locale);
    await app.updateComplete;
    await click(app, "recover-backup");
    await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
    expect(paragraph(app)).toBe(`${s.recoverDeletes} ${s.noInvoiceSent} ${s.recoverThen}`);
    expect(tickLabel(app)).toBe(s.retireRecover);
    expect(tick(app).name).toBe("retire-setup");
    const confirm = q<WtButton>(app, "confirm-recover")!;
    expect(confirm.textContent!.trim()).toBe(s.recoverBackup);
    expect(confirm.disabled).toBe(true);
    expect(q(app, "start-again-deletes")).toBeNull();
    expect(q(app, "confirm-start-again")).toBeNull();
    const elements = confirmation(app, "confirm-recover");
    expect(elements.length).toBe(3);
    expect(elements[0]!.matches("p[data-test=recover-deletes]")).toBe(true);
    expect(elements[1]!.matches("label")).toBe(true);
    expect(elements[1]!.contains(tick(app))).toBe(true);
    expect(elements[2]!.matches("wt-form-actions")).toBe(true);
    await userEvent.click(tick(app));
    await expect.poll(() => confirm.disabled).toBe(false);
    expect(confirm.variant).toBe("danger");
  });

it("with the setup database missing, Recover's confirmation leaves out the no-invoice sentence and uses the missing-database tick", async () => {
  const { app } = await wipeFixture({ inspection: { database: "missing" } });
  await click(app, "recover-backup");
  await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
  expect(paragraph(app)).toBe(`${t.recoverDeletes} ${t.recoverThen}`);
  expect(tickLabel(app)).toBe(t.missingConfirm);
  expect(tick(app).name).toBe("missing-database-confirmed");
  expect(q(app, "missing-reached")).not.toBeNull();
  expect(text(app)).not.toContain(t.missingBackup);
  expect(
    [...q(app, "missing-actions")!.querySelectorAll("[data-test]")].map((e) =>
      e.getAttribute("data-test"),
    ),
  ).toEqual([]);
});

it("a setup database the box cannot read all of: Recover's confirmation draws setupDatabaseUnreadable and leaves out the no-invoice sentence", async () => {
  const { app } = await wipeFixture({
    summary: () => Response.json({ ...namedSummary, databaseUnreadable: true }),
  });
  await click(app, "recover-backup");
  await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
  expect(q(app, "setup-database-unreadable")!.textContent).toBe(t.setupDatabaseUnreadable);
  expect(paragraph(app)).toBe(`${t.recoverDeletes} ${t.recoverThen}`);
});

it("switching the language while Recover's confirmation is open redraws it in Spanish and keeps the tick", async () => {
  const es = initialOwnerStrings.es;
  const { app, requests } = await wipeFixture();
  await click(app, "recover-backup");
  await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
  await userEvent.click(tick(app));
  setLocale("es-ES");
  await app.updateComplete;
  expect(paragraph(app)).toBe(`${es.recoverDeletes} ${es.noInvoiceSent} ${es.recoverThen}`);
  expect(tickLabel(app)).toBe(es.retireRecover);
  expect(tick(app).checked).toBe(true);
  expect(summaryReads(requests).length).toBe(1);
});

const refusals: [string, () => Response, string][] = [
  ["setup-finished", () => refusedCause("setup-finished"), t.setupFinished],
  ["kept-records", () => refusedCause("kept-records"), t.keptFault],
  [
    "setup.not_ready",
    () => Response.json({ error: { code: "setup.not_ready", params: {} } }, { status: 409 }),
    t.wipeFault,
  ],
  [
    "setup.owner_required",
    () => Response.json({ error: { code: "setup.owner_required", params: {} } }, { status: 403 }),
    t.wipeUnavailable,
  ],
];
it.each(refusals)(
  "Recover from backup refuses where Start again refuses, in the same words: %s",
  async (_cause, summary, expected) => {
    const { app, requests } = await wipeFixture({ summary });
    await click(app, "recover-backup");
    await expect.poll(() => q(app, "start-again-refused")).not.toBeNull();
    await settled(app);
    expect(q(app, "start-again-refused")!.textContent!.trim()).toBe(expected);
    for (const name of [
      "recover-backup",
      "start-again",
      "retire-confirmed",
      "confirm-start-again",
      "confirm-recover",
    ])
      expect(q(app, name), name).toBeNull();
    expect(q(app, "reconnect-first")).not.toBeNull();
    expect(sends(requests)).toEqual([]);
    expect(oldRecoveryRequests(requests)).toEqual([]);
  },
);

it("where the wipe is not offered (a readable JSON record with an invalid setup envelope), Recover from backup is drawn disabled like Start again", async () => {
  const { app, requests } = await wipeFixture({
    inspection: { pair: "invalid", revision: null, ownerGeneration: null },
  });
  expect(q<WtButton>(app, "start-again")!.disabled).toBe(true);
  expect(q<WtButton>(app, "recover-backup")!.disabled).toBe(true);
  expect(q(app, "start-again-refused")!.textContent).toBe(t.wipeUnavailable);
  expect(oldRecoveryRequests(requests)).toEqual([]);
});

it("pressing Recover beside Start again's open confirmation reads the box again and opens Recover's confirmation instead", async () => {
  const { app, requests } = await wipeFixture();
  await click(app, "start-again");
  await expect.poll(() => q(app, "start-again-deletes")).not.toBeNull();
  await click(app, "recover-backup");
  await expect.poll(() => q(app, "recover-deletes")).not.toBeNull();
  await settled(app);
  expect(summaryReads(requests).length).toBe(2);
  expect(q(app, "start-again-deletes")).toBeNull();
  expect(q(app, "recover-backup")).toBeNull();
  expect(q(app, "start-again")).toBeNull();
  await userEvent.click(tick(app));
  await click(app, "confirm-recover");
  await expect.poll(() => text(app)).toContain(t.restarting);
  expect(sends(requests).length).toBe(1);
});

it("a Recover send refused kept-records closes the confirmation, says the setup changed, and offers Recover again", async () => {
  const { app } = await wipeFixture({ startAgain: () => refusedCause("kept-records") });
  await click(app, "recover-backup");
  await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
  await userEvent.click(tick(app));
  await click(app, "confirm-recover");
  await expect.poll(() => q(app, "retire-confirmed")).toBeNull();
  await settled(app);
  expect(formErrors(app)).toContain(t.heldChanged);
  expect(q<WtButton>(app, "recover-backup")!.disabled).toBe(false);
  await expect.poll(() => app.shadowRoot!.activeElement).toBe(q(app, "recover-backup"));
});

/** A box that restarts after the wipe: unreachable while `down`, then answering no setup once wiped. */
function restartingBox() {
  const box = {
    down: false,
    wiped: false,
    claimedAgain: false,
    inspectionDown: false,
    offeringsDown: false,
  };
  return {
    box,
    options: {
      intercept: (path: string) => {
        if (box.offeringsDown && path.endsWith("/offerings")) {
          box.offeringsDown = false;
          return Promise.reject(new TypeError("network unavailable"));
        }
        if (box.inspectionDown && path.endsWith("/resolution"))
          return Promise.reject(new TypeError("Failed to fetch"));
      },
      startAgain: () => {
        box.wiped = true;
        return Response.json({ restarting: true });
      },
      status: () => {
        if (box.down) throw new TypeError("Failed to fetch");
        return box.wiped && !box.claimedAgain ? Response.json({ claimed: false }) : undefined;
      },
    },
  };
}
async function confirmWipe(
  app: SetupApp,
  kind: "recover" | "start-again",
  restarting: string = t.restarting,
) {
  await click(app, kind === "recover" ? "recover-backup" : "start-again");
  await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
  await userEvent.click(tick(app));
  await click(app, kind === "recover" ? "confirm-recover" : "confirm-start-again");
  await expect.poll(() => text(app)).toContain(restarting);
}
const otherScreens = ["screen-first-owner", "screen-venue", "screen-mode"];

for (const [locale, lang] of locales)
  it(`after Recover from backup's wipe, Reconnect opens Join or recover (${locale})`, async () => {
    const { options } = restartingBox();
    const { app, requests } = await wipeFixture(options);
    setLocale(locale);
    await app.updateComplete;
    await confirmWipe(app, "recover", initialOwnerStrings[lang].restarting);
    await click(app, "reconnect-first");
    await expect.poll(() => q(app, "screen-role")).not.toBeNull();
    await q<LitElement>(app, "screen-role")!.updateComplete;
    expect(q(app, "screen-role")!.shadowRoot!.querySelector("h1")!.textContent).toBe(
      say("role.heading", locale),
    );
    for (const name of otherScreens) expect(q(app, name), name).toBeNull();
    expect(oldRecoveryRequests(requests)).toEqual([]);
  });

it("Reconnect while the box is still restarting keeps the choice, and the next Reconnect opens Join or recover", async () => {
  const { box, options } = restartingBox();
  const { app } = await wipeFixture(options);
  await confirmWipe(app, "recover");
  box.down = true;
  await click(app, "reconnect-first");
  await expect.poll(() => q<WtButton>(app, "reconnect-first")?.disabled).toBe(false);
  await settled(app);
  expect(q(app, "screen-first-owner")).not.toBeNull();
  expect(q(app, "screen-role")).toBeNull();
  box.down = false;
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-role")).not.toBeNull();
});

it("a Reconnect that finds a setup claimed again draws the repair page, not Join or recover, and forgets the choice", async () => {
  const { box, options } = restartingBox();
  const { app } = await wipeFixture(options);
  await confirmWipe(app, "recover");
  box.claimedAgain = true;
  await click(app, "reconnect-first");
  await expect.poll(() => q<WtButton>(app, "reconnect-first")?.disabled).toBe(false);
  await settled(app);
  expect(q(app, "screen-first-owner")).not.toBeNull();
  expect(q(app, "screen-role")).toBeNull();
  box.claimedAgain = false;
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-first-owner")).toBeNull();
  expect(q(app, "screen-role")).toBeNull();
});

it("after Start again's wipe, Reconnect opens the setup choice screen", async () => {
  const { options } = restartingBox();
  const { app } = await wipeFixture(options);
  await confirmWipe(app, "start-again");
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-mode")).not.toBeNull();
  expect(q(app, "screen-venue")).toBeNull();
  expect(q(app, "screen-role")).toBeNull();
});

it("after Recover, a failed summary read and Recover again, the wipe's Reconnect still opens Join or recover", async () => {
  const { options } = restartingBox();
  let reads = 0;
  const { app } = await wipeFixture({
    ...options,
    summary: () =>
      reads++ === 0
        ? Response.json({ error: { code: "server.internal", params: {} } }, { status: 500 })
        : Response.json(namedSummary),
  });
  await click(app, "recover-backup");
  await expect.poll(() => formErrors(app)).toContain(shellEn["shell.provision.failed"]);
  await settled(app);
  await click(app, "recover-backup");
  await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
  await userEvent.click(tick(app));
  await click(app, "confirm-recover");
  await expect.poll(() => text(app)).toContain(t.restarting);
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-role")).not.toBeNull();
});

it("a Recover send answered setup.start_again_incomplete keeps the choice: Reconnect, once the box answers no setup, opens Join or recover", async () => {
  const { box, options } = restartingBox();
  const { app } = await wipeFixture({
    ...options,
    startAgain: () => {
      box.wiped = true;
      return Response.json(
        { error: { code: "setup.start_again_incomplete", params: {} } },
        { status: 409 },
      );
    },
  });
  await click(app, "recover-backup");
  await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
  await userEvent.click(tick(app));
  await click(app, "confirm-recover");
  await expect
    .poll(() => formErrors(app))
    .toContain(shellEn["shell.first_setup.start_again_incomplete"]);
  await settled(app);
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-role")).not.toBeNull();
});

/** A box that deletes the setup and restarts before its answer reaches the page. */
function answerLostBox() {
  const { box, options } = restartingBox();
  return {
    box,
    options: {
      ...options,
      intercept: (path: string) => {
        if (path.endsWith("/resolution/start-again")) {
          box.wiped = true;
          return Promise.reject(new TypeError("Failed to fetch"));
        }
        return options.intercept(path);
      },
    },
  };
}
async function sendWipe(app: SetupApp, kind: "recover" | "start-again") {
  await click(app, kind === "recover" ? "recover-backup" : "start-again");
  await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
  await userEvent.click(tick(app));
  await click(app, kind === "recover" ? "confirm-recover" : "confirm-start-again");
  await expect.poll(() => q<WtButton>(app, "reconnect-first")?.disabled).toBe(false);
  await settled(app);
}

for (const [kind, screen] of [
  ["recover", "screen-role"],
  ["start-again", "screen-mode"],
] as const)
  it(`a ${kind} wipe whose answer never reaches the page: Reconnect, once the box answers no setup, opens ${screen}`, async () => {
    const { box, options } = answerLostBox();
    const { app } = await wipeFixture(options);
    await sendWipe(app, kind);
    expect(box.wiped).toBe(true);
    expect(formErrors(app)).toContain(
      "The box did not confirm the deletion. It is unclear whether the setup was deleted.",
    );
    await click(app, "reconnect-first");
    await expect.poll(() => q(app, "screen-first-owner")).toBeNull();
    expect(q(app, screen)).not.toBeNull();
    for (const other of ["screen-role", "screen-mode", "screen-venue"].filter((s) => s !== screen))
      expect(q(app, other), other).toBeNull();
  });

it("a Recover send whose answer is lost while the box kept the setup: Reconnect, finding it still claimed, draws the repair page, not Join or recover", async () => {
  const { box, options } = restartingBox();
  const { app } = await wipeFixture({
    ...options,
    intercept: (path: string) =>
      path.endsWith("/resolution/start-again")
        ? Promise.reject(new TypeError("Failed to fetch"))
        : options.intercept(path),
  });
  await sendWipe(app, "recover");
  expect(box.wiped).toBe(false);
  expect(formErrors(app)).toContain(
    "The box did not confirm the deletion. It is unclear whether the setup was deleted.",
  );
  await click(app, "reconnect-first");
  await expect.poll(() => q<WtButton>(app, "reconnect-first")?.disabled).toBe(false);
  await settled(app);
  expect(q(app, "screen-first-owner")).not.toBeNull();
  expect(q(app, "screen-role")).toBeNull();
});

it("a Recover send refused kept-records forgets the choice: a Reconnect that then finds no setup opens the venue screen", async () => {
  const { box, options } = restartingBox();
  const { app } = await wipeFixture({ ...options, startAgain: () => refusedCause("kept-records") });
  await sendWipe(app, "recover");
  box.wiped = true;
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-first-owner")).toBeNull();
  expect(q(app, "screen-venue")).not.toBeNull();
  expect(q(app, "screen-role")).toBeNull();
});

it("a Recover send refused setup.attempt_conflict forgets the choice: a Reconnect that then finds no setup opens the venue screen", async () => {
  const { box, options } = restartingBox();
  const { app } = await wipeFixture({
    ...options,
    startAgain: () =>
      Response.json({ error: { code: "setup.attempt_conflict", params: {} } }, { status: 409 }),
  });
  await sendWipe(app, "recover");
  expect(formErrors(app)).toContain(t.heldChanged);
  box.wiped = true;
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-first-owner")).toBeNull();
  expect(q(app, "screen-venue")).not.toBeNull();
  expect(q(app, "screen-role")).toBeNull();
});

it("from Join or recover, Restore from backup opens the fresh-box restore screen, and nothing went to the old recovery's routes", async () => {
  const { options } = restartingBox();
  const { app, requests } = await wipeFixture(options);
  await confirmWipe(app, "recover");
  expect(oldRecoveryRequests(requests)).toEqual([]);
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-role")).not.toBeNull();
  const role = q<LitElement>(app, "screen-role")!;
  await role.updateComplete;
  const choose = role.shadowRoot!.querySelector<WtChoiceRow>("[data-test=choose-restore]")!;
  await userEvent.click(choose.shadowRoot!.querySelector("button")!);
  await expect.poll(() => q(app, "screen-restore")).not.toBeNull();
  expect(oldRecoveryRequests(requests)).toEqual([]);
});

it("a Reconnect that finds the setup claimed and then cannot read it still forgets the choice", async () => {
  const { box, options } = restartingBox();
  const { app } = await wipeFixture(options);
  await confirmWipe(app, "recover");
  box.claimedAgain = true;
  box.inspectionDown = true;
  await click(app, "reconnect-first");
  await expect.poll(() => q<WtButton>(app, "reconnect-first")?.disabled).toBe(false);
  await settled(app);
  expect(app.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent).toContain(
    "This page could not check the setup status.",
  );
  expect(q(app, "screen-role")).toBeNull();
  box.claimedAgain = false;
  box.inspectionDown = false;
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-first-owner")).toBeNull();
  expect(q(app, "screen-venue")).not.toBeNull();
});

/** From the setup choice screen, a Live venue whose offerings read fails, then Reconnect. */
async function failedOfferingReconnect(app: SetupApp, box: { offeringsDown: boolean }) {
  await expect.poll(() => q(app, "screen-mode")).not.toBeNull();
  const emit = (name: string, detail?: unknown) =>
    app
      .shadowRoot!.querySelector("main")!
      .dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  box.offeringsDown = true;
  emit("setup-patch", { patch: { mode: "live", venue } });
  emit("setup-goto", { screen: "venue" });
  await expect.poll(() => q(app, "screen-venue")).not.toBeNull();
  emit("setup-advance");
  await expect.poll(() => q(app, "reconnect-first")).not.toBeNull();
  await settled(app);
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-first-owner")).toBeNull();
}

it("the choice is used once: after Start again's landing, a Reconnect after a failed offering opens the venue screen", async () => {
  const { box, options } = restartingBox();
  const { app } = await wipeFixture(options);
  await confirmWipe(app, "start-again");
  await click(app, "reconnect-first");
  await failedOfferingReconnect(app, box);
  expect(q(app, "screen-venue")).not.toBeNull();
  expect(q(app, "screen-mode")).toBeNull();
});

it("taking the page off the screen forgets the choice: put back, Reconnect opens the venue screen", async () => {
  const { options } = restartingBox();
  const { app } = await wipeFixture(options);
  await confirmWipe(app, "recover");
  const host = app.parentElement!;
  app.remove();
  host.append(app);
  await expect.poll(() => q(app, "reconnect-first")).not.toBeNull();
  await settled(app);
  expect(formErrors(app).filter(Boolean)).toEqual([]);
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-first-owner")).toBeNull();
  expect(q(app, "screen-venue")).not.toBeNull();
  expect(q(app, "screen-role")).toBeNull();
});

it("after setup.start_again_incomplete, a Reconnect that finds the setup claimed again forgets the choice", async () => {
  const { box, options } = restartingBox();
  const { app } = await wipeFixture({
    ...options,
    startAgain: () => {
      box.wiped = true;
      return Response.json(
        { error: { code: "setup.start_again_incomplete", params: {} } },
        { status: 409 },
      );
    },
  });
  await click(app, "recover-backup");
  await expect.poll(() => q(app, "retire-confirmed")).not.toBeNull();
  await userEvent.click(tick(app));
  await click(app, "confirm-recover");
  await expect
    .poll(() => formErrors(app))
    .toContain(shellEn["shell.first_setup.start_again_incomplete"]);
  await settled(app);
  box.claimedAgain = true;
  await click(app, "reconnect-first");
  await expect.poll(() => q<WtButton>(app, "reconnect-first")?.disabled).toBe(false);
  await settled(app);
  expect(q(app, "screen-role")).toBeNull();
  box.claimedAgain = false;
  await click(app, "reconnect-first");
  await expect.poll(() => q(app, "screen-first-owner")).toBeNull();
  expect(q(app, "screen-venue")).not.toBeNull();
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
  api.restore.mockRejectedValueOnce({
    code: "restore.stream_source_live",
    params: { lastChangeAt: new Date(2026, 9, 18, 12, 41).toISOString() },
  });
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
  await expect.poll(() => api.restore.mock.calls.length).toBe(2);
  expect(api.restore.mock.calls.map((call) => call[3])).toEqual([false, true]);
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
  expect(api.restore.mock.calls.map((call) => call[3])).toEqual([false, true]);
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
  expect(checkTicks(check)).toEqual([false, false, false]);
  expect(await checkBottom(check)).toBe(say("shell.restore.copy_changed"));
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
    expect(checkTicks(check)).toEqual([false, false, false]);
    expect(root.querySelector("[data-test=successor-gone]")).toBeNull();
    await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
    expect(await checkBottom(check)).toBe("The backup file changed after you reviewed it.");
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
  expect(checkTicks(swapped)).toEqual([false, false, false]);
  expect(await checkBottom(swapped)).toBe(say("shell.restore.copy_changed"));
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
  enterBucket(form);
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
    api.restoreFromBucket.mockRejectedValueOnce(refusal);
    await confirmCheckPage(form);
    const check = await returnedLocationCheck(app, form);
    expect(checkTicks(check)).toEqual([true, true, true]);
    expect(inPage(check, "old-box-heading")).not.toBeNull();
    // The second Review only skips its own check; the restore's answer is still the person's.
    expect(api.previewBucketRestore.mock.calls.map(([, skip]) => skip)).toEqual([false, true]);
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
    await expect.poll(() => api.restoreFromBucket.mock.calls.length).toBe(2);
    const [first, second] = bucketSends(api);
    expect([first!.oldBoxGone, second!.oldBoxGone]).toEqual([false, true]);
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
  expect(checkTicks(check)).toEqual([false, false, false]);
  expect(inPage(check, "old-box-heading")).toBeNull();
  expect(await checkBottom(check)).toBe("The backup changed after you reviewed it.");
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
  const question = () => form.shadowRoot!.querySelector<HTMLElement>("[data-test=old-box-gone]");
  await expect.poll(question).not.toBeNull();
  question()!.click();
  await form.updateComplete;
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
    const { app, form, api } = await answerBeforeReview();
    if (stage === "countdown")
      api.prepareRecovery.mockRejectedValueOnce({ code: "restore.copy_changed" });
    else
      api.restoreFromBucket.mockRejectedValueOnce(
        stage === "send"
          ? { code: "restore.copy_changed" }
          : { code: "restore.stream_venue_unconfirmed", params: { taxId: "B12345674" } },
      );
    await confirmCheckPage(form);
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
      form.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
      await expect.poll(() => locationCheck(app)).not.toBeNull();
      inPage(locationCheck(app)!, "back")!.click();
      await expect.poll(() => form.shadowRoot!.querySelector("[data-test=review]")).not.toBeNull();
    } else {
      api.restoreFromBucket.mockRejectedValueOnce({ code: "sif.allocation_invalid", params: {} });
      await confirmCheckPage(form);
    }
    api.previewBucketRestore.mockImplementation(async () =>
      structuredClone({ ...RESTORABLE_PREVIEW, sourceId: "another-copy" }),
    );
    if (route === "Back")
      form.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
    await expect.poll(() => locationCheck(app)?.preview?.sourceId).toBe("another-copy");
    const check = locationCheck(app)!;
    expect.soft(check.shadowRoot!.querySelector("dl.details")!.textContent).toContain("Unknown");
    await confirmFreshCopy(check);
    await expect.poll(() => bucketSends(api).length).toBe(route === "Back" ? 1 : 2);
    expect(bucketSends(api).at(-1)!.oldBoxGone).toBe(false);
  },
);

it("an old-box answer given before Review outlives a send refused for another reason", async () => {
  const { app, form, api } = await answerBeforeReview();
  api.restoreFromBucket.mockRejectedValueOnce({ code: "sif.allocation_invalid", params: {} });
  await confirmCheckPage(form);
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
    api.restoreFromCloud.mockRejectedValueOnce(refusal);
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
    await expect.poll(() => api.restoreFromCloud.mock.calls.length).toBe(2);
    expect(api.restoreFromCloud.mock.calls.map((call) => call.slice(0, 3))).toEqual([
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
  expect(checkTicks(check)).toEqual([false, false, false]);
  expect(inPage(check, "old-box-heading")).toBeNull();
  expect(await checkBottom(check)).toBe("The backup changed after you reviewed it.");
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

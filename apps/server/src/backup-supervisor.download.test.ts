import { recordSale } from "@waitron/core";
import {
  invoiceSeries,
  openVenueDatabase,
  sales,
  withNodeTransaction,
  withTransaction,
} from "@waitron/db";
import { VerifactuBackend } from "@waitron/fiscal-verifactu/src/backend.js";
import {
  saleInput,
  steadyClock,
  storedRecord,
} from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { readNodeModeRow, setPrimaryRoleTx } from "@waitron/node-db";
import { decodeMasterKeyCode, seriesId } from "@waitron/shared";
import { and, eq, isNull, sql } from "drizzle-orm";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import * as fs from "node:fs/promises";
import { EventEmitter, once } from "node:events";

import { backupRequest } from "./testing/recovery-backup.js";
import { expect, it, vi } from "vitest";
import { agreeInternet, clock, host, key, node, root, suite } from "../test/hour-recovery-host.js";
import { hashPassword } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { DatabaseSync } from "node:sqlite";
import { holdVenueElsewhere } from "./testing/venue-held-elsewhere.js";
import { recoveryApp } from "./recovery-surface.js";
import * as placement from "./start-failure-box.js";
import { FRESH, writeRecoveryState } from "./recovery-state.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import { backupOffer } from "./recovery-backup-page.js";
import { makeRecoveryBackup } from "./recovery-backup.js";
import {
  appendOnlyTriggerFaults,
  NODE_FILE,
  VENUE_FILE,
  BACKUP_DOWNLOAD_DIR,
} from "@waitron/store";
import { seedModuleSettings } from "../test/module-settings.js";
import { replaceBackupSettings } from "./backup-env-writer.js";
import { createStagingTurn } from "./backup-staging-turn.js";
import { BackupSupervisor } from "./backup-supervisor.js";
import { ALL_MODULES } from "./modules.js";
import { createSelectedRecoveryPreparation } from "./recovery-preparation.js";
import { previewRecoveryArchive } from "./recovery-backup-preview.js";
import { restoreFromArtifactFile } from "./restore.js";
import { receiveSetupArchive } from "./setup-archive-upload.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import { backupKeyEnv, heldBackupKey } from "./testing/backup-key.js";
import { TRADING_BOOT_KEY_ENV } from "./testing/boot-trading-fixture.js";
import { recoverySelectPastWaits } from "./testing/hour-test-clock.js";
import { WRONG_MASTER_KEY } from "./testing/master-key.js";
import { formatEnvFile } from "./env-file.js";

vi.mock("node:fs/promises", { spy: true });
const sources = ["shutdown", "dashboard", "after retry", "before alteration", "altered", "missing"];
it.each(sources)("restores all from the %s download", async (from) => {
  const f = await host();
  await seedModuleSettings(suite.db, { "fiscal-none": false });
  const [standard] = await suite.db
    .select({ id: invoiceSeries.id })
    .from(invoiceSeries)
    .where(and(eq(invoiceSeries.purpose, "standard"), isNull(invoiceSeries.retiredAt)));
  const saleClock = {
    ...steadyClock,
    now: () => ({ ...steadyClock.now(), instant: new Date(clock.wall()) }),
  };
  const backend = new VerifactuBackend({
    db: suite.db,
    clock: saleClock,
    environment: "preproduction",
    deploymentEnvironment: "preproduction",
  });
  const sale = await withTransaction(suite.db, (tx) =>
    recordSale(
      tx,
      backend,
      saleInput({ nodeId: node.nodeId, seriesId: seriesId(standard.id), clock: saleClock }),
    ),
  );
  const fiscal = await storedRecord(suite.db, sale.fiscal.recordId);
  expect(fiscal).toBeDefined();
  await withNodeTransaction(suite.node, (tx) => setPrimaryRoleTx(tx, node.nodeId, "adopt"));
  const source = join(root, "source-state");
  for (const file of RECOVERY_FILES) {
    const output = join(source, file);
    await mkdir(dirname(output), { recursive: true });
    const value =
      file === "secrets.env"
        ? formatEnvFile(TRADING_BOOT_KEY_ENV)
        : file === "trading.env"
          ? formatEnvFile({ WAITRON_NODE_ID: node.nodeId, WAITRON_ENV: "preproduction" })
          : "Synthetic recovery fixture";
    await writeFile(output, value);
  }
  const held = heldBackupKey(decodeMasterKeyCode(key.secret));
  await replaceBackupSettings(source, backupKeyEnv(held));
  const venueFile = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
  const stopped = from !== "dashboard" && from !== "shutdown";
  const venueDir = stopped ? join(root, "stopped") : dirname(venueFile);
  const files = [join(venueDir, VENUE_FILE), join(venueDir, NODE_FILE)];
  const contents = () => Promise.all(files.map((file) => readFile(file)));
  function changeProtection(alter: boolean) {
    const db = new DatabaseSync(files[0]!);
    try {
      db.exec("drop trigger sales_append_only_delete");
      if (alter)
        db.exec(
          "create trigger sales_append_only_delete before delete on sales begin select raise(abort, 'changed'); end",
        );
    } finally {
      db.close();
    }
  }
  if (stopped) {
    await seedPersons(suite.db, {
      displayName: "Administrator",
      role: "admin",
      passwordHash: hashPassword("right"),
    });
    await mkdir(venueDir);
    await suite.db.archiveTo(files[0]!);
    await suite.node.archiveTo(files[1]!);
    if (from === "missing" || from === "altered") changeProtection(from === "altered");
  }
  const before = stopped ? await contents() : undefined;
  const supervisor = new BackupSupervisor({
    buildConfig: async () => undefined,
    readSingletonRole: () => "primary",
    venueDir,
    modules: ALL_MODULES,
    environment: "preproduction",
    stateDir: source,
    nodeId: node.nodeId,
    jitterSeed: "checked-download",
    readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
    log: () => {},
    stagingTurn: createStagingTurn(),
  });
  try {
    const attempt = new AbortController().signal;
    const dashboardDownload = async () => {
      const name = "dashboard.backup.enc";
      const path = join(root, name);
      const input = { attempt, key: held, downloadPath: path, spaceFloorBytes: 1 };
      expect(await supervisor.captureDownload(input)).toBe("made");
      return { name, path, bytes: (await stat(path)).size, remove: () => rm(path) };
    };
    const stoppedDownload = async () => {
      const files = { roots: { stateDir: source, venueDir }, baseEnv: {} };
      const make = () =>
        makeRecoveryBackup(
          files,
          attempt,
          () => {},
          key.secret,
          async () => {},
        );
      if (from === "before alteration") {
        const hold = await holdVenueElsewhere(venueDir);
        try {
          await expect(make()).rejects.toMatchObject({ code: "provisioning.database_in_use" });
        } finally {
          await hold.stop();
        }
      }
      if (from !== "missing") {
        const onRetry = vi.fn(async () => {});
        const saved = vi.fn();
        const failed = vi.fn();
        using place = vi.spyOn(placement, "readStartFailureBox");
        place.mockResolvedValueOnce({ is: "main", practice: false });
        const recovery = { ...FRESH, level: "recovery" as const, failures: 3 };
        await writeRecoveryState(source, recovery);
        const app = recoveryApp({
          state: {
            ...recovery,
            ...(from === "altered"
              ? {
                  lastErrorCode: "append_only.triggers_changed",
                  refused: true as const,
                  refusedTriggers: { missing: [], altered: ["sales_append_only_delete"] },
                }
              : from === "after retry"
                ? { lastErrorCode: "server.internal", triedAgain: true as const }
                : { lastErrorCode: "migrations.apply_failed" }),
          },
          box: files,
          failedStart: { ...files, onFinished: async () => {} },
          knownSecrets: NO_SECRETS,
          logDir: root,
          log: (_, event, fields) => {
            if (event === "recovery.backup_failed") failed(fields);
            if (event === "recovery.backup_saved") saved();
          },
          onRetry,
        });
        const typed = new URLSearchParams({ choice: "move", masterKey: key.secret });
        const start = async () => {
          const answer = await backupRequest(app, typed, { language: "gl-ES" });
          expect(answer.status).toBe(303);
          expect(answer.headers.get("location")).toBe("/?preparing&box-language=gl-ES");
          return answer.headers.get("set-cookie")!.split(";")[0]!;
        };
        const retryForm = 'action="/recovery-api/retry?';
        if (from === "after retry") {
          const before = await (await backupRequest(app, "?safe")).text();
          expect(before).toContain('id="safe-mode-password"');
          expect(before).not.toContain("Sales from now on");
          const offer = await (await backupRequest(app, "")).text();
          expect(offer).toContain(retryForm);
          expect(offer).toContain("Start in safe mode");
          expect(offer).not.toContain("Save a backup");
          await writeFile(join(source, "safe-mode.json"), JSON.stringify({ nodeId: node.nodeId }));
          const fallback = await (await backupRequest(app, "")).text();
          expect(fallback).not.toContain("Start in safe mode");
          expect(fallback).toContain("Save a backup");
          for (const table of ["sales", "persons", "master_keys"]) {
            const db = new DatabaseSync(join(venueDir, VENUE_FILE), { readOnly: true });
            const { rootpage } = db
              .prepare("SELECT rootpage FROM sqlite_schema WHERE name = ?")
              .get(table)!;
            db.close();
            const file = join(venueDir, VENUE_FILE);
            const original = await readFile(file);
            const broken = Buffer.from(original);
            broken[(Number(rootpage) - 1) * broken.readUInt16BE(16)] = 0;
            await writeFile(file, broken);
            const response = await backupRequest(app, typed);
            const cookie = response.headers.get("set-cookie")?.split(";")[0];
            const reason = "Waitron cannot read the data on this box, so no backup was saved.";
            const body = cookie
              ? await vi.waitFor(async () => {
                  const page = await (await backupRequest(app, "?preparing", { cookie })).text();
                  expect(page).not.toContain("Preparing the file");
                  return page;
                })
              : await response.text();
            expect(response.status).toBe(table === "master_keys" ? 409 : 303);
            expect(body).toContain(reason);
            expect(body).toMatch(/You need the master key[^]*Set up Waitron on another box/);
            expect(body).toMatch(
              /Set up Waitron on another box[\s\S]*Shut down this box and leave it off[\s\S]*<strong>Join or recover<\/strong>, then the live backup or, if there is none, the latest backup/,
            );
            expect(body).toContain("Sales made after the last backup may be lost.");
            expect(body).not.toContain('id="backup-password"');
            expect(body).not.toContain("Waitron tried again");
            expect(body).toMatch(
              /class="secondary">Try again[^]*<h2>Recover the restaurant on another box<\/h2>[^]*role="alert"/,
            );
            expect(body.indexOf(reason)).toBeGreaterThan(
              body.indexOf("Recover the restaurant on another box"),
            );
            expect
              .soft(body.indexOf(">Technical details<"))
              .toBeGreaterThan(body.indexOf("Sales made after the last backup may be lost."));
            expect((await readFile(file)).equals(broken)).toBe(true);
            await writeFile(file, original);
          }
          expect(failed.mock.calls).toEqual([
            [{ reason: "errcode 11" }],
            [{ reason: "errcode 11" }],
            [{ reason: "errcode 11" }],
          ]);
        }
        const stale = { cookie: await start() };
        expect((await backupRequest(app, "cancel", stale)).status).toBe(303);
        expect((await backupRequest(app, "progress", stale)).status).toBe(403);
        const lost = await (await backupRequest(app, "?preparing", stale)).text();
        expect.soft(lost).toContain("The backup file could not be prepared.");
        expect.soft(lost).toContain('id="backup-password"');
        expect.soft((await backupRequest(app, "cancel", stale)).headers.get("location")).toBe("/");
        const pause = new EventEmitter();
        const started = once(pause, "started");
        using capture = vi.spyOn(BackupSupervisor.prototype, "captureDownload");
        capture.mockImplementationOnce(async ({ attempt }) => {
          pause.emit("started", attempt);
          if (from !== "after retry")
            attempt.addEventListener("abort", () => pause.emit("release"), { once: true });
          await once(pause, "release");
          return "settings_changed";
        });
        await start();
        let cookie: string;
        const [firstAttempt] = (await started) as [AbortSignal];
        if (from === "after retry") {
          vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
          const stop = app.startRetry();
          vi.advanceTimersByTime(310_000);
          stop();
          vi.useRealTimers();
          expect.soft(onRetry).not.toHaveBeenCalled();
          using abort = vi.spyOn(AbortController.prototype, "abort");
          const presses = Promise.all([start(), start()]);
          try {
            await vi.waitFor(() => expect(abort.mock.calls.length).toBeGreaterThanOrEqual(2));
          } finally {
            pause.emit("release");
          }
          const [a, b] = await presses;
          cookie = (await backupRequest(app, "progress", { cookie: a })).ok ? a : b;
        } else cookie = await start().finally(() => pause.emit("release"));
        expect(firstAttempt.aborted).toBe(true);
        const result = async () => (await backupRequest(app, "?preparing", { cookie })).text();
        const progress = async () => (await backupRequest(app, "progress", { cookie })).json();
        await vi.waitFor(async () => expect(await progress()).toEqual({ status: "ready" }), {
          timeout: 5000,
        });
        expect(await result()).toContain("Preparing the file… Keep this page open.");
        expect((await backupRequest(app, "file", stale)).status).toBe(403);
        const opened = vi.mocked(fs.open).mockClear();
        expect((await backupRequest(app, "file", { cookie })).status).toBe(499);
        const first = await opened.mock.results[0]!.value;
        expect(first.fd).toBe(-1);
        const gone = new EventEmitter();
        const interrupted = await backupRequest(app, "file", { cookie, outgoing: gone });
        expect(interrupted.status).toBe(200);
        const second = await opened.mock.results[1]!.value;
        expect(second.fd).not.toBe(-1);
        // Keep the recovery host's date. The download expires an hour after it was made.
        const now = clock.wall();
        vi.useFakeTimers({ now, toFake: ["Date", "performance", "setTimeout", "clearTimeout"] });
        app.startRetry();
        gone.emit("close");
        await vi.waitFor(() => expect(second.fd).toBe(-1));
        expect(await progress()).toEqual({ status: "failed" });
        expect(await result()).toContain('id="backup-password"');
        expect(saved).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(from === "altered" ? 0 : 1);
        vi.advanceTimersByTime(240_000);
        await progress();
        vi.advanceTimersByTime(70_000);
        expect(onRetry).not.toHaveBeenCalled();
        const outgoing = new EventEmitter();
        const answer = await backupRequest(app, "file", { cookie, outgoing });
        expect(answer.status).toBe(200);
        const name = answer.headers.get("content-disposition")!.split('"')[1]!;
        const path = join(root, name);
        await writeFile(path, new Uint8Array(await answer.arrayBuffer()));
        expect(saved).not.toHaveBeenCalled();
        vi.advanceTimersByTime(3_700_000);
        expect.soft(onRetry).not.toHaveBeenCalled();
        expect.soft(await progress()).toEqual({ status: "making" });
        expect.soft(await result()).toContain("Preparing the file… Keep this page open.");
        expect(await result()).not.toContain("Save it again");
        const cancel = await backupRequest(app, "cancel", { cookie, language: "gl-ES" });
        expect.soft(cancel.status).toBe(303);
        expect.soft(cancel.headers.get("location")).toBe("/?box-language=gl-ES");
        outgoing.emit("finish");
        await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
        vi.advanceTimersByTime(600_000);
        expect(onRetry).not.toHaveBeenCalled();
        expect(await (await backupRequest(app, "")).text()).not.toContain(retryForm);
        expect(await (await app.request("/")).text()).not.toContain(retryForm);
        vi.advanceTimersByTime(600_000);
        expect(onRetry).not.toHaveBeenCalled();
        expect((await app.request("/recovery-api/retry", { method: "POST" })).status).toBe(409);
        expect(onRetry).not.toHaveBeenCalled();
        vi.useFakeTimers({ now: clock.wall(), toFake: ["Date", "performance"] });
        await vi.waitFor(async () => expect(await progress()).toEqual({ status: "saved" }));
        await vi.waitFor(async () =>
          expect(await readdir(join(source, BACKUP_DOWNLOAD_DIR))).toEqual([]),
        );
        if (from === "after retry") {
          const form = await (await backupRequest(app, "?safe")).text();
          expect(form).not.toContain('id="safe-mode-password"');
          expect(form).not.toContain("Sales from now on");
        }
        const done = await result();
        expect(done).toContain(`<span class="file">${name}</span>`);
        expect(done).toContain("Save it again");
        const visible = done.split('<article id="guide" hidden')[0]!;
        expect
          .soft(visible.indexOf(">Technical details<"))
          .toBeGreaterThan(
            Math.max(visible.indexOf("Save it again"), visible.lastIndexOf("</ol>")),
          );
        expect(done.includes("then the backup you saved")).toBe(from === "after retry");
        expect(
          done.includes("then a backup made before Waitron stopped, not the live backup."),
        ).toBe(from === "altered");
        expect(done.includes("Another box cannot start from this backup")).toBe(from === "altered");
        expect(done.includes("Sales made after the last backup may be lost.")).toBe(
          from === "altered",
        );
        if (from === "after retry") {
          expect(done).toMatch(
            /Save it again[^]*Set up Waitron on another box\.[^]*Shut down this box and leave it off\.[^]*On this device, open the other box/,
          );
          expect(done).toContain("<strong>Join or recover</strong>, then the backup you saved.");
          expect(done).not.toContain("New sales on it");
          expect(done).not.toContain("The backup you save here");
        }
        if (from === "before alteration") {
          expect(done).toContain("Keep it safe: it may be the only backup with the latest sales.");
          expect(done.indexOf("Save it again")).toBeLessThan(
            done.indexOf("The restaurant&#39;s data is still on this box."),
          );
        }
        if (from === "after retry") {
          const link = (page: string, label: string) => {
            const href = page.match(new RegExp('href="/(\\?[^"]+)">' + label + "</a>"))![1]!;
            return href.replaceAll("&amp;", "&") as `?${string}`;
          };
          const again = await backupRequest(app, link(done, "Save it again"), { cookie });
          const keyPage = await again.text();
          expect(keyPage).toContain('id="backup-password"');
          const back = link(keyPage, "Cancel");
          const returned = await (await backupRequest(app, back, { cookie })).text();
          const details = done.match(/<span class="file">[^<]+<\/span>[^<]+/)![0];
          expect(returned).toContain(details);
          expect(returned).toContain("Save it again");
          const first = await (await backupRequest(app, back)).text();
          expect(first).not.toContain(name);
          expect(first).not.toContain('id="backup-password"');
        }
        const other = await backupRequest(app, "?preparing");
        expect(await other.text()).not.toContain("Save it again");
        expect((await backupRequest(app, "file", { cookie, outgoing })).status).toBe(409);
        return {
          name,
          path,
          bytes: Number(answer.headers.get("content-length")),
          remove: () => rm(path),
        };
      }
      const download = await make();
      const view = download.view();
      expect(view).toMatchObject({ status: "ready" });
      if (view.status !== "ready") throw new Error(view.status);
      const { name, bytes, id } = view;
      return {
        name,
        bytes,
        path: join(source, BACKUP_DOWNLOAD_DIR, id, name),
        remove: () => download.remove(id),
      };
    };
    const archive = stopped
      ? await stoppedDownload()
      : from === "shutdown"
        ? await supervisor.runForShutdownDownload(attempt, held, null)
        : await dashboardDownload();
    try {
      if (before) {
        const after = await contents();
        expect(after.map((file, i) => file.equals(before[i]!))).toEqual([true, true]);
      }
      if (from === "before alteration") changeProtection(true);
      const bytes = await readFile(archive.path);
      expect(archive.bytes).toBe(bytes.byteLength);
      expect(archive.name).toMatch(/\.backup\.enc$/);
      const stagingDir = join(root, "upload-staging");
      const upload = await receiveSetupArchive(
        new Request("https://setup.test/restore", { method: "POST", body: new Uint8Array(bytes) }),
        stagingDir,
      );
      try {
        const restore = {
          ...f.roots,
          artifactPath: upload.artifactPath,
          recoveryKey: held.key,
          masterKey: key.secret,
          stagingDir,
          migrationsRoot: null,
          modules: ALL_MODULES,
          environment: "preproduction" as const,
          log: () => {},
        };
        await expect(
          previewRecoveryArchive({
            ...restore,
            recoveryKey: heldBackupKey(decodeMasterKeyCode(WRONG_MASTER_KEY)).key,
            masterKey: WRONG_MASTER_KEY,
          }),
        ).rejects.toMatchObject({ code: "recovery.passphrase_invalid" });
        const selected = await previewRecoveryArchive(restore);
        const { readRecoveryFacts: omitted, ...options } = f.options;
        void omitted;
        const recovery = createSelectedRecoveryPreparation({
          ...options,
          ...restore,
          selected,
          binding: { ...options.binding, sourceId: selected.sourceId },
          readIsolation: async () => ({
            oldMachineAbsent: false,
            oldMachineOffline: true,
            noParallelRecovery: true,
          }),
        });
        agreeInternet();
        const prepared = (await recoverySelectPastWaits(clock, recovery, { onBox: false })) as {
          input: unknown;
        };
        await restoreFromArtifactFile({
          ...restore,
          modules: recovery.modules,
          withModuleOperations: recovery.runner(prepared.input),
        });
      } finally {
        await upload.dispose();
      }
      const restored = await openVenueDatabase(f.roots.venueDir);
      try {
        expect(
          await restored.venue
            .select({ id: sales.id })
            .from(sales)
            .where(eq(sales.id, sale.saleId)),
        ).toEqual([{ id: sale.saleId }]);
        expect(appendOnlyTriggerFaults(restored.venue, ["sales"])).toEqual({
          missing: [],
          altered: from === "altered" ? ["sales_append_only_delete"] : [],
        });
        expect(await storedRecord(restored.venue, sale.fiscal.recordId)).toEqual(fiscal);
        expect(await readNodeModeRow(restored.node, node.nodeId)).toEqual({
          mode: "primary",
          singletonRole: "primary",
        });
      } finally {
        await restored.close();
      }
    } finally {
      await archive.remove();
    }
    if (from === "shutdown") expect(await readdir(join(source, "scratch", "restore"))).toEqual([]);
  } finally {
    await supervisor.stop();
  }
});

it.each([
  [412345678, "412 MB (393 MB on some devices)"],
  [2147483648, "2.1 GB (2 GB on some devices)"],
] as const)("shows both device sizes for %i sent bytes", (bytes, size) => {
  const name = "waitron-20261229T201500Z-box-copy.backup.enc";
  const page = backupOffer("en-GB", FRESH, "", "", "", "", { name, bytes });
  expect(page.body).toContain(`<span class="file">${name}</span>${size}`);
});

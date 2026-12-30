import * as fs from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import {
  assertCopyHoldsVenue,
  changeSinceCopy,
  copyStoppedTree,
  restoreStoppedTree,
} from "./copy.mjs";

// The Node-only host uses the default layout; the nested-lock test reads the store constants.
// `start-reports.json` stays too: it tells Waitron Cloud why the version going back did not start.
// So does `pair-store`: a spare went on receiving the main box's sales in it.
const RETAINED_PATHS = ["recovery.lock", "venue/venue.lock", "start-reports.json", "pair-store"];

export async function syncDirectory(path) {
  const handle = await fs.open(path, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

// The host runtime is installed without workspace packages; this writer stays Node-only.
/** With `owner`, the folder is that owner's, who may have left a link under the temporary name. */
export async function writeFileDurable(path, value, owner) {
  const temporary = `${path}.tmp`;
  if (owner) await fs.rm(temporary, { force: true });
  const handle = await fs.open(temporary, owner ? "wx" : "w", 0o600);
  try {
    if (owner) await handle.chown(owner.uid, owner.gid);
    await handle.writeFile(typeof value === "string" ? value : JSON.stringify(value) + "\n");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(temporary, path);
  await syncDirectory(dirname(path));
}

const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const failureText = (error) => String(error?.message ?? error);

function validateInputs({ mode, paths }) {
  if (
    !["manual", "automatic"].includes(mode) ||
    !Array.isArray(paths) ||
    paths.length === 0 ||
    !paths.every((path) => typeof path === "string" && isAbsolute(path))
  )
    throw new Error("invalid upgrade marker");
}

function validateMarker(marker) {
  if (!object(marker)) throw new Error("invalid upgrade marker");
  validateInputs(marker);
  if (
    !["copying", "candidate", "awaiting-choice", "restoring", "committed"].includes(marker.phase) ||
    typeof marker.copied !== "boolean" ||
    !["old", "candidate"].every(
      (key) =>
        object(marker.images?.[key]) &&
        Object.keys(marker.images[key]).length > 0 &&
        Object.values(marker.images[key]).every((id) => typeof id === "string" && id.length > 0),
    ) ||
    (marker.phase === "candidate" && !marker.copied) ||
    (marker.phase === "committed" && !["old", "candidate"].includes(marker.target))
  )
    throw new Error("invalid upgrade marker");
}

export async function upgradeStatus(directory) {
  let marker;
  try {
    marker = JSON.parse(await fs.readFile(join(directory, "attempt.json"), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  validateMarker(marker);
  return marker;
}

async function record(directory, marker) {
  validateMarker(marker);
  await writeFileDurable(join(directory, "attempt.json"), marker);
  return marker;
}

// packages/store/src/state-layout.ts's IDENTITY_CHANGE_FILE; apps/server/src/identity-change-note.ts
// reads this name and the note's shape.
export const IDENTITY_CHANGE_FILE = "identity-change.json";

/** The note saved with an attempt that changes the producer; `null` for any other attempt. */
export async function savedIdentityNote(directory) {
  try {
    return await fs.readFile(join(directory, IDENTITY_CHANGE_FILE), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export const checksPassed = (checks) =>
  Array.isArray(checks) && checks.length > 0 && checks.every((check) => check.ok === true);

export const upgradeResultPath = (boxDirectory) => `${boxDirectory}.upgrade-result.json`;
export const upgradeWaitingPath = (boxDirectory) => `${boxDirectory}.upgrade-waiting.json`;

export function offeredUpgradeOutcome(marker) {
  if (marker.target === "candidate") return "upgraded";
  return marker.restored === true ? "rolled-back" : "deferred-at-stop";
}

/** Closing failed or could not be confirmed, so an offered version counts as one that went back. */
export class FailedShutdown extends Error {}

async function saveOfferedResult(directory, marker, resultPath) {
  const status = offeredUpgradeOutcome(marker);
  if (
    marker.mode === "manual" &&
    (!marker.restored || !marker.copied || marker.versions?.toVersion.includes("-"))
  )
    return marker;
  if (resultPath === undefined || marker.versions === undefined || status === "deferred-at-stop")
    return marker;
  try {
    if (marker.finishedAt === undefined)
      marker = await record(directory, { ...marker, finishedAt: new Date().toISOString() });
    const { fromVersion, toVersion } = marker.versions;
    await writeFileDurable(resultPath, {
      attemptId: basename(directory),
      finishedAt: marker.finishedAt,
      fromVersion,
      toVersion,
      status,
      ...(status === "upgraded" && marker.serverNotOpened && { notOpened: true }),
      ...(marker.reason && { reason: marker.reason }),
    });
  } catch (error) {
    process.stderr.write(`could not save offered upgrade result: ${failureText(error)}\n`);
  }
  return marker;
}

/** From the saved `finishedAt` on, no copy is put back. */
async function openOrGoBack(directory, host, marker, resultPath) {
  const candidate = marker.images.candidate;
  let opened = await host.open(candidate, marker.main);
  if (opened === false) return marker;
  if (marker.mode === "manual" && opened.includes("spare")) {
    // A person chose this moment, so the spare's silence puts nothing back; `waitron.sh` says it.
    marker = { ...marker, waitsForSpare: true };
    opened = opened.filter((part) => part !== "spare");
  }
  if (opened.length > 0) {
    const serverNotOpened =
      opened.includes("stopped") ||
      opened.includes("spare") ||
      (opened.includes("app") && marker.unhealthyBefore.every((part) => part === "print-agent"));
    if (serverNotOpened) marker = { ...marker, serverNotOpened };
    await record(directory, marker).catch(() => {}); // The start matters more.
    const written = () =>
      changeSinceCopy(marker.paths[0], join(directory, "copies", "0")).catch(failureText);
    let notOpened =
      !marker.unhealthyBefore.includes("stopped") &&
      (opened.includes("stopped") || opened.some((part) => !marker.unhealthyBefore.includes(part)))
        ? await written()
        : `already not healthy before the upgrade: ${opened.join(", ")}`;
    if (notOpened === null) {
      await host.halt();
      notOpened = await written();
    }
    if (notOpened === null) {
      marker = { ...marker, failure: `the new version did not open (${opened.join(", ")})` };
      if (opened.every((part) => [...marker.unhealthyBefore, "spare"].includes(part)))
        marker.reason = "spare"; // Until `reopen` has asked the old version.
      return restore(directory, host, marker, resultPath);
    }
    marker = { ...marker, notOpened, failedParts: opened };
  }
  // Before the save: if that fails, the normal restart rules are already back.
  await host.start(candidate);
  marker = await record(directory, { ...marker, finishedAt: new Date().toISOString() });
  return reopen(directory, host, marker, resultPath);
}

async function reopen(directory, host, marker, resultPath) {
  const decides = marker.unhealthyBefore !== undefined;
  const chosen = marker.target === "candidate";
  if (decides && chosen && marker.finishedAt === undefined)
    return openOrGoBack(directory, host, marker, resultPath);
  // Once decided, the box keeps that version whether or not it opens. A server that was not healthy
  // before may never be, and waiting for it would keep the attempt.
  const unhealthy = decides && marker.unhealthyBefore.some((part) => part !== "print-agent");
  const resume = decides && (chosen || marker.restored || unhealthy) ? host.start : host.resume;
  // Pre-Docker recovery returns false until the selected image can reopen the venue.
  if ((await resume(marker.images[marker.target])) === false) return marker;
  // Only the spare's silence lets the new version be tried again.
  if (marker.reason && marker.finishedAt === undefined && !(await host.oldWaitsForSpare()))
    marker = { ...marker, reason: "version" };
  marker = await saveOfferedResult(directory, marker, resultPath);
  await fs.rm(join(directory, "copies"), { recursive: true, force: true });
  await syncDirectory(directory);
  await host.cleanup(marker.images);
  return marker;
}

async function commit(directory, host, marker, target, resultPath) {
  const completed = await record(directory, { ...marker, phase: "committed", target });
  return reopen(directory, host, completed, resultPath);
}

async function checkedCopies(directory, marker) {
  const copies = marker.paths.map((_, index) => join(directory, "copies", String(index)));
  if (marker.copied) {
    // Before the stop: when a restore starts again, the stop reads the copy too, and can refuse
    // without naming the file.
    for (const copy of copies) await fs.lstat(copy);
    await assertCopyHoldsVenue(marker.paths[0], copies[0]);
  }
  return copies;
}

async function restore(directory, host, marker, resultPath) {
  const copies = await checkedCopies(directory, marker);
  await host.stop();
  marker = await record(directory, { ...marker, phase: "restoring" });
  if (marker.copied) {
    for (const [index, path] of marker.paths.entries()) {
      await restoreStoppedTree(copies[index], path, RETAINED_PATHS);
    }
  }
  return commit(directory, host, { ...marker, restored: true }, "old", resultPath);
}

/**
 * The caller holds the host upgrade lock for apply/recovery. prepareImages pins old images
 * before pulling and returns exact old/candidate IDs; stop verifies every writer drained.
 * installCandidate/checkCandidate stay contained; resume uses ordinary boot's fiscal guards
 * and tolerates repetition after an interrupted cleanup. New attempts also use open
 * (one start, answering the parts that are not healthy), halt (stop and lock), start
 * (without waiting) and oldWaitsForSpare (after going back, asks the old version).
 * The host owns the fixed volume/config inventory and its free-space check before this call.
 * It supplies a fresh attempt directory and the default state-volume layout.
 */
export async function applyUpgrade({ directory, paths, mode, host, versions, resultPath }) {
  if (!["manual", "automatic"].includes(mode)) throw new Error("invalid upgrade mode");
  validateInputs({ mode, paths });
  await fs.mkdir(directory, { mode: 0o700 });
  await syncDirectory(dirname(directory));
  let images, unhealthyBefore, hasVenue, spare, main, marker;
  try {
    ({ unhealthyBefore, hasVenue, spare, main, ...images } = await host.prepareImages());
    validateMarker({ mode, paths, images, phase: "copying", copied: false });
    marker = await record(directory, {
      mode,
      phase: "copying",
      copied: false,
      paths,
      images,
      checks: null,
      failure: null,
      unhealthyBefore,
      hasVenue,
      spare,
      main,
      ...(versions === undefined ? {} : { versions }),
    });
    await host.checkBackupPermission?.();
  } catch (error) {
    // Stop follows the first marker; only that marker's own files are removed on abort.
    for (const file of ["attempt.json.tmp", "attempt.json"])
      await fs.rm(join(directory, file), { force: true });
    await fs.rmdir(directory);
    await syncDirectory(dirname(directory));
    await host.abortPreparation();
    throw error;
  }
  try {
    await host.stop();
  } catch (error) {
    marker = { ...marker, failure: failureText(error) };
    if (error instanceof FailedShutdown) marker = { ...marker, restored: true };
    return commit(directory, host, marker, "old", resultPath);
  }
  try {
    await fs.mkdir(join(directory, "copies"), { mode: 0o700 });
    for (const [index, path] of paths.entries()) {
      await copyStoppedTree(path, join(directory, "copies", String(index)));
    }
    // While `copied` is still false: a copy that fails this is never put back.
    await assertCopyHoldsVenue(paths[0], join(directory, "copies", "0"));
    marker = await record(directory, { ...marker, phase: "candidate", copied: true });
    await host.installCandidate(images.candidate);
    const checks = await host.checkCandidate();
    marker = { ...marker, checks };
    if (!checksPassed(checks)) throw new Error("candidate checks failed");
  } catch (error) {
    marker = await record(directory, {
      ...marker,
      phase: "awaiting-choice",
      failure: failureText(error),
    });
    return mode === "automatic" || hasVenue ? restore(directory, host, marker, resultPath) : marker;
  }
  return commit(directory, host, marker, "candidate", resultPath);
}

export async function recoverUpgrade({ directory, host, choice, confirmKeep, resultPath }) {
  let marker = await upgradeStatus(directory);
  if (marker === null) {
    try {
      await fs.rm(join(directory, "attempt.json.tmp"), { force: true });
      await fs.rmdir(directory);
      await syncDirectory(dirname(directory));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    return null;
  }
  if (marker.phase === "committed") return reopen(directory, host, marker, resultPath);
  if (["copying", "candidate"].includes(marker.phase)) {
    marker = await record(directory, {
      ...marker,
      phase: "awaiting-choice",
      failure: "checks interrupted",
    });
  }
  if (marker.hasVenue && choice === undefined) choice = "restore";
  if (marker.phase === "restoring" || choice === "restore" || marker.mode === "automatic") {
    return restore(directory, host, marker, resultPath);
  }
  if (choice === "keep") {
    if (!marker.copied) throw new Error("candidate was not installed");
    if ((await savedIdentityNote(directory)) !== null)
      throw new Error(
        "This upgrade changes the software producer, so it cannot be kept. " +
          "Run `waitron.sh restore` to put the previous version back, then try the upgrade again.",
      );
    if (marker.hasVenue) {
      const usable = await checkedCopies(directory, marker).catch(() => null);
      if (usable) throw new Error("The old version can be restored.");
      if (!(await confirmKeep())) throw new Error("Keep was not confirmed.");
    }
    await host.stop();
    await host.installCandidate(marker.images.candidate);
    // Keep is the decision, even if the new version fails to open.
    marker.finishedAt = new Date().toISOString();
    return commit(directory, host, marker, "candidate", resultPath);
  }
  if (choice !== undefined) throw new Error("invalid upgrade choice");
  await host.stop();
  return marker;
}

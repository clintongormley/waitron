import { performance } from "node:perf_hooks";
import { createInterface } from "node:readline";
import * as fs from "node:fs/promises";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  OfferedUpgradeDeferred,
  checkInstalledUpgradeQuiet,
  createUpgradeHost,
  installedBoxId,
  releaseHeld,
  installedVenueTimeZone,
  recoverInstalledUpgrade,
  mainBoxTurn,
  spareNotReady,
  spareVersion,
} from "./host.mjs";
import {
  applyUpgrade,
  offeredUpgradeOutcome,
  upgradeResultPath,
  upgradeStatus,
  upgradeWaitingPath,
  writeFileDurable,
} from "./transaction.mjs";
import { checkUpgradeCandidate, removeUpgradeCheckContainers } from "./candidate.mjs";

const execute = promisify(execFile);
const require = createRequire(import.meta.url);
const command = (file, args, input, options = {}) => {
  const result = execute(file, args, { maxBuffer: 4 * 1024 * 1024, ...options });
  if (input !== undefined) result.child.stdin.end(input);
  return result;
};

async function pending(boxDirectory) {
  let entries;
  try {
    entries = await fs.readdir(`${boxDirectory}.upgrades`);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (entries.length > 1) throw new Error("multiple upgrade attempts; inspect host status");
  if (entries.length === 0) return null;
  const directory = join(`${boxDirectory}.upgrades`, entries[0]);
  const marker = await upgradeStatus(directory);
  if (marker === null && (await fs.readdir(directory)).some((name) => name !== "attempt.json.tmp"))
    throw new Error("upgrade attempt has no readable marker; retain it for inspection");
  return { directory, marker };
}

const offerVerb = "check-upgrade-offer";
const offeredCheckVerb = "check-offered-upgrade";
const offeredApplyVerb = "apply-offered-upgrade";
const windowVerb = "check-upgrade-window";
const permissionVerb = "upgrade-permission";
const readSettingsVerb = "read-upgrade-settings";
const saveSettingsVerb = "save-upgrade-settings";
const defaultSettings = { version: 1, revision: 0, automatic: true, start: "03:00", end: "05:00" };
const settingsFields = ["revision", "automatic", "start", "end"];
const settingsRefusal = (reason) => ({ ok: false, reason });

function hasSettingsFields(value, fields) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  );
}

function validSettings({ revision, automatic, start, end }) {
  if (!Number.isSafeInteger(revision) || revision < 0 || typeof automatic !== "boolean")
    return false;
  if (start === null && end === null) return true;
  const hour = (value) =>
    typeof value === "string" && value.length === 5 && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  if (!hour(start) || !hour(end)) return false;
  const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return (minutes(end) - minutes(start) + 1440) % 1440 >= 60;
}

async function readUpgradeSettings(file) {
  let value;
  try {
    value = JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return defaultSettings;
    throw error;
  }
  if (
    !hasSettingsFields(value, ["version", ...settingsFields]) ||
    value.version !== 1 ||
    !validSettings(value)
  )
    throw new Error("unreadable upgrade settings");
  return value;
}

async function upgradeSettingsCommand(box, edit) {
  const file = `${box}.upgrade-settings.json`;
  let draft;
  if (edit !== undefined) {
    try {
      draft = JSON.parse(edit);
    } catch {
      return settingsRefusal("settings_invalid");
    }
    if (!hasSettingsFields(draft, settingsFields) || !validSettings(draft))
      return settingsRefusal("settings_invalid");
  }
  try {
    const saved = await readUpgradeSettings(file);
    if (draft === undefined) return { ok: true, result: saved };
    if (draft.revision !== saved.revision || saved.revision === Number.MAX_SAFE_INTEGER)
      return settingsRefusal("settings_stale");
    const result = { version: 1, ...draft, revision: saved.revision + 1 };
    if (!result.automatic || result.start === null) await forgetPermission(box);
    await writeFileDurable(file, result);
    return { ok: true, result };
  } catch {
    return settingsRefusal("host_failed");
  }
}
const downloadOfferVerb = "download-upgrade-offer";
const deferred = (reason) => ({ status: "deferred", reason });
const offerUrl =
  "https://github.com/clintongormley/waitron/releases/download/upgrade-offer/waitron-offer.json";

async function readOfferState(path) {
  let state;
  try {
    state = JSON.parse(await fs.readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (
    !Number.isSafeInteger(state?.serial) ||
    state.serial < 1 ||
    typeof state.digest !== "string" ||
    state.digest.length !== 64 ||
    !/^[a-f0-9]+$/.test(state.digest)
  )
    throw new Error("Invalid saved upgrade offer state");
  return state;
}

async function readableJson(path) {
  try {
    return JSON.parse(await fs.readFile(path, "utf8"));
  } catch {
    return null;
  }
}

const permissionPath = (box) => `${box}.upgrade-permission.json`;

const forgetPermission = (box) => fs.rm(permissionPath(box), { force: true });

async function decidePermission(box, edit) {
  try {
    const { version, personId, allow } = JSON.parse(edit);
    if (
      typeof allow !== "boolean" ||
      typeof personId !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(personId) ||
      typeof version !== "string" ||
      !/^\d+\.\d+\.\d+$/.test(version)
    )
      return settingsRefusal("settings_invalid");
    const waiting = await readableJson(upgradeWaitingPath(box));
    if (waiting?.version !== version || (await wentBack(box, version)))
      return settingsRefusal("offer_changed");
    const settings = await readUpgradeSettings(`${box}.upgrade-settings.json`);
    if (!settings.automatic || !settings.start) return settingsRefusal("settings_invalid");
    if ((await pending(box))?.marker) return settingsRefusal("busy");
    const held = (await readableJson(permissionPath(box)))?.version === version;
    if (allow === held) return { ok: true, changed: false };
    if (allow) {
      if (!waiting.failedAt) return settingsRefusal("offer_changed");
      await writeFileDurable(permissionPath(box), {
        version,
        personId,
        at: new Date().toISOString(),
      });
    } else await forgetPermission(box);
    return { ok: true, changed: true };
  } catch {
    return settingsRefusal("host_failed");
  }
}

/** A version that only waited for a silent spare counts for one night: from `nightStart` on. */
async function wentBack(boxDirectory, version, nightStart = Infinity) {
  // Without a readable result the version is tried once more, which writes it again.
  const last = await readableJson(upgradeResultPath(boxDirectory));
  if (last?.status !== "rolled-back" || last.toVersion !== version) return false;
  return last.reason !== "spare" || !(Date.parse(last.finishedAt) < nightStart);
}

const noAnswer = "release-check-unavailable";
const tooLate = "outside the offered upgrade start window in the venue time zone";

// Matches the messages thrown here and in host.mjs, and the system's own full-disk message.
function waitingReason(failure) {
  if (failure === "venue has recent or unresolved trading activity") return "busy";
  if (["automatic upgrades are paused", "automatic upgrade hours are cleared"].includes(failure))
    return "off";
  if (failure === noAnswer) return "cloud";
  if (failure === spareNotReady) return "spare";
  if (/not enough room for the upgrade copy|no space left on device/i.test(failure)) return "space";
  return /^Online migration (trial|sale) failed/.test(failure) ? "checks" : "other";
}

/** Remembers the offered version not yet installed; without a version, nothing waits. */
async function recordWaiting(
  boxDirectory,
  installed,
  version,
  failure,
  confirmed = false,
  bypassedAt,
) {
  const path = upgradeWaitingPath(boxDirectory);
  try {
    if (!version) {
      await forgetPermission(boxDirectory);
      return await fs.rm(path, { force: true });
    }
    const last = await readableJson(path);
    const known = last?.installed === installed && new Date(last.since).toJSON() === last.since;
    if (!known || last.version !== version || failure === "version-returned")
      await forgetPermission(boxDirectory);
    const allowed = (await readableJson(permissionPath(boxDirectory)))?.version === version;
    const reason = waitingReason(failure);
    const failedAt =
      failure === "backup"
        ? new Date().toISOString()
        : known &&
            failure !== "version-returned" &&
            !confirmed &&
            (allowed || ["busy", "cloud", "spare", "other"].includes(reason))
          ? (bypassedAt ?? last.failedAt)
          : undefined;
    await writeFileDurable(path, {
      installed,
      version,
      since: known ? last.since : new Date().toISOString(),
      reason: failedAt && (!allowed || !failure || failure === "backup") ? "backup" : reason,
      failedAt,
    });
  } catch (error) {
    process.stderr.write(`could not save the waiting upgrade: ${error.message}\n`);
  }
}

async function downloadUpgradeOffer(run) {
  const limit = 16 * 1024;
  try {
    const { stdout } = await run(
      "curl",
      [
        "-q",
        "-fsSL",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--connect-timeout",
        "15",
        "--max-time",
        "60",
        "--max-filesize",
        String(limit),
        offerUrl,
      ],
      undefined,
      { encoding: "buffer", maxBuffer: limit },
    );
    return stdout;
  } catch {
    return null;
  }
}

/** With `named`, the version a spare's main box named, no offer is read. */
async function selectOffer(
  boxDirectory,
  installedVersion,
  trustDirectory,
  readOffer,
  run,
  named = undefined,
) {
  let boxId;
  try {
    boxId = await installedBoxId(boxDirectory, run);
  } catch {
    return deferred("box-id-unavailable");
  }
  if (!boxId) return deferred("box-id-unavailable");

  let selector, keys;
  try {
    if (!(await fs.lstat(trustDirectory)).isSymbolicLink()) return deferred("trust-unavailable");
    const trust = await fs.realpath(trustDirectory);
    selector = require(join(trust, "release-list.mjs"));
    keys = await Promise.all(
      ["current.pem", "spare.pem"].map((key) => fs.readFile(join(trust, key), "utf8")),
    );
  } catch {
    return deferred("trust-unavailable");
  }
  if (!selector.isNumberedVersion(installedVersion))
    return deferred("installed-version-unavailable");

  if (named) {
    if (selector.compareReleaseVersions(named, installedVersion) <= 0) return { status: "none" };
    return unlessHeld(boxDirectory, named, run);
  }

  const state = `${boxDirectory}.upgrade-offer.json`;
  let previous;
  try {
    previous = await readOfferState(state);
  } catch {
    return deferred("offer-state-unreadable");
  }

  let selected;
  try {
    selected = selector.selectUpgradeOffer(await readOffer(), keys, {
      boxId,
      installedVersion,
      previous,
    });
  } catch {
    return deferred("invalid-offer");
  }
  const { version, serial, digest } = selected;
  if (serial !== previous?.serial) {
    try {
      await writeFileDurable(state, { serial, digest });
    } catch {
      return deferred("offer-state-unwritable");
    }
  }
  if (!version) return { status: "none" };
  return unlessHeld(boxDirectory, version, run);
}

async function unlessHeld(boxDirectory, version, run) {
  const held = await releaseHeld(boxDirectory, version, run);
  if (held) return deferred("release-unavailable");
  return held === null ? { ...deferred(noAnswer), version } : { status: "offered", version };
}

const nothingWaits = (offer) => offer.status === "none" || offer.reason === "release-unavailable";

async function checkUpgradeOffer(
  boxDirectory,
  installedVersion,
  trustDirectory,
  stagedOffer,
  run,
  offeredInstall,
) {
  try {
    const current = await pending(boxDirectory);
    if (current && current.marker !== null) return deferred("upgrade-pending");
  } catch {
    return deferred("upgrade-pending");
  }
  const named = offeredInstall ? await spareVersion(boxDirectory, run) : undefined;
  if (named === null) {
    await recordWaiting(boxDirectory);
    return { status: "none" };
  }
  let blocked, window, page, turn;
  if (offeredInstall && !named) {
    // `waitron.sh` leaves the file empty when the download failed.
    const staged = await fs.stat(stagedOffer).catch(() => null);
    if (staged?.size === 0) return deferred("offer-download-failed");
    try {
      window = await checkUpgradeWindow(boxDirectory, run, true);
      turn = await mainBoxTurn(boxDirectory, run);
      page = await checkInstalledUpgradeQuiet(boxDirectory, run, Date.now(), turn !== undefined);
    } catch (error) {
      blocked = error.message;
    }
    if (blocked === tooLate) return deferred(tooLate); // Keeps the reason an earlier tick wrote.
  }
  const selected = await selectOffer(
    boxDirectory,
    installedVersion,
    trustDirectory,
    () => fs.readFile(stagedOffer),
    run,
    named,
  );
  if (!offeredInstall && selected.version) return { status: "offered", version: selected.version };
  if (!offeredInstall) return nothingWaits(selected) ? { status: "none" } : selected;
  const returned =
    selected.version && (await wentBack(boxDirectory, selected.version, window?.startMs));
  if (selected.version) blocked ??= returned ? "version-returned" : selected.reason;
  // Until the spare is ready, another trial would show nothing new.
  if (selected.version && turn?.named === selected.version && !turn.ready)
    blocked ??= spareNotReady;
  if (selected.version && window !== undefined && !page) {
    const last = await readableJson(upgradeWaitingPath(boxDirectory));
    if (
      last?.installed === installedVersion &&
      !returned &&
      Date.parse(last.failedAt) >= window.startMs &&
      Date.parse(last.failedAt) <= Date.now()
    ) {
      if (last.version !== selected.version)
        await recordWaiting(boxDirectory, installedVersion, selected.version, blocked);
      return deferred("backup");
    }
  }
  if (selected.version || nothingWaits(selected))
    await recordWaiting(
      boxDirectory,
      installedVersion,
      selected.version,
      returned ? "version-returned" : blocked,
    );
  return blocked === undefined ? selected : deferred(blocked);
}

const unreadableSettings = "upgrade check skipped: the saved upgrade settings are unreadable";

async function checkUpgradeWindow(boxDirectory, run, offeredInstall = false) {
  let saved;
  try {
    saved = await readUpgradeSettings(`${boxDirectory}.upgrade-settings.json`);
  } catch {
    throw new Error(unreadableSettings);
  }
  if (offeredInstall) {
    if (!saved.automatic) throw new Error("automatic upgrades are paused");
    if (saved.start === null) throw new Error("automatic upgrade hours are cleared");
  }
  const start = saved.start ?? defaultSettings.start;
  const end = saved.end ?? defaultSettings.end;
  let timeZone;
  try {
    timeZone = await installedVenueTimeZone(boxDirectory, run);
  } catch {
    throw new Error("upgrade check skipped: could not read the venue time zone");
  }
  if (timeZone === undefined || timeZone === "")
    throw new Error("upgrade check skipped: the venue time zone is missing");
  const invalid = "upgrade check skipped: the saved venue time zone is invalid";
  if (typeof timeZone !== "string") throw new Error(invalid);
  const now = Date.now();
  let local;
  try {
    local = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(timeZone);
  } catch {
    throw new Error(invalid);
  }
  if (/^[+-]/.test(local.timeZoneId)) throw new Error(invalid);

  const today = local.toPlainDate();
  const crossesMidnight = end < start;
  const days = crossesMidnight ? [today, today.subtract({ days: 1 })] : [today];
  for (const day of days) {
    const endDay = crossesMidnight ? day.add({ days: 1 }) : day;
    const endpoint = (date, time) =>
      date.toPlainDateTime(time).toZonedDateTime(timeZone, { disambiguation: "reject" })
        .epochMilliseconds;
    let startMs, endMs;
    try {
      startMs = endpoint(day, start);
      endMs = endpoint(endDay, end);
    } catch {
      continue; // A missing or repeated endpoint gives that occurrence no single window.
    }
    if (now >= startMs && now < endMs && (!offeredInstall || now <= endMs - 30 * 60_000))
      return offeredInstall ? { startMs, endMs } : undefined;
  }
  if (offeredInstall) throw new Error(tooLate);
  throw new Error(`upgrade check skipped: outside ${start}–${end} in the venue time zone`);
}

export async function recheckOfferedUpgrade(
  boxDirectory,
  installedVersion,
  target,
  trustDirectory,
  run,
  onOffer = () => {},
  serviceDeadline,
  spare = false,
) {
  const bytes = spare ? undefined : await downloadUpgradeOffer(run);
  if (bytes === null) throw new OfferedUpgradeDeferred("offer-download-failed");
  const offer = await selectOffer(
    boxDirectory,
    installedVersion,
    trustDirectory,
    () => bytes,
    run,
    spare ? target : undefined,
  );
  if (offer.version || nothingWaits(offer)) onOffer(offer.version);
  if (offer.status === "deferred" && !offer.version) throw new OfferedUpgradeDeferred(offer.reason);
  if (offer.version !== target) throw new OfferedUpgradeDeferred("offer-changed");
  if (await wentBack(boxDirectory, target)) throw new OfferedUpgradeDeferred("version-returned");
  let budget;
  try {
    const window = spare ? { endMs: Infinity } : await checkUpgradeWindow(boxDirectory, run, true);
    if (await wentBack(boxDirectory, target, window.startMs)) throw new Error("version-returned");
    if (serviceDeadline !== undefined) {
      const reserve = 30 * 60_000;
      const service = serviceDeadline - performance.now() - reserve;
      if (service < 1) throw new Error("upgrade-service-time-limit");
      const venue = window.endMs - Date.now() - reserve;
      if (venue < 1) throw new Error(tooLate);
      budget = Math.floor(Math.min(service, venue));
    }
  } catch (error) {
    throw new OfferedUpgradeDeferred(error.message);
  }
  if (offer.reason) throw new OfferedUpgradeDeferred(offer.reason);
  return budget;
}

export async function confirmUpgrade(reason, word = "upgrade", io = process, prompt) {
  const { stdin: input, stderr: output } = io;
  output.write(reason + "\n");
  if (!input.isTTY) {
    if (word === "keep") throw new Error("Keep was not confirmed.");
    throw new Error("waitron.sh: no terminal to confirm at — Waitron was not upgraded");
  }
  while (input.read() !== null) {
    // Only a line typed after the warning can give consent.
  }
  const lines = createInterface({ input, terminal: false });
  try {
    output.write(
      prompt ??
        (word === "keep"
          ? 'waitron.sh: type "keep" within 60 seconds to keep it: '
          : 'If this box fails, sales not yet backed up outside it could be lost.\nwaitron.sh: type "upgrade" within 60 seconds to upgrade without an up-to-date backup: '),
    );
    const confirmed = await new Promise((resolve) => {
      const finish = (answer) => {
        globalThis.clearTimeout(timer);
        resolve(answer === word);
      };
      const timer = globalThis.setTimeout(finish, 60_000);
      lines.once("line", finish);
      lines.once("close", finish);
      lines.once("error", finish);
    });
    if (!confirmed && word === "keep") throw new Error("Keep was not confirmed.");
    if (!confirmed) throw new Error("\nwaitron.sh: not confirmed — Waitron was not upgraded");
    return confirmed;
  } finally {
    lines.close();
  }
}

// Upgrade writes hold <box>.upgrade.lock. The host socket serialises settings saves separately.
export async function runUpgradeCli(
  [verb, boxDirectory, ...prepare],
  { run = command, confirmBackupRisk: confirm = confirmUpgrade } = {},
) {
  if (
    ![
      "apply",
      "release-held",
      "status",
      "restore",
      "keep",
      "recover",
      "offline-recovery",
      offerVerb,
      offeredCheckVerb,
      offeredApplyVerb,
      windowVerb,
      permissionVerb,
      readSettingsVerb,
      saveSettingsVerb,
      downloadOfferVerb,
    ].includes(verb) ||
    !boxDirectory?.startsWith("/")
  )
    throw new Error(
      "Expected apply, status, restore, keep or offline-recovery, or check-upgrade-offer, and an absolute box directory",
    );
  if (verb === permissionVerb) return decidePermission(boxDirectory, prepare[0]);
  if (verb === readSettingsVerb || verb === saveSettingsVerb) {
    if (prepare.length !== (verb === saveSettingsVerb ? 1 : 0))
      return settingsRefusal("settings_invalid");
    return upgradeSettingsCommand(boxDirectory, prepare[0]);
  }
  if (verb === "release-held") {
    const held = await releaseHeld(boxDirectory, prepare[0], run);
    if (held === null && prepare[1])
      await recordWaiting(boxDirectory, prepare[1], prepare[0], noAnswer);
    return held;
  }
  if (verb === windowVerb) {
    try {
      return await checkUpgradeWindow(boxDirectory, run);
    } catch (error) {
      // The installation itself stops at unreadable settings, on a spare too.
      if (error.message !== unreadableSettings && (await spareVersion(boxDirectory, run))) return;
      throw error;
    }
  }
  if (verb === downloadOfferVerb) return downloadUpgradeOffer(run);
  if (verb === offerVerb || verb === offeredCheckVerb)
    return checkUpgradeOffer(
      boxDirectory,
      prepare[0],
      prepare[1],
      prepare[2],
      run,
      verb === offeredCheckVerb,
    );
  const automatic = verb === offeredApplyVerb;
  let current = await pending(boxDirectory);
  if (verb === "status") return current?.marker ?? null;
  if (current?.marker === null) {
    await recoverInstalledUpgrade({ boxDirectory, run });
    current = null;
  }
  if (automatic && current) return deferred("upgrade-pending");
  if (verb === "apply" || automatic) {
    if (current) throw new Error("upgrade pending");
    const [installedVersion, target, trustDirectory] = automatic ? prepare.splice(0, 3) : [];
    const elapsed =
      automatic && /^--elapsed=\d+$/.test(prepare[0]) ? Number(prepare.shift().slice(10)) : 0;
    const serviceDeadline = performance.now() + (3600 - elapsed) * 1000;
    const manual = !automatic && prepare[0] === "--release" ? prepare.splice(0, 2)[1] : undefined;
    const from = manual && prepare[0] === "--from" ? prepare.splice(0, 2)[1] : undefined;
    if (prepare.length === 0) throw new Error("apply requires the candidate preparation command");
    const named = automatic ? await spareVersion(boxDirectory, run) : undefined;
    if (named !== undefined && named !== target) return deferred("offer-changed");
    const main =
      automatic && named === undefined && (await mainBoxTurn(boxDirectory, run)) !== undefined;
    let waits = target;
    let confirmed = false,
      bypassedAt;
    await fs.mkdir(`${boxDirectory}.upgrades`, { recursive: true, mode: 0o700 });
    const directory = join(`${boxDirectory}.upgrades`, `${Date.now()}-${randomUUID()}`);
    const candidate = await createUpgradeHost({
      boxDirectory,
      directory,
      run,
      prepareCandidate: async () => JSON.parse((await run(prepare[0], prepare.slice(1))).stdout),
      checkCandidate: () => checkUpgradeCandidate({ boxDirectory, directory, run }),
      onBackupBypassed: () => {
        bypassedAt = new Date().toISOString();
      },
      onBackupConfirmed: () => {
        confirmed = true;
      },
      backupPermission: automatic
        ? async () => {
            const held = await readableJson(permissionPath(boxDirectory));
            if (held?.version === target && held.personId && new Date(held.at).toJSON() === held.at)
              return held.at;
          }
        : undefined,
      confirmBackupRisk: automatic ? undefined : confirm,
      // `waitron.sh` gives no `--release` when the box already runs this version.
      manualVersion: manual ?? /^v(.+)$/.exec(prepare[prepare.indexOf("__candidate") + 1])?.[1],
      spareInstalls: named,
      mainFollows: main ? target : undefined,
      beforeManualStop: manual
        ? async () => {
            if (await releaseHeld(boxDirectory, manual, run))
              throw new Error("Waitron Cloud has paused this release.");
          }
        : undefined,
      beforeAutomaticStop: automatic
        ? () =>
            recheckOfferedUpgrade(
              boxDirectory,
              installedVersion,
              target,
              trustDirectory,
              run,
              (version) => (waits = version),
              serviceDeadline,
              named !== undefined,
            )
        : undefined,
    });
    try {
      const marker = await applyUpgrade({
        directory,
        paths: candidate.paths,
        mode: automatic ? "automatic" : "manual",
        host: candidate.host,
        ...(automatic || from
          ? {
              versions: { fromVersion: installedVersion ?? from, toVersion: target ?? manual },
              resultPath: upgradeResultPath(boxDirectory),
            }
          : {}),
      });
      await clearFinishedOffer(boxDirectory, marker);
      if (!automatic) return marker;
      const outcome = offeredUpgradeOutcome(marker);
      if (marker.notOpened) return { status: "not-opened", reason: marker.notOpened };
      if (outcome === "upgraded") return { status: outcome };
      if (outcome === "deferred-at-stop")
        await recordWaiting(
          boxDirectory,
          installedVersion,
          target,
          marker.failure,
          confirmed,
          bypassedAt,
        );
      return { status: outcome, reason: marker.failure };
    } catch (error) {
      if (automatic)
        await recordWaiting(
          boxDirectory,
          installedVersion,
          waits,
          error.message,
          confirmed,
          bypassedAt,
        );
      if (error instanceof OfferedUpgradeDeferred) return deferred(error.message);
      throw error;
    }
  }
  if (!current) return null;
  const offline = verb === "offline-recovery";
  if (offline) {
    const result = await recoverInstalledUpgrade({ boxDirectory, offline, run });
    await fs.rm(join(current.directory, "check"), { recursive: true, force: true });
    return result;
  }
  if (!offline) await removeUpgradeCheckContainers(current.directory, run);
  await fs.rm(join(current.directory, "check"), { recursive: true, force: true });
  const result = await recoverInstalledUpgrade({
    boxDirectory,
    offline,
    run,
    choice: verb === "recover" ? undefined : verb,
    confirmKeep: () => confirmUpgrade("The new version did not pass its check.", "keep"),
  });
  await clearFinishedOffer(boxDirectory, result);
  return result;
}

async function clearFinishedOffer(boxDirectory, marker) {
  if (marker?.phase !== "committed" || offeredUpgradeOutcome(marker) === "deferred-at-stop") return;
  await recordWaiting(boxDirectory, undefined, undefined);
  const { mode, target, versions, finishedAt, failure, notOpened } = marker;
  if (mode !== "manual" || target !== "candidate" || !finishedAt || failure || notOpened) return;
  if (versions && (await wentBack(boxDirectory, versions.toVersion, 0)))
    await fs.rm(upgradeResultPath(boxDirectory), { force: true });
}

export async function runUpgradeCliMain(args, { stdout, stderr, run } = process) {
  try {
    const discard = args[0] === "apply" && process.stdin.isTTY;
    if (discard) process.stdin.resume();
    const result = await runUpgradeCli(args, { run }).finally(() => {
      if (discard) process.stdin.pause();
    });
    if (args[0] === windowVerb) return 0;
    if (args[0] === downloadOfferVerb && result === null) return 1;
    stdout.write(args[0] === downloadOfferVerb ? result : JSON.stringify(result) + "\n");
    if (args[0] === readSettingsVerb && !result.ok) return 1;
    return [offerVerb, offeredCheckVerb, offeredApplyVerb].includes(args[0]) &&
      result.status === "deferred"
      ? 75
      : 0;
  } catch (error) {
    stderr.write(String(error instanceof Error ? error.message : error) + "\n");
    return 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await runUpgradeCliMain(process.argv.slice(2));

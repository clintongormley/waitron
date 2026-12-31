import * as fs from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  FailedShutdown,
  IDENTITY_CHANGE_FILE,
  recoverUpgrade,
  syncDirectory,
  upgradeResultPath,
  upgradeStatus,
  writeFileDurable,
} from "./transaction.mjs";
import { execFile } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { parseEnv, promisify } from "node:util";
import { createServer, createConnection } from "node:net";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
import { clearTimeout, setTimeout } from "node:timers";
import { setTimeout as delay } from "node:timers/promises";
import { createHash, randomUUID } from "node:crypto";

const execute = promisify(execFile);
const composeFor = (box) => ["compose", "--project-directory", box, "-f", join(box, "compose.yml")];
const command = (file, args, input, options = {}) => {
  const result = execute(file, args, { maxBuffer: 4 * 1024 * 1024, ...options });
  if (input !== undefined) result.child.stdin.end(input);
  return result;
};

// packages/store/src/state-layout.ts's UPGRADE_STOP_FILE; apps/server/src/run-server.ts reads it.
const UPGRADE_STOP_FILE = "upgrade-stop.json";

/** Runs `stop` while a file tells the server to take up to 25 seconds; without it, it takes 8. */
async function withUpgradeStopFile(stateDirectory, stop) {
  const path = join(stateDirectory, UPGRADE_STOP_FILE);
  try {
    const owner = await fs.stat(stateDirectory);
    await writeFileDurable(path, { writtenAt: new Date().toISOString() }, owner);
  } catch (error) {
    process.stderr.write(`could not give the server longer to close: ${error.message}\n`);
  }
  try {
    await stop();
  } finally {
    for (const file of [path, `${path}.tmp`]) await fs.rm(file, { force: true }).catch(() => {});
  }
}

export async function stopUpgradeWriters({
  run: ask = command,
  compose,
  stateDirectory,
  requireRunning = false,
}) {
  let stopping = false;
  const run = async (...args) => {
    try {
      return await ask(...args);
    } catch (error) {
      throw stopping ? new FailedShutdown(error.message, { cause: error }) : error;
    }
  };
  const id = (await run("docker", [...compose, "ps", "-a", "-q", "app"])).stdout.trim();
  if (id) {
    const inspect = async () => JSON.parse((await run("docker", ["inspect", id])).stdout)[0].State;
    if ((await inspect()).Running) {
      const before = (await run("docker", ["logs", "--timestamps", "--tail", "1", id])).stdout;
      const cursor = before.trimEnd();
      stopping = true;
      await withUpgradeStopFile(stateDirectory, () => run("docker", ["stop", "--time", "30", id]));
      const state = await inspect();
      const { stdout } = await run("docker", ["logs", "--timestamps", "--tail", "256", id]);
      const at = cursor === "" ? 0 : stdout.lastIndexOf(cursor);
      if (at === -1)
        throw new FailedShutdown("app shutdown log changed; no upgrade copy permitted");
      const fresh = stdout.slice(cursor === "" ? 0 : at + cursor.length);
      const events = fresh.split("\n").flatMap((line) => {
        try {
          return [JSON.parse(line.slice(line.indexOf(" ") + 1)).event];
        } catch {
          return [];
        }
      });
      if (
        state.Running ||
        state.ExitCode !== 0 ||
        !events.includes("server.shutdown_complete") ||
        events.some((event) =>
          ["server.shutdown_failed", "server.shutdown_timeout"].includes(event),
        )
      ) {
        throw new FailedShutdown("app shutdown incomplete; no upgrade copy permitted");
      }
    } else if (requireRunning) {
      throw new Error("app already stopped; no upgrade copy permitted");
    }
  } else if (requireRunning) {
    throw new Error("app already stopped; no upgrade copy permitted");
  }
  await stopEverything(compose, run);
}

const stopEverything = (compose, run) =>
  run("docker", [
    ...compose,
    "--profile",
    "staff-tunnel",
    "--profile",
    "practice-inbox",
    "stop",
    "--timeout",
    "10",
  ]);

/** The JSON that `script` prints in the started Waitron; `undefined` for any other answer or none. */
async function askInside(compose, run, script) {
  // Ending `docker exec` may leave the script running, so it also ends itself.
  const ends = `setTimeout(()=>process.exit(),8000).unref();${script}`;
  const args = [...compose, "exec", "-T", "app", "node", "-e", ends];
  try {
    return JSON.parse((await run("docker", args, undefined, { timeout: 10_000 })).stdout);
  } catch {
    return undefined;
  }
}

/** What the started Waitron answers to `path`; `undefined` for a refusal or no answer. */
const askServer = (compose, run, path) =>
  askInside(
    compose,
    run,
    `require("node:https").get({host:"127.0.0.1",port:Number(process.env.WAITRON_HTTP_PORT||443),path:"${path}",rejectUnauthorized:false},(s)=>{let b="";s.on("data",(c)=>(b+=c)).on("end",()=>{if(s.statusCode===200)process.stdout.write(b)})})`,
  );

/** The parts Docker does not call healthy; only "stopped" if the server does not run. */
async function notHealthy(compose, run) {
  const parts = [];
  for (const service of ["app", "print-agent"]) {
    const id = (await run("docker", [...compose, "ps", "-a", "-q", service])).stdout.trim();
    const state = id && JSON.parse((await run("docker", ["inspect", id])).stdout)[0].State;
    if (service === "app" && !state?.Running) return ["stopped"];
    if (!state?.Running || state.Health?.Status !== "healthy") parts.push(service);
  }
  return parts;
}

/**
 * The parts that have not opened at `deadline`; with `main`, "spare" while it waits for that box.
 * With `once`, the first such answer decides.
 */
async function partsNotOpen(compose, run, deadline, main, once = false) {
  let waits;
  while (true) {
    const parts = await notHealthy(compose, run);
    if (parts.includes("stopped")) return parts;
    const answer = main ? await askServer(compose, run, "/api/node") : {};
    if (answer) waits = answer.waitingFor === "spare";
    // One lost question must decide nothing: a healthy server gets a minute more to answer.
    const extra = answer || parts.includes("app") ? 0 : 60_000;
    if (waits) parts.push("spare");
    if (waits && once) return parts;
    if ((answer && parts.length === 0) || performance.now() >= deadline + extra) return parts;
    await delay(1000);
  }
}

function openingSteps(boxDirectory, run, { offline = false, hold, release }) {
  const compose = composeFor(boxDirectory);
  const reopenWith = (deciding) => async (images) => {
    await pinImages(boxDirectory, images);
    if (offline) return false;
    release();
    await reopenImages(boxDirectory, images, run, deciding);
  };
  return {
    resume: reopenWith(),
    start: reopenWith({ wait: false }),
    /** A spare that was away even for a moment may be why the new version could not reach it. */
    oldWaitsForSpare: async () =>
      (await partsNotOpen(compose, run, performance.now() + 180_000, true, true)).includes("spare"),
    async open(images, main) {
      await pinImages(boxDirectory, images);
      if (offline) return false;
      release();
      const deadline = performance.now() + 180_000;
      try {
        // Restarted by Docker, a server that crashed would write an alert, which counts as a change.
        await reopenImages(boxDirectory, images, run, { rules: { app: "no" }, wait: true });
        if (!main) return [];
      } catch (error) {
        process.stderr.write(`the new version did not open yet: ${error.message}\n`);
      }
      return partsNotOpen(compose, run, deadline, main);
    },
    async halt() {
      await stopEverything(compose, run);
      const left = (await run("docker", [...compose, "--profile", "*", "ps", "-q"])).stdout.trim();
      if (left !== "") throw new Error("a container is still running; nothing is put back");
      await hold();
    },
  };
}

const COPIED_VOLUMES = ["state", "print_agent", "mailpit", "tunnel_control", "tunnel_keys"];

async function volumeMountpoint(name, run) {
  const [volume] = JSON.parse((await run("docker", ["volume", "inspect", name])).stdout);
  return volume.Mountpoint;
}

async function installedStateDirectory(boxDirectory, run) {
  const config = await composeConfig(boxDirectory, run);
  return volumeMountpoint(config.volumes.state.name, run);
}

export async function releaseHeld(box, version, run) {
  const name = "waitron-release-" + randomUUID();
  const signal = globalThis.AbortSignal.timeout(60_000);
  let held = null;
  let asked, output;
  const docker = (args) => run("docker", (asked = args), undefined, { signal });
  try {
    const config = await composeConfig(box, (_file, args) => docker(args));
    const { environment = {}, image } = config.services.app;
    if (!environment.WAITRON_CLOUD_ORIGIN) return false;
    const id = (await docker([...composeFor(box), "ps", "-a", "-q", "app"])).stdout.trim();
    const installed = id
      ? (await docker(["inspect", id, "--format", "{{.Image}}"])).stdout.trim()
      : image;
    const env = Object.entries(environment).flatMap(([key, value]) => ["--env", key + "=" + value]);
    output = await docker([
      "run",
      "--rm",
      "--pull=never",
      "--name",
      name,
      ...env,
      "--mount",
      "type=volume,src=" + config.volumes.state.name + ",dst=/var/lib/waitron/state,readonly",
      "--entrypoint",
      "node",
      installed,
      "/app/upgrade-checks.js",
      "release-held",
      version,
    ]);
    const [report] = JSON.parse(output.stdout);
    if (report.name === "release-held" && report.ok === true && typeof report.details === "boolean")
      held = report.details;
  } catch (error) {
    output ??= error;
  }
  const cloud = output.stderr?.match(/^Cloud release check unavailable(: [\w.-]+)?$/m)?.[0];
  // Docker's own words can hold the box's settings, so they are never printed.
  const code = output.code ?? output.signal;
  let reason = code ? `docker ${asked[0]} ended with ${code}` : "unexpected answer";
  if (signal.aborted) reason = "no answer within 60 seconds";
  if (cloud || held === null)
    process.stderr.write((cloud ?? `Installed release check unavailable: ${reason}`) + "\n");
  if (signal.aborted)
    await run("docker", ["rm", "--force", name], undefined, { timeout: 1000 }).catch(() => {});
  return held;
}

export async function installedBoxId(boxDirectory, run = command) {
  return readBoxId(await installedStateDirectory(boxDirectory, run));
}

export async function installedVenueTimeZone(boxDirectory, run = command) {
  const state = await installedStateDirectory(boxDirectory, run);
  const db = new DatabaseSync(join(state, "venue", "venue.db"), { readOnly: true });
  try {
    const row = db
      .prepare("select doc from settings where module = 'business_day' and version = 1")
      .get();
    return row === undefined ? undefined : JSON.parse(row.doc).timeZone;
  } finally {
    db.close();
  }
}

async function appIsRunning(compose, run) {
  const app = (await run("docker", [...compose, "ps", "-q", "app"])).stdout.trim();
  return (
    app !== "" &&
    (await run("docker", ["inspect", app, "--format", "{{.State.Running}}"])).stdout.trim() ===
      "true"
  );
}

/** Only the failure page's own answer counts; after any other, the box may still sell. */
export async function showsFailurePage(compose, run) {
  const answer = await askServer(compose, run, "/recovery-api/status");
  return (
    answer?.level === "recovery" &&
    answer.refused === false &&
    typeof answer.lastErrorCode === "string" &&
    // Another part of Waitron still holds the data.
    answer.lastErrorCode !== "provisioning.database_holder_stalled"
  );
}

/** What the started Waitron answers on `socket` to `line`; an older, joining or stopped one has none. */
async function askInstallerLine(boxDirectory, run, socket, line = "") {
  const script = `const c=require("node:net").connect(${JSON.stringify(socket)});c.write(${JSON.stringify(line)});c.pipe(process.stdout)`;
  return (await askInside(composeFor(boxDirectory), run, script)) ?? {};
}

/**
 * What a started spare's main box names for it to install, or `null` for nothing. `undefined` for
 * any other answer or none: then nothing shows that this box is a spare.
 */
export async function spareVersion(boxDirectory, run = command) {
  const socket = "/tmp/waitron-upgrade-spare.sock";
  const { spare, version } = await askInstallerLine(boxDirectory, run, socket);
  if (spare !== true) return undefined;
  if (version === null) return null;
  // Only a stable release: an offered install refuses any other.
  if (typeof version === "string" && !version.includes("-") && RELEASE_REF.test(`v${version}`))
    return version;
  return undefined;
}

export const spareNotReady = "spare-not-ready";
const otherBoxUnchecked = "Waitron could not check the upgrade with the other box.";
// The main box trusts a "finished" up to 30 s old, closes within 40 and is seen silent within 5;
// the rest is for the commands in between, which have no limit.
const mainClosesWithinMs = 100_000;

const anywayPrompt =
  'waitron.sh: type "upgrade" within 60 seconds to upgrade this box without its answer: ';

/**
 * The version a started main box last named to its spare, and whether the spare, asked just now, is
 * ready for it. With `name`, it first names that version. `undefined` for any other answer or none:
 * then nothing shows that this is the main box of a pair.
 */
export async function mainBoxTurn(boxDirectory, run = command, name = undefined) {
  const socket = "/tmp/waitron-upgrade-main.sock";
  const line = name === undefined ? "look\n" : `name ${name}\n`;
  const { main, named, ready } = await askInstallerLine(boxDirectory, run, socket, line);
  return main === true && typeof ready === "boolean" ? { named, ready } : undefined;
}

async function assertSpareReady(boxDirectory, run, version, name) {
  const turn = await mainBoxTurn(boxDirectory, run, name);
  if (turn?.ready !== true || turn.named !== version)
    throw new OfferedUpgradeDeferred(spareNotReady);
}

/**
 * "spare" or "main" if this box's running Waitron lets a person upgrade it to `version` now.
 * `undefined` for one box, which is asked nothing, and for what `assertSingleBox` then refuses.
 */
async function pairByHand(boxDirectory, state, run, version, confirmSilence) {
  const holds = (check) => check.then(() => true).catch(() => false);
  if (await holds(assertSingleBox(state))) return undefined;
  if (await holds(assertStillSpare(state))) {
    const socket = "/tmp/waitron-upgrade-spare.sock";
    const { spare, silent, closing } = await askInstallerLine(boxDirectory, run, socket);
    if (spare !== true) return undefined;
    if (closing === true) throw new Error("The main box is being upgraded.");
    if (silent === true) await confirmSilence("The main box does not answer.");
    return "spare";
  }
  if (!(await holds(assertStillMain(state)))) return undefined;
  const socket = "/tmp/waitron-upgrade-main.sock";
  const { main, spare } = await askInstallerLine(boxDirectory, run, socket, "spare\n");
  if (main !== true) return undefined;
  if (!spare)
    await confirmSilence(
      "The spare box does not answer, so this box may wait for it before it sells again.",
    );
  else if (spare.version !== version)
    throw new Error("The spare box does not run this version yet.");
  else if (spare.finished !== true) throw new Error("The spare box has not finished updating.");
  return "main";
}

const changeDuringBackup =
  "A receipt, invoice or tax agency record was made or cancelled during the upgrade, so the backup outside this box may not include that change.";

function recordCount(state) {
  const db = new DatabaseSync(join(state, "venue", "venue.db"), { readOnly: true });
  try {
    // A filing repair can add a record without a sale. Boxes without filing still issue receipts.
    const filings = hasTable(db, "verifactu_records")
      ? "(select count(*) from verifactu_records)"
      : "0";
    return db
      .prepare(
        `select (select count(*) from sales) + (select count(*) from sale_voids) + ${filings} as total`,
      )
      .get().total;
  } finally {
    db.close();
  }
}

export class OfferedUpgradeDeferred extends Error {}
const busyVenue = "venue has recent or unresolved trading activity";

async function upgradeBackup(state, compose, run, confirm, budget = Infinity, allowed) {
  if (!(await appIsRunning(compose, run))) {
    const stopped =
      "Waitron is not running, so it could not confirm an up-to-date backup outside this box.";
    if (!confirm) throw new OfferedUpgradeDeferred("backup");
    if (!(await confirm(stopped))) throw new Error(stopped);
    return;
  }
  const waiting = setTimeout(
    () =>
      process.stderr.write(
        "Waiting for an up-to-date backup outside this box. This can take up to 20 minutes.\n",
      ),
    1000,
  );
  const reason = "Waitron could not confirm an up-to-date backup outside this box.";
  let before;
  try {
    before = recordCount(state);
    const client =
      'require("node:net").connect("/tmp/waitron-upgrade-backup.sock").pipe(process.stdout)';
    const { stdout } = await run(
      "docker",
      [...compose, "exec", "-T", "app", "node", "-e", client],
      undefined,
      { timeout: Math.min(budget, 20 * 60_000 + 5_000) },
    );
    if (stdout === "unconfigured") return;
    if (stdout === "current") return before;
  } catch {
    // An older server may have no backup socket.
  } finally {
    clearTimeout(waiting);
  }
  if (allowed && before !== undefined) return { before };
  if (!confirm) throw new OfferedUpgradeDeferred("backup");
  if (!(await confirm(reason))) throw new Error(reason);
}

/** Nobody can settle on the failure page what was left before `now`: only later activity counts. */
function assertUpgradeQuiet(stateDirectory, now, page = false) {
  const db = new DatabaseSync(join(stateDirectory, "venue", "venue.db"), { readOnly: true });
  try {
    db.exec("begin");
    const since = new Date(page ? now : now - 10 * 60_000).toISOString();
    const waits = page ? 0 : 1;
    const cardActivity = recentCardActivity(db, since, waits);
    const { busy } = db
      .prepare(
        `select exists (
      select 1 from working_orders
        where ($waits and status in ('open', 'placed')) or opened_at > $since or settled_at > $since
      union all select 1 from sales where issued_at > $since
      union all select 1 from bill_payments
        where ($waits and state = 'pending') or created_at > $since or received_at > $since
      union all select 1 from refunds
        where ($waits and state = 'pending') or created_at > $since or completed_at > $since
    ) as busy`,
      )
      .get({ $since: since, $waits: waits });
    if (busy || cardActivity) throw new OfferedUpgradeDeferred(busyVenue);
  } finally {
    db.close();
  }
}

function recentCardActivity(db, since, waits) {
  if (hasTable(db, "payments")) {
    return (
      db
        .prepare(
          `select 1 from payments
      where (?2 and state in ('attempting', 'initiated')) or created_at > ?1 or updated_at > ?1
      limit 1`,
        )
        .get({ "?1": since, "?2": waits }) !== undefined
    );
  }
  const disabled = db
    .prepare(
      `select 1 from settings where module = 'modules'
    and version = 1 and json_type(doc, '$.modules.payments') = 'false'`,
    )
    .get();
  if (!disabled) throw new Error("payment data is unavailable");
  return false;
}

/** Answers `true` only for a box that shows the failure page. `main`: of a pair, by its own word. */
export async function checkInstalledUpgradeQuiet(
  boxDirectory,
  run = command,
  now = Date.now(),
  main = false,
) {
  const compose = composeFor(boxDirectory);
  if (!(await appIsRunning(compose, run))) throw new Error("app is stopped");
  const state = await installedStateDirectory(boxDirectory, run);
  if (main) await assertStillMain(state);
  await assertSingleBox(state, main);
  const page = await showsFailurePage(compose, run);
  assertUpgradeQuiet(state, now, page);
  return page || undefined;
}

/** Once live has opened, only an upgrade can repair it. An upgrade cut off part way is recovered
 * without this look: it must always finish. */
async function assertNoGoLive(stateDirectory) {
  let opened;
  try {
    ({ opened } = await readAppJson(join(stateDirectory, "go-live", "swap.json")));
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw new Error("cannot tell whether a Go live on this box has finished", { cause: error });
  }
  if (opened !== true) throw new Error("a Go live on this box has not finished");
}

/** The state folder is the app's: a link there leads out of it, and a pipe would never answer. */
async function readAppJson(path) {
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  const handle = await fs.open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  try {
    return JSON.parse(await handle.readFile("utf8"));
  } finally {
    await handle.close();
  }
}

export async function createUpgradeHost({
  boxDirectory,
  candidate,
  directory,
  checkCandidate,
  prepareCandidate,
  beforeAutomaticStop,
  beforeManualStop,
  onBackupConfirmed,
  onBackupBypassed,
  backupPermission,
  confirmBackupRisk,
  spareInstalls,
  mainFollows,
  manualVersion,
  run = command,
}) {
  const compose = composeFor(boxDirectory);
  const config = await composeConfig(boxDirectory, run);
  let rawCandidate = typeof candidate === "string" ? candidate : JSON.stringify(candidate);
  const volumePaths = new Map();
  for (const key of COPIED_VOLUMES) {
    const name = config.volumes[key].name;
    await run("docker", [
      "volume",
      "create",
      "--label",
      `com.docker.compose.project=${config.name}`,
      "--label",
      `com.docker.compose.volume=${key}`,
      name,
    ]);
    volumePaths.set(key, await volumeMountpoint(name, run));
  }
  const paths = [...volumePaths.values()];
  let silenceAccepted = false;
  const askByHand = () =>
    pairByHand(boxDirectory, paths[0], run, manualVersion, async (reason) => {
      silenceAccepted ||= await confirmBackupRisk(reason, undefined, undefined, anywayPrompt);
      if (!silenceAccepted) throw new Error(reason);
    });
  const byHand = confirmBackupRisk && (await askByHand());
  const spare = spareInstalls !== undefined || byHand === "spare";
  const main = mainFollows !== undefined || byHand === "main";
  const paired = spare || main;
  const tunnelSockets = ["staff.sock", "customer-menu.sock"].map((name) =>
    join(volumePaths.get("tunnel_control"), name),
  );
  const pins = (images, raw) => pinImages(boxDirectory, images, raw);
  const idOf = async (image) =>
    (await run("docker", ["image", "inspect", image, "--format", "{{.Id}}"])).stdout.trim();
  const old = {};
  for (const [key, service] of Object.entries(config.services)) {
    const container = (await run("docker", [...compose, "ps", "-a", "-q", key])).stdout.trim();
    if (
      service.profiles?.length &&
      (!container ||
        (
          await run("docker", ["inspect", container, "--format", "{{.State.Running}}"])
        ).stdout.trim() !== "true")
    )
      continue;
    if (container) {
      const files = (
        await run("docker", [
          "inspect",
          container,
          "--format",
          '{{index .Config.Labels "com.docker.compose.project.config_files"}}',
        ])
      ).stdout
        .trim()
        .split(",");
      if (
        files.length !== 1 ||
        (await fs.realpath(files[0])) !== (await fs.realpath(join(boxDirectory, "compose.yml")))
      )
        throw new Error("upgrade requires the installed single Compose file");
    }
    old[key] = container
      ? (await run("docker", ["inspect", container, "--format", "{{.Image}}"])).stdout.trim()
      : await idOf(service.image);
  }
  paths.push(join(boxDirectory, "compose.yml"));
  try {
    await fs.access(join(boxDirectory, ".env"));
    paths.push(join(boxDirectory, ".env"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const tags = [];
  let backedUpCount, quietAt, bypass, page;
  let releaseState;
  const release = () => {
    releaseState?.();
    releaseState = undefined;
  };
  let identityNote = null;
  let pairedRan = false;
  return {
    paths,
    host: {
      async abortPreparation() {
        try {
          await restoreRestartPolicies(boxDirectory, run);
          // A switch closes Waitron and counts on Docker, which was told not to start it again.
          if (pairedRan && !(await appIsRunning(compose, run)))
            await run("docker", [...compose, "start", "app"]);
        } finally {
          await Promise.allSettled(tags.splice(0).map((tag) => removeImageTag(tag, run)));
        }
      },
      async prepareImages() {
        try {
          await assertNoGoLive(paths[0]);
          const trial = `${boxDirectory}.upgrade-trial`;
          try {
            await fs.lstat(trial);
            await fs.rm(trial, { recursive: true, force: true });
            process.stderr.write("Removed leftover online migration trial copy\n");
          } catch (error) {
            if (error.code !== "ENOENT") throw error;
          }
          pinnedCompose(await fs.readFile(join(boxDirectory, "compose.yml"), "utf8"), old);
          for (const [key, id] of Object.entries(old)) {
            const tag = `waitron-upgrade-old-${key}:${id.replace("sha256:", "")}`;
            await run("docker", ["image", "tag", id, tag]);
            tags.push(tag);
          }
          const prepared = await prepareCandidate?.();
          if (prepared) rawCandidate = prepared.compose;
          const candidateConfig = await composeConfig(boxDirectory, run, rawCandidate);
          const next = {};
          for (const [key, service] of Object.entries(candidateConfig.services)) {
            if (service.profiles?.length && old[key] === undefined) continue;
            if (key === "tunnel" && service.profiles?.includes("staff-tunnel")) {
              next[key] = old[key];
            } else if (prepared?.images?.[key]) {
              next[key] = prepared.images[key];
            } else {
              const reference = await candidateReference(service.image, run);
              await run("docker", ["pull", reference]);
              next[key] = await idOf(reference);
            }
            const tag = `waitron-upgrade-candidate-${key}:${next[key].replace("sha256:", "")}`;
            await run("docker", ["image", "tag", next[key], tag]);
            tags.push(tag);
          }
          await assertCopyRoom(paths, dirname(directory), { run });
          pinnedCompose(rawCandidate, next);
          identityNote = await identityChangeNote(old.app, next.app, paths[0], run);
          if (paired && identityNote !== null)
            throw new OfferedUpgradeDeferred(
              "A version from another software producer cannot be installed on two boxes.",
            );
          if (await appIsRunning(compose, run)) {
            await runOnlineTrial({
              work: trial,
              state: paths[0],
              image: next.app,
              environment: candidateConfig.services.app.environment,
              identityNote,
              sale: mainFollows !== undefined,
              run,
            });
            if (mainFollows !== undefined)
              await assertSpareReady(boxDirectory, run, mainFollows, mainFollows);
          } else process.stderr.write("App already stopped; using final stopped checks\n");
          const ids = (
            await run("docker", [...compose, "--profile", "staff-tunnel", "ps", "-a", "-q"])
          ).stdout
            .trim()
            .split(/\s+/)
            .filter(Boolean);
          const budget = await beforeAutomaticStop?.();
          await beforeManualStop?.();
          // A spare's data is a copy: its main box's backup, hours and trading are the ones that count.
          if (beforeAutomaticStop && !spare) {
            quietAt = Date.now();
            page = await showsFailurePage(compose, run);
            if (page) backedUpCount = recordCount(paths[0]);
            else assertUpgradeQuiet(paths[0], quietAt);
          }
          let hasVenue;
          if (confirmBackupRisk || beforeAutomaticStop) {
            ({ hasVenue } = await assertSingleBox(paths[0], paired));
            if (hasVenue && !page && !spare) {
              const allowed = await backupPermission?.();
              const copy = await upgradeBackup(
                paths[0],
                compose,
                run,
                confirmBackupRisk,
                // Leave time for the final offer download (up to 60s), space and hours checks.
                allowed ? Math.max(1, budget - 90_000) : budget,
                allowed,
              );
              if (typeof copy === "object") {
                bypass = allowed;
                backedUpCount = copy.before;
                onBackupBypassed();
              } else {
                backedUpCount = copy;
                if (beforeAutomaticStop) onBackupConfirmed?.();
              }
              await assertCopyRoom(paths, dirname(directory), { run });
            }
          }
          if (backedUpCount !== undefined && backedUpCount !== recordCount(paths[0])) {
            if (beforeAutomaticStop) throw new OfferedUpgradeDeferred(busyVenue);
            if (!(await confirmBackupRisk(changeDuringBackup))) throw new Error(changeDuringBackup);
            backedUpCount = undefined;
          }
          if (beforeAutomaticStop && !spare) {
            await beforeAutomaticStop();
            if (page && !(await showsFailurePage(compose, run)))
              throw new OfferedUpgradeDeferred(busyVenue);
            assertUpgradeQuiet(paths[0], quietAt, page);
          }
          const unhealthyBefore = await notHealthy(compose, run);
          if (bypass && unhealthyBefore.includes("stopped"))
            throw new OfferedUpgradeDeferred("backup");
          pairedRan = paired && !unhealthyBefore.includes("stopped");
          if (ids.length > 0) await run("docker", ["update", "--restart=no", ...ids]);
          return {
            old,
            candidate: next,
            unhealthyBefore,
            hasVenue,
            spare: spare || undefined,
            main: main || undefined,
          };
        } catch (error) {
          await Promise.allSettled(tags.splice(0).map((tag) => removeImageTag(tag, run)));
          throw error;
        }
      },
      async checkBackupPermission() {
        if (byHand === "spare") {
          process.stderr.write(
            "Checking that the main box is not being upgraded. This takes 100 seconds.\n",
          );
          await delay(mainClosesWithinMs);
        }
        if (byHand && (await askByHand()) !== byHand) throw new Error(otherBoxUnchecked);
        if (spareInstalls && (await spareVersion(boxDirectory, run)) !== spareInstalls)
          throw new OfferedUpgradeDeferred("offer-changed");
        if (spare) await assertStillSpare(paths[0]);
        if (bypass && (await backupPermission()) !== bypass)
          throw new OfferedUpgradeDeferred("backup");
        if (mainFollows !== undefined) await assertSpareReady(boxDirectory, run, mainFollows);
        if (main) await assertStillMain(paths[0]); // A handover may have begun while it asked.
      },
      async stop() {
        await writeFileDurable(join(directory, "candidate-compose.json"), {
          compose: rawCandidate,
        });
        if (identityNote !== null)
          await writeFileDurable(join(directory, IDENTITY_CHANGE_FILE), identityNote);
        await stopUpgradeWriters({
          compose,
          run,
          stateDirectory: paths[0],
          requireRunning: Boolean(beforeAutomaticStop && !releaseState),
        });
        // GNU cp preserves sockets, and the snapshot flush cannot open them.
        for (const socket of tunnelSockets) {
          try {
            if ((await fs.lstat(socket)).isSocket()) await fs.unlink(socket);
          } catch (error) {
            if (error.code !== "ENOENT") throw error;
          }
        }
        if (!releaseState) {
          releaseState = await holdUpgradeState(paths[0], paths[0], paired);
          if (spare) await assertStillSpare(paths[0]);
          if (main) await assertStillMain(paths[0]);
          await assertNoGoLive(paths[0]); // One may have begun during the download.
          if (backedUpCount !== undefined && backedUpCount !== recordCount(paths[0]))
            throw new Error(beforeAutomaticStop ? busyVenue : changeDuringBackup);
          if (beforeAutomaticStop && !spare) assertUpgradeQuiet(paths[0], quietAt, page);
        }
      },
      async installCandidate(images) {
        await pins(images, rawCandidate);
      },
      checkCandidate,
      ...openingSteps(boxDirectory, run, {
        release,
        hold: async () => (releaseState = await holdUpgradeState(paths[0], paths[0], paired)),
      }),
      async cleanup() {
        for (const tag of tags) await removeImageTag(tag, run);
        await discardAttempt(directory);
      },
    },
  };
}

async function attemptDirectory(boxDirectory) {
  const root = `${boxDirectory}.upgrades`;
  let entries;
  try {
    entries = await fs.readdir(root);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (entries.length > 1) throw new Error("multiple upgrade attempts; inspect host status");
  return entries.length === 0 ? null : join(root, entries[0]);
}

export async function recoverInstalledUpgrade({
  boxDirectory,
  offline = false,
  run = command,
  choice,
  confirmKeep,
}) {
  const directory = await attemptDirectory(boxDirectory);
  if (directory === null) return null;
  if (offline) {
    let states;
    try {
      states = (await run("systemctl", ["is-active", "docker.service", "docker.socket"])).stdout;
    } catch (error) {
      if (error.code !== 3) throw error;
      states = error.stdout;
    }
    if (
      states
        .trim()
        .split("\n")
        .some((state) => !["inactive", "failed", "unknown"].includes(state))
    )
      throw new Error("Docker must be stopped before offline recovery");
  }
  const compose = composeFor(boxDirectory);
  const recorded = await upgradeStatus(directory);
  let releaseState;
  const release = () => {
    releaseState?.();
    releaseState = undefined;
  };
  // A restore cut part way can leave the live files incomplete; the copy still names the boxes.
  const hold = async () =>
    (releaseState ??= await holdUpgradeState(
      recorded.paths[0],
      recorded.phase === "restoring" && recorded.copied
        ? join(directory, "copies", "0")
        : undefined,
      recorded.spare || recorded.main, // Asking again could leave the box closed.
    ));
  let marker;
  try {
    marker = await recoverUpgrade({
      directory,
      resultPath: upgradeResultPath(boxDirectory),
      choice,
      confirmKeep,
      host: {
        async stop() {
          if (!offline)
            await stopUpgradeWriters({ run, compose, stateDirectory: recorded.paths[0] });
          await hold();
        },
        async installCandidate(images) {
          let candidate;
          try {
            candidate = JSON.parse(
              await fs.readFile(join(directory, "candidate-compose.json"), "utf8"),
            ).compose;
            if (typeof candidate !== "string") throw new Error("invalid candidate Compose");
          } catch {
            throw new Error("saved candidate Compose is missing or unreadable");
          }
          await pinImages(boxDirectory, images, candidate);
        },
        ...openingSteps(boxDirectory, run, { offline, hold, release }),
        async cleanup(images) {
          for (const [kind, services] of Object.entries(images))
            for (const [key, id] of Object.entries(services)) {
              const tag = `waitron-upgrade-${kind === "old" ? "old" : "candidate"}-${key}:${id.replace("sha256:", "")}`;
              try {
                await run("docker", ["image", "inspect", tag]);
              } catch (error) {
                if (error.code === 1 && /No such image/.test(error.stderr)) continue;
                throw error;
              }
              await removeImageTag(tag, run);
            }
        },
      },
    });
  } finally {
    release();
  }
  if (!offline && marker?.phase === "committed") {
    await discardAttempt(directory);
  }
  return marker;
}

// The record goes last: recovery refuses files left without it, and Waitron would not start.
async function discardAttempt(directory) {
  for (const name of await fs.readdir(directory))
    if (name !== "attempt.json")
      await fs.rm(join(directory, name), { recursive: true, force: true });
  await syncDirectory(directory);
  await fs.rm(directory, { recursive: true, force: true });
  await syncDirectory(dirname(directory));
}

// The host has no workspace runtime; these paths match the store's default-layout locks.
export async function holdUpgradeState(
  stateDirectory,
  membershipDirectory = stateDirectory,
  paired = false,
) {
  const locks = [];
  const release = () => {
    for (const lock of locks.splice(0).reverse()) lock.close();
  };
  try {
    const owner = await fs.stat(stateDirectory);
    const created = await fs.mkdir(join(stateDirectory, "venue"), {
      recursive: true,
      mode: owner.mode & 0o777,
    });
    if (created) await fs.chown(created, owner.uid, owner.gid);
    for (const name of ["recovery.lock", "venue/venue.lock"]) {
      const path = join(stateDirectory, name);
      try {
        const file = await fs.open(path, "ax", 0o600);
        try {
          await file.chown(owner.uid, owner.gid);
        } finally {
          await file.close();
        }
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
      const lock = new DatabaseSync(path);
      locks.push(lock);
      lock.exec("pragma busy_timeout = 0; begin immediate");
    }
    await assertSingleBox(membershipDirectory, paired);
    return release;
  } catch (error) {
    release();
    throw error;
  }
}

const hasTable = (db, name) =>
  db.prepare("select name from sqlite_master where type = 'table' and name = ?").get(name) !==
  undefined;

async function readBoxId(stateDirectory) {
  try {
    return parseEnv(await fs.readFile(join(stateDirectory, "trading.env"), "utf8")).WAITRON_NODE_ID;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

// packages/node-db/src/schema/node-handover.ts's list; host.test.mjs compares the two.
export const HANDOVER_CLOSED_STATES = [
  "return_complete",
  "return_abandoned",
  "replaced",
  "abandoned",
];

const noOpenHandover = (node, nodeId) =>
  !hasTable(node, "node_handover_operations") ||
  node
    .prepare("select state from node_handover_operations where node_id = ?")
    .all(nodeId)
    .every(({ state }) => HANDOVER_CLOSED_STATES.includes(state));

/** Staff can switch to the spare at any moment. What cannot be read counts as a switch. */
async function assertStillSpare(stateDirectory) {
  let waiting = false;
  try {
    // `placed.json` is not read: it stays after a switch that nobody finished.
    const staged = await readAppJson(join(stateDirectory, "pair-copy", "ready.json")).catch(
      (error) => {
        if (error.code !== "ENOENT") throw error;
      },
    );
    const nodeId = await readBoxId(stateDirectory);
    const node = new DatabaseSync(join(stateDirectory, "venue", "node.db"), { readOnly: true });
    try {
      const { mode } = node.prepare("select mode from box where node_id = ?").get(nodeId);
      waiting = mode === "mirror" && staged?.source === undefined && noOpenHandover(node, nodeId);
    } finally {
      node.close();
    }
  } catch {
    // Not shown to be a waiting spare.
  }
  if (!waiting) throw new OfferedUpgradeDeferred("offer-changed");
}

/** Its running Waitron said that it is the main box; what cannot be read counts as a switch. */
async function assertStillMain(stateDirectory) {
  let main = false;
  try {
    const nodeId = await readBoxId(stateDirectory);
    const venue = new DatabaseSync(join(stateDirectory, "venue", "venue.db"), { readOnly: true });
    const node = new DatabaseSync(join(stateDirectory, "venue", "node.db"), { readOnly: true });
    try {
      const { document } = venue.prepare("select document from node_membership where id = 1").get();
      const serving = JSON.parse(document).body.nodes.filter(
        ({ standing }) => standing === "serving-primary",
      );
      const role = node
        .prepare("select mode, singleton_role from box where node_id = ? and mode is not null")
        .get(nodeId);
      main =
        serving.length === 1 &&
        serving[0].nodeId === nodeId &&
        // A box that never changed its role may have none saved.
        (role === undefined || (role.mode === "primary" && role.singleton_role === "primary")) &&
        noOpenHandover(node, nodeId);
    } finally {
      node.close();
      venue.close();
    }
  } catch {
    // Not shown to be the main box.
  }
  if (!main) throw new OfferedUpgradeDeferred(otherBoxUnchecked);
}

/**
 * `paired` is for a box of a pair that its running Waitron let go on, before it closed: a spare
 * whose main box named the version, a main box at night, or either by hand (`pairByHand`).
 */
async function assertSingleBox(stateDirectory, paired = false) {
  const nodeId = await readBoxId(stateDirectory);
  if (paired === true) return { hasVenue: nodeId !== undefined };
  let sole = false;
  try {
    await fs.access(join(stateDirectory, "venue", "venue.db"));
    const db = new DatabaseSync(join(stateDirectory, "venue", "venue.db"), { readOnly: true });
    try {
      const row = hasTable(db, "node_membership")
        ? db.prepare("select document from node_membership where id = 1").get()
        : undefined;
      if (row) {
        const entries = JSON.parse(row.document).body?.nodes;
        if (!Array.isArray(entries)) throw new Error("saved membership is unreadable");
        const active = entries.filter((entry) => entry.standing !== "evicted");
        sole =
          active.length === 1 &&
          active[0].nodeId === nodeId &&
          active[0].standing === "serving-primary";
        if (!sole) throw new Error(otherBoxUnchecked);
      } else if (
        hasTable(db, "nodes") &&
        db.prepare("select count(*) as total from nodes").get().total > 1
      ) {
        throw new Error(otherBoxUnchecked);
      }
    } finally {
      db.close();
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (nodeId) {
    try {
      const path = join(stateDirectory, "venue", "node.db");
      await fs.access(path);
      const node = new DatabaseSync(path, { readOnly: true });
      try {
        const role = hasTable(node, "box")
          ? node
              .prepare(
                "select mode, singleton_role from box where node_id = ? and mode is not null",
              )
              .get(nodeId)
          : undefined;
        if (role && (role.mode !== "primary" || role.singleton_role !== "primary"))
          throw new Error(otherBoxUnchecked);
      } finally {
        node.close();
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  if (!sole) {
    try {
      await fs.access(join(stateDirectory, "tls", "joined.json"));
      throw new Error(otherBoxUnchecked);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return { hasVenue: nodeId !== undefined };
}

async function pinImages(boxDirectory, images, raw) {
  raw ??= await fs.readFile(join(boxDirectory, "compose.yml"), "utf8");
  await writeFileDurable(join(boxDirectory, "compose.yml"), pinnedCompose(raw, images));
}

// The shipped block layout is checked against real Compose; other YAML layouts fail before install.
function pinnedCompose(raw, images) {
  if (raw.trimStart().startsWith("{")) {
    const config = JSON.parse(raw);
    for (const [key, image] of Object.entries(images)) {
      if (config.services[key] === undefined)
        throw new Error("selected service is missing from Compose");
      config.services[key].image = image;
    }
    return JSON.stringify(config) + "\n";
  }
  let section;
  let service;
  const found = new Set();
  const lines = raw.split("\n").map((line) => {
    const top = /^([^\s#][^:]*):/.exec(line);
    if (top) {
      section = top[1];
      service = undefined;
    }
    const next = /^ {2}([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(line);
    if (section === "services" && next) service = next[1];
    if (section === "services" && images[service] !== undefined && /^ {4}image:/.test(line)) {
      found.add(service);
      return `    image: ${JSON.stringify(images[service])}`;
    }
    return line;
  });
  if (Object.keys(images).some((key) => !found.has(key)))
    throw new Error("unsupported Compose image layout");
  return lines.join("\n");
}

async function composeConfig(boxDirectory, run, input) {
  const file = input === undefined ? join(boxDirectory, "compose.yml") : "-";
  return JSON.parse(
    (
      await run(
        "docker",
        [
          "compose",
          "--project-directory",
          boxDirectory,
          "--profile",
          "staff-tunnel",
          "--profile",
          "practice-inbox",
          "-f",
          file,
          "config",
          "--format",
          "json",
        ],
        input,
      )
    ).stdout,
  );
}

async function reopenImages(boxDirectory, images, run, deciding) {
  const compose = composeFor(boxDirectory);
  const up = [
    ...compose,
    ...(images.tunnel === undefined ? [] : ["--profile", "staff-tunnel"]),
    ...(images.mailpit === undefined ? [] : ["--profile", "practice-inbox"]),
    "up",
    "-d",
    "--pull",
    "never",
    "--remove-orphans",
  ];
  await run("docker", deciding ? [...up, "--no-start"] : up);
  await restoreRestartPolicies(boxDirectory, run, deciding?.rules);
  const wait = deciding?.wait === false ? [] : ["--wait", "--wait-timeout", "180"];
  await run("docker", [...up, ...wait]);
}

export async function restoreRestartPolicies(boxDirectory, run = command, rules = {}) {
  const compose = composeFor(boxDirectory);
  const config = JSON.parse(
    (await run("docker", [...compose, "--profile", "*", "config", "--format", "json"])).stdout,
  );
  for (const [name, service] of Object.entries(config.services)) {
    const ids = (await run("docker", [...compose, "--profile", "*", "ps", "-a", "-q", name])).stdout
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (ids.length > 0)
      await run("docker", [
        "update",
        `--restart=${rules[name] ?? service.restart ?? "no"}`,
        ...ids,
      ]);
  }
}

async function candidateReference(image, run) {
  if (/@sha256:[a-f0-9]{64}$/.test(image)) return image;
  const manifest = JSON.parse(
    (await run("docker", ["manifest", "inspect", "--verbose", image])).stdout,
  );
  const entries = Array.isArray(manifest) ? manifest : [manifest];
  const descriptor = entries
    .map((entry) => entry.Descriptor)
    .find(
      (entry) =>
        entry?.platform?.os === "linux" &&
        entry.platform.architecture === (process.arch === "x64" ? "amd64" : "arm64"),
    );
  if (!/^sha256:[a-f0-9]{64}$/.test(descriptor?.digest))
    throw new Error("candidate image has no host-platform digest");
  return image.replace(/:[^/:]+$/, "") + "@" + descriptor.digest;
}

// Keep in step with scripts/box/release-list.mjs, which is not installed beside this file.
const RELEASE_REF =
  /^v(?=.{1,50}$)((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(?:0|[1-9]\d*))?)$/;
const PRODUCER = "WAITRON_PRODUCER_TAX_ID=";

const isText = (value) => typeof value === "string" && value !== "";

/** The note an earlier upgrade left in the live state, if it has the shape the server reads. */
async function liveIdentityNote(stateDirectory) {
  let note;
  try {
    note = await readAppJson(join(stateDirectory, IDENTITY_CHANGE_FILE));
  } catch {
    return null;
  }
  if (note === null) return null;
  const { version, ...texts } = note;
  return version === 1 &&
    Object.keys(texts).sort().join() === "fromProducerTaxId,producerTaxId,release" &&
    Object.values(texts).every(isText)
    ? note
    : null;
}

export async function identityChangeNote(oldImage, nextImage, stateDirectory, run) {
  const identityOf = async (image, name) => {
    const { stdout } = await run("docker", [
      "image",
      "inspect",
      image,
      "--format",
      "{{json .Config}}",
    ]);
    try {
      const config = JSON.parse(stdout);
      return {
        release: RELEASE_REF.exec(config.Labels?.["org.opencontainers.image.ref.name"])?.[1],
        // The server compares its setting trimmed (readSoftwareProducer), and otherwise exactly.
        producerTaxId: config.Env?.find((entry) => entry.startsWith(PRODUCER))
          ?.slice(PRODUCER.length)
          .trim(),
      };
    } catch {
      throw new Error(`${name} image has an unreadable configuration`);
    }
  };
  const before = await identityOf(oldImage, "installed");
  const { release, producerTaxId } = await identityOf(nextImage, "candidate");
  if (!release || !before.producerTaxId || !producerTaxId) return null;
  // While the installed release waits to open its installation, the latest record is still under
  // the producer its note replaced. The server acts only on a note naming its own release.
  const live = await liveIdentityNote(stateDirectory);
  const fromProducerTaxId =
    live?.producerTaxId === before.producerTaxId && live.release === before.release
      ? live.fromProducerTaxId
      : before.producerTaxId;
  if (producerTaxId === fromProducerTaxId) return null;
  return { version: 1, release, producerTaxId, fromProducerTaxId };
}

export async function writeIdentityNote(stateDirectory, note) {
  const owner = await fs.stat(stateDirectory);
  await writeFileDurable(join(stateDirectory, IDENTITY_CHANGE_FILE), note, owner);
}

async function removeImageTag(tag, run) {
  try {
    await run("docker", ["image", "rm", tag]);
  } catch (error) {
    if (error.code !== 1 || !/is using its referenced image/.test(error.stderr)) throw error;
  }
}

export async function assertCopyRoom(paths, directory, { run = command, statfs = fs.statfs } = {}) {
  const { stdout } = await run("du", ["-sk", "--", ...paths]);
  const bytes = stdout
    .trim()
    .split("\n")
    .reduce((total, line) => total + BigInt(line.trim().split(/\s+/)[0]) * 1024n, 0n);
  const available = await statfs(directory, { bigint: true });
  if (available.bavail * available.bsize < 2n * bytes + 16n * 1024n * 1024n)
    throw new Error("not enough room for the upgrade copy");
}

const TOLD_SYNCHRONISED =
  "The upgrade's checks were told that the box's time is synchronised; " +
  "its time service did not say so.\n";
// Under the server's wait for a status, DEFAULT_STATUS_MS in apps/server/src/box-host-client.ts.
const HOST_ANSWER_MS = 1000;

function saysSynchronised(reply) {
  try {
    const answer = JSON.parse(reply);
    return answer.ok === true && answer.synchronised === true;
  } catch {
    return false;
  }
}

const synchronisedReply = () =>
  JSON.stringify({
    ok: true,
    service: "on",
    unit: null,
    synchronised: true,
    lastSyncAt: null,
    nowMs: Date.now(),
  }) + "\n";

/** `answerSynchronised` is for the copy a check runs on alone: the live server asks the host. */
export async function clockStatusRelay({
  directory,
  socketPath = "/run/waitron-box/box.sock",
  answerSynchronised = false,
}) {
  await fs.mkdir(directory, { mode: 0o755 });
  const clients = new Set();
  let told = false;
  const forCopy = (reply) => {
    if (saysSynchronised(reply)) return reply;
    if (!told) process.stderr.write(TOLD_SYNCHRONISED);
    told = true;
    return synchronisedReply();
  };
  const server = createServer((client) => {
    clients.add(client);
    let source;
    let request = "";
    client.on("error", () => {});
    client.on("close", () => {
      clients.delete(client);
      source?.destroy();
    });
    client.on("data", (bytes) => {
      request += bytes.toString();
      if (!request.includes("\n") && request.length <= 4096) return;
      client.removeAllListeners("data");
      if (request !== "clock.status\n") {
        client.end('{"ok":false,"reason":"forbidden"}\n');
        return;
      }
      source = createConnection(socketPath);
      const limit = answerSynchronised && setTimeout(() => source.destroy(), HOST_ANSWER_MS);
      let answered = false;
      const answer = (reply) => {
        if (answered) return;
        answered = true;
        client.end(answerSynchronised && !client.destroyed ? forCopy(reply) : reply);
      };
      source.on("connect", () => source.write("clock.status\n"));
      let reply = "";
      source.on("data", (chunk) => {
        reply += chunk.toString();
        const end = reply.indexOf("\n");
        if (end >= 0) {
          answer(reply.slice(0, end + 1));
          source.destroy();
        } else if (reply.length > 4096) source.destroy();
      });
      source.on("error", () => answer('{"ok":false,"reason":"unavailable"}\n'));
      source.on("close", () => {
        clearTimeout(limit);
        answer("");
      });
    });
  });
  const path = join(directory, "box.sock");
  server.listen(path);
  await once(server, "listening");
  await fs.chmod(path, 0o666);
  return {
    async close() {
      for (const client of clients) client.destroy();
      await new Promise((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
    },
  };
}

export function upgradeEnvironment(environment = {}) {
  return (
    Object.entries(environment ?? {})
      .filter(([, value]) => value !== null)
      .map(([key, value]) => {
        if (String(value).includes("\n"))
          throw new Error("upgrade environment has a multiline value");
        return `${key}=${value}`;
      })
      .join("\n") + "\n"
  );
}

/** With `sale`, the copy also makes the test sale, while this box goes on selling. */
async function runOnlineTrial({ work, state, image, environment, identityNote, sale, run }) {
  const prefix =
    "waitron-upgrade-trial-" + createHash("sha256").update(work).digest("hex").slice(0, 16);
  const started = [];
  let operation = "capture";
  let failure, relay;
  try {
    await fs.mkdir(work, { mode: 0o755 });
    const copy = join(work, "state");
    await fs.mkdir(copy, { mode: 0o700 });
    const owner = await fs.stat(state);
    await fs.chown(copy, owner.uid, owner.gid);
    const envFile = join(work, "app.env");
    await writeFileDurable(envFile, upgradeEnvironment(environment));
    // The read-only mount cannot create SQLite's -wal and -shm files, which a clean close removes;
    // a read-only connection creates them and leaves them behind.
    for (const name of ["venue.db", "node.db"]) {
      let db;
      try {
        db = new DatabaseSync(join(state, "venue", name), { readOnly: true });
        db.prepare("select 1 from sqlite_master").get();
      } catch {
        // The capture reports a missing or unreadable database.
      } finally {
        db?.close();
      }
    }
    const clock = join(work, "clock");
    if (sale) relay = await clockStatusRelay({ directory: clock, answerSynchronised: true });
    for (operation of ["capture", "trial", ...(sale ? ["sale"] : [])]) {
      if (operation === "trial" && identityNote !== null)
        await writeIdentityNote(copy, identityNote);
      const name = `${prefix}-${operation}`;
      started.push(name);
      const mounts =
        operation === "capture"
          ? [
              `type=bind,src=${state},dst=/var/lib/waitron/state,readonly`,
              `type=bind,src=${copy},dst=/upgrade-copy`,
            ]
          : [`type=bind,src=${copy},dst=/var/lib/waitron/state`];
      if (operation === "sale") mounts.push(`type=bind,src=${clock},dst=/run/waitron-box,readonly`);
      const { stdout } = await run(
        "docker",
        [
          "run",
          "--init",
          "--rm",
          "--name",
          name,
          "--label",
          `waitron.upgrade.directory=${work}`,
          "--network",
          "none",
          "--env-file",
          envFile,
          ...mounts.flatMap((mount) => ["--mount", mount]),
          "--entrypoint",
          "node",
          image,
          "/app/upgrade-checks.js",
          operation,
          ...(operation === "capture" ? ["/upgrade-copy"] : []),
        ],
        undefined,
        { timeout: 180_000 },
      );
      const report = JSON.parse(stdout.trim().split("\n").at(-1));
      if (
        !Array.isArray(report) ||
        report.length !== 1 ||
        report[0].name !== operation ||
        report[0].ok !== true
      )
        throw new Error("missing or failed check report");
    }
  } catch (error) {
    failure = error;
  } finally {
    for (const name of started.reverse()) {
      try {
        await run("docker", ["rm", "--force", name]);
      } catch (error) {
        if (!(error.code === 1 && /no such container/i.test(error.stderr))) failure ??= error;
      }
    }
    try {
      await relay?.close();
      await fs.rm(work, { recursive: true, force: true });
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure) {
    const detail =
      failure.killed && failure.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
        ? "timed out after 180 seconds"
        : failure.stderr?.trim() || failure.message;
    throw new Error(
      `Online migration ${operation} failed: ${detail}; the selling version and its data are unchanged`,
    );
  }
  process.stderr.write(
    "Online migration trial passed (advisory); final stopped checks still required\n",
  );
}

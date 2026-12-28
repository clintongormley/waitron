import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { expect, it } from "vitest";
// First: hour-recovery-host's vi.mock of the internet clock and hour-release reaches only modules loaded after it.
import { root } from "../test/hour-recovery-host.js";
import { ALL_MODULES } from "@waitron/composition";
import { LOG_FILE_NAME, lockVenueDatabase, readVenueHolder } from "@waitron/db";
import {
  beginEnvironmentMove,
  finishEnvironmentMove,
  chooseStartAgainLeftovers,
  readStartAgainMarker,
  START_AGAIN_CHOICES_DIR,
  START_AGAIN_SET_ASIDE_DIR,
  surveyStartAgainLeftovers,
} from "@waitron/provisioning";
import {
  START_AGAIN_ADMIN_PASSWORD,
  startAgainAttempt,
} from "@waitron/provisioning/testing/start-again-attempt";

import { request } from "../test/first-fiscal.js";
import { BACKUP_KEY_PREFIX } from "./backup-keys.js";
import { resolveFirstSetupEntry } from "./first-setup-entry.js";
import { createFirstSetupResolutionActions } from "./first-setup-resolution.js";
import { createFirstSetupModuleHost } from "./module-operation-host.js";
import { restoreSecrets } from "./restore.js";
import { heldSetup } from "../test/held-setup-database.js";
import {
  clearBeforeCount,
  clearReplacedDatabases,
  restoreDatabase,
} from "./restore-file-placement.js";
import { BACKUP_STAGING_DIR, START_FREE_SPACE_FLOOR, freeSpaceAtStart } from "./start-space.js";

it.each(["committed", "complete"] as const)("cleanup with %s setup", async (status) => {
  const { venueDir, stateDir } = (await heldSetup({ status })).roots;
  const folder = ".venue.db-replaced-a1B2c3";
  await mkdir(join(venueDir, folder));
  await writeFile(join(venueDir, folder, "venue.db"), "saved");
  await clearBeforeCount(venueDir, stateDir, lockVenueDatabase, () => {});
  expect((await readdir(venueDir)).includes(folder)).toBe(status === "committed");
});

/** A box after a real Move of a found venue.db and node.db. */
async function movedBox() {
  const attempt = await startAgainAttempt(root);
  for (const name of ["venue.db", "node.db"])
    await writeFile(join(attempt.roots.venueDir, name), `found ${name} bytes`);
  const survey = await surveyStartAgainLeftovers(attempt.roots);
  if (survey?.kind !== "choice") throw new Error(`expected choice, got ${survey?.kind}`);
  const chosen = await chooseStartAgainLeftovers({
    roots: attempt.roots,
    password: START_AGAIN_ADMIN_PASSWORD,
    choice: "move",
    listed: survey.digest,
    now: () => new Date(),
    environmentKeys: {},
  });
  expect(chosen.choice).toBe("move");
  expect(await readStartAgainMarker(attempt.roots.venueDir)).toBeNull();
  const roots = attempt.roots;
  const before = await kept(roots);
  expect(
    [...before.entries()]
      .filter(([path, entry]) => path.includes(START_AGAIN_SET_ASIDE_DIR) && "bytes" in entry)
      .map(([, entry]) => ("bytes" in entry ? entry.bytes.toString() : ""))
      .sort(),
  ).toEqual(["found node.db bytes", "found venue.db bytes"]);
  expect([...before.keys()].some((path) => path.includes(START_AGAIN_CHOICES_DIR))).toBe(true);
  return { roots, before };
}

type Kept = { ino: number; bytes: Buffer } | { ino: number; names: string[] };

/** Every file and folder of the set-aside folders and the choices folder. */
async function kept(roots: { venueDir: string; stateDir: string }) {
  const out = new Map<string, Kept>();
  const walk = async (path: string) => {
    let info;
    try {
      info = await lstat(path);
    } catch {
      return;
    }
    if (info.isDirectory()) {
      const names = (await readdir(path)).sort();
      out.set(path, { ino: info.ino, names });
      for (const name of names) await walk(join(path, name));
    } else out.set(path, { ino: info.ino, bytes: await readFile(path) });
  };
  for (const dir of new Set([roots.venueDir, roots.stateDir]))
    await walk(join(dir, START_AGAIN_SET_ASIDE_DIR));
  await walk(join(roots.stateDir, START_AGAIN_CHOICES_DIR));
  return out;
}

async function claimed(roots: { venueDir: string; stateDir: string }) {
  const host = createFirstSetupModuleHost({ ...roots, modules: ALL_MODULES, environment: {} });
  await host.owner.claimFirstSetup({ environment: "production", request });
  return host;
}

it("lifetime: after a Move the next start is ordinary, and the next first setup claims", async () => {
  const { roots, before } = await movedBox();
  expect((await resolveFirstSetupEntry(roots, {})).kind).toBe("normal");
  const host = await claimed(roots);
  expect((await host.store.read())?.frozen.request.admin.email).toBe(request.admin.email);
  expect(await kept(roots)).toEqual(before);
});

it("lifetime: clearing replaced databases and freeing space at start leave the moved files", async () => {
  const { roots, before } = await movedBox();
  const replaced = join(roots.venueDir, ".venue.db-replaced-empty");
  await mkdir(replaced);
  const logDir = join(roots.stateDir, "logs");
  await mkdir(logDir);
  const rotated = join(logDir, `${LOG_FILE_NAME}.3`);
  await writeFile(rotated, "old log");
  await mkdir(join(roots.stateDir, BACKUP_STAGING_DIR), { recursive: true });
  const dump = join(
    roots.stateDir,
    BACKUP_STAGING_DIR,
    `${BACKUP_KEY_PREFIX}20261016T114000Z.dump`,
  );
  await writeFile(dump, "staged dump");
  await clearReplacedDatabases(roots.venueDir, () => {});
  await freeSpaceAtStart({
    ...roots,
    logDir,
    floor: START_FREE_SPACE_FLOOR,
    force: true,
    now: () => new Date(),
    lockVenue: lockVenueDatabase,
    readVenueHolder,
    log: () => {},
  });
  for (const swept of [replaced, rotated, dump])
    await expect(lstat(swept), swept).rejects.toMatchObject({ code: "ENOENT" });
  expect(await kept(roots)).toEqual(before);
});

it("lifetime: that setup's own Start again leaves the moved files", async () => {
  const { roots, before } = await movedBox();
  const host = await claimed(roots);
  const current = await host.resolution.inspectFirstSetupResolution();
  const ids = {
    inspectionId: current.inspectionId,
    revision: current.revision!,
    ownerGeneration: current.ownerGeneration!,
  };
  const actions = createFirstSetupResolutionActions({ ...roots, host });
  const shown = await actions.startAgainSummary({ ...ids });
  await actions.startAgainFirstSetup({
    ...ids,
    confirmMissingDatabase: { nothingFiledOrSold: true, shown },
  });
  await expect(lstat(join(roots.stateDir, "flows/setup/record.json"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(await readStartAgainMarker(roots.venueDir)).toBeNull();
  expect(await kept(roots)).toEqual(before);
});

it("lifetime: a restore placement leaves the moved files, and a backup naming one is refused", async () => {
  const { roots, before } = await movedBox();
  const staged = join(root, "staged");
  await mkdir(staged);
  await writeFile(join(staged, "venue.db"), "restored venue database");
  await restoreDatabase({
    databasePath: join(staged, "venue.db"),
    venueDir: roots.venueDir,
    stateDir: roots.stateDir,
    log: () => {},
  });
  expect(await readFile(join(roots.venueDir, "venue.db"), "utf8")).toBe("restored venue database");
  const moved = [...before.entries()].find(
    ([path, entry]) => path.endsWith("venue.db") && "bytes" in entry,
  )![0];
  await expect(
    restoreSecrets({
      entries: [
        {
          name: `secrets/${relative(roots.stateDir, moved)}`,
          bytes: Buffer.from("from the backup"),
        },
      ],
      stateDir: roots.stateDir,
      log: () => {},
    }),
  ).rejects.toMatchObject({ code: "recovery.archive_path_unsafe" });
  expect(await kept(roots)).toEqual(before);
});

it("keeps an interrupted restore through an environment Move, a new setup claim and startup cleanup", async () => {
  const roots = { stateDir: join(root, "state"), venueDir: join(root, "venue") };
  const replaced = ".venue.db-replaced-Ab12Cd";
  await mkdir(join(roots.venueDir, replaced), { recursive: true });
  await writeFile(join(roots.venueDir, replaced, "venue.db"), "only old copy");
  await writeFile(join(roots.venueDir, "venue.db.incoming"), "restoring venue");
  await writeFile(join(roots.venueDir, "node.db.incoming"), "restoring node");
  const hold = await lockVenueDatabase(roots.venueDir);
  try {
    const { folders } = await beginEnvironmentMove(roots);
    await finishEnvironmentMove(roots.stateDir);
    await claimed(roots);
    await writeFile(join(roots.venueDir, "venue.db"), "new venue");
    await clearReplacedDatabases(roots.venueDir, () => {});
    expect(await readFile(join(folders.venue, replaced, "venue.db"), "utf8")).toBe("only old copy");
    expect(await readFile(join(folders.venue, "venue.db.incoming"), "utf8")).toBe(
      "restoring venue",
    );
    expect(await readFile(join(folders.venue, "node.db.incoming"), "utf8")).toBe("restoring node");
  } finally {
    hold.release();
  }
});

it("a found-files Move saves interrupted restore files through claim and startup cleanup", async () => {
  const { roots } = await startAgainAttempt(root);
  const old = ".venue.db-replaced-Ab12Cd";
  await mkdir(join(roots.venueDir, old));
  const venue = ["venue.db", "venue.db.incoming", "node.db.incoming", old + "/venue.db"];
  const state = [
    "secrets.env.restore-previous",
    "secrets.env.incoming",
    "tls/ca.key.incoming",
    "tls/ca.key.incoming.tmp",
  ];
  await mkdir(join(roots.stateDir, "tls"), { recursive: true });
  await writeFile(join(roots.stateDir, "tls/joined.json"), "joined");
  for (const name of venue) await writeFile(join(roots.venueDir, name), name);
  for (const name of state) await writeFile(join(roots.stateDir, name), name);
  const survey = await surveyStartAgainLeftovers(roots);
  if (survey?.kind !== "choice") throw new Error(JSON.stringify(survey));
  expect(
    survey.units.flatMap((unit) => unit.pieces).filter((name) => name.startsWith("tls")),
  ).toEqual(["tls/ca.key.incoming", "tls/ca.key.incoming.tmp"]);
  await chooseStartAgainLeftovers({
    roots,
    password: START_AGAIN_ADMIN_PASSWORD,
    choice: "move",
    listed: survey.digest,
    now: () => new Date(),
    environmentKeys: {},
  });
  await claimed(roots);
  await clearReplacedDatabases(roots.venueDir, () => {});
  const saved = await kept(roots);
  for (const name of [...venue, ...state])
    expect(
      [...saved.values()].some((entry) => "bytes" in entry && entry.bytes.toString() === name),
      name,
    ).toBe(true);
});

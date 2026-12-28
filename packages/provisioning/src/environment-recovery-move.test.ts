import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { lockVenueDatabase } from "@waitron/db";
import { ENVIRONMENT_RECOVERY_MOVE_FILE, STATE_LAYOUT } from "@waitron/store";
import { FIRST_SETUP_HOST_FILES } from "./first-setup-state.js";
import {
  archiveBeforeReset,
  beginEnvironmentMove,
  beginSetupMove,
  resumeEnvironmentMove,
  finishEnvironmentMove,
} from "./environment-recovery-move.js";
import { setAsideDestinations, setAsideStateFolders } from "./first-setup-start-again-set-aside.js";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});
async function fixture() {
  const stateDir = await fs.mkdtemp(join(tmpdir(), "environment-move-"));
  dirs.push(stateDir);
  const venueDir = join(stateDir, "venue");
  await fs.mkdir(venueDir);
  return { stateDir: await fs.realpath(stateDir), venueDir: await fs.realpath(venueDir) };
}
async function put(path: string, bytes = path) {
  await fs.mkdir(dirname(path), { recursive: true });
  await fs.writeFile(path, bytes);
}

it("discards active and staged disk roots before moving venue files aside", async () => {
  const roots = await fixture();
  const active = "disk-root/1234567890abcdef";
  const staged = "flows/restore/disk-root";
  const interrupted = "scratch/restore-flow-ea29b6bd-4dae-41ea-bcd8-1a07ceb77fa9/disk-root.tmp";
  await put(join(roots.stateDir, active), "active root");
  await put(join(roots.stateDir, staged), "staged root");
  await put(join(roots.stateDir, interrupted), "interrupted root");
  await put(join(roots.stateDir, "flows/restore/record.json"), "restore record");
  const { folders } = await beginEnvironmentMove(roots);
  for (const root of [roots.stateDir, folders.state]) {
    await expect(fs.lstat(join(root, active))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(fs.lstat(join(root, staged))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(fs.lstat(join(root, interrupted))).rejects.toMatchObject({ code: "ENOENT" });
  }
  expect(await fs.readFile(join(folders.state, "flows/restore/record.json"), "utf8")).toBe(
    "restore record",
  );
});

it("sets aside registered venue state, keeps unrelated files and preserves first-setup claims", async () => {
  const roots = await fixture();
  const keep = [
    "spare-space",
    "spare-space.released",
    "recovery.lock",
    "flows/setup/start-again-guesses.json",
    "recovery.json",
    "start-reports.json",
    "logs",
    "tls",
    "records",
    "venue",
    "environment-recovery-move.json",
    "replaced-reset.json",
  ];
  const stateNames = [
    ...new Set([...STATE_LAYOUT.map((entry) => entry.name), ...FIRST_SETUP_HOST_FILES]),
  ].filter(
    (name) => !keep.includes(name) && name !== "backup-room-note.json" && name !== "disk-root",
  );
  for (const name of stateNames) await put(join(roots.stateDir, name, "retained"));
  const venueNames = [
    "venue.db-wal",
    "venue.db-shm",
    "venue.db-journal",
    "venue.db",
    "node.db-wal",
    "node.db-shm",
    "node.db-journal",
    "node.db",
    ".venue.db-litestream",

    "first-setup-workspaces",
    "first-setup-selection.json",
    "first-setup-retirement.json",
    "first-setup-workspace.json",
  ];
  for (const name of venueNames) await put(join(roots.venueDir, name), `old ${name}`);
  for (const name of [
    "tls/server.key",
    "logs/waitron.log",
    "records/previous",
    "unknown.txt",
    "spare-space",
    "spare-space.released",
    "replaced-reset.json",
  ])
    await put(join(roots.stateDir, name));
  await put(join(roots.stateDir, "backup-room-note.json"));
  const hold = await lockVenueDatabase(roots.venueDir);
  hold.release();
  const unrelated = join(roots.venueDir, "node.db.incoming", "notes");
  await put(unrelated, "operator");
  const link = join(roots.venueDir, "venue.db.incoming");
  await fs.symlink(unrelated, link);
  const lockBytes = await fs.readFile(join(roots.venueDir, "venue.lock"));
  const result = await beginEnvironmentMove(roots);
  for (const name of stateNames) {
    expect(await fs.readFile(join(result.folders.state, name, "retained"), "utf8")).toBe(
      join(roots.stateDir, name, "retained"),
    );
    await expect(fs.lstat(join(roots.stateDir, name))).rejects.toMatchObject({ code: "ENOENT" });
  }
  for (const name of venueNames)
    expect(await fs.readFile(join(result.folders.venue, name), "utf8")).toBe(`old ${name}`);
  for (const name of [
    "tls/server.key",
    "logs/waitron.log",
    "records/previous",
    "unknown.txt",
    "spare-space",
    "spare-space.released",
    "replaced-reset.json",
  ])
    expect(await fs.readFile(join(roots.stateDir, name), "utf8")).toBe(join(roots.stateDir, name));
  expect(await fs.readlink(link)).toBe(unrelated);
  expect(await fs.readFile(unrelated, "utf8")).toBe("operator");
  expect(await fs.readFile(join(roots.venueDir, "venue.lock"))).toEqual(lockBytes);
  await expect(fs.lstat(join(roots.stateDir, "backup-room-note.json"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect((await resumeEnvironmentMove(roots))?.folders).toEqual(result.folders);
  await finishEnvironmentMove(roots.stateDir);
  expect(await resumeEnvironmentMove(roots)).toBeNull();
});

it("moves joined TLS authority with its saved backup destination", async () => {
  const roots = await fixture();
  await put(join(roots.stateDir, "tls/joined.json"), "joined");
  const child = "tls/ca.key.incoming";
  await put(join(roots.stateDir, child), "staged");
  await put(join(roots.stateDir, "tls/server.key"), "old authority");
  await put(join(roots.stateDir, "backup.env"), "old bucket");
  const result = await beginEnvironmentMove(roots);
  expect(await fs.readFile(join(result.folders.state, child), "utf8")).toBe("staged");
  const record = JSON.parse(
    await fs.readFile(join(roots.stateDir, ENVIRONMENT_RECOVERY_MOVE_FILE), "utf8"),
  ) as { pieces: unknown[] };
  expect(record.pieces).toContainEqual({ root: "state", path: "tls" });
  expect(record.pieces).not.toContainEqual({ root: "state", path: child });
  expect(await fs.readFile(join(result.folders.state, "tls/server.key"), "utf8")).toBe(
    "old authority",
  );
  expect(await fs.readFile(join(result.folders.state, "backup.env"), "utf8")).toBe("old bucket");
  await expect(fs.lstat(join(roots.stateDir, "tls"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("resumes a cut Move and refuses to overwrite a destination", async () => {
  const roots = await fixture();
  await put(join(roots.venueDir, "venue.db"), "database");
  await put(join(roots.stateDir, "secrets.env"), "ring");
  await put(join(roots.venueDir, ".venue.db-replaced-Ab12Cd/venue.db"), "previous");
  await put(join(roots.venueDir, "venue.db.incoming"), "incoming venue");
  await put(join(roots.venueDir, "node.db.incoming"), "incoming node");
  await put(join(roots.venueDir, ".venue.db-replaced-notes"), "operator");
  let moved = 0;
  await expect(
    beginEnvironmentMove(roots, {
      ...fs,
      rename: async (from, to) => {
        if (!from.includes(".first-setup-set-aside-probe-") && ++moved === 2)
          throw new Error("power cut");
        await fs.rename(from, to);
      },
    }),
  ).rejects.toMatchObject({ code: "setup.environment_move_unfinished" });
  const result = await resumeEnvironmentMove(roots);
  expect(await fs.readFile(join(result!.folders.state, "secrets.env"), "utf8")).toBe("ring");
  expect(await fs.readFile(join(result!.folders.venue, "venue.db"), "utf8")).toBe("database");
  const saved = result!.folders.venue;
  expect(await fs.readFile(join(saved, ".venue.db-replaced-Ab12Cd/venue.db"), "utf8")).toBe(
    "previous",
  );
  expect(await fs.readFile(join(saved, "venue.db.incoming"), "utf8")).toBe("incoming venue");
  expect(await fs.readFile(join(saved, "node.db.incoming"), "utf8")).toBe("incoming node");
  expect(await fs.readFile(join(roots.venueDir, ".venue.db-replaced-notes"), "utf8")).toBe(
    "operator",
  );
  await put(join(roots.venueDir, "venue.db"), "new source");
  await expect(resumeEnvironmentMove(roots)).rejects.toMatchObject({
    code: "setup.environment_move_unfinished",
  });
  expect(await fs.readFile(join(result!.folders.venue, "venue.db"), "utf8")).toBe("database");
});

it("refuses to move an unrelated venue file named in a damaged recovery record", async () => {
  const roots = await fixture();
  const notes = join(roots.venueDir, "notes.txt");
  await put(notes, "Keep these notes");
  const { setAside } = await beginEnvironmentMove(roots);
  await put(
    join(roots.stateDir, ENVIRONMENT_RECOVERY_MOVE_FILE),
    JSON.stringify({ version: 1, roots, setAside, pieces: [{ root: "venue", path: "notes.txt" }] }),
  );

  await expect(resumeEnvironmentMove(roots)).rejects.toMatchObject({
    code: "setup.environment_move_unfinished",
  });
  expect(await fs.readFile(notes, "utf8")).toBe("Keep these notes");
});

it.each([".venue.db-replaced-x/../notes.txt", ".venue.db-replaced-x\\notes.txt"])(
  "refuses a restore folder with a path separator in the Move record: %s",
  async (path) => {
    const roots = await fixture();
    const { setAside } = await beginEnvironmentMove(roots);
    await put(
      join(roots.stateDir, ENVIRONMENT_RECOVERY_MOVE_FILE),
      JSON.stringify({ version: 1, roots, setAside, pieces: [{ root: "venue", path }] }),
    );
    await expect(resumeEnvironmentMove(roots)).rejects.toMatchObject({
      code: "setup.environment_move_unfinished",
    });
  },
);

it("keeps local history live through a setup Move and its restart, setting staged secrets aside", async () => {
  const roots = await fixture();
  const live = ["handover/source", "problem-reports/one", "setup-clock-step.json"];
  const record = join(roots.stateDir, "module-records/local.json");
  const history = JSON.stringify({ version: 1, prepared: [], retained: { local: "kept" } });
  await put(record, history);
  const staged = [
    "module-records/local.json.incoming",
    "tls/ca.key.incoming.tmp",
    "secrets.env.restore-previous",
  ];
  for (const name of [...live, ...staged]) await put(join(roots.stateDir, name), name);
  await put(join(roots.venueDir, "venue.db"), "saved");
  await beginSetupMove(roots);
  const result = await resumeEnvironmentMove(roots);
  expect(await fs.readFile(record, "utf8")).toBe(history);
  for (const name of live) expect(await fs.readFile(join(roots.stateDir, name), "utf8")).toBe(name);
  for (const name of staged) {
    expect(await fs.readFile(join(result!.folders.state, name), "utf8")).toBe(name);
    await expect(fs.lstat(join(roots.stateDir, name))).rejects.toMatchObject({ code: "ENOENT" });
  }
  expect(await fs.readFile(join(result!.folders.venue, "venue.db"), "utf8")).toBe("saved");
});

it("skips a linked TLS folder without touching its staged secrets", async () => {
  const roots = await fixture();
  await put(join(roots.venueDir, "ca.key.incoming"), "key");
  await fs.symlink(roots.venueDir, join(roots.stateDir, "tls"));
  await beginEnvironmentMove(roots);
  expect(await fs.readFile(join(roots.stateDir, "tls/ca.key.incoming"), "utf8")).toBe("key");
});

it("refuses a linked module folder before moving the database", async () => {
  const roots = await fixture();
  await put(join(roots.venueDir, "venue.db"), "original");
  await fs.symlink(roots.venueDir, join(roots.stateDir, "module-records"));
  await expect(beginSetupMove(roots)).rejects.toMatchObject({
    code: "setup.environment_move_unfinished",
  });
  expect(await fs.readFile(join(roots.venueDir, "venue.db"), "utf8")).toBe("original");
});

it("copies nested history into a set-aside folder before a reset and leaves the originals", async () => {
  const roots = await fixture();
  const history = [
    "module-records/local.json",
    "handover/source/2026/answer.json",
    "handover/source/note",
    "problem-reports/one/report.json",
  ];
  for (const name of history) await put(join(roots.stateDir, name), `kept ${name}`);
  await put(join(roots.stateDir, "secrets.env"), "ring");
  let skipped = 0;
  await archiveBeforeReset(roots, () => skipped++);

  const kept = await setAsideStateFolders(roots.stateDir);
  expect(kept).toHaveLength(1);
  expect((await fs.readdir(kept[0]!)).sort()).toEqual([
    "handover",
    "module-records",
    "problem-reports",
  ]);
  for (const root of [roots.stateDir, kept[0]!])
    for (const name of history)
      expect(await fs.readFile(join(root, name), "utf8")).toBe(`kept ${name}`);
  expect((await fs.stat(join(kept[0]!, "handover/source"))).mode & 0o777).toBe(0o700);
  expect(skipped).toBe(0);
});

it("makes no set-aside folder before a reset when there is no history", async () => {
  const roots = await fixture();
  await put(join(roots.stateDir, "secrets.env"), "ring");
  await archiveBeforeReset(roots, () => {});
  expect((await fs.readdir(roots.stateDir)).sort()).toEqual(["secrets.env", "venue"]);
});

/** Each leaves `name` in a shape the history copy refuses. */
const faults: [string, (stateDir: string, name: string) => Promise<void>][] = [
  ["is a file", (stateDir, name) => put(join(stateDir, name))],
  [
    "is a link to a folder",
    async (stateDir, name) => {
      await put(join(stateDir, "elsewhere/notes"));
      await fs.symlink(join(stateDir, "elsewhere"), join(stateDir, name));
    },
  ],
  [
    "holds a link",
    async (stateDir, name) => {
      await put(join(stateDir, name, "nested/notes"));
      await fs.symlink(join(stateDir, name, "nested/notes"), join(stateDir, name, "nested/link"));
    },
  ],
];

it.each(faults)(
  "refuses the reset copy when a history folder %s, removing only its own set-aside folder",
  async (_shape, damage) => {
    const roots = await fixture();
    const earlier = join(roots.stateDir, setAsideDestinations("earlier").state);
    await put(join(earlier, "handover/source"), "earlier reset");
    await put(join(roots.stateDir, "module-records/local.json"), "records");
    await damage(roots.stateDir, "handover");
    let skipped = 0;
    await expect(archiveBeforeReset(roots, () => skipped++)).rejects.toMatchObject({
      code: "setup.environment_move_unfinished",
    });
    expect(await setAsideStateFolders(roots.stateDir)).toEqual([earlier]);
    expect(await fs.readFile(join(earlier, "handover/source"), "utf8")).toBe("earlier reset");
    expect(skipped).toBe(0);
  },
);

it.each(faults)(
  "skips problem reports and keeps the other history when that folder %s",
  async (_shape, damage) => {
    const roots = await fixture();
    await put(join(roots.stateDir, "module-records/local.json"), "records");
    await put(join(roots.stateDir, "handover/source"), "handover");
    await damage(roots.stateDir, "problem-reports");
    let skipped = 0;
    await archiveBeforeReset(roots, () => skipped++);
    expect(skipped).toBe(1);
    const kept = await setAsideStateFolders(roots.stateDir);
    expect(kept).toHaveLength(1);
    expect((await fs.readdir(kept[0]!)).sort()).toEqual(["handover", "module-records"]);
    expect(await fs.readFile(join(kept[0]!, "module-records/local.json"), "utf8")).toBe("records");
    expect(await fs.readFile(join(kept[0]!, "handover/source"), "utf8")).toBe("handover");
  },
);

/**
 * Every file that replaces or removes the live `venue.db` deletes the backup room note first, so
 * the start never trusts a note written for a database that is gone. A file that names `venue.db`
 * beside a removal or copy is either on REPLACES (it must call `deleteBackupRoomNote(`,
 * or `wipeVenueDatabases(` in restore-request.ts) or on
 * CO_NAMERS (with the reason it never touches the live database); any other such file fails.
 *
 * Weaker than its name: it reads TEXT. A non-test `.ts` file under `apps/<app>/src` or
 * `packages/<package>/src` matches when it names `VENUE_FILE`, or `venue.db` right after a quote or
 * a `/`, and also one of the words `rm`, `rename`, `unlink`, `copyFile`, `cp`, `removeAndSync` or
 * `rmdir`. It does not see a whole-folder `rm` that takes `venue.db` with it without naming it, a
 * copy-like write under another function name, a `venue.db` path built from pieces, or shell; and
 * a REPLACES file passes on one call, not one per path that changes the database.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

const NAMES_VENUE = /\bVENUE_FILE\b|["'`/]venue\.db["'`]/;
const REMOVES = /\b(rm|rename|unlink|copyFile|cp|removeAndSync|rmdir)\b/;
const DELETES_NOTE = /\bdeleteBackupRoomNote\(/;

/** Files that replace or remove the live venue.db. Matched or not, each must delete the note. */
const REPLACES: readonly string[] = [
  "apps/server/src/db-wipe.ts",
  "apps/server/src/handover-place-copy.ts",
  "apps/server/src/replaced-reset.ts",
  "apps/server/src/restore-file-placement.ts",
  "apps/server/src/restore.ts",
  "apps/server/src/restore-request.ts",
  "apps/server/src/spare-copy-placement.ts",
  "packages/provisioning/src/environment-recovery-move.ts",
  "packages/provisioning/src/first-setup-start-again-deletion.ts",
  "packages/provisioning/src/first-setup-start-again-set-aside.ts",
  "packages/provisioning/src/go-live-swap.ts",
];

/** Files that name venue.db beside a removal or copy without touching the live database. */
const CO_NAMERS: Readonly<Record<string, string>> = {
  "apps/server/src/backup-archive-file.ts": "unlinks its own archive copy in a scratch folder",
  "apps/server/src/backup-room-note.ts":
    "writes the note; its rename and unlink touch the note's own files",
  "apps/server/src/backup-verification.ts":
    "places a backup in a scratch folder and removes that folder",
  "apps/server/src/emergency-copy-placement.ts":
    "reads venue.db and never replaces or removes it; copies in and renames only node.db, and removes its scratch folder",
  "apps/server/src/finish-adoption.ts":
    "reads the live database; removes only the pending-adoption marker",
  "apps/server/src/first-setup-database-holdings.ts":
    "reads the live database; removes only its scratch folder",
  "apps/server/src/go-live-swap-start.ts":
    "reads the box's venue.db; removes only what is under the go-live folder and old disk keys",
  "apps/server/src/handover-capture.ts":
    "removes only its own unsigned final copy under the state folder's handover folder",
  "apps/server/src/handover-copy-from-backup.ts":
    "stages only a checked copy under pair-copy, not the live database",
  "apps/server/src/handover-copy-selection.ts":
    "discards only a staged copy under pair-copy, not the live database",
  "apps/server/src/installer-disk-inspection.ts":
    "reads a snapshot of venue.db and removes only its scratch file and directories",
  "apps/server/src/node-entry.ts": "names venue.db in prose and `docker compose run --rm`",
  "apps/server/src/recovery-preparation.ts":
    "reads the live database; removes only its staging folder",
  "apps/server/src/reset-request.ts":
    "checks venue.db exists; removes its own marker and state files",
  "apps/server/src/restore-flow.ts": "removes only restore attachments under flows/restore",
  "apps/server/src/restore-handover.ts":
    "copies a database into a scratch folder to read it, and removes that folder",
  "apps/server/src/restore-stream.ts": "restores into a scratch folder it removes",
  "apps/server/src/spare-copy.ts": "removes only its own pair-copy folder",
  "apps/server/src/spare-follow.ts": "removes only its own scratch follower folder",
  "apps/server/src/start-backup-room-record.ts":
    "names venue.db in prose; unlinks only the start's deletion record",
  "apps/server/src/testing/handover-placed-copy.ts": "test harness: a spare's own stopped files",
  "apps/server/src/testing/staged-hour-crash.ts": "test harness: a scratch box it removes",
  "apps/server/src/testing/staged-hour-restore.ts": "test harness: a scratch box it removes",
  "apps/server/src/testing/stream-loop-scenario.ts": "test harness: scratch folders it removes",
  "apps/server/src/testing/taken-over-box.ts": "test harness: a scratch folder it removes",
  "packages/stream/src/restore.ts": "removes its own configuration file",
  "packages/stream/src/supervisor.ts": "removes its pid file and venue.db's Litestream folder",
};

function sourceFilesIn(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    if (entry.startsWith(".")) continue;
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) out.push(...sourceFilesIn(full));
    else if (stats.isFile() && entry.endsWith(".ts") && !entry.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

function srcRoots(): string[] {
  const roots: string[] = [];
  for (const top of ["apps", "packages"]) {
    for (const entry of readdirSync(join(ROOT, top))) {
      const src = join(ROOT, top, entry, "src");
      try {
        if (statSync(src).isDirectory()) roots.push(src);
      } catch {
        // A package with no src folder has nothing to scan.
      }
    }
  }
  return roots;
}

type Source = { path: string; text: string };

const matches = (text: string) => NAMES_VENUE.test(text) && REMOVES.test(text);

/** Every way the tree breaks the rule, one line each. */
function problems(files: readonly Source[]): string[] {
  const found: string[] = [];
  for (const { path, text } of files) {
    if (REPLACES.includes(path)) {
      const deletesNote =
        path === "apps/server/src/restore-request.ts" ? /\bwipeVenueDatabases\(/ : DELETES_NOTE;
      if (!deletesNote.test(text)) found.push(`${path}: replaces venue.db, never deletes the note`);
    } else if (matches(text) && !(path in CO_NAMERS))
      found.push(`${path}: names venue.db beside a removal or copy, on neither list`);
  }
  for (const path of REPLACES)
    if (!files.some((file) => file.path === path)) found.push(`${path}: listed, not found`);
  for (const path of Object.keys(CO_NAMERS))
    if (!files.some((file) => file.path === path && matches(file.text)))
      found.push(`${path}: listed as a co-namer, no longer matches`);
  return found.sort();
}

function tree(): Source[] {
  return srcRoots()
    .flatMap(sourceFilesIn)
    .map((file) => ({
      path: relative(ROOT, file).split(sep).join("/"),
      text: readFileSync(file, "utf8"),
    }));
}

describe("the backup room note guard (weaker than its name: reads text)", () => {
  it("every file that replaces or removes venue.db deletes the note, and every other match is listed", () => {
    expect(problems(tree())).toEqual([]);
  });

  it("refuses an unlisted match and a replacing file without the call; passes the legitimate shapes", () => {
    const real = tree();
    const without = (path: string) => real.filter((file) => file.path !== path);
    const restore = real.find((file) => file.path === "apps/server/src/restore.ts")!;
    expect(
      problems([
        ...without(restore.path),
        { path: restore.path, text: restore.text.replaceAll("deleteBackupRoomNote(", "x(") },
      ]),
    ).toEqual(["apps/server/src/restore.ts: replaces venue.db, never deletes the note"]);
    expect(
      problems([
        ...real,
        { path: "apps/server/src/stray.ts", text: 'await rm(join(dir, "venue.db"));' },
        { path: "apps/server/src/copies.ts", text: 'await copyFile(from, join(dir, "venue.db"));' },
        {
          path: "apps/server/src/syncs.ts",
          text: 'await removeAndSync(join(dir, "venue.db"), "file");',
        },
        { path: "apps/server/src/template.ts", text: "await rm(`${dir}/venue.db`);" },
        { path: "apps/server/src/reads.ts", text: 'await lstat(join(dir, "venue.db"));' },
        { path: "apps/server/src/removes.ts", text: "await rm(dir);" },
      ]),
    ).toEqual(
      ["copies", "stray", "syncs", "template"].map(
        (name) =>
          `apps/server/src/${name}.ts: names venue.db beside a removal or copy, on neither list`,
      ),
    );
  });

  it("requires the staged retry's wipe and the shared wipe's note deletion", () => {
    const files = tree();
    for (const [path, call] of [
      ["apps/server/src/restore-request.ts", "wipeVenueDatabases("],
      ["apps/server/src/db-wipe.ts", "deleteBackupRoomNote("],
    ]) {
      expect(
        problems(
          files.map((file) =>
            file.path === path ? { ...file, text: file.text.replaceAll(call!, "x(") } : file,
          ),
        ),
      ).toEqual([`${path}: replaces venue.db, never deletes the note`]);
    }
  });
});

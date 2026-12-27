import * as fs from "node:fs/promises";
import { delimiter, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { expect, it, onTestFinished, vi } from "vitest";
import { REPLACED_FILE } from "../../../packages/store/src/state-layout.js";
import { changeSinceCopy, copyStoppedTree, restoreStoppedTree } from "./copy.mjs";

const gnuCopy =
  process.platform === "darwin"
    ? execFileSync("which", ["gcp"], { encoding: "utf8" }).trim()
    : null;

async function fixture() {
  const root = await fs.mkdtemp(join(tmpdir(), "waitron-upgrade-copy-"));
  onTestFinished(() => fs.rm(root, { recursive: true, force: true }));
  if (gnuCopy !== null) {
    const bin = join(root, "bin");
    await fs.mkdir(bin);
    await fs.symlink(gnuCopy, join(bin, "cp"));
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
    onTestFinished(() => vi.unstubAllEnvs());
  }
  const source = join(root, "state");
  const destination = join(root, "saved-state");
  await fs.mkdir(source, { mode: 0o700 });
  await fs.writeFile(join(source, "venue.db"), "original venue bytes", { mode: 0o600 });
  return { root, source, destination };
}

it("keeps an independent stopped copy with its permissions, timestamps and links", async () => {
  const { source, destination } = await fixture();
  const file = join(source, "venue.db");
  const saved = join(destination, "venue.db");
  const time = new Date("2026-11-01T12:00:00Z");
  await fs.utimes(file, time, time);
  await fs.link(file, join(source, "hard-link"));
  await fs.symlink("venue.db", join(source, "current"));

  await copyStoppedTree(source, destination);
  await fs.writeFile(file, "changed candidate bytes");

  expect(await fs.readFile(saved, "utf8")).toBe("original venue bytes");
  const originalStat = await fs.stat(file);
  const savedStat = await fs.stat(saved);
  expect(savedStat.ino).not.toBe(originalStat.ino);
  expect(savedStat.mode & 0o777).toBe(0o600);
  expect([savedStat.uid, savedStat.gid]).toEqual([originalStat.uid, originalStat.gid]);
  expect(savedStat.mtime.toISOString()).toBe("2026-11-01T12:00:00.000Z");
  expect((await fs.stat(destination)).mode & 0o777).toBe(0o700);
  expect(await fs.readlink(join(destination, "current"))).toBe("venue.db");
  expect((await fs.stat(join(destination, "hard-link"))).ino).toBe(savedStat.ino);
});

it("flushes copied files before their directories and the destination's parent", async () => {
  const { root, source, destination } = await fixture();
  await fs.mkdir(join(source, "nested"));
  await fs.writeFile(join(source, "nested", "node.db"), "node bytes");
  const handle = await fs.open(join(source, "venue.db"), "r");
  const prototype = Object.getPrototypeOf(handle);
  const sync = prototype.sync;
  await handle.close();
  const flushed = [];
  const spy = vi.spyOn(prototype, "sync").mockImplementation(async function () {
    flushed.push((await this.stat()).ino);
    return sync.call(this);
  });
  onTestFinished(() => spy.mockRestore());

  await copyStoppedTree(source, destination);

  const inode = async (path) => (await fs.stat(path)).ino;
  expect(new Set(flushed)).toEqual(
    new Set(
      await Promise.all(
        [
          join(destination, "nested", "node.db"),
          join(destination, "nested"),
          join(destination, "venue.db"),
          destination,
          root,
        ].map(inode),
      ),
    ),
  );
  expect(flushed.indexOf(await inode(join(destination, "nested", "node.db")))).toBeLessThan(
    flushed.indexOf(await inode(join(destination, "nested"))),
  );
  expect(flushed.indexOf(await inode(join(destination, "venue.db")))).toBeLessThan(
    flushed.indexOf(await inode(destination)),
  );
  expect(flushed.at(-1)).toBe(await inode(root));
  await fs.mkdir(join(destination, "nested.lock"));
  await fs.writeFile(join(destination, "nested.lock", "other.lock"), "");
  await restoreStoppedTree(destination, source, ["venue.lock"]);
  expect(flushed).toContain(await inode(join(source, "nested.lock", "other.lock")));
});

it("copies a stopped configuration file and surfaces a refused flush", async () => {
  const { root, source, destination } = await fixture();
  const config = join(root, ".env");
  await fs.writeFile(config, "WAITRON_IMAGE=old\n", { mode: 0o600 });
  await copyStoppedTree(config, join(root, "saved.env"));
  expect(await fs.readFile(join(root, "saved.env"), "utf8")).toBe("WAITRON_IMAGE=old\n");
  const handle = await fs.open(config, "r");
  const prototype = Object.getPrototypeOf(handle);
  await handle.close();
  const refused = Object.assign(new Error("flush refused"), { code: "EIO" });
  const spy = vi.spyOn(prototype, "sync").mockRejectedValue(refused);
  onTestFinished(() => spy.mockRestore());

  await expect(copyStoppedTree(source, destination)).rejects.toBe(refused);
});

it("refuses an existing destination without overwriting it", async () => {
  const { source, destination } = await fixture();
  await fs.mkdir(destination);
  await fs.writeFile(join(destination, "venue.db"), "earlier recovery copy");

  await expect(copyStoppedTree(source, destination)).rejects.toThrow("destination exists");
  expect(await fs.readFile(join(destination, "venue.db"), "utf8")).toBe("earlier recovery copy");
});

it("refuses a destination inside the source, including through a parent link", async () => {
  const { root, source } = await fixture();
  await fs.symlink(source, join(root, "linked-state"));

  await expect(copyStoppedTree(source, join(source, "copy"))).rejects.toThrow("inside source");
  await expect(copyStoppedTree(source, join(root, "linked-state", "copy"))).rejects.toThrow(
    "inside source",
  );
  expect(await fs.readdir(source)).toEqual(["venue.db"]);
});

it("restores a stopped volume in place, removes candidate-only files and can repeat", async () => {
  const { root, source, destination } = await fixture();
  await copyStoppedTree(source, destination);
  const volumeInode = (await fs.stat(source)).ino;
  await fs.writeFile(join(source, "venue.db"), "partly upgraded bytes");
  await fs.writeFile(join(source, "new-file"), "candidate only");
  const outside = join(root, "outside");
  await fs.mkdir(outside);
  await fs.writeFile(join(outside, "kept"), "outside volume");
  await fs.symlink(outside, join(source, "new-link"));
  const { restoreStoppedTree } = await import("./copy.mjs");

  await restoreStoppedTree(destination, source);

  expect((await fs.stat(source)).ino).toBe(volumeInode);
  expect(await fs.readdir(source)).toEqual(["venue.db"]);
  expect(await fs.readFile(join(source, "venue.db"), "utf8")).toBe("original venue bytes");
  expect(await fs.readFile(join(outside, "kept"), "utf8")).toBe("outside volume");
  await fs.writeFile(join(source, "venue.db"), "interrupted restore bytes");
  await restoreStoppedTree(destination, source);
  expect(await fs.readFile(join(source, "venue.db"), "utf8")).toBe("original venue bytes");
  expect(await fs.readFile(join(destination, "venue.db"), "utf8")).toBe("original venue bytes");
});

it("restores a stopped configuration file with its private permissions", async () => {
  const { root } = await fixture();
  const saved = join(root, "saved.env");
  const live = join(root, ".env");
  await fs.writeFile(saved, "WAITRON_IMAGE=old\n", { mode: 0o600 });
  await fs.writeFile(live, "WAITRON_IMAGE=candidate\n", { mode: 0o644 });
  const { restoreStoppedTree } = await import("./copy.mjs");

  await restoreStoppedTree(saved, live);

  expect(await fs.readFile(live, "utf8")).toBe("WAITRON_IMAGE=old\n");
  expect((await fs.stat(live)).mode & 0o777).toBe(0o600);
  expect(await fs.readFile(saved, "utf8")).toBe("WAITRON_IMAGE=old\n");
});

it("refuses to clear a volume that holds its only recovery copy", async () => {
  const { source } = await fixture();
  const savedInside = join(source, "saved");
  await fs.mkdir(savedInside);
  await fs.writeFile(join(savedInside, "venue.db"), "only recovery copy");
  const { restoreStoppedTree } = await import("./copy.mjs");

  await expect(restoreStoppedTree(savedInside, source)).rejects.toThrow("overlap");
  expect(await fs.readFile(join(savedInside, "venue.db"), "utf8")).toBe("only recovery copy");
  expect(await fs.readFile(join(source, "venue.db"), "utf8")).toBe("original venue bytes");
});

it("leaves the live volume intact when the recovery copy cannot be read", async () => {
  const { root, source } = await fixture();
  const { restoreStoppedTree } = await import("./copy.mjs");

  await expect(restoreStoppedTree(join(root, "missing"), source)).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(await fs.readFile(join(source, "venue.db"), "utf8")).toBe("original venue bytes");
});

it("refuses a linked snapshot root rather than reporting a rollback with candidate bytes", async () => {
  const { root, source, destination } = await fixture();
  const link = join(root, "linked-state");
  await fs.symlink(source, link);
  const { restoreStoppedTree } = await import("./copy.mjs");
  await expect(copyStoppedTree(link, destination)).rejects.toThrow("symlink");
  await expect(restoreStoppedTree(link, destination)).rejects.toThrow("symlink");
  expect(await fs.readFile(join(source, "venue.db"), "utf8")).toBe("original venue bytes");
});

it("refuses a linked restore destination without clearing the linked folder", async () => {
  const { root, source, destination } = await fixture();
  await copyStoppedTree(source, destination);
  const link = join(root, "linked-state");
  await fs.symlink(source, link);
  await fs.writeFile(join(source, "candidate-only"), "do not clear through the link");
  const { restoreStoppedTree } = await import("./copy.mjs");
  await expect(restoreStoppedTree(destination, link)).rejects.toThrow("symlink");
  expect(await fs.readFile(join(source, "venue.db"), "utf8")).toBe("original venue bytes");
  expect(await fs.readFile(join(source, "candidate-only"), "utf8")).toBe(
    "do not clear through the link",
  );
});

it.each(["saved-file", "linked-live-parent"])(
  "refuses a %s at a retained lock's parent",
  async (kind) => {
    const { root, source, destination } = await fixture();
    const child = join(source, "venue");
    await fs.mkdir(child);
    await fs.writeFile(join(child, "venue.lock"), "keep lock");
    await copyStoppedTree(source, destination);
    const { restoreStoppedTree } = await import("./copy.mjs");
    if (kind === "saved-file") {
      await fs.rm(join(destination, "venue"), { recursive: true });
      await fs.writeFile(join(destination, "venue"), "not a folder");
    } else {
      await fs.rename(child, join(root, "outside"));
      await fs.symlink(join(root, "outside"), child);
    }
    await expect(restoreStoppedTree(destination, source, ["venue/venue.lock"])).rejects.toThrow(
      kind === "saved-file" ? "not a directory" : "symlink",
    );
    expect(await fs.readFile(join(child, "venue.lock"), "utf8")).toBe("keep lock");
  },
);

it("restores a missing retained parent without copying a stale lock back", async () => {
  const { source, destination } = await fixture();
  await fs.mkdir(join(source, "venue"));
  await fs.writeFile(join(source, "venue", "venue.lock"), "stale lock");
  await fs.writeFile(join(source, "venue", "venue.db"), "old nested bytes");
  await copyStoppedTree(source, destination);
  await fs.rm(join(source, "venue"), { recursive: true });
  const { restoreStoppedTree } = await import("./copy.mjs");
  await restoreStoppedTree(destination, source, ["venue/venue.lock"]);
  expect(await fs.readFile(join(source, "venue", "venue.db"), "utf8")).toBe("old nested bytes");
  await expect(fs.stat(join(source, "venue", "venue.lock"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("another process stays locked out after a restore until the lock is released", async () => {
  const { source, destination } = await fixture();
  await fs.mkdir(join(source, "venue"));
  const lock = join(source, "venue", "venue.lock");
  const take = `new (require("node:sqlite").DatabaseSync)(process.argv[1]).exec("begin immediate")`;
  const other = () => execFileSync(process.execPath, ["-e", take, lock], { stdio: "pipe" });
  const held = new DatabaseSync(lock);
  held.exec("begin immediate");
  await copyStoppedTree(source, destination);
  await restoreStoppedTree(destination, source, ["venue/venue.lock"]);
  expect(other).toThrow("database is locked");
  held.close();
  other();
});

const VENUE_TABLES = `
  pragma journal_mode = wal;
  create table devices (id text primary key not null, label text, last_seen_at text,
    battery_level integer, battery_charging integer, battery_reported_at text);
  insert into devices (id, label) values ('till', 'Bar'), ('screen', 'Kitchen');
  create table print_agents (id text primary key not null, name text, last_seen_at text);
  insert into print_agents values ('agent', 'Box', null);
  create table dashboard_sessions (id text primary key not null, last_seen_at text, ended_at text);
  insert into dashboard_sessions values ('session', '2026-12-27', null);
  create table node_sealed_state (node_id text primary key not null, sealed blob);
  insert into node_sealed_state values ('box', x'01');
  create table __drizzle_migrations_db (id integer primary key, hash text);
  insert into __drizzle_migrations_db values (1, 'first');
  create table notes (id integer primary key, value);
  insert into notes values (1, null), (2, 1), (3, 'a'), (4, 9007199254740993);
  create table "odd ""name" ("select" text collate nocase, "it's" text);
  insert into "odd ""name" values ('same', 'x'), ('same', 'x'), ('other', 'y');
  create table keyless (id text primary key, value text);
  insert into keyless values (null, 'x'), (null, 'x');
  create table links (left text not null, right text not null, note text,
    primary key (left, right)) without rowid;
  insert into links values ('a', 'b', 'one'), ('a', 'c', 'two');
  create table sums (id text primary key not null, net integer,
    gross integer generated always as (net * 2) virtual);
  insert into sums (id, net) values ('sum', 5);`;

function change(path, sql) {
  const db = new DatabaseSync(path);
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
}

async function databases() {
  const root = await fs.mkdtemp(join(tmpdir(), "waitron-upgrade-compare-"));
  onTestFinished(() => fs.rm(root, { recursive: true, force: true }));
  const [live, copies] = [join(root, "state"), join(root, "copies")];
  await fs.mkdir(join(live, "venue"), { recursive: true });
  const [venue, node] = ["venue.db", "node.db"].map((name) => join(live, "venue", name));
  change(venue, VENUE_TABLES);
  change(node, "pragma journal_mode = wal; create table box (node_id text primary key, mode text)");
  const copy = join(copies, "0");
  const takeCopy = async () => {
    await fs.rm(copies, { recursive: true, force: true });
    await fs.mkdir(copies);
    await fs.cp(live, copy, { recursive: true });
  };
  await takeCopy();
  /** What the comparison says after `sql` has run on a fresh pair of files. */
  const after = async (sql, path = venue) => {
    await fs.rm(live, { recursive: true });
    await fs.cp(copy, live, { recursive: true });
    change(path, sql);
    return changeSinceCopy(live, copy);
  };
  return { root, live, copies, copy, venue, node, takeCopy, after };
}

it("a changed, added or removed row is a change", async () => {
  const { live, copy, node, after } = await databases();
  expect(await changeSinceCopy(live, copy)).toBeNull();
  for (const [sql, table] of [
    ["update devices set label = 'bar' where id = 'till'", "devices"],
    ["insert into devices (id, label) values ('new', 'secret')", "devices"],
    ["delete from devices where id = 'screen'", "devices"],
    ["update dashboard_sessions set ended_at = '2026-12-27'", "dashboard_sessions"],
    ["update notes set value = '' where id = 1", "notes"],
    ["update notes set value = 1.0 where id = 2", "notes"],
    ["update notes set value = x'61' where id = 3", "notes"],
    ["update notes set value = 9007199254740992 where id = 4", "notes"],
    ["update links set note = null where right = 'c'", "links"],
    ["update links set right = 'd' where right = 'c'", "links"],
    ["update sums set net = 6", "sums"],
    [`update "odd ""name" set "select" = 'SAME' where rowid = 1`, 'odd "name'],
    [`delete from "odd ""name" where rowid = 2`, 'odd "name'],
    [`update "odd ""name" set "select" = 'other', "it's" = 'y' where rowid = 2`, 'odd "name'],
  ])
    expect(await after(sql), sql).toBe(`table ${table} in venue.db`);
  expect(await after("insert into box values ('box', 'primary')", node)).toBe(
    "table box in node.db",
  );
  await after("select 1");
  await fs.writeFile(join(live, REPLACED_FILE), "{}");
  expect(await changeSinceCopy(live, copy)).toBe(`file ${REPLACED_FILE}`);
});

it("sightings, batteries and the sealed copy are not", async () => {
  const { after } = await databases();
  expect(
    await after(`
      update devices set last_seen_at = 'now', battery_level = 5, battery_charging = 1,
        battery_reported_at = 'now';
      update print_agents set last_seen_at = 'now';
      update dashboard_sessions set last_seen_at = 'now';
      update node_sealed_state set sealed = x'02';
      insert into __drizzle_migrations_db values (2, 'second');
      create table __drizzle_migrations_new (id integer primary key, hash text);
      insert into __drizzle_migrations_new values (1, 'first');`),
  ).toBeNull();
});

it("the bucket copy's own counter is not, its lock is", async () => {
  const { venue, node, takeCopy, after } = await databases();
  const tables = `create table _litestream_seq (id integer primary key, seq integer);
    create table _litestream_lock (id integer);`;
  const seq = "insert into _litestream_seq values (1, 1)";
  for (const file of [venue, node]) expect(await after(tables + seq, file)).toBeNull();
  await after("select 1");
  change(venue, tables);
  await takeCopy();
  expect(await after(seq)).toBeNull();
  await after(seq);
  await takeCopy();
  expect(await after("update _litestream_seq set seq = 2")).toBeNull();
  expect(await after("drop table _litestream_seq")).toBe("table _litestream_seq in venue.db");
  expect(await after("insert into _litestream_lock values (1)")).toBe(
    "table _litestream_lock in venue.db",
  );
});

it("a declaration that a release keeps is not", async () => {
  const { after, venue, takeCopy } = await databases();
  const table = "declaraciones_responsables";
  change(venue, `create table ${table} (version text primary key not null, body text not null)`);
  change(venue, `insert into ${table} values ('1.2.2', 'old')`);
  await takeCopy();
  const added = `insert into ${table} values ('1.2.3', 'new');`;
  expect(await after(added)).toBeNull();
  for (const sql of [`update ${table} set body = 'x'`, `delete from ${table}; ${added}`])
    expect(await after(sql), sql).toBe(`table ${table} in venue.db`);
});

it("sees a row still in the write-ahead file", async () => {
  const { live, copy, venue } = await databases();
  const server = new DatabaseSync(venue);
  onTestFinished(() => server.close());
  const sizes = () =>
    Promise.all(["", "-wal"].map(async (end) => (await fs.stat(venue + end)).size));
  server.exec("pragma wal_autocheckpoint = 0; begin immediate; insert into notes values (9, 'x')");
  expect(await changeSinceCopy(live, copy)).toBeNull();
  server.exec("commit");
  const before = await sizes();
  expect(before[1]).toBeGreaterThan(0);

  expect(await changeSinceCopy(live, copy)).toBe("table notes in venue.db");
  expect(await sizes()).toEqual(before);
  server.exec("delete from notes where id = 9");
  expect(await changeSinceCopy(live, copy)).toBeNull();
});

it("a value written in an added column is a change, its default is not", async () => {
  const { after } = await databases();
  const added = `
    alter table devices add column sent_at text;
    alter table devices add column tries integer not null default 0;
    alter table devices add column "a ""state" text not null default 'it''s new' collate nocase;
    alter table devices add column share real not null default 1;
    alter table devices add column twice integer generated always as (tries * 2) virtual;`;
  expect(await after(added)).toBeNull();
  const newKey = `
    create table moved (id text not null, part text not null default '', name text,
      last_seen_at text, primary key (id, part));
    insert into moved (id, name, last_seen_at) select * from print_agents;
    drop table print_agents;
    alter table moved rename to print_agents;`;
  expect(await after(newKey)).toBeNull();
  for (const [sql, column] of [
    ["update devices set sent_at = 'now' where id = 'till'", "sent_at"],
    ["update devices set sent_at = ''", "sent_at"],
    ["update devices set tries = 1 where id = 'till'", "tries"],
    [`update devices set "a ""state" = 'IT''S NEW'`, 'a "state'],
  ])
    expect(await after(added + sql), sql).toBe(`column devices.${column} in venue.db`);
});

it("a removed table or column is a change", async () => {
  const { after } = await databases();
  expect(await after("drop table links")).toBe("table links in venue.db");
  expect(await after("drop table node_sealed_state")).toBe("table node_sealed_state in venue.db");
  expect(await after("alter table devices drop column battery_level")).toBe(
    "column devices.battery_level in venue.db",
  );
});

it("a new table counts only with rows", async () => {
  const { after } = await databases();
  const table = "create table tips (id integer primary key autoincrement, amount integer);";
  expect(await after(table)).toBeNull();
  expect(await after(table + "insert into tips (amount) values (5)")).toBe(
    "table tips in venue.db",
  );
});

it("a missing database is an error", async () => {
  const { live, copy, venue, node, after } = await databases();
  await fs.rm(node);
  await expect(changeSinceCopy(live, copy)).rejects.toThrow("unable to open database file");
  await after("select 1");
  await fs.writeFile(venue, "not a database");
  await expect(changeSinceCopy(live, copy)).rejects.toThrow("not a database");
  await after("select 1");
  await fs.rm(join(copy, "venue", "node.db"));
  await expect(changeSinceCopy(live, copy)).rejects.toThrow("ENOENT");
});

it("leaves the copy as it was", async () => {
  const { live, copies, copy, venue, takeCopy } = await databases();
  const contents = async () => {
    const names = (await fs.readdir(copies, { recursive: true, withFileTypes: true }))
      .map((entry) => [join(entry.parentPath, entry.name), entry.isFile()])
      .sort();
    return Promise.all(
      names.map(async ([path, file]) => [path, file && (await fs.readFile(path)).toString("hex")]),
    );
  };
  const closed = await contents();
  expect(await changeSinceCopy(live, copy)).toBeNull();
  expect(await contents()).toEqual(closed);

  const server = new DatabaseSync(venue);
  server.exec("pragma wal_autocheckpoint = 0; insert into notes values (9, 'x')");
  await takeCopy();
  await fs.rm(join(copy, "venue", "venue.db-shm"));
  server.close();
  const unfinished = await contents();
  expect(unfinished.find(([path]) => path.endsWith("venue.db-wal"))[1]).not.toBe("");
  expect(await changeSinceCopy(live, copy)).toBeNull();
  expect(await contents()).toEqual(unfinished);
});

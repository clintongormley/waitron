import * as fs from "node:fs/promises";
import { constants } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

function contains(root, path) {
  const child = relative(root, path);
  return child === "" || (child !== ".." && !child.startsWith("../"));
}

async function flush(path) {
  const handle = await fs.open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function flushTree(path, heldLocks = []) {
  // Closing a lock file drops the lock that this process holds on it.
  if (heldLocks.includes(path)) return;
  const stat = await fs.lstat(path);
  if (stat.isSymbolicLink()) return;
  if (stat.isDirectory()) {
    for (const child of await fs.readdir(path)) await flushTree(join(path, child), heldLocks);
  }
  await flush(path);
}

/** The caller holds the upgrade lock and has stopped every writer before copying. */
export async function copyStoppedTree(source, destination) {
  const sourcePath = resolve(source);
  const parent = await fs.realpath(dirname(resolve(destination)));
  const target = join(parent, basename(destination));
  const sourceStat = await fs.lstat(sourcePath);
  if (sourceStat.isSymbolicLink()) throw new Error("upgrade copy source is a symlink");
  if (sourceStat.isDirectory()) {
    if (contains(await fs.realpath(sourcePath), target)) {
      throw new Error("upgrade copy destination is inside source");
    }
  }
  try {
    await fs.lstat(target);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    await run("cp", ["-a", "--", sourcePath, target]);
    await flushTree(target);
    await flush(parent);
    return;
  }
  throw new Error("upgrade copy destination exists");
}

async function restoreDirectory(source, target, preserve) {
  const stat = source === null ? null : await fs.lstat(source);
  if (stat !== null && !stat.isDirectory())
    throw new Error("retained lock parent is not a directory");
  try {
    if ((await fs.lstat(target)).isSymbolicLink())
      throw new Error("upgrade restore destination is a symlink");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await fs.mkdir(target, { recursive: true });
  const saved = source === null ? [] : await fs.readdir(source);
  const live = await fs.readdir(target);
  const roots = new Set(preserve.map((path) => path.split("/")[0]));
  for (const child of live) {
    if (!roots.has(child)) await fs.rm(join(target, child), { recursive: true, force: true });
  }
  for (const child of roots) {
    if (preserve.includes(child) || (!saved.includes(child) && !live.includes(child))) continue;
    await restoreDirectory(
      saved.includes(child) ? join(source, child) : null,
      join(target, child),
      preserve
        .filter((path) => path.startsWith(child + "/"))
        .map((path) => path.slice(child.length + 1)),
    );
  }
  const children = saved.filter((child) => !roots.has(child));
  if (children.length > 0)
    await run("cp", ["-a", "--", ...children.map((child) => join(source, child)), target]);
  if (stat !== null) {
    await fs.chown(target, stat.uid, stat.gid);
    await fs.chmod(target, stat.mode & 0o7777);
    await fs.utimes(target, stat.atime, stat.mtime);
  }
}

/** Keep the snapshot intact so a restore interrupted before completion can repeat. */
export async function restoreStoppedTree(snapshot, destination, preserve = []) {
  const source = resolve(snapshot);
  const sourceStat = await fs.lstat(source);
  if (sourceStat.isSymbolicLink()) throw new Error("upgrade recovery copy is a symlink");
  const parent = await fs.realpath(dirname(resolve(destination)));
  const target = join(parent, basename(destination));
  const sourceRoot = await fs.realpath(source);
  if (contains(sourceRoot, target) || contains(target, sourceRoot)) {
    throw new Error("upgrade recovery copy and destination overlap");
  }
  try {
    if ((await fs.lstat(target)).isSymbolicLink()) {
      throw new Error("upgrade restore destination is a symlink");
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (sourceStat.isDirectory()) {
    await restoreDirectory(source, target, preserve);
  } else {
    await fs.rm(target, { force: true });
    await run("cp", ["-a", "--", source, target]);
  }
  await flushTree(
    target,
    preserve.map((path) => join(target, path)),
  );
  await flush(parent);
}

const CHANGES_BY_ITSELF = {
  devices: ["last_seen_at", "battery_level", "battery_charging", "battery_reported_at"],
  print_agents: ["last_seen_at"],
  dashboard_sessions: ["last_seen_at"],
};
const TABLES_CHANGING_BY_THEMSELVES =
  /^(node_sealed_state|_litestream_seq|__drizzle_migrations.*)$/;
/** A version adds its own row here; the rows already there must stay as they are. */
const ONLY_GAINS_ROWS = "declaraciones_responsables";
// Anything else that differs may be a sale, a filing or a payment.

const quote = (name) => `"${name.replaceAll('"', '""')}"`;

function changedTable(db, file) {
  const tablesOf = (schema) =>
    db
      .prepare(`select name from ${schema}.sqlite_master where type = 'table'`)
      .all()
      .map(({ name }) => name);
  const columnsOf = (schema, table) =>
    db.prepare(`pragma ${schema}.table_xinfo(${quote(table)})`).all();
  const finds = (sql) => db.prepare(`select exists (${sql}) as found`).get().found === 1;
  const [live, saved] = [tablesOf("main"), tablesOf("saved")];
  const removed = saved.find((table) => !live.includes(table));
  if (removed !== undefined) return `table ${removed} in ${file}`;
  for (const table of live) {
    if (TABLES_CHANGING_BY_THEMSELVES.test(table)) continue;
    const [now, before] = [`main.${quote(table)}`, `saved.${quote(table)}`];
    if (!saved.includes(table)) {
      if (finds(`select 1 from ${now}`)) return `table ${table} in ${file}`;
      continue;
    }
    const columns = columnsOf("main", table);
    const old = columnsOf("saved", table);
    const missingFrom = (list) => (column) => !list.some(({ name }) => name === column.name);
    const gone = old.find(missingFrom(columns));
    if (gone !== undefined) return `column ${table}.${gone.name} in ${file}`;
    for (const { name, dflt_value: value, hidden } of columns.filter(missingFrom(old))) {
      // A generated column only repeats what the row's other columns say.
      if (hidden > 1) continue;
      // The default stands in its own FROM so that no word in it can name a column of the table.
      const written = `select 1 from (select (${value ?? "null"}) as value) d, ${now} l
        where l.${quote(name)} is not d.value collate binary`;
      if (finds(written)) return `column ${table}.${name} in ${file}`;
    }
    const keyOf = (list) => list.filter(({ pk }) => pk > 0).map(({ name }) => quote(name));
    const key = keyOf(columns);
    // SQLite lets a nullable key repeat null, so such a key does not tell two rows apart.
    const usable =
      key.length > 0 &&
      key.join() === keyOf(old).join() &&
      columns.every(({ pk, notnull }) => pk === 0 || notnull === 1);
    const same = [
      ...(usable ? key : ["_rowid_"]).map((name) => `s.${name} = l.${name}`),
      ...old
        .filter(({ name }) => !CHANGES_BY_ITSELF[table]?.includes(name))
        .map(({ name }) => quote(name))
        // `is` alone calls 1 and 1.0 the same.
        .map((c) => `typeof(l.${c}) = typeof(s.${c}) and l.${c} is s.${c} collate binary`),
    ].join(" and ");
    const missing = (from, to) =>
      `select 1 from ${from} where not exists (select 1 from ${to} where ${same})`;
    const differs =
      table === ONLY_GAINS_ROWS
        ? missing(`${before} s`, `${now} l`)
        : `select 1 where (select count(*) from ${now}) <> (select count(*) from ${before})
          union all ${missing(`${now} l`, `${before} s`)}`;
    if (finds(differs)) return `table ${table} in ${file}`;
  }
  return null;
}

const holds = async (directory, name) => (await fs.readdir(directory)).includes(name);

/**
 * The first table or column in `venue.db` or `node.db` that differs from the copy beyond the lists
 * above, `replaced.json` if only the live folder has it, or `null`. The databases may be in use.
 * Throws when a database is missing or unreadable: the caller must take that as a change.
 */
export async function changeSinceCopy(stateDirectory, copyDirectory) {
  const { DatabaseSync } = await import("node:sqlite");
  const replaced = "replaced.json";
  if ((await holds(stateDirectory, replaced)) && !(await holds(copyDirectory, replaced)))
    return `file ${replaced}`;
  // SQLite puts files beside a database it reads. Hard links keep those out of the copy, and still
  // show it the rows in the copy's write-ahead file.
  const links = await fs.mkdtemp(join(dirname(copyDirectory), "compare-"));
  try {
    for (const file of ["venue.db", "node.db"]) {
      const saved = join(copyDirectory, "venue", file);
      await fs.link(saved, join(links, file));
      if (await holds(dirname(saved), `${file}-wal`))
        await fs.link(`${saved}-wal`, join(links, `${file}-wal`));
      const db = new DatabaseSync(join(stateDirectory, "venue", file), {
        readOnly: true,
        timeout: 5000,
      });
      try {
        db.prepare("attach ? as saved").run(join(links, file));
        const change = changedTable(db, file);
        if (change !== null) return change;
      } finally {
        db.close();
      }
    }
    return null;
  } finally {
    await fs.rm(links, { recursive: true, force: true });
  }
}

/**
 * Throws when a set-up box's copy lacks `trading.env` or a readable `venue.db` or `node.db`. Nothing
 * else lost is noticed. Without `trading.env` in either folder, no database is checked.
 */
export async function assertCopyHoldsVenue(stateDirectory, copyDirectory) {
  const { DatabaseSync } = await import("node:sqlite");
  const settings = "trading.env";
  if (!(await holds(stateDirectory, settings)) && !(await holds(copyDirectory, settings))) return;
  for (const name of [settings, "venue/venue.db", "venue/node.db"]) {
    const path = join(copyDirectory, name);
    try {
      // SQLite opens an empty file as an empty database.
      if ((await fs.stat(path)).size === 0) throw new Error("it is empty");
      if (name === settings) continue;
      const db = new DatabaseSync(path, { readOnly: true });
      try {
        db.prepare("select 1 from sqlite_master").get();
      } finally {
        db.close();
      }
    } catch (error) {
      throw new Error(`The saved copy cannot be put back: ${name} (${error.message})`, {
        cause: error,
      });
    }
  }
}
